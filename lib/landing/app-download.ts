/*
 * 앱 내려받기 — 첫 화면(components/intro-site)의 '앱 다운로드' 단추와 '웹은 앱으로만' 스위치(WEB_APP_ONLY)가 같이 쓴다.
 * 참고 앱 소개 사이트 실측(2026-12-05, 읽기만):
 *   휴대폰  머리줄 '앱 다운로드' · 바닥 '앱 다운로드'는 그 기기 가게로 가는 링크(아이폰 → App Store, 안드로이드 → Play) · 새 창.
 *           가운데 가게 단추 둘(App Store → Play 순서)은 어느 기기에서나 같은 순서 · 링크 · 새 창.
 *   PC      같은 단추들이 링크가 아니라 단추 — 누르면 QR 카드(358 · r35 · QR 223 · 안내 한 줄 · 가게 열기 링크 둘)가 단추 곁에 뜬다.
 * QR 은 한 장: https://oneulstart.com/download — 그 주소(app/download/route.ts)가 기기를 보고 가게로 보낸다.
 * Play: 2026-12-29 한국에 공개됐다. 주소는 NEXT_PUBLIC_PLAY_STORE_URL(.env.production) 한 곳 — 값이 없거나 play.google.com 주소가 아니면 Play 단추 · 링크를 보이지 않는다.
 * 규칙 시험: scripts/web-app-only.test.ts
 */
import { TALK_HOME } from "../talk/entry";

type Env = Record<string, string | undefined>;

export const APP_STORE_URL = "https://apps.apple.com/kr/app/id6822605650";
export const PLAY_STORE_ENV = "NEXT_PUBLIC_PLAY_STORE_URL";
export const DOWNLOAD_PATH = "/download";
export const DOWNLOAD_QR = { src: "/home/app-download-qr.png", url: "https://oneulstart.com/download", size: 223 };
/** 우리 앱(Capacitor)이 사용자 에이전트 끝에 붙이는 표시 — mobile/capacitor.config.json appendUserAgent */
export const APP_UA_MARK = "OneulstartApp";

export type Device = "ios" | "android" | "desktop";

/** Play 주소 — https://play.google.com/ 로 시작할 때만(아무 값이나 링크로 내보내지 않는다) */
export function playStoreUrl(env: Env = process.env): string | null {
  const value = env[PLAY_STORE_ENV]?.trim() ?? "";
  return /^https:\/\/play\.google\.com\/store\/apps\/details\?id=[\w.]+/.test(value) ? value : null;
}

export function deviceOf(userAgent: string | null | undefined): Device {
  const ua = userAgent ?? "";
  if (/iPhone|iPad|iPod/.test(ua)) return "ios";
  if (/Android/.test(ua)) return "android";
  return "desktop";
}

export const isAppRequest = (userAgent: string | null | undefined) => (userAgent ?? "").includes(APP_UA_MARK);

/** 그 기기의 가게 — 안드로이드는 Play 가 있으면 Play, 아직 없으면 App Store(참고 앱 실측: 기기 가게 하나로 간다) */
export function storeFor(device: Device, play: string | null): string {
  return device === "android" && play ? play : APP_STORE_URL;
}

/**
 * 시작 단추가 가는 곳 — 누른 기기에서 실제로 시작되는 곳 하나(2026-12-25: PC 첫 화면에는 앱 받기 QR 뿐이라 웹에서 시작할 길이 없었고, 안드로이드 손님은 App Store 로 갔다).
 *   앱을 설치할 수 있는 기기(아이폰 · Play 에 앱이 있는 안드로이드)는 그 기기 가게, 앱이 없는 기기(PC · Play 등록 전 안드로이드)는 웹 대화.
 *   웹을 닫으면(WEB_APP_ONLY) 어느 기기든 가게로. 첫 화면의 모든 시작 단추가 이 함수 하나를 쓴다.
 */
export type StartDoor = { kind: "web" | "store"; href: string; label: string };
export function startDoor(device: Device, play: string | null, webOpen: boolean): StartDoor {
  const appHere = device === "ios" || (device === "android" && play !== null);
  if (appHere || !webOpen) return { kind: "store", href: storeFor(device, play), label: "앱 다운로드" };
  return { kind: "web", href: TALK_HOME, label: "시작하기" };
}

/* ── 웹은 앱으로만(WEB_APP_ONLY) ───────────────────────── */

export const WEB_APP_ONLY_ENV = "WEB_APP_ONLY";
export const webAppOnlyEnabled = (env: Env = process.env) => env[WEB_APP_ONLY_ENV]?.trim() === "1";

/**
 * 막는 길 — 웹 브라우저로 들어오면 첫 화면(앱 내려받기)으로 보낸다. 앱 안(OneulstartApp) · 관리자 로그인 · 예시(planId=sample_…)는 막지 않는다.
 * 새 화면(app/**\/page.tsx)을 만들면 이 표나 WEB_APP_ONLY_OPEN 중 한쪽에 넣어야 시험이 통과한다(scripts/web-app-only.test.ts).
 */
export const WEB_APP_ONLY_BLOCKED: ReadonlyArray<{ path: string; why: string }> = [
  { path: "/plan", why: "내 사업 첫 화면 · 로그인 안내" },
  { path: "/plan/studio", why: "작업실(대화 · 계획서 · 홈페이지)" },
  { path: "/plan/chat", why: "대화" },
  { path: "/plan/talk", why: "자율 채팅" },
  { path: "/plan/agent", why: "실행형 에이전트(하위 주소 포함)" },
  { path: "/plan/workspace", why: "사업 관리" },
  { path: "/plan/homepage", why: "홈페이지 만들기" },
  { path: "/plan/explore", why: "찾아보기" },
  { path: "/plan/people", why: "사람" },
  { path: "/plan/inquiries", why: "손님 문의함" },
  { path: "/plan/my", why: "내 설정 · 알림 · 자율 범위(개인정보 안내는 열어 둠)" },
  { path: "/plan/settings/devices", why: "예전 주소(내 설정으로 보낸다)" },
  { path: "/plan/settings/preferences", why: "앱 사용 설정" },
  { path: "/plan/overview", why: "예전 주소" },
  { path: "/plan/analyze", why: "예전 주소" },
  { path: "/plan/proposal", why: "제안서(닫혀 있음)" },
  { path: "/plan/[chapterId]/[sectionId]", why: "예전 주소" },
  { path: "/account", why: "로그인 화면(메일 · 카카오에서 돌아오는 주소는 열어 둠)" },
];

/** 열어 두는 길 — 막히면 앱 · 결제 · 법정 안내가 깨진다. 막는 표보다 먼저 본다(더 긴 주소가 이긴다) */
export const WEB_APP_ONLY_OPEN: ReadonlyArray<{ path: string; why: string }> = [
  { path: "/", why: "첫 화면 = 앱 다운로드" },
  { path: DOWNLOAD_PATH, why: "QR · 기기별 가게로 보내기" },
  { path: "/api", why: "API(앱도 같은 주소를 부른다)" },
  { path: "/admin", why: "관리자" },
  { path: "/dev", why: "개발용(운영에선 닫힘)" },
  { path: "/launch", why: "손님 공개 홈페이지" },
  { path: "/customer-site", why: "손님 홈페이지 보기" },
  { path: "/open", why: "열린 자료 — 다른 사람 · 다른 AI 가 읽는 공개 자료(lib/open)" },
  { path: "/sign", why: "서명 링크 — 서명할 분이 앱 없이 휴대폰 브라우저에서 열어 서명한다(lib/sign-link)" },
  { path: "/payment", why: "결제(계좌이체 안내)" },
  { path: "/plan/pay", why: "결제 · 결제 결과" },
  { path: "/plan/me", why: "내 계정 · 환불 요청 · 계정 삭제" },
  { path: "/plan/settings", why: "예전 주소(내 설정 · 못 열면 내 계정으로 보낸다)" },
  { path: "/plan/settings/security", why: "보안 · 탈퇴" },
  { path: "/plan/my/privacy", why: "개인정보 안내" },
  { path: "/plan/info", why: "약관 · 정책" },
  { path: "/plan/document", why: "이미 산 계획서 보기" },
  { path: "/plan/files", why: "이미 산 파일 다운로드" },
  { path: "/account/support", why: "고객센터" },
  { path: "/terms", why: "이용약관" },
  { path: "/privacy", why: "개인정보처리방침" },
  { path: "/account-deletion", why: "계정 삭제 안내(스토어가 가리키는 공개 주소)" },
  { path: "/refund", why: "취소 · 환불 기준" },
  { path: "/ai-notice", why: "인공지능 이용 안내" },
  { path: "/business-info", why: "사업자 정보 · 도움말" },
];

const toPattern = (path: string) => path.replace(/\[[^\]]+\]/g, "[^/]+");
const covers = (path: string, pathname: string) => {
  if (path === "/") return pathname === "/";
  return new RegExp(`^${toPattern(path)}(/.*)?$`).test(pathname);
};
const longest = (table: ReadonlyArray<{ path: string }>, pathname: string) =>
  // 글자 그대로인 부분이 긴 쪽이 이긴다 — /plan/[chapterId]/[sectionId] 는 '/plan//'(7)로 센다
  table.filter(row => covers(row.path, pathname)).reduce((best, row) => Math.max(best, row.path.replace(/\[[^\]]+\]/g, "").length), -1);

/**
 * 이 요청을 첫 화면(앱 내려받기)으로 돌릴지. 스위치가 꺼져 있으면 언제나 false.
 * 앱 안 · 관리자 로그인 · 예시 보기는 언제나 false. 정적 파일(점이 있는 마지막 조각)도 false.
 */
export function webAppOnlyBlocks(input: { pathname: string; search?: string; userAgent?: string | null; admin?: boolean; env?: Env }): boolean {
  const { pathname, search = "", userAgent, admin = false, env = process.env } = input;
  if (!webAppOnlyEnabled(env) || isAppRequest(userAgent) || admin) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (/\.[a-z0-9]+$/i.test(path)) return false;
  const params = new URLSearchParams(search);
  if (params.get("planId")?.startsWith("sample_")) return false;
  // 메일 · 카카오에서 돌아오는 로그인 주소(계정 확인 · 비밀번호 재설정)는 값이 붙어 온다 — 막으면 앱에서 시작한 가입이 끝나지 않는다
  if (path === "/account" && [...params.keys()].length > 0) return false;
  const blocked = longest(WEB_APP_ONLY_BLOCKED, path);
  return blocked >= 0 && blocked > longest(WEB_APP_ONLY_OPEN, path);
}
