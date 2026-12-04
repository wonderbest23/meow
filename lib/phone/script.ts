/*
 * 통화 대본 — 업체의 AI 가 전화에서 지킬 것. 첫마디는 언제나 'AI 가 대신 거는 전화' 안내다.
 * 안내 문장은 약관 · 법 검토 전 초안이다(통신비밀보호법 · 개인정보보호법 · 인공지능 기본법의 고지 — 검토 뒤 이 한 곳만 바꾼다). 손님에게 여는 것도 그 뒤.
 * 규칙 시험: scripts/talk-voice-phone.test.ts P4
 */
export type PhoneScript = { firstMessage: string; purpose: string; counterpart: string; questions: string[]; rules: string[]; maxSeconds: number; instructions: string };

/** 통화 첫마디(약관 · 법 검토 전 초안) */
export function phoneDisclosure(business?: string | null): string {
  const name = business?.trim();
  return `안녕하세요. ${name ? `${name} 사장님을` : "사장님을"} 대신해 전화드린 오늘창업 AI 비서예요. AI가 대신 거는 전화이고, 통화 내용은 글로 기록돼요.`;
}

export const PHONE_RULES: readonly string[] = [
  "한국어로, 공손하고 짧게 말한다. 적힌 질문만 하나씩 묻는다.",
  "사장님의 주민등록번호 · 카드 번호 · 계좌 번호 · 비밀번호 · 인증번호는 말하지도 확인해 주지도 않는다.",
  "결제 · 계약 · 예약 확정은 하지 않는다 — 사장님께 확인하고 다시 연락드리겠다고 말한다.",
  "누가 거는 전화인지 물으면 가게를 대신해 전화한 AI 비서라고 다시 말한다.",
  "상대가 AI 와 통화하기 싫다고 하면 사과하고 끊는다.",
  "질문의 답을 다 들으면 인사하고 끊는다.",
];

export function phoneScript(input: { purpose: string; counterpart: string; questions: readonly string[]; business?: string | null; maxSeconds: number }): PhoneScript {
  const firstMessage = phoneDisclosure(input.business);
  const questions = input.questions.map((question) => question.trim()).filter(Boolean);
  const instructions = [`You are calling ${input.counterpart} for ${input.business?.trim() || "a small business owner"}. Purpose: ${input.purpose}.`, "Questions to ask:", ...questions.map((question, index) => `${index + 1}. ${question}`), "Rules:", ...PHONE_RULES.map((rule) => `- ${rule}`)].join("\n");
  return { firstMessage, purpose: input.purpose, counterpart: input.counterpart, questions, rules: [...PHONE_RULES], maxSeconds: input.maxSeconds, instructions };
}
