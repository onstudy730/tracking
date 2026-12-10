import { type Account, ApiError, authAdmin, db, objectBody, requireRole, type Role, string } from "./core.ts";

type DirectoryRow = Account & { last_sign_in_at: Date | null };

const notFound = () => new ApiError(404, "USER_NOT_FOUND", "This account could not be found.");
const selfAccess = () => new ApiError(409, "SELF_ACCESS", "Keep your own administrator account active and assigned to Admin.");
const duplicate = () => new ApiError(409, "USERNAME_TAKEN", "Choose a different username.", {
  username: "This username is already taken.",
});

function view(row: DirectoryRow) {
  return {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    role: row.role,
    active: row.active,
    lastSignInAt: row.last_sign_in_at,
  };
}

function issuePassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return `${btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_")}8`;
}

async function fields(request: Request) {
  const input = await objectBody(request);
  const username = string(input.username).trim();
  const fullName = string(input.fullName).trim();
  const role = input.role as Role;
  const active = input.active;
  if (!/^[a-zA-Z0-9._@+-]{3,64}$/.test(username) || !fullName || fullName.length > 128 ||
      !["STUDENT", "TEACHER", "ADMIN"].includes(role) || typeof active !== "boolean") {
    throw new ApiError(400, "VALIDATION_FAILED", "Check full name, username, role, and account status.");
  }
  return { username, fullName, role, active };
}

async function create(request: Request) {
  const { username, fullName, role, active } = await fields(request);
  const [existing] = await db`select id from exam_platform.account where lower(username) = lower(${username})`;
  if (existing) throw duplicate();
  const temporaryPassword = issuePassword();
  const email = `${crypto.randomUUID()}@accounts.supnum.invalid`;
  const { data, error } = await authAdmin.createUser({
    email, password: temporaryPassword, email_confirm: true,
  });
  if (error || !data.user) throw new ApiError(502, "AUTH_UNAVAILABLE", "Could not create the account.");
  try {
    const [created] = await db<DirectoryRow[]>`
      insert into exam_platform.account (id, username, full_name, role, active, password_change_required)
      values (${data.user.id}, ${username}, ${fullName}, ${role}, ${active}, true) returning *
    `;
    return { user: view(created), temporaryPassword };
  } catch (cause) {
    await authAdmin.deleteUser(data.user.id);
    if (typeof cause === "object" && cause && "code" in cause && cause.code === "23505") throw duplicate();
    throw cause;
  }
}

async function edit(request: Request, administrator: Account, id: string) {
  const { username, fullName, role, active } = await fields(request);
  if (administrator.id === id && (!active || role !== "ADMIN")) throw selfAccess();
  try {
    const [updated] = await db<DirectoryRow[]>`
      update exam_platform.account set
        session_version = case when username <> ${username} or role <> ${role} or active <> ${active}
          then session_version + 1 else session_version end,
        username = ${username}, full_name = ${fullName}, role = ${role}, active = ${active}
      where id = ${id} returning *
    `;
    if (!updated) throw notFound();
    return view(updated);
  } catch (cause) {
    if (typeof cause === "object" && cause && "code" in cause && cause.code === "23505") throw duplicate();
    throw cause;
  }
}

async function resetPassword(id: string) {
  const temporaryPassword = issuePassword();
  return db.begin(async (tx) => {
    const [account] = await tx<DirectoryRow[]>`select * from exam_platform.account where id = ${id} for update`;
    if (!account) throw notFound();
    // "none" lifts a GoTrue ban placed on an inactive imported account. The
    // application's active flag still denies login until an admin enables it.
    const { error } = await authAdmin.updateUserById(id, { password: temporaryPassword, ban_duration: "none" });
    if (error) throw new ApiError(502, "AUTH_UNAVAILABLE", "Could not reset the password.");
    const [updated] = await tx<DirectoryRow[]>`
      update exam_platform.account set password_change_required = true, session_version = session_version + 1
      where id = ${id} returning *
    `;
    await tx`delete from exam_platform.api_session where account_id = ${id}`;
    return { user: view(updated), temporaryPassword };
  });
}

export async function adminRoute(request: Request, administrator: Account, id?: string, action?: string) {
  requireRole(administrator, "ADMIN");
  if (!id && request.method === "GET") {
    const rows = await db<DirectoryRow[]>`select * from exam_platform.account order by lower(full_name), lower(username)`;
    return Response.json(rows.map(view));
  }
  if (!id && request.method === "POST") return Response.json(await create(request), { status: 201 });
  if (id && !action && request.method === "GET") {
    const [row] = await db<DirectoryRow[]>`select * from exam_platform.account where id = ${id}`;
    if (!row) throw notFound();
    return Response.json(view(row));
  }
  if (id && !action && request.method === "PUT") return Response.json(await edit(request, administrator, id));
  if (id && request.method === "POST") {
    if (administrator.id === id) throw selfAccess();
    if (action === "reset-password") return Response.json(await resetPassword(id));
    if (action === "disable") {
      const [row] = await db<DirectoryRow[]>`
        update exam_platform.account set active = false, session_version = session_version + (active::int)
        where id = ${id} returning *
      `;
      if (!row) throw notFound();
      return Response.json(view(row));
    }
  }
  throw new ApiError(404, "NOT_FOUND", "Page not found.");
}
