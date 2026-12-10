# PROMPT: Build the SUPNUM Exam Platform, first working release

You are a senior full-stack engineer working inside the repository at `~/Desktop/tracking`. Build the first working release of the SUPNUM Exam Platform, a university web app for timed coding exams and capture-the-flag (CTF) exams.

Work in phases. After each phase, run the build and tests, and summarize what changed. Do not skip ahead. Do not invent database columns: read the real schema first and adapt to it.

---

## 0. Before writing code (mandatory)

1. Read the whole repo: backend (Java 17, Spring Boot, Spring Security, JWT, MySQL), `docker-compose.yml`, SQL schema/migrations, and the frontend (it has prototype routes `/1` to `/10`).
2. Write a short `docs/ANALYSIS.md` listing: the existing endpoints, the tables and columns you found (users, exams, sessions, challenges, flag records, submissions, monitoring events, lab instances, VPN peers, the session progress view), the frontend framework and its router, and every gap between this prompt and the real code.
3. If something here conflicts with the repo, follow the repo and note it in `docs/ANALYSIS.md`. Ask me only if a decision would be expensive to undo.

## 1. Product

Three roles:
- **STUDENT**: signs in, sees their exams, starts or resumes a timed session, submits answers, sees results when released.
- **TEACHER**: creates and schedules exams, organizes questions or challenges, monitors progress live, reviews and grades submissions, releases results.
- **ADMIN**: manages users and their roles, and can disable accounts.

Two exam formats:
- **L1 Coding**: ordered questions, a focused code workspace, test cases, language choice (Java 17, Python 3).
- **L2 CTF**: ordered challenges, per-student flag submissions, points, hints with point costs, per-student isolated lab and WireGuard peer record (model them in the data layer; real provisioning can be a stub behind an interface for this release).

Monitoring events (planned agent) are stored but the agent is out of scope. Provide an endpoint that accepts events and a setting per exam to enable it.

## 2. Existing state and required scope

Already exists: `POST /api/auth/register` (username, password, full name), `POST /api/auth/login`, `GET /` status, the schema, docker-compose, ten static prototypes.

Build for this release a complete flow:
**Teacher creates an exam, then a student starts it and submits an answer, then the teacher reviews the submission.**

Also required:
- Connect login and registration to the existing API.
- **Server-side: public registration may only ever create STUDENT accounts.** Ignore or reject any `role` field in the body. Teachers and admins are created only by an admin through `POST /api/admin/users`.
- Replace the prototype routes with the real app. Keep the prototypes reachable under `/prototypes/*` only in development.

## 3. Security rules (non-negotiable)

- Passwords hashed with BCrypt. Validate input (full name 2 to 100 chars, username 3 to 32 chars lowercase letters, digits, `.` `_`, password at least 8 chars with one number). Return clear field errors.
- JWT in an `Authorization: Bearer` header; short expiry; return 401 for expired tokens so the UI shows "session expired".
- Method-level authorization: `/api/admin/**` ADMIN only; `/api/teacher/**` TEACHER or ADMIN; `/api/student/**` STUDENT. A teacher can only see and edit their own exams unless ADMIN.
- A student can only read and write their own session and submissions. Check ownership on every endpoint.
- **Never send to students**: correct flags, hidden test cases, expected outputs of hidden tests, other students' data. Store flags hashed (SHA-256 with a per-challenge salt, or BCrypt) and compare server-side.
- **The server is the clock.** Session start time, end time and remaining time are computed on the server. The client timer is only a display and re-syncs on every save and on focus. Reject writes after the session ends (return 409 with a clear code `SESSION_ENDED`).
- Rate limit login and flag submission (for flags: the exam's `maxAttempts` per challenge, then lock).
- CORS limited to the frontend origin. No secrets in the repo; use environment variables.
- Code execution (running student code against tests): **do not run student code on the API host**. For this release, implement a `CodeRunner` interface with (a) a `StubCodeRunner` that marks tests as "not run", and (b) a clearly documented plan for a sandboxed runner. Teachers grade manually in this release.

## 4. Backend work

Use Flyway or the existing migration mechanism. Add only what is missing. Suggested REST API (adjust names to the repo's conventions):

**Auth**
- `POST /api/auth/register` (student only), `POST /api/auth/login`, `GET /api/auth/me`

**Admin**
- `GET /api/admin/users?query=&role=&status=&page=`
- `POST /api/admin/users` (create any role), `PATCH /api/admin/users/{id}` (name, role, active), `POST /api/admin/users/{id}/reset-password`

**Teacher**
- `GET/POST /api/teacher/exams`, `GET/PUT/DELETE /api/teacher/exams/{id}` (draft only for delete)
- `POST /api/teacher/exams/{id}/questions`, `PUT .../questions/{qid}`, `DELETE`, `PUT .../questions/reorder` (L1: title, statement, points, languages, starter code, test cases with `hidden` flag)
- `POST /api/teacher/exams/{id}/challenges` etc. (L2: name, category, difficulty, points, description, flag, case sensitivity, max attempts, hints with cost, lab template, port)
- `PUT /api/teacher/exams/{id}/schedule` (opens, closes, duration minutes, timezone, group or student list, allow resume, results release policy, monitoring on/off)
- `POST /api/teacher/exams/{id}/publish` with server validation checklist (title, at least one question, points total, schedule valid)
- `GET /api/teacher/exams/{id}/progress` (live table from the session progress view: question, progress, last save, status, needs-attention)
- `POST /api/teacher/exams/{id}/extend` (add minutes for all), `POST /api/teacher/exams/{id}/end`
- `GET /api/teacher/exams/{id}/submissions?filter=`, `GET .../submissions/{sid}`, `PUT .../submissions/{sid}/grade` (score per question, feedback)
- `POST /api/teacher/exams/{id}/release-results`, `GET .../stats` (average, highest, pass rate, distribution)

**Student**
- `GET /api/student/exams` (status per exam: upcoming, open, in progress, submitted, result released, missed)
- `GET /api/student/exams/{id}` (instructions, rules, duration)
- `POST /api/student/exams/{id}/start` (idempotent; creates the session; returns server end time), `GET /api/student/sessions/{sid}` (resume: questions without hidden data, saved answers, remaining seconds)
- `PUT /api/student/sessions/{sid}/answers/{qid}` (autosave draft), `POST .../answers/{qid}/submit`
- `POST /api/student/sessions/{sid}/challenges/{cid}/flag` (returns correct or incorrect and attempts left)
- `GET /api/student/sessions/{sid}/lab` (lab status and WireGuard config download), `POST .../lab/reset`
- `POST /api/student/sessions/{sid}/finish`
- `GET /api/student/results/{examId}` (only after release)
- `POST /api/student/sessions/{sid}/events` (monitoring events, only if enabled)

Rules:
- Auto-finish: a scheduled job (or lazy check on every read/write) closes sessions whose time is up and submits what was saved.
- Use DTOs, never expose entities. Consistent error JSON: `{ "code", "message", "fieldErrors": { } }`.
- Pagination on lists. Index the columns you filter on.
- OpenAPI docs via springdoc.
- Seed data profile (`dev`): one admin, one teacher, five students, one L1 exam and one L2 exam. Seed passwords documented in README only for dev.

## 5. Frontend work

Use the framework already in the repo (inspect first). Use TypeScript, a typed API client, route guards by role, and a global handler for 401 and for `SESSION_ENDED`. State: server state with React Query (or equivalent), form state with a form library. No UI kit is required; implement the design tokens below with CSS variables.

### 5.1 Design language (implement exactly)

Warm, calm, high-readability. Cream surfaces, deep teal for actions, DM Sans (UI) and DM Mono (timer, code, IDs).

| Token | Value | Use |
|---|---|---|
| `--bg` | `#F7F4EE` | Page background |
| `--surface` | `#FFFFFF` | Cards, bars |
| `--line` | `#DCD4C3` | Borders |
| `--field` | `#9C927D` | Input borders |
| `--ink` | `#1F2A28` | Text |
| `--muted` | `#4A5754` | Secondary text |
| `--teal` | `#0F6B63` | Primary action, focus |
| `--teal-deep` | `#0B4F49` | Auth panel, strong accents |
| `--tint` | `#E5F3F1` | Selected |
| `--sand` | `#E6DFD1` | Chips, progress tracks |
| `--ok` / `--ok-bg` | `#14632F` / `#DFF3E6` | Saved, passed, answered |
| `--warn` / `--warn-bg` | `#7A3B00` / `#FFE9CF` | Under 10 minutes, flagged, to grade |
| `--danger` / `--danger-bg` | `#A12020` / `#FBE4E2` | Errors, under 1 minute |
| `--code-bg` / `--code-fg` | `#14211F` / `#E4F0EC` | Code editor |

- Radius: fields 8px, buttons 10px, cards 14px. Spacing on an 8px grid. Buttons are 48px high (44px dense). Every touch target is at least 44px.
- Type: page heading 32/700, section 20/700, body 16/400, secondary 14/500, timer 40/500 DM Mono with tabular numbers.
- Buttons: primary (teal fill, white text), secondary (teal outline), neutral (white, field border), danger, disabled. Focus ring: 3px teal with 2px offset on every focusable element.
- Chips for status: Answered/ok, Current/info, Open/neutral, Flagged/warn, Not answered/danger, Draft/neutral, Live/ok, Scheduled/info, To grade/warn.
- Never convey state by colour alone: always include a text label or icon.

### 5.2 Layout shells
- **Auth**: split screen. Left deep-teal panel with the brand and tagline "Timed exams, calmly run." Right: tabs "Sign in" and "Create student account".
- **Student**: top bar (brand, nav "My exams" and "Results", user name, Sign out), content max-width 1200.
- **Exam focus mode** (student, during an exam): no site navigation. Only a top bar with exam title, large timer, save status, and Finish. Question rail on the left (L1) or challenge list (L2).
- **Teacher and Admin**: left sidebar 244px (white, selected item has a 4px teal left border and tint background), content padding 32px 40px. Sidebars stack above 1000px width. Tables scroll inside their card.
- Mobile: students must be able to sign in, see exams and answer a coding question on a 390px-wide phone (bottom action bar with Run, Save, Submit; question numbers as a row of 44px buttons).

### 5.3 Pages and routes

**Public**
- `/login`: username and password, show-password toggle, inline error "Wrong username or password…", teacher/admin note.
- `/register`: full name, username (shows "already taken" error), password with live rules checklist (8+ chars, one number, match), confirm password. Always creates a student. Helper text says so.
- `/session-expired`: explains that saved work is kept and the timer kept running; button returns to the previous page.

**Student** (`/student/...`)
- `/exams`: banner for the in-progress exam (timer and "Resume exam"), filter tabs (All, Open now, Upcoming, Submitted, Results), exam cards with status chip and a single clear action (Start, Not open yet, Results pending, View details, Closed).
- `/exams/:id`: "Before you start" with format, duration, question count, rules list, required "I have read the rules" checkbox, setup check (connection, browser), big "Start exam" button, only once.
- `/exams/:id/take` (L1): top bar (timer, save status, Finish). Left rail with question buttons labeled Answered / Current / Open / Flagged. Centre: problem statement, examples, "Flag for review". Right: editor tab (file name), language select, code editor, last test run area, buttons Run tests, Save draft, Submit answer. Autosave every 10 seconds and on blur; show Saving, Saved with time, or "Not saved, retrying". Keyboard: Ctrl+S save, Ctrl+Enter run.
- `/exams/:id/take` (L2): top bar with timer, score and End exam. Left list of challenges with points and solved state. Centre: challenge description, flag input (`SUPNUM{...}`), inline result and attempts left, hint with cost and a "Reveal hint" button. Right: lab status, target address, VPN name, handshake, "Download WireGuard config", "Reset my lab", short connect steps.
- Finish dialog page: table of questions with status, warning for unanswered or flagged, buttons "Go back to exam" and "Yes, finish and submit".
- Timer behaviour: normal; under 10 minutes the timer box turns warning style and a banner appears; under 1 minute danger style. Announce at 10, 5 and 1 minutes through an `aria-live` region (not every second). When time is up, show "Time is up" and the submitted summary.
- `/exams/:id/submitted`: receipt with id, answered count, time.
- `/results` and `/results/:examId`: total, per-question score, feedback, optional class average. Only for released results.

**Teacher** (`/teacher/...`)
- `/dashboard`: stat cards (Live now, To grade, Scheduled, Drafts), live exam card with timer and counts, needs-grading list, upcoming table, New exam button.
- `/exams`: search, filters (format, status), table (title, format, group, starts, status chip, students, result, Open).
- Exam builder, four steps with a stepper: **Details** (title, format radio cards L1 or L2, duration, group, instructions); **Questions** (L1: ordered list with up/down buttons and drag, editor with title, points, statement, allowed languages, time limit, starter code, test cases table with Visible/Hidden; L2: challenge editor with category, difficulty, points, flag masked, matching mode, max attempts, hints with cost, lab template, port, per-student lab and WireGuard checkboxes); **Schedule and access** (opens, closes, duration, timezone, group plus extra students, resume allowed, show points, record monitoring events, release policy); **Review and publish** (checklist with OK or Check chips, Publish, Preview as student). Auto-save drafts and show "Draft saved HH:MM".
- `/exams/:id/live`: stat cards, countdown, search and filter, "+ Add 10 min", "End exam for all", table (student, question, progress bar, last save, status). Highlight rows needing attention (no save for 30+ minutes). Poll every 5 seconds or use SSE.
- `/submissions`: exam and status filters, search, matrix per student (Q1 to Qn scores or "To grade"), totals, CSV export.
- `/submissions/:id`: student list on the left, code view, test results, score and feedback fields, buttons Save grade and next, Skip.
- `/exams/:id/results`: stats, score distribution bars, "Release to N students" with checkboxes (show feedback, show class average), confirmation.

**Admin** (`/admin/...`)
- `/users`: search, role and status filters, table with avatar, username, role chip, status chip, last sign-in, Edit; "Add user".
- `/users/:id`: full name, username, role select, active checkbox, reset password, disable account (danger zone with confirmation).

**System states**: empty states (no exams), 404, no access (403), offline banner "Connection lost, your answers are kept on this device", extension banner "Your teacher added 10 minutes".

### 5.4 Behaviour details
- Offline-safe answers: keep the draft in `localStorage` keyed by session and question, sync when online, resolve conflicts by latest `updatedAt` from the server.
- Disable Submit while a save is in flight. Confirm Submit on L1 questions only when the answer is empty.
- After a successful submit show "Submitted" and keep the question readable but locked.
- Show remaining time from the server's end time minus a measured clock offset.
- Avoid layout shift when status chips change.

## 6. Accessibility (WCAG 2.1 AA)
- Real `<button>`, `<a>`, `<input>` with `<label>`. Icon-only buttons have `aria-label`.
- Text contrast at least 4.5:1 (use the tokens above, they pass).
- Full keyboard use for the exam screens. Visible focus. Skip link to main content.
- Timer has `role="timer"`; save status has `role="status"`; form errors use `role="alert"` and are linked with `aria-describedby`.
- Question rail uses `aria-current="true"` for the current item and labels like "Question 3, flagged".
- Respect `prefers-reduced-motion`.

## 7. Testing and quality
- Backend: unit tests for services, integration tests with Testcontainers (MySQL) for auth, role restrictions, registration forcing STUDENT, session start idempotency, server-side timer enforcement, flag check (no flag leakage), ownership checks.
- Frontend: component tests for the timer, autosave status, question rail, and forms; end-to-end test (Playwright) for the core flow:
  1. Teacher signs in, creates an L1 exam with two questions, schedules it, publishes.
  2. Student registers (or uses a seed student), starts the exam, edits an answer, sees "Saved", submits.
  3. Teacher opens Live progress, sees the student, opens the submission, gives a score and feedback, releases results.
  4. Student sees the result.
- Add a negative test: a student calling a teacher endpoint gets 403; registering with `role: "TEACHER"` still creates a STUDENT.
- Lint and format both projects. CI-ready scripts in README: `docker compose up`, run tests, run e2e.

## 8. Deliverables
- Working app via `docker compose up` (API, MySQL, frontend).
- Migrations and seed data (dev profile only).
- `README.md` (setup, env vars, seed accounts, how to run tests), `docs/ANALYSIS.md`, `docs/API.md` (or OpenAPI), `docs/DECISIONS.md` (code runner stub, lab stub, timer design).
- A final checklist mapping each requirement in this prompt to the code and test that covers it.

## 9. Phases (stop and report after each)
1. **Analysis and foundations**: docs/ANALYSIS.md, tokens and base components, API client, auth, student-only registration, role guards, login and register pages.
2. **Teacher builds**: exam CRUD, builder (L1 and L2), schedule, publish, dashboard and exams list.
3. **Student takes**: exam list, start and resume, L1 workspace with autosave, server timer, submit, finish, submitted page.
4. **Teacher reviews**: live progress, submissions list, review and grade, release results, student results page.
5. **L2 CTF and admin**: challenge flow with flags and attempts, lab and WireGuard stubs, admin users pages.
6. **Hardening**: accessibility pass, mobile layouts, error states, tests, README.

## 10. Do not
- Do not run student code on the API host.
- Do not return flags, hidden tests or other students' data to students.
- Do not trust the client clock or client-provided role.
- Do not add libraries without a one-line reason in `docs/DECISIONS.md`.
- Do not change the existing login and register contracts in a breaking way; extend them.
