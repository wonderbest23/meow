import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/*
 * 규칙 시험 — 기다렸다 깨어나 잇기 한 표(lib/rules/wait-wake.json)의 모든 칸(실제 AI · 실제 사이트 없음, 가짜 확인 · 가짜 맡긴 일).
 * 기다림 한 건 = 무엇을 기다리나(kind) + 어떻게 확인하나(check) + 언제까지(deadline · 확인 횟수 상한) + 깨어나면 무엇을 잇나(resume).
 *   ① 표 모양: 종류 3 × 결과 갈래 6 = 18칸이 한 번씩. applies 는 확인 방법의 성질(되풀이 · 막힘)에서 나온 값과 같다. 해당 없는 칸에는 까닭
 *   ② 해당하는 칸마다 실제 길(만들기 → 5분 실행 · 손님 말 · 그만두기)로 그 갈래를 일으켜 상태 · 알림 글 · 이어 가기가 표의 칸 그대로인지
 *   ③ 해당 없는 칸은 어떤 사건을 어떤 상태에서 넣어도 생기지 않는다
 *   ④ 끝난 기다림은 더 바뀌지 않는다
 *   ⑤ 사례(취소표 · 가격 · 재입고 · 빈자리 · 여는 시각 · 답장 · 약속 · 견적)는 모두 같은 코드가 읽는다 — lib/wait 안에 사례 이름 · 사례별 갈래가 없다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

(async () => {
  const { WAIT_TABLE, WAIT_KINDS, WAIT_OUTCOMES, waitCell, derivedApplies, outcomeSpec, fillWaitLine, checkOf } = await import("../lib/rules/wait-wake");
  const { waitLimits } = await import("../lib/wait/config");
  const { parseWaitDraft } = await import("../lib/wait/spec");
  const { stepWait } = await import("../lib/wait/machine");
  const { memoryWaitStore } = await import("../lib/wait/store");
  const { createWait, cancelWait, replyWait, channelWait } = await import("../lib/wait/service");
  const { sweepWaits } = await import("../lib/wait/sweep");
  type Wait = import("../lib/wait/machine").Wait;
  type WaitEvent = import("../lib/wait/machine").WaitEvent;
  type CheckResult = import("../lib/wait/machine").CheckResult;
  type WaitKind = import("../lib/rules/wait-wake").WaitKind;
  type WaitOutcome = import("../lib/rules/wait-wake").WaitOutcome;

  const ENV = { TALK_WAIT_ENABLED: "1" };
  const limits = waitLimits(ENV);
  const START = Date.parse("2026-12-10T00:00:00Z");

  // ① 표 모양
  assert.deepEqual([...WAIT_KINDS], ["condition", "time", "reply"]);
  assert.deepEqual([...WAIT_OUTCOMES], ["met", "expired", "cancelled", "blocked", "recovered", "capped"]);
  assert.equal(WAIT_TABLE.cells.length, WAIT_KINDS.length * WAIT_OUTCOMES.length, "칸 수 = 종류 × 결과 갈래");
  for (const kind of WAIT_KINDS) for (const outcome of WAIT_OUTCOMES) {
    const cells = WAIT_TABLE.cells.filter((cell) => cell.kind === kind && cell.outcome === outcome);
    assert.equal(cells.length, 1, `${kind} × ${outcome} 칸은 한 번만`);
    const cell = cells[0];
    assert.equal(cell.applies, derivedApplies(kind, outcome), `${kind} × ${outcome}: applies 는 확인 방법의 성질에서 나온 값과 같다`);
    if (!cell.applies) { assert.ok(cell.why && cell.why.length > 3, `${kind} × ${outcome}: 해당 없는 칸에는 까닭`); continue; }
    assert.equal(typeof cell.live, "boolean", `${kind} × ${outcome}: 운영에서 실제로 생기는지(live)를 적는다`);
    if (outcome === "cancelled") assert.equal(cell.notice, null, "손님이 그만둔 것은 알리지 않는다(대화에서 한 줄로 끝)");
    else {
      assert.ok(cell.notice && cell.notice.title && cell.notice.line.includes("{name}"), `${kind} × ${outcome}: 알림 제목 · 한 줄(이름 자리)`);
      assert.ok(!/[!]|확정|보장|무조건/.test(`${cell.notice.title}${cell.notice.line}`), `${kind} × ${outcome}: 과장 · 단정 없음`);
    }
    if (!checkOf(kind).live) assert.equal(cell.live && ["blocked", "recovered"].includes(outcome), false, `${kind} × ${outcome}: 운영에 없는 확인 길의 막힘 · 풀림은 live 가 아니다`);
  }
  for (const kind of WAIT_TABLE.kinds) assert.ok(WAIT_TABLE.checks.some((check) => check.id === kind.check), `${kind.id}: 확인 방법이 표에 있다`);
  // 숫자는 표에 적지 않는다(설정 한 곳 — lib/wait/config.ts)
  assert.ok(!/"(every|interval|maxChecks|days|minutes)"\s*:\s*\d/.test(read("lib/rules/wait-wake.json")), "확인 간격 · 기한 · 상한 숫자는 표가 아니라 설정에");

  // 만들기 — 사례 초안을 그대로(같은 코드가 읽는다)
  const example = (kind: WaitKind) => WAIT_TABLE.examples.find((item) => (item.draft as { kind?: string }).kind === kind)!.draft;
  function world() {
    let t = START;
    const store = memoryWaitStore();
    const starts: string[] = [];
    const records: { id: string; text: string; cards: unknown[] }[] = [];
    const pushes: string[] = [];
    let probeResult: CheckResult = { state: "not_yet" };
    let probes = 0;
    // 만들기 · 그만두기 · 손님 말 · 5분 실행이 모두 같은 준비물 하나를 쓴다
    const svc = {
      env: ENV, now: () => new Date(t), store, limits,
      countStart: async () => true,
      probe: async () => { probes += 1; return probeResult; },
      identityFor: async () => ({ userId: "u-1", consented: true }),
      startWork: async (wait: Wait) => { starts.push(wait.id); return { ok: true as const, runId: `run-${starts.length}` }; },
      record: async (_wait: Wait, message: { id: string; text: string; cards: unknown[] }) => { records.push(message); return true; },
      push: async (notice: { title: string }) => { pushes.push(notice.title); },
    };
    const sweep = () => sweepWaits(svc);
    return {
      store, svc, sweep, starts, records, pushes,
      at: (ms: number) => { t = ms; }, later: (ms: number) => { t += ms; }, now: () => t,
      probe: (result: CheckResult) => { probeResult = result; }, probes: () => probes,
      make: async (kind: WaitKind, patch: Record<string, unknown> = {}) => {
        const made = await createWait(svc, { ownerHash: "owner-1", planId: null, route: "sealed" }, { ...example(kind), ...patch });
        assert.ok(made.ok, `${kind} 만들기: ${made.ok ? "" : made.why}`);
        return made.wait;
      },
    };
  }
  const reread = async (w: ReturnType<typeof world>, wait: Wait) => (await w.store.get(wait.id))!;
  const minutes = (n: number) => n * 60_000;
  const vars = (wait: Wait) => ({ name: wait.name, got: wait.got.length, of: wait.check.how === "inbox" ? wait.check.of : 0, checks: wait.checks });

  /** 칸을 실제 길로 일으킨다 — 끝난 기다림과 그 사이 남은 대화 줄을 돌려준다 */
  async function drive(kind: WaitKind, outcome: WaitOutcome) {
    const w = world();
    const wait = await w.make(kind);
    if (outcome === "cancelled") {
      const out = await cancelWait(w.svc, "owner-1", wait.name);
      assert.ok(out.ok);
    } else if (outcome === "expired") {
      w.at(Date.parse(wait.deadline) + 1);
      await w.sweep();
    } else if (outcome === "met") {
      if (kind === "condition") { w.probe({ state: "met" }); await w.sweep(); }
      if (kind === "time") { w.at(Date.parse((wait.check as { at: string }).at)); await w.sweep(); }
      if (kind === "reply") { const need = (wait.check as { need: number }).need; for (let i = 0; i < need; i++) await replyWait(w.svc, "owner-1", wait.name, `곳${i + 1}`); }
    } else if (outcome === "blocked") {
      if (kind === "condition") { w.probe({ state: "blocked", reason: "site_blocked" }); await w.sweep(); }
      if (kind === "reply") assert.ok((await channelWait(w.svc, "owner-1", wait.name, false)).ok);
    } else if (outcome === "recovered") {
      if (kind === "condition") { w.probe({ state: "blocked", reason: "http" }); await w.sweep(); w.later(minutes(limits.everyMin * limits.blockedSlowdown)); w.probe({ state: "not_yet" }); await w.sweep(); }
      if (kind === "reply") { await channelWait(w.svc, "owner-1", wait.name, false); await channelWait(w.svc, "owner-1", wait.name, true); }
    } else if (outcome === "capped") {
      w.probe({ state: "not_yet" });
      for (let i = 0; i < limits.maxChecks + 5; i++) { await w.sweep(); w.later(minutes(limits.everyMin)); }
      assert.equal(w.probes(), limits.maxChecks, "확인은 상한 횟수만큼만");
    }
    return { w, wait: await reread(w, wait) };
  }

  // ② 해당하는 칸 — 실제 길로
  let applicable = 0, live = 0;
  for (const cell of WAIT_TABLE.cells.filter((item) => item.applies)) {
    applicable += 1; if (cell.live) live += 1;
    const { w, wait } = await drive(cell.kind, cell.outcome);
    const spec = outcomeSpec(cell.outcome);
    assert.equal(wait.status, spec.to, `${cell.kind} × ${cell.outcome}: 상태는 표의 to(${spec.to})`);
    assert.equal(Boolean(wait.endedAt), spec.ends, `${cell.kind} × ${cell.outcome}: 끝남 표시`);
    const notices = await w.store.notices("owner-1", 20);
    const mine = notices.filter((item) => item.outcome === cell.outcome);
    if (!cell.notice) assert.equal(mine.length, 0, `${cell.kind} × ${cell.outcome}: 알림 없음`);
    else if (cell.kind === "reply" && cell.outcome === "met") {
      // 손님이 대화에서 알려 준 답으로 깨어난 것은 그 차례의 AI 가 바로 잇는다 — 알림을 따로 보내지 않는다(손님이 지금 보고 있다)
      assert.equal(mine.length, 0, "대화 중 깨어남은 알림 없이 그 차례에 잇는다");
    } else {
      assert.equal(mine.length, 1, `${cell.kind} × ${cell.outcome}: 알림 한 줄`);
      assert.equal(mine[0].title, cell.notice.title);
      assert.equal(mine[0].line, fillWaitLine(cell.notice.line, vars(wait)));
      assert.equal(mine[0].mailState === "pending", cell.notice.mail, `${cell.kind} × ${cell.outcome}: 메일은 표의 mail 대로`);
      assert.ok(w.records.some((record) => record.text.startsWith(mine[0].line)), `${cell.kind} × ${cell.outcome}: 대화에도 같은 한 줄`);
      assert.equal(w.pushes.includes(cell.notice.title), cell.notice.mail, `${cell.kind} × ${cell.outcome}: 기기 알림은 메일과 같은 때만`);
    }
    // 이어 가기 — 조건 맞음 + continue 일 때만, 손님이 없으면 맡긴 일 길로 한 번
    const absentResume = spec.resumes && wait.resume.do === "continue" && !(cell.kind === "reply");
    assert.equal(w.starts.length, absentResume ? 1 : 0, `${cell.kind} × ${cell.outcome}: 맡긴 일 시작 ${absentResume ? "한 번" : "없음"}`);
    if (absentResume) assert.ok(w.records.some((record) => record.cards.some((card) => (card as { kind?: string; runId?: string }).kind === "work" && (card as { runId?: string }).runId === "run-1")), "깨어나 시작한 일은 작업 카드로 대화에");
  }
  assert.equal(applicable, 14, "해당하는 칸 14");

  // reply × met — 손님이 대화에서 마지막 답을 알려 주면 그 차례에 이어 갈 목표를 돌려준다
  {
    const w = world();
    // 여러 곳의 답을 기다리는 사례(몇 곳 가운데 몇 곳)로 — 덜 옴 · 같은 곳 두 번 · 마지막 답을 모두 본다
    const several = WAIT_TABLE.examples.map((item) => item.draft as { kind?: string; check?: { need?: number } }).find((item) => item.kind === "reply" && (item.check?.need ?? 1) > 1)!;
    const wait = await w.make("reply", several);
    const need = (wait.check as { need: number }).need;
    assert.ok(need > 1);
    for (let i = 0; i < need - 1; i++) { const out = await replyWait(w.svc, "owner-1", wait.name, `곳${i + 1}`); assert.ok(out.ok && out.outcome === null, "아직 덜 옴"); }
    const same = await replyWait(w.svc, "owner-1", wait.name, "곳1");
    assert.ok(same.ok && same.outcome === null, "같은 곳의 답은 한 번만 센다");
    const last = await replyWait(w.svc, "owner-1", wait.name, `곳${need}`);
    assert.ok(last.ok && last.outcome === "met" && last.resume?.do === "continue", "마지막 답에 깨어나 이어 갈 목표");
  }

  // ③ 해당 없는 칸 — 모든 사건 × 모든 상태에서 생기지 않는다(기계 바로)
  const EVENTS: WaitEvent[] = [
    { type: "tick" }, { type: "check", result: { state: "met" } }, { type: "check", result: { state: "not_yet" } }, { type: "check", result: { state: "blocked", reason: "http" } },
    { type: "signal", from: "x" }, { type: "channel", ok: false }, { type: "channel", ok: true }, { type: "cancel" },
  ];
  let unreachable = 0;
  for (const cell of WAIT_TABLE.cells.filter((item) => !item.applies)) {
    unreachable += 1;
    const w = world();
    const base = await w.make(cell.kind);
    for (const status of ["watching", "blocked"] as const) for (const checks of [0, limits.maxChecks]) for (const at of [START, Date.parse(base.deadline) + 1]) {
      for (const event of EVENTS) {
        const step = stepWait({ ...base, status, checks }, event, new Date(at), limits);
        assert.notEqual(step.outcome, cell.outcome, `${cell.kind} × ${cell.outcome} 는 생기지 않는다(${status} · ${event.type})`);
      }
    }
  }
  assert.equal(unreachable, 4, "해당 없는 칸 4(시각 × 막힘 · 풀림 · 횟수, 답 × 횟수)");

  // ④ 끝난 기다림은 더 바뀌지 않는다
  for (const outcome of ["met", "expired", "cancelled", "capped"] as const) {
    const { wait } = await drive("condition", outcome);
    for (const event of EVENTS) {
      const step = stepWait(wait, event, new Date(START + minutes(5)), limits);
      assert.equal(step.outcome, null, `끝난(${outcome}) 기다림에 ${event.type}`);
      assert.deepEqual(step.wait, wait);
    }
  }

  // ⑤ 사례 — 모두 같은 코드가 읽는다
  for (const item of WAIT_TABLE.examples) {
    const parsed = parseWaitDraft(item.draft, new Date(START), limits);
    assert.ok(parsed.ok, `${item.case}: ${parsed.ok ? "" : parsed.why}`);
    assert.equal(parsed.draft.kind, (item.draft as { kind: string }).kind);
  }
  const code = readdirSync(new URL("../lib/wait/", import.meta.url)).filter((name) => name.endsWith(".ts")).map((name) => read(`lib/wait/${name}`)).join("\n");
  for (const word of ["취소표", "항공", "재입고", "빈자리", "견적", "약속", "답장", "세무사", "기차", "병원", "운동화"]) assert.ok(!code.includes(word), `lib/wait 에 사례 '${word}' 갈래가 없다`);

  console.log(`wait-wake-table: 칸 ${WAIT_TABLE.cells.length} = 해당 ${applicable}(운영 길 있음 ${live} · 가짜로만 ${applicable - live}) + 해당 없음 ${unreachable}, 해당 칸 ${applicable}/${applicable} 통과 · 사례 ${WAIT_TABLE.examples.length}`);
})().catch((error) => { console.error(error); process.exit(1); });
