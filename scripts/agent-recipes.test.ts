import assert from "node:assert/strict";
import { AGENT_RECIPES, AGENT_STAGES, findRecipe } from "../lib/agent/recipes";
import { missingKeys, prepareFields, recipeProgress, VAULT_LABEL, vaultText } from "../lib/agent/fill";
import { AGENT_INTENT_IDS, agentReply, detectAgentIntent } from "../lib/agent/intent";
import type { AgentVault } from "../lib/agent/types";
import { autoVault, mergeVault, VAULT_INPUT } from "../lib/agent/vault";

/*
 * 실행형 에이전트 규칙 — 일(작업 설명서)이 몇 장이 되어도 지켜야 하는 것.
 * 1) 로그인이 필요한 일(screen) · 공식 연결(official) · 안내(guide)는 손님이 직접 누르는 것이 하나 이상 적혀 있다.
 *    screen 은 그 안에 인증(로그인) 또는 서명 · 결제 · 제출 가운데 하나가 있다 — 인증 · 돈 · 서명은 늘 손님이(정부 사이트는 제출까지 · 그 밖의 제출은 승인 카드로 — scripts/press-claims-match-table.test.ts)
 * 2) 개인 식별 정보(주민등록번호 · 연락처 · 계좌 · 대표자 정보)는 금고 값으로 채우지 않는다 — 손님만 넣는 칸
 * 3) 채울 값은 금고에서만 나온다 — 금고에 없는 값은 화면이 지어내지 않는다. 금고를 채우는 짐작 규칙은 scripts/agent-auto-fill.test.ts
 *    '준비된 값 n/m'과 모자란 값은 꼭 필요한 칸만 센다(없어도 되는 칸 · 사이트에서 직접 고르는 칸 제외)
 * 4) 전문가 영역(세무사 · 행정사 · 법무사)은 확인 전까지 열지 않는다(status soon)
 * 5) 원격(remote)은 로그인이 없는 일뿐이다 — 손님이 누를 것도, 손님만 넣는 칸도 없다
 * 6) 설명서 모양: id 는 겹치지 않고, 단계는 정해진 여덟 가지, 사이트 주소는 https
 */
const ids = new Set<string>();
const PERSONAL = /주민|연락처|전화|계좌|대표자 정보|임원|주주|직원 정보|납부자/;
const CUSTOMER_GATE = /인증|로그인|서명|결제|제출|납부|발행|확인|입금|연결|개설|받기|심사 대기/;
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
assert.deepEqual(missingKeys(reg, vault), ["employees"], "없어도 되는 칸(온라인 판매처)은 모자란 값이 아니다");
assert.deepEqual(recipeProgress(reg, vault), { ready: 6, total: 7 }, "없어도 되는 칸(온라인 판매처) · 손님만 넣는 칸은 세지 않는다");
assert.deepEqual(recipeProgress(reg, { ...vault, address: undefined, employees: "0명(혼자)" }), { ready: 6, total: 7 }, "사업장 주소가 비어 있으면 '입력 완료'로 다 세지 않는다");
assert.deepEqual(empty.filter((field) => field.state !== "customer").map((field) => field.state), ["missing", "missing", "site", "missing", "missing", "missing", "missing", "missing", "missing"], "값이 없는 주소는 '사이트에서 직접'");
assert.deepEqual(prepareFields(reg, {}, { notApplicable: ["mallName", "mallUrl"] }).filter((field) => field.state === "na").map((field) => field.vaultKey), ["mallName", "mallUrl"]);
for (const recipe of AGENT_RECIPES) for (const field of recipe.fields) {
  if (field.optional || field.atSite) assert.ok(field.vaultKey && !field.customerOnly, `${recipe.id} '${field.label}': 없어도 되는 칸 · 사이트에서 하는 칸은 내 사업 정보 칸이다`);
  assert.equal(typeof field.verified, "boolean", `${recipe.id} '${field.label}': 칸 이름 확인 여부는 데이터에 남긴다`);
}
assert.equal(vaultText({ premises: "none" }, "premises"), "");


// 금고: 주소는 지어내지 않는다 · 손님이 넣은 값이 먼저 (짐작 규칙 전체는 scripts/agent-auto-fill.test.ts)
{
  const bare = autoVault({ id: "p", title: "달빛 반찬", answers: {} }, "2026-12-03").vault;
  assert.equal(bare.bizName, "달빛 반찬");
  for (const key of ["address", "mallUrl"] as const) assert.equal(bare[key], undefined, `대화에 없는 '${key}' 를 지어냈다`);
  assert.deepEqual(mergeVault({ bizName: "가", address: "나" }, { bizName: "  다 ", address: "  " }), { bizName: "다", address: "나" });
  assert.deepEqual(Object.keys(VAULT_INPUT).sort(), Object.keys(VAULT_LABEL).sort(), "금고 값마다 입력칸 모양이 있다");
  assert.ok(VAULT_INPUT.taxType.kind === "choice", "과세 유형은 손님이 고른다");
}

// 채팅: 부탁하는 말이 있어야 실행으로 본다 · 묻기만 하면 실행하지 않는다 · 모든 일에 알아듣는 말이 있다
{
  const asks: Array<[string, string]> = [["사업자등록 해 줘", "biz-registration"], ["사업자 등록 대신 해주세요", "biz-registration"], ["통신판매업 신고하고 싶어", "mail-order"], ["스마트스토어 입점 도와줘", "smartstore-join"],
    ["인스타에 글 올려 줘", "instagram-post"], ["소호 오피스 찾아 줘", "office-search"], ["공유 오피스 계약 진행해 줘", "office-contract"], ["부가세 신고 해 줘", "tax-filing"], ["상표 겹치는지 알아봐 줘", "brand-search"], ["정부 지원사업 신청할래", "gov-support"]];
  for (const [said, id] of asks) { const hit = detectAgentIntent(said); assert.equal(hit?.recipe.id, id, said); assert.equal(hit?.ask, true, `${said} 는 부탁이다`); }
  for (const said of ["사업자등록이 뭐야?", "사업자등록은 언제 해야 하나요?", "통신판매업 신고 꼭 필요해요?", "세금계산서가 뭔지 모르겠어요"]) assert.equal(detectAgentIntent(said)?.ask, false, `${said} 는 묻는 말이다`);
  for (const said of ["반찬가게를 하려고 해요", "가격은 만 원으로 할게요", "", "가".repeat(300)]) assert.equal(detectAgentIntent(said), null, `'${said.slice(0, 12)}' 에서 일을 지어냈다`);
  assert.deepEqual([...AGENT_INTENT_IDS].sort(), AGENT_RECIPES.map((recipe) => recipe.id).sort(), "모든 일에 알아듣는 말이 있다");
  const ready = agentReply(detectAgentIntent("사업자등록 해 줘")!, "p 1");
  assert.equal(ready.action?.href, "/plan/agent/biz-registration?planId=p%201");
  assert.equal(ready.text, "사업자등록, 계획서대로 준비했어요.", "계획서대로 준비했다고 한 줄로 말한다");
  for (const recipe of AGENT_RECIPES) assert.doesNotMatch(agentReply({ recipe, ask: true }, "p").text, /\(는\)|\(가\)|\(를\)|\(으\)/, `${recipe.id}: 조사를 괄호로 쓰지 않는다`);
  const soon = agentReply(detectAgentIntent("부가세 신고 해 줘")!, "p");
  assert.match(soon.text, /준비하고 있어요/); assert.ok(!soon.action?.href.includes("tax-filing"), "준비 중인 일은 실행 화면으로 보내지 않는다");
}
console.log("agent-recipes ok");
