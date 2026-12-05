import type { SupabaseClient } from "@supabase/supabase-js";
import { hashIdentityToken, userProjectToken } from "../identity-tokens";
import type { WorkNotice } from "../notify-work/content";
import { bubbleCount, unreadOf, type RoomFields } from "./room-fields";

/*
 * 알림의 방 칸 찾기 — 작업 번호(알림 자리 work:{runId})로 그 일을 띄운 대화의 일 카드(kind "work" · runId)를 찾고,
 * 그 대화(talk_threads)의 읽은 번호 · 마지막 번호로 방 칸을 채운다. 못 찾으면 null(방 칸 없이 지금처럼).
 * 방 = 대화의 plan_key, 번호 = 그 대화의 마지막 말 번호(알림이 가리키는 새 소식), 말풍선 = 그 말의 화면 나누기.
 */
const RUN = /^work:([A-Za-z0-9_-]{1,80})$/;
export const runIdOfSlot = (slot: string): string | null => RUN.exec(slot)?.[1] ?? null;

export function roomResolver(db: SupabaseClient) {
  return async (userId: string, notice: WorkNotice): Promise<RoomFields | null> => {
    const runId = runIdOfSlot(notice.slot);
    if (!runId) return null;
    const ownerHash = hashIdentityToken(userProjectToken(userId));
    const card = await db.from("talk_messages").select("thread_id").eq("owner_hash", ownerHash).contains("cards", [{ kind: "work", runId }]).order("seq", { ascending: false }).limit(1).maybeSingle();
    if (card.error || !card.data) return null;
    const threadId = (card.data as { thread_id: string }).thread_id;
    const thread = await db.from("talk_threads").select("plan_key,read_seq,last_seq").eq("id", threadId).eq("owner_hash", ownerHash).maybeSingle();
    if (thread.error || !thread.data) return null;
    const row = thread.data as { plan_key: string; read_seq: number; last_seq: number };
    const last = await db.from("talk_messages").select("text").eq("thread_id", threadId).eq("seq", row.last_seq).maybeSingle();
    const lastSeq = Number(row.last_seq) || 0, readSeq = Number(row.read_seq) || 0;
    return { roomId: row.plan_key, seq: lastSeq, readSeq, unread: unreadOf(lastSeq, readSeq), bubbles: bubbleCount(String((last.data as { text?: string } | null)?.text ?? "")) };
  };
}
