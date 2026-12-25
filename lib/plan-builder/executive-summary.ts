import { coachDocumentRevision, currentNextAction, readCoach, type CoachField } from "./coach";
import { coachFieldDisplay } from "./coach-presentation";
import { coachAmount, checkCoachFeasibility } from "./coach-feasibility";
import { intakeCashflowMoney, intakeScenarioInputs, readIntake } from "./intake-core";
import { buildPlanBusinessContext, type ContextField } from "./context/build";
import { calculateFinancials, collectFinancialInputs, describeFinancialFields } from "./financials";
import { chartsCareful } from "./plan-money";
import { breakEvenPer, cashflowFromFields, cashflowScenariosEnabled, headlineFigures, implausibleMoneyFromFields, perDayCount, type Scenario } from "./cashflow-scenarios";
import { comparePeriods, metricValue, periodDays, periodLabel, previousPeriod, readOperatingState } from "./operating-records";
import { planLead, type PlanLead } from "./plan-lead";
import type { ServerPlan } from "./plan-server-store";

export type SummaryLine = { label: string; value: string; basis: "user" | "proposal" | "calculation" | "missing"; sourceIds: string[] };
export type ExecutiveSummary = {
  version: 1; title: string; planType: string; sourceVersion: string; abbreviated: boolean;
  blocks: Array<{ id: string; title: string; lines: SummaryLine[] }>;
  note: string;
  /** 쉽게 보기(2026-11-13) — 문서 돈 장과 같은 계산 값. 새로 시작하는 사업에서 계산이 될 때만 있다 */
  easy?: EasySummary;
  /** 맨 위 카드 — 결론 · 되는 길 · 오늘 할 일(plan-lead.ts). '한눈에 보기' 장이 그 꼴일 때만 */
  lead?: PlanLead;
};
/*
 * 띠 경우(2026-12-13) — 숫자 띠가 처음 보이는 판매량과 한 달 남는 돈. 돈 장 표의 한 줄(같은 이름 · 같은 판매량 · 같은 남는 돈)이고,
 * 본문 참고 문장의 '계획서 맨 위 숫자 띠' 줄과 같은 값이다(cashflow-scenarios headlineFigures). count: 띠의 막대 단위(하루면 하루 판매, 아니면 한 달 판매)
 */
export type EasyHeadline = { key: Scenario["key"]; label: string; volume: number; count: number; net: number };
/** 판매량은 모두 월 기준. perDay면 화면에서 월 26일로 나눠 '하루'로 보인다(돈 장의 하루 환산과 같은 가정) */
export type EasySummary = { headline: EasyHeadline | null; unit: string; price: number; perDay: boolean; /** 한 달 영업일(돈 장의 하루 환산과 같은 값 — 주당 영업일에서 온다, 없으면 26) */ days: number; /** 하루 본전(올림, cashflow-scenarios breakEvenPer) — perDay 일 때만 쓴다 */ dailyBreakEven: number; enroll: boolean; contribution: number; fixed: number; breakEven: number; cap: number | null; budget: number | null; limit: number | null; shortfall: number };
type Business = { name?: string; description?: string; industry?: string; region?: string; stage?: string };
const won = (value: number) => `${value.toLocaleString("ko-KR")}원`;

/** Explicit excerpts preserve full source records; truncation is disclosed in every format. */
function excerpt(value: string, max: number) {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const candidate = text.slice(0, max - 1);
  const boundary = candidate.lastIndexOf(" ");
  return `${candidate.slice(0, boundary > max / 2 ? boundary : max - 1).replace(/[\d,.+-]+$/, "").trimEnd()}…`;
}

export function buildExecutiveSummary(plan: Pick<ServerPlan, "id" | "title" | "planType" | "updatedAt" | "answers"> & { sections?: Record<string, { markdown?: string } | undefined> }, business: Business = {}): ExecutiveSummary {
  const coach = readCoach(plan.answers);
  const context = buildPlanBusinessContext({ answers: plan.answers, business: coach?.business ?? business });
  const fields = new Map(coach?.fields.map(field => [field.key, field]) ?? []);
  const operations = readOperatingState(plan.answers);
  const period = [...operations.periods].sort((a, b) => b.end.localeCompare(a.end))[0];
  const baseline = period ? previousPeriod(operations.periods, period) : null;
  let abbreviated = false;
  const line = (label: string, value: string | undefined, basis: SummaryLine["basis"], sourceIds: string[], max = 115): SummaryLine => {
    const full = value?.trim() || "미입력";
    const shortened = excerpt(full, max);
    if (shortened !== full.replace(/\s+/g, " ")) abbreviated = true;
    return { label, value: shortened, basis: value?.trim() ? basis : "missing", sourceIds };
  };
  const field = (label: string, key: CoachField["key"], fallback?: ContextField<unknown>, max?: number) => {
    const item = fields.get(key);
    const value = (item?.value != null ? coachFieldDisplay(item.value) : undefined) ?? (fallback?.value != null ? Array.isArray(fallback.value) ? fallback.value.join(", ") : String(fallback.value) : undefined);
    return line(label, value, item?.basis ?? (fallback?.status === "inferred" ? "proposal" : "user"), [item ? `coach.${key}` : `context.${key}`], max);
  };

  const offer = field("상품", "offer", context.solution.mainOffer);
  const customer = field("고객", "customer", context.customer.target);
  const businessRaw = field("사업", "business", context.identity.description, 145);
  // 입력칸에 적은 말('…팔아보려고 해요')을 그대로 두지 않는다 — 사업 방향을 정리한 뒤에는 그때 만든 한 문장 설명을 쓰고(제안으로 표시), 아직이면 말끝만 뗀다
  const pitch = coach?.design?.identity?.pitch;
  const businessLine = pitch ? line("사업", pitch, "proposal", ["coach.design.identity"], 145)
    : { ...businessRaw, value: businessRaw.value.replace(/[.!?~\s]*$/, "").replace(/\s*(?:[을를]\s*)?(?:도\s+같이\s*|같이\s*)?(?:하려고|하려|해\s?보려고|열려고|차리려고|만들려고|시작하려고|하고\s?싶|열고\s?싶|해\s?보고\s?싶|준비\s?중|생각\s?중|할\s?예정|할\s?계획)[가-힣\s]*$/, "").trim() || businessRaw.value };
  const price = field("가격", "price", context.revenue.unitPrice, 50);
  const channel = field("판매", "channel", context.marketing.channels, 70);
  const cost = field("월 고정비", "cost", undefined, 45);
  const unitCost = field("건당 변동비", "unitCost", undefined, 45);
  // 진단(intake) 계획은 질문 화면·AI 사업안과 같은 판매량(실적 ÷ 가격, 처리량 등)을 쓴다.
  const intake = coach ? readIntake(plan.answers) : null;
  const scenario = coach && intake ? intakeScenarioInputs(coach, intake) : null;
  /*
   * 새로 시작하는 사업(진단 계획, 운영 기록 없음)은 처리량(감당할 수 있는 최대치)을 첫 달 판매로 쓰지 않는다.
   * 2026-10-22 캔들 스토어: 요약은 '첫 달 520건 판매 / 영업손익 8,540,000원'인데 본문은 '첫 달 9개, 매달 1,647,000원 모자람'이었다.
   * 문서 돈 장과 같은 계산(cashflow-scenarios)의 첫 달 값을 쓰고, 그 계산이 없으면 판매량을 정하지 않는다.
   */
  const startupIntake = !!intake && intake.mode !== "operating" && !period;
  // 운영 중인 사업(운영 기록 없이 상담 실적만 있을 때)도 문서 돈 장과 같은 계산(지금 실적에서 시작, 부가세 뺀 남는 돈)을 쓴다(2026-11-16)
  const operatingIntake = !!intake && intake.mode === "operating" && !period;
  const flow = (startupIntake || operatingIntake) && coach && intake && scenario && !("missing" in scenario) && cashflowScenariosEnabled() ? cashflowFromFields(coach.fields, intakeCashflowMoney(intake, scenario)) : null;
  const capacityOnly = startupIntake && !!scenario && !("missing" in scenario) && (scenario.volumeSource === "capacity" || !!flow);
  const inputs = scenario && !("missing" in scenario) ? {
    unitPrice: scenario.unitPrice, unitVariableCost: scenario.unitVariableCost, monthlyFixedCost: scenario.monthlyFixedCost,
    startingVolume: capacityOnly ? undefined : scenario.volume, monthlyGrowthPct: 0,
  } : coach ? {
    unitPrice: coachAmount(fields.get("price")?.value), unitVariableCost: coachAmount(fields.get("unitCost")?.value),
    monthlyFixedCost: coachAmount(fields.get("cost")?.value),
    startingVolume: /^[\d,]+$/.test(fields.get("volume")?.value ?? "") ? Number(fields.get("volume")!.value.replace(/,/g, "")) : undefined,
    monthlyGrowthPct: 0,
  } : collectFinancialInputs(plan.answers).inputs;
  // The shared engine permits partial calculations. A summary must never turn missing fixed costs into zero profit costs.
  const legacyCosts = coach ? [] : describeFinancialFields(plan.answers);
  const legacyComplete = coach || legacyCosts.filter(item => item.id === "fixedBase" || item.id === "staffMonthly").every(item => item.value != null);
  const completeCosts = !!legacyComplete && inputs.unitPrice != null && inputs.unitVariableCost != null && inputs.monthlyFixedCost != null;
  // 준비 예산·월 비용이 실제 금액으로 보기 어려우면 문서 돈 장처럼 계산하지 않는다(cashflow-scenarios.ts 판정)
  const implausible = coach ? implausibleMoneyFromFields(coach.fields) : [];
  const financials = completeCosts && !implausible.length ? calculateFinancials(inputs) : null;
  const firstMonth = financials?.monthly[0];
  const careful = flow?.scenarios[0], goalCase = flow?.scenarios.find(item => item.key === "goal");
  const signed = (value: number) => `${value > 0 ? "+" : ""}${won(Math.round(value))}`;
  const flowLines = implausible.length ? [
    line("계산 상태", `${implausible.map(item => `${item.label} ${won(item.value)}`).join(" / ")}: 10만 원보다 적어 실제 금액으로 보기 어려워 손익을 계산하지 않음. 실제 금액으로 다시 입력하면 계산`, "missing", ["financials.inputs"], 150),
  ] : flow && careful ? [
    // 요약에는 조심스러운 경우 한 줄만 보여 '이 사업은 적자'로 읽혔다 — 왜 적자인지(가정)를 같이 적는다
    line(flow.operating ? "월 운영 가정" : "첫 달 가정", `조심스러운 경우${flow.operating?.actualVolume != null ? "(지금 실적이 그대로일 때)" : careful.volumes[0] > 0 ? "(본전의 절반만 팔릴 때)" : ""} ${careful.volumes[0].toLocaleString("ko-KR")}${flow.unit} ${flow.terms.sold} / 매출 ${won(careful.volumes[0] * flow.unitPrice)} / 한 달 ${signed(careful.net[0])}${goalCase && flow.goal ? ` · 목표 경우 ${flow.goal.months}개월차 ${goalCase.volumes[Math.min(flow.goal.months, goalCase.volumes.length) - 1].toLocaleString("ko-KR")}${flow.unit}` : ""}`, "calculation", ["cashflow.careful.1"], 115),
    line("산출 조건", `판매가 ${won(flow.unitPrice)} / 부가세 ${flow.shape.vat === "exempt" ? "0원(면세로 봄, 관할 세무서 확인)" : `${won(flow.vat)}(일반과세자 가정)`} / 건당 변동비 ${won(flow.unitPrice - flow.vat - flow.contribution)} / 한 건에 실제 남는 돈 ${won(flow.contribution)} / 월 고정비 ${won(flow.monthlyFixedCost)}`, "calculation", ["financials.inputs"], 130),
    // 준비 기간(계획서 품질 Q9) — 문서 돈 장·12주 표와 같은 개업 주차에서 센 값
    ...(flow.budget != null && flow.prepCost > 0 ? [line("준비 기간", `${flow.prep.openWeek != null ? `${flow.prep.openWeek}주차 개업 가정, ` : ""}문 열기 전 고정비 ${flow.prep.months}개월분 ${won(flow.prepCost)}(가정)`, "calculation", ["cashflow.prep"], 90)] : []),
  ] : null;
  const financialLines = flowLines ?? (firstMonth ? [
    line(coach?.stage === "operating" || period ? "월 운영 가정" : "첫 달 가정", `${firstMonth.volume.toLocaleString("ko-KR")}건 판매 / 매출 ${won(firstMonth.revenue)} / 영업손익 ${won(firstMonth.operatingProfit)}`, "calculation", ["financials.monthly.1"], 110),
    line("산출 조건", `판매가 ${won(inputs.unitPrice!)} / 건당 변동비 ${won(inputs.unitVariableCost!)} / 월 고정비 ${won(inputs.monthlyFixedCost!)}`, "calculation", ["financials.inputs"], 110),
  ] : [
    line("계산 상태", completeCosts ? capacityOnly ? "판매량 미정: 감당할 수 있는 최대치는 판매 예상이 아니라 첫 달 매출과 손익을 계산하지 않음" : "월 예상 판매량이 없어 월 매출과 손익을 계산하지 않음" : "가격·건당 변동비·인건비를 포함한 월 고정비가 모두 있어야 손익 계산 가능", "missing", ["financials.inputs"]),
    ...(coach ? [line("입력 비용", `${cost.label} ${cost.value} / ${unitCost.label} ${unitCost.value}`, cost.basis === "proposal" || unitCost.basis === "proposal" ? "proposal" : "user", ["coach.cost", "coach.unitCost"])] : []),
  ]);
  // 새로 시작하는 사업은 문서 돈 장과 같은 본전(부가세를 뺀 '실제 남는 돈' 기준)을 쓴다
  if (flow && !implausible.length) financialLines.push(line("손익분기", `월 ${flow.breakEven.toLocaleString("ko-KR")}${flow.unit} / 매출 ${won(flow.breakEven * flow.unitPrice)}(${flow.shape.vat === "exempt" ? `면세로 볼 때${flow.taxableBreakEven != null ? `, 과세면 월 ${flow.taxableBreakEven.toLocaleString("ko-KR")}${flow.unit}` : ""}` : "부가세를 뺀 뒤"}, 이익 0원)`, "calculation", ["cashflow.breakEven"], 90));
  else if (financials?.breakEven) financialLines.push(line("손익분기", `월 ${financials.breakEven.units.toLocaleString("ko-KR")}건 / 매출 ${won(financials.breakEven.revenue)}`, "calculation", ["financials.breakEven"], 80));
  const evidenceLines: SummaryLine[] = [];
  if (period) {
    evidenceLines.push(line("기록 기간", `${periodLabel(period)}${baseline ? ` / 이전 ${periodLabel(baseline)}` : " / 이전 기록 없음"}`, "user", [`operations.${period.id}`], 105));
    const rows = comparePeriods(period, baseline);
    for (const pair of [rows.slice(0, 2), rows.slice(2)]) evidenceLines.push(line("입력 실적", pair.map(row => `${row.label} ${metricValue(row.current, row.unit)}${row.delta === null ? "" : ` (이전 대비 ${row.delta > 0 ? "+" : ""}${metricValue(row.delta, row.unit)})`}`).join(" / "), "user", pair.map(row => `operations.${period.id}.${row.key}`), 150));
  } else {
    const sales = fields.get("sales");
    evidenceLines.push(sales?.basis === "user" ? line("매출 진술", coachFieldDisplay(sales.value), "user", ["coach.sales"], 120) : line("실적", coach?.stage === "operating" ? undefined : "아직 시작 전이라 실적이 없어요", "missing", []));
    const experience = field("관련 경험", "experience", context.team.ownerExperience, 120);
    if (experience.basis === "user") evidenceLines.push(experience);
  }
  const next = coach ? currentNextAction(coach) : undefined;
  const actionNeedsReview = !!(coach?.directAction && next === coach.directAction && coach.directAction.needsReview);
  const action = period?.nextAction || (!actionNeedsReview ? next?.action : undefined);
  const criterion = period?.successCriterion || (!actionNeedsReview ? next?.doneWhen : undefined);
  const actionLines = [
    line("다음 행동", action, period?.nextAction || coach?.directAction && next === coach.directAction ? "user" : "proposal", [period?.nextAction ? `operations.${period.id}.nextAction` : "coach.nextAction"], 150),
    line("확인 기준", criterion, period?.successCriterion || coach?.directAction && next === coach.directAction ? "user" : "proposal", [period?.successCriterion ? `operations.${period.id}.successCriterion` : "coach.nextAction.doneWhen"], 200),
  ];
  const goal = field("목표", "goal", context.goals.main, 100);
  if (goal.basis !== "missing") actionLines.push(goal);
  const unresolved = [customer, offer, price].filter(item => item.basis === "missing").map(item => item.label);
  const attention = coach ? checkCoachFeasibility(coach.fields, { operating: coach.stage === "operating" }).filter(check => check.status === "attention").map(check => check.detail) : context.conflicts.map(conflict => conflict.detail);
  /* 숫자 근거 고지는 한 문장으로(r37 글 점검 — 지우지 않는다). 비교 기간 길이가 다를 때만 그 경고를 덧붙인다 */
  const note = [
    "숫자는 계획 값이에요(실적 아님).",
    baseline && period && periodDays(baseline) !== periodDays(period) ? "비교 기간 길이가 달라 합계 차이만으로 나아졌다고 보기 어려워요." : "",
  ].filter(Boolean).join(" ");
  const lead = planLead(plan.sections?.["overview/summary"]?.markdown, plan.sections?.["summary/executive"]?.markdown);
  const blocks = [
      { id: "business", title: "사업과 고객", lines: [businessLine, customer] },
      { id: "offer", title: "제공안과 판매", lines: [offer, line("거래 조건", `${price.value} / ${channel.value}`, price.basis === "proposal" || channel.basis === "proposal" ? "proposal" : "user", [...price.sourceIds, ...channel.sourceIds], 120)] },
      { id: "finance", title: "수익 구조와 계획 계산", lines: financialLines },
      { id: "evidence", title: period ? "기간별 실제 기록" : "현재 확인할 근거", lines: evidenceLines },
      { id: "action", title: "다음 행동과 확인 기준", lines: actionLines },
      { id: "conditions", title: "결정할 조건", lines: [line("확인 사항", [...attention, ...(unresolved.length ? [`미입력: ${unresolved.join(", ")}`] : [])].join(" ") || "답한 내용끼리 어긋나는 곳은 없어요. 이 요약이 사업이 잘된다는 보증은 아니에요.", attention.length ? "calculation" : "missing", ["feasibility", "context.conflicts"], 150)] },
  ];
  return {
    version: 1, title: plan.title, planType: plan.planType, sourceVersion: `${plan.id}:${plan.updatedAt}:coach-${coach ? coachDocumentRevision(coach) : "legacy"}:operations-${operations.revision}`,
    abbreviated, note, blocks,
    ...(lead ? { lead } : {}),
    ...(flow && !implausible.length && flow.contribution > 0 && flow.breakEven > 0 ? { easy: {
      headline: easyHeadline(flow, chartsCareful(plan.sections)), unit: flow.unit, price: flow.unitPrice, perDay: flow.daily && flow.breakEven / flow.days >= 1, days: flow.days, dailyBreakEven: breakEvenPer(flow.breakEven, flow.days), enroll: flow.shape.cycle === "enroll", contribution: flow.contribution, fixed: flow.monthlyFixedCost,
      breakEven: flow.breakEven, cap: flow.capacity?.volume ?? null, budget: flow.operating ? null : flow.budget, limit: flow.setupLimit, shortfall: flow.operating ? 0 : flow.reviewShortfall,
    } } : {}),
  };
}

/** 숫자 띠의 첫 자리 — 돈 장 표의 띠 경우 그대로. 띠가 하루로 보이면 돈 장의 '(하루 약 ○개)'와 같은 값 */
function easyHeadline(flow: NonNullable<ReturnType<typeof cashflowFromFields>>, careful: boolean): EasyHeadline | null {
  const head = headlineFigures(flow, careful ? "careful" : undefined);
  if (!head) return null;
  const perDay = flow.daily && flow.breakEven / flow.days >= 1;
  return { key: head.key, label: head.label, volume: head.volume, count: perDay ? perDayCount(head.volume, flow.days) : head.volume, net: head.net };
}

export const summaryBasisLabel = (basis: SummaryLine["basis"]) => ({ user: "입력", proposal: "제안", calculation: "계산", missing: "확인 필요" })[basis];
export const hasExecutiveSummaryContent = (summary: ExecutiveSummary) => summary.blocks[0]?.lines.some(line => line.basis !== "missing") ?? false;
