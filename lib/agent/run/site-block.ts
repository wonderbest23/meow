/*
 * 사이트가 서버 브라우저를 막았는가 — 화면(주소 · 제목 · 글 · 첫 문서의 HTTP 번호)만 보고 판단한다. 브라우저 · 네트워크를 쓰지 않는다.
 * 막힘을 뚫지 않는다: 위장 · 주소(IP) 바꾸기 · 캡차 풀이는 없다. 알아챈 뒤에는 다음 길(lib/agent/site-routes.ts 의 표)로 넘어간다.
 *   blocked  사이트가 접속을 거절했다(403 · 429 · '접속이 차단' 안내 · 봇 차단 주소). 서버 브라우저 길은 여기서 끝 — 손님이 이 화면을 넘겨받아도 같은 브라우저라 소용없다
 *   install  보안 프로그램을 설치하라는 화면 — 서버 브라우저에는 설치할 수 없다(길 끝)
 *   check    '사람인지 확인' 화면(보안문자 · 잠시 기다려 달라는 확인) — 손님이 그 화면을 넘겨받아 직접 한다. 같은 화면이 두 번 나오면 blocked 로 본다(엔진)
 * 엔진(runner.ts siteWall)의 처리: 같은 사이트의 다른 페이지가 이미 열렸으면 그 페이지만 막힌 것으로 보고, 마지막으로 열린 페이지로 돌려놓아 열리는 다른 페이지로 대신 본다
 * (한 실행에 한 번 · 결과 끝에 제한을 한 줄로 — 참고 앱 실측: 쿠팡 검색 결과 403 → 베스트셀러 목록). 아니면 길 끝.
 * 2026-12-04 작업 서버(화면 있는 크롬)에서 잰 모양: 정부24 = HTTP 200 + 주소 /mbuster/ + "서비스 접속이 차단되었습니다 … 현재 접속하신 단말에서는 접속이 불가능합니다".
 * 막힌 화면이 200 으로 오는 사이트가 있어 번호만으로 보지 않는다. 규칙 시험: scripts/blocked-site-fallback.test.ts
 */
import { failLine } from "./fail-kinds";

export type SiteBlockKind = "blocked" | "install" | "check";
export type SiteBlock = { kind: SiteBlockKind; /** 무엇을 보고 알았는지(기록 · 시험용, 손님에게 보이지 않는다) */ signal: string };
export type BlockScreen = { url: string; title: string; text: string; /** 첫 문서의 HTTP 번호 — 바로 앞 걸음이 주소 열기였을 때만(없으면 null) */ status?: number | null };

/** 접속 거절 안내 — 제목이나 화면 앞부분에 있을 때만(본문 깊은 곳의 같은 낱말은 보지 않는다) */
export const BLOCK_WORDS = /access denied|403 forbidden|접속이 (불가능|차단)|서비스 접속이 차단|접근이 (차단|거부)|비정상적인 (접근|접속)|자동화된 (접근|요청)(이|을|으로)? ?(감지|차단)|unusual traffic|request unsuccessful|pardon our interruption|you have been blocked|bot (detected|traffic)/i;
/** 봇 차단 장치의 주소 모양 */
export const BLOCK_PATHS = /\/mbuster\/|\/_incapsula_resource|\/cdn-cgi\/(challenge|l\/chk)|\/akam\/\d|perimeterx|\/px\/captcha/i;
/** 사람 확인 화면(문 앞을 막는 확인) — 손님이 직접 하면 지나가는 것. 신청서 안의 보안문자 칸('보안문자를 입력하세요')은 여기가 아니라 안전 검사(guard)가 손님에게 넘긴다 */
export const CHECK_WORDS = /로봇이 아닙니다|사람인지 확인|verify (you are|that you are) (a )?human|are you a robot|i'?m not a robot|just a moment|checking (your browser|if the site connection is secure)|attention required/i;
/** 보안 프로그램 설치 요구 — 설치하라는 문장일 때만(바닥글의 '통합설치 프로그램' 같은 메뉴 이름은 아니다) */
export const INSTALL_WORDS = /(보안\s*프로그램|프로그램|플러그인)(을|를|이|가)?\s*(설치(해\s*주|하셔야|하여야|가\s*필요|되어\s*있지\s*않|후\s*이용|하신\s*후)|먼저\s*설치)/;
/** 막힘으로 보는 HTTP 번호(첫 문서) */
export const BLOCK_STATUS: readonly number[] = [403, 429, 451];

const head = (text: string, max = 600) => text.replace(/\s+/g, " ").trim().slice(0, max);

export function detectSiteBlock(screen: BlockScreen): SiteBlock | null {
  const text = head(screen.text), title = head(screen.title, 200);
  if (screen.url === "about:blank" || !/^https?:\/\//i.test(screen.url)) return null;
  if (typeof screen.status === "number" && BLOCK_STATUS.includes(screen.status)) return { kind: "blocked", signal: `HTTP ${screen.status}` };
  if (BLOCK_PATHS.test(screen.url)) return { kind: "blocked", signal: "차단 주소" };
  if (BLOCK_WORDS.test(title) || BLOCK_WORDS.test(text)) return { kind: "blocked", signal: "차단 안내 문구" };
  if (INSTALL_WORDS.test(text)) return { kind: "install", signal: "보안 프로그램 설치 요구" };
  // 사람 확인 화면 — 글이 짧은 '확인만 있는 화면'일 때만(신청서 안의 보안문자 칸은 안전 검사(guard)가 손님에게 넘긴다)
  if ((CHECK_WORDS.test(title) || CHECK_WORDS.test(text)) && text.length <= 400) return { kind: "check", signal: "사람 확인 화면" };
  if (typeof screen.status === "number" && screen.status === 503 && text.length <= 400) return { kind: "check", signal: "HTTP 503(잠시 확인)" };
  return null;
}

/** 손님에게 보이는 한 줄 — 사이트 이름만 넣는다(번호 · 장치 이름 · 내부 말 없음) */
export function blockedLine(siteName: string, kind: Exclude<SiteBlockKind, "check">): string {
  // 문장은 실패 종류 표(fail-kinds.ts) 한 곳에 있다
  return failLine(kind === "install" ? "site_install" : "site_blocked", withSubject(siteName));
}

/** 이름 뒤에 '이/가' — 받침에 맞춘다(한글이 아니면 '가') */
export function withSubject(name: string): string {
  const word = name.trim();
  const code = word.charCodeAt(word.length - 1);
  const final = code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : false;
  return `${word}${final ? "이" : "가"}`;
}
