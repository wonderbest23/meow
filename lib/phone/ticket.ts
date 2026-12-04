/*
 * 통화표 — 서버가 서명한 작은 표. 표를 따로 저장하지 않고(운영 DB 표 없음) 화면이 대화 카드에 들고 있다가 시작 · 진행 · 끊기 때 그대로 돌려준다.
 * 서버는 서명(HMAC-SHA256)과 주인 · 기한을 본다 — 번호 · 질문을 고친 표, 남의 표, 기한이 지난 표는 받지 않는다. 같은 통화를 두 번 거는 것은 service.ts 가 공유 카운터로 막는다.
 * 담는 것: 통화 번호 · 주인(ownerHash) · 단계(ask: 승인 전 / live: 건 뒤) · 무슨 전화 · 상대 · 번호 · 물을 것 · 상호 · 기한 · (건 뒤) 업체 통화 번호 · 건 때 · 끊기 누른 때.
 * 소리 · 받아쓰기는 담지 않는다. WebCrypto 만 써서 Cloudflare Workers · 브라우저 · 시험에서 같다. 규칙 시험: scripts/talk-voice-phone.test.ts P5
 */
export type PhoneTicket = {
  v: 1; id: string; owner: string; stage: "ask" | "live";
  title: string; counterpart: string; to: string; questions: string[]; business?: string; exp: number;
  vendor?: string; vendorCallId?: string; startedAt?: number; hangupAt?: number;
};
/** 음성 대화 시작 표 — 통화 분을 서버 시각으로 재려고(화면이 보낸 시간을 믿지 않는다) */
export type VoiceTicket = { v: 1; id: string; owner: string; stage: "voice"; startedAt: number; exp: number };

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) => { let text = ""; for (const byte of bytes) text += String.fromCharCode(byte); return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64url = (text: string) => { const plain = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4)); return Uint8Array.from(plain, (char) => char.charCodeAt(0)); };
const hmacKey = (key: string, usage: KeyUsage) => crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, [usage]);

export async function signPayload(payload: object, key: string): Promise<string> {
  if (!key) throw new Error("no signing key");
  const body = b64url(encoder.encode(JSON.stringify(payload)));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(key, "sign"), encoder.encode(body)));
  return `${body}.${b64url(signature)}`;
}

/** 서명이 맞고 기한(exp) 안이면 내용, 아니면 null(오류를 내지 않는다) */
export async function readPayload<T extends { exp: number }>(token: unknown, key: string, now: number): Promise<T | null> {
  try {
    if (!key || typeof token !== "string" || token.length > 8000) return null;
    const [body, signature, extra] = token.split(".");
    if (!body || !signature || extra !== undefined) return null;
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(key, "verify"), unb64url(signature), encoder.encode(body));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(unb64url(body))) as T;
    return payload && typeof payload.exp === "number" && payload.exp >= now ? payload : null;
  } catch { return null; }
}

export const signTicket = (ticket: PhoneTicket, key: string) => signPayload(ticket, key);
export async function readTicket(token: unknown, key: string, now: number): Promise<PhoneTicket | null> {
  const ticket = await readPayload<PhoneTicket>(token, key, now);
  return ticket && ticket.v === 1 && (ticket.stage === "ask" || ticket.stage === "live") && typeof ticket.id === "string" && typeof ticket.owner === "string" && typeof ticket.to === "string" && Array.isArray(ticket.questions) ? ticket : null;
}
export async function readVoiceTicket(token: unknown, key: string, now: number): Promise<VoiceTicket | null> {
  const ticket = await readPayload<VoiceTicket>(token, key, now);
  return ticket && ticket.v === 1 && ticket.stage === "voice" && typeof ticket.startedAt === "number" ? ticket : null;
}
