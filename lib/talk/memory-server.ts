import { getServerSupabase } from "../persistence";
import { MemoryTalkMemoryStore, TalkMemory, talkMemoryEnabled, type TalkMemoryStore } from "./memory";
import { SupabaseTalkMemoryStore } from "./memory-supabase";
import { hiddenBefore, visibleAt } from "../visibility/hidden-before";

/*
 * 기억 저장소를 고르는 한 곳 — /api/talk · /api/talk/memories · /api/talk/history(되돌리기)가 같이 쓴다.
 *   TALK_MEMORY_ENABLED 가 "1" 이 아니거나 문(who.operator — 부르는 곳은 모두 gate.sees = 모두에게 열기, 로그인한 모든 계정)을 못 지나면 null(기억 도구 · 상태 블록 · 길이 모두 없다).
 *   처리방침에 기억 항목이 있다(lib/platform-legal/domain.ts AGENT_PRIVACY_ITEMS, 2026-12-07).
 *   운영 DB 가 있으면 Supabase 표, 없으면(개발 · 미리보기) 프로세스 메모리 하나.
 * 표가 아직 없으면 TalkMemory 가 null 을 돌려주고 5분 쉰다 — 대화는 그대로 이어진다.
 */
const MEMORY_KEY = "__oneulstartTalkMemoryStore";
const SERVICE_KEY = "__oneulstartTalkMemoryService";
const DOWN_KEY = "__oneulstartTalkMemoryDown";

export function talkMemoryServer(who: { operator: boolean }, env: Record<string, string | undefined> = process.env): TalkMemory | null {
  if (!talkMemoryEnabled(env) || !who.operator) return null;
  const supabase = getServerSupabase();
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: TalkMemoryStore; [SERVICE_KEY]?: TalkMemory; [DOWN_KEY]?: { until: number } };
  const cut = hiddenBefore(env);
  if (supabase) return new TalkMemory(hideOldMemories(new SupabaseTalkMemoryStore(supabase), cut), { down: (holder[DOWN_KEY] ??= { until: 0 }) });
  if (cut) return new TalkMemory(hideOldMemories((holder[MEMORY_KEY] ??= new MemoryTalkMemoryStore()), cut));
  return (holder[SERVICE_KEY] ??= new TalkMemory((holder[MEMORY_KEY] ??= new MemoryTalkMemoryStore())));
}

/**
 * 기준 시각(HIDE_BEFORE) 전에 만든 기억은 읽을 때 뺀다 — 목록 · 날짜별 개수 · 하나 읽기 · AI 상태 블록 모두 이 저장소를 지난다(원본은 그대로).
 * 기준이 없으면 저장소 그대로. 규칙 시험: scripts/hidden-before.test.ts
 */
export function hideOldMemories(store: TalkMemoryStore, cut: Date | null): TalkMemoryStore {
  if (!cut) return store;
  const floor = cut.toISOString();
  const later = (from?: string) => (from && from > floor ? from : floor);
  const shown = <T extends { at: string } | null>(row: T) => (row && !visibleAt(row.at, cut) ? null : row);
  return {
    list: (ownerHash, options) => store.list(ownerHash, { ...options, from: later(options.from) }).then((rows) => rows.filter((row) => visibleAt(row.at, cut))),
    times: (ownerHash, from, to) => store.times(ownerHash, later(from), to),
    count: (ownerHash) => store.count(ownerHash),
    get: (ownerHash, path) => store.get(ownerHash, path).then(shown),
    bySource: (ownerHash, sourceMsg) => store.bySource(ownerHash, sourceMsg).then(shown),
    lastArchive: (ownerHash, planKey) => store.lastArchive(ownerHash, planKey).then(shown),
    create: (ownerHash, row) => store.create(ownerHash, row),
    edit: (ownerHash, path, change) => store.get(ownerHash, path).then((row) => (row && visibleAt(row.at, cut) ? store.edit(ownerHash, path, change) : null)),
    remove: (ownerHash, path) => store.get(ownerHash, path).then((row) => (row && visibleAt(row.at, cut) ? store.remove(ownerHash, path) : false)),
    removeTurns: (ownerHash, turns) => store.removeTurns(ownerHash, turns),
    removeOwner: (ownerHash) => store.removeOwner(ownerHash),
  };
}
