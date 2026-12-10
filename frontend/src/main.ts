import { ApiClient, ApiError, type Account, type Role } from "./api.js";
import { AuthState, canVisit, nextRoute, requiredRole } from "./auth-state.js";
import { bindForm, formValues, passwordRules, validateLogin, validateRegistration } from "./forms.js";
import { enterPaper, icon, renderPaperIcons } from "./paper.js";
import { showUserDirectory, showUserEditor, usersPath } from "./admin-users.js";
import {
  showExamBuilder, showLive, showReview, showSubmissions, showTeacherDashboard, showTeacherExams, showTeacherResults,
} from "./teacher.js";
import {
  showFinish, showPreflight, showReceipt, showStudentExams, showStudentResult, showStudentResults, showWorkspace as showStudentExam,
} from "./student.js";

const state = new AuthState(window.sessionStorage);
const path = window.location.pathname;
const api = new ApiClient(() => state.token(), (error) => {
  if (error.status === 401) {
    state.expire(path);
    window.location.replace("/session-expired");
  } else if (error.code === "SESSION_ENDED") {
    const banner = document.getElementById("exam-ended");
    if (banner) banner.hidden = false;
    window.dispatchEvent(new CustomEvent("supnum:exam-ended", { detail: error }));
  }
});

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const auth = byId("auth");
const workspace = byId("workspace");

function showNotice(title: string, message: string, linkTitle = "Sign in", href = "/login", marker = ""): void {
  auth.hidden = false;
  workspace.hidden = true;
  document.querySelector<HTMLAnchorElement>(".skip-link")!.href = "#main";
  auth.classList.add("auth-notice");
  const notice = byId("notice");
  const label = notice.querySelector<HTMLElement>(".notice-marker")!;
  label.textContent = marker;
  label.hidden = !marker;
  notice.querySelector("h1")!.textContent = title;
  notice.querySelector("p")!.textContent = message;
  const anchor = notice.querySelector("a")!;
  anchor.textContent = linkTitle;
  anchor.href = href;
  notice.hidden = false;
}

function showPasswordChange(): void {
  const form = byId<HTMLFormElement>("change-password");
  form.hidden = false;
  bindForm(form, (values) => {
    const password = values.password ?? "";
    const rules = passwordRules(password, values.confirmPassword ?? "");
    const errors: Record<string, string> = {};
    if (!rules.length || !rules.number) errors.password = "Use at least 8 characters and one number.";
    if (new TextEncoder().encode(password).length > 72) errors.password = "Use at most 72 UTF-8 bytes.";
    if (!rules.match) errors.confirmPassword = "Enter the same password again.";
    return errors;
  }, async (values) => {
    const session = await api.changeTemporaryPassword(values.password!);
    state.signIn(session.token);
    window.location.replace(nextRoute(session.role, state.takeReturnPath()));
  }, "Setting password…");
}

function showAuth(): void {
  byId("auth-forms").hidden = false;
  const login = byId<HTMLFormElement>("sign-in");
  const register = byId<HTMLFormElement>("register");
  login.hidden = path === "/register";
  register.hidden = !login.hidden;
  document.querySelector(`.auth-links a[href="${path}"]`)?.setAttribute("aria-current", "page");

  const toggle = document.querySelector<HTMLInputElement>("[data-toggle-password]")!;
  const password = byId<HTMLInputElement>("login-password");
  toggle.addEventListener("change", () => {
    password.type = toggle.checked ? "text" : "password";
  });
  register.addEventListener("input", () => {
    const values = formValues(register);
    const rules = passwordRules(values.password ?? "", values.confirmPassword ?? "");
    for (const [name, met] of Object.entries(rules)) {
      const item = register.querySelector<HTMLElement>(`[data-rule="${name}"]`)!;
      item.dataset.met = String(met);
      item.querySelector("span")!.textContent = met ? "Met" : "Not met";
    }
  });

  function enter(token: string, role: Role): void {
    state.signIn(token);
    window.location.assign(nextRoute(role, state.takeReturnPath()));
  }
  bindForm(login, validateLogin, async (values) => {
    try {
      const { token, role } = await api.login({ username: values.username!.trim(), password: values.password! });
      enter(token, role);
    } catch (error) {
      if (error instanceof ApiError && error.code === "INVALID_CREDENTIALS") {
        throw new ApiError(error.status, error.code, error.message, { password: error.message });
      }
      throw error;
    }
  }, "Signing in…");
  bindForm(register, validateRegistration, async (values) => {
    const username = values.username!;
    try {
      const { token, role } = await api.register({ username, fullName: values.fullName!.trim(), password: values.password! });
      enter(token, role);
    } catch (error) {
      if (error instanceof ApiError && error.fields.username === "Username already taken") {
        const stem = username.slice(0, 31);
        const alternative = stem + (username === `${stem}2` ? "3" : "2");
        throw new ApiError(error.status, error.code, error.message, { username: `This username is already taken. Try ${alternative}.` });
      }
      throw error;
    }
  }, "Creating account…");
}

const navigation: Record<Role, [string, string, string][]> = {
  STUDENT: [["/student/exams", "My exams", "FileText"], ["/student/results", "Results", "Award"]],
  TEACHER: [["/teacher/dashboard", "Dashboard", "LayoutDashboard"], ["/teacher/exams", "Exams", "FileText"], ["/teacher/submissions", "Submissions", "Inbox"]],
  ADMIN: [[usersPath, "Users", "Users"], ["/teacher/dashboard", "Teacher dashboard", "LayoutDashboard"]],
};

function activePath(href: string): boolean {
  if (href === usersPath) return path === usersPath || path.startsWith(`${usersPath}/`);
  if (href === "/teacher/exams") return path === href || path.startsWith(`${href}/`);
  if (href === "/teacher/submissions") return path === href || path.startsWith(`${href}/`);
  return path === href;
}

function showWorkspace(account: Account): HTMLElement {
  auth.hidden = true;
  workspace.hidden = false;
  const section = requiredRole(path);
  workspace.dataset.layout = section === "STUDENT" ? "student" : section === "TEACHER" ? "teacher" : "staff";
  const brand = workspace.querySelector<HTMLAnchorElement>(".workspace-brand")!;
  brand.href = nextRoute(account.role, null);
  byId("workspace-brand-name").textContent = section === "TEACHER" ? "SUPNUM Teach" : section === "ADMIN" ? "SUPNUM Admin" : "SUPNUM";
  document.querySelector<HTMLAnchorElement>(".skip-link")!.href = "#workspace-main";
  byId("user-name").textContent = account.fullName;
  byId("user-initials").textContent = account.fullName.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase();
  const userRole = byId("user-role");
  userRole.textContent = { ADMIN: "Administrator", TEACHER: "Teacher", STUDENT: "Student" }[account.role];
  userRole.hidden = section === "STUDENT";
  const nav = workspace.querySelector("nav")!;
  nav.replaceChildren();
  for (const [href, title, symbol] of navigation[account.role]) {
    if (!canVisit(account.role, href)) continue;
    const link = document.createElement("a");
    link.href = href;
    link.innerHTML = icon(symbol);
    link.append(title);
    if (activePath(href)) link.setAttribute("aria-current", "page");
    nav.append(link);
  }
  byId("sign-out").addEventListener("click", () => {
    state.signOut();
    window.location.assign("/login");
  });
  return byId("workspace-main");
}

function segment(index: number): string {
  return decodeURIComponent(path.split("/")[index] ?? "");
}

async function render(account: Account): Promise<boolean> {
  const main = showWorkspace(account);
  const examId = segment(3);
  const sessionId = segment(4);

  if (path === usersPath) await showUserDirectory(main, api);
  else if (path === `${usersPath}/new`) await showUserEditor(main, api, null, account.userId);
  else if (/^\/admin\/users\/[^/]+\/edit$/.test(path)) await showUserEditor(main, api, segment(3), account.userId);
  else if (path === "/teacher/dashboard") await showTeacherDashboard(main, api, account);
  else if (path === "/teacher/exams") await showTeacherExams(main, api);
  else if (path === "/teacher/exams/new") await showExamBuilder(main, api, null);
  else if (/^\/teacher\/exams\/[^/]+\/edit$/.test(path)) await showExamBuilder(main, api, examId);
  else if (/^\/teacher\/exams\/[^/]+\/live$/.test(path)) await showLive(main, api, examId);
  else if (/^\/teacher\/exams\/[^/]+\/results$/.test(path)) await showTeacherResults(main, api, examId);
  else if (path === "/teacher/submissions") await showSubmissions(main, api, null);
  else if (/^\/teacher\/submissions\/[^/]+$/.test(path)) await showSubmissions(main, api, examId);
  else if (/^\/teacher\/submissions\/[^/]+\/[^/]+$/.test(path)) await showReview(main, api, examId, sessionId);
  else if (path === "/student/exams") await showStudentExams(main, api);
  else if (/^\/student\/exams\/[^/]+$/.test(path)) await showPreflight(main, api, examId);
  else if (/^\/student\/exams\/[^/]+\/take$/.test(path)) await showStudentExam(main, api, examId);
  else if (/^\/student\/exams\/[^/]+\/finish$/.test(path)) {
    await showFinish(main, api, examId, new URLSearchParams(window.location.search).get("session") ?? "");
  } else if (/^\/student\/exams\/[^/]+\/submitted$/.test(path)) {
    await showReceipt(main, api, examId, new URLSearchParams(window.location.search).get("session") ?? "");
  } else if (path === "/student/results") await showStudentResults(main, api);
  else if (/^\/student\/results\/[^/]+$/.test(path)) await showStudentResult(main, api, examId);
  else return false;
  return true;
}

async function start(): Promise<void> {
  if (path === "/session-expired") {
    state.expire(path);
    showNotice("Please sign in again", "Your session expired. Sign in to return to your workspace.", "Sign in", "/login", "Session expired");
    return;
  }
  if (path === "/") {
    window.location.replace("/login");
    return;
  }
  if (path === "/login" || path === "/register") {
    showAuth();
    enterPaper(auth);
    return;
  }
  const heading: Record<string, string> = {
    "/student": "/student/exams",
    "/teacher": "/teacher/dashboard",
    "/admin": usersPath,
  };
  if (heading[path]) {
    window.location.replace(heading[path]);
    return;
  }
  const changingPassword = path === "/change-password";
  if (!requiredRole(path) && !changingPassword) {
    showNotice("Page not found", "Check the address or return to sign in.", "Sign in", "/login", "404");
    return;
  }
  if (!state.token()) {
    state.expire(path);
    window.location.replace("/login");
    return;
  }
  try {
    const account = await state.account(api);
    if (account.passwordChangeRequired) {
      if (changingPassword) showPasswordChange();
      else {
        state.rememberReturnPath(path);
        window.location.replace("/change-password");
      }
      return;
    }
    if (changingPassword) {
      window.location.replace(nextRoute(account.role, state.takeReturnPath()));
      return;
    }
    if (!canVisit(account.role, path)) {
      showNotice("No access", "Your account does not have access to this page.", "Go to your workspace", nextRoute(account.role, null));
      return;
    }
    if (!(await render(account))) {
      showNotice("Page not found", "Check the address or return to your workspace.", "Go to your workspace", nextRoute(account.role, null), "404");
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return;
    if (error instanceof ApiError && error.code === "USER_NOT_FOUND") {
      showNotice("User not found", error.message, "Back to users", usersPath, "404");
    } else showNotice("Could not load your workspace", "Check your connection and try again.", "Try again", path);
  }
}

renderPaperIcons();
void start();
