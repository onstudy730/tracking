import { ApiError } from "./api.js";

export type FormFields = Record<string, string>;

export function passwordRules(password: string, confirmation: string) {
  return {
    length: password.length >= 8,
    number: /[0-9]/.test(password),
    match: password.length > 0 && confirmation === password,
  };
}

export function validateLogin(values: FormFields): FormFields {
  const errors: FormFields = {};
  if (!values.username?.trim()) errors.username = "Enter your username.";
  if (!values.password) errors.password = "Enter your password.";
  return errors;
}

export function validateRegistration(values: FormFields): FormFields {
  const errors: FormFields = {};
  const fullName = values.fullName?.trim() ?? "";
  const password = values.password ?? "";
  const rules = passwordRules(password, values.confirmPassword ?? "");
  if (fullName.length < 2 || fullName.length > 100) errors.fullName = "Use 2 to 100 characters.";
  if (!/^[a-z0-9._]{3,32}$/.test(values.username ?? "")) {
    errors.username = "Use 3 to 32 lowercase letters, digits, dots, or underscores.";
  }
  if (!rules.length || !rules.number) errors.password = "Use at least 8 characters and one number.";
  if (new TextEncoder().encode(password).length > 72) errors.password = "Use a password of at most 72 UTF-8 bytes.";
  if (!rules.match) errors.confirmPassword = "Enter the same password again.";
  return errors;
}

export function formValues(form: HTMLFormElement): FormFields {
  return Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, String(value)]));
}

export function bindForm(
  form: HTMLFormElement,
  validate: (values: FormFields) => FormFields,
  submit: (values: FormFields) => Promise<void>,
  busyLabel: string,
): void {
  const action = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const alert = form.querySelector<HTMLElement>("[data-form-error]")!;
  const inputs = Array.from(form.querySelectorAll<HTMLInputElement>("input[name]"));
  const label = action.querySelector("[data-submit-label]") ?? action;
  const idleLabel = label.textContent;
  const showErrors = (errors: FormFields): HTMLInputElement | undefined => {
    for (const input of inputs) {
      const message = errors[input.name];
      const target = document.getElementById(`${input.id}-error`)!;
      target.textContent = message ?? "";
      target.hidden = !message;
      input.setAttribute("aria-invalid", String(Boolean(message)));
    }
    return inputs.find((input) => errors[input.name]);
  };
  form.addEventListener("input", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.getAttribute("aria-invalid") !== "true") return;
    document.getElementById(`${input.id}-error`)!.hidden = true;
    input.setAttribute("aria-invalid", "false");
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (action.disabled) return;
    alert.hidden = true;
    const values = formValues(form);
    const invalid = showErrors(validate(values));
    if (invalid) {
      invalid.focus();
      return;
    }
    action.disabled = true;
    label.textContent = busyLabel;
    try {
      await submit(values);
    } catch (error) {
      const firstError = error instanceof ApiError ? showErrors(error.fields) : undefined;
      if (firstError) firstError.focus();
      else {
        alert.textContent = error instanceof ApiError ? error.message : "Could not complete the request. Try again.";
        alert.hidden = false;
      }
    } finally {
      action.disabled = false;
      label.textContent = idleLabel;
    }
  });
}
