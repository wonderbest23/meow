import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabase } from "../persistence";

/*
 * 홈페이지 문의 AI 답 초안 저장 — 표 둘(supabase/migrations/*_cs_reply.sql).
 *   cs_reply_sites   홈페이지마다 켬 · 끔과 켠 사장님의 동의 기록(판 · 계정 · 시각)
 *   inquiry_replies  문의마다 손님이 본 안내 판 · 손님의 선택(안내 · 동의 · 거부) · 초안 · 상태 · 보낸 방법(보낸 글은 적지 않는다)
 * 문의(landing_leads)가 지워지면(보관 기간 · 계정 삭제) 함께 지워진다(외래 키 cascade).
 * 쓰기는 rev(고친 횟수)로 겹침을 막는다 — 같은 문의를 두 화면에서 열어도 AI 는 한 번만 부른다.
 * 데이터베이스가 없는 미리보기 · 시험은 같은 모양의 메모리 저장을 쓴다.
 * 이 파일은 AI 를 부르는 코드를 가져오지 않는다(공개 문의 접수 길이 읽는다).
 */
export type ReplyStatus = "pending" | "drafting" | "ready" | "failed" | "refused" | "skipped";
export type AiChoice = "notice" | "consent" | "refused";
export type SentVia = "sms" | "email";
export type ReplyRow = {
  leadId: string; siteId: string; noticeVersion: string; aiChoice: AiChoice; status: ReplyStatus;
  draft: string | null; need: "none" | "owner"; reasons: string[]; unknown: string[]; model: string | null;
  attempts: number; regenerations: number; leaseUntil: string | null; errorCode: string | null; draftedAt: string | null;
  sentVia: SentVia | null; sentEdited: boolean | null; sentAt: string | null; rev: number; createdAt: string; updatedAt: string;
};
export type SiteSwitch = { siteId: string; enabled: boolean; ownerConsentVersion: string | null; consentedUserId: string | null; enabledAt: string | null; updatedAt: string };
export type NewReply = Pick<ReplyRow, "leadId" | "siteId" | "noticeVersion" | "aiChoice" | "status">;
export type ReplyPatch = Partial<Pick<ReplyRow, "aiChoice" | "status" | "draft" | "need" | "reasons" | "unknown" | "model" | "attempts" | "regenerations" | "leaseUntil" | "errorCode" | "draftedAt">>;

export type ReplyStore = {
  readSite(siteId: string): Promise<SiteSwitch | null>;
  writeSite(siteId: string, enabled: boolean, consent: { version: string; userId: string } | null, now: number): Promise<SiteSwitch>;
  insertReply(row: NewReply, now: number): Promise<void>;
  readReply(leadId: string, siteId: string): Promise<ReplyRow | null>;
  /** rev 가 그대로일 때만 바꾼다(아니면 null — 다른 요청이 먼저 바꿨다) */
  update(row: Pick<ReplyRow, "leadId" | "siteId" | "rev">, patch: ReplyPatch, now: number): Promise<ReplyRow | null>;
  markSent(leadId: string, siteId: string, via: SentVia, edited: boolean, now: number): Promise<ReplyRow | null>;
};

const iso = (now: number) => new Date(now).toISOString();

/* ---------- 메모리 저장(미리보기 · 시험) ---------- */
type Memory = { sites: Map<string, SiteSwitch>; replies: Map<string, ReplyRow> };
declare global {
  var __csReplyStore: Memory | undefined;
}
export function memoryReplyStore(memory: Memory = { sites: new Map(), replies: new Map() }): ReplyStore & { memory: Memory } {
  const copy = <T>(value: T): T => structuredClone(value);
  return {
    memory,
    async readSite(siteId) { const site = memory.sites.get(siteId); return site ? copy(site) : null; },
    async writeSite(siteId, enabled, consent, now) {
      const before = memory.sites.get(siteId);
      const next: SiteSwitch = {
        siteId, enabled,
        ownerConsentVersion: enabled && consent ? consent.version : before?.ownerConsentVersion ?? null,
        consentedUserId: enabled && consent ? consent.userId : before?.consentedUserId ?? null,
        enabledAt: enabled ? (before?.enabled ? before.enabledAt : iso(now)) : before?.enabledAt ?? null,
        updatedAt: iso(now),
      };
      memory.sites.set(siteId, next);
      return copy(next);
    },
    async insertReply(row, now) {
      if (memory.replies.has(row.leadId)) return;
      memory.replies.set(row.leadId, { ...row, draft: null, need: "none", reasons: [], unknown: [], model: null, attempts: 0, regenerations: 0, leaseUntil: null, errorCode: null, draftedAt: null, sentVia: null, sentEdited: null, sentAt: null, rev: 0, createdAt: iso(now), updatedAt: iso(now) });
    },
    async readReply(leadId, siteId) { const row = memory.replies.get(leadId); return row && row.siteId === siteId ? copy(row) : null; },
    async update(row, patch, now) {
      const current = memory.replies.get(row.leadId);
      if (!current || current.siteId !== row.siteId || current.rev !== row.rev) return null;
      const next = { ...current, ...patch, rev: current.rev + 1, updatedAt: iso(now) };
      memory.replies.set(row.leadId, next);
      return copy(next);
    },
    async markSent(leadId, siteId, via, edited, now) {
      const current = memory.replies.get(leadId);
      if (!current || current.siteId !== siteId) return null;
      const next = { ...current, sentVia: via, sentEdited: edited, sentAt: iso(now), updatedAt: iso(now) };
      memory.replies.set(leadId, next);
      return copy(next);
    },
  };
}

/* ---------- 데이터베이스 ---------- */
function rowOf(data: Record<string, unknown>): ReplyRow {
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  return {
    leadId: data.lead_id as string, siteId: data.site_id as string, noticeVersion: data.notice_version as string, aiChoice: data.ai_choice as AiChoice,
    status: data.status as ReplyStatus, draft: (data.draft as string | null) ?? null, need: data.need === "owner" ? "owner" : "none",
    reasons: list(data.reasons), unknown: list(data.unknown), model: (data.model as string | null) ?? null,
    attempts: Number(data.attempts ?? 0), regenerations: Number(data.regenerations ?? 0), leaseUntil: (data.lease_until as string | null) ?? null,
    errorCode: (data.error_code as string | null) ?? null, draftedAt: (data.drafted_at as string | null) ?? null,
    sentVia: (data.sent_via as SentVia | null) ?? null, sentEdited: (data.sent_edited as boolean | null) ?? null, sentAt: (data.sent_at as string | null) ?? null,
    rev: Number(data.rev ?? 0), createdAt: data.created_at as string, updatedAt: data.updated_at as string,
  };
}
function siteOf(data: Record<string, unknown>): SiteSwitch {
  return { siteId: data.site_id as string, enabled: data.enabled === true, ownerConsentVersion: (data.owner_consent_version as string | null) ?? null, consentedUserId: (data.consented_user_id as string | null) ?? null, enabledAt: (data.enabled_at as string | null) ?? null, updatedAt: data.updated_at as string };
}
const patchColumns = (patch: ReplyPatch) => {
  const out: Record<string, unknown> = {};
  const map: Record<keyof ReplyPatch, string> = { aiChoice: "ai_choice", status: "status", draft: "draft", need: "need", reasons: "reasons", unknown: "unknown", model: "model", attempts: "attempts", regenerations: "regenerations", leaseUntil: "lease_until", errorCode: "error_code", draftedAt: "drafted_at" };
  for (const [key, column] of Object.entries(map) as Array<[keyof ReplyPatch, string]>) if (key in patch) out[column] = patch[key];
  return out;
};

export function databaseReplyStore(db: SupabaseClient): ReplyStore {
  return {
    async readSite(siteId) {
      const { data, error } = await db.from("cs_reply_sites").select("*").eq("site_id", siteId).maybeSingle();
      if (error) throw new Error("CS_REPLY_STORE");
      return data ? siteOf(data) : null;
    },
    async writeSite(siteId, enabled, consent, now) {
      const before = await this.readSite(siteId);
      const row: Record<string, unknown> = { site_id: siteId, enabled, updated_at: iso(now) };
      if (enabled && consent) Object.assign(row, { owner_consent_version: consent.version, consented_user_id: consent.userId });
      if (enabled && !before?.enabled) row.enabled_at = iso(now);
      const { data, error } = await db.from("cs_reply_sites").upsert(row, { onConflict: "site_id" }).select("*").single();
      if (error || !data) throw new Error("CS_REPLY_STORE");
      return siteOf(data);
    },
    async insertReply(row, now) {
      const { error } = await db.from("inquiry_replies").upsert({ lead_id: row.leadId, site_id: row.siteId, notice_version: row.noticeVersion, ai_choice: row.aiChoice, status: row.status, created_at: iso(now), updated_at: iso(now) }, { onConflict: "lead_id", ignoreDuplicates: true });
      if (error) throw new Error("CS_REPLY_STORE");
    },
    async readReply(leadId, siteId) {
      const { data, error } = await db.from("inquiry_replies").select("*").eq("lead_id", leadId).eq("site_id", siteId).maybeSingle();
      if (error) throw new Error("CS_REPLY_STORE");
      return data ? rowOf(data) : null;
    },
    async update(row, patch, now) {
      const { data, error } = await db.from("inquiry_replies").update({ ...patchColumns(patch), rev: row.rev + 1, updated_at: iso(now) }).eq("lead_id", row.leadId).eq("site_id", row.siteId).eq("rev", row.rev).select("*");
      if (error) throw new Error("CS_REPLY_STORE");
      return data?.length ? rowOf(data[0]) : null;
    },
    async markSent(leadId, siteId, via, edited, now) {
      const { data, error } = await db.from("inquiry_replies").update({ sent_via: via, sent_edited: edited, sent_at: iso(now), updated_at: iso(now) }).eq("lead_id", leadId).eq("site_id", siteId).select("*");
      if (error) throw new Error("CS_REPLY_STORE");
      return data?.length ? rowOf(data[0]) : null;
    },
  };
}

export function defaultReplyStore(): ReplyStore {
  const db = getServerSupabase();
  if (db) return databaseReplyStore(db);
  globalThis.__csReplyStore ??= { sites: new Map(), replies: new Map() };
  return memoryReplyStore(globalThis.__csReplyStore);
}
