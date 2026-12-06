import type { SupabaseClient } from "@supabase/supabase-js";
import { CONNECTION_GROUPS, cleanAudience, expandGroups, isConnectionGroup, isConnectionKind, type ConnectionAudience, type ConnectionGroup, type ConnectionGroupTable, type ConnectionKind, type ConnectionMode, type ConnectionPermissionTable, type ConnectionSharingTable } from "./connection-settings";
import { findConnection } from "./connections";

/*
 * 연결별 권한 · 공유 저장 — 운영 표 agent_connection_prefs(supabase/migrations/20261207170000_connection_prefs_login_sessions.sql), 없으면(개발 · 미리보기) 메모리.
 * 줄 하나 = (가명, 연결, 설정 'permission:<묶음>' | 'sharing', 값). 읽을 때 모르는 값은 버린다(기본으로 돌아간다).
 * 묶음은 read · write(connection-settings.ts CONNECTION_GROUPS). 예전 줄 'permission:<행동>'(look · fill …)도 그대로 읽는다(legacy) —
 * 엔진이 보는 표(permissions)는 묶음을 행동마다 펼치고 예전 줄과 겹치면 닫힌 쪽. 묶음을 저장하면 그 묶음의 예전 줄을 지운다(새 값이 그 묶음의 정본). 운영 DB 표 · 제약은 그대로.
 */
export type ConnectionPrefs = { permissions: ConnectionPermissionTable; groups: ConnectionGroupTable; legacy: ConnectionPermissionTable; sharing: ConnectionSharingTable };
export interface ConnectionPrefsStore {
  read(owner: string): Promise<ConnectionPrefs>;
  savePermission(owner: string, connectionId: string, group: ConnectionGroup, mode: ConnectionMode): Promise<void>;
  saveSharing(owner: string, source: string, audience: ConnectionAudience): Promise<void>;
  /** 탈퇴 — 이 가명의 줄을 모두 지운다 */
  forget(owner: string): Promise<number>;
}
type Row = { connection_id: string; setting: string; value: string };

export function prefsFromRows(rows: readonly Row[]): ConnectionPrefs {
  const legacy: Record<string, Partial<Record<ConnectionKind, ConnectionMode>>> = {};
  const groups: Record<string, Partial<Record<ConnectionGroup, ConnectionMode>>> = {};
  const sharing: Record<string, ConnectionAudience> = {};
  for (const row of rows) {
    if (!findConnection(row.connection_id)) continue;
    if (row.setting === "sharing") { const audience = cleanAudience(row.value); if (audience) sharing[row.connection_id] = audience; continue; }
    const key = row.setting.startsWith("permission:") ? row.setting.slice("permission:".length) : "";
    if (row.value !== "auto" && row.value !== "ask" && row.value !== "off") continue;
    if (isConnectionGroup(key)) (groups[row.connection_id] ??= {})[key] = row.value;
    else if (isConnectionKind(key)) (legacy[row.connection_id] ??= {})[key] = row.value;
  }
  return { permissions: expandGroups(groups, legacy), groups, legacy, sharing };
}
/** 묶음을 저장할 때 지우는 예전 줄 — 그 묶음의 행동마다 'permission:<행동>' */
export const legacySettingsOf = (group: ConnectionGroup) => CONNECTION_GROUPS.find((item) => item.id === group)!.kinds.map((kind) => `permission:${kind}`);

export function memoryConnectionPrefsStore(rows: Map<string, Row[]> = new Map()): ConnectionPrefsStore {
  const put = (owner: string, row: Row) => { const list = (rows.get(owner) ?? []).filter((item) => !(item.connection_id === row.connection_id && item.setting === row.setting)); rows.set(owner, [...list, row]); };
  return {
    async read(owner) { return prefsFromRows(rows.get(owner) ?? []); },
    async savePermission(owner, connectionId, group, mode) {
      const old = new Set(legacySettingsOf(group));
      rows.set(owner, (rows.get(owner) ?? []).filter((item) => !(item.connection_id === connectionId && old.has(item.setting))));
      put(owner, { connection_id: connectionId, setting: `permission:${group}`, value: mode });
    },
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
    async savePermission(owner, connectionId, group, mode) {
      await upsert(owner, { connection_id: connectionId, setting: `permission:${group}`, value: mode });
      // 그 묶음의 예전 줄(행동 하나마다)은 지운다 — 새 값이 그 묶음의 정본(못 지워도 읽을 때 닫힌 쪽이라 더 열리지는 않는다)
      const { error } = await table().delete().eq("owner_hash", owner).eq("connection_id", connectionId).in("setting", legacySettingsOf(group));
      if (error) throw new Error("connection_prefs_write_failed");
    },
    saveSharing: (owner, source, audience) => upsert(owner, { connection_id: source, setting: "sharing", value: audience }),
    async forget(owner) {
      const { data, error } = await table().delete().eq("owner_hash", owner).select("setting");
      if (error) throw new Error("connection_prefs_delete_failed");
      return data?.length ?? 0;
    },
  };
}
