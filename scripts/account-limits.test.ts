import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";

/*
 * 규칙 — 계정의 하루 한도(대화 말 수 · 맡긴 일 시작 수)는 한 표(lib/account-limits.ts ACCOUNT_LIMITS)에서 나오고,
 *   막는 곳(대화 문 · 작업 시작 문)과 보이는 곳(내 설정 사용량 카드)이 같은 값을 쓴다
 *   (2026-12-06 운영 실제 AI 3건 시험 I: 내 설정에 운영자 계정도 '하루 30마디'로 보였다 — 운영자는 따로(#711 맡긴 일 60 등)인데 표시가 그걸 말하지 않았다).
 *   1) 표의 칸마다(운영자 · 손님 × 환경값 여러 가지) 막는 값 = 표의 값: 대화 문(admitTalkTurn)이 세는 한도 · 작업 시작 문(startAgentRun)이 세는 한도
 *   2) 보이는 값 = 표의 값: 사용량 카드의 대화 한도(readTalkUsage) · 맡긴 일 줄 — 운영자는 운영자 한도라고 보인다
 *   3) 한 곳 — 한도 함수(talkTurnLimitFor · dailyRunLimit · operatorDailyRunLimit)를 표 밖에서 부르지 않는다(새로 부르는 곳이 생기면 떨어진다)
 * 실제 AI 0 · 운영 DB 0(가짜 장부).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function walk(dir: string): string[] {
  return readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap((name) => {
    const path = `${dir}/${name}`;
    return statSync(new URL(`../${path}`, import.meta.url)).isDirectory() ? walk(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

type Env = Record<string, string | undefined>;
type Mod = { ACCOUNT_LIMITS?: ReadonlyArray<{ id: string }>; accountLimit?: (id: "talk-turns" | "work-starts", operator: boolean, env?: Env) => number; accountLimits?: (operator: boolean, env?: Env) => { talkTurns: number; workStarts: number } };

const TALK_ENVS: Env[] = [{}, { TALK_DAILY_TURN_LIMIT: "150" }, { TALK_DAILY_TURN_LIMIT: "0" }, { TALK_DAILY_TURN_LIMIT: "많이" }, { TALK_CUSTOMER_DAILY_TURNS: "12" }, { TALK_DAILY_TURN_LIMIT: "150", TALK_CUSTOMER_DAILY_TURNS: "40" }];
const WORK_ENVS: Env[] = [{}, { AGENT_DAILY_RUN_LIMIT: "5" }, { AGENT_DAILY_RUN_LIMIT: "0" }, { AGENT_OPERATOR_DAILY_RUN_LIMIT: "45" }, { AGENT_OPERATOR_DAILY_RUN_LIMIT: "999" }, { AGENT_DAILY_RUN_LIMIT: "80", AGENT_OPERATOR_DAILY_RUN_LIMIT: "45" }];
const OP = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
const GUEST = { userId: "user-guest", email: "guest@example.com", ownerHash: "hash-guest" };

async function main() {
  const mod = await import("../lib/account-limits").catch(() => null) as Mod | null;
  const { admitTalkTurn } = await import("../lib/talk/service");
  const { startAgentRun } = await import("../lib/agent/remote/service");
  const { readTalkUsage } = await import("../lib/prefs/usage-server");

  await rule("1) 막는 값 = 표의 값 — 대화 문 · 작업 시작 문, 운영자 · 손님 × 환경값", async () => {
    assert.equal(typeof mod?.accountLimit, "function", "accountLimit");
    assert.deepEqual(mod!.ACCOUNT_LIMITS!.map((row) => row.id).sort(), ["talk-turns", "work-starts"], "대화 말 수 · 맡긴 일 시작 수");
    for (const extra of TALK_ENVS) for (const who of [OP, GUEST]) {
      const env = { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1", ...extra }, operator = who === OP;
      const seen: number[] = [];
      const result = await admitTalkTurn(who, { message: "안녕", history: [] }, { env, isOperator: (email) => email === OP.email, modelReady: () => true, planCapReached: async () => false, countDailyTurn: async (_user, limit) => { seen.push(limit); return true; } });
      const want = mod!.accountLimit!("talk-turns", operator, env);
      if (want <= 0) assert.ok(!result.ok && result.code === "TALK_DAILY_LIMIT", `${JSON.stringify(extra)} ${operator ? "운영자" : "손님"}: 0 이면 막힘`);
      else assert.deepEqual(seen, [want], `${JSON.stringify(extra)} ${operator ? "운영자" : "손님"}: 대화 문이 센 한도 ${seen} = 표 ${want}`);
    }
    for (const extra of WORK_ENVS) for (const who of [OP, GUEST]) {
      const env = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: "k".repeat(40), AGENT_OPEN_TO_ALL: "1", ...extra }, operator = who === OP;
      const seen: number[] = [];
      const runner = (async (_input: unknown, init?: RequestInit) => { const sent = JSON.parse(String(init?.body ?? "{}")) as { allowSave?: boolean }; return new Response(JSON.stringify({ runId: "run-1", saveOff: sent.allowSave !== true }), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch;
      await startAgentRun(who, { goal: "오늘 날씨를 찾아 줘" }, { env, fetch: runner, isOperator: (email) => email === OP.email, loadPlan: async () => null, countDailyStart: async (_user, limit) => { seen.push(limit); return limit > 0; }, now: () => new Date("2026-12-06T03:00:00Z") });
      assert.deepEqual(seen, [mod!.accountLimit!("work-starts", operator, env)], `${JSON.stringify(extra)} ${operator ? "운영자" : "손님"}: 작업 시작 문이 센 한도 = 표`);
    }
  });

  await rule("2) 보이는 값 = 표의 값 — 사용량 카드의 대화 한도 · 맡긴 일 줄(운영자는 운영자 한도라고)", async () => {
    const saved = { ...process.env };
    try {
      for (const extra of TALK_ENVS) for (const operator of [true, false]) {
        for (const key of ["TALK_DAILY_TURN_LIMIT", "TALK_CUSTOMER_DAILY_TURNS", "TALK_DAILY_LIMIT_ENABLED"]) delete process.env[key];
        Object.assign(process.env, extra);
        const usage = await readTalkUsage("user-x", { operator, reader: async () => 3, now: new Date("2026-12-06T03:00:00Z") });
        assert.equal(usage.limit, mod!.accountLimit!("talk-turns", operator, process.env), `${JSON.stringify(extra)} ${operator ? "운영자" : "손님"}: 카드 = 표`);
      }
    } finally { for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
    const page = read("app/plan/my/page.tsx"), my = read("app/plan/my/My.tsx");
    assert.match(page, /limits=\{accountLimits\(gate\.operator\)\}/, "내 설정은 표에서 이 계정의 한도를 읽어 넘긴다");
    assert.match(page, /operator=\{gate\.operator\}/, "운영자인지도 넘긴다");
    assert.match(my, /t\(locale, operator \? "my\.usage\.work\.operator" : "my\.usage\.work", \{ n: limits\.workStarts \}\)/, "맡긴 일 줄 — 표의 값 · 운영자면 운영자 한도");
    for (const locale of ["ko", "en", "ja", "zh", "vi"]) {
      const messages = read(`lib/i18n/messages/${locale}.ts`);
      assert.match(messages, /"my\.usage\.work": "[^"]*\{n\}[^"]*"/, `${locale}: 맡긴 일 줄`);
      assert.match(messages, /"my\.usage\.work\.operator": "[^"]*\{n\}[^"]*"/, `${locale}: 운영자 맡긴 일 줄`);
    }
  });

  await rule("3) 한 곳 — 한도 함수는 표에서만 부른다", () => {
    const own = new Set(["lib/account-limits.ts", "lib/talk/config.ts", "lib/agent/remote/config.ts"]);
    const callers = [...walk("lib"), ...walk("app")].filter((path) => !own.has(path))
      .filter((path) => /\b(talkTurnLimitFor|dailyRunLimit|operatorDailyRunLimit|talkDailyTurnLimit|talkCustomerDailyTurnLimit)\(/.test(read(path)));
    assert.deepEqual(callers, [], `표 밖에서 한도를 따로 셈: ${callers.join(", ")}`);
    assert.match(read("lib/talk/service.ts"), /accountLimit\("talk-turns", gate\.operator, deps\.env\)/, "대화 문은 표에서");
    assert.match(read("lib/agent/remote/service.ts"), /accountLimit\("work-starts", /, "작업 시작 문은 표에서");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\naccount-limits: 하루 한도(대화 · 맡긴 일)는 한 표 — 막는 값 = 보이는 값, 운영자는 운영자 한도로 보인다");
}
void main();
