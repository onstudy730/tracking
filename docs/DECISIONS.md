# Implementation decisions

## Phase 1

- Keep the existing Spring/MySQL stack and auth success JSON. The frontend starts as native HTML and TypeScript because the repository previously used browser-native prototypes and had no application framework.
- Add TypeScript 5.9.3 as a development dependency to compile and type-check the browser modules. The frontend uses a small typed form-state module with native controls and a same-origin typed client, so there are no new runtime libraries. The Phase 1 server-state store is limited to the current identity.
- Route the browser through the frontend container and reverse-proxy `/api/`, the status endpoint, and development previews. This keeps browser requests same-origin. Spring accepts an explicitly configured CORS origin only when necessary for a separate development setup.
- Existing database columns suffice for Phase 1. Keep schema validation enabled. Defer schema migrations for new exam and admin state to the phases that introduce those features.
- Access tokens last 15 minutes by default. Roles and identity are checked against the current account. The browser keeps the token in session storage for reloads within the tab and clears it on expiry or sign-out.
- Use a short, bounded in-memory login limiter in this single-API release. A multi-instance deployment needs a shared limiter.

## Auth screen design

- Visual direction. A quiet teal brand panel beside a cream reading surface and a single, white authentication form.
- Structure. Brand and requested tagline lead into the form mode, labeled fields, then one primary action. Mobile stacks the two panels.
- Interaction. Focus and submission feedback draw attention to the current action. The password checklist and errors update in place, and decorative motion respects reduced-motion settings.
