import type { TransactionSql } from "npm:postgres@3.4.7";
import { type Account, ApiError, db, objectBody, requireRole } from "./core.ts";
import { challenges, integer, invalid, missing, questions, saveChallenge, saveQuestion, text, uuid } from "./editor.ts";
import { grade, progress, stats, submission, submissions } from "./grading.ts";

export type TeacherExam = {
  id: string; title: string; type: "L1_CODING" | "L2_CTF"; status: "DRAFT" | "PUBLISHED" | "CLOSED";
  description: string | null; instructions: string | null; duration_minutes: number;
  group_name: string | null; start_time: Date; end_time: Date; allow_resume: boolean; show_class_average: boolean;
  monitoring_enabled: boolean; published_at: Date | null; results_released_at: Date | null;
};

function when(value: unknown, fallback: Date): Date {
  if (value == null) return fallback;
  if (typeof value !== "string") throw invalid("Check the exam schedule.");
  const parsed = new Date(/[zZ]$|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`);
  if (!Number.isFinite(parsed.getTime())) throw invalid("Check the exam schedule.");
  return parsed;
}

const noContent = () => new Response(null, { status: 204 });

function type(value: unknown, fallback: TeacherExam["type"]): TeacherExam["type"] {
  const result = value ?? fallback;
  if (result !== "L1_CODING" && result !== "L2_CTF") throw invalid("Choose an exam format.");
  return result;
}

function summaries(owner: Account, id?: string) {
  return db`select e.id, e.title, e.type, e.status, e.group_name as "groupName", e.start_time as "startTime",
    e.end_time as "endTime", e.duration_minutes as "durationMinutes", a.full_name as "ownerName",
    e.results_released_at is not null as "resultsReleased", counts.students, counts.graded,
    case when e.type = 'L1_CODING' then
      (select count(*)::int from exam_platform.exam_question where exam_id = e.id)
    else (select count(*)::int from exam_platform.challenge where exam_id = e.id) end as "itemCount"
    from exam_platform.exam e left join exam_platform.account a on a.id = e.owner_id
    cross join lateral (select count(*)::int as students,
      count(*) filter (where s.status = 'COMPLETED')::int as graded
      from exam_platform.exam_session s where s.exam_id = e.id) counts
    where (${owner.role === "ADMIN"} or e.owner_id = ${owner.id})
    ${id ? db`and e.id = ${id}` : db``} order by e.start_time desc`;
}

async function detail(tx: TransactionSql, exam: TeacherExam) {
  const [q, c, enrolled] = await Promise.all([
    questions(tx, exam.id), challenges(tx, exam.id),
    tx<{ student_id: string }[]>`select student_id from exam_platform.exam_enrollment where exam_id = ${exam.id}`,
  ]);
  const checklist = [];
  if (!exam.title.trim()) checklist.push("Add an exam title.");
  if (exam.type === "L1_CODING" && !q.length) checklist.push("Add at least one coding question.");
  if (exam.type === "L2_CTF" && (!c.length || c.some((item) => !item.flagSet))) {
    checklist.push("Add at least one challenge and configure a flag for each challenge.");
  }
  if (exam.start_time >= exam.end_time) checklist.push("Set the opening time before the closing time.");
  if (exam.duration_minutes < 1) checklist.push("Set a duration of at least one minute.");
  return {
    id: exam.id, title: exam.title, type: exam.type, status: exam.status, description: exam.description,
    instructions: exam.instructions, durationMinutes: exam.duration_minutes, groupName: exam.group_name,
    startTime: exam.start_time, endTime: exam.end_time, allowResume: exam.allow_resume,
    showClassAverage: exam.show_class_average, monitoringEnabled: exam.monitoring_enabled,
    publishedAt: exam.published_at, resultsReleasedAt: exam.results_released_at, questions: q, challenges: c,
    enrolledStudentIds: enrolled.map(({ student_id }) => student_id), checklist,
  };
}

function requireEditable(exam: TeacherExam) {
  if (exam.status !== "DRAFT" && (exam.status !== "PUBLISHED" || exam.start_time <= new Date())) {
    throw new ApiError(409, "EXAM_PUBLISHED", "This exam has opened and can no longer be edited.");
  }
}

async function schedule(tx: TransactionSql, exam: TeacherExam, body: Record<string, unknown>) {
  const start = when(body.startTime, exam.start_time);
  const end = when(body.endTime, exam.end_time);
  if (start >= end) throw new ApiError(400, "INVALID_SCHEDULE", "The opening time must be before the closing time.");
  if (body.studentIds != null) {
    if (!Array.isArray(body.studentIds) || body.studentIds.length > 2000 ||
        body.studentIds.some((id) => typeof id !== "string" || !uuid.test(id))) throw invalid("Check the selected students.");
    const studentIds = [...new Set<string>(body.studentIds)];
    const students = await tx`select id from exam_platform.account where role = 'STUDENT' and id = any(${studentIds}::uuid[])`;
    if (students.length !== studentIds.length) throw invalid("Only existing students can be enrolled.");
    await tx`delete from exam_platform.exam_enrollment where exam_id = ${exam.id}`;
    await tx`insert into exam_platform.exam_enrollment (exam_id, student_id)
      select ${exam.id}, unnest(${studentIds}::uuid[])`;
  }
  const [saved] = await tx<TeacherExam[]>`update exam_platform.exam set
    start_time = ${start}, end_time = ${end}, duration_minutes = ${integer(body.durationMinutes, 1, 1440, exam.duration_minutes)},
    group_name = ${text(body.groupName, 64)}, allow_resume = ${body.allowResume !== false},
    show_class_average = ${body.showClassAverage !== false}, monitoring_enabled = ${body.monitoringEnabled === true}
    where id = ${exam.id} returning *`;
  return detail(tx, saved);
}

async function reorder(tx: TransactionSql, id: string, requested: unknown) {
  if (!Array.isArray(requested) || requested.some((item) => typeof item !== "string" || !uuid.test(item))) {
    throw invalid("Check the question order.");
  }
  const existing = await tx<{ id: string }[]>`select id from exam_platform.exam_question where exam_id = ${id}`;
  const all = new Set(existing.map((item) => item.id));
  if (requested.length !== all.size || new Set(requested).size !== all.size || requested.some((item) => !all.has(item))) {
    throw invalid("Include each exam question once.");
  }
  await tx`update exam_platform.exam_question q set order_index = ordered.position - 1
    from unnest(${requested}::uuid[]) with ordinality ordered (id, position) where q.exam_id = ${id} and q.id = ordered.id`;
}

export async function teacherRoute(request: Request, account: Account, segments: string[]): Promise<Response> {
  requireRole(account, "TEACHER", "ADMIN");
  const [resource, id, section, item, action] = segments;
  const method = request.method;
  if (segments.length > 5 || (id && !uuid.test(id)) || (item && item !== "reorder" && !uuid.test(item))) throw missing();
  if (resource === "students" && !id && method === "GET") {
    return Response.json(await db`select id, full_name as "fullName", username, group_name as "groupName"
      from exam_platform.account where role = 'STUDENT' order by lower(full_name), lower(username)`);
  }
  if (resource !== "exams") throw missing();
  if (!id && method === "GET") return Response.json(await summaries(account));
  if (!id && method === "POST") {
    const body = await objectBody(request);
    const start = when(body.startTime, new Date(Date.now() + 86_400_000));
    const end = when(body.endTime, new Date(start.getTime() + 7_200_000));
    if (start >= end) throw invalid("The opening time must be before the closing time.");
    const [created] = await db<{ id: string }[]>`insert into exam_platform.exam
      (owner_id, title, type, start_time, end_time, duration_minutes, description, instructions)
      values (${account.id}, ${text(body.title, 200)?.trim() || "Untitled exam"}, ${type(body.type, "L1_CODING")},
        ${start}, ${end}, ${integer(body.durationMinutes, 1, 1440, 60)}, ${text(body.description, 50_000)},
        ${text(body.instructions, 50_000)}) returning id`;
    return Response.json((await summaries(account, created.id))[0], { status: 201 });
  }
  if (!id) throw missing();
  return db.begin(async (tx) => {
    const [exam] = await tx<TeacherExam[]>`select * from exam_platform.exam
      where id = ${id} and (${account.role === "ADMIN"} or owner_id = ${account.id}) for update`;
    if (!exam) throw missing();
    if (!section && method === "GET") return Response.json(await detail(tx, exam));
    if (!section && method === "PUT") {
      requireEditable(exam);
      const body = await objectBody(request);
      const [updated] = await tx<TeacherExam[]>`update exam_platform.exam set
        title = ${text(body.title, 200)?.trim() || exam.title}, type = ${type(body.type, exam.type)},
        description = ${text(body.description, 50_000)}, instructions = ${text(body.instructions, 50_000)},
        duration_minutes = ${integer(body.durationMinutes, 1, 1440, exam.duration_minutes)} where id = ${id} returning *`;
      return Response.json(await detail(tx, updated));
    }
    if (!section && method === "DELETE") {
      if (exam.status !== "DRAFT") throw new ApiError(409, "EXAM_PUBLISHED", "Only draft exams can be deleted.");
      await tx`delete from exam_platform.challenge where exam_id = ${id}`;
      await tx`delete from exam_platform.exam where id = ${id}`;
      return noContent();
    }
    if (section === "checklist" && !item && method === "GET") return Response.json((await detail(tx, exam)).checklist);
    if (section === "schedule" && !item && method === "PUT") {
      requireEditable(exam);
      return Response.json(await schedule(tx, exam, await objectBody(request)));
    }
    if (section === "publish" && !item && method === "POST") {
      requireEditable(exam);
      const { checklist } = await detail(tx, exam);
      if (checklist.length) throw new ApiError(400, "VALIDATION_FAILED", checklist.join(" "));
      const [updated] = await tx<TeacherExam[]>`update exam_platform.exam set status = 'PUBLISHED',
        published_at = coalesce(published_at, now()) where id = ${id} returning *`;
      return Response.json(await detail(tx, updated));
    }
    if ((section === "questions" || section === "challenges") && !action) {
      requireEditable(exam);
      const coding = section === "questions";
      if (coding !== (exam.type === "L1_CODING")) throw invalid("This item does not match the exam format.");
      if (coding && method === "PUT" && item === "reorder") {
        await reorder(tx, id, await request.json().catch(() => null));
        return noContent();
      }
      const table = coding ? "exam_question" : "challenge";
      if (method === "DELETE" && item && uuid.test(item)) {
        const [deleted] = await tx`delete from ${tx("exam_platform." + table)} where id = ${item} and exam_id = ${id} returning id`;
        if (!deleted) throw missing();
        return noContent();
      }
      if ((method === "POST" && !item) || (method === "PUT" && item && uuid.test(item))) {
        const save = coding ? saveQuestion : saveChallenge;
        return Response.json(await save(tx, id, item, await objectBody(request)), { status: item ? 200 : 201 });
      }
    }
    await tx`update exam_platform.exam_session set status = 'COMPLETED', ended_at = deadline_at
      where exam_id = ${id} and status = 'IN_PROGRESS' and deadline_at <= now()`;
    if (section === "progress" && !item && method === "GET") return Response.json(await progress(tx, exam));
    if (section === "extend" && !item && method === "POST") {
      const minutes = integer((await objectBody(request)).minutes, 1, 180, 10);
      await tx`update exam_platform.exam_session set deadline_at = deadline_at + make_interval(mins => ${minutes})
        where exam_id = ${id} and status = 'IN_PROGRESS' and deadline_at > now()`;
      return noContent();
    }
    if (section === "end" && !item && method === "POST") {
      await tx`update exam_platform.exam_session set status = 'COMPLETED', ended_at = now()
        where exam_id = ${id} and status = 'IN_PROGRESS'`;
      await tx`update exam_platform.exam set end_time = greatest(start_time, least(end_time, now())) where id = ${id}`;
      return noContent();
    }
    if (section === "submissions") {
      if (method === "GET" && !item) return Response.json(await submissions(tx, exam));
      if (method === "GET" && item && !action) return Response.json(await submission(tx, exam, item));
      if (method === "PUT" && item && action === "grade") {
        return Response.json(await grade(tx, exam, item, await objectBody(request)));
      }
    }
    if (section === "stats" && !item && method === "GET") return Response.json(await stats(tx, exam));
    if (section === "release-results" && !item && method === "POST") {
      if (exam.status === "DRAFT") throw invalid("Publish this exam before releasing results.");
      const [updated] = await tx<TeacherExam[]>`update exam_platform.exam set results_released_at = coalesce(results_released_at, now())
        where id = ${id} returning *`;
      return Response.json(await detail(tx, updated));
    }
    throw missing();
  });
}
