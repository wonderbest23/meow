import { normalizeText } from "../cs-reply/mask";
import { TALKTALK_LIMITS } from "./config";
import { REFUSAL_WORDS, TALK_CUSTOMER, TALK_UI, fillTalk } from "./copy";

/*
 * 톡톡이 보내 주는 일 읽기 · 할 일 정하기 — 순수 코드(저장 · 네트워크 없음). 받는 길(app/api/inbound/talktalk/[token])이 이 결과대로 적고 답한다.
 *
 *   open  손님이 대화창에 들어옴. options.under14 로 나이를 안다(문서: open 에 늘 들어 있다).
 *         AI 답 초안이 켜진 홈페이지 · 만 14세 이상 · 안내를 아직 안 보낸 손님이면 같은 응답으로 안내를 한 번 보낸다.
 *         상담사가 대화를 잡고 있으면 보내지 않는다 — standby 는 손님 말의 속성이라(문서 handover) 그 대화의 마지막 손님 말이 standby 였으면 안내하지 않는다.
 *         바뀐 것이 없으면 대화 줄을 고치지 않는다(다시 열어도 보관 기한이 밀리지 않는다).
 *   send  손님 말. 안내를 보낸 뒤 · standby 가 아닌 말만 AI 에 갈 수 있다(aiOk). 'AI 빼고'면 그 대화는 다시 AI 에 가지 않고,
 *         확인 한 줄을 대화마다 한 번만 보낸다(standby 면 안 보냄). 그 밖에는 혼자 답하지 않는다 — 답은 사장님이 한다.
 *   echo  파트너센터 상담사 · 챗봇이 보낸 말이 되돌아옴. 절대 다시 보내지 않는다(끝없이 오간다 — 문서 주의).
 *         10분 안에 우리가 보낸 말(보내는 중 · 갔는지 모름 포함)과 같으면 그 줄이 보내졌다는 표시로만 쓴다(confirm) — 같은지는 양쪽에 같은 정리(talkTextKey)를 한 뒤.
 *         그 밖에 sourceId 1(상담사)이거나 sourceId 가 없으면 사장님이 파트너센터에서 답한 것으로 적는다. 다른 숫자(챗봇)는 버린다.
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

/**
 * 적어 두는 글의 정리 — 받은 말(readMessage)과 echo 비교(우리가 보낸 말)가 같은 정리를 지난다.
 * 줄바꿈 모양 · 제어 문자 · 빈 줄 셋 이상 · 앞뒤 빈칸 · 1,000자 자르기.
 */
export function talkTextKey(text: string): string {
  return normalizeText(text).replace(/\r\n?/g, "\n").replace(CONTROL, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, TALKTALK_LIMITS.messageChars);
}

/** 안심번호 상담 요청('050719003814,2026-12-30') — 사장님이 걸 수 있게 번호 · 기한을 보여 주는 표시 줄 */
function vphoneLine(value: unknown): string {
  const match = typeof value === "string" ? /^\s*(\d{6,15}),(\d{4}-\d{2}-\d{2})\s*$/.exec(value) : null;
  return match ? fillTalk(TALK_UI.vphone, { number: match[1], until: match[2] }) : TALK_UI.vphoneOnly;
}

/** 적어 둘 글 — 손님이 쓴 글이 아닌 메시지(사진 · 스티커 · 카드 · 안심번호 요청)는 짧은 표시로(plain false — AI 에 가지 않는다) */
export function readMessage(raw: Record<string, unknown>): { text: string; plain: boolean } {
  const text = objectOf(raw.textContent);
  if (text.inputType === "sticker") return { text: TALK_UI.sticker, plain: false };
  if (text.inputType === "vphone") return { text: vphoneLine(text.text), plain: false };
  if (typeof text.text === "string") {
    const clean = talkTextKey(text.text);
    if (clean) return { text: clean, plain: true };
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

/*
 * 'AI 빼고' 같은 거절인지 — 낱말 표는 copy.ts REFUSAL_WORDS.
 *   AI 를 가리키는 말 → (같은 마디 안에서) 조사 · 짧은 말 0~4개 → 거절 술어. 술어 바로 뒤가 물음표로 끝나는 낱말이면 물음이다.
 *   영문 'ai' · 'a.i' · 'a i' 는 앞뒤가 영문자가 아닐 때만(Thai · Chai · Dubai · said 는 아니다).
 *   마디는 빈칸 · 따옴표로만 이어진다 — 쉼표 · 마침표 · 다른 낱말이 끼면 다른 마디다('AI로 만든 사진 말고'는 거절이 아니다).
 */
const escapeWord = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s*");
const anyOf = (words: readonly string[]) => [...words].sort((a, b) => b.length - a.length).map(escapeWord).join("|");
const GAP = "[\\s'\"‘’“”]*";
const AI_WORD = `(?:(?<![a-z])a\\s?\\.?\\s?i\\.?(?![a-z])|${anyOf(REFUSAL_WORDS.ai)})`;
const BETWEEN = `(?:${GAP}(?:(?:${anyOf(REFUSAL_WORDS.fillers)})(?:${anyOf(REFUSAL_WORDS.particles)})?|${anyOf(REFUSAL_WORDS.particles)})){0,4}`;
const REFUSAL = new RegExp(`${AI_WORD}${BETWEEN}${GAP}(?:${anyOf(REFUSAL_WORDS.predicates)})(?![^\\s]*\\?)`, "u");

export function isRefusal(text: string): boolean {
  return REFUSAL.test(normalizeText(text).toLowerCase());
}

/** standby: 그 대화의 마지막 손님 말(또는 open)이 standby 였나 — 상담사가 응대 중 */
export type ThreadFacts = { noticeAt: string | null; age: Age; aiChoice: AiChoice; standby: boolean };
export type InboundPatch = Partial<{ age: Age; noticeAt: string; aiChoice: AiChoice; lastInAt: string; lastText: string; lastOutAt: string; answeredAt: string | null; standby: boolean }>;
export type MessageState = "done" | "sending" | "unknown";
/** 우리가 최근에 보낸 말(echo 맞추기) */
export type RecentOut = { id: string; text: string; at: string; state: MessageState };
export type Decision = {
  /** 대화 줄을 만들지(없으면) — 무시하는 일은 만들지 않는다 */
  ensureThread: boolean;
  thread?: InboundPatch;
  messages: Array<{ dir: MessageDir; text: string; aiOk: boolean }>;
  /** 같은 응답으로 손님에게 보낼 한 줄 */
  reply?: string;
  /** echo 로 보내졌음이 확인된 우리 말(보내는 중 · 갔는지 모름 → 보냄) */
  confirm?: string;
};

export function decideTalkEvent(
  event: TalkEvent,
  thread: ThreadFacts | null,
  context: { aiOn: boolean; now: string; notice: string; recentOut: ReadonlyArray<RecentOut> },
): Decision {
  const nothing: Decision = { ensureThread: false, messages: [] };
  if (event.kind === "ignore") return nothing;
  const now = context.now;

  if (event.kind === "open") {
    const age: Age = event.under14 === true ? "under14" : event.under14 === false ? "ok" : thread?.age ?? "unknown";
    const standby = event.standby || thread?.standby === true;
    const patch: InboundPatch = {};
    if (age !== (thread?.age ?? "unknown")) patch.age = age;
    if (event.standby && thread?.standby !== true) patch.standby = true;
    const sendNotice = context.aiOn && !standby && age === "ok" && !thread?.noticeAt && thread?.aiChoice !== "refused";
    // 바뀐 것이 없으면 줄을 고치지 않는다 — 다시 열어도 대화 줄의 시각이 그대로다
    if (!sendNotice) return { ensureThread: true, thread: Object.keys(patch).length ? patch : undefined, messages: [] };
    return { ensureThread: true, thread: { ...patch, noticeAt: now }, messages: [{ dir: "notice", text: context.notice, aiOk: false }], reply: context.notice };
  }

  if (event.kind === "send") {
    const base: InboundPatch = { lastInAt: now, lastText: event.text, answeredAt: null, standby: event.standby };
    if (event.plain && isRefusal(event.text)) {
      // 확인 한 줄은 대화마다 한 번 — 되풀이한 거절은 적기만 한다 · 상담사가 응대 중(standby)이면 보내지 않는다
      const ack = !event.standby && thread?.aiChoice !== "refused";
      return {
        ensureThread: true, thread: { ...base, aiChoice: "refused" },
        messages: [{ dir: "in", text: event.text, aiOk: false }, ...(ack ? [{ dir: "auto" as const, text: TALK_CUSTOMER.refusedAck, aiOk: false }] : [])],
        reply: ack ? TALK_CUSTOMER.refusedAck : undefined,
      };
    }
    // 안내를 본 뒤에 손님이 쓴 글만 AI 에 갈 수 있다 — 상담사가 응대 중인 말(standby)은 적기만(나이 · 거절 · 홈페이지 스위치는 초안을 쓸 때 대화 줄에서 다시 본다)
    return { ensureThread: true, thread: base, messages: [{ dir: "in", text: event.text, aiOk: event.plain && !event.standby && Boolean(thread?.noticeAt) }] };
  }

  // echo — 다시 보내지 않는다. 우리가 보낸 말이면 그 줄이 보내졌다는 표시로만
  const since = Date.parse(now) - TALKTALK_LIMITS.echoMatchMs;
  const key = talkTextKey(event.text);
  const ours = event.source === "partner" ? null : [...context.recentOut].reverse().find((item) => Date.parse(item.at) >= since && talkTextKey(item.text) === key) ?? null;
  if (ours) return { ...nothing, confirm: ours.state === "done" ? undefined : ours.id };
  if (event.source === "bot") return nothing;
  return { ensureThread: true, thread: { lastOutAt: now, answeredAt: now }, messages: [{ dir: "partner", text: event.text, aiOk: false }] };
}

/** 톡톡에 같은 응답으로 돌려줄 몸(문서: 응답 body 에 send 이벤트 — user 는 무시된다) */
export function syncReplyBody(text: string): { event: "send"; textContent: { text: string } } {
  return { event: "send", textContent: { text } };
}
