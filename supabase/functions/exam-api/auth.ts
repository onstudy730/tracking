import {
  type Account, accountView, ApiError, authAdmin, authenticate, db, objectBody, publicAuth,
  string, tokenClaims, validPassword,
} from "./core.ts";

const invalidCredentials = () => new ApiError(401, "INVALID_CREDENTIALS", "Invalid username or password.");

async function limit(request: Request, operation: string, username: string): Promise<void> {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "unknown";
  const buckets = [`${operation}:address:${forwarded}`, `${operation}:username:${username}`];
  const counts = await db<{ attempts: number }[]>`
    insert into exam_platform.auth_rate_limit as rate (bucket, attempts, reset_at)
    select unnest(${buckets}::text[]), 1, now() + interval '15 minutes'
    on conflict (bucket) do update set
      attempts = case when rate.reset_at <= now() then 1 else rate.attempts + 1 end,
      reset_at = case when rate.reset_at <= now() then excluded.reset_at else rate.reset_at end
    returning attempts
  `;
  if (counts.some(({ attempts }) => attempts > 20)) {
    throw new ApiError(429, "TOO_MANY_REQUESTS", "Try again in 15 minutes.");
  }
}

async function signIn(account: Account, email: string, password: string) {
  const { data, error } = await publicAuth().signInWithPassword({ email, password });
  if (error || !data.session || data.user?.id !== account.id || !account.active) throw invalidCredentials();
  const token = data.session.access_token;
  const claims = tokenClaims(token);
  const [granted] = await db.begin(async (tx) => {
    const allowed = await tx<{ id: string }[]>`
      insert into exam_platform.api_session (id, account_id, session_version, expires_at)
      select ${claims.session_id}, a.id, a.session_version, to_timestamp(${claims.exp})
      from exam_platform.account a
      where a.id = ${account.id} and a.active and a.session_version = ${account.session_version}
      returning id
    `;
    if (allowed.length) {
      await tx`update exam_platform.account set last_sign_in_at = now() where id = ${account.id}`;
    }
    return allowed;
  });
  if (!granted) throw invalidCredentials();
  return { ...accountView(account), token };
}

async function register(request: Request) {
  const body = await objectBody(request);
  const username = string(body.username).trim();
  const fullName = string(body.fullName).trim();
  const password = string(body.password);
  if (!/^[a-z0-9._]{3,32}$/.test(username) || fullName.length < 2 || fullName.length > 100 || !validPassword(password)) {
    throw new ApiError(400, "VALIDATION_FAILED", "Check username, full name, and password.");
  }
  await limit(request, "register", username);
  const [existing] = await db`select id from exam_platform.account where lower(username) = ${username}`;
  if (existing) throw duplicate();
  const email = `${crypto.randomUUID()}@accounts.supnum.invalid`;
  const { data, error } = await authAdmin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new ApiError(502, "AUTH_UNAVAILABLE", "Could not create the account.");
  let account: Account;
  try {
    [account] = await db<Account[]>`
      insert into exam_platform.account (id, username, full_name)
      values (${data.user.id}, ${username}, ${fullName}) returning *
    `;
  } catch (cause) {
    await authAdmin.deleteUser(data.user.id);
    if (typeof cause === "object" && cause && "code" in cause && cause.code === "23505") throw duplicate();
    throw cause;
  }
  return signIn(account, email, password);
}

function duplicate() {
  return new ApiError(409, "VALIDATION_FAILED", "Username already taken.", { username: "Username already taken" });
}

async function login(request: Request) {
  const body = await objectBody(request);
  const username = string(body.username).trim().toLowerCase();
  const password = string(body.password);
  if (!username || username.length > 64 || !password || new TextEncoder().encode(password).length > 72) {
    throw invalidCredentials();
  }
  await limit(request, "login", username);
  const [account] = await db<(Account & { email: string })[]>`
    select a.*, u.email from exam_platform.account a join auth.users u on u.id = a.id
    where lower(a.username) = ${username}
  `;
  if (!account?.active) throw invalidCredentials();
  return signIn(account, account.email, password);
}

async function changePassword(request: Request) {
  const account = await authenticate(request);
  if (!account.password_change_required) {
    throw new ApiError(403, "FORBIDDEN", "No temporary password change is pending.");
  }
  const password = string((await objectBody(request)).password);
  if (!validPassword(password)) throw new ApiError(400, "VALIDATION_FAILED", "Choose a stronger password.");
  const updated = await db.begin(async (tx) => {
    const [locked] = await tx<(Account & { email: string })[]>`
      select a.*, u.email from exam_platform.account a join auth.users u on u.id = a.id
      where a.id = ${account.id} for update of a
    `;
    if (!locked?.active || !locked.password_change_required || locked.session_version !== account.session_version) {
      throw new ApiError(401, "SESSION_EXPIRED", "Sign in again to continue.");
    }
    const { error } = await authAdmin.updateUserById(account.id, { password });
    if (error) throw new ApiError(502, "AUTH_UNAVAILABLE", "Could not change the password.");
    const [fresh] = await tx<Account[]>`
      update exam_platform.account set password_change_required = false, session_version = session_version + 1
      where id = ${account.id} returning *
    `;
    await tx`delete from exam_platform.api_session where account_id = ${account.id}`;
    return { ...fresh, email: locked.email };
  });
  return signIn(updated, updated.email, password);
}

export async function authRoute(request: Request, action: string): Promise<Response> {
  if (action === "me" && request.method === "GET") return Response.json(accountView(await authenticate(request)));
  if (request.method === "POST") {
    if (action === "login") return Response.json(await login(request));
    if (action === "register") return Response.json(await register(request), { status: 201 });
    if (action === "password") return Response.json(await changePassword(request));
  }
  throw new ApiError(404, "NOT_FOUND", "Page not found.");
}
