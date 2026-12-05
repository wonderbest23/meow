import assert from "node:assert/strict";
import { HANDOVER_TIMING, RequestHandover, type HandoverClock } from "../lib/agent/remote/handover";
import { mv } from "../lib/measured/index.mjs";
import { TALK_TIMING, clearActivityLater, quietAfterDisconnect, type TalkTimers } from "../lib/talk/timing";

/*
 * 대화 흐름 타이머 — 가짜 시계로(실제 시간을 기다리지 않는다 · 2026-12-05 감사 ④-15). 값은 실측 표에서 읽는다.
 *   1) 상태 한 줄: 마지막 소식 뒤 15초(doc02/4/statusLine.clearAfterIdle)에 지운다 — 그 전에 새 소식이 오면 다시 센다
 *   2) 흐름이 끊기면 11초(doc10/12-5/statusLine.quietAfterDisconnect)에 상태 줄 · 타자 중만 걷는다 — 그 전에 답을 받으면 걷지 않는다
 *   3) [다 했어요] 답이 통신 실패면 5초(doc02/6-4/doneAnswer.retryInterval)마다 다시 보낸다 — 4xx 면 멈춘다
 * 실제 시간(휴대폰에서 정말 15초 뒤 사라지는지)은 이 시험 밖.
 */
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}

/** 가짜 시계 — setTimeout · clearTimeout 과 HandoverClock 둘 다 */
function fakeClock() {
  let at = 0, seq = 0;
  const timers = new Map<number, { fn: () => void; at: number }>();
  const timersApi: TalkTimers = {
    setTimeout: (fn: () => void, ms: number) => { const id = ++seq; timers.set(id, { fn, at: at + ms }); return id; },
    clearTimeout: (id: never) => { timers.delete(id as unknown as number); },
  };
  const clock: HandoverClock = { now: () => at, after: (fn, ms) => { const id = timersApi.setTimeout(fn, ms) as number; return () => timers.delete(id); } };
  const advance = async (ms: number) => {
    const end = at + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]); at = due[1].at; due[1].fn();
      await Promise.resolve(); await Promise.resolve();
    }
    at = end;
    await Promise.resolve(); await Promise.resolve();
  };
  return { timersApi, clock, advance, now: () => at };
}
const S = (seconds: unknown) => Number(seconds) * 1000;

async function main() {
  await rule("0) 코드의 타이머 = 실측 표", () => {
    assert.equal(TALK_TIMING.activityIdleMs, S(mv("doc02/4/statusLine.clearAfterIdle")));
    assert.equal(TALK_TIMING.disconnectQuietMs, S(mv("doc10/12-5/statusLine.quietAfterDisconnect")));
    assert.equal(HANDOVER_TIMING.answerRetryMs, S(mv("doc02/6-4/doneAnswer.retryInterval")));
  });

  await rule("1) 상태 한 줄 — 마지막 소식 뒤 15초에 지운다, 새 소식이 오면 다시 센다", async () => {
    const idle = S(mv("doc02/4/statusLine.clearAfterIdle"));
    const c = fakeClock();
    let line = "검색하는 중";
    let cancel = clearActivityLater(c.timersApi, () => { line = ""; });
    await c.advance(idle - 1);
    assert.equal(line, "검색하는 중", "15초 전에는 남아 있다");
    // 새 소식 — useEffect 정리 함수(cancel) 뒤 다시 예약
    cancel(); line = "페이지 읽는 중"; cancel = clearActivityLater(c.timersApi, () => { line = ""; });
    await c.advance(idle - 1);
    assert.equal(line, "페이지 읽는 중", "새 소식 뒤 다시 15초를 센다");
    await c.advance(1);
    assert.equal(line, "", "마지막 소식 뒤 15초에 지운다");
    cancel();
  });

  await rule("2) 끊긴 뒤 11초에 상태 줄 · 타자 중만 걷는다 — 그 전에 답을 받으면 걷지 않는다", async () => {
    const quietMs = S(mv("doc10/12-5/statusLine.quietAfterDisconnect"));
    const c = fakeClock();
    const view = { status: "생각 중", typing: true, band: "연결이 끊겼어요" };
    quietAfterDisconnect(c.timersApi, () => { view.status = ""; view.typing = false; });
    await c.advance(quietMs - 1);
    assert.deepEqual(view, { status: "생각 중", typing: true, band: "연결이 끊겼어요" });
    await c.advance(1);
    assert.deepEqual(view, { status: "", typing: false, band: "연결이 끊겼어요" }, "띠는 남는다");
    const d = fakeClock();
    const early = { status: "생각 중" };
    const unquiet = quietAfterDisconnect(d.timersApi, () => { early.status = ""; });
    await d.advance(quietMs / 2); unquiet();
    await d.advance(quietMs * 2);
    assert.equal(early.status, "생각 중", "답을 받아 취소하면 걷지 않는다");
  });

  await rule("3) [다 했어요] — 통신 실패면 5초마다 다시, 4xx 면 멈춘다", async () => {
    const retry = S(mv("doc02/6-4/doneAnswer.retryInterval"));
    const c = fakeClock();
    const sentAt: number[] = [];
    const replies: Array<{ status: number } | null> = [null, null, { status: 200 }];
    const h = new RequestHandover("req-1", { clock: c.clock, onClose: () => {} });
    const result = h.done(async () => { sentAt.push(c.now()); return replies.shift() ?? null; });
    await c.advance(0);
    assert.equal(h.state.phase, "retrying", "첫 시도 실패 → 다시 보내는 중");
    await c.advance(retry - 1);
    assert.equal(sentAt.length, 1, "5초 전에는 다시 보내지 않는다");
    await c.advance(1);
    assert.deepEqual(sentAt, [0, retry], "5초에 다시");
    await c.advance(retry);
    assert.deepEqual(sentAt, [0, retry, retry * 2], "5초마다");
    assert.deepEqual(await result, { ok: true });
    const d = fakeClock();
    let tries = 0;
    const stop = new RequestHandover("req-2", { clock: d.clock, onClose: () => {} });
    const stopped = stop.done(async () => { tries++; return { status: 400, message: "이미 끝난 요청" }; });
    await d.advance(retry * 3);
    assert.equal(tries, 1, "4xx 는 다시 보내지 않는다");
    assert.deepEqual(await stopped, { ok: false, why: "이미 끝난 요청" });
  });

  if (failures.length) { console.log(`\n${failures.length} 규칙 실패`); process.exitCode = 1; }
  else console.log("talk-flow-timing: 15초 · 11초 · 5초 타이머가 표 값대로 — 통과");
}
void main();
