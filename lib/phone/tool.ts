import { STATUS_WORDS } from "../agent/status-words";
import type { TalkTool, TalkToolContext } from "../talk/tools";
import { checkPhoneNumber } from "./number";
import { CARD_LEAD } from "../talk/card-text";

/*
 * AI 도구 '전화 걸기'(place_call) — 참고 앱 코드 사실(명세 05 1-1): 앱에 전화 걸기 단추는 없고, 손님이 대화로 시키면 서버 에이전트의 내장 도구(phone-call)가 건다.
 * 우리는 되돌릴 수 없는 일이라 언제나 승인 카드 한 장을 먼저 낸다(명세 09 승인 카드 · R-CALL-2). 도구는 걸지 않는다 — 손님이 카드의 [걸기]를 눌러야 서버가 건다(/api/talk/call).
 *   입력     purpose(무슨 전화) · counterpart(상대 이름) · number(손님이 대화에서 말한 번호) · questions(물을 것 1~5개)
 *   거름     번호(lib/phone/number.ts — 긴급 · 특수 · 유료 · 해외 · 손님이 말하지 않은 번호는 안 된다) · 물을 것이 없으면 안 된다
 *   카드     kind "call" — 통화표(서명)를 품는다. 표에는 주인 · 번호 · 물을 것 · 기한이 들어 있어 화면이 고쳐도 서버가 받지 않는다
 *   차례     카드를 냈으면 차례가 끝난다(started:false — AI 는 '걸었다'고 말하지 않는다)
 * 운영자 + 스위치(TALK_PHONE_ENABLED)일 때만 AI 에게 준다(context.phone — lib/talk/calls-server.ts). 규칙 시험: scripts/talk-voice-phone.test.ts P2 · P3
 */
export type TalkPhoneSpec = { purpose: string; counterpart: string; to: string; display: string; questions: string[] };
export type TalkPhone = {
  /** 상호(첫마디 안내에 쓴다) — 없으면 null */
  business(planId: string | null): Promise<string | null>;
  /** 승인 전 통화표를 만든다(서명) — 걸지 않는다 */
  prepare(spec: TalkPhoneSpec & { business: string | null }): Promise<{ callId: string; ticket: string; disclosure: string }>;
};

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export const PLACE_CALL_TOOL: TalkTool = {
  name: "place_call", status: "ready", activity: STATUS_WORDS.command, // 상태 줄 = 실측 다섯 가지(브라우저 밖 작업 → 명령 실행 중, lib/agent/status-words.ts)
  when: "the founder asks you to phone a shop, office or person for them to ask something (가격 · 영업시간 · 예약 가능 여부 · 서류). Only with a number the founder gave in this chat",
  description: "Prepare a phone call that 오늘창업's AI makes for the founder. This only shows an approval card with the counterpart, number and questions - nothing is dialed until the founder presses the call button on the card. The call always starts by saying it is an AI calling for the business. Never call emergency, paid or international numbers.",
  input_schema: { type: "object", properties: {
    purpose: { type: "string", description: "Short Korean noun phrase for what the call is about, e.g. '명함 견적 문의'." },
    counterpart: { type: "string", description: "Who is being called, as the founder named them." },
    number: { type: "string", description: "The number to dial (a shop or office), exactly as the founder wrote it in this chat." },
    questions: { type: "array", items: { type: "string" }, description: "1-5 short Korean questions to ask on the call." },
  }, required: ["purpose", "counterpart", "number", "questions"] },
  ends: (result) => (result as { status?: unknown } | null)?.status === "waiting_for_approval",
  available: (context) => Boolean(context.phone),
  async run(context: TalkToolContext, input, callId) {
    const phone = context.phone;
    if (!phone) return { error: "phone calls are not available right now" };
    const purpose = clean(input.purpose, 30), counterpart = clean(input.counterpart, 30);
    const questions = (Array.isArray(input.questions) ? input.questions : []).map((question) => clean(question, 80)).filter(Boolean).slice(0, 5);
    if (!purpose || !counterpart) return { error: "give a short purpose and who is being called" };
    if (!questions.length) return { error: "list what to ask on the call (1-5 questions)" };
    const number = checkPhoneNumber(input.number, context.said);
    if (!number.ok) return { error: number.why };
    const business = await phone.business(context.planId).catch(() => null);
    const prepared = await phone.prepare({ purpose, counterpart, to: number.digits, display: number.display, questions, business });
    context.emit({ type: "card", card: { kind: "call", id: callId, title: purpose, line: `${counterpart}에 전화해서 물어볼게요.`, counterpart, number: number.display, questions, disclosure: prepared.disclosure, ticket: prepared.ticket } });
    // 카드 제목 옆 표 '걸기 전'이 아직 걸지 않았음을 말한다 — 앞 줄 없음(data/talk/card-text.json lead.call · 2026-12-11)
    if (CARD_LEAD.call) context.turn?.say.push(CARD_LEAD.call);
    return { status: "waiting_for_approval", started: false, note: "Only an approval card is shown. Nothing has been dialed. The call starts when the founder presses the call button, and the result will be added to this chat when the call ends. Do not say you called. Your turn ends here." };
  },
};
