-- Only a GoTrue session issued by the app can pass the application role guard.
-- Revoking an account's app sessions must take effect before a JWT expires.
create table exam_platform.api_session (
    id uuid primary key,
    account_id uuid not null references exam_platform.account (id) on delete cascade,
    session_version bigint not null,
    expires_at timestamptz not null
);
create index api_session_account on exam_platform.api_session (account_id);
alter table exam_platform.api_session enable row level security;
revoke all on exam_platform.api_session from public, anon, authenticated;

create table exam_platform.auth_rate_limit (
    bucket text primary key,
    attempts integer not null,
    reset_at timestamptz not null
);
alter table exam_platform.auth_rate_limit enable row level security;
revoke all on exam_platform.auth_rate_limit from public, anon, authenticated;
