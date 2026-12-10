-- The Edge API is the only client of this schema. Keep authentication
-- credentials in auth.users and do not expose these tables through PostgREST.
create schema exam_platform;
revoke all on schema exam_platform from public, anon, authenticated;

create type exam_platform.account_role as enum ('STUDENT', 'TEACHER', 'ADMIN');
create type exam_platform.exam_type as enum ('L1_CODING', 'L2_CTF');
create type exam_platform.exam_status as enum ('DRAFT', 'PUBLISHED', 'CLOSED');
create type exam_platform.session_status as enum ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'FLAGGED');
create type exam_platform.agent_event_type as enum (
    'PROCESS_KILLED', 'USB_BLOCKED', 'HEARTBEAT', 'VIOLATION', 'NETWORK_CHECK_FAILED'
);
create type exam_platform.target_status as enum ('RUNNING', 'STOPPED');

create table exam_platform.account (
    id uuid primary key references auth.users (id) on delete restrict,
    username varchar(64) not null,
    full_name varchar(128) not null,
    role exam_platform.account_role not null default 'STUDENT',
    group_name varchar(64),
    active boolean not null default true,
    password_change_required boolean not null default false,
    session_version bigint not null default 0,
    last_sign_in_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create unique index account_username_ci on exam_platform.account (lower(username));

create table exam_platform.exam (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid references exam_platform.account (id) on delete set null,
    title varchar(200) not null,
    type exam_platform.exam_type not null,
    status exam_platform.exam_status not null default 'DRAFT',
    description text,
    instructions text,
    start_time timestamptz not null,
    end_time timestamptz not null,
    duration_minutes integer not null default 60,
    group_name varchar(64),
    allow_resume boolean not null default true,
    show_class_average boolean not null default true,
    monitoring_enabled boolean not null default false,
    published_at timestamptz,
    results_released_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index exam_owner_start on exam_platform.exam (owner_id, start_time);

create table exam_platform.exam_session (
    id uuid primary key default gen_random_uuid(),
    exam_id uuid not null references exam_platform.exam (id) on delete restrict,
    student_id uuid not null references exam_platform.account (id) on delete restrict,
    status exam_platform.session_status not null default 'NOT_STARTED',
    started_at timestamptz,
    ended_at timestamptz,
    deadline_at timestamptz,
    last_save_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (exam_id, student_id)
);
create index exam_session_student on exam_platform.exam_session (student_id);

create table exam_platform.exam_enrollment (
    id uuid primary key default gen_random_uuid(),
    exam_id uuid not null references exam_platform.exam (id) on delete cascade,
    student_id uuid not null references exam_platform.account (id) on delete cascade,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (exam_id, student_id)
);
create index exam_enrollment_student on exam_platform.exam_enrollment (student_id);

create table exam_platform.exam_question (
    id uuid primary key default gen_random_uuid(),
    exam_id uuid not null references exam_platform.exam (id) on delete cascade,
    order_index integer not null default 0,
    title varchar(200) not null,
    statement text not null,
    points integer not null default 10,
    allowed_languages varchar(64) not null default 'JAVA,PHP',
    starter_code text,
    time_limit_seconds integer not null default 2,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index exam_question_order on exam_platform.exam_question (exam_id, order_index);

create table exam_platform.question_test (
    id uuid primary key default gen_random_uuid(),
    question_id uuid not null references exam_platform.exam_question (id) on delete cascade,
    order_index integer not null default 0,
    input_text text,
    expected_output text,
    hidden boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index question_test_order on exam_platform.question_test (question_id, order_index);

create table exam_platform.session_answer (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references exam_platform.exam_session (id) on delete cascade,
    question_id uuid not null references exam_platform.exam_question (id) on delete cascade,
    language varchar(16),
    code text,
    saved_at timestamptz,
    submitted_at timestamptz,
    score integer,
    feedback text,
    graded_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (session_id, question_id)
);
create index session_answer_question on exam_platform.session_answer (question_id);

create table exam_platform.challenge (
    id uuid primary key default gen_random_uuid(),
    exam_id uuid not null references exam_platform.exam (id) on delete restrict,
    title varchar(200) not null,
    description text not null,
    order_index integer not null default 0,
    points integer not null default 100,
    category varchar(64),
    difficulty varchar(16),
    flag_hash varchar(255),
    flag_salt varchar(64),
    case_sensitive boolean not null default true,
    max_attempts integer not null default 10,
    lab_template varchar(64),
    lab_port integer,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index challenge_order on exam_platform.challenge (exam_id, order_index);

create table exam_platform.challenge_hint (
    id uuid primary key default gen_random_uuid(),
    challenge_id uuid not null references exam_platform.challenge (id) on delete cascade,
    order_index integer not null default 0,
    text text not null,
    cost integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index challenge_hint_order on exam_platform.challenge_hint (challenge_id, order_index);

create table exam_platform.session_hint (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references exam_platform.exam_session (id) on delete cascade,
    hint_id uuid not null references exam_platform.challenge_hint (id) on delete cascade,
    revealed_at timestamptz not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (session_id, hint_id)
);

create table exam_platform.flag_instance (
    id uuid primary key default gen_random_uuid(),
    challenge_id uuid not null references exam_platform.challenge (id) on delete restrict,
    session_id uuid not null references exam_platform.exam_session (id) on delete cascade,
    flag_value_hash varchar(255) not null,
    captured_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (challenge_id, session_id)
);
create index flag_instance_session on exam_platform.flag_instance (session_id);

create table exam_platform.submission (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references exam_platform.exam_session (id) on delete cascade,
    flag_instance_id uuid references exam_platform.flag_instance (id) on delete set null,
    is_correct boolean not null default false,
    submitted_at timestamptz not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index submission_session_time on exam_platform.submission (session_id, submitted_at);
create index submission_flag on exam_platform.submission (flag_instance_id);

create table exam_platform.agent_event (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null references exam_platform.exam_session (id) on delete cascade,
    type exam_platform.agent_event_type not null,
    details text,
    timestamp timestamptz not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index agent_event_session_time on exam_platform.agent_event (session_id, timestamp);

create table exam_platform.target_instance (
    id uuid primary key default gen_random_uuid(),
    challenge_id uuid not null references exam_platform.challenge (id) on delete restrict,
    session_id uuid not null references exam_platform.exam_session (id) on delete cascade,
    ip_address varchar(45) not null,
    status exam_platform.target_status not null default 'RUNNING',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index target_instance_session on exam_platform.target_instance (session_id);

create table exam_platform.vpn_peer (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null unique references exam_platform.exam_session (id) on delete cascade,
    public_key varchar(255) not null,
    allowed_ips varchar(255) not null,
    assigned_ip varchar(45) not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create function exam_platform.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

do $$
declare
    relation record;
begin
    for relation in
        select tablename from pg_catalog.pg_tables where schemaname = 'exam_platform'
    loop
        execute format('alter table exam_platform.%I enable row level security', relation.tablename);
        execute format('create trigger touch_updated_at before update on exam_platform.%I for each row execute function exam_platform.touch_updated_at()', relation.tablename);
    end loop;
end;
$$;

revoke all on all tables in schema exam_platform from public, anon, authenticated;
revoke all on all functions in schema exam_platform from public, anon, authenticated;
