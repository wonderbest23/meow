import type { ConnectionRow } from "../agent/connections-service";
import { IDENTITY_LABEL } from "../agent/identity";

/*
 * 나 탭 '연결된 앱' — 지금 우리에게 있는 연결을 한 목록으로(저장소 밖 설계 13 의 2-3 · 7장 PR-A1). 화면(app/plan/my/apps/*)은 이 파일의 표 · 함수만 그린다.
 *   묶음(설계 2-3 순서)  앱에 허락받은 연결(MCP · 공식 — PR-A2) → 서버 브라우저 로그인(#549 · 로그인 상태만 금고에) → 금고에 맡긴 정보(본인확인 정보 — 13-2)
 *                        판매자 API 키 묶음은 받는 길이 아직 없어 만들지 않는다(빈 묶음을 지어내지 않는다)
 *   목록                 연결한 것만, 이름 · 한 줄 · 날짜만 — 주소 · 판별 규칙 · 암호문 · 가명 · 열쇠는 화면에 가지 않는다
 *   [연결 추가]          우리 서비스 표(lib/agent/connections.ts + PR-A2 의 MCP 목록)만 보인다. [연결하기]는 표에 있고 지금 시작할 수 있는 것에만
 *   목록에 없으면        '○○ 연결하고 싶어'를 대화 입력창 초안으로 — 보내지 않는다. 주소에는 글을 싣지 않고 이 기기 세션 저장소로만 건넨다(lib/talk/explore-start.ts)
 * AI 는 연결 · 권한을 바꾸지 못한다 — 연결 추가 · 끊기는 이 화면에서만(설계 2-3 '03 R6'). 규칙 시험: scripts/connect-apps.test.ts · scripts/ui-rules.mjs 규칙 ⑬
 */
export const APPS_HREF = "/plan/my/apps";
export const APPS_ADD_HREF = "/plan/my/apps/add";
export const APPS_TITLE = "연결된 앱";
export const APPS_ADD_TITLE = "연결 추가";
export const appHref = (key: string) => `${APPS_HREF}/${encodeURIComponent(key)}`;

export type AppGroupId = "allowed" | "browser" | "vault";
export const APP_GROUPS: ReadonlyArray<{ id: AppGroupId; label: string }> = [
  { id: "allowed", label: "앱에 허락받은 연결" },
  { id: "browser", label: "서버 브라우저 로그인" },
  { id: "vault", label: "금고에 맡긴 정보" },
];

/** 연결된 앱 한 줄 — 화면에 가는 칸은 이것뿐 */
export type MyApp = { key: string; group: AppGroupId; name: string; line: string; connectedAt: string | null; lastUsedAt: string | null };
/** 앱에 허락받은 연결(PR-A2 가 채운다) — 열쇠 · 주소 없이 이름 · 한 줄 · 날짜 */
export type AllowedApp = Omit<MyApp, "group">;

export const IDENTITY_KEY = "identity";
export const IDENTITY_LINE = "이름 · 생년월일 · 휴대폰 번호 — 간편인증 요청에만 써요";

export function myApps(input: { browser: ReadonlyArray<ConnectionRow> | null; identitySaved: boolean; allowed: ReadonlyArray<AllowedApp> }): MyApp[] {
  const allowed = input.allowed.map((app): MyApp => ({ key: app.key, group: "allowed", name: app.name, line: app.line, connectedAt: app.connectedAt, lastUsedAt: app.lastUsedAt }));
  const browser = (input.browser ?? []).filter((row) => row.connected).map((row): MyApp => ({ key: row.id, group: "browser", name: row.name, line: row.summary, connectedAt: row.connectedAt, lastUsedAt: row.lastUsedAt }));
  const vault: MyApp[] = input.identitySaved ? [{ key: IDENTITY_KEY, group: "vault", name: IDENTITY_LABEL, line: IDENTITY_LINE, connectedAt: null, lastUsedAt: null }] : [];
  return [...allowed, ...browser, ...vault];
}

/**
 * [연결 추가] 목록의 상태 — connected 이미 연결 · ready 지금 [연결하기] · soon 준비 중 · each-time 쓸 때마다 인증(로그인 상태를 저장하지 않는 정부 사이트) · blocked 연결 불가
 * ready 는 서비스가 열려 있고(ready) 로그인 상태를 받으며, 지금 이 계정이 시작할 수 있을 때(canConnect — 기능 켜짐 · 운영자 계정)만
 */
export type AddState = "connected" | "ready" | "soon" | "each-time" | "blocked";
export type AddableApp = { key: string; group: AppGroupId; name: string; summary: string; state: AddState; reason: string | null };
/** MCP 목록 한 줄(PR-A2) — 화면에 가는 모양 */
export type AllowedCatalogApp = { key: string; name: string; summary: string; state: AddState; reason: string | null };

export function addableApps(input: { browser: ReadonlyArray<ConnectionRow>; canConnect: boolean; allowed: ReadonlyArray<AllowedCatalogApp> }): AddableApp[] {
  const browser = input.browser.map((row): AddableApp => {
    const state: AddState = row.connected ? "connected"
      : row.status === "blocked" ? "blocked"
      : row.status === "ready" && !row.saves ? "each-time"
      : row.status === "ready" && input.canConnect ? "ready"
      : "soon";
    const reason = state === "soon" ? row.reason ?? "지금은 연결을 시작할 수 없어요. 준비되면 여기서 바로 연결해요." : state === "blocked" || state === "each-time" ? row.reason : null;
    return { key: row.id, group: "browser", name: row.name, summary: row.summary, state, reason };
  });
  const allowed = input.allowed.map((app): AddableApp => ({ ...app, group: "allowed" }));
  return [...allowed, ...browser];
}

export const findAddable = (list: ReadonlyArray<AddableApp>, key: string): AddableApp | undefined => list.find((app) => app.key === key);

const fold = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/g, "");
/** 검색 — 이름 · 설명에서 찾는다(띄어쓰기 · 대소문자 무시). 빈 검색어는 전체 */
export function searchApps(list: ReadonlyArray<AddableApp>, query: string): AddableApp[] {
  const q = fold(query);
  if (!q) return [...list];
  return list.filter((app) => fold(app.name).includes(q) || fold(app.summary).includes(q));
}

/** 목록에 없을 때 대화로 넘기는 초안 — 이 기기 세션 저장소의 이름 · 주소 표시 · 글 상한 */
export const CONNECT_DRAFT_KEY = "oneulstart.talk.connectDraft";
export const TALK_CONNECT_PARAM = "connect";
export const CONNECT_DRAFT_MAX = 30;
export const CONNECT_DRAFT_TAIL = " 연결하고 싶어";

/** 검색어 → '○○ 연결하고 싶어'. 줄바꿈 · 탭은 한 칸, 꺾쇠 · 제어 문자는 지우고 30자까지. 빈 글이면 null */
export function connectDraft(query: unknown): string | null {
  if (typeof query !== "string") return null;
  const clean = query.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F<>]/g, "").replace(/\s+/g, " ").trim().slice(0, CONNECT_DRAFT_MAX).trim();
  return clean ? `${clean}${CONNECT_DRAFT_TAIL}` : null;
}
/** 세션 저장소에서 꺼낸 값이 우리 모양인가 — 아니면 버린다(남이 넣은 글을 초안으로 쓰지 않는다) */
export const isConnectDraft = (value: unknown): value is string =>
  typeof value === "string" && value.endsWith(CONNECT_DRAFT_TAIL) && connectDraft(value.slice(0, -CONNECT_DRAFT_TAIL.length)) === value;

/** 앱 원 안의 글자 — 이름 첫 글자(로고 그림을 가져오지 않는다 · 사람 탭 얼굴 원과 같은 방식) */
export function appInitial(name: string): string {
  const first = [...name.trim()][0];
  return first ? first.toLocaleUpperCase("ko-KR") : "?";
}

/** 날짜 한 줄 — 'n월 n일'. 못 읽으면 빈 글 */
export function appDay(iso: string | null): string {
  if (!iso) return "";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : `${at.getMonth() + 1}월 ${at.getDate()}일`;
}
