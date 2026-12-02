/*
 * 규칙 시험 — 값 출처 한 곳에서(2026-12-02 사장님: 꼬리표 대신 제대로 된 기록, 덮어쓰기 · 다시 계산은 함수 하나가).
 * 예전엔 '누가 채웠나'를 메시지 번호 끝 꼬리표(':estimate' · ':guess:estimate' · ':said' · ':parsed:said' · ':read')로 구분했고,
 * 무엇이 무엇을 덮는지가 함수 여섯 곳에 흩어져 있었다. 그래서 하나를 고치면 다른 곳이 깨졌다(#526 → #533).
 * 이 시험이 지키는 규칙:
 *   ① 덮어쓰기 표 — 아래 EXPECTED 표대로만 덮는다(손님 답 · 대화에서 한 말 > 첫 말에서 읽은 말 > 낱말 규칙이 읽은 말 · AI 짐작 > 기준값). 실제 저장 함수로 확인.
 *   ② 예전 사업 — 출처 기록이 없는 예전 답(꼬리표만 있음)도 같은 출처로 읽히고 같은 규칙으로 움직인다.
 *   ③ 새로 쓰는 답에는 늘 출처(source)가 있다.
 *   ④ 다시 계산 — 짐작한 값은 그때 본 시간 · 예산(basedOn)을 기억하고, 그 값이 바뀌면 '오래된 값'이 된다. 손님 답은 오래되지 않는다.
 *   ⑤ 출처를 메시지 번호로 판단하는 코드가 남아 있지 않다(예전 답을 읽는 answer-source.ts 한 곳만).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { saveIntakeCommand } from "../lib/plan-builder/intake-service";
import { applyGuessed, applyRead, applyUnderstood, intakeQuestions, readIntake } from "../lib/plan-builder/intake-core";
import { readCoach } from "../lib/plan-builder/coach";
import { ANSWER_SOURCES, founderInputs, isStale, sourceOf, type AnswerSource } from "../lib/plan-builder/answer-source";
import type { IntakeCommand, IntakeState } from "../lib/plan-builder/intake-types";
import type { CoachState } from "../lib/plan-builder/coach";

// 규칙 그 자체 — 들어오는 쪽이 이미 있는 어떤 출처를 덮을 수 있는가(answer-source.ts 의 표와 따로 적어 서로 확인한다)
const EXPECTED: Record<AnswerSource, AnswerSource[]> = {
  user: ["user", "read", "said", "parsed", "guess", "estimate"],
  read: ["user", "read", "said", "parsed", "guess", "estimate"],
  said: ["parsed", "guess", "estimate"],
  parsed: ["estimate"],
  guess: ["guess", "estimate"],
  estimate: ["estimate"],
};
const LEGACY_ID: Record<AnswerSource, string> = { user: "req", read: "req:read", said: "req:said", parsed: "req:parsed:said", guess: "req:guess:estimate", estimate: "req:estimate" };

let passed = 0;
const ok = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); passed += 1; } catch (error) { console.error(`✗ ${name}`); throw error; } };

async function plan(answers: Record<string, string> = {}) {
  const owner = `rule-source-${randomUUID()}`;
  let result = await saveIntakeCommand(owner, { action: "start", mode: "startup", revision: 0, requestId: randomUUID() });
  const send = (input: Partial<IntakeCommand> & Pick<IntakeCommand, "action">) => saveIntakeCommand(owner, { ...input, planId: result.plan.id, revision: result.snapshot.coach.revision, requestId: randomUUID() } as IntakeCommand);
  result = await send({ action: "answer", questionId: "business", value: "동네에서 혼자 작게 하는 반찬가게" });
  for (const [questionId, value] of Object.entries(answers)) result = await send({ action: "answer", questionId, value });
  return { coach: readCoach(result.plan.answers)!, intake: readIntake(result.plan.answers)!, send, get result() { return result; } };
}

/** cost 칸을 주어진 출처로 미리 채운다 — 새 방식(source 기록) 또는 예전 방식(꼬리표만) */
function seed(coach: CoachState, intake: IntakeState, source: AnswerSource | null, legacy: boolean) {
  const cost = intakeQuestions(intake, coach).find(question => question.fieldKey === "cost")!;
  if (!source) { delete intake.answers[cost.id]; return cost; }
  intake.answers[cost.id] = { status: "answered", value: 111_111, messageId: LEGACY_ID[source], at: "2026-12-02T00:00:00.000Z", quote: "", ...(legacy ? {} : { source }) };
  return cost;
}

async function main() {
  await ok("② 예전 꼬리표는 같은 출처로 읽힌다 · 새 기록이 있으면 그것을 따른다", () => {
    for (const source of ANSWER_SOURCES) {
      assert.equal(sourceOf({ messageId: LEGACY_ID[source] }), source, `예전 '${LEGACY_ID[source]}'`);
      assert.equal(sourceOf({ messageId: "req:estimate", source }), source, `기록 '${source}'가 꼬리표보다 먼저`);
    }
    assert.equal(sourceOf(undefined), null);
  });

  await ok("① 덮어쓰기 표 — 실제 저장 함수(짐작 · 첫 말 읽기 · 대화 읽기)가 표대로 덮는다, 새 방식 · 예전 방식 모두", async () => {
    const base = await plan();
    const writers: Array<[AnswerSource, (coach: CoachState, intake: IntakeState, id: string) => void]> = [
      ["guess", (coach, intake, id) => { applyGuessed(coach, intake, [{ questionId: id, value: 222_222 }], "w", "2026-12-02T00:01:00.000Z"); }],
      ["said", (coach, intake, id) => { applyUnderstood(coach, intake, [{ questionId: id, value: 222_222 }], "w", "2026-12-02T00:01:00.000Z"); }],
      ["read", (coach, intake, id) => { applyRead(coach, intake, { answers: [{ questionId: id, value: 222_222, quote: "22만 원" }], unknown: [] }, "w", "2026-12-02T00:01:00.000Z"); }],
    ];
    for (const legacy of [false, true]) for (const [incoming, write] of writers) for (const existing of [null, ...ANSWER_SOURCES] as Array<AnswerSource | null>) {
      const coach = structuredClone(base.coach), intake = structuredClone(base.intake);
      const cost = seed(coach, intake, existing, legacy);
      write(coach, intake, cost.id);
      const replaced = intake.answers[cost.id]?.value === 222_222;
      const expected = existing === null || EXPECTED[incoming].includes(existing);
      assert.equal(replaced, expected, `${legacy ? "예전" : "새"} 방식: ${incoming} → 이미 ${existing ?? "없음"} — ${expected ? "덮어야" : "두어야"} 한다`);
      if (replaced) assert.equal(intake.answers[cost.id]?.source, incoming, `덮은 답에는 출처 '${incoming}'가 남는다`);
    }
  });

  await ok("① 손님 답은 무엇이든 덮는다(직접 답)", async () => {
    for (const existing of ANSWER_SOURCES) {
      const p = await plan();
      const cost = intakeQuestions(p.intake, p.coach).find(question => question.fieldKey === "cost")!;
      const result = await p.send({ action: "answer", questionId: cost.id, value: "33만원" });
      assert.equal(result.snapshot.intake.answers[cost.id]?.source ?? sourceOf(result.snapshot.intake.answers[cost.id]), "user", existing);
    }
  });

  await ok("③ 새로 쓰는 답에는 늘 출처가 있다(시작 · 기준값 · 짐작 · 첫 말 읽기 · 손님 답)", async () => {
    const p = await plan({ budget: "100만원~300만원", hoursPerWeek: "10시간" });
    const questions = intakeQuestions(p.intake, p.coach);
    const id = (key: string) => questions.find(question => question.fieldKey === key)!.id;
    applyGuessed(p.coach, p.intake, [{ questionId: id("cost"), value: 300_000 }], "g", "2026-12-02T00:02:00.000Z");
    applyUnderstood(p.coach, p.intake, [{ questionId: id("price"), value: 5_000 }], "u", "2026-12-02T00:02:00.000Z");
    const missing = Object.entries(p.intake.answers).filter(([, answer]) => answer && !answer.source).map(([key, answer]) => `${key}(${answer.messageId})`);
    assert.deepEqual(missing, [], "출처가 없는 새 답");
  });

  await ok("④ 다시 계산 — 짐작은 그때 본 시간 · 예산을 기억하고, 바뀌면 오래된 값이 된다", async () => {
    const p = await plan();
    const cost = intakeQuestions(p.intake, p.coach).find(question => question.fieldKey === "cost")!;
    // 첫 말 때: 시간 · 예산을 모른다
    applyGuessed(p.coach, p.intake, [{ questionId: cost.id, value: 1_800_000 }], "first", "2026-12-02T00:00:00.000Z", founderInputs(p.coach, p.intake));
    assert.equal(isStale(p.intake.answers[cost.id], founderInputs(p.coach, p.intake)), false, "본 값 그대로면 오래되지 않았다");
    // 손님이 시간 · 예산을 답한다 → 첫 짐작은 오래된 값
    const answered = await plan({ budget: "100만원~300만원", hoursPerWeek: "10시간" });
    const a = answered.intake, c = answered.coach, costId = intakeQuestions(a, c).find(question => question.fieldKey === "cost")!.id;
    a.answers[costId] = { ...p.intake.answers[cost.id]! };
    assert.equal(isStale(a.answers[costId], founderInputs(c, a)), true, "시간 · 예산을 답한 뒤 첫 짐작은 오래된 값");
    // 다시 짐작이 지금 시간 · 예산으로 다시 쓴다 → 오래되지 않음
    applyGuessed(c, a, [{ questionId: costId, value: 300_000 }], "refit", "2026-12-02T00:03:00.000Z", founderInputs(c, a));
    assert.equal(a.answers[costId]?.value, 300_000);
    assert.equal(isStale(a.answers[costId], founderInputs(c, a)), false, "다시 짐작한 값은 지금 시간 · 예산 기준");
    // 시간을 바꾸면 다시 오래된 값
    const hours = intakeQuestions(a, c).find(question => question.fieldKey === "hoursPerWeek")!;
    a.answers[hours.id] = { status: "answered", value: 30, messageId: "h2", at: "2026-12-02T00:04:00.000Z", source: "user" };
    assert.equal(isStale(a.answers[costId], founderInputs(c, a)), true, "시간이 바뀌면 다시 계산할 값");
    // 손님이 직접 답한 비용은 오래되지 않는다
    a.answers[costId] = { status: "answered", value: 500_000, messageId: "u1", at: "2026-12-02T00:05:00.000Z", source: "user" };
    assert.equal(isStale(a.answers[costId], founderInputs(c, a)), false, "손님 답은 다시 계산하지 않는다");
    // 예전 짐작(기록 없음)은 손님이 시간 · 예산을 답했으면 오래된 값으로 본다(예전 다시 짐작 조건과 같다)
    a.answers[costId] = { status: "answered", value: 1_800_000, messageId: "old:guess:estimate", at: "2026-12-02T00:00:00.000Z" };
    assert.equal(isStale(a.answers[costId], founderInputs(c, a)), true, "기록 없는 예전 짐작");
  });

  await ok("⑤ 출처를 메시지 번호로 판단하는 코드가 남아 있지 않다", () => {
    const roots = ["lib", "app", "components"], hits: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) { if (name !== "node_modules") walk(path); continue; } if (!/\.(ts|tsx)$/.test(name) || path.endsWith("answer-source.ts")) continue;
      readFileSync(path, "utf8").split("\n").forEach((line, index) => { if (/messageId\??\.(endsWith|includes)\(/.test(line)) hits.push(`${path}:${index + 1}`); }); } };
    for (const root of roots) walk(new URL(`../${root}`, import.meta.url).pathname);
    assert.deepEqual(hits, [], "메시지 번호로 출처를 읽는 곳");
  });

  console.log(`rule answer source: ${passed} ok`);
}
main().catch(error => { console.error(error); process.exit(1); });
