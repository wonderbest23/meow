import { getServerSupabase } from "../persistence";
import { MemoryTalkHistoryStore, TalkHistory, talkHistoryEnabled, type TalkHistoryStore } from "./history";
import { SupabaseTalkHistoryStore } from "./history-supabase";
import { hiddenBefore } from "../visibility/hidden-before";

/*
 * 서버 대화 기록을 고르는 한 곳 — /api/talk · /api/talk/history 가 같이 쓴다.
 *   TALK_HISTORY_ENABLED 가 "1" 이 아니면 null(서버에 아무것도 쓰지 않는다 — 지금처럼 기기 저장만).
 *   운영 DB 가 있으면 Supabase 표, 없으면(개발 · 미리보기) 프로세스 메모리 하나.
 * 표가 아직 없으면 TalkHistory 가 null 을 돌려주고 5분 쉰다 — 대화는 그대로 이어진다.
 */
const MEMORY_KEY = "__oneulstartTalkHistoryMemory";
const SERVICE_KEY = "__oneulstartTalkHistoryService";
const DOWN_KEY = "__oneulstartTalkHistoryDown";

export function talkHistoryServer(env: Record<string, string | undefined> = process.env): TalkHistory | null {
  if (!talkHistoryEnabled(env)) return null;
  const supabase = getServerSupabase();
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: TalkHistoryStore; [SERVICE_KEY]?: TalkHistory; [DOWN_KEY]?: { until: number } };
  // 저장소는 요청마다 새로(대화 번호 기억이 요청을 넘지 않게), '표 없음'으로 쉬는 시각은 프로세스에 하나
  // 기준 시각(HIDE_BEFORE) — 대화 기록 읽기 관문이 그 전 말을 뺀다(lib/visibility/hidden-before.ts)
  const hideBefore = hiddenBefore(env);
  if (supabase) return new TalkHistory(new SupabaseTalkHistoryStore(supabase), { down: (holder[DOWN_KEY] ??= { until: 0 }), hideBefore });
  // 메모리 저장소(개발 · 미리보기 · 시험)는 프로세스에 하나 — 기준이 바뀌면 서비스만 새로(저장소는 그대로)
  const cached = holder[SERVICE_KEY];
  if (cached && (cached.hideBefore?.getTime() ?? null) === (hideBefore?.getTime() ?? null)) return cached;
  return (holder[SERVICE_KEY] = new TalkHistory((holder[MEMORY_KEY] ??= new MemoryTalkHistoryStore()), { hideBefore }));
}
