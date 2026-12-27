import { httpFailure, THINKING_HEADROOM, type LLMConfig, type LLMFailure } from "./complete";
import { holdCall } from "./spend";
import { recordLlmUsage } from "./usage";

/*
 * 도구를 쥔 대화의 한 걸음 — Claude 에게 (지침 · 도구 목록 · 대화)를 주고, 답(글 · 도구 부름)을 흘려 받는다.
 * 이 저장소의 호출 계층(lib/llm/complete.ts)과 같은 길을 쓴다: api.anthropic.com 으로 가는 fetch(워커에서 돈다 · 가짜 AI 가 같은 주소를 가로챈다),
 * 사용량은 recordLlmUsage(llm_usage)에 남는다. 걸음을 잇는 일(도구 실행 → 결과를 다시 주기)은 부르는 쪽(lib/talk/engine.ts)이 한다.
 *
 * 요청 모양(Anthropic Messages API, claude-api 스킬 문서 2026-11 기준):
 *   · 캐시: 지침 끝에 표시 하나(도구 정의 + 지침이 한 덩어리로 캐시된다), 대화의 마지막 블록에 하나(같은 손님 말 안의 다음 걸음이 앞 걸음을 다시 읽는다)
 *   · 생각: 따로 보내지 않는다(모델 기본 = 알아서). 깊이는 output_config.effort 로만 — 대화는 low. 생각 몫도 max_tokens 안에서 쓰므로 여유를 더한다
 *   · 도구 입력은 조각으로 흘러온다(eager_input_streaming) — 다 받은 뒤 JSON 으로 엄격히 읽고, 못 읽으면 invalid 로 표시한다(부르는 쪽이 오류 결과로 답한다)
 *   · 거절(stop_reason refusal) · 잘림(max_tokens)이면 그 걸음의 도구는 실행하지 않는다(부르는 쪽이 stopReason 을 본다)
 *   · 받은 블록(생각 블록 포함)은 손대지 않고 그대로 돌려준다 — 다음 걸음에 그대로 다시 보내야 한다
 */
export type ToolDefinition = { name: string; description: string; input_schema: Record<string, unknown> };
export type TurnBlock = { type: string; [key: string]: unknown };
export type TurnMessage = { role: "user" | "assistant"; content: string | TurnBlock[] };
export type ToolCall = { id: string; name: string; input: Record<string, unknown>; /** JSON 으로 읽지 못한 원문 — 있으면 실행하지 않는다 */ invalid?: string };
export type TurnUsage = { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; /** 서버 웹 검색 번 수(usage.server_tool_use.web_search_requests) — 0 이면 없다. 값은 lib/llm/cost.ts 한 곳 */ webSearchRequests?: number };
export type ToolTurnResult = {
  ok: boolean;
  /** 받은 블록 그대로(글 · 생각 · 도구 부름) — 다음 요청의 assistant 내용으로 그대로 쓴다 */
  content: TurnBlock[];
  text: string;
  calls: ToolCall[];
  stopReason: string | null;
  usage: TurnUsage | null;
  failure?: LLMFailure["code"];
};
export type ToolTurnParams = {
  system: string;
  tools: ToolDefinition[];
  messages: TurnMessage[];
  maxOutputTokens: number;
  effort?: "low" | "medium" | "high";
  kind: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** 거절을 다른 모델로 이어 받게 할지(서버 쪽 대체, beta) — 모델이 받는 이름일 때만 켠다(lib/talk/config.ts) */
  fallbacks?: boolean;
  onText?: (chunk: string) => void;
  /** Anthropic 서버 도구(예: 웹 검색 web_search_20260209) — 정의 그대로 tools 끝에 붙인다(eager_input_streaming 없음). 서버가 실행하고 결과 블록이 같은 답에 온다 */
  serverTools?: Array<Record<string, unknown>>;
  /** 서버 도구가 돌기 시작할 때(server_tool_use 블록 시작) — 상태 한 줄을 내는 데만 쓴다 */
  onServerTool?: (name: string) => void;
  /**
   * 도구 강제(tool_choice tool) — 다음 말 채우기(lib/talk/next-say-fill.ts)만 쓴다. 받는 모델에만(Haiku 5.5 — Sonnet 5.5 · Opus 5.5 는 400).
   * 강제 도구 호출은 생각 없이 도구부터 쓰므로 max_tokens 에 생각 몫을 더하지 않는다(claude-api 문서 Migrating to Claude Haiku 5.5 'Forced tool calls skip thinking')
   */
  toolChoice?: { type: "tool"; name: string } | { type: "none" };
};

const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);

/** 마지막 메시지의 마지막 블록에 캐시 표시를 단 사본 — 넘겨받은 대화는 바꾸지 않는다(표시가 걸음마다 쌓이지 않게) */
export function withTailCache(messages: TurnMessage[]): TurnMessage[] {
  const last = messages.at(-1);
  if (!last) return messages;
  const blocks: TurnBlock[] = typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content.map((block) => ({ ...block }));
  const tail = blocks.at(-1);
  if (!tail || !["text", "tool_result"].includes(tail.type)) return messages;
  blocks[blocks.length - 1] = { ...tail, cache_control: { type: "ephemeral" } };
  return [...messages.slice(0, -1), { role: last.role, content: blocks }];
}

export function toolTurnBody(model: string, params: ToolTurnParams) {
  const effort = params.effort ?? "low";
  return {
    model,
    max_tokens: params.maxOutputTokens + (params.toolChoice?.type === "tool" ? 0 : THINKING_HEADROOM[effort]),
    stream: true,
    output_config: { effort },
    system: [{ type: "text", text: params.system, cache_control: { type: "ephemeral" } }],
    tools: [...params.tools.map((tool) => ({ ...tool, eager_input_streaming: true })), ...(params.serverTools ?? [])],
    messages: withTailCache(params.messages),
    ...(params.fallbacks ? { fallbacks: "default" } : {}),
    ...(params.toolChoice ? { tool_choice: params.toolChoice } : {}),
  };
}

export async function streamToolTurn(config: LLMConfig, params: ToolTurnParams): Promise<ToolTurnResult> {
  const startedAt = Date.now();
  const empty = (failure: LLMFailure["code"]): ToolTurnResult => ({ ok: false, content: [], text: "", calls: [], stopReason: null, usage: null, failure });
  let finish: (result: ToolTurnResult) => Promise<void> = async () => undefined;
  const done = async (result: ToolTurnResult) => {
    await finish(result);
    const usage = result.usage ? { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens, cacheReadTokens: result.usage.cacheReadTokens, cacheWriteTokens: result.usage.cacheWriteTokens, ...(result.usage.webSearchRequests ? { webSearchRequests: result.usage.webSearchRequests } : {}) } : undefined;
    console.log("[llm] call", JSON.stringify({ kind: params.kind, provider: "anthropic", model: config.model, ok: result.ok, validation: "tools", code: result.failure, stop: result.stopReason, elapsedMs: Date.now() - startedAt, inputTokens: usage?.inputTokens ?? null, outputTokens: usage?.outputTokens ?? null, cacheRead: usage?.cacheReadTokens ?? null }));
    await recordLlmUsage(params.kind, "anthropic", result.ok, usage, { model: config.model, elapsedMs: Date.now() - startedAt, ...(result.failure ? { failureCode: result.failure } : {}) });
    return result;
  };
  if (config.provider !== "anthropic" || !config.apiKey) return empty("unavailable");
  const timeout = AbortSignal.timeout(params.timeoutMs ?? 60_000);
  const signal = params.signal && typeof AbortSignal.any === "function" ? AbortSignal.any([timeout, params.signal]) : timeout;
  const failed = (error: unknown): LLMFailure["code"] => (params.signal?.aborted ? "cancelled" : timeout.aborted || (error instanceof Error && error.name === "TimeoutError") ? "timeout" : "unavailable");

  const body = toolTurnBody(config.model, params);
  const settle = await holdCall({ model: config.model, input: [JSON.stringify([body.system, body.tools, body.messages])], maxOutputTokens: body.max_tokens, searches: (params.serverTools ?? []).reduce((sum, tool) => sum + (Number(tool.max_uses) || 0), 0) });
  if (!settle) return empty("quota_exhausted");
  finish = (result) => settle({ ok: result.ok, usage: result.usage, failure: result.failure });

  let response: Response;
  try {
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": config.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json", ...(params.fallbacks ? { "anthropic-beta": FALLBACK_BETA } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch (error) { return done(empty(failed(error))); }
  if (!response.ok || !response.body) {
    const status = response.status;
    // 크레딧 부족은 400 으로 온다 — 상태 번호만 보면 '잘못된 요청'으로 남아 사장님께 알림이 안 간다(2026-12-25 대조). 그 밖은 상태 번호대로
    const told = response.ok ? null : await httpFailure(response, "anthropic");
    const code: LLMFailure["code"] = told?.code === "quota_exhausted" ? "quota_exhausted" : status === 429 ? "rate_limited" : status === 401 || status === 403 ? "authentication" : status === 400 || status === 404 || status === 413 ? "invalid_request" : "unavailable";
    console.error(`[llm] failure kind=${params.kind} provider=anthropic status=${status} code=${code}`);
    return done(empty(code));
  }

  const blocks: TurnBlock[] = [], partial = new Map<number, string>(), invalid = new Map<number, string>();
  let usage: Record<string, unknown> = {}, stopReason: string | null = null, completed = false, broken: LLMFailure["code"] | undefined;
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = "";
  const handle = (payload: Record<string, unknown>) => {
    const index = typeof payload.index === "number" ? payload.index : -1;
    if (payload.type === "message_start") usage = { ...usage, ...((payload.message as { usage?: Record<string, unknown> } | undefined)?.usage ?? {}) };
    else if (payload.type === "content_block_start" && index >= 0) {
      blocks[index] = { ...(payload.content_block as TurnBlock) };
      if (blocks[index].type === "server_tool_use" && typeof blocks[index].name === "string") params.onServerTool?.(blocks[index].name as string);
    }
    else if (payload.type === "content_block_delta" && blocks[index]) {
      const delta = (payload.delta ?? {}) as { type?: string; text?: string; partial_json?: string; thinking?: string; signature?: string; citation?: unknown };
      const block = blocks[index];
      if (delta.type === "text_delta" && typeof delta.text === "string") { block.text = `${typeof block.text === "string" ? block.text : ""}${delta.text}`; params.onText?.(delta.text); }
      else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") partial.set(index, `${partial.get(index) ?? ""}${delta.partial_json}`);
      else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") block.thinking = `${typeof block.thinking === "string" ? block.thinking : ""}${delta.thinking}`;
      else if (delta.type === "signature_delta" && typeof delta.signature === "string") block.signature = delta.signature;
      // 웹 검색 인용(citations_delta — 하나씩 온다, 공식 문서 build-with-claude/citations). 블록에 받은 그대로 쌓아 다음 걸음에 돌려보낸다(encrypted_index 는 돌려보내야 한다). 출처 줄은 lib/talk/web-sources.ts 가 읽는다
      else if (delta.type === "citations_delta" && delta.citation && typeof delta.citation === "object") block.citations = [...(Array.isArray(block.citations) ? block.citations : []), delta.citation];
    } else if (payload.type === "content_block_stop" && blocks[index]?.type === "tool_use") {
      // 도구 입력은 다 받은 뒤 엄격히 읽는다 — 잘렸거나 틀린 JSON 을 반쯤 읽어 실행하지 않는다
      const raw = partial.get(index) ?? "";
      let input: unknown = {};
      try { input = raw.trim() ? JSON.parse(raw) : {}; } catch { invalid.set(index, raw); }
      blocks[index].input = input && typeof input === "object" && !Array.isArray(input) ? input : (invalid.set(index, raw), {});
    } else if (payload.type === "content_block_stop" && blocks[index]?.type === "server_tool_use") {
      // 서버 도구 입력도 조각으로 온다 — 다음 걸음에 그대로 돌려보내도록 읽어 둔다(우리가 실행하지 않는다)
      const raw = partial.get(index) ?? "";
      try { const input = raw.trim() ? JSON.parse(raw) : blocks[index].input ?? {}; if (input && typeof input === "object" && !Array.isArray(input)) blocks[index].input = input; } catch { /* 서버가 실행한 입력 — 못 읽으면 받은 그대로 */ }
    } else if (payload.type === "message_delta") {
      usage = { ...usage, ...((payload.usage as Record<string, unknown> | undefined) ?? {}) };
      const reason = (payload.delta as { stop_reason?: string } | undefined)?.stop_reason;
      if (typeof reason === "string") stopReason = reason;
    } else if (payload.type === "message_stop") completed = true;
    else if (payload.type === "error") broken = "unavailable";
  };
  try {
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";
      for (const event of events) for (const line of event.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw || raw === "[DONE]") continue;
        try { handle(JSON.parse(raw) as Record<string, unknown>); } catch { /* 읽지 못한 줄은 건너뛴다 */ }
      }
    }
  } catch (error) { broken = failed(error); }

  const content = blocks.filter(Boolean);
  const text = content.filter((block) => block.type === "text" && typeof block.text === "string").map((block) => block.text as string).join("");
  const calls: ToolCall[] = blocks.flatMap((block, index) => (block?.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string"
    ? [{ id: block.id, name: block.name, input: block.input as Record<string, unknown>, ...(invalid.has(index) ? { invalid: invalid.get(index) } : {}) }] : []));
  const failure: LLMFailure["code"] | undefined = broken ?? (!completed ? "unavailable" : stopReason === "refusal" ? "refusal" : stopReason === "max_tokens" || stopReason === "model_context_window_exceeded" ? "output_limit" : undefined);
  const seen = Object.keys(usage).length > 0;
  // 서버 웹 검색 번 수 — 검색은 토큰과 따로 '번'으로 청구된다(사용량 기록에 값 줄로 남긴다 — lib/llm/usage.ts)
  const searches = count((usage.server_tool_use as { web_search_requests?: unknown } | undefined)?.web_search_requests);
  return done({
    ok: !failure, content, text, calls, stopReason, ...(failure ? { failure } : {}),
    usage: seen ? { inputTokens: count(usage.input_tokens) + count(usage.cache_read_input_tokens) + count(usage.cache_creation_input_tokens), outputTokens: count(usage.output_tokens), cacheReadTokens: count(usage.cache_read_input_tokens), cacheWriteTokens: count(usage.cache_creation_input_tokens), ...(searches ? { webSearchRequests: searches } : {}) } : null,
  });
}
