import { completeJson, type LLMConfig } from "../llm/complete";
import { streamToolTurn } from "../llm/tool-turn";
import type { WorkAi } from "./types";

/*
 * 진짜 AI 연결 — 새 호출 코드를 만들지 않고 기존 공통 호출을 쓴다(사용량은 llm_usage 에 work_intake · work_transcribe 로 남는다).
 *   extract     글 → 목록 JSON: lib/llm/complete.ts 의 completeJson
 *   transcribe  그림 · PDF → 보이는 글: lib/llm/tool-turn.ts 의 streamToolTurn(내용 블록을 그대로 보낼 수 있는 유일한 공통 호출 — 도구 없이 한 걸음)
 * 부르는 쪽이 문(운영자 · 대화별 AI 비용 하루 상한 talkPlanCapReached)을 먼저 확인한다 — 자율 채팅의 문과 같은 것을 쓰면 된다.
 * 주의: 이 파일은 실제 AI 로 확인하지 못했다(2026-12-04, 실제 호출 금지). 켜기 전에 캡처 한 장으로 확인할 것.
 */
export const WORK_USAGE_INTAKE = "work_intake";
export const WORK_USAGE_TRANSCRIBE = "work_transcribe";

export function workAi(config: LLMConfig, options: { signal?: AbortSignal } = {}): WorkAi {
  return {
    extract: ({ system, user }) => completeJson(config, { system, user, maxOutputTokens: 3_000, kind: WORK_USAGE_INTAKE, timeoutMs: 60_000, allowFallback: false }),
    async transcribe({ system, mediaType, base64 }) {
      if (config.provider !== "anthropic") return null;
      const block = mediaType === "application/pdf"
        ? { type: "document", source: { type: "base64", media_type: mediaType, data: base64 } }
        : { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } };
      const result = await streamToolTurn(config, { system, tools: [], messages: [{ role: "user", content: [block, { type: "text", text: "Copy the text exactly." }] }], maxOutputTokens: 3_000, effort: "low", kind: WORK_USAGE_TRANSCRIBE, timeoutMs: 60_000, signal: options.signal });
      return result.ok && result.stopReason !== "refusal" && result.stopReason !== "max_tokens" ? result.text.trim() || null : null;
    },
  };
}
