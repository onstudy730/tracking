import { ApiClient, ApiError, type Account } from "./api.js";
import { enterPaper, icon } from "./paper.js";
import { chip, clock, duration, esc, formatDateTime, serverDate, statusChip, toLocalInput, toServerTime } from "./ui.js";

const apiPath = (path: string): `/api/${string}` => path as `/api/${string}`;
const editorPath = (examId: string) => `/teacher/exams/${encodeURIComponent(examId)}/edit`;
const livePath = (examId: string) => `/teacher/exams/${encodeURIComponent(examId)}/live`;
const resultsPath = (examId: string) => `/teacher/exams/${encodeURIComponent(examId)}/results`;
const reviewPath = (examId: string, sessionId: string) =>
  `/teacher/submissions/${encodeURIComponent(examId)}/${encodeURIComponent(sessionId)}`;

type ExamType = "L1_CODING" | "L2_CTF";

type ExamSummary = {
  id: string; title: string; type: ExamType; status: string; groupName: string | null;
  startTime: string; endTime: string; durationMinutes: number; itemCount: number;
  students: number; graded: number; resultsReleased: boolean; ownerName: string | null;
};

type Test = { id?: string; orderIndex?: number; input: string | null; expectedOutput: string | null; hidden: boolean };
type Question = {
  id: string; orderIndex: number; title: string; statement: string; points: number;
  allowedLanguages: string[]; starterCode: string | null; timeLimitSeconds: number; tests: Test[];
};
type Hint = { id: string; orderIndex: number; text: string; cost: number };
type Challenge = {
  id: string; orderIndex: number; title: string; description: string; points: number;
  category: string | null; difficulty: string | null; caseSensitive: boolean; maxAttempts: number;
  labTemplate: string | null; labPort: number | null; flagSet: boolean; hints: Hint[];
};
type ExamDetail = {
  id: string; title: string; type: ExamType; status: string; description: string | null;
  instructions: string | null; durationMinutes: number; groupName: string | null;
  startTime: string; endTime: string; allowResume: boolean; showClassAverage: boolean;
  monitoringEnabled: boolean; publishedAt: string | null; resultsReleasedAt: string | null;
  questions: Question[]; challenges: Challenge[]; enrolledStudentIds: string[]; checklist: string[];
};
type StudentOption = { id: string; fullName: string; username: string; groupName: string | null };
type ProgressRow = {
  sessionId: string; fullName: string; username: string; status: string;
  submitted: number; total: number; lastSaveAt: string | null; needsAttention: boolean;
  score: number; maxScore: number; startedAt: string | null; deadlineAt: string | null;
};
type SubmissionRow = {
  sessionId: string; fullName: string; username: string; status: string;
  submitted: number; graded: number; total: number; score: number; maxScore: number; endedAt: string | null; pendingGrading: boolean;
};
type GradeItem = {
  itemId: string; title: string; maxScore: number; language: string | null; code: string | null;
  score: number | null; feedback: string | null; submitted: boolean; category: string | null; attempts: number;
};
type SubmissionDetail = {
  sessionId: string; studentId: string; fullName: string; type: ExamType; status: string;
  startedAt: string | null; endedAt: string | null; score: number; maxScore: number; items: GradeItem[];
};
type Stats = {
  completed: number; maxScore: number; average: number; highest: number; passRate: number;
  distribution: number[]; released: boolean;
};

function q<T extends HTMLElement>(root: ParentNode, selector: string): T {
  return root.querySelector(selector) as T;
}

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : "Could not complete the request. Try again.";
}

function inRange(exam: ExamSummary): boolean {
  const now = Date.now();
  return exam.status === "PUBLISHED" && serverDate(exam.startTime).getTime() <= now && serverDate(exam.endTime).getTime() > now;
}

export async function showTeacherDashboard(main: HTMLElement, api: ApiClient, account: Account): Promise<void> {
  const exams = await api.request<ExamSummary[]>(apiPath("/api/teacher/exams"));
  const now = new Date();
  const live = exams.filter(inRange);
  const scheduled = exams.filter((exam) => exam.status === "PUBLISHED" && serverDate(exam.startTime) > now)
    .sort((a, b) => serverDate(a.startTime).getTime() - serverDate(b.startTime).getTime());
  const drafts = exams.filter((exam) => exam.status === "DRAFT");
  const relevant = exams.filter((exam) => exam.students > 0 &&
    (live.includes(exam) || (exam.type === "L1_CODING" && !exam.resultsReleased && exam.status !== "DRAFT")));
  const sessions = await Promise.all(relevant.map(async (exam) => ({
    exam, rows: await api.request<SubmissionRow[]>(apiPath(`/api/teacher/exams/${encodeURIComponent(exam.id)}/submissions`)),
  })));
  const toGrade = sessions.flatMap(({ exam, rows }) => exam.type === "L1_CODING" && !exam.resultsReleased
    ? rows.filter((row) => row.pendingGrading).map((row) => ({ exam, row }))
    : []);
  const activeCount = (id: string) => sessions.find(({ exam }) => exam.id === id)
    ?.rows.filter((row) => row.status === "IN_PROGRESS").length ?? 0;
  const today = exams.filter((exam) => exam.status !== "DRAFT" && serverDate(exam.startTime).toDateString() === now.toDateString())
    .sort((a, b) => serverDate(a.startTime).getTime() - serverDate(b.startTime).getTime());
  const register = today.length ? today : scheduled.slice(0, 3);
  const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: "full" }).format(now);

  main.innerHTML = `<div class="paper-dashboard">
    <div class="page-heading paper-page-heading">
      <div><p class="paper-label paper-inline">${icon("Calendar")} ${esc(dateLabel)}</p><h1>Teaching dashboard</h1>
      <p class="muted">Teacher register / ${esc(account.fullName)}</p></div>
      <a class="button primary" href="/teacher/exams/new">${icon("Plus")} Prepare new exam</a>
    </div>
    <section class="paper-register paper-reveal">
      <h2 class="paper-label paper-inline">${icon("Calendar")} ${today.length ? "Today's register" : "Upcoming register"}</h2>
      ${register.length ? `<ul>${register.map((exam) => {
        const status = live.includes(exam) ? "Live" : scheduled.includes(exam) ? "Scheduled" : "Closed";
        const href = status === "Live" ? livePath(exam.id) : editorPath(exam.id);
        return `<li><span class="mono">${formatDateTime(exam.startTime)}</span><a href="${href}">${esc(exam.title)}</a>
          ${chip(status, status === "Live" ? "info" : "neutral")}</li>`;
      }).join("")}</ul>` : `<p class="muted">No scheduled exams.</p>`}
    </section>
    <div class="stat-grid paper-register-stats paper-reveal">
      ${statCard("To grade", toGrade.length, "Submitted attempts", "Inbox")}
      ${statCard("Live now", live.length, `${live.reduce((total, exam) => total + activeCount(exam.id), 0)} active sessions`, "Radio")}
      ${statCard("Scheduled", scheduled.length, "Published and upcoming", "Calendar")}
      ${statCard("Drafts", drafts.length, "Not published yet", "FilePen")}
    </div>
    <div class="paper-dashboard-columns">
    <section class="paper-reveal">
      <div class="panel-heading"><h2>Grading queue</h2><a href="/teacher/submissions">All submissions</a></div>
      ${toGrade.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">Student</th><th scope="col">Exam</th><th scope="col">State</th><th scope="col">Action</th></tr></thead>
      <tbody>${toGrade.map(({ exam, row }) => `<tr><th scope="row">${esc(row.fullName)}</th><td>${esc(exam.title)}</td>
      <td>${chip("Submitted", "warn")}</td><td><a class="paper-inline" href="${reviewPath(exam.id, row.sessionId)}">Grade ${icon("ArrowRight")}</a></td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">Nothing waiting for grading.</p>`}
    </section>
    <section class="paper-reveal">
      <div class="panel-heading"><h2>Live sessions</h2><a href="/teacher/exams">All exams</a></div>
      ${live.length ? `<ul class="paper-live">${live.map((exam) => `<li><a href="${livePath(exam.id)}"><span class="live-dot" aria-hidden="true"></span>${esc(exam.title)}</a>
        <strong>${activeCount(exam.id)} active</strong></li>`).join("")}</ul>` : `<p class="muted">No exam is running right now.</p>`}
    </section></div></div>`;
  enterPaper(main);
}

function statCard(label: string, value: number, note: string, symbol?: string): string {
  return `<article class="stat-card"><p class="paper-inline">${symbol ? icon(symbol) : ""}${esc(label)}</p><strong>${value}</strong><span>${esc(note)}</span></article>`;
}

export async function showTeacherExams(main: HTMLElement, api: ApiClient): Promise<void> {
  const exams = await api.request<ExamSummary[]>(apiPath("/api/teacher/exams"));
  main.innerHTML = `
    <div class="page-heading"><div><p class="admin-context">Teacher</p><h1>Exams</h1></div>
    <a class="button primary" href="/teacher/exams/new">+ New exam</a></div>
    <form class="filter-bar" id="exam-filters">
      <div class="field"><label for="exam-search">Search title</label><input id="exam-search" type="search" placeholder="Search exams"></div>
      <div class="field"><label for="format-filter">Format</label><select id="format-filter"><option value="">All formats</option><option value="L1_CODING">L1 Coding</option><option value="L2_CTF">L2 CTF</option></select></div>
      <div class="field"><label for="status-filter">Status</label><select id="status-filter"><option value="">All statuses</option><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option></select></div>
    </form>
    <div class="table-wrap"><table class="data-table" id="exam-table"><thead><tr>
      <th scope="col">Title</th><th scope="col">Format</th><th scope="col">Group</th><th scope="col">Starts</th>
      <th scope="col">Status</th><th scope="col">Students</th><th scope="col">Graded</th><th scope="col">Result</th><th scope="col"><span class="sr-only">Actions</span></th>
    </tr></thead><tbody></tbody></table></div>
    <p class="muted" id="exam-count" role="status"></p>`;

  const body = q<HTMLTableSectionElement>(main, "#exam-table tbody");
  const count = q(main, "#exam-count");
  const search = q<HTMLInputElement>(main, "#exam-search");
  const format = q<HTMLSelectElement>(main, "#format-filter");
  const status = q<HTMLSelectElement>(main, "#status-filter");

  function render(): void {
    const term = search.value.trim().toLowerCase();
    const matching = exams.filter((exam) =>
      (!term || exam.title.toLowerCase().includes(term)) &&
      (!format.value || exam.type === format.value) &&
      (!status.value || exam.status === status.value));
    body.innerHTML = matching.map((exam) => `<tr>
      <th scope="row"><a href="${editorPath(exam.id)}">${esc(exam.title)}</a></th>
      <td>${statusChip(exam.type)}</td><td>${esc(exam.groupName ?? "All students")}</td>
      <td>${formatDateTime(exam.startTime)}</td><td>${statusChip(exam.status)}</td>
      <td>${exam.students}</td><td>${exam.graded}</td>
      <td>${exam.resultsReleased ? chip("Released", "ok") : chip("Pending", "neutral")}</td>
      <td class="row-actions"><a href="${editorPath(exam.id)}">Open</a>${exam.status === "PUBLISHED" ? ` · <a href="${livePath(exam.id)}">Live</a> · <a href="${resultsPath(exam.id)}">Results</a>` : ""}</td>
    </tr>`).join("");
    count.textContent = `${matching.length} of ${exams.length} exams`;
  }
  main.addEventListener("input", render);
  render();
}

// ------------------------------------------------------------------ builder

export async function showExamBuilder(main: HTMLElement, api: ApiClient, examId: string | null): Promise<void> {
  if (!examId) {
    const created = await api.request<ExamSummary>(apiPath("/api/teacher/exams"), "POST", { title: "Untitled exam", type: "L1_CODING" });
    window.location.replace(editorPath(created.id));
    return;
  }
  let exam = await api.request<ExamDetail>(apiPath(`/api/teacher/exams/${examId}`));
  let step = 0;

  main.innerHTML = `<div class="builder-shell">
    <div class="page-heading"><div><p class="admin-context"><a href="/teacher/exams">Exams</a> / Builder</p>
      <h1 id="builder-title">${esc(exam.title)}</h1><p class="muted" id="builder-meta"></p></div>
      <div class="card-actions"><span class="save-state" id="draft-state" role="status"></span><button class="button primary" id="publish-top" type="button">Publish</button></div>
    </div>
    <nav class="stepper" aria-label="Exam builder steps">
      ${["Details", "Questions", "Schedule", "Review"].map((label, index) => `<button type="button" data-step="${index}"><span>${index + 1}</span>${label}</button>`).join("")}
    </nav>
    <div class="builder-body"></div>
  </div>`;

  const body = q(main, ".builder-body");
  const title = q(main, "#builder-title");
  const meta = q(main, "#builder-meta");
  const state = q(main, "#draft-state");
  const steps = Array.from(main.querySelectorAll<HTMLButtonElement>("[data-step]"));

  function paintHeader(): void {
    title.textContent = exam.title;
    const items = exam.type === "L1_CODING" ? exam.questions.length : exam.challenges.length;
    meta.innerHTML = `${statusChip(exam.type)} ${statusChip(exam.status)} · ${duration(exam.durationMinutes)} · ${items} ${items === 1 ? "item" : "items"}`;
    steps.forEach((button, index) => button.setAttribute("aria-current", String(index === step)));
  }

  function markSaved(): void {
    state.textContent = `Draft saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  }

  async function reload(): Promise<void> {
    exam = await api.request<ExamDetail>(apiPath(`/api/teacher/exams/${examId}`));
    paintHeader();
    paint();
  }

  function paint(): void {
    paintHeader();
    if (step === 0) body.innerHTML = detailsPanel();
    else if (step === 1) body.innerHTML = exam.type === "L1_CODING" ? questionsPanel() : challengesPanel();
    else if (step === 2) body.innerHTML = schedulePanel();
    else body.innerHTML = reviewPanel();
    bind();
  }

  function detailsPanel(): string {
    return `<section class="panel">
      <h2>Exam details</h2>
      <form id="details-form" class="form-grid">
        <div class="field span-2"><label for="exam-title">Title</label><input id="exam-title" name="title" maxlength="200" required value="${esc(exam.title)}"></div>
        <div class="field span-2"><label>Format</label><div class="radio-cards">
          ${radio("type", "L1_CODING", "L1 · Coding", "Ordered coding questions", exam.type)}
          ${radio("type", "L2_CTF", "L2 · CTF", "Flag challenges with labs", exam.type)}
        </div></div>
        <div class="field"><label for="exam-duration">Duration (minutes)</label><input id="exam-duration" name="durationMinutes" type="number" min="1" max="600" value="${exam.durationMinutes}"></div>
        <div class="field"><label for="exam-group">Group</label><input id="exam-group" name="groupName" maxlength="64" value="${esc(exam.groupName ?? "")}" placeholder="Optional group name"></div>
        <div class="field span-2"><label for="exam-description">Description</label><textarea id="exam-description" name="description" rows="3">${esc(exam.description ?? "")}</textarea></div>
        <div class="field span-2"><label for="exam-instructions">Student instructions</label><textarea id="exam-instructions" name="instructions" rows="5">${esc(exam.instructions ?? "")}</textarea></div>
        <div class="form-actions span-2"><button class="button primary" type="submit">Save details</button><button class="button neutral" type="button" data-next>Continue</button></div>
      </form>
    </section>`;
  }

  function radio(name: string, value: string, label: string, note: string, current: string): string {
    return `<label class="radio-card"><input type="radio" name="${name}" value="${value}" ${current === value ? "checked" : ""}><span><strong>${label}</strong><small>${note}</small></span></label>`;
  }

  function questionsPanel(): string {
    return `<section class="panel">
      <div class="panel-heading"><h2>Questions</h2><button class="button secondary" type="button" id="new-question">+ Add question</button></div>
      <p class="muted">Total: ${exam.questions.reduce((sum, question) => sum + question.points, 0)} points across ${exam.questions.length} questions.</p>
      <div id="question-editor"></div>
      <ol class="item-list">${exam.questions.map((question) => `<li class="item-row">
        <div><strong>${esc(question.title)}</strong><p class="muted">${question.points} points · ${question.allowedLanguages.join(", ")} · ${question.tests.length} ${question.tests.length === 1 ? "test" : "tests"}</p></div>
        <div class="row-actions"><button type="button" class="button neutral" data-edit-question="${question.id}">Edit</button>
        <button type="button" class="button danger-outline" data-delete-question="${question.id}">Delete</button></div>
      </li>`).join("") || `<li class="muted">No questions yet. Add one to continue.</li>`}</ol>
    </section>`;
  }

  function challengesPanel(): string {
    return `<section class="panel">
      <div class="panel-heading"><h2>Challenges</h2><button class="button secondary" type="button" id="new-challenge">+ Add challenge</button></div>
      <p class="muted">Total: ${exam.challenges.reduce((sum, challenge) => sum + challenge.points, 0)} points across ${exam.challenges.length} challenges.</p>
      <div id="challenge-editor"></div>
      <ol class="item-list">${exam.challenges.map((challenge) => `<li class="item-row">
        <div><strong>${esc(challenge.title)}</strong><p class="muted">${challenge.points} points · ${esc(challenge.category ?? "Uncategorised")} · ${challenge.flagSet ? "Flag set" : "No flag"}</p></div>
        <div class="row-actions"><button type="button" class="button neutral" data-edit-challenge="${challenge.id}">Edit</button>
        <button type="button" class="button danger-outline" data-delete-challenge="${challenge.id}">Delete</button></div>
      </li>`).join("") || `<li class="muted">No challenges yet. Add one to continue.</li>`}</ol>
    </section>`;
  }

  function schedulePanel(): string {
    return `<section class="panel">
      <h2>Schedule and access</h2>
      <form id="schedule-form" class="form-grid">
        <div class="field"><label for="schedule-start">Opens</label><input id="schedule-start" name="startTime" type="datetime-local" required value="${toLocalInput(exam.startTime)}"></div>
        <div class="field"><label for="schedule-end">Closes</label><input id="schedule-end" name="endTime" type="datetime-local" required value="${toLocalInput(exam.endTime)}"></div>
        <div class="field"><label for="schedule-duration">Duration (minutes)</label><input id="schedule-duration" name="durationMinutes" type="number" min="1" max="600" value="${exam.durationMinutes}"></div>
        <div class="field"><label for="schedule-group">Group</label><input id="schedule-group" name="groupName" maxlength="64" value="${esc(exam.groupName ?? "")}"></div>
        <label class="check-row span-2"><input type="checkbox" name="allowResume" ${exam.allowResume ? "checked" : ""}> Allow students to resume after disconnect</label>
        <label class="check-row span-2"><input type="checkbox" name="showClassAverage" ${exam.showClassAverage ? "checked" : ""}> Show class average in released results</label>
        <label class="check-row span-2"><input type="checkbox" name="monitoringEnabled" ${exam.monitoringEnabled ? "checked" : ""}> Record monitoring events</label>
        <div class="field span-2"><label>Extra students</label><div id="student-options" class="student-options"><p class="muted">Loading students…</p></div></div>
        <div class="form-actions span-2"><button class="button primary" type="submit">Save schedule</button><button class="button neutral" type="button" data-next>Continue</button></div>
      </form>
    </section>`;
  }

  function reviewPanel(): string {
    return `<section class="panel">
      <h2>Review and publish</h2>
      <div class="checklist">${exam.checklist.length
        ? exam.checklist.map((item) => `<p class="check warn">⚠ ${esc(item)}</p>`).join("")
        : `<p class="check ok">✓ The exam is ready to publish.</p>`}</div>
      <dl class="summary-grid">
        <div><dt>Format</dt><dd>${exam.type === "L1_CODING" ? "L1 Coding" : "L2 CTF"}</dd></div>
        <div><dt>Duration</dt><dd>${duration(exam.durationMinutes)}</dd></div>
        <div><dt>Opens</dt><dd>${formatDateTime(exam.startTime)}</dd></div>
        <div><dt>Closes</dt><dd>${formatDateTime(exam.endTime)}</dd></div>
        <div><dt>Items</dt><dd>${exam.type === "L1_CODING" ? exam.questions.length : exam.challenges.length}</dd></div>
        <div><dt>Status</dt><dd>${statusChip(exam.status)}</dd></div>
      </dl>
      <div class="form-actions"><button class="button primary" type="button" id="publish-exam" ${exam.checklist.length ? "disabled" : ""}>Publish exam</button>
      ${exam.status === "PUBLISHED" ? `<a class="button neutral" href="${livePath(exam.id)}">Open live progress</a>` : ""}</div>
      ${exam.status === "PUBLISHED" ? `<p class="muted">Published ${formatDateTime(exam.publishedAt)}.</p>` : ""}
    </section>`;
  }

  function testRows(tests: Test[]): string {
    return tests.map((test) => `<div class="test-row">
      <input class="test-input" placeholder="Input" value="${esc(test.input ?? "")}">
      <input class="test-expected" placeholder="Expected output" value="${esc(test.expectedOutput ?? "")}">
      <label class="check-row"><input class="test-hidden" type="checkbox" ${test.hidden ? "checked" : ""}> Hidden</label>
      <button type="button" class="button neutral" data-remove-test>Remove</button>
    </div>`).join("");
  }

  function questionEditor(question: Question | null): string {
    return `<form class="editor-panel" id="question-form">
      <h3>${question ? "Edit question" : "New question"}</h3>
      <div class="form-grid">
        <div class="field span-2"><label for="question-title">Title</label><input id="question-title" name="title" value="${esc(question?.title ?? "")}" required></div>
        <div class="field"><label for="question-points">Points</label><input id="question-points" name="points" type="number" min="1" value="${question?.points ?? 10}"></div>
        <div class="field"><label for="question-time">Time limit (seconds)</label><input id="question-time" name="timeLimitSeconds" type="number" min="1" value="${question?.timeLimitSeconds ?? 2}"></div>
        <div class="field span-2"><label>Languages</label><div class="check-row">${["JAVA", "PHP"].map((language) => `<label><input type="checkbox" name="language" value="${language}" ${(question?.allowedLanguages ?? ["JAVA", "PHP"]).includes(language) ? "checked" : ""}> ${language}</label>`).join("")}</div></div>
        <div class="field span-2"><label for="question-statement">Statement</label><textarea id="question-statement" name="statement" rows="5" required>${esc(question?.statement ?? "")}</textarea></div>
        <div class="field span-2"><label for="question-starter">Starter code</label><textarea id="question-starter" name="starterCode" rows="6" class="code-input">${esc(question?.starterCode ?? "")}</textarea></div>
        <div class="field span-2"><label>Test cases</label><div id="test-rows">${testRows(question?.tests ?? [])}</div>
        <button class="button neutral" type="button" id="add-test">+ Add test case</button></div>
      </div>
      <div class="form-actions"><button class="button primary" type="submit">Save question</button><button class="button neutral" type="button" id="cancel-editor">Cancel</button></div>
    </form>`;
  }

  function challengeEditor(challenge: Challenge | null): string {
    return `<form class="editor-panel" id="challenge-form">
      <h3>${challenge ? "Edit challenge" : "New challenge"}</h3>
      <div class="form-grid">
        <div class="field span-2"><label for="challenge-title">Title</label><input id="challenge-title" name="title" value="${esc(challenge?.title ?? "")}" required></div>
        <div class="field"><label for="challenge-points">Points</label><input id="challenge-points" name="points" type="number" min="1" value="${challenge?.points ?? 100}"></div>
        <div class="field"><label for="challenge-category">Category</label><input id="challenge-category" name="category" value="${esc(challenge?.category ?? "")}"></div>
        <div class="field"><label for="challenge-difficulty">Difficulty</label><select id="challenge-difficulty" name="difficulty"><option value="">Choose</option>${["Easy", "Medium", "Hard"].map((level) => `<option ${challenge?.difficulty === level ? "selected" : ""}>${level}</option>`).join("")}</select></div>
        <div class="field"><label for="challenge-attempts">Max attempts</label><input id="challenge-attempts" name="maxAttempts" type="number" min="1" value="${challenge?.maxAttempts ?? 10}"></div>
        <div class="field span-2"><label for="challenge-description">Description</label><textarea id="challenge-description" name="description" rows="5" required>${esc(challenge?.description ?? "")}</textarea></div>
        <div class="field"><label for="challenge-flag">Flag ${challenge?.flagSet ? "(leave blank to keep current)" : ""}</label><input id="challenge-flag" name="flag" autocomplete="off" spellcheck="false" placeholder="SUPNUM{...}"></div>
        <div class="field"><label for="challenge-lab">Lab template</label><input id="challenge-lab" name="labTemplate" value="${esc(challenge?.labTemplate ?? "")}" placeholder="web-basic"></div>
        <div class="field"><label for="challenge-port">Lab port</label><input id="challenge-port" name="labPort" type="number" min="1" max="65535" value="${challenge?.labPort ?? ""}"></div>
        <label class="check-row"><input type="checkbox" name="caseSensitive" ${challenge?.caseSensitive ?? true ? "checked" : ""}> Flag is case-sensitive</label>
        <div class="field span-2"><label>Hints</label><div id="hint-rows">${(challenge?.hints ?? []).map((hint) => `<div class="test-row"><input class="hint-text" placeholder="Hint text" value="${esc(hint.text)}"><input class="hint-cost" type="number" min="0" placeholder="Cost" value="${hint.cost}"><button type="button" class="button neutral" data-remove-hint>Remove</button></div>`).join("")}</div>
        <button class="button neutral" type="button" id="add-hint">+ Add hint</button></div>
      </div>
      <div class="form-actions"><button class="button primary" type="submit">Save challenge</button><button class="button neutral" type="button" id="cancel-editor">Cancel</button></div>
    </form>`;
  }

  function bind(): void {
    main.querySelectorAll<HTMLElement>("[data-step]").forEach((button) => button.addEventListener("click", () => {
      step = Number(button.dataset.step);
      paint();
    }));
    main.querySelectorAll<HTMLElement>("[data-next]").forEach((button) => button.addEventListener("click", () => {
      step = Math.min(3, step + 1);
      paint();
    }));
    const publishTop = q<HTMLButtonElement>(main, "#publish-top");
    publishTop.onclick = () => { step = 3; paint(); };

    if (step === 0) {
      const form = q<HTMLFormElement>(main, "#details-form");
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const values = new FormData(form);
        try {
          exam = await api.request<ExamDetail>(apiPath(`/api/teacher/exams/${examId}`), "PUT", {
            title: values.get("title"), type: values.get("type"), durationMinutes: Number(values.get("durationMinutes")),
            groupName: values.get("groupName"), description: values.get("description"), instructions: values.get("instructions"),
          });
          markSaved(); paint();
        } catch (error) { window.alert(errorText(error)); }
      });
    }

    if (step === 1 && exam.type === "L1_CODING") bindQuestions();
    if (step === 1 && exam.type === "L2_CTF") bindChallenges();
    if (step === 2) bindSchedule();
    if (step === 3) bindReview();
  }

  function bindQuestions(): void {
    const editor = q(main, "#question-editor");
    let editing: Question | null = null;
    const open = (question: Question | null) => { editing = question; editor.innerHTML = questionEditor(question); bindQuestionForm(editing); };
    q(main, "#new-question").addEventListener("click", () => open(null));
    main.querySelectorAll<HTMLElement>("[data-edit-question]").forEach((button) => button.addEventListener("click", () => {
      open(exam.questions.find((question) => question.id === button.dataset.editQuestion) ?? null);
      editor.scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    main.querySelectorAll<HTMLElement>("[data-delete-question]").forEach((button) => button.addEventListener("click", async () => {
      if (!window.confirm("Delete this question?")) return;
      await api.request(apiPath(`/api/teacher/exams/${examId}/questions/${button.dataset.deleteQuestion}`), "DELETE");
      await reload();
    }));

    function bindQuestionForm(_current: Question | null): void {
      const form = editor.querySelector<HTMLFormElement>("#question-form");
      if (!form) return;
      form.querySelector("#add-test")!.addEventListener("click", () => {
        const row = document.createElement("div");
        row.className = "test-row";
        row.innerHTML = `<input class="test-input" placeholder="Input"><input class="test-expected" placeholder="Expected output"><label class="check-row"><input class="test-hidden" type="checkbox"> Hidden</label><button type="button" class="button neutral" data-remove-test>Remove</button>`;
        row.querySelector("[data-remove-test]")!.addEventListener("click", () => row.remove());
        form.querySelector("#test-rows")!.append(row);
      });
      form.querySelectorAll("[data-remove-test]").forEach((button) => button.addEventListener("click", () => (button as HTMLElement).closest(".test-row")!.remove()));
      form.querySelector("#cancel-editor")!.addEventListener("click", () => { editor.innerHTML = ""; });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const values = new FormData(form);
        const tests = Array.from(form.querySelectorAll<HTMLElement>(".test-row")).map((row) => ({
          input: row.querySelector<HTMLInputElement>(".test-input")?.value ?? "",
          expectedOutput: row.querySelector<HTMLInputElement>(".test-expected")?.value ?? "",
          hidden: row.querySelector<HTMLInputElement>(".test-hidden")?.checked ?? false,
        }));
        const languages = Array.from(form.querySelectorAll<HTMLInputElement>('input[name="language"]:checked')).map((input) => input.value);
        const payload = {
          title: values.get("title"), points: Number(values.get("points")),
          timeLimitSeconds: Number(values.get("timeLimitSeconds")), statement: values.get("statement"),
          starterCode: values.get("starterCode"), allowedLanguages: languages, tests,
        };
        try {
          await api.request(apiPath(editing
            ? `/api/teacher/exams/${examId}/questions/${editing.id}`
            : `/api/teacher/exams/${examId}/questions`), editing ? "PUT" : "POST", payload);
          markSaved(); await reload();
        } catch (error) { window.alert(errorText(error)); }
      });
    }
  }

  function bindChallenges(): void {
    const editor = q(main, "#challenge-editor");
    let editing: Challenge | null = null;
    const open = (challenge: Challenge | null) => { editing = challenge; editor.innerHTML = challengeEditor(challenge); bindChallengeForm(); };
    q(main, "#new-challenge").addEventListener("click", () => open(null));
    main.querySelectorAll<HTMLElement>("[data-edit-challenge]").forEach((button) => button.addEventListener("click", () => {
      open(exam.challenges.find((challenge) => challenge.id === button.dataset.editChallenge) ?? null);
      editor.scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    main.querySelectorAll<HTMLElement>("[data-delete-challenge]").forEach((button) => button.addEventListener("click", async () => {
      if (!window.confirm("Delete this challenge?")) return;
      await api.request(apiPath(`/api/teacher/exams/${examId}/challenges/${button.dataset.deleteChallenge}`), "DELETE");
      await reload();
    }));

    function bindChallengeForm(): void {
      const form = editor.querySelector<HTMLFormElement>("#challenge-form");
      if (!form) return;
      form.querySelector("#add-hint")!.addEventListener("click", () => {
        const row = document.createElement("div");
        row.className = "test-row";
        row.innerHTML = `<input class="hint-text" placeholder="Hint text"><input class="hint-cost" type="number" min="0" placeholder="Cost" value="0"><button type="button" class="button neutral" data-remove-hint>Remove</button>`;
        row.querySelector("[data-remove-hint]")!.addEventListener("click", () => row.remove());
        form.querySelector("#hint-rows")!.append(row);
      });
      form.querySelectorAll("[data-remove-hint]").forEach((button) => button.addEventListener("click", () => (button as HTMLElement).closest(".test-row")!.remove()));
      form.querySelector("#cancel-editor")!.addEventListener("click", () => { editor.innerHTML = ""; });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const values = new FormData(form);
        const hints = Array.from(form.querySelectorAll<HTMLElement>(".test-row")).map((row) => ({
          text: row.querySelector<HTMLInputElement>(".hint-text")?.value ?? "",
          cost: Number(row.querySelector<HTMLInputElement>(".hint-cost")?.value ?? 0),
        }));
        const payload = {
          title: values.get("title"), points: Number(values.get("points")), category: values.get("category"),
          difficulty: values.get("difficulty"), description: values.get("description"), flag: values.get("flag"),
          caseSensitive: form.querySelector<HTMLInputElement>('input[name="caseSensitive"]')!.checked,
          maxAttempts: Number(values.get("maxAttempts")), labTemplate: values.get("labTemplate"),
          labPort: values.get("labPort") ? Number(values.get("labPort")) : null, hints,
        };
        try {
          await api.request(apiPath(editing
            ? `/api/teacher/exams/${examId}/challenges/${editing.id}`
            : `/api/teacher/exams/${examId}/challenges`), editing ? "PUT" : "POST", payload);
          markSaved(); await reload();
        } catch (error) { window.alert(errorText(error)); }
      });
    }
  }

  function bindSchedule(): void {
    const form = q<HTMLFormElement>(main, "#schedule-form");
    void api.request<StudentOption[]>(apiPath("/api/teacher/students")).then((students) => {
      const container = q(main, "#student-options");
      container.innerHTML = students.map((student) => `<label class="student-option"><input type="checkbox" name="studentId" value="${esc(student.id)}" ${exam.enrolledStudentIds.includes(student.id) ? "checked" : ""}>
        <span>${esc(student.fullName)} <small>${esc(student.username)}${student.groupName ? ` · ${esc(student.groupName)}` : ""}</small></span></label>`).join("") || `<p class="muted">No students yet.</p>`;
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = new FormData(form);
      try {
        exam = await api.request<ExamDetail>(apiPath(`/api/teacher/exams/${examId}/schedule`), "PUT", {
          startTime: toServerTime(String(values.get("startTime") ?? "")),
          endTime: toServerTime(String(values.get("endTime") ?? "")),
          durationMinutes: Number(values.get("durationMinutes")), groupName: values.get("groupName"),
          allowResume: form.querySelector<HTMLInputElement>('input[name="allowResume"]')!.checked,
          showClassAverage: form.querySelector<HTMLInputElement>('input[name="showClassAverage"]')!.checked,
          monitoringEnabled: form.querySelector<HTMLInputElement>('input[name="monitoringEnabled"]')!.checked,
          studentIds: Array.from(form.querySelectorAll<HTMLInputElement>('input[name="studentId"]:checked')).map((input) => input.value),
        });
        markSaved(); paint();
      } catch (error) { window.alert(errorText(error)); }
    });
  }

  function bindReview(): void {
    const publish = q<HTMLButtonElement>(main, "#publish-exam");
    publish.addEventListener("click", async () => {
      publish.disabled = true;
      try {
        exam = await api.request<ExamDetail>(apiPath(`/api/teacher/exams/${examId}/publish`), "POST");
        markSaved(); paint();
      } catch (error) {
        window.alert(errorText(error));
        publish.disabled = false;
      }
    });
  }

  paint();
}

// --------------------------------------------------------------- live page

export async function showLive(main: HTMLElement, api: ApiClient, examId: string): Promise<void> {
  const [exam, initial] = await Promise.all([
    api.request<ExamDetail>(apiPath(`/api/teacher/exams/${examId}`)),
    api.request<ProgressRow[]>(apiPath(`/api/teacher/exams/${examId}/progress`)),
  ]);
  main.innerHTML = `<div class="page-heading"><div><p class="admin-context"><a href="/teacher/exams">Exams</a> / Live</p><h1>${esc(exam.title)}</h1>
    <p class="muted">${statusChip(exam.type)} ${statusChip(exam.status)} · closes ${formatDateTime(exam.endTime)}</p></div>
    <div class="card-actions"><span class="mono" id="live-timer" role="timer"></span>
    <button class="button secondary" type="button" id="extend">+ Add 10 min</button>
    <button class="button danger-outline" type="button" id="end-all">End exam for all</button></div></div>
    <div class="stat-grid" id="live-stats"></div>
    <div class="filter-bar"><div class="field"><label for="live-search">Search students</label><input id="live-search" type="search" placeholder="Name or username"></div>
    <div class="field"><label for="live-filter">Status</label><select id="live-filter"><option value="">All</option><option value="IN_PROGRESS">Writing</option><option value="COMPLETED">Completed</option><option value="ATTENTION">Needs attention</option></select></div></div>
    <p class="inline-notice warn" id="live-freshness" role="status">Live data · updates every 5 seconds</p>
    <div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">Student</th><th scope="col">Progress</th><th scope="col">Last save</th><th scope="col">Status</th><th scope="col">Score</th></tr></thead><tbody id="live-rows"></tbody></table></div>`;

  let rows = initial;
  const search = q<HTMLInputElement>(main, "#live-search");
  const filter = q<HTMLSelectElement>(main, "#live-filter");
  const timer = q(main, "#live-timer");
  const deadline = new Date(exam.endTime).getTime();

  function render(): void {
    const term = search.value.trim().toLowerCase();
    const visible = rows.filter((row) => (!term || [row.fullName, row.username].some((value) => value.toLowerCase().includes(term)))
      && (!filter.value || (filter.value === "ATTENTION" ? row.needsAttention : row.status === filter.value)));
    q(main, "#live-rows").innerHTML = visible.map((row) => `<tr class="${row.needsAttention ? "attention" : ""}">
      <th scope="row">${esc(row.fullName)}<br><small class="muted">${esc(row.username)}</small></th>
      <td><div class="progress-track"><span style="width:${row.total ? Math.round(row.submitted * 100 / row.total) : 0}%"></span></div><small>${row.submitted} / ${row.total}</small></td>
      <td>${formatDateTime(row.lastSaveAt)}</td>
      <td>${row.needsAttention ? chip("No save 30+ min", "warn") : statusChip(row.status)}</td>
      <td>${row.score} / ${row.maxScore}</td></tr>`).join("")
      || `<tr><td colspan="5" class="muted">No students match.</td></tr>`;
    q(main, "#live-stats").innerHTML = [
      statCard("Writing", rows.filter((row) => row.status === "IN_PROGRESS").length, "Active sessions"),
      statCard("Completed", rows.filter((row) => row.status === "COMPLETED").length, "Submitted"),
      statCard("Needs attention", rows.filter((row) => row.needsAttention).length, "No save for 30+ min"),
      statCard("Average score", Math.round(rows.reduce((sum, row) => sum + row.score, 0) / Math.max(1, rows.length)), "Current points"),
    ].join("");
  }

  function tick(): void {
    const remaining = Math.max(0, Math.round((deadline - Date.now()) / 1000));
    timer.textContent = clock(remaining);
    timer.classList.toggle("warn", remaining <= 600 && remaining > 60);
    timer.classList.toggle("danger", remaining <= 60);
  }

  search.addEventListener("input", render);
  filter.addEventListener("change", render);
  q(main, "#extend").addEventListener("click", async () => {
    if (!window.confirm("Add 10 minutes to every active session?")) return;
    await api.request(apiPath(`/api/teacher/exams/${examId}/extend`), "POST", { minutes: 10 });
  });
  q(main, "#end-all").addEventListener("click", async () => {
    if (!window.confirm("End the exam for every student now?")) return;
    await api.request(apiPath(`/api/teacher/exams/${examId}/end`), "POST");
    refresh();
  });
  async function refresh(): Promise<void> {
    const freshness = q(main, "#live-freshness");
    try {
      rows = await api.request<ProgressRow[]>(apiPath(`/api/teacher/exams/${examId}/progress`));
      freshness.textContent = `Live data · updated ${new Date().toLocaleTimeString()}`;
      freshness.classList.remove("warn");
      render();
    } catch {
      freshness.textContent = "Connection lost. Showing the last known progress.";
      freshness.classList.add("warn");
    }
  }
  tick();
  render();
  window.setInterval(tick, 1000);
  window.setInterval(refresh, 5000);
}

// ------------------------------------------------------------ submissions

export async function showSubmissions(main: HTMLElement, api: ApiClient, examId: string | null): Promise<void> {
  const exams = await api.request<ExamSummary[]>(apiPath("/api/teacher/exams"));
  const selected = examId ?? exams[0]?.id ?? null;
  const rows = selected ? await api.request<SubmissionRow[]>(apiPath(`/api/teacher/exams/${selected}/submissions`)) : [];
  main.innerHTML = `<div class="page-heading"><div><p class="admin-context">Teacher</p><h1>Submissions</h1>
    <p class="muted">Review, grade, and export student work.</p></div></div>
    <div class="filter-bar"><div class="field"><label for="submission-exam">Exam</label><select id="submission-exam">
      ${exams.map((exam) => `<option value="${exam.id}" ${exam.id === selected ? "selected" : ""}>${esc(exam.title)}</option>`).join("")}
    </select></div><div class="field"><label for="submission-search">Search</label><input id="submission-search" type="search" placeholder="Student name"></div>
    <div class="field"><label for="submission-filter">Status</label><select id="submission-filter"><option value="">All</option><option value="COMPLETED">Completed</option><option value="IN_PROGRESS">Writing</option><option value="NOT_STARTED">Not started</option></select></div>
    <div class="field field-end"><button class="button neutral" type="button" id="export-csv">Export CSV</button></div></div>
    <p class="muted" id="submission-count" role="status"></p>
    <div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">Student</th><th scope="col">Status</th><th scope="col">Submitted</th><th scope="col">Graded</th><th scope="col">Score</th><th scope="col"></th></tr></thead><tbody id="submission-rows"></tbody></table></div>`;

  const select = q<HTMLSelectElement>(main, "#submission-exam");
  select.addEventListener("change", () => window.location.assign(`/teacher/submissions/${encodeURIComponent(select.value)}`));
  const search = q<HTMLInputElement>(main, "#submission-search");
  const filter = q<HTMLSelectElement>(main, "#submission-filter");
  function render(): void {
    const term = search.value.trim().toLowerCase();
    const visible = rows.filter((row) => (!term || [row.fullName, row.username].some((value) => value.toLowerCase().includes(term)))
      && (!filter.value || row.status === filter.value));
    q(main, "#submission-rows").innerHTML = visible.map((row) => `<tr>
      <th scope="row">${esc(row.fullName)}<br><small class="muted">${esc(row.username)}</small></th>
      <td>${statusChip(row.status)}</td><td>${row.submitted} / ${row.total}</td><td>${row.graded} / ${row.total}</td>
      <td>${row.score} / ${row.maxScore}</td>
      <td><a href="${reviewPath(selected!, row.sessionId)}">Review</a></td></tr>`).join("")
      || `<tr><td colspan="6" class="muted">No submissions match.</td></tr>`;
    q(main, "#submission-count").textContent = `${visible.length} of ${rows.length} students`;
  }
  search.addEventListener("input", render);
  filter.addEventListener("change", render);
  q(main, "#export-csv").addEventListener("click", () => {
    const header = "Student,Username,Status,Submitted,Graded,Score,Max";
    const lines = rows.map((row) => [row.fullName, row.username, row.status, row.submitted, row.graded, row.score, row.maxScore]
      .map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","));
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "submissions.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  });
  render();
}

export async function showReview(main: HTMLElement, api: ApiClient, examId: string, sessionId: string): Promise<void> {
  const detail = await api.request<SubmissionDetail>(apiPath(`/api/teacher/exams/${examId}/submissions/${sessionId}`));
  main.innerHTML = `<div class="page-heading"><div><p class="admin-context"><a href="/teacher/submissions/${encodeURIComponent(examId)}">Submissions</a> / Review</p>
    <h1>${esc(detail.fullName)}</h1><p class="muted">${statusChip(detail.type)} ${statusChip(detail.status)} · ${detail.score} / ${detail.maxScore} points</p></div>
    <a class="button neutral" href="/teacher/submissions/${encodeURIComponent(examId)}">Back to list</a></div>
    <form id="grade-form"><div class="review-layout"><div class="review-items">
      ${detail.items.map((item, index) => `<article class="panel">
        <div class="panel-heading"><h2>${esc(item.title)}</h2><span>${item.maxScore} pts</span></div>
        <p class="muted">${item.category ? `${esc(item.category)} · ` : ""}${item.submitted ? "Submitted" : "Not answered"}${item.attempts ? ` · ${item.attempts} flag attempts` : ""}</p>
        ${item.code ? `<pre class="code-view" aria-label="Submitted code">${esc(item.code)}</pre>` : ""}
        ${detail.type === "L1_CODING" ? `<div class="form-grid">
          <div class="field"><label for="score-${index}">Score (0–${item.maxScore})</label><input id="score-${index}" class="grade-score" data-item="${esc(item.itemId)}" type="number" min="0" max="${item.maxScore}" value="${item.score ?? ""}"></div>
          <div class="field"><label for="feedback-${index}">Feedback</label><input id="feedback-${index}" class="grade-feedback" data-item="${esc(item.itemId)}" value="${esc(item.feedback ?? "")}"></div>
        </div>` : ""}
      </article>`).join("")}
    </div></div>
    ${detail.type === "L1_CODING" ? `<div class="form-actions"><button class="button primary" type="submit">Save grade</button><a class="button neutral" href="/teacher/submissions/${encodeURIComponent(examId)}">Back to list</a></div>` : ""}
    </form>`;
  const form = q<HTMLFormElement>(main, "#grade-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const scores = Array.from(main.querySelectorAll<HTMLInputElement>(".grade-score")).map((input) => ({
      questionId: input.dataset.item, score: input.value === "" ? 0 : Number(input.value),
      feedback: main.querySelector<HTMLInputElement>(`.grade-feedback[data-item="${input.dataset.item}"]`)?.value ?? "",
    }));
    try {
      await api.request(apiPath(`/api/teacher/exams/${examId}/submissions/${sessionId}/grade`), "PUT", { answers: scores });
      window.location.assign(`/teacher/submissions/${encodeURIComponent(examId)}`);
    } catch (error) { window.alert(errorText(error)); }
  });
}

export async function showTeacherResults(main: HTMLElement, api: ApiClient, examId: string): Promise<void> {
  const [stats, exam, rows] = await Promise.all([
    api.request<Stats>(apiPath(`/api/teacher/exams/${examId}/stats`)),
    api.request<ExamDetail>(apiPath(`/api/teacher/exams/${examId}`)),
    api.request<SubmissionRow[]>(apiPath(`/api/teacher/exams/${examId}/submissions`)),
  ]);
  main.innerHTML = `<div class="page-heading"><div><p class="admin-context"><a href="/teacher/exams">Exams</a> / Results</p>
    <h1>${esc(exam.title)}</h1><p class="muted">${stats.completed} graded attempts · ${stats.released ? "Results released" : "Not released"}</p></div>
    <div class="card-actions"><a class="button neutral" href="/teacher/submissions/${encodeURIComponent(examId)}">Submissions</a>
    <button class="button primary" id="release" type="button" ${stats.released || stats.completed === 0 ? "disabled" : ""}>${stats.released ? "Released" : `Release to ${stats.completed} students`}</button></div></div>
    <div class="stat-grid">
      ${statCard("Average", stats.average, `out of ${stats.maxScore}`)}
      ${statCard("Highest", stats.highest, "Best score")}
      ${statCard("Pass rate", stats.passRate, "50% or more")}
      ${statCard("Completed", stats.completed, "Finished sessions")}
    </div>
    <section class="panel"><h2>Score distribution</h2>
      <div class="histogram">${stats.distribution.map((count, index) => {
        const height = Math.max(4, Math.round(count * 120 / Math.max(1, ...stats.distribution)));
        return `<div class="histogram-bar"><span style="height:${height}px"></span><small>${index * 10}%</small><em>${count}</em></div>`;
      }).join("")}</div>
    </section>
    <section class="panel"><h2>Students</h2>
      <div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">Student</th><th scope="col">Status</th><th scope="col">Score</th><th scope="col">Finished</th></tr></thead>
      <tbody>${rows.map((row) => `<tr><th scope="row">${esc(row.fullName)}</th><td>${statusChip(row.status)}</td><td>${row.score} / ${row.maxScore}</td><td>${formatDateTime(row.endedAt)}</td></tr>`).join("")}</tbody></table></div>
    </section>`;
  q(main, "#release").addEventListener("click", async () => {
    if (!window.confirm("Release results to all students? This cannot be undone.")) return;
    await api.request(apiPath(`/api/teacher/exams/${examId}/release-results`), "POST");
    window.location.reload();
  });
}
