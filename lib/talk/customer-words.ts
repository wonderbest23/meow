import raw from "../../data/talk/customer-words.json";

/*
 * 손님이 읽는 글의 기술 말 거르기 — 낱말은 data/talk/customer-words.json 한 곳.
 * 2026-12-09 손님 대화 점검 3차 17 · 20: 휴대폰으로 이어 간 일의 말풍선에 '구글이 서버 브라우저 접속을 막아서'가 나왔고,
 *   생각함 덩어리에 "'닫기' 링크 누르는 중" · "사이트에 접속하는 중" 같은 화면 조작 줄이 그대로 보였다.
 *   ① 걸음 줄: 팝업 · 광고 닫기처럼 손님에게 뜻 없는 줄은 빼고(null), 남은 줄의 기술 말은 쉬운 말로 바꾼다
 *   ② 손님에게 나가는 고정 한 줄: 기술 말이 든 문장은 싣지 않는다(hasBanned)
 * 규칙 시험: scripts/rule-customer-words.test.ts
 */
type Words = { banned: string[]; dropSteps: string[]; swaps: Array<[string, string]>; identifiers: { snake: string; camel: string; /** 밑줄 없는 한 낱말 도구 이름(시험이 등록된 도구 이름 전부가 걸리는지 센다) */ toolWords: string[] } };
const WORDS = raw as unknown as Words;
export const CUSTOMER_BANNED: readonly string[] = WORDS.banned;

/*
 * ③ AI 가 쓴 글의 내부 이름 — 도구 이름(find_priced_providers) · 낱말을 붙여 쓴 영문 이름(showPriceCompare)이 든 문장은 손님 글에 싣지 않는다(2026-12-09 점검 5차 11:
 *   말풍선 하나가 통째로 "find_priced_providers를 바로 불러요."). 지침에 '쓰지 말라'고 적는 것만으로는 막지 못해, 글이 말풍선 · 기록이 되는 곳에서 코드가 뺀다.
 *   주소 · 메일 안의 글자는 보지 않는다(경로의 밑줄은 이름이 아니다). 규칙 시험: scripts/rule-no-tool-names.test.ts
 */
const IDENT = [new RegExp(WORDS.identifiers.snake), new RegExp(WORDS.identifiers.camel), new RegExp(`(?<![\\w./:@#-])(?:${WORDS.identifiers.toolWords.join("|")})(?![\\w/-]|\\.\\w)`)];
const ADDRESS = /\b(?:https?:\/\/|www\.)\S+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** 글에 내부 이름 모양의 낱말이 들었나(주소 · 메일은 빼고 본다) */
export const hasIdentifier = (text: string): boolean => { const plain = text.replace(ADDRESS, " "); return IDENT.some((pattern) => pattern.test(plain)); };
/** 내부 이름이 든 문장을 뺀 글 — 줄 · 문단 모양은 그대로, 비게 된 줄은 빠지고 빈 줄은 하나로. 바뀐 것이 없으면 같은 글 */
export function dropIdentifierSentences(text: string): string {
  if (!hasIdentifier(text)) return text;
  const lines = text.split("\n").map((line) => {
    if (!hasIdentifier(line)) return line;
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const kept = line.trim().split(/(?<=[.!?。])\s+/).filter((sentence) => !hasIdentifier(sentence)).join(" ");
    return kept ? `${lead}${kept}` : null;
  }).filter((line): line is string => line !== null);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
}

/** 손님 글에 기술 말이 들었나 */
export const hasBanned = (text: string): boolean => CUSTOMER_BANNED.some((word) => text.includes(word));

/** 걸음 줄 하나(이미 '…하는 중' 꼴) → 손님이 볼 줄. 뜻 없는 줄이면 null */
export function customerStepLine(line: string | null): string | null {
  if (!line) return null;
  // 닫기 · 광고 · 팝업을 '누르는' 줄만 뺀다(광고 문구를 채우는 일 같은 줄은 남는다)
  if (/누르는 중$/.test(line) && WORDS.dropSteps.some((word) => line.includes(word))) return null;
  return WORDS.swaps.reduce((text, [from, to]) => text.split(from).join(to), line);
}
