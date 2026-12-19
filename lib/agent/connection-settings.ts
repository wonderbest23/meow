import { ACTION_KINDS, type ActionKind } from "../prefs/autonomy";
import { AGENT_CONNECTIONS, connectionForSite, findConnection, type AgentConnection } from "./connections";
import { APPS_HREF } from "./apps-href";

/*
 * 연결별 권한 · 공유 — 참고 앱 앱 코드 사실(저장소 밖 명세 03 의 113 · 118 · 119 · 253 · 283 · 284줄).
 *   권한  save_connection_permission(provider, connection_id, kind, mode) → PUT …/permissions {kind, mode}
 *         = 연결 하나 × 묶음(kind) 하나마다 모드(mode) 하나 — 묶음 둘(읽기 · 쓰기와 지우기) × 모드 셋(바로 하기 auto · 먼저 묻기 ask · 하지 않기 off)이 한 표(CONNECTION_GROUPS · CONNECTION_MODES).
 *         묶음은 행동 종류(ActionKind)를 나눈 것 — 걸음의 행동 종류는 되돌리기 어려운 상태 변경 표(guard.ts IRREVERSIBLE_TABLE · actionKindOf)가 정하고, 이 표가 그 종류를 묶음으로 올린다.
 *         예전 저장값(행동 하나마다 'permission:<행동>')은 그대로 읽는다 — 같은 묶음의 새 값과 겹치면 닫힌 쪽. 묶음을 저장하면 그 묶음의 예전 줄은 지운다. 표에 없으면 손님이 고른 단계대로(사장님 결정 2026-12-19 — 예전에는 '먼저 묻기').
 *         엔진(lib/agent/run/guard.ts checkAction)은 걸음마다, 그 걸음의 사이트가 연결 목록의 어느 연결인지 찾아 이 표를 본다.
 *         어느 단계에서도 묻는 행동(결제 · 송금 · 최종 제출 · 삭제 — ACTION_KINDS.auto 가 null)은 쓰기 묶음이 '바로 하기'여도 묻는다(savedModeFor 가 닫는다).
 *   공유  save_connection_sharing(source, audience) → PUT …/sharing/connections/{source} {audience}
 *         연결한 앱에서 알게 된 내용을 다른 사람에게 말하는가 — '말하지 않음'(기본) / '공개 범위에 따라'(그 사람의 단계 안에서만, '처음 만난 사이'에겐 안 함).
 *         audience 의 실제 값 이름은 앱 코드에 없다 — 우리가 정한 none · by_level(대입: 명세 03 118줄 화면 설명 두 줄).
 *   AI    이 설정들(금고 · 권한 · 공개 범위)은 AI 가 바꾸지 못한다(R6) — 채팅에서 부탁하면 그 설정 화면을 여는 카드만 보낸다(settingsLinkCard).
 *         그래서 save_* 이름은 대화 도구 목록에 없다(scripts/connection-settings.test.ts 가 막는다).
 * 순수 모듈(next · react · 환경값 없음) — 작업 서버 러너도 그대로 가져다 쓴다.
 */
export const CONNECTION_SETTINGS_ENV = "AGENT_CONNECTION_SETTINGS_ENABLED";
export const connectionSettingsEnabled = (env: Record<string, string | undefined> = process.env) => env[CONNECTION_SETTINGS_ENV]?.trim() === "1";

export type ConnectionMode = "auto" | "ask" | "off";
export const CONNECTION_MODES: ReadonlyArray<{ id: ConnectionMode; label: string; line: string }> = [
  { id: "auto", label: "바로 하기", line: "묻지 않고 해요." },
  { id: "ask", label: "먼저 묻기", line: "하기 전에 먼저 물어요." },
  { id: "off", label: "하지 않기", line: "이 연결에서는 하지 않아요." },
];
/**
 * 저장된 값이 틀렸을 때 닫는 쪽. 빈칸(손님이 정하지 않은 칸)은 여기로 오지 않는다 —
 * 빈칸은 '어디까지 알아서 할까요'에서 고른 단계대로 한다(사장님 결정 2026-12-19 · savedModeFor 가 null · scripts/rule-connection-unset-follows-stage.test.ts).
 */
export const CONNECTION_MODE_DEFAULT: ConnectionMode = "ask";
/** 화면에서 빈칸에 보이는 이름 */
export const UNSET_LABEL = "고른 단계대로";
export const modeLabel = (mode: ConnectionMode) => CONNECTION_MODES.find((item) => item.id === mode)!.label;

/**
 * 권한 줄 — 행동 종류(우리 ActionKind 그대로 — 엔진의 단계 표와 같은 이름) + 줄 아이콘(참고 앱 권한 줄 아이콘 connection-glyph-* 10종 이름에서 가장 가까운 것).
 * 연결(사이트)에서 일어나지 않는 것(대화 안 글 · 전화 · 로그인 — 로그인은 금고 규칙이 지킨다)은 줄이 없다.
 */
export type ConnectionKind = Extract<ActionKind, "look" | "fill" | "save" | "send" | "book" | "pay" | "transfer" | "submit_final" | "delete">;
export const CONNECTION_KINDS: ReadonlyArray<{ id: ConnectionKind; label: string; glyph: "search" | "checklist" | "box" | "reply" | "hand" | "card" | "shield" | "bell-off" }> = [
  { id: "look", label: "찾아보기 · 읽기", glyph: "search" },
  { id: "fill", label: "칸 채우기", glyph: "checklist" },
  { id: "save", label: "저장 · 고치기", glyph: "box" },
  { id: "send", label: "보내기 · 올리기", glyph: "reply" },
  { id: "book", label: "예약", glyph: "hand" },
  { id: "pay", label: "결제", glyph: "card" },
  { id: "transfer", label: "송금 · 이체", glyph: "card" },
  { id: "submit_final", label: "최종 제출", glyph: "shield" },
  { id: "delete", label: "지우기 · 해지", glyph: "bell-off" },
];
const KIND_IDS = new Set<string>(CONNECTION_KINDS.map((item) => item.id));
export const isConnectionKind = (value: unknown): value is ConnectionKind => typeof value === "string" && KIND_IDS.has(value);
/* ───────── 권한 묶음 — 읽기 · 쓰기와 지우기(한 표) ───────── */
export type ConnectionGroup = "read" | "write";
export const CONNECTION_GROUPS: ReadonlyArray<{ id: ConnectionGroup; label: string; line: string; glyph: "search" | "checklist"; kinds: readonly ConnectionKind[] }> = [
  { id: "read", label: "읽기", line: "찾아보고 읽기만 하는 일", glyph: "search", kinds: ["look"] },
  { id: "write", label: "쓰기 · 지우기", line: "칸 채우기 · 저장 · 보내기 · 예약 · 결제 · 지우기처럼 무언가를 바꾸는 일", glyph: "checklist", kinds: ["fill", "save", "send", "book", "pay", "transfer", "submit_final", "delete"] },
];
/**
 * 쓰기 묶음을 '바로 하기'로 두어도 늘 먼저 묻는 것 — 어느 단계에서도 묻는 행동(ACTION_KINDS.auto 가 null).
 * 누가 누르나는 되돌리기 어려운 상태 변경 표(run/guard.ts)와 같게: 최종 제출 · 지우기는 먼저 묻고, 결제 · 송금은 손님이 직접(hand)
 */
export const ALWAYS_ASK_NOTE = "정하지 않은 일은 '어디까지 알아서 할까요'에서 고른 단계대로 해요. 최종 제출 · 지우기는 '바로 하기'여도 늘 먼저 묻고, 결제 · 송금은 직접 누르시게 넘겨요.";
const GROUP_IDS = new Set<string>(CONNECTION_GROUPS.map((item) => item.id));
export const isConnectionGroup = (value: unknown): value is ConnectionGroup => typeof value === "string" && GROUP_IDS.has(value);
export const groupOf = (kind: ConnectionKind): ConnectionGroup => CONNECTION_GROUPS.find((item) => item.kinds.includes(kind))!.id;
export const groupLabel = (group: ConnectionGroup) => CONNECTION_GROUPS.find((item) => item.id === group)!.label;
/** 연결 × 묶음 → 모드(저장된 것만) */
export type ConnectionGroupTable = Readonly<Record<string, Readonly<Partial<Record<ConnectionGroup, ConnectionMode>>>>>;
const OPEN_RANK: Record<ConnectionMode, number> = { off: 0, ask: 1, auto: 2 };
/** 둘 이상이 겹치면 닫힌 쪽(하지 않기 → 먼저 묻기 → 바로 하기) */
export const closedOf = (modes: ReadonlyArray<ConnectionMode | undefined>): ConnectionMode | undefined => modes.filter((mode): mode is ConnectionMode => Boolean(mode)).sort((a, b) => OPEN_RANK[a] - OPEN_RANK[b])[0];
/**
 * 엔진이 보는 행동 표 — 묶음 표를 행동 종류마다 펼치고 예전 줄(행동 하나마다)과 겹치면 닫힌 쪽. 작업 서버로는 이 모양 그대로 간다(작업 서버 쪽은 바뀌지 않는다).
 * 늘 묻는 행동의 '바로 하기'는 savedModeFor 가 '먼저 묻기'로 닫는다.
 */
export function expandGroups(groups: ConnectionGroupTable, legacy: ConnectionPermissionTable = {}): ConnectionPermissionTable {
  const out: Record<string, Partial<Record<ConnectionKind, ConnectionMode>>> = {};
  for (const connectionId of new Set([...Object.keys(groups), ...Object.keys(legacy)])) {
    for (const item of CONNECTION_KINDS) {
      const mode = closedOf([legacy[connectionId]?.[item.id], groups[connectionId]?.[groupOf(item.id)]]);
      if (mode) (out[connectionId] ??= {})[item.id] = mode;
    }
  }
  return out;
}
/** 화면에 보일 묶음의 모드 — 저장된 묶음 값, 없으면 예전 줄 가운데 닫힌 쪽, 그것도 없으면 null(빈칸 — 고른 단계대로) */
export function savedGroupModeFor(groups: ConnectionGroupTable, legacy: ConnectionPermissionTable, connectionId: string, group: ConnectionGroup): ConnectionMode | null {
  const saved = groups[connectionId]?.[group];
  if (saved) return saved;
  const kinds = CONNECTION_GROUPS.find((item) => item.id === group)!.kinds;
  return closedOf(kinds.map((kind) => legacy[connectionId]?.[kind])) ?? null;
}

/** 이 행동에서 고를 수 있는 모드 — 어느 단계에서도 묻는 행동은 '알아서'가 없다 */
export const modesFor = (kind: ConnectionKind): ConnectionMode[] => (ACTION_KINDS[kind].auto === null ? ["ask", "off"] : ["auto", "ask", "off"]);

/** 연결 × 행동 → 모드. 저장된 것만 담는다(없으면 기본 '묻기') */
export type ConnectionPermissionTable = Readonly<Record<string, Readonly<Partial<Record<ConnectionKind, ConnectionMode>>>>>;

/** 권한 하나 저장 입력 검사 — 연결 · 묶음(kind: read | write) · 모드가 다 맞아야. 틀리면 손님에게 보일 한 줄 */
export function cleanPermission(connectionId: unknown, raw: unknown): { connection: AgentConnection; group: ConnectionGroup; mode: ConnectionMode } | string {
  const connection = findConnection(connectionId);
  if (!connection) return "모르는 연결이에요.";
  const body = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  if (!isConnectionGroup(body.kind)) return "읽기 · 쓰기와 지우기 가운데 하나를 골라 주세요.";
  const mode = body.mode;
  if (mode !== "auto" && mode !== "ask" && mode !== "off") return "바로 하기 · 먼저 묻기 · 하지 않기 가운데 하나를 골라 주세요.";
  return { connection, group: body.kind, mode };
}
/** 작업 서버 쪽 칸 하나 검사(행동 종류 × 모드) — 고를 수 없는 '알아서'는 거절 */
function cleanKindCell(connectionId: string, kind: unknown, mode: unknown): { kind: ConnectionKind; mode: ConnectionMode } | null {
  if (!findConnection(connectionId) || !isConnectionKind(kind) || (mode !== "auto" && mode !== "ask" && mode !== "off") || !modesFor(kind).includes(mode)) return null;
  return { kind, mode };
}

/** 작업 서버로 가는 표를 다시 걸러 받는다 — 모르는 연결 · 행동 · 모드 · 고를 수 없는 '알아서'는 버린다(버린 칸은 기본 '묻기') */
export function cleanPermissionTable(raw: unknown): ConnectionPermissionTable {
  const out: Record<string, Partial<Record<ConnectionKind, ConnectionMode>>> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [connectionId, row] of Object.entries(raw as Record<string, unknown>).slice(0, AGENT_CONNECTIONS.length)) {
    if (!findConnection(connectionId) || !row || typeof row !== "object" || Array.isArray(row)) continue;
    for (const [kind, mode] of Object.entries(row as Record<string, unknown>)) {
      const clean = cleanKindCell(connectionId, kind, mode);
      if (!clean) continue;
      (out[connectionId] ??= {})[clean.kind] = clean.mode;
    }
  }
  return out;
}

/** 표에서 손님이 정한 모드 하나 — 빈칸이면 null(고른 단계대로). 고를 수 없는 '알아서'가 들어 있으면 '묻기'(닫힌 쪽) */
export function savedModeFor(table: ConnectionPermissionTable | null | undefined, connectionId: string, kind: ConnectionKind): ConnectionMode | null {
  const mode = table?.[connectionId]?.[kind];
  if (!mode) return null;
  return modesFor(kind).includes(mode) ? mode : CONNECTION_MODE_DEFAULT;
}

/**
 * 엔진이 한 걸음 직전에 묻는 것 — 이 주소가 연결 목록의 연결이고 행동이 권한 줄에 있으면 손님이 정한 모드(빈칸이면 mode 가 null — 엔진은 단계 표로 간다), 아니면 null(이 표와 상관없는 걸음 — 단계 표만 본다).
 * 표가 없으면(스위치 꺼짐 · 예전 작업 서버) 엔진은 이 함수를 부르지 않는다.
 */
export function connectionModeAt(table: ConnectionPermissionTable, url: string, kind: ActionKind): { connection: AgentConnection; kind: ConnectionKind; mode: ConnectionMode | null } | null {
  if (!isConnectionKind(kind)) return null;
  const connection = connectionForSite(url);
  return connection ? { connection, kind, mode: savedModeFor(table, connection.id, kind) } : null;
}

/* ───────── 공유(연결한 앱에서 알게 된 내용을 남에게) ───────── */
export type ConnectionAudience = "none" | "by_level";
export const CONNECTION_AUDIENCES: ReadonlyArray<{ id: ConnectionAudience; label: string; line: string }> = [
  { id: "none", label: "말하지 않음", line: "이 앱으로 알게 된 내용은 누구에게도 말하지 않아요." },
  { id: "by_level", label: "공개 범위에 따라", line: "그 사람의 공개 범위 안에서만 말해요. '용건만'인 사람에겐 말하지 않아요." },
];
/** 기본값(R26) */
export const CONNECTION_AUDIENCE_DEFAULT: ConnectionAudience = "none";
/** 화면 아래 한 줄(명세 03 118줄 화면 설명의 뜻) */
export const SHARING_NOTE = "연결한 앱으로 알게 된 내용은 상대의 공개 범위를 넓히는 것만으로는 말하지 않아요.";
export const cleanAudience = (raw: unknown): ConnectionAudience | null => (raw === "none" || raw === "by_level" ? raw : null);
export type ConnectionSharingTable = Readonly<Record<string, ConnectionAudience>>;
export const audienceFor = (table: ConnectionSharingTable | null | undefined, source: string): ConnectionAudience => cleanAudience(table?.[source]) ?? CONNECTION_AUDIENCE_DEFAULT;
/**
 * 이 연결에서 알게 된 내용을 이 사람에게 말해도 되는가 — 사람의 공개 범위 단계(lib/people/store.ts PersonLevel 1~4, 1 = 용건만).
 * '말하지 않음'이면 단계와 상관없이 안 된다. '공개 범위에 따라'여도 1단계에겐 안 된다.
 */
export function mayShareFromConnection(table: ConnectionSharingTable | null | undefined, source: string, personLevel: number): boolean {
  if (audienceFor(table, source) !== "by_level") return false;
  return Number.isInteger(personLevel) && personLevel >= 2 && personLevel <= 4;
}

/* ───────── AI 가 못 바꾸는 설정 — 여는 카드만(R6) ───────── */
/** AI 도구로 절대 내놓지 않는 이름(참고 앱 서버 동작 이름 + 우리 금고 동작). 대화 도구 목록에 있으면 시험이 떨어진다 */
export const AI_FORBIDDEN_SETTING_ACTIONS = [
  "save_connection_permission", "save_connection_sharing", "set_disclosure", "contact_save", "save_friend_settings",
  "vault_put_address", "vault_put_phone", "vault_delete_address", "vault_delete_phone", "vault_delete_login", "vault_delete_payment_card",
  "set_app_lock", "authenticator_disable", "login_session_revoke", "login_session_revoke_others",
] as const;

export type SettingsTarget = "connection" | "sharing" | "vault" | "people_level" | "protection";
export const SETTINGS_TARGETS: Readonly<Record<SettingsTarget, { title: string; line: string; href: string }>> = {
  connection: { title: "연결 권한", line: "연결마다 읽기 · 쓰기와 지우기를 바로 하기 · 먼저 묻기 · 하지 않기 가운데 직접 골라 주세요.", href: "/plan/my/connection-settings" },
  sharing: { title: "연결한 앱 공유", line: "연결한 앱으로 알게 된 내용을 누구에게 말할지는 직접 골라 주세요.", href: "/plan/my/connection-settings" },
  vault: { title: "맡긴 로그인 · 금고", line: "맡긴 로그인은 직접 보고 지울 수 있어요.", href: APPS_HREF },
  people_level: { title: "말해도 되는 범위", line: "사람마다 어디까지 말할지는 직접 골라 주세요.", href: "/plan/people" },
  protection: { title: "계정 보호", line: "2단계 인증 · 로그인된 기기는 직접 바꿔 주세요.", href: "/plan/my/protection" },
};
export const isSettingsTarget = (value: unknown): value is SettingsTarget => typeof value === "string" && Object.prototype.hasOwnProperty.call(SETTINGS_TARGETS, value);

/** 설정 여는 카드 — 대화 카드(kind settings). 연결 하나를 가리키면 그 연결 상세로 */
export type SettingsLinkCard = { kind: "settings"; id: string; target: SettingsTarget; title: string; line: string; href: string };
export function settingsLinkCard(target: SettingsTarget, id: string, connectionId?: string | null): SettingsLinkCard {
  const base = SETTINGS_TARGETS[target];
  const connection = (target === "connection" || target === "sharing") && connectionId ? findConnection(connectionId) : undefined;
  return { kind: "settings", id, target, title: connection ? `${connection.name} ${base.title}` : base.title, line: base.line, href: connection ? `${base.href}/${connection.id}` : base.href };
}
/** 저장된 카드를 다시 읽을 때 — 주소는 표에서만 나온다(카드에 실린 다른 주소는 버린다) */
export function cleanSettingsLinkCard(raw: unknown): SettingsLinkCard | null {
  if (!raw || typeof raw !== "object") return null;
  const card = raw as Record<string, unknown>;
  if (card.kind !== "settings" || typeof card.id !== "string" || !card.id || card.id.length > 120 || !isSettingsTarget(card.target)) return null;
  const href = typeof card.href === "string" ? card.href : "";
  const id = href.startsWith(`${SETTINGS_TARGETS[card.target].href}/`) ? href.slice(SETTINGS_TARGETS[card.target].href.length + 1) : null;
  return settingsLinkCard(card.target, card.id, id);
}
