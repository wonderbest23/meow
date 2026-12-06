import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/*
 * 규칙 시험 — 기다림이 하루 한도를 우회하는 길이 되지 않고, 깨어나도 되돌리기 어려운 걸음은 승인 카드 길을 탄다(실제 AI · 실제 사이트 없음).
 *   ① 숫자는 설정 한 곳(lib/wait/config.ts) — 이상한 환경값은 기본값, 범위 밖은 끝값
 *   ② 손님당 동시 기다림 상한 · 기다림 한 건의 확인 횟수 상한 · 확인 간격 바닥 · 막히면 천천히 · 기한 상한
 *   ③ 만들기 = 맡긴 일 하루 시작 한 번(같은 장부) — 장부가 거절하면 만들지 않고, 세고 나서 못 만들면 돌려준다
 *   ④ 확인은 AI 를 부르지 않는다(화면 읽기 + 코드 견줌) — 확인 코드는 AI 모듈을 모른다
 *   ⑤ 깨어나 시작하는 일의 자율 단계는 '되돌리기 어려운 것은 묻기' 이하 — 결제 · 제출 · 예약 확정을 자동으로 누르지 않는다. 승인에 답하는 길도 없다
 *   ⑥ 동의가 없으면 시작하지 않고, 시작을 거절당하면 그 까닭을 한 줄로(다시 시도하지 않음)
 *   ⑦ 한 번만 — 두 실행기가 같은 기다림을 집어도 하나만, 손님이 그만두면 실행기 결과는 버린다
 *   ⑧ 화면 읽기(공개 화면 · https · 내부 주소 막음 · 막힌 화면 알아채기)와 조건 견주기
 *   ⑨ 대화 도구 — 스위치 준비물이 있을 때만 · 만들기 한 줄 · 그만두기 · 답 알리기
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

(async () => {
  const { waitLimits, waitEnabled, WAIT_DEFAULTS, WAIT_ENV, TALK_WAIT_ENABLED_ENV } = await import("../lib/wait/config");
  const { parseWaitDraft } = await import("../lib/wait/spec");
  const { stepWait } = await import("../lib/wait/machine");
  const { memoryWaitStore } = await import("../lib/wait/store");
  const { createWait, cancelWait } = await import("../lib/wait/service");
  const { sweepWaits, wakeAutonomy } = await import("../lib/wait/sweep");
  const { htmlToText, judgePage, pageProbe } = await import("../lib/wait/probes");
  const { WAIT_TOOLS, WAIT_TOOL_NAMES, waitStateLine } = await import("../lib/wait/tool");
  const { WAIT_TABLE } = await import("../lib/rules/wait-wake");
  type Wait = import("../lib/wait/machine").Wait;
  type CheckResult = import("../lib/wait/machine").CheckResult;
  type TalkToolContext = import("../lib/talk/tools").TalkToolContext;

  const ENV = { [TALK_WAIT_ENABLED_ENV]: "1" };
  const limits = waitLimits(ENV);
  const START = Date.parse("2026-12-10T00:00:00Z");
  const minutes = (n: number) => n * 60_000;
  const draft = (kind: string) => WAIT_TABLE.examples.find((item) => (item.draft as { kind?: string }).kind === kind)!.draft;

  // ① 숫자 한 곳
  assert.equal(TALK_WAIT_ENABLED_ENV, "TALK_WAIT_ENABLED");
  assert.deepEqual(waitLimits({}), { ...WAIT_DEFAULTS }, "환경값이 없으면 기본값");
  for (const bad of ["", " ", "많이", "-1", "1.5", "1e3", "0x10"]) assert.equal(waitLimits({ [WAIT_ENV.maxChecks]: bad }).maxChecks, WAIT_DEFAULTS.maxChecks, `이상한 값 "${bad}" 는 기본값`);
  assert.equal(waitLimits({ [WAIT_ENV.everyMin]: "1" }).everyMin, 5, "확인 간격 바닥은 5분(5분 실행보다 촘촘할 수 없다)");
  assert.equal(waitLimits({ [WAIT_ENV.maxChecks]: "99999" }).maxChecks, 1000, "확인 횟수 상한의 끝값");
  assert.equal(waitLimits({ [WAIT_ENV.maxActive]: "0" }).maxActive, 0, "동시 수 0 = 만들기 막기");
  assert.equal(waitEnabled({ [TALK_WAIT_ENABLED_ENV]: "1" }), true);
  for (const off of [undefined, "", "0", "true", "yes", "on"]) assert.equal(waitEnabled({ [TALK_WAIT_ENABLED_ENV]: off }), false, `"${off}" 는 꺼짐`);
  // 다른 파일은 숫자를 적지 않고 설정을 읽는다
  for (const name of readdirSync(new URL("../lib/wait/", import.meta.url)).filter((file) => file.endsWith(".ts") && file !== "config.ts")) {
    assert.ok(!/\b(144|1440)\b/.test(read(`lib/wait/${name}`)), `lib/wait/${name}: 상한 숫자를 직접 적지 않는다`);
  }

  function world(opts: { countStart?: () => Promise<boolean>; consented?: boolean; startWork?: (wait: Wait) => Promise<{ ok: true; runId: string } | { ok: false; why: string }> } = {}) {
    let t = START;
    const store = memoryWaitStore();
    const counted: string[] = [], refunded: string[] = [], records: { id: string; text: string; cards: unknown[] }[] = [], starts: string[] = [];
    let probeResult: CheckResult = { state: "not_yet" };
    let probes = 0;
    const deps = {
      env: ENV, now: () => new Date(t), store, limits,
      countStart: opts.countStart ?? (async () => { counted.push("x"); return true; }),
      refundStart: async () => { refunded.push("x"); },
      probes: { page: async () => { probes += 1; return probeResult; } },
      identityFor: async () => ({ userId: "u-1", consented: opts.consented ?? true }),
      startWork: opts.startWork ?? (async (wait: Wait) => { starts.push(wait.id); return { ok: true as const, runId: "run-1" }; }),
      record: async (_wait: Wait, message: { id: string; text: string; cards: unknown[] }) => { records.push(message); return true; },
    };
    return { deps, store, counted, refunded, records, starts, at: (ms: number) => { t = ms; }, later: (ms: number) => { t += ms; }, probe: (r: CheckResult) => { probeResult = r; }, probes: () => probes };
  }
  const owner = (ownerHash = "owner-1") => ({ ownerHash, planId: null, route: "sealed" });

  // ② 동시 수 상한
  {
    const w = world();
    for (let i = 0; i < limits.maxActive; i++) assert.ok((await createWait(w.deps, owner(), { ...draft("condition"), name: `지켜보기 ${i + 1}` })).ok);
    const over = await createWait(w.deps, owner(), { ...draft("condition"), name: "하나 더" });
    assert.ok(!over.ok && over.code === "too_many", "동시 수 상한을 넘으면 만들지 않는다");
    assert.equal(w.counted.length, limits.maxActive, "넘친 것은 하루 장부에 세지 않는다");
    assert.ok((await createWait(w.deps, owner("owner-2"), draft("condition"))).ok, "다른 손님은 따로 센다");
    assert.ok((await cancelWait(w.deps, "owner-1", "지켜보기 1")).ok);
    assert.ok((await createWait(w.deps, owner(), { ...draft("condition"), name: "하나 더" })).ok, "그만둔 것은 동시 수에서 빠진다");
    const same = await createWait(w.deps, owner(), { ...draft("condition"), name: "하나 더" });
    assert.ok(!same.ok && same.code === "same_name", "같은 이름이 열려 있으면 만들지 않는다");
    const zero = world();
    const closed = await createWait({ ...zero.deps, limits: { ...limits, maxActive: 0 } }, owner(), draft("condition"));
    assert.ok(!closed.ok && closed.code === "too_many" && zero.counted.length === 0, "동시 수 0 이면 아무것도 만들지 않는다");
  }

  // ② 확인 간격 바닥 · 막히면 천천히 · 기한을 넘기지 않음 · 기한 상한
  {
    const parsed = parseWaitDraft({ ...draft("condition"), check: { ...(draft("condition").check as object), everyMin: 1 } }, new Date(START), limits);
    assert.ok(parsed.ok && parsed.draft.check.how === "page" && parsed.draft.check.everyMin === limits.everyMin, "AI 가 1분을 적어도 바닥 간격");
    const far = parseWaitDraft({ ...draft("condition"), until: "2027-06-01" }, new Date(START), limits);
    assert.ok(far.ok && Date.parse(far.draft.deadline) <= START + limits.maxDays * 86_400_000, "기한은 상한 일수 안으로");
    assert.ok(parsed.ok && parsed.draft.maxChecks === limits.maxChecks, "확인 횟수 상한");
    const w = world();
    const made = await createWait(w.deps, owner(), draft("condition"));
    assert.ok(made.ok);
    const blocked = stepWait(made.wait, { type: "check", result: { state: "blocked", reason: "http" } }, new Date(START), limits);
    assert.equal(Date.parse(blocked.wait.nextCheckAt!), START + minutes(limits.everyMin * limits.blockedSlowdown), "막히면 간격 × 늦춤 배수");
    const fine = stepWait(made.wait, { type: "check", result: { state: "not_yet" } }, new Date(START), limits);
    assert.equal(Date.parse(fine.wait.nextCheckAt!), START + minutes(limits.everyMin), "보통은 간격대로");
    const nearEnd = stepWait(made.wait, { type: "check", result: { state: "not_yet" } }, new Date(Date.parse(made.wait.deadline) - minutes(1)), limits);
    assert.equal(nearEnd.wait.nextCheckAt, made.wait.deadline, "다음 확인은 기한을 넘지 않는다(기한에 한 번 더 들러 끝낸다)");
    // 확인 횟수 상한 — 상한만큼 보고 끝, 그 뒤 실행은 화면을 읽지 않는다
    for (let i = 0; i < limits.maxChecks + 3; i++) { await sweepWaits(w.deps); w.later(minutes(limits.everyMin)); }
    assert.equal(w.probes(), limits.maxChecks);
    assert.equal((await w.store.get(made.wait.id))!.status, "capped");
  }

  // ③ 하루 장부
  {
    const refuse = world({ countStart: async () => false });
    const denied = await createWait(refuse.deps, owner(), draft("condition"));
    assert.ok(!denied.ok && denied.code === "daily_limit", "맡긴 일 하루 시작이 다 찼으면 기다림도 만들지 않는다");
    assert.equal((await refuse.store.open("owner-1")).length, 0);
    // 세고 나서 저장이 거절되면(동시에 두 개를 만든 경주) 센 것을 돌려준다
    const w = world();
    const racing = { ...w.deps, store: { ...w.store, create: async () => ({ ok: false as const, why: "too_many" as const }) } };
    const lost = await createWait(racing, owner(), draft("condition"));
    assert.ok(!lost.ok && w.counted.length === 1 && w.refunded.length === 1, "센 시작을 돌려준다");
    // 만들기마다 한 번 — 확인 · 깨어남은 장부를 건드리지 않는다(깨어나 시작하는 일은 맡긴 일 길이 따로 센다)
    const once = world();
    const made = await createWait(once.deps, owner(), draft("condition"));
    assert.ok(made.ok && once.counted.length === 1);
    for (let i = 0; i < 5; i++) { await sweepWaits(once.deps); once.later(minutes(limits.everyMin)); }
    once.probe({ state: "met" }); await sweepWaits(once.deps);
    assert.equal(once.counted.length, 1, "확인 · 깨어남은 만들기 장부를 다시 세지 않는다");
    assert.equal(once.starts.length, 1, "깨어나 잇는 일은 맡긴 일 시작 길(그 길이 하루 상한을 센다)로 한 번");
    assert.match(read("lib/wait/server.ts"), /countStart:[\s\S]{0,200}countAgentDailyStart\(/, "운영 연결은 맡긴 일과 같은 장부 · 같은 상한 함수");
    assert.match(read("lib/agent/remote/service.ts"), /export async function countAgentDailyStart[\s\S]{0,300}deps\.countDailyStart\(identity!?\.userId, startLimit\(identity!?, deps\)\)/, "같은 상한(startLimit)");
  }

  // ④ 확인은 AI 를 부르지 않는다
  for (const file of ["probes.ts", "session-probe.ts", "mail-probe.ts", "screen.ts", "sweep.ts", "machine.ts", "spec.ts", "service.ts", "store.ts"]) {
    const source = read(`lib/wait/${file}`);
    assert.ok(!/from "\.\.\/(llm|talk\/engine|talk\/server)/.test(source) && !/talkModelCall|runTalkTurn|anthropic/i.test(source), `lib/wait/${file}: AI 를 모른다`);
  }

  // ⑤ 깨어나 시작하는 일의 자율 단계 · 승인에 답하는 길 없음
  assert.equal(wakeAutonomy("max_auto"), "ask_irreversible", "최대한 알아서여도 깨어난 일은 되돌리기 어려운 것을 묻는다");
  assert.equal(wakeAutonomy("ask_irreversible"), "ask_irreversible");
  assert.equal(wakeAutonomy("ask_all"), "ask_all");
  for (const bad of [undefined, null, "", "auto", 3]) assert.equal(wakeAutonomy(bad), "ask_all", `이상한 값 ${String(bad)} 는 다 묻기`);
  assert.match(read("lib/wait/server.ts"), /readAutonomy: async \(\) => wakeAutonomy\(/, "운영 연결은 wakeAutonomy 로 시작한다");
  assert.match(read("lib/wait/server.ts"), /agentRemoteStatus\([^)]*"schedule"\)/, "손님이 보지 않는 동안 시작하는 일은 예약 실행과 같은 문(scope schedule)");
  for (const name of readdirSync(new URL("../lib/wait/", import.meta.url)).filter((file) => file.endsWith(".ts"))) {
    const source = read(`lib/wait/${name}`);
    assert.ok(!/answerAgentRun|\.answer\(|approve/.test(source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")), `lib/wait/${name}: 승인 요청에 답하지 않는다(누르는 것은 손님)`);
  }

  // ⑥ 동의 없음 · 시작 거절
  {
    const w = world({ consented: false });
    const made = await createWait(w.deps, owner(), draft("condition"));
    assert.ok(made.ok);
    w.probe({ state: "met" }); await sweepWaits(w.deps);
    assert.equal(w.starts.length, 0, "AI 사용 동의가 없으면 맡긴 일을 시작하지 않는다");
    assert.ok(w.records.some((record) => /시작하지 못했어요/.test(record.text)), "시작하지 못한 까닭 한 줄");
    const refused = world({ startWork: async () => ({ ok: false, why: "오늘은 더 시작할 수 없어요. 내일 다시 눌러 주세요." }) });
    const second = await createWait(refused.deps, owner(), draft("condition"));
    assert.ok(second.ok);
    refused.probe({ state: "met" }); await sweepWaits(refused.deps);
    assert.ok(refused.records.some((record) => record.text.includes("오늘은 더 시작할 수 없어요")), "거절 까닭을 그대로");
    refused.later(minutes(limits.everyMin)); await sweepWaits(refused.deps);
    assert.equal((await refused.store.get(second.wait.id))!.status, "woke", "깨어난 기다림은 다시 시도하지 않는다");
  }

  // ⑦ 한 번만
  {
    const w = world();
    const made = await createWait(w.deps, owner(), draft("condition"));
    assert.ok(made.ok);
    w.probe({ state: "met" });
    await Promise.all([sweepWaits(w.deps), sweepWaits(w.deps)]);
    assert.equal(w.probes(), 1, "두 실행기가 동시에 돌아도 한 번만 읽는다");
    assert.equal(w.starts.length, 1, "깨어나 잇는 일도 한 번");
    // 실행기가 집은 사이 손님이 그만두면 실행기 결과는 버린다
    const race = world();
    const second = await createWait(race.deps, owner(), draft("condition"));
    assert.ok(second.ok);
    race.probe({ state: "met" });
    const slowProbe = { ...race.deps, probes: { page: async () => { await cancelWait(race.deps, "owner-1", second.wait.name); return { state: "met" as const }; } } };
    await sweepWaits(slowProbe);
    const after = (await race.store.get(second.wait.id))!;
    assert.equal(after.status, "cancelled", "그만둔 것이 이긴다");
    assert.equal(race.starts.length, 0, "그만둔 기다림으로 일을 시작하지 않는다");
    assert.equal((await race.store.notices("owner-1", 10)).length, 0, "알림도 없다");
    // 한 번 실행이 들여다보는 수 상한
    const many = world();
    for (let i = 0; i < limits.perSweep + 5; i++) assert.ok((await createWait({ ...many.deps, limits: { ...limits, maxActive: 100 } }, owner(`o-${i}`), draft("condition"))).ok);
    await sweepWaits(many.deps);
    assert.equal(many.probes(), limits.perSweep, "한 번에 perSweep 건까지");
  }

  // ⑧ 화면 읽기 · 조건 견주기
  {
    assert.equal(htmlToText("<html><head><title>t</title><style>.a{}</style><script>var x='품절'</script></head><body><p>남은 자리&nbsp;<b>예약가능</b></p></body></html>").replace(/\s+/g, " ").trim(), "t 남은 자리 예약가능");
    assert.equal(judgePage("좌석 예약가능", { type: "appears", text: "예약가능" }), "met");
    assert.equal(judgePage("좌석 매진", { type: "appears", text: "예약가능" }), "not_yet");
    assert.equal(judgePage("지금 구매하기", { type: "disappears", text: "품절" }), "met");
    assert.equal(judgePage("품절 · 재입고 알림", { type: "disappears", text: "품절" }), "not_yet");
    assert.equal(judgePage("추천 12,000원 · 최저가 48,500원 · 왕복 99,000원", { type: "below", value: 50000, near: "최저가" }), "met");
    assert.equal(judgePage("최저가 51,000원", { type: "below", value: 50000, near: "최저가" }), "not_yet");
    assert.equal(judgePage("최저가 51,000원", { type: "above", value: 50000, near: "최저가" }), "met");
    assert.equal(judgePage("가격 정보 없음", { type: "below", value: 50000, near: "최저가" }), "unreadable", "견줄 숫자를 못 찾으면 막힘(맞았다고 하지 않는다)");
    const page = (body: string, init: ResponseInit & { url?: string } = {}) => async () => Object.defineProperty(new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, ...init }), "url", { value: init.url ?? "https://example.com/train/seats" });
    const wait = (await createWait(world().deps, owner(), draft("condition")) as { wait: Wait }).wait;
    const probe = (fetcher: () => Promise<Response>) => pageProbe({ fetch: fetcher as unknown as typeof fetch })(wait);
    assert.deepEqual(await probe(page("<p>예약가능</p>")), { state: "met" });
    assert.deepEqual(await probe(page("<p>매진</p>")), { state: "not_yet" });
    assert.deepEqual(await probe(page("Access Denied", { status: 403 })), { state: "blocked", reason: "site_blocked" });
    assert.deepEqual(await probe(page("<p>잠시만요</p><p>로봇이 아닙니다</p>")), { state: "blocked", reason: "site_blocked" });
    assert.deepEqual(await probe(page("", { status: 302, headers: { location: "http://127.0.0.1/admin" } })), { state: "blocked", reason: "http" }, "내부 주소로 보내면 따라가지 않는다");
    assert.deepEqual(await probe(page("<form>아이디 비밀번호</form>", { url: "https://example.com/member/login?next=/train" })), { state: "blocked", reason: "login" });
    assert.deepEqual(await probe(page("%PDF-1.4", { headers: { "content-type": "application/pdf" } })), { state: "blocked", reason: "unreadable" });
    assert.deepEqual(await probe(async () => { throw new Error("down"); }), { state: "blocked", reason: "network" });
    assert.deepEqual(await probe(page("oops", { status: 500 })), { state: "blocked", reason: "http" });
    // 만들 때부터 공개 https 화면만
    for (const url of ["http://example.com/a", "https://127.0.0.1/a", "https://localhost/a", "https://10.0.0.2/a", "https://oneulstart.com/plan", "javascript:alert(1)"]) {
      const bad = parseWaitDraft({ ...draft("condition"), check: { ...(draft("condition").check as object), url } }, new Date(START), limits);
      assert.ok(!bad.ok, `열 수 없는 주소 ${url}`);
    }
    // 비밀처럼 생긴 글은 받지 않는다(이름 · 목표 · 찾을 글)
    for (const patch of [{ name: "카드번호 1234567812345678" }, { resume: { do: "continue", goal: "비밀번호 hunter2!x9 로 로그인해서 예약" } }]) assert.ok(!parseWaitDraft({ ...draft("condition"), ...patch }, new Date(START), limits).ok, JSON.stringify(patch));
    // 시각은 앞으로 · 상한 일수 안
    assert.ok(!parseWaitDraft({ ...draft("time"), check: { at: "2026-12-09T10:00" } }, new Date(START), limits).ok, "지난 시각");
    assert.ok(!parseWaitDraft({ ...draft("time"), check: { at: "2027-03-01T10:00" } }, new Date(START), limits).ok, "너무 먼 시각");
    assert.ok(!parseWaitDraft({ ...draft("reply"), check: { need: 4, of: 3 } }, new Date(START), limits).ok, "몇 곳 가운데 몇 곳 — 넘칠 수 없다");
    assert.ok(!parseWaitDraft({ ...draft("time"), resume: { do: "maybe" } }, new Date(START), limits).ok, "이어 가기는 표의 두 가지뿐");
  }

  // ⑨ 대화 도구
  {
    assert.deepEqual([...WAIT_TOOL_NAMES].sort(), ["stop_wait", "wait_for", "wait_reply"]);
    const base = { ownerHash: "owner-1", planId: null, said: [], store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date(START), emit: () => undefined } as unknown as TalkToolContext;
    for (const tool of WAIT_TOOLS) assert.equal(tool.available?.(base), false, `${tool.name}: 준비물이 없으면(스위치 꺼짐) AI 에게 주지 않는다`);
    const w = world();
    const say: string[] = [];
    const context = { ...base, turn: { say, question: "", cards: 0 }, wait: {
      create: (raw: unknown) => createWait(w.deps, owner(), raw),
      cancel: (name: string) => cancelWait(w.deps, "owner-1", name),
      reply: async () => ({ ok: false as const, why: "not_found" as const }),
    } } as unknown as TalkToolContext;
    const byName = (name: string) => WAIT_TOOLS.find((tool) => tool.name === name)!;
    for (const tool of WAIT_TOOLS) assert.equal(tool.available?.(context), true);
    const made = await byName("wait_for").run!(context, draft("condition") as Record<string, unknown>, "call-1") as { status?: string };
    assert.equal(made.status, "watching");
    assert.equal(say.length, 1, "만들면 한 줄(얼마마다 · 언제까지)");
    assert.match(say[0], /분마다/);
    const refused = await byName("wait_for").run!(context, { ...draft("condition"), check: { url: "http://x" } } as Record<string, unknown>, "call-2") as { status?: string; error?: string };
    assert.equal(refused.status, "refused");
    const stopped = await byName("stop_wait").run!(context, { name: "기차 취소표" }, "call-3") as { status?: string };
    assert.equal(stopped.status, "cancelled");
    assert.match(waitStateLine([], new Date(START)), /없어요/);
    const several = WAIT_TABLE.examples.map((item) => item.draft as { kind?: string; check?: { need?: number } }).find((item) => item.kind === "reply" && (item.check?.need ?? 1) > 1)!;
    const listed = waitStateLine([(await createWait(w.deps, owner(), several) as { wait: Wait }).wait], new Date(START));
    assert.ok(listed.includes("인테리어 견적 3곳") && listed.includes("0/3"), "상태 줄에 이름 · 받은 답 수");
  }

  console.log("wait-wake-limits: 설정 · 동시 수 · 확인 횟수 · 간격 · 하루 장부 · AI 없음 · 자율 단계 · 동의 · 한 번만 · 화면 읽기 · 대화 도구 통과");
})().catch((error) => { console.error(error); process.exit(1); });
