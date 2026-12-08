import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/*
 * 규칙 시험 — 기다렸다 깨어나 잇기 한 표(lib/rules/wait-wake.json)의 모든 칸(실제 AI · 실제 사이트 · 실제 메일 없음, 가짜 확인 · 가짜 맡긴 일).
 * 기다림 한 건 = 무엇을 기다리나(kind) + 어떻게 확인하나(check — 확인 길) + 언제까지(deadline · 확인 횟수 상한) + 깨어나면 무엇을 잇나(resume).
 *   ① 표 모양: 확인 길 5(공개 화면 · 로그인 화면 · 시계 · 손님 말 · 연결된 메일) × 결과 갈래 6 = 30칸이 한 번씩. applies 는 확인 길의 성질(되풀이 · 막힘)에서
 *      나온 값과 같다. 해당 없는 칸에는 까닭. 종류마다 길이 있고 길은 한 종류에만. 길 바꾸기는 switches 의 줄뿐. 막힌 까닭은 blockReasons 한 곳(모든 까닭에 한 줄)
 *   ② 해당하는 칸마다 실제 길(만들기 → 5분 실행 · 손님 말 · 그만두기)로 그 갈래를 일으켜 상태 · 알림 글 · 연결 카드 · 이어 가기가 표의 칸 그대로인지
 *      로그인 화면 길은 실제로 '공개 화면이 로그인 화면 → 그 확인부터 맡겨 둔 로그인으로'를 거쳐 들어간다(표의 switches)
 *   ③ 해당 없는 칸은 어떤 사건을 어떤 상태에서 넣어도 생기지 않는다 · 표에 없는 길 바꾸기는 거절된다
 *   ④ 끝난 기다림은 더 바뀌지 않는다
 *   ⑤ 사례(취소표 · 가격 · 재입고 · 빈자리 · 여는 시각 · 답장 · 약속 · 견적 · 연결된 메일)는 모두 같은 코드가 읽는다 — lib/wait 안에 사례 이름 · 사례별 갈래가 없다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

(async () => {
  const { WAIT_TABLE, WAIT_KINDS, WAIT_OUTCOMES, WAIT_CHECKS, waitCell, derivedApplies, outcomeSpec, checkSpec, kindSpec, fillWaitLine, switchFor } = await import("../lib/rules/wait-wake");
  const { waitLimits } = await import("../lib/wait/config");
  const { parseWaitDraft } = await import("../lib/wait/spec");
  const { stepWait } = await import("../lib/wait/machine");
  const { memoryWaitStore } = await import("../lib/wait/store");
  const { createWait, cancelWait, replyWait } = await import("../lib/wait/service");
  const { sweepWaits } = await import("../lib/wait/sweep");
  type Wait = import("../lib/wait/machine").Wait;
  type WaitEvent = import("../lib/wait/machine").WaitEvent;
  type CheckResult = import("../lib/wait/machine").CheckResult;
  type WaitKind = import("../lib/rules/wait-wake").WaitKind;
  type WaitCheckHow = import("../lib/rules/wait-wake").WaitCheckHow;
  type WaitOutcome = import("../lib/rules/wait-wake").WaitOutcome;

  const ENV = { TALK_WAIT_ENABLED: "1" };
  const limits = waitLimits(ENV);
  const START = Date.parse("2026-12-10T00:00:00Z");

  // ① 표 모양
  assert.deepEqual([...WAIT_KINDS], ["condition", "time", "reply"]);
  assert.deepEqual([...WAIT_CHECKS], ["page", "session", "clock", "inbox", "mail"]);
  assert.deepEqual([...WAIT_OUTCOMES], ["met", "expired", "cancelled", "blocked", "recovered", "capped"]);
  assert.equal(WAIT_TABLE.cells.length, WAIT_CHECKS.length * WAIT_OUTCOMES.length, "칸 수 = 확인 길 × 결과 갈래");
  for (const how of WAIT_CHECKS) for (const outcome of WAIT_OUTCOMES) {
    const cells = WAIT_TABLE.cells.filter((cell) => cell.check === how && cell.outcome === outcome);
    assert.equal(cells.length, 1, `${how} × ${outcome} 칸은 한 번만`);
    const cell = cells[0];
    assert.equal(waitCell(how, outcome), cell);
    assert.equal(cell.applies, derivedApplies(how, outcome), `${how} × ${outcome}: applies 는 확인 길의 성질에서 나온 값과 같다`);
    if (!cell.applies) { assert.ok(cell.why && cell.why.length > 3, `${how} × ${outcome}: 해당 없는 칸에는 까닭`); continue; }
    assert.equal(typeof cell.live, "boolean", `${how} × ${outcome}: 운영에서 실제로 생기는지(live)를 적는다`);
    if (!checkSpec(how).live) assert.equal(cell.live, false, `${how} × ${outcome}: 운영에 아직 없는 확인 길의 칸은 live 가 아니다`);
    if (outcome === "cancelled") assert.equal(cell.notice, null, "손님이 그만둔 것은 알리지 않는다(대화 · 목록에서 한 줄로 끝)");
    else {
      assert.ok(cell.notice && cell.notice.title && cell.notice.line.includes("{name}"), `${how} × ${outcome}: 알림 제목 · 한 줄(이름 자리)`);
      assert.ok(!/[!]|확정|보장|무조건/.test(`${cell.notice.title}${cell.notice.line}`), `${how} × ${outcome}: 과장 · 단정 없음`);
      if (outcome === "blocked") assert.ok(cell.notice.line.includes("{why}"), `${how} × blocked: 막힌 까닭은 blockReasons 한 곳에서({why})`);
    }
  }
  for (const spec of WAIT_TABLE.checks) if (!spec.live) assert.ok(spec.liveNote && spec.liveNote.length > 10, `${spec.id}: 운영에 아직 없는 길은 까닭(liveNote)`);
  // 종류마다 길 — 길은 한 종류에만, 모든 길이 어느 종류에 속한다
  const owners = new Map<string, string>();
  for (const kind of WAIT_TABLE.kinds) {
    assert.ok(kind.checks.length >= 1, `${kind.id}: 확인 길이 있다`);
    for (const how of kind.checks) { assert.ok(WAIT_CHECKS.includes(how), `${kind.id}: 길 ${how} 가 표에 있다`); assert.ok(!owners.has(how), `길 ${how} 는 한 종류에만`); owners.set(how, kind.id); }
  }
  assert.equal(owners.size, WAIT_CHECKS.length, "모든 길이 어느 종류에 속한다");
  // 길 바꾸기는 switches 의 줄뿐 — 같은 종류 안, 되풀이해 보는 길끼리, 까닭은 blockReasons 에 있는 것
  for (const item of WAIT_TABLE.switches) {
    assert.equal(owners.get(item.from), owners.get(item.to), `${item.from} → ${item.to}: 같은 종류 안에서만`);
    assert.ok(checkSpec(item.from).polls && checkSpec(item.to).polls, `${item.from} → ${item.to}: 되풀이해 보는 길끼리`);
    assert.ok(item.on in WAIT_TABLE.blockReasons, `${item.from} → ${item.to}: 바꾸는 까닭이 blockReasons 에 있다`);
  }
  assert.deepEqual(WAIT_TABLE.switches.map((item) => `${item.from}>${item.to}@${item.on}`), ["page>session@login"], "공개 화면이 로그인 화면이면 맡겨 둔 로그인으로 — 이 한 줄뿐");
  for (const reason of ["site_blocked", "login", "http", "unreadable", "network", "channel"]) {
    const spec = (WAIT_TABLE.blockReasons as Record<string, { line: string; card: string | null }>)[reason];
    assert.ok(spec && spec.line.length > 8 && !/[!]/.test(spec.line), `막힌 까닭 ${reason}: 손님 말 한 줄`);
  }
  assert.equal((WAIT_TABLE.blockReasons as Record<string, { card: string | null }>).login.card, "connect", "로그인이 필요하면 연결 카드");
  // 숫자는 표에 적지 않는다(설정 한 곳 — lib/wait/config.ts)
  assert.ok(!/"(every|interval|maxChecks|days|minutes)"\s*:\s*\d/.test(read("lib/rules/wait-wake.json")), "확인 간격 · 기한 · 상한 숫자는 표가 아니라 설정에");

  // 만들기 — 사례 초안을 그대로(같은 코드가 읽는다)
  const examples = WAIT_TABLE.examples.map((item) => item.draft as { kind?: string; check?: Record<string, unknown> });
  const example = (how: WaitCheckHow) => {
    const kind = owners.get(how) as WaitKind;
    const wantsMail = how === "mail";
    return examples.find((item) => item.kind === kind && Boolean(item.check?.mail) === wantsMail)!;
  };
  function world() {
    let t = START;
    const store = memoryWaitStore();
    const starts: string[] = [];
    const records: { id: string; text: string; cards: unknown[] }[] = [];
    const pushes: string[] = [];
    const results: Record<"page" | "session" | "mail", CheckResult> = { page: { state: "not_yet" }, session: { state: "not_yet" }, mail: { state: "not_yet" } };
    const count = { page: 0, session: 0, mail: 0 };
    const probe = (how: "page" | "session" | "mail") => async (wait: Wait) => { assert.equal(wait.check.how, how, `${how} 확인 함수에는 ${how} 길의 기다림만`); count[how] += 1; return results[how]; };
    const svc = {
      env: ENV, now: () => new Date(t), store, limits,
      countStart: async () => true,
      mailReady: async () => true,
      probes: { page: probe("page"), session: probe("session"), mail: probe("mail") },
      identityFor: async () => ({ userId: "u-1", consented: true }),
      startWork: async (wait: Wait) => { starts.push(wait.id); return { ok: true as const, runId: `run-${starts.length}` }; },
      record: async (_wait: Wait, message: { id: string; text: string; cards: unknown[] }) => { records.push(message); return true; },
      push: async (notice: { title: string }) => { pushes.push(notice.title); },
    };
    const sweep = () => sweepWaits(svc);
    return {
      store, svc, sweep, starts, records, pushes, count,
      at: (ms: number) => { t = ms; }, later: (ms: number) => { t += ms; }, now: () => t,
      result: (how: "page" | "session" | "mail", result: CheckResult) => { results[how] = result; },
      make: async (how: WaitCheckHow, patch: Record<string, unknown> = {}) => {
        const made = await createWait(svc, { ownerHash: "owner-1", planId: null, route: "sealed" }, { ...example(how), ...patch });
        assert.ok(made.ok, `${how} 만들기: ${made.ok ? "" : made.why}`);
        return made.wait;
      },
    };
  }
  const reread = async (w: ReturnType<typeof world>, wait: Wait) => (await w.store.get(wait.id))!;
  const minutes = (n: number) => n * 60_000;
  const whyOf = (wait: Wait) => (wait.blockedReason ? (WAIT_TABLE.blockReasons as Record<string, { line: string }>)[wait.blockedReason].line : "");
  const vars = (wait: Wait) => ({ name: wait.name, got: wait.got.length, of: "of" in wait.check ? wait.check.of : 0, checks: wait.checks, why: whyOf(wait) });
  const every = (wait: Wait) => ("everyMin" in wait.check ? wait.check.everyMin : limits.everyMin);

  /** 칸을 실제 길로 일으킨다 — 끝난 기다림과 그 사이 남은 대화 줄을 돌려준다 */
  async function drive(how: WaitCheckHow, outcome: WaitOutcome) {
    const w = world();
    let wait = await w.make(how === "session" ? "page" : how);
    // 로그인 화면 길 — 공개 화면을 읽었더니 로그인 화면이면 그 확인부터 맡겨 둔 로그인으로(표의 switches)
    if (how === "session") {
      w.result("page", { state: "blocked", reason: "login" }); w.result("session", { state: "not_yet" });
      await w.sweep();
      wait = await reread(w, wait);
      assert.equal(wait.check.how, "session", "로그인 화면이면 맡겨 둔 로그인 길로 바뀐다");
      assert.equal(wait.status, "watching", "바뀐 길에서 읽었으면 막힘이 아니다");
      assert.equal(wait.checks, 1, "길을 바꾼 확인도 한 번으로 센다(같은 상한)");
      assert.deepEqual([w.count.page, w.count.session], [1, 1]);
      w.later(minutes(every(wait)));
    }
    assert.equal(wait.check.how, how);
    const polled = how === "page" || how === "session" || how === "mail" ? how : null;
    if (outcome === "cancelled") {
      const out = await cancelWait(w.svc, "owner-1", wait.name);
      assert.ok(out.ok);
    } else if (outcome === "expired") {
      w.at(Date.parse(wait.deadline) + 1);
      await w.sweep();
    } else if (outcome === "met") {
      if (how === "page" || how === "session") { w.result(how, { state: "met" }); await w.sweep(); }
      if (how === "clock") { w.at(Date.parse((wait.check as { at: string }).at)); await w.sweep(); }
      if (how === "inbox") { const need = (wait.check as { need: number }).need; for (let i = 0; i < need; i++) await replyWait(w.svc, "owner-1", wait.name, `곳${i + 1}`); }
      if (how === "mail") { const need = (wait.check as { need: number }).need; w.result("mail", { state: "answers", answers: Array.from({ length: need }, (_x, i) => ({ from: `곳${i + 1}`, at: new Date(w.now()).toISOString() })) }); await w.sweep(); }
    } else if (outcome === "blocked") {
      w.result(polled!, { state: "blocked", reason: how === "mail" ? "channel" : how === "session" ? "login" : "site_blocked" }); await w.sweep();
    } else if (outcome === "recovered") {
      w.result(polled!, { state: "blocked", reason: how === "mail" ? "channel" : how === "session" ? "login" : "http" }); await w.sweep();
      w.later(minutes(every(wait) * limits.blockedSlowdown)); w.result(polled!, { state: "not_yet" }); await w.sweep();
    } else if (outcome === "capped") {
      w.result(polled!, { state: "not_yet" });
      for (let i = 0; i < limits.maxChecks + 5; i++) { await w.sweep(); w.later(minutes(every(wait))); }
      assert.equal(w.count.page + w.count.session + w.count.mail - (how === "session" ? 1 : 0), limits.maxChecks, "확인은 상한 횟수만큼만(길을 바꾼 확인은 두 함수를 거쳐도 한 번)");
    }
    return { w, wait: await reread(w, wait) };
  }

  // ② 해당하는 칸 — 실제 길로
  let applicable = 0, live = 0;
  for (const cell of WAIT_TABLE.cells.filter((item) => item.applies)) {
    applicable += 1; if (cell.live) live += 1;
    const { w, wait } = await drive(cell.check, cell.outcome);
    const label = `${cell.check} × ${cell.outcome}`;
    const spec = outcomeSpec(cell.outcome);
    assert.equal(wait.status, spec.to, `${label}: 상태는 표의 to(${spec.to})`);
    assert.equal(Boolean(wait.endedAt), spec.ends, `${label}: 끝남 표시`);
    assert.equal(wait.check.how, cell.check, `${label}: 길은 그대로`);
    const notices = await w.store.notices("owner-1", 20);
    const mine = notices.filter((item) => item.outcome === cell.outcome);
    if (!cell.notice) assert.equal(mine.length, 0, `${label}: 알림 없음`);
    else if (cell.check === "inbox" && cell.outcome === "met") {
      // 손님이 대화에서 알려 준 답으로 깨어난 것은 그 차례의 AI 가 바로 잇는다 — 알림을 따로 보내지 않는다(손님이 지금 보고 있다)
      assert.equal(mine.length, 0, "대화 중 깨어남은 알림 없이 그 차례에 잇는다");
    } else {
      assert.equal(mine.length, 1, `${label}: 알림 한 줄`);
      assert.equal(mine[0].title, cell.notice.title);
      assert.equal(mine[0].line, fillWaitLine(cell.notice.line, vars(wait)), `${label}: 알림 글은 표의 칸 + 막힌 까닭 표`);
      assert.equal(mine[0].mailState === "pending", cell.notice.mail, `${label}: 메일은 표의 mail 대로`);
      const record = w.records.find((item) => item.text.startsWith(mine[0].line));
      assert.ok(record, `${label}: 대화에도 같은 한 줄`);
      assert.equal(w.pushes.includes(cell.notice.title), cell.notice.mail, `${label}: 기기 알림은 메일과 같은 때만`);
      // 연결 카드 — 막힌 까닭의 card 가 connect 일 때만(로그인이 필요해요)
      const card = (WAIT_TABLE.blockReasons as Record<string, { card: string | null }>)[wait.blockedReason ?? ""]?.card ?? null;
      const connect = record!.cards.filter((item) => (item as { kind?: string }).kind === "connections");
      // 사례 사이트(example.com)는 연결 표에 없어 미리 연결할 수 없다 — 누를 수 없는 [연결하기]를 내지 않는다(2026-12-08 scripts/rule-connect-card-startable.test.ts).
      // 연결 표에 있는 사이트의 로그인 막힘은 아래 따로 든 칸에서 카드 한 장을 본다
      assert.equal(connect.length, 0, `${label}: 연결 표에 없는 사이트는 연결 카드 없음`);
    }
    // 이어 가기 — 조건 맞음 + continue 일 때만, 손님이 없으면 맡긴 일 길로 한 번
    const absentResume = spec.resumes && wait.resume.do === "continue" && cell.check !== "inbox";
    assert.equal(w.starts.length, absentResume ? 1 : 0, `${label}: 맡긴 일 시작 ${absentResume ? "한 번" : "없음"}`);
    if (absentResume) assert.ok(w.records.some((record) => record.cards.some((card) => (card as { kind?: string; runId?: string }).kind === "work" && (card as { runId?: string }).runId === "run-1")), "깨어나 시작한 일은 작업 카드로 대화에");
  }
  assert.equal(applicable, 24, "해당하는 칸 24(공개 화면 6 · 로그인 화면 6 · 시계 3 · 손님 말 3 · 메일 6)");

  // 공개 화면이 로그인 화면인데 맡겨 둔 로그인 길(작업 서버)이 없으면 — 지금처럼 막힘 + 연결 카드(공개 화면 길 그대로)
  {
    const w = world();
    const wait = await w.make("page");
    const noSession = { ...w.svc, probes: { page: w.svc.probes.page } };
    w.result("page", { state: "blocked", reason: "login" });
    await sweepWaits(noSession);
    const after = await reread(w, wait);
    assert.equal(after.check.how, "page", "작업 서버 길이 없으면 길을 바꾸지 않는다");
    assert.equal(after.status, "blocked");
    assert.equal(after.blockedReason, "login");
    assert.ok(!w.records.at(-1)!.cards.some((card) => (card as { kind?: string }).kind === "connections"), "연결 표에 없는 사이트(example.com)는 연결 카드 없음");
  }
  // 연결 표에 있는 사이트의 로그인 막힘 — 그 사이트 연결 카드 한 장(연결 표 이름 · 시작할 수 있는 id)
  {
    const w = world();
    const base = example("page") as { check?: Record<string, unknown> };
    const wait = await w.make("page", { check: { ...base.check, url: "https://www.naver.com/my/orders" } });
    const noSession = { ...w.svc, probes: { page: w.svc.probes.page } };
    w.result("page", { state: "blocked", reason: "login" });
    await sweepWaits(noSession);
    assert.equal((await reread(w, wait)).blockedReason, "login");
    const connect = w.records.at(-1)!.cards.filter((card) => (card as { kind?: string }).kind === "connections") as Array<{ apps: string[]; ids?: string[] }>;
    assert.equal(connect.length, 1, "로그인이 필요하면 그 사이트 연결 카드 한 장");
    assert.deepEqual(connect[0].apps, ["네이버"], "연결 표의 이름");
    assert.deepEqual(connect[0].ids, ["naver"], "누르면 시작할 수 있는 연결");
  }
  // 로그인 화면 길인데 작업 서버 길이 없어졌으면 — 막힘(로그인) · 공개 화면으로 돌아가 읽지 않는다
  {
    const w = world();
    let wait = await w.make("page");
    w.result("page", { state: "blocked", reason: "login" });
    await w.sweep();
    wait = await reread(w, wait);
    w.later(minutes(every(wait)));
    await sweepWaits({ ...w.svc, probes: { page: w.svc.probes.page } });
    const after = await reread(w, wait);
    assert.equal(after.check.how, "session");
    assert.equal(w.count.page, 1, "로그인 화면 길은 공개 화면으로 돌아가 읽지 않는다");
    assert.equal(after.blockedReason, "login");
  }

  // 손님 말 × 조건 맞음 — 손님이 대화에서 마지막 답을 알려 주면 그 차례에 이어 갈 목표를 돌려준다
  {
    const w = world();
    const several = examples.find((item) => item.kind === "reply" && !item.check?.mail && ((item.check?.need as number) ?? 1) > 1)!;
    const wait = await w.make("inbox", several);
    const need = (wait.check as { need: number }).need;
    assert.ok(need > 1);
    for (let i = 0; i < need - 1; i++) { const out = await replyWait(w.svc, "owner-1", wait.name, `곳${i + 1}`); assert.ok(out.ok && out.outcome === null, "아직 덜 옴"); }
    const same = await replyWait(w.svc, "owner-1", wait.name, "곳1");
    assert.ok(same.ok && same.outcome === null, "같은 곳의 답은 한 번만 센다");
    const last = await replyWait(w.svc, "owner-1", wait.name, `곳${need}`);
    assert.ok(last.ok && last.outcome === "met" && last.resume?.do === "continue", "마지막 답에 깨어나 이어 갈 목표");
  }
  // 메일 길 — 손님이 "답 왔어"라고 말해도 센다(넓힌 것이지 바꾼 것이 아니다) · 같은 곳은 메일과 말 합쳐 한 번
  {
    const w = world();
    const wait = await w.make("mail", { check: { need: 2, of: 2, from: ["가", "나"], mail: { connection: "connection-1", thread: "thread-1" } } });
    w.result("mail", { state: "answers", answers: [{ from: "가", at: new Date(w.now()).toISOString() }] });
    await w.sweep();
    assert.equal((await reread(w, wait)).got.length, 1);
    const said = await replyWait(w.svc, "owner-1", wait.name, "가");
    assert.ok(said.ok && said.outcome === null, "메일로 이미 센 곳을 손님이 말해도 한 번");
    const other = await replyWait(w.svc, "owner-1", wait.name, "나");
    assert.ok(other.ok && other.outcome === "met", "남은 곳은 손님 말로도 채워진다");
  }
  // 메일 길을 바랐어도 읽을 연결이 없으면 지금 길(손님 말) 그대로
  {
    const w = world();
    const made = await createWait({ ...w.svc, mailReady: async () => false }, { ownerHash: "owner-1", planId: null, route: null }, example("mail"));
    assert.ok(made.ok && made.wait.check.how === "inbox" && !("connection" in made.wait.check), "연결이 없으면 손님 말 길(연결 번호도 남기지 않는다)");
    assert.equal(made.wait.maxChecks, 0, "손님 말 길은 확인 횟수가 없다");
    const plain = await createWait({ ...w.svc, mailReady: undefined }, { ownerHash: "owner-2", planId: null, route: null }, example("mail"));
    assert.ok(plain.ok && plain.wait.check.how === "inbox", "메일 연결 확인이 없으면 손님 말 길");
  }
  // 메일 번호 모양 — 메일 서버가 준 불투명한 번호만(base64 모양은 받고, @ 가 섞인 주소 · 빈 값 · 긴 값 · 빠진 칸은 받지 않는다)
  {
    const w = world();
    const draft = (mail: unknown) => ({ ...example("mail"), check: { need: 1, of: 1, from: [], mail } });
    const good = await createWait(w.svc, { ownerHash: "owner-9", planId: null, route: null }, draft({ connection: "c-1", thread: "AAMkAGI2T+/x=" }));
    assert.ok(good.ok && good.wait.check.how === "mail", "base64 모양 스레드 번호는 받는다(비밀번호 모양으로 오인하지 않는다)");
    for (const bad of [{ connection: "c-1", thread: "kim@example.com" }, { connection: "c 1", thread: "t-1" }, { connection: "c-1", thread: "" }, { connection: "c-1", thread: "x".repeat(201) }, { connection: "c-1" }]) {
      const out = await createWait(w.svc, { ownerHash: "owner-8", planId: null, route: null }, draft(bad));
      assert.ok(!out.ok && out.code === "bad", `받지 않는 메일 번호: ${JSON.stringify(bad).slice(0, 60)}`);
    }
  }

  // ③ 해당 없는 칸 — 모든 사건 × 모든 상태에서 생기지 않는다(기계 바로) · 표에 없는 길 바꾸기는 거절
  const EVENTS: WaitEvent[] = [
    { type: "tick" }, { type: "check", result: { state: "met" } }, { type: "check", result: { state: "not_yet" } }, { type: "check", result: { state: "blocked", reason: "http" } },
    { type: "check", result: { state: "blocked", reason: "login" } }, { type: "check", result: { state: "later" } },
    { type: "check", result: { state: "answers", answers: [{ from: "x", at: new Date(START).toISOString() }] } },
    { type: "check", result: { state: "met" }, via: "session" }, { type: "check", result: { state: "met" }, via: "mail" }, { type: "check", result: { state: "met" }, via: "page" },
    { type: "signal", from: "x" }, { type: "cancel" },
  ];
  let unreachable = 0;
  for (const cell of WAIT_TABLE.cells.filter((item) => !item.applies)) {
    unreachable += 1;
    const w = world();
    const base = await w.make(cell.check);
    for (const status of ["watching", "blocked"] as const) for (const checks of [0, limits.maxChecks]) for (const at of [START, Date.parse(base.deadline) + 1]) {
      for (const event of EVENTS) {
        const step = stepWait({ ...base, status, checks }, event, new Date(at), limits);
        assert.notEqual(step.outcome, cell.outcome, `${cell.check} × ${cell.outcome} 는 생기지 않는다(${status} · ${event.type})`);
        assert.ok(kindSpec(base.kind).checks.includes(step.wait.check.how), "길은 그 종류의 길 밖으로 나가지 않는다");
      }
    }
  }
  assert.equal(unreachable, 6, "해당 없는 칸 6(시계 × 막힘 · 풀림 · 횟수, 손님 말 × 막힘 · 풀림 · 횟수)");
  {
    const w = world();
    const page = await w.make("page");
    for (const via of ["mail", "inbox", "clock"] as const) assert.equal(stepWait(page, { type: "check", result: { state: "met" }, via }, new Date(START), limits).refused, "not_for_this_check", `공개 화면 → ${via} 는 표에 없다`);
    assert.equal(stepWait(page, { type: "check", result: { state: "not_yet" }, via: "session", on: "http" }, new Date(START), limits).refused, "not_for_this_check", "로그인 화면이 아니었는데 길을 바꾸지 않는다");
    assert.equal(switchFor("page", "login"), "session");
    assert.equal(switchFor("page", "http"), null);
    assert.equal(switchFor("session", "login"), null, "되돌아가는 길은 없다");
    const session = stepWait(page, { type: "check", result: { state: "blocked", reason: "login" }, via: "session", on: "login" }, new Date(START), limits).wait;
    assert.equal(session.check.how, "session");
    assert.equal(stepWait(session, { type: "check", result: { state: "met" }, via: "page", on: "login" }, new Date(START), limits).refused, "not_for_this_check", "로그인 화면 길에서 공개 화면 길로 돌아가지 않는다");
    const inbox = await w.make("inbox");
    assert.equal(stepWait(inbox, { type: "check", result: { state: "answers", answers: [] }, via: "mail", on: "channel" }, new Date(START), limits).refused, "not_for_this_check", "손님 말 길이 메일 길로 바뀌지 않는다(만들 때만 정한다)");
    const mail = await w.make("mail");
    assert.equal(stepWait(mail, { type: "check", result: { state: "met" } }, new Date(START), limits).refused, "not_for_this_check", "메일 길은 답(answers)으로만 깨어난다");
    assert.equal(stepWait(page, { type: "check", result: { state: "answers", answers: [{ from: "x", at: new Date(START).toISOString() }] } }, new Date(START), limits).refused, "not_for_this_check", "화면 길은 답을 받지 않는다");
    assert.equal(stepWait(page, { type: "signal", from: "x" }, new Date(START), limits).refused, "not_for_this_check");
    const later = stepWait(page, { type: "check", result: { state: "later" } }, new Date(START), limits);
    assert.equal(later.outcome, null); assert.equal(later.wait.checks, 0, "작업 서버가 바빠 못 본 것은 확인으로 세지 않는다");
  }

  // ④ 끝난 기다림은 더 바뀌지 않는다
  for (const how of ["page", "session", "mail"] as const) for (const outcome of ["met", "expired", "cancelled", "capped"] as const) {
    const { wait } = await drive(how, outcome);
    for (const event of EVENTS) {
      const step = stepWait(wait, event, new Date(START + minutes(5)), limits);
      assert.equal(step.outcome, null, `끝난(${how} · ${outcome}) 기다림에 ${event.type}`);
      assert.deepEqual(step.wait, wait);
    }
  }

  // ⑤ 사례 — 모두 같은 코드가 읽는다
  for (const item of WAIT_TABLE.examples) {
    const parsed = parseWaitDraft(item.draft, new Date(START), limits);
    assert.ok(parsed.ok, `${item.case}: ${parsed.ok ? "" : parsed.why}`);
    assert.equal(parsed.draft.kind, (item.draft as { kind: string }).kind);
    assert.equal(parsed.draft.check.how, kindSpec(parsed.draft.kind).checks[(item.draft as { check?: { mail?: unknown } }).check?.mail ? 1 : 0], `${item.case}: 처음 길`);
  }
  const code = readdirSync(new URL("../lib/wait/", import.meta.url)).filter((name) => name.endsWith(".ts")).map((name) => read(`lib/wait/${name}`)).join("\n") + read("scripts/agent-runner/remote/watch.ts");
  for (const word of ["취소표", "항공", "재입고", "빈자리", "견적", "약속", "답장", "세무사", "기차", "병원", "운동화", "거래처"]) assert.ok(!code.includes(word), `lib/wait · 작업 서버 지켜보기에 사례 '${word}' 갈래가 없다`);

  console.log(`wait-wake-table: 칸 ${WAIT_TABLE.cells.length} = 해당 ${applicable}(운영 길 있음 ${live} · 가짜로만 ${applicable - live}) + 해당 없음 ${unreachable}, 해당 칸 ${applicable}/${applicable} 통과 · 사례 ${WAIT_TABLE.examples.length}`);
})().catch((error) => { console.error(error); process.exit(1); });
