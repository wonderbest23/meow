import { readFileSync } from "node:fs";
import { entrySubmission, isGreetingOnly } from "../app/plan/chat/intake-ui/model";
import assert from "node:assert/strict";
import { liveCommentConfig, streamLiveComment, tagScrubber } from "../lib/plan-builder/live-comment";
import type { LLMConfig } from "../lib/llm/complete";

const claude: LLMConfig = { provider: "anthropic", apiKey: "test-only", model: "claude-opus-5-5" };
const originalFetch = globalThis.fetch;

function sse(events: Array<Record<string, unknown>>, delayMs = 0) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const event of events) {
        if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
        controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
      }
      controller.close();
    },
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

async function main() {
  const previousModel = process.env.INTAKE_COMMENT_MODEL;
  try {
    // 1) 스트리밍: 추론 조각은 버리고 글자 조각만 순서대로, 첫 글자 시간 기록
    let body: Record<string, unknown> = {};
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return sse([
        { type: "message_start", message: { usage: { input_tokens: 120 } } },
        { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "" } },
        { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "여러 사람이 돈을 모아 부동산을 사는 구조는 " } },
        { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "금융 인허가 대상일 수 있어요." } },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 60 } },
        { type: "message_stop" },
      ], 5);
    }) as typeof fetch;
    const chunks: string[] = [];
    const timing = await streamLiveComment(claude, "사람들이 돈을 모아서 건물을 사는 사이트 만들고 싶어", chunk => chunks.push(chunk));
    assert.deepEqual(chunks, ["여러 사람이 돈을 모아 부동산을 사는 구조는 ", "금융 인허가 대상일 수 있어요."]);
    assert.equal(timing.ok, true);
    assert.equal(timing.model, "claude-opus-5-5");
    assert.ok(timing.firstTokenMs !== null && timing.firstTokenMs <= timing.totalMs, "첫 글자 시간을 전체 시간 안에서 기록");
    assert.equal(body.stream, true);
    assert.deepEqual(body.output_config, { effort: "low" }, "짧은 의견은 추론 강도 low");
    assert.ok(Number(body.max_tokens) > 300, "답변 몫(300)에 추론 여유를 더한다");
    assert.match(String(body.system), /질문으로 끝내지 마세요/);
    assert.equal(JSON.parse(String((body.messages as Array<{ content: string }>)[0].content)).idea, "사람들이 돈을 모아서 건물을 사는 사이트 만들고 싶어");

    // 2) 모델 비교: INTAKE_COMMENT_MODEL은 Claude 설정에만 적용
    process.env.INTAKE_COMMENT_MODEL = "claude-haiku-4-5";
    assert.equal(liveCommentConfig(claude)?.model, "claude-haiku-4-5");
    assert.equal(liveCommentConfig({ provider: "openai", apiKey: "k", model: "gpt-5.6-sol" })?.model, "gpt-5.6-sol");
    assert.equal(liveCommentConfig(null), null);
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return sse([{ type: "content_block_delta", delta: { type: "text_delta", text: "짧은 의견" } }, { type: "message_stop" }]);
    }) as typeof fetch;
    const haiku = await streamLiveComment(liveCommentConfig(claude)!, "반찬 가게", () => undefined);
    assert.equal(haiku.model, "claude-haiku-4-5");
    assert.equal(body.output_config, undefined, "Haiku에는 추론 강도를 보내지 않는다");

    // 3) 실패는 조용히: 서버 오류면 글자 없이 ok=false로 끝나고 예외를 던지지 않는다
    globalThis.fetch = (async () => Response.json({ error: { type: "overloaded_error", message: "busy" } }, { status: 529 })) as typeof fetch;
    const failed = await streamLiveComment(claude, "반찬 가게", () => assert.fail("실패 시 글자를 보내면 안 된다"));
    assert.equal(failed.ok, false);
    assert.equal(failed.firstTokenMs, null);

    console.log(`intake-live-comment: streaming deltas, low effort, first-token timing (${timing.firstTokenMs}ms of ${timing.totalMs}ms in fixture), model override, silent failure passed`);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousModel === undefined) delete process.env.INTAKE_COMMENT_MODEL;
    else process.env.INTAKE_COMMENT_MODEL = previousModel;
  }
}

/* 생각 메모 태그는 안의 글까지, 감싸는 태그는 태그만 — 조각이 어디서 끊겨도 같다 */
{
  const run = (chunks: string[]) => { const scrub = tagScrubber(); return chunks.map(chunk => scrub.push(chunk)).join(""); };
  const raw = "<reasoning>Key issue: 영업신고 ~120 chars.</reasoning>빵집은 영업신고가 필요할 수 있어요.";
  assert.equal(run([raw]), "빵집은 영업신고가 필요할 수 있어요.");
  assert.equal(run(raw.split("")), "빵집은 영업신고가 필요할 수 있어요.");
  assert.equal(run(["<interp", "retation>첫 고객이 어려울 수 있어요.</interpretation>"]), "첫 고객이 어려울 수 있어요.");
  assert.equal(run(["가격 < 원가면 남지 않아요."]), "가격 < 원가면 남지 않아요.");
}

/* 화면(2026-11-28): AI 한마디는 따로 뜨는 '참고 의견' 상자가 아니라 진행자 답장 말풍선. 앞에 보낸 말이 있으면 이번 말만 따로 읽는다 */
{
  const live = readFileSync(new URL("../app/plan/chat/intake-ui/LiveComment.tsx", import.meta.url), "utf8");
  assert.match(live, /className=\{styles\.assistantMessage\}[^>]*data-live-reply/, "AI 한마디는 진행자 답장 말풍선");
  assert.doesNotMatch(live, /AI 참고 의견<\/strong>|저장되지 않는 참고용/, "참고 의견 상자·딱지는 없앴다");
  const intake = readFileSync(new URL("../app/plan/chat/BusinessIntake.tsx", import.meta.url), "utf8");
  assert.match(intake, /const entry = earlier \? entrySubmission\(current\) : entrySubmission\(text\)/, "두 번째 말은 앞 말과 붙이지 않고 따로 읽는다");
  assert.match(intake, /aiReply=\{liveComment\.comment \?/, "선택지 화면에서도 AI 한마디는 손님 말 바로 아래(선택지 위)");
  assert.equal(entrySubmission("안녕?\n집앞에 1억짜리가게가있는데 거기 빵집열고싶어").kind, "confirm", "붙여 읽으면 물음표 때문에 다시 애매한 말이 된다(고치기 전 버그)");
  assert.equal(entrySubmission("집앞에 1억짜리가게가있는데 거기 빵집열고싶어").kind, "send", "이번 말만 읽으면 사업 이야기로 바로 시작");
  assert.equal(isGreetingOnly("안녕?"), true);
}

/* 순서(2026-12-01 사장님): 첫 말 뒤 AI 한마디가 다 나온 다음에 질문 — 질문이 먼저 뜨고 한마디가 그 위로 끼어들지 않게. 실패 · 꺼짐이면 바로, 늦어도 8초 뒤엔 질문 */
{
  const live = readFileSync(new URL("../app/plan/chat/intake-ui/LiveComment.tsx", import.meta.url), "utf8");
  assert.match(live, /export const LIVE_COMMENT_HOLD_MS = 8000;/);
  assert.match(live, /setComment\(\{ text: "", streaming: true \}\); setHolding\(true\);/, "보내자마자 입력 중 점을 보이고 질문을 붙잡는다");
  assert.match(live, /if \(response\.status !== 200 \|\| !response\.body\) throw new Error\("LIVE_COMMENT_OFF"\);/, "꺼짐(204)·실패면 바로 놓는다");
  assert.match(live, /setComment\(received\.trim\(\) \? \{ text: received\.trim\(\), streaming: false \} : null\); setHolding\(false\);/);
  assert.match(live, /return \{ comment, request, dismiss, holding \};/);
  const intake = readFileSync(new URL("../app/plan/chat/BusinessIntake.tsx", import.meta.url), "utf8");
  assert.match(intake, /key: "current", place: closingTurn [^\n]*value: \/\*[^*]*\*\/ liveComment\.holding \? null : <div ref=\{currentTur/, "한마디를 기다리는 동안 지금 질문 카드를 그리지 않는다");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
