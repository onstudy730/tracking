import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiClient } from "../dist/assets/api.js";
import { AuthState, canVisit, nextRoute } from "../dist/assets/auth-state.js";
import { passwordRules, validateLogin, validateRegistration } from "../dist/assets/forms.js";

test("registration checks account fields and the BCrypt byte limit", () => {
  const valid = { fullName: "Student One", username: "student.one", password: "password1", confirmPassword: "password1" };
  assert.deepEqual(validateRegistration(valid), {});
  assert.ok(validateRegistration({ ...valid, fullName: " a ", username: "ABC" }).fullName);
  assert.ok(validateRegistration({ ...valid, username: "ABC" }).username);
  assert.ok(validateRegistration({ ...valid, password: "é".repeat(38) + "1" }).password);
  assert.ok(validateRegistration({ ...valid, confirmPassword: "different" }).confirmPassword);
  assert.deepEqual(passwordRules("password1", "password1"), { length: true, number: true, match: true });
  assert.deepEqual(Object.keys(validateLogin({})), ["username", "password"]);
});

test("role guards enforce namespaces and reject off-site return paths", () => {
  assert.equal(canVisit("STUDENT", "/teacher/dashboard"), false);
  assert.equal(canVisit("ADMIN", "/teacher/dashboard"), true);
  assert.equal(canVisit("ADMIN", "/student/exams"), false);
  assert.equal(nextRoute("STUDENT", "/student/results"), "/student/results");
  assert.equal(nextRoute("STUDENT", "//student/exams"), "/student/exams");
  assert.equal(nextRoute("TEACHER", "https://outside.example/teacher/dashboard"), "/teacher/dashboard");
  assert.equal(nextRoute("STUDENT", "x/student/exams"), "/student/exams");
});

test("client sends a bearer token to me and omits role and token on registration", async () => {
  const calls = [];
  const api = new ApiClient(() => "access-token", () => {}, async (path, init) => {
    calls.push({ path, init });
    return Response.json({ role: "STUDENT" });
  });
  await api.register({ username: "student", password: "password1", fullName: "Student One", role: "ADMIN" });
  await api.me();
  assert.deepEqual(JSON.parse(calls[0].init.body), { username: "student", fullName: "Student One", password: "password1" });
  assert.equal(calls[0].init.headers.has("Authorization"), false);
  assert.equal(calls[1].init.headers.get("Authorization"), "Bearer access-token");
});

test("global client handler receives expiry and closed-session errors", async () => {
  const failures = [];
  let status = 401;
  let code = "SESSION_EXPIRED";
  const api = new ApiClient(() => "access-token", (error) => failures.push(error.code),
    async () => Response.json({ code, message: "Failure", fieldErrors: {} }, { status }));
  await assert.rejects(api.me(), { code: "SESSION_EXPIRED" });
  await assert.rejects(api.login({ username: "student", password: "wrong" }), { status: 401 });
  status = 409;
  code = "SESSION_ENDED";
  await assert.rejects(api.request("/api/student/sessions/1"), { code });
  assert.deepEqual(failures, ["SESSION_EXPIRED", "SESSION_ENDED"]);
});

test("client accepts successful mutations that return no body", async () => {
  const api = new ApiClient(() => "access-token", () => assert.fail("Unexpected API error"),
    async () => new Response(null, { status: 204 }));
  assert.equal(await api.request("/api/teacher/exams/example", "DELETE"), undefined);
});

test("auth state caches identity and remembers protected return routes", async () => {
  const values = new Map();
  const state = new AuthState({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  });
  state.signIn("token");
  let requests = 0;
  const api = { me: async () => ({ userId: String(++requests), role: "STUDENT" }) };
  assert.equal((await state.account(api)).userId, "1");
  assert.equal((await state.account(api)).userId, "1");
  state.expire("/student/results");
  assert.equal(state.token(), null);
  assert.equal(state.takeReturnPath(), "/student/results");
  assert.equal(state.takeReturnPath(), null);
});

test("built forms provide label and error associations and the Paper & Ink sign-in heading", async () => {
  const markup = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const ids = new Set([...markup.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  for (const [, target] of markup.matchAll(/<label\s+for="([^"]+)"/g)) assert.ok(ids.has(target));
  for (const [, targets] of markup.matchAll(/aria-describedby="([^"]+)"/g)) {
    for (const id of targets.split(" ")) assert.ok(ids.has(id));
  }
  assert.match(markup, /Examination<br>Office/);
});
