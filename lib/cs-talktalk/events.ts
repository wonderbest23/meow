import { normalizeText } from "../cs-reply/mask";
import { TALKTALK_LIMITS, TALKTALK_REFUSE_CODE } from "./config";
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
  | { kind: "send"; user: string; text: string; /** 손님이 쓴 글인가(사진 · 스티커 · 카드 표시가 아니라) — 글만 AI 초안 재료가 된다 */ plain: boolean; standby: boolean;
      /** 안내의 [AI 빼고] 단추로 온 말인가(textContent.code 가 우리 값) — 글과 상관없이 거절 */ refuseButton: boolean }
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
  if (raw.event === "send") return { kind: "send", user, ...readMessage(raw), standby, refuseButton: objectOf(raw.textContent).code === TALKTALK_REFUSE_CODE };
  if (raw.event === "echo" && raw.echoedEvent === "send") {
    const source = options.sourceId === 1 ? "partner" : typeof options.sourceId === "number" ? "bot" : "unknown";
    return { kind: "echo", user, text: messageText(raw), source };
  }
  return { kind: "ignore" };
}

/*
 * 'AI 빼고' 같은 거절인지 — 낱말 표는 copy.ts REFUSAL_WORDS(문법은 그 표에서만 만든다 — 사업마다 낱말을 덧붙이지 않는다).
 *   ① AI 말 → (같은 마디 안에서) 조사 · 짧은 말 0~5개 → 거절 술어
 *   ② 안내를 보낸 대화에서만: 첫 마디가 홀로 쓴 거절('동의하지 않습니다')
 *   ③ 사람 말 → 조사 → '직접' → 사람을 찾는 술어('사람이 답해 주세요')
 *   술어 뒤 — 같은 낱말이 물음 · 조건으로 끝나거나('안 쓰나요?' · '안 하면' · '없이도') 두 번 부정이면('싫지 않' · '빼지 마' · '거부 안 해요') 거절이 아니다.
 *   '없이' 바로 뒤 기간 · 숫자('없이 3일째')도 거절이 아니다.
 *   영문 낱말은 앞뒤가 영문자가 아닐 때만(Thai · Chai · Dubai · said 는 아니다) · 한 글자 한국어 말(봇)은 앞이 한글이 아닐 때만(로봇 아님).
 *   마디는 빈칸 · 따옴표로만 이어진다 — 쉼표 · 마침표 · 다른 낱말이 끼면 다른 마디다('AI로 만든 사진 말고'는 거절이 아니다).
 */
const escapeWord = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s*");
/** 이름 낱말(AI 말 · 사람 말) — 영문은 앞뒤가 영문자가 아닐 때만, 한 글자 한국어는 앞이 한글이 아닐 때만 */
const nameOf = (word: string) => {
  const body = escapeWord(word);
  if (/^[a-z]+$/.test(word)) return `(?<![a-z])${body}(?![a-z])`;
  if (/^[가-힣]$/.test(word)) return `(?<![가-힣])${body}`;
  return body;
};
const byLength = (words: readonly string[]) => [...words].sort((a, b) => b.length - a.length);
const anyOf = (words: readonly string[]) => byLength(words).map(escapeWord).join("|");
const anyName = (words: readonly string[]) => byLength(words).map(nameOf).join("|");
const GAP = "[\\s'\"‘’“”\\[\\]]*";
const AI_WORD = `(?:(?<![a-z])a\\s?\\.?\\s?i\\.?(?![a-z])|${anyName(REFUSAL_WORDS.ai)})`;
const PARTICLE = `(?:${anyOf(REFUSAL_WORDS.particles)})`;
const BETWEEN = `(?:${GAP}(?:(?:${anyOf(REFUSAL_WORDS.fillers)})${PARTICLE}?|${PARTICLE})){0,5}`;
/** 술어 뒤 — 같은 낱말의 끝이 물음 · 조건이거나 두 번 부정이면 거절이 아니다 */
const WORD_TAIL = "[^\\s.,!?~]*?";
const NOT_ASKING = [
  "(?![^\\s.,!~]*\\?)",
  `(?!${WORD_TAIL}(?:나요|나|까요|까|니|냐|는지|던가)(?=[\\s.,!?~ㅎㅋㅠㅜ]|$))`,
  // 조건 '…면' · '…도'는 거절이 아니다 — 다만 바람('…면 해요 · 좋겠어요', '…도 돼요')은 거절이다
  `(?!${WORD_TAIL}면(?=[\\s.,!?~ㅎㅋㅠㅜ]|$)(?!\\s*(?:해요|해\\s*주|합니다|좋겠|싶)))`,
  `(?!${WORD_TAIL}도(?=[\\s.,!?~ㅎㅋㅠㅜ]|$)(?!\\s*(?:돼|괜찮|됩)[^\\s?]*(?=[\\s.!~]|$)))`,
  `(?![^\\s.,!?~]*(?:지[는도만]?|진)\\s*(?:않|안|마|말|못))`,
  // 바로 다음 낱말이 부정이면 거절을 부정한 것이다('AI는 거부 안 해요')
  `(?![^\\s.,!?~]*\\s+(?:안\\s*(?:해|하|함|할|합)|하지\\s*않|않))`,
].join("");
const PREDICATE = REFUSAL_WORDS.predicates.map((word) => (word === "없이"
  ? `없이(?!\\s*(?:[0-9０-９]|${anyOf(REFUSAL_WORDS.notAfterWithout)}))`
  : /^[a-z]+$/.test(word) ? `(?<![a-z])${escapeWord(word)}(?![a-z0-9])` : escapeWord(word))).sort((a, b) => b.length - a.length).join("|");
const WITH_AI = `${AI_WORD}${BETWEEN}${GAP}(?:${PREDICATE})${NOT_ASKING}`;
const PEOPLE = `(?<![가-힣])(?:${anyName(REFUSAL_WORDS.people)})${PARTICLE}?${GAP}(?:직접${GAP})?(?:${anyOf(REFUSAL_WORDS.peopleAsk)})${NOT_ASKING}`;
const INSTEAD = `(?:${anyOf(REFUSAL_WORDS.insteadOf)})${GAP}(?:${anyOf(REFUSAL_WORDS.insteadPeople)})${NOT_ASKING}`;
const BEFORE = `(?:${anyName(REFUSAL_WORDS.before)})${GAP}${AI_WORD}${NOT_ASKING}`;
const REFUSAL = new RegExp(`${WITH_AI}|${PEOPLE}|${INSTEAD}|${BEFORE}`, "u");
/** 안내 뒤 첫 마디 — 홀로 쓴 거절(앞에 '아니요 · 저는'은 와도 된다) */
const ALONE = new RegExp(`^${GAP}(?:(?:${anyOf(REFUSAL_WORDS.aloneLead)})[\\s,.!~]*)*(?:${anyOf(REFUSAL_WORDS.alone)})${NOT_ASKING}`, "u");

/** afterNotice: 이 대화에 안내를 보냈나 — 홀로 쓴 거절('동의하지 않습니다')은 안내에 대한 대답일 때만 거절이다 */
export function isRefusal(text: string, options: { afterNotice?: boolean } = {}): boolean {
  const clean = normalizeText(text).toLowerCase();
  return REFUSAL.test(clean) || (options.afterNotice === true && ALONE.test(clean));
}

/** standby: 그 대화의 마지막 손님 말(또는 open)이 standby 였나 — 상담사가 응대 중 */
export type ThreadFacts = { noticeAt: string | null; age: Age; aiChoice: AiChoice; standby: boolean };
/** 받는 길이 조건 없이 고치는 칸 — 안내 보낸 때 · 거절은 claim(조건부 update)으로만 바꾼다 */
export type InboundPatch = Partial<{ age: Age; lastInAt: string; lastText: string; lastOutAt: string; answeredAt: string | null; standby: boolean }>;
export type MessageState = "done" | "sending" | "unknown";
/**
 * 우리가 최근에 보낸 말(echo 맞추기). echoed: 출처 없는 echo 로 이미 맞춘 줄(한 줄에 echo 는 하나 — 그 뒤 같은 글은 사장님이 파트너센터에서 보낸 것이다).
 * inAfter: 그 뒤에 손님 말이 왔나(갔는지 모름이던 답이 echo 로 보냄이 돼도 그 뒤 손님 말까지 답한 것으로 치지 않는다).
 */
export type RecentOut = { id: string; text: string; at: string; state: MessageState; echoed: boolean; inAfter: boolean };
type NewLine = { dir: MessageDir; text: string; aiOk: boolean };
export type Decision = {
  /** 대화 줄을 만들지(없으면) — 무시하는 일은 만들지 않는다 */
  ensureThread: boolean;
  /**
   * 먼저 잡을 것 — 조건부 update(store.claimNotice · claimRefusal)로 바뀐 쪽만 claimed 를 적고 보낸다(같은 손님의 일이 거의 동시에 둘 와도 안내 · 확인은 한 번).
   * 거절은 말을 적기 전에 잡는다 — 그 사이에 연 초안이 거절 직전 말로 AI 를 부르지 않게.
   */
  claim?: "notice" | "refuse";
  claimed?: { messages: NewLine[]; reply: { text: string; refuseButton: boolean } };
  thread?: InboundPatch;
  messages: NewLine[];
  /**
   * echo 로 보내졌음이 확인된 우리 말 — from 상태일 때만 보냄으로(조건부). consume: 출처 없는 echo 라 이 줄의 echo 로 친다.
   * answered: 갔는지 모름이던 답이 보냄이 됐고 그 뒤 손님 말이 없다 — 대화를 답한 것으로(답한 때 · 마지막으로 보낸 때).
   */
  confirm?: { id: string; from: MessageState; consume: boolean; answered: boolean };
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
    const thin: Decision = { ensureThread: true, thread: Object.keys(patch).length ? patch : undefined, messages: [] };
    if (!sendNotice) return thin;
    return { ...thin, claim: "notice", claimed: { messages: [{ dir: "notice", text: context.notice, aiOk: false }], reply: { text: context.notice, refuseButton: true } } };
  }

  if (event.kind === "send") {
    const base: InboundPatch = { lastInAt: now, lastText: event.text, answeredAt: null, standby: event.standby };
    const noticed = Boolean(thread?.noticeAt);
    if (event.refuseButton || (event.plain && isRefusal(event.text, { afterNotice: noticed }))) {
      // 확인 한 줄은 대화마다 한 번(거절을 처음 잡은 쪽만) · 안내를 보낸 대화에서만 · 상담사가 응대 중(standby)이면 보내지 않는다
      const ack = noticed && !event.standby;
      return {
        ensureThread: true, claim: "refuse", thread: base,
        messages: [{ dir: "in", text: event.text, aiOk: false }],
        claimed: ack ? { messages: [{ dir: "auto", text: TALK_CUSTOMER.refusedAck, aiOk: false }], reply: { text: TALK_CUSTOMER.refusedAck, refuseButton: false } } : undefined,
      };
    }
    // 안내를 본 뒤에 손님이 쓴 글만 AI 에 갈 수 있다 — 상담사가 응대 중인 말(standby)은 적기만(나이 · 거절 · 홈페이지 스위치는 초안을 쓸 때 대화 줄에서 다시 본다)
    return { ensureThread: true, thread: base, messages: [{ dir: "in", text: event.text, aiOk: event.plain && !event.standby && noticed }] };
  }

  // echo — 다시 보내지 않는다. 우리가 보낸 말이면 그 줄이 보내졌다는 표시로만
  const since = Date.parse(now) - TALKTALK_LIMITS.echoMatchMs;
  const key = talkTextKey(event.text);
  const consume = event.source === "unknown";
  const ours = event.source === "partner" ? null
    : [...context.recentOut].reverse().find((item) => Date.parse(item.at) >= since && talkTextKey(item.text) === key && !(consume && item.echoed)) ?? null;
  if (ours) {
    if (ours.state === "done" && !consume) return nothing;
    return { ...nothing, confirm: { id: ours.id, from: ours.state, consume, answered: ours.state === "unknown" && !ours.inAfter } };
  }
  if (event.source === "bot") return nothing;
  return { ensureThread: true, thread: { lastOutAt: now, answeredAt: now }, messages: [{ dir: "partner", text: event.text, aiOk: false }] };
}

type QuickButton = { type: "TEXT"; data: { title: string; code: string } };
export type SyncReply = { event: "send"; textContent: { text: string; quickReply?: { buttonList: QuickButton[] } } };
/** 안내 아래 [AI 빼고] 빠른 답 단추(문서 README '퀵 버튼' — textContent.quickReply.buttonList · TEXT 단추 title 10자 · code) */
export const REFUSE_BUTTON: QuickButton = { type: "TEXT", data: { title: TALK_CUSTOMER.refuseButton, code: TALKTALK_REFUSE_CODE } };

/** 톡톡에 같은 응답으로 돌려줄 몸(문서: 응답 body 에 send 이벤트 — user 는 무시된다). buttons: 빠른 답 단추 */
export function syncReplyBody(text: string, buttons: readonly QuickButton[] = []): SyncReply {
  return { event: "send", textContent: buttons.length ? { text, quickReply: { buttonList: [...buttons] } } : { text } };
}
