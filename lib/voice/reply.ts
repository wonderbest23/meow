import type { VoiceReply } from "./session";

/*
 * 대화 엔진에 꽂는 곳 — 기존 자율 채팅(POST /api/talk)은 한 줄에 JSON 하나씩(NDJSON) 답을 흘려보낸다. 그 답에서 글 조각(type: "text")만 꺼내 돌려준다.
 * 카드 · 보기 칩 · 사업 이름 조각은 소리로 읽지 않는다(화면이 그대로 그린다 — onEvent 로 넘겨준다). 대화 엔진 코드는 고치지 않는다.
 *   const reply = ndjsonReply((text, signal) => fetch("/api/talk", { method: "POST", signal, body: JSON.stringify({ planId, message: text, history }) }), onEvent)
 * 규칙 시험: scripts/voice-core.test.ts
 */
export function ndjsonReply(send: (text: string, signal: AbortSignal) => Promise<Response>, onEvent?: (event: { type: string } & Record<string, unknown>) => void): VoiceReply {
  return async function* (text, signal) {
    const response = await send(text, signal);
    if (!response.ok || !response.body) throw new Error("reply failed");
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = "";
    const lines = function* (final: boolean): Generator<string> {
      for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) { const line = buffer.slice(0, at); buffer = buffer.slice(at + 1); if (line.trim()) yield line; }
      if (final && buffer.trim()) { const line = buffer; buffer = ""; yield line; }
    };
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
      for (const line of lines(done)) {
        let event: ({ type: string } & Record<string, unknown>) | null = null;
        try { event = JSON.parse(line); } catch { continue; }
        if (!event || typeof event.type !== "string") continue;
        if (event.type === "error") throw new Error("reply failed");
        if (event.type === "text" && typeof event.text === "string") yield event.text;
        else onEvent?.(event);
      }
      if (done) return;
    }
  };
}
