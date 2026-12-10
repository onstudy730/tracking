import type { TransactionSql } from "npm:postgres@3.4.7";
import { ApiError } from "./core.ts";
import { integer, invalid, text, uuid } from "./editor.ts";
import { points } from "./student.ts";
import type { TeacherExam } from "./teacher.ts";

type Attempt = {
  sessionId: string; studentId: string; fullName: string; username: string; status: string;
  startedAt: Date | null; endedAt: Date | null; deadlineAt: Date | null; lastSaveAt: Date | null;
  submitted: number; graded: number;
};

function attempts(tx: TransactionSql, exam: TeacherExam, sessionId?: string) {
  return tx<Attempt[]>`select s.id as "sessionId", s.student_id as "studentId", a.full_name as "fullName", a.username,
    s.status, s.started_at as "startedAt", s.ended_at as "endedAt", s.deadline_at as "deadlineAt", s.last_save_at as "lastSaveAt",
    case when ${exam.type} = 'L1_CODING' then (
      select count(*)::int from exam_platform.session_answer where session_id = s.id and submitted_at is not null
    ) else (select count(*)::int from exam_platform.flag_instance where session_id = s.id and captured_at is not null)
    end as submitted,
    (select count(*)::int from exam_platform.session_answer where session_id = s.id and score is not null) as graded
    from exam_platform.exam_session s join exam_platform.account a on a.id = s.student_id
    where s.exam_id = ${exam.id} ${sessionId ? tx`and s.id = ${sessionId}` : tx``}
    order by lower(a.full_name), a.id`;
}

export async function progress(tx: TransactionSql, exam: TeacherExam) {
  const rows = await attempts(tx, exam);
  return Promise.all(rows.map(async (row) => {
    const { total, score, maxScore } = await points(tx, exam, row.sessionId);
    return { ...row, total, score, maxScore, needsAttention: row.status === "IN_PROGRESS" &&
      Date.now() - (row.lastSaveAt ?? row.startedAt ?? new Date()).getTime() > 30 * 60_000 };
  }));
}

export async function submissions(tx: TransactionSql, exam: TeacherExam) {
  const rows = await attempts(tx, exam);
  return Promise.all(rows.map(async (row) => {
    const { total, score, maxScore, fullyGraded } = await points(tx, exam, row.sessionId);
    return { ...row, total, score, maxScore, pendingGrading: row.status === "COMPLETED" && !fullyGraded };
  }));
}

export async function submission(tx: TransactionSql, exam: TeacherExam, sessionId: string) {
  const [row] = await attempts(tx, exam, sessionId);
  if (!row) throw new ApiError(404, "SESSION_NOT_FOUND", "This exam session could not be found.");
  const items = exam.type === "L1_CODING"
    ? await tx`select q.id as "itemId", q.title, q.points as "maxScore", a.language, a.code,
        a.score, a.feedback, a.submitted_at is not null as submitted, null as category, 0 as attempts
      from exam_platform.exam_question q left join exam_platform.session_answer a
        on a.question_id = q.id and a.session_id = ${sessionId} where q.exam_id = ${exam.id} order by q.order_index, q.id`
    : await tx`select c.id as "itemId", c.title, c.points as "maxScore", null as language, null as code,
        case when f.captured_at is not null then c.points else 0 end as score, null as feedback,
        f.captured_at is not null as submitted, c.category,
        (select count(*)::int from exam_platform.submission where flag_instance_id = f.id) as attempts
      from exam_platform.challenge c left join exam_platform.flag_instance f
        on f.challenge_id = c.id and f.session_id = ${sessionId} where c.exam_id = ${exam.id} order by c.order_index, c.id`;
  const { score, maxScore } = await points(tx, exam, sessionId);
  return { ...row, type: exam.type, score, maxScore, items };
}

export async function grade(tx: TransactionSql, exam: TeacherExam, sessionId: string, body: Record<string, unknown>) {
  const [session] = await tx<{ status: string }[]>`select status from exam_platform.exam_session
    where id = ${sessionId} and exam_id = ${exam.id} for update`;
  if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "This exam session could not be found.");
  if (session.status !== "COMPLETED" || exam.type !== "L1_CODING") {
    throw new ApiError(409, "NOT_GRADABLE", "Only completed coding submissions can be graded.");
  }
  if (!Array.isArray(body.answers) || body.answers.length > 100) throw invalid("Check the grades.");
  for (const answer of body.answers) {
    if (!answer || typeof answer !== "object" || typeof answer.questionId !== "string" ||
        !uuid.test(answer.questionId)) throw invalid("Check the question being graded.");
    const [question] = await tx<{ points: number }[]>`select points from exam_platform.exam_question
      where id = ${answer.questionId} and exam_id = ${exam.id}`;
    if (!question) throw invalid("This question does not belong to the exam.");
    const score = integer(answer.score, 0, question.points, 0);
    const feedback = text(answer.feedback, 20_000);
    const [graded] = await tx`update exam_platform.session_answer set
      score = ${score}, feedback = ${feedback}, graded_at = now()
      where session_id = ${sessionId} and question_id = ${answer.questionId} returning id`;
    // The review form sends a zero and blank feedback for untouched questions.
    if (!graded && (score !== 0 || feedback?.trim())) {
      throw new ApiError(400, "ANSWER_NOT_FOUND", "There is no saved answer to grade.");
    }
  }
  return submission(tx, exam, sessionId);
}

export async function stats(tx: TransactionSql, exam: TeacherExam) {
  const attemptsToScore = (await attempts(tx, exam)).filter(({ status }) => status === "COMPLETED");
  const marks = await Promise.all(attemptsToScore.map(({ sessionId }) => points(tx, exam, sessionId)));
  const maxScore = (marks[0] ?? await points(tx, exam, "00000000-0000-0000-0000-000000000000")).maxScore;
  const completed = marks.length;
  const scores = marks.map(({ score }) => score);
  const distribution = Array<number>(10).fill(0);
  for (const score of scores) {
    const bucket = maxScore ? Math.min(distribution.length - 1, Math.floor(score * distribution.length / maxScore)) : 0;
    distribution[bucket]++;
  }
  return { completed, maxScore,
    average: completed ? Math.round(scores.reduce((a, b) => a + b, 0) / completed * 10) / 10 : 0,
    highest: Math.max(0, ...scores),
    passRate: completed && maxScore ? Math.round(scores.filter((score) => score * 2 >= maxScore).length / completed * 1000) / 10 : 0,
    distribution, released: exam.results_released_at !== null };
}
