import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { AgentAction, Brain } from "../lib/agent/run/types";
import type { TalkEvent } from "../lib/talk/protocol";

/*
 * 맡긴 일을 어디서 돌릴지 — 표 하나(lib/agent/where.ts WHERE_TABLE) + 순수 함수 하나(whereToRun). 실제 AI · 실제 사이트 · 작업 서버 0.
 *   1) 표 모양           줄마다 이름 · 답(device | server) · 까닭 한 줄. 조건 칸은 입력 이름과 그 입력의 값만
 *   2) 빈 칸 없음         입력 값 목록(WHERE_INPUTS)의 모든 조합에 답이 있고(위에서부터 첫 맞는 줄), 줄마다 그 줄이 답이 되는 조합이 하나 이상, 일 종류는 모두 표에 이름이 있다.
 *                        손으로 적은 칸 목록이 없다 — 줄 · 입력 값을 더하면 이 시험이 그만큼 저절로 늘어난다
 *   3) 사장님 방향(2026-12-06) 앱 안 + 기기 문 열림 + 지금 보고 있는 일 → device · 예약 · 오래 · 감시 → server · 앱 밖 · 문 닫힘 → server
 *   4) 대화가 표를 부른다   문이 열려 있으면 start_work · 막힌 뒤 이어 가기가 이 함수 하나로 고른다 — 서버 먼저(2026-12-08) · 막힌 사이트 · 서버에 저장된 로그인 · 기기 시작 실패면 서버로 · 예약 실행은 서버
 *   5) 끊기면            기기 통로가 끊기면 기다렸다가(보낸 걸음 20초 · 주소 열기 35초 · 보내기 전 1분) 안 붙으면 멈춤(failed · 막힘 아님) → 결과 차례는 한 줄, 서버로도 기기로도 다시 시작하지 않는다
 *   6) 안전 규칙 그대로    기기에서도 엔진은 where 로 갈래를 타지 않는다 · 비밀 칸에 넣지 않음 · 손님이 만지면 멈춤 · 결제 · 송금 · 서명(표의 hand)은 손님이 누름 · 기기에는 금고를 붙이지 않음
 *   7) 문이 닫혀 있으면 한 글자도 다르지 않다 — start_work · 결과 차례를 기기 문이 닫힌 채 돌린 출력(도구 결과 · 카드 · 말 · 시작한 일 · 부른 것)이
 *      이 PR 전 main 에서 찍은 것(scripts/where-to-run/door-closed.json)과 같다. 문 닫힘 동작을 일부러 바꾸는 PR 만
 *      `node --import tsx scripts/where-to-run.test.ts --write` 로 다시 찍고, 그 PR 설명에 무엇이 왜 바뀌었는지 적는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 주석을 뺀 소스 — 설명 글이 아니라 코드를 본다 */
const code = (path: string) => read(path).replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");
const GOLDEN = new URL("./where-to-run/door-closed.json", import.meta.url);
const NOW = new Date("2026-12-06T03:00:00Z");

/* ── start_work 를 한 번 돌리는 손 — 부른 것 · 시작한 일 · 카드 · 말을 모두 적는다 ── */
type CaseOpts = { remote?: boolean; identitySaved?: boolean; identityAvailable?: boolean; connected?: string[]; avoidSites?: string[]; startFails?: boolean | "device"; active?: boolean; planId?: string | null; workJob?: string };
async function startWorkOnce(deviceBrowser: boolean | undefined, input: Record<string, unknown>, opts: CaseOpts = {}) {
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const tool = TALK_TOOLS.find((item) => item.name === "start_work")!;
  const started: Array<Record<string, unknown>> = [], events: TalkEvent[] = [], calls: string[] = [], say: string[] = [];
  const ctx: Record<string, unknown> = {
    ownerHash: "o", planId: opts.planId ?? null, said: [String(input.goal ?? "")],
    store: { loadPlan: async () => null, save: async () => { throw new Error("저장하지 않는다"); } },
    remoteAvailable: opts.remote !== false, now: () => NOW, emit: (event: TalkEvent) => events.push(event),
    turn: { say, question: "", cards: 0 },
    ...(deviceBrowser === undefined ? {} : { deviceBrowser }),
    ...(opts.workJob ? { workJob: opts.workJob } : {}),
    ...(opts.avoidSites ? { avoidSites: [...opts.avoidSites] } : {}),
    identitySaved: async () => { calls.push("identitySaved"); return opts.identitySaved ?? false; },
    identityAvailable: async () => { calls.push("identityAvailable"); return opts.identityAvailable ?? false; },
    connections: async () => { calls.push("connections"); return (opts.connected ?? []).map((id) => ({ id, connected: true })); },
    ...(opts.remote === false ? {} : { work: {
      start: async (spec: Record<string, unknown>) => {
        started.push(spec);
        const fails = opts.startFails === true || (opts.startFails === "device" && spec.where === "device");
        return fails ? { ok: false as const, message: "지금은 시작하지 못했어요." } : { ok: true as const, runId: `run-${started.length}` };
      },
      pending: async () => null, answer: async () => false,
      active: async () => { calls.push("active"); return opts.active ? { runId: "run-busy", state: "running" as const } : null; },
    } }),
  };
  const result = await tool.run!(ctx as never, input, "call-1") as Record<string, unknown>;
  return { result, started, events, say, calls, avoidSites: (ctx.avoidSites as string[] | undefined) ?? null };
}

const BLOCKED_RUN = (more: Record<string, unknown> = {}) => ({
  id: "run-1", status: "failed" as const, result: null, ended: "그 사이트가 제가 대신 열지 못하게 해 두었어요", goal: "무선 청소기 최저가 찾아 줘", title: "최저가 찾기",
  blocked: { site: "shop.example", kind: "blocked" as const, signal: "HTTP 403" },
  steps: [{ n: 1, at: 1, by: "agent" as const, text: "검색창에 무선 청소기를 넣었어요" }, { n: 2, at: 2, by: "system" as const, text: "끝" }],
  ...more,
});

/* ── 7) 문 닫힘 행렬 — 손님에게 나가는 모든 것을 적는다(찍어 둔 것과 견준다) ── */
const SHOP = { goal: "무선 청소기 최저가 찾아 줘", plan: "가격을 찾아볼게요.", title: "최저가 찾기", emoji: "🔎", start_url: "https://shop.example/search?q=청소기" };
const DOOR_CLOSED_START: ReadonlyArray<[string, Record<string, unknown>, CaseOpts]> = [
  ["열린 사이트", SHOP, {}],
  ["열린 사이트 · 사업 있음", SHOP, { planId: "plan-1" }],
  ["목표만", { goal: "가게 근처 공영 주차장 알아봐 줘", plan: "찾아볼게요.", title: "주차장 찾기" }, {}],
  ["표로 아는 막힌 사이트", { goal: "통신판매업 신고해 줘", plan: "신고 화면을 열게요.", title: "통신판매업 신고", start_url: "https://www.gov.kr/" }, {}],
  ["본인확인 일 · 받은 정보 없음 · 맡을 수 있음", { goal: "사업자등록 신청해 줘", plan: "홈택스에서 할게요.", title: "사업자등록", hint_recipe: "biz-registration" }, { identitySaved: false, identityAvailable: true }],
  ["본인확인 일 · 받은 정보 있음", { goal: "사업자등록 신청해 줘", plan: "홈택스에서 할게요.", title: "사업자등록", hint_recipe: "biz-registration" }, { identitySaved: true }],
  ["연결해 둔 사이트", { goal: "쿠팡 윙 주문 확인해 줘", plan: "주문을 볼게요.", title: "주문 확인", start_url: "https://wing.coupang.com/" }, { connected: ["coupang-wing"] }],
  ["이 차례에 막힌 사이트", { ...SHOP, start_url: "https://m.shop.example/search?q=x" }, { avoidSites: ["shop.example"] }],
  ["막힌 뒤 다른 사이트", { ...SHOP, start_url: "https://other.example/search?q=x" }, { avoidSites: ["shop.example"] }],
  ["시작 실패", SHOP, { startFails: true }],
  ["http 주소", { ...SHOP, start_url: "http://shop.example/" }, {}],
  ["도는 일이 있음", SHOP, { active: true }],
  ["서버 브라우저를 못 쓰는 계정", { goal: "사업자등록 신청해 줘", plan: "홈택스에서 할게요.", title: "사업자등록", hint_recipe: "biz-registration" }, { remote: false }],
  ["예약 실행", SHOP, { workJob: "scheduled" }],
];
async function doorClosedMatrix(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const deviceBrowser of [undefined, false] as const) {
    for (const [name, input, opts] of DOOR_CLOSED_START) out[`start_work · ${name} · deviceBrowser=${String(deviceBrowser)}`] = await startWorkOnce(deviceBrowser, input, opts);
  }
  const { reportFollowUp } = await import("../lib/talk/continue");
  const { ANOTHER_WAY_MARK } = await import("../lib/talk/report");
  const runs: Array<[string, Record<string, unknown>]> = [
    ["서버에서 막힘", BLOCKED_RUN()],
    ["기기에서 막힘", BLOCKED_RUN({ where: "device" })],
    ["표로 아는 막힌 사이트에서 막힘", BLOCKED_RUN({ blocked: { site: "plus.gov.kr", kind: "blocked", signal: "차단 주소" } })],
    ["다른 길로 한 번 해 본 뒤 또 막힘", BLOCKED_RUN({ goal: `무선 청소기 최저가 찾아 줘 ${ANOTHER_WAY_MARK} shop.example은(는) 열리지 않아요)` })],
    ["끝남", { id: "run-2", status: "done", result: { summary: "129,000원이에요" }, ended: null, goal: "청소기 최저가", title: "최저가 찾기", steps: [] }],
    ["막힘 아닌 실패", { id: "run-3", status: "failed", result: null, ended: "작업 중 문제가 생겨 멈췄어요", goal: "청소기 최저가", title: "최저가 찾기", steps: [] }],
  ];
  for (const [name, run] of runs) {
    const calls: Array<Record<string, unknown>> = [];
    const followUp = await reportFollowUp(run as never, { deviceBrowser: false, planId: "plan-1", startDevice: async (spec) => { calls.push(spec); return { ok: true as const, runId: "run-dev" }; } });
    out[`결과 차례 · ${name}`] = { followUp, calls };
  }
  return JSON.parse(JSON.stringify(out)) as Record<string, unknown>;
}

async function main() {
  if (process.argv.includes("--write")) {
    mkdirSync(new URL("./where-to-run/", import.meta.url), { recursive: true });
    writeFileSync(GOLDEN, `${JSON.stringify(await doorClosedMatrix(), null, 2)}\n`);
    console.log(`문 닫힘 출력을 다시 찍었어요: ${GOLDEN.pathname}`);
    return;
  }

  await rule("1) 표 모양 — 줄마다 이름 · 답 · 까닭 한 줄, 조건은 입력 이름과 그 값만", async () => {
    const { WHERE_TABLE, WHERE_INPUTS } = await import("../lib/agent/where");
    const names = Object.keys(WHERE_INPUTS);
    assert.deepEqual(names.sort(), ["door", "inApp", "job", "phoneOnly", "serverBlocked", "serverLogin", "siteDevice"], "입력 일곱: 앱 안 · 기기 문 · 일 종류 · 서버 로그인 · 서버에서 막힘 · 그 사이트의 휴대폰 칸 · 휴대폰 기능이 꼭 필요한 일");
    const ids = new Set<string>();
    for (const row of WHERE_TABLE) {
      assert.ok(/^[a-z][a-z-]{1,30}$/.test(row.id), `줄 이름: ${row.id}`);
      assert.ok(!ids.has(row.id), `줄 이름이 겹친다: ${row.id}`); ids.add(row.id);
      assert.ok(row.where === "device" || row.where === "server", `${row.id}: 답은 device | server`);
      assert.ok(row.why.trim().length >= 8 && row.why.length <= 90 && !/\n/.test(row.why), `${row.id}: 까닭은 한 줄(8~90자) — ${row.why}`);
      assert.ok(/[가-힣]/.test(row.why), `${row.id}: 까닭은 한국어`);
      for (const [key, value] of Object.entries(row.when)) {
        assert.ok(names.includes(key), `${row.id}: 모르는 조건 칸 ${key}`);
        const allowed = WHERE_INPUTS[key as keyof typeof WHERE_INPUTS] as readonly unknown[];
        const values = Array.isArray(value) ? value : [value];
        assert.ok(values.length > 0 && values.every((item) => allowed.includes(item)), `${row.id}: ${key} 값은 입력 값 목록 안 — ${JSON.stringify(value)}`);
      }
    }
  });

  await rule("2) 빈 칸 없음 — 모든 조합에 답, 죽은 줄 없음, 일 종류는 모두 표에 이름(줄 · 값을 더하면 저절로 늘어남)", async () => {
    const { WHERE_TABLE, WHERE_INPUTS, WORK_JOBS, whereToRun, allWhereInputs } = await import("../lib/agent/where");
    const all = allWhereInputs();
    const expected = Object.values(WHERE_INPUTS).reduce((count, values) => count * values.length, 1);
    assert.equal(all.length, expected, `조합 수 = 입력 값 수의 곱(${expected})`);
    assert.equal(new Set(all.map((input) => JSON.stringify(input))).size, all.length, "같은 조합이 두 번 나오지 않는다");
    const hits = new Map<string, number>();
    for (const input of all) {
      const pick = whereToRun(input);
      assert.notEqual(pick.row, "unlisted", `표에 답이 없는 칸: ${JSON.stringify(input)}`);
      assert.ok(pick.why.length > 0);
      const row = WHERE_TABLE.find((item) => item.id === pick.row)!;
      assert.equal(pick.where, row.where); assert.equal(pick.why, row.why);
      hits.set(pick.row, (hits.get(pick.row) ?? 0) + 1);
    }
    for (const row of WHERE_TABLE) assert.ok((hits.get(row.id) ?? 0) > 0, `${row.id}: 이 줄이 답이 되는 조합이 없다(앞 줄에 가려진 죽은 줄)`);
    for (const job of WORK_JOBS) assert.ok(WHERE_TABLE.some((row) => row.when.job?.includes(job)), `일 종류 ${job} 이 표에 이름이 없다 — 새 종류는 어디서 돌지 줄로 정한다`);
    // 표에 없는 칸이 생기면(새 값 · 줄을 지움) 함수는 안전한 쪽(서버 = 예전 그대로)으로 — 시험은 위에서 떨어진다
    assert.equal(whereToRun({ ...all[0], job: "never" as never }).where, "server");
  });

  await rule("3) 사장님 방향 — 앱 안 + 문 열림 + 지금 보는 일은 대화 안 로그인 카드가 먼저라 서버(2026-12-08 · scripts/login-card-first.test.ts), 서버를 막은 사이트만 휴대폰 안, 예약 · 오래 · 감시 · 앱 밖 · 문 닫힘은 서버", async () => {
    const { whereToRun, allWhereInputs } = await import("../lib/agent/where");
    for (const input of allWhereInputs()) {
      const { where, row } = whereToRun(input);
      const label = `${JSON.stringify(input)} → ${where}(${row})`;
      if (!input.inApp || !input.door) assert.equal(where, "server", `앱 밖 · 문 닫힘은 언제나 서버(그래서 문이 닫혀 있으면 표를 부르지 않아도 같다): ${label}`);
      if (input.job !== "now") assert.equal(where, "server", `예약 · 오래 · 감시는 서버: ${label}`);
      if (!input.siteDevice) assert.equal(where, "server", `그 사이트의 휴대폰 칸이 닫혀 있으면 서버 쪽 규칙: ${label}`);
      const open = input.inApp && input.door && input.job === "now" && input.siteDevice;
      if (open && input.serverBlocked) assert.equal(where, "device", `서버가 막힌 사이트는 휴대폰 안(서버 로그인과 상관없이): ${label}`);
      if (open && input.phoneOnly) assert.equal(where, "device", `휴대폰 기능이 꼭 필요한 일은 휴대폰 안(서버 로그인과 상관없이 — 서버에는 그 기능이 없다): ${label}`);
      if (open && !input.serverBlocked && !input.phoneOnly && !input.serverLogin) assert.equal(where, "server", `기본은 서버(대화 안 로그인 카드 먼저 · QR 은 휴대폰이 이어받음): ${label}`);
      if (open && !input.serverBlocked && !input.phoneOnly && input.serverLogin) assert.equal(where, "server", `서버에 저장된 로그인이 있으면 손님 손 없이 서버: ${label}`);
    }
  });

  await rule("4a) start_work — 문이 열려 있으면 표 하나로 고른다: 기본 서버(로그인 카드 먼저 · phoneNext) · 서버 로그인 · 막힌 사이트는 휴대폰 · 예약은 서버", async () => {
    const { whereToRun } = await import("../lib/agent/where");
    const first = whereToRun({ inApp: true, door: true, job: "now", serverLogin: false, serverBlocked: false, siteDevice: true, phoneOnly: false });
    // 열린 사이트 — 서버 브라우저(로그인이 나오면 대화 안 금고 카드 · QR 이면 휴대폰이 이어받게 phoneNext)
    const open = await startWorkOnce(true, SHOP);
    assert.equal(open.started.length, 1); assert.equal(open.started[0].where, undefined, "열린 사이트는 서버 브라우저(대화 안 로그인 카드 먼저)");
    assert.equal(open.started[0].phoneNext, true, "카드로 안 되는 로그인(QR)은 휴대폰 안으로 이어 가게");
    assert.equal(open.started[0].startUrl, SHOP.start_url); assert.equal(open.started[0].goal, SHOP.goal);
    assert.equal(open.result.status, "started"); assert.equal(open.result.where, "server"); assert.equal(open.result.why, first.why, "까닭 한 줄(기록용)이 도구 결과에 남는다");
    assert.match(String(open.result.note), /server browser/); assert.match(String(open.result.note), /NOT finished/);
    assert.deepEqual(open.say, [SHOP.plan], "손님에게는 계획 한 줄 그대로");
    assert.ok(open.events.some((event) => event.type === "card" && event.card.kind === "work" && (event.card as { runId?: string }).runId === "run-1"));
    // 목표만 — 휴대폰 안
    const goalOnly = await startWorkOnce(true, { goal: "가게 근처 공영 주차장 알아봐 줘", plan: "찾아볼게요.", title: "주차장 찾기" });
    assert.equal(goalOnly.started[0].where, undefined); assert.equal(goalOnly.started[0].startUrl, undefined, "시작 주소를 지어내지 않는다");
    // 서버에 연결해 둔 로그인 — 손님 손 없이 서버
    const linked = await startWorkOnce(true, { goal: "쿠팡 윙 주문 확인해 줘", plan: "주문을 볼게요.", title: "주문 확인", start_url: "https://wing.coupang.com/" }, { connected: ["coupang-wing"] });
    assert.equal(linked.started.length, 1); assert.equal(linked.started[0].where, undefined, "연결해 둔 사이트는 서버 브라우저");
    assert.equal(linked.result.where, "server"); assert.ok(linked.calls.includes("connections"), "연결 상태는 서버가 읽은 값");
    const notLinked = await startWorkOnce(true, { goal: "쿠팡 윙 주문 확인해 줘", plan: "주문을 볼게요.", title: "주문 확인", start_url: "https://wing.coupang.com/" }, { connected: ["naver"] });
    assert.equal(notLinked.started[0].where, undefined, "다른 서비스만 연결돼 있어도 서버(그 사이트 로그인은 대화 안 금고 카드로)");
    // 본인확인 정보를 맡겨 둔 일 — 서버가 채우고 손님은 앱 승인만(기기에는 금고가 없다)
    const identity = await startWorkOnce(true, { goal: "사업자등록 신청해 줘", plan: "홈택스에서 할게요.", title: "사업자등록", hint_recipe: "biz-registration" }, { identitySaved: true });
    assert.equal(identity.started.length, 1); assert.equal(identity.started[0].where, undefined); assert.equal(identity.started[0].recipeId, "biz-registration");
    // 열린 사이트는 처음부터 서버라 기기 시작 실패가 끼어들지 않는다
    const fallback = await startWorkOnce(true, SHOP, { startFails: "device" });
    assert.deepEqual(fallback.started.map((spec) => spec.where ?? "server"), ["server"], "기기로 시작하지 않는다");
    assert.equal(fallback.result.status, "started"); assert.equal(fallback.result.where, "server");
    // 표로 아는 막힌 사이트 — 휴대폰 안(못 열면 다른 길 먼저 · 서버로는 시작하지 않음)
    const gov = await startWorkOnce(true, { goal: "통신판매업 신고해 줘", plan: "신고 화면을 열게요.", title: "통신판매업 신고", start_url: "https://www.gov.kr/" });
    assert.equal(gov.started[0].where, "device"); assert.match(gov.say.join(" "), /휴대폰 안 브라우저로 정부24를 열어/);
    const govFail = await startWorkOnce(true, { goal: "통신판매업 신고해 줘", plan: "신고 화면을 열게요.", title: "통신판매업 신고", start_url: "https://www.gov.kr/" }, { startFails: "device" });
    assert.equal(govFail.started.length, 1, "막힌 사이트는 기기 실패 뒤에도 서버로 열지 않는다"); assert.equal(govFail.result.status, "site_blocks_server_browser");
    // 그 사이트 줄의 휴대폰 칸이 닫힌 곳 — 휴대폰 안으로 시작하지 않는다
    const { SITE_ROUTES } = await import("../lib/agent/site-routes");
    const noDevice = SITE_ROUTES.filter((route) => !route.routes.device_browser.ok);
    assert.ok(noDevice.length > 0, "사이트 표에 휴대폰 칸이 닫힌 줄이 있다(시험할 거리)");
    for (const route of noDevice) {
      const out = await startWorkOnce(true, { ...SHOP, start_url: `https://${route.hosts[0]}/` });
      assert.ok(!out.started.some((spec) => spec.where === "device"), `${route.name}: 휴대폰 안으로 시작하지 않는다`);
    }
    // 예약 실행 · 오래 걸리는 일 · 감시 — 문이 열려 있어도 서버
    for (const workJob of ["scheduled", "long", "watch"]) {
      const out = await startWorkOnce(true, SHOP, { workJob });
      assert.equal(out.started.length, 1); assert.equal(out.started[0].where, undefined, `${workJob}: 서버 브라우저`);
    }
    // 예약 실행의 대화 문맥은 workJob 을 'scheduled' 로 싣는다(lib/schedule/turn.ts)
    assert.match(code("lib/schedule/turn.ts"), /workJob: "scheduled"/);
  });

  await rule("4b) 결과 차례 — 서버에서 막힌 일은 표로 고르고(휴대폰 안), 기기에서 막힌 일 · 휴대폰 칸이 닫힌 사이트는 다시 기기로 가지 않는다", async () => {
    const { reportFollowUp } = await import("../lib/talk/continue");
    const { SITE_ROUTES } = await import("../lib/agent/site-routes");
    const calls: Array<Record<string, unknown>> = [];
    const startDevice = async (spec: Record<string, unknown>) => { calls.push(spec); return { ok: true as const, runId: "run-dev" }; };
    const out = await reportFollowUp(BLOCKED_RUN() as never, { deviceBrowser: true, planId: "plan-1", startDevice: startDevice as never });
    assert.equal(calls.length, 1); assert.equal(calls[0].where, "device"); assert.equal((out?.card as { runId?: string } | undefined)?.runId, "run-dev");
    calls.length = 0;
    await reportFollowUp(BLOCKED_RUN({ where: "device" }) as never, { deviceBrowser: true, startDevice: startDevice as never });
    assert.equal(calls.length, 0, "기기에서 막힌 일은 기기로 다시 시작하지 않는다");
    for (const route of SITE_ROUTES.filter((item) => !item.routes.device_browser.ok)) {
      const other = await reportFollowUp(BLOCKED_RUN({ blocked: { site: route.hosts[0], kind: "blocked", signal: "HTTP 403" } }) as never, { deviceBrowser: true, startDevice: startDevice as never });
      assert.equal(calls.length, 0, `${route.name}: 휴대폰 칸이 닫힌 사이트는 기기로 이어 가지 않는다`);
      assert.equal(other?.card, undefined);
    }
    assert.match(code("lib/talk/continue.ts"), /whereToRun\(/, "결과 차례도 같은 표에 묻는다");
    assert.match(code("lib/talk/tools.ts"), /whereToRun\(/, "start_work 도 같은 표에 묻는다");
  });

  await rule("5) 끊기면 — 기다렸다가 안 붙으면 멈춤(막힘 아님), 결과 차례는 한 줄, 서버로도 기기로도 다시 시작하지 않는다", async () => {
    const { DEVICE_GONE } = await import("../lib/agent/where");
    const { DEVICE_LIMITS } = await import("../lib/agent/device/protocol");
    const { DeviceBrowserDriver, DeviceGoneError } = await import("../lib/agent/device/driver");
    const { AgentRun } = await import("../lib/agent/run/runner");
    assert.equal(DEVICE_GONE.unsentWaitMs, DEVICE_LIMITS.connectMs, "보내기 전 걸음은 1분 다시 붙기를 기다린다");
    assert.equal(DEVICE_GONE.sentWaitMs, DEVICE_LIMITS.stepMs, "보낸 걸음은 그 걸음의 기다림만큼"); assert.equal(DEVICE_GONE.gotoWaitMs, DEVICE_LIMITS.gotoMs);
    assert.equal(DEVICE_GONE.then, "stop"); assert.equal(DEVICE_GONE.fail, "device_gone", "멈추면 까닭 한 줄 '앱이 닫혀서 멈췄어요.'(scripts/server-first-device-life.test.ts 3)"); assert.equal(DEVICE_GONE.serverContinue, false);
    // 드라이버 — 기기가 없으면 1분 뒤 기다리던 걸음이 '기기 없음'으로 실패한다
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const schedule = (fn: () => void, ms: number) => { const timer = { fn, ms, live: true }; timers.push(timer); return () => { timer.live = false; }; };
    const fire = (ms: number) => { for (const timer of timers.filter((item) => item.live && item.ms === ms)) { timer.live = false; timer.fn(); } };
    const lonely = new DeviceBrowserDriver({ schedule });
    const waiting = lonely.url();
    fire(DEVICE_GONE.unsentWaitMs);
    await assert.rejects(waiting, (error: unknown) => error instanceof DeviceGoneError);
    // 엔진 — 기기에서 돌다 끊기고(앱이 닫힘) 다시 붙지 않으면 failed, 막힘 표시 없음 · 서버 크롬을 열지 않는다
    timers.length = 0;
    const driver = new DeviceBrowserDriver({ schedule });
    const answer = (op: string): unknown => {
      if (op === "open") return { width: 412, height: 640 };
      if (op === "where") return { url: "https://shop.example/", title: "가게" };
      if (op === "read") return { url: "https://shop.example/", title: "가게", text: "무선 청소기 목록", elements: [] };
      if (op === "shot") return { jpeg: "" };
      return { ok: true };
    };
    driver.link((command) => { queueMicrotask(() => driver.receive({ type: "device", seq: command.seq, ok: true, result: answer(command.op) })); });
    let asked = 0;
    const brain: Brain = { wantsScreenshot: false, async next(): Promise<AgentAction> { asked++; driver.link(null); return { kind: "scroll", dy: 300 }; } };
    const run = new AgentRun({ id: "run-gone", task: { goal: "청소기 가격 보기", start: "https://shop.example/" }, vault: {}, brain, driver, where: "device", stepDelayMs: 0, sleep: async () => {} });
    const ending = run.start();
    for (let i = 0; i < 200 && asked === 0; i++) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(asked, 1, "두뇌가 한 번 걸음을 냈다");
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
    fire(DEVICE_GONE.unsentWaitMs);
    const state = await ending;
    assert.equal(state.status, "failed", "다시 붙지 않으면 멈춘다");
    assert.ok(!state.blocked, "막힘(blocked)이 아니다 — 다른 길 · 기기 길로 다시 시작하지 않는다");
    assert.equal(state.where, "device");
    // 결과 차례 — 한 줄로 끝내고 아무것도 다시 시작하지 않는다(문이 열려 있어도)
    const { reportFollowUp } = await import("../lib/talk/continue");
    const restarted: unknown[] = [];
    const out = await reportFollowUp(state as never, { deviceBrowser: true, startDevice: async (spec) => { restarted.push(spec); return { ok: true as const, runId: "run-x" }; } });
    assert.equal(restarted.length, 0, "기기로 다시 시작하지 않는다"); assert.equal(out?.card, undefined); assert.equal(out?.avoid, undefined, "다른 길 도구도 쥐지 않는다");
    // 한 줄 알림 — 끝 한 줄이 실패 종류 표의 줄(까닭 + 두 길 물음, #733)이면 AI 를 부르지 않고 그 줄 그대로
    const { isFailLine } = await import("../lib/agent/run/fail-kinds");
    assert.ok(isFailLine(out!.report.say), `한 줄 알림 — 실패 종류 표의 줄: ${out!.report.say}`);
    assert.equal(out!.report.fixed, true, "AI 를 부르지 않고 그 줄 그대로");
    assert.ok(!/\n/.test(out!.report.say));
    // 서버로 이어 갈 수 없는 까닭 — 기기 로그인 상태는 휴대폰에만 있다
    await assert.rejects(driver.exportSession(), /device_browser_keeps_session_on_phone/);
  });

  await rule("6) 안전 규칙 그대로 — 엔진은 where 로 갈래를 타지 않고, 비밀 칸 · 손님이 만지면 멈춤 · 손님이 누르는 버튼 · 기기에는 금고 없음", async () => {
    const runner = code("lib/agent/run/runner.ts");
    assert.ok(!/this\.opts\.where|where === "device"|where !== "device"/.test(runner), "엔진에 기기 갈래가 없다(상태에만 싣는다)");
    assert.equal((runner.match(/opts\.where/g) ?? []).length, 2, "where 는 상태에 싣는 한 곳뿐");
    assert.ok(!/where|device/i.test(code("lib/agent/run/guard.ts")), "안전 검사에 기기 · where 갈래가 없다");
    const { pressTier } = await import("../lib/agent/run/guard");
    assert.equal(pressTier.length, 3, "누가 누르나는 단추 · 까닭 · 주소로만 정한다(어디서 도는지는 받지 않는다)");
    for (const label of ["회원 탈퇴", "결제하기", "송금하기"]) assert.equal(pressTier({ label, kind: "button", rect: { x: 0, y: 0, w: 10, h: 10 }, submit: true }, label === "결제하기" ? "payment" : "submit", "https://shop.example/"), "hand", `${label}: 손님이 누른다`);
    const agent = code("lib/agent/device/page-agent.ts");
    assert.ok((agent.match(/if \(secretNode\(el\)\) return \{ ok: false, why: "secret" \};/g) ?? []).length >= 2, "기기 화면 스크립트는 비밀 칸에 넣지 않는다");
    const core = code("scripts/agent-runner/remote/core.ts");
    assert.match(core, /deviceDriver\.onTouched = \(\) => \{ live\.run\?\.humanTook\(\); \}/, "손님이 만지면 곧바로 멈춤");
    assert.match(core, /\.\.\.\(device \|\| saveOff \? \{\} : \{ sealed: /, "기기 실행에는 금고를 붙이지 않는다");
    // #719 뒤 모양: 금고형 로그인 여부를 한 값(vaultLogin)으로 먼저 정하고 싣는다 — 기기면 false, 시험 로그인(trial)도 금고(sealed)가 있어야만
    assert.match(core, /const vaultLogin = Boolean\(this\.deps\.saveVaultItem && !device && !saveOff\);/, "기기 실행에는 금고형 로그인 카드도 없다(연결하기는 2026-12-08 부터 붙는다)");
    assert.match(core, /\.\.\.\(vaultLogin \? \{ vaultLogin: true \} : \{\}\)/, "금고형 로그인은 그 한 값으로만 싣는다");
    assert.match(core, /live\.trial = sealed && vaultLogin && /, "시험 로그인도 금고가 있을 때만(기기는 금고 없음)");
    // 사이트 문지기는 스스로 기기를 고르지 않는다 — 부르는 쪽(표)이 고른 device 를 스위치 · 운영자 문 뒤에서 그대로 싣는다
    const service = code("lib/agent/remote/service.ts");
    assert.match(service, /const device = input\.where === "device";/);
    assert.match(service, /if \(device && !deviceBrowserEnabled\(deps\.env\)\) return NOT_OPEN\(\);/, "스위치 문 그대로");
    assert.equal((service.match(/where: "device"/g) ?? []).length, 2, "device 를 싣는 곳은 받은 값을 넘기는 한 곳(+ 상태 읽기)뿐");
  });

  await rule("7) 문이 닫혀 있으면 한 글자도 다르지 않다 — start_work · 결과 차례 출력이 이 PR 전 main 에서 찍은 것과 같다", async () => {
    const golden = JSON.parse(readFileSync(GOLDEN, "utf8")) as Record<string, unknown>;
    const now = await doorClosedMatrix();
    assert.deepEqual(Object.keys(now), Object.keys(golden), "같은 경우들");
    for (const key of Object.keys(golden)) assert.deepEqual(now[key], golden[key], `달라짐: ${key}`);
    // 문이 닫혀 있으면 표를 부르지 않는다 — 연결 상태 · 본인확인 같은 추가 읽기도 없다(위 출력의 calls 가 예전과 같다)
    const tools = code("lib/talk/tools.ts");
    assert.match(tools, /const pick = context\.deviceBrowser \? whereToRun\(/, "start_work 는 기기 길이 열려 있을 때만 표에 묻는다");
    assert.match(code("lib/talk/continue.ts"), /const pick = context\.deviceBrowser \? whereToRun\(/, "결과 차례도 같다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("where-to-run: 표 하나 · 빈 칸 없음 · 서버 먼저 · 대화가 표를 부름 · 끊기면 멈춤 · 안전 규칙 그대로 · 문 닫힘 무변화 통과");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
