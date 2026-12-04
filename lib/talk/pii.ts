/*
 * 개인 식별 정보 거름 — 자율 채팅은 주민등록번호 · 카드 번호 · 비밀번호를 받지 않는다. 손님이 적어도 저장하지 않는다(도구 save_facts 가 그 값을 거절한다).
 * 금액 · 날짜 · 전화번호 모양의 사업 정보('8,000원' · '2026-12-03')는 막지 않는다. 규칙 시험: scripts/talk-engine.test.ts
 */
export type PiiKind = "resident" | "card" | "password";
export const PII_LABEL: Record<PiiKind, string> = { resident: "주민등록번호", card: "카드 번호", password: "비밀번호" };

/** 주민등록번호 · 외국인등록번호 모양: 생년월일 6자리 + 성별 자리(1~8) + 6자리 */
const RESIDENT = /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\s*[-–]?\s*[1-8]\d{6}(?!\d)/;
/** 카드 번호 모양: 13~19자리 숫자(4자리씩 띄어 · 줄표로 적은 것 포함) */
const CARD = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/;
const PASSWORD = /(비밀\s*번호|비번|패스워드|password|passwd|공인인증서\s*암호|인증서\s*암호)\s*(?:은|는|이|가|:|=)?\s*\S{2,}/i;

function luhn(digits: string): boolean {
  let sum = 0, double = false;
  for (let i = digits.length - 1; i >= 0; i--) { let n = Number(digits[i]); if (double) { n *= 2; if (n > 9) n -= 9; } sum += n; double = !double; }
  return sum % 10 === 0;
}

export function detectPii(text: string): PiiKind | null {
  if (RESIDENT.test(text)) return "resident";
  const card = text.match(CARD)?.[0].replace(/\D/g, "");
  if (card && card.length >= 13 && card.length <= 19 && luhn(card)) return "card";
  if (PASSWORD.test(text)) return "password";
  return null;
}

/** 대화 기록을 AI 에게 다시 보낼 때 — 개인 식별 정보로 보이는 자리를 가린다(손님 화면의 글은 그대로) */
/** 서버 대화 기록(lib/talk/history.ts)도 손님 말은 이 가리기를 거친 뒤에 적는다 */
export function maskPii(text: string): string {
  return maskPiiNumbers(text).replace(new RegExp(PASSWORD, "gi"), "$1 [가림]");
}
/** 번호 모양만 가린다(주민등록번호 · 카드 번호) — 오늘창업이 한 말 · 카드 글을 서버에 적을 때. '비밀번호는 알려 주지 마세요' 같은 안내 글은 그대로 둔다 */
export function maskPiiNumbers(text: string): string {
  return text.replace(new RegExp(RESIDENT, "g"), "[가린 번호]").replace(new RegExp(CARD, "g"), (hit) => { const digits = hit.replace(/\D/g, ""); return digits.length >= 13 && luhn(digits) ? "[가린 번호]" : hit; });
}
