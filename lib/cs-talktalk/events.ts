import { normalizeText } from "../cs-reply/mask";
import { sensitiveKind } from "../cs-reply/sensitive";
import { cutChars } from "../cs-reply/text";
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
 *         판정(거절 · 민감 · 단추 · 사진 · standby)은 받은 글 전체로 한다 — 1,000자로 자르는 것은 적어 두는 글(talkTextKey)뿐이다(대조 4차 1).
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

/** 짝 없는 UTF-16 반쪽 글자 — 데이터베이스(jsonb)가 거부한다 */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** 글자(코드 포인트) 단위 자르기 — lib/cs-* 전체가 lib/cs-reply/text.ts 의 함수 하나를 쓴다(rule-talktalk 32 · rule-inquiry-flow F8) */
export { cutChars };

/** 받은 글의 정리(자르지 않는다) — 줄바꿈 모양 · 제어 문자 · 반쪽 글자 · 빈 줄 셋 이상 · 앞뒤 빈칸. 판정은 이 글로 한다 */
export function talkClean(text: string): string {
  return normalizeText(text).replace(/\r\n?/g, "\n").replace(CONTROL, "").replace(LONE_SURROGATE, "").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * 적어 두는 글 — 정리 + 1,000자(글자 단위). 자르는 곳은 이 한 곳이다: 저장하는 말 · 대화 줄의 마지막 글 · AI 재료(저장된 글)가 모두 이 글이고,
 * echo 비교도 양쪽에 이 정리를 지난 뒤 견준다.
 */
export function talkTextKey(text: string): string {
  return cutChars(talkClean(text), TALKTALK_LIMITS.messageChars);
}

/** 안심번호 상담 요청('050719003814,2026-12-30') — 사장님이 걸 수 있게 번호 · 기한을 보여 주는 표시 줄 */
function vphoneLine(value: unknown): string {
  const match = typeof value === "string" ? /^\s*(\d{6,15}),(\d{4}-\d{2}-\d{2})\s*$/.exec(value) : null;
  return match ? fillTalk(TALK_UI.vphone, { number: match[1], until: match[2] }) : TALK_UI.vphoneOnly;
}

/** 받은 글(자르지 않음 — 판정용) — 손님이 쓴 글이 아닌 메시지(사진 · 스티커 · 카드 · 안심번호 요청)는 짧은 표시로(plain false — AI 에 가지 않는다) */
export function readMessage(raw: Record<string, unknown>): { text: string; plain: boolean } {
  const text = objectOf(raw.textContent);
  if (text.inputType === "sticker") return { text: TALK_UI.sticker, plain: false };
  if (text.inputType === "vphone") return { text: vphoneLine(text.text), plain: false };
  if (typeof text.text === "string") {
    const clean = talkClean(text.text);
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
 * 'AI 빼고' 같은 거절인지 — '닻 + 신호'(낱말 표는 copy.ts REFUSAL_WORDS 한 곳 · 읽는 법만 여기).
 *   ① AI 말(닻) 뒤 같은 마디에 거절 신호 — 신호는 어간만 보고 뒤(어미 · 띄어쓰기 · 합니다체 · 지 않 · 았으면 · 겠)는 무엇이든 받는다.
 *   ② 안내 바로 뒤 손님 말만: 짧은 글의 첫 마디가 홀로 쓴 거절.
 *   ③ 사람을 기계와 견주어 찾는 말 · ④ 'AI(기계) 말고 · 대신 사람'.
 *   거절이 아닌 꼴은 신호마다 그 뒤를 본다(signalHolds) — 표에 활용꼴을 적지 않는다.
 */
const W = REFUSAL_WORDS;
const escapeWord = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s*");
const byLength = (words: readonly string[]) => [...words].sort((a, b) => b.length - a.length);
const anyOf = (words: readonly string[]) => byLength(words).map(escapeWord).join("|");
/** 이름 낱말 — 영문은 앞뒤가 영문자가 아닐 때만, 한 글자 한국어는 앞이 한글이 아닐 때만 */
const nameOf = (word: string) => {
  const body = escapeWord(word);
  if (/^[a-z]+$/.test(word)) return `(?<![a-z])${body}(?![a-z])`;
  if (/^[가-힣]$/.test(word)) return `(?<![가-힣])${body}`;
  return body;
};
const anyName = (words: readonly string[]) => byLength(words).map(nameOf).join("|");
/** 한 낱말짜리 표 말(영문 · 한 글자) — 낱말 첫머리에서만(앞이 빈칸 · 처음 · 짧은 말 + 조사) */
const PARTICLE = `(?:${anyOf(W.particles)})`;
const FILLER = `(?:${anyOf(W.fillers)})`;
const START = "(?<=^|\\s)";
const START_FILLED = `(?<=(?:^|\\s)(?:${FILLER}${PARTICLE}?)?)`;
/**
 * 신호 어간의 줄어든 지난 꼴 — 받침 없는 한 글자 어간에 받침 ㅆ(ㅡ 는 ㅓ 로): 빼 → 뺐 · 꺼 · 끄 → 껐 (대조 5차 권함 2).
 * 빼는 말(cut) · 거절 낱말(verb)의 어간에서 만든다 — 표에 활용꼴을 적지 않는다. 지난 꼴은 제 어간과 같은 자리 규칙을 따른다(PAST_STEM).
 */
const pastOf = (stem: string): string | null => {
  if (!/^[가-힣]$/u.test(stem)) return null;
  const code = stem.charCodeAt(0) - 0xac00;
  if (code % 28 !== 0) return null;
  const vowel = Math.floor(code / 28) % 21;
  return String.fromCharCode(0xac00 + Math.floor(code / 588) * 588 + (vowel === 18 ? 4 : vowel) * 28 + 20);
};
const PAST_STEM = new Map([...W.signals.cut, ...W.signals.verb].flatMap((stem) => { const past = pastOf(stem); return past ? [[past, stem] as const] : []; }));
/** 표 낱말 + 그 지난 꼴(어간이 cut · verb 에 있는 것만) */
const withPast = (words: readonly string[]) => [...new Set(words.flatMap((word) => [word, ...[...PAST_STEM].filter(([, stem]) => stem === word).map(([past]) => past)]))];
const signalSource = (word: string): string => {
  const stem = PAST_STEM.get(word) ?? word;
  if (word === "안") return `${START_FILLED}안(?!${anyOf(W.notAfterAn)})`;
  if (word === "못") return `${START_FILLED}못(?![생난])`;
  if (/^[a-z]+$/.test(word)) return `(?<![a-z])${escapeWord(word)}(?![a-z0-9])`;
  if (stem === "꺼" || stem === "끄" || word === "노" || word === "노노") return `${START}${word}`;
  return escapeWord(word);
};
type SignalKind = keyof typeof W.signals;
const SIGNAL_KINDS = Object.keys(W.signals) as SignalKind[];
const SIGNAL_WORDS = Object.fromEntries(SIGNAL_KINDS.map((kind) => [kind, kind === "cut" || kind === "verb" ? withPast(W.signals[kind]) : [...W.signals[kind]]])) as Record<SignalKind, string[]>;
const SIGNAL = Object.fromEntries(SIGNAL_KINDS.map((kind) => [kind, new RegExp(byLength(SIGNAL_WORDS[kind]).map(signalSource).join("|"), "gu")])) as Record<SignalKind, RegExp>;
const AI_ANCHOR = new RegExp(`${anyName(W.ai)}|(?<![a-z])ai(?![a-z])`, "gu");
const MACHINE_ANCHOR = new RegExp(`(?<![가-힣])(?:${anyOf(W.machine)})`, "gu");
const ASCII_AI = /(?<![a-z])a\s?\.?\s?i\.?(?![a-z])/g;
const DERIVATIVE = new RegExp(`^(?:${anyOf(W.derivatives)})`, "u");
const REQUEST = new RegExp(anyOf(W.requestAsk), "u");
const QUESTION_END = /(?:나요|나|까요|까|니|냐|는지|던가|[인는은]가요|[인는은]가)$/u;
const STRIP_END = /[.!?~,ㅎㅋㅠㅜ]+$/u;
const PERSON = new RegExp(`^(?:${anyOf([...W.people.human, ...W.people.agent, ...W.people.owner])})`, "u");
const END_TAIL = new RegExp(`^(?:${PARTICLE}?요?|${anyOf(W.endTail)})$`, "u");
const NOT_TERMINAL = new Set<string>(W.notTerminal);
const COUNT_AFTER = new RegExp(`^[가-힣]*\\s*(?:[0-9０-９]+\\s*(?:${anyOf(W.countUnits)})|${anyOf(W.notAfterWithout)})`, "u");
const NOMINAL = new RegExp(`^(?:${anyOf(W.nominalizers)})(?![가-힣])|^(?:${anyOf(W.nominalizers)})(?:${PARTICLE}|이에요|예요|입니다|이요|요|로|으로)`, "u");
const EVENT = new RegExp(`^(?:${anyOf(W.eventVerbs)})`, "u");
const VERB_CUT = anyOf([...SIGNAL_WORDS.verb, ...SIGNAL_WORDS.cut]);
/** 두 번 부정 — '싫지 않' · '빼지 마' · '거부 안 해요' · '거절 못 해요'는 거절을 부정한 말이라 신호에서 지운다 */
const DOUBLE_NEGATION = [
  new RegExp(`(?:${VERB_CUT})[^\\s]*?(?:지[는도만]?|진)\\s*(?:않|안|마|말|못)[^\\s]*`, "gu"),
  new RegExp(`${START}(?:${VERB_CUT})${PARTICLE}?\\s+(?:안\\s*(?:해|하|함|할|합)|하지\\s*않|않|못\\s*(?:해|하))[^\\s]*`, "gu"),
];

/** 조사 한 낱말 · 닻에 붙은 조사 · 짧은 말(+ 조사) 한 낱말 — 판정마다 다시 만들지 않게 한 번만(닻이 많은 긴 글에서 닻마다 정규식을 새로 만들면 느렸다) */
const PARTICLE_ONLY = new RegExp(`^${PARTICLE}$`, "u");
const PARTICLE_GLUED = new RegExp(`^(${PARTICLE})(?=[가-힣])`, "u");
const FILLER_WORD = new RegExp(`^(?:${FILLER})?${PARTICLE}?$`, "u");

const hasBatchimN = (syllable: string) => { const code = syllable.charCodeAt(0) - 0xac00; return code >= 0 && code < 11172 && code % 28 === 4; };
const stripEnd = (word: string) => word.replace(STRIP_END, "");
const isQuestion = (word: string) => word.includes("?") || QUESTION_END.test(stripEnd(word));
/** 마디를 끝내는 낱말 — 맺음말(…요 · …다 · …까 · …ㄹ게) · 물음 · 마침표 */
function isTerminal(word: string): boolean {
  if (/[.!?,]$/.test(word)) return true;
  const core = stripEnd(word);
  if (core.length < 2 || NOT_TERMINAL.has(core)) return false;
  if (/(?:요|다|죠|까|니|냐|래|네|함|음|됨|임)$/u.test(core) || QUESTION_END.test(core)) return true;
  return core.endsWith("게") && (core.charCodeAt(core.length - 2) - 0xac00) % 28 === 8;
}
/** text 의 낱말(빈칸 · 마침표 · ㅎㅋㅠㅜ 로 나눈 조각)이 모두 맺음 꼬리인가 — 처음 어긋난 낱말에서 멈춘다(긴 마디에서 글 전체를 바꿔 나누지 않게) */
const END_WORD = /[^ .!?~,ㅎㅋㅠㅜ]+/gu;
const endOnly = (text: string) => { for (const word of text.matchAll(END_WORD)) if (!END_TAIL.test(word[0])) return false; return true; };
/** text 를 빈칸으로 나눈 낱말(빈 낱말 빼고)이 모두 짧은 말(+ 조사)인가 — 처음 어긋난 낱말에서 멈춘다(마디 앞쪽 낱말 배열을 신호마다 새로 만들지 않게) */
function fillersOnly(text: string): boolean {
  for (let at = 0; at < text.length;) {
    const space = text.indexOf(" ", at);
    const end = space < 0 ? text.length : space;
    if (end > at && !FILLER_WORD.test(text.slice(at, end))) return false;
    at = end + 1;
  }
  return true;
}

function refusalText(text: string): string {
  const clean = [...normalizeText(text).toLowerCase()].map((char) => W.lookalike[char] ?? char).join("");
  return clean.replace(ASCII_AI, "ai").replace(/[\r\n\t]+/g, " ").replace(/['"‘’“”[\]「」『』]/g, " ").replace(/\s+/g, " ").trim();
}

/** 닻 뒤 마디 — 닻 낱말의 나머지 + 첫 맺음말까지(닻에 붙은 조사 · '요'만으로는 끝나지 않는다). 닻에 붙은 조사는 띄어 낸다 */
function scopeAfter(rest: string): string {
  const words = rest.split(" ");
  const first = PARTICLE_ONLY.test(words[0]) ? words[0] : words[0].replace(PARTICLE_GLUED, "$1 ");
  const out = [first];
  const firstCore = stripEnd(first.split(" ").at(-1) ?? "");
  const onlyParticle = END_TAIL.test(stripEnd(first).replace(/\s/g, "")) || !firstCore;
  if (!onlyParticle && isTerminal(first)) return first;
  for (const word of words.slice(1)) {
    out.push(word);
    if (isTerminal(word)) break;
  }
  return out.join(" ");
}

/** 글이 묻는 말인가 — 물음 꼴이거나 묻는 낱말(askWords) */
const ASK = new RegExp(anyOf(W.askWords), "u");
const sentenceAround = (text: string, at: number) => {
  const before = text.slice(0, at);
  const from = Math.max(before.lastIndexOf(". "), before.lastIndexOf("! "), before.lastIndexOf("? ")) + 1;
  const after = text.slice(at).search(/[.!?](?:\s|$)/);
  return text.slice(from, after < 0 ? text.length : at + after + 1);
};
const asks = (sentence: string) => sentence.includes("?") || ASK.test(sentence) || sentence.split(" ").some((word) => QUESTION_END.test(stripEnd(word)));
const TOPIC = new RegExp(`^의?\\s*(?:${anyOf(W.topicNouns)})`, "u");
const BEFORE = new RegExp(`(?:^|\\s)(?:${anyName(W.before)})\\s*$`, "u");

/** 조건 '…면' 뒤에 오면 부탁이 되는 말 — 바람(좋겠 · 싶 · 해 주)은 머리만, 고마움(감사 · 고맙) · 괜찮음(돼요 · 됩니다 · 될 것 같아요)은 그 말로 마디가 끝날 때 */
const CONDITION_WISH = /^(?:해요|해\s*주|합니다|좋겠|싶|해야)/u;
const CONDITION_THANKS = /^(?:(?:감사|고맙|되|돼|됩)[^\s]*|될\s*(?:것|거)\s*같[^\s]*)$/u;
/** 신호 하나가 거절로 서는가 — 신호 뒤(낱말 끝 · 다음 낱말 · 마디 끝)를 본다 */
function signalHolds(scope: string, index: number, matched: string, kind: SignalKind): boolean {
  const from = scope.slice(index);
  if (DERIVATIVE.test(from)) return false;
  const end = index + matched.length;
  const tokenStart = scope.lastIndexOf(" ", end - 1) + 1;
  const tokenEndRaw = scope.indexOf(" ", end);
  const tokenEnd = tokenEndRaw < 0 ? scope.length : tokenEndRaw;
  const token = scope.slice(tokenStart, tokenEnd);
  const afterToken = scope.slice(tokenEnd).trim();
  const tokenRest = scope.slice(end, tokenEnd);
  if (kind === "end") return /^요?[.!?~ㅠㅜㅎ]*$/u.test(tokenRest) && endOnly(afterToken);
  if (kind === "instead") {
    // 닻과 '말고' 사이에는 짧은 말 · 조사만 — 'AI로 만든 사진 말고'는 AI 를 바꾸는 말이 아니다
    if (!fillersOnly(scope.slice(0, index))) return false;
    if (/^요?[.!~ㅠㅜㅎ]*$/u.test(tokenRest) && (!afterToken || endOnly(afterToken))) return true;
    return tokenRest === "" && PERSON.test(afterToken);
  }
  // 부탁하는 물음('빼 주실 수 있나요?' · '빼줄래요?')은 물음이라도 거절이다
  if (REQUEST.test(from)) return true;
  const standalone = kind === "neg" && (token === "안" || token === "못");
  const head = standalone ? afterToken.split(" ")[0] ?? "" : token;
  const afterHead = standalone ? afterToken.split(" ").slice(1).join(" ") : afterToken;
  const core = stripEnd(head);
  if (!core) return true;
  if (isQuestion(head)) return false;
  // 조건 '…면'은 거절이 아니다 — 다만 뒤가 바람 · 고마움 · 괜찮음('…면 좋겠어요 · 감사하겠습니다 · 됩니다 · 될 것 같아요')이고 묻지 않으면 공손한 부탁이다(대조 4차 5).
  // 양보 '…도'(다만 '…도 돼요'는 바람)
  if (core.endsWith("면") && !CONDITION_WISH.test(afterHead) && !(CONDITION_THANKS.test(afterHead) && !isQuestion(afterHead.split(" ").at(-1) ?? ""))) return false;
  if (core.endsWith("도") && !/^(?:돼|괜찮|됩)[^\s?]*(?=\s|[.!~]|$)/u.test(afterHead)) return false;
  // 꾸밈꼴 + 이름씨('안 쓰는 세탁기' · '제외한 상품' · '필요 없는 모델')
  const stemOnly = core === matched.trim() || core === matched.replace(/\s/g, "");
  const next = afterHead.split(" ")[0] ?? "";
  if (!stemOnly && next && (hasBatchimN(core.at(-1) ?? "") || core.endsWith("던")) && !/[면만든]$/u.test(core) && !NOMINAL.test(next)) return false;
  // '안 · 못' 뒤 지난 일('답 안 왔어요')
  if ((matched === "안" || matched === "못") && EVENT.test(standalone ? core : scope.slice(end).trim())) return false;
  // 숫자 · 기간('제외하고 4명' · '없이 3일째')
  if ((kind === "cut" || matched.startsWith("없이")) && COUNT_AFTER.test(scope.slice(end))) return false;
  // 마디 끝이 물음이면 묻는 말이다 — 빼는 말('AI 빼고 다른 수업은 뭐가 있어요?')은 안전한 쪽으로 거절
  if (kind !== "cut") {
    const last = scope.split(" ").filter(Boolean).at(-1) ?? "";
    if (isQuestion(last)) return false;
  }
  return true;
}

/** 닻 하나가 보는 둘레(앞뒤 글자 수) — 긴 글에서도 닻마다 둘레만 읽어 판정이 글 길이에 비례한다(받는 몸 64KB 안 · 대조 4차 1) */
const ANCHOR_REACH = 240;
const around = (text: string, at: number, length: number) => {
  const from = Math.max(0, at - ANCHOR_REACH);
  return { local: text.slice(from, at + length + ANCHOR_REACH), at: at - from };
};

/** 판정한 둘레 수(규칙 시험 31b 가 본다 — 되풀이 글에서 이 수가 글 길이를 따라 늘지 않아야 한다) */
export const refusalWindowStats = { judged: 0 };

function anchoredRefusal(text: string): boolean {
  // 닻 판정은 둘레 글(local) · 닻 자리(at) · 닻 길이만 본다 — 같은 둘레는 한 번만 판정한다(같은 말을 되풀이한 긴 글에서 닻마다 같은 둘레를 다시 읽으면 느렸다).
  //   둘레 글을 열쇠로 그 둘레에서 본 (자리 · 길이)를 적는다 — 긴 열쇠 글을 새로 잇지 않는다(대조: 이어 붙인 열쇠가 Node 22 에서 느렸다)
  //   바로 앞 몇 닻의 둘레는 글끼리 먼저 견준다 — 되풀이 글에서는 거의 늘 여기서 걸려 열쇠 글을 셈(해시)하지 않는다
  const seen = { ai: new Map<string, number[]>(), machine: new Map<string, number[]>() };
  const recent: Array<{ local: string; code: number; kind: keyof typeof seen }> = [];
  const firstTime = (local: string, at: number, length: number, kind: keyof typeof seen) => {
    const code = at * 1024 + length;
    if (recent.some((one) => one.code === code && one.kind === kind && one.local === local)) return false;
    recent.push({ local, code, kind });
    if (recent.length > 8) recent.shift();
    const codes = seen[kind].get(local);
    if (codes?.includes(code)) return false;
    if (codes) codes.push(code); else seen[kind].set(local, [code]);
    refusalWindowStats.judged++;
    return true;
  };
  for (const anchor of text.matchAll(AI_ANCHOR)) {
    const { local, at } = around(text, anchor.index ?? 0, anchor[0].length);
    if (!firstTime(local, at, anchor[0].length, "ai")) continue;
    const rest = local.slice(at + anchor[0].length);
    const sentence = sentenceAround(local, at);
    // 닻이 물건 · 주제 말을 꾸미고 그 글이 그것을 묻는다('AI 스피커 말고 다른 거 있나요')
    if (TOPIC.test(rest.trimStart()) && asks(sentence)) continue;
    // 'no AI' · '노 AI요' — AI 뒤가 끝일 때만('노 AI 스피커'는 아니다)
    if (BEFORE.test(local.slice(0, at)) && endOnly(rest.split(/[.!?]/u)[0] ?? "")) return true;
    let scope = scopeAfter(rest);
    for (const pattern of DOUBLE_NEGATION) scope = scope.replace(pattern, "∅");
    for (const kind of SIGNAL_KINDS) {
      for (const match of scope.matchAll(SIGNAL[kind])) if (signalHolds(scope, match.index ?? 0, match[0], kind)) return true;
    }
  }
  // ④ 기계 말은 '말고 · 대신 사람'에서만
  for (const anchor of text.matchAll(MACHINE_ANCHOR)) {
    const { local, at } = around(text, anchor.index ?? 0, anchor[0].length);
    if (!firstTime(local, at, anchor[0].length, "machine")) continue;
    const scope = scopeAfter(local.slice(at + anchor[0].length));
    for (const match of scope.matchAll(SIGNAL.instead)) {
      const index = match.index ?? 0;
      const tokenEnd = scope.indexOf(" ", index);
      if (tokenEnd > 0 && scope.slice(index + match[0].length, tokenEnd) === "" && PERSON.test(scope.slice(tokenEnd + 1))
        && fillersOnly(scope.slice(0, index))) return true;
    }
  }
  return false;
}

/** ③ 사람을 기계와 견주어 찾는 말 */
const P = W.people;
const REPLY = `(?:${anyOf(P.reply)})(?:을|를)?\\s*`;
const WISH = `(?:${anyOf(P.wish)})`;
const SENTENCE_END = "(?=[\\s~ㅠㅜㅎ]*(?:[.!]|$))";
const PEOPLE = [
  new RegExp(`(?<![가-힣])(?:${anyOf(P.human)})(?:이랑|하고|한테|으로|께서|이|과|와|랑|로)\\s*(?:직접\\s*)?${REPLY}${WISH}`, "u"),
  new RegExp(`직접\\s*${REPLY}${WISH}`, "u"),
  new RegExp(`(?<![가-힣])(?:${anyOf(P.agent)})님?(?:이랑|하고|한테|으로|을|를|랑|로|와|과)?\\s*(?:${anyOf([...P.connect, ...P.reply])})(?:을|를)?\\s*(?:${WISH}|요?${SENTENCE_END})`, "u"),
  new RegExp(`(?<![가-힣])(?:${anyOf(P.owner)})(?:분|님)?(?:이랑|하고|한테|으로|을|를|랑|로|와|과)?\\s*(?:${anyOf(P.connect)})(?:을|를)?\\s*${WISH}`, "u"),
];
function peopleRefusal(text: string): boolean {
  return PEOPLE.some((pattern) => {
    const match = pattern.exec(text);
    if (!match) return false;
    const after = text.slice((match.index ?? 0) + match[0].length);
    const clause = after.split(/(?<=[.!?])\s/u)[0] ?? "";
    const last = (match[0] + clause).trim().split(" ").at(-1) ?? "";
    return REQUEST.test(match[0] + clause) || !isQuestion(last);
  });
}

/**
 * ② 안내 바로 뒤 홀로 쓴 거절 — 글 전체가 거절이어야 한다(대조 5차 권함 1).
 *   첫 마디: 낱말이 모두 표 낱말이고 거절 신호가 하나는 있다 · 그 뒤: 낱말이 모두 표 낱말이거나 맺음말(closing)이다(다른 일을 묻는 말이 이어지면 아니다).
 *   표 낱말 = 이름씨(lead · object) 통째로(+ 조사) · 또는 풀이말 [object] + signal | verb … + [aux] 의 조각마다 뒤가 풀이말 끝(endings)뿐인 낱말.
 *   '주문 · 주차 · 할인'처럼 표 낱말로 시작하는 이름씨는 나머지가 풀이말 끝이 아니라 표 낱말이 아니다.
 */
const A = W.alone;
const ALONE_SIGNALS = withPast(A.signal);
const ENDS = `(?:${anyOf(A.endings)})*`;
const VERB_UNIT = `(?:${anyOf(A.verb)})${ENDS}`;
const AUX_UNIT = `(?:${anyOf(A.aux)})${ENDS}`;
const ALONE_NOUN = new RegExp(`^(?:${anyOf([...A.lead, ...A.object])})${PARTICLE}?$`, "u");
const ALONE_PREDICATE = new RegExp(`^(?:${anyOf(A.object)})?(?:(?:${anyOf(ALONE_SIGNALS)})${ENDS}(?:${VERB_UNIT})*(?:${AUX_UNIT})?|(?:${VERB_UNIT})+(?:${AUX_UNIT})?|${AUX_UNIT})$`, "u");
const ALONE_CLOSING = new RegExp(`^(?:${anyOf(A.closing)})${ENDS}(?:(?:${anyOf([...A.verb, ...A.aux])})${ENDS})*$`, "u");
const ALONE_EXACT_END = /^(?:no+|x|노+)요?$/u;
const NOT_AN = new RegExp(`^안(?:${anyOf(W.notAfterAn)})`, "u");
const ALONE_SIGNAL = new RegExp(ALONE_SIGNALS.map((word) => {
  if ((A.word as readonly string[]).includes(word)) return `(?:^|\\s)${escapeWord(word)}+요?(?=$|\\s|[.!~])`;
  if (word === "안") return `(?:^|\\s|${anyOf(A.object)})안(?!${anyOf(W.notAfterAn)})`;
  if ((A.first as readonly string[]).includes(word)) return `(?:^|\\s|${anyOf(A.object)})${escapeWord(word)}`;
  return escapeWord(word);
}).join("|"), "u");
const wordCore = (word: string) => stripEnd(word).replace(/^[.!?,~]+/u, "");
/** 표 낱말인가 — 글자 · 숫자가 없는 낱말(^^ · ...)은 상관없다 */
function aloneWord(word: string): boolean {
  const core = wordCore(word);
  if (!/[가-힣a-z0-9]/u.test(core)) return true;
  if (DERIVATIVE.test(core) || NOT_AN.test(core)) return false;
  return ALONE_EXACT_END.test(core) || ALONE_NOUN.test(core) || ALONE_PREDICATE.test(core);
}
function aloneRefusal(text: string): boolean {
  if (text.length > TALKTALK_LIMITS.refusalAloneChars) return false;
  const words = text.split(" ").filter(Boolean);
  const clause: string[] = [];
  for (const word of words) { clause.push(word); if (isTerminal(word)) break; }
  if (!clause.length || isQuestion(clause.at(-1)!)) return false;
  if (!clause.every(aloneWord) || !ALONE_SIGNAL.test(clause.join(" "))) return false;
  const rest = words.slice(clause.length);
  return rest.every((word) => !isQuestion(word) && (aloneWord(word) || ALONE_CLOSING.test(wordCore(word))));
}

/**
 * afterNotice: 이 말이 안내 바로 뒤 손님 말인가(안내 뒤 첫 말 · 몇 분 안 — decideTalkEvent 가 정한다).
 * 홀로 쓴 거절('아니요' · '동의 안 합니다')은 그때만 거절이다. 안내 전 · 대화 첫 말에는 보지 않는다.
 */
export function isRefusal(text: string, options: { afterNotice?: boolean } = {}): boolean {
  const clean = refusalText(text);
  if (!clean) return false;
  return anchoredRefusal(clean) || peopleRefusal(clean) || (options.afterNotice === true && aloneRefusal(clean));
}

/** standby: 그 대화의 마지막 손님 말(또는 open)이 standby 였나 — 상담사가 응대 중 */
export type ThreadFacts = {
  noticeAt: string | null; age: Age; aiChoice: AiChoice; standby: boolean;
  /** 마지막 손님 말 때 — 안내 바로 뒤 말인지 본다 */ lastInAt?: string | null;
  /** 사장님이 마지막으로 답한 때(우리 화면에서 보낸 답 · 파트너센터 답) — 안내 뒤에 있으면 그 뒤 손님 말은 안내의 대답이 아니다 */ lastOutAt?: string | null;
};
/** 받는 길이 조건 없이 고치는 칸 — 안내 보낸 때 · 거절은 claim(조건부 update)으로만 바꾼다 */
export type InboundPatch = Partial<{ age: Age; lastInAt: string; lastText: string; lastOutAt: string; answeredAt: string | null; standby: boolean }>;
export type MessageState = "done" | "sending" | "unknown";
/**
 * 우리가 최근에 보낸 말(echo 맞추기). echoed: 출처 없는 echo 로 이미 맞춘 줄(한 줄에 echo 는 하나 — 그 뒤 같은 글은 사장님이 파트너센터에서 보낸 것이다).
 * inAfter: 그 뒤에 손님 말이 왔나(갔는지 모름이던 답이 echo 로 보냄이 돼도 그 뒤 손님 말까지 답한 것으로 치지 않는다).
 */
export type RecentOut = { id: string; text: string; at: string; state: MessageState; echoed: boolean; inAfter: boolean };
/** sensitive: 받은 글 전체가 민감한가(자르기 전 판정 — 잘린 뒤에만 있던 말도 초안을 막는다) */
type NewLine = { dir: MessageDir; text: string; aiOk: boolean; sensitive?: boolean };

/**
 * 이 말 뒤에 손님 말이 왔나 — '답한 것으로 치는가'의 기준 하나.
 * echo 로 보냄이 된 답(받는 길 recentOut)과 보내기 API 가 성공한 답(server.sendTalkReply)이 같은 함수로 본다(대조 4차 2).
 */
export function inAfter(messages: ReadonlyArray<{ id: string; dir: MessageDir }>, id: string): boolean {
  const index = messages.findIndex((message) => message.id === id);
  return index >= 0 && messages.slice(index + 1).some((message) => message.dir === "in");
}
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
    // 판정은 event.text(받은 글 전체)로 · 적어 두는 글만 자른다(talkTextKey 한 곳)
    const stored = talkTextKey(event.text);
    const base: InboundPatch = { lastInAt: now, lastText: stored, answeredAt: null, standby: event.standby };
    const noticed = Boolean(thread?.noticeAt);
    // 안내 바로 뒤 손님 말 — 안내 뒤 첫 말이거나 안내에서 몇 분 안(홀로 쓴 '아니요' · '동의 안 합니다'는 이때만 안내의 대답이다).
    // 안내 뒤에 사장님 답이 이미 있으면 아니다 — 그 뒤 홀로 쓴 '아니요 · 빼주세요'는 사장님 물음의 대답이다(대조 4차 4)
    const noticeAt = thread?.noticeAt ? Date.parse(thread.noticeAt) : NaN;
    const ownerSince = Boolean(thread?.lastOutAt) && Date.parse(thread!.lastOutAt!) >= noticeAt;
    const justAfterNotice = noticed && !ownerSince && (!thread?.lastInAt || Date.parse(thread.lastInAt) < noticeAt || Date.parse(now) - noticeAt <= TALKTALK_LIMITS.refusalAloneWindowMs);
    if (event.refuseButton || (event.plain && isRefusal(event.text, { afterNotice: justAfterNotice }))) {
      // 확인 한 줄은 대화마다 한 번(거절을 처음 잡은 쪽만) · 안내를 보낸 대화에서만 · 상담사가 응대 중(standby)이면 보내지 않는다
      const ack = noticed && !event.standby;
      return {
        ensureThread: true, claim: "refuse", thread: base,
        messages: [{ dir: "in", text: stored, aiOk: false }],
        claimed: ack ? { messages: [{ dir: "auto", text: TALK_CUSTOMER.refusedAck, aiOk: false }], reply: { text: TALK_CUSTOMER.refusedAck, refuseButton: false } } : undefined,
      };
    }
    // 안내를 본 뒤에 손님이 쓴 글만 AI 에 갈 수 있다 — 상담사가 응대 중인 말(standby)은 적기만(나이 · 거절 · 홈페이지 스위치는 초안을 쓸 때 대화 줄에서 다시 본다).
    // 나이는 받은 때의 나이로 — 만 14세 미만일 때(또는 나이를 모를 때) 온 말은 뒤에 나이가 바뀌어도 AI 에 가지 않는다
    const aiOk = event.plain && !event.standby && noticed && thread?.age === "ok";
    return { ensureThread: true, thread: base, messages: [{ dir: "in", text: stored, aiOk, sensitive: aiOk && sensitiveKind(event.text) !== null }] };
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
  return { ensureThread: true, thread: { lastOutAt: now, answeredAt: now }, messages: [{ dir: "partner", text: key, aiOk: false }] };
}

type QuickButton = { type: "TEXT"; data: { title: string; code: string } };
export type SyncReply = { event: "send"; textContent: { text: string; quickReply?: { buttonList: QuickButton[] } } };
/** 안내 아래 [AI 빼고] 빠른 답 단추(문서 README '퀵 버튼' — textContent.quickReply.buttonList · TEXT 단추 title 10자 · code) */
export const REFUSE_BUTTON: QuickButton = { type: "TEXT", data: { title: TALK_CUSTOMER.refuseButton, code: TALKTALK_REFUSE_CODE } };

/** 톡톡에 같은 응답으로 돌려줄 몸(문서: 응답 body 에 send 이벤트 — user 는 무시된다). buttons: 빠른 답 단추 */
export function syncReplyBody(text: string, buttons: readonly QuickButton[] = []): SyncReply {
  return { event: "send", textContent: buttons.length ? { text, quickReply: { buttonList: [...buttons] } } : { text } };
}
