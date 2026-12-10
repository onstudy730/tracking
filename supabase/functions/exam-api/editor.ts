import type { TransactionSql } from "npm:postgres@3.4.7";
import { ApiError, string } from "./core.ts";
import { hashFlag, newSalt } from "./flags.ts";

export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const invalid = (message: string) => new ApiError(400, "VALIDATION_FAILED", message);
export const missing = () => new ApiError(404, "NOT_FOUND", "The exam or item could not be found.");

export function integer(value: unknown, min: number, max: number, fallback: number): number {
  const n = value ?? fallback;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) {
    throw invalid(`Enter a whole number from ${min} to ${max}.`);
  }
  return n;
}

export function text(value: unknown, max: number, required = false): string | null {
  const result = string(value);
  if (result.length > max || (required && !result.trim())) throw invalid("Check the required fields and text length.");
  return result || null;
}

function objects(value: unknown): Record<string, unknown>[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 100 ||
      value.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
    throw invalid("Check the item list.");
  }
  return value;
}

export function questions(tx: TransactionSql, examId: string, id?: string) {
  return tx`select q.id, q.order_index as "orderIndex", q.title, q.statement, q.points,
    string_to_array(q.allowed_languages, ',') as "allowedLanguages", q.starter_code as "starterCode",
    q.time_limit_seconds as "timeLimitSeconds", coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'orderIndex', t.order_index,
        'input', t.input_text, 'expectedOutput', t.expected_output, 'hidden', t.hidden) order by t.order_index, t.id)
      from exam_platform.question_test t where t.question_id = q.id
    ), '[]') as tests from exam_platform.exam_question q where q.exam_id = ${examId}
    ${id ? tx`and q.id = ${id}` : tx``} order by q.order_index, q.id`;
}

export function challenges(tx: TransactionSql, examId: string, id?: string) {
  return tx`select c.id, c.order_index as "orderIndex", c.title, c.description, c.points, c.category, c.difficulty,
    c.case_sensitive as "caseSensitive", c.max_attempts as "maxAttempts", c.lab_template as "labTemplate",
    c.lab_port as "labPort", c.flag_hash is not null as "flagSet", coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'orderIndex', h.order_index, 'text', h.text, 'cost', h.cost)
        order by h.order_index, h.id) from exam_platform.challenge_hint h where h.challenge_id = c.id
    ), '[]') as hints from exam_platform.challenge c where c.exam_id = ${examId}
    ${id ? tx`and c.id = ${id}` : tx``} order by c.order_index, c.id`;
}

export async function saveQuestion(tx: TransactionSql, examId: string, id: string | undefined, input: Record<string, unknown>) {
  const languages = input.allowedLanguages ?? ["JAVA", "PHP"];
  if (!Array.isArray(languages) || !languages.length || languages.some((language) => !["JAVA", "PHP", "PYTHON", "JAVASCRIPT", "CPP", "C"].includes(language))) {
    throw invalid("Choose at least one supported language.");
  }
  const fields = {
    title: text(input.title, 200, true), statement: text(input.statement, 50_000, true),
    points: integer(input.points, 1, 10_000, 10), allowed_languages: [...new Set(languages)].join(","),
    starter_code: text(input.starterCode, 100_000),
    time_limit_seconds: integer(input.timeLimitSeconds, 1, 60, 2),
  };
  if (id) {
    const [updated] = await tx`update exam_platform.exam_question set ${tx(fields)}
      where id = ${id} and exam_id = ${examId} returning id`;
    if (!updated) throw missing();
  } else {
    const [inserted] = await tx<{ id: string }[]>`insert into exam_platform.exam_question
      (exam_id, order_index, title, statement, points, allowed_languages, starter_code, time_limit_seconds)
      select ${examId}, coalesce(max(order_index), -1) + 1, ${fields.title}, ${fields.statement},
        ${fields.points}, ${fields.allowed_languages}, ${fields.starter_code}, ${fields.time_limit_seconds}
      from exam_platform.exam_question where exam_id = ${examId} returning id`;
    id = inserted.id;
  }
  const tests = objects(input.tests).map((test, index) => ({
    question_id: id, order_index: index, input_text: text(test.input, 100_000),
    expected_output: text(test.expectedOutput, 100_000), hidden: test.hidden === true,
  }));
  await tx`delete from exam_platform.question_test where question_id = ${id}`;
  if (tests.length) await tx`insert into exam_platform.question_test ${tx(tests)}`;
  return (await questions(tx, examId, id))[0];
}

export async function saveChallenge(tx: TransactionSql, examId: string, id: string | undefined, input: Record<string, unknown>) {
  const flag = text(input.flag, 255)?.trim();
  const requestedCase = input.caseSensitive !== false;
  const [previous] = id ? await tx<{ flag_hash: string | null; case_sensitive: boolean }[]>`
    select flag_hash, case_sensitive from exam_platform.challenge where id = ${id} and exam_id = ${examId}
  ` : [];
  if (id && !previous) throw missing();
  if (!flag && previous?.flag_hash && previous.case_sensitive !== requestedCase) {
    throw invalid("Enter the flag again to change its matching rules.");
  }
  const fields = {
    title: text(input.title, 200, true), description: text(input.description, 50_000, true),
    points: integer(input.points, 1, 10_000, 100), category: text(input.category, 64),
    difficulty: text(input.difficulty, 16), case_sensitive: requestedCase,
    max_attempts: integer(input.maxAttempts, 1, 1000, 10), lab_template: text(input.labTemplate, 64),
    lab_port: input.labPort == null ? null : integer(input.labPort, 1, 65535, 8080),
  };
  const salt = flag ? newSalt() : null;
  const hash = salt && flag ? await hashFlag(salt, flag, requestedCase) : null;
  if (id) {
    await tx`update exam_platform.challenge set ${tx(fields)}
      ${hash ? tx`, flag_hash = ${hash}, flag_salt = ${salt}` : tx``} where id = ${id} and exam_id = ${examId}`;
  } else {
    const [inserted] = await tx<{ id: string }[]>`insert into exam_platform.challenge
      (exam_id, order_index, title, description, points, category, difficulty, case_sensitive, max_attempts, lab_template, lab_port, flag_hash, flag_salt)
      select ${examId}, coalesce(max(order_index), -1) + 1, ${fields.title}, ${fields.description}, ${fields.points},
        ${fields.category}, ${fields.difficulty}, ${fields.case_sensitive}, ${fields.max_attempts},
        ${fields.lab_template}, ${fields.lab_port}, ${hash}, ${salt}
      from exam_platform.challenge where exam_id = ${examId} returning id`;
    id = inserted.id;
  }
  const hints = objects(input.hints).map((hint, index) => ({
    challenge_id: id, order_index: index, text: text(hint.text, 20_000, true),
    cost: integer(hint.cost, 0, 10_000, 0),
  }));
  await tx`delete from exam_platform.challenge_hint where challenge_id = ${id}`;
  if (hints.length) await tx`insert into exam_platform.challenge_hint ${tx(hints)}`;
  return (await challenges(tx, examId, id))[0];
}
