# SUPNUM repository audit before Phase 1

## Runtime and HTTP

- Java 17, Maven, Spring Boot 3.3.5, Spring Security, JPA/Hibernate with schema validation, BCrypt, JJWT 0.12.6, and MySQL 8.4 in Compose. The real Compose filename is `compose.yaml`. It starts the API and database. MySQL loads `schema.sql` on first volume initialization. There are no versioned migrations or seed loaders.
- `GET /` returns API status. `POST /api/auth/register` accepts `username`, `password`, `fullName`, and previously accepted a selectable `role`. It returns HTTP 201 with `token`, `userId`, `username`, and `role`. `POST /api/auth/login` accepts `username` and `password` and returns the same fields with HTTP 200.
- `GET /1` through `GET /10` render design prototypes from a shared HTML fragment using a Spring MVC route. The standalone gallery uses native HTML, CSS, and JavaScript. There is no existing frontend framework, production router, TypeScript build, frontend container, or app API client.
- There are no exam, result, admin, monitoring, or lab HTTP endpoints, nor an OpenAPI configuration or automated tests. The repositories model data access, and a WebSocket dependency exists without a live progress endpoint. The Maven wrapper launcher contains a 404 response.

## Tables and columns in schema.sql

| Table or view | Columns |
| --- | --- |
| `user` | `id`, `username`, `full_name`, `role`, `password_hash`, `created_at`, `updated_at` |
| `exam` | `id`, `title`, `type`, `description`, `start_time`, `end_time`, `created_at`, `updated_at` |
| `exam_session` | `id`, `exam_id`, `student_id`, `token`, `status`, `started_at`, `ended_at`, `created_at`, `updated_at` |
| `challenge` | `id`, `exam_id`, `title`, `description`, `order_index`, `created_at`, `updated_at` |
| `flag_instance` | `id`, `challenge_id`, `session_id`, `flag_value_hash`, `captured_at`, `created_at`, `updated_at` |
| `submission` | `id`, `session_id`, `flag_instance_id`, `submitted_value`, `is_correct`, `submitted_at`, `created_at`, `updated_at` |
| `agent_event` | `id`, `session_id`, `type`, `details`, `timestamp`, `created_at`, `updated_at` |
| `target_instance` | `id`, `challenge_id`, `session_id`, `ip_address`, `status`, `created_at`, `updated_at` |
| `vpn_peer` | `id`, `session_id`, `public_key`, `allowed_ips`, `assigned_ip`, `created_at`, `updated_at` |
| `v_session_progress` | `session_id`, `exam_id`, `student_id`, `total_challenges`, `correct_submissions`, `progress_pct` |

UUIDs use `CHAR(36)`. Usernames and session tokens are unique, and exam/student pairs lack a unique constraint despite the repository expecting one session per pair. A flag row is unique per challenge/session and a VPN peer per session. The progress view counts distinct correct flag instances, omits exams with zero challenges, and has no coding answers, current question, last save, or attention signal. Legacy `submission` is a flag attempt, and its text column is limited to 255 characters.

## Gaps by phase

1. **Foundations**. Public signup previously honored a privileged role. Validation, field errors, `/api/auth/me`, rate limiting, strict 401 responses, short JWTs, current-role enforcement, controlled development previews, and all production auth pages are missing. Phase 1 can enforce this against the existing schema, without adding columns. Existing usernames can still be used to sign in even if they differ from the tighter registration format.
2. **Teacher builds**. Exams store only basic metadata and timestamps. Owner, publication lifecycle, separate scheduling policy and duration, enrollment/groups, monitoring setting, release policy, and builder settings are missing. Challenges only have ordering and descriptions. Coding languages, starter code, tests and visibility, points, category/difficulty, hint costs, attempt settings and lab templates need explicit persistence and migrations. An existing exam cannot be assigned an owner from any field in the current schema.
3. **Student takes**. A session has no stored deadline separate from actual end, no concurrency guard for a student/exam pair, no assigned roster or answer/draft persistence, and no clock or finish logic. The flag-oriented submission table cannot hold source code. Offline drafts, server resynchronization, timing announcements, receipts, and the code-runner interface are missing.
4. **Teacher reviews**. Ownership checks, student progress and monitoring queries, manual grades and feedback, release records, statistics, CSV export, time extensions, and role-specific views are missing. The legacy progress view alone cannot report coding progress.
5. **CTF and admin**. The schema models flag hashes, raw attempt records, lab instance and VPN peer metadata, and agent events. Flag checking, attempt locking, safe serialization, hint accounting, safe lab stubs, enabled event ingestion, account active state, last login, and admin actions have no implementation. Raw attempt data must stay out of student DTOs. Lab records alone do not imply provisioning or a usable VPN.
6. **Hardening**. Missing migrations/upgrade care, dev-only seeds, OpenAPI, API and browser test coverage for the complete flow, accessible/mobile exam states, and release documentation. Phase 1 covers the auth subset and leaves each subsequent phase for its own checkpoint.
