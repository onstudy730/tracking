# SUPNUM Exam Platform

## Phase 1 local setup

The frontend and API share the browser origin. MySQL and the API are available to the other Compose services on the internal network.

Create a local `.env` with a database password and a random JWT signing key. If a MySQL volume already exists, keep its existing database password.

```sh
cd ~/Desktop/tracking
if [ ! -e .env ]; then
  (umask 077; printf 'DB_PASSWORD=%s\nJWT_SECRET=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 32)" > .env)
fi
docker compose up --build -d
```

Open `http://localhost:8080/login` or `http://localhost:8080/register`. Public registration creates a student account.

## Demo walkthrough data

With the stack running, load clearly labelled demo accounts, exams, and attempts:

```sh
./scripts/seed-demo.sh
```

The script is development-only. It creates or refreshes:

| Account | Role | Password |
| --- | --- | --- |
| `demo.teacher` | Teacher | `Demo1234` |
| `demo.student` | Student | `Demo1234` |
| `demo.student2` | Student | `Demo1234` |
| `demo.admin` | Administrator | `Demo1234` |

It also creates a published L1 coding exam with three questions, a published L2 CTF exam with three benign challenges, an upcoming exam, and a draft. `demo.student` has graded and released results; `demo.student2` is left mid-exam so the live-progress, resume, and grading screens have data. Re-running the script replaces only the demo teacher's exams.

## Local settings

- `APP_PORT` defaults to 8080.
- `JWT_SECRET` requires at least 32 random bytes, or a hex-encoded random value. `DB_PASSWORD` and `JWT_SECRET` are required.
- The live app uses the Paper & Ink design. Set `SPRING_PROFILES_ACTIVE=dev` to also enable the original sample-data reference at `/prototypes/2`.
- When running Spring outside Compose, supply `DB_USERNAME`, `DB_PASSWORD`, `JWT_SECRET`, and any needed `SPRING_DATASOURCE_URL`. `FRONTEND_ORIGIN` is only needed for an explicitly cross-origin development client.

## Phase 1 checks

```sh
mvn verify
cd frontend
npm ci
npm run lint
npm test
```

See [the schema and feature audit](docs/ANALYSIS.md) and [implementation decisions](docs/DECISIONS.md). The original API status response is still available at `/` and `/health`.
