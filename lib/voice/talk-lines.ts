import { talkAnswerId } from "../talk/history-sync";
import type { TalkMessage } from "../talk/protocol";
import type { VoiceLine } from "./session";

/*
 * 음성 대화에서 오간 말 → 대화 기록(글). 통화 상태 기계(lib/voice/session.ts)의 onLine 이 내는 줄(글만)을 대화 말풍선으로 바꾼다.
 *   손님 말   새 번호 — 같은 번호를 /api/talk 의 말 번호(clientMsgId)로 보내 서버 기록 · 하루 횟수와 한 줄로 맞춘다
 *   AI 답     바로 앞 손님 말의 답 번호(talkAnswerId) — 채팅과 같은 짝. 말하다 끊긴 답은 끊김 표시(cut)
 *   표시      channel: "voice"(명세 02 사실: 메시지 channel chat | voice). 손님 말이 없는 AI 말은 남기지 않는다(짝이 깨지지 않게)
 * 소리는 여기로 오지 않는다(글만). 규칙 시험: scripts/talk-voice-phone.test.ts V4
 */
export function createVoiceLineBridge(deps: { newId(): string; now(): number }) {
  let lastUser: string | null = null, answered = true;
  return {
    /** 지금 손님 말의 번호(답을 보낼 때 clientMsgId) */
    current: () => lastUser,
    take(line: VoiceLine): TalkMessage | null {
      const text = typeof line?.text === "string" ? line.text.trim() : "";
      if (!text) return null;
      if (line.role === "user") { lastUser = deps.newId(); answered = false; return { id: lastUser, role: "user", text, at: deps.now(), channel: "voice" }; }
      if (!lastUser || answered) return null;
      answered = true;
      return { id: talkAnswerId(lastUser), role: "assistant", text, at: deps.now(), channel: "voice", ...(line.cut ? { cut: true } : {}) };
    },
  };
}

export function voiceLinesToMessages(lines: readonly VoiceLine[], deps: { newId(): string; now(): number }): TalkMessage[] {
  const bridge = createVoiceLineBridge(deps);
  return lines.flatMap((line) => { const message = bridge.take(line); return message ? [message] : []; });
}
