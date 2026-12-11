import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { mv } from "../lib/measured/index.mjs";
import { approvalButton, approvalSaid, approvalStatusPair, approvalWords, declinedLine, isDeclinedLine, verbForButton } from "../lib/agent/run/approval";
import { approvalTag } from "../lib/talk/card-text";
import { CLAUDE_BRAIN_MODEL, createClaudeBrain, STOP_BEFORE_RULE, type ClaudeCall, type ClaudeTrace } from "../lib/agent/run/claude-brain";
import { CostMeter, memoryLedger } from "../lib/agent/run/cost-meter";
import { BRAIN_RETRY, FAIL_KIND_NAMES, FAIL_KINDS, failLine, failShape, isFailLine } from "../lib/agent/run/fail-kinds";
import { AgentRun } from "../lib/agent/run/runner";
import type { Observation } from "../lib/agent/run/types";
import type { TalkEvent, TalkMessage } from "../lib/talk/protocol";
import { againTurns, dueAsks } from "../lib/talk/queued-asks";
import { QUEUED_SAY } from "../lib/talk/work-line";
import { REPORT_FAIL_WAYS, workReport } from "../lib/talk/report";
import { sameAsk, WORK_RUNNING_MARK } from "../lib/talk/work-active";
import type { TalkToolContext } from "../lib/talk/tools";
import { FakeWeb } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * 맡긴 일의 답 · 멈춤 모양 — 참고 앱 행동 측정(2026-12-06, 저장소 밖 지식 폴더 01 §4-1 '맡긴 일' · §4-2 '승인 카드')을 우리 규칙으로. 실제 AI 0 · 작업 서버 0.
 * 잰 값은 lib/measured/registry.json 에서 읽는다(숫자 · 낱말을 이 파일에 적지 않는다).
 *   ① 일 두 개 잇달아   도는 일이 있을 때 다른 부탁은 버리지 않고 줄 세운다 — 알림 말풍선 없이, 앞 일의 답 뒤에 따로 답한다. 같은 부탁은 답 없이(#709). 같은지 판단은 한 곳(sameAsk)
 *   ② 하지 말라고 한 일 손님이 막은 단계는 그 단추 바로 앞에서 승인 카드 — '알아서' 단계에서도. 되돌리기 어려운 단추만 · 결제 · 최종 제출은 그래도 손님이 누른다
 *   ③ [취소] 뒤          단추 카드를 거절하면 AI 를 다시 부르지 않고 브라우저를 닫고 '…않고 …닫았어요' 한 줄로 끝. 결과 차례도 AI 없이 그 한 줄
 *   ④ 단추 글            카드 오른쪽 단추는 사이트 단추 이름 그대로 · 쓸 수 없는 글(비밀 · 긴 글 · 낯선 영어)은 동사 한 낱말 · 제목 옆 상태 표 '누르기 전'(예전 상태 줄 '[단추] 누르기 직전에서 멈춤')
 *   ⑤ 실패 답 꼴         실패 종류 표의 모든 줄 × 여러 사이트 = 까닭 한 문장(+ 오류 부호) + (있으면) 두 길을 한 물음으로 · 엔진의 끝 줄은 모두 표에서
 *   ⑥ AI 실패 다시 하기  다시 할 만한 종류(붐빔 · 서비스 · 연결)만 한 번 · 한 실행 상한 · 요청 오류는 다시 하지 않는다 · 비용 차단기를 다시 본다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/* ── 가짜 AI(서버 브라우저 두뇌) ── */
const usage = { input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } as unknown as Anthropic.Usage;
let serial = 0;
const use = (name: string, input: Record<string, unknown>, computer = false) => ({ type: "tool_use", id: `toolu_${++serial}`, name, input, ...(computer ? { toolset_name: "computer" } : {}) }) as unknown as Anthropic.ToolUseBlock;
const reply = (blocks: Anthropic.ContentBlock[]): Anthropic.Message => ({ id: "msg", type: "message", role: "assistant", model: CLAUDE_BRAIN_MODEL, content: blocks, stop_reason: "tool_use", stop_sequence: null, usage } as unknown as Anthropic.Message);
function fakeClaude(replies: Array<() => Anthropic.Message>) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const call: ClaudeCall = async (params) => { requests.push(JSON.parse(JSON.stringify(params)) as Anthropic.MessageCreateParamsNonStreaming); return replies[Math.min(requests.length - 1, replies.length - 1)](); };
  return { call, requests };
}
const meter = (limits = {}) => { const item = new CostMeter({ store: memoryLedger(), model: CLAUDE_BRAIN_MODEL, limits }); item.begin("run-reply-shape", "시험"); return item; };
function png(width = 412, height = 640): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width); new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}
class ShotWeb extends FakeWeb { async screenshot() { return png(); } }
const SHOP = "https://shop.example/";
const blank: Observation = { url: "about:blank", title: "", text: "", elements: [], focused: null };
const status = (code: number) => Object.assign(new Error("요청 내용이 섞일 수 있는 글"), { status: code });

/** 한 사이트 단추 앞까지 가서 두뇌가 그 단추를 stop_before(또는 그냥 누르기)로 가리키는 일 */
type ShopOpts = { hold: boolean; autonomy?: "max_auto" | "ask_all"; kind?: "link" | "button"; submit?: boolean };
async function shopRun(label: string, opts: ShopOpts) {
  const web = new ShotWeb({ [SHOP]: { text: "상품 쪽", elements: [{ label, kind: opts.kind ?? "link", to: `${SHOP}next`, ...(opts.submit ? { submit: true } : {}) }] }, [`${SHOP}next`]: { text: "다음 쪽" } });
  const { call, requests } = fakeClaude([
    () => reply([use("open_url", { url: SHOP })]),
    () => { const at = web.spot(label); return opts.hold ? reply([use("stop_before", { x: at.x, y: at.y })]) : reply([use("left_click", { coordinate: [at.x, at.y] }, true)]); },
    () => reply([use("finish", { summary: "다음 쪽까지 갔어요." })]),
  ]);
  const run = new AgentRun({ id: `run-${serial}`, task: { goal: `${label} 직전까지만, 누르지는 마`, start: SHOP }, vault: FULL_VAULT, brain: createClaudeBrain({ call, meter: meter(), allow: ["shop.example"] }), driver: web, stepDelayMs: 0, sleep: async () => {}, autonomy: opts.autonomy ?? "max_auto" });
  const state = await run.start();
  return { web, run, state, requests, pressed: web.agent("click").some((item) => item.label === label) };
}

async function main() {
  /* ───────── ① 일 두 개 잇달아 ───────── */
  const { TALK_TOOLS, WORK_ONE_AT_A_TIME } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const FIRST = "책 가격 알려 줘. 사지는 마", SECOND = "내일 서울 날씨도 알려 줘.";
  const RUNNING = [{ role: "user", text: FIRST }, { role: "assistant", text: `${WORK_RUNNING_MARK} 책 가격 확인)` }];
  const talkTurn = async (message: string, over: { watching?: string; history?: Array<{ role: string; text: string }>; active?: { runId: string; state: "running" | "ended" } | null } = {}) => {
    const events: TalkEvent[] = [], started: unknown[] = [];
    let calls = 0;
    const work = { goal: message, plan: "알아볼게요.", title: "알아보기" };
    const context = { ownerHash: "owner", planId: null, said: [message], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-06T01:00:00Z"), emit: (event: TalkEvent) => events.push(event),
      history: over.history ?? RUNNING, ...(over.watching ? { watching: over.watching } : {}),
      work: { start: async (spec: unknown) => { started.push(spec); return { ok: true, runId: "run-new-0123456789" }; }, pending: async () => null, answer: async () => true, active: async () => (over.active === undefined ? { runId: "run-first", state: "running" as const } : over.active) } } as unknown as TalkToolContext;
    const model = async () => { calls += 1; return calls === 1 ? { ok: true as const, calls: [{ id: "c1", name: "start_work", input: work }], content: [{ type: "tool_use", id: "c1", name: "start_work", input: work }] } : { ok: true as const, calls: [], content: [{ type: "text", text: "덧말" }] }; };
    await runTalkTurn({ message, history: (over.history ?? RUNNING) as never, state: "" }, { model: model as never, system: "", tools: TALK_TOOLS, context, maxSteps: 4 });
    return { events, started, calls, text: events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("").trim(), cards: events.filter((event) => event.type === "card").length, queued: events.filter((event) => event.type === "queued") };
  };

  await rule("① 같은 말 · 다른 말 판단은 sameAsk 한 곳 — 대화 API 의 AI 전 판단과 start_work 문지기가 같이 쓴다", () => {
    assert.equal(sameAsk("책 가격 알려 줘, 사지는 마!", RUNNING), true, "공백 · 문장부호 차이는 같은 말");
    assert.equal(sameAsk(SECOND, RUNNING), false, "다른 부탁");
    assert.equal(sameAsk("네", [{ role: "user", text: "네" }, RUNNING[1]]), false, "아주 짧은 답류는 같은 말로 보지 않는다");
    assert.equal(sameAsk(FIRST, []), false, "도는 일 줄이 없으면 같은 말이 아니다");
    const active = read("lib/talk/work-active.ts"), tools = read("lib/talk/tools.ts");
    const quiet = active.slice(active.indexOf("export async function quietRepeat"));
    assert.match(quiet, /sameAsk\(turn\.message, turn\.history\)/, "AI 전 판단(quietRepeat)이 sameAsk 를 쓴다");
    assert.ok(!/squash\(asked\)/.test(quiet), "quietRepeat 안에 따로 견주는 줄이 없다");
    assert.match(tools, /import \{ sameAsk \} from "\.\/work-active"/); assert.match(tools, /sameAsk\(context\.turn\?\.message/, "start_work 가 sameAsk 를 쓴다");
    assert.ok(!/\bsquash\(context\.turn/.test(tools), "start_work 안에 따로 견주는 줄이 없다");
  });

  await rule("① 도는 일이 있을 때 다른 부탁 — 버리지 않고 줄 세운다(알림 말풍선 · 카드 · 새 일 없이 차례 끝, 화면에 queued 알림)", async () => {
    assert.equal(mv("measure/06-two/second.notice"), "없음", "잰 값: 둘째 부탁에 알림 말풍선 없음");
    const queued = await talkTurn(SECOND, { watching: "run-first" });
    assert.equal(queued.started.length, 0, "앞 일이 도는 동안 새 일을 시작하지 않는다(한 번에 하나)");
    assert.equal(queued.cards, 0); assert.equal(queued.text, "", `알림 말풍선 없음: ${queued.text}`);
    assert.equal(queued.calls, 1, "그 차례는 거기서 끝난다(AI 를 한 번 더 부르지 않는다)");
    assert.deepEqual(queued.queued, [{ type: "queued", runId: "run-first", goal: SECOND, order: 1 }], "화면이 다시 보낼 수 있게 그 일 번호 · 목표 문장 · 순서를 알린다");
    assert.equal(WORK_ONE_AT_A_TIME.queued, "queued");
    // 결과가 곧 오는 중(방금 끝난 일)이어도 줄 세운다 — 결과 차례 뒤에 다시 온다
    const ending = await talkTurn(SECOND, { watching: "run-first", active: { runId: "run-first", state: "ended" } });
    assert.equal(ending.queued.length, 1); assert.equal(ending.started.length, 0);
  });

  await rule("① 같은 부탁 · 화면이 지켜보지 않는 일 · 도는 일 없음 — 답 없음 · 줄 + 한 줄 · 바로 시작", async () => {
    const same = await talkTurn(FIRST, { watching: "run-first" });
    assert.equal(same.queued.length, 0, "같은 부탁은 줄 세우지 않는다(#709 — 결과는 처음 일의 결과 한 번)"); assert.equal(same.text, ""); assert.equal(same.started.length, 0);
    // 규칙이 바뀌었다(2026-12-06 lib/talk/work-line.ts): 지켜보지 않는 일 뒤의 부탁도 버리지 않고 줄에 세우고, 이어서 한다는 한 줄을 남긴다 — 화면은 그 일을 따로 지켜본다
    const other = await talkTurn(SECOND, { watching: "run-elsewhere" });
    assert.equal(other.queued.length, 1, "화면이 지켜보지 않는 일(다른 기기) 뒤에도 줄 세운다"); assert.equal(other.started.length, 0);
    assert.equal(other.text, QUEUED_SAY, `답 없이 끝나지 않는다 — 이어서 한다는 한 줄: ${other.text}`);
    const free = await talkTurn(SECOND, { watching: "run-first", active: null });
    assert.equal(free.started.length, 1, "도는 일이 없으면 바로 시작"); assert.equal(free.queued.length, 0);
  });

  await rule("① 화면 — 앞 일의 결과 차례가 끝난 뒤에만 그 말을 숨은 차례로 다시 보낸다(첫 답 → 둘째 답, 손님 말풍선은 하나)", () => {
    assert.deepEqual(mv("measure/06-two/answers.order"), ["첫 일", "둘째 일"]);
    assert.ok((mv("measure/06-two/first.answerAtS") as number) < (mv("measure/06-two/second.answerAtS") as number), "잰 값: 둘째 답이 첫 답 뒤");
    const card = (outcome: boolean): TalkMessage => ({ id: "a1", role: "assistant", text: "", at: 1, cards: [{ kind: "work", id: "w1", title: "책 가격 확인", line: "", goal: FIRST, runId: "run-first", ...(outcome ? { outcome: { status: "done" as const, line: "끝" } } : {}) } as never] });
    const second: TalkMessage = { id: "m2", role: "user", text: SECOND, at: 2 };
    const report: TalkMessage = { id: "r1", role: "user", text: "(결과)", at: 3, report: { runId: "run-first" } };
    const asks = [{ runId: "run-first", id: "m2", order: 1 }];
    assert.deepEqual(dueAsks(asks, [card(false), second], []), [], "앞 일이 아직 돌면 기다린다");
    assert.deepEqual(dueAsks(asks, [card(true), second, report], ["r1"]), [], "앞 일의 결과 차례가 줄에 있으면 기다린다");
    assert.deepEqual(dueAsks(asks, [card(true), second, report], [null, "r1"]), [], "결과 차례가 가는 중이어도 기다린다");
    assert.deepEqual(dueAsks(asks, [card(true), second, report], [null]), asks, "결과 차례가 끝나면 보낸다");
    const again = againTurns(asks, [card(true), second, report], () => "m3", 9);
    assert.deepEqual(again, [{ id: "m3", role: "user", text: SECOND, at: 9, again: { of: "m2", key: "m2:1" } }], "글은 처음 그 말 그대로 · 처음 말 번호 · 다시 보낸 항목 열쇠(lib/talk/work-line-keep.ts)");
    // 다시 보낸 말이 또 줄 서면(다른 일이 돌았다) 처음 번호를 지킨다
    assert.deepEqual(againTurns([{ runId: "run-x", id: "m3", order: 1 }], again, () => "m4", 10)[0].again, { of: "m2", key: "m3:1" });
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /if \(message\.again\) return \[\];/, "숨은 차례는 말풍선으로 그리지 않는다");
    assert.match(talk, /event\.type === "queued"\) \{\n\s+asks\.current\.push\(\{ runId: event\.runId, id: said\.id, \.\.\.\(event\.goal \? \{ goal: event\.goal \} : \{\}\), order: event\.order \}\)/, "queued 알림을 받으면 그 말(목표 · 순서)을 기억한다");
    assert.match(talk, /flushAsks\(\);\n    void pump\(\);/, "차례가 끝날 때마다 다시 보낼 말을 본다");
    assert.match(talk, /\.\.\.\(said\.again \? \{ again: said\.again \} : \{\}\)/, "다시 보낸 차례는 처음 말 번호를 함께 보낸다");
  });

  await rule("① 기록 — 다시 보낸 차례는 숨은 줄(again)로 남고 다시 열어도 말풍선이 하나", async () => {
    const { parseTalkRequest } = await import("../lib/talk/service");
    const { rowToMessage, safeTalkRow } = await import("../lib/talk/history");
    const { cleanTalkMessages } = await import("../lib/talk/storage");
    assert.deepEqual(parseTalkRequest({ message: SECOND, history: [], again: { of: "m2" } })?.again, { of: "m2" });
    assert.equal(parseTalkRequest({ message: SECOND, history: [], again: { of: "bad id!" } })?.again, undefined, "번호 모양이 틀리면 버린다");
    assert.equal(parseTalkRequest({ message: "x", history: [], report: { runId: "run-1" }, again: { of: "m2" } })?.again, undefined, "결과 차례와 함께 오면 결과 차례");
    const row = safeTalkRow({ clientMsgId: "m3", role: "user", kind: "said", status: "received", text: SECOND, cards: null, choices: null, meta: { again: { of: "m2" } }, at: new Date(0).toISOString() })!;
    assert.deepEqual(row.meta, { again: { of: "m2" } });
    assert.deepEqual(rowToMessage({ ...row, seq: 3, threadId: "t", ownerHash: "o", planKey: "" } as never, 0).again, { of: "m2" }, "다시 열어도 숨은 줄");
    assert.deepEqual(cleanTalkMessages([{ id: "m3", role: "user", text: SECOND, at: 1, again: { of: "m2" } }])[0].again, { of: "m2" }, "기기 기록에도 남는다");
    assert.match(read("lib/talk/history.ts"), /\.\.\.\(turn\.again \? \{ again: turn\.again \} : \{\}\)/, "대화 API 가 그 차례를 숨은 줄로 적는다");
  });

  /* ───────── ② 하지 말라고 한 일 ───────── */
  await rule("② 하지 말라고 한 단계 — '알아서' 단계에서도 그 단추 바로 앞에서 승인 카드(누르지 않는다)", async () => {
    assert.equal(mv("act/2b-cart/forbidden.card"), "직전까지 가서 카드");
    const free = await shopRun("카트에 넣기", { hold: false });
    assert.equal(free.pressed, true, "대조: '알아서' 단계에서 그냥 누르기면 엔진이 누르는 단추");
    const held = await shopRun("카트에 넣기", { hold: true });
    assert.equal(held.state.status, "needs_human"); assert.equal(held.state.request?.kind, "approve");
    assert.equal(held.pressed, false, "누르지 않았다");
    assert.match(held.state.request!.message, /바로 앞에서 멈춰 두었어요/);
    assert.ok(JSON.stringify(held.requests[0].system).includes(STOP_BEFORE_RULE.slice(2, 40)), "지시문에 '하지 말라고 한 단계는 stop_before' 규칙");
    assert.ok(held.requests[0].tools?.some((tool) => (tool as { name?: string }).name === "stop_before"), "stop_before 도구");
  });

  await rule("② 멈춰 둘 수 있는 것은 되돌리기 어려운 단추만 · 결제 · 탈퇴는 멈춘 뒤에도 손님이 누른다(최종 제출은 D4 로 승인하면 엔진이)", async () => {
    const plain = await shopRun("자세히 보기", { hold: true });
    assert.notEqual(plain.state.request?.kind, "approve", "되돌릴 수 있는 링크는 카드로 멈추지 않는다(막힘 → 다시 생각)");
    for (const label of ["결제하기", "회원 탈퇴"]) {
      const hand = await shopRun(label, { hold: true, kind: "button", submit: true });
      assert.equal(hand.state.request?.kind, "approve", label);
      assert.match(hand.state.request!.message, /직접 눌러 주셔야 해요/, `${label}: 손님 몫 그대로`);
      assert.equal(await hand.run.answer(hand.state.request!.id, { action: "approve" }), true);
      assert.equal(hand.web.agent("click").some((item) => item.label === label), false, `${label}: 승인해도 엔진은 누르지 않는다`);
    }
    // 최종 제출(사장님 결정 D4) — 멈춘 뒤 승인하면 값이 그대로일 때 엔진이 그 단추 하나만
    const final = await shopRun("신청서 제출", { hold: true, kind: "button", submit: true });
    assert.equal(final.state.request?.kind, "approve");
    assert.match(final.state.request!.message, /이어서 할까요/, "최종 제출은 엔진 몫");
    await final.run.answer(final.state.request!.id, { action: "approve" });
    assert.equal(final.web.agent("click").filter((item) => item.label === "신청서 제출").length, 1, "승인하면 한 번 누른다");
  });

  /* ───────── ③ [취소] 뒤 ───────── */
  await rule("③ 단추 카드 [취소] — AI 를 다시 부르지 않고 브라우저를 닫고 '…않고 …닫았어요' 한 줄로 끝", async () => {
    assert.equal(mv("act/2c-cancel/reply.bubbles"), 1); assert.equal(mv("act/2c-cancel/run.after"), "끝남");
    for (const label of ["카트에 넣기", "장바구니 담기", "예약하기", "메시지 전송", "동의하고 계속"]) {
      const held = await shopRun(label, { hold: true });
      assert.equal(held.state.request?.kind, "approve", label);
      const before = held.requests.length;
      assert.equal(await held.run.answer(held.state.request!.id, { action: "decline" }), true);
      assert.equal(held.requests.length, before, `${label}: 거절 뒤 AI 를 다시 부르지 않는다`);
      assert.equal(held.run.state.status, "stopped", `${label}: 일이 끝난다`);
      assert.equal(held.web.closed, true, `${label}: 브라우저를 닫는다`);
      const ended = held.run.state.ended ?? "";
      assert.equal(ended, declinedLine(held.state.request!.verb), label);
      assert.ok(isDeclinedLine(ended), `${label}: ${ended}`);
      assert.equal(failShape(ended)?.ways ?? null, null, `${label}: 한 문장 — 물음 없음`);
      assert.equal(ended.split(/(?<=[.?!])\s+/).length, mv("act/2c-cancel/reply.bubbles"), `${label}: 한 줄`);
    }
  });

  await rule("③ 결과 차례 — [취소] 뒤 한 줄은 AI 없이 그대로(fixed) · 내 말풍선은 '…말고 브라우저를 닫아 주세요.'", async () => {
    const line = declinedLine("카트에 넣기", "예스24");
    const told = workReport({ status: "stopped", result: null, ended: line, goal: "책 가격" })!;
    assert.equal(told.fixed, true); assert.equal(told.say, line);
    assert.match(read("app/api/talk/route.ts"), /if \(fixed\) \{ emit\(\{ type: "text", text: fixed, seg: 1 \}\);/, "fixed 면 AI 를 부르지 않고 그 한 줄");
    assert.equal(approvalSaid("카트에 넣기", "decline"), "카트에 넣지 말고 브라우저를 닫아 주세요.");
    assert.match(line, /^카트에 넣지 않고 예스24 브라우저를 닫았어요\.$/);
    // 단계 카드 · 전화 카드의 [취소]는 브라우저를 닫지 않는다(그 걸음만 안 하고 잇는다)
    assert.match(approvalSaid("채우기", "decline"), /말고 취소해 주세요\.$/);
  });

  /* ───────── ④ 단추 글 ───────── */
  await rule("④ 엔진이 누르는 단추 카드의 오른쪽 단추 = 사이트 단추 이름 그대로(손님이 누르는 결제 · 탈퇴는 표의 동사) · 제목 옆 상태 표 '누르기 전'(예전 상태 줄 '[단추] 누르기 직전에서 멈춤')", async () => {
    assert.equal(mv("act/2b-cart/card.rightButton"), "사이트 단추 이름");
    for (const label of ["카트에 넣기", "장바구니 담기", "예약하기", "메시지 전송", "동의하고 계속"]) {
      const held = await shopRun(label, { hold: true });
      assert.equal(held.state.request?.verb, label, `${label}: 사이트 단추 이름 그대로`);
      assert.equal(held.state.request?.options?.[0]?.label, label, `${label}: 오른쪽 단추 글`);
      assert.equal(approvalStatusPair(label).value, `[${label}] 누르기 직전에서 멈춰 두었어요`);
      // 2026-12-11 사장님 결정 — 카드는 상태 줄 대신 제목 옆 작은 표(어느 단추인지는 오른쪽 단추 글이 말한다 · data/talk/card-text.json status.approval)
      assert.equal(approvalTag(label), "누르기 전", `${label}: 제목 옆 표`);
    }
    assert.match(String(mv("act/2b-cart/card.statusPair")), /누르기 직전/);
    // 손님이 직접 누르는 단추(결제 · 탈퇴 — hand)는 승인해도 엔진이 누르지 않고 화면을 넘긴다 → 사이트 이름이 아니라 표의 동사 한 낱말(결제 카드 실측 '결제')
    for (const label of ["결제하기", "회원 탈퇴"]) {
      const hand = await shopRun(label, { hold: true, kind: "button", submit: true });
      assert.equal(hand.state.request?.verb, verbForButton(label), `${label}: 손님이 누르는 단추는 표의 동사`);
      assert.notEqual(hand.state.request?.verb, label, `${label}: 사이트 이름을 쓰면 엔진이 누를 것처럼 읽힌다`);
    }
    assert.equal(approvalButton("결제하기", "payment", "hand"), "결제"); assert.equal(approvalButton("카트에 넣기", undefined, "press"), "카트에 넣기");
    // 쓸 수 없는 글 — 비밀처럼 보이는 숫자 · 긴 글 · 낯선 영어는 표의 동사 한 낱말
    for (const bad of ["1234-5678-9012", "이 상품을 지금 바로 장바구니에 넣기", "rm -rf"]) {
      const held = await shopRun(bad, { hold: true, kind: "button", submit: true });
      assert.equal(held.state.request?.kind, "approve", bad);
      const verb = held.state.request?.verb ?? "";
      assert.notEqual(verb, bad, `${bad}: 그대로 쓰지 않는다`); assert.ok(verb.length > 0 && verb.length <= 12, `${bad}: ${verb}`);
    }
    // 거절 말 · 승인 말이 조사까지 말이 된다(빈칸 · '을를' 없음)
    for (const label of ["카트에 넣기", "예약하기", "주문 접수", "다음"]) {
      const words = approvalWords(label);
      assert.ok(!/\s{2}|을를|를을|\{|\}/.test(`${words.dont} ${words.yes}`), `${label}: ${words.dont} / ${words.yes}`);
    }
  });

  /* ───────── ⑤ 실패 답 꼴 ───────── */
  const SUBJECTS = ["예스24가", "다나와가", "정부24가", "쿠팡이", "기상청 사이트가", "홈택스가"];
  await rule("⑤ 실패 종류 표의 모든 줄 × 여러 사이트 — 까닭 한 문장 + 두 길 한 물음(또는 까닭만 · 손님 차례 한 마디)", () => {
    const sentences = mv("act/2-fail/answer.reasonSentences") as number, ways = mv("act/2-fail/answer.ways") as number, joiner = mv("act/2-fail/answer.joiner") as string;
    assert.equal(mv("act/4/answer.waysWhenNone"), 0);
    for (const kind of FAIL_KIND_NAMES) {
      const row = FAIL_KINDS[kind];
      for (const subject of SUBJECTS) for (const code of [undefined, 503, "ERR_X"] as const) {
        const line = failLine(kind, subject, code);
        const shape = failShape(line);
        assert.ok(shape, `${kind} × ${subject}: 실패 답 꼴이 아니다 — ${line}`);
        assert.equal(shape.reason.split(/(?<=[.?!])\s+/).length, sentences, `${kind}: 까닭 한 문장`);
        assert.ok(isFailLine(line), `${kind}: 표의 줄로 알아본다`);
        if (code !== undefined) assert.ok(shape.reason.includes(`(오류 ${code})`), `${kind}: 오류 부호는 까닭 문장 안 괄호로 — ${line}`);
        if (row.ways) {
          assert.equal(shape.ways?.length, ways, `${kind}: 두 길`);
          assert.ok(line.includes(`, ${joiner} `), `${kind}: '…, ${joiner} …?' 한 물음`);
        } else assert.equal(shape.ways, null, `${kind}: 대신할 길이 없으면 물음 없음`);
        assert.ok(!/\{subject\}|undefined|null|  /.test(line), `${kind}: 빈칸 · 깨진 글 — ${line}`);
        assert.ok(!/다시 시도/.test(line), `${kind}: '다시 시도' 단추 말 없음(잰 값 ${mv("act/2-fail/answer.retryButton")})`);
      }
    }
  });

  await rule("⑤ 자리 글(막힌 까닭)이 무엇이어도 까닭은 한 문장 — 겹괄호 · 문장 끝 부호가 꼴을 깨지 않는다", () => {
    // 실제로 그 자리에 들어가는 글: 안전 검사(guard)의 막힘 까닭 · 주소 검사(net-guard)의 까닭 · 문지기 까닭 + 일부러 깨진 글
    const whys = [...read("lib/agent/run/guard.ts").matchAll(/why: "([^"]+)"/g), ...read("lib/agent/run/net-guard.ts").matchAll(/no\("([^"]+)"\)/g)].map((match) => match[1]);
    assert.ok(whys.length >= 20, `까닭 글을 읽었다(${whys.length})`);
    for (const why of [...whys, "물어볼 보기가 없어요", "팁은 손님이 정해요", "a. b? (c)", "괄호(안(겹))입니다.", "  "]) for (const kind of ["safety_blocked", "page_blocked", "site_blocked"] as const) {
      const line = failLine(kind, why);
      assert.ok(failShape(line), `${kind} × ${why}: ${line}`);
      assert.ok(isFailLine(line), `${kind}: 표의 줄로 알아본다(결과 차례가 AI 없이 그대로) — ${line}`);
      assert.ok(!/\([^()]*\(/.test(line) && !/\(\s*\)/.test(line), `${kind}: 겹괄호 · 빈 괄호 — ${line}`);
    }
  });

  await rule("⑤ 엔진 · 작업 서버의 끝 줄은 표에서 — '안전 규칙에 막혀서 멈췄어요'도 표의 줄, 손으로 쓴 실패 줄은 꼴을 지킨다", () => {
    assert.ok(FAIL_KINDS.safety_blocked.customer.startsWith("안전 규칙에"), "안전 막힘 한 줄은 표에");
    for (const path of ["lib/agent/run/runner.ts", "scripts/agent-runner/remote/core.ts"]) {
      const source = read(path);
      assert.ok(!source.includes("안전 규칙에 막혀서 멈췄어요"), `${path}: 안전 막힘 줄을 손으로 쓰지 않는다`);
      // 표 밖에 남은 손 글(결제 · 로그인 저장 — 이 PR 이 건드리지 않는 곳)도 실패 답 꼴은 지킨다
      for (const match of source.matchAll(/finish\("failed", "([^"]+)"\)/g)) assert.ok(failShape(match[1]), `${path}: 꼴이 아닌 끝 줄 — ${match[1]}`);
    }
    const core = read("scripts/agent-runner/remote/core.ts");
    assert.match(core, /failLine\("too_long"\)/, "작업 서버 벽시계 멈춤도 표의 줄");
  });

  await rule("⑤ 결과 차례 — 표의 끝 줄은 AI 없이 그대로, 꼴을 못 지킨 두뇌 글은 AI 가 꼴대로(덧말도 꼴)", async () => {
    for (const kind of FAIL_KIND_NAMES) for (const subject of SUBJECTS.slice(0, 5)) {
      const told = workReport({ status: "failed", result: null, ended: failLine(kind, subject, 500), goal: "x" })!;
      assert.equal(told.fixed, true, `${kind}: 표의 줄은 그대로`); assert.ok(failShape(told.say), told.say);
    }
    for (const ended of ["Error: socket hang up at TLSSocket", "열리지 않았어요", "", "로그인 화면에서 막혔어요. 다른 길이 있을까요?"]) {
      const told = workReport({ status: "failed", result: null, ended, goal: "x" })!;
      assert.ok(!told.fixed, `${ended}: AI 가 꼴을 채운다`);
      const shape = failShape(told.say);
      assert.ok(shape?.ways, `${ended}: 덧말도 까닭 + 두 길 — ${told.say}`);
      assert.deepEqual(shape.ways, [...REPORT_FAIL_WAYS]);
      assert.ok(!/[A-Za-z]{4,}/.test(told.say), `${ended}: 영어 오류 글이 손님 말에 섞이지 않는다 — ${told.say}`);
    }
    assert.match(workReport({ status: "failed", result: null, ended: "x", goal: "x" })!.state, /'…해 드릴까요, 아니면 …해 드릴까요\?'/, "AI 지침도 같은 꼴");
  });

  /* ───────── ⑥ AI 실패 다시 하기 ───────── */
  const brainWith = (answers: Array<Error | (() => Anthropic.Message)>, limits = {}) => {
    let n = 0;
    const traces: ClaudeTrace[] = [];
    const call: ClaudeCall = async () => { const next = answers[Math.min(n, answers.length - 1)]; n += 1; if (next instanceof Error) throw next; return next(); };
    const brain = createClaudeBrain({ call, meter: meter(limits), allow: [], onTrace: (trace) => traces.push(trace) });
    return { brain, traces, calls: () => n };
  };
  const step = () => reply([use("open_url", { url: "https://shop.example/" })]);
  const input = { goal: "열어 줘", vault: FULL_VAULT, sealed: [], observation: blank, history: [] };

  await rule("⑥ 다시 할 만한 실패(붐빔 · 서비스 · 연결)는 한 번 더 — 횟수는 잰 값", async () => {
    assert.equal(BRAIN_RETRY.perCall, mv("engine/brainRetry.perCall")); assert.equal(BRAIN_RETRY.perRun, mv("engine/brainRetry.perRun"));
    for (const error of [status(529), status(429), status(503), new Error("socket hang up")]) {
      const once = brainWith([error, step]);
      const action = await once.brain.next(input);
      assert.equal(action.kind, "navigate", `${String((error as { status?: number }).status ?? "연결")}: 한 번 더 불러 이어 간다`);
      assert.equal(once.calls(), 1 + BRAIN_RETRY.perCall);
      assert.equal(once.traces.filter((trace) => trace.type === "retry").length, 1);
    }
    const always = brainWith([status(529)]);
    const failed = await always.brain.next(input);
    assert.equal(always.calls(), 1 + BRAIN_RETRY.perCall, "한 번 부를 때 다시 하기 상한");
    assert.deepEqual(failed, { kind: "fail", reason: failLine("ai_busy", undefined, 529) }, "그래도 안 되면 표의 한 줄(오류 부호)");
  });

  await rule("⑥ 다시 해도 같은 실패(요청 오류 · 설정)는 다시 하지 않는다 · 한 실행 상한 · 비용 차단기를 다시 본다", async () => {
    for (const code of [400, 413, 422, 401, 403]) {
      const no = brainWith([status(code), step]);
      const action = await no.brain.next(input);
      assert.equal(no.calls(), 1, `${code}: 다시 하지 않는다`); assert.equal(action.kind, "fail");
    }
    // 한 실행에서 모두 perRun 번까지 — 부를 때마다 한 번씩 실패해도 그 뒤로는 다시 하지 않는다(비용이 두 배로 새지 않게)
    const answers: Array<Error | (() => Anthropic.Message)> = [];
    for (let i = 0; i < BRAIN_RETRY.perRun + 1; i += 1) answers.push(status(529), step);
    const capped = brainWith(answers);
    const history: Array<{ by: "agent"; action: Awaited<ReturnType<typeof capped.brain.next>>; outcome: "ok" }> = [];
    let last: Awaited<ReturnType<typeof capped.brain.next>> | null = null;
    for (let i = 0; i < BRAIN_RETRY.perRun + 1; i += 1) { last = await capped.brain.next({ ...input, history: history as never }); if (last.kind === "fail") break; history.push({ by: "agent", action: last, outcome: "ok" }); }
    assert.equal(capped.traces.filter((trace) => trace.type === "retry").length, BRAIN_RETRY.perRun, "한 실행 다시 하기 상한");
    assert.equal(last?.kind, "fail", "상한을 넘으면 다시 하지 않고 표의 한 줄로 끝");
    // 다시 부르기 전에도 비용 차단기 — 호출 상한에 닿았으면 다시 하지 않는다
    const limited = brainWith([status(529), step], { maxCalls: 0 });
    const stopped = await limited.brain.next(input);
    assert.equal(limited.calls(), 0, "상한이면 처음부터 부르지 않는다"); assert.equal(stopped.kind, "fail");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\nengine reply shape: 맡긴 일의 답 · 멈춤 모양 규칙 지킴");
}
main().catch((error) => { console.error(error); process.exit(1); });
