import { breakEvenPer, headlineScenario, perDayCount, regularsMain, REVIEW_MONTHS, WEEKS_PER_MONTH, type CashflowScenarios, type Scenario } from "./cashflow-scenarios";
import { CHART_FENCE_LANG } from "./chart";

/*
 * 계획서의 돈 표 — 문서 전체를 한 번에 쓰는 새 길(whole-plan.ts)이 붙이는 계산. 숫자는 모두 여기(코드)서 나오고 AI 는 계산하지 않는다.
 *
 * 왜 새로 만들었나(2026-12-25 눈가림 비교 — 채점자 둘 다 무료 챗봇 글이 낫다고 했다):
 *   · '얼마를 남기려면 몇 잔'이 없었다 → 목표 표(profitTargets)
 *   · 가진 돈 4,000만 원을 어디에 얼마씩 쓰는지 없었다 → 돈 나누기 표(budgetSplit)
 *   · '이렇게 바꾸면 가능하다'가 말뿐이었다 → 바꾸면 달라지는 값 표(whatIf): 고정비 · 가격 · 준비 예산 · 판단 기간을 하나씩 바꿔 다시 계산한다
 *   · 응답 306명 같은 혼자 못 할 확인 기준 → 자리 앞을 지나는 사람 수 표(trafficNeeded)
 *   · 원 단위 숫자가 빽빽해 읽기 어려웠다 → 만 원 단위로 보인다
 * 계산 규칙(부가세 · 본전 · 중단선 · 6개월 판단)은 cashflow-scenarios.ts 그대로다. 규칙 시험: scripts/rule-plan-worth.test.ts
 */
export type MoneyPatch = { unitPrice?: number; monthlyFixedCost?: number; budgetAdd?: number };
export type MoneyRebuild = (patch: MoneyPatch) => CashflowScenarios | null;

const MAN = 10_000;
const num = (value: number) => Math.round(value).toLocaleString("ko-KR");
export const won = (value: number) => `${num(value)}원`;
/** 만 원 단위 — 표에서 읽기 쉽게. 1만 원보다 작거나 딱 떨어지지 않아도 되는 자리에는 원 단위를 쓴다 */
export function man(value: number, round: (n: number) => number = Math.round): string {
  if (Math.abs(value) < MAN) return won(value);
  const all = round(value / MAN), eok = Math.trunc(Math.abs(all) / 10_000), rest = Math.abs(all) % 10_000;
  // 1억이 넘으면 '25,100만 원'이 아니라 '2억 5,100만 원'
  if (eok) return `${all < 0 ? "-" : ""}${num(eok)}억${rest ? ` ${num(rest)}만` : ""} 원`;
  return `${num(all)}만 원`;
}
/** 통장 잔고 칸 — 만 원으로 반올림해 0이면 '0원'(반올림 찌꺼기 '12원'을 보이지 않는다) */
const balance = (value: number) => (Math.abs(value) < MAN / 2 ? "0원" : man(value));
const amount = (value: number, unit: string) => `${num(value)}${unit}`;

type Period = { label: "하루" | "일주일"; days: number };
/** 이 사업을 세는 짧은 기간 — 본전이 하루 1개 이상이면 하루, 일주일 1개 이상이면 일주일, 그보다 드물면 없음(한 달로만). 문서 전체가 같은 기간을 쓴다 */
export function countPeriod(flow: Pick<CashflowScenarios, "daily" | "days" | "breakEven" | "shape">): Period | null {
  if (flow.shape.cycle === "enroll") return null;
  if (flow.daily && flow.breakEven / flow.days >= 1) return { label: "하루", days: flow.days };
  return flow.breakEven / WEEKS_PER_MONTH >= 1 ? { label: "일주일", days: WEEKS_PER_MONTH } : null;
}
const perPeriod = (period: Period, monthly: number, up: boolean) => (up ? breakEvenPer(monthly, period.days) : perDayCount(monthly, period.days));
/** 판매량을 읽는 말 — '하루 51잔'. 짧은 기간 수가 10보다 작으면 바뀐 폭이 안 보이므로 한 달 수를 앞에: '한 달 49건(하루 2건)' */
export function volumeText(flow: CashflowScenarios, monthly: number, up = true): string {
  const period = countPeriod(flow);
  if (monthly <= 0) return `한 ${flow.unit}도 없음`;
  const month = `한 달 ${amount(monthly, flow.unit)}`;
  if (!period) return month;
  const value = perPeriod(period, monthly, up);
  if (value < 1) return month;
  // 가정한 판매량(내림)에는 하루 수를 붙이지 않는다 — 위 표의 '5건 (한 달 109건)' 아래에 '한 달 109건(하루 4건)'이 나왔다
  if (value < 10 && !up) return month;
  return value < 10 ? `${month}(${period.label} ${amount(value, flow.unit)})` : `${period.label} ${amount(value, flow.unit)}`;
}

export const PROFIT_TARGETS = [0, 1_000_000, 2_000_000, 3_000_000] as const;
export type ProfitTarget = { profit: number; volume: number; /** 처리량 대비 %(처리량을 모르면 null) */ load: number | null; possible: boolean };
/** 한 달에 이만큼 남기려면 몇 개 — (월 고정비 + 남길 돈) ÷ 한 개에 남는 돈 */
export function profitTargets(flow: CashflowScenarios): ProfitTarget[] {
  if (!(flow.contribution > 0)) return [];
  return PROFIT_TARGETS.map(profit => {
    const volume = profit ? Math.ceil((flow.monthlyFixedCost + profit) / flow.contribution - 1e-9) : flow.breakEven;
    const load = flow.capacity && flow.capacity.volume > 0 ? Math.round(volume / flow.capacity.volume * 100) : null;
    return { profit, volume, load, possible: load == null || load <= 100 };
  });
}

/** 정기로 파는 값(한 달에 한 번 내고 주 2회 받는 일) — 한 번 값으로 나눠야 싼지 보인다(2026-12-25 심사: 한 달 59,000원은 한 번에 7,375원이다). 넉 주로 센다 */
export function perVisit(flow: CashflowScenarios, ...texts: string[]): string {
  const times = flow.shape.cycle === "enroll" ? Number(texts.join("\n").match(/(?<!\d\s*)(?:주|일주일에)\s*(\d)\s*(?:회|번)/)?.[1] ?? 0) * 4 : 0;
  return times ? `한 번에: 한 달 값을 넉 주 ${times}번으로 나누면 한 번에 ${won(Math.round(flow.unitPrice / times))}을 받고 ${won(Math.round(unitCostOf(flow) / times))}을 씀. 이 값으로 한 번의 일이 되는지 가격 장에서 말함` : "";
}

export function targetTable(flow: CashflowScenarios): string {
  const rows = profitTargets(flow), period = countPeriod(flow);
  if (!rows.length) return "";
  const loads = rows.some(row => row.load != null);
  // 휴대폰에서 표로 남으려면 세 칸까지다(네 칸부터 한 줄이 카드 한 장) — 한 달 판매는 하루 칸 안에 함께 적는다
  const head = ["한 달에 남길 돈", `${period ? period.label : "한 달"} ${flow.terms.sold}`, ...(loads ? ["할 수 있는 양에서"] : [])];
  return [
    `## 얼마를 남기려면 몇 ${flow.unit}${hasFinal(flow.unit) ? "이" : "가"} 필요한가`,
    "",
    `| ${head.join(" | ")} |`,
    `| --- | ${head.slice(1).map(() => "---:").join(" | ")} |`,
    ...rows.map(row => `| ${[row.profit ? man(row.profit) : "0원(본전)", period ? `${amount(perPeriod(period, row.volume, true), flow.unit)} (한 달 ${amount(row.volume, flow.unit)})` : amount(row.volume, flow.unit), ...(loads ? [row.possible ? `${row.load}%` : `${row.load}%(지금은 안 됨)`] : [])].join(" | ")} |`),
    // 할 수 있는 양을 모르면 표만 보고 다 되는 수로 읽힌다
    ...(loads || flow.operating ? [] : ["", `할 수 있는 양을 아직 몰라 견주지 않았습니다. 혼자 이만큼 감당할 수 있는지 첫 달에 시간을 재어 봅니다.`]),
  ].join("\n");
}

const hasFinal = (word: string) => { const code = word.charCodeAt(word.length - 1) - 0xac00; return code >= 0 && code < 11172 && code % 28 > 0; };
/** 그래프 — '월 흑자 전환'은 통장 잔고가 아니라 그달에 번 돈(net)이 0을 넘는 달이다 */
const chart = (title: string, values: number[], net: number[]) => {
  const month = net.findIndex(value => value > 0);
  return `\`\`\`${CHART_FENCE_LANG}\n${JSON.stringify({ kind: "cumulative", title, points: values.map((value, i) => ({ label: `${i + 1}개월차`, value })), breakEvenMonth: month >= 0 ? month + 1 : null, paybackMonth: null })}\n\`\`\``;
};

/** 비용이 조금 더 들 때(포장 · 수수료처럼 아직 안 넣은 돈) 본전이 얼마나 밀리는지 — 남는 돈의 약 10%를 보기 좋은 수로 */
export function costSensitivity(flow: CashflowScenarios): { extra: number; volume: number } | null {
  const raw = flow.contribution * 0.1;
  if (!(raw >= 10)) return null;
  const step = 10 ** Math.floor(Math.log10(raw));
  const extra = Math.max(step, Math.round(raw / step) * step);
  if (extra >= flow.contribution) return null;
  const volume = Math.ceil(flow.monthlyFixedCost / (flow.contribution - extra) - 1e-9);
  return volume > flow.breakEven ? { extra, volume } : null;
}

const unitCostOf = (flow: CashflowScenarios) => flow.unitPrice - flow.vat - flow.contribution;
/** 아직 안 넣은 돈의 이름 — 상품을 파는 사업만 포장 · 폐기가 있다 */
const missingCosts = (flow: CashflowScenarios) => (flow.goods ? "포장·용기값, 팔지 못해 버리는 몫, 카드 수수료" : `카드·결제 수수료처럼 한 ${flow.unit}마다 더 드는 돈`);
const josa = (word: string, withFinal: string, without: string) => { const last = word.replace(/\)$/, "").at(-1) ?? ""; const code = last.charCodeAt(0) - 0xac00; return code >= 0 && code < 11172 && code % 28 > 0 && !(withFinal === "으로" && code % 28 === 8) ? withFinal : without; };

/*
 * 조심스러운 경우를 몇 개월 지켜볼지 — 보통 6개월. 6개월을 버틸 돈을 떼면 처음에 쓸 돈이 남지 않지만 3개월이면 남는 작은 사업(과외 200만 원)은 3개월로 줄여 본다.
 * 예전엔 '처음에 쓸 돈 -20만 원'이 나와, 돈이 거의 안 드는 사업에도 '어렵다'고 했다.
 */
const SHORT_REVIEW_MONTHS = REVIEW_MONTHS / 2;
const carefulOf = (flow: CashflowScenarios) => flow.scenarios.find(s => s.key === "careful") ?? flow.scenarios[0];
/** 판매량은 그대로 두고 남는 돈 · 고정비만 바꿨을 때 months 개월 뒤 모자라는 돈 */
const shortfall = (flow: CashflowScenarios, months: number, next: Pick<CashflowScenarios, "contribution" | "monthlyFixedCost"> = flow) =>
  Math.max(0, -carefulOf(flow).volumes.slice(0, months).reduce((sum, volume) => sum + volume * next.contribution - next.monthlyFixedCost, 0));
export type MoneyRoom = { months: number; shortfall: number; /** 처음에(자리 · 시설 · 장비) 쓸 수 있는 돈 */ limit: number; /** 대표가 정한 처음 드는 비용(모르면 null) */ setup: number | null };
export function moneyRoom(flow: CashflowScenarios, next: CashflowScenarios = flow, forced?: number): MoneyRoom | null {
  if (next.operating || next.budget == null || next.stopReserve == null) return null;
  const at = (months: number) => { const short = shortfall(flow, months, next); return { months, shortfall: short, limit: next.budget! - next.stopReserve! - next.prepCost - short, setup: flow.setupCost }; };
  if (forced) return at(forced);
  const full = at(REVIEW_MONTHS), brief = at(SHORT_REVIEW_MONTHS), need = flow.setupCost ?? 1;
  return full.limit >= need || brief.limit < need ? full : brief;
}

/** 저장된 계획서의 그래프가 조심스러운 경우인가 — 맨 위 숫자 띠(executive-summary)가 그래프 · 결론과 같은 경우에서 시작하게 */
export const chartsCareful = (sections: Record<string, { markdown?: string } | undefined> | undefined) => Object.values(sections ?? {}).some(section => /"title":\s*"조심스러운 경우 통장/.test(section?.markdown ?? ""));
/** 한 번에 쓰는 길이 계산을 붙인 장이 있는가 — 그 길만 쓰는 표 제목으로 안다 */
export const wroteWhole = (sections: Record<string, { markdown?: string } | undefined> | undefined) => Object.values(sections ?? {}).some(section => /^#{2,3} (?:얼마를 남기려면|하나를 바꾸면 얼마나 달라지나|가진 돈 나누기)/m.test(section?.markdown ?? ""));
/** 돈 장 끝에 붙는 계산(새로 시작하는 사업). 결론이 '어렵습니다'면 그래프는 조심스러운 경우 — 잘 되는 경우만 그리면 결론과 반대로 읽힌다 */
export function moneyBlock(flow: CashflowScenarios, verdict: PlanVerdict["kind"] = "go"): string {
  // 본전쯤 팔 때 한 해 매출이 4,800만 원보다 적으면 간이과세자는 부가세를 내지 않는다(부가가치세법 제69조). 만들어 파는 일은 간이과세가 안 될 수 있어 말하지 않는다
  const free = flow.vat > 0 && !flow.shape.makesGoods ? Math.ceil(flow.monthlyFixedCost / (flow.contribution + flow.vat) - 1e-9) : 0, simple = free > 0 && free * flow.unitPrice * 12 < 48_000_000 ? free : 0;
  const { unit } = flow, more = costSensitivity(flow), shown = verdict === "change" ? carefulOf(flow) : headlineScenario(flow);
  const careful = carefulOf(flow), good = flow.scenarios.find(s => s.key === "good");
  // 견줄 두 경우만 — 세 경우를 다 놓으면 휴대폰에서 12개월 표가 카드 12장이 된다
  const columns = [careful, good ?? flow.scenarios.find(s => s.key === "goal")].filter((s): s is Scenario => !!s);
  const other = flow.operating ? undefined : columns.find(s => s.key === "good" || s.key === "goal");
  const room = moneyRoom(flow), spend = room ? room.setup ?? Math.max(0, room.limit) : null;
  // 문 열기 전 고정비도 못 내는 예산이면 잔고가 마이너스에서 시작한다 — 그때는 들어오고 나간 돈만 더해 보인다
  const start = room && spend != null ? flow.budget! - spend - flow.prepCost : null, opening = start != null && start >= 0 ? start : null;
  const what = opening != null ? "통장 잔고" : "통장 누적";
  return [
    `## 한 ${unit}에 실제 남는 돈`,
    "",
    `| 항목 | 한 ${unit}당 |`,
    "| --- | ---: |",
    `| 판매가 | ${won(flow.unitPrice)} |`,
    ...(flow.vat > 0 ? [`| 부가세(일반과세자로 볼 때) | -${won(flow.vat)} |`] : []),
    `| 한 ${unit}당 비용 | -${won(unitCostOf(flow))} |`,
    `| **실제 남는 돈** | **${won(flow.contribution)}** |`,
    "",
    ...(more ? [`${missingCosts(flow)}${josa(missingCosts(flow), "은", "는")} 아직 넣지 않았습니다. 한 ${unit}에 ${won(more.extra)}이 더 들면 본전은 ${volumeText(flow, more.volume)}${josa(volumeText(flow, more.volume), "으로", "로")} 늘어납니다.`] : []),
    flow.shape.vat === "exempt" ? "부가세는 면세로 보고 빼지 않았습니다. 면세가 맞는지 세무서에서 확인합니다." : simple ? `간이과세자로 시작하고 한 해 매출이 4,800만 원보다 적으면 부가세를 내지 않습니다. 그때 본전은 ${volumeText(flow, simple)}입니다. 어느 쪽인지는 사업자등록 때 세무서에서 확인합니다.` : "간이과세자로 시작하면 부가세가 이보다 적습니다. 어느 쪽인지는 사업자등록 때 세무서에서 확인합니다.",
    "",
    targetTable(flow),
    "",
    `본전(이익 0원)을 넘기면 한 ${unit}마다 ${won(flow.contribution)}이 대표님 몫으로 남습니다(소득세 빼기 전).`,
    "",
    `## 12개월 ${what}`,
    "",
    // 판매량이 멈추는 달은 표에서 읽는다 — '6개월 동안'으로 굳혀 두면 1년 목표인 사업의 표와 어긋난다
    ...(other ? [`조심스러운 경우는 ${careful.volumes.at(-1)! > 0 ? `첫 달부터 본전의 절반인 ${volumeText(flow, careful.volumes.at(-1)!, false)}` : `한 ${unit}${flow.goods ? "도 팔지 못할 때" : "도 없을 때"}`}, ${other.label}는 ${other.volumes.indexOf(other.volumes.at(-1)!) + 1}개월 동안 ${other.key === "goal" ? `대표님 목표인 ${goalText(flow, other.volumes.at(-1)!)}` : volumeText(flow, other.volumes.at(-1)!, false)}까지 느는 모습입니다. 둘 다 가정입니다.`, ""] : []),
    `| ${what} | ${columns.map(s => s.label).join(" | ")} |`,
    `| --- | ${columns.map(() => "---:").join(" | ")} |`,
    // 열두 달은 바로 아래 그래프에 있다 — 표는 견줄 달만(휴대폰에서 길어진다)
    ...[0, 1, 2, 5, 8, 11].map(i => `| ${i + 1}개월차 | ${columns.map(s => balance((opening ?? 0) + s.cumulative[i])).join(" | ")} |`),
    "",
    opening != null
      ? room!.setup == null && room!.limit <= 0 ? `${placeLabel(flow).replace("쓸 돈", "")}돈을 쓰지 않았다고 보고, ${flow.words.before} 고정비만 뺀 ${man(opening)}에서 시작합니다. ${opening < flow.stopReserve! ? `처음부터 비상금 ${man(flow.stopReserve!)}보다 적습니다. ` : ""}대표님이 따로 가져가는 돈은 빼지 않은 값입니다.`
        : `${room!.setup != null ? "처음 드는 비용" : `${placeLabel(flow)}을 한도(${man(spend!, Math.floor)})까지 썼다고 보고, 그 돈`}과 ${flow.words.before} 고정비를 뺀 ${man(opening)}에서 시작합니다. 통장이 ${man(flow.stopReserve!)}(중단선)에 닿으면 계속할지 다시 정합니다. 대표님이 따로 가져가는 돈은 빼지 않은 값이라, 가져가는 만큼 더 빨리 줄어듭니다.`
      : start != null ? "준비 예산이 문 열기 전 고정비보다 적어 통장 잔고 대신 장사로 들어오고 나간 돈만 더했습니다. 대표님이 따로 가져가는 돈은 빼지 않은 값입니다."
        : "대표님이 따로 가져가는 돈은 빼지 않은 값입니다. 장사로 들어오고 나간 돈만 더했습니다. 준비 예산을 정하면 처음에 얼마까지 써도 되는지 셀 수 있습니다.",
    ...(shown ? ["", chart(`${shown.label} ${what}`, shown.cumulative.map(value => (opening ?? 0) + value), shown.net)] : []),
  ].join("\n");
}

const onSite = (flow: CashflowScenarios) => flow.shape.premises && !flow.online;
const placeLabel = (flow: CashflowScenarios) => (onSite(flow) ? "자리와 시설에 쓸 돈" : "장비와 첫 준비에 쓸 돈");
export type SplitRow = { label: string; amount: number; why: string; strong?: boolean };
/** 준비 예산을 어디에 떼어 두는지 — 줄을 모두 더하면 준비 예산이다(규칙 시험). 예산을 모르거나 운영 중이면 빈 배열 */
export function budgetSplit(flow: CashflowScenarios): SplitRow[] {
  const room = moneyRoom(flow);
  if (!room) return [];
  const { words } = flow, premises = onSite(flow);
  return [
    { label: "비상금(중단선)", amount: flow.stopReserve!, why: "월 고정비 3개월분입니다. 통장이 여기에 닿으면 계속할지 다시 정합니다" },
    ...(flow.prepCost > 0 ? [{ label: `${words.before} 고정비`, amount: flow.prepCost, why: `${premises ? `계약부터 ${words.at}까지` : "준비 기간"} ${flow.prep.months}개월로 봅니다(가정)` }] : []),
    ...(room.shortfall > 0 ? [{ label: `${words.after} 모자랄 돈`, amount: room.shortfall, why: `조심스러운 경우 ${room.months}개월 동안 빠지는 돈입니다(가정)` }] : []),
    ...(room.setup != null
      ? [{ label: "처음 드는 비용", amount: room.setup, why: "대표님이 정한 값입니다" }, { label: room.limit >= room.setup ? "남는 돈" : "모자라는 돈", amount: room.limit - room.setup, strong: true, why: room.limit >= room.setup ? "예상 밖의 지출에 씁니다" : "이만큼 줄이거나 더 마련해야 합니다" }]
      : [{ label: room.limit < 0 ? "모자라는 돈" : placeLabel(flow), amount: room.limit, strong: true, why: room.limit < 0 ? "떼어 둘 돈이 준비 예산보다 많습니다. 이만큼 더 마련하거나 매달 나가는 돈을 줄여야 합니다" : room.limit === 0 ? "떼어 두면 처음에 쓸 돈이 남지 않습니다" : premises ? "보증금, 권리금, 인테리어 공사, 장비, 간판을 모두 합친 한도입니다" : "장비, 재료, 첫 홍보비를 모두 합친 한도입니다" }]),
  ];
}

/** 10%쯤을 말하기 좋은 수로 — 가격은 500원 단위를 먼저 */
const niceStep = (value: number) => { const raw = value * 0.1; if (!(raw > 0)) return 0; const unit = raw >= 100_000 ? 100_000 : raw >= 10_000 ? 10_000 : 1_000; return Math.max(unit, Math.round(raw / unit) * unit); };
const priceStep = (price: number) => { const raw = price * 0.1; const unit = raw >= 10_000 ? 10_000 : raw >= 1_000 ? 1_000 : raw >= 250 ? 500 : 100; return Math.max(unit, Math.round(raw / unit) * unit); };
export type WhatIfRow = { label: string; breakEven: number; /** 처음에 쓸 수 있는 돈 */ limit: number | null };
/** 하나씩 바꿔 다시 계산한 값 — 팔리는 양(조심스러운 경우)은 그대로 두고 하나만 바꾼다. '이렇게 바꾸면 가능하다'를 숫자로 */
export function whatIf(flow: CashflowScenarios, rebuild: MoneyRebuild): WhatIfRow[] {
  const room = moneyRoom(flow);
  if (!room) return [];
  const row = (label: string, next: CashflowScenarios | null): WhatIfRow[] => { const at = next ? moneyRoom(flow, next, room.months) : null; return next && at ? [{ label, breakEven: next.breakEven, limit: at.limit }] : []; };
  const cut = niceStep(flow.monthlyFixedCost), add = niceStep(flow.budget!), up = priceStep(flow.unitPrice);
  return [
    ...row("지금 그대로", flow),
    ...(cut ? row(`월 고정비를 ${man(cut)} 줄이면`, rebuild({ monthlyFixedCost: flow.monthlyFixedCost - cut })) : []),
    ...row(`가격을 ${won(up)} 올리면`, rebuild({ unitPrice: flow.unitPrice + up })),
    ...(add ? row(`준비 예산을 ${man(add)} 늘리면`, rebuild({ budgetAdd: add })) : []),
  ];
}
/** 가격을 바꾸면 본전이 어디로 가는지 — 한 칸 내림 · 한 칸 올림 · 두 칸 올림 */
export function priceOptions(flow: CashflowScenarios, rebuild: MoneyRebuild): Array<{ price: number; breakEven: number }> {
  const step = priceStep(flow.unitPrice);
  return [-1, 1, 2].flatMap(times => { const price = flow.unitPrice + step * times, next = price > 0 ? rebuild({ unitPrice: price }) : null; return next && next.contribution > 0 ? [{ price, breakEven: next.breakEven }] : []; });
}

/** 대표가 말한 목표를 부르는 말 — 우리가 바꿔 센 판매량이면 대표의 말을 앞에: '재방문 고객 100명(한 달 109건)' */
function goalText(flow: CashflowScenarios, volume: number): string {
  const [said, converted] = (flow.goal?.label ?? "").split(" — "), count = volumeText(flow, volume, false);
  return said && converted ? `${said}(${count})` : count;
}
export const GOAL_PROFIT = 2_000_000;
export type AtGoal = { volume: number; rows: Array<{ label: string; profit: number }>; /** 이 판매량으로 GOAL_PROFIT 이 남는 가격(지금 가격의 두 배가 넘으면 null) */ price: number | null; enough: boolean };
/**
 * 목표를 다 채웠을 때 한 달에 남는 돈 — 지금 조건 · 고정비를 줄였을 때 · 가격을 올렸을 때.
 * 2026-12-26 심사: '가격을 65,000원으로 올리면 목표로 본전을 넘는다'고 권했는데 그래도 한 달 15만 원이었고, 그 말이 문서에 없었다.
 */
export function atGoal(flow: CashflowScenarios, rebuild: MoneyRebuild): AtGoal | null {
  const volume = flow.operating || !flow.goal || flow.goal.months < REVIEW_MONTHS ? 0 : flow.scenarios.find(item => item.key === "goal")?.volumes.at(-1) ?? 0;
  if (!(volume > 0)) return null;
  const at = (next: CashflowScenarios) => Math.round(volume * next.contribution - next.monthlyFixedCost);
  const cut = niceStep(flow.monthlyFixedCost), up = priceStep(flow.unitPrice), lower = cut ? rebuild({ monthlyFixedCost: flow.monthlyFixedCost - cut }) : null, higher = rebuild({ unitPrice: flow.unitPrice + up });
  const rows = [{ label: "지금 조건이면", profit: at(flow) }, ...(lower ? [{ label: `월 고정비를 ${man(cut)} 줄이면`, profit: at(lower) }] : []), ...(higher ? [{ label: `가격을 ${won(up)} 올리면`, profit: at(higher) }] : [])];
  const enough = rows[0].profit >= GOAL_PROFIT, unit = flow.unitPrice >= 10_000 ? 500 : 100;
  const need = ((flow.monthlyFixedCost + GOAL_PROFIT) / volume + unitCostOf(flow)) * (flow.vat > 0 ? 1.1 : 1), price = Math.ceil(need / unit) * unit, next = enough || price > flow.unitPrice * 2 ? null : rebuild({ unitPrice: price });
  return { volume, rows, enough, price: next && at(next) >= GOAL_PROFIT ? price : null };
}
function atGoalText(flow: CashflowScenarios, rebuild: MoneyRebuild): string {
  const at = atGoal(flow, rebuild);
  if (!at) return "";
  const left = (profit: number) => (Math.abs(profit) < MAN ? "거의 없음" : profit < 0 ? `${man(-profit, Math.ceil)} 모자람` : man(profit, Math.floor)), target = man(GOAL_PROFIT);
  return `목표인 ${goalText(flow, at.volume)}${josa(goalText(flow, at.volume), "을", "를")} 채웠을 때 한 달에 남는 돈은 ${at.rows.map(row => `${row.label} ${left(row.profit)}`).join(", ")}입니다.${at.enough ? "" : at.price ? ` 이 판매량으로 ${target}을 남기려면 가격이 ${won(at.price)}쯤이어야 합니다.` : ` 이 판매량으로는 가격을 두 배로 올려도 ${target}이 남지 않습니다.`}`;
}

/** 자리 앞을 지나는(온라인이면 상품 쪽을 보는) 사람이 하루 몇 명이어야 본전인지 — 비율은 가정이라 세 가지로 보인다 */
export const VISIT_RATES = [1, 2, 3] as const;
export function trafficNeeded(flow: CashflowScenarios): Array<{ rate: number; people: number }> {
  if (flow.operating || !flow.daily || flow.shape.cycle !== "weekly" || !(flow.breakEven / flow.days >= 1)) return [];
  if (!flow.online && !flow.shape.premises) return [];
  const daily = breakEvenPer(flow.breakEven, flow.days);
  return VISIT_RATES.map(rate => ({ rate, people: Math.ceil(daily / (rate / 100) - 1e-9) }));
}
export function trafficLine(flow: CashflowScenarios): string {
  const rows = trafficNeeded(flow);
  if (!rows.length) return "";
  const who = flow.online ? "상품 쪽을 본 사람" : "앞을 지나는 사람", buy = flow.online ? "산다고" : "들어온다고";
  return `${who} 100명 중 ${rows.map(row => `${row.rate}명이 ${buy} 보면 하루 ${num(row.people)}명`).join(", ")}이 필요합니다(비율은 가정).`;
}

/** 실행 요약 끝에 붙는 계산(새로 시작하는 사업) — 돈 나누기 · 바꾸면 달라지는 값 */
export function decisionBlock(flow: CashflowScenarios, rebuild: MoneyRebuild): string {
  const split = budgetSplit(flow), changes = whatIf(flow, rebuild), goal = atGoalText(flow, rebuild);
  if (!split.length) return "";
  // 떼어 둘 돈은 올리고 쓸 돈은 내려, 만 원 단위로 보여도 줄을 더한 값이 예산을 넘지 않는다
  const cell = (row: SplitRow) => (row.amount < 0 ? man(-row.amount, Math.ceil) : row.strong ? man(row.amount, Math.floor) : man(row.amount, Math.ceil)), short = split.some(row => row.amount < 0);
  return [
    "## 가진 돈 나누기",
    "",
    "| 순서대로 떼어 둘 돈 | 금액 | 까닭 |",
    "| --- | ---: | --- |",
    ...split.map(row => (row.strong ? `| **${row.label}** | **${cell(row)}** | ${row.why} |` : `| ${row.label} | ${cell(row)} | ${row.why} |`)),
    `| 준비 예산 | ${man(flow.budget!)} | ${short ? "떼어 둘 돈을 더하고 모자라는 돈을 뺀 값입니다" : "위 줄을 모두 더한 돈입니다"} |`,
    ...(changes.length > 1 ? [
      "",
      "## 하나를 바꾸면 얼마나 달라지나",
      "",
      `조심스러운 경우의 판매량은 그대로 두고 하나만 바꿔 다시 계산했습니다.`,
      "",
      `| 바꿀 것 | 본전 | ${placeLabel(flow)} |`,
      "| --- | ---: | ---: |",
      ...changes.map(row => `| ${row.label} | ${volumeText(flow, row.breakEven)} | ${row.limit == null ? "-" : row.limit <= 0 ? "없음" : man(row.limit, Math.floor)} |`),
    ] : []),
    ...(goal ? ["", goal] : []),
  ].join("\n");
}

/*
 * 결론(코드가 정한다) — AI 가 '해 볼 만합니다'를 습관처럼 쓰지 않게. 2026-12-25 비교: 한도 1,341만 원으로는 망원동 1층 자리가 사실상 어려운데 '해 볼 만합니다'라고 했다.
 * go: 지금 조건으로 해 볼 만함(조건을 붙여서) · change: 무엇을 바꿔야 함.
 * 자리 보증금을 찾았으면 견준다: 가장 낮은 보증금이 한도의 절반을 넘으면 시설에 쓸 돈이 보증금보다 적게 남아 지금 조건 그대로는 어렵다고 본다.
 */
/** 영업 중인 사업의 지금 — 지난 판매 기록이 있을 때만. 목표가 지금보다 적으면 목표는 뺀다 */
export function runningNow(flow: CashflowScenarios): { volume: number; profit: number; goal: { volume: number; months: number } | null } | null {
  const volume = flow.operating?.actualVolume;
  if (!volume) return null;
  const months = flow.goal?.months ?? 0, target = months ? flow.scenarios.find(item => item.key === "goal")?.volumes[months - 1] : undefined;
  return { volume, profit: volume * flow.contribution - flow.monthlyFixedCost, goal: target && target > volume ? { volume: target, months } : null };
}

/** 인터넷에서 찾은 자리 가운데 들어갈 때 드는 돈이 가장 낮은 곳(local-facts.ts lowestSite). premium: 글에 적힌 권리금 */
export type SiteCost = { deposit: number; premium?: number; rent: number | null; area: string };
const entry = (site: SiteCost) => site.deposit + (site.premium ?? 0);
const entryName = (site: SiteCost) => (site.premium ? "보증금과 권리금" : "보증금");
/** 대표가 말한 목표 판매량이 본전보다 적으면 그 판매량. 여섯 달이 안 되는 첫 목표는 도중의 값이라 보지 않는다 */
function goalShort(flow: CashflowScenarios): number | null {
  const goal = flow.operating || !flow.goal || flow.goal.months < REVIEW_MONTHS ? undefined : flow.scenarios.find(item => item.key === "goal")?.volumes.at(-1);
  return goal && goal < flow.breakEven ? goal : null;
}
export type PlanVerdict = { kind: "go" | "change"; lines: string[] };
/** misplaced: 말한 자리에서 신고가 안 될 때의 문장(whole-plan-service.ts) — 숫자가 맞아도 이것부터 말한다 */
export function planVerdict(flow: CashflowScenarios, site?: SiteCost | null, misplaced = ""): PlanVerdict {
  const now = runningNow(flow);
  if (now) {
    const goal = now.goal ? [`목표까지는 ${volumeText(flow, now.goal.volume)}, 지금보다 한 달에 ${amount(now.goal.volume - now.volume, flow.unit)} 더 ${flow.terms.verb === "팔" ? "팔아야" : "늘려야"} 합니다.`] : [];
    return now.profit >= 0
      ? { kind: "go", lines: [`지금 판매(${volumeText(flow, now.volume, false)})는 본전(${volumeText(flow, flow.breakEven)})을 넘어 한 달에 약 ${man(now.profit)}이 남습니다.`, ...goal] }
      : { kind: "change", lines: [`지금 판매(${volumeText(flow, now.volume, false)})는 본전(${volumeText(flow, flow.breakEven)})에 못 미쳐 한 달에 약 ${man(-now.profit)}이 모자랍니다.`, ...goal] };
  }
  // 영업 중인데 지난 판매를 모르면 되는지 안 되는지 말할 수 없다
  if (flow.operating) return { kind: "go", lines: [`지금 얼마나 남는지는 지난달 판매를 세어야 정할 수 있습니다. 본전은 ${volumeText(flow, flow.breakEven)}입니다. 지난달에 이보다 많았는지부터 봅니다.`] };
  const reasons: string[] = [], room = moneyRoom(flow), where = onSite(flow) ? "자리와 시설" : "장비와 첫 준비";
  if (flow.capacity && flow.breakEven > flow.capacity.volume) reasons.push(`본전이 한 달 ${amount(flow.breakEven, flow.unit)}인데 지금 ${flow.goods ? "만들 수 있는" : "받을 수 있는"} 양은 한 달 ${amount(flow.capacity.volume, flow.unit)}입니다.`);
  if (room && room.setup != null && room.limit < room.setup) reasons.push(`처음 드는 비용 ${man(room.setup)}을 쓰면 떼어 둘 돈이 ${man(room.setup - room.limit, Math.ceil)} 모자랍니다.`);
  else if (room && room.limit <= 0) reasons.push(`비상금과 ${flow.words.after} 모자랄 돈을 떼어 두면 처음에 쓸 돈이 남지 않습니다.`);
  else if (room && site && onSite(flow) && entry(site) * 2 > room.limit) {
    const left = room.limit - entry(site);
    const kept = room.shortfall > 0 ? `비상금과 ${flow.words.after} ${room.months}개월 동안 모자랄 돈을` : "비상금을";
    reasons.push(`${kept} 떼어 두면 자리와 시설에 쓸 돈은 ${man(room.limit, Math.floor)}입니다. ${site.area}에서 찾은 가장 싼 자리의 ${entryName(site)}이 ${man(entry(site))}이라 ${left > 0 ? `공사와 장비에 ${man(left, Math.floor)}만 남습니다` : "빌리고 나면 남는 돈이 없습니다"}.`);
  }
  // 대표가 말한 목표를 다 채워도 본전이 안 되면, 되는 숫자라고 하지 않는다(2026-12-25 실제 AI: 목표 80가구 · 본전 91가구인데 '해 볼 만합니다')
  const goal = goalShort(flow);
  if (goal && !reasons.length) reasons.push(`목표인 ${goalText(flow, goal)}${josa(goalText(flow, goal), "을", "를")} 채워도 본전(${volumeText(flow, flow.breakEven)})에 못 미쳐 한 달에 약 ${man(flow.monthlyFixedCost - goal * flow.contribution)}이 모자랍니다.`);
  if (reasons.length) return { kind: "change", lines: ["지금 조건 그대로는 어렵습니다.", ...(misplaced ? [misplaced] : []), ...reasons] };
  // 준비한 돈을 모르면 한도를 셀 수 없다 — 찾은 보증금과 먼저 견줘 보라고 한다
  const check = !room && site && onSite(flow) ? [`준비한 돈이 ${site.area}에서 찾은 가장 싼 자리의 ${entryName(site)} ${man(entry(site))}과 ${flow.words.after} 모자랄 돈을 합친 것보다 많은지 먼저 세기`] : [];
  const sell = flow.breakEven <= 0 ? "" : `${volumeText(flow, flow.breakEven)} 이상 ${flow.terms.verb === "팔" ? "팔기" : flow.terms.verb === "성사시킬" ? "성사시키기" : "받기"}`;
  // 견줄 자리를 못 찾았으면 이 한도로 되는지 아직 모른다
  const unseen = room && room.setup == null && onSite(flow) && !site ? " 이 돈 안에 보증금과 공사비까지 들어오는 자리를 찾아야 시작할 수 있습니다. 그런 자리가 있는지는 아직 모릅니다." : "";
  const conditions = [...check, ...(sell ? [sell] : []), ...(room ? [`${where}에 ${man(room.setup ?? room.limit, Math.floor)}까지만 쓰기`] : []), ...(room && room.months < REVIEW_MONTHS ? [`${flow.words.after} ${room.months}개월째에 계속할지 정하기`] : [])];
  return { kind: "go", lines: [...(misplaced ? [`${misplaced} 자리를 바꾸는 것이 먼저입니다.`] : []), `이 숫자라면 해 볼 만합니다.${conditions.length ? ` 조건은 ${conditions.join(", ")}입니다.` : ""}${unseen}`] };
}

/** 글을 쓰는 AI 에게 넘기는 계산 결과 — 결론 숫자만, 만 원 단위로. 이 목록 밖의 금액은 저장 전에 걸린다(document-quality.ts) */
export function moneyFacts(flow: CashflowScenarios, rebuild: MoneyRebuild, verdict: PlanVerdict, site?: SiteCost | null): string {
  const { unit } = flow, regulars = regularsMain(flow.breakEven, flow.shape.cycle), traffic = trafficLine(flow), period = countPeriod(flow);
  const targets = profitTargets(flow).filter(row => row.profit > 0), split = budgetSplit(flow), prices = priceOptions(flow, rebuild), room = moneyRoom(flow), more = flow.operating ? null : costSensitivity(flow);
  const go = volumeText(flow, flow.decision.go), floor = volumeText(flow, flow.decision.floor, false);
  const change = `${onSite(flow) ? "가격·자리·시간" : "가격·판매 방법·시간"} 가운데 하나를 바꿈`;
  const now = runningNow(flow), place = site && onSite(flow) && !flow.operating ? site : null;
  // 보증금은 자리와 시설에 쓸 돈 안에 있다 — 늘어난 한도만 말하면 해결된 것처럼 읽힌다(2026-12-25 비교: '1,741만 원'에서 보증금을 빼면 741만 원)
  const afterDeposit = (limit: number | null) => (place && limit != null && limit > entry(place) ? `(찾은 가장 싼 자리의 ${entryName(place)}을 빼면 공사와 장비에 ${man(limit - entry(place), Math.floor)})` : "");
  const cut = niceStep(flow.monthlyFixedCost), changes = whatIf(flow, rebuild).slice(1);
  const stuck = changes.length > 0 && changes.every(row => row.limit != null && row.limit <= (place ? entry(place) : 0));
  const short = goalShort(flow), reach = short ? [...changes.filter(row => row.breakEven <= short).map(row => row.label), ...prices.filter(item => item.price > flow.unitPrice && item.breakEven <= short).map(item => `가격을 ${won(item.price)}으로 하면`)] : [];
  const best = flow.scenarios.find(item => item.key === "good") ?? flow.scenarios.find(item => item.key === "goal");
  const lossAtFloor = flow.monthlyFixedCost - flow.decision.floor * flow.contribution;
  const keepLine = now
    ? `계속할지 정하는 선: 매달 판매를 세어 지금(한 달 ${amount(now.volume, unit)})보다 늘면 하던 방법을 이어 가고, 두 달 동안 늘지 않으면 방법을 바꿈, 본전(한 달 ${amount(flow.breakEven, unit)}) 아래로 내려가면 새로 돈 쓰는 일을 멈추고 매달 나가는 돈부터 줄임`
    : flow.operating
      ? `계속할지 정하는 선: 지난달 판매를 먼저 세어 적고, 그보다 두 달 동안 늘지 않으면 방법을 바꿈, 본전(한 달 ${amount(flow.breakEven, unit)}) 아래면 매달 나가는 돈부터 줄임`
      : `계속할지 정하는 선: ${flow.words.after} 8주가 지났을 때 ${go}에 가까우면 계속, ${flow.decision.floor > 0 ? `${floor}보다 적으면` : `한 ${unit}도 없으면`} ${change}, 그 사이면 아직 달마다 돈이 빠지는 중(${flow.decision.floor > 0 ? `${floor}일 때 ` : "많으면 "}한 달 약 ${man(lossAtFloor)})이니 4주마다 하나씩 바꾸고 다시 셈${room ? `, 통장이 ${man(flow.stopReserve!)}에 닿으면 멈추고 다시 정함` : ""}`;
  return [
    `결론: ${verdict.lines.join(" ")}`,
    verdict.kind === "change" && stuck ? "아래 '바꾸면' 값은 하나만 바꿔서는 처음에 쓸 돈이 생기지 않는다는 뜻입니다. 결론 바로 다음 문장에서 두 가지를 함께 바꾸거나 더 작게 시작해야 한다고 말하고, 하나로 해결된다고 쓰지 않습니다." : verdict.kind === "change" ? "결론 바로 다음 문장에서 아래 '바꾸면' 값 가운데 무엇을 바꾸면 나아지는지 하나나 둘을 골라, 바꾼 뒤에 남는 돈까지 말합니다. 해결됐다고 하지 않고, 그 돈으로 되는지는 견적으로 정한다고 씁니다." : "",
    `한 ${unit}: 판매가 ${won(flow.unitPrice)}, 비용 ${won(unitCostOf(flow))}${flow.vat ? `, 부가세 ${won(flow.vat)}` : ""}, 실제 남는 돈 ${won(flow.contribution)}`,
    `월 고정비: ${won(flow.monthlyFixedCost)}`,
    !flow.operating && flow.shape.trade === "food" && !onSite(flow) ? "만들 곳: 음식을 직접 만들어 팔면 영업 신고가 된 주방(공유주방이나 작은 상가)이 있어야 함. 그 보증금은 장비와 첫 준비에 쓸 돈에서, 이용료나 월세는 월 고정비에서 냄. <found>에 자리 값이 있으면 이 돈으로 되는지 견주어 씀" : "",
    place && !place.premium ? "권리금: 위 보증금에 들어 있지 않음. 찾은 자리에 권리금이 있으면 그만큼 더 드니 계약 전에 물어봐야 함" : "",
    place?.rent && place.rent < flow.monthlyFixedCost ? `월세를 낸 뒤 남는 고정비: 찾은 자리의 월세 ${man(place.rent)}을 내면 월 고정비에서 ${man(flow.monthlyFixedCost - place.rent)}이 남음. 관리비, 전기·수도, 장비 빌리는 값, 보험료를 모두 여기서 냄${cut && flow.monthlyFixedCost - cut > place.rent ? `. 월 고정비를 ${man(cut)} 줄이면 ${man(flow.monthlyFixedCost - cut - place.rent)}이 자리를 고르는 기준` : ""}` : "",
    `본전(이익 0원, 대표가 가져가는 돈도 0원): 한 달 ${amount(flow.breakEven, unit)}${period ? `, ${period.label} ${amount(perPeriod(period, flow.breakEven, true), unit)}` : ""}`,
    targets.length ? `남길 돈별 판매: ${targets.map(row => `${man(row.profit)}이면 ${volumeText(flow, row.volume)}${row.possible ? "" : "(지금 할 수 있는 양을 넘음)"}`).join(", ")}` : "",
    flow.capacity ? `할 수 있는 양: 한 달 ${amount(flow.capacity.volume, unit)}(${flow.capacity.note})` : "",
    flow.shape.cycle === "enroll" ? "" : `단골로 본전을 채운다면: ${amount(regulars.people, "명")}(${regulars.assumption})`,
    traffic ? `본전에 필요한 ${flow.online ? "방문" : "유동 인구"}: ${traffic}` : "",
    split.length ? `가진 돈 나누기: ${split.filter(row => row.amount >= 0).map(row => `${row.label} ${row.strong ? man(row.amount, Math.floor) : man(row.amount, Math.ceil)}`).join(" + ")}${split.filter(row => row.amount < 0).map(row => ` - ${row.label} ${man(-row.amount, Math.ceil)}`).join("")} = 준비 예산 ${man(flow.budget!)}` : "",
    ...changes.map(row => `${row.label}: 본전 ${volumeText(flow, row.breakEven)}${row.limit == null ? "" : `, ${placeLabel(flow)} ${row.limit <= 0 ? "없음" : man(row.limit, Math.floor)}${afterDeposit(row.limit)}`}${row.label.startsWith("가격을") ? " (판매량이 그대로일 때)" : ""}`),
    !flow.operating && best ? `첫 석 달에 잘 되면(가정): ${best.volumes.slice(0, 3).map((volume, i) => `${i + 1}개월째 한 달 ${amount(volume, unit)}${period && perPeriod(period, volume, false) >= 10 ? `(${period.label} ${amount(perPeriod(period, volume, false), unit)})` : ""}`).join(", ")}. 주마다 정하는 판매 목표는 이보다 높게 잡지 않음` : "",
    short ? `목표로도 본전에 닿는 것: ${reach.length ? reach.join(", ") : "하나만 바꿔서는 없음"}. 결론 다음 문장은 이 가운데서 고릅니다` : "",
    atGoalText(flow, rebuild) ? `${atGoalText(flow, rebuild)} 가격이나 고정비를 바꾸라고 할 때 이 남는 돈을 함께 말하고, 본전을 넘는 것만으로 되는 숫자라고 하지 않음` : "",
    more ? `한 ${unit}당 비용이 ${won(more.extra)} 더 들면: 본전 ${volumeText(flow, more.volume)}. 비용에 빠진 것이 있다고 말할 때 이 값을 함께 씀` : "",
    prices.length ? `가격을 바꾸면(한 ${unit}당 비용은 같다고 볼 때): ${prices.map(item => `${won(item.price)}이면 본전 ${volumeText(flow, item.breakEven)}`).join(", ")}` : "",
    keepLine,
    flow.prep.openWeek ? `개업(첫 판매) 주차: ${flow.prep.openWeek}주차${flow.prep.startWeek > 1 && flow.prep.startWeek < flow.prep.openWeek && onSite(flow) ? `, 계약 ${flow.prep.startWeek}주차` : ""}` : "",
  ].filter(Boolean).map(line => `- ${line}`).join("\n");
}

/* ── 팔수록 손해인 값(plan-cashflow.ts intakeLoss) — 본전이 없어 위 표를 만들 수 없다 ── */
type Loss = { unitPrice: number; unitCost: number; vat: number; left: number };
export const lossFacts = (loss: Loss): string => [
  `결론: 지금 가격과 비용으로는 하나 팔 때마다 ${loss.left < 0 ? `${won(-loss.left)}씩 손해입니다` : "남는 돈이 없습니다"}. 많이 팔아도 나아지지 않으니 가격이나 한 건당 비용을 먼저 바꿔야 합니다.`,
  `한 건: 판매가 ${won(loss.unitPrice)}, 비용 ${won(loss.unitCost)}${loss.vat ? `, 부가세 ${won(loss.vat)}` : ""}, 남는 돈 ${won(loss.left)}`,
  "본전 판매량은 아직 셀 수 없습니다. 표의 본전 칸에는 '가격을 고친 뒤 셈'이라고 씁니다. 자리 계약이나 장비 구입보다 가격과 비용을 고치는 일이 먼저입니다.",
].map(line => `- ${line}`).join("\n");
export const lossBlock = (loss: Loss): string => [
  "## 한 건에 실제 남는 돈", "", "| 항목 | 한 건당 |", "| --- | ---: |",
  `| 판매가 | ${won(loss.unitPrice)} |`,
  ...(loss.vat > 0 ? [`| 부가세(일반과세자로 볼 때) | -${won(loss.vat)} |`] : []),
  `| 한 건당 비용 | -${won(loss.unitCost)} |`,
  `| **남는 돈** | **${won(loss.left)}** |`, "",
  "이 값으로는 많이 팔수록 손해가 커지거나 그대로입니다. 가격이나 한 건당 비용을 고친 뒤에 본전과 12개월 통장을 셈합니다.",
].join("\n");
