import { getServerSupabase, serverPersistenceMode } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { MemoryVaultLogStore, SupabaseVaultLogStore, type VaultLogStore } from "./vault-log-store";

/**
 * 금고 사용 기록 저장소(서버) — 운영은 표 agent_vault_log(서비스 역할 · 넣기 · 읽기만). 합성 미리보기(이 Mac · DB 없음)에서만 서버 메모리.
 * 그 밖에 DB 가 없으면 null(기록 꺼짐 — 작업 서버는 기록을 못 남기면 금고를 쓰지 않는다)
 */
const memoryLog = globalThis as typeof globalThis & { __agentVaultLogPreview?: MemoryVaultLogStore };
export function agentVaultLogStore(): VaultLogStore | null {
  const supabase = getServerSupabase();
  if (supabase) return new SupabaseVaultLogStore(supabase);
  if (serverPersistenceMode() === "demo-memory" && syntheticPreviewEnabled()) return (memoryLog.__agentVaultLogPreview ??= new MemoryVaultLogStore());
  return null;
}
