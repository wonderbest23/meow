import type { VoiceTransport, VoiceVendor } from "../types";

/*
 * 전송 자리 — '기기 안'. 소리는 손님 기기와 업체(받아쓰기 · 말소리) 사이로만 오가고 방을 만들지 않는다. 열쇠가 필요 없다.
 * 방(LiveKit)은 방 안에서 듣고 말하는 서버 프로그램이 있을 때만 필요하다 — 지금 구조(기기 ↔ 받아쓰기 업체 직접 · 말소리는 서버 길)에는 없다.
 */
export const DEVICE_TRANSPORT_VENDOR: VoiceVendor = { id: "device", slot: "transport", label: "기기 안", keys: [], wired: true, docs: "https://docs.soniox.com/guides/websocket-authentication" };
export const deviceTransport: VoiceTransport = {
  vendor: DEVICE_TRANSPORT_VENDOR,
  async join({ callId, identity }) { return { url: "", room: `device-${callId}`, identity, token: "", expiresAt: 0 }; },
  async leave() { /* 방이 없다 */ },
};
