import type { SupabaseClient } from "@supabase/supabase-js";
import type { TalkHistoryChange, TalkHistoryHit, TalkHistoryPut, TalkHistoryRow, TalkHistoryStore, TalkPage, TalkPostedQuery, TalkRewind, TalkSearchQuery } from "./history";
import { TALK_SEQ_LIMIT, type TalkPageQuery } from "./seq";

/*
 * 자율 채팅 대화 기록 — 운영 저장소(표 talk_threads · talk_messages, 마이그레이션 20261205130000_talk_history.sql). 서비스 역할 클라이언트만.
 * 모든 질의에 owner_hash 를 건다(남의 대화 · 남의 말에 닿지 않게). 가리기 · 상한은 이 앞(lib/talk/history.ts TalkHistory)에서 끝난다.
 * 오류는 코드만 실어 던진다(오류 글에는 줄 내용이 섞일 수 있다) — TalkHistory 가 받아 '서버 기록 없이 계속'으로 바꾼다.
 */
const THREADS = "talk_threads", MESSAGES = "talk_messages";
const COLUMNS = "seq,client_msg_id,role,kind,status,text,cards,choices,meta,at";
type DbRow = { seq: number | string; client_msg_id: string; role: TalkHistoryRow["role"]; kind: TalkHistoryRow["kind"]; status: TalkHistoryRow["status"]; text: string; cards: TalkHistoryRow["cards"]; choices: TalkHistoryRow["choices"]; meta: TalkHistoryRow["meta"]; at: string };
type DbError = { code?: string | null } | null;
const fromDb = (row: DbRow): TalkHistoryRow => ({ seq: Number(row.seq), clientMsgId: row.client_msg_id, role: row.role, kind: row.kind, status: row.status, text: row.text ?? "", cards: row.cards ?? null, choices: row.choices ?? null, meta: row.meta ?? null, at: row.at });
const fail = (what: string, error: DbError) => Object.assign(new Error(`대화 기록: ${what}에 실패했어요`), { code: error?.code ?? "unknown" });
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);
/** LIKE 무늬 — 손님이 쓴 % _ \ 는 글자 그대로(앞에 \). PostgREST 는 * 를 % 로 읽으니 * 자리도 아무 글자로 두고, 맞춰 보기는 TalkHistory.search 가 화면 글에서 다시 한다 */
export const talkLikePattern = (text: string) => `%${text.split("*").map((part) => part.replace(/[\\%_]/g, (hit) => `\\${hit}`)).join("%")}%`;

export class SupabaseTalkHistoryStore implements TalkHistoryStore {
  /** 한 요청 안에서 같은 대화를 여러 번 찾지 않게 */
  private threads = new Map<string, string>();
  constructor(private readonly client: SupabaseClient) {}

  private async threadOf(ownerHash: string, planKey: string, create: boolean): Promise<{ id: string; read_seq: number; last_seq: number } | null> {
    const found = await this.client.from(THREADS).select("id,read_seq,last_seq").eq("owner_hash", ownerHash).eq("plan_key", planKey).maybeSingle();
    if (found.error) throw fail("대화 찾기", found.error);
    if (found.data || !create) { if (found.data) this.threads.set(`${ownerHash}:${planKey}`, found.data.id as string); return found.data as { id: string; read_seq: number; last_seq: number } | null; }
    const made = await this.client.from(THREADS).upsert({ owner_hash: ownerHash, plan_key: planKey }, { onConflict: "owner_hash,plan_key", ignoreDuplicates: true });
    if (made.error) throw fail("대화 만들기", made.error);
    return this.threadOf(ownerHash, planKey, false);
  }
  private async threadId(ownerHash: string, planKey: string, create: boolean) {
    return this.threads.get(`${ownerHash}:${planKey}`) ?? (await this.threadOf(ownerHash, planKey, create))?.id ?? null;
  }
  private async touch(threadId: string, lastSeq?: number) {
    const { error } = await this.client.from(THREADS).update({ updated_at: new Date().toISOString(), ...(lastSeq ? { last_seq: lastSeq } : {}) }).eq("id", threadId);
    if (error) throw fail("대화 시각 적기", error);
  }

  async list(ownerHash: string, planKey: string, after = 0) {
    const thread = await this.threadOf(ownerHash, planKey, false);
    if (!thread) return { rows: [], readSeq: 0, lastSeq: 0 };
    const { data, error } = await this.client.from(MESSAGES).select(COLUMNS).eq("owner_hash", ownerHash).eq("thread_id", thread.id).gt("seq", after).order("seq", { ascending: true }).limit(400);
    if (error) throw fail("읽기", error);
    return { rows: ((data ?? []) as DbRow[]).map(fromDb), readSeq: Number(thread.read_seq) || 0, lastSeq: Number(thread.last_seq) || 0 };
  }
  async put(ownerHash: string, planKey: string, row: TalkHistoryPut) {
    const threadId = await this.threadId(ownerHash, planKey, true);
    if (!threadId) throw fail("대화 만들기", null);
    const inserted = await this.client.from(MESSAGES).upsert({ thread_id: threadId, owner_hash: ownerHash, client_msg_id: row.clientMsgId, role: row.role, kind: row.kind, status: row.status, text: row.text, cards: row.cards, choices: row.choices, meta: row.meta, at: row.at }, { onConflict: "owner_hash,client_msg_id", ignoreDuplicates: true }).select(COLUMNS);
    if (inserted.error) throw fail("넣기", inserted.error);
    const fresh = (inserted.data ?? [])[0] as DbRow | undefined;
    if (fresh) { await this.touch(threadId, Number(fresh.seq)); return { row: fromDb(fresh), created: true }; }
    // 같은 번호가 이미 있다 — 그 줄을 그대로 돌려준다(같은 말을 두 번 보내도 한 줄)
    const existing = await this.client.from(MESSAGES).select(COLUMNS).eq("owner_hash", ownerHash).eq("client_msg_id", row.clientMsgId).maybeSingle();
    if (existing.error || !existing.data) throw fail("읽기", existing.error);
    return { row: fromDb(existing.data as DbRow), created: false };
  }
  async update(ownerHash: string, clientMsgId: string, change: TalkHistoryChange) {
    const { data, error } = await this.client.from(MESSAGES).update({ ...change, updated_at: new Date().toISOString() }).eq("owner_hash", ownerHash).eq("client_msg_id", clientMsgId).select(`${COLUMNS},thread_id`).maybeSingle();
    if (error) throw fail("바꾸기", error);
    if (!data) return null;
    await this.touch((data as { thread_id: string }).thread_id);
    return fromDb(data as DbRow);
  }
  async adopt(ownerHash: string, fromKey: string, toKey: string) {
    if (fromKey === toKey) return;
    const from = await this.threadOf(ownerHash, fromKey, false);
    if (!from) return;
    const to = await this.threadOf(ownerHash, toKey, false);
    if (!to) {
      const { error } = await this.client.from(THREADS).update({ plan_key: toKey, updated_at: new Date().toISOString() }).eq("owner_hash", ownerHash).eq("id", from.id);
      if (error) throw fail("대화 옮기기", error);
    } else {
      const moved = await this.client.from(MESSAGES).update({ thread_id: to.id }).eq("owner_hash", ownerHash).eq("thread_id", from.id);
      if (moved.error) throw fail("대화 옮기기", moved.error);
      const removed = await this.client.from(THREADS).delete().eq("owner_hash", ownerHash).eq("id", from.id);
      if (removed.error) throw fail("대화 옮기기", removed.error);
      await this.touch(to.id, Math.max(Number(to.last_seq) || 0, Number(from.last_seq) || 0));
    }
    this.threads.clear();
  }
  async rewind(ownerHash: string, planKey: string, clientMsgId: string) {
    const threadId = await this.threadId(ownerHash, planKey, false);
    if (!threadId) return 0;
    const target = await this.client.from(MESSAGES).select("seq").eq("owner_hash", ownerHash).eq("thread_id", threadId).eq("client_msg_id", clientMsgId).maybeSingle();
    if (target.error) throw fail("되돌리기", target.error);
    if (!target.data) return 0;
    const { data, error } = await this.client.from(MESSAGES).delete().eq("owner_hash", ownerHash).eq("thread_id", threadId).gt("seq", Number((target.data as { seq: number }).seq)).select("seq");
    if (error) throw fail("되돌리기", error);
    return data?.length ?? 0;
  }
  async clear(ownerHash: string, planKey: string, keepBefore?: Date | null) {
    const threadId = await this.threadId(ownerHash, planKey, false);
    if (!threadId) return 0;
    const all = this.client.from(MESSAGES).delete({ count: "exact" }).eq("owner_hash", ownerHash).eq("thread_id", threadId);
    // 숨긴 말(기준 전)은 남긴다 — 남은 말이 있으면 대화 줄도 남긴다(lib/visibility/hidden-before.ts)
    const messages = await (keepBefore ? all.gte("at", keepBefore.toISOString()) : all);
    if (messages.error) throw fail("지우기", messages.error);
    if (keepBefore) {
      const left = await this.client.from(MESSAGES).select("seq").eq("owner_hash", ownerHash).eq("thread_id", threadId).limit(1);
      if (left.error) throw fail("지우기", left.error);
      if ((left.data ?? []).length) { this.threads.delete(`${ownerHash}:${planKey}`); return messages.count ?? 0; }
    }
    const thread = await this.client.from(THREADS).delete().eq("owner_hash", ownerHash).eq("id", threadId);
    if (thread.error) throw fail("지우기", thread.error);
    this.threads.delete(`${ownerHash}:${planKey}`);
    return messages.count ?? 0;
  }
  async markRead(ownerHash: string, planKey: string, seq: number) {
    const { error } = await this.client.from(THREADS).update({ read_seq: seq }).eq("owner_hash", ownerHash).eq("plan_key", planKey).lt("read_seq", seq).gte("last_seq", seq);
    if (error) throw fail("읽음 적기", error);
  }
  async trim(ownerHash: string, planKey: string, keep: number) {
    const threadId = await this.threadId(ownerHash, planKey, false);
    if (!threadId) return 0;
    const edge = await this.client.from(MESSAGES).select("seq").eq("thread_id", threadId).order("seq", { ascending: false }).range(keep, keep);
    if (edge.error) throw fail("상한 맞추기", edge.error);
    const cut = (edge.data ?? [])[0] as { seq: number } | undefined;
    if (!cut) return 0;
    const { error, count } = await this.client.from(MESSAGES).delete({ count: "exact" }).eq("owner_hash", ownerHash).eq("thread_id", threadId).lte("seq", Number(cut.seq));
    if (error) throw fail("상한 맞추기", error);
    return count ?? 0;
  }
  async prune(before: Date) {
    const { error, count } = await this.client.from(THREADS).delete({ count: "exact" }).lt("updated_at", before.toISOString());
    if (error) throw fail("오래된 대화 지우기", error);
    return count ?? 0;
  }
  async removeOwner(ownerHash: string, keepBefore?: Date | null) {
    if (!keepBefore) return removeTalkHistoryRows(this.client, ownerHash);
    // '대화 기록 지우기' — 숨긴 말(기준 전)은 남기고, 말이 하나도 남지 않은 대화 줄만 지운다
    const messages = await this.client.from(MESSAGES).delete({ count: "exact" }).eq("owner_hash", ownerHash).gte("at", keepBefore.toISOString());
    if (messages.error) throw fail("모두 지우기", messages.error);
    const left = await this.client.from(MESSAGES).select("thread_id").eq("owner_hash", ownerHash).limit(5000);
    if (left.error) throw fail("모두 지우기", left.error);
    const keep = [...new Set(((left.data ?? []) as Array<{ thread_id: string }>).map((row) => row.thread_id))];
    const threads = this.client.from(THREADS).delete({ count: "exact" }).eq("owner_hash", ownerHash);
    const removed = await (keep.length ? threads.not("id", "in", `(${keep.join(",")})`) : threads);
    if (removed.error) throw fail("모두 지우기", removed.error);
    this.threads.clear();
    return (messages.count ?? 0) + (removed.count ?? 0);
  }

  /* ── 찾기 · 다른 화면 결과 알림 — 계정(owner_hash)을 먼저 건다(표의 유일 색인 owner_hash · client_msg_id 가 이 계정 줄로 좁힌다). 새 색인 없음 ── */
  private async withPlanKeys(ownerHash: string, rows: Array<DbRow & { thread_id: string }>): Promise<TalkHistoryHit[]> {
    const ids = [...new Set(rows.map((row) => row.thread_id))];
    if (!ids.length) return [];
    const threads = await this.client.from(THREADS).select("id,plan_key").eq("owner_hash", ownerHash).in("id", ids);
    if (threads.error) throw fail("대화 찾기", threads.error);
    const keys = new Map(((threads.data ?? []) as Array<{ id: string; plan_key: string }>).map((row) => [row.id, row.plan_key]));
    // 대화 줄이 없으면(그 사이 지워짐) 그 말도 뺀다
    return rows.flatMap((row) => (keys.has(row.thread_id) ? [{ ...fromDb(row), planKey: keys.get(row.thread_id)! }] : []));
  }
  async search(ownerHash: string, query: TalkSearchQuery) {
    const base = this.client.from(MESSAGES).select(`${COLUMNS},thread_id`).eq("owner_hash", ownerHash).neq("kind", "report").neq("status", "sending").ilike("text", talkLikePattern(query.text));
    const { data, error } = await (query.since ? base.gte("at", query.since.toISOString()) : base).order("at", { ascending: false }).order("seq", { ascending: false }).limit(query.limit);
    if (error) throw fail("찾기", error);
    return this.withPlanKeys(ownerHash, (data ?? []) as Array<DbRow & { thread_id: string }>);
  }
  async posted(ownerHash: string, query: TalkPostedQuery) {
    const after = query.since && query.since > query.after ? query.since : query.after;
    const { data, error } = await this.client.from(MESSAGES).select(`${COLUMNS},thread_id`).eq("owner_hash", ownerHash).eq("role", "assistant").eq("kind", "server").like("client_msg_id", talkLikePattern(query.prefix).slice(1)).gt("at", after.toISOString()).order("at", { ascending: true }).limit(query.limit);
    if (error) throw fail("새 결과 읽기", error);
    return this.withPlanKeys(ownerHash, (data ?? []) as Array<DbRow & { thread_id: string }>);
  }

  /* ── 번호 · 이어 받기(lib/talk/seq.ts) — TALK_SEQ_ENABLED 일 때만 불린다. log_epoch · rewind_floor_seq 칸은 20261207171000_talk_seq.sql ── */
  async find(ownerHash: string, clientMsgId: string) {
    const { data, error } = await this.client.from(MESSAGES).select(`${COLUMNS},thread_id`).eq("owner_hash", ownerHash).eq("client_msg_id", clientMsgId).maybeSingle();
    if (error) throw fail("찾기", error);
    if (!data) return null;
    const row = data as DbRow & { thread_id: string };
    const prev = await this.client.from(MESSAGES).select("seq").eq("owner_hash", ownerHash).eq("thread_id", row.thread_id).lt("seq", Number(row.seq)).order("seq", { ascending: false }).limit(1);
    if (prev.error) throw fail("앞 번호 찾기", prev.error);
    return { row: fromDb(row), prevSeq: Number(((prev.data ?? [])[0] as { seq?: number } | undefined)?.seq) || 0 };
  }
  async page(ownerHash: string, planKey: string, query: TalkPageQuery): Promise<TalkPage> {
    const found = await this.client.from(THREADS).select("id,read_seq,last_seq,log_epoch,rewind_floor_seq").eq("owner_hash", ownerHash).eq("plan_key", planKey).maybeSingle();
    if (found.error) throw fail("대화 찾기", found.error);
    const thread = found.data as { id: string; read_seq: number; last_seq: number; log_epoch: number; rewind_floor_seq: number } | null;
    if (!thread) return { rows: [], readSeq: 0, lastSeq: 0, headSeq: 0, hasMore: false, logEpoch: 1, rewindFloorSeq: 0 };
    const limit = query.limit ?? TALK_SEQ_LIMIT * 4;
    const base = this.client.from(MESSAGES).select(COLUMNS).eq("owner_hash", ownerHash).eq("thread_id", thread.id);
    const older = query.beforeSeq !== undefined;
    const listed = await (older ? base.lt("seq", query.beforeSeq!).order("seq", { ascending: false }) : base.gt("seq", query.afterSeq ?? 0).order("seq", { ascending: true })).limit(limit + 1);
    if (listed.error) throw fail("읽기", listed.error);
    const got = (listed.data ?? []) as DbRow[];
    const rows = got.slice(0, limit).map(fromDb);
    if (older) rows.reverse();
    const head = await this.client.from(MESSAGES).select("seq").eq("owner_hash", ownerHash).eq("thread_id", thread.id).order("seq", { ascending: false }).limit(1);
    if (head.error) throw fail("머리 번호", head.error);
    return { rows, readSeq: Number(thread.read_seq) || 0, lastSeq: Number(thread.last_seq) || 0, headSeq: Number(((head.data ?? [])[0] as { seq?: number } | undefined)?.seq) || 0, hasMore: got.length > limit, logEpoch: Number(thread.log_epoch) || 1, rewindFloorSeq: Number(thread.rewind_floor_seq) || 0 };
  }
  async rewindTo(ownerHash: string, planKey: string, clientMsgId: string, staleAfter: Date): Promise<TalkRewind> {
    const found = await this.client.from(THREADS).select("id,log_epoch").eq("owner_hash", ownerHash).eq("plan_key", planKey).maybeSingle();
    if (found.error) throw fail("대화 찾기", found.error);
    const thread = found.data as { id: string; log_epoch: number } | null;
    if (!thread) return { ok: false, code: "conflict" };
    const busy = await this.client.from(MESSAGES).select("seq").eq("owner_hash", ownerHash).eq("thread_id", thread.id).eq("role", "assistant").eq("status", "sending").gt("at", staleAfter.toISOString()).limit(1);
    if (busy.error) throw fail("되돌리기", busy.error);
    if ((busy.data ?? []).length) return { ok: false, code: "rewind_in_progress" };
    const target = await this.client.from(MESSAGES).select("seq").eq("owner_hash", ownerHash).eq("thread_id", thread.id).eq("client_msg_id", clientMsgId).maybeSingle();
    if (target.error) throw fail("되돌리기", target.error);
    if (!target.data) return { ok: false, code: "conflict" };
    const floor = Number((target.data as { seq: number }).seq);
    const removed = await this.client.from(MESSAGES).delete().eq("owner_hash", ownerHash).eq("thread_id", thread.id).gt("seq", floor).select("seq");
    if (removed.error) throw fail("되돌리기", removed.error);
    const marked = await this.client.from(THREADS).update({ log_epoch: (Number(thread.log_epoch) || 1) + 1, rewind_floor_seq: floor, updated_at: new Date().toISOString() }).eq("owner_hash", ownerHash).eq("id", thread.id);
    if (marked.error) throw fail("되돌리기 번호", marked.error);
    return { ok: true, removed: removed.data?.length ?? 0 };
  }
}

/**
 * 회원 탈퇴 — 그 계정의 말 · 대화를 지운다(lib/account-delete.ts 가 부른다). 표가 없으면(적용 전) 0줄.
 * 그 밖의 DB 오류는 던진다 — 탈퇴가 '완료'라고 답하지 않게(account-delete.ts 와 같은 규칙). 규칙 시험: scripts/talk-history.test.ts
 */
export async function removeTalkHistoryRows(db: Pick<SupabaseClient, "from">, ownerHash: string): Promise<number> {
  let removed = 0;
  for (const table of [MESSAGES, THREADS]) {
    const result = await db.from(table).delete({ count: "exact" }).eq("owner_hash", ownerHash);
    if (result.error && !MISSING_TABLE.has(result.error.code ?? "")) throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${table}`), { cause: result.error });
    removed += result.error ? 0 : result.count ?? 0;
  }
  return removed;
}
