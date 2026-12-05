import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanAudience, isConnectionKind, type ConnectionAudience, type ConnectionKind, type ConnectionMode, type ConnectionPermissionTable, type ConnectionSharingTable } from "./connection-settings";
import { findConnection } from "./connections";

/*
 * 연결별 권한 · 공유 저장 — 운영 표 agent_connection_prefs(supabase/migrations/20261207170000_connection_prefs_login_sessions.sql), 없으면(개발 · 미리보기) 메모리.
 * 줄 하나 = (가명, 연결, 설정 'permission:<행동>' | 'sharing', 값). 읽을 때 모르는 값은 버린다(기본으로 돌아간다).
 */
export type ConnectionPrefs = { permissions: ConnectionPermissionTable; sharing: ConnectionSharingTable };
export interface ConnectionPrefsStore {
  read(owner: string): Promise<ConnectionPrefs>;
  savePermission(owner: string, connectionId: string, kind: ConnectionKind, mode: ConnectionMode): Promise<void>;
  saveSharing(owner: string, source: string, audience: ConnectionAudience): Promise<void>;
  /** 탈퇴 — 이 가명의 줄을 모두 지운다 */
  forget(owner: string): Promise<number>;
}
type Row = { connection_id: string; setting: string; value: string };

export function prefsFromRows(rows: readonly Row[]): ConnectionPrefs {
  const permissions: Record<string, Partial<Record<ConnectionKind, ConnectionMode>>> = {};
  const sharing: Record<string, ConnectionAudience> = {};
  for (const row of rows) {
    if (!findConnection(row.connection_id)) continue;
    if (row.setting === "sharing") { const audience = cleanAudience(row.value); if (audience) sharing[row.connection_id] = audience; continue; }
    const kind = row.setting.startsWith("permission:") ? row.setting.slice("permission:".length) : "";
    if (isConnectionKind(kind) && (row.value === "auto" || row.value === "ask" || row.value === "off")) (permissions[row.connection_id] ??= {})[kind] = row.value;
  }
  return { permissions, sharing };
}

export function memoryConnectionPrefsStore(rows: Map<string, Row[]> = new Map()): ConnectionPrefsStore {
  const put = (owner: string, row: Row) => { const list = (rows.get(owner) ?? []).filter((item) => !(item.connection_id === row.connection_id && item.setting === row.setting)); rows.set(owner, [...list, row]); };
  return {
    async read(owner) { return prefsFromRows(rows.get(owner) ?? []); },
    async savePermission(owner, connectionId, kind, mode) { put(owner, { connection_id: connectionId, setting: `permission:${kind}`, value: mode }); },
    async saveSharing(owner, source, audience) { put(owner, { connection_id: source, setting: "sharing", value: audience }); },
    async forget(owner) { const count = rows.get(owner)?.length ?? 0; rows.delete(owner); return count; },
  };
}

export function supabaseConnectionPrefsStore(db: SupabaseClient): ConnectionPrefsStore {
  const table = () => db.from("agent_connection_prefs");
  const upsert = async (owner: string, row: Row) => { const { error } = await table().upsert({ owner_hash: owner, ...row, updated_at: new Date().toISOString() }, { onConflict: "owner_hash,connection_id,setting" }); if (error) throw new Error("connection_prefs_write_failed"); };
  return {
    async read(owner) {
      const { data, error } = await table().select("connection_id, setting, value").eq("owner_hash", owner).limit(500);
      if (error) throw new Error("connection_prefs_read_failed");
      return prefsFromRows((data ?? []) as Row[]);
    },
    savePermission: (owner, connectionId, kind, mode) => upsert(owner, { connection_id: connectionId, setting: `permission:${kind}`, value: mode }),
    saveSharing: (owner, source, audience) => upsert(owner, { connection_id: source, setting: "sharing", value: audience }),
    async forget(owner) {
      const { data, error } = await table().delete().eq("owner_hash", owner).select("setting");
      if (error) throw new Error("connection_prefs_delete_failed");
      return data?.length ?? 0;
    },
  };
}
