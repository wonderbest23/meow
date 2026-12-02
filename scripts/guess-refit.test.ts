/*
 * 사업 방향 직전 다시 짐작(2026-12-02 운영 손님 시험): '주 10시간 · 예산 100~300만 원' 반찬 사업인데 매달 비용이 첫 말 때 짐작한 180만 원(매일 여는 가게)으로 남았다.
 * 구조: 사업 방향 정리 직전에 손님이 답한 시간 · 예산(founder)을 넣어 한 번 더 짐작하고(refitGuess, AI), 바꾸는 칸은 코드가 정한다 —
 *   매달 비용 · 한 건 비용 · 운영 범위만, 짐작 · 기준값 칸만(손님이 답하거나 말한 값은 그대로), 시간 · 예산 칸은 절대 바꾸지 않는다.
 * 이 시험은 가짜 AI다 — 'AI가 다시 짐작한 값'은 아래 표에 적어 두고, 코드가 그 값을 맞는 칸에만 넣는지 본다. 값이 말이 되는지는 실제 AI 점검(sector/guess-refit-check)이 본다.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { saveIntakeCommand } from "../lib/plan-builder/intake-service";
import { applyGuessed, intakeQuestions, readIntake, refitFounder } from "../lib/plan-builder/intake-core";
import { readCoach, type CoachState } from "../lib/plan-builder/coach";
import { GUESS_RULES, REFIT_FIELDS, guessedAnswers, refitAnswers, type Guess } from "../lib/plan-builder/idea-understanding";
import type { IntakeCommand, IntakeState } from "../lib/plan-builder/intake-types";

type Case = { text: string; budget: string; hours: string; first: Guess; refit: Guess };
const store = (cost: number, unitCost: number, n: number): Guess => ({ monthlyCost: cost, unitCost, count: { period: "하루", number: n, unit: "개" } });
const CASES: Case[] = [
  { text: "동네에서 1인 반찬가게를 열고 싶어요. 반찬 6가지를 한 팩 5,000원에 포장 판매해요.", budget: "100만원~300만원", hours: "10시간", first: store(1_800_000, 2_000, 50), refit: { monthlyCost: 200_000, unitCost: 2_000, count: { period: "일주일", number: 40, unit: "팩" } } },
  { text: "수제 도시락 가게", budget: "300만원~1,000만원", hours: "20시간", first: store(2_000_000, 3_500, 40), refit: { monthlyCost: 400_000, unitCost: 3_500, count: { period: "일주일", number: 60, unit: "개" } } },
  { text: "동네 떡집", budget: "100만원~300만원", hours: "10시간", first: store(1_500_000, 2_000, 60), refit: { monthlyCost: 250_000, unitCost: 2_000, count: { period: "일주일", number: 50, unit: "팩" } } },
  { text: "테이크아웃 커피 카페", budget: "1,000만원~3,000만원", hours: "60시간 이상", first: store(2_500_000, 1_200, 120), refit: { monthlyCost: 2_500_000, unitCost: 1_200, count: { period: "하루", number: 100, unit: "잔" } } },
  { text: "1인 분식집", budget: "300만원~1,000만원", hours: "40시간", first: store(2_200_000, 2_500, 80), refit: { monthlyCost: 1_200_000, unitCost: 2_500, count: { period: "하루", number: 50, unit: "그릇" } } },
  { text: "수제 쿠키 스마트스토어", budget: "100만원~300만원", hours: "10시간", first: store(800_000, 1_500, 30), refit: { monthlyCost: 150_000, unitCost: 1_500, count: { period: "일주일", number: 40, unit: "봉" } } },
  { text: "1인 미용실", budget: "1,000만원~3,000만원", hours: "40시간", first: store(2_000_000, 5_000, 8), refit: { monthlyCost: 1_500_000, unitCost: 5_000, count: { period: "하루", number: 6, unit: "명" } } },
  { text: "집에서 하는 네일샵", budget: "100만원~300만원", hours: "20시간", first: store(1_200_000, 4_000, 8), refit: { monthlyCost: 100_000, unitCost: 4_000, count: { period: "일주일", number: 12, unit: "명" } } },
  { text: "속눈썹 연장 1인샵", budget: "300만원~1,000만원", hours: "30시간", first: store(1_500_000, 5_000, 6), refit: { monthlyCost: 600_000, unitCost: 5_000, count: { period: "일주일", number: 15, unit: "명" } } },
  { text: "초등 영어 공부방", budget: "100만원~300만원", hours: "20시간", first: { monthlyCost: 1_500_000, unitCost: 10_000, count: { period: "한 달", number: 20, unit: "명" } }, refit: { monthlyCost: 200_000, unitCost: 10_000, count: { period: "한 달", number: 8, unit: "명" } } },
  { text: "중등 수학 학원", budget: "3,000만원~1억원", hours: "60시간 이상", first: { monthlyCost: 3_000_000, unitCost: 20_000, count: { period: "한 달", number: 40, unit: "명" } }, refit: { monthlyCost: 3_000_000, unitCost: 20_000, count: { period: "한 달", number: 30, unit: "명" } } },
  { text: "필라테스 1:1 레슨", budget: "300만원~1,000만원", hours: "20시간", first: store(2_500_000, 5_000, 8), refit: { monthlyCost: 700_000, unitCost: 5_000, count: { period: "일주일", number: 15, unit: "회" } } },
  { text: "빈티지 옷 온라인 편집숍", budget: "100만원~300만원", hours: "10시간", first: { monthlyCost: 800_000, unitCost: 15_000, count: { period: "하루", number: 8, unit: "개" } }, refit: { monthlyCost: 50_000, unitCost: 15_000, count: { period: "일주일", number: 10, unit: "벌" } } },
  { text: "캔들 공방 제품 판매", budget: "100만원~300만원", hours: "10시간", first: { monthlyCost: 500_000, unitCost: 7_000, count: { period: "하루", number: 10, unit: "개" } }, refit: { monthlyCost: 30_000, unitCost: 7_000, count: { period: "일주일", number: 15, unit: "개" } } },
  { text: "강아지 수제 간식 온라인 판매", budget: "100만원~300만원", hours: "20시간", first: { monthlyCost: 500_000, unitCost: 4_000, count: { period: "하루", number: 15, unit: "봉" } }, refit: { monthlyCost: 100_000, unitCost: 4_000, count: { period: "일주일", number: 40, unit: "봉" } } },
  { text: "반려견 산책 대행", budget: "0원", hours: "10시간", first: { monthlyCost: 300_000, unitCost: 2_000, count: { period: "일주일", number: 10, unit: "회" } }, refit: { monthlyCost: 30_000, unitCost: 1_000, count: { period: "일주일", number: 8, unit: "회" } } },
  { text: "출장 세차", budget: "300만원~1,000만원", hours: "30시간", first: { monthlyCost: 800_000, unitCost: 8_000, count: { period: "하루", number: 6, unit: "대" } }, refit: { monthlyCost: 300_000, unitCost: 8_000, count: { period: "일주일", number: 20, unit: "대" } } },
  { text: "인스타 게시물 제작 대행", budget: "0원", hours: "10시간", first: { monthlyCost: 300_000, unitCost: 10_000, count: { period: "한 달", number: 10, unit: "건" } }, refit: { monthlyCost: 30_000, unitCost: 5_000, count: { period: "한 달", number: 6, unit: "건" } } },
  { text: "제주 소형 펜션", budget: "3,000만원~1억원", hours: "60시간 이상", first: { monthlyCost: 3_000_000, unitCost: 30_000, count: { period: "한 달", number: 40, unit: "박" } }, refit: { monthlyCost: 2_500_000, unitCost: 30_000, count: { period: "한 달", number: 35, unit: "박" } } },
  { text: "동네 사진관", budget: "1,000만원~3,000만원", hours: "40시간", first: store(1_800_000, 5_000, 6), refit: { monthlyCost: 1_200_000, unitCost: 5_000, count: { period: "일주일", number: 20, unit: "건" } } },
];
assert.equal(CASES.length, 20);

const own = (intake: IntakeState, id: string) => intake.answers[id];
const fieldValue = (coach: CoachState, key: string) => coach.fields.find(field => field.key === key)?.value;

async function setup(text: string, budget?: string, hours?: string) {
  const owner = `refit-${randomUUID()}`;
  let result = await saveIntakeCommand(owner, { action: "start", mode: "startup", revision: 0, requestId: randomUUID() });
  const send = (input: Partial<IntakeCommand> & Pick<IntakeCommand, "action">) => saveIntakeCommand(owner, { ...input, planId: result.plan.id, revision: result.snapshot.coach.revision, requestId: randomUUID() } as IntakeCommand);
  result = await send({ action: "answer", questionId: "business", value: text });
  if (budget) result = await send({ action: "answer", questionId: "budget", value: budget });
  if (hours) result = await send({ action: "answer", questionId: "hoursPerWeek", value: hours });
  return { coach: readCoach(result.plan.answers)!, intake: readIntake(result.plan.answers)! };
}

async function main() {
  const rows: string[] = [];
  for (const c of CASES) {
    const { coach, intake } = await setup(c.text, c.budget, c.hours);
    const questions = intakeQuestions(intake, coach);
    const capacityNow = fieldValue(coach, "capacity");
    // 첫 말 때의 짐작(시간 · 예산을 모를 때) — 매일 여는 가게 기준의 큰 값
    // 첫 말 때는 시간 · 예산을 몰랐다 — 그때 본 조건(basedOn)은 비어 있다(answer-source)
    applyGuessed(coach, intake, guessedAnswers(c.first, questions, new Set(), capacityNow), "first", "2026-12-02T00:00:00.000Z", { budget: null, hoursPerWeek: null });
    const budgetBefore = structuredClone(own(intake, "budget")), hoursBefore = structuredClone(own(intake, "hoursPerWeek"));
    const costBefore = fieldValue(coach, "cost");
    // 다시 짐작에 넘길 조건 — 손님이 답한 시간 · 예산이 들어 있어야 한다
    const founder = refitFounder(coach, intake, REFIT_FIELDS);
    assert.ok(founder, `${c.text}: 시간 · 예산을 답했으니 다시 짐작한다`);
    assert.ok(Object.values(founder!).some(value => value.includes(c.hours.replace(/ 이상$/, "")) || value.includes(c.hours)), `${c.text}: 시간이 조건에 들어간다 ${JSON.stringify(founder)}`);
    assert.ok(Object.values(founder!).some(value => value.replace(/\s/g, "").includes(c.budget.replace(/\s/g, "").replace(/원$/, ""))), `${c.text}: 예산이 조건에 들어간다 ${JSON.stringify(founder)}`);
    // AI가 다시 짐작한 값을 넣는다 — 돈 · 범위 칸만
    const items = refitAnswers(c.refit, questions, fieldValue(coach, "capacity"));
    assert.ok(items.every(item => ["cost", "unitCost", "capacity"].includes(questions.find(q => q.id === item.questionId)?.fieldKey ?? "")), `${c.text}: 돈 · 범위 칸만`);
    applyGuessed(coach, intake, items, "refit", "2026-12-02T00:01:00.000Z");
    assert.equal(fieldValue(coach, "cost"), `${c.refit.monthlyCost}원`, `${c.text}: 매달 비용이 다시 짐작한 값`);
    assert.ok(fieldValue(coach, "capacity")?.includes(`${c.refit.count!.period} ${c.refit.count!.number}${c.refit.count!.unit}`), `${c.text}: 운영 범위 ${fieldValue(coach, "capacity")}`);
    assert.deepEqual(own(intake, "budget"), budgetBefore, `${c.text}: 예산 답은 그대로`);
    assert.deepEqual(own(intake, "hoursPerWeek"), hoursBefore, `${c.text}: 시간 답은 그대로`);
    rows.push(`${c.text.slice(0, 18).padEnd(18)} | 주 ${c.hours.padEnd(7)} · ${c.budget.padEnd(14)} | 매달 비용 ${costBefore} → ${fieldValue(coach, "cost")} | 운영 범위 → ${fieldValue(coach, "capacity")}`);
  }

  // 손님이 말한 값은 다시 짐작이 덮지 않는다(첫 말에 '월세 60만 원'을 적은 경우 — 말한 값)
  {
    const { coach, intake } = await setup("월세 60만 원짜리 작은 가게에서 반찬을 팔아요", "100만원~300만원", "10시간");
    const questions = intakeQuestions(intake, coach), cost = questions.find(q => q.fieldKey === "cost")!;
    intake.answers[cost.id] = { status: "answered", value: 600_000, messageId: "first:said", at: "2026-12-02T00:00:00.000Z", quote: "월세 60만 원" };
    applyGuessed(coach, intake, refitAnswers({ monthlyCost: 200_000 }, questions), "refit", "2026-12-02T00:01:00.000Z");
    assert.equal(intake.answers[cost.id]?.value, 600_000, "말한 월세는 그대로");
  }
  // 시간도 예산도 답하지 않았으면 다시 짐작하지 않는다(AI를 부르지 않는다)
  {
    const { coach, intake } = await setup("동네 반찬가게");
    assert.equal(refitFounder(coach, intake, REFIT_FIELDS), null);
  }
  // 바꿀 칸이 모두 손님 답이면 다시 짐작하지 않는다
  {
    const { coach, intake } = await setup("동네 반찬가게", "100만원~300만원", "10시간");
    for (const q of intakeQuestions(intake, coach).filter(q => ["cost", "unitCost", "capacity"].includes(q.fieldKey ?? ""))) intake.answers[q.id] = { status: "answered", value: q.kind === "number" ? 100_000 : "대표자 혼자 / 일주일 30팩", messageId: "user", at: "2026-12-02T00:00:00.000Z" };
    assert.equal(refitFounder(coach, intake, REFIT_FIELDS), null);
  }
  // 지시문 · 연결: 손님 조건에 맞춰 짐작하라는 줄이 있고, 사업 방향 작업이 첫 말 다시 읽기 바로 뒤에 다시 짐작한다
  assert.ok(GUESS_RULES.includes("입력에 founder"));
  const service = readFileSync(new URL("../lib/plan-builder/intake-service.ts", import.meta.url), "utf8");
  assert.match(service, /claimed = await rereadFirstMessage\(request, claimed, job\.id\);\n\s*claimed = await refitGuesses\(request, claimed, job\.id\);/);
  console.log(rows.join("\n"));
  console.log("guess refit: 20 sentences + 3 guards ok");
}
main().catch(error => { console.error(error); process.exit(1); });
