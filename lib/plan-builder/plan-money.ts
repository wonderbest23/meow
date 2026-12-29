import { breakEvenPer, headlineScenario, regularsMain, REVIEW_MONTHS, WEEKS_PER_MONTH, type CashflowScenarios, type Scenario } from "./cashflow-scenarios";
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
export type MoneyPatch = { unitPrice?: number; monthlyFixedCost?: number; budgetAdd?: number; /** 손님이 이 값을 답하면 우리가 짐작한 월 고정비도 다시 맞춘다 — 그 뒤의 셈(plan-cashflow.ts) */ asAnswered?: true };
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
/** 한 달 수를 짧은 기간으로 나눈 평균 — 소수 한 자리 */
const mean = (period: Period, monthly: number) => (Math.round(monthly / period.days * 10) / 10).toLocaleString("ko-KR");
/**
 * 넘어야 하는 양(본전 · 목표 · 계속할 선)을 짧은 기간으로 — 올린다. 10보다 작으면 평균. 올림한 '하루 5건'(실은 4.2건)을 보고 '다섯 자리가 날마다 차야 한다'고 썼고(2026-12-26 심사),
 * 본전 52건과 46건이 둘 다 '하루 2건'으로 보여 바뀐 폭이 안 보였다.
 */
const each = (period: Period, monthly: number) => (monthly / period.days < 10 ? mean(period, monthly) : num(breakEvenPer(monthly, period.days)));
/** 넘어야 하는 양을 읽는 말 — '하루 51잔'. 짧은 기간 수가 10보다 작으면 한 달 수를 앞에: '한 달 109건(하루 평균 4.2건)' */
export function volumeText(flow: CashflowScenarios, monthly: number): string {
  const period = countPeriod(flow);
  if (monthly <= 0) return `한 ${flow.unit}도 없음`;
  const month = `한 달 ${amount(monthly, flow.unit)}`;
  if (!period) return month;
  const value = monthly / period.days;
  if (value < 1) return month;
  return value < 10 ? `${month}(${period.label} 평균 ${each(period, monthly)}${flow.unit})` : `${period.label} ${each(period, monthly)}${flow.unit}`;
}
/**
 * 이미 있는 양과 앞날의 어림 — 표를 셈한 바로 그 수를 '한 달 658잔(하루 평균 25.3잔)'으로. 올리면 실제보다 크게 적은 것이 되고, 반올림한 '하루 약 15세트'는
 * 바로 위 표의 '16세트 (한 달 393세트)'와 어긋나 보였다(2026-12-29 화면 점검 · 독립 대조). 통장 표는 한 달 수로 셈하므로 한 달 수를 앞에 둔다.
 * '하루 25잔에서 더 늘지 않는데'라고만 적었더니 하루 25잔(한 달 650잔)으로 다시 셈한 값이 표와 달랐다(2026-12-27 숫자 검사)
 */
export function countedVolume(flow: CashflowScenarios, monthly: number): string {
  const period = countPeriod(flow);
  return period && monthly / period.days >= 10 ? `한 달 ${amount(monthly, flow.unit)}(${period.label} 평균 ${mean(period, monthly)}${flow.unit})` : volumeText(flow, monthly);
}
/** 여러 수를 한 줄에 늘어놓을 때 — 하루 평균은 빼고 짧게 */
const short = (text: string) => text.replace(/\([^)]*\)$/, "");
const shortVolume = (flow: CashflowScenarios, monthly: number) => short(volumeText(flow, monthly));
/**
 * 나란히 놓고 견주는 판매량들 — 다른 양이 같은 '하루 17세트'로 보이거나(지금 420 · 본전 428), 이미 있는 양이나 돈까지 셈해 보일 양(held)이 하루로 딱 떨어지지 않으면 모두 한 달 수로 적는다 — 적힌 수로 다시 셈하면 적힌 돈이 나온다
 */
function sideBySide(counts: Array<{ flow: CashflowScenarios; monthly: number; held?: boolean }>, write = shortVolume): string[] {
  const texts = counts.map(({ flow, monthly }) => write(flow, monthly)), loose = counts.some(({ flow, monthly, held }) => { const period = countPeriod(flow); return held && period && monthly % period.days !== 0; });
  const alike = texts.some((text, i) => texts.indexOf(text) < i && counts[texts.indexOf(text)].monthly !== counts[i].monthly);
  // 한쪽은 '하루 17세트', 한쪽은 '한 달 130세트'면 견줄 수 없다 — 모두에 한 달 수가 있거나 모두에 하루 수가 있어야 한다(2026-12-29 독립 대조)
  const some = texts.map((text, i) => ({ text, label: countPeriod(counts[i].flow)?.label, monthly: counts[i].monthly })).filter(one => one.monthly > 0), mixed = some.some(one => !one.text.includes("한 달")) && some.some(one => !one.label || !one.text.includes(one.label));
  return loose || alike || mixed ? counts.map(({ flow, monthly }, i) => (monthly > 0 ? `한 달 ${amount(monthly, flow.unit)}` : texts[i])) : texts;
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
  return times ? `한 번에: 한 달 값을 넉 주 ${times}번으로 나누면 한 번에 ${won(Math.round(flow.unitPrice / times))}을 받고 그 가운데 ${won(Math.round(unitCostOf(flow) / times))}이 비용으로 나감(비용에 무엇이 들어 있는지는 대표의 답을 따름). 이 값으로 한 번의 일이 되는지 가격 장에서 말함` : "";
}

/**
 * 첫 장 표의 숫자 칸 — 바꾼 조건이 있으면 '지금 | 바꾸면' 두 칸, 없으면 한 칸(only).
 * 2026-12-26 심사 세 편이 모두 '권하는 값은 71,000원인데 표와 통장은 59,000원'이라고 했다. 견주는 일은 첫 장에서 한 번만 하고, 뒤의 표는 권하는 조건 하나로 셈한다
 * (장마다 두 칸을 되풀이했더니 다음 심사가 '숫자가 너무 많다, 읽기 쉬움 2점'이라고 했다).
 */
const beside = (next: CashflowScenarios | null, only: string) => ({ head: next ? "지금 | 바꾸면" : only, line: next ? "---: | ---:" : "---:", cells: (flow: CashflowScenarios, cell: (one: CashflowScenarios) => string) => (next ? `${cell(flow)} | ${cell(next)}` : cell(flow)) });
export function targetTable(flow: CashflowScenarios): string {
  const period = countPeriod(flow), rows = profitTargets(flow).filter(row => row.volume > 0);
  if (!rows.length) return "";
  return [
    `## 얼마를 남기려면 몇 ${flow.unit}${hasFinal(flow.unit) ? "이" : "가"} 필요한가`,
    "",
    `| 한 달에 남길 돈 | ${period ? `${period.label}${rows[0].volume / period.days < 10 ? " 평균" : ""}` : "한 달"} ${flow.terms.sold} |`,
    "| --- | ---: |",
    ...rows.map(row => `| ${row.profit ? man(row.profit) : "0원(본전)"} | ${period ? `${each(period, row.volume)}${flow.unit} (한 달 ${amount(row.volume, flow.unit)})` : amount(row.volume, flow.unit)}${row.possible ? "" : flow.proposed?.capacity ? ", 어림한 양을 넘음" : ", 말씀하신 양을 넘음"} |`),
    // 대표가 말한 양의 몇 %인지는 적지 않는다 — 시간표로 다시 짠 양(하루 4건)으로는 못 하는 줄이 '70%'로 여유 있어 보였다(2026-12-26 심사)
    ...(flow.operating ? [] : ["", "하루 시간표에 적은 양보다 많은 줄이 있으면, 그 줄은 혼자서는 어렵습니다."]),
  ].join("\n");
}

const hasFinal = (word: string) => { const code = word.charCodeAt(word.length - 1) - 0xac00; return code >= 0 && code < 11172 && code % 28 > 0; };
/** 그래프 — 값은 표와 같은 만 원 단위로 적는다(표는 '0원'인데 그래프는 '1,896원'이었다). '월 흑자 전환'은 통장 잔고가 아니라 그달에 번 돈(net)이 0을 넘는 달이다 */
const chart = (title: string, values: number[], net: number[]) => {
  const month = net.findIndex(value => value > 0);
  return `\`\`\`${CHART_FENCE_LANG}\n${JSON.stringify({ kind: "cumulative", title, points: values.map((value, i) => ({ label: `${i + 1}개월차`, value: Math.round(value / MAN) * MAN || 0 })), breakEvenMonth: month >= 0 ? month + 1 : null, paybackMonth: null })}\n\`\`\``;
};

/** 비용이 더 들 때(포장 · 수수료처럼 아직 안 넣은 돈) 본전이 얼마나 밀리는지 — 남는 돈의 약 10 · 20 · 30%를 보기 좋은 수로. 한 단계만 보이면 실제로 빠진 돈(용기와 수수료 9,000원)보다 작게 잡힌다 */
export function costSteps(flow: CashflowScenarios): Array<{ extra: number; volume: number }> {
  const raw = flow.contribution * 0.1;
  if (!(raw >= 10)) return [];
  const unit = 10 ** Math.floor(Math.log10(raw)), step = Math.max(unit, Math.round(raw / unit) * unit);
  return [1, 2, 3].map(times => step * times).filter(extra => extra < flow.contribution)
    .map(extra => ({ extra, volume: Math.ceil(flow.monthlyFixedCost / (flow.contribution - extra) - 1e-9) })).filter(row => row.volume > flow.breakEven);
}
/**
 * 다시 오는 손님으로 돌아가는 사업이 본전을 지키려면 매달 새로 와야 하는 사람 수 — 다시 오는(남는) 비율은 가정이라 세 가지로.
 * 2026-12-26 심사: '재방문 고객 100명'이 한 명도 안 빠진다고 센 것이고, 정기배송은 그만두는 집 이야기가 없었다.
 */
export function newcomers(flow: CashflowScenarios): Array<{ keep: number; people: number; active: number }> {
  const { cycle, trade } = flow.shape;
  if (flow.operating || cycle !== "visits" && cycle !== "enroll") return [];
  const active = cycle === "visits" && trade === "lesson" ? Math.ceil(flow.breakEven / WEEKS_PER_MONTH) : regularsMain(flow.breakEven, cycle).people;
  return active < 5 ? [] : (cycle === "visits" && trade !== "lesson" ? [30, 50, 70] : [80, 90, 95]).map(keep => ({ keep, active, people: Math.ceil(active * (100 - keep) / 100 - 1e-9) }));
}
export function newcomerLine(flow: CashflowScenarios): string {
  const rows = newcomers(flow), unit = flow.shape.cycle === "visits" ? "명" : flow.unit;
  return rows.length ? `본전을 지키려면 빠지는 만큼 새 손님이 와야 합니다. 손님 ${num(rows[0].active)}${unit} 가운데 다음 달에도 ${flow.shape.cycle === "visits" ? "다시 오는" : "남는"} 비율이 ${rows.map(row => `${row.keep}%면 한 달에 새로 ${num(row.people)}${unit}`).join(", ")}입니다(비율은 가정).` : "";
}
/** 문서에 붙이는 말 — 가운데 경우 하나만(세 가지를 늘어놓으면 한 문장에 숫자가 일곱 개다) */
function newcomerNote(flow: CashflowScenarios): string {
  const row = newcomers(flow)[1], unit = flow.shape.cycle === "visits" ? "명" : flow.unit;
  return row ? `모두 다시 오지는 않습니다. 본전을 지키려면 새 손님도 계속 와야 합니다. ${num(row.active)}${unit} 가운데 ${row.keep}%가 다음 달에도 ${flow.shape.cycle === "visits" ? "온다고" : "남는다고"} 보면 한 달에 새로 ${num(row.people)}${unit}입니다(비율은 가정).` : "";
}

const unitCostOf = (flow: CashflowScenarios) => flow.unitPrice - flow.vat - flow.contribution;
/** 담아서 내보내는 사업인가 — 정기배송 반찬은 '가구'로 세지만 용기값이 든다 */
const packed = (flow: CashflowScenarios) => flow.goods || flow.shape.trade === "food";
/** 아직 안 넣은 돈의 이름 — 상품이나 음식을 파는 사업만 포장 · 폐기가 있다 */
const missingCosts = (flow: CashflowScenarios) => (packed(flow) ? "포장·용기값, 팔지 못해 버리는 몫, 카드 수수료" : `카드·결제 수수료처럼 한 ${flow.unit}마다 더 드는 돈`);
/** 결론에 붙이는 짧은 말 — 빠진 비용이 있다는 것을 첫 문단에서 안다(2026-12-26 심사: 118만 원이 남는다더니 용기와 수수료를 넣으면 43만 원) */
const beforeMissing = (flow: CashflowScenarios) => (packed(flow) ? "포장값과 수수료를 빼기 전" : "카드 수수료를 빼기 전");
/** 괄호로 끝나면 괄호 앞 낱말을 따른다 — '흑자(하루 51잔)를' */
const josa = (word: string, withFinal: string, without: string) => { const last = word.replace(/\([^()]*\)$/, "").at(-1) ?? ""; const code = last.charCodeAt(0) - 0xac00; return code >= 0 && code < 11172 && code % 28 > 0 && !(withFinal === "으로" && code % 28 === 8) ? withFinal : without; };

/*
 * 조심스러운 경우를 몇 개월 지켜볼지 — 보통 6개월. 6개월을 버틸 돈을 떼면 처음에 쓸 돈이 남지 않지만 3개월이면 남는 작은 사업(과외 200만 원)은 3개월로 줄여 본다.
 * 예전엔 '처음에 쓸 돈 -20만 원'이 나와, 돈이 거의 안 드는 사업에도 '어렵다'고 했다.
 */
const SHORT_REVIEW_MONTHS = REVIEW_MONTHS / 2;
const carefulOf = (flow: CashflowScenarios) => flow.scenarios.find(s => s.key === "careful") ?? flow.scenarios[0];
/**
 * 조심스러운 경우로 months 개월 뒤 모자라는 돈 — 조건을 바꾸면 그 조건의 조심스러운 판매량(본전의 절반)으로 센다.
 * 지금 조건의 판매량을 그대로 쓰면 가격만 올려도 '조심스러운 경우'가 본전 바로 아래가 되고(반찬: 본전 50가구에 첫 달부터 46가구), 첫 달 목표도 거기서 시작한다(2026-12-26).
 */
const shortfall = (flow: CashflowScenarios, months: number) => Math.max(0, -carefulOf(flow).volumes.slice(0, months).reduce((sum, volume) => sum + volume * flow.contribution - flow.monthlyFixedCost, 0));
export type MoneyRoom = { months: number; shortfall: number; /** 처음에(자리 · 시설 · 장비) 쓸 수 있는 돈 */ limit: number; /** 대표가 정한 처음 드는 비용(모르면 null) */ setup: number | null };
export function moneyRoom(flow: CashflowScenarios, next: CashflowScenarios = flow, forced?: number): MoneyRoom | null {
  if (next.operating || next.budget == null || next.stopReserve == null) return null;
  const at = (months: number) => { const short = shortfall(next, months); return { months, shortfall: short, limit: next.budget! - next.stopReserve! - next.prepCost - short, setup: flow.setupCost }; };
  if (forced) return at(forced);
  const full = at(REVIEW_MONTHS), brief = at(SHORT_REVIEW_MONTHS), need = flow.setupCost ?? 1;
  return full.limit >= need || brief.limit < need ? full : brief;
}

/**
 * 통장 표와 글이 함께 쓰는 두 경우 — 조심스러운 경우와 잘 되는 경우(또는 목표). 바꾼 조건이 있으면 그 조건의 것이다.
 * 표는 바꾼 조건인데 글이 지금 조건으로 '목표대로면 6개월째'라고 하면 두 말이 된다(2026-12-26 심사).
 */
export function bankCases(flow: CashflowScenarios, next: CashflowScenarios | null = null): Scenario[] {
  const base = next ?? flow, find = (key: Scenario["key"]) => base.scenarios.find(item => item.key === key), goal = find("goal");
  const best = (next && goal && goal.volumes.at(-1)! > base.breakEven ? goal : undefined) ?? find("good") ?? goal;
  return [carefulOf(base), best].filter((item): item is Scenario => !!item);
}

/** '숫자로 보면 · 가진 돈 나누기' 표를 붙이는 장 */
export const GLANCE_HOME = "overview/summary";
/** 저장된 계획서의 그래프가 조심스러운 경우인가 — 맨 위 숫자 띠(executive-summary)가 그래프 · 결론과 같은 경우에서 시작하게 */
export const chartsCareful = (sections: Record<string, { markdown?: string } | undefined> | undefined) => Object.values(sections ?? {}).some(section => /"title":\s*"조심스러운 경우 통장/.test(section?.markdown ?? ""));
/** 한 번에 쓰는 길이 계산을 붙인 장이 있는가 — 그 길만 쓰는 표 제목으로 안다 */
export const wroteWhole = (sections: Record<string, { markdown?: string } | undefined> | undefined) => Object.values(sections ?? {}).some(section => /^#{2,3} (?:얼마를 남기려면|가진 돈 나누기)/m.test(section?.markdown ?? ""));
/**
 * 돈 장 끝에 붙는 계산(새로 시작하는 사업). 결론이 '어렵습니다'면 그래프는 조심스러운 경우 — 잘 되는 경우만 그리면 결론과 반대로 읽힌다.
 * way: 되는 길(wayForward) — 숫자를 바꾸는 길이면 모든 표를 바꾼 조건 하나로 셈한다(지금과 견주는 표는 첫 장에만).
 */
export function moneyBlock(flow: CashflowScenarios, verdict: PlanVerdict["kind"] = "go", way: Way | null = null): string {
  const next = changedOf(flow, way), base = next ?? flow, { unit } = flow, steps = costSteps(base);
  // 본전쯤 팔 때 한 해 매출이 4,800만 원보다 적으면 간이과세자는 부가세를 내지 않는다(부가가치세법 제69조). 만들어 파는 일은 간이과세가 안 될 수 있어 말하지 않는다
  const free = base.vat > 0 && !flow.shape.makesGoods ? Math.ceil(base.monthlyFixedCost / (base.contribution + base.vat) - 1e-9) : 0, simple = free > 0 && free * base.unitPrice * 12 < 48_000_000 ? free : 0;
  const columns = bankCases(flow, next);
  const [careful] = columns, other = flow.operating ? undefined : columns.find(s => s.key === "good" || s.key === "goal"), shown = verdict === "change" ? careful : headlineScenario(flow);
  const room = moneyRoom(flow), at = room && next ? moneyRoom(flow, next, room.months) : room, spend = at ? at.setup ?? Math.max(0, at.limit) : null;
  // 문 열기 전 고정비도 못 내는 예산이면 잔고가 마이너스에서 시작한다 — 그때는 들어오고 나간 돈만 더해 보인다
  const start = at && spend != null ? base.budget! - spend - base.prepCost : null, opening = start != null && start >= 0 ? start : null;
  const what = opening != null ? "통장 잔고" : "통장 누적", reserve = base.stopReserve ?? 0;
  const low = careful.volumes.at(-1)!, top = other?.volumes.at(-1) ?? 0, reached = other ? other.volumes.indexOf(top) : 0;
  const aim = !other ? "" : other.key !== "goal" ? countedVolume(flow, top) : goalOver(flow) ? `할 수 있는 가장 많은 양인 ${countedVolume(flow, top)}` : `${flow.proposed?.goal ? "첫 목표로 잡은" : "대표님 목표인"} ${goalText(flow, countedVolume(flow, top))}`;
  return [
    `## 한 ${unit}에 실제 남는 돈`,
    "",
    ...(next ? [`여기부터는 모두 바꾼 조건으로 셈했습니다(${changedTo(flow, next)}).`, ""] : []),
    `| 항목 | 한 ${unit}당 |`,
    "| --- | ---: |",
    `| 판매가 | ${won(base.unitPrice)} |`,
    ...(base.vat > 0 ? [`| 부가세(일반과세자로 볼 때) | -${won(base.vat)} |`] : []),
    `| 한 ${unit}당 비용 | -${won(unitCostOf(base))} |`,
    `| **실제 남는 돈** | **${won(base.contribution)}** |`,
    "",
    ...(steps.length && base.breakEven > 0 ? [
      `${missingCosts(flow)}${josa(missingCosts(flow), "은", "는")} 아직 넣지 않았습니다. 더 드는 만큼 본전이 이렇게 늘어납니다.`,
      "",
      `| 한 ${unit}에 더 드는 돈 | 본전 |`,
      "| --- | ---: |",
      ...sideBySide(steps.map(step => ({ flow: base, monthly: step.volume }))).map((text, i) => `| ${won(steps[i].extra)} | ${text} |`),
      "",
    ] : []),
    flow.shape.vat === "exempt" ? "부가세는 면세로 보고 빼지 않았습니다. 면세가 맞는지 세무서에서 확인합니다." : `세금계산서를 받은 재료와 월세의 부가세는 돌려받는데, 그 몫은 넣지 않은 값입니다. ${simple ? `간이과세자로 시작하고 한 해 매출이 4,800만 원보다 적으면 부가세를 내지 않아, 본전이 ${shortVolume(base, simple)}${josa(shortVolume(base, simple), "으로", "로")} 내려갑니다. 사업자등록 때 세무서에 묻습니다.` : "간이과세자로 시작하면 부가세가 이보다 적습니다. 사업자등록 때 세무서에 묻습니다."}`,
    "",
    targetTable(base),
    ...(newcomerNote(base) ? ["", newcomerNote(base)] : []),
    // 매달 나가는 돈도 목표도 없으면 열두 달이 모두 0원이다 — 0원뿐인 표와 그래프는 붙이지 않는다(2026-12-26 4차 대조)
    ...(columns.every(s => s.net.every(value => value === 0)) ? ["", `매달 나가는 돈이 없어 한 ${unit}부터 바로 남습니다. 한 달에 몇 ${unit}${hasFinal(unit) ? "을" : "를"} 할지 목표를 정하면 12개월 통장도 계산할 수 있습니다.`] : [
    "",
    `## 12개월 ${what}`,
    "",
    // 판매량이 멈추는 달은 표에서 읽는다 — '6개월 동안'으로 굳혀 두면 1년 목표인 사업의 표와 어긋난다
    ...(other ? [
      `- ${careful.label}: ${low > 0 ? `첫 달부터 ${countedVolume(flow, low)}에서 더 늘지 않는데 그대로 이어 갈 때` : `한 ${unit}${flow.goods ? "도 팔지 못할 때" : "도 없을 때"}`}`,
      `- ${other.label}: ${reached > 0 ? `${other.volumes[0] > 0 ? `첫 달 ${countedVolume(flow, other.volumes[0]).replace(/^한 달 /, "")}에서` : "첫 달에는 없다가"} ${reached + 1}개월째 ${aim}까지 늘 때` : `첫 달부터 ${aim}일 때`}`,
      "",
    ] : []),
    `| ${what} | ${columns.map(s => s.label).join(" | ")} |`,
    `| --- | ${columns.map(() => "---:").join(" | ")} |`,
    // 열두 달은 바로 아래 그래프에 있다 — 표는 견줄 달만(휴대폰에서 길어진다)
    ...TABLE_MONTHS.map(month => `| ${month}개월차 | ${columns.map(s => balance((opening ?? 0) + s.cumulative[month - 1])).join(" | ")} |`),
    "",
    opening != null
      ? at!.setup == null && at!.limit <= 0 ? `${placeLabel(flow).replace("쓸 돈", "")}돈을 쓰지 않았다고 보고, ${flow.words.before} 고정비만 뺀 ${man(opening)}에서 시작합니다. ${opening < reserve ? `처음부터 비상금 ${man(reserve)}보다 적습니다. ` : ""}대표님이 따로 가져가는 돈은 빼지 않은 값입니다.`
        : `${at!.setup != null ? "처음 드는 비용" : `${placeLabel(flow)} ${man(spend!, Math.floor)}`}${at!.setup != null ? "과" : "을 다 썼다고 보고, 그 돈과"} ${flow.words.before} 고정비를 뺀 ${man(opening)}에서 시작합니다. ${opening < reserve ? `처음부터 비상금 ${man(reserve)}보다 적습니다.` : `통장이 비상금 ${man(reserve)}에 닿으면 멈추고 다시 정합니다.`} 대표님이 따로 가져가는 돈은 빼지 않은 값이라, 가져가는 만큼 더 빨리 줄어듭니다.`
      : start != null ? "준비 예산이 문 열기 전 고정비보다 적어 통장 잔고 대신 장사로 들어오고 나간 돈만 더했습니다. 대표님이 따로 가져가는 돈은 빼지 않은 값입니다."
        : "대표님이 따로 가져가는 돈은 빼지 않은 값입니다. 장사로 들어오고 나간 돈만 더했습니다." + (flow.budget == null ? " 준비 예산을 정하면 처음에 얼마까지 써도 되는지 셀 수 있습니다." : ""),
    ...(other && low > 0 ? [`한 ${unit}도 없는 달은 ${man(base.monthlyFixedCost)}이 그대로 빠집니다.${flow.capacity ? "" : " 혼자 할 수 있는 양을 넘는 달은 사람을 더 써야 하고, 그 돈은 넣지 않았습니다."}`] : []),
    ...(shown ? ["", chart(`${shown.label} ${what}`, shown.cumulative.map(value => (opening ?? 0) + value), shown.net)] : []),
    ]),
  ].join("\n");
}
/** 통장 표에 놓는 달 */
export const TABLE_MONTHS = [1, 3, 6, 12] as const;

const onSite = (flow: CashflowScenarios) => flow.shape.premises && !flow.online;
const placeLabel = (flow: CashflowScenarios) => (onSite(flow) ? "자리와 시설에 쓸 돈" : "장비와 첫 준비에 쓸 돈");
export type SplitRow = { label: string; amount: number; why: string; strong?: boolean };
/** 준비 예산을 어디에 떼어 두는지 — 줄을 모두 더하면 준비 예산이다(규칙 시험). 예산을 모르거나 운영 중이면 빈 배열 */
export function budgetSplit(now: CashflowScenarios, next: CashflowScenarios | null = null): SplitRow[] {
  const before = moneyRoom(now), room = before && next ? moneyRoom(now, next, before.months) : before, flow = next ?? now;
  if (!room) return [];
  const { words } = flow, premises = onSite(flow);
  return [
    { label: "비상금(월 고정비 석 달치)", amount: flow.stopReserve!, why: "월 고정비 3개월분입니다. 통장이 여기에 닿으면 계속할지 다시 정합니다" },
    ...(flow.prepCost > 0 ? [{ label: `${words.before} 고정비`, amount: flow.prepCost, why: `${premises ? `계약부터 ${words.at}까지` : "준비 기간"} ${flow.prep.months}개월로 봅니다(가정)` }] : []),
    ...(room.shortfall > 0 ? [{ label: `${words.after} 모자랄 돈`, amount: room.shortfall, why: `조심스러운 경우 ${room.months}개월 동안 빠지는 돈입니다(가정)` }] : []),
    ...(room.setup != null
      ? [{ label: "처음 드는 비용", amount: room.setup, why: flow.proposed?.setup ? "어림한 값입니다" : "대표님이 정한 값입니다" }, { label: room.limit >= room.setup ? "남는 돈" : "모자라는 돈", amount: room.limit - room.setup, strong: true, why: room.limit >= room.setup ? "예상 밖의 지출에 씁니다" : "이만큼 줄이거나 더 마련해야 합니다" }]
      : [{ label: room.limit < 0 ? "모자라는 돈" : placeLabel(flow), amount: room.limit, strong: true, why: room.limit < 0 ? "떼어 둘 돈이 준비 예산보다 많습니다. 이만큼 더 마련하거나 매달 나가는 돈을 줄여야 합니다" : room.limit === 0 ? "떼어 두면 처음에 쓸 돈이 남지 않습니다" : premises ? "보증금, 권리금, 인테리어 공사, 장비, 간판을 모두 합친 한도입니다" : "장비, 재료, 첫 홍보비를 모두 합친 한도입니다" }]),
  ];
}

/**
 * 돈 나누기 줄을 만 원으로 보일 때 — 다른 곳에 한 번 더 나오는 값(비상금 · 쓸 돈)은 그대로 두고, 어림값인 모자랄 돈이 우수리를 맡아 보이는 수를 더해도 준비 예산이 된다.
 * 줄마다 따로 올렸더니 더하면 1,002만 원인데 아래 줄은 1,000만 원이었다(2026-12-26 4차 대조).
 */
export function splitShown(rows: SplitRow[], budget: number): Map<string, string> {
  const units = rows.map(row => (row.strong ? Math.floor(row.amount / MAN) : Math.round(row.amount / MAN))), rest = Math.round(budget / MAN) - units.reduce((sum, value) => sum + value, 0);
  const at = ["모자랄 돈", "고정비", "비상금"].map(word => rows.findIndex(row => !row.strong && row.label.replace(/\(.*/, "").endsWith(word))).find(index => index >= 0) ?? -1;
  if (at >= 0) units[at] += rest;
  return new Map(rows.map((row, i) => [row.label, units[i] < 0 ? `${man(-units[i] * MAN)} 모자람` : man(units[i] * MAN)]));
}
/** 항목마다 나눌 돈 — 처음 쓸 돈(자리 · 시설 · 장비) · 월 고정비. 나누는 몫은 글쓴이가 제안하고 합은 plan-split.ts 가 맞춘다 */
export function splitTotals(flow: CashflowScenarios, next: CashflowScenarios | null = null): { first?: number; monthly?: number } {
  if (flow.operating) return {};
  const room = moneyRoom(flow), at = room && next ? moneyRoom(flow, next, room.months) : room, first = at ? Math.min(at.setup ?? at.limit, Math.max(0, at.limit)) : 0, monthly = (next ?? flow).monthlyFixedCost;
  return { ...(first >= 10 * MAN ? { first } : {}), ...(monthly > 0 ? { monthly } : {}) };
}

/** 10%쯤을 말하기 좋은 수로 — 가격은 500원 단위를 먼저 */
const niceStep = (value: number) => { const raw = value * 0.1; if (!(raw > 0)) return 0; const unit = raw >= 100_000 ? 100_000 : raw >= 10_000 ? 10_000 : 1_000; return Math.max(unit, Math.round(raw / unit) * unit); };
const priceStep = (price: number) => { const raw = price * 0.1; const unit = raw >= 10_000 ? 10_000 : raw >= 1_000 ? 1_000 : raw >= 250 ? 500 : 100; return Math.max(unit, Math.round(raw / unit) * unit); };
export type WhatIfRow = { label: string; breakEven: number; /** 처음에 쓸 수 있는 돈 */ limit: number | null; /** 두 가지를 함께 바꾼 줄 */ both?: boolean };
/** 하나씩, 그리고 고정비와 가격을 함께 바꿔 다시 계산한 값 — 조심스러운 경우는 저마다 그 조건의 본전 절반이다. 그래서 가격만 올리면 본전은 내려가도 처음에 쓸 돈은 늘지 않는다 */
export function whatIf(flow: CashflowScenarios, rebuild: MoneyRebuild): WhatIfRow[] {
  const room = moneyRoom(flow);
  if (!room) return [];
  const row = (label: string, next: CashflowScenarios | null): WhatIfRow[] => { const at = next ? moneyRoom(flow, next, room.months) : null; return next && at ? [{ label, breakEven: next.breakEven, limit: at.limit }] : []; };
  const cut = niceStep(flow.monthlyFixedCost), add = niceStep(flow.budget!), up = priceStep(flow.unitPrice);
  return [
    ...row("지금 그대로", flow),
    ...(cut ? row(`월 고정비를 ${man(cut)} 줄이면`, rebuild({ monthlyFixedCost: flow.monthlyFixedCost - cut })) : []),
    ...row(`가격을 ${won(up)} 올리면`, rebuild({ unitPrice: flow.unitPrice + up })),
    // '하나만 바꿔서는 안 된다'고 하면서 둘을 바꾸면 되는지는 셈이 없었다(2026-12-26 심사)
    ...(cut ? row(`월 고정비를 ${man(cut)} 줄이고 가격도 ${won(up)} 올리면`, rebuild({ monthlyFixedCost: flow.monthlyFixedCost - cut, unitPrice: flow.unitPrice + up })).map(item => ({ ...item, both: true })) : []),
    ...(add ? row(`준비 예산을 ${man(add)} 늘리면`, rebuild({ budgetAdd: add, monthlyFixedCost: flow.monthlyFixedCost })) : []),
  ];
}
/** 하루(일주일)에 그만큼 팔면 한 달에 얼마 남는지 — 시간표로 다시 짠 양이 몇이든 글쓴이가 그 줄을 골라 '꽉 채워도 얼마'라고 쓴다(2026-12-26 심사: 네 건이 끝이라면서 네 건일 때 남는 돈이 없었다) */
export function profitByPace(flow: CashflowScenarios): Array<{ each: number; volume: number; profit: number }> {
  const period = countPeriod(flow);
  if (!period || flow.operating || !(flow.breakEven > 0) || !(flow.contribution > 0)) return [];
  const first = Math.max(1, Math.floor(flow.breakEven / period.days)), last = Math.max(first + 1, flow.capacity ? Math.floor(flow.capacity.volume / period.days) : first * 2);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1_000].find(size => (last - first) / size <= 5) ?? Math.ceil((last - first) / 5);
  const paces = [...new Set([first, ...Array.from({ length: 6 }, (_, i) => (Math.floor(first / step) + 1 + i) * step).filter(pace => pace < last), last])];
  return paces.map(pace => { const volume = Math.round(pace * period.days); return { each: pace, volume, profit: Math.round(volume * flow.contribution - flow.monthlyFixedCost) }; }).filter(row => !flow.capacity || row.volume <= flow.capacity.volume);
}
/** 가격을 바꾸면 본전이 어디로 가는지 — 한 칸 내림 · 한 칸 올림 · 두 칸 올림. next(바꾼 조건)가 있으면 그 고정비로 지금 가격 · 권하는 가격 · 한 칸 더 */
export function priceOptions(flow: CashflowScenarios, rebuild: MoneyRebuild, next: CashflowScenarios | null = null): Array<{ price: number; breakEven: number }> {
  const base = next ?? flow, step = priceStep(base.unitPrice), prices = next && next.unitPrice !== flow.unitPrice ? [flow.unitPrice, next.unitPrice, next.unitPrice + step] : (next ? [-1, 0, 1, 2] : [-1, 1, 2]).map(times => flow.unitPrice + step * times);
  return prices.flatMap(price => { const at = price > 0 ? rebuild({ unitPrice: price, ...(next ? { monthlyFixedCost: next.monthlyFixedCost } : {}) }) : null; return at && at.contribution > 0 ? [{ price, breakEven: at.breakEven }] : []; });
}

/** 대표가 말한 목표를 부르는 말 — 우리가 바꿔 센 판매량이면 대표의 말을 앞에: '재방문 고객 100명(한 달 109건)' */
function goalText(flow: CashflowScenarios, count: string): string {
  const [said, converted] = (flow.goal?.label ?? "").split(" — ");
  // 괄호 안에 괄호를 넣지 않는다
  if (/^흑자\(/.test(said)) return `흑자(${short(count)})`;
  return said && converted ? `${said}(${short(count)})` : count;
}
/** 대표가 말한 목표가 할 수 있는 양보다 많은가 — 줄인 양을 '대표님 목표'라고 부르지 않는다. 많으면 말한 목표를 돌려준다 */
function goalOver(flow: CashflowScenarios): string {
  const said = flow.goal ? Math.ceil(flow.goal.revenue / flow.unitPrice) : 0;
  return flow.capacity && said > flow.capacity.volume ? volumeText(flow, said) : "";
}
/** 목표를 채운다는 말 — 말한 목표가 할 수 있는 양보다 많으면 줄인 양을 '목표'라고 부르지 않는다(2026-12-26 4차 대조: 목표 109건인 가게의 표에 '목표(한 달 52건)') */
const filled = (flow: CashflowScenarios) => (goalOver(flow) ? "할 수 있는 만큼 다" : "목표를");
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
  const cut = niceStep(flow.monthlyFixedCost), up = priceStep(flow.unitPrice), lower = cut ? rebuild({ monthlyFixedCost: flow.monthlyFixedCost - cut }) : null, higher = rebuild({ unitPrice: flow.unitPrice + up }), both = cut ? rebuild({ monthlyFixedCost: flow.monthlyFixedCost - cut, unitPrice: flow.unitPrice + up }) : null;
  const rows = [{ label: "지금 조건이면", profit: at(flow) }, ...(lower ? [{ label: `월 고정비를 ${man(cut)} 줄이면`, profit: at(lower) }] : []), ...(higher ? [{ label: `가격을 ${won(up)} 올리면`, profit: at(higher) }] : []), ...(both ? [{ label: `월 고정비를 ${man(cut)} 줄이고 가격도 ${won(up)} 올리면`, profit: at(both) }] : [])];
  const enough = rows[0].profit >= GOAL_PROFIT, unit = flow.unitPrice >= 10_000 ? 500 : 100;
  const need = ((flow.monthlyFixedCost + GOAL_PROFIT) / volume + unitCostOf(flow)) * (flow.vat > 0 ? 1.1 : 1), price = Math.ceil(need / unit) * unit, next = enough || price > flow.unitPrice * 2 ? null : rebuild({ unitPrice: price });
  return { volume, rows, enough, price: next && at(next) >= GOAL_PROFIT ? price : null };
}
function atGoalText(flow: CashflowScenarios, rebuild: MoneyRebuild): string {
  const at = atGoal(flow, rebuild);
  // '흑자'가 목표면 본전에서 남는 돈은 늘 0원이다 — 말할 것이 없다
  if (!at || /^흑자/.test(flow.goal?.label ?? "")) return "";
  const left = (profit: number) => (Math.abs(profit) < MAN ? "거의 없음" : profit < 0 ? `${man(-profit, Math.ceil)} 모자람` : man(profit, Math.floor)), target = man(GOAL_PROFIT);
  const [most, asked] = goalOver(flow) ? sideBySide([{ flow, monthly: at.volume, held: true }, { flow, monthly: Math.ceil(flow.goal!.revenue / flow.unitPrice) }]) : [], aim = most ? `${flow.proposed?.goal ? "첫 목표로 잡은 양" : "말씀하신 목표"}(${asked})는 할 수 있는 양보다 많습니다. 할 수 있는 가장 많은 양인 ${most}` : `목표인 ${goalText(flow, volumeText(flow, at.volume))}`;
  return `${aim}${josa(aim, "을", "를")} 채웠을 때 한 달에 남는 돈은 ${at.rows.map(row => `${row.label} ${left(row.profit)}`).join(", ")}입니다.${at.enough ? "" : at.price ? ` 이 판매량으로 ${target}을 남기려면 가격이 ${won(at.price)}쯤이어야 합니다.` : ` 이 판매량으로는 가격을 두 배로 올려도 ${target}이 남지 않습니다.`}`;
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

/**
 * 첫 장('한눈에 보기') 끝에 붙는 계산(새로 시작하는 사업) — 숫자로 보면 · 가진 돈 나누기.
 * 예전엔 실행 요약(맨 끝)에 있었다. 2026-12-26 심사 세 편이 모두 '가장 중요한 표가 맨 끝에 있다'고 했다.
 */
export function glanceBlock(flow: CashflowScenarios, rebuild: MoneyRebuild, way: Way | null = null): string {
  if (flow.operating) return "";
  const next = changedOf(flow, way), goal = atGoal(flow, rebuild), split = budgetSplit(flow), more = next ?? way?.rich ?? null, after = more ? budgetSplit(flow, more) : [], two = beside(more, "금액");
  const want = GOAL_PROFIT, need = (one: CashflowScenarios) => profitTargets(one).find(row => row.profit === want);
  const left = (one: CashflowScenarios) => { const profit = Math.round(goal!.volume * one.contribution - one.monthlyFixedCost); return Math.abs(profit) < MAN ? "거의 없음" : profit < 0 ? `${man(-profit, Math.ceil)} 모자람` : man(profit, Math.floor); };
  const reached = goal && !/^흑자/.test(flow.goal?.label ?? "") ? goal : null;
  const shownNow = splitShown(split, flow.budget ?? 0), shownNext = splitShown(after, more?.budget ?? 0), cell = (rows: Map<string, string>, row: SplitRow | undefined) => (row ? rows.get(row.label)! : "0원");
  const labels = [...new Set([...split, ...after].filter(row => !row.strong).map(row => row.label))], find = (rows: SplitRow[], label: string) => rows.find(row => row.label === label);
  const last = (rows: SplitRow[]) => rows.find(row => row.strong), end = [last(after), last(split)].find(row => row && row.amount >= 0) ?? last(split);
  const line = (label: string, a: string, b: string) => `| ${label} | ${more ? `${a} | ${b}` : a} |`;
  // 빠진 비용(포장 · 수수료)이 들었을 때의 본전 — 맨 뒤 장에만 두면 첫 장의 '118만 원이 남습니다'를 믿고 계약한다(2026-12-26 심사)
  const base = next ?? flow, extra = costSteps(base)[1]?.extra, dearer = (one: CashflowScenarios) => (one.contribution > extra! ? Math.ceil(one.monthlyFixedCost / (one.contribution - extra!) - 1e-9) : 0);
  const kept = reached && extra ? Math.round(reached.volume * (base.contribution - extra) - base.monthlyFixedCost) : null;
  // 이 표의 판매량은 줄끼리 · 칸끼리 견준다 — 모두 한 가지 단위로
  const counts: Array<[string, (one: CashflowScenarios) => number, (one: CashflowScenarios) => string]> = [
    ["본전", one => one.breakEven, one => `한 ${one.unit}부터 남음`],
    ...(extra && base.breakEven > 0 ? [[`비용이 한 ${flow.unit}에 ${won(extra)} 더 들면 본전`, dearer, () => "본전 없음"] as [string, typeof dearer, () => string]] : []),
    ...(need(flow) ? [[`한 달 ${man(want)}을 남기려면`, one => need(one)!.volume, () => ""] as [string, typeof dearer, () => string]] : []),
  ];
  const all = [flow, ...(next ? [next] : [])], asked = counts.flatMap(([, countOf]) => all.map(one => ({ flow: one, monthly: countOf(one) }))).filter(row => row.monthly > 0), written = sideBySide(asked);
  const lines: Array<[string, (one: CashflowScenarios) => string]> = [
    ["판매가", one => won(one.unitPrice)],
    ["월 고정비", one => man(one.monthlyFixedCost)],
    ...counts.map(([label, countOf, none]) => [label, one => { const monthly = countOf(one); return monthly > 0 ? written[asked.findIndex(row => row.flow === one && row.monthly === monthly)] : none(one); }] as [string, (one: CashflowScenarios) => string]),
    ...(reached ? [[`${goalOver(flow) ? "할 수 있는 가장 많은 양" : "목표"}(${sideBySide([{ flow, monthly: reached.volume, held: true }])[0]})${goalOver(flow) ? "을" : "를"} 채우면 남는 돈`, left] as [string, typeof left]] : []),
  ];
  // 준비 예산만 늘리는 길은 이 표의 값이 하나도 달라지지 않는다 — 같은 값을 두 칸에 적지 않는다(2026-12-27 숫자 검사). 바꾼 조건의 설명은 두 칸이 처음 나오는 표 뒤에
  const side = beside(next && lines.some(([, cellOf]) => cellOf(flow) !== cellOf(next)) ? next : null, "숫자"), both = side.head !== "숫자";
  const changed = next ? `'바꾸면'은 ${way!.label.replace(/([이리])면$/, (_all, last: string) => (last === "이" ? "인" : "린"))} 조건입니다(제안).${next.monthlyFixedCost > flow.monthlyFixedCost ? " 월 고정비도 그 조건에 맞춰 다시 잡았습니다." : ""}` : "";
  return [
    "## 숫자로 보면",
    "",
    `| 항목 | ${side.head} |`,
    `| --- | ${side.line} |`,
    ...lines.map(([label, cellOf]) => `| ${label} | ${side.cells(flow, cellOf)} |`),
    "",
    [
      both ? changed : "",
      "남는 돈은 대표님이 가져가기 전 값입니다.",
      extra ? `${missingCosts(flow)}${josa(missingCosts(flow), "은", "는")} 아직 빼지 않았습니다. ${won(extra)}은 판매가의 ${Math.max(1, Math.round(extra / base.unitPrice * 100))}%쯤으로 잡은 값입니다(가정).${kept != null ? ` 한 ${flow.unit}에 ${won(extra)}이 더 들면 ${filled(flow)} 채워도 ${Math.abs(kept) < MAN ? "남는 돈이 거의 없습니다" : kept < 0 ? `한 달에 ${man(-kept, Math.ceil)}이 모자랍니다` : `한 달에 ${man(kept, Math.floor)}이 남습니다`}.` : ""}` : "",
    ].filter(Boolean).join(" "),
    ...(split.length ? [
      "",
      "## 가진 돈 나누기",
      "",
      `| 순서대로 떼어 둘 돈 | ${next ? "지금 | 바꾸면" : more ? "지금 | 예산을 늘리면" : "금액"} |`,
      `| --- | ${two.line} |`,
      ...labels.map(label => line(label, cell(shownNow, find(split, label)), cell(shownNext, find(after, label)))),
      line(`**${end!.amount < 0 ? "모자라는 돈" : end!.label}**`, `**${cell(shownNow, last(split))}**`, `**${cell(shownNext, last(after))}**`),
      line("준비 예산", man(flow.budget!), man((more ?? flow).budget!)),
      "",
      [both ? "" : changed, splitNote(flow, split.concat(after))].filter(Boolean).join(" "),
    ] : []),
  ].join("\n");
}
/** 돈 나누기 표 아래 한 문단 — 표에 까닭 칸을 두면 휴대폰에서 세 칸을 넘는다 */
function splitNote(flow: CashflowScenarios, rows: SplitRow[]): string {
  const room = moneyRoom(flow)!, has = (word: string) => rows.some(row => row.label.includes(word));
  return [
    "통장이 비상금에 닿으면 멈추고 다시 정합니다.",
    has("모자랄 돈") ? `모자랄 돈은 손님이 본전의 절반쯤만 올 때 ${room.months}개월 동안 빠지는 돈입니다(가정). 비상금은 그보다도 어긋날 때 씁니다.` : "",
    rows.some(row => row.label === placeLabel(flow)) ? `${placeLabel(flow)}은 ${onSite(flow) ? "보증금, 권리금, 공사, 장비, 간판을" : "장비, 재료, 첫 홍보비를"} 모두 합친 한도입니다.` : "",
  ].filter(Boolean).join(" ");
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
export type SiteCost = { deposit: number; premium?: number; premiumUnknown?: true; unpriced?: number; rent: number | null; area: string };
const entry = (site: SiteCost) => site.deposit + (site.premium ?? 0);
const entryName = (site: SiteCost) => (site.premium ? "보증금과 권리금" : site.premiumUnknown ? "보증금(권리금은 따로)" : "보증금");
/** 보증금이 가장 싼 자리가 아니라 권리금까지 더해 가장 적게 드는 자리다 — '가장 싼 자리의 보증금 2,000만 원'이라 했는데 표에는 보증금 1,000만 원(권리금 2,500만 원)이 있었다(2026-12-26 심사) */
const picked = (site: SiteCost) => (site.premiumUnknown ? "찾은 자리 하나" : `${site.unpriced ? "권리금을 확인해야 하는 자리를 빼고 " : "찾은 자리 가운데 "}글에 적힌 보증금과 권리금의 합이 가장 적은 곳`);
const cheapest = (site: SiteCost) => `${site.area}에서 ${picked(site)}`;
/** 자리를 못 찾았을 때 보증금과 장비를 함께 낼 만한 돈인지 — 월 고정비 몇 달치(가정) */
const PLACE_MONTHS = 3;
/** 월세만으로 월 고정비를 다 쓰는 자리 — 고정비만 작게 적어 '된다'고 하지 않게(2026-12-26) */
const rentOver = (flow: CashflowScenarios, site?: SiteCost | null) => !!site && onSite(flow) && site.rent != null && site.rent >= flow.monthlyFixedCost;
/** 우리가 권하는 가장 작은 크기 — 처음 크기의 절반. 그보다 작으면 같은 사업이라고 할 수 없다(고정비를 줄이는 길 wayForward 와 같은 선) */
export const smallestCost = (cost: number) => Math.ceil(cost / 2 / 50_000) * 50_000;
/** 월 고정비를 한 칸 줄이고 늘린 값 — 100만 원까지는 5만 원씩, 그 위는 10만 원씩 */
export const costStepDown = (value: number) => { const step = value > 1_000_000 ? 100_000 : 50_000; return Math.max(0, (Math.ceil(value / step) - 1) * step); };
export const costStepUp = (value: number) => { const step = value >= 1_000_000 ? 100_000 : 50_000; return (Math.floor(value / step) + 1) * step; };
/**
 * 우리가 권할 만한 크기인가 — 결론이 '해 볼 만합니다'이고, 처음에 쓸 돈이 월 고정비 세 달치는 남는다. 자리를 빌리지 않는 일도 같다:
 * 결론의 선(1원이라도 남으면 된다)에 딱 맞추면 출장 세차 장비에 12만 원만 남는 크기를 권하게 된다. 목표와 찾은 자리는 따로 말하므로 보지 않는다.
 */
export function fitsBudget(flow: CashflowScenarios): boolean {
  const room = moneyRoom(flow);
  return planVerdict({ ...flow, goal: null }).kind === "go" && (!room || room.setup != null || room.limit >= flow.monthlyFixedCost * PLACE_MONTHS);
}
/** 예산만 넉넉하면 되는 숫자인가 — 가격이 낮거나 할 수 있는 양이 적어서 안 되는 사업에 '예산이 모자라다'고 하지 않는다(2026-12-26 독립 대조: 예산 1억 원인데 '준비 예산이 모자라'). 예산을 모르면 말하지 않는다 */
export function onlyBudget(cost: number, rebuild: MoneyRebuild): boolean {
  const now = rebuild({ monthlyFixedCost: cost }), rich = now?.budget == null ? null : rebuild({ monthlyFixedCost: cost, budgetAdd: cost * 24 + (now.setupCost ?? 0) });
  return !!rich && fitsBudget(rich);
}
/** 준비 예산에 맞는 가장 큰 월 고정비로 다시 셈한 것(cost 보다 크지 않고 절반보다 작지 않게). 예산 때문이 아니거나 절반으로도 안 되면 null */
export function sizeThatFits(cost: number, rebuild: MoneyRebuild): CashflowScenarios | null {
  if (!(cost > 0) || !onlyBudget(cost, rebuild)) return null;
  for (let value = cost; ; value = Math.max(smallestCost(cost), costStepDown(value))) {
    const next = rebuild({ monthlyFixedCost: value });
    if (next && fitsBudget(next)) return next;
    if (value <= smallestCost(cost)) return null;
  }
}
/** 가장 작은 크기로 시작하려면 준비 예산이 모두 얼마여야 하는지 — 100만 원씩 늘려 처음 되는 셈. site 를 주면 그 자리로도 되는 돈이다. 예산 때문이 아니거나 그 자리로는 안 되면 null */
function leastBudget(cost: number, rebuild: MoneyRebuild, site?: SiteCost | null): CashflowScenarios | null {
  if (!(cost > 0) || !onlyBudget(cost, rebuild)) return null;
  for (let add = 100 * MAN; add <= cost * 24 + (site ? entry(site) * 2 : 0); add += 100 * MAN) { const next = rebuild({ monthlyFixedCost: Math.min(cost, smallestCost(cost)), budgetAdd: add }); if (next && fitsBudget(next) && (!site || fitsSite(next, site))) return next; }
  return null;
}
/** 이 한도로 보증금과 권리금에 쓸 수 있는 값 — 절반까지, 10만 원 단위로 내림 */
const placeWithin = (limit: number) => Math.floor(limit / 2 / MAN / 10) * 10 * MAN;
/** 대표가 말한 목표 판매량이 본전보다 적으면 그 판매량. 여섯 달이 안 되는 첫 목표는 도중의 값이라 보지 않는다 */
function goalShort(flow: CashflowScenarios): number | null {
  const goal = flow.operating || !flow.goal || flow.goal.months < REVIEW_MONTHS ? undefined : flow.scenarios.find(item => item.key === "goal")?.volumes.at(-1);
  return goal && goal < flow.breakEven ? goal : null;
}
/** 준비 예산에 맞춰 월 고정비를 줄여 잡았다는 말 — 말없이 줄이면 보통 크기로도 된다고 읽힌다 */
const fittedNote = (flow: CashflowScenarios) => ((flow.proposed?.costFrom ?? 0) > flow.monthlyFixedCost ? ` 처음 어림한 크기(월 고정비 ${man(flow.proposed!.costFrom!)})로 하기에는 준비 예산이 모자라, 월 고정비 ${man(flow.monthlyFixedCost)}으로 줄여 잡았습니다.` : "");
/** 처음 어림한 월 고정비 — 예산에 맞춰 줄인 값이면 줄이기 전 값. '절반까지만 줄인다'는 늘 여기서 센다(두 번 줄여 반의 반이 되지 않게) */
const firstCost = (flow: CashflowScenarios) => Math.max(flow.proposed?.costFrom ?? 0, flow.monthlyFixedCost);
/** 가게를 빌릴 돈이 안 될 때 먼저 알아볼 자리 — cashflow-scenarios.ts ALTERNATIVE_SITES 의 첫 줄과 같은 자리. 그런 자리가 없는 업종(펜션 · 무인점)에는 말하지 않는다 */
const BORROWED = { food: "공유주방", beauty: "숍인숍이나 공유 미용실", lesson: "시간 단위로 빌리는 강의실이나 연습실", other: "" } as const;
export type PlanVerdict = { kind: "go" | "change"; lines: string[] };
/** misplaced: 말한 자리에서 신고가 안 될 수 있을 때의 문장(whole-plan-service.ts) — 숫자가 맞아도 이것부터 말한다 */
export function planVerdict(flow: CashflowScenarios, site?: SiteCost | null, misplaced = ""): PlanVerdict {
  const now = runningNow(flow);
  if (now) {
    const [sold, even, aim] = sideBySide([{ flow, monthly: now.volume, held: true }, { flow, monthly: flow.breakEven, held: true }, ...(now.goal ? [{ flow, monthly: now.goal.volume, held: true }] : [])]);
    const goal = now.goal ? [`목표까지는 ${aim}, 지금보다 한 달에 ${amount(now.goal.volume - now.volume, flow.unit)} 더 ${flow.terms.verb === "팔" ? "팔아야" : "늘려야"} 합니다.`] : [];
    return now.profit >= 0
      ? { kind: "go", lines: [`지금 판매(${sold})${flow.breakEven <= 0 ? "로" : now.volume === flow.breakEven ? "는 본전과 같아" : `는 본전(${even})을 넘어`} 한 달에 약 ${man(now.profit)}이 남습니다.`, ...goal] }
      : { kind: "change", lines: [`지금 판매(${sold})는 본전(${even})에 못 미쳐 한 달에 약 ${man(-now.profit)}이 모자랍니다.`, ...goal] };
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
    reasons.push(`${kept} 떼어 두면 자리와 시설에 쓸 돈은 ${man(room.limit, Math.floor)}입니다. ${cheapest(site)}${site.premiumUnknown ? "는" : "도"} ${entryName(site)}이 ${man(entry(site))}이라 ${left > 0 ? `공사와 장비에 ${man(left, Math.floor)}만 남습니다` : "빌리고 나면 남는 돈이 없습니다"}.${site.unpriced ? ` 보증금 ${man(site.unpriced)}인 자리도 찾았지만, 권리금이 얼마인지 먼저 물어봐야 합니다.` : ""}`);
  } else if (room && room.setup == null && onSite(flow) && !site && room.limit < flow.monthlyFixedCost * PLACE_MONTHS) {
    // 네일샵: 한도 244만 원으로 자리와 장비를 다 하라면서 '해 볼 만합니다'라고 했다 — 심사 세 번이 모두 짚었다
    reasons.push(`비상금과 ${flow.words.after} ${room.months}개월 동안 모자랄 돈을 떼어 두면 자리와 시설에 쓸 돈은 ${man(room.limit, Math.floor)}입니다. 보증금과 장비값을 함께 내기에는 빠듯합니다. 보증금이 적고 시설이 남은 자리라야 시작할 수 있습니다.`);
  }
  if (room && room.limit > 0 && rentOver(flow, site)) reasons.push(`${reasons.some(text => text.includes(cheapest(site!))) ? "그 자리는" : `${cheapest(site!)}${josa(cheapest(site!), "은", "는")}`} 월세만 ${man(site!.rent!)}이라 월 고정비 ${man(flow.monthlyFixedCost)} 안에 들어오지 않습니다.`);
  // 대표가 말한 목표를 다 채워도 본전이 안 되면, 되는 숫자라고 하지 않는다(2026-12-25 실제 AI: 목표 80가구 · 본전 91가구인데 '해 볼 만합니다')
  const goal = goalShort(flow);
  if (goal && !reasons.length) {
    const [most, even] = sideBySide([{ flow, monthly: goal, held: true }, { flow, monthly: flow.breakEven }]), aim = goalOver(flow) ? `할 수 있는 가장 많은 양인 ${most}` : `목표인 ${goalText(flow, most)}`;
    reasons.push(`${aim}${josa(aim, "을", "를")} 채워도 본전(${even})에 못 미쳐 한 달에 약 ${man(flow.monthlyFixedCost - goal * flow.contribution)}이 모자랍니다.`);
  }
  if (reasons.length) return { kind: "change", lines: ["지금 조건 그대로는 어렵습니다.", ...reasons, ...(misplaced ? [misplaced] : [])] };
  // 준비한 돈을 모르면 한도를 셀 수 없다 — 찾은 보증금과 먼저 견줘 보라고 한다
  const check = !room && site && onSite(flow) ? [`준비한 돈이 ${cheapest(site)}의 ${entryName(site)} ${man(entry(site))}과 ${flow.words.after} 모자랄 돈을 합친 것보다 많은지 먼저 세기`, ...(rentOver(flow, site) ? [`월세까지 모두 합쳐 매달 ${man(flow.monthlyFixedCost)} 안에 들어오는 자리 찾기`] : [])] : [];
  const sell = flow.breakEven <= 0 ? "" : `${volumeText(flow, flow.breakEven)} 이상 ${flow.terms.verb === "팔" ? "팔기" : flow.terms.verb === "성사시킬" ? "성사시키기" : "받기"}`;
  // 견줄 자리를 못 찾았으면 이 한도로 되는지 아직 모른다
  const unseen = room && room.setup == null && onSite(flow) && !site ? " 이 돈 안에 보증금과 공사비까지 들어오는 자리를 찾아야 시작할 수 있습니다. 그런 자리가 있는지는 아직 모릅니다." : "";
  // 권리금을 모르는 자리로 된다고만 하면, 그 권리금이 얼마든 된다는 말이 된다
  const asked = room && site?.premiumUnknown && onSite(flow) ? ` 찾은 자리의 권리금은 따로 확인해야 합니다. 보증금과 권리금을 더해 ${man(room.limit / 2, Math.floor)} 안쪽일 때만 계약합니다.` : "";
  // 우리가 제안한 월 고정비면 그 선도 조건이다 — 손님은 이 값을 말한 적이 없어, 조건으로 적지 않으면 무엇을 지켜야 되는 숫자인지 모른다
  const hold = flow.proposed?.cost && flow.monthlyFixedCost > 0 ? [`월 고정비를 ${man(flow.monthlyFixedCost)} 안으로 맞추기`] : [];
  const conditions = [...check, ...(sell ? [sell] : []), ...hold, ...(room ? [`${where}에 ${man(room.setup ?? room.limit, Math.floor)}까지만 쓰기`] : []), ...(room && room.months < REVIEW_MONTHS ? [`${flow.words.after} ${room.months}개월째에 계속할지 정하기`] : [])];
  return { kind: "go", lines: [...(misplaced ? [misplaced] : []), `이 숫자라면 해 볼 만합니다.${conditions.length ? ` 조건은 ${conditions.join(", ")}입니다.` : ""}${fittedNote(flow)}${unseen}${asked}`] };
}

/** 이 크기와 예산이면 그 자리로 되는가 — 목표는 따로 말한다 */
const fitsSite = (flow: CashflowScenarios, site: SiteCost) => { const free = { ...flow, goal: null }; return wouldWork(free, free, site); };
/** 이렇게 바꾸면 위 다섯 까닭이 모두 없어지는가 — planVerdict 와 같은 선으로 본다(규칙 시험이 둘을 견준다). 팔리는 양은 지금 셈 그대로 둔다('바꾸면 달라지는 값' 표와 같은 수) */
export function wouldWork(flow: CashflowScenarios, next: CashflowScenarios, site?: SiteCost | null): boolean {
  // 바꾼 값을 그대로 답했을 때의 결론도 '된다'여야 길이다 — 떼어 둘 달 수를 지금 조건으로만 세어, 답하면 다시 모자란다고 했다(치킨집 · 꽃집)
  return workable(flow, next, site) && (next === flow || workable(next, next, site));
}
function workable(flow: CashflowScenarios, next: CashflowScenarios, site?: SiteCost | null): boolean {
  if (flow.capacity && next.breakEven > flow.capacity.volume) return false;
  const now = moneyRoom(flow), room = now ? moneyRoom(flow, next, now.months) : null, goal = goalShort(flow);
  if (goal && next.breakEven > goal) return false;
  if (!room) return true;
  if (room.limit <= 0 || (room.setup != null && room.limit < room.setup) || rentOver(next, site)) return false;
  if (!onSite(flow) || room.setup != null) return true;
  return site ? entry(site) * 2 <= room.limit : room.limit >= next.monthlyFixedCost * PLACE_MONTHS;
}
/** 숫자를 바꾸는 길이면 바꾼 셈, 자리만 바꾸는 길이거나 길이 없으면 null */
export const changedOf = (flow: CashflowScenarios, way: Way | null): CashflowScenarios | null => (way && way.next !== flow ? way.next : null);
/** 바꾼 조건을 괄호에 적는 말 — 예산만 늘리는 길에 '판매가 50,000원, 월 고정비 180만 원'이라고 적어 무엇을 바꿨는지 안 보였다 */
const changedTo = (flow: CashflowScenarios, next: CashflowScenarios) => (next.budget != null && next.budget !== flow.budget ? `준비 예산 ${man(next.budget)}${next.monthlyFixedCost === flow.monthlyFixedCost ? "" : `, 월 고정비 ${man(next.monthlyFixedCost)}`}` : `판매가 ${won(next.unitPrice)}, 월 고정비 ${man(next.monthlyFixedCost)}`);
/** 결론이 '어렵습니다'일 때 권하는 길 — 표 · 글 · 화면이 모두 이것 하나를 쓴다 */
export const recommendedWay = (flow: CashflowScenarios, rebuild: MoneyRebuild, site?: SiteCost | null): Way | null => (planVerdict(flow, site).kind === "change" ? wayForward(flow, rebuild, site) : null);
/**
 * '어렵습니다'와 함께 오는 길 — 무엇을 얼마나 바꾸면 해 볼 만한 숫자가 되는지 작은 것부터 셈해 처음 되는 것 하나.
 * 2026-12-26 사장님: 계획서는 실제로 시작하게 만드는 글이다(현실적이되 용기를 준다). 셈으로 되는 것만 길이라고 말한다 — 안 되면 안 된다고 한다.
 */
export const WAY_PROFIT = 1_000_000;
export type Way = { label: string; next: CashflowScenarios; /** 목표를 채웠을 때 한 달에 남는 돈(목표를 모르거나 목표가 '흑자'면 null) */ profit: number | null; /** 이보다 싸게 들어갈 자리를 찾는 길 — 보증금과 권리금을 더한 값 */ place?: number; /** 찾은 자리로 시작하려면 있어야 하는 준비 예산과 그때의 셈 */ rich?: CashflowScenarios };
export function wayForward(flow: CashflowScenarios, rebuild: MoneyRebuild, site?: SiteCost | null): Way | null {
  if (flow.operating) return null;
  const cut = niceStep(flow.monthlyFixedCost), up = priceStep(flow.unitPrice), add = flow.budget ? niceStep(flow.budget) : 0;
  // 목표를 채워도 한 달에 1만 원 남는 조건은 길이 아니다(반찬: 고정비 30만 원만 줄이면 본전은 넘지만 80가구에 1만 원)
  const goal = /^흑자/.test(flow.goal?.label ?? "") ? null : atGoal(flow, rebuild), left = (next: CashflowScenarios) => (goal ? Math.round(goal.volume * next.contribution - next.monthlyFixedCost) : null);
  const pick = (label: string, next: CashflowScenarios | null, at = site): Way[] => (next && wouldWork(flow, next, at) && (left(next) ?? WAY_PROFIT) >= WAY_PROFIT ? [{ label, next, profit: left(next) }] : []);
  // 가격이나 예산을 바꾸면 우리가 짐작한 월 고정비도 다시 맞춘다. 줄어들면 그것도 해야 할 일이라 함께 말한다 — '가격을 500원 올리면'이라고만 하고 표에서는 월 고정비를 70만 원 줄였다
  const resized = (label: string, next: CashflowScenarios | null) => (next && next.monthlyFixedCost < flow.monthlyFixedCost ? `${label.replace(/면$/, "고")} 월 고정비를 ${man(flow.monthlyFixedCost - next.monthlyFixedCost)} 줄이면` : label);
  const change = (times: number): Way[] => {
    const less = cut * times, more = up * times, extra = add * times;
    const cutOk = cut > 0 && flow.monthlyFixedCost - less >= firstCost(flow) / 2, upOk = more <= flow.unitPrice * 0.4, addOk = add > 0 && extra <= flow.budget! / 2;
    const dearer = upOk ? rebuild({ unitPrice: flow.unitPrice + more, asAnswered: true }) : null, richer = addOk ? rebuild({ budgetAdd: extra }) : null;
    return [
      ...(cutOk ? pick(`월 고정비를 ${man(less)} 줄이면`, rebuild({ monthlyFixedCost: flow.monthlyFixedCost - less })) : []),
      ...pick(resized(`가격을 ${won(more)} 올리면`, dearer), dearer),
      ...(cutOk && upOk ? pick(`월 고정비를 ${man(less)} 줄이고 가격도 ${won(more)} 올리면`, rebuild({ monthlyFixedCost: flow.monthlyFixedCost - less, unitPrice: flow.unitPrice + more })) : []),
      ...pick(resized(`준비 예산을 ${man(extra)} 늘리면`, richer), richer),
    ];
  };
  // 찾은 자리가 비싸서 안 되는 것이면, 얼마 안쪽인 자리여야 하는지
  const cheaper = (): Way[] => {
    const richer = budgetFor(flow, rebuild, site), room = moneyRoom(flow), most = room && site && onSite(flow) && room.setup == null ? placeWithin(room.limit) : 0;
    return most >= flow.monthlyFixedCost ? pick(`보증금과 권리금을 더해 ${man(most)} 안쪽인 자리를 찾으면`, flow, { ...site!, deposit: most, premium: 0, rent: null }).map(way => ({ ...way, place: most, ...(richer ? { rich: richer } : {}) })) : [];
  };
  return [change(1), change(2), cheaper(), change(3), change(4)].flat()[0] ?? null;
}
/** 목표가 본전보다 작은 것만 문제인 사업 — 그대로 두고 WAY_PROFIT 이 남는 판매량(할 수 있는 양을 넘거나 다른 까닭이 있으면 null) */
function goalToWork(flow: CashflowScenarios, site?: SiteCost | null): number | null {
  const free = { ...flow, goal: null };
  if (!goalShort(flow) || goalOver(flow) || !wouldWork(free, free, site)) return null;
  const volume = Math.ceil((flow.monthlyFixedCost + WAY_PROFIT) / flow.contribution - 1e-9);
  return flow.capacity && volume > flow.capacity.volume ? null : volume;
}
/** 가격 · 고정비를 그대로 두고 시작하려면 준비 예산이 모두 얼마여야 하는지 — 100만 원씩 늘려 처음 되는 셈(지금의 세 배까지, 예산이 아주 적으면 월 고정비 스무 달치까지) */
export function budgetFor(flow: CashflowScenarios, rebuild: MoneyRebuild, site?: SiteCost | null): CashflowScenarios | null {
  if (flow.budget == null) return null;
  for (let add = 100 * MAN; flow.budget + add <= Math.max(flow.budget * 3, flow.monthlyFixedCost * 20); add += 100 * MAN) { const next = rebuild({ budgetAdd: add }); if (next && wouldWork(flow, next, site)) return next; }
  return null;
}
/** 바꾼 조건에서 목표를 채울 때 남는 돈 — 빠진 비용까지 넣은 값부터 좋은 쪽 값까지. 좋은 쪽 숫자 하나만 앞에 두면 믿고 움직인다(2026-12-26 7차 심사) */
function goalProfitText(flow: CashflowScenarios, next: CashflowScenarios, profit: number): string {
  const extra = costSteps(next)[1]?.extra, volume = (profit + next.monthlyFixedCost) / next.contribution, low = extra ? Math.round(volume * (next.contribution - extra) - next.monthlyFixedCost) : null, top = man(profit, Math.floor);
  return low != null && low >= 10 * MAN
    ? `그때 ${filled(flow)} 채우면 ${packed(flow) ? "포장값과 수수료" : "수수료와 아직 넣지 않은 비용"}에 따라 한 달에 ${man(low, Math.floor)}에서 ${top}이 남습니다.`
    : `그때 ${filled(flow)} 채우면 한 달에 많아야 ${top}이 남습니다(${beforeMissing(flow)}).`;
}
export function wayText(flow: CashflowScenarios, rebuild: MoneyRebuild, site?: SiteCost | null): string {
  if (flow.operating) return "";
  const way = wayForward(flow, rebuild, site);
  if (!way) {
    // 목표만 작은 사업(재방문 다섯 명)에 '크기를 줄이라'고 했다 — 가격도 고정비도 그대로 되는데 목표가 본전 아래였을 뿐이다(2026-12-26 4차 대조)
    const more = goalToWork(flow, site);
    if (more) return `길은 있습니다. 목표를 한 달 ${amount(more, flow.unit)}${hasFinal(flow.unit) ? "으로" : "로"} 올리면 해 볼 만한 숫자가 됩니다. 그때 한 달에 많아야 ${man(more * flow.contribution - flow.monthlyFixedCost, Math.floor)}이 남습니다(${beforeMissing(flow)}).`;
    // '크기를 줄여 다시 셈하라'고만 하고 얼마로 줄이면 되는지는 말하지 않았다(2026-12-26) — 셈해서 말한다. 절반으로 줄여도 안 되면 얼마를 모으면 되는지
    const size = sizeThatFits(firstCost(flow), rebuild), least = size ? null : leastBudget(firstCost(flow), rebuild), shared = onSite(flow) ? BORROWED[flow.shape.trade ?? "other"] : "";
    if (least) {
      // 함께 바꿔야 하는 목표와 자리까지 말한다 — 자리를 모른 채 센 1,400만 원만 말해, 그 돈을 모아 와도 찾은 자리로는 다시 안 됐다(독립 대조 4차)
      const goal = goalShort(least) ? ` 목표도 한 달 ${amount(least.breakEven, flow.unit)} 이상으로 올려야 합니다.` : "";
      const dear = site && onSite(flow) && !fitsSite(least, site) ? site : null, room = moneyRoom(least), most = dear && room && room.setup == null && entry(dear) * 2 > room.limit ? placeWithin(room.limit) : null, here = dear ? leastBudget(firstCost(flow), rebuild, dear) : null;
      const place = dear ? ` 그 돈으로는 ${most == null ? "" : `보증금과 권리금을 더해 ${man(most)} 안쪽이고 `}월세까지 모두 합쳐 매달 ${man(least.monthlyFixedCost)} 안에 드는 자리를 찾아야 합니다.${here ? ` 찾은 자리에서 그 크기로 시작하려면 모두 ${man(here.budget!)}이 있어야 합니다.${dear.premiumUnknown ? " 권리금이 있으면 그만큼 더 듭니다." : ""}` : ""}` : "";
      return `가격이나 고정비를 조금 바꾸는 것으로는 되지 않습니다. 월 고정비를 ${man(least.monthlyFixedCost)}까지 줄여 작게 시작해도 준비 예산이 모두 ${man(least.budget!)}은 있어야 합니다.${goal}${place} 그 돈을 모으기 전에는 ${onSite(flow) ? "자리 계약도 장비 구입도 하지 않습니다" : "장비나 물건을 미리 사 두지 않습니다"}.${shared ? ` 더 일찍 시작하려면 가게를 빌리지 않고 ${shared}처럼 빌려 쓰는 자리에서 드는 돈부터 알아봅니다.` : ""}`;
    }
    const rich = budgetFor(flow, rebuild, site), within = size && onSite(flow) ? moneyRoom(size) : null, most = within && within.setup == null ? placeWithin(within.limit) : null;
    // 지금보다 작고, 그대로 답하면 정말 될 때만 권한다 — 목표가 작아서 안 되는 200만 원짜리 사업에 '200만 원 안으로 맞추라'고 했다(독립 대조 3차)
    const smaller = size && size.monthlyFixedCost < flow.monthlyFixedCost && wouldWork(flow, size, most == null ? site : { deposit: most, rent: null, area: "" }) ? size : null;
    // 맨 끝 문장은 안 되는 까닭을 따라간다 — 자리값이 비싸서 안 되는데 '크기를 줄이라' · '가격을 다시 정하라'고 했다
    const free = { ...flow, goal: null }, firstFix = smaller ? "크기를 줄인 계획으로 다시 셈하는 것이"
      : flow.capacity && flow.breakEven > flow.capacity.volume ? "가격과 한 달에 팔 수 있는 양을 다시 정하는 것이"
        : rentOver(flow, site) ? "월세가 월 고정비 안에 드는 자리를 찾거나 월 고정비를 다시 정하는 것이"
          : site && onSite(flow) && !wouldWork(free, free, site) ? "처음에 드는 돈이 더 적은 자리를 찾는 것이"
            : "가격과 한 달에 팔 수 있는 양을 다시 정하는 것이";
    return `가격이나 고정비를 조금 바꾸는 것으로는 되지 않습니다. ${smaller ? `이 예산에 맞는 크기는 월 고정비를 모두 ${man(smaller.monthlyFixedCost)} 안으로${most == null ? "" : `, 보증금과 권리금은 더해서 ${man(most)} 안으로`} 맞추는 것입니다. ` : ""}${rich ? `${rich.monthlyFixedCost === flow.monthlyFixedCost ? "지금 크기로" : `월 고정비 ${man(rich.monthlyFixedCost)} 크기로`} 하려면 준비 예산이 모두 ${man(rich.budget!)}은 있어야 합니다. ` : ""}문을 열기 전에 알았으니, ${firstFix} 먼저입니다.`;
  }
  if (way.place != null) {
    // 찾은 자리의 삼분의 일 값인 자리를 찾으라고만 하면 막막하다 — 모두 얼마면 되는지를 함께 말한다(2026-12-26 심사)
    const small = `보증금과 권리금을 더해 ${man(way.place)} 안쪽인 자리`, why = ` ${man(way.place)}은 ${placeLabel(flow)}의 절반입니다. 찾은 자리 가운데는 아직 없어 더 찾아야 합니다.${flow.proposed?.cost || rentOver(flow, site) ? ` 월세까지 모두 합쳐 매달 ${man(flow.monthlyFixedCost)} 안에 들어와야 합니다.` : ""}`;
    // 권하는 길 하나를 먼저, 다른 길은 그다음 — '길은 둘입니다'로 열면 결론이 늦다(2026-12-26 7차 심사)
    return `길은 있습니다. ${small}를 찾아 작게 시작합니다.${why}${way.rich ? `${LAST_WAY}준비 예산을 모두 ${man(way.rich.budget!)}으로 ${way.rich.monthlyFixedCost === flow.monthlyFixedCost ? "늘려야 합니다" : `늘립니다. 그 돈이면 월 고정비 ${man(way.rich.monthlyFixedCost)} 크기로 시작할 수 있습니다`}.` : ""}`;
  }
  const sized = way.next.monthlyFixedCost > flow.monthlyFixedCost ? ` 그때 월 고정비는 ${man(way.next.monthlyFixedCost)}까지 쓸 수 있습니다.` : "";
  return `길은 있습니다. ${way.label} 해 볼 만한 숫자가 됩니다.${sized}${way.rich && site?.premiumUnknown ? " 권리금이 있으면 그만큼 더 듭니다." : ""}${way.profit == null ? "" : ` ${goalProfitText(flow, way.next, way.profit)}`}`;
}
/** 작게 시작하는 길이 끝내 안 될 때의 다른 길이 시작되는 말 — 앞에 줄인 까닭이 끼어도 무엇이 없다는 말인지 알게 적는다 */
const LAST_WAY = " 그런 자리가 끝내 없으면 ";
/** 문서 맨 앞에 그대로 옮기는 결론 — 되는 길이 있으면 길부터, 그다음에 지금 조건이 왜 어려운지. '어렵습니다'로 시작하면 덮어 버린다(2026-12-26 심사) */
export function conclusion(flow: CashflowScenarios, rebuild: MoneyRebuild, verdict: PlanVerdict, site?: SiteCost | null): string {
  const way = verdict.kind === "change" ? wayText(flow, rebuild, site) : "";
  // 줄여 잡은 크기로 말하는 결론이면 '된다'가 아니어도 줄였다고 말한다('해 볼 만합니다'에는 planVerdict 가 이미 붙였다)
  const note = verdict.kind === "change" ? fittedNote(flow).trim() : "";
  // 줄인 까닭은 줄인 크기를 말한 바로 뒤에 — 더 큰 예산 이야기 뒤에 붙이면 250만 원 → 200만 원으로 숫자가 되돌아가 읽힌다(2026-12-29 화면 점검)
  const small = note && way.includes(LAST_WAY) ? way.replace(LAST_WAY, () => ` ${note}${LAST_WAY}`) : [way, note].filter(Boolean).join(" ");
  return [...(/^길은 /.test(way) ? [small, ...verdict.lines] : [...verdict.lines, note, way])].filter(Boolean).join(" ");
}

/** 가격을 올리라고 권한 값이 빠진 비용까지 감당하는지 — 반찬: 65,000원이면 본전 76가구라 권했는데 용기와 수수료를 넣으면 100가구가 넘었다(2026-12-26 심사) */
function raisedLine(flow: CashflowScenarios, rebuild: MoneyRebuild, steps: ReturnType<typeof costSteps>): string {
  const up = priceStep(flow.unitPrice), next = rebuild({ unitPrice: flow.unitPrice + up }), extra = steps[1]?.extra;
  if (flow.operating || !next || !extra || !(next.contribution > extra)) return "";
  return `가격을 ${won(up)} 올려도 한 ${flow.unit}당 비용이 ${won(extra)} 더 들면: 본전 ${volumeText(flow, Math.ceil(flow.monthlyFixedCost / (next.contribution - extra) - 1e-9))}. 가격을 권할 때 빠진 비용까지 감당하는지 함께 말함`;
}

/** 글을 쓰는 AI 에게 넘기는 계산 결과 — 결론 숫자만, 만 원 단위로. 이 목록 밖의 금액은 저장 전에 걸린다(document-quality.ts) */
export function moneyFacts(flow: CashflowScenarios, rebuild: MoneyRebuild, verdict: PlanVerdict, site?: SiteCost | null): string {
  const place = site && onSite(flow) && !flow.operating ? site : null, way = verdict.kind === "change" ? wayForward(flow, rebuild, place) : null, next = changedOf(flow, way);
  // 권하는 조건이 있으면 문서 전체를 그 조건 하나로 쓴다 — 2026-12-26 심사 세 편: '권하는 값은 71,000원인데 표와 글은 59,000원'
  const base = next ?? flow, { unit } = flow, period = countPeriod(base), room = moneyRoom(flow), at = room && next ? moneyRoom(flow, next, room.months) : room;
  const regulars = regularsMain(base.breakEven, base.shape.cycle), traffic = way?.place != null ? "" : trafficLine(base), totals = splitTotals(flow, next), paces = profitByPace(base);
  const targets = profitTargets(base).filter(row => row.profit > 0), split = budgetSplit(flow, next), pieces = splitShown(split, base.budget ?? 0), prices = priceOptions(flow, rebuild, next), steps = flow.operating ? [] : costSteps(base);
  const change = `${onSite(flow) ? "가격·자리·시간" : "가격·판매 방법·시간"} 가운데 하나를 바꿈`;
  const now = runningNow(flow), changes = way ? [] : whatIf(flow, rebuild).slice(1);
  // 보증금은 자리와 시설에 쓸 돈 안에 있다 — 늘어난 한도만 말하면 해결된 것처럼 읽힌다(2026-12-25 비교: '1,741만 원'에서 보증금을 빼면 741만 원)
  const afterDeposit = (limit: number | null) => (place && limit != null && limit > entry(place) ? `(${picked(place)}의 ${entryName(place)}을 빼면 공사와 장비에 ${man(limit - entry(place), Math.floor)})` : "");
  const cases = bankCases(flow, next), best = cases.find(item => item.key !== "careful"), goal = next ? atGoal(flow, rebuild) : null;
  /*
   * 계속 · 바꿈의 선은 그달의 목표와 같은 수다 — 둘째 달 목표(본전보다 많으면 본전)를 채우면 계속, 첫 달 목표에도 못 미치면 바꾼다.
   * 예전엔 본전에 가까우면 계속이라고 해서, 둘째 달 목표가 하루 35잔인데 51잔이 아니면 바꾸라는 말이 됐다(2026-12-26 심사 세 편 모두).
   */
  // 본전이 한두 명인 사업은 둘째 달 목표가 0이라 '한 명도 없음 이상이면 계속'이 됐다 — 적어도 하나는 있어야 계속이다
  const second = Math.min(best?.volumes[1] ?? base.decision.go, base.decision.go), keep = Math.max(1, second), low = Math.min(best?.volumes[0] ?? base.decision.floor, keep), [keepText, lowText] = sideBySide([{ flow: base, monthly: keep }, { flow: base, monthly: low }], volumeText), lossAtKeep = base.monthlyFixedCost - (period && !keepText.startsWith("한 달") ? breakEvenPer(keep, period.days) * period.days : keep) * base.contribution;
  const short = way ? null : goalShort(flow), reach = short ? [...changes.filter(row => row.breakEven <= short).map(row => row.label), ...prices.filter(item => item.price > flow.unitPrice && item.breakEven <= short).map(item => `가격을 ${won(item.price)}으로 하면`)] : [];
  const keepLine = !flow.operating && flow.breakEven <= 0
    ? `계속할지 정하는 선: 매달 나가는 돈이 없어 본전선이 없음. ${flow.words.after} 8주 동안 한 달에 남은 돈이 들인 시간만큼 되는지 보고, 모자라면 ${change}`
    : now
    ? `계속할지 정하는 선: 매달 판매를 세어 지금(한 달 ${amount(now.volume, unit)})보다 늘면 하던 방법을 이어 가고, 두 달 동안 늘지 않으면 방법을 바꿈, 본전(한 달 ${amount(flow.breakEven, unit)}) 아래로 내려가면 새로 돈 쓰는 일을 멈추고 매달 나가는 돈부터 줄임`
    : flow.operating
      ? `계속할지 정하는 선: 지난달 판매를 먼저 세어 적고, 그보다 두 달 동안 늘지 않으면 방법을 바꿈, 본전(한 달 ${amount(flow.breakEven, unit)}) 아래면 매달 나가는 돈부터 줄임`
      : `계속할지 정하는 선: ${flow.words.after} 8주가 지났을 때 ${keepText} 이상이면 계속${second >= 1 ? "(둘째 달 목표와 같은 수)" : ""}, ${low < keep ? `${low > 0 ? `${lowText}보다 적으면` : `한 ${unit}도 없으면`} 새로 돈 쓰는 일을 멈추고 ${change}${keep - low > 1 || low > 0 ? ", 그 사이면 하던 방법에서 한 가지만 고치고 4주를 더 봄" : ""}` : `그보다 적으면 ${change}`}${lossAtKeep >= MAN ? `. 계속하더라도 본전 전이라 그달에 약 ${man(lossAtKeep)}이 빠지는 것은 함께 말함` : ""}${room ? `. 통장이 비상금 ${man(base.stopReserve!)}에 닿으면 멈추고 다시 정함` : ""}`;
  const left = (one: CashflowScenarios) => { const profit = Math.round(goal!.volume * one.contribution - one.monthlyFixedCost); return Math.abs(profit) < MAN ? "거의 없음" : profit < 0 ? `${man(-profit, Math.ceil)} 모자람` : man(profit, Math.floor); };
  // 매달 나가는 돈이 없으면 본전 판매량은 0이다 — 본전을 말하는 줄은 모두 뜻이 없어 빼고, 가격은 한 건에 남는 돈으로 견준다
  const none = base.breakEven <= 0, priced = sideBySide(prices.map(item => ({ flow: base, monthly: item.breakEven })), volumeText), changed = sideBySide([...changes, flow].map(row => ({ flow, monthly: row.breakEven })), volumeText);
  return [
    `결론: ${conclusion(flow, rebuild, verdict, place)}`,
    next ? `이 문서의 조건: 결론이 권한 대로 바꾼 조건 하나로 끝까지 씀. 아래는 모두 바꾼 조건의 값. 지금 조건은 판매가 ${won(flow.unitPrice)}, 월 고정비 ${man(flow.monthlyFixedCost)}, ${next.budget !== flow.budget && flow.budget ? `준비 예산 ${man(flow.budget)}, ` : ""}본전 ${volumeText(flow, flow.breakEven)}이고, 견주어야 할 때 한 번만 씀` : "",
    `한 ${unit}: 판매가 ${won(base.unitPrice)}${base.unitPrice === flow.unitPrice ? "" : "(제안)"}, 비용 ${won(unitCostOf(base))}${base.vat ? `, 부가세 ${won(base.vat)}` : ""}, 실제 남는 돈 ${won(base.contribution)}`,
    `월 고정비: ${won(base.monthlyFixedCost)}${base.monthlyFixedCost === flow.monthlyFixedCost ? flow.proposed?.cost ? `(제안. 대표가 아직 정하지 않은 값이라 우리가 ${flow.proposed.costFrom ? "준비 예산에 맞춰 " : ""}잡은 것으로 말함)` : "" : base.monthlyFixedCost > flow.monthlyFixedCost ? "(제안, 바꾼 조건에 맞춰 다시 잡은 값). 월세, 관리비, 전기, 빌리는 값, 보험료를 모두 더해 이 안에 들어와야 함" : `(제안, ${flow.proposed?.costFrom ? "준비 예산에 맞춰 잡은" : flow.proposed?.cost ? "처음 어림한" : "지금 생각하신"} 값에서 ${man(flow.monthlyFixedCost - base.monthlyFixedCost)} 줄임). 월세, 관리비, 전기, 빌리는 값, 보험료를 모두 더해 이 안에 들어와야 함. 어디서 줄일지 한 번 말함`}`,
    fittedNote(flow) ? base.monthlyFixedCost > flow.monthlyFixedCost ? `월 고정비를 맞춘 까닭: 지금 준비 예산으로는 ${man(flow.monthlyFixedCost)}으로 줄여 잡아야 하지만, 바꾼 조건이면 ${man(base.monthlyFixedCost)}까지 쓸 수 있음` : `월 고정비를 맞춘 까닭: 처음에는 매달 ${man(flow.proposed!.costFrom!)}이 드는 크기로 어림했지만, 준비 예산에 맞춰 ${man(flow.monthlyFixedCost)}으로 줄여 잡음. 직원 없이 작게 시작하고 손님이 늘면 키우는 계획으로 씀` : "",
    totals.first ? `처음 쓸 돈 나누기: 나눌 돈 ${man(totals.first, Math.floor)}. '비용' 장의 표에서 항목마다 몫을 제안하고, 더하면 꼭 이 값` : "",
    totals.monthly && !flow.operating ? `월 고정비 맞추기: 나눌 돈 ${man(totals.monthly, Math.floor)}. '비용' 장의 표에서 항목마다 몫을 제안하고, 더하면 꼭 이 값` : "",
    !flow.operating && flow.shape.trade === "food" && !onSite(flow) ? "만들 곳: 음식을 직접 만들어 팔면 영업 신고가 된 주방(공유주방이나 작은 상가)이 있어야 함. 그 보증금은 장비와 첫 준비에 쓸 돈에서, 이용료나 월세는 월 고정비에서 냄. <found>에 자리 값이 있으면 이 돈으로 되는지 견주어 씀" : "",
    place && !place.premium ? "권리금: 위 보증금에 들어 있지 않음. 찾은 자리에 권리금이 있으면 그만큼 더 드니 계약 전에 물어봐야 함" : "",
    way?.place != null ? `보증금과 권리금을 더해 ${man(way.place)} 안쪽인 자리: 자리와 시설에 쓸 돈의 절반까지만 들어갈 때 쓰고 나머지로 공사와 장비를 하려는 값. 찾은 자리 가운데는 없으니, 2층이나 골목 안, 다른 가게 한쪽을 빌리는 방식처럼 보증금이 적은 자리를 누구에게 물어볼지 씀. 이런 자리에 큰길의 유동 인구를 요구하지 않음` : "",
    way?.rich ? `준비 예산 ${man(way.rich.budget!)}의 까닭: ${way.rich.monthlyFixedCost === flow.monthlyFixedCost ? "" : `월 고정비 ${man(way.rich.monthlyFixedCost)} 크기로 시작할 때, `}찾은 자리의 ${entryName(place!)} ${man(entry(place!))}과 공사 · 장비에 쓸 같은 만큼의 돈, 비상금, 처음에 모자랄 돈을 모두 더한 값. <found>의 공사와 장비 값이 이보다 크면 더 듦` : "",
    place?.rent && place.rent < base.monthlyFixedCost ? `월세를 낸 뒤 남는 고정비: 찾은 자리의 월세 ${man(place.rent)}을 내면 월 고정비에서 ${man(base.monthlyFixedCost - place.rent)}이 남음. 관리비, 전기·수도, 장비 빌리는 값, 보험료를 모두 여기서 냄` : "",
    none ? `본전: 매달 나가는 돈이 없어 한 ${unit}부터 남음. 본전 판매량을 셈하거나 표로 만들지 않음` : `본전(이익 0원, 대표가 가져가는 돈도 0원): 한 달 ${amount(base.breakEven, unit)}${period ? `, ${period.label} ${each(period, base.breakEven)}${unit}` : ""}`,
    targets.length ? `남길 돈별 판매: ${targets.map(row => `${man(row.profit)}이면 ${volumeText(base, row.volume)}${row.possible ? "" : "(지금 할 수 있는 양을 넘음)"}`).join(", ")}` : "",
    paces.length ? `그만큼 팔 때 한 달에 남는 돈: ${paces.map(row => `${period!.label} ${num(row.each)}${unit}${hasFinal(unit) ? "이면" : "면"} ${Math.abs(row.profit) < MAN ? "거의 없음" : row.profit < 0 ? `${man(-row.profit, Math.ceil)} 모자람` : man(row.profit, Math.floor)}`).join(", ")}` : "",
    goal ? `목표를 채웠을 때 한 달에 남는 돈: ${goalOver(flow) ? "할 수 있는 가장 많은 양" : "목표"} ${sideBySide([{ flow, monthly: goal.volume, held: true }])[0]}${hasFinal(flow.unit) ? "이면" : "면"} ${left(base)}(지금 조건이면 ${left(flow)})` : "",
    way?.profit != null && goal && period?.label === "하루" ? `시간표가 담을 양: ${shortVolume(flow, goal.volume)}을 채우려면 하루 ${num(Math.ceil(goal.volume / period.days - 1e-9))}${unit}까지 할 수 있는 시간표여야 함${goal.volume / period.days < 10 ? `(날마다 다 차지는 않아 평균은 ${mean(period, goal.volume)}${unit})` : ""}. 결론이 이 양을 채웠을 때의 돈을 말하므로 시간표를 이보다 적게 짜지 않음` : "",
    flow.capacity ? `할 수 있는 양: 한 달 ${amount(flow.capacity.volume, unit)}(${flow.capacity.note})` : "",
    flow.shape.cycle === "enroll" || none ? "" : `단골로 본전을 채운다면: ${amount(regulars.people, "명")}(${regulars.assumption})`,
    traffic ? `본전에 필요한 ${flow.online ? "방문" : "유동 인구"}: ${traffic}` : "",
    split.length ? `가진 돈 나누기: ${split.filter(row => row.amount >= 0).map(row => `${row.label} ${pieces.get(row.label)}`).join(" + ")}${split.filter(row => row.amount < 0).map(row => ` - ${row.label} ${pieces.get(row.label)!.replace(" 모자람", "")}`).join("")} = 준비 예산 ${man(base.budget!)}${next && at ? afterDeposit(at.limit) : ""}` : "",
    ...(none ? [] : changes).map((row, at) => `${row.label}: 본전 ${changed[at]}${row.label.startsWith("가격을") ? " (처음에 쓸 돈은 늘지 않고, 값을 올린 만큼 손님이 줄 수 있음)" : row.limit == null ? "" : `, ${placeLabel(flow)} ${row.limit <= 0 ? "없음" : man(row.limit, Math.floor)}${afterDeposit(row.limit)}`}`),
    !flow.operating && best && best.volumes[2] > 0 ? `첫 석 달에 잘 되면(가정): ${best.volumes.slice(0, 3).map((volume, i) => `${i + 1}개월째 한 달 ${amount(volume, unit)}${period && volume / period.days >= 1 ? `(${period.label} 평균 ${mean(period, volume)}${unit})` : ""}`).join(", ")}. 주마다 정하는 판매 목표는 이보다 높게 잡지 않음` : "",
    short ? `목표로도 본전에 닿는 것: ${reach.length ? reach.join(", ") : "하나만 바꿔서는 없음"}` : "",
    !way && atGoalText(flow, rebuild) ? `${atGoalText(flow, rebuild)} 가격이나 고정비를 바꾸라고 할 때 이 남는 돈을 함께 말하고, 본전을 넘는 것만으로 되는 숫자라고 하지 않음` : "",
    !flow.operating && !none ? `달마다 돈이 남기 시작하는 때(가정): ${cases.map(item => { const month = item.net.findIndex(value => value > 0); return `${item.label} ${month < 0 ? "12개월 안에는 안 됨" : `${month + 1}개월째`}`; }).join(", ")}. 대표가 언제까지 흑자라고 목표를 말했으면 이 값으로 답함` : "",
    steps.length && !none ? `한 ${unit}당 비용이 더 들면: ${sideBySide(steps.map(step => ({ flow: base, monthly: step.volume }))).map((text, i) => `${won(steps[i].extra)}이면 본전 ${text}`).join(", ")}. 비용에 빠진 것이 있다고 말할 때 이 값을 함께 쓰고, <found>에 용기나 수수료 값이 있으면 그 값에 가까운 줄을 고름` : "",
    way || none ? "" : raisedLine(flow, rebuild, steps),
    newcomerLine(base) ? `${newcomerLine(base)} 매달 볼 숫자에 이 비율을 넣음` : "",
    none && prices.length ? `가격을 바꾸면(한 ${unit}당 비용은 같다고 볼 때): ${prices.map(item => `${won(item.price)}이면 한 ${unit}에 ${won(rebuild({ unitPrice: item.price })!.contribution)} 남음`).join(", ")}` : prices.length ? `가격을 바꾸면(한 ${unit}당 비용${next ? `은 같고 월 고정비가 ${man(base.monthlyFixedCost)}이라고` : "은 같다고"} 볼 때): ${prices.map((item, at) => `${won(item.price)}${next && item.price === flow.unitPrice && item.price !== base.unitPrice ? "(지금)" : ""}이면 본전 ${priced[at]}`).join(", ")}${next && next.monthlyFixedCost !== flow.monthlyFixedCost ? `. 가격 표를 만들면 표 바로 위에 '월 고정비 ${man(base.monthlyFixedCost)}일 때'라고 적음(지금 고정비의 본전과 다른 값이라)` : ""}` : "",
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
