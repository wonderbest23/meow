import { AGENT_CONNECTIONS, findConnection } from "./connections";
import { CONNECTION_AUDIENCES, CONNECTION_KINDS, CONNECTION_MODES, SHARING_NOTE, audienceFor, cleanAudience, cleanPermission, connectionSettingsEnabled, modeFor, modesFor, type ConnectionAudience, type ConnectionKind, type ConnectionMode, type ConnectionPermissionTable } from "./connection-settings";
import type { ConnectionPrefsStore } from "./connection-settings-store";
import type { AgentIdentity, AgentResult } from "./remote/service";
import { agentAccess } from "./remote/access";

/*
 * 연결별 권한 · 공유의 손님 길(시험: scripts/connection-settings.test.ts)
 *   GET  /api/agent/connections/{id}/permissions        그 연결의 권한 줄(행동 × 모드 · 고를 수 있는 모드) + 공유 단계
 *   PUT  /api/agent/connections/{id}/permissions        {kind, mode} — 참고 앱 PUT api/integrations/{provider}/{connection_id}/permissions 와 같은 몸통
 *   PUT  /api/agent/sharing/connections/{source}        {audience} — 참고 앱 PUT api/character/sharing/connections/{source} 와 같은 몸통
 * 스위치 AGENT_CONNECTION_SETTINGS_ENABLED="1" + 운영자 계정만(아니면 404). AI 가 부르는 길이 아니다 — 손님이 설정 화면에서 누를 때만.
 */
export type ConnectionSettingsDeps = { env?: Record<string, string | undefined>; isOperator(email: string | null): boolean; store: ConnectionPrefsStore | null };
const fail = (status: number, code: string, message: string): AgentResult<never> => ({ status, body: { error: { code, message } } });

function gate(identity: AgentIdentity | null, deps: ConnectionSettingsDeps): AgentResult<never> | { store: ConnectionPrefsStore; identity: AgentIdentity } {
  if (!connectionSettingsEnabled(deps.env ?? process.env) || !deps.store) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  if (!identity) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  if (!agentAccess(identity.email, deps, "operator")) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  return { store: deps.store, identity };
}

export type ConnectionSettingsView = {
  connection: { id: string; name: string; summary: string };
  permissions: Array<{ kind: ConnectionKind; label: string; glyph: string; mode: ConnectionMode; modeLabel: string; modes: Array<{ id: ConnectionMode; label: string; line: string }> }>;
  sharing: { audience: ConnectionAudience; options: typeof CONNECTION_AUDIENCES; note: string };
};
export function connectionSettingsView(connectionId: string, permissions: ConnectionPermissionTable, audience: ConnectionAudience): ConnectionSettingsView | null {
  const connection = findConnection(connectionId);
  if (!connection) return null;
  return {
    connection: { id: connection.id, name: connection.name, summary: connection.summary },
    permissions: CONNECTION_KINDS.map((item) => {
      const mode = modeFor(permissions, connection.id, item.id);
      return { kind: item.id, label: item.label, glyph: item.glyph, mode, modeLabel: CONNECTION_MODES.find((entry) => entry.id === mode)!.label, modes: CONNECTION_MODES.filter((entry) => modesFor(item.id).includes(entry.id)) };
    }),
    sharing: { audience, options: CONNECTION_AUDIENCES, note: SHARING_NOTE },
  };
}

/** 연결 목록(설정 화면 첫 장) — 이름 · 바꾼 권한 수 · 공유 단계 */
export async function readConnectionSettingsList(identity: AgentIdentity | null, deps: ConnectionSettingsDeps): Promise<AgentResult<{ items: Array<{ id: string; name: string; changed: number; audience: ConnectionAudience }> }>> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  try {
    const prefs = await open.store.read(open.identity.ownerHash);
    return { status: 200, body: { items: AGENT_CONNECTIONS.filter((item) => item.status !== "blocked").map((item) => ({ id: item.id, name: item.name, changed: Object.keys(prefs.permissions[item.id] ?? {}).length, audience: audienceFor(prefs.sharing, item.id) })) } };
  } catch { return fail(503, "CONNECTION_SETTINGS_NOT_READY", "지금은 설정을 읽지 못했어요. 잠시 후 다시 열어 주세요."); }
}

export async function readConnectionSettings(identity: AgentIdentity | null, connectionId: string, deps: ConnectionSettingsDeps): Promise<AgentResult<ConnectionSettingsView>> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  if (!findConnection(connectionId)) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  try {
    const prefs = await open.store.read(open.identity.ownerHash);
    return { status: 200, body: connectionSettingsView(connectionId, prefs.permissions, audienceFor(prefs.sharing, connectionId))! };
  } catch { return fail(503, "CONNECTION_SETTINGS_NOT_READY", "지금은 설정을 읽지 못했어요. 잠시 후 다시 열어 주세요."); }
}

export async function saveConnectionPermission(identity: AgentIdentity | null, connectionId: string, body: unknown, deps: ConnectionSettingsDeps): Promise<AgentResult<ConnectionSettingsView>> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const clean = cleanPermission(connectionId, body);
  if (typeof clean === "string") return fail(400, "INVALID_PERMISSION", clean);
  try {
    await open.store.savePermission(open.identity.ownerHash, clean.connection.id, clean.kind, clean.mode);
    const prefs = await open.store.read(open.identity.ownerHash);
    return { status: 200, body: connectionSettingsView(clean.connection.id, prefs.permissions, audienceFor(prefs.sharing, clean.connection.id))! };
  } catch { return fail(503, "CONNECTION_SETTINGS_NOT_SAVED", "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요."); }
}

export async function saveConnectionSharing(identity: AgentIdentity | null, source: string, body: unknown, deps: ConnectionSettingsDeps): Promise<AgentResult<ConnectionSettingsView>> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const connection = findConnection(source);
  if (!connection) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  const audience = cleanAudience((body as { audience?: unknown } | null)?.audience);
  if (!audience) return fail(400, "INVALID_AUDIENCE", "말하지 않음 · 공개 범위에 따라 가운데 하나를 골라 주세요.");
  try {
    await open.store.saveSharing(open.identity.ownerHash, connection.id, audience);
    const prefs = await open.store.read(open.identity.ownerHash);
    return { status: 200, body: connectionSettingsView(connection.id, prefs.permissions, audienceFor(prefs.sharing, connection.id))! };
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
