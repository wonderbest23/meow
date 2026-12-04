/*
 * 계정 보호 — 오늘창업 계정 자체의 2단계 인증 · 로그인된 기기(저장소 밖 명세 03 228줄: 참고 앱 authenticator_enroll_* · login_session_revoke(_others) · login-devices).
 * 금고와 다른 것이다(금고는 사이트 로그인을 잠가 두는 곳).
 *   2단계 인증  참고 앱은 자기 서버 api/account/authenticator/*. 우리는 같은 일을 로그인 서버(Supabase Auth)의 인증 앱(TOTP) 2단계로 한다 —
 *              enroll_begin = POST /auth/v1/factors · enroll_confirm = challenge + verify · disable = 코드 확인 뒤 DELETE /auth/v1/factors/{id}.
 *              켜 둔 계정은 로그인할 때 6자리 코드를 한 번 더 넣는다(setAccountSession 이 aal1 세션을 쿠키에 넣지 않고 '코드 대기'로 둔다).
 *              복구용 코드(authenticator_recovery_rotate)는 로그인 서버에 없다 — 대신 인증 앱을 잃으면 운영자 문의로 2단계를 끈다(고객센터 안내 한 줄).
 *   로그인된 기기  로그인 서버는 세션 목록을 주지 않는다 — 이 서버가 로그인 · 화면 열기 때 세션 번호(JWT 의 session_id, 토큰 값이 아니다)와 짧은 기기 이름을 표 account_login_sessions 에 적는다.
 *              하나 끊기 = 그 줄에 끊음 표시 → 그 세션의 다음 요청에서 로그아웃. 다른 기기 모두 = 로그인 서버의 others 로그아웃(리프레시 토큰 폐기) + 표에 끊음 표시.
 * 스위치 ACCOUNT_PROTECTION_ENABLED="1" + 운영자 계정만(손님에게 여는 것은 약관 검토 뒤). 순수 함수 + 주입한 fetch — 시험: scripts/account-protection.test.ts
 */
export const ACCOUNT_PROTECTION_ENV = "ACCOUNT_PROTECTION_ENABLED";
export const accountProtectionEnabled = (env: Record<string, string | undefined> = process.env) => env[ACCOUNT_PROTECTION_ENV]?.trim() === "1";

export const SECOND_FACTOR_PATH = "/account/second-factor";
export const PENDING_COOKIE = "venture_second_factor";
export const PENDING_MINUTES = 10;
export const CODE = /^\d{6}$/;
/** C-5 오류 글 9종 가운데 우리 길에서 나는 것(참고 앱 문구 원문은 쓰지 않는다 — 뜻만) */
export const FACTOR_ERRORS = {
  code: "6자리 숫자를 넣어 주세요.",
  wrong: "코드가 맞지 않아요. 인증 앱의 새 코드를 넣어 주세요.",
  expired: "시간이 지났어요. 처음부터 다시 해 주세요.",
  failed: "지금은 확인하지 못했어요. 잠시 후 다시 해 주세요.",
} as const;

type Fetch = typeof fetch;
export type AuthServer = { url: string; apikey: string; fetch?: Fetch };
export type FactorStatus = { enabled: boolean; factorId: string | null };
export type Enrollment = { factorId: string; qr: string; secret: string };
export type AalSession = { access_token: string; refresh_token: string; expires_in?: number; expires_at?: number; token_type?: string; user?: unknown };

const base = (server: AuthServer) => `${server.url.replace(/\/$/, "")}/auth/v1`;
const call = async (server: AuthServer, token: string, path: string, init: { method: string; body?: unknown }) => {
  const res = await (server.fetch ?? fetch)(`${base(server)}${path}`, { method: init.method, headers: { apikey: server.apikey, authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }), cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(8_000) });
  const data = await res.json().catch(() => null) as Record<string, unknown> | null;
  return { ok: res.ok, status: res.status, data };
};
type RawFactor = { id?: unknown; factor_type?: unknown; status?: unknown };
const factorsOf = (user: Record<string, unknown> | null): RawFactor[] => (Array.isArray(user?.factors) ? user!.factors as RawFactor[] : []);

/** 지금 켜져 있는가 — 확인을 마친 인증 앱 2단계가 하나라도 있으면 켜짐 */
export async function factorStatus(server: AuthServer, token: string): Promise<FactorStatus> {
  const user = await call(server, token, "/user", { method: "GET" });
  if (!user.ok) throw new Error("factor_status_failed");
  const verified = factorsOf(user.data).find((factor) => factor.factor_type === "totp" && factor.status === "verified" && typeof factor.id === "string");
  return { enabled: Boolean(verified), factorId: verified ? verified.id as string : null };
}

/** 시작 — 끝내지 않은 예전 등록은 지우고 새로(같은 이름이 쌓이지 않게). 이미 켜져 있으면 null */
export async function beginEnrollment(server: AuthServer, token: string): Promise<Enrollment | null> {
  const user = await call(server, token, "/user", { method: "GET" });
  if (!user.ok) throw new Error("factor_status_failed");
  const factors = factorsOf(user.data).filter((factor) => factor.factor_type === "totp");
  if (factors.some((factor) => factor.status === "verified")) return null;
  for (const factor of factors) if (typeof factor.id === "string") await call(server, token, `/factors/${encodeURIComponent(factor.id)}`, { method: "DELETE" });
  const made = await call(server, token, "/factors", { method: "POST", body: { factor_type: "totp", friendly_name: `오늘창업 ${new Date().toISOString().slice(0, 10)}` } });
  const totp = made.data?.totp as { qr_code?: unknown; secret?: unknown } | undefined;
  if (!made.ok || typeof made.data?.id !== "string" || typeof totp?.qr_code !== "string" || typeof totp.secret !== "string") throw new Error("factor_enroll_failed");
  // QR 은 로그인 서버가 주는 SVG 그림(data:image/svg+xml) — 다른 모양이면 쓰지 않는다
  if (!totp.qr_code.startsWith("data:image/svg+xml")) throw new Error("factor_enroll_failed");
  return { factorId: made.data.id, qr: totp.qr_code, secret: totp.secret };
}

/** 코드 확인 — 맞으면 2단계를 마친 새 세션(aal2). 틀리면 "wrong" · 모양이 틀리면 "code" */
export async function verifyCode(server: AuthServer, token: string, factorId: string, code: string): Promise<AalSession | "code" | "wrong"> {
  if (!CODE.test(code)) return "code";
  if (!/^[0-9a-f-]{10,64}$/i.test(factorId)) return "wrong";
  const challenge = await call(server, token, `/factors/${encodeURIComponent(factorId)}/challenge`, { method: "POST", body: {} });
  if (!challenge.ok || typeof challenge.data?.id !== "string") throw new Error("factor_challenge_failed");
  const verified = await call(server, token, `/factors/${encodeURIComponent(factorId)}/verify`, { method: "POST", body: { challenge_id: challenge.data.id, code } });
  if (verified.status === 400 || verified.status === 422) return "wrong";
  if (!verified.ok || typeof verified.data?.access_token !== "string" || typeof verified.data.refresh_token !== "string") throw new Error("factor_verify_failed");
  return verified.data as unknown as AalSession;
}

/** 끄기 — 지금 코드를 한 번 확인한 뒤(2단계를 마친 세션으로) 지운다. 끈 뒤의 세션을 돌려준다 */
export async function disableFactor(server: AuthServer, token: string, code: string): Promise<AalSession | "code" | "wrong" | "off"> {
  const status = await factorStatus(server, token);
  if (!status.enabled || !status.factorId) return "off";
  const session = await verifyCode(server, token, status.factorId, code);
  if (typeof session === "string") return session;
  const removed = await call(server, session.access_token, `/factors/${encodeURIComponent(status.factorId)}`, { method: "DELETE" });
  if (!removed.ok) throw new Error("factor_delete_failed");
  return session;
}

/** JWT 가운데 칸 — 서명은 로그인 서버가 이미 확인한 토큰에만 쓴다(값을 믿는 판단에 쓰지 않고 세션 번호 · aal 을 읽기만) */
export function tokenClaims(token: string | null | undefined): { sessionId: string | null; aal: string | null } {
  const part = token?.split(".")[1];
  if (!part) return { sessionId: null, aal: null };
  try {
    const json = JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as { session_id?: unknown; aal?: unknown };
    return { sessionId: typeof json.session_id === "string" && /^[0-9a-f-]{10,64}$/i.test(json.session_id) ? json.session_id : null, aal: typeof json.aal === "string" ? json.aal : null };
  } catch { return { sessionId: null, aal: null }; }
}

/** 로그인할 때 코드를 더 받아야 하는가 — 켜 둔 계정(확인한 인증 앱 2단계가 있다)인데 세션이 아직 aal1 */
export async function secondFactorNeeded(server: AuthServer, accessToken: string): Promise<boolean> {
  if (tokenClaims(accessToken).aal === "aal2") return false;
  try { return (await factorStatus(server, accessToken)).enabled; } catch { return false; }
}

/* ───────── 로그인된 기기 ───────── */
/** 사용자 에이전트 → 짧은 기기 이름(원문은 두지 않는다). 앱(Capacitor)이면 '○○ 앱' */
export function deviceLabel(ua: string | null | undefined): string {
  const text = (ua ?? "").slice(0, 400);
  const app = /OneulStart|Capacitor/i.test(text);
  const os = /iPhone/i.test(text) ? "아이폰" : /iPad/i.test(text) ? "아이패드" : /Android/i.test(text) ? "안드로이드" : /Macintosh|Mac OS X/i.test(text) ? "Mac" : /Windows/i.test(text) ? "Windows" : /Linux/i.test(text) ? "Linux" : "알 수 없는 기기";
  if (app) return `${os} 앱`;
  const browser = /SamsungBrowser/i.test(text) ? "삼성 인터넷" : /Edg\//i.test(text) ? "Edge" : /Whale/i.test(text) ? "웨일" : /Firefox|FxiOS/i.test(text) ? "Firefox" : /Chrome|CriOS/i.test(text) ? "Chrome" : /Safari/i.test(text) ? "Safari" : "브라우저";
  return `${os} · ${browser}`;
}

export type LoginSession = { id: string; label: string; createdAt: string; lastSeenAt: string; revokedAt: string | null };
export interface LoginSessionStore {
  touch(userId: string, sessionId: string, label: string, now: Date): Promise<void>;
  list(userId: string): Promise<LoginSession[]>;
  revoke(userId: string, sessionId: string, now: Date): Promise<boolean>;
  revokeOthers(userId: string, keep: string, now: Date): Promise<number>;
  revoked(sessionId: string): Promise<boolean>;
}

/** 화면에 주는 모양 — 끊긴 것은 빼고 최근 순 · 이 기기 표시. 30일 넘게 안 쓴 세션은 로그인 서버에서도 끝났으므로 빼고 */
export const SESSION_STALE_DAYS = 30;
export function visibleSessions(rows: readonly LoginSession[], current: string | null, now: Date): Array<{ id: string; label: string; lastSeenAt: string; current: boolean }> {
  const since = now.getTime() - SESSION_STALE_DAYS * 86_400_000;
  return rows.filter((row) => !row.revokedAt && Date.parse(row.lastSeenAt) >= since)
    .sort((a, b) => (a.id === current ? -1 : b.id === current ? 1 : b.lastSeenAt.localeCompare(a.lastSeenAt)))
    .map((row) => ({ id: row.id, label: row.label, lastSeenAt: row.lastSeenAt, current: row.id === current }));
}
/** 마지막 사용 — '지금 쓰는 중' · 'n분 전' · 'n시간 전' · 'n일 전' */
export function lastSeenLabel(iso: string, now: Date, current: boolean): string {
  if (current) return "지금 쓰는 중";
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}시간 전`;
  return `${Math.floor(minutes / (60 * 24))}일 전`;
}

export function memoryLoginSessionStore(rows: Map<string, LoginSession & { userId: string }> = new Map()): LoginSessionStore {
  return {
    async touch(userId, sessionId, label, now) { const prev = rows.get(sessionId); if (prev && prev.userId !== userId) return; rows.set(sessionId, { id: sessionId, userId, label, createdAt: prev?.createdAt ?? now.toISOString(), lastSeenAt: now.toISOString(), revokedAt: prev?.revokedAt ?? null }); },
    async list(userId) { return [...rows.values()].filter((row) => row.userId === userId); },
    async revoke(userId, sessionId, now) { const row = rows.get(sessionId); if (!row || row.userId !== userId || row.revokedAt) return false; row.revokedAt = now.toISOString(); return true; },
    async revokeOthers(userId, keep, now) { let count = 0; for (const row of rows.values()) if (row.userId === userId && row.id !== keep && !row.revokedAt) { row.revokedAt = now.toISOString(); count += 1; } return count; },
    async revoked(sessionId) { return Boolean(rows.get(sessionId)?.revokedAt); },
  };
}
