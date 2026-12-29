import assert from "node:assert/strict";
import { displayValue, keyFields, missingKeys, prepareFields, recipeProgress, VAULT_LABEL } from "../lib/agent/fill";
import { HANDOFF_DONE, HANDOFF_PRIVACY, HANDOFF_REASONS, handoffGuide } from "../lib/agent/guide";
import { AGENT_RECIPES, findRecipe } from "../lib/agent/recipes";
import { cleanTyped } from "../lib/agent/typed";
import type { VaultKey } from "../lib/agent/types";
import { autoVault, explicitDate, koreaToday, plannedAnnualSales, sellsOnline, SIMPLIFIED_TAX_ANNUAL_LIMIT, SOLO_EMPLOYEES, withTyped } from "../lib/agent/vault";
import { assertNoSecrets } from "./lib/no-secrets";

/*
 * 알아서 채우기 규칙 — 손님이 하나하나 넣지 않는다(2026-12-03 사장님: "네가 자동으로 넣어 줬으면"). 실제 AI 없이 도는 순수 함수.
 * 1) 값마다 출처가 붙는다: plan(대화 · 계획서에 그대로 있던 값) · guess(짐작) · typed(손님이 고친 값). 값이 있으면 출처가 있고, 출처가 있으면 값이 있다
 * 2) 짐작 규칙 표: 상호 · 업종 · 파는 것 · 사업장 구분 · 개업일 · 직원 수 · 과세 유형 · 온라인 판매처
 * 3) 사업장 주소는 지어내지 않는다 — 어떤 계획에서도 autoVault 가 주소를 만들지 않는다
 * 4) 이름만 있는 빈 계획이어도 열린 일의 필수 칸이 채워진다 — 주소 · 없어도 되는 칸 · 직원 수는 빼고. 직원 수는 대화에 없으면 비운다(0명으로 단정하지 않는다 — 2026-12-29 화면 점검: '직원·아르바이트 1~2명'이라 했는데 신청서에 0명(혼자))
 * 5) 손님이 고친 값이 먼저다 · 개인정보 칸은 여전히 만들지 않는다
 * 6) 날짜는 한국 시간 · 숫자를 못 읽으면 지어내지 않고 기본 짐작
 * 7) 넘겨받는 순간의 안내: 모든 까닭에 제목 + 2단계 이상, 열린 일의 로그인 안내는 2단계 이상, 마지막 단계는 [다 했어요]
 */
const TODAY = "2026-12-03";
type Field = { key: string; value: string; basis?: "user" | "proposal" };
const coachOf = (name: string, fields: Field[], extra: Record<string, unknown> = {}) => ({ state: { version: "test", revision: 1, stage: "startup", depth: "quick", messages: [], ready: true, suggestions: [], business: { name, description: "", role: "", industry: "", region: "", stage: "", ...extra }, fields: fields.map((field) => ({ basis: "user", quote: "", messageId: "", ...field })) } });
const intakeOf = (extra: Record<string, unknown> = {}) => ({ state: { version: 1, packVersion: "test", mode: "startup", sector: "general", answers: {}, detailsRequested: false, notes: [], candidates: [], job: null, receipts: [], legacyImported: false, ...extra } });
const planOf = (answers: Record<string, Record<string, unknown>>, title = "달빛 반찬") => ({ id: "p1", title, answers });
const fill = (answers: Record<string, Record<string, unknown>>, title?: string) => autoVault(planOf(answers, title), TODAY);
const reg = findRecipe("biz-registration")!;

// 6) 날짜는 한국 시간
assert.equal(koreaToday(new Date("2026-12-02T15:00:00Z")), "2026-12-03", "UTC 15시는 한국의 다음 날 0시");
assert.equal(koreaToday(new Date("2026-12-02T14:59:59Z")), "2026-12-02");
assert.equal(koreaToday(new Date("2026-12-31T20:00:00Z")), "2027-01-01", "해가 바뀌는 밤");

// 1) · 4) 이름만 있는 빈 계획 — 필수 칸이 모두 채워지고, 값마다 출처가 있다
{
  const bare = fill({});
  assert.deepEqual(bare.vault, { bizName: "달빛 반찬", brandName: "달빛 반찬", industry: "달빛 반찬", premises: "home", openDate: TODAY, taxType: "간이과세" });
  assert.deepEqual(bare.basis, { bizName: "plan", brandName: "plan", industry: "guess", premises: "guess", openDate: "guess", taxType: "guess" });
  assert.deepEqual(bare.notApplicable, ["mallName", "mallUrl"], "온라인으로 팔지 않으면 판매처 두 칸은 해당 없음");
  for (const recipe of AGENT_RECIPES) if (recipe.status === "ready") {
    const unknown = recipe.fields.some((field) => field.vaultKey === "employees") ? ["employees"] : [];
    assert.deepEqual(missingKeys(recipe, bare.vault), unknown, `${recipe.id}: 빈 계획에서 직원 수 말고 필수 칸이 비었다`);
    const progress = recipeProgress(recipe, bare.vault);
    assert.equal(progress.total - progress.ready, unknown.length + recipe.fields.filter((field) => field.atSite).length, `${recipe.id}: 비어 있는 값(직원 수 · 주소)만큼 모자라야 한다`);
    assert.ok(progress.total > 0);
  }
  const rows = prepareFields(reg, bare.vault, bare);
  assert.equal(rows.find((row) => row.vaultKey === "address")?.state, "site", "주소는 값 없이 '사이트에서 직접'");
  assert.deepEqual(rows.filter((row) => row.state === "na").map((row) => row.vaultKey), ["mallName", "mallUrl"]);
  assert.deepEqual(rows.filter((row) => row.state === "missing").map((row) => row.vaultKey), ["employees"], "모르는 직원 수만 빈 줄이다");
  for (const row of rows) { if (row.state === "filled") assert.ok(row.basis, `${row.label}: 값이 있으면 출처가 있다`); else assert.equal(row.basis, undefined, `${row.label}: 값이 없으면 출처가 없다`); }
  assert.deepEqual(rows.filter((row) => row.basis === "guess").map((row) => row.vaultKey), ["openDate", "industry", "taxType", "premises"], "짐작한 값에 표시가 붙는다");
  assert.equal(rows.find((row) => row.vaultKey === "premises")?.raw, "home", "고르기 칸은 저장값을 함께 싣는다");
  assert.deepEqual(keyFields(rows).map((row) => VAULT_LABEL[row.vaultKey!]), ["상호", "업종", "개업일"], "채팅 답의 핵심 값 세 줄");
  assert.equal(displayValue(rows.find((row) => row.vaultKey === "openDate")!), "2026년 12월 3일");
  // 이름조차 없는 계획 — 상호는 지어내지 않는다
  const nameless = fill({}, "");
  assert.equal(nameless.vault.bizName, undefined); assert.equal(nameless.vault.industry, undefined);
  assert.deepEqual(missingKeys(reg, nameless.vault).sort(), ["bizName", "employees", "industry"]);
}

// 2) 짐작 규칙 표
{
  // 상호: 대화의 사업 이름이 계획 제목보다 먼저 · 업종 · 파는 것은 대화 값 그대로
  const banchan = fill({ __business_coach: coachOf("달빛 반찬가게", [{ key: "offer", value: "수제 반찬 세트" }, { key: "capacity", value: "대표자 혼자 / 하루 60개" }, { key: "goal", value: "2027년 3월 2일에 문을 열어요" }], { industry: "카페 · 음식점", description: "동네 반찬가게" }) }, "제목");
  assert.equal(banchan.vault.bizName, "달빛 반찬가게"); assert.equal(banchan.basis.bizName, "plan");
  assert.equal(banchan.vault.items, "수제 반찬 세트"); assert.equal(banchan.basis.items, "plan");
  assert.ok(banchan.vault.industry); assert.equal(banchan.basis.industry, "plan", "대화 · 계획서에서 찾은 업종");
  // 직원 수: 운영 범위에 적힌 대로(plan), AI 가 정해 둔 운영 범위면 guess, 적혀 있지 않으면 비운다
  assert.equal(banchan.vault.employees, SOLO_EMPLOYEES); assert.equal(banchan.basis.employees, "plan");
  for (const said of ["1인 운영 / 하루 20건", "혼자서 일주일 40개"]) assert.equal(fill({ __business_coach: coachOf("가", [{ key: "capacity", value: said }]) }).basis.employees, "plan", said);
  const staff: Array<[string, string | undefined]> = [["직원·아르바이트 1~2명 / 하루 50그릇", "1~2명"], ["직원 3명 이상 / 하루 200그릇", "3명 이상"], ["직원 2명과 하루 100개", "2명"], ["알바 1명 / 주 5일", "1명"],
    ["1인분 기준 하루 80그릇", undefined], ["한 달 300명", undefined], ["직원 하루 10명 응대", undefined], ["", undefined]];
  for (const [said, want] of staff) { const got = fill({ __business_coach: coachOf("가", said ? [{ key: "capacity", value: said }] : []) }); assert.equal(got.vault.employees, want, `직원 수: '${said}'`); assert.equal(got.basis.employees, want ? "plan" : undefined, `직원 수 출처: '${said}'`); }
  assert.equal(fill({ __business_coach: coachOf("가", [{ key: "capacity", value: "대표자 혼자 / 하루 60개", basis: "proposal" }]) }).basis.employees, "guess", "AI 가 정해 둔 운영 범위는 추정");
  // 개업일: 목표에 날짜가 분명하면 그 날짜(plan), 없으면 오늘(guess)
  assert.equal(banchan.vault.openDate, "2027-03-02"); assert.equal(banchan.basis.openDate, "plan");
  const dates: Array<[string, string | null]> = [["2027년 3월 2일 개업", "2027-03-02"], ["2027-03-02 오픈", "2027-03-02"], ["2027.3.2 오픈", "2027-03-02"], ["12월 20일에 열어요", "2026-12-20"], ["3월 2일 개업", "2027-03-02"], ["12월 3일 시작", "2026-12-03"],
    ["3월에 열고 싶어요", null], ["6개월 안에 손익분기", null], ["다음 달 오픈", null], ["2027년 13월 40일", null], ["2월 30일 개업", null], ["월 매출 300만 원", null], ["", null]];
  for (const [said, want] of dates) {
    assert.equal(explicitDate(said, TODAY), want, `날짜 읽기: '${said}'`);
    const got = fill({ __business_coach: coachOf("가", said ? [{ key: "goal", value: said }] : []) });
    assert.equal(got.vault.openDate, want ?? TODAY, `개업일: '${said}'`); assert.equal(got.basis.openDate, want ? "plan" : "guess", `개업일 출처: '${said}'`);
  }
  // 사업장 구분: 일할 곳을 알면 plan, 모르면 집에서 시작(guess)
  const premises: Array<[string, string, string]> = [["remote", "home", "plan"], ["shared", "rent", "plan"], ["shop", "rent", "plan"], ["unknown", "home", "guess"]];
  for (const [workplace, want, basis] of premises) { const got = fill({ __business_launch: { purpose: "launch", workplace, registered: "unknown" } }); assert.equal(got.vault.premises, want, workplace); assert.equal(got.basis.premises, basis, workplace); }
  assert.equal(fill({ __business_coach: coachOf("가", []), __business_intake: intakeOf({ workplace: "shop" }) }).vault.premises, "rent", "처음 적은 말의 '상가'");
  assert.equal(fill({ __business_coach: coachOf("가", []), __business_intake: intakeOf({ workplace: "home" }) }).basis.premises, "plan");
  // 업종 코드로 미루어 본 일할 곳(손님이 말한 적 없다)은 짐작으로 표시한다
  const inferred = fill({ __business_coach: coachOf("가", []), __business_intake: intakeOf({ sector: "food_beverage", structure: { delivery: "store" } }) });
  assert.equal(inferred.vault.premises, "rent"); assert.equal(inferred.basis.premises, "guess", "업종으로 미루어 본 곳은 짐작");
}

// 2) 과세 유형 — 예상 연 매출이 기준 이상이면 일반과세, 아니거나 알 수 없으면 간이과세. 늘 '짐작'
{
  assert.equal(SIMPLIFIED_TAX_ANNUAL_LIMIT, 104_000_000, "기준 금액은 상수 하나(2024-07 기준 1억 400만 원)");
  const sales = (fields: Field[], intake?: Record<string, unknown>) => planOf({ __business_coach: coachOf("가", fields), ...(intake ? { __business_intake: intakeOf(intake) } : {}) });
  const cases: Array<[string, ReturnType<typeof sales>, number | null, string]> = [
    ["월 1,000개 × 8,000원 = 연 9,600만", sales([{ key: "price", value: "8,000원" }, { key: "volume", value: "1,000" }]), 96_000_000, "간이과세"],
    ["월 1,100개 × 8,000원 = 연 1억 560만", sales([{ key: "price", value: "8000원" }, { key: "volume", value: "1100" }]), 105_600_000, "일반과세"],
    ["판매량이 정수가 아니다(읽지 않는다)", sales([{ key: "price", value: "104,000원" }, { key: "volume", value: "83.333" }]), null, "간이과세"],
    ["운영 중: 6개월 매출 6,000만 = 연 1억 2,000만", sales([{ key: "sales", value: "6,000만원" }], { mode: "operating", answers: { period: { status: "answered", value: "2026-01-01 ~ 2026-06-30", messageId: "", at: "" } } }), 120_000_000, "일반과세"],
    ["운영 중: 12개월 매출 5,000만", sales([{ key: "sales", value: "5,000만원" }], { mode: "operating", answers: { period: { status: "answered", value: "2025-12-01 ~ 2026-11-30", messageId: "", at: "" } } }), 50_000_000, "간이과세"],
    ["가격만 있다 — 판매량을 모른다", sales([{ key: "price", value: "8,000원" }]), null, "간이과세"],
    ["판매량이 글이다", sales([{ key: "price", value: "8,000원" }, { key: "volume", value: "많이" }]), null, "간이과세"],
    ["가격이 둘이다(읽지 않는다)", sales([{ key: "price", value: "소짜 삼만오천 대짜 오만" }, { key: "volume", value: "5,000" }]), null, "간이과세"],
    ["기간 없는 매출", sales([{ key: "sales", value: "3억원" }]), null, "간이과세"],
    ["아무것도 없다", sales([]), null, "간이과세"],
  ];
  for (const [name, plan, annual, want] of cases) {
    assert.equal(plannedAnnualSales(plan), annual, `연 매출: ${name}`);
    const got = autoVault(plan, TODAY);
    assert.equal(got.vault.taxType, want, `과세 유형: ${name}`); assert.equal(got.basis.taxType, "guess", `${name}: 과세 유형은 늘 짐작`);
  }
  assert.equal(autoVault(sales([{ key: "price", value: "104,000원" }, { key: "volume", value: "1,000" }]), TODAY).vault.taxType, "일반과세", "기준 금액 이상(1억 2,480만)");
  assert.equal(autoVault(sales([{ key: "price", value: "8,667원" }, { key: "volume", value: "1,000" }]), TODAY).vault.taxType, "일반과세", "1억 400만 4천 원 — 기준을 막 넘는다");
  assert.equal(autoVault(sales([{ key: "price", value: "8,666원" }, { key: "volume", value: "1,000" }]), TODAY).vault.taxType, "간이과세", "1억 399만 2천 원 — 기준 바로 밑");
}

// 2) 온라인 판매처 — 온라인으로 팔 때만 이름 = 상호(짐작), 주소는 비운다. 아니면 두 칸 다 해당 없음
{
  const online: Array<[string, Record<string, Record<string, unknown>>]> = [
    ["전달 방식 온라인(물건)", { __business_coach: coachOf("달빛 캔들", []), __business_intake: intakeOf({ sector: "retail_commerce", structure: { delivery: "online" } }) }],
    ["전달 방식 배송(물건)", { __business_coach: coachOf("달빛 캔들", []), __business_intake: intakeOf({ sector: "retail_commerce", structure: { delivery: "delivery" } }) }],
    ["판매 채널에 스마트스토어", { __business_coach: coachOf("달빛 캔들", [{ key: "channel", value: "스마트스토어와 인스타그램" }]) }],
    ["판매 채널에 쇼핑몰", { __business_coach: coachOf("달빛 캔들", [{ key: "channel", value: "자체 쇼핑몰" }]), __business_intake: intakeOf({ sector: "food_beverage" }) }],
  ];
  for (const [name, answers] of online) {
    const got = fill(answers, "달빛 캔들");
    assert.equal(sellsOnline(planOf(answers)), true, name);
    assert.equal(got.vault.mallName, "달빛 캔들", `${name}: 판매처 이름 = 상호`); assert.equal(got.basis.mallName, "guess", name);
    assert.equal(got.vault.mallUrl, undefined, `${name}: 판매처 주소는 지어내지 않는다`); assert.deepEqual(got.notApplicable, [], name);
    const rows = prepareFields(reg, got.vault, got);
    assert.equal(rows.find((row) => row.vaultKey === "mallUrl")?.state, "missing"); assert.equal(rows.find((row) => row.vaultKey === "mallUrl")?.optional, true, "판매처 주소는 없어도 되는 칸");
    assert.deepEqual(missingKeys(reg, got.vault), ["employees"], `${name}: 판매처 주소가 비어도 시작을 막지 않는다`);
  }
  const offline: Array<[string, Record<string, Record<string, unknown>>]> = [
    ["매장 방문", { __business_coach: coachOf("달빛 반찬", [{ key: "channel", value: "매장 방문" }]), __business_intake: intakeOf({ sector: "food_beverage" }) }],
    ["온라인으로 해 주는 용역(판매처가 없다)", { __business_coach: coachOf("달빛 상담", []), __business_intake: intakeOf({ sector: "b2b_service" }) }],
    ["운송 용역", { __business_coach: coachOf("달빛 퀵", []), __business_intake: intakeOf({ sector: "logistics" }) }],
    ["대화가 없다", {}],
  ];
  for (const [name, answers] of offline) {
    const got = fill(answers);
    assert.equal(sellsOnline(planOf(answers)), false, name);
    assert.equal(got.vault.mallName, undefined, name); assert.equal(got.vault.mallUrl, undefined, name);
    assert.deepEqual(got.notApplicable, ["mallName", "mallUrl"], `${name}: 두 칸 다 해당 없음`);
  }
}

// 3) 사업장 주소는 지어내지 않는다 — 지역 · 주소 비슷한 말이 대화에 있어도
{
  const rich = fill({ __business_coach: coachOf("달빛 반찬", [{ key: "business", value: "서울 마포구 망원동 상가 1층 반찬가게" }, { key: "offer", value: "반찬" }], { region: "서울 마포구", description: "서울 마포구 망원동 상가 1층" }), __business_launch: { purpose: "launch", workplace: "shop", registered: "unknown", region: "서울 마포구 망원동" } });
  assert.equal(rich.vault.address, undefined, "지역만 알고 주소를 만들었다"); assert.equal(rich.basis.address, undefined);
  assert.equal(reg.fields.find((field) => field.vaultKey === "address")?.atSite, true, "사업자등록의 주소는 사이트에서 직접 고르는 칸");
  assert.match(reg.fields.find((field) => field.vaultKey === "address")?.note ?? "", /주소 찾기에서 직접 고르셔야 해요/);
  for (const recipe of AGENT_RECIPES) for (const field of recipe.fields) if (field.optional) assert.ok(["mallName", "mallUrl"].includes(field.vaultKey ?? ""), `${recipe.id} '${field.label}': 없어도 되는 칸은 온라인 판매처뿐`);
}

// 5) 손님이 고친 값이 먼저 · 개인정보 칸은 만들지 않는다
{
  const auto = fill({});
  const typed = cleanTyped({ bizName: "손님이 고친 이름", taxType: "일반과세", address: "서울 마포구 시험로 12", mallName: "달빛 스토어", openDate: "2027-01-05", rrn: "900101-1234567", phone: "010-1234-5678", name: "홍길동" });
  const merged = withTyped(auto, typed);
  assert.equal(merged.vault.bizName, "손님이 고친 이름"); assert.equal(merged.vault.taxType, "일반과세"); assert.equal(merged.vault.openDate, "2027-01-05"); assert.equal(merged.vault.address, "서울 마포구 시험로 12");
  for (const key of ["bizName", "taxType", "address", "mallName", "openDate"] as const) assert.equal(merged.basis[key], "typed", `${key}: 고친 값의 출처`);
  assert.equal(merged.basis.premises, "guess", "고치지 않은 칸은 그대로"); assert.equal(merged.vault.brandName, "달빛 반찬");
  assert.deepEqual(merged.notApplicable, ["mallUrl"], "손님이 넣은 판매처 이름은 '해당 없음'에서 빠진다");
  assert.equal(prepareFields(reg, merged.vault, merged).find((row) => row.vaultKey === "address")?.state, "filled", "손님이 넣은 주소는 값으로 보인다");
  assert.deepEqual(withTyped(auto, {}), auto, "고친 값이 없으면 그대로");
  const keys = new Set<string>([...Object.keys(merged.vault), ...Object.keys(merged.basis), ...merged.notApplicable]);
  for (const key of keys) assert.ok(key in VAULT_LABEL, `'내 사업 정보' 밖의 칸: ${key}`);
  assertNoSecrets(merged, ["900101", "010-1234", "홍길동"], "개인정보가 섞였다");
  const all = Object.keys(VAULT_LABEL) as VaultKey[];
  assert.ok(all.every((key) => !/resident|phone|account|rrn|birth|name$/i.test(key) || key.endsWith("Name")), "개인정보 칸이 생겼다");
}

// 7) 넘겨받는 순간의 안내
{
  for (const recipe of [null, ...AGENT_RECIPES]) for (const reason of HANDOFF_REASONS) {
    const guide = handoffGuide(recipe, reason), id = recipe?.id ?? "기본";
    assert.ok(guide.title.length >= 6 && guide.title.length <= 30 && !guide.title.includes("\n"), `${id} · ${reason}: 제목 한 줄`);
    assert.ok(guide.steps.length >= 2 && guide.steps.length <= 5, `${id} · ${reason}: 2~5단계`);
    assert.ok(guide.steps.at(-1)!.includes(`[${HANDOFF_DONE}]`), `${id} · ${reason}: 마지막 단계는 [${HANDOFF_DONE}]`);
    for (const text of [guide.title, ...guide.steps]) {
      assert.ok(text.length <= 60, `${id} · ${reason}: 짧게 — ${text}`);
      assert.doesNotMatch(text, /금고|vault|recipe|handoff|설명서|습니다|합니다|하십시오/i, `${id} · ${reason}: 쉬운 해요체 · 내부 말 없음 — ${text}`);
    }
  }
  for (const recipe of AGENT_RECIPES) if (recipe.status === "ready" && recipe.mode === "screen") {
    assert.ok(handoffGuide(recipe, "login").steps.length >= 2, `${recipe.id}: 로그인 안내가 2단계 이상`);
    assert.ok(handoffGuide(recipe, "login").title.includes(recipe.site!.name), `${recipe.id}: 어느 사이트에 로그인하는지 말한다`);
  }
  const hometax = handoffGuide(reg, "login");
  assert.equal(hometax.title, "홈택스에 직접 로그인해 주세요");
  assert.equal(hometax.steps.length, 4, "홈택스 간편인증 네 단계");
  assert.match(hometax.steps[0], /인증 회사\(카카오톡 · PASS 등\)/); assert.match(hometax.steps[1], /\[인증 요청\]/); assert.match(hometax.steps[2], /승인/); assert.match(hometax.steps[3], /\[인증 완료\].*\[다 했어요\]/);
  const submit = handoffGuide(reg, "submit");
  assert.match(submit.steps.join(" "), /내용을 확인.*맞으면 화면의 \[제출\]을 직접 눌러요.*누른 뒤.*\[다 했어요\]/);
  assert.equal(HANDOFF_PRIVACY, "오늘창업은 이 화면에 넣는 글자를 저장하지 않아요");
  assert.equal(handoffGuide(reg, "모르는 까닭" as never).steps.length >= 2, true, "모르는 까닭은 '확인' 안내로");
}

console.log("agent-auto-fill ok");
