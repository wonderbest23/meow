import type { ConnectionRow } from "../agent/connections-service";
import { CONNECTION_CATEGORIES, withObject, type ConnectionCategory } from "../agent/connections";
import type { LoginMethod } from "../agent/login-method";
import MEASURED from "./apps-measured.json";

/*
 * 나 탭 › 앱 · 서비스 연결 — 참고 앱 연결 화면의 한 화면 구조(저장소 밖 명세 10 의 12-12 · 12-12-a, 03 의 '[연결 추가] → 검색'):
 *   머리줄 ← · 제목 · +   →  보안 안내 상자  →  분류 알약 줄(전체 + 분류)  →  '연결됨' 한 줄(겹친 원 + ›)  →  분류별 묶음(머리 + '전체 보기 ›', 줄 3개)  →  떠 있는 검색
 *   줄            앱 칸(이름 첫 글자 — 로고 그림을 가져오지 않는다) + 이름 + 할 수 있는 일 한 줄 + 오른쪽 +(연결 전) / ›(연결됨). 누르면 연결 상세
 *   + (머리줄)    검색 칸으로(03 사실: [연결 추가] → 검색)
 *   목록에 없으면 '○○ 연결 추가' 줄 → 대화 입력창에 '○○ 연결하고 싶어' 초안(03 사실). 보내지 않는다. 주소에는 글을 싣지 않고 이 기기 세션 저장소로만 건넨다(lib/talk/explore-start.ts)
 * 줄은 우리 서비스 표(lib/agent/connections.ts — 손님이 서버 브라우저에 한 번 로그인해 두는 연결)뿐이다. 우리에게 없는 서비스 줄을 지어내지 않는다.
 * 값(크기 · 색 · 간격)은 lib/connect/apps-measured.json 한 곳 — 화면은 appsLookVars() 의 CSS 변수만 쓴다. AI 는 연결 · 권한을 바꾸지 못한다(연결 · 끊기는 이 화면에서만).
 * 규칙 시험: scripts/connect-apps.test.ts · scripts/ui-rules-connected-apps.mjs(화면 규칙 ⑯)
 */
import { APPS_HREF } from "../agent/apps-href";
export { APPS_HREF };
export const APPS_TITLE = "앱 · 서비스 연결";
export const APPS_SEARCH_PARAM = "search";
export const appHref = (key: string) => `${APPS_HREF}/${encodeURIComponent(key)}`;

/** 화면에 가는 한 줄 — 주소 · 판별 규칙 · 암호문 · 열쇠는 싣지 않는다 */
export type AppState = "connected" | "ready" | "soon" | "each-time" | "blocked";
/** 로그인을 저장하지 않는 곳을 부르는 말 — 연결 상세 · 연결 권한 목록이 같이 쓴다 */
export const EACH_TIME_LABEL = "사용할 때마다 인증";
/** login: 로그인 방법(종류만 — 값은 싣지 않는다) */
export type AppItem = { key: string; category: ConnectionCategory; name: string; summary: string; state: AppState; reason: string | null; connectedAt: string | null; lastUsedAt: string | null; login: LoginMethod | null };

/** 서비스 표 + 금고 줄 → 화면 줄. connected 는 금고에 로그인 상태가 있는 것, ready 는 지금 이 계정이 [연결하기]를 시작할 수 있는 것(canConnect)만 */
export function appItems(input: { rows: ReadonlyArray<ConnectionRow>; canConnect: boolean }): AppItem[] {
  return input.rows.map((row): AppItem => {
    const state: AppState = row.connected ? "connected"
      : row.status === "blocked" ? "blocked"
      : row.status === "ready" && !row.saves ? "each-time"
      : row.status === "ready" && input.canConnect ? "ready"
      : "soon";
    // 준비 중은 상태 표시 하나로 끝낸다 — 만든 쪽 사정(확인하고 있어요 …)은 손님에게 싣지 않는다
    const reason = state === "blocked" || state === "each-time" ? row.reason : null;
    return { key: row.id, category: row.category, name: row.name, summary: row.summary, state, reason, connectedAt: row.connectedAt, lastUsedAt: row.lastUsedAt, login: row.login ?? null };
  });
}

/** 분류 알약 — '전체' + 줄이 있는 분류만(표 순서). 빈 분류를 만들지 않는다 */
export const ALL = "all" as const;
export type AppFilter = typeof ALL | ConnectionCategory;
export function appPills(items: ReadonlyArray<AppItem>): Array<{ id: AppFilter; label: string }> {
  return [{ id: ALL, label: "전체" }, ...CONNECTION_CATEGORIES.filter((cat) => items.some((item) => item.category === cat.id))];
}

/** 분류별 묶음 — 전체에서는 묶음마다 줄 rowsPerGroup 개(실측 3) + '전체 보기 ›', 분류를 고르면 그 분류 전부 */
export const ROWS_PER_GROUP: number = MEASURED.group.rowsPerGroup.v;
export function appGroups(items: ReadonlyArray<AppItem>, filter: AppFilter): Array<{ id: ConnectionCategory; label: string; rows: AppItem[]; more: boolean }> {
  return CONNECTION_CATEGORIES.filter((cat) => filter === ALL || cat.id === filter).map((cat) => {
    const all = items.filter((item) => item.category === cat.id);
    const rows = filter === ALL ? all.slice(0, ROWS_PER_GROUP) : all;
    return { id: cat.id, label: cat.label, rows, more: filter === ALL && all.length > rows.length };
  }).filter((group) => group.rows.length > 0);
}

export const connectedApps = (items: ReadonlyArray<AppItem>): AppItem[] => items.filter((item) => item.state === "connected");

const fold = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/g, "");
/** 검색 — 이름 · 설명에서 찾는다(띄어쓰기 · 대소문자 무시). 빈 검색어는 전체 */
export function searchApps(items: ReadonlyArray<AppItem>, query: string): AppItem[] {
  const q = fold(query);
  if (!q) return [...items];
  return items.filter((item) => fold(item.name).includes(q) || fold(item.summary).includes(q));
}

/**
 * 연결 상세의 '할 수 있는 일' 줄 — 대화 카드에서 열었으면(asked = 카드가 보인 서비스 이름, 예 '네이버 메일') 그 부탁과 어긋나지 않게.
 *   부탁한 이름이 서비스 이름과 같거나, 서비스 이름 뒤에 붙은 말(예 '메일')을 서비스 표 설명이 이미 말하면 → 표 설명 그대로
 *   아니면 → 표 설명(다른 일을 말한다)을 쓰지 않고 부탁한 이름으로 한 줄('네이버 메일을 로그인 없이 이어서 해요.')
 * 서비스마다 문구를 덧붙이지 않는다 — 표 설명과 카드 이름만 견준다. 규칙 시험: scripts/rule-card-screen-returns-to-talk.test.ts
 */
export function appDoLine(item: Pick<AppItem, "name" | "summary">, asked: string | null | undefined): string {
  const said = asked ? fold(asked).replace(/[\p{P}\p{S}]/gu, "") : "";
  const name = fold(item.name).replace(/[\p{P}\p{S}]/gu, "");
  if (!said || said === name) return item.summary;
  const rest = said.startsWith(name) ? said.slice(name.length) : said;
  if (rest && fold(item.summary).includes(rest)) return item.summary;
  return `${withObject(asked!.trim())} 로그인 없이 이어서 해요.`;
}

/**
 * 목록 · 상세의 설명 한 줄 — 지금 쓸 수 있는 것(연결됨 · 연결할 수 있음 · 쓸 때마다 인증)만 '이어서 해요'라고 말한다.
 * 준비 중 · 막힌 곳은 무엇을 할 때 쓰는지만 남긴다(2026-12-29 화면 점검: '준비 중' 바로 아래에 '로그인 없이 이어서 해요'). 서비스마다 글을 따로 두지 않는다.
 */
export function appLine(item: Pick<AppItem, "name" | "summary" | "state">, asked?: string | null): string {
  const line = appDoLine(item, asked);
  if (item.state !== "soon" && item.state !== "blocked") return line;
  const use = line.replace(/(?:[을를])? 로그인 없이 이어서 해요\.$/, "");
  return use === line ? line : use.endsWith("때") ? `${use} 써요.` : use;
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

/** 앱 칸 안의 글자 — 이름 첫 글자(로고 그림을 가져오지 않는다) */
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

/** 값 표 → CSS 변수(--apps-<묶음>-<이름>). 숫자는 px. 화면 맨 바깥 요소의 style 로 한 번 건다 */
type Measured = Record<string, Record<string, { v: number | string; from: string }> | string>;
export function appsLookVars(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [group, values] of Object.entries(MEASURED as unknown as Measured)) {
    if (typeof values === "string") continue;
    for (const [name, { v }] of Object.entries(values)) out[`--apps-${group}-${name}`] = typeof v === "number" && !/Weight$|^rowsPerGroup$/.test(name) ? `${v}px` : String(v);
  }
  // 모서리는 새 모양 하나(lib/look/editorial.json) — 크기 · 간격만 실측
  for (const key of Object.keys(out)) if (/-(?:tileR|iconR|r)adius$/.test(key)) out[key] = "var(--ui-r)";
  return out;
}
