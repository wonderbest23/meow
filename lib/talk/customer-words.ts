import raw from "../../data/talk/customer-words.json";

/*
 * 손님이 읽는 글의 기술 말 거르기 — 낱말은 data/talk/customer-words.json 한 곳.
 * 2026-12-09 손님 대화 점검 3차 17 · 20: 휴대폰으로 이어 간 일의 말풍선에 '구글이 서버 브라우저 접속을 막아서'가 나왔고,
 *   생각함 덩어리에 "'닫기' 링크 누르는 중" · "사이트에 접속하는 중" 같은 화면 조작 줄이 그대로 보였다.
 *   ① 걸음 줄: 팝업 · 광고 닫기처럼 손님에게 뜻 없는 줄은 빼고(null), 남은 줄의 기술 말은 쉬운 말로 바꾼다
 *   ② 손님에게 나가는 고정 한 줄: 기술 말이 든 문장은 싣지 않는다(hasBanned)
 * 규칙 시험: scripts/rule-customer-words.test.ts
 */
type Words = { banned: string[]; dropSteps: string[]; swaps: Array<[string, string]> };
const WORDS = raw as unknown as Words;
export const CUSTOMER_BANNED: readonly string[] = WORDS.banned;

/** 손님 글에 기술 말이 들었나 */
export const hasBanned = (text: string): boolean => CUSTOMER_BANNED.some((word) => text.includes(word));

/** 걸음 줄 하나(이미 '…하는 중' 꼴) → 손님이 볼 줄. 뜻 없는 줄이면 null */
export function customerStepLine(line: string | null): string | null {
  if (!line) return null;
  // 닫기 · 광고 · 팝업을 '누르는' 줄만 뺀다(광고 문구를 채우는 일 같은 줄은 남는다)
  if (/누르는 중$/.test(line) && WORDS.dropSteps.some((word) => line.includes(word))) return null;
  return WORDS.swaps.reduce((text, [from, to]) => text.split(from).join(to), line);
}
