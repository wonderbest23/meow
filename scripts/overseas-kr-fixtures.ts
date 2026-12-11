import { createHash } from "node:crypto";
import type { CoachState } from "../lib/plan-builder/coach";
import type { IntakeState, IntakeValue } from "../lib/plan-builder/intake-types";
import type { ServerPlan } from "../lib/plan-builder/plan-server-store";

/*
 * 해외 사업 규칙 시험(scripts/overseas-business.test.ts)의 한국 사업 고정 자료.
 * 한국 사업 계획서 길(손익표 · 돈 참고 문장 · 업종 자료 · 장마다 지시문)이 나라 칸을 넣기 전과 글자 하나까지 같은지 본다.
 * 기준 파일(scripts/fixtures/overseas-kr-baseline.json)은 나라 칸을 넣기 전 main 코드로 만들었다(WRITE_KR_BASELINE=1).
 */
const AT = "2026-12-05T00:00:00.000Z";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

export async function krPlanOutputs(options: { countryContext?: (plan: ServerPlan, coach: CoachState, key: string) => string | undefined; /** 저장된 나라 칸을 억지로 넣어 본다(한국 "KR" 은 무시돼야 한다). 운영자 확인 표시(countryBy)도 함께 */ storedCountry?: string } = {}) {
  const { emptyCoach } = await import("../lib/plan-builder/coach-job");
  const { COACH_KEY, COACH_TYPES, coachContext } = await import("../lib/plan-builder/coach");
  const { INTAKE_KEY } = await import("../lib/plan-builder/intake-types");
  const { createIntake, applyIntakeAnswer, planFinancialReference } = await import("../lib/plan-builder/intake-core");
  const { intakeFinancialTable } = await import("../lib/plan-builder/section-service");
  const { chaptersForType, financialTableOwner } = await import("../lib/plan-builder/blueprint");
  const { confirmedIntakeContext } = await import("../lib/plan-builder/intake-context");
  const { buildUserPrompt, sectionSystemPrompt } = await import("../lib/plan-builder/section-generator");
  const { calculateFinancials, financialsToMarkdown, financialsToReference } = await import("../lib/plan-builder/financials");
  const { coachFinancialReference } = await import("../lib/plan-builder/coach");

  let serial = 0;
  const make = (id: string, industry: string, business: string, fields: Array<[string, string]>) => {
    const coach: CoachState = emptyCoach();
    coach.stage = "startup"; coach.business.stage = "사업 기획";
    const intake: IntakeState = createIntake(coach, "startup", AT);
    const plan: ServerPlan = { id, title: business, planType: COACH_TYPES.startup, createdAt: AT, updatedAt: AT, sections: {}, answers: { [COACH_KEY]: { state: coach }, [INTAKE_KEY]: { state: intake } } };
    for (const [questionId, value] of [["industry", industry], ["business", business]] as Array<[string, IntakeValue]>) {
      applyIntakeAnswer(plan, coach, intake, { action: "answer", revision: coach.revision, requestId: `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`, questionId, value }, AT);
    }
    for (const [key, value] of fields) coach.fields.push({ key, value, basis: "user", quote: value, messageId: "m-test" } as CoachState["fields"][number]);
    if (options.storedCountry) Object.assign(intake, { country: options.storedCountry, countryQuote: business, countryBy: "fixture-operator" });
    return { plan, coach };
  };
  const cases = {
    nail: make("kr-nail", "local_service", "연남동 1인 네일숍", [["offer", "젤 네일 기본 케어"], ["price", "55,000원"], ["unitCost", "8,000원"], ["cost", "1,800,000원"], ["budget", "20,000,000원"], ["capacity", "대표 혼자 / 하루 6명"]]),
    candle: make("kr-candle", "retail_commerce", "집에서 만든 수제 캔들을 스마트스토어로 판매", [["offer", "수제 소이 캔들"], ["price", "28,000원"], ["unitCost", "9,000원"], ["cost", "400,000원"], ["budget", "5,000,000원"], ["capacity", "대표 혼자 / 하루 15개"]]),
    lunch: make("kr-lunch", "food_beverage", "망원동 1인 수제 도시락", [["price", "9,000원"], ["unitCost", "3,500원"], ["cost", "2,000,000원"], ["budget", "15,000,000원"], ["hoursPerWeek", "45시간"], ["capacity", "대표자 혼자 / 하루 40개"], ["goal", "3개월 안에"]]),
  };
  const out = {} as Record<keyof typeof cases, { table: string; reference: string; context: string; prompts: Record<string, string> }>;
  for (const [name, { plan, coach }] of Object.entries(cases) as Array<[keyof typeof cases, (typeof cases)[keyof typeof cases]]>) {
    const owner = financialTableOwner(plan.planType)!;
    const table = intakeFinancialTable(plan, coach, owner) ?? "";
    const reference = planFinancialReference(coach, plan.answers);
    const context = confirmedIntakeContext(plan.answers);
    const prompts: Record<string, string> = {};
    for (const chapter of chaptersForType(plan.planType)) for (const section of chapter.sections) {
      const key = `${chapter.id}/${section.id}`;
      const country = options.countryContext?.(plan, coach, key);
      const input = { chapter, section, answers: {}, planId: plan.id, planTitle: plan.title, planType: plan.planType, business: coach.business, coachContext: coachContext(coach, reference), intakeContext: context || undefined, ...(key === owner ? { financialsMarkdown: table } : { financialsReference: reference }), ...(country ? { countryContext: country } : {}) };
      prompts[key] = sha(`${sectionSystemPrompt(input)}\n----\n${buildUserPrompt(input)}`);
    }
    out[name] = { table, reference, context: sha(context), prompts };
  }
  /*
   * 원 금액을 쓰는 공용 함수(financialsToMarkdown · financialsToReference · coachFinancialReference)도 글자까지 같아야 한다 —
   * 해외 사업이 금액 쓰는 법(money)을 넘길 수 있게 바뀐 함수라, 한국 기본값(원)이 바뀌면 여기서 떨어진다.
   */
  const fixed = calculateFinancials({ unitPrice: 9000, unitVariableCost: 3500, monthlyFixedCost: 2_000_000, startingVolume: 300, monthlyGrowthPct: 5 });
  const direct = {
    markdown: financialsToMarkdown(fixed, { growthLabel: "월 5% 성장", growthPct: 5 }),
    plain: financialsToMarkdown(fixed),
    reference: financialsToReference(fixed),
    coach: coachFinancialReference(cases.lunch.coach),
  };
  return { ...out, direct };
}

if (process.env.WRITE_KR_BASELINE === "1") {
  void (async () => {
    const { writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const outputs = await krPlanOutputs();
    writeFileSync(join(process.cwd(), "scripts/fixtures/overseas-kr-baseline.json"), `${JSON.stringify(outputs, null, 1)}\n`);
    console.log("wrote KR baseline");
  })();
}
