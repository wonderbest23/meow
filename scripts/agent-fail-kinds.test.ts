import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_BRAIN_MODEL, createClaudeBrain, type ClaudeCall } from "../lib/agent/run/claude-brain";
import { CostMeter, memoryLedger } from "../lib/agent/run/cost-meter";
import { aiFailKind, FAIL_KIND_NAMES, FAIL_KINDS, failLine, hostLookupKind, resolvedKind } from "../lib/agent/run/fail-kinds";
import { privateAddress } from "../lib/agent/run/net-guard";
import { AgentRun } from "../lib/agent/run/runner";
import { blockedLine } from "../lib/agent/run/site-block";
import type { AgentAction, Brain, BrainInput } from "../lib/agent/run/types";
import { FakeWeb } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";
import { mv } from "../lib/measured/index.mjs";

/*
 * 실패 종류 규칙 — 막히거나 멈춘 까닭을 한 표(lib/agent/run/fail-kinds.ts)로 나눠 말한다. 가짜 AI · 가짜 웹(0원).
 * 2026-12-06 실물 시험: 없는 주소를 '내부 주소는 열지 않아요'로, 우리 요청 오류(400)를 'AI 에 연결하지 못해서'로 말했다.
 *   1) 표의 모든 종류: 손님 말은 구체 까닭 한 문장 + (대신할 길이 있으면) 물음 하나. 안전 막힘이 아닌 종류는 '내부 주소 · 안전'을 말하지 않는다
 *   2) 이름 풀이: 없는 이름 → 없는 주소 · 잠깐 못 풂 → 확인 못 함 · 내부로 풀림 → 내부 주소. 어느 쪽이든 그 주소는 열리지 않는다(보안 그대로)
 *   3) 엔진: 없는 주소로 가려 하면 두뇌에게 '없는 주소' 설명이 가고, 끝 말도 표의 손님 말이다. 사설 · 루프백 · 메타데이터 주소로 풀리는 이름은 계속 막힌다
 *   4) AI 호출 오류: 요청 오류(400) · 설정(401) · 붐빔(429 · 529) · 서비스 오류(5xx) · 연결 실패를 다른 말로
 *   5) 사이트가 막음: 그 한 줄도 같은 표에서 나온다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const SHOP = "https://shop.example/";
const steps = (actions: AgentAction[], seen: BrainInput[] = []): Brain => {
  let at = 0;
  return { wantsScreenshot: false, async next(input) { seen.push(JSON.parse(JSON.stringify(input)) as BrainInput); return actions[Math.min(at++, actions.length - 1)]; } };
};
const dnsError = (code: string) => Object.assign(new Error(`getaddrinfo ${code}`), { code });

async function main() {
  await rule("1) 표의 모든 종류 — 손님 말은 까닭 한 문장 + 물음은 대신할 길이 있을 때만 하나", async () => {
    for (const kind of FAIL_KIND_NAMES) {
      const entry = FAIL_KINDS[kind], line = failLine(kind, "그 사이트가");
      assert.ok(entry.why.trim() && entry.customer.trim(), `${kind}: 까닭 · 손님 말`);
      assert.ok(/[가-힣]/.test(line) && !/[{}]/.test(line), `${kind}: 한국어 한 줄 — ${line}`);
      const sentences = line.split(/(?<=[.?!])\s+/).filter(Boolean);
      assert.ok(sentences.length <= 2, `${kind}: 두 문장까지 — ${line}`);
      assert.equal(line.trim().endsWith("?"), entry.ask, `${kind}: 물음은 ask 일 때만 — ${line}`);
      // 까닭 문장 수(잰 값) + 물음 하나
      if (entry.ask) assert.equal(sentences.length, (mv("act/2-fail/answer.reasonSentences") as number) + 1, `${kind}: 까닭 한 문장 뒤에 물음 — ${line}`);
      if (!entry.safety) assert.ok(!/내부|안전/.test(line) && !/internal|private|local/i.test(entry.brain), `${kind}: 안전 막힘이 아닌데 내부 · 안전을 말한다 — ${line}`);
      // 'AI 에 연결하지 못해서'는 연결 실패에만
      if (kind !== "ai_network") assert.ok(!line.includes("연결하지 못해서"), `${kind}: 연결 실패가 아닌데 '연결하지 못해서' — ${line}`);
      // 두뇌가 받을 수 있는 종류(막힌 걸음의 까닭)는 두뇌 설명이 있다. 일을 끝내는 줄(ends — AI 오류 · 상한 · 안전 막힘 끝)만 두뇌가 받지 못한다
      if (entry.ends) assert.equal(entry.brain, "", `${kind}: 끝내는 줄인데 두뇌 설명이 있다`);
      else assert.ok(entry.brain.length > 20, `${kind}: 두뇌 설명`);
      // AI 오류 종류는 모두 일을 끝낸다(두뇌가 받지 못한다)
      if (kind.startsWith("ai_")) assert.ok(entry.ends, `${kind}: AI 오류는 끝내는 줄`);
    }
  });

  await rule("2) 이름 풀이 — 없는 이름 · 잠깐 못 풂 · 내부로 풀림을 나눈다(셋 다 열지 않는다)", async () => {
    for (const code of ["ENOTFOUND", "ENODATA", "EAI_NONAME"]) assert.equal(hostLookupKind(dnsError(code)), "no_such_host", code);
    for (const error of [dnsError("EAI_AGAIN"), dnsError("ETIMEOUT"), new Error("x"), null]) assert.equal(hostLookupKind(error), "host_lookup");
    assert.equal(resolvedKind([], privateAddress), "no_such_host");
    for (const ip of ["10.0.0.9", "127.0.0.1", "169.254.169.254", "::1", "192.168.1.1", "fd00::1"]) assert.equal(resolvedKind(["93.184.216.34", ip], privateAddress), "internal_address", ip);
    assert.equal(resolvedKind(["93.184.216.34"], privateAddress), null);
  });

  await rule("3) 엔진 — 없는 주소는 '없는 주소'로 두뇌와 손님에게, 그 주소로는 가지 않는다", async () => {
    const web = new FakeWeb({ [SHOP]: { text: "가게" } });
    const seen: BrainInput[] = [];
    const nowhere: AgentAction = { kind: "navigate", url: "https://www.no-such-site-12345.example/" };
    const run = new AgentRun({ id: "run-f", task: { goal: "첫 화면 제목 알려 줘" }, vault: FULL_VAULT, brain: steps([nowhere, nowhere, nowhere, { kind: "done", summary: "끝" }], seen), driver: web, stepDelayMs: 0, sleep: async () => {}, resolveHost: async (host: string) => { if (host.includes("no-such")) throw dnsError("ENOTFOUND"); return ["93.184.216.34"]; } });
    const state = await run.start();
    assert.equal(web.agent("goto").length, 0, "없는 주소로는 가지 않았다");
    const last = seen[1].history[seen[1].history.length - 1];
    assert.ok(last.by === "agent" && last.outcome === "blocked" && last.fail === "no_such_host", `두뇌가 받은 까닭: ${JSON.stringify(last)}`);
    assert.ok(!JSON.stringify(seen).includes("내부 주소"), "없는 주소를 내부 주소라고 하지 않는다");
    assert.equal(state.status, "failed");
    assert.equal(state.ended, FAIL_KINDS.no_such_host.customer, "끝 말은 표의 손님 말");
  });

  await rule("3) 엔진 — 사설 · 루프백 · 메타데이터 주소로 풀리는 이름은 계속 막히고 '내부 주소'로 말한다", async () => {
    for (const ip of ["10.0.0.9", "127.0.0.1", "169.254.169.254", "::1"]) {
      const web = new FakeWeb({ "https://rebind.example/": { text: "INTERNAL" } });
      const seen: BrainInput[] = [];
      const go: AgentAction = { kind: "navigate", url: "https://rebind.example/" };
      const run = new AgentRun({ id: "run-i", task: { goal: "열어 줘" }, vault: FULL_VAULT, brain: steps([go, go, go, go], seen), driver: web, stepDelayMs: 0, sleep: async () => {}, resolveHost: async () => [ip] });
      const state = await run.start();
      assert.equal(web.agent("goto").length, 0, `${ip}: 가지 않았다`);
      const last = seen[1].history[seen[1].history.length - 1];
      assert.ok(last.by === "agent" && last.fail === "internal_address", `${ip}: ${JSON.stringify(last)}`);
      assert.equal(state.ended, failLine("internal_address"), `${ip}: 끝 말은 표의 내부 주소 줄(안전 막힘이라고 밝힘)`);
    }
    // 잠깐 못 푼 이름도 열지 않는다(다음에 다시 풀어 본다)
    const web = new FakeWeb({ [SHOP]: { text: "가게" } });
    let asked = 0;
    const go: AgentAction = { kind: "navigate", url: SHOP };
    const run = new AgentRun({ id: "run-l", task: { goal: "열어 줘" }, vault: FULL_VAULT, brain: steps([go, go, { kind: "done", summary: "끝" }]), driver: web, stepDelayMs: 0, sleep: async () => {}, resolveHost: async () => { asked++; if (asked === 1) throw dnsError("EAI_AGAIN"); return ["93.184.216.34"]; } });
    const state = await run.start();
    assert.equal(web.agent("goto").length, 1, "처음에는 열지 않고, 다시 풀린 뒤에 열었다");
    assert.equal(state.status, "done");
  });

  await rule("3) 두뇌 — 없는 주소 막힘에는 '없는 주소' 설명이 가고 안전 막힘이라고 하지 않는다", async () => {
    const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } as unknown as Anthropic.Usage;
    const answers = [{ type: "tool_use", id: "toolu_1", name: "open_url", input: { url: "https://no-such.example/" } }, { type: "tool_use", id: "toolu_2", name: "give_up", input: { reason: "없어요" } }];
    const call: ClaudeCall = async (params) => { requests.push(JSON.parse(JSON.stringify(params))); return { id: "m", type: "message", role: "assistant", model: CLAUDE_BRAIN_MODEL, content: [answers[Math.min(requests.length - 1, 1)]], stop_reason: "tool_use", stop_sequence: null, usage } as unknown as Anthropic.Message; };
    const meter = new CostMeter({ store: memoryLedger(), model: CLAUDE_BRAIN_MODEL, limits: {} }); meter.begin("r", "시험");
    const brain = createClaudeBrain({ call, meter, allow: [] });
    const observation = { url: "about:blank", title: "", text: "", elements: [], focused: null };
    const first = await brain.next({ goal: "열어 줘", vault: FULL_VAULT, sealed: [], observation, history: [] });
    await brain.next({ goal: "열어 줘", vault: FULL_VAULT, sealed: [], observation, history: [{ by: "agent", action: first, outcome: "blocked", reason: FAIL_KINDS.no_such_host.why, fail: "no_such_host" }] });
    const sent = JSON.stringify(requests[1].messages[requests[1].messages.length - 1]);
    assert.ok(sent.includes("could not be found") && !sent.includes("Blocked by the safety layer"), sent.slice(0, 200));
  });

  await rule("4) AI 호출 오류 — 종류마다 다른 손님 말(400 을 '연결 못 함'이라고 하지 않는다)", async () => {
    const cases: Array<[unknown, string]> = [[{ status: 400 }, "ai_request"], [{ status: 422 }, "ai_request"], [{ status: 401 }, "ai_auth"], [{ status: 429 }, "ai_busy"], [{ status: 529 }, "ai_busy"], [{ status: 500 }, "ai_down"], [{ status: 503 }, "ai_down"], [new Error("socket hang up"), "ai_network"]];
    for (const [error, kind] of cases) assert.equal(aiFailKind(error), kind, JSON.stringify(error));
    for (const [error, kind] of cases) {
      const thrown = Object.assign(new Error("요청 내용이 섞일 수 있는 글"), error instanceof Error ? {} : error as object);
      const meter = new CostMeter({ store: memoryLedger(), model: CLAUDE_BRAIN_MODEL, limits: {} }); meter.begin("r", "시험");
      const brain = createClaudeBrain({ call: async () => { throw thrown; }, meter, allow: [] });
      const action = await brain.next({ goal: "열어 줘", vault: FULL_VAULT, sealed: [], observation: { url: "about:blank", title: "", text: "", elements: [], focused: null }, history: [] });
      // 오류 부호가 있으면 까닭 문장 끝 괄호에 그대로(참고 앱 실측: 오류 부호를 괄호로)
      const status = error instanceof Error ? undefined : (error as { status: number }).status;
      assert.deepEqual(action, { kind: "fail", reason: failLine(kind as keyof typeof FAIL_KINDS, undefined, status) }, kind);
      if (status !== undefined) assert.ok(action.kind === "fail" && action.reason.includes(`(오류 ${status})`), `${kind}: 오류 부호`);
    }
    assert.notEqual(FAIL_KINDS.ai_request.customer, FAIL_KINDS.ai_network.customer);
  });

  await rule("5) 사이트가 막음 · 보안 프로그램 — 그 한 줄도 같은 표에서", async () => {
    assert.equal(blockedLine("정부24", "blocked"), failLine("site_blocked", "정부24가"));
    assert.equal(blockedLine("홈택스", "install"), failLine("site_install", "홈택스가"));
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("agent-fail-kinds: 실패 종류 규칙 통과");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
