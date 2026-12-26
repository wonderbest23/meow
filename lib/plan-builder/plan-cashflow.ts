import type { CoachState } from "./coach";
import type { ServerPlan } from "./plan-server-store";
import { intakeCashflowMoney, intakeQuestions, intakeScenarioInputs, readIntake } from "./intake-core";
import { cashflowFromFields, cashflowMarkdown, cashflowScenariosEnabled, fixedCostAssumptionMarkdown, fixedCostAssumptionsFromFields, implausibleMoneyFromFields, implausibleMoneyMarkdown, realUnitMargin, vatInPrice, type CashflowScenarios } from "./cashflow-scenarios";
import { financialTableOwner } from "./blueprint";
import { calculateFinancials, financialsToMarkdown } from "./financials";
import { fitsBudget, onlyBudget, sizeThatFits, type MoneyRebuild } from "./plan-money";
import { CAPACITY_PEOPLE } from "./intake-options";

/*
 * 계획서 한 부의 돈 계산을 꺼내는 한 곳 — 장마다 쓰는 길(section-service.ts)과 한 번에 쓰는 길(whole-plan-service.ts)이 같은 값을 쓴다.
 * rebuild: 가격 · 월 고정비 · 준비 예산 가운데 하나를 바꿔 같은 규칙으로 다시 계산한다('바꾸면 달라지는 값' 표, plan-money.ts).
 */
/** 부가세와 비용을 빼면 한 건에 남는 돈이 없는 사업 — 값은 다 있으므로 '모자라 정하지 못했다'고 하지 않는다. 아니면 null */
export function intakeLoss(plan: Pick<ServerPlan, "answers">, coach: CoachState): { unitPrice: number; unitCost: number; vat: number; left: number } | null {
  const intake = readIntake(plan.answers), scenario = intake ? intakeScenarioInputs(coach, intake) : null;
  if (!intake || !scenario || "missing" in scenario || implausibleMoneyFromFields(coach.fields).length) return null;
  const { unitPrice, unitVariableCost: unitCost, shape } = scenario, left = realUnitMargin(unitPrice, unitCost, shape?.vat);
  return unitPrice > 0 && left <= 0 ? { unitPrice, unitCost, vat: shape?.vat === "exempt" ? 0 : vatInPrice(unitPrice), left } : null;
}
/** 사람 값이 나가는 운영 방식 — 혼자 · 동업자나 가족은 아니다 */
const HIRED = CAPACITY_PEOPLE.slice(2);
export const paysPeople = (team: string) => HIRED.some(text => team.startsWith(text)) || /직원|아르바이트|알바/.test(team);
/** 월 고정비가 이 비율로 줄었을 때의 사람 / 할 수 있는 양 — 월 고정비에는 사람 값이 들어 있어, 사람을 빼고 양도 같은 만큼 줄인다. 혼자 하는 짐작은 그대로 */
export function teamAt(team: string, ratio: number): string {
  const hired = ratio < 1 ? HIRED.find(text => team.startsWith(text)) : undefined;
  return hired ? `${CAPACITY_PEOPLE[0]}${team.slice(hired.length).replace(/\d[\d,]*/, count => String(Math.max(1, Math.floor(Number(count.replace(/,/g, "")) * ratio))))}` : team;
}
/**
 * 처음 짐작한 크기(월 고정비 · 사람 / 할 수 있는 양)를 예산에 맞춘 크기 — 답을 고칠 때(fit-guess.ts)와 '예산을 늘리면'을 셀 때 같은 셈을 쓴다.
 * team 이 null 이면 손님이 말한 양이라 그대로 둔다.
 */
export function sizeForBudget(guess: number, team: string | null, by: (team: string | null) => MoneyRebuild): { cost: number; team: string | null; flow: CashflowScenarios | null } {
  const size = sizeThatFits(guess, by(team)), cost = size?.monthlyFixedCost ?? guess, first = { cost: guess, team, flow: by(team)({ monthlyFixedCost: guess }) };
  if (cost >= guess) return first;
  const less = team == null ? null : teamAt(team, cost / guess), flow = by(less)({ monthlyFixedCost: cost });
  return flow && fitsBudget(flow) ? { cost, team: less, flow } : first;
}
/** 돈 장 계산(세 경우의 통장 흐름) — 계산할 수 없으면 null. decorate는 표의 '대표님이 정한 값'과 운영 중인 사업의 판매량 기준 줄을 고친다 */
export function intakeCashflow(plan: Pick<ServerPlan, "planType" | "answers">, coach: CoachState): { flow: CashflowScenarios; decorate: (markdown: string) => string; rebuild: MoneyRebuild; /** 사람 / 할 수 있는 양을 바꿔 셈한다(null 이면 그대로) */ withTeam: (team: string | null) => MoneyRebuild } | null {
  const intake = readIntake(plan.answers);
  const scenario = intake ? intakeScenarioInputs(coach, intake) : null;
  if (!intake || !scenario || "missing" in scenario || implausibleMoneyFromFields(coach.fields).length || !cashflowScenariosEnabled()) return null;
  const money = intakeCashflowMoney(intake, scenario), fields = coach.fields;
  // 표의 '대표님이 정한 값'은 직접 답한 값일 때만 맞다 — AI 초안으로 채운 값이면 그렇게 적는다
  const drafted = (key: string) => coach.fields.find(field => field.key === key)?.basis === "proposal";
  const proposed: NonNullable<CashflowScenarios["proposed"]> = { cost: drafted("cost"), capacity: drafted("capacity"), goal: drafted("goal"), setup: drafted("setupCost") };
  const marked = (one: CashflowScenarios | null) => (one ? { ...one, proposed } : null);
  const flow = marked(cashflowFromFields(fields, money));
  if (!flow) return null;
  const from = (source: typeof fields): MoneyRebuild => patch => marked(cashflowFromFields(
    patch.budgetAdd ? source.map(field => (field.key === "budget" ? { ...field, value: `${(flow.budget ?? 0) + patch.budgetAdd!}원` } : field)) : source,
    { ...money, ...(patch.unitPrice ? { unitPrice: patch.unitPrice } : {}), ...(patch.monthlyFixedCost != null ? { monthlyFixedCost: patch.monthlyFixedCost } : {}) },
  ));
  const withTeam = (team: string | null) => from(team == null ? fields : fields.map(field => (field.key === "capacity" ? { ...field, value: team } : field)));
  const answerOf = (key: string) => { const id = drafted(key) ? intakeQuestions(intake, coach).find(question => question.fieldKey === key)?.id : undefined; return id ? intake.answers[id] : undefined; };
  // 짐작한 사람과 양은 월 고정비를 따라간다 — '월 고정비를 줄이면'도 줄인 사람과 양으로 센다
  const people = answerOf("capacity"), team = drafted("capacity") ? String(people?.fittedFrom ?? fields.find(field => field.key === "capacity")?.value ?? "") || null : null;
  const plain: MoneyRebuild = patch => (patch.monthlyFixedCost != null && team && people?.forCost ? withTeam(teamAt(team, patch.monthlyFixedCost / people.forCost)) : from(fields))(patch);
  // 가격이나 예산을 고쳐 답하면 우리가 짐작한 크기도 다시 맞춘다(fit-guess.ts 와 같은 조건 · 같은 셈) — 지금 크기로만 세어 '예산을 3,400만 원으로' · '가격을 8,000원 올리면'이라 하고, 그대로 답하면 다시 안 됐다
  const cost = answerOf("cost"), first = cost?.fittedFrom ?? cost?.value, resized = typeof first === "number" && intake.mode !== "operating" && !intake.running && (team != null || !paysPeople(fields.find(field => field.key === "capacity")?.value ?? ""));
  const rebuild: MoneyRebuild = patch => (resized && patch.monthlyFixedCost == null && (patch.budgetAdd || patch.asAnswered)
    ? sizeForBudget(first, team, one => more => withTeam(one)({ ...patch, ...more, budgetAdd: (patch.budgetAdd ?? 0) + (more.budgetAdd ?? 0) })).flow : plain(patch));
  // 예산에 맞춰 줄인 값이면 줄이기 전 크기를 함께 둔다. 지금 예산 때문에 정말 안 될 때만 — 글을 쓴 뒤 예산을 올린 계획서가 '예산이 모자라 줄였다'고 했다(독립 대조 2차)
  if (typeof cost?.fittedFrom === "number" && cost.fittedFrom > flow.monthlyFixedCost) {
    // 줄이기 전 크기는 줄이기 전 사람 · 할 수 있는 양으로 셈한다
    const before = withTeam(team), full = before({ monthlyFixedCost: cost.fittedFrom });
    if (full && !fitsBudget(full) && onlyBudget(cost.fittedFrom, before)) proposed.costFrom = cost.fittedFrom;
  }
  return {
    flow,
    rebuild,
    withTeam,
    decorate: markdown => {
      const table = markdown.split("\n").map(row => /^\| 판매가 \|/.test(row) && drafted("price") || /^\| 한 [^|]+당 비용 \|/.test(row) && drafted("unitCost") ? row.replace("대표님이 정한 값", "AI 초안 값(확인 필요)") : row).join("\n");
      // 운영 중인 사업은 '지금 실적'이 어디서 왔는지(실적 매출 ÷ 기간 ÷ 가격)를 표 아래에 그대로 밝힌다
      return flow.operating && scenario.notes.length ? `${table}\n\n판매량 기준: ${scenario.notes.join(" / ")}` : table;
    },
  };
}

/**
 * 진단(intake) 계획의 12개월 손익표. 질문 화면·요약·AI 사업안과 같은 입력(실적 기준 판매량 포함)을 쓰고,
 * 손익표를 두는 섹션에만 붙인다. 가격·변동비·고정비 중 하나라도 없으면 표를 만들지 않고(추정치 금지),
 * 판매량만 없으면 건당 이익·손익분기점까지만 넣는다.
 */
export function intakeFinancialTable(plan: Pick<ServerPlan, "planType" | "answers">, coach: CoachState, key: string): string | undefined {
  if (key !== financialTableOwner(plan.planType)) return undefined;
  const intake = readIntake(plan.answers);
  const scenario = intake ? intakeScenarioInputs(coach, intake) : null;
  if (!scenario) return undefined;
  if ("missing" in scenario) {
    // 월 고정비만 모르면 세 가지 고정비 가정으로 본전 판매량 표(가정 표시) — 신규 사업만
    const assumed = cashflowScenariosEnabled() && intake?.mode !== "operating" ? fixedCostAssumptionsFromFields(coach.fields) : null;
    return assumed ? fixedCostAssumptionMarkdown(assumed) : undefined;
  }
  // 준비 예산·월 비용이 실제 금액으로 보기 어려우면 표·그래프 대신 빈 틀 한 블록만(판정은 cashflow-scenarios.ts)
  const implausible = implausibleMoneyFromFields(coach.fields);
  if (implausible.length) return implausibleMoneyMarkdown(implausible);
  // 돈 장(cashflow-scenarios.ts): 판매량 하나 대신 세 경우의 12개월 통장 흐름 — 운영 중인 사업도 지금 실적에서 시작해 같은 표를 쓴다(2026-11-16:
  // 예전 손익표는 부가세 없이 '1개월차 흑자 전환'과 12개월 합계 1억 5,501만 원을 보였다)
  // 한 건에 실제 남는 돈(부가세를 뺀 뒤)·본전 판매량은 세 경우 표 위에 있다(예전 손익표를 따로 두면 다른 본전이 두 번 나온다)
  const cash = intakeCashflow(plan, coach);
  if (cash) return cash.decorate(cashflowMarkdown(cash.flow));
  // 새로 시작하는 사업에서 처리량(최대치)만 있으면 판매량을 모르는 것과 같다 — 최대치를 매달 판다고 12개월 표를 만들지 않는다
  const capacityOnly = cashflowScenariosEnabled() && intake?.mode !== "operating" && scenario.volumeSource === "capacity";
  if (!scenario.volume || capacityOnly) {
    /*
     * 판매량을 아직 모르면 12개월 표는 만들지 않는다(추정치 금지). 다만 건당 이익과 손익분기점은 가격·변동비·고정비만으로
     * 계산되니 넣는다 — 예전엔 판매량 하나가 없다고 재무 숫자가 통째로 빠져, 계획서에 표·숫자가 거의 없었다.
     */
    const partial = calculateFinancials({ unitPrice: scenario.unitPrice, unitVariableCost: scenario.unitVariableCost, monthlyFixedCost: scenario.monthlyFixedCost, monthlyGrowthPct: 0 });
    if (!partial.unit) return undefined;
    const goal = partial.breakEven ? ` 한 달에 ${partial.breakEven.units.toLocaleString("ko-KR")}건 이상 팔면 고정비를 넘어 이익이 나요. 이 숫자를 첫 판매 목표로 삼아 보세요.` : "";
    return `${financialsToMarkdown(partial)}\n\n판매량을 아직 정하지 않아 12개월 손익표는 넣지 않았어요.${goal}`;
  }
  const result = calculateFinancials({ unitPrice: scenario.unitPrice, unitVariableCost: scenario.unitVariableCost, monthlyFixedCost: scenario.monthlyFixedCost, startingVolume: scenario.volume, monthlyGrowthPct: 0 });
  const table = financialsToMarkdown(result, { growthLabel: null, growthPct: 0 });
  // 판매량의 출처(실적 기준인지, 처리량 최대치인지)를 표 아래에 그대로 밝힌다.
  return scenario.notes.length ? `${table}\n\n판매량 기준: ${scenario.notes.join(" / ")}` : table;
}
