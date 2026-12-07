import { createClient, type Session, type User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import {
  AUTH_ACCESS_COOKIE,
  AUTH_REFRESH_COOKIE,
  GUEST_COOKIE,
  hashIdentityToken,
  userProjectToken,
} from "./identity-tokens";
import { getServerSupabase } from "./persistence";
import { claimGuestPlanState } from "./plan-builder/plan-server-store";
import { readPlanQuarantine } from "./plan-builder/quarantine.server";
import { projectReadTable } from "./plan-builder/quarantine-tables";
import { planAccountLinkingEnabled } from "./plan-builder/account-linking";
import { SYNTHETIC_UID_COOKIE, syntheticPreviewEnabled, syntheticPreviewUser } from "./synthetic-preview";
import { PENDING_COOKIE, PENDING_MINUTES, accountProtectionEnabled, secondFactorNeeded, tokenClaims } from "./account-protection";
import { loginSessionStore } from "./account-protection-store";
import { isEditorPreviewAccount } from "./landing/editor-preview";
import { sessionCookieWrites } from "./auth/session-cookies";

function authConfiguration() {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url, key } : null;
}

export function authConfigured() {
  return Boolean(authConfiguration());
}

export function createServerAuthClient() {
  const config = authConfiguration();
  if (!config) throw new Error("로그인 서버가 아직 설정되지 않았습니다.");
  return createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

export async function emailConfirmationEnabled(): Promise<boolean> {
  const config = authConfiguration();
  if (!config) return false;
  try {
    const response = await fetch(`${config.url.replace(/\/$/, "")}/auth/v1/settings`, {
      headers: { apikey: config.key },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return false;
    const settings = await response.json();
    return settings.mailer_autoconfirm === false && settings.external?.email === true;
  } catch {
    return false;
  }
}

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

/**
 * 로그인 쿠키를 넣는다. 계정 보호(ACCOUNT_PROTECTION_ENABLED · 운영자)에서 2단계 인증을 켜 둔 계정의 aal1 세션이면 쿠키를 넣지 않고
 * 10분짜리 '코드 대기' 쿠키에만 두고 "second_factor" 를 돌려준다 — 부른 쪽은 손님을 코드 화면(SECOND_FACTOR_PATH)으로 보낸다(lib/account-protection.ts)
 *
 * 로그인 쿠키는 늘 수명(30일, 갱신할 때마다 다시 30일)이 있다 — lib/auth/session-cookies.ts sessionCookieWrites 한 곳에서 만든다.
 * 예전에는 '로그인 상태 유지'를 끄면(그 칸은 화면에서 빠졌지만 기기에 남은 예전 선택 · 유지 표식 쿠키가 없을 때의 갱신) 수명 없는 세션 쿠키가 되어
 * 앱을 강제 종료하면 로그인이 사라졌다(2026-12-07). remember 는 예전 호출을 위해 받기만 한다.
 */
export async function setAccountSession(session: Session, _remember = true): Promise<"ok" | "second_factor"> {
  const cookieStore = await cookies();
  const config = authConfiguration();
  if (config && accountProtectionEnabled() && isEditorPreviewAccount(session.user?.email) && await secondFactorNeeded({ url: config.url, apikey: config.key }, session.access_token)) {
    cookieStore.set(PENDING_COOKIE, JSON.stringify({ a: session.access_token, r: session.refresh_token, m: 1 }), { ...cookieOptions, maxAge: PENDING_MINUTES * 60 });
    return "second_factor";
  }
  cookieStore.delete(PENDING_COOKIE);
  for (const cookie of sessionCookieWrites(session)) cookieStore.set(cookie);
  if (planAccountLinkingEnabled()) cookieStore.delete(GUEST_COOKIE);
  cookieStore.delete(LEGACY_REMEMBER_COOKIE);
  return "ok";
}

/** 예전 '로그인 상태 유지' 표식 쿠키 — 이제 쓰지 않는다(로그인 쿠키는 늘 수명이 있다). 남은 것을 지우기만 한다 */
const LEGACY_REMEMBER_COOKIE = "venture_remember";

/**
 * 이 요청에서 쿠키를 쓸 수 있는가 — 서버 컴포넌트(화면 그리기)는 쓸 수 없다(Next 가 오류를 던진다).
 * 쓸 수 없는 곳에서 갱신하면 로그인 서버가 갱신 토큰을 바꾸고 옛 것을 버리는데 새 것을 저장하지 못해 다음 요청부터 로그아웃된다.
 * 없는 이름을 지워 보는 것으로 확인한다(라우트에서는 빈 만료 쿠키 한 줄이 응답에 붙을 뿐이다).
 */
function cookiesWritable(cookieStore: Awaited<ReturnType<typeof cookies>>): boolean {
  try { cookieStore.delete("venture_write_probe"); return true; } catch { return false; }
}

export async function clearAccountSession() {
  const cookieStore = await cookies();
  cookieStore.delete(AUTH_ACCESS_COOKIE);
  cookieStore.delete(AUTH_REFRESH_COOKIE);
  cookieStore.delete(LEGACY_REMEMBER_COOKIE);
  cookieStore.delete(GUEST_COOKIE);
}

export async function getAuthenticatedUser(): Promise<User | null> {
  // 합성 미리보기(SYNTHETIC_AUTH=1 + 메모리 DB + APP_ENV prelaunch·local)에서만 syn_uid 쿠키를 사용자로 본다. 운영은 이 줄을 지나친다.
  if (syntheticPreviewEnabled()) return syntheticPreviewUser((await cookies()).get(SYNTHETIC_UID_COOKIE)?.value) ?? null;
  if (!authConfigured()) return null;
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(AUTH_ACCESS_COOKIE)?.value;
  const refreshToken = cookieStore.get(AUTH_REFRESH_COOKIE)?.value;
  // 둘 다 없으면 로그인한 적이 없다
  if (!accessToken && !refreshToken) return null;

  const auth = createServerAuthClient();

  if (accessToken) {
    const { data } = await auth.auth.getUser(accessToken);
    if (data.user) return (await sessionRevoked(accessToken, data.user.email)) ? null : data.user;
  }

  /*
   * 액세스 토큰이 없거나 만료됐어도 리프레시 토큰이 살아 있으면 갱신한다.
   * (예전에는 액세스 쿠키가 없으면 여기까지 오지 못해, 한 시간 뒤 로그아웃된 것처럼 보였다)
   */
  if (!refreshToken) return null;
  /*
   * 화면 그리기(서버 컴포넌트)에서는 갱신하지 않는다 — 미들웨어(middleware.ts · lib/auth/session-cookies.ts freshenSession)가 그리기 전에 이미 갱신해 둔다.
   * 여기까지 왔다면 미들웨어가 로그인 서버에 닿지 못한 경우다. 갱신 토큰을 소모하지 않고 두면 다음 요청의 미들웨어가 다시 갱신한다.
   */
  if (!cookiesWritable(cookieStore)) {
    console.warn("[auth] refresh_skipped_readonly", JSON.stringify({ hadAccessCookie: !!accessToken }));
    return null;
  }
  const refreshed = await auth.auth.refreshSession({ refresh_token: refreshToken });
  if (!refreshed.data.session || !refreshed.data.user) {
    // 로그인이 풀려 '저장한 사업이 없다'로 보이는 원인을 운영 로그에서 추적하려고 남긴다(토큰 값은 남기지 않는다).
    const failure = refreshed.error as { code?: string; status?: number } | null;
    console.warn("[auth] session_refresh_failed", JSON.stringify({ code: failure?.code ?? "no_session", status: failure?.status ?? null, hadAccessCookie: !!accessToken }));
    return null;
  }
  // 2단계 인증을 켠 뒤의 aal1 세션이면 코드 대기로 — 로그인되지 않은 것으로 본다
  if ((await setAccountSession(refreshed.data.session)) === "second_factor") return null;
  return (await sessionRevoked(refreshed.data.session.access_token, refreshed.data.user.email)) ? null : refreshed.data.user;
}

/**
 * 로그인된 기기에서 '끊기'한 세션인가(계정 보호 스위치 + 운영자만 본다 — 아니면 표를 읽지 않는다).
 * 끊긴 세션이면 로그인 서버에서도 이 세션을 끝내고 쿠키를 지운다
 */
async function sessionRevoked(accessToken: string, email: string | null | undefined): Promise<boolean> {
  if (!accountProtectionEnabled() || !isEditorPreviewAccount(email)) return false;
  const { sessionId } = tokenClaims(accessToken);
  if (!sessionId || !(await loginSessionStore().revoked(sessionId).catch(() => false))) return false;
  await createServerAuthClient().auth.admin.signOut(accessToken, "local").catch(() => undefined);
  await clearAccountSession().catch(() => undefined);
  return true;
}

export async function currentGuestHash() {
  const token = (await cookies()).get(GUEST_COOKIE)?.value;
  return token ? hashIdentityToken(token) : null;
}

/**
 * 로그인 전 손님 상태에 옮길 것이 있는지 — 사업 상태(plans) · 프로젝트 · 결제 주문 · 기회 선호. 확인하지 못하면 있다고 본다(안전한 쪽).
 * 옮길 것이 없으면 옮기기가 실패해도 로그인을 막지 않는다(2026-11-28 운영: 새 브라우저에서 둘러본 뒤 로그인하면 빈 손님인데도
 * '작성한 사업을 계정에 연결하지 못했어요'(503)로 로그인 자체가 막혔다).
 */
async function guestHasWork(supabase: NonNullable<ReturnType<typeof getServerSupabase>>, guestHash: string): Promise<boolean> {
  try {
    const [state, projects, orders, preferences] = await Promise.all([
      supabase.from("plan_states").select("data").eq("owner_hash", guestHash).maybeSingle(),
      supabase.from("projects").select("id", { count: "exact", head: true }).eq("guest_token_hash", guestHash),
      supabase.from("payment_orders").select("id", { count: "exact", head: true }).eq("guest_token_hash", guestHash),
      supabase.from("opportunity_preferences").select("id", { count: "exact", head: true }).eq("guest_token_hash", guestHash),
    ]);
    if (state.error || projects.error || orders.error || preferences.error) return true;
    const plans = (state.data?.data as { plans?: unknown[] } | null | undefined)?.plans;
    return (Array.isArray(plans) && plans.length > 0) || (projects.count ?? 0) > 0 || (orders.count ?? 0) > 0 || (preferences.count ?? 0) > 0;
  } catch {
    return true;
  }
}

/** 운영 로그에 남길 실패 이유 — DB 오류 코드와 앞부분만(긴 해시는 가린다). 개인정보는 넣지 않는다 */
function claimFailureReason(error: unknown) {
  const tidy = (value: unknown) => String(value ?? "").replace(/[0-9a-f]{16,}/gi, "…").slice(0, 160);
  const record = (error ?? {}) as { code?: unknown; message?: unknown; cause?: unknown };
  // PLAN_CLAIM_* 이름 뒤에 달린 진짜 DB 오류(plan-server-store claimError) — 2026-11-28 운영 로그에 이름만 남아 원인을 몰랐다
  const cause = (record.cause ?? null) as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown } | null;
  return {
    code: typeof record.code === "string" ? record.code : null,
    message: tidy(record.message ?? error),
    ...(cause ? { cause: { code: typeof cause.code === "string" ? cause.code : null, message: tidy(cause.message ?? cause), ...(cause.details ? { details: tidy(cause.details) } : {}), ...(cause.hint ? { hint: tidy(cause.hint) } : {}) } } : {}),
  };
}

/** DB 격리 장치가 거절한 오류인가 — 오류 자신이나 그 원인(cause)의 글에 PLAN_QUARANTINED 가 있다 */
function isQuarantineRefusal(error: unknown): boolean {
  for (let current: unknown = error, depth = 0; current && depth < 4; depth++) {
    const record = current as { message?: unknown; cause?: unknown };
    if (typeof record.message === "string" && record.message.includes("PLAN_QUARANTINED")) return true;
    current = record.cause;
  }
  return false;
}

export async function claimGuestProjects(userId: string, previousGuestHash: string | null) {
  const supabase = getServerSupabase();
  if (!supabase) return;
  const originalGuestHash = previousGuestHash;
  const userHash = hashIdentityToken(userProjectToken(userId));
  // Login may proceed, but an unresolved collection must not be moved wholesale.
  if ((await readPlanQuarantine(userHash)).profileBlocked || (previousGuestHash && (await readPlanQuarantine(previousGuestHash)).profileBlocked)) return;
  if (!planAccountLinkingEnabled()) return claimLegacyProjects(userId, userHash, previousGuestHash);
  try {
    if (previousGuestHash && previousGuestHash !== userHash) {
      const claim = await claimGuestPlanState(previousGuestHash, userHash);
      if (claim === "deferred") return;
      if (claim === "consumed") previousGuestHash = null;
    }
    // A lost guest cookie must not strand a partially completed account migration.
    const pending = await supabase.from("plan_owner_claims").select("guest_hash")
      .eq("account_hash", userHash).is("legacy_completed_at", null).order("claimed_at", { ascending: true });
    if (pending.error) throw pending.error;
    for (const row of pending.data ?? []) {
      if ((await readPlanQuarantine(row.guest_hash)).profileBlocked) continue;
      await claimLegacyProjects(userId, userHash, row.guest_hash);
      const completed = await supabase.from("plan_owner_claims").update({ legacy_completed_at: new Date().toISOString() })
        .eq("guest_hash", row.guest_hash).eq("account_hash", userHash).is("legacy_completed_at", null);
      if (completed.error) throw completed.error;
    }
    await claimLegacyProjects(userId, userHash, null);
  } catch (error) {
    // 예전엔 이유를 남기지 않아 운영에서 원인을 알 수 없었다
    /*
     * DB 가 '격리'로 거절한 경우(옮기기 함수 · 예전 자료 옮기기 어느 단계든): 옮기기만 미루고 로그인은 이어 간다.
     * 격리는 잠깐의 오류가 아니라 풀릴 때까지 계속되는 상태다 — 예전처럼 막으면 격리된 옛 사업이 있는 계정은 로그인 전에 뭔가 적기만 하면
     * 몇 번을 해도 로그인하지 못했다(2026-12-03 운영: 운영자 계정이 '작성한 사업을 계정에 연결하지 못했어요'로 잠김).
     * 위의 profileBlocked 확인은 DB 의 owner_affected 보다 좁아서 이 경우를 놓친다. 손님 쪽 사업은 지우지도 옮기지도 않았으므로 잃는 것이 없다.
     */
    if (isQuarantineRefusal(error)) {
      console.info("[account-link]", JSON.stringify({ event: "plan-claim-deferred-quarantine", reason: claimFailureReason(error) }));
      return;
    }
    console.error("[account-link]", JSON.stringify({ event: "plan-claim-failed", reason: claimFailureReason(error) }));
    // 손님 쪽에 옮길 것이 없으면 잃을 것도 없다 — 로그인은 이어 가고(계정의 사업은 그대로), 다음 로그인 때 다시 옮겨 본다
    if (!originalGuestHash || originalGuestHash === userHash || !(await guestHasWork(supabase, originalGuestHash))) {
      console.info("[account-link]", JSON.stringify({ event: "plan-claim-skipped-empty-guest" }));
      return;
    }
    if (error instanceof Error && ["PLAN_CLAIM_BUSY", "PLAN_VERSION_CONFLICT", "PLAN_CLAIM_FAILED"].includes(error.message)) throw error;
    throw Object.assign(new Error("PLAN_CLAIM_FAILED"), { cause: error });
  }
}

async function claimLegacyProjects(userId: string, userHash: string, previousGuestHash: string | null) {
  const supabase = getServerSupabase();
  if (!supabase) return;
  if (previousGuestHash && previousGuestHash !== userHash) {
    const { error } = await supabase.from("projects").update({ owner_id: userId, guest_token_hash: userHash }).eq("guest_token_hash", previousGuestHash);
    if (error) throw error;
    const payment = await supabase.from("payment_orders").update({ guest_token_hash: userHash }).eq("guest_token_hash", previousGuestHash);
    if (payment.error) throw payment.error;
  }
  const { error } = await supabase.from("projects").update({ guest_token_hash: userHash }).eq("owner_id", userId);
  if (error) throw error;

  const preferenceFilters = [`owner_id.eq.${userId}`];
  if (previousGuestHash && previousGuestHash !== userHash) {
    preferenceFilters.push(`guest_token_hash.eq.${previousGuestHash}`);
  }
  const preferenceRows = await supabase
    .from("opportunity_preferences")
    .select("opportunity_key,preference,opportunity,created_at,updated_at")
    .or(preferenceFilters.join(","))
    .order("updated_at", { ascending: false });
  if (preferenceRows.error) throw preferenceRows.error;

  const latestByOpportunity = new Map<string, Record<string, unknown>>();
  for (const row of preferenceRows.data ?? []) {
    const key = row.opportunity_key as string;
    if (!latestByOpportunity.has(key)) latestByOpportunity.set(key, row);
  }
  if (latestByOpportunity.size) {
    const { error: upsertError } = await supabase.from("opportunity_preferences").upsert(
      [...latestByOpportunity.values()].map((row) => ({
        owner_id: userId,
        guest_token_hash: userHash,
        opportunity_key: row.opportunity_key,
        preference: row.preference,
        opportunity: row.opportunity,
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
      { onConflict: "guest_token_hash,opportunity_key" },
    );
    if (upsertError) throw upsertError;
  }
  if (previousGuestHash && previousGuestHash !== userHash) {
    const { error: guestDeleteError } = await supabase
      .from("opportunity_preferences")
      .delete()
      .eq("guest_token_hash", previousGuestHash);
    if (guestDeleteError) throw guestDeleteError;
  }
  const { error: ownerCleanupError } = await supabase
    .from("opportunity_preferences")
    .delete()
    .eq("owner_id", userId)
    .neq("guest_token_hash", userHash);
  if (ownerCleanupError) throw ownerCleanupError;
}

export async function attachProjectToUser(projectId: string, userId: string) {
  const supabase = getServerSupabase();
  if (!supabase) return;
  const { error } = await supabase.from("projects").update({ owner_id: userId, guest_token_hash: hashIdentityToken(userProjectToken(userId)) }).eq("id", projectId);
  if (error) throw error;
}

export async function listAccountProjects(userId: string) {
  const supabase = getServerSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.from(projectReadTable()).select("id,title,status,payment_status,active_stage,created_at,updated_at").eq("owner_id", userId).order("updated_at", { ascending: false }).limit(30);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    title: row.title as string,
    status: row.status as string,
    paymentStatus: row.payment_status as string,
    activeStage: row.active_stage as number,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }));
}
