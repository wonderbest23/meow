import { AGENT_CONNECTIONS, findConnection, type AgentConnection } from "./connections";
import { loginSaveAllowed } from "./run/site-policy";
import { ALWAYS_ASK_NOTE, CONNECTION_AUDIENCE_DEFAULT, CONNECTION_AUDIENCES, CONNECTION_GROUPS, CONNECTION_MODES, audienceFor, cleanAudience, cleanPermission, connectionSettingsEnabled, savedGroupModeFor, UNSET_LABEL, type ConnectionAudience, type ConnectionGroup, type ConnectionGroupTable, type ConnectionMode, type ConnectionPermissionTable } from "./connection-settings";
import type { ConnectionPrefsStore } from "./connection-settings-store";
import type { AgentIdentity, AgentResult } from "./remote/service";
import { agentAccess } from "./remote/access";

/*
 * 연결별 권한 · 공유의 손님 길(시험: scripts/connection-settings.test.ts)
 *   GET  /api/agent/connections/{id}/permissions        그 연결의 권한 줄(묶음 둘 — 읽기 · 쓰기와 지우기 × 모드 셋) + 공유 단계
 *   PUT  /api/agent/connections/{id}/permissions        {kind: read | write, mode} — 참고 앱 PUT api/integrations/{provider}/{connection_id}/permissions 와 같은 몸통
 *   PUT  /api/agent/sharing/connections/{source}        {audience} — 참고 앱 PUT api/character/sharing/connections/{source} 와 같은 몸통
 * 스위치 AGENT_CONNECTION_SETTINGS_ENABLED="1" + 운영자 계정만(아니면 404). AI 가 부르는 길이 아니다 — 손님이 설정 화면에서 누를 때만.
 */
/** connectedIds: 이 계정이 연결한 서비스 번호(금고 — lib/connect/apps-server.ts connectedConnectionIds). null · 실패 · 길 없음 = 모름 → 목록은 숨기지 않는다 */
export type ConnectionSettingsDeps = { env?: Record<string, string | undefined>; isOperator(email: string | null): boolean; store: ConnectionPrefsStore | null; connectedIds?: () => Promise<ReadonlySet<string> | null> };
const fail = (status: number, code: string, message: string): AgentResult<never> => ({ status, body: { error: { code, message } } });

function gate(identity: AgentIdentity | null, deps: ConnectionSettingsDeps): AgentResult<never> | { store: ConnectionPrefsStore; identity: AgentIdentity } {
  if (!connectionSettingsEnabled(deps.env ?? process.env) || !deps.store) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  if (!identity) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  if (!agentAccess(identity.email, deps, "operator")) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  return { store: deps.store, identity };
}

export type ConnectionSettingsView = {
  connection: { id: string; name: string; summary: string };
  permissions: Array<{ kind: ConnectionGroup; label: string; line: string; glyph: string; mode: ConnectionMode | null; unset: boolean; modeLabel: string; modes: Array<{ id: ConnectionMode; label: string; line: string }> }>;
  note: string;
  sharing: { audience: ConnectionAudience; options: typeof CONNECTION_AUDIENCES };
};
type GroupPrefs = { groups: ConnectionGroupTable; legacy: ConnectionPermissionTable };
export function connectionSettingsView(connectionId: string, prefs: GroupPrefs, audience: ConnectionAudience): ConnectionSettingsView | null {
  const connection = findConnection(connectionId);
  if (!connection) return null;
  return {
    connection: { id: connection.id, name: connection.name, summary: connection.summary },
    permissions: CONNECTION_GROUPS.map((item) => {
      const mode = savedGroupModeFor(prefs.groups, prefs.legacy, connection.id, item.id);
      return { kind: item.id, label: item.label, line: item.line, glyph: item.glyph, mode, unset: mode === null, modeLabel: mode ? CONNECTION_MODES.find((entry) => entry.id === mode)!.label : UNSET_LABEL, modes: [...CONNECTION_MODES] };
    }),
    note: ALWAYS_ASK_NOTE,
    sharing: { audience, options: CONNECTION_AUDIENCES },
  };
}

/** 로그인 상태를 저장하지 않는 곳(정부 사이트 등 — keepDays 0 · 사이트 표 saveLogin false) — '연결됨'이 될 수 없어 늘 줄을 보인다 */
const neverSavesLogin = (item: AgentConnection) => item.keepDays === 0 || !loginSaveAllowed(item.site);

/**
 * 연결 목록(설정 화면 첫 장) — 이름 · 바꾼 권한 수 · 공유 단계(2026-12-20 마지막 다듬기 · 규칙 시험 scripts/rule-final-ui-pass.test.ts U3).
 * 줄 = 연결한 서비스 + 권한 · 공유를 기본값에서 바꾼 서비스(엔진은 연결 여부와 상관없이 사이트 주소로 그 표를 적용한다 — connection-settings.ts connectionModeAt)
 *      + 로그인을 저장하지 않는 곳. 연결 상태를 모르면(금고 읽기 실패) 숨기지 않고 전체. 하나도 없으면 빈 목록 → 화면은 가운데 빈 화면 하나.
 */
export async function readConnectionSettingsList(identity: AgentIdentity | null, deps: ConnectionSettingsDeps): Promise<AgentResult<{ items: Array<{ id: string; name: string; changed: number; audience: ConnectionAudience; /** 로그인을 저장하지 않는 곳 — 쓸 때마다 인증한다 */ eachTime: boolean }> }>> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  try {
    const [prefs, connected] = await Promise.all([open.store.read(open.identity.ownerHash), deps.connectedIds ? deps.connectedIds().catch(() => null) : Promise.resolve(null)]);
    const changedOf = (id: string) => CONNECTION_GROUPS.filter((group) => prefs.groups[id]?.[group.id] || group.kinds.some((kind) => prefs.legacy[id]?.[kind])).length;
    const shown = (item: AgentConnection) => connected === null || connected.has(item.id) || changedOf(item.id) > 0 || audienceFor(prefs.sharing, item.id) !== CONNECTION_AUDIENCE_DEFAULT || neverSavesLogin(item);
    return { status: 200, body: { items: AGENT_CONNECTIONS.filter((item) => item.status !== "blocked" && shown(item)).map((item) => ({ id: item.id, name: item.name, changed: changedOf(item.id), audience: audienceFor(prefs.sharing, item.id), eachTime: neverSavesLogin(item) })) } };
  } catch { return fail(503, "CONNECTION_SETTINGS_NOT_READY", "지금은 설정을 읽지 못했어요. 잠시 후 다시 열어 주세요."); }
}

export async function readConnectionSettings(identity: AgentIdentity | null, connectionId: string, deps: ConnectionSettingsDeps): Promise<AgentResult<ConnectionSettingsView>> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  if (!findConnection(connectionId)) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  try {
    const prefs = await open.store.read(open.identity.ownerHash);
    return { status: 200, body: connectionSettingsView(connectionId, prefs, audienceFor(prefs.sharing, connectionId))! };
  } catch { return fail(503, "CONNECTION_SETTINGS_NOT_READY", "지금은 설정을 읽지 못했어요. 잠시 후 다시 열어 주세요."); }
}

export async function saveConnectionPermission(identity: AgentIdentity | null, connectionId: string, body: unknown, deps: ConnectionSettingsDeps): Promise<AgentResult<ConnectionSettingsView>> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const clean = cleanPermission(connectionId, body);
  if (typeof clean === "string") return fail(400, "INVALID_PERMISSION", clean);
  try {
    await open.store.savePermission(open.identity.ownerHash, clean.connection.id, clean.group, clean.mode);
    const prefs = await open.store.read(open.identity.ownerHash);
    return { status: 200, body: connectionSettingsView(clean.connection.id, prefs, audienceFor(prefs.sharing, clean.connection.id))! };
  } catch { return fail(503, "CONNECTION_SETTINGS_NOT_SAVED", "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요."); }
}

export async function saveConnectionSharing(identity: AgentIdentity | null, source: string, body: unknown, deps: ConnectionSettingsDeps): Promise<AgentResult<ConnectionSettingsView>> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const connection = findConnection(source);
  if (!connection) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  const audience = cleanAudience((body as { audience?: unknown } | null)?.audience);
  if (!audience) return fail(400, "INVALID_AUDIENCE", "공유 안 함 · 공개 범위에 따라 가운데 하나를 골라 주세요.");
  try {
    await open.store.saveSharing(open.identity.ownerHash, connection.id, audience);
    const prefs = await open.store.read(open.identity.ownerHash);
    return { status: 200, body: connectionSettingsView(connection.id, prefs, audienceFor(prefs.sharing, connection.id))! };
  } catch { return fail(503, "CONNECTION_SETTINGS_NOT_SAVED", "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요."); }
}

/**
 * 작업을 시작할 때 작업 서버에 실어 보낼 권한 표 — 스위치가 꺼졌거나 운영자가 아니면 null(작업 서버는 표 없이 예전 그대로).
 * 켜져 있는데 못 읽으면 빈 표(모든 칸이 기본 '묻기' — 닫힌 쪽)
 */
export async function runnerPermissionTable(identity: AgentIdentity, deps: ConnectionSettingsDeps): Promise<ConnectionPermissionTable | null> {
  const open = gate(identity, deps);
  if ("status" in open) return null;
  try { return (await open.store.read(identity.ownerHash)).permissions; } catch { return {}; }
}
