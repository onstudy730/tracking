import { ApiClient, ApiError, type Role } from "./api.js";
import { bindForm, type FormFields } from "./forms.js";

export const usersPath = "/admin/users";
const usersApi = "/api/admin/users";

type DirectoryUser = {
  id: string;
  fullName: string;
  username: string;
  role: Role;
  active: boolean;
  lastSignInAt: string | null;
};

type TemporaryPassword = { user: DirectoryUser; temporaryPassword: string };

const roles: Record<Role, string> = { STUDENT: "Student", TEACHER: "Teacher", ADMIN: "Admin" };
const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const roleOptions = `<option value="STUDENT">Student</option><option value="TEACHER">Teacher</option><option value="ADMIN">Admin</option>`;

function query<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  return root.querySelector<T>(selector)!;
}

function chip(text: string, style: string): HTMLSpanElement {
  const badge = document.createElement("span");
  badge.classList.add("account-chip", style);
  badge.textContent = text;
  return badge;
}

export async function showUserDirectory(main: HTMLElement, api: ApiClient): Promise<void> {
  main.innerHTML = `
    <div class="admin-heading">
      <div><p class="admin-context">Administration</p><h1>Users</h1></div>
      <a class="button primary" href="${usersPath}/new">+ Add user</a>
    </div>
    <div class="admin-filters">
      <div class="field"><label for="user-search">Search users</label><input id="user-search" type="search" placeholder="Name or username"></div>
      <div class="field"><label for="role-filter">Role</label><select id="role-filter"><option value="">All roles</option>${roleOptions}</select></div>
      <div class="field"><label for="status-filter">Status</label><select id="status-filter"><option value="">All</option><option value="active">Active</option><option value="disabled">Disabled</option></select></div>
    </div>
    <p class="admin-user-count" role="status">Loading users…</p>
    <div class="admin-table-wrap" tabindex="0" role="region" aria-label="User directory" hidden>
      <table class="admin-user-table" aria-label="Users">
        <thead><tr><th scope="col">Name</th><th scope="col">Username</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Last sign-in</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody></tbody>
      </table>
    </div>`;

  const users = await api.request<DirectoryUser[]>(usersApi);
  const search = query<HTMLInputElement>(main, "#user-search");
  const role = query<HTMLSelectElement>(main, "#role-filter");
  const status = query<HTMLSelectElement>(main, "#status-filter");
  const table = query(main, ".admin-table-wrap");
  const body = query<HTMLTableSectionElement>(table, "tbody");
  const count = query(main, ".admin-user-count");
  table.after(count);

  function render(): void {
    const term = search.value.trim().toLocaleLowerCase();
    const matching = users.filter((user) =>
      (!role.value || role.value === user.role) &&
      (!status.value || status.value === (user.active ? "active" : "disabled")) &&
      [user.username, user.fullName].some((value) => value.toLocaleLowerCase().includes(term)));
    body.replaceChildren();
    for (const user of matching) {
      const row = body.insertRow();
      const name = document.createElement("th");
      name.scope = "row";
      const initials = document.createElement("span");
      initials.className = "workspace-initials";
      initials.setAttribute("aria-hidden", "true");
      initials.textContent = user.fullName.trim().split(/\s+/u).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase();
      name.append(initials, document.createTextNode(user.fullName));
      row.append(name);
      row.insertCell().textContent = user.username;
      row.insertCell().append(chip(roles[user.role], user.role.toLowerCase()));
      row.insertCell().append(chip(user.active ? "Active" : "Disabled", user.active ? "active" : "disabled"));
      row.insertCell().textContent = user.lastSignInAt ? formatDate.format(new Date(user.lastSignInAt)) : "Never";
      const edit = document.createElement("a");
      edit.className = "button neutral admin-compact";
      edit.textContent = "Edit";
      edit.setAttribute("aria-label", `Edit ${user.fullName}`);
      edit.href = `${usersPath}/${encodeURIComponent(user.id)}/edit`;
      row.insertCell().append(edit);
    }
    table.hidden = matching.length === 0;
    count.textContent = matching.length ? `Showing ${matching.length} of ${users.length} users` :
      users.length ? "No users match your filters." : "No users yet.";
  }

  query(main, ".admin-filters").addEventListener("input", render);
  render();
}

export async function showUserEditor(main: HTMLElement, api: ApiClient, userId: string | null, ownId: string): Promise<void> {
  const endpoint = userId ? `${usersApi}/${encodeURIComponent(userId)}` as const : usersApi;
  let user = userId ? await api.request<DirectoryUser>(endpoint) : null;
  const isSelf = user?.id === ownId;
  main.innerHTML = `
    <p class="admin-context"><a href="${usersPath}">Users</a><span data-user-context></span></p>
    <h1>${user ? "Edit user" : "Add user"}</h1>
    <div class="admin-editor">
      <form id="admin-account-form" novalidate>
        <div class="alert" data-form-error role="alert" hidden></div>
        <div class="admin-panel admin-fields">
          <div class="field"><label for="admin-name">Full name</label><input id="admin-name" name="fullName" maxlength="128" required aria-describedby="admin-name-error"><p id="admin-name-error" class="field-error" role="alert" hidden></p></div>
          <div class="field"><label for="admin-username">Username</label><input id="admin-username" name="username" maxlength="64" autocapitalize="none" spellcheck="false" required aria-describedby="admin-username-error"><p id="admin-username-error" class="field-error" role="alert" hidden></p></div>
          <div class="field"><label for="admin-role">Role</label><select id="admin-role">${roleOptions}</select></div>
          <label class="admin-active"><input id="admin-active" type="checkbox" checked> Account is active</label>
        </div>
        <section class="admin-panel" ${!user || isSelf ? "hidden" : ""}>
          <h2>Password</h2><p>Set a temporary password. The user must change it at their next sign-in.</p>
          <button type="button" id="admin-reset" class="button secondary">Reset password</button>
        </section>
        <section class="admin-panel admin-danger" ${!user || isSelf ? "hidden" : ""}>
          <h2>Danger zone</h2><p>Disabling signs the user out and keeps their exam records.</p>
          <button type="button" id="admin-disable" class="button danger-outline">Disable account</button>
        </section>
        <p class="alert" data-action-error role="alert" hidden></p>
        <div class="admin-actions"><button type="submit" class="button primary">${user ? "Save changes" : "Create user"}</button><a class="button neutral" href="${usersPath}">${user ? "Cancel" : "Back to users"}</a></div>
      </form>
      <div class="admin-panel admin-temporary" hidden>
        <p role="status">Temporary password generated. Share it privately with the account owner.</p>
        <label for="admin-temp">Temporary password</label><input id="admin-temp" type="text" readonly autocomplete="off" spellcheck="false">
        <div class="admin-actions"><button type="button" id="admin-hide-password" class="button neutral">Hide password</button><a class="button secondary" href="${usersPath}">Back to users</a></div>
      </div>
    </div>`;

  const form = query<HTMLFormElement>(main, "#admin-account-form");
  const name = query<HTMLInputElement>(form, "#admin-name");
  const username = query<HTMLInputElement>(form, "#admin-username");
  const role = query<HTMLSelectElement>(form, "#admin-role");
  const active = query<HTMLInputElement>(form, "#admin-active");
  const disable = query<HTMLButtonElement>(main, "#admin-disable");
  const reset = query<HTMLButtonElement>(main, "#admin-reset");
  const secretPanel = query(main, ".admin-temporary");
  const secret = query<HTMLInputElement>(secretPanel, "#admin-temp");
  const actionError = query(main, "[data-action-error]");
  if (user) {
    query(main, "[data-user-context]").textContent = ` / ${user.fullName}`;
    name.value = user.fullName;
    username.value = user.username;
    role.value = user.role;
    active.checked = user.active;
    disable.disabled = !user.active;
    role.disabled = isSelf;
    active.disabled = isSelf;
  }

  function reveal(password: string): void {
    secret.value = password;
    secretPanel.hidden = false;
    secret.focus();
    secret.select();
  }

  query(secretPanel, "#admin-hide-password").addEventListener("click", () => {
    secret.value = "";
    secretPanel.hidden = true;
    if (user) reset.focus();
  });

  function validate(values: FormFields): FormFields {
    const errors: FormFields = {};
    if (!values.fullName?.trim()) errors.fullName = "Enter a full name.";
    if (!/^[a-zA-Z0-9._@+\-]{3,64}$/.test(values.username?.trim() ?? "")) {
      errors.username = "Use 3 to 64 letters, numbers, dots, underscores, or @, +, or hyphen.";
    }
    return errors;
  }

  bindForm(form, validate, async (values) => {
    const fields = { fullName: values.fullName!.trim(), username: values.username!.trim(), role: role.value, active: active.checked };
    if (user) {
      await api.request<DirectoryUser>(endpoint, "PUT", fields);
      window.location.assign(usersPath);
    } else {
      const created = await api.request<TemporaryPassword>(usersApi, "POST", fields);
      form.hidden = true;
      query(main, "h1").textContent = `Account created for ${created.user.fullName}`;
      query(secretPanel, "#admin-hide-password").hidden = true;
      reveal(created.temporaryPassword);
    }
  }, "Saving…");

  async function action(button: HTMLButtonElement, run: () => Promise<void>): Promise<void> {
    button.disabled = true;
    actionError.hidden = true;
    try {
      await run();
    } catch (error) {
      actionError.textContent = error instanceof ApiError ? error.message : "Could not complete the request. Try again.";
      actionError.hidden = false;
    } finally {
      button.disabled = button === disable && !user?.active;
    }
  }

  reset.addEventListener("click", () => {
    if (!window.confirm(`Reset the password for ${user?.username}?`)) return;
    void action(reset, async () => {
      const result = await api.request<TemporaryPassword>(`${endpoint}/reset-password`, "POST");
      reveal(result.temporaryPassword);
    });
  });
  disable.addEventListener("click", () => {
    if (!window.confirm(`Disable ${user?.username} and sign them out?`)) return;
    void action(disable, async () => {
      user = await api.request<DirectoryUser>(`${endpoint}/disable`, "POST");
      active.checked = false;
      disable.textContent = "Account disabled";
    });
  });
}
