import type { SupabaseClient } from "@supabase/supabase-js";
import type { Envelope } from "../agent/vault-sealed/crypto";
import { getServerSupabase } from "../persistence";
import { KAKAO_LIMITS, KAKAO_NOTICE_VERSION } from "./config";
import type { AiChoice, InboundPatch, MessageDir, MessageState } from "./events";

/*
 * 카카오톡 채널 문의 저장 — 표 셋(supabase/migrations/*_cs_kakao.sql). 모두 RLS 켬 · service_role 만.
 *   kakao_connections  홈페이지마다 하나: 받는 주소 열쇠(해시 · 다시 보여 줄 봉인 사본) · 헤더 비밀 값(해시 · 봉인 사본) · 보내기 키(REST API 키 — 봉인) ·
 *                      키 상태 · 처음 받은 봇 번호(그 뒤 다른 봇의 요청은 받지 않는다) · 마지막으로 받은 때
 *   kakao_threads      손님(botUserKey)마다 하나: 채널 친구인가 · 안내 보낸 때와 그 안내 판(KAKAO_NOTICE_VERSION) · 고르기(none · consented · refused)와 고른 때 · 받은 때 · 답한 때
 *                      + AI 초안 칸(rev 로 겹침 막기) + 보내기 자리(send_lock_until — 한 대화에 보내기는 하나씩)
 *   kakao_messages     말 하나하나(받은 말 · 보낸 답 · 안내 · 동의 · 거절 확인). 대화마다 최근 200개만 둔다 · 말마다 보관 기한(retention.ts).
 *   안내 · 동의 · 거절은 조건부 update(claimNotice · claimConsent · claimRefusal)로만 바꾼다 — 거의 동시에 온 일 둘 중 하나만 싣는다.
 *   보낸 답은 보내기 전에 '보내는 중'으로 먼저 적고(send_id = 사장님의 한 누름) 카카오가 접수하면 task_id 를 남긴다. 이벤트 블록이 우리 스킬로 그 답을 그리러 오면 '보냄',
 *   결과를 모르면 '갔는지 모름', 확실히 안 갔으면 지운다(지우기가 실패하면 '안 감' failed — 화면 · 차례 · 보관에서 없는 것과 같다).
 * 홈페이지가 지워지거나 연결을 끊으면 함께 지워진다(외래 키 cascade). 받는 쪽은 초안 칸을 건드리지 않고 rev 도 올리지 않는다 — 거절을 잡을 때만 초안 칸을 비운다.
 * 데이터베이스가 없는 미리보기 · 시험은 같은 모양의 메모리 저장을 쓴다.
 */
export type KeyState = "none" | "ok" | "invalid";
export type KakaoConnection = {
  id: string; siteId: string; tokenHash: string; tokenSealed: Envelope; secretHash: string; secretSealed: Envelope;
  keySealed: Envelope | null; keyState: KeyState; botId: string | null; lastEventAt: string | null; createdAt: string; updatedAt: string;
};
export type DraftStatus = "none" | "drafting" | "ready" | "failed" | "skipped";
export type KakaoThread = {
  id: string; connectionId: string; siteId: string; user: string;
  friend: boolean; noticeAt: string | null; noticeVersion: string | null; aiChoice: AiChoice; consentAt: string | null; choiceAt: string | null; sendLockUntil: string | null;
  lastInAt: string | null; lastOutAt: string | null; answeredAt: string | null; lastText: string | null;
  draftStatus: DraftStatus; draft: string | null; need: "none" | "owner"; reasons: string[]; unknown: string[]; model: string | null;
  draftUpTo: string | null; attempts: number; regenerations: number; leaseUntil: string | null; errorCode: string | null; draftedAt: string | null;
  sentAt: string | null; sentEdited: boolean | null;
  rev: number; createdAt: string; updatedAt: string;
};
export type KakaoMessage = { id: string; threadId: string; seq: number; dir: MessageDir; text: string; aiOk: boolean; state: MessageState; sendId: string | null; taskId: string | null; createdAt: string };
export type NewMessage = { dir: MessageDir; text: string; aiOk: boolean; state?: MessageState; sendId?: string | null };
export type DraftPatch = Partial<Pick<KakaoThread, "draftStatus" | "draft" | "need" | "reasons" | "unknown" | "model" | "draftUpTo" | "attempts" | "regenerations" | "leaseUntil" | "errorCode" | "draftedAt">>;
export type ConnectionPatch = Partial<Pick<KakaoConnection, "keySealed" | "keyState" | "lastEventAt">>;
export type OwnerPatch = Partial<Pick<KakaoThread, "answeredAt" | "lastOutAt" | "sentAt" | "sentEdited">>;
export type NewConnection = { siteId: string; tokenHash: string; tokenSealed: Envelope; secretHash: string; secretSealed: Envelope };

export type KakaoStore = {
  createConnection(row: NewConnection, now: number): Promise<KakaoConnection>;
  connectionBySite(siteId: string): Promise<KakaoConnection | null>;
  connectionByToken(tokenHash: string): Promise<KakaoConnection | null>;
  updateConnection(id: string, patch: ConnectionPatch, now: number): Promise<KakaoConnection | null>;
  /** 처음 받은 봇 번호 잡기 — 아직 없을 때만(조건부 update). 잡았거나 이미 같은 번호면 true */
  claimBot(id: string, botId: string): Promise<boolean>;
  deleteConnection(id: string): Promise<void>;
  ensureThread(connectionId: string, siteId: string, user: string, now: number): Promise<KakaoThread>;
  threadByUser(connectionId: string, user: string): Promise<KakaoThread | null>;
  threadById(threadId: string, siteId: string): Promise<KakaoThread | null>;
  patchInbound(threadId: string, patch: InboundPatch, now: number): Promise<void>;
  /** 안내 보낸 때 잡기 — 아직 안 보냈고 고르지 않은 대화만. 잡으면 true */
  claimNotice(threadId: string, now: number): Promise<boolean>;
  /** 동의 잡기 — 안내를 보냈고 아직 고르지 않은 대화만. 잡으면 true */
  claimConsent(threadId: string, now: number): Promise<boolean>;
  /** 거절 잡기 — 아직 거절하지 않은 대화만(동의한 뒤에도). 처음 거절로 바꾼 쪽만 true */
  claimRefusal(threadId: string, now: number): Promise<boolean>;
  patchOwner(threadId: string, siteId: string, patch: OwnerPatch, now: number): Promise<KakaoThread | null>;
  /** rev 가 그대로일 때만 바꾼다(아니면 null) */
  updateDraft(row: Pick<KakaoThread, "id" | "siteId" | "rev">, patch: DraftPatch, now: number): Promise<KakaoThread | null>;
  addMessage(threadId: string, message: NewMessage, now: number): Promise<KakaoMessage>;
  /** 이 대화의 말 하나(보낸 답 다시 내주기) */
  messageById(threadId: string, messageId: string): Promise<KakaoMessage | null>;
  /** 지금 상태가 from 중 하나일 때만 바꾼다(조건부). 바꿨으면 true */
  setMessageState(messageId: string, threadId: string, state: MessageState, from: readonly MessageState[]): Promise<boolean>;
  /** 카카오가 접수한 요청 번호(Event API taskId — 발송 결과 조회용) */
  setMessageTask(messageId: string, threadId: string, taskId: string): Promise<void>;
  /** 확실히 안 간 답 — 아직 '보내는 중'일 때만 지운다 */
  deleteSendingMessage(messageId: string, threadId: string): Promise<void>;
  /** 보내기 자리 잡기 — 비었거나 지난 자리만(조건부, 하나만). 잡으면 true */
  claimSend(threadId: string, siteId: string, until: string, now: number): Promise<boolean>;
  releaseSend(threadId: string, until: string): Promise<void>;
  /** 오래된 것부터 — 마지막 limit 개 */
  listMessages(threadId: string, limit?: number): Promise<KakaoMessage[]>;
  /** 받은 말이 한 번이라도 있는 대화만, 최근 순 */
  listThreads(siteIds: readonly string[], limit?: number): Promise<KakaoThread[]>;
};

const iso = (now: number) => new Date(now).toISOString();
const newThread = (id: string, connectionId: string, siteId: string, user: string, now: number): KakaoThread => ({
  id, connectionId, siteId, user, friend: false, noticeAt: null, noticeVersion: null, aiChoice: "none", consentAt: null, choiceAt: null, sendLockUntil: null, lastInAt: null, lastOutAt: null, answeredAt: null, lastText: null,
  draftStatus: "none", draft: null, need: "none", reasons: [], unknown: [], model: null, draftUpTo: null, attempts: 0, regenerations: 0, leaseUntil: null, errorCode: null, draftedAt: null,
  sentAt: null, sentEdited: null, rev: 0, createdAt: iso(now), updatedAt: iso(now),
});
/** 거절을 잡을 때 비우는 초안 칸 — 거절한 대화에 AI 가 쓴 옛 초안을 남기지 않는다(메모리 · 데이터베이스 같은 값 — 대조 #966 2차 a8). rev 는 그대로(받는 쪽은 rev 를 올리지 않는다) */
const REFUSED_DRAFT_MEMORY = { draftStatus: "none", draft: null, need: "none", reasons: [], unknown: [], model: null, errorCode: null } as const satisfies DraftPatch;
const REFUSED_DRAFT_COLUMNS = { draft_status: "none", draft: null, need: "none", reasons: [], unknown: [], model: null, error_code: null } as const;
const lastActivity = (thread: KakaoThread) => [thread.lastInAt, thread.lastOutAt].filter((value): value is string => Boolean(value)).sort().at(-1) ?? thread.createdAt;

/* ---------- 메모리 저장(미리보기 · 시험) ---------- */
type Memory = { connections: Map<string, KakaoConnection>; threads: Map<string, KakaoThread>; messages: Map<string, KakaoMessage[]>; seq: number };
declare global {
  var __csKakaoStore: Memory | undefined;
}
export const emptyKakaoMemory = (): Memory => ({ connections: new Map(), threads: new Map(), messages: new Map(), seq: 0 });

export function memoryKakaoStore(memory: Memory = emptyKakaoMemory()): KakaoStore & { memory: Memory } {
  const copy = <T>(value: T): T => structuredClone(value);
  const findThread = (connectionId: string, user: string) => [...memory.threads.values()].find((thread) => thread.connectionId === connectionId && thread.user === user) ?? null;
  const setThread = (threadId: string, change: (current: KakaoThread) => KakaoThread | null) => {
    const current = memory.threads.get(threadId);
    const next = current ? change(current) : null;
    if (!next) return false;
    memory.threads.set(threadId, next);
    return true;
  };
  return {
    memory,
    async createConnection(row, now) {
      const existing = [...memory.connections.values()].find((item) => item.siteId === row.siteId);
      if (existing) return copy(existing);
      const next: KakaoConnection = { id: crypto.randomUUID(), ...row, keySealed: null, keyState: "none", botId: null, lastEventAt: null, createdAt: iso(now), updatedAt: iso(now) };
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
    async claimBot(id, botId) {
      const current = memory.connections.get(id);
      if (!current) return false;
      if (current.botId) return current.botId === botId;
      memory.connections.set(id, { ...current, botId });
      return true;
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
    async patchInbound(threadId, patch, now) { setThread(threadId, (current) => ({ ...current, ...patch, updatedAt: iso(now) })); },
    async claimNotice(threadId, now) {
      return setThread(threadId, (current) => (current.noticeAt || current.aiChoice !== "none" ? null : { ...current, noticeAt: iso(now), noticeVersion: KAKAO_NOTICE_VERSION, updatedAt: iso(now) }));
    },
    async claimConsent(threadId, now) {
      return setThread(threadId, (current) => (!current.noticeAt || current.aiChoice !== "none" ? null : { ...current, aiChoice: "consented", consentAt: iso(now), choiceAt: iso(now), updatedAt: iso(now) }));
    },
    async claimRefusal(threadId, now) {
      return setThread(threadId, (current) => (current.aiChoice === "refused" ? null : { ...current, aiChoice: "refused", choiceAt: iso(now), ...REFUSED_DRAFT_MEMORY, updatedAt: iso(now) }));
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
      const next: KakaoMessage = { id: crypto.randomUUID(), threadId, seq: memory.seq, dir: message.dir, text: message.text, aiOk: message.aiOk, state: message.state ?? "done", sendId: message.sendId ?? null, taskId: null, createdAt: iso(now) };
      memory.messages.set(threadId, [...(memory.messages.get(threadId) ?? []), next].slice(-KAKAO_LIMITS.messagesPerThread));
      return copy(next);
    },
    async messageById(threadId, messageId) { const found = memory.messages.get(threadId)?.find((item) => item.id === messageId); return found ? copy(found) : null; },
    async setMessageState(messageId, threadId, state, from) {
      const list = memory.messages.get(threadId);
      const found = list?.find((item) => item.id === messageId);
      if (!list || !found || !from.includes(found.state)) return false;
      memory.messages.set(threadId, list.map((item) => (item.id === messageId ? { ...item, state } : item)));
      return true;
    },
    async setMessageTask(messageId, threadId, taskId) {
      const list = memory.messages.get(threadId);
      if (list) memory.messages.set(threadId, list.map((item) => (item.id === messageId ? { ...item, taskId } : item)));
    },
    async deleteSendingMessage(messageId, threadId) {
      const list = memory.messages.get(threadId);
      if (list) memory.messages.set(threadId, list.filter((item) => !(item.id === messageId && item.state === "sending")));
    },
    async claimSend(threadId, siteId, until, now) {
      const current = memory.threads.get(threadId);
      if (!current || current.siteId !== siteId) return false;
      if (current.sendLockUntil && Date.parse(current.sendLockUntil) >= now) return false;
      memory.threads.set(threadId, { ...current, sendLockUntil: until });
      return true;
    },
    async releaseSend(threadId, until) {
      const current = memory.threads.get(threadId);
      if (current && current.sendLockUntil === until) memory.threads.set(threadId, { ...current, sendLockUntil: null });
    },
    async listMessages(threadId, limit = KAKAO_LIMITS.messagesPerThread) { return copy((memory.messages.get(threadId) ?? []).slice(-limit)); },
    async listThreads(siteIds, limit = 300) {
      const ids = new Set(siteIds);
      return copy([...memory.threads.values()].filter((thread) => ids.has(thread.siteId) && thread.lastInAt).sort((a, b) => lastActivity(b).localeCompare(lastActivity(a))).slice(0, limit));
    },
  };
}

/* ---------- 데이터베이스 ---------- */
const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const text = (value: unknown) => (typeof value === "string" ? value : null);
function connectionOf(data: Record<string, unknown>): KakaoConnection {
  return {
    id: data.id as string, siteId: data.site_id as string, tokenHash: data.token_hash as string, tokenSealed: data.token_sealed as Envelope,
    secretHash: data.secret_hash as string, secretSealed: data.secret_sealed as Envelope,
    keySealed: (data.key_sealed as Envelope | null) ?? null, keyState: data.key_state === "ok" || data.key_state === "invalid" ? data.key_state : "none",
    botId: text(data.bot_id), lastEventAt: text(data.last_event_at), createdAt: data.created_at as string, updatedAt: data.updated_at as string,
  };
}
function threadOf(data: Record<string, unknown>): KakaoThread {
  const status = ["drafting", "ready", "failed", "skipped"].includes(data.draft_status as string) ? data.draft_status as DraftStatus : "none";
  const choice: AiChoice = data.ai_choice === "consented" || data.ai_choice === "refused" ? data.ai_choice : "none";
  return {
    id: data.id as string, connectionId: data.connection_id as string, siteId: data.site_id as string, user: data.kakao_user as string,
    friend: data.friend === true, noticeAt: text(data.notice_at), noticeVersion: text(data.notice_version), aiChoice: choice, consentAt: text(data.consent_at), choiceAt: text(data.choice_at), sendLockUntil: text(data.send_lock_until),
    lastInAt: text(data.last_in_at), lastOutAt: text(data.last_out_at), answeredAt: text(data.answered_at), lastText: text(data.last_text),
    draftStatus: status, draft: text(data.draft), need: data.need === "owner" ? "owner" : "none", reasons: list(data.reasons), unknown: list(data.unknown), model: text(data.model),
    draftUpTo: text(data.draft_up_to), attempts: Number(data.attempts ?? 0), regenerations: Number(data.regenerations ?? 0), leaseUntil: text(data.lease_until),
    errorCode: text(data.error_code), draftedAt: text(data.drafted_at), sentAt: text(data.sent_at), sentEdited: typeof data.sent_edited === "boolean" ? data.sent_edited : null,
    rev: Number(data.rev ?? 0), createdAt: data.created_at as string, updatedAt: data.updated_at as string,
  };
}
function messageOf(data: Record<string, unknown>): KakaoMessage {
  const state: MessageState = data.state === "sending" || data.state === "unknown" || data.state === "failed" ? data.state : "done";
  return { id: data.id as string, threadId: data.thread_id as string, seq: Number(data.seq ?? 0), dir: data.dir as MessageDir, text: (data.body as string) ?? "", aiOk: data.ai_ok === true, state, sendId: text(data.send_id), taskId: text(data.task_id), createdAt: data.created_at as string };
}
const columns = <T extends Record<string, unknown>>(patch: T, map: Record<keyof T & string, string>) => {
  const out: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(map)) if (key in patch) out[column] = patch[key as keyof T];
  return out;
};
const INBOUND: Record<keyof InboundPatch, string> = { lastInAt: "last_in_at", lastText: "last_text", answeredAt: "answered_at", friend: "friend" };
const OWNER: Record<keyof OwnerPatch, string> = { answeredAt: "answered_at", lastOutAt: "last_out_at", sentAt: "sent_at", sentEdited: "sent_edited" };
const DRAFT: Record<keyof DraftPatch, string> = { draftStatus: "draft_status", draft: "draft", need: "need", reasons: "reasons", unknown: "unknown", model: "model", draftUpTo: "draft_up_to", attempts: "attempts", regenerations: "regenerations", leaseUntil: "lease_until", errorCode: "error_code", draftedAt: "drafted_at" };
const CONNECTION: Record<keyof ConnectionPatch, string> = { keySealed: "key_sealed", keyState: "key_state", lastEventAt: "last_event_at" };
const fail = (): never => { throw new Error("CS_KAKAO_STORE"); };

export function databaseKakaoStore(db: SupabaseClient): KakaoStore {
  const one = async (query: PromiseLike<{ data: unknown; error: unknown }>) => { const { data, error } = await query; if (error) fail(); return data as Record<string, unknown> | null; };
  const changed = async (query: PromiseLike<{ data: unknown[] | null; error: unknown }>) => { const { data, error } = await query; if (error) fail(); return Boolean(data?.length); };
  return {
    async createConnection(row, now) {
      const { error } = await db.from("kakao_connections").upsert({ site_id: row.siteId, token_hash: row.tokenHash, token_sealed: row.tokenSealed, secret_hash: row.secretHash, secret_sealed: row.secretSealed, created_at: iso(now), updated_at: iso(now) }, { onConflict: "site_id", ignoreDuplicates: true });
      if (error) fail();
      const data = await one(db.from("kakao_connections").select("*").eq("site_id", row.siteId).maybeSingle());
      return data ? connectionOf(data) : fail();
    },
    async connectionBySite(siteId) { const data = await one(db.from("kakao_connections").select("*").eq("site_id", siteId).maybeSingle()); return data ? connectionOf(data) : null; },
    async connectionByToken(tokenHash) { const data = await one(db.from("kakao_connections").select("*").eq("token_hash", tokenHash).maybeSingle()); return data ? connectionOf(data) : null; },
    async updateConnection(id, patch, now) {
      const { data, error } = await db.from("kakao_connections").update({ ...columns(patch, CONNECTION), updated_at: iso(now) }).eq("id", id).select("*");
      if (error) fail();
      return data?.length ? connectionOf(data[0]) : null;
    },
    async claimBot(id, botId) {
      if (await changed(db.from("kakao_connections").update({ bot_id: botId }).eq("id", id).is("bot_id", null).select("id"))) return true;
      const data = await one(db.from("kakao_connections").select("bot_id").eq("id", id).maybeSingle());
      return data?.bot_id === botId;
    },
    async deleteConnection(id) { const { error } = await db.from("kakao_connections").delete().eq("id", id); if (error) fail(); },
    async ensureThread(connectionId, siteId, user, now) {
      const { error } = await db.from("kakao_threads").upsert({ connection_id: connectionId, site_id: siteId, kakao_user: user, created_at: iso(now), updated_at: iso(now) }, { onConflict: "connection_id,kakao_user", ignoreDuplicates: true });
      if (error) fail();
      const data = await one(db.from("kakao_threads").select("*").eq("connection_id", connectionId).eq("kakao_user", user).maybeSingle());
      return data ? threadOf(data) : fail();
    },
    async threadByUser(connectionId, user) { const data = await one(db.from("kakao_threads").select("*").eq("connection_id", connectionId).eq("kakao_user", user).maybeSingle()); return data ? threadOf(data) : null; },
    async threadById(threadId, siteId) { const data = await one(db.from("kakao_threads").select("*").eq("id", threadId).eq("site_id", siteId).maybeSingle()); return data ? threadOf(data) : null; },
    async patchInbound(threadId, patch, now) {
      const { error } = await db.from("kakao_threads").update({ ...columns(patch, INBOUND), updated_at: iso(now) }).eq("id", threadId);
      if (error) fail();
    },
    async claimNotice(threadId, now) {
      return changed(db.from("kakao_threads").update({ notice_at: iso(now), notice_version: KAKAO_NOTICE_VERSION, updated_at: iso(now) }).eq("id", threadId).is("notice_at", null).eq("ai_choice", "none").select("id"));
    },
    async claimConsent(threadId, now) {
      return changed(db.from("kakao_threads").update({ ai_choice: "consented", consent_at: iso(now), choice_at: iso(now), updated_at: iso(now) }).eq("id", threadId).not("notice_at", "is", null).eq("ai_choice", "none").select("id"));
    },
    async claimRefusal(threadId, now) {
      return changed(db.from("kakao_threads").update({ ai_choice: "refused", choice_at: iso(now), ...REFUSED_DRAFT_COLUMNS, updated_at: iso(now) }).eq("id", threadId).neq("ai_choice", "refused").select("id"));
    },
    async patchOwner(threadId, siteId, patch, now) {
      const { data, error } = await db.from("kakao_threads").update({ ...columns(patch, OWNER), updated_at: iso(now) }).eq("id", threadId).eq("site_id", siteId).select("*");
      if (error) fail();
      return data?.length ? threadOf(data[0]) : null;
    },
    async updateDraft(row, patch, now) {
      const { data, error } = await db.from("kakao_threads").update({ ...columns(patch, DRAFT), rev: row.rev + 1, updated_at: iso(now) }).eq("id", row.id).eq("site_id", row.siteId).eq("rev", row.rev).select("*");
      if (error) fail();
      return data?.length ? threadOf(data[0]) : null;
    },
    async addMessage(threadId, message, now) {
      const data = await one(db.from("kakao_messages").insert({ thread_id: threadId, dir: message.dir, body: message.text, ai_ok: message.aiOk, state: message.state ?? "done", send_id: message.sendId ?? null, created_at: iso(now) }).select("*").single());
      // 대화마다 최근 것만 둔다 — 넘친 옛 말은 지운다(실패해도 받은 말은 적혔다)
      const old = await db.from("kakao_messages").select("seq").eq("thread_id", threadId).order("seq", { ascending: false }).range(KAKAO_LIMITS.messagesPerThread, KAKAO_LIMITS.messagesPerThread);
      const cut = (old.data?.[0] as { seq?: number } | undefined)?.seq;
      if (typeof cut === "number") await db.from("kakao_messages").delete().eq("thread_id", threadId).lte("seq", cut);
      return data ? messageOf(data) : fail();
    },
    async messageById(threadId, messageId) { const data = await one(db.from("kakao_messages").select("*").eq("id", messageId).eq("thread_id", threadId).maybeSingle()); return data ? messageOf(data) : null; },
    async setMessageState(messageId, threadId, state, from) {
      return changed(db.from("kakao_messages").update({ state }).eq("id", messageId).eq("thread_id", threadId).in("state", [...from]).select("id"));
    },
    async setMessageTask(messageId, threadId, taskId) {
      const { error } = await db.from("kakao_messages").update({ task_id: taskId }).eq("id", messageId).eq("thread_id", threadId);
      if (error) fail();
    },
    async deleteSendingMessage(messageId, threadId) {
      const { error } = await db.from("kakao_messages").delete().eq("id", messageId).eq("thread_id", threadId).eq("state", "sending");
      if (error) fail();
    },
    async claimSend(threadId, siteId, until, now) {
      return changed(db.from("kakao_threads").update({ send_lock_until: until }).eq("id", threadId).eq("site_id", siteId)
        .or(`send_lock_until.is.null,send_lock_until.lt."${iso(now)}"`).select("id"));
    },
    async releaseSend(threadId, until) {
      const { error } = await db.from("kakao_threads").update({ send_lock_until: null }).eq("id", threadId).eq("send_lock_until", until);
      if (error) fail();
    },
    async listMessages(threadId, limit = KAKAO_LIMITS.messagesPerThread) {
      const { data, error } = await db.from("kakao_messages").select("*").eq("thread_id", threadId).order("seq", { ascending: false }).limit(limit);
      if (error) fail();
      return (data ?? []).map((row) => messageOf(row as Record<string, unknown>)).reverse();
    },
    async listThreads(siteIds, limit = 300) {
      if (!siteIds.length) return [];
      const { data, error } = await db.from("kakao_threads").select("*").in("site_id", [...siteIds]).not("last_in_at", "is", null).order("updated_at", { ascending: false }).limit(limit);
      if (error) fail();
      return (data ?? []).map((row) => threadOf(row as Record<string, unknown>)).sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));
    },
  };
}

export function defaultKakaoStore(): KakaoStore {
  const db = getServerSupabase();
  if (db) return databaseKakaoStore(db);
  globalThis.__csKakaoStore ??= emptyKakaoMemory();
  return memoryKakaoStore(globalThis.__csKakaoStore);
}
