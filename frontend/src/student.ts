import { ApiClient, ApiError } from "./api.js";
import { enterPaper, icon } from "./paper.js";
import { chip, clock, duration, emptyState, esc, formatDateTime, statusChip } from "./ui.js";

const apiPath = (path: string): `/api/${string}` => path as `/api/${string}`;
const takePath = (examId: string) => `/student/exams/${encodeURIComponent(examId)}/take`;

type ExamType = "L1_CODING" | "L2_CTF";

type StudentExam = {
  id: string; title: string; type: ExamType; status: string; startTime: string; endTime: string;
  durationMinutes: number; itemCount: number; maxScore: number; remainingSeconds: number;
};
type ExamDetail = {
  id: string; title: string; type: ExamType; description: string | null; instructions: string | null;
  durationMinutes: number; startTime: string; endTime: string; itemCount: number; maxScore: number;
  allowResume: boolean; inProgress: boolean; submitted: boolean; started: boolean;
  status: string; sessionId: string | null;
};
type TestView = { id: string; input: string | null; expectedOutput: string | null };
type QuestionView = {
  id: string; orderIndex: number; title: string; statement: string; points: number;
  allowedLanguages: string[]; starterCode: string | null; timeLimitSeconds: number; visibleTests: TestView[];
};
type AnswerView = { questionId: string; language: string | null; code: string | null; savedAt: string | null; submitted: boolean };
type HintView = { id: string; cost: number; revealed: boolean; text: string | null };
type ChallengeView = {
  id: string; orderIndex: number; title: string; description: string; points: number;
  category: string | null; difficulty: string | null; solved: boolean; attemptsUsed: number;
  attemptsLeft: number; hints: HintView[];
};
type LabTarget = { challengeId: string; title: string; ipAddress: string; status: string };
type LabView = { targets: LabTarget[]; vpn: { assignedIp: string; allowedIps: string; publicKey: string } | null; simulated: boolean };
type SessionView = {
  sessionId: string; examId: string; title: string; type: ExamType; instructions: string | null;
  status: string; startedAt: string | null; deadlineAt: string | null; serverTime: string;
  remainingSeconds: number; allowResume: boolean; score: number; maxScore: number;
  questions: QuestionView[]; answers: AnswerView[]; challenges: ChallengeView[]; lab: LabView | null;
};
type Receipt = {
  sessionId: string; examId: string; title: string; status: string; submittedAt: string | null;
  answered: number; total: number; score: number; maxScore: number; resultsReleased: boolean;
};
type ResultSummary = {
  examId: string; title: string; type: ExamType; releasedAt: string; score: number;
  maxScore: number; pendingGrading: boolean;
};
type ResultItem = { title: string; maxScore: number; score: number; feedback: string | null; category: string | null };
type ResultDetail = {
  examId: string; title: string; type: ExamType; releasedAt: string; score: number;
  maxScore: number; passed: boolean; classAverage: number | null; fullyGraded: boolean; items: ResultItem[];
};

function q<T extends HTMLElement>(root: ParentNode, selector: string): T {
  return root.querySelector(selector) as T;
}

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : "Could not complete the request. Try again.";
}

const buttons: Record<string, string> = {
  IN_PROGRESS: "Resume exam",
  OPEN: "Start exam",
  UPCOMING: "Not open yet",
  SUBMITTED: "View receipt",
  RESULT: "View result",
  MISSED: "Closed",
};

export async function showStudentExams(main: HTMLElement, api: ApiClient): Promise<void> {
  const exams = await api.request<StudentExam[]>(apiPath("/api/student/exams"));
  const inProgress = exams.find((exam) => exam.status === "IN_PROGRESS");
  main.innerHTML = `<div class="page-heading paper-page-heading"><div><p class="paper-label">Assigned papers</p><h1>My examinations</h1>
    <p class="muted">Timed assessments assigned to you.</p></div>
    ${inProgress ? `<span class="status-chip warn paper-stamp paper-reveal">${exams.filter((exam) => exam.status === "IN_PROGRESS").length} in progress</span>` : ""}</div>
    ${inProgress ? `<section class="resume-banner paper-reveal"><span class="resume-icon">${icon("Play")}</span>
      <div class="resume-copy"><p class="paper-label">Resume exam</p><h2>${esc(inProgress.title)}</h2>
      <p class="muted paper-inline">${icon("Clock")} ${clock(inProgress.remainingSeconds)} remaining · your saved work is kept on the server.</p></div>
      <a class="button primary" href="${takePath(inProgress.id)}">Resume exam ${icon("ChevronRight")}</a></section>` : ""}
    <div class="filter-tabs" role="tablist" aria-label="Filter exams">
      ${["All", "Open now", "Upcoming", "Submitted", "Results"].map((label, index) => `<button type="button" role="tab" data-filter="${index}" aria-selected="${index === 0}">${label}</button>`).join("")}
    </div>
    <div class="exam-grid paper-list" id="student-exams"></div>`;

  const grid = q(main, "#student-exams");
  const tabs = Array.from(main.querySelectorAll<HTMLButtonElement>("[data-filter]"));
  let active = "All";
  function matches(exam: StudentExam): boolean {
    if (active === "All") return true;
    if (active === "Open now") return exam.status === "OPEN" || exam.status === "IN_PROGRESS";
    if (active === "Upcoming") return exam.status === "UPCOMING";
    if (active === "Submitted") return exam.status === "SUBMITTED";
    return exam.status === "RESULT";
  }
  function render(): void {
    const visible = exams.filter(matches);
    grid.innerHTML = visible.map((exam) => {
      const action = actionLink(exam);
      const coding = exam.type === "L1_CODING";
      const item = coding ? "question" : "challenge";
      return `<article class="exam-card student-card paper-reveal">
        <div class="paper-record"><span class="format-icon">${icon(coding ? "Code" : "Flag")}</span>
        <div><p class="paper-label">${coding ? "L1 Coding" : "L2 CTF"}</p><h2>${esc(exam.title)}</h2>
        <ul class="paper-metadata"><li>${icon("Clock")}${duration(exam.durationMinutes)}</li>
        <li>${icon("List")}${exam.itemCount} ${item}${exam.itemCount === 1 ? "" : "s"}</li>
        <li>${icon("Award")}${exam.maxScore} points</li></ul>
        <p class="muted paper-inline">${icon("Calendar")}${formatDateTime(exam.startTime)} – ${formatDateTime(exam.endTime)}</p></div></div>
        <div>${statusChip(exam.status)}</div>
        <div class="card-actions">${exam.status === "IN_PROGRESS" ? `<span class="mono">${clock(exam.remainingSeconds)} left</span>` : ""}${action}</div>
      </article>`;
    }).join("") || emptyState("No exams here", "Nothing matches this filter right now.");
  }
  function actionLink(exam: StudentExam): string {
    if (exam.status === "IN_PROGRESS") return `<a class="button primary" href="${takePath(exam.id)}">Resume exam ${icon("ChevronRight")}</a>`;
    if (exam.status === "OPEN") return `<a class="button primary" href="/student/exams/${encodeURIComponent(exam.id)}">Start exam ${icon("ArrowRight")}</a>`;
    if (exam.status === "SUBMITTED") return `<a class="button neutral" href="/student/exams/${encodeURIComponent(exam.id)}">View details</a>`;
    if (exam.status === "RESULT") return `<a class="button secondary" href="/student/results/${encodeURIComponent(exam.id)}">View result ${icon("ChevronRight")}</a>`;
    if (exam.status === "UPCOMING") return `<span class="muted paper-inline">${icon("Lock")}${esc(buttons.UPCOMING ?? "")}</span>`;
    return `<span class="muted paper-inline">${icon("Lock")}Closed</span>`;
  }
  tabs.forEach((tab) => tab.addEventListener("click", () => {
    active = tab.textContent ?? "All";
    tabs.forEach((item) => item.setAttribute("aria-selected", String(item === tab)));
    render();
    enterPaper(grid);
  }));
  render();
  enterPaper(main);
}

export async function showPreflight(main: HTMLElement, api: ApiClient, examId: string): Promise<void> {
  const exam = await api.request<ExamDetail>(apiPath(`/api/student/exams/${examId}`));
  const sessionLink = exam.sessionId ? `?session=${encodeURIComponent(exam.sessionId)}` : "";
  const action = exam.status === "IN_PROGRESS"
    ? `<a class="button primary" href="${takePath(exam.id)}">Resume exam</a>`
    : exam.status === "SUBMITTED"
      ? `<a class="button secondary" href="/student/exams/${encodeURIComponent(exam.id)}/submitted${sessionLink}">View receipt</a>`
      : exam.status === "RESULT"
        ? `<a class="button secondary" href="/student/results/${encodeURIComponent(exam.id)}">View result</a>`
        : exam.status === "UPCOMING"
          ? `<p class="inline-notice info" role="status">This exam opens ${formatDateTime(exam.startTime)}.</p>`
          : exam.status === "MISSED"
            ? `<p class="inline-notice warn" role="status">This exam has closed.</p>`
            : `<button class="button primary" id="start-exam" type="button" disabled>Start exam</button>`;
  main.innerHTML = `<div class="page-heading"><div><p class="admin-context"><a href="/student/exams">My exams</a> / Before you start</p>
    <h1>${esc(exam.title)}</h1><p class="muted">${statusChip(exam.type)} · ${duration(exam.durationMinutes)} · ${exam.itemCount} ${exam.itemCount === 1 ? "item" : "items"} · ${exam.maxScore} points</p></div></div>
    <div class="preflight-layout">
      <section class="panel">
        <h2>What to expect</h2>
        <p>${esc(exam.description ?? "Read every question carefully and save as you go.")}</p>
        <p class="muted">${esc(exam.instructions ?? "Your work is saved on the server every 10 seconds. The timer is controlled by the server and keeps running if you disconnect.")}</p>
        <h2>Rules</h2>
        <ul class="rules-list">
          <li>Work on your own. Do not share answers or flags.</li>
          <li>Keep this browser tab open. Your latest saved answer is kept.</li>
          <li>When the timer reaches zero, the exam closes automatically.</li>
          <li>Results appear only after your teacher releases them.</li>
        </ul>
        ${exam.status === "OPEN" ? `<label class="check-row"><input type="checkbox" id="rules-read"> I have read the rules and I am ready to start.</label>` : ""}
      </section>
      <aside class="panel">
        <h2>Session</h2>
        <dl class="summary-grid one">
          <div><dt>Opens</dt><dd>${formatDateTime(exam.startTime)}</dd></div>
          <div><dt>Closes</dt><dd>${formatDateTime(exam.endTime)}</dd></div>
          <div><dt>Duration</dt><dd>${duration(exam.durationMinutes)}</dd></div>
          <div><dt>Format</dt><dd>${exam.type === "L1_CODING" ? "L1 Coding" : "L2 CTF"}</dd></div>
        </dl>
        <div class="form-actions">${action}</div>
      </aside>
    </div>`;
  const checkbox = main.querySelector<HTMLInputElement>("#rules-read");
  const start = main.querySelector<HTMLButtonElement>("#start-exam");
  if (checkbox && start) {
    checkbox.addEventListener("change", () => { start.disabled = !checkbox.checked; });
    start.addEventListener("click", async () => {
      start.disabled = true;
      start.textContent = "Starting…";
      try {
        await api.request(apiPath(`/api/student/exams/${examId}/start`), "POST");
        window.location.assign(takePath(examId));
      } catch (error) {
        window.alert(errorText(error));
        start.disabled = false;
        start.textContent = "Start exam";
      }
    });
  }
}

// ------------------------------------------------------------- workspace

export async function showWorkspace(main: HTMLElement, api: ApiClient, examId: string): Promise<void> {
  const exam = await api.request<ExamDetail>(apiPath(`/api/student/exams/${examId}`));
  if (exam.status === "RESULT") {
    window.location.replace(`/student/results/${encodeURIComponent(examId)}`);
    return;
  }
  if (exam.status === "SUBMITTED" && exam.sessionId) {
    window.location.replace(`/student/exams/${encodeURIComponent(examId)}/submitted?session=${encodeURIComponent(exam.sessionId)}`);
    return;
  }
  let start: { sessionId: string };
  try {
    start = await api.request<{ sessionId: string }>(apiPath(`/api/student/exams/${examId}/start`), "POST");
  } catch (error) {
    if (error instanceof ApiError && error.code === "EXAM_ALREADY_FINISHED") {
      // Race with the server deadline: show the terminal summary instead of an editor.
      const latest = await api.request<ExamDetail>(apiPath(`/api/student/exams/${examId}`));
      if (latest.sessionId) {
        window.location.replace(`/student/exams/${encodeURIComponent(examId)}/finish?session=${encodeURIComponent(latest.sessionId)}`);
        return;
      }
    }
    throw error;
  }
  const session = await api.request<SessionView>(apiPath(`/api/student/sessions/${start.sessionId}`));
  if (session.status === "COMPLETED") {
    window.location.replace(`/student/exams/${encodeURIComponent(examId)}/finish?session=${encodeURIComponent(session.sessionId)}`);
    return;
  }
  document.getElementById("workspace")!.dataset.focus = "true";
  main.classList.add("exam-focus");

  if (session.type === "L1_CODING") renderL1(main, api, session);
  else renderL2(main, api, session);
}

type TimerState = { remaining: number; offset: number; stop: () => void };

function startTimer(deadline: string | null, display: HTMLElement, announce: HTMLElement, onEnd: () => void): TimerState {
  const target = deadline ? new Date(deadline.endsWith("Z") ? deadline : `${deadline}Z`).getTime() : Date.now();
  const offset = 0;
  const state: TimerState = { remaining: 0, offset, stop: () => undefined };
  const announced = new Set<number>();
  let ended = false;
  const tick = () => {
    state.remaining = Math.max(0, Math.round((target - Date.now()) / 1000));
    display.textContent = clock(state.remaining);
    display.classList.toggle("warn", state.remaining <= 600 && state.remaining > 60);
    display.classList.toggle("danger", state.remaining <= 60);
    for (const threshold of [600, 300, 60]) {
      if (state.remaining <= threshold && !announced.has(threshold)) {
        announced.add(threshold);
        announce.textContent = `${threshold / 60} minute${threshold === 60 ? "" : "s"} remaining.`;
      }
    }
    if (state.remaining === 0 && !ended) {
      ended = true;
      announce.textContent = "Time is up. This session is closed.";
      onEnd();
    }
  };
  tick();
  const interval = window.setInterval(tick, 1000);
  state.stop = () => window.clearInterval(interval);
  return state;
}

function saveStateLabel(element: HTMLElement, message: string, tone: "ok" | "warn" | "danger" | "info" = "ok"): void {
  element.textContent = message;
  element.className = `save-state ${tone}`;
}

function renderL1(main: HTMLElement, api: ApiClient, session: SessionView): void {
  const drafts = new Map(session.answers.map((answer) => [answer.questionId, { ...answer }]));
  const flagged = new Set<string>(JSON.parse(window.sessionStorage.getItem(`supnum.flags.${session.sessionId}`) ?? "[]") as string[]);
  let current = 0;
  let dirty = false;
  let saving = false;

  main.innerHTML = `<div class="focus-bar paper-focus">
    <div><p class="brand">${icon("Feather")} SUPNUM</p><h1>${esc(session.title)}</h1><p class="muted" id="question-position"></p></div>
    <div class="focus-meta"><div class="exam-clock"><p class="paper-label paper-inline">${icon("Timer")} Official time left</p>
    <span class="timer mono" role="timer" id="exam-timer"></span></div>
    <button class="button danger-outline" type="button" id="finish-exam">${icon("Send")} Finish exam</button></div>
  </div>
  <p class="sr-only" aria-live="polite" id="timer-announce"></p>
  <div class="workspace-grid paper-workspace paper-reveal">
    <nav class="question-rail" aria-label="Questions">
      <p class="muted">Questions</p>
      ${session.questions.map((question, index) => `<button type="button" data-question="${index}" aria-current="${index === 0}">
        <span class="rail-state" aria-hidden="true"></span><span class="rail-title">${esc(question.title)}</span><small>${question.points} pts</small></button>`).join("")}
      <div class="paper-inline rail-save">${icon("Save")}<span class="save-state info" role="status" id="save-state"></span></div>
    </nav>
    <article class="problem-panel">
      <p class="paper-label" id="question-points"></p>
      <h2 id="question-title"></h2>
      <div class="problem-statement" id="question-statement"></div>
      <div id="question-examples"></div>
      <div class="problem-actions"><button class="button neutral" type="button" id="flag-question">Flag for review</button></div>
    </article>
    <section class="editor-panel">
      <div class="editor-head"><label class="paper-label paper-inline" for="code">${icon("Code")} Answer sheet</label>
        <label class="sr-only" for="language">Language</label>
        <select id="language">${(session.questions[0]?.allowedLanguages ?? ["JAVA", "PHP"]).map((language) => `<option>${language}</option>`).join("")}</select>
      </div>
      <textarea id="code" class="code-input" spellcheck="false" autocomplete="off"></textarea>
      <div class="editor-actions"><button class="button secondary" type="button" id="run-tests">${icon("FlaskConical")} Run tests</button>
        <button class="button neutral" type="button" id="save-draft">${icon("Save")} Save draft</button>
        <button class="button primary" type="button" id="submit-answer">${icon("Check")} Submit answer</button></div>
      <p class="inline-notice info" id="test-results" hidden></p>
    </section>
  </div>`;

  const timerDisplay = q(main, "#exam-timer");
  const announce = q(main, "#timer-announce");
  const saveLabel = q(main, "#save-state");
  const code = q<HTMLTextAreaElement>(main, "#code");
  const language = q<HTMLSelectElement>(main, "#language");

  function persistFlags(): void {
    window.sessionStorage.setItem(`supnum.flags.${session.sessionId}`, JSON.stringify([...flagged]));
  }

  function localKey(questionId: string): string {
    return `supnum.draft.${session.sessionId}.${questionId}`;
  }

  function question(): QuestionView {
    return session.questions[current]!;
  }

  function answer(): AnswerView {
    const existing = drafts.get(question().id);
    if (existing) return existing;
    const created: AnswerView = { questionId: question().id, language: null, code: null, savedAt: null, submitted: false };
    drafts.set(question().id, created);
    return created;
  }

  function paintQuestion(): void {
    const item = question();
    const saved = answer();
    q(main, "#question-position").textContent = `Question ${current + 1} of ${session.questions.length}`;
    q(main, "#question-title").textContent = item.title;
    q(main, "#question-points").textContent = `Question ${current + 1} · ${item.points} points · test limit ${item.timeLimitSeconds}s`;
    q(main, "#question-statement").innerHTML = esc(item.statement).replaceAll("\n", "<br>");
    q(main, "#question-examples").innerHTML = item.visibleTests.length ? `<h3>Examples</h3>${item.visibleTests.map((test) => `
      <div class="example"><div><p class="paper-inline">${icon("ArrowDownToLine")} Input</p><pre>${esc(test.input ?? "")}</pre></div>
      <div><p class="paper-inline">${icon("ArrowUpFromLine")} Output</p><pre>${esc(test.expectedOutput ?? "")}</pre></div></div>`).join("")}` : "";
    language.innerHTML = item.allowedLanguages.map((value) => `<option>${value}</option>`).join("");
    language.value = saved.language ?? item.allowedLanguages[0] ?? "JAVA";
    const local = window.localStorage.getItem(localKey(item.id));
    code.value = saved.code ?? local ?? item.starterCode ?? "";
    code.disabled = saved.submitted;
    q<HTMLButtonElement>(main, "#submit-answer").disabled = saved.submitted;
    dirty = false;
    if (saved.submitted) saveStateLabel(saveLabel, "Answer submitted");
    else if (local !== null && saved.code === null) saveStateLabel(saveLabel, "Local draft · not saved to the server", "warn");
    else if (saved.savedAt) saveStateLabel(saveLabel, `Saved ${formatDateTime(saved.savedAt)}`);
    else saveStateLabel(saveLabel, "No draft saved yet", "info");
    paintRail();
    const flag = q<HTMLButtonElement>(main, "#flag-question");
    flag.innerHTML = `${icon("Flag")} ${flagged.has(item.id) ? "Remove review flag" : "Flag for review"}`;
    flag.classList.toggle("secondary", flagged.has(item.id));
  }

  function paintRail(): void {
    main.querySelectorAll<HTMLButtonElement>("[data-question]").forEach((button, index) => {
      const item = session.questions[index]!;
      const saved = drafts.get(item.id);
      const state = saved?.submitted ? "Answered" : index === current ? "Current" : "Open";
      button.setAttribute("aria-current", String(index === current));
      button.setAttribute("aria-label", `Question ${index + 1}, ${state}${flagged.has(item.id) ? ", flagged" : ""}`);
      button.classList.toggle("answered", Boolean(saved?.submitted));
      button.classList.toggle("flagged", flagged.has(item.id));
      q(button, ".rail-state").innerHTML = icon(saved?.submitted ? "CircleCheck" : index === current ? "CircleDot" : "Circle");
    });
  }

  async function save(show: boolean): Promise<boolean> {
    if (saving) return false;
    const item = question();
    const saved = answer();
    if (saved.submitted) return true;
    saving = true;
    if (show) saveStateLabel(saveLabel, "Saving…", "info");
    try {
      const result = await api.request<{ savedAt: string; remainingSeconds: number }>(
        apiPath(`/api/student/sessions/${session.sessionId}/answers/${item.id}`), "PUT",
        { code: code.value, language: language.value });
      saved.code = code.value;
      saved.language = language.value;
      saved.savedAt = result.savedAt;
      window.localStorage.removeItem(localKey(item.id));
      dirty = false;
      saveStateLabel(saveLabel, `Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
      return true;
    } catch (error) {
      window.localStorage.setItem(localKey(item.id), code.value);
      saveStateLabel(saveLabel, "Not saved, retrying", "warn");
      if (error instanceof ApiError && error.code === "SESSION_ENDED") {
        saveStateLabel(saveLabel, "Session ended", "danger");
      }
      return false;
    } finally {
      saving = false;
    }
  }

  async function submit(): Promise<void> {
    if (!code.value.trim() && !window.confirm("This answer is empty. Submit it anyway?")) return;
    if (!(await save(true))) return;
    try {
      await api.request(apiPath(`/api/student/sessions/${session.sessionId}/answers/${question().id}/submit`), "POST");
      answer().submitted = true;
      code.disabled = true;
      q<HTMLButtonElement>(main, "#submit-answer").disabled = true;
      paintRail();
      saveStateLabel(saveLabel, "Answer submitted", "ok");
    } catch (error) { window.alert(errorText(error)); }
  }

  main.querySelectorAll<HTMLButtonElement>("[data-question]").forEach((button) => button.addEventListener("click", async () => {
    if (dirty) await save(false);
    current = Number(button.dataset.question);
    paintQuestion();
  }));
  code.addEventListener("input", () => {
    dirty = true;
    window.localStorage.setItem(localKey(question().id), code.value);
    saveStateLabel(saveLabel, "Unsaved changes", "warn");
  });
  code.addEventListener("blur", () => { if (dirty) void save(false); });
  language.addEventListener("change", () => { dirty = true; });
  q(main, "#save-draft").addEventListener("click", () => { void save(true); });
  q(main, "#submit-answer").addEventListener("click", () => { void submit(); });
  q(main, "#run-tests").addEventListener("click", () => {
    const results = q(main, "#test-results");
    results.hidden = false;
    results.textContent = "Code execution is not enabled in this release. Your teacher grades this answer manually.";
  });
  q(main, "#flag-question").addEventListener("click", () => {
    const id = question().id;
    if (flagged.has(id)) flagged.delete(id); else flagged.add(id);
    persistFlags();
    paintQuestion();
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void save(true); }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); void save(true); }
  });
  q(main, "#finish-exam").addEventListener("click", async () => {
    if (dirty) await save(false);
    window.location.assign(`/student/exams/${encodeURIComponent(session.examId)}/finish?session=${encodeURIComponent(session.sessionId)}`);
  });

  const finishHref = `/student/exams/${encodeURIComponent(session.examId)}/finish?session=${encodeURIComponent(session.sessionId)}`;
  window.addEventListener("supnum:exam-ended", () => {
    code.disabled = true;
    saveStateLabel(saveLabel, "Time is up", "danger");
    window.setTimeout(() => window.location.assign(finishHref), 1200);
  }, { once: true });
  paintQuestion();
  startTimer(session.deadlineAt, timerDisplay, announce, () => {
    window.dispatchEvent(new CustomEvent("supnum:exam-ended"));
  });
  window.setInterval(() => { if (dirty && !saving) void save(false); }, 10_000);
  enterPaper(main);
}

function renderL2(main: HTMLElement, api: ApiClient, session: SessionView): void {
  let current = 0;
  const challenges = session.challenges.map((challenge) => ({ ...challenge }));
  let score = session.score;

  main.innerHTML = `<div class="focus-bar">
    <div><p class="admin-context">${statusChip("L2_CTF")}</p><h1>${esc(session.title)}</h1></div>
    <div class="focus-meta"><span class="score mono" id="score">${score} pts</span><span class="timer mono" role="timer" id="exam-timer"></span>
    <button class="button primary" type="button" id="finish-exam">End exam</button></div>
  </div>
  <p class="sr-only" aria-live="polite" id="timer-announce"></p>
  <div class="workspace-grid ctf">
    <nav class="question-rail" aria-label="Challenges">
      <p class="muted">Challenges</p>
      ${challenges.map((challenge, index) => `<button type="button" data-challenge="${index}" aria-current="${index === 0}">
        <span>${esc(challenge.title)}</span><small>${challenge.points} pts · ${challenge.solved ? "Solved" : "Open"}</small></button>`).join("")}
    </nav>
    <article class="problem-panel">
      <div id="challenge-view"></div>
    </article>
    <aside class="lab-panel"><div id="lab-view"></div></aside>
  </div>`;

  const timerDisplay = q(main, "#exam-timer");
  const announce = q(main, "#timer-announce");
  const scoreLabel = q(main, "#score");

  function paint(): void {
    const challenge = challenges[current]!;
    q(main, "#challenge-view").innerHTML = `<div class="card-top">${statusChip(challenge.category ?? "Challenge")} ${statusChip(challenge.difficulty ?? "Unrated")}</div>
      <h2>${esc(challenge.title)}</h2><p class="muted">${challenge.points} points · ${challenge.attemptsLeft} attempts left</p>
      <div class="problem-statement">${esc(challenge.description).replaceAll("\n", "<br>")}</div>
      ${challenge.solved ? `<p class="inline-notice ok" role="status">Solved. Points added.</p>` : `<form id="flag-form" class="flag-form">
        <div class="field"><label for="flag-value">Flag</label><input id="flag-value" name="flag" placeholder="SUPNUM{...}" autocomplete="off" spellcheck="false"></div>
        <button class="button primary" type="submit">Submit flag</button></form>`}
      <p class="inline-notice ${challenge.solved ? "ok" : "warn"}" id="flag-result" role="status" hidden></p>
      <h3>Hints</h3><div class="hint-list">${challenge.hints.map((hint) => `<div class="hint">
        ${hint.revealed ? `<p>${esc(hint.text ?? "")}</p>` : `<p class="muted">Hint costs ${hint.cost} points.</p><button class="button neutral" type="button" data-hint="${hint.id}">Reveal hint (${hint.cost} pts)</button>`}
      </div>`).join("") || `<p class="muted">No hints for this challenge.</p>`}</div>`;
    q(main, "#lab-view").innerHTML = `<h2>Lab</h2>
      <p class="muted">Simulated lab for this release. No real VPN is provisioned.</p>
      ${session.lab?.targets.map((target) => `<div class="lab-target"><strong>${esc(target.title)}</strong><code>${esc(target.ipAddress)}</code><span>${statusChip(target.status)}</span></div>`).join("") ?? ""}
      ${session.lab?.vpn ? `<dl class="summary-grid one"><div><dt>VPN address</dt><dd class="mono">${esc(session.lab.vpn.assignedIp)}</dd></div><div><dt>Allowed IPs</dt><dd class="mono">${esc(session.lab.vpn.allowedIps)}</dd></div></dl>` : ""}
      <div class="form-actions"><button class="button neutral" type="button" id="download-vpn">Download WireGuard config</button>
      <button class="button danger-outline" type="button" id="reset-lab">Reset my lab</button></div>
      <p class="muted">Connect steps: import the config, enable the tunnel, then reach the target address shown above.</p>`;
    main.querySelectorAll<HTMLButtonElement>("[data-challenge]").forEach((button, index) => {
      button.setAttribute("aria-current", String(index === current));
      button.classList.toggle("answered", challenges[index]!.solved);
      button.setAttribute("aria-label", `Challenge ${index + 1}, ${challenges[index]!.solved ? "solved" : "open"}`);
    });
    const form = main.querySelector<HTMLFormElement>("#flag-form");
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = new FormData(form).get("flag");
      const result = main.querySelector<HTMLElement>("#flag-result")!;
      try {
        const response = await api.request<{ correct: boolean; attemptsLeft: number; message: string; score: number }>(
          apiPath(`/api/student/sessions/${session.sessionId}/challenges/${challenge.id}/flag`), "POST", { flag: value });
        result.hidden = false;
        result.className = `inline-notice ${response.correct ? "ok" : "warn"}`;
        result.textContent = `${response.message}${response.correct ? "" : ` ${response.attemptsLeft} attempts left.`}`;
        if (response.correct) {
          challenge.solved = true;
          score = response.score;
          scoreLabel.textContent = `${score} pts`;
          paint();
        } else {
          challenge.attemptsLeft = response.attemptsLeft;
        }
      } catch (error) {
        result.hidden = false;
        result.className = "inline-notice danger";
        result.textContent = errorText(error);
      }
    });
    main.querySelectorAll<HTMLButtonElement>("[data-hint]").forEach((button) => button.addEventListener("click", async () => {
      const hint = challenge.hints.find((item) => item.id === button.dataset.hint)!;
      if (!window.confirm(`Reveal this hint for ${hint.cost} points?`)) return;
      try {
        const response = await api.request<{ text: string; cost: number; score: number }>(
          apiPath(`/api/student/sessions/${session.sessionId}/challenges/${challenge.id}/hints/${hint.id}`), "POST");
        hint.revealed = true;
        hint.text = response.text;
        score = response.score;
        scoreLabel.textContent = `${score} pts`;
        paint();
      } catch (error) { window.alert(errorText(error)); }
    }));
    main.querySelector<HTMLButtonElement>("#download-vpn")?.addEventListener("click", () => {
      const config = `[Interface]\nPrivateKey = stub\nAddress = ${session.lab?.vpn?.assignedIp ?? "10.13.0.2"}/16\n\n[Peer]\nPublicKey = ${session.lab?.vpn?.publicKey ?? "stub"}\nAllowedIPs = ${session.lab?.vpn?.allowedIps ?? "10.13.0.0/16"}\n`;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([config], { type: "text/plain" }));
      link.download = "supnum-lab.conf";
      link.click();
      URL.revokeObjectURL(link.href);
    });
    main.querySelector<HTMLButtonElement>("#reset-lab")?.addEventListener("click", async () => {
      if (!window.confirm("Reset your simulated lab?")) return;
      const lab = await api.request<LabView>(apiPath(`/api/student/sessions/${session.sessionId}/lab/reset`), "POST");
      session.lab = lab;
      paint();
    });
  }

  main.querySelectorAll<HTMLButtonElement>("[data-challenge]").forEach((button) => button.addEventListener("click", () => {
    current = Number(button.dataset.challenge);
    paint();
  }));
  q(main, "#finish-exam").addEventListener("click", () => {
    window.location.assign(`/student/exams/${encodeURIComponent(session.examId)}/finish?session=${encodeURIComponent(session.sessionId)}`);
  });

  const finishHref = `/student/exams/${encodeURIComponent(session.examId)}/finish?session=${encodeURIComponent(session.sessionId)}`;
  window.addEventListener("supnum:exam-ended", () => {
    main.querySelectorAll<HTMLButtonElement>("button").forEach((button) => { button.disabled = true; });
    window.setTimeout(() => window.location.assign(finishHref), 1200);
  }, { once: true });
  paint();
  startTimer(session.deadlineAt, timerDisplay, announce, () => {
    window.dispatchEvent(new CustomEvent("supnum:exam-ended"));
  });
}

// ---------------------------------------------------------- finish/receipt

export async function showFinish(main: HTMLElement, api: ApiClient, examId: string, sessionId: string): Promise<void> {
  const session = await api.request<SessionView>(apiPath(`/api/student/sessions/${sessionId}`));
  const flagged = new Set<string>(JSON.parse(window.sessionStorage.getItem(`supnum.flags.${sessionId}`) ?? "[]") as string[]);
  const rows = session.type === "L1_CODING"
    ? session.questions.map((question, index) => {
      const answer = session.answers.find((item) => item.questionId === question.id);
      const answered = Boolean(answer?.submitted || (answer?.code && answer.code.trim()));
      return { label: `Question ${index + 1}: ${question.title}`, status: answered ? "Answered" : "Not answered", flagged: flagged.has(question.id) };
    })
    : session.challenges.map((challenge, index) => ({
      label: `Challenge ${index + 1}: ${challenge.title}`, status: challenge.solved ? "Solved" : "Not solved", flagged: false,
    }));
  const unanswered = rows.filter((row) => row.status.startsWith("Not")).length;
  const ended = session.status === "COMPLETED" || session.remainingSeconds === 0;
  main.innerHTML = `<div class="page-heading"><div><p class="admin-context">${esc(session.title)}</p><h1>${ended ? "Time is up" : "Finish and submit?"}</h1>
    <p class="muted">${ended ? "The server closed this session at its deadline." : `${clock(session.remainingSeconds)} remaining. Submitting is final.`}</p></div></div>
    ${unanswered ? `<p class="inline-notice warn" role="alert">${unanswered} ${unanswered === 1 ? "item has" : "items have"} nothing saved yet. Only saved work is included.</p>` : ""}
    <div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">Item</th><th scope="col">Status</th><th scope="col">Review</th></tr></thead>
    <tbody>${rows.map((row) => `<tr class="${row.flagged ? "attention" : ""}"><th scope="row">${esc(row.label)}</th><td>${esc(row.status)}</td><td>${row.flagged ? chip("Flagged", "warn") : ""}</td></tr>`).join("")}</tbody></table></div>
    <div class="form-actions">${ended ? "" : `<a class="button neutral" href="${takePath(examId)}">Go back to exam</a>`}
    <button class="button primary" type="button" id="confirm-finish">${ended ? "View submission receipt" : "Yes, finish and submit"}</button></div>`;
  q(main, "#confirm-finish").addEventListener("click", async () => {
    const button = q<HTMLButtonElement>(main, "#confirm-finish");
    button.disabled = true;
    button.textContent = "Submitting…";
    try {
      const receipt = await api.request<Receipt>(apiPath(`/api/student/sessions/${sessionId}/finish`), "POST");
      window.sessionStorage.setItem(`supnum.receipt.${sessionId}`, JSON.stringify(receipt));
      window.location.assign(`/student/exams/${encodeURIComponent(examId)}/submitted?session=${encodeURIComponent(sessionId)}`);
    } catch (error) {
      window.alert(errorText(error));
      button.disabled = false;
      button.textContent = ended ? "View submission receipt" : "Yes, finish and submit";
    }
  });
}

export async function showReceipt(main: HTMLElement, api: ApiClient, examId: string, sessionId: string): Promise<void> {
  const stored = window.sessionStorage.getItem(`supnum.receipt.${sessionId}`);
  let receipt: Receipt;
  if (stored) receipt = JSON.parse(stored) as Receipt;
  else {
    const session = await api.request<SessionView>(apiPath(`/api/student/sessions/${sessionId}`));
    receipt = {
      sessionId, examId, title: session.title, status: session.status, submittedAt: session.deadlineAt,
      answered: session.answers.filter((answer) => answer.submitted).length || session.challenges.filter((challenge) => challenge.solved).length,
      total: session.type === "L1_CODING" ? session.questions.length : session.challenges.length,
      score: session.score, maxScore: session.maxScore, resultsReleased: false,
    };
  }
  main.innerHTML = `<div class="receipt">
    <span class="receipt-mark" aria-hidden="true">✓</span>
    <h1>Submitted</h1>
    <p class="muted">Your work was received by the server. A receipt is shown below.</p>
    <dl class="summary-grid one">
      <div><dt>Receipt</dt><dd class="mono">${esc(receipt.sessionId)}</dd></div>
      <div><dt>Exam</dt><dd>${esc(receipt.title)}</dd></div>
      <div><dt>Submitted</dt><dd>${formatDateTime(receipt.submittedAt)}</dd></div>
      <div><dt>Answered</dt><dd>${receipt.answered} / ${receipt.total}</dd></div>
    </dl>
    <div class="form-actions"><a class="button primary" href="/student/exams">Return to my exams</a></div>
  </div>`;
}

// ------------------------------------------------------------------ results

export async function showStudentResults(main: HTMLElement, api: ApiClient): Promise<void> {
  const results = await api.request<ResultSummary[]>(apiPath("/api/student/results"));
  main.innerHTML = `<div class="page-heading"><div><p class="admin-context">Student</p><h1>Results</h1>
    <p class="muted">Released results appear here.</p></div></div>
    ${results.length ? `<div class="exam-grid">${results.map((result) => `<article class="exam-card">
      <div><div class="card-top">${statusChip(result.type)} ${result.pendingGrading ? chip("Grading pending", "warn") : chip("Released", "ok")}</div>
      <h2><a href="/student/results/${encodeURIComponent(result.examId)}">${esc(result.title)}</a></h2>
      <p class="muted">Released ${formatDateTime(result.releasedAt)}</p></div>
      <div class="card-actions"><strong class="score">${result.score} / ${result.maxScore}</strong>
      <a class="button secondary" href="/student/results/${encodeURIComponent(result.examId)}">View result</a></div>
    </article>`).join("")}</div>` : emptyState("No released results", "Your teacher releases results after grading.")}
    <div class="form-actions"><a class="button neutral" href="/student/exams">Back to my exams</a></div>`;
}

export async function showStudentResult(main: HTMLElement, api: ApiClient, examId: string): Promise<void> {
  const result = await api.request<ResultDetail>(apiPath(`/api/student/results/${examId}`));
  const percent = result.maxScore ? Math.round(result.score * 100 / result.maxScore) : 0;
  main.innerHTML = `<div class="page-heading"><div><p class="admin-context"><a href="/student/results">Results</a> / Detail</p>
    <h1>${esc(result.title)}</h1><p class="muted">Released ${formatDateTime(result.releasedAt)}</p></div>
    <div class="card-actions">${result.passed ? chip("Passed", "ok") : chip("Not passed", "warn")}</div></div>
    <div class="stat-grid">${statCard("Score", `${result.score} / ${result.maxScore}`, `${percent}%`)}
      ${statCard("Result", result.passed ? "Pass" : "Not passed", "Pass mark 50%")}
      ${result.classAverage === null ? "" : statCard("Class average", result.classAverage, `out of ${result.maxScore}`)}
      ${statCard("Grading", result.fullyGraded ? "Complete" : "Pending", result.fullyGraded ? "All items graded" : "Some items await grading")}
    </div>
    <section class="panel"><h2>Per-item result</h2>
    <div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">Item</th><th scope="col">Score</th><th scope="col">Feedback</th></tr></thead>
    <tbody>${result.items.map((item) => `<tr><th scope="row">${esc(item.title)}${item.category ? `<br><small class="muted">${esc(item.category)}</small>` : ""}</th>
      <td>${item.score} / ${item.maxScore}</td><td>${esc(item.feedback ?? "—")}</td></tr>`).join("")}</tbody></table></div></section>
    <div class="form-actions"><a class="button neutral" href="/student/results">Back to results</a><a class="button primary" href="/student/exams">My exams</a></div>`;
}

function statCard(label: string, value: string | number, note: string): string {
  return `<article class="stat-card"><p>${esc(label)}</p><strong>${esc(value)}</strong><span>${esc(note)}</span></article>`;
}
