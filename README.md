# SUPNUM Exam Platform

## Hosted app

Open the [SUPNUM Exam Platform](https://tracking-zeta-lovat.vercel.app/login). The TypeScript frontend is hosted on Vercel. Supabase provides Postgres, Auth, and the `exam-api` Edge Function; production does not use the Spring or MySQL containers.

The web app uses usernames. Supabase Auth verifies passwords, while the Edge Function checks application roles and which exam records a user can access. Existing account and exam UUIDs were preserved in the move. The original demo accounts are disabled on the hosted app.

### Deploy changes

Link the repository to the intended Supabase project before deploying. Review pending migrations before applying them to a hosted database.

```sh
supabase migration list --remote
supabase migration up --remote
supabase functions deploy exam-api --use-api
vercel deploy frontend --prod --scope brahim-3088 --project tracking
```

The web client uses same-origin `/api` requests. `frontend/vercel.json` routes them to the hosted Edge Function; update that destination when deploying to a different Supabase project. The function verifies protected requests internally so the public sign-in and registration routes can accept unauthenticated requests. Do not expose the private `exam_platform` schema through the Supabase Data API.

Production deploys currently use the Vercel CLI. To enable deploys on GitHub pushes, connect the GitHub login in Vercel and import the repository with `frontend` as the root directory.

`scripts/migrate-mysql-to-supabase.py` is the one-time importer for the former Docker database. Without arguments it validates the source and prints counts. `--apply-to <project-ref>` imports into an empty app schema and refuses to overwrite an existing import.

## Legacy Docker setup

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
