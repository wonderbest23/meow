import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_DAILY_RUN_LIMIT_DEFAULT, AGENT_OPERATOR_DAILY_RUN_LIMIT_DEFAULT, AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV, dailyRunLimit, operatorDailyRunLimit } from "../lib/agent/remote/config";
import { AGENT_OPEN_TO_ALL_ENV } from "../lib/agent/remote/access";
import { startAgentRun, type AgentDeps, type AgentIdentity } from "../lib/agent/remote/service";

/*
 * 맡긴 일 하루 시작 상한 — 운영자는 따로(실제 AI 를 부르지 않는다 · 가짜 작업 서버).
 * 1) 손님은 10번 뒤 거절 — 예전 그대로(운영자 상한 값을 아무리 올려도 손님 상한은 그대로)
 * 2) 운영자는 10번을 넘어도 시작되고 운영자 상한(기본 60)에서 거절. 같은 장부(한 계정 한 줄)를 쓰고 상한 숫자만 다르다 — 이미 쓴 10번 위에 이어서 시작된다
 * 3) 운영자가 아닌데 운영자 상한을 받는 길이 없다 — 판정은 서버가 읽은 계정(identity.email)과 운영자 문(agentAccess "operator")에서만 온다. 요청 몸통에 무엇을 실어도 그대로
 * 4) 환경값이 이상하면(없음 · 글자 · 0 · 음수 · 200 초과 · 소수) 기본값. 손님 상한이 0(모두 막기)이면 운영자도 막힌다
 */
const KEY = "k".repeat(40);
// 모두에게 열기를 닫은 때("0" — 비상 끄기)의 운영자만 문을 본다. 기본(켜짐)에서 손님도 같은 문 · 같은 한도인 것은 scripts/open-to-all.test.ts(2026-12-06 "그냥 오픈")
const ENV = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, [AGENT_OPEN_TO_ALL_ENV]: "1", OPEN_ALL_TO_SIGNED_IN: "0" };
const OPERATOR: AgentIdentity = { userId: "user-operator", email: "op@example.com", ownerHash: "hash-op" };
const CUSTOMER: AgentIdentity = { userId: "user-customer", email: "someone@example.com", ownerHash: "hash-someone" };
const GOAL = { goal: "네이버에서 오늘 날씨를 찾아 줘" };

function world(env: Record<string, string | undefined> = ENV) {
  const counts = new Map<string, number>();
  const limits: number[] = [];
  let serial = 0;
  // 시작만 센다 — 손님 실행은 작업 서버가 저장 금지를 지킨다고 답해야 시작된다(saveOff, scripts/agent-guest-nosave.test.ts)
  const runner = (async (_input: unknown, init?: RequestInit) => { const body = JSON.parse(String(init?.body ?? "{}")) as { allowSave?: boolean }; return new Response(JSON.stringify({ runId: `run-${++serial}`, saveOff: body.allowSave !== true }), { status: 200, headers: { "content-type": "application/json" } }); }) as unknown as typeof fetch;
  const deps: AgentDeps = {
    env, fetch: runner,
    isOperator: (email) => email === "op@example.com",
    loadPlan: async () => null,
    // 운영 연결(lib/agent/remote/server.ts)과 같은 모양 — 계정마다 한 줄, 받은 상한 숫자로만 가른다
    countDailyStart: async (userId, limit) => { limits.push(limit); if (limit <= 0) return false; const next = (counts.get(userId) ?? 0) + 1; counts.set(userId, next); return next <= limit; },
    now: () => new Date("2026-12-06T03:00:00Z"),
  };
  return { deps, counts, limits, started: () => serial };
}
const code = (result: { body: unknown }) => (result.body as { error?: { code?: string } }).error?.code;
/** n 번 시작해 보고 성공한 횟수 */
async function startMany(identity: AgentIdentity, body: Record<string, unknown>, deps: AgentDeps, times: number) {
  let ok = 0;
  for (let i = 0; i < times; i++) if ((await startAgentRun(identity, body, deps)).status === 200) ok++;
  return ok;
}

(async () => {
  // 4) 환경값 — 정수 1~200 만, 아니면 기본 60
  assert.equal(AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV, "AGENT_OPERATOR_DAILY_RUN_LIMIT");
  assert.equal(AGENT_OPERATOR_DAILY_RUN_LIMIT_DEFAULT, 60);
  assert.equal(operatorDailyRunLimit({}), 60);
  for (const good of ["1", "30", "200", " 45 "]) assert.equal(operatorDailyRunLimit({ [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: good }), Number(good), `쓸 수 있는 값 ${good}`);
  for (const bad of ["", " ", "0", "-1", "201", "999", "1000", "12.5", "1e2", "많이", "60번", "0x10", "+5", "Infinity", "NaN"]) assert.equal(operatorDailyRunLimit({ [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: bad }), 60, `이상한 값 "${bad}" 는 기본값`);
  // 손님 상한은 그대로 — 기본 10, 운영자 값을 모른다
  assert.equal(AGENT_DAILY_RUN_LIMIT_DEFAULT, 10);
  assert.equal(dailyRunLimit({}), 10);
  assert.equal(dailyRunLimit({ [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: "200" }), 10, "운영자 값이 손님 상한을 바꾸지 않는다");

  // 1) 손님은 10번 뒤 거절
  {
    const w = world();
    assert.equal(await startMany(CUSTOMER, GOAL, w.deps, 10), 10);
    const next = await startAgentRun(CUSTOMER, GOAL, w.deps);
    assert.equal(next.status, 429, "손님 11번째는 거절"); assert.equal(code(next), "AGENT_DAILY_LIMIT");
    assert.equal(w.started(), 10, "거절된 시작은 작업 서버로 가지 않는다");
    assert.ok(w.limits.every((limit) => limit === 10), "손님에게는 늘 손님 상한만");
    // 운영자 상한을 올려도 손님은 그대로
    const high = world({ ...ENV, [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: "200" });
    assert.equal(await startMany(CUSTOMER, GOAL, high.deps, 15), 10, "운영자 값을 올려도 손님은 10번");
  }

  // 2) 운영자는 10번을 넘어 운영자 상한까지 — 같은 장부 위에서 이어서
  {
    const w = world();
    assert.equal(await startMany(OPERATOR, GOAL, w.deps, 10), 10);
    assert.equal((await startAgentRun(OPERATOR, GOAL, w.deps)).status, 200, "운영자 11번째는 시작된다");
    assert.equal(await startMany(OPERATOR, GOAL, w.deps, 49), 49, "60번까지");
    const over = await startAgentRun(OPERATOR, GOAL, w.deps);
    assert.equal(over.status, 429, "운영자 61번째는 거절"); assert.equal(code(over), "AGENT_DAILY_LIMIT");
    assert.equal(w.started(), 60);
    assert.ok(w.limits.every((limit) => limit === 60), "운영자에게는 늘 운영자 상한");
    assert.equal(w.counts.size, 1, "장부는 계정마다 한 줄(운영자용 줄을 따로 만들지 않는다)");
    // 연결하기 · 작업 설명서 시작도 같은 상한
    const kinds = world();
    await startAgentRun(OPERATOR, { kind: "connect", connectionId: "naver" }, kinds.deps);
    await startAgentRun(OPERATOR, { planId: "plan-1", recipeId: "biz-registration" }, kinds.deps);
    assert.ok(kinds.limits.length >= 1 && kinds.limits.every((limit) => limit === 60), "어느 시작이든 운영자는 운영자 상한");
    // 환경값으로 바꾼 운영자 상한 · 이상한 값이면 기본
    const three = world({ ...ENV, AGENT_DAILY_RUN_LIMIT: "2", [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: "3" });
    assert.equal(await startMany(OPERATOR, GOAL, three.deps, 5), 3);
    assert.equal(await startMany(CUSTOMER, GOAL, three.deps, 5), 2);
    const odd = world({ ...ENV, [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: "999" });
    await startAgentRun(OPERATOR, GOAL, odd.deps);
    assert.deepEqual(odd.limits, [60], "이상한 값이면 기본 60");
    // 운영자 상한이 손님 상한보다 작게 적혀도 운영자가 손님보다 덜 받지는 않는다
    const low = world({ ...ENV, [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: "1" });
    await startAgentRun(OPERATOR, GOAL, low.deps);
    assert.deepEqual(low.limits, [10]);
    // 손님 상한 0 = 모두 막기 — 운영자도 막힌다(끄는 손잡이는 그대로)
    const zero = world({ ...ENV, AGENT_DAILY_RUN_LIMIT: "0" });
    assert.equal((await startAgentRun(OPERATOR, GOAL, zero.deps)).status, 429, "0 이면 운영자도 못 연다");
    assert.equal(zero.started(), 0);
  }

  // 3) 운영자가 아닌데 운영자 상한을 받는 길이 없다
  {
    const forged = { ...GOAL, operator: true, isOperator: true, role: "operator", admin: true, email: "op@example.com", userId: "user-operator", limit: 200, dailyLimit: 200, [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: "200", env: { [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: "200" }, identity: OPERATOR, headers: { "x-operator": "1" } };
    const w = world();
    assert.equal(await startMany(CUSTOMER, forged, w.deps, 15), 10, "몸통에 무엇을 실어도 손님은 10번");
    assert.ok(w.limits.every((limit) => limit === 10));
    assert.deepEqual([...w.counts.keys()], ["user-customer"], "남의 계정 줄에 세지 않는다");
    // 이메일이 비었거나 비슷한 주소 — 운영자 문이 아니라고 하면 손님 상한
    for (const email of [null, "", "op@example.com.evil.test", "OP@example.com ", "xop@example.com"]) {
      const each = world();
      await startAgentRun({ userId: "user-x", email, ownerHash: "hash-x" } as AgentIdentity, GOAL, each.deps);
      assert.deepEqual(each.limits, [10], `운영자 아님(${String(email)})`);
    }
    // 손님에게 여는 스위치가 켜져도(remote 문 통과) 운영자 상한은 운영자 문으로만
    const open = world({ ...ENV, [AGENT_OPEN_TO_ALL_ENV]: "1", [AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]: "200" });
    await startAgentRun(CUSTOMER, GOAL, open.deps);
    assert.deepEqual(open.limits, [10]);

    // 구조 — 상한은 한 함수에서만 정하고, 그 함수는 계정 이메일과 운영자 문만 본다(요청 몸통 · 헤더를 읽지 않는다)
    const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    const service = uncomment(readFileSync(new URL("../lib/agent/remote/service.ts", import.meta.url), "utf8"));
    const fn = service.match(/function startLimit\(([^)]*)\)[^{]*\{([\s\S]*?)\n\}/);
    assert.ok(fn, "startLimit 한 곳");
    assert.match(fn[1], /^identity: AgentIdentity, deps: Pick<AgentDeps, "env" \| "isOperator">$/, "받는 것은 서버가 읽은 계정과 서버 설정뿐");
    assert.match(fn[2], /agentAccess\(identity\.email, deps, "limit"\)/, "운영자 판정은 운영자 문의 limit 칸(진짜 운영자만 · 어떤 스위치로도 열리지 않음 — lib/agent/remote/access.ts)");
    assert.doesNotMatch(fn[2], /\b(input|body|headers?|request|req)\b/, "요청에서 온 값을 보지 않는다");
    assert.equal(service.split("deps.countDailyStart(").length - 1, 4, "세는 곳은 네 군데(연결하기 · 자유 과제 · 작업 설명서 · 기다림 만들기 countAgentDailyStart)");
    assert.equal(service.split("deps.countDailyStart(identity!.userId, startLimit(identity!, deps))").length - 1, 4, "세는 곳은 모두 같은 상한 함수를 쓴다");
    // 운영자 상한을 읽는 곳은 한 곳 — 2026-12-06 부터 계정 한도 표(lib/account-limits.ts, 내 설정도 같은 표를 읽는다 · scripts/account-limits.test.ts)
    const limits = uncomment(readFileSync(new URL("../lib/account-limits.ts", import.meta.url), "utf8"));
    assert.equal((service.match(/operatorDailyRunLimit\(/g) ?? []).length + (limits.match(/operatorDailyRunLimit\(/g) ?? []).length, 1, "운영자 상한을 읽는 곳은 한 곳");
    assert.match(fn[2], /accountLimit\("work-starts", agentAccess\(identity\.email, deps, "limit"\), deps\.env\)/, "상한 숫자는 계정 한도 표에서");
    // 운영 연결 — 장부는 하나, 운영자 판정은 계정 이메일(isEditorPreviewAccount)
    const server = uncomment(readFileSync(new URL("../lib/agent/remote/server.ts", import.meta.url), "utf8"));
    assert.equal((server.match(/const AGENT_\w*DAILY\w*BUCKET\w* = /g) ?? []).length, 1, "하루 장부 이름은 하나");
    assert.match(server, /isOperator: \(email\) => isEditorPreviewAccount\(email\),/);
  }
  console.log("agent-operator-daily-limit: ok");
})().catch((error) => { console.error(error); process.exit(1); });
