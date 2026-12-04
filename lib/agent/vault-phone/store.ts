import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * 휴대폰 금고 — 계정 공개키 · 허락 상태 저장(2026-12-06). 비밀이 없다(공개키 · 시각 · 일수).
 * 운영 DB 표 agent_vault_account_keys · agent_vault_delegation(supabase/migrations/20261206140200_vault_device_keys.sql, 서비스 열쇠로만).
 */
export type AccountKeyRow = { keyId: string; signPk: string; logPk: string };
export type DelegationRow = { days: number; offAt: string | null; resumedAt: string | null; grantedAt: string | null; notAfter: string | null };
export interface PhoneVaultStore {
  key(userId: string): Promise<AccountKeyRow | null>;
  saveKey(userId: string, key: AccountKeyRow, replace: boolean): Promise<void>;
  delegation(userId: string): Promise<DelegationRow | null>;
  saveDelegation(userId: string, row: DelegationRow): Promise<void>;
}

export function memoryPhoneVaultStore(): PhoneVaultStore & { dump(): unknown } {
  const keys = new Map<string, AccountKeyRow>(), delegations = new Map<string, DelegationRow>();
  return {
    async key(userId) { return keys.get(userId) ?? null; },
    async saveKey(userId, key) { keys.set(userId, { ...key }); },
    async delegation(userId) { return delegations.get(userId) ?? null; },
    async saveDelegation(userId, row) { delegations.set(userId, { ...row }); },
    dump: () => ({ keys: [...keys.entries()], delegations: [...delegations.entries()] }),
  };
}

const check = (error: { code?: string } | null) => { if (error) throw new Error(`phone vault db ${error.code ?? "error"}`); };
export function supabasePhoneVaultStore(db: SupabaseClient): PhoneVaultStore {
  return {
    async key(userId) {
      const result = await db.from("agent_vault_account_keys").select("key_id,sign_pk,log_pk").eq("user_id", userId).maybeSingle();
      check(result.error);
      const row = result.data as { key_id: string; sign_pk: string; log_pk: string } | null;
      return row ? { keyId: row.key_id, signPk: row.sign_pk, logPk: row.log_pk } : null;
    },
    async saveKey(userId, key, replace) {
      check((await db.from("agent_vault_account_keys").upsert({ user_id: userId, key_id: key.keyId, sign_pk: key.signPk, log_pk: key.logPk, ...(replace ? { replaced_at: new Date().toISOString() } : {}) }, { onConflict: "user_id" })).error);
    },
    async delegation(userId) {
      const result = await db.from("agent_vault_delegation").select("days,off_at,resumed_at,granted_at,not_after").eq("user_id", userId).maybeSingle();
      check(result.error);
      const row = result.data as { days: number; off_at: string | null; resumed_at: string | null; granted_at: string | null; not_after: string | null } | null;
      return row ? { days: row.days, offAt: row.off_at, resumedAt: row.resumed_at, grantedAt: row.granted_at, notAfter: row.not_after } : null;
    },
    async saveDelegation(userId, row) {
      check((await db.from("agent_vault_delegation").upsert({ user_id: userId, days: row.days, off_at: row.offAt, resumed_at: row.resumedAt, granted_at: row.grantedAt, not_after: row.notAfter, updated_at: new Date().toISOString() }, { onConflict: "user_id" })).error);
    },
  };
}
