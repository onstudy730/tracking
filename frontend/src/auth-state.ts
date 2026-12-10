import { ApiClient, type Account, type Role } from "./api.js";

export const defaultRoute: Record<Role, string> = {
  STUDENT: "/student/exams",
  TEACHER: "/teacher/dashboard",
  ADMIN: "/admin/users",
};

export function requiredRole(path: string): Role | undefined {
  if (!/^\/(student|teacher|admin)(?:\/|$)/.test(path)) return undefined;
  switch (path.split("/")[1]) {
    case "student": return "STUDENT";
    case "teacher": return "TEACHER";
    case "admin": return "ADMIN";
    default: return undefined;
  }
}

export function canVisit(role: Role, path: string): boolean {
  const required = requiredRole(path);
  return required === role || (role === "ADMIN" && required === "TEACHER");
}

export function nextRoute(role: Role, saved: string | null): string {
  return saved && canVisit(role, saved) ? saved : defaultRoute[role];
}

export class AuthState {
  private static readonly tokenKey = "supnum.access";
  private static readonly returnKey = "supnum.return";
  private identity: Promise<Account> | undefined;

  constructor(private readonly storage: Storage) {}

  token(): string | null {
    return this.storage.getItem(AuthState.tokenKey);
  }

  signIn(token: string): void {
    this.identity = undefined;
    this.storage.setItem(AuthState.tokenKey, token);
  }

  signOut(): void {
    this.clearToken();
    this.storage.removeItem(AuthState.returnKey);
  }

  expire(path: string): void {
    this.clearToken();
    this.rememberReturnPath(path);
  }

  rememberReturnPath(path: string): void {
    if (requiredRole(path)) this.storage.setItem(AuthState.returnKey, path);
  }

  takeReturnPath(): string | null {
    const path = this.storage.getItem(AuthState.returnKey);
    this.storage.removeItem(AuthState.returnKey);
    return path;
  }

  account(api: ApiClient): Promise<Account> {
    this.identity ??= api.me().catch((error: unknown) => {
      this.identity = undefined;
      throw error;
    });
    return this.identity;
  }

  private clearToken(): void {
    this.identity = undefined;
    this.storage.removeItem(AuthState.tokenKey);
  }
}
