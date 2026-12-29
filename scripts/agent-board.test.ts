import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { AGENT_RECIPES, recipeName } from "../lib/agent/recipes";
import { prepareFields, VAULT_LABEL } from "../lib/agent/fill";
import { agentBoardHref, agentTaskHref, LAUNCH_STEP_RECIPE, launchStepRecipe } from "../lib/agent/links";
import { cleanTyped, cleanTypedValue, typedKey, TYPED_MAX } from "../lib/agent/typed";
import { mergeVault, VAULT_INPUT } from "../lib/agent/vault";
import { supportChatPhoneHide } from "../components/support-chat-visibility";

/*
 * 실행판(/plan/agent) · 준비 화면(/plan/agent/[id]) 규칙 — 일(작업 설명서)이 몇 장으로 늘어도 화면이 지켜야 하는 것.
 * 1) 버튼 · 입력칸은 공통 부품(components/app-button · app-field)만 — 맨 <button> · <input> · <textarea> · <select> 가 없다
 * 2) 손님만 넣는 칸(개인 식별 정보)에는 입력칸을 그리지 않는다 — 받지도 저장하지도 않는다
 * 3) 실행판은 지금 되는 일(ready)만 이름 · 상태 한 줄로 싣는다. 준비 중(soon)인 일은 목록에 없다. 준비 중인 일에는 사이트를 여는 단추가 없다. 사이트 열기는 준비 화면 한 곳, 새 창 + rel noopener
 * 4) 화면은 서버 · AI 를 부르지 않는다(값 준비와 복사뿐). 손님이 넣은 값은 이 기기에만, 정해진 칸 · 모양만 남는다
 * 5) 손님이 읽는 글에 내부 말(레시피 · 금고 · vault)이 없고, 과세 유형을 추천하는 글이 없다(손님이 고른다)
 * 6) 모양: --app-* 토큰만(다크 테마), outline:none 없음, 아래 고정 막대는 휴대폰 안전 영역을 비운다, 글은 낱말 단위로 줄바꿈
 * 7) 들어가는 길: 시작 준비 할 일의 단계 → 열린(ready) 설명서만. 주소는 한 곳(lib/agent/links)에서 만든다
 * 8) 준비 화면은 입력 화면이 아니라 확인 화면 — 빈 입력칸을 늘어놓지 않는다(입력칸은 [고치기] · [넣기]를 누른 줄에만), 짐작한 값에는 '짐작' 표시,
 *    칸 이름 확인 여부(verified · '확인 필요')는 화면에 내보내지 않는다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const uncomment = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const DIR = "app/plan/agent";
const screens = [...readdirSync(new URL(`../${DIR}`, import.meta.url)), ...readdirSync(new URL(`../${DIR}/[id]`, import.meta.url)).map((name) => `[id]/${name}`)]
  .filter((name) => /\.tsx?$/.test(name)).map((name) => `${DIR}/${name}`);
assert.ok(screens.includes(`${DIR}/page.tsx`) && screens.includes(`${DIR}/[id]/page.tsx`), "실행판 · 준비 화면 주소가 있다");
const board = uncomment(read(`${DIR}/AgentBoard.tsx`));
const task = uncomment(read(`${DIR}/AgentTask.tsx`));

// 1) 공통 부품만
for (const path of screens) {
  const source = uncomment(read(path));
  assert.doesNotMatch(source, /<(?:button|input|textarea|select)\b/, `${path}: 맨 버튼 · 입력칸이 있다 — AppButton · TextField 로`);
  assert.doesNotMatch(source, /style=\{\{/, `${path}: 모양은 module CSS 로`);
}
assert.match(task, /import \{ AppButton \} from "[./]+components\/app-button";/, "준비 화면은 공통 버튼을 쓴다");
assert.match(task, /import \{ [^}]*\bTextField\b[^}]* \} from "[./]+components\/app-field";/, "준비 화면은 공통 입력칸을 쓴다");
assert.match(task, /<TextField\b/);
for (const [, tag] of task.matchAll(/<AppButton\b((?:[^<>]|\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})*)>/g)) {
  assert.match(tag, /\bvariant=/, `버튼 종류를 적는다: ${tag.slice(0, 80)}`);
  assert.doesNotMatch(tag, /size="(?:compact|mini)"/, "누르는 자리가 44px 밑인 크기는 쓰지 않는다");
}

// 2) 손님만 넣는 칸 — 입력칸으로 가는 길이 없다
const customerReturn = task.indexOf('if (field.state === "customer" || !field.vaultKey) return');
assert.ok(customerReturn > 0, "손님만 넣는 칸은 먼저 돌려보낸다");
const rowStart = task.indexOf("function FieldRow");
assert.ok(rowStart > 0 && rowStart < customerReturn);
assert.doesNotMatch(task.slice(rowStart, task.indexOf("\n", customerReturn)), /<ValueEditor|<TextField/, "손님만 넣는 칸을 돌려보내기 전에 입력칸을 그렸다");
assert.equal(task.split("<TextField").length - 1, 1, "입력칸은 ValueEditor 한 곳에서만 그린다");
assert.match(task, /function ValueEditor\(\{ vaultKey,[^)]*\}: \{ vaultKey: VaultKey;/, "입력칸은 '내 사업 정보' 칸(VaultKey)에만 붙는다");
for (const recipe of AGENT_RECIPES) for (const field of prepareFields(recipe, {})) {
  if (field.state === "customer") assert.equal(field.vaultKey, undefined, `${recipe.id} '${field.label}': 손님만 넣는 칸에 저장할 자리가 있다`);
  else assert.ok(field.vaultKey && VAULT_INPUT[field.vaultKey], `${recipe.id} '${field.label}': 입력칸 모양이 없다`);
}

// 8) 확인 화면 — 값이 채워진 채로 보이고, 입력칸은 누른 줄에만 열린다
{
  const row = task.slice(rowStart, task.indexOf("export default function AgentTask"));
  assert.equal(task.split("<ValueEditor").length - 1, 1, "입력칸을 여는 곳은 하나");
  const editorAt = row.indexOf("<ValueEditor"), editingAt = row.indexOf("if (editing) {"), editingEnd = row.indexOf("\n  }", editingAt);
  assert.ok(editingAt > 0 && editorAt > editingAt && editorAt < editingEnd, "입력칸은 손님이 [고치기] · [넣기]를 누른 줄(editing)에만 그린다 — 빈 칸이라고 입력칸을 늘어놓지 않는다");
  assert.match(task, /const \[editing, setEditing\] = useState\(false\);/, "처음에는 어느 줄도 열려 있지 않다");
  assert.doesNotMatch(row, /state === "missing" \|\| editing/, "빈 칸을 처음부터 입력칸으로 그리던 예전 규칙");
  assert.match(row, /<p className=\{styles\.empty\}>\{emptyLine\(field, siteName\)\}<\/p>/, "값이 없는 줄은 안내 한 줄");
  assert.doesNotMatch(task, /채웠어요/, "계획서가 없는데 '계획서로 채웠어요'라고 하지 않는다 — 값의 출처는 칸마다 붙는 '추정'이 말한다");
  assert.match(row, /\{tag && <StatusBadge tone=\{tag\.tone\}>\{tag\.text\}<\/StatusBadge>\}/, "이름 옆 표 하나"); assert.match(row, /const tag = fieldTag\(field, siteName\);/);
  assert.match(task, /field\.basis === "guess" \? \{ tone: "neutral", text: "추정" \} : null/, "짐작한 값에는 작은 '짐작' 표시");
  assert.match(task, /taskFields\(recipe, plan, meta\)/, "출처(짐작 · 해당 없음)를 함께 넘긴다 — 카드와 같은 한 함수(lib/agent/task-fields.ts)");
  assert.match(read("lib/agent/task-fields.ts"), /prepareFields\(recipe, filled\.vault, filled\)/, "한 함수가 출처(meta)를 함께 넘긴다");
  for (const path of screens) { const source = uncomment(read(path)); assert.doesNotMatch(source, /확인 필요|\.verified\b/, `${path}: 칸 이름 확인 여부는 내부 일 — 화면에 내보내지 않는다`); }
  assert.match(uncomment(read(`${DIR}/use-agent-plan.ts`)), /withTyped\(autoVault\(plan, koreaToday\(\)\), typed\)/, "값은 알아서 채우기(lib/agent/vault) + 손님이 고친 값");
  // 채팅 답의 핵심 값도 같은 값에서 — 서버로 올리지 않고 읽기만
  const summary = uncomment(read(`${DIR}/AgentSummary.tsx`));
  assert.match(summary, /useTaskRows\(planId, recipeId\)/);
  assert.match(uncomment(read(`${DIR}/use-task-rows.ts`)), /useAgentPlan\(planId, \{ readOnly: true \}\)/);
}

// 3) 사이트 열기 — 준비 화면 한 곳, 준비 중인 일에는 없다
assert.doesNotMatch(board, /\.site\b|target=|https?:\/\//, "실행판(목록)에는 바깥 사이트로 가는 것이 없다");
const soonReturn = task.indexOf('if (recipe.status !== "ready")');
const opens = [...task.matchAll(/site\.url/g)];
assert.equal(opens.length, 1, "사이트 열기는 한 곳");
assert.ok(soonReturn > 0 && opens[0].index! > task.indexOf("const fields = taskFields", soonReturn), "사이트 열기는 준비 중인 일을 돌려보낸 뒤에만 그린다");
assert.doesNotMatch(task.slice(soonReturn, task.indexOf("const fields = taskFields", soonReturn)), /AppButton|href=/, "준비 중인 일 안내에는 단추가 없다");
const openTag = task.match(/<AppButton as="a"[^>]*href=\{recipe\.site\.url\}[^>]*>/)?.[0] ?? "";
assert.match(openTag, /target="_blank"/, "사이트는 새 창으로");
assert.match(openTag, /rel="noopener noreferrer"/, "새 창은 rel noopener");
assert.match(task, /\{sitePressLineKo\(recipe\.site, siteName\)\}/, "누가 누르나 — 단추 아래 한 줄은 표에서 만든 문장(정부 사이트는 제출까지 손님이 · scripts/press-claims-match-table.test.ts)");
for (const recipe of AGENT_RECIPES) if (recipe.status === "ready") {
  assert.ok(recipe.site || recipe.page, `${recipe.id}: 열린 일은 열 사이트나 제 화면이 있다`);
  assert.ok(recipe.fields.some((field) => !field.customerOnly), `${recipe.id}: 열린 일은 준비할 칸이 있다`);
}

// 4) 서버 · AI 를 부르지 않는다 · 손님이 넣은 값은 정해진 칸 · 모양만
for (const path of screens) assert.doesNotMatch(uncomment(read(path)), /\bfetch\(|["'`]\/api\//, `${path}: 서버를 부른다 — 첫 조각은 값 준비와 복사뿐`);
assert.equal(typedKey("p1"), "oneulstart.agent.vault.p1");
assert.deepEqual(cleanTyped({ address: "  서울 마포구  ", premises: "castle", taxType: "간이과세", openDate: "2027-13-45", rrn: "900101-1234567", phone: "010", employees: 3 }), { address: "서울 마포구", taxType: "간이과세" }, "모르는 칸 · 보기 밖 값 · 틀린 날짜 · 글이 아닌 값은 버린다");
assert.deepEqual(cleanTyped("x"), {}); assert.deepEqual(cleanTyped(null), {}); assert.deepEqual(cleanTyped([1]), {});
assert.equal(cleanTypedValue("openDate", "2027-01-05"), "2027-01-05");
assert.equal(cleanTypedValue("bizName", "가".repeat(TYPED_MAX + 50)).length, TYPED_MAX);
assert.deepEqual(mergeVault({ bizName: "대화에서", premises: "home" }, cleanTyped({ bizName: "손님이", premises: "rent" })), { bizName: "손님이", premises: "rent" }, "손님이 넣은 값이 먼저");
for (const [key, input] of Object.entries(VAULT_INPUT)) if (input.kind === "choice") assert.ok((input.choices?.length ?? 0) >= 2, `${key}: 고를 보기`);

// 5) 손님이 읽는 글
const INTERNAL = /레시피|금고|vault|recipe|설명서/i;
const visible = (source: string) => [...source.matchAll(/>([^<>{}]*[가-힣][^<>{}]*)</g), ...source.matchAll(/["'`]([^"'`\n]*[가-힣][^"'`\n]*)["'`]/g)].map((match) => match[1]);
for (const path of screens) for (const text of visible(uncomment(read(path)))) {
  assert.doesNotMatch(text, INTERNAL, `${path}: 손님이 읽는 글에 내부 말 — ${text}`);
  assert.doesNotMatch(text, /추천|유리해요|권해요/, `${path}: 과세 유형 · 업종을 추천하는 글 — ${text}`);
  assert.doesNotMatch(text, /습니다|합니다|하십시오/, `${path}: 해요체로 — ${text}`);
}
for (const recipe of AGENT_RECIPES) for (const text of [recipe.title, recipe.summary, recipe.done, ...recipe.customerActions, ...recipe.fields.flatMap((field) => [field.label, field.note ?? ""])]) {
  assert.doesNotMatch(text, INTERNAL, `${recipe.id}: 손님이 읽는 글에 내부 말 — ${text}`);
}
for (const text of Object.values(VAULT_LABEL)) assert.doesNotMatch(text, INTERNAL);
assert.equal(VAULT_INPUT.taxType.kind, "choice", "과세 유형은 손님이 고른다");
// 목록은 이름과 상태만 — 설명 · 방식 문구를 싣지 않는다(준비 중인 일에 '알아서 해 드려요'라고 적혀 있던 자리)
assert.doesNotMatch(board, /recipe\.(?:summary|mode|done|customerActions)\b|드려요|직접 누르/, "목록에 설명 · 방식 문구가 있다");
assert.doesNotMatch(read("lib/agent/recipes.ts"), /MODE_LABEL/, "방식 문구 표가 남아 있다");
for (const recipe of AGENT_RECIPES) assert.ok(recipeName(recipe).length <= 18, `${recipe.id}: 화면 이름이 한 줄(18자)을 넘는다 — short 를 적는다: ${recipeName(recipe)}`);
assert.match(board, /recipeProgress\(recipe, vault\)/, "열린 일은 준비된 값 n/m");
assert.match(board, /\{ready\.map\([\s\S]*?<Link className=\{styles\.row\} href=\{agentTaskHref\(recipe\.id, plan\.id\)\}/, "지금 되는 일이 줄 목록이다");
assert.doesNotMatch(board, /준비 중|soon|<details/, "할 수 없는 일은 목록에 싣지 않는다(2026-12-29 화면 점검)");
assert.doesNotMatch(task.slice(soonReturn, task.indexOf("const fields = taskFields", soonReturn)), /recipe\.(?:summary|mode)\b/, "준비 중인 일의 화면은 해 준다고 말하지 않는다");

// 6) 모양
const css = read(`${DIR}/agent.module.css`).replace(/\/\*[\s\S]*?\*\//g, "");
// 색은 토큰만 — 앱 공통(--app-*)에 더해, 새 모양(사장님 2026-12-17 남은 화면 맞추기 · lib/look/frame-v2.json)이 쓰는 새 화면 토큰(--ui-*)과 틀이 주는 강조색(--frame-*). 값은 scripts/rule-frame-v2.test.ts 가 본다
assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, "색을 하드코딩했다 — 토큰만(다크 테마에서 깨진다)");
for (const [, name] of css.matchAll(/var\(--([a-z-]+)/g)) assert.match(name, /^(?:app|ui|frame)-/, `--app-* · --ui-* · --frame-* 토큰이 아니다: --${name}`);
assert.doesNotMatch(css, /outline:\s*(?:none|0)\b/, "포커스 표시를 지웠다");
assert.match(css, /\.bar \{[^}]*env\(safe-area-inset-bottom\)/, "아래 고정 막대는 휴대폰 안전 영역을 비운다");
assert.match(css, /word-break:keep-all; overflow-wrap:anywhere;/, "글은 낱말 단위로, 긴 주소는 꺾는다(375px 넘침)");
assert.doesNotMatch(css, /(?:^|[\s;{])(?:min-)?width:\s*(?:[4-9]\d\d|\d{4,})px/, "휴대폰보다 넓은 고정 너비");
for (const [, size] of css.matchAll(/font-size:\s*([^;}]+)/g)) assert.ok(parseFloat(size) >= 0.8125, `글자가 13px 밑이다: ${size}`);

// 7) 들어가는 길
assert.equal(agentBoardHref("p 1"), "/plan/agent?planId=p%201");
assert.equal(agentTaskHref("biz-registration", "p1"), "/plan/agent/biz-registration?planId=p1");
const launchSource = read("lib/plan-builder/business-launch.ts");
for (const [step, recipeId] of Object.entries(LAUNCH_STEP_RECIPE)) {
  assert.ok(AGENT_RECIPES.some((recipe) => recipe.id === recipeId), `${step}: 없는 일(${recipeId})로 이어진다`);
  assert.ok(launchSource.includes(`"${step}"`), `${step}: 시작 준비 할 일에 없는 단계`);
  assert.equal(launchStepRecipe(step)?.id, AGENT_RECIPES.find((recipe) => recipe.id === recipeId && recipe.status === "ready")?.id, `${step}: 열린 일만 잇는다`);
}
assert.equal(launchStepRecipe("registration")?.id, "biz-registration");
assert.equal(launchStepRecipe("mail-order"), null, "준비 중인 일로는 보내지 않는다");
assert.equal(launchStepRecipe("tax"), null);
const launch = read("app/plan/workspace/LaunchWorkspace.tsx");
assert.ok(launch.includes("launchStepRecipe(current.id)"), "할 일 단계의 단추는 설명서 상태를 따른다");
assert.ok(/href=\{agentTaskHref\(agentRecipe\.id, plan\.id\)\}[\s\S]{0,400}?>넣을 내용 준비하기/.test(launch), "사업자등록 단계 → 준비 화면");
assert.ok(launch.includes("href={agentBoardHref(plan.id)}"), "할 일 목록 → 실행판");
for (const path of [...screens, "app/plan/workspace/LaunchWorkspace.tsx"]) assert.doesNotMatch(uncomment(read(path)), /["'`]\/plan\/agent/, `${path}: 실행판 주소를 직접 적었다 — lib/agent/links 로`);

// 화면 틀 — 예전 왼쪽 메뉴 틀(PlanShell)에 한 번 더 싸이면 머리줄이 두 개가 되고 아래 고정 단추가 화면 밖으로 밀린다. 휴대폰 상담 단추는 그 단추를 가린다
assert.ok(read("app/plan/PlanShell.tsx").includes('pathname.startsWith("/plan/agent")) return <>{children}</>'), "PlanShell 이 실행판을 한 번 더 싼다");
assert.equal(supportChatPhoneHide("/plan/agent/biz-registration"), "", "휴대폰에서 상담 단추가 아래 고정 단추를 가린다");
assert.equal(supportChatPhoneHide("/plan/agent"), "");

console.log("agent-board ok");
