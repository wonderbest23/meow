import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { keyRingFrom, open, seal, type KeyRing } from "../agent/vault-sealed/crypto";
import { AUTH_ACCESS_COOKIE } from "../identity-tokens";
import { getServerSupabase } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { memoryDocs, supabaseDocs, withDocFallback, type DocStore } from "../system-actions/core";
import type { TalkIdentity } from "../talk/gate";
import { freshAccountSecurity, normalizeAccountSecurity, type AccountSecurityCtx, type AccountSecurityDoc, type LoginSession, type ResetPort, type SealPort, type SessionsPort, type SmsPort } from "./actions";
import { ACCOUNT_SECURITY_KEY_ENV } from "./config";
import { supabaseResetPort } from "./reset";

/*
 * 계정 보호의 서버 쪽(서버 전용) — 표 account_security_docs(없으면 이 서버의 메모리) · 로그인된 기기는 DB 함수 셋(서비스 열쇠만):
 *   account_login_sessions(p_user) · account_revoke_session(p_user, p_session) · account_revoke_other_sessions(p_user, p_keep) — auth.sessions 를 직접 읽고 지운다(지우면 그 기기의 갱신 토큰도 같이 끊긴다)
 * 지금 기기 = 접근 토큰의 session_id. 합성 미리보기에서는 가짜 기기 · 가짜 문자(보낸 글을 화면 아래에 보인다 — 실제 문자 0).
 */
const MEMORY = globalThis as typeof globalThis & { __accountSecurityMemory?: DocStore<AccountSecurityDoc>; __accountSecurityFakeSms?: string[]; __accountSecurityFakeSessions?: Map<string, LoginSession[]> };
export const accountSecurityStore = (): DocStore<AccountSecurityDoc> => {
  const db = getServerSupabase();
  return withDocFallback(db ? supabaseDocs(db, "account_security_docs", freshAccountSecurity, normalizeAccountSecurity) : null, (MEMORY.__accountSecurityMemory ??= memoryDocs(freshAccountSecurity, normalizeAccountSecurity)));
};

export function sessionIdFromToken(token: string | undefined): string | null {
  const part = token?.split(".")[1];
  if (!part) return null;
  try {
    const payload = JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as { session_id?: unknown };
    return typeof payload.session_id === "string" && /^[0-9a-f-]{8,64}$/i.test(payload.session_id) ? payload.session_id : null;
  } catch { return null; }
}

export function supabaseSessionsPort(db: SupabaseClient): SessionsPort {
  return {
    async list(userId) {
      const { data, error } = await db.rpc("account_login_sessions", { p_user: userId });
      if (error) return [];
      return ((data ?? []) as Array<{ id: string; created_at: string; updated_at: string | null; user_agent: string | null }>).map((row) => ({ id: row.id, createdAt: row.created_at, lastSeenAt: row.updated_at, device: deviceLabel(row.user_agent) }));
    },
    async revoke(userId, sessionId) { const { data, error } = await db.rpc("account_revoke_session", { p_user: userId, p_session: sessionId }); return error ? 0 : Number(data) || 0; },
    async revokeOthers(userId, keep) { const { data, error } = await db.rpc("account_revoke_other_sessions", { p_user: userId, p_keep: keep }); return error ? 0 : Number(data) || 0; },
  };
}
/** 기기 이름 — 브라우저 정보에서 기기 · 브라우저만(나머지는 버린다) */
export function deviceLabel(agent: string | null): string {
  if (!agent) return "알 수 없는 기기";
  const device = /iPhone/.test(agent) ? "아이폰" : /iPad/.test(agent) ? "아이패드" : /Android/.test(agent) ? "안드로이드" : /Macintosh/.test(agent) ? "Mac" : /Windows/.test(agent) ? "Windows PC" : "기기";
  const app = /OneulStart|Capacitor/.test(agent) ? "앱" : /Edg\//.test(agent) ? "Edge" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : /Firefox\//.test(agent) ? "Firefox" : "브라우저";
  return `${device} · ${app}`;
}

function fakeSessionsPort(): SessionsPort {
  const all: Map<string, LoginSession[]> = (MEMORY.__accountSecurityFakeSessions ??= new Map());
  const listFor = (userId: string) => { if (!all.has(userId)) all.set(userId, [{ id: "00000000-0000-4000-8000-000000000001", createdAt: "2026-12-01T00:00:00.000Z", lastSeenAt: "2026-12-05T00:00:00.000Z", device: "아이폰 · Safari" }, { id: "00000000-0000-4000-8000-000000000002", createdAt: "2026-11-20T00:00:00.000Z", lastSeenAt: "2026-12-03T00:00:00.000Z", device: "Mac · Chrome" }, { id: "00000000-0000-4000-8000-000000000003", createdAt: "2026-11-02T00:00:00.000Z", lastSeenAt: "2026-11-30T00:00:00.000Z", device: "안드로이드 · 앱" }]); return all.get(userId)!; };
  return {
    list: async (userId) => listFor(userId),
    async revoke(userId, id) { const list = listFor(userId); const kept = list.filter((s) => s.id !== id); all.set(userId, kept); return list.length - kept.length; },
    async revokeOthers(userId, keep) { const list = listFor(userId); const kept = list.filter((s) => s.id === keep); all.set(userId, kept); return list.length - kept.length; },
  };
}
/** 가짜 문자 — 합성 미리보기에서만. 보낸 글은 이 서버 메모리에만(화면에서 인증번호를 볼 수 있게) */
export const fakeSmsOutbox = () => (MEMORY.__accountSecurityFakeSms ??= []);
const fakeSms: SmsPort = { async send(phone, text) { fakeSmsOutbox().push(`${phone.slice(-4)} ${text}`); return { ok: true }; } };
/** 실제 문자 업체 연결부 — 업체를 고르면 여기에 붙인다(그 전에는 null: 문자 길이 '업체 연결 전'으로 멈춘다) */
export const accountSmsPort = (): SmsPort | null => (syntheticPreviewEnabled() ? fakeSms : null);

export function sealPortFor(ring: KeyRing, owner: string): SealPort {
  return {
    seal: (kind, plain) => seal(ring, { id: kind, customerId: owner, site: "account-security", kind }, plain),
    open: (kind, envelope) => open(ring, { id: kind, customerId: owner, site: "account-security", kind }, envelope),
  };
}
export const accountKeyRing = () => keyRingFrom(process.env[ACCOUNT_SECURITY_KEY_ENV]);
const fakeReset: ResetPort = { reset: async () => ({ tables: [] }) };

export async function accountSecurityContext(identity: TalkIdentity): Promise<AccountSecurityCtx> {
  const db = getServerSupabase();
  const synthetic = syntheticPreviewEnabled();
  const token = (await cookies()).get(AUTH_ACCESS_COOKIE)?.value;
  return {
    owner: identity.ownerHash, userId: identity.userId, account: identity.email ?? "내 계정", now: new Date(),
    sessionId: synthetic ? "00000000-0000-4000-8000-000000000001" : sessionIdFromToken(token),
    store: accountSecurityStore(), sms: accountSmsPort(), sealer: sealPortFor(await accountKeyRing(), identity.ownerHash), random: () => crypto.randomUUID(),
    sessions: db && !synthetic ? supabaseSessionsPort(db) : fakeSessionsPort(),
    reset: db && !synthetic ? supabaseResetPort(db) : fakeReset,
  };
}
