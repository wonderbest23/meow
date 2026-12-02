/*
 * 2026-12-02 운영: 준비 예산에서 '100만원 미만'을 누르면 서버가 "금액으로 적어 주세요"로 거절하고 같은 질문이 끝없이 반복됐다.
 * 예산·시간 규칙(parseResourceLimit)이 끝이 열린 범위('미만' · '이상')를 몰랐다. 화면에 보이는 모든 예산·시간 칩이 화면 규칙과 서버에서 읽히는지,
 * 실제 저장(saveIntakeCommand)까지 되는지, 계산(coachAmountLower)이 0원으로 읽지 않는지, 같은 질문에서 두 번 막히면 넘어가는지 지킨다.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseResourceLimit } from "../lib/plan-builder/intake-candidate-fit";
import { coachAmountLower } from "../lib/plan-builder/coach-feasibility";
import { amountRanges, numberPresets, numberPresetLabel } from "../lib/plan-builder/intake-options";
import { PROPOSAL_SECTORS } from "../lib/plan-builder/proposal-blueprint";
import { getIntakeQuestion } from "../lib/plan-builder/intake-questions";
import { saveIntakeCommand } from "../lib/plan-builder/intake-service";
import { routeComposerInput } from "../app/plan/chat/intake-ui/model";
import type { IntakeCommand } from "../lib/plan-builder/intake-types";

let passed = 0;
const ok = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); passed += 1; } catch (error) { console.error(`✗ ${name}`); throw error; } };

async function main() {
await ok("끝이 열린 범위를 읽는다", () => {
  assert.deepEqual(parseResourceLimit("100만원 미만", "initialCost"), { status: "known", raw: "100만원 미만", lower: 0, upper: 1_000_000 });
  assert.deepEqual(parseResourceLimit("1억원 이상", "initialCost"), { status: "known", raw: "1억원 이상", lower: 100_000_000, upper: 100_000_000 });
  assert.deepEqual(parseResourceLimit("60시간 이상", "weeklyOperatingHours"), { status: "known", raw: "60시간 이상", lower: 60, upper: 60 });
  // 예전 규칙은 그대로
  assert.equal(parseResourceLimit("100만원~300만원", "initialCost").status, "known");
  assert.equal(parseResourceLimit("월 30만원", "initialCost").status, "invalid");
  assert.equal(parseResourceLimit("200시간 이상", "weeklyOperatingHours").status, "invalid");
  assert.equal(parseResourceLimit("100만원~ 이상", "initialCost").status, "invalid");
});

await ok("계산은 0원으로 읽지 않는다", () => {
  assert.equal(coachAmountLower("100만원 미만"), 500_000);
  assert.equal(coachAmountLower("1억원 이상"), 100_000_000);
  assert.equal(coachAmountLower("100만원~300만원"), 1_000_000);
});

await ok("모든 업종의 예산 칩 · 시간 칩이 읽힌다(화면 규칙)", () => {
  const snapshot = { intake: { answers: {}, mode: "startup", sector: "general" } } as never;
  for (const mode of ["startup", "operating", "exploring"] as const) for (const sector of PROPOSAL_SECTORS) {
    for (const range of amountRanges(sector, "budget", mode)) {
      assert.equal(parseResourceLimit(range.label, "initialCost").status, "known", `${sector}/${mode} 예산 칩 '${range.label}'`);
    }
  }
  const budget = getIntakeQuestion("startup", "general", "budget")!, hours = getIntakeQuestion("startup", "general", "hoursPerWeek")!;
  for (const range of amountRanges("general", "budget", "startup")) assert.equal(routeComposerInput(snapshot, budget, range.label).kind, "answer", `예산 '${range.label}'`);
  for (const value of numberPresets(hours)) { const label = numberPresetLabel(hours, value); assert.equal(parseResourceLimit(label, "weeklyOperatingHours").status, "known", `시간 칩 '${label}'`); assert.equal(routeComposerInput(snapshot, hours, label).kind, "answer"); }
});

await ok("서버에 실제로 저장되고 다음 질문으로 넘어간다", async () => {
  for (const [questionId, value] of [["budget", "100만원 미만"], ["budget", "1억원 이상"], ["hoursPerWeek", "60시간 이상"]] as const) {
    const owner = `budget-open-${randomUUID()}`;
    let result = await saveIntakeCommand(owner, { action: "start", mode: "startup", revision: 0, requestId: randomUUID() });
    const send = (input: Partial<IntakeCommand> & Pick<IntakeCommand, "action">) => saveIntakeCommand(owner, { ...input, planId: result.plan.id, revision: result.snapshot.coach.revision, requestId: randomUUID() } as IntakeCommand);
    result = await send({ action: "answer", questionId: "business", value: "아파트 단지 앞 수제 도시락 가게" });
    result = await send({ action: "answer", questionId, value });
    assert.equal(result.snapshot.intake.answers[questionId]?.status, "answered", `${questionId} '${value}'`);
    assert.notEqual(result.snapshot.nextQuestion?.id, questionId);
    // 칸에는 누른 글 그대로('1억원 이상'이 '100000000원'으로 보이지 않게)
    if (questionId === "budget") assert.equal(result.snapshot.intake.answers[questionId]?.value, value, `예산 '${value}'는 글 그대로 저장`);
    else assert.match(String(result.snapshot.intake.answers[questionId]?.value), /^60(시간)?$/, "시간은 계산이 읽는 모양(60 · 60시간)");
  }
});

await ok("같은 질문에서 두 번 막히면 '아직 미정'으로 넘어간다(AI 읽기 뒤 · 규칙 거절 뒤)", () => {
  const source = readFileSync(new URL("../app/plan/chat/BusinessIntake.tsx", import.meta.url), "utf8");
  const read = source.slice(source.indexOf("const readTypedAnswer"), source.indexOf("const submitComposer"));
  assert.match(read, /times >= 2[^\n]*unknown: true/);
  const invalid = source.slice(source.indexOf('route.kind === "invalid" ? () => {'), source.indexOf('route.kind === "note" ? () => storeComposerNote("question")'));
  assert.match(invalid, /times >= 2[^\n]*unknown: true/);
});

console.log(`budget open range: ${passed} ok`);
}
main().catch(error => { console.error(error); process.exit(1); });
