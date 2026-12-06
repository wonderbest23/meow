import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { accountLimit, accountLimits } from "../lib/account-limits";
import { agentAccess, type AgentScope } from "../lib/agent/remote/access";
import { startAgentRun } from "../lib/agent/remote/service";
import { appLockOn } from "../lib/app-lock";
import { isEditorPreviewAccount, seesOperatorFeatures } from "../lib/landing/editor-preview";
import { peopleIdeasFor } from "../lib/people/ideas";
import { readTalkUsage } from "../lib/prefs/usage-server";
import { restCardsOn } from "../lib/talk/cards-rest";
import { talkDeviceBrowser } from "../lib/talk/continue";
import { talkEntryOf } from "../lib/talk/entry";
import { talkExtrasOn } from "../lib/talk/extras";
import { talkGate, type TalkIdentity } from "../lib/talk/gate";
import { talkMemoryGate } from "../lib/talk/memory";
import { admitTalkTurn } from "../lib/talk/service";

/*
 * 규칙 — 로그인한 계정이면 운영자든 아니든 같은 문 · 같은 한도(2026-12-06 사장님 "운영자 손님을 왜 나누냐고 그냥 오픈하라고 어차피 우리밖에 안 써").
 *   환경값을 넣어서가 아니라 코드의 기본값으로 — 아래 DOORS 표의 문마다 운영 환경값 없이(기본) 운영자 · 손님 · 이메일 없는 계정에게 물어 답이 같아야 한다.
 *   문은 손으로 사례를 적지 않고 이 표 한 곳에서 읽는다. 운영자 여부(또는 그 판단)를 받는 문이 새로 생기면 표에 한 줄 더한다.
 *   남기는 것(이 규칙 밖 — 기능을 여는 문이 아니라 돈 · 관리 · 보안): 결제 없이 쓰기 · 시험 구매자 · 공지 보내기 · /admin · 2단계 인증 강제 · 지우는 스위치 ·
 *   입장 제한(ENTRY_GATE) · 웹 검색 비용 상한. 목록은 lib/access/feature-gates.ts 의 keep 칸, 시험은 scripts/open-all-signed-in.test.ts 5).
 * 실제 AI 0 · 운영 DB 0(가짜 장부 · 가짜 작업 서버).
 */
type Env = Record<string, string | undefined>;
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 12).join("\n     ") : String(error)}`); }
}

const OPERATOR_EMAIL = "op@example.com";
process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS = OPERATOR_EMAIL;
const OPERATOR: TalkIdentity = { userId: "user-op", email: OPERATOR_EMAIL, ownerHash: "hash-op" };
const CUSTOMER: TalkIdentity = { userId: "user-c", email: "someone@example.com", ownerHash: "hash-c" };
const NO_EMAIL: TalkIdentity = { userId: "user-n", email: null, ownerHash: "hash-n" };
const isOperator = (email: string | null) => isEditorPreviewAccount(email);

/** 기능 스위치(*_ENABLED)는 이 규칙 밖 — 켜 둔 채로 '누구인가'만 바꿔 본다. 운영자만/모두를 가르는 스위치(*_OPEN_TO_ALL · OPEN_ALL_TO_SIGNED_IN)는 넣지 않는다(기본값을 본다) */
const FEATURES: Env = { TALK_ENABLED: "1", TALK_MEMORY_ENABLED: "1", APP_LOCK_ENABLED: "1", PEOPLE_IDEAS_ENABLED: "1", TALK_CARDS_REST_ENABLED: "1", DEVICE_BROWSER_ENABLED: "1", AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: "k".repeat(40) };
/** 한도 값을 바꾼 환경 — 값이 어떻든 운영자 쪽 하나로 */
const LIMIT_ENVS: Env[] = [{}, { TALK_DAILY_TURN_LIMIT: "150", TALK_CUSTOMER_DAILY_TURNS: "12" }, { AGENT_DAILY_RUN_LIMIT: "5", AGENT_OPERATOR_DAILY_RUN_LIMIT: "45" }];

const gateOf = (who: TalkIdentity, env: Env) => talkGate(who, { env, isOperator });
const sees = (who: TalkIdentity, env: Env) => { const gate = gateOf(who, env); return gate.ok && gate.sees; };
/** gate.operator 는 진짜 운영자 값 그대로(2단계 인증 줄 같은 남기는 문이 쓴다) — 한도는 그 값을 받아도 같아야 한다 */
const gateOperator = (who: TalkIdentity, env: Env) => { const gate = gateOf(who, env); return gate.ok && gate.operator; };

/** 운영자 여부(또는 그 판단)를 받는 문 — 한 표. ask 는 그 문이 이 계정에게 주는 답(JSON 으로 비교) */
const DOORS: ReadonlyArray<{ door: string; ask(who: TalkIdentity, env: Env): unknown | Promise<unknown> }> = [
  { door: "운영자 기능 보기(seesOperatorFeatures)", ask: (who, env) => seesOperatorFeatures(who, env) },
  { door: "대화 문(talkGate — 열림 · 보기)", ask: (who, env) => { const gate = gateOf(who, env); return gate.ok ? { ok: true, sees: gate.sees } : { ok: false, why: gate.why }; } },
  { door: "기억 문(talkMemoryGate)", ask: (who, env) => talkMemoryGate(who, { env, isOperator }).ok },
  { door: "앱 첫 화면 = 대화(talkEntryOf)", ask: (who, env) => talkEntryOf(gateOf(who, env)) },
  ...(["remote", "operator", "schedule", "limit"] as AgentScope[]).map((scope) => ({ door: `대행 문 agentAccess(${scope})`, ask: (who: TalkIdentity, env: Env) => agentAccess(who.email, { env, isOperator }, scope) })),
  { door: "하루 대화 말 수(표 — gate.operator 로)", ask: (who, env) => accountLimit("talk-turns", gateOperator(who, env), env) },
  { door: "하루 맡긴 일 수(표 — limit 문으로)", ask: (who, env) => accountLimit("work-starts", agentAccess(who.email, { env, isOperator }, "limit"), env) },
  { door: "내 설정 한도 묶음(accountLimits(gate.operator))", ask: (who, env) => accountLimits(gateOperator(who, env), env) },
  {
    door: "대화 문이 세는 하루 말 수(admitTalkTurn)", ask: async (who, env) => {
      const seen: number[] = [];
      const result = await admitTalkTurn(who, { message: "안녕", history: [] }, { env, isOperator, modelReady: () => true, planCapReached: async () => false, countDailyTurn: async (_user, limit) => { seen.push(limit); return true; } });
      return { ok: result.ok, seen };
    },
  },
  {
    door: "작업 시작 문이 세는 하루 시작 수 · 저장 허락(startAgentRun)", ask: async (who, env) => {
      const seen: number[] = [], sent: Array<boolean | undefined> = [];
      const runner = (async (_input: unknown, init?: RequestInit) => { const body = JSON.parse(String(init?.body ?? "{}")) as { allowSave?: boolean }; sent.push(body.allowSave); return new Response(JSON.stringify({ runId: "run-1", saveOff: body.allowSave !== true }), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch;
      const result = await startAgentRun(who, { goal: "오늘 날씨를 찾아 줘" }, { env, fetch: runner, isOperator, loadPlan: async () => null, countDailyStart: async (_user, limit) => { seen.push(limit); return limit > 0; }, now: () => new Date("2026-12-06T03:00:00Z") });
      return { status: result.status, seen, sent };
    },
  },
  {
    door: "내 설정 사용량 카드의 대화 한도(readTalkUsage)", ask: async (who, env) => {
      const saved = { ...process.env };
      try { Object.assign(process.env, env); return (await readTalkUsage(who.userId, { operator: gateOperator(who, env), reader: async () => 3, now: new Date("2026-12-06T03:00:00Z") })).limit; }
      finally { for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
    },
  },
  { door: "사진 · 파일 보내기(talkExtrasOn)", ask: (who, env) => talkExtrasOn(sees(who, env), env) },
  { door: "앱 잠금(appLockOn)", ask: (who, env) => appLockOn(sees(who, env), env) },
  { door: "직원 연결 아이디어(peopleIdeasFor)", ask: (who, env) => peopleIdeasFor(sees(who, env), env) },
  { door: "대화 카드 길(restCardsOn)", ask: (who, env) => restCardsOn(sees(who, env), env) },
  { door: "폰 안 브라우저(talkDeviceBrowser)", ask: (who, env) => talkDeviceBrowser({ remote: true, asked: true, operator: sees(who, env), env }) },
];

async function main() {
  await rule("1) 같은 문 · 같은 한도 — 표의 문마다 운영자 · 손님 · 이메일 없는 계정의 답이 같다(운영 환경값 없이, 코드 기본값)", async () => {
    const problems: string[] = [];
    for (const limits of LIMIT_ENVS) {
      const env = { ...FEATURES, ...limits };
      for (const { door, ask } of DOORS) {
        const want = JSON.stringify(await ask(OPERATOR, env));
        for (const who of [CUSTOMER, NO_EMAIL]) {
          const got = JSON.stringify(await ask(who, env));
          if (got !== want) problems.push(`${door} ${JSON.stringify(limits)}: ${who.userId} ${got} ≠ 운영자 ${want}`);
        }
      }
    }
    assert.deepEqual(problems, []);
  });

  await rule("2) 한도는 운영자 쪽 값 하나 — 기본 환경에서 대화 200 · 맡긴 일 60(하루 한도 자체는 남는다)", () => {
    const env = { ...FEATURES };
    for (const who of [OPERATOR, CUSTOMER, NO_EMAIL]) {
      assert.equal(accountLimit("talk-turns", gateOperator(who, env), env), 200, `${who.userId}: 대화 200`);
      assert.equal(accountLimit("work-starts", agentAccess(who.email, { env, isOperator }, "limit"), env), 60, `${who.userId}: 맡긴 일 60`);
    }
    assert.equal(accountLimit("work-starts", true, { AGENT_DAILY_RUN_LIMIT: "0" }), 0, "맡긴 일을 0 으로 끄면 모두 0(비상 끄기는 그대로)");
  });

  await rule("3) 로그인 전은 그대로 닫힘 — 같은 문은 '로그인한 계정'끼리만", () => {
    const env = { ...FEATURES };
    assert.equal(seesOperatorFeatures(null, env), false);
    assert.equal(talkGate(null, { env, isOperator }).ok, false);
    assert.equal(talkMemoryGate(null, { env, isOperator }).ok, false);
  });

  await rule("4) 시험 묶음에 들어 있다", () => {
    assert.match(readFileSync(new URL("./reliability-tests.mts", import.meta.url), "utf8"), /suites\.push\([^)]*"open-to-all"/);
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nopen-to-all: 로그인한 계정은 운영자든 아니든 같은 문 · 같은 한도(코드 기본값) — 통과");
}

void main().catch((error) => { console.error(error); process.exit(1); });
