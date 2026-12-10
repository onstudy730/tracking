import postgres from "npm:postgres@3.4.7";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing environment setting: ${name}`);
  return value;
}

export const db = postgres(env("SUPABASE_DB_URL"), {
  max: 1,
  prepare: false,
  idle_timeout: 5,
  connect_timeout: 8,
});

const supabaseUrl = env("SUPABASE_URL");
const auth = { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false };
export const authAdmin = createClient(supabaseUrl, env("SUPABASE_SERVICE_ROLE_KEY"), { auth }).auth.admin;
export const publicAuth = () => createClient(supabaseUrl, env("SUPABASE_ANON_KEY"), { auth }).auth;

export type Role = "STUDENT" | "TEACHER" | "ADMIN";
export type Account = {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  active: boolean;
  password_change_required: boolean;
  session_version: string;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
  }
}

export function accountView(account: Account) {
  return {
    userId: account.id,
    username: account.username,
    fullName: account.full_name,
    role: account.role,
    passwordChangeRequired: account.password_change_required,
  };
}

export async function objectBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "VALIDATION_FAILED", "Expected a JSON object.");
  }
  return body;
}

export function string(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function validPassword(password: string): boolean {
  return password.length >= 8 && /\d/.test(password) && new TextEncoder().encode(password).length <= 72;
}

export function tokenClaims(token: string): { session_id: string; exp: number } {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(payload));
    if (/^[0-9a-f-]{36}$/i.test(claims.session_id) && Number.isSafeInteger(claims.exp)) return claims;
  } catch {
    // Malformed token.
  }
  throw new ApiError(401, "SESSION_EXPIRED", "Sign in again to continue.");
}

export async function authenticate(request: Request): Promise<Account> {
  const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new ApiError(401, "AUTH_REQUIRED", "Sign in to continue.");
  const { data, error } = await publicAuth().getUser(token);
  if (error || !data.user) throw new ApiError(401, "SESSION_EXPIRED", "Sign in again to continue.");
  const claims = tokenClaims(token);
  const [account] = await db<Account[]>`
    select a.* from exam_platform.account a
    join exam_platform.api_session s on s.account_id = a.id and s.session_version = a.session_version
    where a.id = ${data.user.id} and a.active and s.id = ${claims.session_id} and s.expires_at > now()
  `;
  if (!account) throw new ApiError(401, "SESSION_EXPIRED", "Sign in again to continue.");
  return account;
}

export function requireRole(account: Account, ...roles: Role[]): void {
  if (account.password_change_required) {
    throw new ApiError(403, "PASSWORD_CHANGE_REQUIRED", "Replace your temporary password to continue.");
  }
  if (!roles.includes(account.role)) throw new ApiError(403, "FORBIDDEN", "You do not have access to this resource.");
}
