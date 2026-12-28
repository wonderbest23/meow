import type { CoachField, CoachState } from "./coach";

export const COACH_FIELD_LABELS: Record<CoachField["key"], string> = {
  business: "사업 소개", customer: "주요 고객", offer: "제공할 상품", price: "판매 가격",
  budget: "준비 예산", cost: "매달 나가는 비용", unitCost: "한 건당 비용", volume: "월 판매 목표",
  sales: "현재 매출", channel: "판매 채널", capacity: "운영 범위", problem: "해결할 문제",
  experience: "경험", goal: "목표", setupCost: "처음 드는 비용", hoursPerWeek: "일주일에 쓸 수 있는 시간",
  minutesPerSale: "한 건에 필요한 시간", livingCost: "내 생활비", operatingDays: "주당 영업일",
};

/** 화면에 보이는 칸 이름 — 위 표의 이름은 AI 에게 주는 글과 저장된 대화가 함께 읽어서 그대로 두고, 그릴 때만 앱에서 쓰는 말로 바꾼다 */
const SHOWN: Record<string, string> = {
  "매달 나가는 비용": "월 고정비", "한 건당 비용": "건당 비용", "처음 드는 비용": "초기 비용",
  "일주일에 쓸 수 있는 시간": "주당 가능 시간", "한 건에 필요한 시간": "건당 소요 시간", "내 생활비": "생활비",
};
export const shownFieldLabel = (label: string): string => SHOWN[label] ?? label;

// Presentation only: retain every character and never infer business facts.
export function briefTextParts(text: string): { text: string; highlight: boolean }[] {
  const pattern = /(?:(?:주|월|하루)\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*(?:억|천만|백만|십만|만|천|백)?\s*(?:원|시간|분|명|곳|건|장|개(?:월)?|주|세트|%)/g;
  const parts: { text: string; highlight: boolean }[] = [];
  let cursor = 0;
  let count = 0;
  for (const match of text.matchAll(pattern)) {
    if (count++ >= 6) break;
    if (match.index > cursor) parts.push({ text: text.slice(cursor, match.index), highlight: false });
    parts.push({ text: match[0], highlight: true });
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), highlight: false });
  return parts;
}

export function changedCoachFields(previous: CoachState | null, next: CoachState): CoachField["key"][] {
  return next.fields.filter(field => {
    const before = previous?.fields.find(item => item.key === field.key);
    return !before || before.value !== field.value || before.basis !== field.basis;
  }).map(field => field.key);
}

// These acknowledgements use saved fields only; no additional model call or new business claims.
export function coachTurnSummary(previous: CoachState | null, next: CoachState): string {
  if (!previous?.ready) return next.stage === "operating"
    ? "말씀하신 사업을 바탕으로 개선안을 정리했어요. 내 사업안에서 제안한 내용을 확인해 주세요."
    : "첫 사업안을 만들었어요. 어떤 상품을 누구에게 제공할지 정리했으니, 내 사업안에서 확인해 주세요.";
  const changed = changedCoachFields(previous, next);
  const conditions = next.fields.filter(field => changed.includes(field.key) && ["price", "budget", "hoursPerWeek"].includes(field.key));
  if (conditions.length) return `${conditions.map(field => `${COACH_FIELD_LABELS[field.key]} ${coachFieldDisplay(field.value)}`).join(" · ")}으로 반영했어요. 바뀐 사업안을 확인해 주세요.`;
  return "요청하신 내용을 사업안에 반영했어요. 더 바꾸고 싶은 부분은 편하게 말씀해 주세요.";
}

/** 화면에 보일 답 — 저장값('20000000원')은 그대로 두고 금액만 천 단위 쉼표로('20,000,000원'). 연도·전화번호는 건드리지 않는다 */
export function coachFieldDisplay(value: string): string {
  return capacityDaysDisplay(value).replace(/(?<![\d.,])\d{4,}(?=\s*원)/g, digits => Number(digits).toLocaleString("ko-KR"));
}

/*
 * 평일만 · 주말만 하는 사업의 운영 범위는 계산용으로 '일주일 N'(하루 양 × 5일 · 2일)으로 저장한다(idea-understanding.ts).
 * 보일 때는 사용자가 적은 말에 가깝게 '하루 N · 평일만'으로 되돌린다 — 저장값과 월 처리량 계산은 그대로다. 나누어떨어지지 않으면 저장값 그대로.
 */
export function capacityDaysDisplay(value: string): string {
  const match = value.match(/^(.+?) · (평일만|주말만) \/ 일주일 ([\d,]+)([가-힣·]*)$/);
  if (!match) return value;
  const perDay = Number(match[3].replace(/,/g, "")) / (match[2] === "평일만" ? 5 : 2);
  return Number.isInteger(perDay) ? `${match[1]} / 하루 ${perDay.toLocaleString("ko-KR")}${match[4]} · ${match[2]}` : value;
}
