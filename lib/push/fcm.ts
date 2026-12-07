import type { ApnsResult } from "./apns";

/*
 * 안드로이드 푸시(Firebase FCM HTTP v1)로 보내기(2026-12-06) — WebCrypto(RS256)만 써서 Cloudflare Workers · node 양쪽에서 돈다. 시험: scripts/app-push.test.ts(가짜 전송)
 * 근거: 참고 앱 안드로이드는 FCM '데이터 메시지'만 받고 화면 알림은 앱이 직접 만든다(명세 04 1-1). 그래서 꾸러미에 notification 칸이 없다.
 *   서비스 계정 열쇠로 짧은 접근 토큰(범위 firebase.messaging)을 받아 55분 다시 쓴다(구글: 1시간 유효).
 *   UNREGISTERED · 404 → 죽은 토큰(gone). 429 · 5xx → 잠깐의 실패. 401 → 접근 토큰을 버리고 다음에 새로 받는다.
 * 열쇠 이름(값은 코드 · 저장소 · 로그에 없다):
 *   FCM_SERVICE_ACCOUNT  워커 비밀값 — 파이어베이스 프로젝트 설정 › 서비스 계정 › '새 비공개 키 생성'으로 받은 JSON 파일 내용 전체
 */
export const FCM_SECRET_NAMES = ["FCM_SERVICE_ACCOUNT"] as const;
export type FcmConfig = { projectId: string; clientEmail: string; privateKeyPem: string; tokenUri: string };
/** 안드로이드 꾸러미 — 데이터 칸(전부 글자)만. high = 바로 깨움(사람이 필요 · 끝 · 실패), normal = 진행 중 걸음 */
export type FcmMessage = { data: Record<string, string>; priority: "high" | "normal"; ttlS: number };
export interface FcmSender { send(token: string, message: FcmMessage): Promise<ApnsResult> }

type Env = Record<string, string | undefined>;
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

/** 서비스 계정 JSON 이 모양에 맞을 때만 — 아니면 null(보내지 않는다). 값은 오류에 넣지 않는다 */
export function fcmConfig(env: Env = process.env): FcmConfig | null {
  const raw = env.FCM_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  let json: Record<string, unknown>;
  try { json = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  const projectId = typeof json.project_id === "string" ? json.project_id : "";
  const clientEmail = typeof json.client_email === "string" ? json.client_email : "";
  const privateKeyPem = typeof json.private_key === "string" ? json.private_key.replace(/\\n/g, "\n") : "";
  if (!/^[a-z0-9-]{4,40}$/.test(projectId) || !/@.+\.iam\.gserviceaccount\.com$/.test(clientEmail) || !/BEGIN PRIVATE KEY/.test(privateKeyPem)) return null;
  return { projectId, clientEmail, privateKeyPem, tokenUri: GOOGLE_TOKEN };
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const text = (value: string) => b64url(new TextEncoder().encode(value));
async function importRsaKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

/** 구글 접근 토큰을 받기 위한 서명 문서(JWT, RS256) */
export async function fcmAssertion(config: FcmConfig, nowSec: number): Promise<string> {
  const head = `${text(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${text(JSON.stringify({ iss: config.clientEmail, scope: SCOPE, aud: config.tokenUri, iat: nowSec, exp: nowSec + 3600 }))}`;
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await importRsaKey(config.privateKeyPem), new TextEncoder().encode(head)));
  return `${head}.${b64url(signature)}`;
}

const TOKEN_REUSE_S = 55 * 60;
/** FCM 등록 토큰 모양(글자 · 숫자 · : _ -) */
export const FCM_TOKEN = /^[A-Za-z0-9:_-]{100,4096}$/;

export function fcmSender(config: FcmConfig, transport: typeof fetch = fetch, nowSec: () => number = () => Math.floor(Date.now() / 1000)): FcmSender {
  let cached: { token: string; at: number } | null = null;
  const accessToken = async (): Promise<string | null> => {
    const now = nowSec();
    if (cached && now - cached.at < TOKEN_REUSE_S) return cached.token;
    try {
      const res = await transport(config.tokenUri, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${await fcmAssertion(config, now)}`, redirect: "manual", signal: AbortSignal.timeout(10_000) });
      const json = await res.json().catch(() => null) as { access_token?: unknown } | null;
      if (!res.ok || typeof json?.access_token !== "string") return null;
      cached = { token: json.access_token, at: now };
      return cached.token;
    } catch { return null; }
  };
  return {
    async send(token, message) {
      if (!FCM_TOKEN.test(token)) return { ok: false, gone: true, retryable: false, status: 400 };
      const bearer = await accessToken();
      if (!bearer) return { ok: false, gone: false, retryable: true, status: 0 };
      const body = { message: { token, data: message.data, android: { priority: message.priority === "high" ? "HIGH" : "NORMAL", ttl: `${message.ttlS}s` } } };
      let res: Response;
      try { res = await transport(`https://fcm.googleapis.com/v1/projects/${config.projectId}/messages:send`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" }, body: JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(10_000) }); }
      catch { return { ok: false, gone: false, retryable: true, status: 0 }; }
      if (res.ok) return { ok: true };
      const json = await res.json().catch(() => null) as { error?: { status?: unknown; details?: Array<{ errorCode?: unknown }> } } | null;
      const codes = [json?.error?.status, ...(json?.error?.details ?? []).map((item) => item?.errorCode)].filter((code): code is string => typeof code === "string");
      if (res.status === 401) cached = null;
      if (res.status === 404 || codes.includes("UNREGISTERED")) return { ok: false, gone: true, retryable: false, status: res.status };
      return { ok: false, gone: false, retryable: res.status === 401 || res.status === 429 || res.status >= 500, status: res.status };
    },
  };
}

/** 시험 · 미리보기용 가짜 */
export function fakeFcmSender(): FcmSender & { sent: Array<{ token: string; message: FcmMessage }>; failNext(token: string, result: ApnsResult): void } {
  const sent: Array<{ token: string; message: FcmMessage }> = [];
  const failures = new Map<string, ApnsResult>();
  return {
    sent,
    failNext(token, result) { failures.set(token, result); },
    async send(token, message) {
      const failure = failures.get(token);
      if (failure) { failures.delete(token); return failure; }
      sent.push({ token, message: JSON.parse(JSON.stringify(message)) as FcmMessage });
      return { ok: true };
    },
  };
}
