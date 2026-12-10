#!/usr/bin/env python3
"""Import the existing Compose database into an empty linked Supabase project."""

import argparse
import base64
import json
import re
import subprocess
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TIMESTAMPS = "created_at updated_at"
# Dependency order doubles as the import order. Export explicit columns so that
# obsolete session tokens and raw flag attempts never leave MySQL.
TABLES = (
    ("user", "account", "id username full_name role group_name active password_change_required "
     "session_version last_sign_in_at password_hash"),
    ("exam", "exam", "id owner_id title type status description instructions start_time end_time "
     "duration_minutes group_name allow_resume show_class_average monitoring_enabled published_at results_released_at"),
    ("exam_session", "exam_session", "id exam_id student_id status started_at ended_at deadline_at last_save_at"),
    ("exam_enrollment", "exam_enrollment", "id exam_id student_id"),
    ("exam_question", "exam_question", "id exam_id order_index title statement points allowed_languages "
     "starter_code time_limit_seconds"),
    ("question_test", "question_test", "id question_id order_index input_text expected_output hidden"),
    ("session_answer", "session_answer", "id session_id question_id language code saved_at submitted_at score "
     "feedback graded_at"),
    ("challenge", "challenge", "id exam_id title description order_index points category difficulty flag_hash "
     "flag_salt case_sensitive max_attempts lab_template lab_port"),
    ("challenge_hint", "challenge_hint", "id challenge_id order_index text cost"),
    ("session_hint", "session_hint", "id session_id hint_id revealed_at"),
    ("flag_instance", "flag_instance", "id challenge_id session_id flag_value_hash captured_at"),
    ("submission", "submission", "id session_id flag_instance_id is_correct submitted_at"),
    ("agent_event", "agent_event", "id session_id type details timestamp"),
    ("target_instance", "target_instance", "id challenge_id session_id ip_address status"),
    ("vpn_peer", "vpn_peer", "id session_id public_key allowed_ips assigned_ip"),
)
BOOLEANS = {
    "active", "password_change_required", "allow_resume", "show_class_average", "monitoring_enabled",
    "hidden", "case_sensitive", "is_correct",
}
BCRYPT = re.compile(r"\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}\Z")


def source_snapshot():
    queries = ["SET time_zone = '+00:00';", "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY;"]
    for source, target, fields in TABLES:
        pairs = ", ".join(f"'{field}', `{field}`" for field in f"{fields} {TIMESTAMPS}".split())
        queries.append(f"SELECT JSON_OBJECT('table', '{target}', 'row', JSON_OBJECT({pairs})) FROM `{source}`;")
    queries.append("COMMIT;")
    result = subprocess.run(
        ["docker", "compose", "exec", "-T", "db", "sh", "-c",
         'MYSQL_PWD="$MYSQL_PASSWORD" mysql --protocol=TCP -h 127.0.0.1 '
         '--default-character-set=utf8mb4 --batch --raw --skip-column-names -u "$MYSQL_USER" "$MYSQL_DATABASE"'],
        input="\n".join(queries), text=True, capture_output=True, cwd=ROOT, check=True,
    )
    snapshot = {target: [] for _, target, _ in TABLES}
    for line in result.stdout.split("\n"):
        if not line:
            continue
        item = json.loads(line)
        row = item["row"]
        for field in BOOLEANS & row.keys():
            row[field] = bool(int(row[field]))
        if item["table"] == "account" and not BCRYPT.fullmatch(row["password_hash"] or ""):
            raise ValueError("Source contains an account with an unsupported password hash.")
        snapshot[item["table"]].append(row)
    if not snapshot["account"]:
        raise ValueError("Source database has no accounts. Check the Compose project before importing.")
    return snapshot


def payload(rows):
    encoded = base64.b64encode(json.dumps(rows, ensure_ascii=False).encode("utf-8")).decode("ascii")
    return f"convert_from(decode('{encoded}', 'base64'), 'UTF8')::jsonb"


def import_sql(snapshot):
    # Public demo credentials must not grant access to the hosted app.
    accounts = [
        {**row, "active": row["active"] and not row["username"].lower().startswith("demo.")}
        for row in snapshot["account"]
    ]
    statements = [
        "begin;",
        "set local timezone = 'UTC';",
        "lock table exam_platform.account in share row exclusive mode;",
        """do $$ begin
            if exists (select 1 from exam_platform.account) then
                raise exception 'The target already contains application accounts; refusing a second import';
            end if;
        end $$;""",
        f"""create temporary table import_accounts on commit drop as
            select row_data.*, row_data.id || '@accounts.supnum.invalid' as internal_email
            from jsonb_to_recordset({payload(accounts)}) as row_data(
                id uuid, password_hash text, active boolean, created_at timestamptz, updated_at timestamptz
            );""",
        """insert into auth.users (
                id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                confirmation_token, recovery_token, email_change_token_new, email_change, banned_until
            )
            select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
                internal_email, password_hash, created_at, '{"provider":"email","providers":["email"]}',
                '{}', created_at, updated_at, '', '', '', '',
                case when active then null else 'infinity'::timestamptz end
            from import_accounts;""",
        """insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
            select id::text, id, jsonb_build_object('sub', id::text, 'email', internal_email,
                'email_verified', true), 'email', created_at, updated_at from import_accounts;""",
    ]
    for table, rows in snapshot.items():
        if table == "account":
            rows = [{key: value for key, value in row.items() if key != "password_hash"} for row in accounts]
        statements.append(
            f"insert into exam_platform.{table} select * from "
            f"jsonb_populate_recordset(null::exam_platform.{table}, {payload(rows)});"
        )
    statements.append("commit;")
    return "\n".join(statements)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply-to", metavar="PROJECT_REF",
                        help="Apply to this explicit Supabase project ref. By default, only read and validate the source.")
    args = parser.parse_args()
    try:
        snapshot = source_snapshot()
        print("Source counts:", json.dumps({table: len(rows) for table, rows in snapshot.items()}), flush=True)
        if not args.apply_to:
            return
        if not re.fullmatch(r"[a-z]{20}", args.apply_to):
            parser.error("--apply-to must be a Supabase project ref")
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", suffix=".sql") as sql:
            sql.write(import_sql(snapshot))
            sql.flush()
            subprocess.run(
                ["supabase", "db", "query", f"--remote={args.apply_to}", "--yes", "--file", sql.name],
                text=True, capture_output=True, cwd=ROOT, check=True,
            )
    except subprocess.CalledProcessError as error:
        command = "Supabase import" if error.cmd[0] == "supabase" else "MySQL snapshot"
        # CLI errors may echo SQL containing private account records or hashes.
        state = re.search(r"SQLSTATE\s+([0-9A-Z]{5})", error.stderr or "")
        suffix = f" (SQLSTATE {state.group(1)})" if state else ""
        raise SystemExit(f"{command} failed{suffix}. Private data was not printed.") from None
    except ValueError as error:
        raise SystemExit(str(error)) from None
    print("Import committed.")


if __name__ == "__main__":
    main()
