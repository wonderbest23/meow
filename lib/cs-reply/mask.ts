import { maskPii } from "../talk/pii";

/*
 * AI 에 보내기 전 문의 글 가리기 — 이름 · 연락처 칸은 아예 보내지 않고(lib/cs-reply/server.ts), 글 속에 손님이 적은 것도 가린다:
 *   전화번호 · 8자리 넘는 숫자(계좌 · 카드 · 주민번호 포함) · 쉼표 · 빗금으로 끊어 쓴 전화 · 집 전화 일곱 자리 · 한글로 읽은 번호(공일공…, 숫자와 섞은 것 포함) ·
 *   메일(골뱅이 · at 포함) · 인터넷 주소(가린 주소 hxxp · [.] 포함, 처음 보는 끝말도) · 메신저 아이디(카톡 · 오픈채팅 · 인스타 …, 이름표를 단 한글 아이디 포함) ·
 *   @아이디 · 동 · 호 · 도로명 · 번지 · 차 번호 · 손님 이름 · 비밀번호 줄.
 * 날짜(2026-12-20 · 12.24) · 세 자리마다 쉼표를 찍은 금액(1,200,000원) · 시각(10:00-22:00) · 범위 · 수량은 남긴다 — 답에 필요하다.
 *   남기는 것은 가리기 전에 잠시 빼 두었다가 되돌린다(KEEP) — 번호 탐지기는 앞뒤가 숫자가 아니기만 보면 되고, 쉼표 · 마침표가 붙은 번호도 놓치지 않는다
 *   (2026-12-20 독립 대조: 금액을 지키려고 '쉼표 앞뒤는 번호 아님'으로 두었더니 '010-1234-5678, 연락 주세요'가 그대로 갔다).
 * 가린 글도 개인정보일 수 있다(처리방침에 '일부 남을 수 있다'고 적는다). 같은 탐지기를 초안 검사(lib/cs-reply/gate.ts)도 쓴다.
 * 규칙 시험: scripts/rule-inquiry-reply.test.ts 1~1d(번호 모양 × 앞 글자 × 뒤 글자 표 · 남는 것 표) · 5b(초안 검사 표)
 */
const cp = (code: number) => String.fromCodePoint(code);
/** 보이지 않는 글자(폭 없는 공백 · 줄 바꿈 표시 · 소프트 하이픈 …) */
const ZERO_WIDTH = new RegExp(`[${cp(0x200b)}-${cp(0x200f)}${cp(0x2060)}-${cp(0x2064)}${cp(0xfeff)}${cp(0xad)}${cp(0x180e)}]`, "g");
/** 남길 것을 잠시 빼 둘 때 쓰는 자리 표시(개인 사용 영역 글자) — 손님 글에 든 같은 글자는 먼저 지운다 */
const PLACE_FIRST = 0xe000;
const PRIVATE_USE = new RegExp(`[${cp(PLACE_FIRST)}-${cp(0xf8ff)}]`, "g");
/** 줄표 모양(‐ ‑ ‒ – — ― −) — 전각 줄표는 NFKC 가 '-'로 바꾼다 */
const DASH = `${cp(0x2010)}-${cp(0x2015)}${cp(0x2212)}`;

/** 전각 · 동그라미 숫자 · 보이지 않는 글자를 정리한다(가린 글을 다시 맞추려는 장난을 막는다) */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(ZERO_WIDTH, "").replace(PRIVATE_USE, "").replace(/\r\n?/g, "\n");
}

export const MASK_TAGS = ["[이름]", "[번호]", "[메일]", "[링크]", "[아이디]", "[주소]", "[차량번호]", "[가림]", "[가린 번호]"] as const;

/** 가린 점 표시([.] · (.) · [dot]) — 띄어 써도 주소다 */
const DOT_MARK = String.raw`(?:\[\.\]|\(\.\)|\[dot\]|\(dot\)|\{\.\})`;
/** 메일의 점(가린 점 · 말로 쓴 '닷' · '점' 포함) */
const DOT = String.raw`(?:\.|${DOT_MARK}|닷|점)`;
/** 띄어 쓴 점 · '닷' · '점'으로 적은 주소는 흔한 글('Mr. Kim')과 겹치기 쉬워 아는 끝말만 본다 — 붙여 쓴 점 · 가린 점 주소는 끝말을 가리지 않는다 */
const TLD = "(?:com|net|org|kr|co|io|me|ly|gl|link|shop|site|xyz|app|dev|info|biz|page|so|ai|to|tv|cc|us|jp|cn|store|club|online|top|blog|studio|cafe|space|vip|asia|tech|design)";
const MESSENGER = String.raw`카카오\s*톡|카카오|카톡|오픈\s*채팅|오픈\s*톡|텔레그램|텔레|라인|인스타그램|인스타|페이스북|페북|디엠`;
/** 값 · 수량 단위 — 일곱 자리 숫자(집 전화 모양) 바로 뒤에 붙으면 범위다(300-5000원 · 500-1000명). 낱말의 첫 글자와 겹치는 단위(주 · 일 · 인 · 부 …)는 넣지 않는다 */
const LOCAL_UNITS = "(?:원|만\\s?원|천\\s?원|명|개|%|퍼센트)";
/** 둘 다 0 으로 끝나는 일곱 자리(500-1000 · 300-5000) — 전화가 아니라 범위로 본다 */
const isLocalRange = (hit: string) => /^\d{2}0\D\d{3}0$/.test(hit);
const KO_DIGIT = "공영일이삼사오육륙칠팔구";

export const PATTERNS = {
  email: new RegExp(String.raw`[A-Za-z0-9._%+-]+(?:\s*(?:@|\(at\)|\[at\]|골뱅이|앳)\s*|\s+at\s+)[A-Za-z0-9-]+(?:\s*${DOT}\s*[A-Za-z0-9-]+)+`, "gi"),
  url: /\b(?:h(?:tt|xx)ps?:\/\/|www\.)[^\s<>"'，。]+/gi,
  /** 붙여 쓴 점 · 가린 점 주소 — 끝말은 무엇이든(evil.store · booking.club · evil [.] store). 끝말은 영문 두 글자 넘게(3.5kg · No.1 · e.g. 는 아니다) */
  domain: new RegExp(String.raw`(?<![A-Za-z0-9._%+-])[A-Za-z0-9][A-Za-z0-9-]{0,62}(?:(?:\.|\s*${DOT_MARK}\s*)[A-Za-z0-9-]{1,63})*(?:\.|\s*${DOT_MARK}\s*)[A-Za-z][A-Za-z0-9-]{1,23}(?![A-Za-z0-9-])(?:\/[^\s<>"']*)?`, "gi"),
  /** 띄어 쓴 점 · '닷' · '점'으로 적은 주소 — 아는 끝말만 */
  domainLoose: new RegExp(String.raw`(?<![A-Za-z0-9])[A-Za-z0-9-]{2,}(?:\s*(?:\.|닷|점)\s*[A-Za-z0-9-]+)*\s*(?:\.|닷|점)\s*${TLD}(?![A-Za-z0-9])(?:\/[^\s<>"']*)?`, "gi"),
  domainKo: /[A-Za-z0-9-]{2,}\s*(?:닷|점)\s*(?:컴|넷|케이알|오알지)/gi,
  messenger: new RegExp(String.raw`(?<![A-Za-z])(${MESSENGER}|kakao(?:talk)?|telegram|line|instagram|insta|ig|tg|dm)\s*(?:아이디|아디|id)?\s*(?:는|은|:|=|-)?\s*@?[A-Za-z0-9._-]{3,}`, "gi"),
  /** 이름표(: · = · '아이디')를 단 한글 아이디 — '카톡: 길동이77' · '카톡 아이디 길동이77'. 고를지는 messengerKoIsId(이름표 없는 '카톡으로' · 숫자 없는 '아이디는 없어요'는 그대로) */
  messengerKo: new RegExp(String.raw`(?<![A-Za-z가-힣])(${MESSENGER})\s*(아이디|아디|id)?\s*(?:는|은)?\s*([:=])?\s*@?([가-힣A-Za-z0-9._-]{2,20})`, "gi"),
  idWord: /(아이디|아디|\bid\b)\s*(?:는|은|:|=)?\s*@?[A-Za-z0-9._-]{3,}/gi,
  handle: /(?<![A-Za-z0-9.@])@[A-Za-z0-9._]{3,}/g,
  /** 쉼표 · 빗금 · 가운뎃점으로 끊어 쓴 전화(010,1234,5678 · 02/123/4567) — 0 으로 시작하는 전화 모양만(금액 · 날 나열과 겹치지 않게) */
  phoneSep: /(?<!\d)(?:\+\s*82[\s.\-]*0?|0)\d{1,2}\s?[,/·]\s?\d{3,4}\s?[,/·]\s?\d{4}(?!\d)/g,
  /*
   * 한글로 읽은 숫자와 섞어 쓴 전화(공일공-1234-오육칠팔 · 010-일이삼사-5678 · 영일공 일이삼사 5678) — 전화 모양(앞 2~3 · 가운데 3~4 · 끝 4)으로만 읽고
   * 섞인 것만 고른다(isMixedNumber). 덩어리 길이를 정해 두어 번호 뒤의 '사이에' · '이나' · '일요일' · '이삼일'(조사 · 낱말)을 숫자로 읽지 않는다.
   */
  mixedDigits: new RegExp(String.raw`(?<![0-9${KO_DIGIT}])(?:0\d{1,2}|[공영][${KO_DIGIT}]{1,2})[\s.\-()${DASH}]{0,3}(?:\d{3,4}|[${KO_DIGIT}]{3,4})[\s.\-()${DASH}]{0,3}(?:\d{4}|[${KO_DIGIT}]{4})(?!\d)`, "g"),
  /** 8자리 넘게 이어진 숫자(띄어쓰기 · 점 · 줄표 · 괄호로 끊어 적은 것 포함) — 전화 · 계좌 · 카드 · 주민번호. 앞뒤가 숫자만 아니면 번호다(쉼표 · 마침표가 붙어도) */
  digits: new RegExp(String.raw`(?<!\d)(?:\+\s*)?(?:\d[\s.\-()${DASH}]{0,3}){7,}\d(?!\d)`, "g"),
  koDigits: new RegExp(String.raw`[${KO_DIGIT}](?:[\s.\-]*[${KO_DIGIT}]){7,}`, "g"),
  /*
   * 지역 번호 없는 집 전화(555-1234) — 가리기만 한다(완전한 번호가 아니라 초안 검사의 연락처는 아니다).
   * 범위는 남긴다: 바로 뒤에 원 · 명 · 개 · % 가 붙은 것(300-5000원), 둘 다 0 으로 끝나는 것(500-1000 사이 — isLocalRange).
   * 띄어 쓴 단위 · 단위처럼 보이는 낱말('555-1234 일요일에' · '555-1234 주세요' · '555-1234인데요')은 범위가 아니다.
   */
  local7: new RegExp(String.raw`(?<!\d|\d,)\d{3}[ .\-${DASH}]\d{4}(?!\d|,\d|${LOCAL_UNITS})`, "g"),
  unit: /(?<!\d)\d{1,4}\s*동\s*\d{1,4}\s*호/g,
  room: /(?<!\d)\d{2,4}\s*호(?!선|점|기|실|차|텔|수|봉|출|칭|흡|감|응)/g,
  road: /[가-힣A-Za-z0-9]{2,}(?:로|길)\s*\d{1,4}(?:\s*-\s*\d{1,4})?(?:\s*번?길\s*\d{1,4}(?:-\d{1,4})?)?(?![\d개명번시분일원만천주회살세평층달년월kKgGmMlL%])/g,
  lot: /[가-힣]{1,6}(?:동|리|가)\s*\d{1,4}(?:\s*-\s*\d{1,4})?\s*번지/g,
  lotBare: /[가-힣]{1,6}동\s*\d{1,4}\s*-\s*\d{1,4}(?![\d개명번시분일원만천주회살세평층달년월])/g,
  plate: /(?<!\d)\d{2,3}\s?[가나다라마거너더러머버서어저고노도로모보소오조구누두루무부수우주아바사자배하허호]\s?\d{4}(?!\d)/g,
  bank: /(?:국민|신한|우리|하나|농협|기업|카카오\s*뱅크|카뱅|토스\s*뱅크|케이\s*뱅크|새마을\s*금고|새마을|우체국|SC\s*제일|씨티|수협|신협|부산|대구|경남|광주|전북|제주|산업|IBK|NH|KB)\s*(?:은행)?\s*(?:계좌)?\s*(?:번호)?\s*[:：]?\s*\d[\d\s-]{4,}\d/gi,
} as const;
type PatternName = keyof typeof PATTERNS;

/** 이름표를 단 한글 아이디인지 — ':' · '=' 가 있거나, '아이디' 이름표 뒤에 숫자 · 영문이 든 것 */
function messengerKoIsId(_hit: string, groups: string[]): boolean {
  const [, idLabel, colon, id] = groups;
  return Boolean(colon) || (Boolean(idLabel) && /[A-Za-z0-9]/.test(id ?? ""));
}
const KO_DIGIT_ONE = new RegExp(`[${KO_DIGIT}]`);
/** 한글 숫자와 아라비아 숫자가 섞였는지 — 한글만이면 koDigits, 숫자만이면 digits 가 본다(모양은 mixedDigits 가 전화로 정해 둔다) */
const isMixedNumber = (hit: string) => /\d/.test(hit) && KO_DIGIT_ONE.test(hit);

/*
 * 남기는 것 — 가리기 전에 잠시 빼 둔다(차례대로).
 *   날짜(2026-12-20 · 2026년 12월 20일) · 세 자리마다 쉼표를 찍은 금액(1,200,000원 · ₩32,000 — 앞뒤에 숫자 · 줄표가 붙으면 금액이 아니다: 010-1,234-5678) ·
 *   월.일(12.24 · 12/24 — 날 나열 '12.24 12.25'가 번호로 묶이지 않게)
 */
const KEEP: readonly RegExp[] = [
  /(?<!\d)(?:19|20)\d{2}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}\s*일?(?!\d)/g,
  new RegExp(String.raw`(?<![\d,.\-${DASH}])(?:[₩$€¥£]\s?)?\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d|[.,\-${DASH}]\d)`, "g"),
  new RegExp(String.raw`(?<![\d.\-/${DASH}])(?:1[0-2]|0?[1-9])[./\-](?:3[01]|[12]\d|0?[1-9])(?!\d|[.\-/${DASH}]\d)`, "g"),
];
/** 남길 것을 자리 표시로 바꾼다 — 되돌리는 함수와 함께 */
function keepOut(text: string): { text: string; restore: (masked: string) => string } {
  const kept: string[] = [];
  let out = text;
  for (const pattern of KEEP) out = out.replace(pattern, (hit) => { kept.push(hit); return cp(PLACE_FIRST + kept.length - 1); });
  return { text: out, restore: (masked) => masked.replace(PRIVATE_USE, (mark) => kept[(mark.codePointAt(0) ?? PLACE_FIRST) - PLACE_FIRST] ?? "") };
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 손님 이름(2자 넘는 낱말)을 가린다 — '김 민수'면 '민수'까지, 붙여 쓴 세 글자 한글 이름('박민수')이면 '민수'까지 */
function maskName(text: string, name: string | undefined): string {
  const parts = new Set<string>();
  const whole = normalizeText(name ?? "").trim();
  if (whole.length >= 2) parts.add(whole);
  for (const part of whole.split(/\s+/)) {
    if (part.length >= 2) parts.add(part);
    if (/^[가-힣]{3}$/.test(part)) parts.add(part.slice(1));
  }
  let out = text;
  for (const part of [...parts].sort((a, b) => b.length - a.length)) out = out.replace(new RegExp(escapeRegExp(part), "gi"), "[이름]");
  return out;
}

export type MaskResult = { text: string; hits: number };
/** 가릴 것 → 표시. null 이면 그대로 둔다(세지 않는다) */
type Replace = (hit: string, groups: string[]) => string | null;
const groupsOf = (args: unknown[]) => args.slice(1, -2).map((item) => (typeof item === "string" ? item : ""));

export function maskInquiry(message: string, name?: string, limit = 2000): MaskResult {
  let hits = 0;
  const swap = (pattern: PatternName, tag: string | Replace) => (input: string) => input.replace(PATTERNS[pattern], (...args: unknown[]) => {
    const hit = args[0] as string;
    const out = typeof tag === "string" ? tag : tag(hit, groupsOf(args));
    if (out === null) return hit;
    hits++;
    return out;
  });
  let text = maskName(normalizeText(message), name);
  if (text.includes("[이름]")) hits++;
  const piiMasked = maskPii(text);
  if (piiMasked !== text) hits++;
  const keep = keepOut(piiMasked);
  text = keep.text;
  const label = (_hit: string, groups: string[]) => `${groups[0]} [아이디]`;
  for (const step of [
    swap("email", "[메일]"),
    swap("url", "[링크]"),
    swap("domain", "[링크]"),
    swap("domainLoose", "[링크]"),
    swap("domainKo", "[링크]"),
    swap("messenger", label),
    swap("messengerKo", (hit, groups) => (messengerKoIsId(hit, groups) ? `${groups[0]} [아이디]` : null)),
    swap("idWord", label),
    swap("handle", "[아이디]"),
    swap("phoneSep", "[번호]"),
    swap("mixedDigits", (hit) => (isMixedNumber(hit) ? "[번호]" : null)),
    swap("digits", "[번호]"),
    swap("koDigits", "[번호]"),
    swap("local7", (hit) => (isLocalRange(hit) ? null : "[번호]")),
    swap("unit", "[주소]"),
    swap("lot", "[주소]"),
    swap("lotBare", "[주소]"),
    swap("road", "[주소]"),
    swap("room", "[주소]"),
    swap("plate", "[차량번호]"),
  ]) text = step(text);
  return { text: keep.restore(text).slice(0, limit).trim(), hits };
}

/*
 * 초안 검사(lib/cs-reply/gate.ts)가 보는 연락처 모양 — 근거(가게 정보)에 없는 것이 초안에 있으면 버린다.
 * 비교는 종류별 열쇠로 한다: 번호는 숫자만(+82 는 0 으로) · 주소 · 메일은 주소 글자 그대로(가린 점 · 말로 쓴 골뱅이를 풀어서) · 아이디는 아이디만.
 * 주소를 숫자로만 견주면 'evil.kr/021234567'이 가게 번호(02-123-4567)와 같아진다(2026-12-20 독립 대조).
 */
type TokenKind = "mail" | "link" | "id" | "number";
const TOKEN_SOURCES: ReadonlyArray<{ pattern: PatternName; kind: TokenKind; when?: (hit: string, groups: string[]) => boolean }> = [
  { pattern: "email", kind: "mail" },
  { pattern: "url", kind: "link" }, { pattern: "domain", kind: "link" }, { pattern: "domainLoose", kind: "link" }, { pattern: "domainKo", kind: "link" },
  { pattern: "messenger", kind: "id" }, { pattern: "messengerKo", kind: "id", when: messengerKoIsId }, { pattern: "idWord", kind: "id" }, { pattern: "handle", kind: "id" },
  { pattern: "bank", kind: "number" }, { pattern: "phoneSep", kind: "number" }, { pattern: "mixedDigits", kind: "number", when: isMixedNumber },
  { pattern: "digits", kind: "number" }, { pattern: "koDigits", kind: "number" },
];
type Token = { kind: TokenKind; pattern: PatternName; hit: string };

function scan(text: string): Token[] {
  const plain = keepOut(normalizeText(text)).text.replace(PRIVATE_USE, " ");
  const out: Token[] = [];
  for (const source of TOKEN_SOURCES) {
    const pattern = PATTERNS[source.pattern];
    for (const match of plain.matchAll(new RegExp(pattern.source, pattern.flags))) {
      if (source.when && !source.when(match[0], match.slice(1).map((item) => item ?? ""))) continue;
      out.push({ kind: source.kind, pattern: source.pattern, hit: match[0] });
    }
  }
  return out;
}

const KO_VALUE: Record<string, string> = { 공: "0", 영: "0", 일: "1", 이: "2", 삼: "3", 사: "4", 오: "5", 육: "6", 륙: "6", 칠: "7", 팔: "8", 구: "9" };
const KO_TLD: Record<string, string> = { 컴: "com", 넷: "net", 케이알: "kr", 오알지: "org" };

function keyOf(token: Token): string {
  const text = token.hit.toLowerCase();
  if (token.kind === "number") {
    const body = token.pattern === "bank" ? text.replace(/^[^\d]*/, "") : text;
    let digits = body.replace(new RegExp(`[${KO_DIGIT}]`, "g"), (ch) => KO_VALUE[ch] ?? "").replace(/\D/g, "");
    if (/^\s*\+\s*82/.test(body) && digits.startsWith("82")) digits = `0${digits.slice(2).replace(/^0/, "")}`;
    return `n:${digits}`;
  }
  if (token.kind === "id") return `i:${(/@?([가-힣a-z0-9._-]+)\s*$/.exec(text) ?? [])[1] ?? text}`;
  const value = text
    .replace(/\s+at\s+|\s*(?:\(at\)|\[at\]|골뱅이|앳)\s*/g, "@")
    .replace(/\s*(?:\[\.\]|\(\.\)|\[dot\]|\(dot\)|\{\.\}|닷|점)\s*/g, ".")
    .replace(/\.(컴|넷|케이알|오알지)$/, (_hit, word: string) => `.${KO_TLD[word]}`)
    .replace(/\s+/g, "")
    .replace(/^(?:https?|hxxps?):\/\//, "")
    .replace(/^www\./, "")
    .replace(/[.,!?;:)\]'"]+$/, "")
    .replace(/\/+$/, "");
  return `${token.kind === "mail" ? "m" : "l"}:${value}`;
}

/** 글 속 연락처 모양(메일 · 인터넷 주소 · 8자리 넘는 숫자 · 메신저 아이디 · 계좌) — 초안의 '확인할 것' 줄이 연락처를 담았는지 본다 */
export function contactTokens(text: string): string[] {
  return scan(text).map((token) => token.hit);
}

/** 비교 열쇠(종류:값) — 초안 검사가 근거에 없는 연락처를 찾는다 */
export function contactKeys(text: string): string[] {
  return scan(text).map(keyOf);
}
