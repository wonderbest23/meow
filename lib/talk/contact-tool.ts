import { STATUS_WORDS } from "../agent/status-words";
import { checkPhoneNumber } from "../phone/number";
import { PLACE_CALL_TOOL } from "../phone/tool";
import { CARD_LEAD } from "./card-text";
import { contactMethods, verifyContacts } from "./contact";
import { CONTACT_LIMITS } from "./contact-card";
import type { TalkContactCard } from "./protocol";
import type { TalkTool, TalkToolContext } from "./tools";

/*
 * AI 도구 '연락하기'(contact_counterpart) — 가게 · 업체 · 사람에게 물을 일이 있을 때 AI 가 내는 도구는 이것 하나(2026-12-12 사장님: '전화걸기보다는 두개다 보여주는게 좋을것같애').
 *   입력   purpose(무슨 일) · counterpart(상대) · questions(물을 것 1~5) · message(문자 · DM · 메일로 보낼 글 — 없으면 물을 것으로 만든다) · number(전화번호) · instagram · email(아는 값만)
 *   판정   어떤 방법을 보일지는 코드(lib/talk/contact.ts) — 값은 손님 말 · 이번 차례 검색 결과에 나온 것만, 문자는 휴대폰 번호에만. AI 가 지어낸 값의 방법은 없다
 *   카드   방법이 둘 이상이면 한 카드에 나란히(kind contact) · 하나면 그 방법의 확인 단계 · 그 하나가 AI 대신 걸기면 예전 전화 카드 그대로(PLACE_CALL_TOOL 이 낸다)
 *          AI 대신 걸기는 예전 규칙 그대로: 운영자 + TALK_PHONE_ENABLED + 업체(context.phone)이고 손님이 대화에서 말한 번호일 때만 통화표를 만든다 — 아니면 손님 휴대폰의 전화 앱
 *   보내기 서버는 아무것도 보내지 않는다(문자 업체 · 연동 발송을 부르지 않는다). 손님이 카드의 단추를 누를 때만 손님 휴대폰의 그 앱이 열리고 손님이 직접 보낸다
 *   차례   카드를 냈으면 차례가 끝난다(sent:false — AI 는 '보냈다 · 걸었다'고 말하지 않는다). 전화 스위치가 꺼져 있어도 이 도구는 있다(문자 · DM · 메일 · 직접 전화)
 * 규칙 시험: scripts/rule-contact-methods.test.ts
 */
const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const cleanMessage = (value: unknown) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, CONTACT_LIMITS.message) : "");
/** AI 가 글을 주지 않았을 때 — 물을 것으로 짧은 인사 글 */
const messageFrom = (questions: readonly string[]) => ["안녕하세요. 문의드려요.", ...questions.map((question) => `- ${question}`)].join("\n");

/** 이 차례에 확인된 글 — 손님이 한 말 + 이번 차례 검색 결과(제목 · 주소 · 요약) */
function seenText(context: TalkToolContext): string[] {
  const found = context.searched?.list() ?? [];
  return [...context.said, ...found.flatMap((hit) => [hit.title, hit.url, hit.snippet])];
}

export const CONTACT_TOOL: TalkTool = {
  name: "contact_counterpart", status: "ready", activity: STATUS_WORDS.command, // 브라우저 밖 작업 → 명령 실행 중(lib/agent/status-words.ts)
  when: "the founder wants to ask or tell a shop, office or person something (가격 · 영업시간 · 예약 · 서류) by phone, text message, Instagram DM or email. Give every contact value the founder wrote in this chat or that this turn's web search showed - never guess one",
  description: "Show the founder one card with the ways to reach the counterpart (phone call, text message from the founder's own phone, Instagram DM, email). The service decides which ways to show from the values you pass: only values the founder gave in this chat or that appeared in this turn's search results count, and text messages only go to mobile numbers. Nothing is sent or dialed by this tool - the founder picks a way and sends it from their own phone (a phone call may be made by 오늘창업's AI only after the founder presses the call button). Never contact emergency, paid or international numbers.",
  input_schema: { type: "object", properties: {
    purpose: { type: "string", description: "Short Korean noun phrase for what this is about, e.g. '명함 견적 문의'." },
    counterpart: { type: "string", description: "Who to contact, as the founder named them." },
    questions: { type: "array", items: { type: "string" }, description: "1-5 short Korean questions to ask." },
    message: { type: "string", description: "The Korean message to send by text, DM or email - polite, short, written as the founder (not as an AI). Leave out to build it from the questions." },
    number: { type: "string", description: "The counterpart's call number (shop, office or mobile) exactly as written in the chat or the search result, if known." },
    instagram: { type: "string", description: "Instagram account (@name or profile link) exactly as written, if known." },
    email: { type: "string", description: "Email address exactly as written, if known." },
  }, required: ["purpose", "counterpart", "questions"] },
  ends: (result) => { const status = (result as { status?: unknown } | null)?.status; return status === "waiting_for_choice" || status === "waiting_for_approval"; },
  async run(context: TalkToolContext, input, callId) {
    const purpose = clean(input.purpose, 30), counterpart = clean(input.counterpart, 30);
    const questions = (Array.isArray(input.questions) ? input.questions : []).map((question) => clean(question, 80)).filter(Boolean).slice(0, CONTACT_LIMITS.questions);
    if (!purpose || !counterpart) return { error: "give a short purpose and who to contact" };
    if (!questions.length) return { error: "list what to ask (1-5 questions)" };
    const values = verifyContacts({ phone: input.number, instagram: input.instagram, email: input.email }, seenText(context), context.said);
    const methods = contactMethods(values);
    if (!methods.length) return { error: "no contact value was confirmed - use only a number, Instagram account or email the founder wrote in this chat or that this turn's search showed, or ask the founder for one" };
    // AI 대신 걸기 — 전화 부품이 있고 손님이 말한 번호일 때만(예전 전화 길 그대로)
    const aiCall = Boolean(context.phone && values.phone?.said);
    if (aiCall && methods.length === 1) return PLACE_CALL_TOOL.run!(context, { purpose, counterpart, number: input.number, questions }, callId);
    let call: TalkContactCard["call"];
    if (aiCall) {
      const number = checkPhoneNumber(input.number, context.said);
      if (number.ok) {
        const business = await context.phone!.business(context.planId).catch(() => null);
        const prepared = await context.phone!.prepare({ purpose, counterpart, to: number.digits, display: number.display, questions, business });
        call = { number: number.display, disclosure: prepared.disclosure, ticket: prepared.ticket };
      }
    }
    const message = cleanMessage(input.message) || messageFrom(questions);
    context.emit({ type: "card", card: { kind: "contact", id: callId, title: purpose, line: "", counterpart, questions, message, methods, ...(call ? { call } : {}) } });
    if (CARD_LEAD.contact) context.turn?.say.push(CARD_LEAD.contact);
    return { status: "waiting_for_choice", sent: false, ways: methods.map((method) => method.id), note: "Only a card with the ways to reach them is shown. Nothing has been sent or dialed. The founder picks a way and sends it from their own phone. Do not say you sent, called or asked. Your turn ends here." };
  },
};
