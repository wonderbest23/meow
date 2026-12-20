import { isRefusal, talkTextKey } from "../cs-talktalk/events";
import { TALKTALK_LIMITS } from "../cs-talktalk/config";
import { KAKAO_CONSENT_CODE, KAKAO_EXTRA_KEY, KAKAO_REFUSE_CODE, KAKAO_REPLY_PARAM } from "./config";
import { KAKAO_CUSTOMER, KAKAO_UI } from "./copy";

/*
 * 카카오 스킬 요청 읽기 · 할 일 정하기 — 순수 코드(저장 · 네트워크 없음). 받는 길(app/api/inbound/kakao/[token])이 이 결과대로 적고 5초 안에 답한다.
 * 요청 모양(공식 문서 SkillPayload): bot.id · userRequest.utterance(손님 말) · userRequest.user.id(botUserKey) ·
 *   userRequest.user.properties.isFriend(채널을 추가한 손님만 true — 안 했거나 차단했으면 값이 없다) · userRequest.params(Event API 의 params) ·
 *   action.clientExtra(바로가기 단추의 extra).
 *
 *   say    손님 말. 고르기가 먼저다 — 카카오 요청에는 나이가 없으므로 AI 로 가는 길은 손님이 안내의 [14세 이상 · AI 동의]를 누른 대화뿐이다.
 *          · 동의 단추(extra 가 우리 값 KAKAO_CONSENT_CODE): 안내를 보낸 대화 · 아직 고르지 않은 대화에서만 동의로 잡는다(조건부 — 한 번). 그 말은 AI 재료가 아니다.
 *          · 거절: [AI 빼고] 단추(KAKAO_REFUSE_CODE) 또는 글 거절(톡톡의 거절 판별 lib/cs-talktalk/events.ts isRefusal) — 동의한 뒤에도 언제든. 말보다 먼저 잡는다.
 *          · 안내 전 첫 말: 그 말은 AI 에 가지 않는다(안내 전 말). AI 답 초안이 켜진 홈페이지면 같은 응답에 접수 한 줄 + 안내 + 단추 둘을 싣는다(조건부 — 한 번).
 *          · 그 밖: 동의한 대화의 글만 AI 에 갈 수 있다(aiOk). 답은 접수 한 줄(채널 친구가 아니면 채널 추가 한 줄을 덧붙인다).
 *   reply  Event API 가 부른 이벤트 블록이 우리 스킬을 다시 부름(userRequest.params 에 우리 답 번호) — 저장해 둔, 사장님이 보낸 그 글을 그대로 돌려준다.
 *          손님 말이 아니다(적지 않는다). 답 번호는 같은 손님 대화의 보낸 답만 찾는다(inbound.ts).
 *   상담 연결 — 손님이 채팅방의 '상담 연결'을 누르면 그 뒤 말은 카카오가 우리에게 보내지 않는다(1:1 채팅 — 사장님이 채널 관리자센터에서 답한다).
 *     사람을 찾는 글('상담사 연결해 주세요')은 톡톡 거절 판별 ③ 이라 거절로 잡혀 그 대화는 다시 AI 에 가지 않는다.
 */
export type AiChoice = "none" | "consented" | "refused";
export type MessageDir = "in" | "out" | "notice" | "auto" | "consent";
export type MessageState = "done" | "sending" | "unknown";

export type KakaoEvent =
  | { kind: "say"; user: string; bot: string; text: string; /** 손님이 쓴 글인가(사진 · 파일 주소가 아니라) — 글만 AI 재료 */ plain: boolean; friend: boolean;
      /** 바로가기 단추로 온 말인가(extra 가 우리 값) — 글과 상관없이 그 뜻 */ choice: "consent" | "refuse" | null }
  | { kind: "reply"; user: string; bot: string; replyId: string; friend: boolean }
  | { kind: "ignore" };

/** botUserKey — 문서: 최대 70자 · 봇마다 다른 값 */
const USER = /^[A-Za-z0-9_\-=+/.]{1,128}$/;
/** bot.id — 운영 채널 봇은 24자 16진수, 개발 채널은 끝에 '!'(문서 Event API 개발 가이드) */
const BOT = /^[A-Za-z0-9_-]{1,64}!?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 사진 · 파일 — 카카오 서버 주소 하나뿐인 말(공식 문서로 정하지 못함 — 보수적으로 AI 재료에서 뺀다) */
const MEDIA = /^https?:\/\/\S*kakaocdn\.net\/\S*$/i;
const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** 적어 둘 글 — 빈 말 · 카카오 서버의 사진 · 파일 주소는 짧은 표시로(plain false — AI 에 가지 않는다). 정리는 톡톡과 같다(talkTextKey — 1,000자) */
export function readUtterance(value: unknown): { text: string; plain: boolean } {
  const clean = typeof value === "string" ? talkTextKey(value) : "";
  if (!clean) return { text: KAKAO_UI.noText, plain: false };
  if (MEDIA.test(clean)) return { text: KAKAO_UI.photo, plain: false };
  return { text: clean, plain: true };
}

export function readKakaoEvent(body: unknown): KakaoEvent {
  const raw = objectOf(body);
  const request = objectOf(raw.userRequest);
  const user = objectOf(request.user);
  const bot = objectOf(raw.bot).id;
  if (typeof user.id !== "string" || !USER.test(user.id) || typeof bot !== "string" || !BOT.test(bot)) return { kind: "ignore" };
  const friend = objectOf(user.properties).isFriend === true;
  const replyId = objectOf(request.params)[KAKAO_REPLY_PARAM];
  if (typeof replyId === "string" && UUID.test(replyId)) return { kind: "reply", user: user.id, bot, replyId: replyId.toLowerCase(), friend };
  const extra = objectOf(objectOf(raw.action).clientExtra)[KAKAO_EXTRA_KEY];
  const choice = extra === KAKAO_CONSENT_CODE ? "consent" : extra === KAKAO_REFUSE_CODE ? "refuse" : null;
  return { kind: "say", user: user.id, bot, ...readUtterance(request.utterance), friend, choice };
}

export type ThreadFacts = { noticeAt: string | null; aiChoice: AiChoice };
/** 받는 길이 조건 없이 고치는 칸 — 안내 보낸 때 · 동의 · 거절은 claim(조건부 update)으로만 바꾼다 */
export type InboundPatch = Partial<{ lastInAt: string; lastText: string; answeredAt: string | null; friend: boolean }>;
type NewLine = { dir: MessageDir; text: string; aiOk: boolean };
/** 손님에게 돌려줄 말풍선(1~3) · 바로가기 단추를 달지 */
export type SkillReply = { texts: string[]; buttons: boolean };
export type Decision = {
  ensureThread: boolean;
  /** 먼저 잡을 것 — 조건부 update 로 바뀐 쪽만 claimed 를 적고 싣는다(같은 손님의 일이 거의 동시에 둘 와도 안내 · 확인은 한 번) */
  claim?: "notice" | "consent" | "refuse";
  claimed?: { messages: NewLine[]; reply: SkillReply };
  thread?: InboundPatch;
  messages: NewLine[];
  /** 잡지 못했을 때(또는 잡을 것이 없을 때) 돌려줄 말 */
  reply: SkillReply;
};

/** 접수 한 줄 — 채널 친구가 아니면 채널 추가 한 줄을 덧붙인다(사장님 답은 친구에게만 간다) */
export const receivedLine = (friend: boolean) => (friend ? KAKAO_CUSTOMER.received : `${KAKAO_CUSTOMER.received}\n${KAKAO_CUSTOMER.addChannel}`);

export function decideKakaoEvent(event: Extract<KakaoEvent, { kind: "say" }>, thread: ThreadFacts | null, context: { aiOn: boolean; now: string; notice: string }): Decision {
  const received: SkillReply = { texts: [receivedLine(event.friend)], buttons: false };
  const base: InboundPatch = { lastInAt: context.now, lastText: event.text, answeredAt: null, friend: event.friend };
  const noticed = Boolean(thread?.noticeAt);
  const choice = thread?.aiChoice ?? "none";

  // 홀로 쓴 거절('아니요' · '동의 안 합니다')은 고르기 전 · 안내 바로 뒤(톡톡과 같은 창)만 거절로 읽는다 — 동의는 단추로 받았으니 그 뒤의 '아니요'는 사장님 물음에 답한 말이다.
  // 고르지 않은 대화는 어차피 AI 에 가지 않고, [AI 빼고] 단추와 AI 를 가리킨 거절(닻 + 신호)은 언제든 거절이다
  const justAfterNotice = noticed && choice === "none" && Date.parse(context.now) - Date.parse(thread!.noticeAt!) <= TALKTALK_LIMITS.refusalAloneWindowMs;
  // 거절 — 단추가 먼저, 글은 톡톡과 같은 판별. 말보다 먼저 잡는다(그 사이 연 초안이 거절 직전 말로 AI 를 부르지 않게). 확인 한 줄은 안내를 보낸 대화에서 한 번
  if (event.choice === "refuse" || (event.plain && event.choice !== "consent" && isRefusal(event.text, { afterNotice: justAfterNotice }))) {
    return {
      ensureThread: true, claim: "refuse", thread: base, reply: received,
      messages: [{ dir: "in", text: event.text, aiOk: false }],
      claimed: noticed ? { messages: [{ dir: "auto", text: KAKAO_CUSTOMER.refusedAck, aiOk: false }], reply: { texts: [KAKAO_CUSTOMER.refusedAck], buttons: false } } : undefined,
    };
  }
  // 동의 — 우리 단추로 온 말만 · 안내를 보낸 대화 · 아직 고르지 않은 대화만(조건부). 그 말은 AI 재료가 아니다
  if (event.choice === "consent") {
    if (!noticed || choice !== "none") return { ensureThread: true, thread: base, messages: [{ dir: "in", text: event.text, aiOk: false }], reply: received };
    return {
      ensureThread: true, claim: "consent", thread: base, reply: received, messages: [],
      claimed: { messages: [{ dir: "consent", text: event.text, aiOk: false }], reply: { texts: [KAKAO_CUSTOMER.consentAck], buttons: false } },
    };
  }
  // 안내 전 첫 말 — AI 에 가지 않는다. AI 답 초안이 켜진 홈페이지면 접수 한 줄 + 안내 + 단추(한 번)
  if (!noticed && context.aiOn && choice === "none") {
    return {
      ensureThread: true, claim: "notice", thread: base, reply: received,
      messages: [{ dir: "in", text: event.text, aiOk: false }],
      claimed: { messages: [{ dir: "notice", text: context.notice, aiOk: false }], reply: { texts: [receivedLine(event.friend), context.notice], buttons: true } },
    };
  }
  // 동의한 대화의 글만 AI 에 갈 수 있다(홈페이지 스위치 · 거절은 초안을 쓸 때 대화 줄에서 다시 본다)
  return { ensureThread: true, thread: base, messages: [{ dir: "in", text: event.text, aiOk: event.plain && choice === "consented" }], reply: received };
}

type QuickReply = { label: string; action: "message"; messageText: string; extra: Record<string, string> };
/** 안내 아래 바로가기 단추 둘 — 누르면 …Say 가 손님 말로 나가고 우리 값이 extra 로 온다(문서: 바로가기 10개 이하 · 글 14자) */
export const KAKAO_QUICK_REPLIES: readonly QuickReply[] = [
  { label: KAKAO_CUSTOMER.consentButton, action: "message", messageText: KAKAO_CUSTOMER.consentSay, extra: { [KAKAO_EXTRA_KEY]: KAKAO_CONSENT_CODE } },
  { label: KAKAO_CUSTOMER.refuseButton, action: "message", messageText: KAKAO_CUSTOMER.refuseSay, extra: { [KAKAO_EXTRA_KEY]: KAKAO_REFUSE_CODE } },
];

export type SkillResponse = { version: "2.0"; template: { outputs: Array<{ simpleText: { text: string } }>; quickReplies?: QuickReply[] } };
/** 스킬 응답 2.0(문서: version 필수 · 말풍선 1~3개 · simpleText 1,000자) */
export function skillResponse(reply: SkillReply): SkillResponse {
  const outputs = reply.texts.slice(0, 3).map((text) => ({ simpleText: { text: text.slice(0, 1000) } }));
  return { version: "2.0", template: reply.buttons ? { outputs, quickReplies: [...KAKAO_QUICK_REPLIES] } : { outputs } };
}
