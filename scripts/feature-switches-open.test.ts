import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { FEATURE_GATES } from "../lib/access/feature-gates";
import { FEATURE_SWITCHES, NOT_SWITCHES, OPERATOR_ONLY, type SwitchState } from "../ops/feature-switches";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";

/*
 * 막아 둔 손님 기능이 없게 — 사장님 "왜 운영자계정에만 열려있는게 있는거야? 지금 전부 사용자한테 다 풀어" · "막고있던 모든기능을 다 열어"(2026-12-08).
 * 규칙(매 PR):
 *   1) 스위치 한 표 — 코드가 읽는 '…_ENABLED · …_OPEN · …_OPEN_TO_ALL' 이름은 모두 ops/feature-switches.ts 에 있다(새 스위치가 몰래 꺼진 채 생기지 않게)
 *   2) on 이면 운영 설정(wrangler.jsonc vars)에 켜져 있고, 운영 설정이 켠 스위치는 표에서도 on — 표와 운영이 어긋나지 않는다
 *   3) 꺼 둔 것은 까닭이 있다 — secret 은 비밀값 이름, 나머지는 한 줄 까닭. secret 인 스위치는 운영 설정에도 없다(켜서 '준비 중'만 보이게 하지 않는다)
 *   4) on 인 스위치가 요구하는 DB 표(lib/schema-readiness.ts onlyWhen)는 마이그레이션 파일이 저장소에 있다
 *   5) 운영자 조건은 허용 목록에만 — lib/access/feature-gates.ts 에서 운영자 문(operator)이 남은 파일은 모두 관리 · 결제 · 보안 · 한도 · 입장 · 미리보기 까닭이 붙어 있다
 *   6) 손님 기능 화면 · 길에서 진짜 운영자 판단(isEditorPreviewAccount)을 직접 부르는 파일은 허용 목록뿐
 * 실제 AI 0원 · 운영 접속 없음.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").join("\n     ") : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const vars = (JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "")) as { vars: Record<string, string> }).vars;
const truthy = (value: string | undefined) => value === "1" || value === "true";
/** 주석을 뺀 코드(줄 주석 · 덩어리 주석) — 주석에 적힌 이름은 스위치가 아니다 */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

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
  for (const file of ["middleware.ts", "cloudflare-worker.ts"]) if (existsSync(join(ROOT, file))) out.push(file);
  return out;
}

const SWITCH_NAME = /["'`]([A-Z][A-Z0-9_]*_(?:ENABLED|OPEN|OPEN_TO_ALL))["'`]/g;
const byEnv = new Map(FEATURE_SWITCHES.map((row) => [row.env, row]));

async function main() {
  await rule("1) 스위치 한 표 — 코드의 모든 …_ENABLED · …_OPEN · …_OPEN_TO_ALL 이름이 표에 있다", () => {
    const seen = new Map<string, string>();
    for (const file of sourceFiles()) for (const match of code(read(file)).matchAll(SWITCH_NAME)) if (!seen.has(match[1])) seen.set(match[1], file);
    const missing = [...seen].filter(([name]) => !byEnv.has(name) && !(NOT_SWITCHES as readonly string[]).includes(name));
    assert.deepEqual(missing.map(([name, file]) => `${name} (${file})`), [], "새 스위치 — ops/feature-switches.ts 에 on 인지, 아니면 왜 꺼 두는지 적는다");
    assert.equal(new Set(FEATURE_SWITCHES.map((row) => row.env)).size, FEATURE_SWITCHES.length, "같은 스위치가 두 번");
  });

  await rule("2) on 이면 운영 설정에 켜져 있고, 운영 설정이 켠 스위치는 표에서도 on", () => {
    const offInProd = FEATURE_SWITCHES.filter((row) => row.state === "on" && !truthy(vars[row.env])).map((row) => row.env);
    assert.deepEqual(offInProd, [], "표는 on 인데 wrangler.jsonc vars 에 \"1\" 이 없다");
    const onButNotTable = Object.entries(vars).filter(([name, value]) => /_(ENABLED|OPEN|OPEN_TO_ALL)$/.test(name) && truthy(value) && byEnv.get(name)?.state !== "on").map(([name]) => name);
    assert.deepEqual(onButNotTable, [], "운영에서 켰는데 표에는 on 이 아니다");
    for (const row of FEATURE_SWITCHES.filter((item) => item.state === "secret-on")) assert.equal(vars[row.env], undefined, `${row.env}: 비밀값으로 켠 것은 vars 에 같은 이름을 두지 않는다(배포 실패)`);
  });

  await rule("3) 꺼 둔 것은 까닭이 있다 — secret 은 비밀값 이름, 나머지는 한 줄. 꺼 둔 것은 운영 설정에서도 꺼져 있다", () => {
    const off: SwitchState[] = ["secret", "contract", "worker", "keep", "owner", "skeleton"];
    for (const row of FEATURE_SWITCHES) {
      if (row.state === "secret") assert.ok(row.secrets && row.secrets.length > 0, `${row.env}: 필요한 비밀값 이름`);
      else if (off.includes(row.state)) assert.ok(row.why && row.why.trim().length > 0, `${row.env}: 꺼 두는 까닭 한 줄`);
      if (off.includes(row.state)) assert.ok(!truthy(vars[row.env]), `${row.env}: 표는 꺼짐인데 운영에서 켜져 있다`);
      assert.ok(row.what.trim().length > 0, `${row.env}: 무엇인지`);
    }
  });

  await rule("4) on 인 스위치가 요구하는 DB 표는 마이그레이션 파일이 저장소에 있다", () => {
    const files = new Set(readdirSync(join(ROOT, "supabase/migrations")));
    for (const check of MIGRATION_CHECKS) {
      if (!check.onlyWhen || byEnv.get(check.onlyWhen.env)?.state !== "on") continue;
      assert.ok(files.has(check.file), `${check.onlyWhen.env} 가 켜졌는데 ${check.file} 이 없다`);
    }
  });

  await rule("5) 운영자 조건은 허용 목록에만 — 운영자 문이 남은 파일마다 관리 · 결제 · 보안 · 한도 · 입장 · 미리보기 까닭", () => {
    const keepers = FEATURE_GATES.filter((row) => row.operator > 0).map((row) => row.file);
    assert.deepEqual(keepers.filter((file) => !(file in OPERATOR_ONLY)), [], "손님 기능에 운영자 문이 새로 생겼다 — 모두에게 열기(sees)로 바꾸거나 까닭을 OPERATOR_ONLY 에 적는다");
    assert.deepEqual(Object.keys(OPERATOR_ONLY).filter((file) => !keepers.includes(file)), [], "허용 목록에 있는데 운영자 문이 없는 파일 — 목록에서 뺀다");
    for (const file of Object.keys(OPERATOR_ONLY)) assert.ok(existsSync(join(ROOT, file)), `${file} 이 없다`);
  });

  await rule("6) 진짜 운영자 판단(isEditorPreviewAccount)을 부르는 파일은 허용 목록 · 판단 파일 · 관리 화면뿐", () => {
    const allowed = (file: string) => file in OPERATOR_ONLY || file.startsWith("app/admin/") || file.startsWith("app/api/admin/") || file.startsWith("lib/admin/") || file.startsWith("app/dev/") || file.startsWith("app/api/dev/");
    const callers = sourceFiles().filter((file) => /isEditorPreviewAccount\(/.test(code(read(file))) && !allowed(file));
    assert.deepEqual(callers, [], "손님 기능이 진짜 운영자 판단을 직접 부른다 — seesOperatorFeatures(모두에게 열기)를 쓴다");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nfeature-switches-open: all rules passed");
}
main();
