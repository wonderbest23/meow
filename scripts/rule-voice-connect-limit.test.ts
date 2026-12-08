import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALL_END_LINES, callEndReason } from "../lib/voice/call-end-reason";
import { phaseOf } from "../lib/voice/call-screen";
import { createVoiceSession, VOICE_CONNECT_LIMIT_MS, VOICE_LINES, VOICE_RETRY_MS, type VoiceLogEvent, type VoiceView } from "../lib/voice/session";
import type { VoiceProviders, VoiceTicket, VoiceTranscriberStream } from "../lib/voice/types";

/*
 * 규칙: 음성 대화의 '연결 중…'은 끝이 있다(2026-12-08 사이트 점검 — 마이크 권한 창에 답하지 않으면 '연결 중…'이 끝없이 돌았다).
 *   연결의 어느 걸음(입장 · 방 들어가기 · 받아쓰기 열기 = 마이크 권한)에서 멈춰 있든, 시간 제한(VOICE_CONNECT_LIMIT_MS — 값은 이 한 곳) 뒤
 *   통화는 실패로 끝나고 까닭 한 줄(표 lib/voice/call-end-reason.ts)이 보인다. 늦게라도 열린 받아쓰기 · 방은 닫는다(마이크 켜짐이 남지 않게).
 *   손님이 먼저 끊거나 제때 연결되면 시간 제한은 아무 일도 하지 않는다.
 * 시계는 가짜(timer 를 넘겨받아 손으로 울린다) — 실제로 기다리지 않는다.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const ticks = async (count: number) => { for (let i = 0; i < count; i++) await tick(); };

type Stage = "join" | "enter" | "open" | "none";
function rig(hangAt: Stage) {
  const out = { views: [] as VoiceView[], logs: [] as VoiceLogEvent[], closes: 0, leaves: 0, armed: [] as number[], cleared: 0 };
  let fire: (() => void) | null = null;
  const release: Record<string, () => void> = {};
  const hang = <T,>(stage: Stage, value: T) => stage === hangAt ? new Promise<T>((resolve) => { release[stage] = () => resolve(value); }) : Promise.resolve(value);
  const ticket: VoiceTicket = { url: "", room: "r", identity: "me", token: "", expiresAt: 0 };
  const stream: VoiceTranscriberStream = { push() {}, async close() { out.closes += 1; } };
  const providers = {
    transport: { vendor: { id: "t", slot: "transport", label: "t", keys: [], wired: true, docs: "" }, join: () => hang("join", ticket), async leave() { out.leaves += 1; } },
    transcriber: { vendor: { id: "s", slot: "transcriber", label: "s", keys: [], wired: true, docs: "" }, open: () => hang("open", stream) },
    speaker: { vendor: { id: "k", slot: "speaker", label: "k", keys: [], wired: true, docs: "" }, async *speak() {} },
  } as unknown as VoiceProviders;
  const session = createVoiceSession({
    providers, sink: { play() {}, flush() {} }, enabled: true, callId: "c", identity: "me",
    reply: async function* () { yield ""; }, sleep: async () => { await tick(); }, now: () => 0,
    enter: () => hang("enter", undefined),
    onChange: (view) => out.views.push(view), log: (event) => out.logs.push(event),
    timer: (ms, run) => { out.armed.push(ms); fire = run; return () => { out.cleared += 1; fire = null; }; },
  });
  return { session, out, ring: () => fire?.(), release: (stage: Stage) => release[stage]?.() };
}

async function main() {
  // 0) 값은 한 곳 — 다시 해 보기(1 · 2 · 4초)를 다 기다릴 만큼 길고, 1분은 넘지 않는다
  const retries = VOICE_RETRY_MS.reduce((sum, ms) => sum + ms, 0);
  assert.ok(VOICE_CONNECT_LIMIT_MS > retries * 2 && VOICE_CONNECT_LIMIT_MS <= 60_000, "시간 제한은 다시 해 보기보다 넉넉하고 1분 안");
  const sources = ["lib/voice/session.ts", "app/plan/talk/TalkVoiceCall.tsx", "lib/voice/call-screen.ts", "lib/client/voice-mic.ts"].map(read).join("\n");
  assert.equal((sources.match(/VOICE_CONNECT_LIMIT_MS\s*=/g) ?? []).length, 1, "시간 제한 값은 lib/voice/session.ts 한 곳에서만 정한다");

  // 1) 어느 걸음에서 멈춰도 — 제한 시간 뒤 실패로 끝나고 까닭 한 줄
  for (const stage of ["join", "enter", "open"] as const) {
    const r = rig(stage);
    void r.session.start();
    await ticks(10);
    assert.equal(r.session.view().state, "connecting", `${stage}: 기다리는 동안은 연결 중`);
    assert.deepEqual(r.out.armed, [VOICE_CONNECT_LIMIT_MS], `${stage}: 연결을 시작하면 시간 제한을 한 번 건다`);
    r.ring();
    await ticks(10);
    const view = r.session.view();
    assert.equal(view.state, "ended", `${stage}: 시간 제한이 울리면 끝난다`);
    assert.equal(view.failure, "timeout", `${stage}: 까닭 = 시간 초과`);
    assert.equal(view.line, CALL_END_LINES.timeout, `${stage}: 통화 화면 줄 = 표의 한 줄`);
    assert.equal(phaseOf(view.state, view.failure), "failed", `${stage}: 화면은 실패(손님이 닫을 때까지 까닭을 둔다)`);
    assert.equal(callEndReason({ by: "failure", failure: "timeout", wasLive: false }), CALL_END_LINES.timeout);
    assert.match(CALL_END_LINES.timeout, /마이크/, "권한 창을 놓쳤을 수 있다고 알려 준다");
    assert.ok(r.out.logs.some((event) => event.event === "call_connect" && event.outcome === "timeout"), `${stage}: 기록에 남긴다(숫자 · 낱말만)`);
    // 늦게 풀려도 되살아나지 않고, 열린 것은 닫는다
    const closesBefore = r.out.closes, leavesBefore = r.out.leaves;
    r.release(stage);
    await ticks(20);
    assert.equal(r.session.view().state, "ended", `${stage}: 늦게 풀려도 끝난 그대로`);
    if (stage === "open") assert.equal(r.out.closes, closesBefore + 1, "늦게 열린 받아쓰기(마이크)는 닫는다");
    if (stage === "join" || stage === "enter") assert.ok(r.out.leaves > leavesBefore, `${stage}: 늦게 들어간 방은 나온다`);
    assert.ok(!r.out.views.some((v, i) => i > 0 && r.out.views[i - 1].state === "ended" && v.state !== "ended"), `${stage}: 끝난 뒤 상태가 바뀌지 않는다`);
  }

  // 2) 제때 연결되면 — 시간 제한을 풀고, 나중에 울려도 아무 일 없다
  {
    const r = rig("none");
    await r.session.start();
    assert.equal(r.session.view().state, "listening");
    assert.ok(r.out.cleared >= 1, "연결되면 시간 제한을 푼다");
    r.ring();
    await ticks(5);
    assert.equal(r.session.view().state, "listening", "풀린 제한은 통화를 끊지 않는다");
  }

  // 3) 손님이 먼저 끊으면 — 실패 줄 없이 '통화 종료'
  {
    const r = rig("open");
    void r.session.start();
    await ticks(10);
    await r.session.end();
    r.ring();
    await ticks(5);
    assert.equal(r.session.view().failure, null, "손님이 끊은 통화는 시간 초과로 바뀌지 않는다");
    assert.equal(r.session.view().line, VOICE_LINES.state.ended);
  }

  // 4) 화면은 기본 시계를 쓴다(따로 끄지 않는다)
  assert.doesNotMatch(read("app/plan/talk/TalkVoiceCall.tsx"), /\btimer:/, "통화 화면이 시간 제한을 끄거나 바꾸지 않는다");

  console.log("rule voice connect limit: passed");
}
void main().catch((error) => { console.error(error); process.exit(1); });
