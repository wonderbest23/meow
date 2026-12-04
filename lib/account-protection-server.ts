import type { Session, User } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { createServerAuthClient, getAuthenticatedUser, setAccountSession } from "./account-auth";
import { FACTOR_ERRORS, PENDING_COOKIE, accountProtectionEnabled, beginEnrollment, deviceLabel, disableFactor, factorStatus, lastSeenLabel, tokenClaims, verifyCode, visibleSessions, type AalSession, type AuthServer } from "./account-protection";
import { loginSessionStore } from "./account-protection-store";
import { AUTH_ACCESS_COOKIE } from "./identity-tokens";
import { isEditorPreviewAccount } from "./landing/editor-preview";

/*
 * 계정 보호 길들이 같이 쓰는 서버 쪽 — 문(스위치 ACCOUNT_PROTECTION_ENABLED + 로그인 + 운영자, 아니면 404) · 로그인 서버 주소 · 지금 세션 토큰.
 * 응답에 토큰 · 비밀 값을 싣지 않는다(인증 앱 등록 때의 QR · 비밀 문자열만 — 손님이 인증 앱에 넣어야 하는 값).
 */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
export const protectionJson = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
const fail = (status: number, code: string, message: string) => protectionJson({ error: { code, message } }, status);

export function authServer(): AuthServer | null {
  const url = process.env.SUPABASE_URL?.trim(), key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url, apikey: key } : null;
}

type Open = { user: User; token: string; server: AuthServer };
export async function protectionGate(): Promise<Open | NextResponse> {
  const server = authServer();
  if (!accountProtectionEnabled() || !server) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  const user = await getAuthenticatedUser().catch(() => null);
  if (!user) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  if (!isEditorPreviewAccount(user.email)) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  const token = (await cookies()).get(AUTH_ACCESS_COOKIE)?.value;
  if (!token) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  return { user, token, server };
}

const keep = async (session: AalSession) => { await setAccountSession(session as unknown as Session, true); };
const codeError = (why: "code" | "wrong") => fail(400, why === "code" ? "FACTOR_CODE_FORMAT" : "FACTOR_CODE_WRONG", FACTOR_ERRORS[why]);

export async function authenticatorStatus(open: Open) {
  try { return protectionJson({ enabled: (await factorStatus(open.server, open.token)).enabled }); }
  catch { return fail(502, "FACTOR_UNAVAILABLE", FACTOR_ERRORS.failed); }
}
export async function authenticatorBegin(open: Open) {
  try {
    const made = await beginEnrollment(open.server, open.token);
    return made ? protectionJson(made) : fail(409, "FACTOR_ALREADY_ON", "이미 2단계 인증을 쓰고 있어요.");
  } catch { return fail(502, "FACTOR_UNAVAILABLE", FACTOR_ERRORS.failed); }
}
export async function authenticatorConfirm(open: Open, body: unknown) {
  const input = (body ?? {}) as { factorId?: unknown; code?: unknown };
  if (typeof input.factorId !== "string" || typeof input.code !== "string") return codeError("code");
  try {
    const session = await verifyCode(open.server, open.token, input.factorId, input.code);
    if (typeof session === "string") return codeError(session);
    await keep(session);
    return protectionJson({ enabled: true });
  } catch { return fail(502, "FACTOR_UNAVAILABLE", FACTOR_ERRORS.failed); }
}
export async function authenticatorDisable(open: Open, body: unknown) {
  const code = (body as { code?: unknown } | null)?.code;
  if (typeof code !== "string") return codeError("code");
  try {
    const result = await disableFactor(open.server, open.token, code);
    if (result === "off") return protectionJson({ enabled: false });
    if (typeof result === "string") return codeError(result);
    await keep(result);
    return protectionJson({ enabled: false });
  } catch { return fail(502, "FACTOR_UNAVAILABLE", FACTOR_ERRORS.failed); }
}

/** 로그인 코드 확인(factor_proof) — 로그인할 때 '코드 대기' 쿠키에 둔 세션으로. 맞으면 로그인 쿠키를 넣고 대기 쿠키를 지운다 */
export async function factorProof(body: unknown) {
  const server = authServer();
  if (!accountProtectionEnabled() || !server) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  const store = await cookies();
  let pending: { a?: unknown; r?: unknown; m?: unknown } | null = null;
  try { pending = JSON.parse(store.get(PENDING_COOKIE)?.value ?? "null"); } catch { pending = null; }
  if (!pending || typeof pending.a !== "string" || typeof pending.r !== "string") return fail(410, "FACTOR_PENDING_EXPIRED", FACTOR_ERRORS.expired);
  const code = (body as { code?: unknown } | null)?.code;
  if (typeof code !== "string") return codeError("code");
  try {
    const status = await factorStatus(server, pending.a);
    if (!status.factorId) { store.delete(PENDING_COOKIE); return fail(410, "FACTOR_PENDING_EXPIRED", FACTOR_ERRORS.expired); }
    const session = await verifyCode(server, pending.a, status.factorId, code);
    if (typeof session === "string") return codeError(session);
    await setAccountSession(session as unknown as Session, pending.m === 1);
    store.delete(PENDING_COOKIE);
    return protectionJson({ ok: true });
  } catch { return fail(502, "FACTOR_UNAVAILABLE", FACTOR_ERRORS.failed); }
}

/* ───────── 로그인된 기기 ───────── */
export async function loginSessions(open: Open) {
  const now = new Date();
  const current = tokenClaims(open.token).sessionId;
  try {
    const store = loginSessionStore();
    if (current) await store.touch(open.user.id, current, deviceLabel((await headers()).get("user-agent")), now);
    const items = visibleSessions(await store.list(open.user.id), current, now).map((item) => ({ ...item, lastSeen: lastSeenLabel(item.lastSeenAt, now, item.current) }));
    return protectionJson({ items });
  } catch { return fail(503, "LOGIN_SESSIONS_NOT_READY", "지금은 기기 목록을 읽지 못했어요. 잠시 후 다시 열어 주세요."); }
}
export async function revokeLoginSession(open: Open, body: unknown) {
  const id = (body as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !/^[0-9a-f-]{10,64}$/i.test(id)) return fail(400, "INVALID_SESSION", "끊을 기기를 다시 골라 주세요.");
  if (id === tokenClaims(open.token).sessionId) return fail(400, "CURRENT_SESSION", "지금 쓰는 기기는 로그아웃으로 나가 주세요.");
  try { return protectionJson({ revoked: await loginSessionStore().revoke(open.user.id, id, new Date()) }); }
  catch { return fail(503, "LOGIN_SESSIONS_NOT_READY", "지금은 끊지 못했어요. 잠시 후 다시 눌러 주세요."); }
}
export async function revokeOtherSessions(open: Open) {
  const current = tokenClaims(open.token).sessionId;
  try {
    // 로그인 서버에서 이 계정의 다른 세션을 모두 끝낸다(리프레시 토큰 폐기) — 표의 끊음 표시는 남은 액세스 토큰까지 바로 막는다
    const { error } = await createServerAuthClient().auth.admin.signOut(open.token, "others");
    if (error) throw error;
    const count = current ? await loginSessionStore().revokeOthers(open.user.id, current, new Date()).catch(() => 0) : 0;
    return protectionJson({ revoked: count });
  } catch { return fail(502, "LOGIN_SESSIONS_NOT_READY", "지금은 끊지 못했어요. 잠시 후 다시 눌러 주세요."); }
}
