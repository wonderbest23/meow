import { getServerSupabase } from "../persistence";
import { MemoryTalkMemoryStore, TalkMemory, talkMemoryEnabled, type TalkMemoryStore } from "./memory";
import { SupabaseTalkMemoryStore } from "./memory-supabase";

/*
 * 기억 저장소를 고르는 한 곳 — /api/talk · /api/talk/memories · /api/talk/history(되돌리기)가 같이 쓴다.
 *   TALK_MEMORY_ENABLED 가 "1" 이 아니거나 운영자가 아니면 null(기억 도구 · 상태 블록 · 길이 모두 없다). 손님에게 여는 것은 약관 검토 뒤.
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
  if (supabase) return new TalkMemory(new SupabaseTalkMemoryStore(supabase), { down: (holder[DOWN_KEY] ??= { until: 0 }) });
  return (holder[SERVICE_KEY] ??= new TalkMemory((holder[MEMORY_KEY] ??= new MemoryTalkMemoryStore())));
}
