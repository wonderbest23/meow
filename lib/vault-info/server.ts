import { keyRingFrom, open, seal, type KeyRing } from "../agent/vault-sealed/crypto";
import { getServerSupabase } from "../persistence";
import { memoryDocs, supabaseDocs, withDocFallback, type DocStore } from "../system-actions/core";
import type { TalkIdentity } from "../talk/gate";
import { freshVaultInfo, normalizeVaultInfo, type Sealer, type VaultInfoCtx, type VaultInfoDoc } from "./actions";
import { PROFILE_VAULT_KEY_ENV } from "./config";

/* 금고 주소 · 전화 · 카드 이름표의 서버 쪽(서버 전용) — 표 vault_info_docs(없으면 이 서버의 메모리) · 열쇠 PROFILE_VAULT_KEY */
const MEMORY = globalThis as typeof globalThis & { __vaultInfoMemory?: DocStore<VaultInfoDoc> };
export const vaultInfoStore = (): DocStore<VaultInfoDoc> => {
  const db = getServerSupabase();
  return withDocFallback(db ? supabaseDocs(db, "vault_info_docs", freshVaultInfo, normalizeVaultInfo) : null, (MEMORY.__vaultInfoMemory ??= memoryDocs(freshVaultInfo, normalizeVaultInfo)));
};
export function sealerFor(ring: KeyRing, owner: string): Sealer {
  return {
    seal: (kind, name, plain) => seal(ring, { id: name, customerId: owner, site: "vault-info", kind }, plain),
    open: (kind, name, envelope) => open(ring, { id: name, customerId: owner, site: "vault-info", kind }, envelope),
  };
}
export async function vaultInfoContext(identity: TalkIdentity): Promise<VaultInfoCtx> {
  const ring = await keyRingFrom(process.env[PROFILE_VAULT_KEY_ENV]);
  return { owner: identity.ownerHash, now: new Date(), store: vaultInfoStore(), sealer: sealerFor(ring, identity.ownerHash) };
}
