/*
 * 통화 받아쓰기 합치기 — 참고 앱 코드 사실(명세 05 1-1): 실시간 받아쓰기 조각 {call_id, seq, speaker, text, final}, 앱은 저장된 확정 줄 + 아직 확정 안 된 줄을 합쳐 보인다.
 *   확정 줄   순서 번호(seq)마다 한 번 — 한 번 확정되면 다시 바뀌지 않는다(같은 seq 가 또 와도 한 줄)
 *   진행 줄   같은 seq 의 진행 줄은 덮어쓴다. 그 seq 가 확정되면 사라지고 확정 줄로 바뀐다
 *   말한 쪽   me = 우리 쪽(오늘창업 AI) · them = 상대. keys = 우리 쪽이 누른 전화 단추(자동 응답 메뉴 번호)
 * 규칙 시험: scripts/talk-voice-phone.test.ts P7
 */
export type PhoneSpeaker = "me" | "them";
export type PhoneLine = { id: string; seq: number; speaker: PhoneSpeaker; text: string; final: boolean; keys?: string };
export type PhoneTranscriptPiece = { seq: number; speaker: string; text: string; final: boolean; keys?: string };

const clean = (text: unknown) => (typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, 600) : "");

export function mergeTranscript(saved: readonly PhoneLine[], incoming: readonly PhoneTranscriptPiece[]): PhoneLine[] {
  const lines = new Map<number, PhoneLine>(saved.map((line) => [line.seq, line]));
  for (const piece of incoming) {
    const seq = Number(piece?.seq), text = clean(piece?.text);
    if (!Number.isInteger(seq) || seq < 0 || !text) continue;
    if (lines.get(seq)?.final) continue;
    const keys = typeof piece.keys === "string" && /^[0-9*#]{1,12}$/.test(piece.keys) ? piece.keys : undefined;
    lines.set(seq, { id: `l${seq}`, seq, speaker: piece.speaker === "me" ? "me" : "them", text, final: piece.final === true, ...(keys ? { keys } : {}) });
  }
  return [...lines.values()].sort((a, b) => a.seq - b.seq);
}
