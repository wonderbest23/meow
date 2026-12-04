/*
 * 거는 번호 거름 — 전화 대행이 걸 수 있는 번호는 한국 일반 번호뿐이고, 손님이 대화에서 직접 말한 번호여야 한다(AI 가 지어낸 · 페이지에서 읽은 번호로는 걸지 않는다).
 *   된다      휴대폰(010 · 011 · 016~019) · 지역 번호(02 · 031~064) · 인터넷 전화(070) · 수신자 부담(080) · 안심번호(050X) · 대표번호(15XX · 16XX · 18XX)
 *   안 된다   긴급 · 짧은 특수번호(112 · 119 · 110 · 1366 같은 3~4자리), 유료 정보(060), 해외(+82 밖 · 00X 국제 전화)
 * 규칙 시험: scripts/talk-voice-phone.test.ts P3
 */
export type PhoneNumberCheck = { ok: true; digits: string; display: string } | { ok: false; why: string };

const VALID: RegExp[] = [
  /^01[016789]\d{7,8}$/,
  /^02\d{7,8}$/,
  /^0(3[1-3]|4[1-4]|5[1-5]|6[1-4])\d{7,8}$/,
  /^070\d{8}$/,
  /^080\d{7,8}$/,
  /^050\d{9}$/,
  /^1[568]\d{6}$/,
];

const digitsOf = (text: string) => text.replace(/\D/g, "");

export function checkPhoneNumber(raw: unknown, said: readonly string[]): PhoneNumberCheck {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.length > 30 || /[^\d\s()+.-]/.test(text)) return { ok: false, why: "not a phone number" };
  let digits = digitsOf(text);
  if (text.startsWith("+")) { if (!digits.startsWith("82")) return { ok: false, why: "international numbers are not allowed" }; digits = `0${digits.slice(2)}`; }
  else if (/^00/.test(digits)) return { ok: false, why: "international numbers are not allowed" };
  if (digits.length <= 5) return { ok: false, why: "emergency and short service numbers are not allowed" };
  if (digits.startsWith("060")) return { ok: false, why: "paid information numbers (060) are not allowed" };
  if (!VALID.some((pattern) => pattern.test(digits))) return { ok: false, why: "not a Korean phone number this service can call" };
  // 손님이 직접 말한 번호인가 — 손님 말마다 숫자만 남겨 견준다(+82 로 말했으면 0 으로 바꿔서도 본다)
  const heard = said.some((line) => { const all = digitsOf(String(line ?? "")); return all.includes(digits) || all.includes(`82${digits.slice(1)}`); });
  if (!heard) return { ok: false, why: "the founder did not give this number in the chat - ask them for the number" };
  return { ok: true, digits, display: text };
}
