import type { VoiceFailure } from "./types";

/*
 * 통화가 끝난 까닭 → 손님에게 보이는 한 줄. 표 하나(CALL_END_LINES) · 함수 하나(callEndReason)로만 정한다.
 * 규칙(scripts/rule-call-end-says-why.test.ts): 손님이 끊지 않았는데 통화가 끝나면 까닭 한 줄이 손님에게 보인다.
 *   손님이 끊음        → 빈 줄(통화 종료 글만)
 *   시작 길 답(서버)    → 404 꺼짐 · 429 하루 한도 · 401/403 로그인 · 409 이미 끝남 · 503 준비 중 · 그 밖 · 연결 안 됨(0)
 *   통화 상태 기계 실패 → 마이크 · 꺼짐 · 연결 안 됨 · 준비 늦음 · 거절. 통화 중(live)에 연결이 끊기면 '연결이 끊겼어요'
 *   이 기기에 음성이 없음(브라우저 음성 인식 없음)
 * 2026-12-07 운영 iOS 시뮬레이터: 마이크가 없어 통화가 끝났는데 까닭 없이 화면이 닫혔다.
 * 글은 쉬운 한국어 한 줄 · 40자 안 · 업체 · 서버가 준 문장은 쓰지 않는다.
 */
export const CALL_END_LINES = {
  mic: "마이크를 쓸 수 없어요. 설정에서 마이크 사용을 켜 주세요.",
  off: "음성 대화는 아직 준비 중이에요.",
  unreachable: "연결이 잘 안 돼요. 잠시 뒤에 다시 걸어 주세요.",
  starting: "준비가 늦어지고 있어요. 잠시 뒤에 다시 걸어 주세요.",
  refused: "지금은 음성 대화를 쓸 수 없어요. 잠시 뒤에 다시 걸어 주세요.",
  dropped: "연결이 끊겼어요. 다시 걸어 주세요.",
  limit: "오늘 쓸 수 있는 음성 대화를 다 썼어요. 내일 다시 걸어 주세요.",
  signedOut: "로그인이 풀렸어요. 다시 로그인한 뒤 걸어 주세요.",
  noVoice: "이 기기에서는 음성 대화를 쓸 수 없어요.",
  /** '연결 중…' 시간 제한(lib/voice/session.ts VOICE_CONNECT_LIMIT_MS) — 마이크 권한 창에 답하지 않았을 때가 가장 흔하다(2026-12-08 사이트 점검) */
  timeout: "연결이 너무 오래 걸려요. 마이크 허용을 확인해 주세요.",
} as const;
export type CallEndLine = keyof typeof CALL_END_LINES;

export type CallEnd =
  /** 손님이 끊기를 눌렀다 */ | { by: "customer" }
  /** 시작 길(/api/talk/voice start)의 답 — 0 은 답이 오지 않음 */ | { by: "server"; status: number }
  /** 통화 상태 기계(lib/voice/session.ts)가 실패로 끝났다 — wasLive: 통화 중이었는지 */ | { by: "failure"; failure: VoiceFailure; wasLive: boolean }
  /** 이 기기에서 쓸 음성 부품이 없다 */ | { by: "no_voice" };

/** 상태 기계 실패 종류 → 표의 줄 */
export const FAILURE_LINE: Record<VoiceFailure, CallEndLine> = { mic: "mic", off: "off", unreachable: "unreachable", starting: "starting", refused: "refused", timeout: "timeout" };

/** 서버 답 번호 → 표의 줄 */
export function serverLine(status: number): CallEndLine {
  if (status === 404) return "off";
  if (status === 429) return "limit";
  if (status === 401 || status === 403) return "signedOut";
  if (status === 409) return "dropped";
  if (status === 503) return "starting";
  return "unreachable";
}

/** 까닭 한 줄 — 손님이 끊었을 때만 빈 줄 */
export function callEndReason(end: CallEnd): string {
  switch (end.by) {
    case "customer": return "";
    case "server": return CALL_END_LINES[serverLine(end.status)];
    case "no_voice": return CALL_END_LINES.noVoice;
    case "failure": return CALL_END_LINES[end.wasLive && (end.failure === "unreachable" || end.failure === "starting") ? "dropped" : FAILURE_LINE[end.failure] ?? "unreachable"];
  }
}
