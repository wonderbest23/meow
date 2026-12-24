/*
 * 새 소개 화면(참고 앱 소개 사이트 실측판, components/intro-site/) — 스위치 뒤. 기본은 꺼짐이라 지금 첫 화면(app/home-page.tsx 의 Home)이 그대로 보인다.
 *   INTRO_SITE_ENABLED      "1" 일 때만 켜진다. 켜도 운영자 계정(lib/landing/editor-preview.ts — 자율 채팅 · 실행형 에이전트와 같은 목록)에게만 보인다.
 *                           운영자는 로그인해 있어도 첫 화면이 /plan 으로 넘어가지 않고 새 소개 화면을 본다(살펴보려고 켜는 스위치라서).
 *   INTRO_SITE_OPEN_TO_ALL  "1" 이면 모든 손님에게(INTRO_SITE_ENABLED 도 "1" 이어야). 로그인한 손님은 지금처럼 /plan 으로 넘어간다. 기본 꺼짐 — 사장님 확인 뒤에 켠다.
 *   미리보기               합성 미리보기(lib/synthetic-preview.ts)에서 쿠키 syn_intro=1 을 단 화면만 — 화면 규칙 시험(scripts/ui-rules-intro-site.mjs)이 쓴다. 운영에서는 쿠키를 보지 않는다.
 *   WEB_APP_ONLY            "1" 이면(lib/landing/app-download.ts — 웹은 앱으로만) 웹 브라우저의 첫 화면은 누구에게나 이 화면(앱 내려받기). 로그인해 있어도 /plan 으로 넘기지 않는다.
 *   앱 안(OneulstartApp)    언제나 꺼짐 — 앱이 앱 내려받기 화면을 보면 안 된다.
 * 첫 화면은 손님에게 열려 있어서, 스위치가 꺼져 있으면 로그인을 묻지도 않는다(운영자 판별은 켜졌을 때만).
 * 규칙 시험: scripts/intro-site-measured.test.ts
 */
import { webAppOnlyEnabled, type Device } from "./app-download";

type Env = Record<string, string | undefined>;

export const INTRO_SITE_ENV = "INTRO_SITE_ENABLED";
export const INTRO_SITE_OPEN_ENV = "INTRO_SITE_OPEN_TO_ALL";
export const INTRO_SITE_PREVIEW_COOKIE = "syn_intro";

export const introSiteEnabled = (env: Env = process.env) => env[INTRO_SITE_ENV]?.trim() === "1";
export const introSiteOpenToAll = (env: Env = process.env) => introSiteEnabled(env) && env[INTRO_SITE_OPEN_ENV]?.trim() === "1";

/**
 * 뒤판 색 층(어두운 결과물 층 · 검정 요금 층)의 진하기 — 그 구간 윗변이 화면 높이의 70% 에 오면 드러나기 시작해 25% 에서 다 덮는다.
 * 참고 사이트를 812 · 900 높이에서 스크롤하며 잰 값이 모두 이 식에 맞았다(fadeFrom .7 · fadeSpan .45 — lib/landing/intro-site-measured.json backdrop).
 */
export function introLayerOpacity(sectionTop: number, viewportHeight: number, from = 0.7, span = 0.45): number {
  if (!(viewportHeight > 0)) return 0;
  return Math.min(1, Math.max(0, (from * viewportHeight - sectionTop) / (span * viewportHeight)));
}

/** 머리줄 바탕 — 맨 위(우주 첫 화면) 투명 · 흰 구간 흰 .78 · 어두운 구간 검정 .62(실측). 메뉴가 열리면 흰 판 */
export type IntroTone = "clear" | "light" | "dark" | "menu";

/** 이 요청에 새 소개 화면을 보일지 — keepSignedIn: 로그인해 있어도 /plan 으로 넘기지 않는다(운영자 · 미리보기) */
/** webOpen: 웹 화면이 열려 있나(WEB_APP_ONLY 가 꺼져 있음) — 시작 단추가 웹으로 갈 수 있는지(lib/landing/app-download.ts startDoor) */
export type IntroSiteChoice = { on: boolean; keepSignedIn: boolean; device?: Device; play?: string | null; webOpen?: boolean };
export function introSiteChoice({ env = process.env, operator, preview, inApp = false }: { env?: Env; operator: boolean; preview: boolean; inApp?: boolean }): IntroSiteChoice {
  if (inApp) return { on: false, keepSignedIn: false };
  if (preview || webAppOnlyEnabled(env)) return { on: true, keepSignedIn: true };
  if (!introSiteEnabled(env)) return { on: false, keepSignedIn: false };
  if (operator) return { on: true, keepSignedIn: true };
  return { on: introSiteOpenToAll(env), keepSignedIn: false };
}
