import { IntegrationError, type Fetch, type SmsKeys, type SmsPort, type TextMessage } from "./port";

/*
 * 알리고 — 손님 자기 알리고 열쇠로 문자(SMS · LMS). 알리고는 **부르는 쪽 IP 를 미리 등록**해야 해서 Cloudflare Workers 에서 직접 부르지 못한다.
 * 그래서 사장님 문자에 쓰는 고정 IP 중계 서버(ops/owner-sms/relay.py)의 새 길(v5 · ALIGO_RELAY_PATH)로 서명한 요청을 보내고, 중계가 알리고에 그대로 넘긴다.
 *   중계 주소   OWNER_SMS_RELAY_URL(기존 사장님 문자 중계 주소)과 같은 서버 · 길만 ALIGO_RELAY_PATH. 서명 열쇠 OWNER_SMS_RELAY_SECRET · 모드 OWNER_SMS_MODE(기존 규칙 그대로)
 *   발송 서버 IP INTEGRATIONS_RELAY_IP — 손님이 알리고 관리자에 등록할 값. 공개 저장소에 적지 않고 환경값에서만 읽는다. 셋 중 하나라도 없으면 알리고 줄은 준비 중
 *   서명       HMAC-SHA256(열쇠, "<초>\nPOST\n<길>\n<본문>") 16진 → x-oneul-time · x-oneul-signature(기존 lib/notify/owner-sms-relay.ts 와 같은 꼴, 길만 다르다)
 *   요청       { version: 5, kind: "customer-key", op: "remain" | "send", nonce, mode, key, userId, [sender, receivers, msg, msgType] }
 *   답         결과 코드 · 성공/실패 건수 · 메시지 번호 · 종류(send) 또는 남은 건수(remain)만 — 중계는 열쇠 · 번호 · 글을 남기지 않는다
 *   리다이렉트 따르지 않는다(redirect "manual" → 3xx 는 실패)
 * 알리고 문서(smartsms.aligo.in/admin/api/spec.html)는 2026-12-09 자동 읽기가 막혀(403) 원문을 확인하지 못했다. 보내기 칸 · 답 칸은 운영 중인 사장님 문자 중계가 쓰는 것과 같고,
 * 잔여 건수 답(SMS_CNT · LMS_CNT · MMS_CNT)과 발신번호 목록 조회 API 는 확인하지 못했다 — 보내는 번호는 손님이 적는다(status 의 senders = 그 번호).
 * 규칙 시험: scripts/integrations-connect.test.ts · scripts/integrations-send.test.ts · python3 ops/owner-sms/test_relay.py
 */
type Env = Record<string, string | undefined>;
export const ALIGO_RELAY_PATH = "/_oneulstart/customer-key-sms";
export const RELAY_URL_ENV = "OWNER_SMS_RELAY_URL";
export const RELAY_SECRET_ENV = "OWNER_SMS_RELAY_SECRET";
export const RELAY_MODE_ENV = "OWNER_SMS_MODE";
export const RELAY_IP_ENV = "INTEGRATIONS_RELAY_IP";
const OWNER_RELAY_PATH = "/_oneulstart/support-owner-sms";

export type AligoRelayConfig = { endpoint: string; secret: string; mode: "test" | "live"; ip: string };

/** 중계 설정 — 기존 사장님 문자 중계 규칙(https · 정해진 길 · 계정 · 포트 · 질의 없음)을 그대로 따른다. 하나라도 틀리면 null */
export function aligoRelayConfig(env?: Env | null): AligoRelayConfig | null {
  const source = env ?? (typeof process === "undefined" ? {} : process.env);
  const raw = source[RELAY_URL_ENV]?.trim(), secret = source[RELAY_SECRET_ENV]?.trim() ?? "", mode = source[RELAY_MODE_ENV]?.trim(), ip = source[RELAY_IP_ENV]?.trim() ?? "";
  if (!raw || !/^[A-Za-z0-9_-]{43,128}$/.test(secret) || (mode !== "test" && mode !== "live")) return null;
  if (!/^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(ip)) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || url.pathname !== OWNER_RELAY_PATH || url.username || url.password || url.search || url.hash || url.port) return null;
  return { endpoint: `${url.origin}${ALIGO_RELAY_PATH}`, secret, mode, ip };
}

const encoder = new TextEncoder();
async function hmacHex(secret: string, text: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
export const aligoRelaySignature = (secret: string, timestamp: string, body: string) => hmacHex(secret, `${timestamp}\nPOST\n${ALIGO_RELAY_PATH}\n${body}`);

type RelayReceipt = { status?: unknown; code?: unknown; op?: unknown; success?: unknown; failed?: unknown };
const count = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null);
const digits = (value: string | undefined) => (value ?? "").replace(/\D/g, "");
const DOWN = "업체가 지금 답하지 않아요. 잠시 뒤 다시 해 주세요.";

export function aligoPort(fetcher: Fetch, config: AligoRelayConfig, opts: { now?: () => number; nonce?: () => string } = {}): SmsPort {
  const now = opts.now ?? Date.now;
  const nonce = opts.nonce ?? (() => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join(""));
  const call = async (keys: SmsKeys, op: "remain" | "send", extra: Record<string, unknown> = {}): Promise<RelayReceipt> => {
    if (!keys.apiKey || !keys.userId) throw new IntegrationError("bad_key", "열쇠가 없어요.");
    const body = JSON.stringify({ version: 5, kind: "customer-key", op, nonce: nonce(), mode: config.mode, key: keys.apiKey, userId: keys.userId, ...extra });
    const timestamp = String(Math.floor(now() / 1000));
    let response: Response;
    try {
      response = await fetcher(config.endpoint, {
        method: "POST", redirect: "manual",
        headers: { "Content-Type": "application/json", "x-oneul-time": timestamp, "x-oneul-signature": await aligoRelaySignature(config.secret, timestamp, body) }, body,
      });
    } catch { throw new IntegrationError("vendor_down", "업체에 닿지 못했어요. 잠시 뒤 다시 해 주세요."); }
    // 3xx 는 따라가지 않는다 · 중계의 400 은 요청이 규칙 밖 · 나머지(서명 · 꺼짐 · 한도 · 밤)는 지금 못 보냄
    if (response.status >= 300 && response.status < 400) throw new IntegrationError("vendor_down", DOWN);
    const text = await response.text().catch(() => "");
    if (text.length > 4096) throw new IntegrationError("vendor_down", DOWN);
    if (response.status === 400) throw new IntegrationError("vendor_refused", "업체가 요청을 받지 않았어요.");
    if (!response.ok) throw new IntegrationError("vendor_down", DOWN);
    try { return JSON.parse(text) as RelayReceipt; } catch { throw new IntegrationError("vendor_down", "업체 답을 읽지 못했어요."); }
  };
  const remain = async (keys: SmsKeys) => {
    const out = await call(keys, "remain");
    if (out.status === "rejected") throw new IntegrationError("bad_key", "알리고가 받지 않았어요. API Key · 아이디와 알리고 관리자의 발송 서버 IP 등록을 확인해 주세요.");
    if (out.status !== "accepted" || out.op !== "remain") throw new IntegrationError("vendor_down", DOWN);
  };
  return {
    id: "aligo",
    async check(keys) { await remain(keys); },
    async status(keys) {
      await remain(keys);
      const sender = digits(keys.sender);
      return { balance: null, senders: /^0\d{8,10}$|^1\d{7}$/.test(sender) ? [sender] : [], channels: [] };
    },
    async templates() { return []; },
    async send(keys, message: TextMessage) {
      if (message.kind === "ATA") throw new IntegrationError("vendor_refused", "알리고로는 알림톡을 보내지 않아요.");
      const out = await call(keys, "send", { sender: digits(message.from), receivers: [...message.to], msg: message.text, msgType: message.kind });
      if (out.status === "rejected") throw new IntegrationError("vendor_refused", "알리고가 보내기를 받지 않았어요. 발신번호 등록 · 잔여 건수를 확인해 주세요.");
      const accepted = count(out.success), failed = count(out.failed);
      if ((out.status !== "accepted" && out.status !== "test_accepted") || out.op !== "send" || accepted === null || failed === null) throw new IntegrationError("vendor_down", DOWN);
      return { accepted, failed };
    },
  };
}
