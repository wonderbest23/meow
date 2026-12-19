/*
 * 내 채널의 '곳' 표 — 가게가 글을 올리는 곳과 손님 말을 받는 곳을 한 표에 적는다. 화면(app/plan/my/channel)은 이 표만 보고 그린다.
 * 곳이 늘어도 화면 · 규칙을 새로 짜지 않는다: 줄 하나를 더하면 [올릴 곳] 고르기 · 맞는지 한 줄 · [응대] 목록의 모양이 따라온다.
 *
 * 조사 2026-12-19(올리는 곳 12 · 받는 곳 21). 숫자마다 어디서 확인했는지 checked 로 적는다:
 *   official = 그 곳의 도움말 · 개발 문서에서 읽음 / unofficial = 다른 안내 글에서 읽음(둘 이상이 같음) / unknown = 못 찾음(null — 화면은 '맞아요'라고 말하지 않는다)
 * 못 찾은 값을 지어내지 않는다. 숫자를 고치면 checked 와 날짜도 같이 고친다. 규칙 시험: scripts/rule-channel-places.test.ts
 */
import type { MessageKey } from "../i18n";
import type { PhotoRatioId } from "./posts";

export const PLACES_CHECKED_ON = "2026-12-19";
export type Checked = "official" | "unofficial" | "unknown";

/*
 * 글의 모양 — 같은 소식도 곳마다 다르게 쓴다(게시글 · 짧은 글 · 긴 글 · 소식). 곳마다 맞춰 쓰기(lib/channel/adapt.ts)가 이 표로 부탁 글을 만들고, 화면은 key 로 이름표를 단다.
 *   name   = 한국어 이름 — AI 에게 건네는 말(화면 글은 key 의 번역이고, 한국어 번역은 이 이름과 같다)
 *   best   = 읽기 좋은 본문 길이(곳의 한도가 더 작으면 한도가 이긴다)
 *   tags   = 붙이기 좋은 해시태그 수(곳의 한도 · 먹는지가 이긴다 — lib/channel/versions.ts tagRoom)
 *   footer = 늘 붙는 안내를 어떻게 하나: append 는 글 끝에 그대로 붙인다(사실이라 고쳐 쓰지 않는다) · blend 는 자리가 좁아 꼭 필요한 것만 글에 녹인다
 *   write  = 쓰는 법 — AI 에게 그대로 건네는 말. 곳이 늘어도 줄의 form 만 정하면 된다(부탁 글을 곳마다 새로 쓰지 않는다)
 */
export const POST_FORMS = [
  { id: "feed", name: "게시글", key: "channel.form.feed", best: 500, tags: 5, footer: "append", write: "사진과 함께 보는 게시글. 첫 줄은 사진을 넘기던 손님이 멈춰 읽게 하는 한 문장(무엇이 · 누구에게 좋은지). 그 뒤 두세 문단으로 짧게 풀고 문단 사이는 한 줄 띄운다. 끝에 손님이 할 일 한 가지." },
  { id: "short", name: "짧은 글", key: "channel.form.short", best: 200, tags: 2, footer: "blend", write: "짧은 글 한 편. 가장 중요한 소식 하나만 두세 문장으로 바로 말한다. 사진 없이 글만 읽어도 뜻이 통해야 한다. 늘 붙는 안내는 꼭 필요한 것(예약 방법 · 시간) 하나만 글에 녹인다." },
  { id: "article", name: "긴 글", key: "channel.form.article", best: 1200, tags: 10, footer: "append", write: "검색해서 들어온 사람이 읽는 긴 글. 제목은 이 소식을 찾는 사람이 검색할 말로. 도입 두세 문장 → 작은 제목이 달린 문단 두세 개(작은 제목은 한 줄로 따로) → 마무리와 손님이 할 일. 원문에 없는 내용으로 분량을 늘리지 않는다 — 원문이 짧으면 짧게 쓴다." },
  { id: "notice", name: "소식", key: "channel.form.notice", best: 400, tags: 0, footer: "append", write: "가게를 이미 찾아본 손님에게 알리는 소식. 제목 칸이 있으면 무슨 소식인지 한눈에 보이는 제목. 본문은 무엇이 · 언제 · 어떻게를 차례로 서너 문장. 꾸밈말보다 정보." },
] as const;
export type PostForm = (typeof POST_FORMS)[number]["id"];
export const postForm = (id: PostForm) => POST_FORMS.find((form) => form.id === id)!;

/** 글을 올릴 때의 규격 — null 은 못 찾은 값 */
export type PostSpec = {
  /** 글의 모양 — 아래 POST_FORMS 의 줄 이름 */
  form: PostForm;
  /** 한 글의 사진 수 */
  photosMax: number | null;
  /** 받는 사진 비율(가로/세로)의 범위 */
  ratioMin: number | null; ratioMax: number | null;
  /** 이 곳에 가장 잘 맞는 우리 비율 */
  best: PhotoRatioId;
  /** 사진 없이는 못 올린다 */
  needsPhoto: boolean;
  /** 제목 칸이 따로 있으면 그 길이 */
  title: { min: number; max: number | null } | null;
  /** 본문 글자 수. weighted = 한글 · 그림 글자를 2로 센다(X) */
  bodyMin: number; bodyMax: number | null; weighted: boolean;
  /** 그림 글자를 UTF-8 바이트 수로 센다(스레드 개발 문서: "emojis are counted as the number of UTF-8 bytes") */
  emojiBytes?: boolean;
  /** 해시태그 — works: true 먹는다 · false 먹지 않는다(글에서 뺀다) · null 못 찾음. max 의 null 은 개수 한도가 따로 없다는 뜻 */
  tags: { works: boolean | null; max: number | null };
  /** 그 곳 스스로 날짜를 정해 올리는 기능이 있나(우리 예약과는 별개) */
  ownSchedule: boolean | null;
  checked: Checked;
};

/** 손님 말을 받는 모양 여섯 가지 — 답하는 화면은 이 여섯으로 다 그린다 */
export const REPLY_KINDS = [
  /** auto: 'facts' = 가게가 적어 둔 사실 안에서 스스로 답할 수 있다 · 'draft' = 초안만 쓰고 사장님이 누른다 · 'owner' = 늘 사장님이 누른다 */
  { id: "dm", label: "1:1 문의", public: false, answer: "text", auto: "facts" },
  { id: "comment", label: "댓글", public: true, answer: "text", auto: "draft" },
  { id: "review", label: "리뷰", public: true, answer: "text", auto: "draft" },
  { id: "booking", label: "예약", public: false, answer: "buttons", auto: "owner" },
  { id: "form", label: "문의 글", public: false, answer: "text", auto: "draft" },
  { id: "call", label: "전화 · 문자", public: false, answer: "text", auto: "facts" },
] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number]["id"];
export const replyKind = (id: ReplyKind) => REPLY_KINDS.find((kind) => kind.id === id)!;

/** 받는 것 하나 — 답의 한도와 때 */
export type InboxSpec = {
  kind: ReplyKind;
  /** 답 글자 수 */
  replyMax: number | null;
  /** 손님의 마지막 말 뒤 이 시간 안에만 답할 수 있다 */
  windowHours?: number;
  /** 글이 올라온 뒤 이 날수 안에만 답을 달 수 있다 */
  deadlineDays?: number;
  /** 답을 한 번만 달 수 있다(고치지 못한다) */
  once?: boolean;
  /** 손님에게 응답 속도가 보인다 — 빨리 답할수록 좋다 */
  speedShown?: boolean;
  checked: Checked;
};

/**
 * 어떻게 닿나.
 *   browser = 손님이 로그인만 해 두면 서버 브라우저가 대신 한다(lib/agent/connections.ts 의 줄) — 지금 실제로 되는 것은 ready 가 true 인 곳뿐
 *   own     = 우리 안에 있는 자료(홈페이지 문의)
 *   line    = 번호로 받는다(문자 · 전화) — 회선 계약 뒤
 */
export type PlacePath = "browser" | "own" | "line";
export type Place = {
  id: string; name: string; path: PlacePath;
  /** lib/agent/connections.ts 의 연결 줄 */
  connection?: string;
  post?: PostSpec; inbox: readonly InboxSpec[];
  /** 지금 앱이 실제로 하는 것 — 없는 것은 화면이 '준비 중'이라고 말한다 */
  ready: { post: boolean; inbox: boolean };
};

const none = { post: false, inbox: false } as const;
export const PLACES: readonly Place[] = [
  {
    id: "instagram", name: "인스타그램", path: "browser", connection: "instagram", ready: { post: true, inbox: false },
    // 사진 · 비율 · 글자 수는 개발 문서. 태그 5 만 보도 기준(문서는 30, 2025-12 부터 5개로 줄었다는 보도) — 안전한 쪽
    post: { form: "feed", photosMax: 20, ratioMin: 0.8, ratioMax: 1.91, best: "portrait", needsPhoto: true, title: null, bodyMin: 0, bodyMax: 2200, weighted: false, tags: { works: true, max: 5 }, ownSchedule: true, checked: "official" },
    inbox: [
      // 공식 API 로 보낼 때는 1,000바이트 · 24시간 창이 있다고 전해진다. 앱 화면에서 답할 때의 한도는 못 찾음
      { kind: "dm", replyMax: null, checked: "unknown" },
      { kind: "comment", replyMax: null, checked: "unknown" },
    ],
  },
  {
    id: "threads", name: "스레드", path: "browser", ready: none,
    post: { form: "short", photosMax: 20, ratioMin: 0.1, ratioMax: 10, best: "portrait", needsPhoto: false, title: null, bodyMin: 0, bodyMax: 500, weighted: false, emojiBytes: true, tags: { works: true, max: 1 }, ownSchedule: null, checked: "unofficial" },
    inbox: [{ kind: "comment", replyMax: null, checked: "unknown" }],
  },
  {
    id: "facebook", name: "페이스북 페이지", path: "browser", ready: none,
    post: { form: "feed", photosMax: null, ratioMin: null, ratioMax: null, best: "portrait", needsPhoto: false, title: null, bodyMin: 0, bodyMax: 63206, weighted: false, tags: { works: true, max: null }, ownSchedule: true, checked: "unofficial" },
    // 24시간 창은 공식 API 로 답할 때의 것 — 앱 화면에서 답할 때는 못 찾음
    inbox: [{ kind: "dm", replyMax: null, checked: "unknown" }, { kind: "comment", replyMax: null, checked: "unknown" }],
  },
  {
    id: "naver-place", name: "네이버 플레이스", path: "browser", connection: "naver", ready: none,
    // 소식: 제목 5~40 · 본문 10~1,000 (안내 글 둘이 같음 · 네이버 도움말에서는 못 찾음)
    post: { form: "notice", photosMax: null, ratioMin: null, ratioMax: null, best: "wide", needsPhoto: false, title: { min: 5, max: 40 }, bodyMin: 10, bodyMax: 1000, weighted: false, tags: { works: null, max: null }, ownSchedule: true, checked: "unofficial" },
    inbox: [
      { kind: "review", replyMax: null, checked: "unknown" },
      { kind: "booking", replyMax: null, checked: "unknown" },
      { kind: "dm", replyMax: 10000, speedShown: true, checked: "official" },
    ],
  },
  {
    id: "naver-blog", name: "네이버 블로그", path: "browser", connection: "naver", ready: none,
    post: { form: "article", photosMax: null, ratioMin: null, ratioMax: null, best: "wide", needsPhoto: false, title: { min: 1, max: null }, bodyMin: 0, bodyMax: null, weighted: false, tags: { works: true, max: null }, ownSchedule: true, checked: "unknown" },
    inbox: [{ kind: "comment", replyMax: null, checked: "unknown" }],
  },
  {
    id: "kakao-channel", name: "카카오톡 채널", path: "browser", connection: "kakao-business", ready: none,
    // 사진이 꼭 있어야 하는 것은 카드형 소식뿐(글형은 없어도 된다)
    post: { form: "notice", photosMax: 40, ratioMin: null, ratioMax: null, best: "square", needsPhoto: false, title: null, bodyMin: 0, bodyMax: 2200, weighted: false, tags: { works: null, max: null }, ownSchedule: true, checked: "official" },
    inbox: [{ kind: "dm", replyMax: null, checked: "official" }],
  },
  { id: "kakao-map", name: "카카오맵", path: "browser", connection: "kakao-business", ready: none, inbox: [{ kind: "review", replyMax: null, checked: "unknown" }, { kind: "booking", replyMax: null, checked: "unknown" }] },
  {
    id: "daangn", name: "당근", path: "browser", connection: "daangn-business", ready: none,
    post: { form: "notice", photosMax: null, ratioMin: null, ratioMax: null, best: "square", needsPhoto: false, title: null, bodyMin: 0, bodyMax: null, weighted: false, tags: { works: null, max: null }, ownSchedule: null, checked: "unknown" },
    inbox: [{ kind: "dm", replyMax: null, checked: "unknown" }, { kind: "review", replyMax: null, checked: "unknown" }, { kind: "comment", replyMax: null, checked: "unknown" }],
  },
  {
    id: "google-business", name: "구글 지도(비즈니스 프로필)", path: "browser", connection: "google", ready: none,
    // 본문 1,500 은 구글이 적은 숫자가 아니다(예약 도구들이 쓰는 한도). 태그는 먹지 않는다. 답글 4,096 은 바이트(한글 약 1,300자)
    post: { form: "notice", photosMax: null, ratioMin: null, ratioMax: null, best: "wide", needsPhoto: false, title: null, bodyMin: 0, bodyMax: 1500, weighted: false, tags: { works: false, max: null }, ownSchedule: true, checked: "unofficial" },
    inbox: [{ kind: "review", replyMax: 1300, checked: "official" }],
  },
  {
    id: "x", name: "X", path: "browser", ready: none,
    // 280 은 X 도움말 · 사진 4장은 안내 글 기준
    post: { form: "short", photosMax: 4, ratioMin: null, ratioMax: null, best: "wide", needsPhoto: false, title: null, bodyMin: 0, bodyMax: 280, weighted: true, tags: { works: true, max: null }, ownSchedule: true, checked: "official" },
    inbox: [{ kind: "comment", replyMax: null, checked: "unknown" }],
  },
  {
    id: "tiktok", name: "틱톡(사진)", path: "browser", ready: none,
    post: { form: "feed", photosMax: 35, ratioMin: null, ratioMax: null, best: "portrait", needsPhoto: true, title: { min: 0, max: 90 }, bodyMin: 0, bodyMax: 4000, weighted: false, tags: { works: true, max: null }, ownSchedule: true, checked: "official" },
    inbox: [{ kind: "comment", replyMax: null, checked: "unknown" }],
  },
  {
    id: "youtube", name: "유튜브 게시물", path: "browser", connection: "google", ready: none,
    post: { form: "feed", photosMax: 10, ratioMin: null, ratioMax: null, best: "square", needsPhoto: false, title: null, bodyMin: 0, bodyMax: null, weighted: false, tags: { works: null, max: null }, ownSchedule: true, checked: "official" },
    inbox: [{ kind: "comment", replyMax: null, checked: "unknown" }],
  },
  {
    id: "band", name: "네이버 밴드", path: "browser", ready: none,
    post: { form: "notice", photosMax: 100, ratioMin: null, ratioMax: null, best: "portrait", needsPhoto: false, title: null, bodyMin: 0, bodyMax: null, weighted: false, tags: { works: true, max: null }, ownSchedule: null, checked: "unofficial" },
    inbox: [{ kind: "comment", replyMax: null, checked: "unknown" }],
  },
  { id: "baemin", name: "배달의민족", path: "browser", connection: "baemin-ceo", ready: none, inbox: [{ kind: "review", replyMax: null, deadlineDays: 30, checked: "official" }] },
  { id: "coupang-eats", name: "쿠팡이츠", path: "browser", ready: none, inbox: [{ kind: "review", replyMax: null, checked: "unknown" }] },
  { id: "smartstore", name: "스마트스토어", path: "browser", connection: "naver", ready: none, inbox: [{ kind: "form", replyMax: null, checked: "unknown" }, { kind: "dm", replyMax: 10000, speedShown: true, checked: "official" }] },
  { id: "coupang-wing", name: "쿠팡 판매자센터", path: "browser", connection: "coupang-wing", ready: none, inbox: [{ kind: "form", replyMax: 1000, once: true, checked: "unofficial" }] },
  // 우리 홈페이지로 들어온 문의 — 이미 모으고 있다(app/plan/inquiries)
  { id: "site", name: "내 홈페이지", path: "own", ready: { post: false, inbox: true }, inbox: [{ kind: "form", replyMax: null, checked: "official" }] },
  { id: "email", name: "메일", path: "browser", connection: "google", ready: none, inbox: [{ kind: "form", replyMax: null, checked: "official" }] },
  // 번호로 받는 것 — 받는 번호 · 착신전환 · 고지 문구가 정해진 뒤(회선 계약)
  { id: "sms", name: "문자", path: "line", ready: none, inbox: [{ kind: "call", replyMax: null, checked: "unknown" }] },
  { id: "phone", name: "전화", path: "line", ready: none, inbox: [{ kind: "call", replyMax: null, checked: "unknown" }] },
];

export const findPlace = (id: unknown): Place | undefined => (typeof id === "string" ? PLACES.find((place) => place.id === id) : undefined);
/** 글을 올릴 수 있는 곳 — 표의 차례 그대로 */
export const POST_PLACES = PLACES.filter((place): place is Place & { post: PostSpec } => !!place.post);
/** 새 글이 처음 고르는 곳 */
export const DEFAULT_POST_PLACES: readonly string[] = ["instagram"];
/** 저장본의 곳 목록을 표에 있는 것만, 표의 차례로 */
export function cleanPlaces(value: unknown): string[] {
  const picked = new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);
  const clean = POST_PLACES.filter((place) => picked.has(place.id)).map((place) => place.id);
  return clean.length ? clean : [...DEFAULT_POST_PLACES];
}

/*
 * 셈은 모자라게 세지 않는다 — 곳마다 읽는 법이 조금씩 달라, 애매하면 많은 쪽으로 센다('그대로 맞아요'가 틀리는 것보다 '한 번 봐 주세요'가 낫다).
 * 그래서 글에서 무엇을 빼고 세지 않는다. 곳의 셈을 흉내 내지 않고 그보다 작아질 수 없는 윗값을 낸다.
 */
/** 글에 든 해시태그 수 — 글마다 붙는 안내 글에 적은 것도 센다(곳은 글 전체를 본다). # 뒤에 빈칸 · # 이 아닌 무엇이든 오면 센다(붙여 쓴 것 · 글자 뒤에 붙은 것 · 전각 ＃ · 그림 글자 태그 · 주소 끝의 #조각까지) */
export const countTags = (text: string) => (text.match(/[#＃](?=[^\s#＃])/gu) ?? []).length;

/** 주소일 수 있는 자리 — '://' 와 빈칸 없이 글자 사이에 낀 점. X 는 주소 하나를 23으로 세므로, 자리마다 23을 더하면(주소 글자도 그대로 센 위에) 윗값이 된다 */
const LINKISH = /:\/\/|[^\s.](?=\.[^\s.])/gu;
export const hasLinkish = (text: string) => text.search(LINKISH) >= 0;
/**
 * 글자 수.
 *   weighted 아님 = UTF-16 길이(그림 글자는 2 — 화면의 글자 수와 같은 셈)
 *   weighted(X)  = 윗값: 합친 꼴(NFC)로 바꾼 뒤 라틴 글자 · 일반 문장부호(U+0000~10FF · 2000~200D · 2010~201F · 2032~2037, © ® 빼고)는 1, 그 밖은 2, 주소일 수 있는 자리마다 23 더.
 *                  X 의 실제 셈은 이보다 크지 않다 — 주소가 든 글은 실제보다 많이 나온다(fitPost 가 그때는 '넘는다'고 말하지 않는다)
 */
// 글자 · 숫자 · 문장부호 · 빈칸. 이 밖의 것(그림 글자 · 그것을 잇는 이음 · 꾸밈 · 살색 · 깃발 꼬리표 …)은 목록을 만들지 않고 전부 바이트로 센다 — 덜 세는 일이 없다
const PICTURE = /\p{Extended_Pictographic}/u; // 문장부호이면서 그림 글자인 것(〰 〽 ‼ …)도 바이트로
const EMOJI_PART = /[\u200d\ufe0e\ufe0f\u20e3\u{E0020}-\u{E007F}]|\p{Emoji_Modifier}|\p{Regional_Indicator}/u;
const PLAIN = /[\p{L}\p{N}\p{P}\p{Zs}\n\r\t]/u;
const utf8 = (char: string) => { const code = char.codePointAt(0) ?? 0; return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4; };
export function countText(text: string, weighted: boolean, emojiBytes = false): number {
  // emojiBytes: UTF-16 길이에서 그림 글자만 바이트 수로 바꿔 센다(바이트가 늘 더 크다)
  if (!weighted) { if (!emojiBytes) return text.length; let sum = 0; for (const char of text) sum += PLAIN.test(char) && !PICTURE.test(char) ? char.length : utf8(char); return sum; }
  const whole = text.normalize("NFC");
  let count = (whole.match(LINKISH) ?? []).length * 23;
  for (const char of whole) {
    const code = char.codePointAt(0) ?? 0;
    count += code !== 0xa9 && code !== 0xae && (code <= 0x10ff || code >= 0x2000 && code <= 0x200d || code >= 0x2010 && code <= 0x201f || code >= 0x2032 && code <= 0x2037) ? 1 : 2;
  }
  return count;
}

/**
 * 적은 쪽 셈 — 어느 곳이 어떻게 세어도 이보다 작지 않은 값. 글자 · 숫자 · 문장부호 · 빈칸 · 아스키만 1씩 센다.
 * 기호 · 그림 글자 · 그 이음은 곳마다(글자 하나 · 묶음 하나 · 바이트) 달라 0으로 둔다 — 무엇이 그림 글자인지 여기서 가리지 않는다.
 * X 식 셈은 글자마다 무게가 그 곳 문서에 있어 그림 글자와 그 이음만 빼고 무게대로, 주소일 수 있는 자리가 있으면 0(주소는 길어도 23이라 아랫값을 낼 수 없다)
 */
export function countLow(text: string, weighted: boolean): number {
  const whole = weighted ? text.normalize("NFC") : text;
  if (weighted && hasLinkish(whole)) return 0;
  let count = 0;
  for (const char of whole) {
    if (PICTURE.test(char) || EMOJI_PART.test(char) || char === "\r") continue; // 줄바꿈 \r\n 은 하나로 세는 곳이 있다
    if (weighted) count += countText(char, true);
    else if (PLAIN.test(char) || char < "\u0080") count += 1;
  }
  return count;
}
/** 한 글의 길이를 두 값으로 — 곳의 실제 셈은 low 와 high 사이에 있다. 합친 꼴(NFC)과 쓴 그대로를 둘 다 세어 low 는 작은 쪽, high 는 큰 쪽 */
export type Span = { low: number; high: number };
export function span(text: string, weighted: boolean, emojiBytes = false): Span {
  const nfc = text.normalize("NFC");
  return { low: Math.min(countLow(text, weighted), countLow(nfc, weighted)), high: Math.max(countText(text, weighted, emojiBytes), countText(nfc, weighted, emojiBytes)) };
}

/** 한 글의 모양 — 곳마다 맞는지 볼 때 쓰는 값만 */
export type PostShape = { title: string; text: string; tags: number; photos: number; ratio: number };
/** 글자 수로 재는 까닭 — 이름 끝이 Min 이면 '적어도 n'(두 셈이 달라 정확한 수는 모른다) */
export type Counted = "body.over" | "body.overMin" | "body.short" | "body.shortMin" | "title.need" | "title.needMin" | "title.over" | "title.overMin";
/** 안 맞는 까닭 — 화면은 이 이름을 번역 표(channel.fit.*)로 바꾼다. n 은 넘친(모자란) 수 */
export type FitIssue =
  | { code: Counted; n: number }
  | { code: "photos.over"; n: number } | { code: "photos.need"; n: 1 }
  | { code: "ratio.out"; n: 0 } | { code: "tags.over"; n: number } | { code: "tags.off"; n: number };
/** fit = 그대로 맞음 · fix = 고칠 것이 있음 · text = 글 길이는 맞지만 이 글이 쓰는 사진 · 해시태그 규격은 못 찾음 · unknown = 규격을 못 찾아 맞는지 말하지 않는다 */
/** count = 규격은 알지만 곳마다 다르게 세는 글자(기호 · 그림 글자 · 주소) 때문에 글자 수를 정확히 세지 못함(넘는다고도 맞다고도 말하지 않는다) */
export type Fit = { state: "fit" | "fix" | "text" | "count" | "unknown"; issues: FitIssue[] };

export function fitPost(spec: PostSpec, post: PostShape): Fit {
  // 규격을 통째로 못 찾은 곳 · 본문 한도를 못 찾은 곳은 고칠 것도 맞다는 것도 말하지 않는다
  if (spec.checked === "unknown" || spec.bodyMax === null) return { state: "unknown", issues: [] };
  const issues: FitIssue[] = [];
  /*
   * 글자 수 한도는 모두 같은 법으로 본다 — 적은 쪽 셈도 넘으면 넘는다 · 많은 쪽 셈도 모자라면 모자란다 · 한도가 두 셈 사이면 넘는다고도 맞다고도 말하지 않는다(blur → count).
   * 두 셈이 같을 때만 'n자', 다르면 '적어도 n자'
   */
  const body = span(post.text, spec.weighted, spec.emojiBytes), title = span(post.title.trim(), false), blur = { any: false };
  const over = (size: Span, max: number | null, exact: Counted, least: Counted) => { if (max === null) return; if (size.low > max) issues.push({ code: size.low === size.high ? exact : least, n: size.low - max }); else if (size.high > max) blur.any = true; };
  const under = (size: Span, min: number, exact: Counted, least: Counted) => { if (size.high < min) issues.push({ code: size.low === size.high ? exact : least, n: min - size.high }); else if (size.low < min) blur.any = true; };
  over(body, spec.bodyMax, "body.over", "body.overMin"); under(body, spec.bodyMin, "body.short", "body.shortMin");
  if (spec.title) { under(title, spec.title.min, "title.need", "title.needMin"); over(title, spec.title.max, "title.over", "title.overMin"); }
  if (spec.photosMax !== null && post.photos > spec.photosMax) issues.push({ code: "photos.over", n: post.photos - spec.photosMax });
  if (spec.needsPhoto && post.photos < 1) issues.push({ code: "photos.need", n: 1 });
  // 비율은 사진이 있을 때만 본다(끝 값은 받는다 — 4:5 는 0.8)
  if (post.photos > 0 && spec.ratioMin !== null && spec.ratioMax !== null && (post.ratio < spec.ratioMin - 0.001 || post.ratio > spec.ratioMax + 0.001)) issues.push({ code: "ratio.out", n: 0 });
  if (post.tags > 0 && spec.tags.works === false) issues.push({ code: "tags.off", n: post.tags });
  else if (spec.tags.works === true && spec.tags.max !== null && post.tags > spec.tags.max) issues.push({ code: "tags.over", n: post.tags - spec.tags.max });
  if (issues.length) return { state: "fix", issues };
  if (blur.any) return { state: "count", issues };
  // 이 글이 쓰는 것(사진 수 · 비율 · 해시태그) 가운데 못 찾은 규격이 있으면 '그대로 맞아요'가 아니다
  const blind = post.photos > 0 && (spec.photosMax === null || spec.ratioMin === null || spec.ratioMax === null) || post.tags > 0 && spec.tags.works === null;
  return { state: blind ? "text" : "fit", issues };
}

/** 화면 글 — 까닭 이름 · 답 모양 이름을 번역 표의 열쇠로 */
export const FIT_KEYS: Record<FitIssue["code"], MessageKey> = {
  "body.over": "channel.fit.body.over", "body.overMin": "channel.fit.body.overMin", "body.short": "channel.fit.body.short", "body.shortMin": "channel.fit.body.shortMin",
  "title.need": "channel.fit.title.need", "title.needMin": "channel.fit.title.needMin", "title.over": "channel.fit.title.over", "title.overMin": "channel.fit.title.overMin",
  "photos.over": "channel.fit.photos.over", "photos.need": "channel.fit.photos.need", "ratio.out": "channel.fit.ratio.out", "tags.over": "channel.fit.tags.over", "tags.off": "channel.fit.tags.off",
};
export const KIND_KEYS: Record<ReplyKind, MessageKey> = {
  dm: "channel.kind.dm", comment: "channel.kind.comment", review: "channel.kind.review", booking: "channel.kind.booking", form: "channel.kind.form", call: "channel.kind.call",
};

/** 받는 곳을 답 모양별로 — [응대] 화면의 묶음 */
export function inboxByKind(): Array<{ kind: ReplyKind; places: Place[] }> {
  return REPLY_KINDS.map((kind) => ({ kind: kind.id, places: PLACES.filter((place) => place.inbox.some((item) => item.kind === kind.id)) })).filter((group) => group.places.length > 0);
}

/*
 * 한눈에 — 고른 곳이 많아도 화면은 몇 줄만 쓴다(2026-12-19 사장님 "너무 어렵잖아"). 줄이되 감추지 않는다:
 *   고칠 것이 있는 곳(fix)은 곳마다 한 줄로 빠짐없이 · 맞는 곳(ok) · 다 확인하지 못한 곳(look = text · count · unknown)은 수로만.
 *   곳마다의 문장은 고르는 시트 안에 그대로 있다(app/plan/my/channel/Places.tsx).
 */
export type FitRow = { place: Place; fit: Fit };
export type FitSum = { fix: FitRow[]; ok: number; look: number; ours: boolean };
export function sumFits(rows: readonly FitRow[]): FitSum {
  const fix = rows.filter((row) => row.fit.state === "fix"), ok = rows.filter((row) => row.fit.state === "fit").length;
  // ours = 고른 곳이 모두 우리가 대신 올리는 곳이고 모두 맞다 — '그대로 맞아요'라고 말해도 되는 유일한 경우
  return { fix, ok, look: rows.length - fix.length - ok, ours: rows.length > 0 && rows.every((row) => row.place.ready.post && row.fit.state === "fit") };
}
/** 요약 한 줄의 글 — 번역 표의 열쇠와 수. 화면은 이 차례대로 이어 붙이기만 한다 */
export function sumKeys(sum: FitSum): Array<{ key: MessageKey; n?: number }> {
  if (sum.ours) return [{ key: "channel.fit.ok" }];
  return [...(sum.ok > 0 ? [{ key: "channel.sum.ok" as const, n: sum.ok }] : []), ...(sum.look > 0 ? [{ key: "channel.sum.look" as const, n: sum.look }] : [])];
}
/** 받는 곳의 수 — 지금 받는 곳(on) · 준비 중인 곳(soon). [응대] 화면의 접힌 한 줄 */
export function inboxSum(kind: ReplyKind | "all"): { on: number; soon: number } {
  const places = PLACES.filter((place) => place.inbox.some((item) => kind === "all" || item.kind === kind)), on = places.filter((place) => place.ready.inbox).length;
  return { on, soon: places.length - on };
}
