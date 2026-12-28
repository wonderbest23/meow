import assert from "node:assert/strict";

/*
 * 규칙: 기다리는 시간이 짧은 AI 호출(SCHEMA_MIN_WAIT_MS 보다 짧음)에는 답 모양 틀(output_config.format)을 보내지 않는다. 틀의 글은 지침에 그대로 있고, 받은 답은 부른 쪽이 검사한다.
 * 까닭: 틀은 처음 쓸 때 준비하는 시간이 더 들고 24시간 안 쓰면 다시 준비한다(공식 문서 build-with-claude/structured-outputs/earlier-models).
 *   2026-12-28 운영 첫 마디: 무슨 일인지 읽는 AI(talk-job, 상한 2.5초)가 준비하다 끊겨 공통 기준이 통째로 빠졌고, 시급 10,500원이 2027년 최저임금보다 낮은 것을 짚지 못했다. 2분 뒤 둘째 마디는 1.2초.
 *   늘 쓰는 손님이 많아야 안 걸리는 길이라, 손님이 적을수록 하루의 첫 손님이 걸린다.
 * 실제 AI · 네트워크 0
 */
import { completeJson, SCHEMA_MIN_WAIT_MS } from "../lib/llm/complete";
import { modelFor } from "../lib/llm/models";
import { readTalkJob } from "../lib/talk/read-job";

const realFetch = globalThis.fetch, beta = process.env.INTAKE_BETA_SAFETY;
delete process.env.INTAKE_BETA_SAFETY;
type Body = { system?: unknown; output_config?: { format?: { schema?: unknown }; effort?: string } };
const sent: Body[] = [];
let answer = "{\"ok\":true}";
globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body ?? "{}")));
  return Response.json({ id: "msg_test", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: answer }], usage: { input_tokens: 1, output_tokens: 1 } });
}) as typeof fetch;
const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
const ask = async (timeoutMs?: number) => {
  sent.length = 0;
  assert.deepEqual(await completeJson({ provider: "anthropic", apiKey: "test-key-not-real", model: modelFor("reader") }, { kind: "rule-short-wait", system: "s", user: "u", maxOutputTokens: 90, effort: "low", allowFallback: false, jsonSchema: { name: "x", schema }, anthropicJsonSchema: true, ...(timeoutMs ? { timeoutMs } : {}) }), { ok: true });
  return sent[0]!;
};

(async () => {
  try {
    for (const wait of [1_500, 2_500, SCHEMA_MIN_WAIT_MS - 1]) {
      const body = await ask(wait);
      assert.equal(body.output_config?.format, undefined, `${wait}ms — 틀을 보내지 않는다`);
      assert.ok(JSON.stringify(body.system).includes("additionalProperties"), `${wait}ms — 답 모양은 지침의 글로 알려 준다`);
      assert.equal(body.output_config?.effort, "low", `${wait}ms — 다른 설정은 그대로`);
    }
    for (const wait of [SCHEMA_MIN_WAIT_MS, 20_000, undefined]) assert.deepEqual((await ask(wait)).output_config?.format?.schema, schema, `${wait ?? "기본"}ms — 넉넉하면 틀을 그대로 보낸다`);
    // 대화의 읽는 AI — 손님이 답을 기다리는 길
    sent.length = 0; answer = "{\"task\":\"hiring-post\",\"shop\":\"mine\"}";
    assert.deepEqual(await readTalkJob({ provider: "anthropic", apiKey: "test-key-not-real", model: modelFor("talk") }, ["1월부터 일할 평일 저녁 알바 구하는 글 써줘요"]), { task: "hiring-post", shop: "mine" });
    assert.equal(sent[0]?.output_config?.format, undefined, "읽는 AI 는 준비 시간이 드는 틀을 쓰지 않는다");
    console.log("rule-llm-short-wait-no-schema: ok");
  } finally { globalThis.fetch = realFetch; if (beta !== undefined) process.env.INTAKE_BETA_SAFETY = beta; }
})().catch((error) => { console.error(error); process.exitCode = 1; });
