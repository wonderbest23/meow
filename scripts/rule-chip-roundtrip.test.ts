/*
 * 규칙 시험 ① — 보이는 칩은 누르면 그대로 저장되고 다음 질문으로 넘어간다(2026-12-02 사장님: "애초에 규칙을 걸면 생기지 않는 문제").
 * 같은 날 '100만원 미만' 무한 반복(#526)과 '1억원 이상' → '100000000원'(#533)이 칩 하나씩만 고치다 생겼다. 이 시험은 사례가 아니라 규칙을 본다:
 *   모든 모드 × 모든 업종 × 모든 질문의 화면 칩을, 화면과 같은 길(칩 → 대화창 글 → routeComposerInput, 고르기 칩 → choiceDraftSubmission)로 보내 실제 저장(saveIntakeCommand)한 뒤
 *   ① 막히지 않고(답으로 읽히고 저장된다) ② 저장값이 누른 글 그대로이거나 같은 금액 · 수이며 ③ 처음 답하면 같은 질문이 다시 나오지 않는지.
 * 가짜 AI · 메모리 저장. 칩 목록은 화면(IntakePanels)이 쓰는 함수 그대로 부른다.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { saveIntakeCommand } from "../lib/plan-builder/intake-service";
import { intakeQuestions, readIntake } from "../lib/plan-builder/intake-core";
import { readCoach } from "../lib/plan-builder/coach";
import { amountRanges, numberAnswer, numberPresets } from "../lib/plan-builder/intake-options";
import { coachAmount } from "../lib/plan-builder/coach-feasibility";
import { PROPOSAL_SECTORS } from "../lib/plan-builder/proposal-blueprint";
import { assembleHybridText, chipLimit, choiceDraftSubmission, hybridComplete, intakeChipSector, isHybridQuestion, optionGroups, routeComposerInput, stepVisible, unitCostRanges, withCount } from "../app/plan/chat/intake-ui/model";
import type { IntakeCommand, IntakeValue } from "../lib/plan-builder/intake-types";
import type { IntakeQuestion } from "../lib/plan-builder/intake-questions";

type Chip = { text: string; via: "composer" | "choice"; value?: IntakeValue };
const SKIP = new Set(["business", "industry", "candidate", "period"]);
const norm = (value: unknown) => String(Array.isArray(value) ? value.join(",") : value ?? "").replace(/[\s,⁠​]/g, "").replace(/\(예상\)$/, "");

function chipsFor(question: IntakeQuestion, snapshot: Parameters<typeof routeComposerInput>[0]): Chip[] {
  const sector = intakeChipSector(snapshot), mode = snapshot.intake.mode;
  if (question.kind === "single" || question.kind === "multi") return (question.options ?? []).map(option => ({ text: option.label, via: "choice", value: option.value }));
  if (isHybridQuestion(question)) {
    // 여러 단계 칩은 화면처럼 단계를 모두 고른 조합으로 보낸다 — 칩마다 그 칩을 넣고 나머지 단계는 앞에서부터 채운다(수량이 필요하면 10)
    const groups = optionGroups(question.options), limit = chipLimit(question.id), out: Chip[] = [];
    for (const option of question.options ?? []) {
      let selected = [option.value];
      for (let round = 0; round < 6 && !hybridComplete(question, selected); round++) {
        for (const [index, group] of groups.entries()) {
          if (!stepVisible(question, groups, index, selected)) continue;
          const picks = group.options.filter(item => selected.includes(item.value)).length;
          const want = limit > 1 ? limit : 1;
          for (const item of group.options) { if (picks + group.options.filter(o => selected.includes(o.value)).length - picks >= want) break; if (!selected.includes(item.value)) selected = [...selected, item.value]; }
        }
        if (!hybridComplete(question, selected)) selected = withCount(selected, 10);
      }
      if (hybridComplete(question, selected)) out.push({ text: assembleHybridText(question, selected), via: "composer" });
    }
    return out;
  }
  if (question.kind === "text" && question.unit === "원") return amountRanges(sector, question.id, mode).map(range => ({ text: `${range.label} (예상)`, via: "composer" }));
  if (question.kind === "number" && question.unit === "원") {
    // 가격 기준 칩이 있으면 기준마다 범위 표가 따로 보인다 — 모든 기준의 칩을 누른다
    const bases = question.options?.length ? question.options.map(option => option.label) : [undefined];
    return bases.flatMap(basis => { const ladder = amountRanges(sector, question.id, mode, basis); return question.id === "structure.unitCost" ? unitCostRanges(ladder, snapshot) : ladder; })
      .map(range => ({ text: range.max === 0 ? "0원" : range.label, via: "composer" as const }));
  }
  if (question.kind === "number") return numberPresets(question).map(preset => ({ text: numberAnswer(preset, question.unit), via: "composer" }));
  return [];
}

/** 저장값이 누른 글과 같은 뜻인지 — 글이면 글 그대로, 숫자로 저장했으면 같은 금액 · 수 */
function sameAsPressed(chip: Chip, stored: IntakeValue, question: IntakeQuestion, quote?: string): boolean {
  if (chip.via === "choice") return norm(stored) === norm(chip.value);
  // 금액 범위 칩은 계산용 가운데 값(숫자)과 보여 줄 글(quote = 누른 범위)을 함께 저장한다 — 보여 줄 글이 누른 글이어야 한다
  if (quote !== undefined && norm(quote) === norm(chip.text) && (typeof stored === "number" || /^\d+원$/.test(norm(stored)))) return true;
  if (typeof stored === "number") {
    const pressed = question.unit === "원" ? coachAmount(chip.text) : Number.parseFloat(chip.text.replace(/[^\d.]/g, ""));
    return pressed === stored;
  }
  return norm(stored) === norm(chip.text);
}

async function main() {
  const failures: string[] = [];
  let pressed = 0;
  for (const mode of ["startup", "operating"] as const) for (const sector of PROPOSAL_SECTORS) {
    const owner = `rule-chip-${randomUUID()}`;
    let result = await saveIntakeCommand(owner, { action: "start", mode, revision: 0, requestId: randomUUID() });
    const send = (input: Partial<IntakeCommand> & Pick<IntakeCommand, "action">) => saveIntakeCommand(owner, { ...input, planId: result.plan.id, revision: result.snapshot.coach.revision, requestId: randomUUID() } as IntakeCommand);
    result = await send({ action: "answer", questionId: "business", value: "동네에서 혼자 작게 시작하는 사업이에요" });
    if (result.snapshot.nextQuestion?.id === "industry" || intakeQuestions(readIntake(result.plan.answers)!, readCoach(result.plan.answers)!).some(q => q.id === "industry")) {
      try { result = await send({ action: "answer", questionId: "industry", value: sector }); } catch (error) { failures.push(`${mode}/${sector} 업종 고르기: ${(error as Error).message}`); continue; }
    }
    const questions = intakeQuestions(readIntake(result.plan.answers)!, readCoach(result.plan.answers)!).filter(q => !SKIP.has(q.id));
    for (const question of questions) {
      const chips = chipsFor(question, result.snapshot);
      let first = !(result.snapshot.intake.answers[question.id]?.status === "answered");
      for (const chip of chips) {
        pressed += 1;
        const where = `${mode}/${sector} · ${question.id} · '${chip.text}'`;
        let value: IntakeValue | undefined, unknown = false;
        if (chip.via === "choice") {
          const submission = choiceDraftSubmission(question, { text: "", selected: [String(chip.value)], custom: false, unknown: false } as never);
          if (!submission) { failures.push(`${where}: 고르기 칩이 보낼 값이 없음`); continue; }
          value = submission.value;
        } else {
          const route = routeComposerInput(result.snapshot, question, chip.text);
          if (route.kind !== "answer") { failures.push(`${where}: 답으로 읽히지 않음(${route.kind}${"hint" in route && route.hint ? ` — ${route.hint}` : ""})`); continue; }
          value = route.value; unknown = !!route.unknown;
        }
        try { result = await send({ action: "answer", questionId: question.id, value, ...(unknown ? { unknown: true } : {}) }); }
        // '팔수록 손해예요. 맞나요?' 같은 금액 확인은 화면이 확인 카드로 묻는 정상 흐름이다(막힘이 아니다)
        catch (error) { if ((error as { code?: string }).code === "amount_check") continue; failures.push(`${where}: 저장 거절 — ${(error as Error).message}`); continue; }
        const answer = result.snapshot.intake.answers[question.id];
        if (answer?.status !== "answered") { failures.push(`${where}: 저장되지 않음(${answer?.status ?? "없음"})`); continue; }
        if (!sameAsPressed(chip, answer.value, question, answer.quote)) failures.push(`${where}: 저장값이 누른 것과 다름 → ${JSON.stringify(answer.value)}`);
        if (first) { if (result.snapshot.nextQuestion?.id === question.id) failures.push(`${where}: 처음 답했는데 같은 질문이 다시 나옴`); first = false; }
      }
    }
  }
  if (failures.length) {
    console.error(`칩 ${pressed}개 중 ${failures.length}개 규칙 위반:\n  ${failures.slice(0, 60).join("\n  ")}${failures.length > 60 ? `\n  … ${failures.length - 60}개 더` : ""}`);
  }
  assert.equal(failures.length, 0, "보이는 칩은 누르면 그대로 저장되고 다음 질문으로 넘어가야 한다");
  assert.ok(pressed > 500, `칩을 충분히 눌렀는지(${pressed})`);
  console.log(`rule chip roundtrip: ${pressed} chips ok`);
}
main().catch(error => { console.error(error); process.exit(1); });
