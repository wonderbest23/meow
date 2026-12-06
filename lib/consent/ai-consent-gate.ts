import { AI_CONSENT_COOKIE, AI_CONSENT_VERSION, aiConsentRoute } from "./ai-routes";

/*
 * AI 국외 이전 동의 — 서버 문지기. middleware.ts 가 모든 /api 요청에서 부른다(화면을 건너뛰고 API 를 직접 불러도 여기서 막힌다).
 * 동의 기록 = 서버만 만들 수 있는 서명 쿠키(oneul_ai_consent). 동의할 때 /api/consent/ai 가 만들어 준다.
 *   값: 1.<문구 버전>.<누구인지(해시)>.<동의 시각>.<서명>
 *   - 문구 버전이 지금과 다르면 무효 → 다시 묻는다
 *   - '누구'가 지금 요청의 사람과 다르면 무효 → 같은 기기에서 다른 계정 · 손님으로 바꾸면 다시 묻는다
 *   - 서명은 서버 비밀값으로 만든다(손님이 쿠키를 지어내도 통과하지 못한다)
 * 계정이 있는 손님은 계정 메타데이터(app_metadata)에도 기록이 남아 다른 기기에서 다시 쿠키를 받는다(lib/consent/ai-consent-server.ts).
 * Web Crypto 만 쓴다 — 엣지 미들웨어 · Node · 시험에서 그대로 돈다. node:crypto · next/headers 를 가져오지 않는다.
 */

/* lib/identity-tokens.ts · lib/synthetic-preview.ts 와 같은 이름(그 파일들은 node:crypto · supabase 를 가져와 엣지에서 못 쓴다 — 시험이 같은지 본다) */
export const GUEST_COOKIE_NAME = "venture_guest";
export const ACCESS_COOKIE_NAME = "venture_access";
export const SYNTHETIC_COOKIE_NAME = "syn_uid";

type Env = Record<string, string | undefined>;
export type CookieReader = (name: string) => string | undefined;

const encoder = new TextEncoder();
const b64url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function syntheticOn(env: Env) {
  return env.SYNTHETIC_AUTH?.trim() === "1" && env.PERSISTENCE_MODE?.trim() === "demo-memory" && env.NEXT_PUBLIC_APP_ENV?.trim() !== "production" && ["prelaunch", "local"].includes(env.APP_ENV?.trim() ?? "");
}

/** 로그인 토큰(JWT)의 sub — 서명은 여기서 보지 않는다(진짜인지는 각 API 가 로그인을 볼 때 확인한다). 남의 sub 를 적어도 그 사람의 동의 쿠키는 서버만 만든다 */
function jwtSubject(token: string | undefined): string | null {
  const part = token?.split(".")[1];
  if (!part) return null;
  try {
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="))) as { sub?: unknown };
    return typeof json.sub === "string" && json.sub ? json.sub : null;
  } catch { return null; }
}

/** 지금 요청의 사람 — 합성 미리보기 계정 › 로그인 계정 › 이 브라우저의 손님 쿠키. 아무것도 없으면 null(동의 기록이 있을 수 없다) */
export function consentSubject(cookie: CookieReader, env: Env = process.env): string | null {
  if (syntheticOn(env)) { const uid = cookie(SYNTHETIC_COOKIE_NAME); if (uid && /^syn-[a-z0-9-]{1,40}$/.test(uid)) return `u:${uid}`; }
  const sub = jwtSubject(cookie(ACCESS_COOKIE_NAME));
  if (sub) return `u:${sub}`;
  const guest = cookie(GUEST_COOKIE_NAME);
  return guest ? `g:${guest}` : null;
}

/** 서명 열쇠 재료 — 따로 둔 값이 없으면 기존 계정 비밀값에서 갈라 쓴다. 운영에서 하나도 없으면 null(아무도 통과하지 못한다 — 닫힌 쪽) */
function secretMaterial(env: Env): string | null {
  const base = env.AI_CONSENT_SECRET?.trim() || env.AUTH_PROJECT_SECRET?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (base) return `ai-consent-v1|${base}`;
  return env.NODE_ENV === "production" ? null : "ai-consent-v1|local-preview-only";
}

const keyCache = new Map<string, CryptoKey>();
async function hmac(material: string, text: string) {
  let key = keyCache.get(material);
  if (!key) { key = await crypto.subtle.importKey("raw", encoder.encode(material), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); keyCache.set(material, key); }
  return b64url(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
}
/** 누구인지(해시) — 동의 쿠키 · 동의 단계 건너뛰기 표시가 같은 값을 쓴다(되돌려 알 수 없는 짧은 해시) */
export async function subjectTag(subject: string) {
  return b64url(await crypto.subtle.digest("SHA-256", encoder.encode(`ai-consent-subject|${subject}`))).slice(0, 22);
}

/** 동의 쿠키 값 만들기 — /api/consent/ai 만 부른다 */
export async function signConsent(subject: string, agreedAt: number, env: Env = process.env, version = AI_CONSENT_VERSION): Promise<string | null> {
  const material = secretMaterial(env);
  if (!material) return null;
  const body = `${version}.${await subjectTag(subject)}.${Math.floor(agreedAt)}`;
  return `1.${body}.${await hmac(material, body)}`;
}

export type ConsentRead = { ok: true; agreedAt: number } | { ok: false; why: "none" | "old_version" | "other_person" | "bad_signature" | "no_secret" };

/** 동의 쿠키 읽기 — 지금 문구 버전 · 지금 사람 · 서명이 다 맞아야 ok */
export async function readConsent(value: string | undefined, subject: string | null, env: Env = process.env): Promise<ConsentRead> {
  if (!value || !subject) return { ok: false, why: "none" };
  const parts = value.split(".");
  if (parts.length !== 5 || parts[0] !== "1") return { ok: false, why: "bad_signature" };
  const [, version, tag, at, signature] = parts;
  const material = secretMaterial(env);
  if (!material) return { ok: false, why: "no_secret" };
  const expected = await hmac(material, `${version}.${tag}.${at}`);
  if (expected.length !== signature.length) return { ok: false, why: "bad_signature" };
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  if (diff !== 0) return { ok: false, why: "bad_signature" };
  if (version !== AI_CONSENT_VERSION) return { ok: false, why: "old_version" };
  if (tag !== await subjectTag(subject)) return { ok: false, why: "other_person" };
  return { ok: true, agreedAt: Number(at) };
}

/** 문지기 판정 — 막아야 하면 true. AI 길이 아니면 쿠키를 보지도 않는다 */
export async function aiConsentBlocks(request: { pathname: string; method: string; cookie: CookieReader }, env: Env = process.env): Promise<boolean> {
  if (!aiConsentRoute(request.pathname, request.method)) return false;
  const read = await readConsent(request.cookie(AI_CONSENT_COOKIE), consentSubject(request.cookie, env), env);
  return !read.ok;
}
