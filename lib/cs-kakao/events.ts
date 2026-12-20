import { isRefusal, talkTextKey } from "../cs-talktalk/events";
import { TALKTALK_LIMITS } from "../cs-talktalk/config";
import { normalizeText } from "../cs-reply/mask";
import { sensitiveKind } from "../cs-reply/sensitive";
import { cutChars } from "../cs-reply/text";
import { KAKAO_BUILDER_TEST_SURFACE, KAKAO_CONSENT_CODE, KAKAO_EXTRA_KEY, KAKAO_OTHER_CONSENT_WORDS, KAKAO_REFUSE_CODE, KAKAO_REPLY_PARAM } from "./config";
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
 *            '동의'를 가리킨 거절(consentWithdrawn — 아래 문법)은 안내를 받은 대화에서 언제든 거절이다.
 *            홀로 쓴 거절('아니요' · '싫어요')은 그 말이 답할 물음이 안내뿐일 때만 — 고르기 전 안내 뒤 창(톡톡과 같은 5분) 또는 동의 뒤, 둘 다 그 뒤에 사장님 답이 손님에게 간 적이 없을 때.
 *            사장님 답이 간 뒤의 '아니요'는 사장님 물음에 한 답이다.
 *          · 판정(거절 · 사진 · 주소뿐인 말 · 민감)은 자르기 전 받은 글 전체로 한다. 1,000자로 자르는 것은 저장 · AI 재료뿐이다(readUtterance).
 *          · 안내 전 첫 말: 그 말은 AI 에 가지 않는다(안내 전 말). AI 답 초안이 켜진 홈페이지면 같은 응답에 접수 한 줄 + 안내 + 단추 둘을 싣는다(조건부 — 한 번).
 *          · 그 밖: 동의한 대화의 글만 AI 에 갈 수 있다(aiOk). 답은 접수 한 줄(채널 친구가 아니면 채널 추가 한 줄을 덧붙인다).
 *          · 글도 사진도 없는 요청(빈 발화 — 채팅방에 들어오기만 함 등): 손님 말 줄을 만들지 않는다. 안내 전이면 안내 + 단추만(받았다고 하지 않는다).
 *          · 고르기 전(AI 답 초안이 켜진 홈페이지)의 자동 답에는 두 단추를 다시 달고, 안내 글도 다시 싣는다 — 단추를 다는 응답에는 늘 안내 글이 있다
 *            (안내가 손님에게 닿았는지 우리는 모른다). 단추로 온 말은 받은 때 · 마지막 글 · 답한 때를 고치지 않는다.
 *   reply  Event API 가 부른 이벤트 블록이 우리 스킬을 다시 부름(userRequest.params 에 우리 답 번호) — 저장해 둔, 사장님이 보낸 그 글을 그대로 돌려준다.
 *          손님 말이 아니다(적지 않는다). 답 번호는 같은 손님 대화의 보낸 답만 찾는다(inbound.ts). 이때 그 답이 '보냄'이 된다.
 *   test   챗봇 관리자센터의 봇 테스트(userRequest.params.surface = BuilderBotTest) — 손님 대화를 만들지 않고 연결 한 줄만.
 *   봇 번호 — 끝의 '!'(개발 채널)를 뗀 꼴로 견주고 저장한다(개발 채널 'botid!' 와 운영 'botid' 는 같은 봇).
 *   상담 연결 — 손님이 채팅방의 '상담 연결'을 누르면 그 뒤 말은 카카오가 우리에게 보내지 않는다(1:1 채팅 — 사장님이 채널 관리자센터에서 답한다).
 *     사람을 찾는 글('상담사 연결해 주세요')은 톡톡 거절 판별 ③ 이라 거절로 잡혀 그 대화는 다시 AI 에 가지 않는다.
 */
export type AiChoice = "none" | "consented" | "refused";
export type MessageDir = "in" | "out" | "notice" | "auto" | "consent";
/** failed — 확실히 안 간 답인데 지우지 못한 줄(화면 · 차례 · 보관에서 없는 것과 같다) */
export type MessageState = "done" | "sending" | "unknown" | "failed";

export type KakaoEvent =
  | { kind: "say"; user: string; bot: string;
      /** 적어 둘 글(1,000자) */ text: string;
      /** 판정용 — 자르기 전 받은 글 전체(저장 · AI 에는 쓰지 않는다) */ full: string;
      /** 손님이 쓴 글인가(사진 · 파일 · 주소뿐인 말이 아니라) — 글만 AI 재료 */ plain: boolean;
      /** 글도 사진도 없는 요청 — 손님 말 줄을 만들지 않는다 */ empty: boolean;
      friend: boolean;
      /** 바로가기 단추로 온 말인가(extra 가 우리 값) — 글과 상관없이 그 뜻 */ choice: "consent" | "refuse" | null }
  | { kind: "reply"; user: string; bot: string; replyId: string; friend: boolean }
  | { kind: "test"; bot: string }
  | { kind: "ignore" };

/** botUserKey — 문서: 최대 70자 · 봇마다 다른 값 */
const USER = /^[A-Za-z0-9_\-=+/.]{1,128}$/;
/** bot.id — 운영 채널 봇은 24자 16진수, 개발 채널은 끝에 '!'(문서 Event API 개발 가이드). 뗀 꼴이 64자 안(표 제약과 같다) */
const BOT = /^([A-Za-z0-9_-]{1,64})!?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/*
 * 주소뿐인 말 — 호스트와 상관없이 주소(들)만으로 된 말 · 'List(…)'로 싼 주소(카카오가 사진 · 파일을 주소로 넘기는 꼴 — 공식 문서로 정하지 못함).
 * 사진 · 파일과 같게 AI 재료에서 뺀다(서명 붙은 사진 주소가 국외로 가지 않게).
 * 판정은 쪼개 보기다(글 길이에 비례하는 시간 — 하나로 된 정규식은 쉼표로 이은 주소에서 시간이 폭발했다, 대조 #966 2차 a2):
 *   앞의 'List(' · 그 짝인 뒤 ')'를 떼고, 빈칸 · 쉼표로 나눈 조각마다 둘레 <> [] () 를 한 겹 벗겨 짧은 정규식 하나로 본다.
 *   주소 조각: scheme://아무거나(https · kakaotalk · ftp …) · www.… · 영문 도메인/경로(naver.me/xyz). 숫자 '3.5/10' 같은 것은 주소가 아니다.
 */
const URL_PIECE = /^(?:[a-z][a-z0-9+.-]{0,30}:\/\/\S+|www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+\S*|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}\/\S*)$/i;
const WRAP: Record<string, string> = { "<": ">", "[": "]", "(": ")" };
function urlPiece(piece: string): boolean {
  const close = WRAP[piece[0]];
  const inner = close && piece.endsWith(close) && piece.length > 2 ? piece.slice(1, -1) : piece;
  return URL_PIECE.test(inner);
}
export function isUrlOnly(text: string): boolean {
  let rest = text.trim();
  if (/^list\(/i.test(rest)) { rest = rest.slice(5); if (rest.trimEnd().endsWith(")")) rest = rest.trimEnd().slice(0, -1); }
  const pieces = rest.split(/[\s,]+/).filter(Boolean);
  return pieces.length > 0 && pieces.every(urlPiece);
}
const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});

/**
 * 받은 발화 읽기 — full 은 판정용(자르기 전 글 전체 · 줄바꿈 모양만 맞춤), text 는 적어 둘 글(톡톡과 같은 정리 talkTextKey — 1,000자).
 * 빈 말은 empty(손님 말이 아니다) · 주소뿐인 말은 짧은 표시로(plain false — AI 에 가지 않는다).
 */
export function readUtterance(value: unknown): { text: string; full: string; plain: boolean; empty: boolean } {
  const full = typeof value === "string" ? value.normalize("NFC").replace(/\r\n?/g, "\n").trim() : "";
  const clean = typeof value === "string" ? talkTextKey(value) : "";
  if (!clean) return { text: KAKAO_UI.noText, full: "", plain: false, empty: true };
  if (isUrlOnly(full)) return { text: KAKAO_UI.photo, full, plain: false, empty: false };
  return { text: clean, full, plain: true, empty: false };
}

/** 답 내주기 요청인가 — 손님 글을 보지 않는 값싼 읽기(받는 길이 열쇠 · 헤더 확인 전에 '실패면 500'인 요청인지만 안다) */
export function isKakaoReplyRequest(body: unknown): boolean {
  const replyId = objectOf(objectOf(objectOf(body).userRequest).params)[KAKAO_REPLY_PARAM];
  return typeof replyId === "string" && UUID.test(replyId);
}

export function readKakaoEvent(body: unknown): KakaoEvent {
  const raw = objectOf(body);
  const request = objectOf(raw.userRequest);
  const user = objectOf(request.user);
  const botMatch = BOT.exec(typeof objectOf(raw.bot).id === "string" ? objectOf(raw.bot).id as string : "");
  if (!botMatch) return { kind: "ignore" };
  const bot = botMatch[1];
  const params = objectOf(request.params);
  // 관리자센터 봇 테스트 — 손님 대화가 아니다(사용자 값은 보지 않는다)
  if (params.surface === KAKAO_BUILDER_TEST_SURFACE) return { kind: "test", bot };
  if (typeof user.id !== "string" || !USER.test(user.id)) return { kind: "ignore" };
  const friend = objectOf(user.properties).isFriend === true;
  const replyId = params[KAKAO_REPLY_PARAM];
  if (typeof replyId === "string" && UUID.test(replyId)) return { kind: "reply", user: user.id, bot, replyId: replyId.toLowerCase(), friend };
  const extra = objectOf(objectOf(raw.action).clientExtra)[KAKAO_EXTRA_KEY];
  const choice = extra === KAKAO_CONSENT_CODE ? "consent" : extra === KAKAO_REFUSE_CODE ? "refuse" : null;
  return { kind: "say", user: user.id, bot, ...readUtterance(request.utterance), friend, choice };
}

/** consentAt: 동의한 때 · lastOutAt: 사장님 답이 손님에게 간 마지막 때(우리 스킬이 그 답을 내준 때 — '보냄') */
export type ThreadFacts = { noticeAt: string | null; aiChoice: AiChoice; consentAt?: string | null; lastOutAt?: string | null };
/** 받는 길이 조건 없이 고치는 칸 — 안내 보낸 때 · 동의 · 거절은 claim(조건부 update)으로만 바꾼다 */
export type InboundPatch = Partial<{ lastInAt: string; lastText: string; answeredAt: string | null; friend: boolean }>;
type NewLine = { dir: MessageDir; text: string; aiOk: boolean };
/** 손님에게 돌려줄 말풍선(1~3) · 바로가기 단추를 달지 */
export type SkillReply = { texts: string[]; buttons: boolean };
export type Decision = {
  /** false — 대화를 만들지도 적지도 않는다(빈 발화) */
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

/*
 * '동의'를 가리킨 거절(철회) — 한 문법(대조 #966 2차 a3 · a4). 먼저 톡톡과 같은 정리(보이지 않는 글자 · 전각 — lib/cs-reply/mask.ts normalizeText)를 거친다.
 *   우리 동의: '동의'로 시작하는 어절(동의서는 아님). 바로 앞 어절이 다른 동의를 가리키는 이름씨(닫힌 표 config.ts KAKAO_OTHER_CONSENT_WORDS —
 *     촬영 · 수신 · 보호자 …)면 우리 동의가 아니다.
 *   앞으로: 그 어절의 나머지(동의'하지' · 동의'안함' · 동의'취소')에 신호가 있거나, 빈칸 · 문장부호(. , ? ! … ~)만 사이에 두고 이어지는 다음 어절 —
 *     사이에 채움 말(거 · 것 · 건 · 버튼 · 단추 · 좀 · 다시 · 그냥 · 전부 · 다) 하나까지 — 이 신호로 시작하면 철회.
 *   뒤집힌 순서: 짧은 말(홀로 쓴 거절과 같은 길이)이 우리 동의로 끝나고 첫 어절(채움 말 하나 뒤까지)이 신호면 철회('… 주세요 동의'). 신호 앞에 다른 이름씨가 있으면 아님.
 *   홀로 쓴 철회(단추를 잘못 · 실수로 눌렀다 · 누른 것을 무른다 · '취소 · 철회'만)는 홀로 쓴 거절과 같은 때(사장님 답 전)만 본다.
 *   '동의'라는 말을 손님에게 쓰는 것은 우리 안내뿐이라(카카오 길) 이 문법은 안내를 받은 대화에서만 본다. 놓치는 쪽이 위험하므로 애매하면 철회로 남긴다
 *   (틀려도 사장님이 직접 쓸 뿐이다 — 안전한 쪽).
 *   시간: 어절마다 한 번 · 짧은 붙박이 정규식만(글 길이에 비례).
 */
const SEPARATOR = "[\\s.,?!…~·]";
const SIGNAL = "(?:안(?=$|[\\s.,?!…~·]|하|해|할|함|합|한|됩|돼|될|써|쓸|씀|받)|않|못|철회|취소|거부|싫|무르|무를|물러|번복|해제|없던|빼(?=주|줘|달)|ㄴㄴ|x(?![a-z])|노(?=$|[\\s.,?!…~·]|노)|아니요|아니에요|아니예요|아닙니다|(?:잘못|실수로)\\s*(?:눌|누름|누른))";
const FILLER = "(?:거|것|건|버튼|단추|좀|다시|그냥|전부|다)";
const SIGNAL_IN = new RegExp(SIGNAL, "u");
const SIGNAL_AT = new RegExp(`^${SIGNAL}`, "u");
/** 동의 어절의 나머지(붙은 글자) — 어절 안에서 끝난다 */
const WORD_REST = /[가-힣ㄱ-ㅎa-z0-9]*/uy;
/** 다음 어절(채움 말 하나까지) 이 신호로 시작 */
const NEXT_SIGNAL = new RegExp(`${SEPARATOR}+(?:${FILLER}${SEPARATOR}+)?${SIGNAL}`, "uy");
const CONSENT_AT = /(?<![가-힣ㄱ-ㅎa-z0-9])동의(?!서)/gu;
const WORD_CHAR = /[가-힣ㄱ-ㅎa-z0-9]/u;
const NOT_CONSENT = /(?<![가-힣ㄱ-ㅎa-z0-9])(?:비|미)동의(?!서)/u;
const ALONE_WITHDRAW = new RegExp(
  "^(?:(?:동의\\s*)?(?:잘못|실수로)\\s*(?:눌|누름|누른)[^\\s]*(?:\\s+[^\\s]+){0,3}"
  + "|(?:(?:아까|방금)\\s*)?(?:누른|눌렀던)\\s*(?:거|것|건)\\s*(?:취소|무르|무를|없던\\s*걸로)[^\\s]*(?:\\s+[^\\s]+){0,2}"
  + "|(?:취소|철회)(?:요|할게요|합니다|해\\s*주세요|해요|해\\s*줘요)?[.!~]*)$", "u");
const OTHER_CONSENT = new Set(KAKAO_OTHER_CONSENT_WORDS);

/** 동의 바로 앞 어절(빈칸 · 문장부호 건너) — 다른 동의를 가리키는 이름씨인가(뒤의 '의'는 떼고 본다: 보호자의 동의) */
function otherConsentBefore(text: string, at: number): boolean {
  let end = at;
  while (end > 0 && at - end < 40 && !WORD_CHAR.test(text[end - 1])) end--;
  let start = end;
  while (start > 0 && end - start < 12 && WORD_CHAR.test(text[start - 1])) start--;
  const word = text.slice(start, end);
  return OTHER_CONSENT.has(word) || (word.endsWith("의") && OTHER_CONSENT.has(word.slice(0, -1)));
}

export function consentWithdrawn(text: string, options: { alone?: boolean } = {}): boolean {
  const clean = normalizeText(text).normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  // '비동의' · '미동의' — 그 말 자체가 동의하지 않음
  if (NOT_CONSENT.test(clean)) return true;
  for (const match of clean.matchAll(CONSENT_AT)) {
    const at = match.index ?? 0;
    if (otherConsentBefore(clean, at)) continue;
    WORD_REST.lastIndex = at + 2;
    const rest = WORD_REST.exec(clean)?.[0] ?? "";
    if (SIGNAL_IN.test(rest)) return true;
    NEXT_SIGNAL.lastIndex = at + 2 + rest.length;
    if (NEXT_SIGNAL.test(clean)) return true;
  }
  if (clean.length > TALKTALK_LIMITS.refusalAloneChars) return false;
  // 뒤집힌 순서 — '… 주세요 동의'
  const words = clean.split(new RegExp(`${SEPARATOR}+`, "u")).filter(Boolean);
  const last = words.at(-1) ?? "";
  if (words.length >= 2 && /^동의(?:요)?$/u.test(last) && !otherConsentBefore(clean, clean.lastIndexOf(last))) {
    const from = new RegExp(`^${FILLER}$`, "u").test(words[0]) ? 1 : 0;
    if (from < words.length - 1 && SIGNAL_AT.test(words.slice(from, -1).join(" "))) return true;
  }
  return options.alone === true && ALONE_WITHDRAW.test(clean);
}

const after = (at: string | null | undefined, from: string | null | undefined) => Boolean(at && from && Date.parse(at) > Date.parse(from));

export function decideKakaoEvent(event: Extract<KakaoEvent, { kind: "say" }>, thread: ThreadFacts | null, context: { aiOn: boolean; now: string; notice: string }): Decision {
  const noticed = Boolean(thread?.noticeAt);
  const choice = thread?.aiChoice ?? "none";
  /*
   * 단추를 다는 응답에는 늘 안내 글이 같이 간다(28조의8 다섯 가지 — 대조 #966 2차 a1). 안내가 손님에게 닿았는지 우리는 모른다
   * (잡은 뒤 저장 실패 · 5초 넘김) — 그래서 단추를 다시 달 때 안내도 다시 싣는다. 단추는 고르기 전 · AI 답 초안이 켜진 홈페이지에서만(a6).
   * 말풍선: 접수 한 줄 + 안내(셋 이하).
   */
  const choosing = choice === "none" && context.aiOn && Boolean(context.notice);
  const withNotice = (lead: string[]): SkillReply => (choosing ? { texts: [...lead, context.notice], buttons: true } : { texts: lead.length ? lead : [KAKAO_CUSTOMER.ask], buttons: false });
  const received = withNotice([receivedLine(event.friend)]);

  // 빈 발화 — 손님 말 줄을 만들지 않는다(받은 때 · 마지막 글도 고치지 않는다). 고르기 전이면 안내 + 단추만(받았다고 하지 않는다)
  if (event.empty && event.choice === null) {
    const ask = withNotice([]);
    if (!noticed && choosing)
      return { ensureThread: true, claim: "notice", messages: [], reply: ask, claimed: { messages: [{ dir: "notice", text: context.notice, aiOk: false }], reply: ask } };
    return { ensureThread: false, messages: [], reply: ask };
  }

  // 단추로 온 말은 손님이 쓴 문의가 아니다 — 대화의 받은 때 · 마지막 글 · 답한 때를 고치지 않는다(친구 여부만. 단추만 누른 대화는 '답할 문의'에 뜨지 않는다 — a7)
  const base: InboundPatch = event.choice === null ? { lastInAt: context.now, lastText: event.text, answeredAt: null, friend: event.friend } : { friend: event.friend };
  // 홀로 쓴 거절('아니요' · '싫어요')은 그 말이 답할 물음이 안내뿐일 때만 — 안내(또는 동의) 뒤에 사장님 답이 손님에게 간 적이 없을 때.
  //   고르기 전에는 톡톡과 같은 창(안내 뒤 5분) 안에서만(고르지 않은 대화는 어차피 AI 에 가지 않는다). 동의 뒤에는 창 없이 — 놓치면 철회한 글이 국외로 간다
  const since = choice === "consented" ? thread?.consentAt ?? thread?.noticeAt : thread?.noticeAt;
  const ownerSpoke = after(thread?.lastOutAt, since);
  const aloneOk = noticed && !ownerSpoke && (choice === "consented"
    || (choice === "none" && Date.parse(context.now) - Date.parse(thread!.noticeAt!) <= TALKTALK_LIMITS.refusalAloneWindowMs));
  // 거절 — 단추가 먼저, 글은 톡톡과 같은 판별 + '동의'를 가리킨 거절. 판정은 자르기 전 글 전체로. 말보다 먼저 잡는다(그 사이 연 초안이 거절 직전 말로 AI 를 부르지 않게). 확인 한 줄은 안내를 보낸 대화에서 한 번
  const typedRefusal = event.plain && event.choice !== "consent"
    && (isRefusal(event.full, { afterNotice: aloneOk }) || (noticed && consentWithdrawn(event.full, { alone: aloneOk })));
  if (event.choice === "refuse" || typedRefusal) {
    return {
      ensureThread: true, claim: "refuse", thread: base, reply: { texts: [receivedLine(event.friend)], buttons: false },
      messages: [{ dir: "in", text: event.text, aiOk: false }],
      claimed: noticed ? { messages: [{ dir: "auto", text: KAKAO_CUSTOMER.refusedAck, aiOk: false }], reply: { texts: [KAKAO_CUSTOMER.refusedAck], buttons: false } } : undefined,
    };
  }
  // 동의 — 우리 단추로 온 말만 · 안내를 보낸 대화 · 아직 고르지 않은 대화만(조건부). 그 말은 AI 재료가 아니다
  if (event.choice === "consent") {
    if (!noticed || choice !== "none") return { ensureThread: true, thread: base, messages: [{ dir: "in", text: event.text, aiOk: false }], reply: { texts: [receivedLine(event.friend)], buttons: false } };
    return {
      ensureThread: true, claim: "consent", thread: base, reply: received, messages: [],
      claimed: { messages: [{ dir: "consent", text: event.text, aiOk: false }], reply: { texts: [KAKAO_CUSTOMER.consentAck], buttons: false } },
    };
  }
  // 안내 전 첫 말 — AI 에 가지 않는다. AI 답 초안이 켜진 홈페이지면 접수 한 줄 + 안내 + 단추(안내 줄은 한 번)
  if (!noticed && choosing) {
    return {
      ensureThread: true, claim: "notice", thread: base, reply: received,
      messages: [{ dir: "in", text: event.text, aiOk: false }],
      claimed: { messages: [{ dir: "notice", text: context.notice, aiOk: false }], reply: received },
    };
  }
  // 동의한 대화의 글만 AI 에 갈 수 있다 — 민감한 말은 자르기 전 글 전체로 보고 뺀다(홈페이지 스위치 · 거절은 초안을 쓸 때 대화 줄에서 다시 본다)
  const aiOk = event.plain && choice === "consented" && !sensitiveKind(event.full);
  return { ensureThread: true, thread: base, messages: [{ dir: "in", text: event.text, aiOk }], reply: received };
}

type QuickReply = { label: string; action: "message"; messageText: string; extra: Record<string, string> };
/** 안내 아래 바로가기 단추 둘 — 누르면 …Say 가 손님 말로 나가고 우리 값이 extra 로 온다(문서: 바로가기 10개 이하 · 글 14자) */
export const KAKAO_QUICK_REPLIES: readonly QuickReply[] = [
  { label: KAKAO_CUSTOMER.consentButton, action: "message", messageText: KAKAO_CUSTOMER.consentSay, extra: { [KAKAO_EXTRA_KEY]: KAKAO_CONSENT_CODE } },
  { label: KAKAO_CUSTOMER.refuseButton, action: "message", messageText: KAKAO_CUSTOMER.refuseSay, extra: { [KAKAO_EXTRA_KEY]: KAKAO_REFUSE_CODE } },
];

/** simpleText 글자 수 상한(문서) — 글자 단위로 자른다(반쪽 이모지 없음 · lib/cs-reply/text.ts cutChars) */
const KAKAO_SIMPLE_TEXT_CHARS = 1000;
export type SkillResponse = { version: "2.0"; template: { outputs: Array<{ simpleText: { text: string } }>; quickReplies?: QuickReply[] } };
/** 스킬 응답 2.0(문서: version 필수 · 말풍선 1~3개 · simpleText 1,000자) */
export function skillResponse(reply: SkillReply): SkillResponse {
  const outputs = reply.texts.slice(0, 3).map((text) => ({ simpleText: { text: cutChars(text, KAKAO_SIMPLE_TEXT_CHARS) } }));
  // 단추는 안내 글이 같은 응답에 있을 때만 단다(안내 없는 단추는 없다 — 대조 #966 2차 a1)
  const noticed = outputs.some((output) => output.simpleText.text.startsWith(KAKAO_CUSTOMER.noticeTitle));
  return { version: "2.0", template: reply.buttons && noticed ? { outputs, quickReplies: [...KAKAO_QUICK_REPLIES] } : { outputs } };
}
