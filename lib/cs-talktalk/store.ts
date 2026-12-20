import type { SupabaseClient } from "@supabase/supabase-js";
import type { Envelope } from "../agent/vault-sealed/crypto";
import { getServerSupabase } from "../persistence";
import { TALKTALK_LIMITS } from "./config";
import type { Age, AiChoice, InboundPatch, MessageDir } from "./events";

/*
 * 네이버 톡톡 문의 저장 — 표 셋(supabase/migrations/*_cs_talktalk.sql). 모두 RLS 켬 · service_role 만.
 *   talktalk_connections  홈페이지마다 하나: 받는 주소 열쇠(해시 · 다시 보여 줄 봉인 사본) · 보내기 키(봉인) · 키 상태 · 마지막으로 받은 때
 *   talktalk_threads      손님(톡톡 사용자 값)마다 하나: 나이 · 안내 보낸 때 · 거절 · 받은 때 · 답한 때 + AI 초안 칸(rev 로 겹침 막기)
 *   talktalk_messages     말 하나하나(받은 말 · 보낸 답 · 상담사 답 · 안내 · 거절 확인). 대화마다 최근 200개만 둔다.
 * 홈페이지가 지워지거나 연결을 끊으면 함께 지워진다(외래 키 cascade). 보관 기간은 lib/landing/lead-retention.ts 가 문의와 같게 지운다.
 * 받는 쪽(inbound)은 초안 칸을 건드리지 않고 rev 도 올리지 않는다 — 초안을 쓰는 중에 손님 말이 와도 초안 저장이 막히지 않는다.
 * 데이터베이스가 없는 미리보기 · 시험은 같은 모양의 메모리 저장을 쓴다.
 */
export type KeyState = "none" | "ok" | "invalid";
export type TalkConnection = {
  id: string; siteId: string; tokenHash: string; tokenSealed: Envelope; keySealed: Envelope | null; keyState: KeyState;
  lastEventAt: string | null; createdAt: string; updatedAt: string;
};
export type DraftStatus = "none" | "drafting" | "ready" | "failed" | "skipped";
export type TalkThread = {
  id: string; connectionId: string; siteId: string; user: string;
  age: Age; noticeAt: string | null; aiChoice: AiChoice;
  lastInAt: string | null; lastOutAt: string | null; answeredAt: string | null; lastText: string | null;
  draftStatus: DraftStatus; draft: string | null; need: "none" | "owner"; reasons: string[]; unknown: string[]; model: string | null;
  draftUpTo: string | null; attempts: number; regenerations: number; leaseUntil: string | null; errorCode: string | null; draftedAt: string | null;
  sentAt: string | null; sentEdited: boolean | null;
  rev: number; createdAt: string; updatedAt: string;
};
export type TalkMessage = { id: string; threadId: string; seq: number; dir: MessageDir; text: string; aiOk: boolean; createdAt: string };
export type DraftPatch = Partial<Pick<TalkThread, "draftStatus" | "draft" | "need" | "reasons" | "unknown" | "model" | "draftUpTo" | "attempts" | "regenerations" | "leaseUntil" | "errorCode" | "draftedAt">>;
export type ConnectionPatch = Partial<Pick<TalkConnection, "keySealed" | "keyState" | "lastEventAt">>;
/** 사장님이 한 일 — 보낸 답 · 처리 완료(rev 를 보지 않는다) */
export type OwnerPatch = Partial<Pick<TalkThread, "answeredAt" | "lastOutAt" | "sentAt" | "sentEdited">>;

export type TalkStore = {
  createConnection(row: { siteId: string; tokenHash: string; tokenSealed: Envelope }, now: number): Promise<TalkConnection>;
  connectionBySite(siteId: string): Promise<TalkConnection | null>;
  connectionByToken(tokenHash: string): Promise<TalkConnection | null>;
  updateConnection(id: string, patch: ConnectionPatch, now: number): Promise<TalkConnection | null>;
  deleteConnection(id: string): Promise<void>;
  ensureThread(connectionId: string, siteId: string, user: string, now: number): Promise<TalkThread>;
  threadByUser(connectionId: string, user: string): Promise<TalkThread | null>;
  threadById(threadId: string, siteId: string): Promise<TalkThread | null>;
  patchInbound(threadId: string, patch: InboundPatch, now: number): Promise<void>;
  patchOwner(threadId: string, siteId: string, patch: OwnerPatch, now: number): Promise<TalkThread | null>;
  /** rev 가 그대로일 때만 바꾼다(아니면 null — 다른 요청이 먼저 바꿨다) */
  updateDraft(row: Pick<TalkThread, "id" | "siteId" | "rev">, patch: DraftPatch, now: number): Promise<TalkThread | null>;
  addMessage(threadId: string, message: { dir: MessageDir; text: string; aiOk: boolean }, now: number): Promise<TalkMessage>;
  /** 오래된 것부터 — 마지막 limit 개 */
  listMessages(threadId: string, limit?: number): Promise<TalkMessage[]>;
  /** 받은 말이 한 번이라도 있는 대화만, 최근 순 */
  listThreads(siteIds: readonly string[], limit?: number): Promise<TalkThread[]>;
};

const iso = (now: number) => new Date(now).toISOString();
const newThread = (id: string, connectionId: string, siteId: string, user: string, now: number): TalkThread => ({
  id, connectionId, siteId, user, age: "unknown", noticeAt: null, aiChoice: "notice", lastInAt: null, lastOutAt: null, answeredAt: null, lastText: null,
  draftStatus: "none", draft: null, need: "none", reasons: [], unknown: [], model: null, draftUpTo: null, attempts: 0, regenerations: 0, leaseUntil: null, errorCode: null, draftedAt: null,
  sentAt: null, sentEdited: null, rev: 0, createdAt: iso(now), updatedAt: iso(now),
});
const lastActivity = (thread: TalkThread) => [thread.lastInAt, thread.lastOutAt].filter((value): value is string => Boolean(value)).sort().at(-1) ?? thread.createdAt;

/* ---------- 메모리 저장(미리보기 · 시험) ---------- */
type Memory = { connections: Map<string, TalkConnection>; threads: Map<string, TalkThread>; messages: Map<string, TalkMessage[]>; seq: number };
declare global {
  var __csTalktalkStore: Memory | undefined;
}
export const emptyTalkMemory = (): Memory => ({ connections: new Map(), threads: new Map(), messages: new Map(), seq: 0 });

export function memoryTalkStore(memory: Memory = emptyTalkMemory()): TalkStore & { memory: Memory } {
  const copy = <T>(value: T): T => structuredClone(value);
  const findThread = (connectionId: string, user: string) => [...memory.threads.values()].find((thread) => thread.connectionId === connectionId && thread.user === user) ?? null;
  return {
    memory,
    async createConnection(row, now) {
      const existing = [...memory.connections.values()].find((item) => item.siteId === row.siteId);
      if (existing) return copy(existing);
      const next: TalkConnection = { id: crypto.randomUUID(), siteId: row.siteId, tokenHash: row.tokenHash, tokenSealed: row.tokenSealed, keySealed: null, keyState: "none", lastEventAt: null, createdAt: iso(now), updatedAt: iso(now) };
      memory.connections.set(next.id, next);
      return copy(next);
    },
    async connectionBySite(siteId) { const found = [...memory.connections.values()].find((item) => item.siteId === siteId); return found ? copy(found) : null; },
    async connectionByToken(tokenHash) { const found = [...memory.connections.values()].find((item) => item.tokenHash === tokenHash); return found ? copy(found) : null; },
    async updateConnection(id, patch, now) {
      const current = memory.connections.get(id);
      if (!current) return null;
      const next = { ...current, ...patch, updatedAt: iso(now) };
      memory.connections.set(id, next);
      return copy(next);
    },
    async deleteConnection(id) {
      memory.connections.delete(id);
      for (const thread of [...memory.threads.values()]) if (thread.connectionId === id) { memory.threads.delete(thread.id); memory.messages.delete(thread.id); }
    },
    async ensureThread(connectionId, siteId, user, now) {
      const found = findThread(connectionId, user);
      if (found) return copy(found);
      const next = newThread(crypto.randomUUID(), connectionId, siteId, user, now);
      memory.threads.set(next.id, next);
      return copy(next);
    },
    async threadByUser(connectionId, user) { const found = findThread(connectionId, user); return found ? copy(found) : null; },
    async threadById(threadId, siteId) { const found = memory.threads.get(threadId); return found && found.siteId === siteId ? copy(found) : null; },
    async patchInbound(threadId, patch, now) {
      const current = memory.threads.get(threadId);
      if (current) memory.threads.set(threadId, { ...current, ...patch, updatedAt: iso(now) });
    },
    async patchOwner(threadId, siteId, patch, now) {
      const current = memory.threads.get(threadId);
      if (!current || current.siteId !== siteId) return null;
      const next = { ...current, ...patch, updatedAt: iso(now) };
      memory.threads.set(threadId, next);
      return copy(next);
    },
    async updateDraft(row, patch, now) {
      const current = memory.threads.get(row.id);
      if (!current || current.siteId !== row.siteId || current.rev !== row.rev) return null;
      const next = { ...current, ...patch, rev: current.rev + 1, updatedAt: iso(now) };
      memory.threads.set(row.id, next);
      return copy(next);
    },
    async addMessage(threadId, message, now) {
      memory.seq += 1;
      const next: TalkMessage = { id: crypto.randomUUID(), threadId, seq: memory.seq, dir: message.dir, text: message.text, aiOk: message.aiOk, createdAt: iso(now) };
      const list = [...(memory.messages.get(threadId) ?? []), next].slice(-TALKTALK_LIMITS.messagesPerThread);
      memory.messages.set(threadId, list);
      return copy(next);
    },
    async listMessages(threadId, limit = TALKTALK_LIMITS.messagesPerThread) { return copy((memory.messages.get(threadId) ?? []).slice(-limit)); },
    async listThreads(siteIds, limit = 300) {
      const ids = new Set(siteIds);
      return copy([...memory.threads.values()].filter((thread) => ids.has(thread.siteId) && thread.lastInAt).sort((a, b) => lastActivity(b).localeCompare(lastActivity(a))).slice(0, limit));
    },
  };
}

/* ---------- 데이터베이스 ---------- */
const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const text = (value: unknown) => (typeof value === "string" ? value : null);
function connectionOf(data: Record<string, unknown>): TalkConnection {
  return {
    id: data.id as string, siteId: data.site_id as string, tokenHash: data.token_hash as string, tokenSealed: data.token_sealed as Envelope,
    keySealed: (data.key_sealed as Envelope | null) ?? null, keyState: data.key_state === "ok" || data.key_state === "invalid" ? data.key_state : "none",
    lastEventAt: text(data.last_event_at), createdAt: data.created_at as string, updatedAt: data.updated_at as string,
  };
}
function threadOf(data: Record<string, unknown>): TalkThread {
  const age = data.age === "under14" || data.age === "ok" ? data.age : "unknown";
  const status = ["drafting", "ready", "failed", "skipped"].includes(data.draft_status as string) ? data.draft_status as DraftStatus : "none";
  return {
    id: data.id as string, connectionId: data.connection_id as string, siteId: data.site_id as string, user: data.talk_user as string,
    age, noticeAt: text(data.notice_at), aiChoice: data.ai_choice === "refused" ? "refused" : "notice",
    lastInAt: text(data.last_in_at), lastOutAt: text(data.last_out_at), answeredAt: text(data.answered_at), lastText: text(data.last_text),
    draftStatus: status, draft: text(data.draft), need: data.need === "owner" ? "owner" : "none", reasons: list(data.reasons), unknown: list(data.unknown), model: text(data.model),
    draftUpTo: text(data.draft_up_to), attempts: Number(data.attempts ?? 0), regenerations: Number(data.regenerations ?? 0), leaseUntil: text(data.lease_until),
    errorCode: text(data.error_code), draftedAt: text(data.drafted_at), sentAt: text(data.sent_at), sentEdited: typeof data.sent_edited === "boolean" ? data.sent_edited : null,
    rev: Number(data.rev ?? 0), createdAt: data.created_at as string, updatedAt: data.updated_at as string,
  };
}
function messageOf(data: Record<string, unknown>): TalkMessage {
  return { id: data.id as string, threadId: data.thread_id as string, seq: Number(data.seq ?? 0), dir: data.dir as MessageDir, text: (data.body as string) ?? "", aiOk: data.ai_ok === true, createdAt: data.created_at as string };
}
const columns = <T extends Record<string, unknown>>(patch: T, map: Record<keyof T & string, string>) => {
  const out: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(map)) if (key in patch) out[column] = patch[key as keyof T];
  return out;
};
const INBOUND: Record<keyof InboundPatch, string> = { age: "age", noticeAt: "notice_at", aiChoice: "ai_choice", lastInAt: "last_in_at", lastText: "last_text", lastOutAt: "last_out_at", answeredAt: "answered_at" };
const OWNER: Record<keyof OwnerPatch, string> = { answeredAt: "answered_at", lastOutAt: "last_out_at", sentAt: "sent_at", sentEdited: "sent_edited" };
const DRAFT: Record<keyof DraftPatch, string> = { draftStatus: "draft_status", draft: "draft", need: "need", reasons: "reasons", unknown: "unknown", model: "model", draftUpTo: "draft_up_to", attempts: "attempts", regenerations: "regenerations", leaseUntil: "lease_until", errorCode: "error_code", draftedAt: "drafted_at" };
const CONNECTION: Record<keyof ConnectionPatch, string> = { keySealed: "key_sealed", keyState: "key_state", lastEventAt: "last_event_at" };
const fail = (): never => { throw new Error("CS_TALKTALK_STORE"); };

export function databaseTalkStore(db: SupabaseClient): TalkStore {
  const one = async (query: PromiseLike<{ data: unknown; error: unknown }>) => { const { data, error } = await query; if (error) fail(); return data as Record<string, unknown> | null; };
  return {
    async createConnection(row, now) {
      const { error } = await db.from("talktalk_connections").upsert({ site_id: row.siteId, token_hash: row.tokenHash, token_sealed: row.tokenSealed, created_at: iso(now), updated_at: iso(now) }, { onConflict: "site_id", ignoreDuplicates: true });
      if (error) fail();
      const data = await one(db.from("talktalk_connections").select("*").eq("site_id", row.siteId).maybeSingle());
      return data ? connectionOf(data) : fail();
    },
    async connectionBySite(siteId) { const data = await one(db.from("talktalk_connections").select("*").eq("site_id", siteId).maybeSingle()); return data ? connectionOf(data) : null; },
    async connectionByToken(tokenHash) { const data = await one(db.from("talktalk_connections").select("*").eq("token_hash", tokenHash).maybeSingle()); return data ? connectionOf(data) : null; },
    async updateConnection(id, patch, now) {
      const { data, error } = await db.from("talktalk_connections").update({ ...columns(patch, CONNECTION), updated_at: iso(now) }).eq("id", id).select("*");
      if (error) fail();
      return data?.length ? connectionOf(data[0]) : null;
    },
    async deleteConnection(id) { const { error } = await db.from("talktalk_connections").delete().eq("id", id); if (error) fail(); },
    async ensureThread(connectionId, siteId, user, now) {
      const { error } = await db.from("talktalk_threads").upsert({ connection_id: connectionId, site_id: siteId, talk_user: user, created_at: iso(now), updated_at: iso(now) }, { onConflict: "connection_id,talk_user", ignoreDuplicates: true });
      if (error) fail();
      const data = await one(db.from("talktalk_threads").select("*").eq("connection_id", connectionId).eq("talk_user", user).maybeSingle());
      return data ? threadOf(data) : fail();
    },
    async threadByUser(connectionId, user) { const data = await one(db.from("talktalk_threads").select("*").eq("connection_id", connectionId).eq("talk_user", user).maybeSingle()); return data ? threadOf(data) : null; },
    async threadById(threadId, siteId) { const data = await one(db.from("talktalk_threads").select("*").eq("id", threadId).eq("site_id", siteId).maybeSingle()); return data ? threadOf(data) : null; },
    async patchInbound(threadId, patch, now) {
      const { error } = await db.from("talktalk_threads").update({ ...columns(patch, INBOUND), updated_at: iso(now) }).eq("id", threadId);
      if (error) fail();
    },
    async patchOwner(threadId, siteId, patch, now) {
      const { data, error } = await db.from("talktalk_threads").update({ ...columns(patch, OWNER), updated_at: iso(now) }).eq("id", threadId).eq("site_id", siteId).select("*");
      if (error) fail();
      return data?.length ? threadOf(data[0]) : null;
    },
    async updateDraft(row, patch, now) {
      const { data, error } = await db.from("talktalk_threads").update({ ...columns(patch, DRAFT), rev: row.rev + 1, updated_at: iso(now) }).eq("id", row.id).eq("site_id", row.siteId).eq("rev", row.rev).select("*");
      if (error) fail();
      return data?.length ? threadOf(data[0]) : null;
    },
    async addMessage(threadId, message, now) {
      const data = await one(db.from("talktalk_messages").insert({ thread_id: threadId, dir: message.dir, body: message.text, ai_ok: message.aiOk, created_at: iso(now) }).select("*").single());
      // 대화마다 최근 것만 둔다 — 넘친 옛 말은 지운다(실패해도 받은 말은 적혔다)
      const old = await db.from("talktalk_messages").select("seq").eq("thread_id", threadId).order("seq", { ascending: false }).range(TALKTALK_LIMITS.messagesPerThread, TALKTALK_LIMITS.messagesPerThread);
      const cut = (old.data?.[0] as { seq?: number } | undefined)?.seq;
      if (typeof cut === "number") await db.from("talktalk_messages").delete().eq("thread_id", threadId).lte("seq", cut);
      return data ? messageOf(data) : fail();
    },
    async listMessages(threadId, limit = TALKTALK_LIMITS.messagesPerThread) {
      const { data, error } = await db.from("talktalk_messages").select("*").eq("thread_id", threadId).order("seq", { ascending: false }).limit(limit);
      if (error) fail();
      return (data ?? []).map((row) => messageOf(row as Record<string, unknown>)).reverse();
    },
    async listThreads(siteIds, limit = 300) {
      if (!siteIds.length) return [];
      const { data, error } = await db.from("talktalk_threads").select("*").in("site_id", [...siteIds]).not("last_in_at", "is", null).order("updated_at", { ascending: false }).limit(limit);
      if (error) fail();
      return (data ?? []).map((row) => threadOf(row as Record<string, unknown>)).sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));
    },
  };
}

export function defaultTalkStore(): TalkStore {
  const db = getServerSupabase();
  if (db) return databaseTalkStore(db);
  globalThis.__csTalktalkStore ??= emptyTalkMemory();
  return memoryTalkStore(globalThis.__csTalktalkStore);
}
