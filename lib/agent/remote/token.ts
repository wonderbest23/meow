/*
 * 서버 가상 브라우저(작업 서버)로 가는 길의 잠금 — 오늘창업 서버와 작업 서버가 같은 열쇠(AGENT_RUNNER_KEY)를 나눠 갖는다.
 *   서버 → 작업 서버 : 요청 머리글 x-agent-key 로 열쇠를 보낸다(작업 시작 · 상태 · 중지). 손님 기기는 이 열쇠를 모른다.
 *   손님 기기 → 작업 서버 : 오늘창업 서버가 로그인한 손님에게 내준 짧은 입장권(작업 하나 · 손님 한 명 · 만료 5분)으로만 화면을 보고 넘겨받는다.
 * 규칙(scripts/agent-remote.test.ts): 입장권은 다른 작업 · 다른 손님 · 만료 뒤 · 한 글자라도 바뀌면 통하지 않는다. 열쇠는 입장권 안에 들어가지 않는다.
 * WebCrypto 만 쓴다(Cloudflare Workers · node 양쪽에서 돈다).
 */
export const AGENT_KEY_HEADER = "x-agent-key";
export const LIVE_TOKEN_TTL_SECONDS = 300;

export type LiveTokenClaims = { runId: string; owner: string; exp: number };

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));

async function hmac(key: string, data: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data)));
}

/** 길이가 같은 두 바이트 묶음을 걸리는 시간이 같게 견준다 */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** 열쇠가 쓸 만한가 — 짧은 열쇠로는 입장권을 만들지 않는다 */
export const usableRunnerKey = (key: string | undefined | null): key is string => typeof key === "string" && key.length >= 32;

export async function signLiveToken(key: string, claims: { runId: string; owner: string }, nowSeconds = Math.floor(Date.now() / 1000), ttl = LIVE_TOKEN_TTL_SECONDS): Promise<string> {
  if (!usableRunnerKey(key)) throw new Error("agent runner key missing or too short");
  if (!claims.runId || !claims.owner) throw new Error("runId and owner required");
  const body = b64url(encoder.encode(JSON.stringify({ runId: claims.runId, owner: claims.owner, exp: nowSeconds + ttl } satisfies LiveTokenClaims)));
  return `${body}.${b64url(await hmac(key, body))}`;
}

/** 통하면 입장권 내용, 아니면 null — 왜 안 되는지는 밖에 알리지 않는다 */
export async function verifyLiveToken(key: string, token: string, expect: { runId: string }, nowSeconds = Math.floor(Date.now() / 1000)): Promise<LiveTokenClaims | null> {
  if (!usableRunnerKey(key) || typeof token !== "string" || token.length > 2000) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  try {
    if (!sameBytes(fromB64url(sig), await hmac(key, body))) return null;
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(body))) as LiveTokenClaims;
    if (typeof claims.runId !== "string" || typeof claims.owner !== "string" || typeof claims.exp !== "number") return null;
    if (claims.runId !== expect.runId || claims.exp <= nowSeconds) return null;
    return claims;
  } catch { return null; }
}

/** 서버 → 작업 서버 요청의 열쇠가 맞는가 */
export function runnerKeyMatches(key: string, presented: string | null | undefined): boolean {
  if (!usableRunnerKey(key) || typeof presented !== "string") return false;
  return sameBytes(encoder.encode(key), encoder.encode(presented));
}

/**
 * 작업 서버가 손님을 구분하는 가명 — 계정 번호 · 이메일을 보내지 않고, 열쇠로 섞은 값의 앞 32글자만 보낸다.
 * 같은 손님은 늘 같은 가명(저장한 로그인이 이어진다), 열쇠 없이는 계정 번호로 되돌릴 수 없다. 열쇠를 바꾸면 가명도 바뀐다.
 */
export async function ownerAlias(key: string, userId: string): Promise<string> {
  if (!usableRunnerKey(key)) throw new Error("agent runner key missing or too short");
  if (!userId) throw new Error("userId required");
  return b64url(await hmac(key, `owner:${userId}`)).slice(0, 32);
}
