import { maskPii } from "../talk/pii";

/*
 * AI 에 보내기 전 문의 글 가리기 — 이름 · 연락처 칸은 아예 보내지 않고(lib/cs-reply/server.ts), 글 속에 손님이 적은 것도 가린다:
 *   전화번호 · 8자리 넘는 숫자(계좌 · 카드 · 주민번호 포함) · 한글로 읽은 번호(공일공…) · 메일(골뱅이 · at 포함) · 인터넷 주소(가린 주소 hxxp · [.] 포함) ·
 *   메신저 아이디(카톡 · 오픈채팅 · 인스타 …) · @아이디 · 동 · 호 · 도로명 · 번지 · 차 번호 · 손님 이름 · 비밀번호 줄.
 * 날짜(2026-12-20) · 가격(1,200,000원) · 시각(10:00-22:00)은 남긴다 — 답에 필요하다.
 * 가린 글도 개인정보일 수 있다(처리방침에 '일부 남을 수 있다'고 적는다). 같은 탐지기를 초안 검사(lib/cs-reply/gate.ts)도 쓴다.
 */
const ZERO_WIDTH = /[​-‏⁠-⁤﻿­᠎]/g;

/** 전각 · 동그라미 숫자 · 보이지 않는 글자를 정리한다(가린 글을 다시 맞추려는 장난을 막는다) */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(ZERO_WIDTH, "").replace(/\r\n?/g, "\n");
}

export const MASK_TAGS = ["[이름]", "[번호]", "[메일]", "[링크]", "[아이디]", "[주소]", "[차량번호]", "[가림]", "[가린 번호]"] as const;

const DOT = String.raw`(?:\.|\[\.\]|\(\.\)|\[dot\]|\(dot\)|닷|점)`;
const TLD = "(?:com|net|org|kr|co|io|me|ly|gl|link|shop|site|xyz|app|dev|info|biz|page|so|ai|to|tv|cc|us|jp|cn)";
export const PATTERNS = {
  email: new RegExp(String.raw`[A-Za-z0-9._%+-]+\s*(?:@|\(at\)|\[at\]|골뱅이|앳)\s*[A-Za-z0-9-]+(?:\s*${DOT}\s*[A-Za-z0-9-]+)+`, "gi"),
  url: /\b(?:h(?:tt|xx)ps?:\/\/|www\.)[^\s<>"'，。]+/gi,
  domain: new RegExp(String.raw`\b[A-Za-z0-9-]{2,}(?:\s*${DOT}\s*[A-Za-z0-9-]+)*\s*${DOT}\s*${TLD}\b(?:\/[^\s]*)?`, "gi"),
  domainKo: /[A-Za-z0-9-]{2,}\s*(?:닷|점)\s*(?:컴|넷|케이알|오알지)/gi,
  messenger: /(?<![A-Za-z])(카카오\s*톡|카카오|카톡|오픈\s*채팅|오픈\s*톡|텔레그램|텔레|라인|인스타그램|인스타|페이스북|페북|디엠|kakao(?:talk)?|telegram|line|instagram|insta|ig|tg|dm)\s*(?:아이디|아디|id)?\s*(?:는|은|:|=|-)?\s*@?[A-Za-z0-9._-]{3,}/gi,
  idWord: /(아이디|아디|\bid\b)\s*(?:는|은|:|=)?\s*@?[A-Za-z0-9._-]{3,}/gi,
  handle: /(?<![A-Za-z0-9.@])@[A-Za-z0-9._]{3,}/g,
  /** 8자리 넘게 이어진 숫자(띄어쓰기 · 점 · 줄표 · 괄호로 끊어 적은 것 포함) — 전화 · 계좌 · 카드 · 주민번호 */
  digits: /(?<![\d,])(?:\+\s*)?(?:\d[\s.\-()‐–—]{0,3}){7,}\d(?![\d,])/g,
  koDigits: /[공영일이삼사오육륙칠팔구](?:[\s.\-]*[공영일이삼사오육륙칠팔구]){7,}/g,
  unit: /(?<!\d)\d{1,4}\s*동\s*\d{1,4}\s*호/g,
  room: /(?<!\d)\d{2,4}\s*호(?!선|점|기|실|차|텔|수|봉|출|칭|흡|감|응)/g,
  road: /[가-힣A-Za-z0-9]{2,}(?:로|길)\s*\d{1,4}(?:\s*-\s*\d{1,4})?(?:\s*번?길\s*\d{1,4}(?:-\d{1,4})?)?(?![\d개명번시분일원만천주회살세평층달년월kKgGmMlL%])/g,
  lot: /[가-힣]{1,6}(?:동|리|가)\s*\d{1,4}(?:\s*-\s*\d{1,4})?\s*번지/g,
  lotBare: /[가-힣]{1,6}동\s*\d{1,4}\s*-\s*\d{1,4}(?![\d개명번시분일원만천주회살세평층달년월])/g,
  plate: /(?<!\d)\d{2,3}\s?[가나다라마거너더러머버서어저고노도로모보소오조구누두루무부수우주아바사자배하허호]\s?\d{4}(?!\d)/g,
  bank: /(?:국민|신한|우리|하나|농협|기업|카카오\s*뱅크|카뱅|토스\s*뱅크|케이\s*뱅크|새마을\s*금고|새마을|우체국|SC\s*제일|씨티|수협|신협|부산|대구|경남|광주|전북|제주|산업|IBK|NH|KB)\s*(?:은행)?\s*(?:계좌)?\s*(?:번호)?\s*[:：]?\s*\d[\d\s-]{4,}\d/gi,
} as const;
const DATE = /(?:19|20)\d{2}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}\s*일?/g;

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

export function maskInquiry(message: string, name?: string, limit = 2000): MaskResult {
  let hits = 0;
  const swap = (pattern: RegExp, tag: string | ((hit: string, label: string) => string)) => (input: string) => input.replace(pattern, (hit: string, label: unknown) => { hits++; return typeof tag === "string" ? tag : tag(hit, typeof label === "string" ? label : ""); });
  let text = maskName(normalizeText(message), name);
  if (text.includes("[이름]")) hits++;
  const piiMasked = maskPii(text);
  if (piiMasked !== text) hits++;
  text = piiMasked;
  // 날짜는 숫자 가리기 전에 잠시 빼 둔다
  const dates: string[] = [];
  text = text.replace(DATE, (hit) => { dates.push(hit); return `\u0000${dates.length - 1}\u0000`; });
  for (const step of [
    swap(PATTERNS.email, "[메일]"),
    swap(PATTERNS.url, "[링크]"),
    swap(PATTERNS.domain, "[링크]"),
    swap(PATTERNS.domainKo, "[링크]"),
    swap(PATTERNS.messenger, (_hit, label) => `${label} [아이디]`),
    swap(PATTERNS.idWord, (_hit, label) => `${label} [아이디]`),
    swap(PATTERNS.handle, "[아이디]"),
    swap(PATTERNS.digits, "[번호]"),
    swap(PATTERNS.koDigits, "[번호]"),
    swap(PATTERNS.unit, "[주소]"),
    swap(PATTERNS.lot, "[주소]"),
    swap(PATTERNS.lotBare, "[주소]"),
    swap(PATTERNS.road, "[주소]"),
    swap(PATTERNS.room, "[주소]"),
    swap(PATTERNS.plate, "[차량번호]"),
  ]) text = step(text);
  text = text.replace(/\u0000(\d+)\u0000/g, (_hit, index: string) => dates[Number(index)] ?? "");
  return { text: text.slice(0, limit).trim(), hits };
}

/** 글 속 연락처 모양(메일 · 인터넷 주소 · 8자리 넘는 숫자 · 메신저 아이디 · 계좌) — 초안 검사가 근거에 없는 것을 찾는다 */
export function contactTokens(text: string): string[] {
  const plain = normalizeText(text).replace(DATE, " ");
  const out: string[] = [];
  for (const key of ["email", "url", "domain", "domainKo", "messenger", "handle", "bank", "digits", "koDigits"] as const)
    for (const match of plain.matchAll(new RegExp(PATTERNS[key].source, PATTERNS[key].flags))) out.push(match[0]);
  return out;
}

/** 비교용 — 숫자만 · 소문자 영문 숫자만 */
export function contactKey(token: string): string {
  const digits = token.replace(/\D/g, "");
  if (digits.length >= 8) return digits;
  return normalizeText(token).toLowerCase().replace(/^(?:https?|hxxps?):\/\/|^www\.|[^a-z0-9]/g, "");
}
