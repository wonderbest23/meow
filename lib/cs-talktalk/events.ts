import { normalizeText } from "../cs-reply/mask";
import { TALKTALK_LIMITS } from "./config";
import { REFUSAL_WORDS, TALK_CUSTOMER, TALK_UI } from "./copy";

/*
 * 톡톡이 보내 주는 일 읽기 · 할 일 정하기 — 순수 코드(저장 · 네트워크 없음). 받는 길(app/api/inbound/talktalk/[token])이 이 결과대로 적고 답한다.
 *
 *   open  손님이 대화창에 들어옴. options.under14 로 나이를 안다(문서: open 에 늘 들어 있다).
 *         AI 답 초안이 켜진 홈페이지 · 만 14세 이상 · 안내를 아직 안 보낸 손님이면 같은 응답으로 안내를 한 번 보낸다.
 *         상담사가 대화를 잡고 있으면(standby) 보내지 않는다.
 *   send  손님 말. 안내를 보낸 뒤의 말만 AI 에 갈 수 있다(aiOk). 'AI 빼고'면 그 대화는 다시 AI 에 가지 않고, 확인 한 줄만 보낸다(standby 면 안 보냄).
 *         그 밖에는 혼자 답하지 않는다 — 답은 사장님이 한다.
 *   echo  파트너센터 상담사 · 챗봇이 보낸 말이 되돌아옴. 절대 다시 보내지 않는다(끝없이 오간다 — 문서 주의).
 *         sourceId 1 = 상담사 → 사장님이 답한 것으로 적는다. 다른 숫자 = 챗봇(우리)이 보낸 것 → 버린다.
 *         sourceId 가 없으면 10분 안에 우리가 보낸 말과 같은지로 가린다.
 *   그 밖(leave · friend · action · handover …)은 적지도 답하지도 않는다.
 */
export type Age = "unknown" | "under14" | "ok";
export type AiChoice = "notice" | "refused";
export type MessageDir = "in" | "out" | "partner" | "notice" | "auto";

export type TalkEvent =
  | { kind: "open"; user: string; under14: boolean | null; standby: boolean }
  | { kind: "send"; user: string; text: string; /** 손님이 쓴 글인가(사진 · 스티커 · 카드 표시가 아니라) — 글만 AI 초안 재료가 된다 */ plain: boolean; standby: boolean }
  | { kind: "echo"; user: string; text: string; source: "partner" | "bot" | "unknown" }
  | { kind: "ignore" };

const USER = /^[A-Za-z0-9_-]{1,128}$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** 적어 둘 글 — 글이 없는 메시지(사진 · 스티커 · 카드)는 짧은 표시로(plain false) */
export function readMessage(raw: Record<string, unknown>): { text: string; plain: boolean } {
  const text = objectOf(raw.textContent);
  if (text.inputType === "sticker") return { text: TALK_UI.sticker, plain: false };
  if (typeof text.text === "string") {
    const clean = normalizeText(text.text).replace(CONTROL, "").replace(/\n{3,}/g, "\n\n").trim();
    if (clean) return { text: clean.slice(0, TALKTALK_LIMITS.messageChars), plain: true };
  }
  if (raw.imageContent && typeof raw.imageContent === "object") return { text: TALK_UI.photo, plain: false };
  if (raw.compositeContent && typeof raw.compositeContent === "object") return { text: TALK_UI.card, plain: false };
  return { text: TALK_UI.noText, plain: false };
}
export const messageText = (raw: Record<string, unknown>): string => readMessage(raw).text;

export function readTalkEvent(body: unknown): TalkEvent {
  const raw = objectOf(body);
  if (typeof raw.user !== "string" || !USER.test(raw.user)) return { kind: "ignore" };
  const user = raw.user;
  const options = objectOf(raw.options);
  const standby = raw.standby === true;
  if (raw.event === "open") return { kind: "open", user, under14: typeof options.under14 === "boolean" ? options.under14 : null, standby };
  if (raw.event === "send") return { kind: "send", user, ...readMessage(raw), standby };
  if (raw.event === "echo" && raw.echoedEvent === "send") {
    const source = options.sourceId === 1 ? "partner" : typeof options.sourceId === "number" ? "bot" : "unknown";
    return { kind: "echo", user, text: messageText(raw), source };
  }
  return { kind: "ignore" };
}

/** 'AI 빼고' 같은 거절인지 — 띄어쓰기 · 문장부호를 지우고 표(REFUSAL_WORDS)의 말이 들어 있는지 */
export function isRefusal(text: string): boolean {
  const key = normalizeText(text).toLowerCase().replace(/[\s.,!?~·…'"`\-_()[\]{}<>:;^*]/g, "");
  return REFUSAL_WORDS.some((word) => key.includes(word));
}

export type ThreadFacts = { noticeAt: string | null; age: Age; aiChoice: AiChoice };
export type InboundPatch = Partial<{ age: Age; noticeAt: string; aiChoice: AiChoice; lastInAt: string; lastText: string; lastOutAt: string; answeredAt: string | null }>;
export type Decision = {
  /** 대화 줄을 만들지(없으면) — 무시하는 일은 만들지 않는다 */
  ensureThread: boolean;
  thread?: InboundPatch;
  messages: Array<{ dir: MessageDir; text: string; aiOk: boolean }>;
  /** 같은 응답으로 손님에게 보낼 한 줄 */
  reply?: string;
};

const sameText = (a: string, b: string) => normalizeText(a).trim() === normalizeText(b).trim();

export function decideTalkEvent(
  event: TalkEvent,
  thread: ThreadFacts | null,
  context: { aiOn: boolean; now: string; notice: string; recentOut: ReadonlyArray<{ text: string; at: string }> },
): Decision {
  const nothing: Decision = { ensureThread: false, messages: [] };
  if (event.kind === "ignore") return nothing;
  const now = context.now;

  if (event.kind === "open") {
    const age: Age = event.under14 === true ? "under14" : event.under14 === false ? "ok" : thread?.age ?? "unknown";
    const sendNotice = context.aiOn && !event.standby && age === "ok" && !thread?.noticeAt && thread?.aiChoice !== "refused";
    if (!sendNotice) return { ensureThread: true, thread: { age }, messages: [] };
    return { ensureThread: true, thread: { age, noticeAt: now }, messages: [{ dir: "notice", text: context.notice, aiOk: false }], reply: context.notice };
  }

  if (event.kind === "send") {
    if (event.plain && isRefusal(event.text)) {
      const ack = event.standby ? [] : [{ dir: "auto" as const, text: TALK_CUSTOMER.refusedAck, aiOk: false }];
      return { ensureThread: true, thread: { aiChoice: "refused", lastInAt: now, lastText: event.text, answeredAt: null }, messages: [{ dir: "in", text: event.text, aiOk: false }, ...ack], reply: event.standby ? undefined : TALK_CUSTOMER.refusedAck };
    }
    // 안내를 본 뒤에 손님이 쓴 글만 AI 에 갈 수 있다(나이 · 거절 · 홈페이지 스위치는 초안을 쓸 때 대화 줄에서 다시 본다)
    return { ensureThread: true, thread: { lastInAt: now, lastText: event.text, answeredAt: null }, messages: [{ dir: "in", text: event.text, aiOk: event.plain && Boolean(thread?.noticeAt) }] };
  }

  // echo — 다시 보내지 않는다
  if (event.source === "bot") return nothing;
  if (event.source === "unknown") {
    const since = Date.parse(now) - TALKTALK_LIMITS.echoMatchMs;
    if (context.recentOut.some((item) => Date.parse(item.at) >= since && sameText(item.text, event.text))) return nothing;
  }
  return { ensureThread: true, thread: { lastOutAt: now, answeredAt: now }, messages: [{ dir: "partner", text: event.text, aiOk: false }] };
}

/** 톡톡에 같은 응답으로 돌려줄 몸(문서: 응답 body 에 send 이벤트 — user 는 무시된다) */
export function syncReplyBody(text: string): { event: "send"; textContent: { text: string } } {
  return { event: "send", textContent: { text } };
}
