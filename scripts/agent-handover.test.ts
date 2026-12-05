import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BROWSER_GONE, channelAlive, CLOSE_RUN_ENDED, CLOSE_TOKEN_EXPIRED, HANDOVER_TEXT, HANDOVER_TIMING, RequestHandover, startWatch, type ChannelProbe, type HandoverClock, type HandoverView } from "../lib/agent/remote/handover";
import { remoteLive, type LiveEnv, type LiveHandlers } from "../lib/agent/remote/live";

/*
 * 넘겨받기 상태 기계 — 참고 앱 코드 실측(저장소 밖 명세 02 문서 6-1)의 수치를 가짜 시계로 잰다. 실제 AI · 작업 서버 · 네트워크 0.
 * 1) 수치 표: 감시 5초/60초 · 살아 있음 60초 · tick 20초 · [다 했어요] 5초 · 닫힘 1.4초 · 복귀 1초
 * 2) 살아 있음: JPEG = OPEN + 60초 안 메시지(tick 을 알린 서버만) · 영상 = srcObject && readyState >= 2 && !paused
 * 3) 감시 고리: 통로가 없으면 5초, 있으면 60초 — 바퀴마다 입장권 새로 · 죽었으면 다시 붙기 · 못 보낸 답 보내기. 앱 복귀는 정확히 1초 뒤
 * 4) [다 했어요]: 통신 실패(던짐 · 5xx) → '다시 보내는 중' + 정확히 5초마다 · 4xx → 멈춤(더 보내지 않음) · 2xx → 곧바로 닫힘 · 끊긴 뒤 409 = 성공
 * 5) 대기에서 바뀜 3갈래: 누르고 answered → 곧바로 · 안 누르고 answered → '다 됐어요' 1.4초 · 그 밖 → '끝났어요' 1.4초. 열 때 대기 중이 아님 → 1.4초. 4410 browser_gone → 1.4초
 * 6) 실시간 연결(remoteLive, 가짜 소켓): 4410 browser_gone · ended 뒤 다시 붙지 않음 · 4401 은 곧바로 다시 · 그 밖은 다시 · tick 이 끊기면 60초 바퀴에서 다시 붙기 · 예전 서버(hello 없음)는 OPEN 만 본다 · 복귀 1초
 * 7) 카드: 화면 요청의 [다 했어요]는 상태 기계로 · 안내는 안내 자리에 · '다시 보내는 중'은 기존 상태 표시 자리
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const flushAll = async () => { for (let i = 0; i < 10; i++) await tick(); };

/** 가짜 시계 — advance 로 시간을 넘기면 그 사이 걸린 일을 시각 순서대로 부른다 */
function fakeClock(start = 1_000_000) {
  let at = start;
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const clock: HandoverClock = { now: () => at, after: (fn, ms) => { const item = { fn, at: at + ms, off: false }; timers.push(item); return () => { item.off = true; }; } };
  const advance = async (ms: number) => {
    const end = at + ms;
    for (;;) {
      const due = timers.filter((item) => !item.off && item.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      at = due.at; due.off = true; due.fn();
      await flushAll();
    }
    at = end;
    await flushAll();
  };
  return { clock, advance, now: () => at };
}

async function main() {
  await rule("1) 수치 표가 실측 그대로", () => {
    assert.deepEqual({ ...HANDOVER_TIMING }, { watchNoChannelMs: 5_000, watchChannelMs: 60_000, aliveWindowMs: 60_000, heartbeatMs: 20_000, answerRetryMs: 5_000, closeAfterMs: 1_400, resumeCheckMs: 1_000 });
    assert.equal(CLOSE_RUN_ENDED, 4410); assert.equal(BROWSER_GONE, "browser_gone"); assert.equal(CLOSE_TOKEN_EXPIRED, 4401);
  });

  await rule("2) 살아 있음 — JPEG 는 OPEN + 60초 안 메시지(tick 을 알린 서버만), 영상은 srcObject · readyState>=2 · 재생 중", () => {
    const now = 500_000;
    const jpeg = (open: boolean, ago: number, heartbeat = true): ChannelProbe => ({ kind: "jpeg", open, lastMessageAt: now - ago, heartbeat });
    assert.equal(channelAlive(jpeg(true, 59_999), now), true);
    assert.equal(channelAlive(jpeg(true, 60_000), now), false, "60초 동안 아무것도 안 오면 죽은 통로");
    assert.equal(channelAlive(jpeg(false, 0), now), false, "닫힌 소켓");
    assert.equal(channelAlive(jpeg(true, 600_000, false), now), true, "tick 을 모르는 예전 작업 서버는 OPEN 만 본다(정지 화면이면 메시지가 없다)");
    const video = (hasStream: boolean, readyState: number, paused: boolean): ChannelProbe => ({ kind: "video", hasStream, readyState, paused });
    assert.equal(channelAlive(video(true, 2, false), now), true);
    assert.equal(channelAlive(video(true, 4, false), now), true);
    assert.equal(channelAlive(video(true, 1, false), now), false, "readyState < 2");
    assert.equal(channelAlive(video(false, 4, false), now), false, "srcObject 없음");
    assert.equal(channelAlive(video(true, 4, true), now), false, "멈춤(paused)");
    assert.equal(channelAlive({ kind: "none" }, now), false);
  });

  await rule("3) 감시 고리 — 통로 없으면 5초, 있으면 60초 · 바퀴마다 입장권 · 죽었으면 다시 붙기 · 답 보내기 · 복귀는 1초 뒤", async () => {
    // 규칙 표: handover-live-check-60s-5s
    const t = fakeClock();
    let probe: ChannelProbe = { kind: "none" };
    const log: string[] = [];
    const watch = startWatch({ clock: t.clock, probe: () => probe, refresh: () => log.push(`refresh@${t.now()}`), reconnect: () => log.push(`reconnect@${t.now()}`), flush: () => log.push(`flush@${t.now()}`) });
    const base = t.now();
    await t.advance(4_999);
    assert.deepEqual(log, [], "5초 전에는 아무것도 하지 않는다");
    await t.advance(1);
    assert.deepEqual(log, [`refresh@${base + 5000}`, `reconnect@${base + 5000}`, `flush@${base + 5000}`], "통로가 없으면 5초 — 입장권 · 다시 붙기 · 답");
    // 통로가 생겼다(살아 있음) — 다음 바퀴는 60초 뒤, 다시 붙지 않는다
    probe = { kind: "jpeg", open: true, lastMessageAt: t.now(), heartbeat: true };
    log.length = 0;
    await t.advance(5_000);
    assert.deepEqual(log, [`refresh@${base + 10000}`, `flush@${base + 10000}`], "살아 있으면 다시 붙지 않는다");
    probe = { kind: "jpeg", open: true, lastMessageAt: t.now(), heartbeat: true };
    log.length = 0;
    await t.advance(59_999);
    assert.deepEqual(log, [], "통로가 있으면 60초 — 그 전에는 없다");
    await t.advance(1);
    assert.deepEqual(log, [`refresh@${base + 70000}`, `reconnect@${base + 70000}`, `flush@${base + 70000}`], "60초 동안 메시지가 없으면 죽은 통로 — 다시 붙는다");
    // 앱 복귀 — 정확히 1초 뒤 한 번(곧바로가 아니다)
    probe = { kind: "none" };
    log.length = 0;
    watch.visible();
    await t.advance(999);
    assert.deepEqual(log, []);
    await t.advance(1);
    assert.deepEqual(log, [`reconnect@${base + 71000}`, `flush@${base + 71000}`], "복귀 1초 뒤 검사");
    watch.stop();
    log.length = 0;
    await t.advance(600_000);
    assert.deepEqual(log, [], "멈춘 뒤에는 아무것도 하지 않는다");
  });

  const machine = (t: ReturnType<typeof fakeClock>, id = "req-1") => {
    const views: HandoverView[] = [], closes: number[] = [];
    const m = new RequestHandover(id, { clock: t.clock, onView: (view) => views.push(view), onClose: () => closes.push(t.now()) });
    return { m, views, closes };
  };
  const script = (steps: Array<number | "throw">, times: number[], now: () => number) => { let i = 0; return async () => { times.push(now()); const step = steps[Math.min(i++, steps.length - 1)]; if (step === "throw") throw new Error("offline"); return step === 0 ? null : { status: step, message: step >= 400 && step < 500 ? "이 요청은 이미 끝났어요." : undefined }; }; };

  await rule("4) [다 했어요] — 통신 실패면 '다시 보내는 중' + 정확히 5초마다, 성공하면 곧바로 닫힘", async () => {
    // 규칙 표: handover-done-resend
    const t = fakeClock();
    const { m, views, closes } = machine(t);
    m.open("req-1");
    const times: number[] = [];
    const start = t.now();
    const result = m.done(script(["throw", 503, 0, 200], times, t.now));
    await flushAll();
    assert.equal(m.state.phase, "retrying"); assert.ok(views.some((view) => view.phase === "retrying"), "'다시 보내는 중'");
    await t.advance(4_999);
    assert.equal(times.length, 1, "5초 전에는 다시 보내지 않는다");
    await t.advance(1);
    assert.equal(times.length, 2);
    await t.advance(5_000);
    await t.advance(5_000);
    assert.deepEqual(times.map((at) => at - start), [0, 5000, 10000, 15000], "5초마다(던짐 · 5xx · 통신 실패 모두)");
    assert.deepEqual(await result, { ok: true });
    assert.deepEqual(closes, [start + 15000], "성공하면 곧바로 닫힘(안내 없음)");
    assert.equal(m.state.notice, "");
    await t.advance(60_000);
    assert.equal(times.length, 4, "닫힌 뒤에는 보내지 않는다");
  });

  await rule("4) [다 했어요] — 4xx 면 멈추고 까닭, 더 보내지 않는다 · 끊긴 뒤 409 는 앞 시도가 닿은 것 · 감시 고리의 flush 는 곧바로", async () => {
    const t = fakeClock();
    const a = machine(t);
    a.m.open("req-1");
    const times: number[] = [];
    const refused = await a.m.done(script([400], times, t.now));
    assert.deepEqual(refused, { ok: false, why: "이 요청은 이미 끝났어요." });
    assert.equal(a.m.state.phase, "stopped");
    await t.advance(120_000);
    assert.equal(times.length, 1, "4xx 뒤에는 다시 보내지 않는다");
    assert.deepEqual(a.closes, [], "멈춤은 닫힘이 아니다");
    const first409 = machine(t);
    first409.m.open("req-1");
    assert.equal((await first409.m.done(script([409], [], t.now))).ok, false, "처음부터 409 면 멈춤");
    const b = machine(t);
    b.m.open("req-1");
    const times2: number[] = [];
    const later = b.m.done(script(["throw", 409], times2, t.now));
    await flushAll();
    const at = t.now();
    b.m.flush();
    await flushAll();
    assert.deepEqual(times2.map((x) => x - at), [0 - (at - times2[0]), 0], "flush 는 5초를 기다리지 않고 지금 다시 보낸다");
    assert.deepEqual(await later, { ok: true }, "끊긴 뒤 409 = 앞 시도가 닿음");
  });

  await rule("5) 대기에서 바뀜 3갈래 · 열 때 대기 아님 · browser_gone — 닫힘은 정확히 1.4초 뒤(눌렀으면 곧바로)", async () => {
    // 규칙 표: handover-ended-close-1-4s
    const t = fakeClock();
    // 누르고 answered → 곧바로
    const pressed = machine(t);
    pressed.m.open("req-1");
    void pressed.m.done(async () => { throw new Error("offline"); });
    await flushAll();
    const at1 = t.now();
    pressed.m.update({ pendingId: null, status: "answered" });
    assert.deepEqual(pressed.closes, [at1], "내가 누른 답이 먹었으면 곧바로 닫힘");
    await t.advance(30_000);
    assert.equal(pressed.closes.length, 1, "닫힘은 한 번");
    // 안 누르고 answered → '다 됐어요' 1.4초
    const other = machine(t);
    other.m.open("req-1");
    const at2 = t.now();
    other.m.update({ pendingId: null, status: "answered" });
    assert.equal(other.m.state.notice, HANDOVER_TEXT.answeredElsewhere);
    await t.advance(1_399);
    assert.deepEqual(other.closes, [], "1.4초 전에는 닫히지 않는다");
    await t.advance(1);
    assert.deepEqual(other.closes, [at2 + 1400]);
    // 그 밖 → '끝났어요' 1.4초
    for (const status of ["superseded", "dismissed", "expired"] as const) {
      const ended = machine(t);
      ended.m.open("req-1");
      const at = t.now();
      ended.m.update({ pendingId: "req-2", status });
      assert.equal(ended.m.state.notice, HANDOVER_TEXT.expired, status);
      await t.advance(1_400);
      assert.deepEqual(ended.closes, [at + 1400], status);
    }
    // 아직 대기 중이면 아무 일도 없다
    const still = machine(t);
    still.m.open("req-1");
    still.m.update({ pendingId: "req-1", status: "pending" });
    await t.advance(10_000);
    assert.deepEqual(still.closes, []); assert.equal(still.m.state.phase, "open");
    // 열 때 대기 중이 아님 → '끝났어요' 1.4초
    const stale = machine(t);
    const at3 = t.now();
    stale.m.open("req-9");
    assert.equal(stale.m.state.notice, HANDOVER_TEXT.notPending);
    await t.advance(1_400);
    assert.deepEqual(stale.closes, [at3 + 1400]);
    // browser_gone → 1.4초, 다시 보내던 답도 멈춘다
    const gone = machine(t);
    gone.m.open("req-1");
    const sent: number[] = [];
    void gone.m.done(script(["throw"], sent, t.now));
    await flushAll();
    const at4 = t.now();
    gone.m.browserGone();
    assert.equal(gone.m.state.notice, HANDOVER_TEXT.browserGone);
    await t.advance(1_400);
    assert.deepEqual(gone.closes, [at4 + 1400]);
    await t.advance(60_000);
    assert.equal(sent.length, 1, "닫힌 뒤에는 다시 보내지 않는다");
    // 화면이 사라지면 시계를 모두 끈다
    const disposed = machine(t);
    disposed.m.open("req-1");
    disposed.m.update({ pendingId: null, status: "superseded" });
    disposed.m.dispose();
    await t.advance(10_000);
    assert.deepEqual(disposed.closes, [], "dispose 뒤에는 닫힘을 부르지 않는다");
  });

  // ── 6) 실시간 연결(remoteLive) — 가짜 소켓 · 가짜 입장권 서버
  type FakeSocket = { url: string; readyState: number; sent: string[]; onmessage: ((event: { data: unknown }) => void) | null; onclose: ((event: { code: number; reason: string }) => void) | null; onerror: (() => void) | null; send(data: string): void; close(): void };
  function harness(tokenStatus = 200) {
    const t = fakeClock();
    const sockets: FakeSocket[] = [];
    const tokens: number[] = [];
    let visibility = "visible";
    const listeners: Array<() => void> = [];
    const env: LiveEnv = {
      clock: t.clock,
      socket: (url) => { const socket: FakeSocket = { url, readyState: 1, sent: [], onmessage: null, onclose: null, onerror: null, send(data) { this.sent.push(data); }, close() { this.readyState = 3; } }; sockets.push(socket); return socket; },
      fetch: (async (url: string) => { if (String(url).endsWith("/token")) { tokens.push(t.now()); return { status: tokenStatus, ok: tokenStatus === 200, json: async () => ({ live: { url: "wss://runner.test/runs/run-1/live", token: `t${tokens.length}` } }) }; } return { status: 200, ok: true, json: async () => ({}) }; }) as unknown as typeof fetch,
      document: { get visibilityState() { return visibility as DocumentVisibilityState; }, addEventListener: (_name: string, fn: () => void) => { listeners.push(fn); }, removeEventListener: () => {} } as unknown as LiveEnv["document"],
    };
    const seen = { lost: 0, gone: 0, browserGone: 0, flush: 0 };
    const handlers: LiveHandlers = { onState() {}, onFrame() {}, onFields() {}, onLost: () => { seen.lost++; }, onGone: () => { seen.gone++; }, onBrowserGone: () => { seen.browserGone++; }, onFlush: () => { seen.flush++; } };
    const link = remoteLive("run-1", { url: "wss://runner.test/runs/run-1/live", token: "first" }, env)(handlers);
    const message = (socket: FakeSocket, body: unknown) => socket.onmessage?.({ data: JSON.stringify(body) });
    const drop = (socket: FakeSocket, code: number, reason = "") => { socket.readyState = 3; socket.onclose?.({ code, reason }); };
    const hide = () => { visibility = "hidden"; for (const fn of listeners) fn(); };
    const show = () => { visibility = "visible"; for (const fn of listeners) fn(); };
    return { t, sockets, tokens, seen, link, message, drop, hide, show };
  }

  await rule("6) 4410 browser_gone — 안내(onBrowserGone) 한 번, 다시 붙지 않고 입장권도 다시 받지 않는다", async () => {
    // 규칙 표: handover-done-resend
    const h = harness();
    await flushAll();
    assert.equal(h.sockets.length, 1); assert.match(h.sockets[0].url, /token=first$/);
    h.message(h.sockets[0], { event: "hello", data: { v: 2, tick: 20_000 } });
    h.drop(h.sockets[0], CLOSE_RUN_ENDED, BROWSER_GONE);
    const tokensBefore = h.tokens.length;
    await h.t.advance(10 * 60_000);
    assert.equal(h.seen.browserGone, 1);
    assert.equal(h.sockets.length, 1, "다시 붙지 않는다");
    assert.equal(h.tokens.length, tokensBefore, "입장권도 더 받지 않는다(감시 고리가 멈춤)");
    assert.equal(h.seen.lost, 0, "'다시 연결 중'을 보이지 않는다");
    h.show(); await h.t.advance(5_000);
    assert.equal(h.sockets.length, 1, "앱으로 돌아와도 다시 붙지 않는다");
  });

  await rule("6) 4410 ended 도 다시 붙지 않는다 · 4401 은 곧바로 다시 · 그 밖의 끊김은 다시", async () => {
    const ended = harness();
    await flushAll();
    ended.drop(ended.sockets[0], CLOSE_RUN_ENDED, "ended");
    await ended.t.advance(10 * 60_000);
    assert.equal(ended.sockets.length, 1); assert.equal(ended.seen.browserGone, 0);
    const expired = harness();
    await flushAll();
    expired.drop(expired.sockets[0], CLOSE_TOKEN_EXPIRED, "token_expired");
    await flushAll();
    assert.equal(expired.sockets.length, 2, "입장권 만료는 기다리지 않고 다시 붙는다");
    assert.equal(expired.seen.lost, 0, "'다시 연결 중'을 보이지 않는다");
    const cut = harness();
    await flushAll();
    cut.drop(cut.sockets[0], 1006);
    assert.equal(cut.seen.lost, 1);
    await cut.t.advance(1_000);
    assert.equal(cut.sockets.length, 2, "끊기면 다시 붙는다");
    const gone = harness(404);
    await flushAll();
    gone.drop(gone.sockets[0], 1006);
    await gone.t.advance(60_000);
    assert.equal(gone.seen.gone, 1, "입장권을 못 받으면(404) 없는 작업");
    assert.equal(gone.sockets.length, 1);
  });

  await rule("6) tick 을 알린 서버가 60초 동안 조용하면 60초 바퀴에서 다시 붙는다 · 예전 서버(hello 없음)는 OPEN 이면 그대로 · 바퀴마다 입장권 · flush", async () => {
    const h = harness();
    await flushAll();
    h.message(h.sockets[0], { event: "hello", data: { v: 2, tick: 20_000 } });
    // 처음 바퀴는 붙기 전에 예약돼 5초 뒤(통로 없음) — 그때는 살아 있으니 다음 바퀴는 60초 뒤
    await h.t.advance(5_000);
    assert.equal(h.sockets.length, 1, "5초 바퀴: 메시지가 5초 전 — 살아 있다");
    await h.t.advance(59_999);
    assert.equal(h.sockets.length, 1);
    await h.t.advance(1);
    assert.equal(h.sockets.length, 2, "60초 동안 메시지가 없으면 다음 60초 바퀴에서 다시 붙는다");
    assert.ok(h.tokens.length >= 1 && h.seen.flush >= 1, "바퀴마다 입장권을 새로 받고 못 보낸 답을 보낸다");
    // tick 이 오면 살아 있다
    for (let i = 0; i < 6; i++) { await h.t.advance(20_000); h.message(h.sockets[1], { event: "tick" }); }
    assert.equal(h.sockets.length, 2, "20초마다 tick 이 오면 다시 붙지 않는다");
    const old = harness();
    await flushAll();
    old.message(old.sockets[0], { event: "state", data: { status: "needs_human" } });
    await old.t.advance(10 * 60_000);
    assert.equal(old.sockets.length, 1, "tick 을 모르는 예전 작업 서버는 소켓이 열려 있으면 그대로");
  });

  await rule("6) 앱 복귀 — 1초 뒤 검사(곧바로가 아니다), 죽었으면 다시 붙는다", async () => {
    // 규칙 표: handover-resume-check-1s
    const h = harness();
    await flushAll();
    h.message(h.sockets[0], { event: "hello", data: { v: 2, tick: 20_000 } });
    h.hide();
    h.sockets[0].readyState = 3; // 뒤에 있는 동안 소리 없이 죽음(onclose 가 오지 않음)
    h.show();
    await h.t.advance(999);
    assert.equal(h.sockets.length, 1, "1초 전에는 다시 붙지 않는다");
    await h.t.advance(1);
    assert.equal(h.sockets.length, 2, "1초 뒤 검사에서 다시 붙는다");
    h.link.close();
    await h.t.advance(10 * 60_000);
    assert.equal(h.sockets.length, 2, "닫은 뒤에는 아무것도 하지 않는다");
  });

  await rule("7) 카드 — 화면 요청의 [다 했어요]는 상태 기계로, 안내는 안내 자리, '다시 보내는 중'은 기존 상태 표시 자리(새 단추 없음)", () => {
    const card = readFileSync(new URL("../components/agent-run-card.tsx", import.meta.url), "utf8");
    assert.match(card, /if \(request\.screen && reply\.action === "done" && machine\?\.requestId === request\.id && live\?\.answerOnce\)/, "화면을 직접 만지는 요청의 [다 했어요]");
    assert.match(card, /return machine\.done\(\(\) => live\.answerOnce!\(id, reply, save\)\)/);
    assert.match(card, /onBrowserGone: \(\) => \{[^}]*handover\.current\.browserGone\(\)/, "4410 browser_gone → 상태 기계");
    assert.match(card, /onFlush: \(\) => handover\.current\?\.flush\(\)/, "감시 고리의 '못 보낸 답 보내기'");
    assert.equal(card.split("data-agent-run-notice").length - 1, 2, "안내는 두 안내 자리(채팅 안 · 팝업)에만");
    assert.match(card, /lost \? "다시 연결 중" : retrying \? HANDOVER_TEXT\.retrying :/, "'다시 보내는 중'은 기존 상태 표시(배지) 자리");
    assert.equal((card.match(/<AppButton /g) ?? []).length, 4, "단추를 새로 만들지 않았다(기존 [화면 보기] · [멈추기] × 2 · [확인/닫기])");
    assert.match(card, /if \(holding\.current\) return;/, "끝 안내를 보이는 동안은 펼친 채로");
  });

  if (failures.length) { console.error(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("agent-handover: 수치 표 · 살아 있음 · 감시 고리 · [다 했어요] · 3갈래 닫힘 · browser_gone · 복귀 1초 · 카드 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
