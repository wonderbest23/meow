import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { displayValue, VAULT_LABEL } from "../lib/agent/fill";
import { AGENT_RECIPES } from "../lib/agent/recipes";
import { taskFields, taskRows } from "../lib/agent/task-fields";
import type { AgentVault } from "../lib/agent/types";
import { autoVault, withTyped } from "../lib/agent/vault";

/*
 * 규칙: 대화의 작업 카드와 그 카드의 [넣을 내용 보기] 시트에서 같은 칸은 같은 값이다(글 · '짐작' 표시까지).
 * 2026-12-07 손님 계정 375px 누르기: 사업자등록 카드의 상호는 '동네반찬가게', 시트의 '상호(단체명)'은 '단골 고객 기준의 합성'(계획서 제목).
 *   까닭: 카드는 만들 때 계산한 줄을 기록에 굳혀 그렸고, 시트는 지금 사업으로 다시 계산했다(그 사이 사업 방향 정리가 이름을 바꿈).
 *   '짐작' 표시도 카드만 '손님이 정하지 않은 이름'을 짐작으로 봤다(시트는 아니었다).
 * 그래서 두 곳은 한 함수(lib/agent/task-fields.ts taskFields → 카드 줄 taskRows)에서만 값을 얻고, 화면의 카드는 시트와 같은 사업(useAgentPlan)으로 그 함수를 다시 부른다.
 * 칸: 열린 일(값 칸이 있는 것) × 사업 4(이름 짐작 · 손님이 정한 이름 · 손님이 시트에서 고친 값 · 카드 뒤에 이름이 바뀜) — 카드 줄마다 시트의 같은 칸과 글 · 짐작이 같다
 *     + 구조: 카드 줄 · 시트 칸 · 옛 채팅 요약을 그리는 곳이 모두 그 한 함수를 쓰고, 다른 곳에서 줄을 따로 만들지 않는다
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");

const TODAY = "2026-12-07";
const coachOf = (name: string, nameConfirmed: boolean) => ({ state: { version: "test", revision: 1, stage: "startup", depth: "quick", messages: [], ready: true, suggestions: [], business: { name, nameConfirmed, description: "동네 반찬가게", role: "", industry: "카페 · 음식점", region: "", stage: "" }, fields: [{ key: "offer", value: "수제 반찬 세트", basis: "user", quote: "", messageId: "" }] } });
const planOf = (title: string, name: string, nameConfirmed: boolean) => ({ id: "p1", title, answers: { __business_coach: coachOf(name, nameConfirmed) } as Record<string, Record<string, unknown>> });

/** 카드 줄마다 시트의 같은 칸(같은 열쇠)을 찾아 글 · 짐작을 맞춘다 */
function mismatches(rows: ReturnType<typeof taskRows>, sheet: ReturnType<typeof taskFields>): string[] {
  const out: string[] = [];
  for (const row of rows) {
    const field = sheet.find((item) => item.vaultKey && VAULT_LABEL[item.vaultKey] === row.label);
    if (!field) { out.push(`${row.label}: 시트에 같은 칸이 없어요`); continue; }
    if (displayValue(field) !== row.value) out.push(`${row.label}: 카드 '${row.value}' ≠ 시트 '${displayValue(field)}'`);
    if ((field.basis === "guess") !== (row.guess === true)) out.push(`${row.label}: 카드 짐작 ${row.guess === true} ≠ 시트 짐작 ${field.basis === "guess"}`);
  }
  return out;
}

const OPEN = AGENT_RECIPES.filter((recipe) => recipe.status === "ready" && recipe.fields.some((field) => field.vaultKey && !field.customerOnly));

rule("열린 일 × 사업 4 — 카드 줄과 시트 칸은 같은 값 · 같은 짐작", () => {
  assert.ok(OPEN.some((recipe) => recipe.id === "biz-registration"), "사업자등록이 열린 일이 아니에요");
  const typed: AgentVault = { bizName: "골목반찬", openDate: "2027-01-05" };
  const cases = [
    { name: "이름 짐작(서비스가 지은 이름)", plan: planOf("동네반찬가게", "동네반찬가게", false), typed: {} },
    { name: "손님이 정한 이름", plan: planOf("망원 골목반찬", "망원 골목반찬", true), typed: {} },
    { name: "손님이 시트에서 고친 값", plan: planOf("동네반찬가게", "동네반찬가게", false), typed },
    { name: "카드 뒤에 이름이 바뀜(사업 방향 정리)", plan: planOf("단골 고객 기준의 합성", "단골 고객 기준의 합성", false), typed: {} },
  ];
  const bad: string[] = [];
  for (const recipe of OPEN) for (const item of cases) {
    const filled = withTyped(autoVault(item.plan, TODAY), item.typed);
    const sheet = taskFields(recipe, item.plan, filled);
    const rows = taskRows(sheet);
    if (recipe.id === "biz-registration") assert.ok(rows.some((row) => row.label === "상호"), "사업자등록 카드에 상호 줄이 없어요");
    bad.push(...mismatches(rows, sheet).map((line) => `${recipe.id} · ${item.name} · ${line}`));
  }
  assert.deepEqual(bad, []);
  // 짐작 규칙은 한 곳 — 정하지 않은 이름은 짐작, 정한 이름 · 고친 이름은 짐작이 아니다(카드 · 시트 둘 다)
  const reg = OPEN.find((recipe) => recipe.id === "biz-registration")!;
  const nameRow = (plan: ReturnType<typeof planOf>, t: AgentVault = {}) => taskRows(taskFields(reg, plan, withTyped(autoVault(plan, TODAY), t))).find((row) => row.label === "상호");
  assert.equal(nameRow(planOf("동네반찬가게", "동네반찬가게", false))?.guess, true);
  assert.equal(nameRow(planOf("망원 골목반찬", "망원 골목반찬", true))?.guess, undefined);
  assert.equal(nameRow(planOf("동네반찬가게", "동네반찬가게", false), { bizName: "골목반찬" })?.value, "골목반찬");
  assert.equal(nameRow(planOf("동네반찬가게", "동네반찬가게", false), { bizName: "골목반찬" })?.guess, undefined, "손님이 고친 이름은 짐작이 아니다");
});

rule("카드를 낸 뒤 사업이 바뀌면 — 화면의 카드는 굳힌 줄이 아니라 지금 사업으로 다시 읽어 시트와 같다", () => {
  const reg = OPEN.find((recipe) => recipe.id === "biz-registration")!;
  const before = planOf("동네반찬가게", "동네반찬가게", false), after = planOf("단골 고객 기준의 합성", "단골 고객 기준의 합성", false);
  const stored = taskRows(taskFields(reg, before, autoVault(before, TODAY)));
  const sheetNow = taskFields(reg, after, autoVault(after, TODAY));
  assert.notDeepEqual(mismatches(stored, sheetNow), [], "굳힌 줄은 바뀐 사업과 어긋난다(2026-12-07 그 일)");
  assert.deepEqual(mismatches(taskRows(sheetNow), sheetNow), [], "다시 읽은 줄은 시트와 같다");
  // 화면: 열린 카드는 useTaskRows(시트와 같은 useAgentPlan · 같은 함수)로 그리고, 굳힌 card.rows 는 못 읽을 때의 대신 값으로만
  const cards = code(read("app/plan/talk/TalkCards.tsx"));
  const live = cards.slice(cards.indexOf("function LiveTaskRows"));
  assert.match(live, /const rows = useTaskRows\(card\.planId, card\.recipeId, card\.rows\);/, "카드가 시트와 같은 곳에서 줄을 읽지 않아요");
  const valuesCard = cards.slice(cards.indexOf("function ValuesCard("), cards.indexOf("function LiveTaskRows"));
  assert.match(valuesCard, /<LiveTaskRows card=\{card\} \/>/, "열린 값 요약 카드가 다시 읽은 줄을 그리지 않아요");
  assert.ok(!/card\.rows\.(?:map|length)/.test(cards), "카드가 기록에 굳힌 줄(card.rows)을 그대로 그려요");
  const hook = code(read("app/plan/agent/use-task-rows.ts"));
  assert.match(hook, /useAgentPlan\(planId, \{ readOnly: true \}\)/, "카드 줄이 시트와 같은 사업(useAgentPlan)을 읽지 않아요");
  assert.match(hook, /taskRows\(taskFields\(recipe, plan, meta\)\)/, "카드 줄이 시트와 같은 함수를 쓰지 않아요");
  const sheet = code(read("app/plan/agent/AgentTask.tsx"));
  assert.match(sheet, /useAgentPlan\(\)/); assert.match(sheet, /const fields = taskFields\(recipe, plan, meta\);/, "시트 칸이 한 함수(taskFields)를 쓰지 않아요");
});

rule("구조 — 줄을 만드는 곳은 한 곳(lib/agent/task-fields.ts)뿐", () => {
  assert.match(code(read("lib/talk/tools.ts")), /const rows = taskRows\(taskFields\(recipe, plan, autoVault\(plan, today\)\)\);/, "서버 카드가 한 함수를 쓰지 않아요");
  assert.match(code(read("app/plan/agent/AgentSummary.tsx")), /useTaskRows\(planId, recipeId\)/, "옛 채팅 요약이 한 함수를 쓰지 않아요");
  // 핵심 줄 고르기(keyFields) · 이름 짐작(nameConfirmed)을 다른 화면 · 서버 코드가 따로 하지 않는다
  const files: string[] = [];
  const walk = (dir: string) => { for (const name of readdirSync(join(ROOT, dir))) { if (name === "node_modules" || name.startsWith(".")) continue; const path = join(dir, name); if (statSync(join(ROOT, path)).isDirectory()) walk(path); else if (/\.tsx?$/.test(name)) files.push(path); } };
  for (const dir of ["app", "components", "lib"]) walk(dir);
  const own = new Set(["lib/agent/task-fields.ts", "lib/agent/fill.ts"]);
  const strays = files.filter((path) => !own.has(relative(ROOT, join(ROOT, path))) && /\bkeyFields\(/.test(code(read(path))));
  assert.deepEqual(strays, [], "카드 줄을 따로 고르는 곳이 있어요");
});

if (failures.length) { console.log(`${failures.length} rule(s) failed`); process.exitCode = 1; }
else console.log("rule-card-sheet-same-values: all rules passed");
