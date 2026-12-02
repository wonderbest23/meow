import { withEul } from "../josa";
import type { CoachField } from "./coach";
import { DEFAULT_DAYS_PER_MONTH, monthDaysFromFields } from "./operating-days";
import { parseWonAmount, rangeLowerText, rangeUpperText } from "./answer-number";

export type FeasibilityCheck = {
  code: "startup-budget" | "unit-margin" | "workload";
  status: "unknown" | "attention" | "within-inputs";
  detail: string;
  inputs: CoachField[];
};

const KOREAN_DIGITS: Record<string, number> = { 영: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
const KOREAN_SMALL_UNITS: Record<string, number> = { 십: 10, 백: 100, 천: 1000 };
const KOREAN_BIG_UNITS: Record<string, number> = { 만: 10_000, 억: 100_000_000 };
/** 한글로 쓴 금액("백오십", "삼천오백", "이천만", "만오천")을 숫자로 — 손님 메모·답에 흔하다(실제 AI 시험 2026-10-21). 한글 숫자가 아니면 undefined */
export function koreanNumberWords(text: string): number | undefined {
  if (!/^[영일이삼사오육칠팔구십백천만억]+$/.test(text)) return undefined;
  let total = 0, section = 0, digit: number | null = null;
  for (const ch of text) {
    if (ch in KOREAN_DIGITS) { if (digit !== null) return undefined; digit = KOREAN_DIGITS[ch]; }
    else if (ch in KOREAN_SMALL_UNITS) { section += (digit ?? 1) * KOREAN_SMALL_UNITS[ch]; digit = null; }
    else { const big = KOREAN_BIG_UNITS[ch]; total += (section + (digit ?? 0) || 1) * big; section = 0; digit = null; }
  }
  return total + section + (digit ?? 0);
}

export function coachAmount(value: string | undefined): number | undefined {
  // '약 3,500원쯤', '삼천오백 원 정도'처럼 어림 표현은 떼고 읽는다. 금액이 둘 이상인 글('소짜 삼만오천 대짜 오만')은 그대로 읽지 않는다.
  let normalized = value?.replace(/\s/g, "").replace(/^약/, "").replace(/(쯤|정도|가량|내외|선)$/, "") ?? "";
  const words = normalized.match(/^([영일이삼사오육칠팔구십백천만억]+)(원)?$/);
  const spoken = words ? koreanNumberWords(words[1]) : undefined;
  // '월세 백오십'은 보통 150만 원이라는 뜻이다 — 1,000보다 작은 한글 숫자에 '원'이 없으면 단위를 알 수 없어 읽지 않는다
  if (spoken !== undefined && (spoken >= 1000 || words?.[2])) normalized = String(spoken);
  else if (spoken !== undefined) return undefined;
  // '2만5천원'·'1억5천만원' 같은 겹친 단위와 '4.500'(천 단위 점)까지 공용 규칙으로 읽는다
  return parseWonAmount(normalized);
}

/** 범위로 남긴 금액('20~30만원')은 적은 쪽으로 읽는다 — 예산을 크게 잡으면 현금 계산이 느슨해진다. 범위가 아니면 coachAmount와 같다. */
export function coachAmountLower(value: string | undefined): number | undefined {
  /* 끝이 열린 범위 칩 — '1억원 이상'은 그 값, '100만원 미만'은 범위 가운데(금액 칩과 같은 규칙, intake-core amountRangeAnswer). 0원으로 읽으면 예산이 없는 사업처럼 계산된다 */
  const open = value?.replace(/\s+/g, "").match(/^(.+?)(미만|이하|이상|초과|넘게)$/);
  if (open && !/[~～〜–]/.test(open[1])) {
    const amount = coachAmount(open[1]);
    return amount == null ? undefined : /미만|이하/.test(open[2]) ? Math.round(amount / 2) : amount;
  }
  const lower = rangeLowerText(value);
  return coachAmount(lower ?? value);
}

/** 범위로 답한 금액의 위쪽('1,000만~3,000만 원' → 30,000,000). 범위가 아니거나 위쪽이 아래쪽보다 크지 않으면 undefined */
export function coachAmountUpper(value: string | undefined): number | undefined {
  const upper = rangeUpperText(value);
  if (!upper) return undefined;
  const high = coachAmount(upper), low = coachAmountLower(value);
  return high != null && low != null && high > low ? high : undefined;
}

/** 처리량 답변("대표자 혼자 / 하루 20건")을 월 판매량으로 환산한다. 하루는 한 달 영업일(기본 월 26일 — operating-days.ts), 일주일은 4.3주 가정이며 기간이 없으면 환산하지 않는다. */
export function monthlyVolumeFromCapacity(text: string | null | undefined, monthDays = DEFAULT_DAYS_PER_MONTH): { volume: number; unit: string; note: string; count: number; period: "하루" | "일주일" | "한 달" } | null {
  // '주 40개' · '월 40명' · '매주 8건'처럼 줄여 적은 기간도 읽는다 — 예전엔 '하루·일주일·한 달'만 읽어 처리량 상한과 작업량 검사가 빠졌다(2026-11-25 0원 점검: 캔들 목표가 처리량을 넘어도 그대로 계산)
  const match = text?.match(/(?<![가-힣])(하루|매일|일주일|한 주|매주|주|한 달|매달|월)\s*([\d,]+)\s*([가-힣·]*)/);
  if (!match) return null;
  const count = Number(match[2].replace(/,/g, ""));
  if (!Number.isFinite(count) || count < 0) return null;
  const period = ["하루", "매일"].includes(match[1]) ? "하루" : ["일주일", "한 주", "매주", "주"].includes(match[1]) ? "일주일" : "한 달";
  const factor = period === "하루" ? monthDays : period === "일주일" ? 4.3 : 1, unit = match[3] || "건", volume = Math.round(count * factor);
  const shown = (n: number) => n.toLocaleString("ko-KR");
  return { volume, unit, count, period, note: period === "한 달" ? `월 ${shown(count)}${unit} 감당 기준` : `${period} ${shown(count)}${unit} × ${period === "하루" ? `월 ${monthDays}일 영업` : "월 4.3주"} = 월 ${shown(volume)}${unit}` };
}

/** These are arithmetic checks on supplied/proposed inputs, not a business viability score. */
export function checkCoachFeasibility(fields: CoachField[], options: { operating?: boolean } = {}): FeasibilityCheck[] {
  const map = new Map(fields.map(f => [f.key, f]));
  const money = (key: CoachField["key"]) => coachAmount(map.get(key)?.value);
  const inputs = (...keys: CoachField["key"][]) => keys.flatMap(key => map.has(key) ? [map.get(key)!] : []);
  const format = (n: number) => new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 }).format(n);
  const quantity = (key: CoachField["key"], pattern: RegExp) => {
    const text = map.get(key)?.value;
    const match = (rangeLowerText(text) ?? text)?.replace(/\s|,/g, "").match(pattern);
    const value = match ? Number(match[1]) : NaN;
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  };
  // 예산은 범위('20~30만원')면 적은 쪽으로 비교한다
  const budget = coachAmountLower(map.get("budget")?.value), setup = money("setupCost"), price = money("price"), unit = money("unitCost"), fixed = money("cost");
  const volume = quantity("volume", /^(\d+(?:\.\d+)?)$/);
  const hours = quantity("hoursPerWeek", /^(?:주)?(\d+(?:\.\d+)?)(?:시간)?$/);
  const minutes = quantity("minutesPerSale", /^(?:건당)?(\d+(?:\.\d+)?)(?:분)?$/);
  const budgetCheck: FeasibilityCheck = {
    code: "startup-budget", inputs: inputs("budget", "setupCost"), status: "unknown",
    detail: "초기 지출과 예산이 함께 정해지면 비교합니다. 미입력 비용을 0원으로 보지 않습니다.",
  };
  if (options.operating) {
    // 이미 영업 중인 가게의 예산은 '새로 해 볼 일에 쓸 돈'이다(#435) — 창업 준비 예산처럼 월 고정비 몇 달분인지로 '시작 규모를 작게' 판단하지 않는다(2026-11-25 0원 점검)
    budgetCheck.inputs = inputs("budget");
    budgetCheck.detail = budget != null
      ? `개선에 쓸 예산은 ${format(budget)}원입니다. 이미 영업 중인 가게라, 새로 해 볼 일의 비용이 이 안에 드는지와 그 돈이 돌아오는 판매량으로 봅니다.`
      : "개선에 쓸 예산이 정해지면 새로 해 볼 일의 비용과 비교합니다. 미입력 비용을 0원으로 보지 않습니다.";
  } else if (budget != null && setup == null && fixed != null && fixed > 0) {
    // 초기 지출을 묻지 않는 흐름에서도 예산이 쓰이도록: 매출이 늦게 붙는 동안 월 고정비를 몇 달 버틸 수 있는지 본다.
    const reserve = fixed * 3, months = budget / fixed;
    budgetCheck.inputs = inputs("budget", "cost");
    budgetCheck.status = budget < reserve ? "attention" : "within-inputs";
    budgetCheck.detail = budget < reserve
      ? `준비 예산은 월 고정비 약 ${format(months)}개월분입니다. 매출이 자리 잡기 전 3개월분(${format(reserve)}원)에 못 미치므로, 고정비를 줄이거나 시작 규모를 작게 잡는 안이 필요합니다. 초기 지출은 따로 확인해야 합니다.`
      : `준비 예산은 월 고정비 약 ${format(months)}개월분으로, 3개월분(${format(reserve)}원) 이상입니다. 초기 지출(장비·인테리어 등)은 이 비교에 들어 있지 않습니다.`;
  } else if (budget != null && setup != null) {
    budgetCheck.status = setup > budget ? "attention" : "within-inputs";
    budgetCheck.detail = setup > budget ? `입력한 초기 지출이 예산보다 ${format(setup - budget)}원 많습니다. 시작 범위를 줄이거나 추가 자금 조건을 따로 정해야 합니다.` : "입력한 초기 지출은 예산 이내입니다. 이후 운영비까지 확보됐다는 뜻은 아닙니다.";
  }
  const marginCheck: FeasibilityCheck = {
    code: "unit-margin", inputs: inputs("price", "unitCost"), status: "unknown",
    detail: "같은 상품의 판매가와 건당 변동비가 정해지면 비교합니다. 세금·월 고정비는 별도입니다.",
  };
  if (price != null && unit != null) {
    marginCheck.status = price <= unit ? "attention" : "within-inputs";
    marginCheck.detail = `입력값 기준 건당 판매가에서 변동비를 뺀 금액은 ${format(price - unit)}원입니다. ${price <= unit ? "월 고정비를 충당할 금액이 남지 않아 가격·제공 범위를 조정할 필요가 있습니다." : "월 고정비·세금 차감 전이며 실제 이익을 보장하지 않습니다."}`;
  }
  const workloadCheck: FeasibilityCheck = {
    code: "workload", inputs: inputs("volume", "hoursPerWeek", "minutesPerSale"), status: "unknown",
    detail: "주당 가능 시간·건당 작업시간·월 판매량이 함께 정해지면 비교합니다. 숫자가 없으면 가능하다고 단정하지 않습니다.",
  };
  if (hours != null && hours > 168) {
    workloadCheck.status = "attention";
    workloadCheck.detail = "주당 가능 시간이 일주일 전체 시간인 168시간을 넘습니다. 시간의 단위를 확인해야 하며 이 값으로 작업 가능량을 판단하지 않습니다.";
  } else if (volume == null && minutes == null && hours != null && hours > 0) {
    // 건당 작업시간을 묻지 않는 흐름: 처리량(월 환산)과 주당 가능 시간으로 1건에 쓸 수 있는 평균 시간을 보여 준다(판단이 아니라 기준값).
    const capacity = monthlyVolumeFromCapacity(map.get("capacity")?.value, monthDaysFromFields(fields));
    if (capacity && capacity.volume > 0) {
      const perSale = hours * 52 / 12 * 60 / capacity.volume;
      workloadCheck.inputs = inputs("hoursPerWeek", "capacity");
      // 2026-10-10 진단: '포함 전'이 장마다 다르게 읽혔다 — 이 값은 주당 시간 전부를 처리량으로 나눈 것이라 판매·정리 시간까지 들어 있다
      workloadCheck.detail = `주 ${format(hours)}시간을 모두 쓴다고 보면 처리량 월 ${format(capacity.volume)}${capacity.unit}의 1${capacity.unit}에 쓸 수 있는 시간은 평균 ${format(perSale)}분입니다. 이 시간 안에 만들기뿐 아니라 판매·정리·장보기까지 들어가야 하므로, 만드는 데 쓸 시간은 이보다 짧습니다. 실제로 ${withEul(`1${capacity.unit}`)} 만드는 시간을 재서 비교합니다.`;
    }
  } else if (volume != null && hours != null && minutes != null && Number.isSafeInteger(volume * minutes)) {
    const required = volume * minutes / 60, available = hours * 52 / 12;
    workloadCheck.status = required > available ? "attention" : "within-inputs";
    workloadCheck.detail = `월 작업시간 ${format(required)}시간 / 월평균 가능 시간 ${format(available)}시간(주당 시간 × 52 ÷ 12 가정). ${required > available ? "작업시간이 초과하므로 수량이나 제공 범위를 줄이는 안이 필요합니다." : "계산상 범위 이내입니다. 영업·관리·휴무 시간이 별도라면 추가 반영해야 합니다."}`;
  }
  return [budgetCheck, marginCheck, workloadCheck];
}
