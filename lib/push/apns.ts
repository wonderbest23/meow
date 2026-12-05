import type { ApnsConfig } from "./config";
import type { ApnsMessage } from "./payload";

/*
 * 애플 푸시 서버(APNs)로 보내기(2026-12-06) — WebCrypto(ES256)만 써서 Cloudflare Workers · node 양쪽에서 돈다. 시험: scripts/app-push.test.ts(가짜 전송)
 *   서명 열쇠(JWT)는 50분 동안 다시 쓴다(애플: 20분~60분 사이에 새로 만들 것, 너무 자주 만들면 거절).
 *   410 · BadDeviceToken · Unregistered · DeviceTokenNotForTopic → 죽은 토큰(gone) — 그 기기는 더 보내지 않는다.
 *   429 · 5xx → 잠깐의 실패(다시 보내기는 작업 알림 길이 맡는다).
 * 확인할 것: 애플 서버는 HTTP/2 만 받는다. Workers 의 바깥 요청이 HTTP/2 로 붙는지는 운영에서 한 번 보내 봐야 안다(명세 06 10장 기술 위험 1).
 */

export type ApnsResult = { ok: true } | { ok: false; gone: boolean; retryable: boolean; status: number };
export interface PushSender { send(deviceToken: string, message: ApnsMessage): Promise<ApnsResult> }

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const text = (value: string) => b64url(new TextEncoder().encode(value));

async function importSigningKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

/** 애플 푸시 인증 토큰(JWT, ES256) — 서명은 r||s 64바이트(JWS 모양 그대로) */
export async function apnsJwt(config: ApnsConfig, nowSec: number): Promise<string> {
  const head = `${text(JSON.stringify({ alg: "ES256", kid: config.keyId }))}.${text(JSON.stringify({ iss: config.teamId, iat: nowSec }))}`;
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await importSigningKey(config.privateKeyPem), new TextEncoder().encode(head)));
  return `${head}.${b64url(signature)}`;
}

const TOKEN_REUSE_S = 50 * 60;
const GONE = new Set(["BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic", "ExpiredToken"]);

export function apnsSender(config: ApnsConfig, transport: typeof fetch = fetch, nowSec: () => number = () => Math.floor(Date.now() / 1000)): PushSender {
  let cached: { jwt: string; at: number } | null = null;
  return {
    async send(deviceToken, message) {
      if (!/^[0-9a-f]{64,200}$/.test(deviceToken)) return { ok: false, gone: true, retryable: false, status: 400 };
      const now = nowSec();
      if (!cached || now - cached.at >= TOKEN_REUSE_S) cached = { jwt: await apnsJwt(config, now), at: now };
      const headers: Record<string, string> = {
        authorization: `bearer ${cached.jwt}`,
        "apns-push-type": message.pushType,
        "apns-topic": message.topic,
        "apns-priority": String(message.priority),
        "content-type": "application/json",
      };
      if (message.collapseId) headers["apns-collapse-id"] = message.collapseId;
      let res: Response;
      try { res = await transport(`${config.host}/3/device/${deviceToken}`, { method: "POST", headers, body: JSON.stringify(message.body), redirect: "manual", signal: AbortSignal.timeout(10_000) }); }
      catch { return { ok: false, gone: false, retryable: true, status: 0 }; }
      if (res.status === 200) return { ok: true };
      const reason = await res.json().then((json: { reason?: unknown }) => (typeof json?.reason === "string" ? json.reason : ""), () => "");
      if (res.status === 410 || GONE.has(reason)) return { ok: false, gone: true, retryable: false, status: res.status };
      return { ok: false, gone: false, retryable: res.status === 429 || res.status >= 500, status: res.status };
    },
  };
}

/** 시험 · 미리보기용 가짜 — 보낸 것을 모아 두고, 정해 둔 토큰은 한 번 실패시킨다 */
export function fakeSender(): PushSender & { sent: Array<{ token: string; message: ApnsMessage }>; failNext(token: string, result: ApnsResult): void } {
  const sent: Array<{ token: string; message: ApnsMessage }> = [];
  const failures = new Map<string, ApnsResult>();
  return {
    sent,
    failNext(token, result) { failures.set(token, result); },
    async send(token, message) {
      const failure = failures.get(token);
      if (failure) { failures.delete(token); return failure; }
      sent.push({ token, message: JSON.parse(JSON.stringify(message)) as ApnsMessage });
      return { ok: true };
    },
  };
}
