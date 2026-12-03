import assert from "node:assert/strict";
import { AGENT_RECIPES, AGENT_STAGES, findRecipe } from "../lib/agent/recipes";
import { missingKeys, prepareFields, recipeProgress, VAULT_LABEL, vaultText } from "../lib/agent/fill";
import type { AgentVault } from "../lib/agent/types";
import { mergeVault, VAULT_INPUT, vaultFromPlan } from "../lib/agent/vault";

/*
 * 실행형 에이전트 규칙 — 일(작업 설명서)이 몇 장이 되어도 지켜야 하는 것.
 * 1) 로그인이 필요한 일(screen) · 공식 연결(official) · 안내(guide)는 손님이 직접 누르는 것이 하나 이상 적혀 있다.
 *    screen 은 그 안에 인증(로그인) 또는 서명 · 결제 · 제출 가운데 하나가 있다 — 인증 · 돈 · 서명 · 제출은 늘 손님 몫
 * 2) 개인 식별 정보(주민등록번호 · 연락처 · 계좌 · 대표자 정보)는 금고 값으로 채우지 않는다 — 손님만 넣는 칸
 * 3) 채울 값은 금고에서만 나온다 — 없는 값은 지어내지 않고 '없음'으로 남는다
 * 4) 전문가 영역(세무사 · 행정사 · 법무사)은 확인 전까지 열지 않는다(status soon)
 * 5) 원격(remote)은 로그인이 없는 일뿐이다 — 손님이 누를 것도, 손님만 넣는 칸도 없다
 * 6) 설명서 모양: id 는 겹치지 않고, 단계는 정해진 여덟 가지, 사이트 주소는 https
 */
const ids = new Set<string>();
const PERSONAL = /주민|연락처|전화|계좌|대표자 정보|임원|주주|직원 정보|납부자/;
const CUSTOMER_GATE = /인증|로그인|서명|결제|제출|납부|발행|확인|입금|연결|개설|받기|기다리기/;
for (const recipe of AGENT_RECIPES) {
  assert.ok(!ids.has(recipe.id), `id 가 겹친다: ${recipe.id}`); ids.add(recipe.id);
  assert.ok(AGENT_STAGES.includes(recipe.stage), `${recipe.id}: 단계`);
  assert.ok(recipe.title && recipe.summary && recipe.done, `${recipe.id}: 제목 · 설명 · 완료 확인`);
  if (recipe.site) assert.match(recipe.site.url, /^https:\/\//, `${recipe.id}: 사이트 주소는 https`);
  if (recipe.mode === "remote") {
    assert.equal(recipe.customerActions.length, 0, `${recipe.id}: 원격은 손님이 누를 것이 없다`);
    assert.ok(recipe.fields.every((field) => !field.customerOnly), `${recipe.id}: 원격에 손님만 넣는 칸`);
  } else {
    assert.ok(recipe.customerActions.length > 0, `${recipe.id}: 손님이 누르는 것이 적혀 있어야 한다`);
    assert.ok(recipe.customerActions.every((action) => CUSTOMER_GATE.test(action)), `${recipe.id}: 손님 몫 표현`);
  }
  if (recipe.mode === "screen") assert.ok(recipe.customerActions.some((action) => /인증|로그인|서명/.test(action)), `${recipe.id}: 화면 띄우기는 손님 인증이 있다`);
  for (const field of recipe.fields) {
    assert.ok(field.label, `${recipe.id}: 칸 이름`);
    if (PERSONAL.test(field.label)) assert.ok(field.customerOnly && !field.vaultKey, `${recipe.id}: '${field.label}' 은 손님만 넣는 칸이어야 한다`);
    if (field.customerOnly) assert.equal(field.vaultKey, undefined, `${recipe.id}: 손님만 넣는 칸은 금고 값을 쓰지 않는다`);
    else assert.ok(field.vaultKey && field.vaultKey in VAULT_LABEL, `${recipe.id}: '${field.label}' 은 금고 값에 묶여 있어야 한다`);
  }
  if (recipe.law) assert.equal(recipe.status, "soon", `${recipe.id}: 전문가 확인 전에는 열지 않는다`);
}
assert.ok(AGENT_RECIPES.length >= 18, "검토 문서의 일이 모두 들어 있다");
for (const stage of AGENT_STAGES) assert.ok(AGENT_RECIPES.some((recipe) => recipe.stage === stage), `단계 '${stage}' 에 일이 있다`);

// 금고에 개인 식별 정보 자리가 없다
assert.ok(Object.keys(VAULT_LABEL).every((key) => !/resident|phone|account|rrn|birth/i.test(key)));

// 3) 값은 금고에서만
const reg = findRecipe("biz-registration")!;
assert.equal(reg.status, "ready");
const empty = prepareFields(reg, {});
assert.ok(empty.every((field) => field.value === ""), "빈 금고면 어떤 칸도 값이 없다");
assert.ok(empty.some((field) => field.state === "customer") && empty.some((field) => field.state === "missing"));
const vault: AgentVault = { bizName: "  달빛 반찬  ", industry: "반찬 제조 · 온라인 판매", address: "서울 마포구", openDate: "2027-01-05", premises: "home", taxType: "간이과세" };
const filled = prepareFields(reg, vault);
assert.equal(filled.find((field) => field.label.startsWith("상호"))?.value, "달빛 반찬");
assert.equal(filled.find((field) => field.label.startsWith("사업장 구분"))?.value, "집(자가 또는 거주지)");
for (const field of filled) {
  if (field.state === "customer") assert.equal(field.value, "", "손님만 넣는 칸에는 값을 만들지 않는다");
  if (field.state === "filled") assert.ok(Object.keys(vault).some((key) => vaultText(vault, key as keyof AgentVault) === field.value), `'${field.label}' 값이 금고에 없다`);
}
assert.deepEqual(missingKeys(reg, vault).sort(), ["employees", "mallName", "mallUrl"]);
assert.deepEqual(recipeProgress(reg, vault), { ready: 6, total: 9 });
assert.equal(vaultText({ premises: "none" }, "premises"), "");


// 금고: 대화에서 뽑되 없는 값은 지어내지 않는다 · 손님이 넣은 값이 먼저
{
  const bare = vaultFromPlan({ id: "p", title: "달빛 반찬", answers: {} });
  assert.equal(bare.bizName, "달빛 반찬");
  for (const key of ["address", "openDate", "taxType", "employees", "mallUrl"] as const) assert.equal(bare[key], undefined, `대화에 없는 '${key}' 를 지어냈다`);
  assert.deepEqual(mergeVault({ bizName: "가", address: "나" }, { bizName: "  다 ", address: "  " }), { bizName: "다", address: "나" });
  assert.deepEqual(Object.keys(VAULT_INPUT).sort(), Object.keys(VAULT_LABEL).sort(), "금고 값마다 입력칸 모양이 있다");
  assert.ok(VAULT_INPUT.taxType.kind === "choice", "과세 유형은 손님이 고른다");
}
console.log("agent-recipes ok");
