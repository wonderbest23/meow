import { getServerSupabase } from "../persistence";
import { MemoryHandoffStore, type Handoff, type HandoffStore } from "./handoffs";
import { HandoffTableMissing, SupabaseHandoffStore } from "./store-supabase";

/*
 * 큰 일 저장소를 고르는 한 곳 — 운영 DB 가 있으면 표 talk_handoffs, 표가 없거나(적용 전) DB 가 없으면 프로세스 메모리 하나.
 * 표가 없을 때 메모리로 넘어가는 것은 스위치(TALK_HANDOFF_ENABLED)를 켠 운영자 시험용 — 운영 적용은 사장님 OK 뒤.
 */
const MEMORY_KEY = "__oneulstartHandoffMemory";
const memory = (): HandoffStore => { const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: HandoffStore }; return (holder[MEMORY_KEY] ??= new MemoryHandoffStore()); };

/** 표가 없으면 메모리로 넘어가는 저장소 */
class Fallback implements HandoffStore {
  constructor(private readonly db: HandoffStore) {}
  private async run<T>(work: (store: HandoffStore) => Promise<T>): Promise<T> { try { return await work(this.db); } catch (error) { if (error instanceof HandoffTableMissing) return work(memory()); throw error; } }
  get(ownerHash: string, name: string) { return this.run((store) => store.get(ownerHash, name)); }
  list(ownerHash: string) { return this.run((store) => store.list(ownerHash)); }
  save(entry: Handoff) { return this.run((store) => store.save(entry)); }
  byRun(runId: string) { return this.run((store) => store.byRun(runId)); }
  removeOwner(ownerHash: string) { return this.run((store) => store.removeOwner(ownerHash)); }
}

export function handoffStoreServer(): HandoffStore {
  const supabase = getServerSupabase();
  return supabase ? new Fallback(new SupabaseHandoffStore(supabase)) : memory();
}
