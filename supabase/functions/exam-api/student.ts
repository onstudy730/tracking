import type { TransactionSql } from "npm:postgres@3.4.7";
import { type Account, ApiError, db, objectBody, requireRole, string } from "./core.ts";
import { matchesFlag } from "./flags.ts";

type Exam = {
  id: string; title: string; type: "L1_CODING" | "L2_CTF"; status: string;
  description: string | null; instructions: string | null; start_time: Date; end_time: Date;
  duration_minutes: number; allow_resume: boolean; show_class_average: boolean;
  monitoring_enabled: boolean; results_released_at: Date | null;
};
type Session = {
  id: string; exam_id: string; student_id: string; status: string; started_at: Date | null;
  deadline_at: Date | null; ended_at: Date | null;
};
type ExamListing = Exam & {
  session_id: string | null; session_status: string | null; deadline_at: Date | null;
  item_count: number; max_score: number;
};

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ended = () => new ApiError(409, "SESSION_ENDED", "The exam session has ended. Your saved work was submitted.");
const notFound = () => new ApiError(404, "NOT_FOUND", "Page not found.");

function seconds(deadline: Date | null): number {
  return deadline ? Math.max(0, Math.floor((deadline.getTime() - Date.now()) / 1000)) : 0;
}

async function expire(accountId: string): Promise<void> {
  await db`update exam_platform.exam_session set status = 'COMPLETED', ended_at = deadline_at
    where student_id = ${accountId} and status = 'IN_PROGRESS' and deadline_at <= now()`;
}

function assignable() {
  return db`(
    exists (select 1 from exam_platform.exam_enrollment n where n.exam_id = e.id and n.student_id = a.id)
    or (nullif(btrim(e.group_name), '') is not null and lower(e.group_name) = lower(a.group_name))
    or (nullif(btrim(e.group_name), '') is null and not exists (
      select 1 from exam_platform.exam_enrollment n where n.exam_id = e.id
    ))
  )`;
}

async function assigned(accountId: string, examId?: string): Promise<ExamListing[]> {
  return db<ExamListing[]>`
    select e.*, s.id as session_id, s.status as session_status, s.deadline_at,
      case when e.type = 'L1_CODING' then q.total else c.total end as item_count,
      case when e.type = 'L1_CODING' then q.points else c.points end as max_score
    from exam_platform.exam e
    join exam_platform.account a on a.id = ${accountId}
    left join exam_platform.exam_session s on s.exam_id = e.id and s.student_id = a.id
    cross join lateral (select count(*)::int as total, coalesce(sum(points), 0)::int as points
      from exam_platform.exam_question where exam_id = e.id) q
    cross join lateral (select count(*)::int as total, coalesce(sum(points), 0)::int as points
      from exam_platform.challenge where exam_id = e.id) c
    where e.status = 'PUBLISHED' and (${assignable()} or s.id is not null)
      ${examId ? db`and e.id = ${examId}` : db``}
    order by e.start_time desc
  `;
}

function summary(exam: ExamListing) {
  const now = Date.now();
  const status = exam.session_status === "IN_PROGRESS" ? "IN_PROGRESS"
    : exam.session_status === "COMPLETED" ? (exam.results_released_at ? "RESULT" : "SUBMITTED")
    : exam.start_time.getTime() > now ? "UPCOMING"
    : exam.end_time.getTime() <= now ? "MISSED" : "OPEN";
  return {
    id: exam.id, title: exam.title, type: exam.type, status, startTime: exam.start_time, endTime: exam.end_time,
    durationMinutes: exam.duration_minutes, itemCount: exam.item_count, maxScore: exam.max_score,
    remainingSeconds: exam.session_status === "IN_PROGRESS" ? seconds(exam.deadline_at) : 0,
  };
}

async function start(accountId: string, id: string) {
  return db.begin(async (tx) => {
    // Serialize review of the enrollment and schedule with exam updates.
    const [exam] = await tx<Exam[]>`
      select e.* from exam_platform.exam e join exam_platform.account a on a.id = ${accountId}
      where e.id = ${id} and e.status = 'PUBLISHED' and ${assignable()} for share of e
    `;
    if (!exam) throw new ApiError(403, "NOT_ENROLLED", "This exam is not available to your account.");
    const [existing] = await tx<Session[]>`
      select * from exam_platform.exam_session where exam_id = ${id} and student_id = ${accountId} for update
    `;
    if (existing?.status === "COMPLETED") throw new ApiError(409, "EXAM_ALREADY_FINISHED", "You have already finished this exam.");
    const now = new Date();
    if (existing?.status === "IN_PROGRESS" && existing.deadline_at && existing.deadline_at > now) {
      if (!exam.allow_resume) throw new ApiError(409, "RESUME_NOT_ALLOWED", "Resuming is not allowed for this exam.");
      return { sessionId: existing.id, type: exam.type, title: exam.title, deadlineAt: existing.deadline_at,
        remainingSeconds: seconds(existing.deadline_at), serverTime: now };
    }
    if (exam.start_time > now) throw new ApiError(409, "EXAM_NOT_OPEN", "This exam has not opened yet.");
    if (exam.end_time <= now) throw new ApiError(409, "EXAM_CLOSED", "This exam has closed.");
    const [session] = await tx<Session[]>`
      insert into exam_platform.exam_session (exam_id, student_id, status, started_at, deadline_at)
      values (${id}, ${accountId}, 'IN_PROGRESS', ${now},
        least(${now}::timestamptz + make_interval(mins => ${exam.duration_minutes}), ${exam.end_time}))
      on conflict (exam_id, student_id) do update
        set status = excluded.status, started_at = excluded.started_at, deadline_at = excluded.deadline_at
        where exam_session.status = 'NOT_STARTED'
      returning *
    `;
    if (!session) throw new ApiError(409, "EXAM_ALREADY_STARTED", "Reload My exams to resume this exam.");
    if (exam.type === "L2_CTF") {
      await tx`insert into exam_platform.flag_instance (challenge_id, session_id, flag_value_hash)
        select id, ${session.id}, flag_hash from exam_platform.challenge
        where exam_id = ${id} and flag_hash is not null on conflict (challenge_id, session_id) do nothing`;
      await tx`insert into exam_platform.target_instance (challenge_id, session_id, ip_address)
        select id, ${session.id}, '192.0.2.' || (10 + (row_number() over (order by order_index, id) - 1) % 200)
        from exam_platform.challenge where exam_id = ${id}`;
      await tx`insert into exam_platform.vpn_peer (session_id, public_key, allowed_ips, assigned_ip)
        values (${session.id}, 'stub-' || gen_random_uuid(), '192.0.2.0/24', '192.0.2.2')
        on conflict (session_id) do nothing`;
    }
    return { sessionId: session.id, type: exam.type, title: exam.title, deadlineAt: session.deadline_at,
      remainingSeconds: seconds(session.deadline_at), serverTime: now };
  });
}

async function sessionWithExam(tx: TransactionSql, accountId: string, sessionId: string) {
  const [session] = await tx<Session[]>`
    select * from exam_platform.exam_session where id = ${sessionId} and student_id = ${accountId} for update
  `;
  if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "This exam session could not be found.");
  const [exam] = await tx<Exam[]>`select * from exam_platform.exam where id = ${session.exam_id}`;
  return { session, exam };
}

export async function points(tx: TransactionSql, exam: Pick<Exam, "id" | "type">, sessionId: string) {
  const [result] = exam.type === "L1_CODING"
    ? await tx<{ score: number; maxScore: number; total: number; answered: number; fullyGraded: boolean }[]>`
      select coalesce(sum(a.score), 0)::int as score, coalesce(sum(q.points), 0)::int as "maxScore",
        count(*)::int as total,
        count(*) filter (where a.submitted_at is not null or nullif(btrim(a.code), '') is not null)::int as answered,
        count(*) filter (where a.score is null and (a.submitted_at is not null or nullif(btrim(a.code), '') is not null)) = 0 as "fullyGraded"
      from exam_platform.exam_question q left join exam_platform.session_answer a
        on a.question_id = q.id and a.session_id = ${sessionId} where q.exam_id = ${exam.id}`
    : await tx<{ score: number; maxScore: number; total: number; answered: number; fullyGraded: boolean }[]>`
      select greatest(0, coalesce(sum(c.points) filter (where f.captured_at is not null), 0) - (
          select coalesce(sum(h.cost), 0) from exam_platform.session_hint sh
          join exam_platform.challenge_hint h on h.id = sh.hint_id where sh.session_id = ${sessionId}
        ))::int as score, coalesce(sum(c.points), 0)::int as "maxScore", count(*)::int as total,
        count(f.captured_at)::int as answered, true as "fullyGraded"
      from exam_platform.challenge c left join exam_platform.flag_instance f
        on f.challenge_id = c.id and f.session_id = ${sessionId} where c.exam_id = ${exam.id}`;
  return result;
}

async function studentPoints(tx: TransactionSql, exam: Exam, sessionId: string) {
  const scored = await points(tx, exam, sessionId);
  if (exam.type === "L1_CODING" && !exam.results_released_at) {
    return { ...scored, score: 0, fullyGraded: false };
  }
  return scored;
}

async function lab(tx: TransactionSql, sessionId: string) {
  const targets = await tx`select t.challenge_id as "challengeId", c.title, t.ip_address as "ipAddress", t.status
    from exam_platform.target_instance t join exam_platform.challenge c on c.id = t.challenge_id
    where t.session_id = ${sessionId} order by c.order_index, c.id`;
  const [vpn] = await tx`select assigned_ip as "assignedIp", allowed_ips as "allowedIps", public_key as "publicKey"
    from exam_platform.vpn_peer where session_id = ${sessionId}`;
  return { targets, vpn: vpn ?? null, simulated: true };
}

async function attemptView(tx: TransactionSql, exam: Exam, attempt: Session) {
  const coding = exam.type === "L1_CODING";
  const questions = coding ? await tx`
    select q.id, q.order_index as "orderIndex", q.title, q.statement, q.points,
      string_to_array(q.allowed_languages, ',') as "allowedLanguages", q.starter_code as "starterCode",
      q.time_limit_seconds as "timeLimitSeconds",
      coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'input', t.input_text, 'expectedOutput', t.expected_output)
        order by t.order_index, t.id) from exam_platform.question_test t where t.question_id = q.id and not t.hidden), '[]') as "visibleTests"
    from exam_platform.exam_question q where q.exam_id = ${exam.id} order by q.order_index, q.id
  ` : [];
  const answers = coding ? await tx`
    select q.id as "questionId", a.language, a.code, a.saved_at as "savedAt", a.submitted_at is not null as submitted
    from exam_platform.exam_question q left join exam_platform.session_answer a
      on a.question_id = q.id and a.session_id = ${attempt.id} where q.exam_id = ${exam.id} order by q.order_index, q.id
  ` : [];
  const challenges = coding ? [] : await tx`
    select c.id, c.order_index as "orderIndex", c.title, c.description, c.points, c.category, c.difficulty,
      f.captured_at is not null as solved, counts.used as "attemptsUsed",
      greatest(0, c.max_attempts - counts.used) as "attemptsLeft",
      coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'cost', h.cost, 'revealed', sh.id is not null,
        'text', case when sh.id is not null then h.text end) order by h.order_index, h.id)
        from exam_platform.challenge_hint h left join exam_platform.session_hint sh
          on sh.hint_id = h.id and sh.session_id = ${attempt.id} where h.challenge_id = c.id), '[]') as hints
    from exam_platform.challenge c left join exam_platform.flag_instance f
      on f.challenge_id = c.id and f.session_id = ${attempt.id}
    cross join lateral (select count(*)::int as used from exam_platform.submission where flag_instance_id = f.id) counts
    where c.exam_id = ${exam.id} order by c.order_index, c.id
  `;
  const { score, maxScore } = await studentPoints(tx, exam, attempt.id);
  return {
    sessionId: attempt.id, examId: exam.id, title: exam.title, type: exam.type, instructions: exam.instructions,
    status: attempt.status, startedAt: attempt.started_at, deadlineAt: attempt.deadline_at, serverTime: new Date(),
    remainingSeconds: attempt.status === "IN_PROGRESS" ? seconds(attempt.deadline_at) : 0, allowResume: exam.allow_resume,
    score, maxScore, questions, answers, challenges, lab: coding ? null : await lab(tx, attempt.id),
  };
}

async function answer(
  tx: TransactionSql, method: string, exam: Exam, attempt: Session, questionId: string,
  action: string | undefined, body: Record<string, unknown>,
) {
  if (exam.type !== "L1_CODING") throw notFound();
  const [question] = await tx<{ allowed_languages: string }[]>`select allowed_languages from exam_platform.exam_question
    where id = ${questionId} and exam_id = ${exam.id}`;
  if (!question) throw new ApiError(404, "QUESTION_NOT_FOUND", "This question could not be found.");
  if (method === "PUT" && !action) {
    const code = string(body.code);
    const language = string(body.language).toUpperCase();
    if (code.length > 100_000 || !question.allowed_languages.split(",").includes(language)) {
      throw new ApiError(400, "VALIDATION_FAILED", "Check the answer length and selected language.");
    }
    const [saved] = await tx`insert into exam_platform.session_answer (session_id, question_id, code, language, saved_at)
      values (${attempt.id}, ${questionId}, ${code}, ${language}, now())
      on conflict (session_id, question_id) do update
        set code = excluded.code, language = excluded.language, saved_at = excluded.saved_at
        where session_answer.submitted_at is null
      returning id as "answerId", saved_at as "savedAt"`;
    if (!saved) throw new ApiError(409, "ANSWER_LOCKED", "This answer has already been submitted.");
    await tx`update exam_platform.exam_session set last_save_at = now() where id = ${attempt.id}`;
    return { ...saved, remainingSeconds: seconds(attempt.deadline_at) };
  }
  if (method === "POST" && action === "submit") {
    const [saved] = await tx`update exam_platform.session_answer set submitted_at = coalesce(submitted_at, now())
      where session_id = ${attempt.id} and question_id = ${questionId}
      returning question_id as "questionId", true as submitted, submitted_at as "submittedAt"`;
    if (!saved) throw new ApiError(400, "NOTHING_TO_SUBMIT", "Write an answer before submitting it.");
    await tx`update exam_platform.exam_session set last_save_at = now() where id = ${attempt.id}`;
    return saved;
  }
  throw notFound();
}

async function result(tx: TransactionSql, exam: Exam, attempt: Session) {
  return { examId: exam.id, title: exam.title, type: exam.type, releasedAt: exam.results_released_at,
    ...await points(tx, exam, attempt.id) };
}

async function capture(tx: TransactionSql, candidate: string, exam: Exam, sessionId: string, challengeId: string) {
  const [flag] = await tx<{
    id: string; captured_at: Date | null; flag_hash: string; flag_salt: string;
    case_sensitive: boolean; max_attempts: number; used: number;
  }[]>`
    select f.id, f.captured_at, c.flag_hash, c.flag_salt, c.case_sensitive, c.max_attempts,
      (select count(*)::int from exam_platform.submission where flag_instance_id = f.id) as used
    from exam_platform.flag_instance f join exam_platform.challenge c on c.id = f.challenge_id
    where f.session_id = ${sessionId} and c.id = ${challengeId} and c.exam_id = ${exam.id}
  `;
  if (!flag?.flag_hash || !flag.flag_salt) throw new ApiError(404, "CHALLENGE_NOT_FOUND", "This challenge could not be found.");
  if (flag.captured_at) {
    return { correct: true, attemptsLeft: 0, message: "You already captured this flag.",
      score: (await points(tx, exam, sessionId)).score };
  }
  if (flag.used >= flag.max_attempts) throw new ApiError(429, "ATTEMPTS_EXHAUSTED", "No attempts left for this challenge.");
  if (!candidate.trim() || candidate.length > 255) throw new ApiError(400, "VALIDATION_FAILED", "Enter a flag.");
  const correct = await matchesFlag(flag.flag_salt, flag.flag_hash, candidate, flag.case_sensitive);
  await tx`insert into exam_platform.submission (session_id, flag_instance_id, is_correct, submitted_at)
    values (${sessionId}, ${flag.id}, ${correct}, now())`;
  if (correct) await tx`update exam_platform.flag_instance set captured_at = now() where id = ${flag.id}`;
  await tx`update exam_platform.exam_session set last_save_at = now() where id = ${sessionId}`;
  return { correct, attemptsLeft: flag.max_attempts - flag.used - 1,
    message: correct ? "Correct flag. Points added." : "Not the right flag. Check the format and try again.",
    score: (await points(tx, exam, sessionId)).score };
}

async function revealHint(tx: TransactionSql, exam: Exam, sessionId: string, challengeId: string, hintId: string) {
  const [hint] = await tx`select h.id, h.text, h.cost from exam_platform.challenge_hint h
    join exam_platform.challenge c on c.id = h.challenge_id
    where h.id = ${hintId} and c.id = ${challengeId} and c.exam_id = ${exam.id}`;
  if (!hint) throw new ApiError(404, "HINT_NOT_FOUND", "This hint could not be found.");
  await tx`insert into exam_platform.session_hint (session_id, hint_id, revealed_at)
    values (${sessionId}, ${hintId}, now()) on conflict (session_id, hint_id) do nothing`;
  return { ...hint, score: (await points(tx, exam, sessionId)).score };
}

export async function studentRoute(request: Request, account: Account, segments: string[]): Promise<Response> {
  requireRole(account, "STUDENT");
  const [resource, id, section, item, action, hintId] = segments;
  if (segments.length > 6 || (id && !uuid.test(id)) || (item && !uuid.test(item) && item !== "reset") ||
      (hintId && !uuid.test(hintId))) throw notFound();
  await expire(account.id);
  if (resource === "exams") {
    if (id && section === "start" && !item && request.method === "POST") {
      return Response.json(await start(account.id, id));
    }
    if (!section && request.method === "GET") {
      const rows = await assigned(account.id, id);
      if (!id) return Response.json(rows.map(summary));
      const [exam] = rows;
      if (!exam) throw new ApiError(403, "NOT_ENROLLED", "This exam is not available to your account.");
      return Response.json({ ...summary(exam), description: exam.description, instructions: exam.instructions,
        allowResume: exam.allow_resume, inProgress: exam.session_status === "IN_PROGRESS",
        submitted: exam.session_status === "COMPLETED", started: exam.session_status === "IN_PROGRESS",
        sessionId: exam.session_id });
    }
  }
  if (resource === "sessions" && id) {
    const method = request.method;
    // Read the request before locking the attempt and checking its deadline.
    const hasBody = (method === "PUT" && section === "answers" && item && uuid.test(item) && !action) ||
      (method === "POST" && ((section === "challenges" && item && uuid.test(item) && action === "flag" && !hintId) ||
        (section === "events" && !item)));
    const body = hasBody ? await objectBody(request) : {};
    return Response.json(await db.begin(async (tx) => {
      const { session, exam } = await sessionWithExam(tx, account.id, id);
      if (session.status === "NOT_STARTED") throw new ApiError(409, "SESSION_NOT_STARTED", "Start the exam first.");
      if (!section && method === "GET") return attemptView(tx, exam, session);
      if (section === "lab" && !item && method === "GET" && exam.type === "L2_CTF") return lab(tx, id);
      if (section === "finish" && !item && method === "POST") {
        const [updated] = await tx<Session[]>`update exam_platform.exam_session set status = 'COMPLETED',
          ended_at = least(deadline_at, clock_timestamp()) where id = ${id} and status = 'IN_PROGRESS' returning *`;
        const scored = await studentPoints(tx, exam, id);
        return { sessionId: id, examId: exam.id, title: exam.title, status: (updated ?? session).status,
          submittedAt: (updated ?? session).ended_at, ...scored, resultsReleased: exam.results_released_at !== null };
      }
      if (session.status !== "IN_PROGRESS" || !session.deadline_at || session.deadline_at <= new Date()) throw ended();
      if (section === "answers" && item && uuid.test(item) && !hintId) {
        return answer(tx, method, exam, session, item, action, body);
      }
      if (exam.type === "L2_CTF" && method === "POST") {
        if (section === "challenges" && item && uuid.test(item)) {
          if (action === "flag" && !hintId) return capture(tx, string(body.flag), exam, id, item);
          if (action === "hints" && hintId) return revealHint(tx, exam, id, item, hintId);
        }
        if (section === "lab" && item === "reset" && !action) {
          await tx`update exam_platform.target_instance set status = 'RUNNING' where session_id = ${id}`;
          await tx`update exam_platform.vpn_peer set public_key = 'stub-' || gen_random_uuid() where session_id = ${id}`;
          await tx`update exam_platform.exam_session set last_save_at = now() where id = ${id}`;
          return lab(tx, id);
        }
      }
      if (section === "events" && !item && method === "POST") {
        if (!exam.monitoring_enabled) throw new ApiError(409, "MONITORING_DISABLED", "Monitoring is not enabled for this exam.");
        const events = ["PROCESS_KILLED", "USB_BLOCKED", "HEARTBEAT", "VIOLATION", "NETWORK_CHECK_FAILED"];
        const type = string(body.type).toUpperCase();
        await tx`insert into exam_platform.agent_event (session_id, type, details, timestamp)
          values (${id}, ${events.includes(type) ? type : "HEARTBEAT"}, ${string(body.details).slice(0, 4096)}, now())`;
        return { recorded: true };
      }
      throw notFound();
    }));
  }
  if (resource === "results" && !section && request.method === "GET") {
    return Response.json(await db.begin(async (tx) => {
      const rows = await tx<(Exam & { session_id: string })[]>`
        select e.*, s.id as session_id from exam_platform.exam e join exam_platform.exam_session s on s.exam_id = e.id
        where s.student_id = ${account.id} and s.status = 'COMPLETED' and e.results_released_at is not null
          ${id ? tx`and e.id = ${id}` : tx``} order by e.results_released_at desc
      `;
      if (!id) {
        return Promise.all(rows.map(async (exam) => {
          const { score, maxScore, fullyGraded } = await points(tx, exam, exam.session_id);
          return { examId: exam.id, title: exam.title, type: exam.type, releasedAt: exam.results_released_at,
            score, maxScore, pendingGrading: !fullyGraded };
        }));
      }
      const [exam] = rows;
      if (!exam) throw new ApiError(403, "RESULTS_PENDING", "No released result is available for you.");
      const session = { id: exam.session_id } as Session;
      const scored = await result(tx, exam, session);
      const items = exam.type === "L1_CODING"
        ? await tx`select q.title, q.points as "maxScore", coalesce(a.score, 0) as score,
            a.feedback, a.language as category from exam_platform.exam_question q left join exam_platform.session_answer a
            on a.question_id = q.id and a.session_id = ${session.id} where q.exam_id = ${id} order by q.order_index, q.id`
        : await tx`select c.title, c.points as "maxScore", case when f.captured_at is not null then c.points else 0 end as score,
            null as feedback, c.category from exam_platform.challenge c left join exam_platform.flag_instance f
            on f.challenge_id = c.id and f.session_id = ${session.id} where c.exam_id = ${id} order by c.order_index, c.id`;
      let classAverage = null;
      if (exam.show_class_average) {
        const completed = await tx<{ id: string }[]>`
          select id from exam_platform.exam_session where exam_id = ${id} and status = 'COMPLETED'`;
        const scores = await Promise.all(completed.map(({ id: sessionId }) => points(tx, exam, sessionId)));
        classAverage = Math.round(10 * scores.reduce((sum, { score }) => sum + score, 0) / scores.length) / 10;
      }
      return { ...scored, passed: scored.maxScore > 0 && scored.score * 2 >= scored.maxScore, classAverage, items };
    }));
  }
  throw notFound();
}
