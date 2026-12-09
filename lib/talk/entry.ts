import type { TalkGate } from "./gate";

/*
 * 대화 입구 — 앱 안에서 자율 채팅(/plan/talk)으로 들어가는 길(2026-12-04 사장님: "대화 기능도 API는 다 추가해 놓고 왜 없냐").
 * 순수 모듈(서버 · 화면 · 시험이 같이 쓴다). 아무것도 가져오지 않는다(문의 모양만 type 으로).
 *   상태 길   GET /api/talk/status → { open, home } 두 값뿐(이메일 · 운영자 목록 · 까닭은 싣지 않는다)
 *             open = 이 계정이 대화를 쓸 수 있다(자율 채팅의 문 lib/talk/gate.ts 를 통과) → 메뉴 첫 줄 '대화'가 보인다
 *             home = 앱을 열면 대화가 첫 화면 — 대화를 쓸 수 있는 계정 모두(2026-12-06 범용 대화 앱: 손님에게 열면(TALK_OPEN_TO_ALL) 손님의 첫 화면도 대화)
 *   로그인 전 앱 안(OneulstartApp)에서 첫 화면(/ · /plan)을 열면 옛 사업 첫 화면(옛 Home · PlanList) 대신 새 대화의 로그인 안내(/plan/talk 의 TalkLogin)로 —
 *             appSignedOutHome 한 함수를 미들웨어(middleware.ts — 그리기 전에 307, 로그인 여부는 쿠키만 lib/talk/app-home.ts)와 화면(app/plan/PlanHome.tsx — 낡은 쿠키)이 같이 부른다.
 *             대화가 꺼져 있으면(TALK_ENABLED 없음 — 비상 끄기) 보내지 않는다(없는 화면으로 보내지 않게). 웹 브라우저는 / 만 그대로(새 소개 화면), /plan 은 앱과 같다.
 *   메뉴     왼쪽 메뉴 · 메뉴 서랍(app/plan/RailMenu.tsx)의 첫 줄, 접은 왼쪽 줄(BusinessAppChrome), 휴대폰 머리줄의 프로필 시트(ProfileMenu) 첫 줄.
 *             기존 줄과 같은 모양(같은 클래스)을 그대로 쓴다. open 이 아니면 아무것도 그리지 않는다(손님 화면은 전과 같다)
 *   첫 화면   /plan(주소 뒤에 아무것도 없을 때)은 대화를 쓸 수 있는 계정이면 열 때마다 /plan/talk 로 간다 — 옛 사업 첫 화면(아래 칸 둘짜리)은 대화가 켜져 있는 동안 나오지 않는다
 *             (2026-12-06 사장님: "배포했다며 하단바도 그대로인데?" — 예전에는 이 탭에서 한 번 보낸 뒤 /plan 이 옛 화면 그대로였다).
 *             /plan?view=all(내 사업) 같은 다른 주소는 보내지 않는다. 로그인 전에는 웹 브라우저도 /plan → 새 대화의 로그인 안내(appSignedOutHome).
 *             고리 없음: /plan/talk 가 /plan 으로 돌려보내는 것은 대화를 못 쓰는 계정뿐이고, 그 계정은 /plan 에서 보내지 않는다.
 * 규칙 시험: scripts/talk-entry.test.ts · scripts/app-first-screen.test.ts
 */
export const TALK_HOME = "/plan/talk";
export const TALK_STATUS_PATH = "/api/talk/status";
export const TALK_ENTRY_LABEL = "대화";
/** 아래 탭 줄 다섯째 칸(참고 앱의 '나') = 내 설정 화면(/plan/my) — 칸 이름 · 서랍 줄 · 화면 제목이 이 이름 하나를 쓴다 */
export const MY_LABEL = "내 설정";

export type TalkEntry = { open: boolean; home: boolean };
export const TALK_ENTRY_CLOSED: TalkEntry = { open: false, home: false };

/** 문의 결과 → 화면에 보낼 두 값. 대화를 쓸 수 있으면(운영자 · 손님에게 연 손님) 첫 화면도 대화 */
export function talkEntryOf(gate: TalkGate): TalkEntry {
  return gate.ok ? { open: true, home: true } : TALK_ENTRY_CLOSED;
}

/** 앱 안의 첫 화면 주소 — 로그인 전에 이 둘이 옛 사업 첫 화면(app/home-page.tsx Home · app/plan/PlanList.tsx)을 그렸다 */
export const APP_FIRST_PATHS = ["/", "/plan"] as const;
/** 웹 브라우저에서 옛 사업 첫 화면을 그리던 주소 — / 는 소개 화면이라 그대로 둔다 */
export const WEB_FIRST_PATHS = ["/plan"] as const;

/**
 * 앱 안 · 로그인 전 첫 화면 — 보낼 주소(새 대화의 로그인 안내), 아니면 null(그 화면 그대로).
 * 로그인한 계정 · 대화가 꺼져 있음 · 다른 주소 · 웹 브라우저의 / 는 보내지 않는다. 주소 뒤 ?… 는 보지 않는다(/plan?view=all 도 같은 옛 화면이다).
 */
export function appSignedOutHome(input: { inApp: boolean; signedIn: boolean; talkOn: boolean; pathname: string }): string | null {
  if (input.signedIn || !input.talkOn) return null;
  const path = input.pathname.length > 1 ? input.pathname.replace(/\/+$/, "") || "/" : input.pathname;
  // 웹 브라우저의 / 는 소개 화면 그대로 — 웹에서 보내는 것은 옛 사업 첫 화면(/plan)뿐이다(2026-12-06 사장님: "배포했다며 하단바도 그대로인데?")
  const paths: readonly string[] = input.inApp ? APP_FIRST_PATHS : WEB_FIRST_PATHS;
  return paths.includes(path) ? TALK_HOME : null;
}

/**
 * 로그인 쿠키가 있는 사람의 첫 화면 — 대화가 로그인한 누구에게나 열려 있으면(gate.ts talkOpenToEveryone) 미들웨어가 그리기 전에 한 번에 /plan/talk 로.
 * 예전에는 / → 307 /plan → 빈 /plan 화면(PlanHome) → 화면이 로그인 확인 · /api/talk/status 를 차례로 묻고 → /plan/talk 로 다시 옮겼다.
 * 배포 직후처럼 서버가 식어 있으면 걸음마다 몇 초씩 들어, 앱이 로고 뒤 약 20초 동안 빈 회색 화면을 보였다(2026-12-06 22:44 운영).
 * 쿠키가 낡았으면 /plan/talk 가 로그인 안내를 그린다(고리 없음). 주소 뒤 ?… 가 있으면(?view=all · ?copyEdit=1) 그대로 둔다 — talkHomeRedirect 와 같다.
 * 웹 브라우저의 / 는 부르는 쪽(미들웨어)이 로그인한 사람을 원래 /plan 으로 보내던 때만 부른다.
 */
export function signedInFirstScreen(input: { signedIn: boolean; openToEveryone: boolean; pathname: string; search: string }): string | null {
  if (!input.signedIn || !input.openToEveryone) return null;
  if (input.search.replace(/^\?/, "") !== "") return null;
  const path = input.pathname.length > 1 ? input.pathname.replace(/\/+$/, "") || "/" : input.pathname;
  return (APP_FIRST_PATHS as readonly string[]).includes(path) ? TALK_HOME : null;
}

/** 상태 길의 답을 읽는다 — 정확히 true 인 값만 true, 그 밖의 칸은 버린다. home 은 open 일 때만 */
export function readTalkEntry(raw: unknown): TalkEntry {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const open = input.open === true;
  return { open, home: open && input.home === true };
}

/** 지금 화면에서 대화로 보낼까 — 보낼 주소, 아니면 null. entry 를 아직 모르면(null) 보내지 않는다 */
export function talkHomeRedirect(input: { entry: TalkEntry | null; pathname: string; search: string }): string | null {
  if (!input.entry?.home) return null;
  const path = input.pathname.length > 1 ? input.pathname.replace(/\/+$/, "") : input.pathname;
  if (path !== "/plan") return null;
  if (input.search.replace(/^\?/, "") !== "") return null;
  return TALK_HOME;
}

/** 메뉴의 '대화' 줄이 지금 화면인가 */
/**
 * 대화 틀(TalkFrame — 아래 탭 줄 · ☰ 서랍)로 그리는 화면 = 아래 탭 줄의 다섯 칸(실측 순서). 이 표 하나를 탭 줄(TalkNav) · 기존 머리줄 끄기(PlanShell) · 휴대폰 상담 단추 끄기가 같이 본다.
 * 새 칸을 더하면 여기에 한 줄 — 화면마다 주소를 따로 늘어놓다 사람 · 보관함에 기존 머리줄 · 상담 단추가 겹쳤다(2026-12-04). 규칙 시험: scripts/five-tabs-measured.test.ts
 */
export const TALK_FRAME_PATHS = [TALK_HOME, "/plan/explore", "/plan/people", "/plan/files", "/plan/my"] as const;
/**
 * 탭 줄 칸은 아니지만 대화 틀로 그리는 화면 — 미니앱 화면(참고 앱 실측 12-8: 아래 탭 줄 없음 · 같은 ☰ 머리줄). 기존 머리줄 · 상담 단추를 씌우지 않는다.
 * 펀딩 화면(/plan/funding/**)은 내 설정 하위 화면과 같은 틀(SubScreen — ← · 제목)을 스스로 그린다 — 옛 사이트 머리줄이 겹치지 않게 여기 둔다.
 */
export const TALK_FRAME_EXTRA_PATHS = ["/plan/miniapp", "/plan/funding"] as const;
export const onTalkFrame = (pathname: string) => [...TALK_FRAME_PATHS, ...TALK_FRAME_EXTRA_PATHS].some((path) => pathname === path || pathname.startsWith(`${path}/`));
export const onTalkScreen = (pathname: string) => pathname === TALK_HOME || pathname.startsWith(`${TALK_HOME}/`) || pathname.startsWith(`${TALK_HOME}?`);
