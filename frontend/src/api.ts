export type Role = "STUDENT" | "TEACHER" | "ADMIN";

export interface Account {
  userId: string;
  username: string;
  fullName: string;
  role: Role;
  passwordChangeRequired?: boolean;
}

export type AuthResponse = Pick<Account, "userId" | "username" | "role"> & { token: string };
export type Login = { username: string; password: string };
export type Registration = Login & { fullName: string };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

export class ApiClient {
  constructor(
    private readonly getToken: () => string | null,
    private readonly onError: (error: ApiError) => void,
    private readonly send: typeof fetch = (...args) => fetch(...args),
  ) {}

  login(values: Login): Promise<AuthResponse> {
    return this.request("/api/auth/login", "POST", values, false);
  }

  register(values: Registration): Promise<AuthResponse> {
    const { username, fullName, password } = values;
    return this.request("/api/auth/register", "POST", { username, fullName, password }, false);
  }

  me(): Promise<Account> {
    return this.request("/api/auth/me");
  }

  changeTemporaryPassword(password: string): Promise<AuthResponse> {
    return this.request("/api/auth/password", "POST", { password });
  }

  async request<T>(path: `/api/${string}`, method = "GET", body?: unknown, authenticated = true): Promise<T> {
    const headers = new Headers({ Accept: "application/json" });
    const token = authenticated ? this.getToken() : null;
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (body !== undefined) headers.set("Content-Type", "application/json");

    let response: Response;
    try {
      response = await this.send(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new ApiError(0, "NETWORK_ERROR", "Could not connect. Check your connection and try again.");
    }
    if (response.status === 204) return undefined as T;
    const payload = await response.json().catch(() => null);
    if (response.ok && payload !== null) return payload as T;

    const error = new ApiError(
      response.status,
      typeof payload?.code === "string" ? payload.code : "REQUEST_FAILED",
      typeof payload?.message === "string" ? payload.message : "Could not complete the request. Try again.",
      payload?.fieldErrors && typeof payload.fieldErrors === "object" ? payload.fieldErrors : {},
    );
    if (authenticated && (error.status === 401 || error.code === "SESSION_ENDED")) this.onError(error);
    throw error;
  }
}
