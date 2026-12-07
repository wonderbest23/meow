import { VoiceError, type VoiceTransport, type VoiceVendor } from "../types";
import type { VoiceEnv } from "../config";

/*
 * 전송 자리의 예비 — LiveKit(실시간 음성 방). 입장 표 발급 코드는 연결됨(wired: true). 지금 음성 대화는 이 자리를 쓰지 않는다:
 *   손님 기기가 받아쓰기 업체(Soniox)에 짧은 열쇠로 직접 붙고, 말소리는 서버 길(ElevenLabs)로 받는다 — 방 안에서 듣고 말하는 프로그램(에이전트)이 없으므로
 *   방이 필요 없다. 전송 자리는 '기기 안'(lib/voice/providers/device.ts)이 맡는다. 방 안 프로그램을 따로 둔 서버에 올리면 이 업체로 바꿔 끼운다.
 * 공식 문서에서 확인한 것(2026-12-04, 2026-12-07 다시 읽음 — 문서는 서명 방식을 적지 않고 '비밀값으로 서명'만 적는다. HS256 은 공식 서버 SDK 의 AccessToken):
 *   입장 표   JWT. 서버에서만 만든다("Generating a token requires API keys so it must be created on a backend server").
 *             서명 HS256 · 비밀값은 API secret(UTF-8) · iss = API key · sub = 참가자 이름 · nbf · exp · video: { room, roomJoin, canPublish, canSubscribe }
 *             (docs.livekit.io/frontends/reference/tokens-grants · 공식 서버 SDK livekit/node-sdks 의 AccessToken.ts). 표 기본 수명은 SDK 에서 6시간 — 여기서는 10분으로 짧게.
 *   방        첫 참가자가 들어올 때 저절로 만들어진다("automatic room creation is on") — 따로 만들 필요 없음. 빈 방은 기본 300초 뒤 닫힌다.
 *   손님 기기 npm `livekit-client` 의 room.connect(url, token) · localParticipant.setMicrophoneEnabled(true) — 새 의존성이라 이번에는 넣지 않았다.
 *   Workers   표 만들기는 WebCrypto(HMAC) 만 쓰므로 Cloudflare Workers 에서 된다(아래 코드, 바깥 호출 없음).
 *             방 안에서 듣고 말하는 프로그램(에이전트)은 계속 떠 있는 Python/Node 프로세스라 Workers 에서는 못 돌린다 — 따로 둔 서버나 LiveKit Cloud 에 올린다.
 * 확인 못 한 것: 실제 서버가 이 표를 받아 주는지(가입 · 열쇠가 없어 불러 보지 않았다), 방 나가기 API 를 꼭 불러야 하는지.
 */
export const LIVEKIT_VENDOR: VoiceVendor = { id: "livekit", slot: "transport", label: "LiveKit", keys: ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"], wired: true, docs: "https://docs.livekit.io/frontends/reference/tokens-grants/" };
export const LIVEKIT_TICKET_SECONDS = 600;

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const encode = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));

/** 입장 표(JWT · HS256) — 그 방 하나에 들어가 말하고 듣는 권한만 */
export async function livekitToken(input: { apiKey: string; apiSecret: string; room: string; identity: string; nowSeconds: number; ttlSeconds?: number }): Promise<string> {
  const payload = { iss: input.apiKey, sub: input.identity, nbf: input.nowSeconds, exp: input.nowSeconds + (input.ttlSeconds ?? LIVEKIT_TICKET_SECONDS), video: { room: input.room, roomJoin: true, canPublish: true, canSubscribe: true } };
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(input.apiSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return `${body}.${base64url(signature)}`;
}

/** 열쇠가 없으면 '꺼짐'으로 실패한다(오류 문장을 밖에 보이지 않는다). 서버에서만 부른다 */
export function livekitTransport(env: VoiceEnv, now: () => number = Date.now): VoiceTransport {
  return {
    vendor: LIVEKIT_VENDOR,
    async join({ callId, identity }) {
      const url = env.LIVEKIT_URL, apiKey = env.LIVEKIT_API_KEY, apiSecret = env.LIVEKIT_API_SECRET;
      if (!url || !apiKey || !apiSecret) throw new VoiceError("off");
      const room = `voice-${callId}`, nowSeconds = Math.floor(now() / 1000);
      return { url, room, identity, token: await livekitToken({ apiKey, apiSecret, room, identity, nowSeconds }), expiresAt: (nowSeconds + LIVEKIT_TICKET_SECONDS) * 1000 };
    },
    // 방은 비면 저절로 닫힌다(기본 300초) — 바로 닫는 API 는 연결할 때 확인하고 넣는다
    async leave() { /* 자리 */ },
  };
}
