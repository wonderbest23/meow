import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { FEATURE_GATES } from "../lib/access/feature-gates";
import { agentAccess, type AgentScope } from "../lib/agent/remote/access";
import { dailyRunLimit } from "../lib/agent/remote/config";
import { appLockOn } from "../lib/app-lock";
import { isEditorPreviewAccount, OPEN_ALL_ENV, openAllToSignedIn, seesOperatorFeatures, seesOperatorFeaturesByEmail } from "../lib/landing/editor-preview";
import { sandboxPurchaseAllowed } from "../lib/payments/iap-orders";
import { peopleIdeasFor } from "../lib/people/ideas";
import { restCardsOn } from "../lib/talk/cards-rest";
import { talkCustomerDailyTurnLimit, talkDailyTurnLimit } from "../lib/talk/config";
import { accountLimit } from "../lib/account-limits";
// 하루 말 수는 계정 한도 표 한 곳(lib/account-limits.ts, scripts/account-limits.test.ts) — 예전 talkTurnLimitFor 와 같은 값
const talkTurnLimitFor = (operator: boolean, env?: Record<string, string | undefined>) => accountLimit("talk-turns", operator, env);
import { talkDeviceBrowser } from "../lib/talk/continue";
import { talkEntryOf } from "../lib/talk/entry";
import { talkExtrasOn } from "../lib/talk/extras";
import { talkGate, type TalkIdentity } from "../lib/talk/gate";
import { talkMemoryGate } from "../lib/talk/memory";

/*
 * 모두에게 열기(OPEN_ALL_TO_SIGNED_IN) — 운영자에게만 보이던 문을 로그인한 모든 계정에게 여는 스위치 하나(2026-12-06 사장님 "그냥 다 열어, 어차피 손님 없다").
 * 2026-12-06 두 번째 지시("운영자 손님을 왜 나누냐고 그냥 오픈하라고 어차피 우리밖에 안 써") — 코드 기본값이 켜짐 · 하루 한도도 운영자 값 하나(대화 200 · 맡긴 일 60).
 *   같은 문 · 같은 한도의 일반 규칙은 scripts/open-to-all.test.ts. 이 시험은 스위치의 모양 · 표 · 남기는 문 · 닫았을 때를 본다.
 * 규칙(이 시험이 매 PR 지킨다):
 *   1) 판단은 한 곳 — lib/landing/editor-preview.ts seesOperatorFeatures(운영자 또는 스위치 · 로그인 전은 늘 아님). 스위치는 기본 켜짐, 정확히 "0" 일 때만 닫힘
 *   2) 대화 문 — 켜지면 손님도 대화 · 기억 · 첫 화면(gate.sees), 진짜 운영자 값(gate.operator)은 그대로지만 하루 한도는 운영자 값 하나
 *   3) 대행 문 — 켜지면 remote · operator(연결하기 · 금고 · 본인확인 · 폰 안 브라우저) · schedule · limit(더 큰 하루 상한)이 모두 손님에게
 *   4) 표 하나 — lib/access/feature-gates.ts 가 모든 운영자 문을 (가)/(나)로 적는다. 표에 없는 새 문 · 수가 달라진 문이 생기면 실패
 *   5) (나)는 닫힌 채 — 돈 · 관리 · 보안(결제 없이 쓰기 · 시험 구매자 · 공지 보내기 · 2단계 인증 · 지우기 · 입장 제한 · 웹 검색 비용 상한)은 켜도 운영자만
 *   6) 닫으면("0") 예전 그대로 — 모든 계정 × 문에서 그 전과 같은 답
 *   7) 운영 설정 — 환경값 없이도 켜짐(코드 기본값) · wrangler.jsonc 가 닫지 않고 폰 안 브라우저 스위치가 켜져 있고, 스위치 이름을 읽는 곳은 한 곳
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").join("\n     ") : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
/** 주석 · import 문을 지운 코드 — 문을 세는 바탕. 문자열 안의 '/*' · '//' 에 속지 않게 TypeScript 구문 트리로 주석 자리를 찾는다 */
function codeOf(source: string, file = "x.tsx"): string {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const cut: Array<[number, number]> = [];
  const seen = new Set<number>();
  const visit = (node: ts.Node) => {
    for (const child of node.getChildren(tree)) {
      const at = child.getFullStart();
      if (!seen.has(at)) { seen.add(at); for (const range of ts.getLeadingCommentRanges(source, at) ?? []) cut.push([range.pos, range.end]); }
      if (ts.isImportDeclaration(child)) { cut.push([child.getStart(tree), child.getEnd()]); continue; }
      visit(child);
    }
  };
  visit(tree);
  for (const range of ts.getLeadingCommentRanges(source, tree.endOfFileToken.getFullStart()) ?? []) cut.push([range.pos, range.end]);
  let out = "", from = 0;
  for (const [start, end] of cut.sort((x, y) => x[0] - y[0])) { if (start < from) continue; out += source.slice(from, start); from = end; }
  return out + source.slice(from);
}

/** 문을 세는 낱말 — lib/access/feature-gates.ts 머리말과 같다 */
const TOKENS = {
  see: /seesOperatorFeatures(?:ByEmail)?\b|\.sees\b|openAllToSignedIn\(|agentAccess\((?:(?!"limit")[^)])*\)/g,
  operator: /isEditorPreviewAccount\(|agentDeps\.isOperator\(|\b(?:gate|checked)\.operator\b|agentAccess\([^)]*"limit"\)/g,
  wired: /\bdeps\.isOperator\(/g,
} as const;
function countIn(path: string) {
  const code = codeOf(read(path), path);
  return { see: (code.match(TOKENS.see) ?? []).length, operator: (code.match(TOKENS.operator) ?? []).length, wired: (code.match(TOKENS.wired) ?? []).length };
}
function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      const path = `${dir}/${name}`;
      if (statSync(join(ROOT, path)).isDirectory()) { if (name !== "node_modules" && !name.startsWith(".")) walk(path); }
      else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(path);
    }
  };
  for (const dir of ["lib", "app", "components"]) walk(dir);
  out.push("middleware.ts");
  return out.sort();
}

const OPERATOR_EMAIL = "op@example.com";
process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS = OPERATOR_EMAIL;
const OPERATOR: TalkIdentity = { userId: "user-op", email: OPERATOR_EMAIL, ownerHash: "hash-op" };
const CUSTOMER: TalkIdentity = { userId: "user-c", email: "someone@example.com", ownerHash: "hash-c" };
const NO_EMAIL: TalkIdentity = { userId: "user-n", email: null, ownerHash: "hash-n" };
const PEOPLE = [OPERATOR, CUSTOMER, NO_EMAIL];
const isOperator = (email: string | null) => isEditorPreviewAccount(email);
const ON = { [OPEN_ALL_ENV]: "1" };
/** 켜짐 — 기본(환경값 없음)이 켜짐이다. 정확히 "0"(앞뒤 빈칸 무시)만 닫는다 */
const ON_VALUES = [ON, {}, { [OPEN_ALL_ENV]: "" }, { [OPEN_ALL_ENV]: "true" }, { [OPEN_ALL_ENV]: " 1" }, { [OPEN_ALL_ENV]: "01" }];
const OFF_VALUES = [{ [OPEN_ALL_ENV]: "0" }, { [OPEN_ALL_ENV]: " 0 " }];
const SCOPES: AgentScope[] = ["remote", "operator", "schedule", "limit"];

/** 이 PR 전의 대행 문(기준) — 꺼져 있을 때 답이 이것과 같아야 한다 */
function agentAccessBefore(email: string | null, env: Record<string, string | undefined>, scope: AgentScope): boolean {
  if (isOperator(email)) return true;
  if (scope === "schedule") return env.AGENT_SCHEDULE_OPEN_TO_ALL === "1";
  return scope === "remote" && env.AGENT_OPEN_TO_ALL === "1";
}

async function main() {
  await rule("1) 판단은 한 곳 — 운영자 또는 스위치(기본 켜짐 · 정확히 \"0\" 만 닫힘) · 로그인 전은 늘 아님 · 운영자 목록 자체는 그대로", () => {
    assert.equal(OPEN_ALL_ENV, "OPEN_ALL_TO_SIGNED_IN");
    for (const env of ON_VALUES) assert.equal(openAllToSignedIn(env), true, `켜짐이어야 한다: ${JSON.stringify(env)}`);
    for (const env of OFF_VALUES) assert.equal(openAllToSignedIn(env), false, `닫힘이어야 한다: ${JSON.stringify(env)}`);
    for (const env of [ON, ...OFF_VALUES]) {
      assert.equal(seesOperatorFeatures(null, env), false, "로그인 전은 늘 아님");
      assert.equal(seesOperatorFeatures(undefined, env), false, "로그인 전은 늘 아님");
      assert.equal(seesOperatorFeatures(OPERATOR, env), true, "운영자는 늘");
    }
    assert.equal(seesOperatorFeatures(CUSTOMER, ON), true, "켜지면 로그인한 손님도");
    assert.equal(seesOperatorFeatures(NO_EMAIL, ON), true, "이메일 없이 로그인한 계정도");
    assert.equal(isEditorPreviewAccount(CUSTOMER.email), false, "운영자 목록 자체는 스위치를 모른다((나) 문이 부르는 판단)");
    const saved = process.env[OPEN_ALL_ENV];
    try {
      process.env[OPEN_ALL_ENV] = "1";
      assert.equal(seesOperatorFeaturesByEmail(CUSTOMER.email), true, "이메일만 넘기는 자리도 같은 판단");
      assert.equal(isEditorPreviewAccount(CUSTOMER.email), false);
      delete process.env[OPEN_ALL_ENV];
      assert.equal(seesOperatorFeaturesByEmail(CUSTOMER.email), true, "환경값이 없어도(코드 기본값) 열린다");
      process.env[OPEN_ALL_ENV] = "0";
      assert.equal(seesOperatorFeaturesByEmail(CUSTOMER.email), false, "\"0\" 으로 닫으면 운영자만");
      assert.equal(seesOperatorFeaturesByEmail(OPERATOR.email), true);
    } finally { if (saved === undefined) delete process.env[OPEN_ALL_ENV]; else process.env[OPEN_ALL_ENV] = saved; }
  });

  await rule("2) 대화 문 — 켜지면 손님도 대화 · 기억 · 첫 화면(sees) · 진짜 운영자 값은 그대로지만 하루 한도는 운영자 값 하나", () => {
    const env = { TALK_ENABLED: "1", TALK_MEMORY_ENABLED: "1", ...ON };
    const customer = talkGate(CUSTOMER, { env, isOperator });
    assert.ok(customer.ok, "켜지면 손님도 대화 문을 지난다");
    if (!customer.ok) return;
    assert.equal(customer.operator, false, "진짜 운영자 값은 그대로");
    assert.equal(customer.sees, true, "운영자에게만 보이던 기능을 본다");
    assert.ok(talkMemoryGate(CUSTOMER, { env, isOperator }).ok, "기억 문도");
    assert.deepEqual(talkEntryOf(customer), { open: true, home: true }, "앱 첫 화면도 대화");
    const limitEnv = { ...env, TALK_DAILY_TURN_LIMIT: "200", TALK_CUSTOMER_DAILY_TURNS: "30" };
    assert.equal(talkTurnLimitFor(customer.operator, limitEnv), talkDailyTurnLimit(limitEnv), "하루 말 수는 운영자 값 하나(2026-12-06 \"그냥 오픈\")");
    assert.equal(talkTurnLimitFor(customer.operator, { ...limitEnv, [OPEN_ALL_ENV]: "0" }), talkCustomerDailyTurnLimit(limitEnv), "닫으면 손님 한도");
    // 기능마다 둔 스위치는 그대로 — 모두에게 열기는 '누구인가'만 바꾼다
    assert.equal(appLockOn(customer.sees, { APP_LOCK_ENABLED: "1" }), true);
    assert.equal(appLockOn(customer.sees, {}), false, "기능 스위치가 꺼져 있으면 그대로 꺼짐");
    assert.equal(peopleIdeasFor(customer.sees, { PEOPLE_IDEAS_ENABLED: "1" }), true);
    assert.equal(restCardsOn(customer.sees, { TALK_CARDS_REST_ENABLED: "1" }), true);
    assert.equal(restCardsOn(customer.sees, {}), false);
    assert.equal(talkExtrasOn(customer.sees, {}), true);
    // 모두에게 열기를 닫고 TALK_OPEN_TO_ALL 만 켜면 대화만 열린다(전과 같다)
    const talkOnly = talkGate(CUSTOMER, { env: { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1", [OPEN_ALL_ENV]: "0" }, isOperator });
    assert.ok(talkOnly.ok && talkOnly.sees === false && talkOnly.operator === false, "대화만 연 스위치는 다른 문을 열지 않는다");
    // 대화가 꺼져 있으면(비상 끄기) 켜도 닫힘
    assert.equal(talkGate(CUSTOMER, { env: ON, isOperator }).ok, false, "TALK_ENABLED 가 없으면 아무도 못 쓴다");
    assert.equal(talkGate(null, { env, isOperator }).ok, false, "로그인 전은 그대로 로그인 안내");
  });

  await rule("3) 대행 문 — 켜지면 대행 · 연결하기 · 금고 · 본인확인 · 폰 안 브라우저 · 예약 실행 · 더 큰 하루 상한(limit)까지 손님에게", () => {
    for (const env of [ON, {}]) {
      const deps = { env, isOperator };
      for (const scope of SCOPES) {
        assert.equal(agentAccess(CUSTOMER.email, deps, scope), true, `${scope} 문이 손님에게 열린다 ${JSON.stringify(env)}`);
        assert.equal(agentAccess(NO_EMAIL.email, deps, scope), true, `${scope} 문이 이메일 없는 계정에게도`);
      }
    }
    assert.equal(agentAccess(OPERATOR.email, { env: ON, isOperator }, "limit"), true);
    const closed = { [OPEN_ALL_ENV]: "0" };
    assert.equal(agentAccess(CUSTOMER.email, { env: { AGENT_OPEN_TO_ALL: "1", AGENT_SCHEDULE_OPEN_TO_ALL: "1", AGENT_OPERATOR_DAILY_RUN_LIMIT: "200", ...closed }, isOperator }, "limit"), false, "닫으면 더 큰 하루 상한은 다른 스위치로 열리지 않는다");
    // 폰 안 브라우저(기기 안 브라우저) — 대화 쪽 문과 작업 시작 쪽 문이 둘 다 열린다. 스위치가 꺼져 있으면 그대로 닫힘
    const deviceEnv = { DEVICE_BROWSER_ENABLED: "1" };
    assert.equal(talkDeviceBrowser({ remote: true, asked: true, operator: seesOperatorFeatures(CUSTOMER, ON), env: deviceEnv }), true, "대화에서 폰 안 브라우저를 손님에게");
    assert.equal(talkDeviceBrowser({ remote: true, asked: true, operator: seesOperatorFeatures(CUSTOMER, { [OPEN_ALL_ENV]: "0" }), env: deviceEnv }), false, "닫으면 운영자만");
    assert.equal(talkDeviceBrowser({ remote: true, asked: true, operator: seesOperatorFeatures(CUSTOMER, ON), env: {} }), false, "폰 안 브라우저 스위치가 꺼져 있으면 닫힘");
    assert.equal(talkDeviceBrowser({ remote: true, asked: false, operator: true, env: deviceEnv }), false, "앱이 '부품 있음'을 알리지 않으면 닫힘");
    const service = codeOf(read("lib/agent/remote/service.ts"), "service.ts");
    assert.match(service, /const pass = await gate\(identity, deps, input\.kind === "connect" \|\| input\.where !== undefined \? "operator" : "remote"\);/, "작업 시작의 where:device 는 operator 문(모두에게 열기로 열림)");
    assert.match(service, /if \(device && !deviceBrowserEnabled\(deps\.env\)\) return NOT_OPEN\(\);/, "폰 안 브라우저 스위치는 그대로 본다");
    assert.match(service, /function startLimit\([^)]*\)[^{]*\{[\s\S]*?agentAccess\(identity\.email, deps, "limit"\)/, "하루 시작 상한은 limit 문");
    assert.equal((service.match(/agentAccess\([^)]*"limit"\)/g) ?? []).length, 1, "limit 문을 쓰는 곳은 상한 한 곳");
    // lib/agent 의 서비스 문은 모두 agentAccess(…, "operator") 한 곳을 지난다 — 넘겨받은 운영자 값을 직접 보지 않는다
    for (const file of ["lib/agent/connection-settings-api.ts", "lib/agent/vault-log-api.ts", "lib/agent/vault-access.ts", "lib/agent/vault-phone/service.ts", "lib/agent/vault-phone/transfer.ts"]) {
      const code = codeOf(read(file));
      assert.match(code, /agentAccess\(identity\.email, deps, "operator"\)/, `${file}: 대행 문을 지난다`);
      assert.ok(!/deps\.isOperator\(/.test(code), `${file}: 넘겨받은 운영자 값을 직접 보지 않는다`);
    }
  });

  await rule("4) 표 하나 — 모든 운영자 문이 (가)/(나)로 적혀 있고, 표에 없는 새 문 · 수가 달라진 문이 없다", () => {
    const rows = new Map(FEATURE_GATES.map((row) => [row.file, row]));
    assert.equal(rows.size, FEATURE_GATES.length, "한 파일은 한 줄");
    const problems: string[] = [];
    for (const file of sourceFiles()) {
      if (file === "lib/access/feature-gates.ts") continue;
      const count = countIn(file);
      const row = rows.get(file);
      if (!row) { if (count.see + count.operator + count.wired) problems.push(`${file}: 표에 없는 문 ${JSON.stringify(count)} — lib/access/feature-gates.ts 에 (가)/(나)를 적는다`); continue; }
      const want = { see: row.see, operator: row.operator, wired: row.wired ?? 0 };
      if (JSON.stringify(want) !== JSON.stringify(count)) problems.push(`${file}: 표 ${JSON.stringify(want)} ≠ 코드 ${JSON.stringify(count)} — 새로 생긴 문을 (가)/(나)로 적는다`);
    }
    for (const row of FEATURE_GATES) {
      if (!existsSync(join(ROOT, row.file))) problems.push(`${row.file}: 없는 파일`);
      if (row.see + row.operator + (row.wired ?? 0) === 0) problems.push(`${row.file}: 문이 없는 줄`);
      if (row.see > 0 && !row.open.length) problems.push(`${row.file}: (가) 문이 있는데 여는 것을 적지 않았다`);
      if (row.operator > 0 && !row.keep.length) problems.push(`${row.file}: (나) 문이 있는데 남기는 것을 적지 않았다`);
      if (row.wired) {
        if (!row.wiredBy?.length) { problems.push(`${row.file}: 넘겨받는 문인데 넘겨주는 쪽이 없다`); continue; }
        for (const by of row.wiredBy) {
          if (!existsSync(join(ROOT, by))) { problems.push(`${row.file}: 넘겨주는 쪽 ${by} 가 없다`); continue; }
          const code = codeOf(read(by), by);
          // 넘겨받은 값으로만 여닫는 서비스는 넘겨주는 쪽이 같은 판단(seesOperatorFeaturesByEmail)을 넘긴다.
          // 문 안에서 스위치를 보는 곳(대화 문 · 대행 문)은 진짜 운영자를 넘겨받는다 — 같은 판단을 넘기면 한도 · 지우기까지 열린다
          if (row.see === 0 && !/isOperator: seesOperatorFeaturesByEmail\b/.test(code)) problems.push(`${row.file}: ${by} 가 같은 판단을 넘기지 않는다`);
          if (row.see > 0 && (!/openAllToSignedIn\(/.test(codeOf(read(row.file), row.file)) || /isOperator: seesOperatorFeaturesByEmail\b/.test(code) || !/isOperator: /.test(code))) problems.push(`${row.file}: 문 안에서 스위치를 보고 ${by} 는 진짜 운영자를 넘겨야 한다`);
        }
      }
    }
    // 대화 문 · 기억 문에 넘기는 운영자 값은 어디서나 진짜 운영자(agentDeps.isOperator) — 그래야 gate.operator(한도 · 지우기)가 열리지 않는다
    for (const file of sourceFiles()) {
      const code = codeOf(read(file), file);
      for (const match of code.matchAll(/\btalk(?:Memory)?Gate\((?:(?!\);)[\s\S])*?isOperator: ([\w.]+)/g)) {
        if (match[1] !== "agentDeps.isOperator") problems.push(`${file}: 대화 문에 진짜 운영자가 아닌 값(${match[1]})을 넘긴다`);
      }
    }
    assert.deepEqual(problems, []);
  });

  await rule("5) (나)는 닫힌 채 — 결제 없이 쓰기 · 시험 구매자 · 공지 보내기 · 2단계 인증 · 지우기 · 입장 제한 · 웹 검색 비용 상한은 켜도 운영자만", () => {
    const saved = process.env[OPEN_ALL_ENV];
    try {
      process.env[OPEN_ALL_ENV] = "1";
      assert.equal(sandboxPurchaseAllowed(CUSTOMER.email, { IAP_SANDBOX_ALLOWED_EMAILS: "" }), false, "시험 구매자는 운영자 목록만");
      assert.equal(sandboxPurchaseAllowed(OPERATOR.email, { IAP_SANDBOX_ALLOWED_EMAILS: "" }), true);
    } finally { if (saved === undefined) delete process.env[OPEN_ALL_ENV]; else process.env[OPEN_ALL_ENV] = saved; }
    const KEEP = ["lib/plan-builder/access.ts", "lib/project-ai-access.ts", "app/api/uploads/route.ts", "lib/payments/iap-orders.ts", "lib/push/notice-routes.ts", "lib/account-auth.ts", "lib/account-protection-server.ts", "app/api/account/erase-options/route.ts", "app/api/entry/route.ts", "app/plan/my/protection/page.tsx", "app/plan/my/protection/two-factor/page.tsx", "app/plan/my/protection/devices/page.tsx"];
    for (const file of KEEP) {
      const count = countIn(file);
      assert.equal(count.see, 0, `${file}: (나) 파일에 여는 판단이 있다`);
      assert.ok(count.operator > 0, `${file}: 운영자 판단이 없다`);
      const row = FEATURE_GATES.find((item) => item.file === file);
      assert.ok(row && row.open.length === 0 && row.keep.length > 0, `${file}: 표에 (나)로만 적혀야 한다`);
    }
    // 대화 · 놀이 · 사용량의 하루 한도 — 부르는 곳은 진짜 운영자 값을 넘기고, 표(lib/account-limits.ts)가 모두에게 열기를 보고 운영자 값 하나로 준다(scripts/open-to-all.test.ts)
    assert.match(codeOf(read("lib/talk/service.ts")), /accountLimit\("talk-turns", gate\.operator, deps\.env\)/);
    assert.match(codeOf(read("lib/account-limits.ts")), /row\.limit\(operator \|\| openAllToSignedIn\(env\), env\)/, "한도는 표 한 곳에서 하나로");
    assert.match(codeOf(read("app/plan/my/page.tsx")), /readTalkUsage\(identity\.userId, \{ operator: gate\.operator \}\)/);
    assert.match(codeOf(read("app/plan/my/page.tsx")), /gate\.operator && accountProtectionEnabled\(\)/, "2단계 인증 줄은 운영자만");
    assert.match(codeOf(read("lib/play/api.ts")), /accountLimit\("talk-turns", agentDeps\.isOperator\(who\.email\)\)/);
    const talk = codeOf(read("app/api/talk/route.ts"));
    assert.match(talk, /entryDecision\(\{ userId: who\.userId, operator: agentDeps\.isOperator\(who\.email\)/, "입장 제한은 운영자만 통과");
    assert.match(talk, /const operator = agentDeps\.isOperator\(identity\.email\);\s*const searchMeter = !operator && talkWebSearchOpen\(sees\)/, "웹 검색 상한은 손님에게 그대로");
  });

  await rule("6) 닫으면(\"0\") 예전 그대로 — 모든 계정 × 문에서 그 전과 같은 답", () => {
    const closed = { [OPEN_ALL_ENV]: "0" };
    const envs = [...OFF_VALUES, { AGENT_OPEN_TO_ALL: "1", ...closed }, { AGENT_SCHEDULE_OPEN_TO_ALL: "1", ...closed }, { AGENT_OPEN_TO_ALL: "1", AGENT_SCHEDULE_OPEN_TO_ALL: "1", ...closed }];
    for (const env of envs) {
      for (const who of PEOPLE) {
        assert.equal(seesOperatorFeatures(who, env), isOperator(who.email), `${who.userId} ${JSON.stringify(env)}: 보이는 것 = 운영자`);
        for (const scope of SCOPES) assert.equal(agentAccess(who.email, { env, isOperator }, scope), agentAccessBefore(who.email, env, scope), `${who.userId} ${scope} ${JSON.stringify(env)}`);
        for (const talkOpen of [{}, { TALK_OPEN_TO_ALL: "1" }]) {
          const gate = talkGate(who, { env: { TALK_ENABLED: "1", ...talkOpen, ...env }, isOperator });
          assert.equal(gate.ok, isOperator(who.email) || "TALK_OPEN_TO_ALL" in talkOpen, "대화 문은 전과 같다");
          // 꺼져 있으면 sees = operator — sees 를 읽는 모든 (가) 문(첫 화면 포함)이 전과 같은 값을 받는다
          if (gate.ok) assert.equal(gate.sees, gate.operator, "꺼져 있으면 sees = operator");
        }
      }
    }
  });

  await rule("7) 운영 설정 — 환경값 없이도 켜짐(코드 기본값) · wrangler.jsonc 가 닫지 않음 · 폰 안 브라우저 켜짐 · 스위치 이름을 읽는 곳은 한 곳", () => {
    const vars = (JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "")) as { vars: Record<string, string> }).vars;
    assert.equal(openAllToSignedIn({}), true, "환경값이 없어도 켜짐");
    assert.equal(openAllToSignedIn({ ...vars }), true, "wrangler.jsonc vars 가 모두에게 열기를 닫지 않는다");
    assert.equal(vars.DEVICE_BROWSER_ENABLED, "1", "wrangler.jsonc vars 에 폰 안 브라우저");
    assert.equal(talkTurnLimitFor(false, { ...vars }), talkDailyTurnLimit({ ...vars }), "운영 설정에서 운영자가 아닌 계정도 운영자 대화 한도");
    assert.equal(dailyRunLimit({ ...vars, [OPEN_ALL_ENV]: undefined }), dailyRunLimit({ ...vars }), "맡긴 일 하루 상한은 스위치와 무관");
    const readers = sourceFiles().filter((file) => /OPEN_ALL_TO_SIGNED_IN|OPEN_ALL_ENV\]/.test(codeOf(read(file))));
    assert.deepEqual(readers, ["lib/landing/editor-preview.ts"], "스위치 이름을 읽는 곳은 한 곳");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nopen-all-signed-in: 한 판단 · 대화 문 · 대행 문 · 표 하나 · (나) 닫힘 · 꺼지면 무변화 · 운영 설정 — 통과");
}

void main().catch((error) => { console.error(error); process.exit(1); });
