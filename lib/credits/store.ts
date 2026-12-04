import { DEFAULT_CREDIT_SETTINGS, type CreditSettings } from "./config";
import type { CreditEntry } from "./ledger";

/*
 * 크레딧 장부 저장소 — 운영은 lib/credits/store-supabase.ts(표 talk_credit_ledger · talk_credit_settings), 시험 · 미리보기는 아래 메모리.
 * 두 번 깎지 않기: 줄마다 열쇠(entry_key)가 계정 안에서 하나뿐(같은 차례 = 같은 열쇠 → duplicate).
 * 동시에 깎기: 줄마다 계정 안 순서 번호(seq)가 하나뿐 — 읽은 마지막 번호 + 1 로 넣고, 누가 먼저 넣었으면 seq_taken → 다시 읽어 다시 계산한다.
 * 읽을 때는 이 창의 줄 + 창과 상관없이 쿠폰 · 잔액이 움직인 줄만(오래된 기본 한도 줄은 읽지 않는다).
 */
export type AppendResult = "ok" | "seq_taken" | "duplicate" | "unavailable";
export interface CreditStore {
  /** null = 저장소를 쓸 수 없음(표 없음 등) — 계량기는 돌지 않고 기존 문이 그대로 */
  read(ownerId: string, windowStart: string): Promise<{ entries: CreditEntry[]; lastSeq: number } | null>;
  append(ownerId: string, entry: CreditEntry): Promise<AppendResult>;
  settings(ownerId: string): Promise<CreditSettings | null>;
  saveSettings(ownerId: string, settings: CreditSettings): Promise<boolean>;
}

export function memoryCreditStore(): CreditStore & { rows: Map<string, CreditEntry[]> } {
  const rows = new Map<string, CreditEntry[]>(), prefs = new Map<string, CreditSettings>();
  return {
    rows,
    async read(ownerId, windowStart) {
      await Promise.resolve();
      const all = rows.get(ownerId) ?? [];
      const at = new Date(windowStart).toISOString();
      return { entries: all.filter((row) => (row.windowStart && new Date(row.windowStart).toISOString() === at) || row.tickets > 0 || row.balance > 0 || row.kind !== "turn").map((row) => ({ ...row })), lastSeq: all.reduce((max, row) => Math.max(max, row.seq), 0) };
    },
    async append(ownerId, entry) {
      await Promise.resolve();
      const all = rows.get(ownerId) ?? [];
      if (all.some((row) => row.key === entry.key)) return "duplicate";
      if (all.some((row) => row.seq === entry.seq)) return "seq_taken";
      rows.set(ownerId, [...all, { ...entry, at: new Date().toISOString() }]);
      return "ok";
    },
    async settings(ownerId) { return { ...DEFAULT_CREDIT_SETTINGS, ...(prefs.get(ownerId) ?? {}) }; },
    async saveSettings(ownerId, settings) { prefs.set(ownerId, { ...settings }); return true; },
  };
}
