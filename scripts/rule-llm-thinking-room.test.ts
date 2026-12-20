import assert from "node:assert/strict";

/*
 * 규칙: 생각을 기본으로 하는 모델에는 답 상한(maxOutputTokens) 위에 생각 몫(THINKING_HEADROOM)을 더하고 effort 를 보낸다.
 *       effort 를 못 받는 모델(Claude Haiku 4.x · Claude 3 계열 — 보내면 400)에만 둘 다 보내지 않는다.
 * 까닭: 예전 코드는 이름에 haiku 가 들어가면 모두 '생각 없음'으로 봤다(Haiku 4.5 시절 규칙). Claude Haiku 5.5 는 생각(adaptive)이 기본으로 켜져 있고
 *       그 몫이 max_tokens 를 먹어서, 답 JSON 이 끝나기 전에 끊겨 빈 답(null)이 됐다 — 2026-12-20 실제 AI 표본: 900 상한에서 손님 문의 답 초안 19건 중 2건.
 *       운영에서 Haiku 5.5 를 쓰는 길(대화 읽기 · 다음 말 제안)도 같은 상한을 받는다.
 * 모델 목록은 비용 표(lib/llm/cost.ts MODEL_PRICES) 한 곳에서 읽는다 — 새 모델이 표에 오르면 이 시험도 그 모델을 본다.
 */
import { completeJson, THINKING_HEADROOM, anthropicTakesEffort } from "../lib/llm/complete";
import { MODEL_PRICES } from "../lib/llm/cost";

const realFetch = globalThis.fetch;
const sent: Array<Record<string, unknown>> = [];
globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body ?? "{}")));
  return Response.json({ id: "msg_test", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "{\"ok\":true}" }], usage: { input_tokens: 1, output_tokens: 1 } });
}) as typeof fetch;

const ANSWER = 900;
async function bodyFor(model: string, effort?: "low" | "medium" | "high") {
  sent.length = 0;
  const out = await completeJson({ provider: "anthropic", apiKey: "test-key-not-real", model }, {
    kind: "rule-thinking-room", system: "s", user: "u", maxOutputTokens: ANSWER, timeoutMs: 5_000, allowFallback: false,
    jsonSchema: { name: "x", schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } }, anthropicJsonSchema: true,
    ...(effort ? { effort } : {}),
  });
  assert.deepEqual(out, { ok: true }, `${model}: 가짜 답을 읽는다`);
  assert.equal(sent.length, 1, `${model}: 한 번만 부른다`);
  return sent[0] as { max_tokens: number; output_config?: { effort?: string } };
}

(async () => {
try {
  // 1) 표의 모든 현재 모델 — 생각 몫 + effort(기본 medium)
  const current = MODEL_PRICES.map((row) => row.prefix).filter((model) => model.startsWith("claude-"));
  assert.ok(current.includes("claude-haiku-5-5"), "표에 Claude Haiku 5.5 가 있어야 이 시험이 그 모델을 본다");
  for (const model of current) {
    assert.ok(anthropicTakesEffort(model), `${model}: effort 를 받는 모델`);
    const body = await bodyFor(model);
    assert.equal(body.output_config?.effort, "medium", `${model}: effort 를 보낸다`);
    assert.equal(body.max_tokens, ANSWER + THINKING_HEADROOM.medium, `${model}: 답 상한 위에 생각 몫(medium)을 더한다`);
  }
  assert.equal((await bodyFor("claude-haiku-5-5", "low")).max_tokens, ANSWER + THINKING_HEADROOM.low, "부른 쪽이 고른 effort 의 몫");

  // 2) effort 를 못 받는 옛 모델 — 둘 다 보내지 않는다(보내면 400)
  for (const model of ["claude-haiku-4-5", "claude-haiku-4-5-20251001", "claude-3-5-haiku-20241022", "claude-3-haiku-20240307"]) {
    assert.ok(!anthropicTakesEffort(model), `${model}: effort 를 못 받는 모델`);
    const body = await bodyFor(model);
    assert.equal(body.output_config?.effort, undefined, `${model}: effort 를 보내지 않는다`);
    assert.equal(body.max_tokens, ANSWER, `${model}: 생각 몫을 더하지 않는다`);
  }
  console.log("rule-llm-thinking-room: ok");
} finally {
  globalThis.fetch = realFetch;
}
})().catch((error) => { console.error(error); process.exitCode = 1; });
