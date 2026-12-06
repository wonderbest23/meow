import { cookies } from "next/headers";
import { seesOperatorFeaturesByEmail } from "../landing/editor-preview";
import { connectKeyRingFromEnv } from "../connect/config";
import { completeJson, type LLMConfig } from "../llm/complete";
import { anthropicConfigFrom } from "../llm/config";
import { withUsageContext } from "../llm/usage-context";
import { checkRateLimit } from "../rate-limit";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import type { KeyRing } from "../agent/vault-sealed/crypto";
import { staffGoogleClient, staffMapOn, STAFF_MAP_MODEL, STAFF_MAP_PREVIEW_COOKIE, STAFF_MAP_USAGE_KIND } from "./config";
import { STAFF_COOKIE_TTL_MS, STAFF_GRANT_COOKIE, STAFF_PENDING_COOKIE } from "./google-grant";
import type { StaffMapDeps } from "./service";

/*
 * 일 지도 서버 연결 — 로그인은 자율 채팅과 같은 곳(lib/agent/remote/server.ts), 보이는 계정은 운영자 또는 모두에게 열기(seesOperatorFeaturesByEmail — lib/access/feature-gates.ts (가)), 봉인 열쇠는 연결된 앱과 같은 워커 비밀값(CONNECT_VAULT_KEY),
 * AI 는 기존 호출 계층(lib/llm — 사용량 기록 kind=staff_map · 이 계정에 붙임), 하루 훑기 횟수는 기존 공유 한도 카운터(checkRateLimit).
 * 미리보기 쿠키 syn_staffmap=1 은 합성 미리보기(lib/synthetic-preview.ts)에서만 읽는다 — 운영에서는 보지 않는다.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

let ringCache: { raw: string | undefined; ring: Promise<KeyRing | null> } | null = null;
function keyRing(): Promise<KeyRing | null> {
  const raw = process.env.CONNECT_VAULT_KEY;
  if (!ringCache || ringCache.raw !== raw) ringCache = { raw, ring: connectKeyRingFromEnv() };
  return ringCache.ring;
}

export async function staffMapPreviewCookie(): Promise<boolean> {
  if (!syntheticPreviewEnabled()) return false;
  try { return (await cookies()).get(STAFF_MAP_PREVIEW_COOKIE)?.value === "1"; } catch { return false; }
}
/** 화면(사람 탭 입구 · 일 지도 화면)이 보여도 되는가 — 문이 준 운영자 판정 + 스위치(또는 미리보기 쿠키) */
export async function staffMapPageOn(operator: boolean): Promise<boolean> {
  return staffMapOn({ operator, previewCookie: await staffMapPreviewCookie() });
}
/** [구글 연결]을 누를 수 있나 — 클라이언트 · 봉인 열쇠가 다 있을 때만(값은 보지 않고 있는지만) */
export async function staffGoogleReady(): Promise<boolean> {
  return Boolean(staffGoogleClient()) && Boolean(await keyRing().catch(() => null));
}

export const staffMapDeps: StaffMapDeps = {
  get env() { return process.env as Record<string, string | undefined>; },
  isOperator: seesOperatorFeaturesByEmail,
  synthetic: () => syntheticPreviewEnabled(),
  previewCookie: staffMapPreviewCookie,
  keyRing,
  fetch: (input, init) => fetch(input, init),
  ai(ownerHash) {
    const base = anthropicConfigFrom();
    if (!base) return null;
    const config: LLMConfig = { provider: "anthropic", apiKey: base.apiKey, model: STAFF_MAP_MODEL };
    return (request) => withUsageContext({ ownerHash }, () => completeJson(config, {
      system: request.system, user: request.user, maxOutputTokens: request.maxOutputTokens, kind: STAFF_MAP_USAGE_KIND,
      timeoutMs: 60_000, allowFallback: false, cache: true, jsonSchema: { name: "staff_map_groups", schema: request.schema },
    }));
  },
  admitScan: async (ownerHash, limit) => (await checkRateLimit("staff-map-scan", ownerHash, { limit, windowMs: DAY_MS })).ok,
};

const ttl = Math.floor(STAFF_COOKIE_TTL_MS / 1000);
/** 진행 쪽지 — 구글에서 돌아오는 길에만 · 바깥 사이트에서 돌아오는 첫 이동(GET)에 붙도록 Lax */
export const staffPendingCookie = (value: string) => ({ name: STAFF_PENDING_COOKIE, value, httpOnly: true, secure: true, sameSite: "lax" as const, path: "/api/people/work-map/google/callback", maxAge: ttl });
export const clearStaffPendingCookie = () => ({ ...staffPendingCookie(""), maxAge: 0 });
/** 훑기 표 — 훑기 주소에만 · 같은 사이트 요청에만(Strict) */
export const staffGrantCookie = (value: string) => ({ name: STAFF_GRANT_COOKIE, value, httpOnly: true, secure: true, sameSite: "strict" as const, path: "/api/people/work-map/scan", maxAge: ttl });
export const clearStaffGrantCookie = () => ({ ...staffGrantCookie(""), maxAge: 0 });
