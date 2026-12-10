export function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character] as string));
}

export type Tone = "ok" | "info" | "warn" | "danger" | "neutral";

export function chip(text: string, tone: Tone = "neutral"): string {
  return `<span class="status-chip ${tone}">${esc(text)}</span>`;
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function serverDate(value: string): Date {
  return new Date(value.endsWith("Z") || /[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = serverDate(value);
  return Number.isNaN(date.getTime()) ? "—" : dateTime.format(date);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value.endsWith("Z") ? value : `${value}Z`);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

export function toLocalInput(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value.endsWith("Z") ? value : `${value}Z`);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function toServerTime(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 19);
}

export function clock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`
    : `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function statusChip(status: string): string {
  const map: Record<string, [string, Tone]> = {
    DRAFT: ["Draft", "neutral"],
    PUBLISHED: ["Published", "ok"],
    CLOSED: ["Closed", "neutral"],
    UPCOMING: ["Upcoming", "info"],
    OPEN: ["Open now", "ok"],
    IN_PROGRESS: ["In progress", "warn"],
    SUBMITTED: ["Submitted", "info"],
    RESULT: ["Result released", "ok"],
    MISSED: ["Missed", "danger"],
    COMPLETED: ["Completed", "ok"],
    NOT_STARTED: ["Not started", "neutral"],
    FLAGGED: ["Flagged", "warn"],
    L1_CODING: ["L1 Coding", "info"],
    L2_CTF: ["L2 CTF", "info"],
  };
  const [label, tone] = map[status] ?? [status.replaceAll("_", " ").toLowerCase(), "neutral"];
  return chip(label, tone);
}

export function emptyState(title: string, body: string, action = ""): string {
  return `<div class="empty-state"><h2>${esc(title)}</h2><p>${esc(body)}</p>${action}</div>`;
}

export function notice(message: string, tone: "ok" | "warn" | "danger" | "info" = "info"): string {
  return `<p class="inline-notice ${tone}" role="status">${esc(message)}</p>`;
}
