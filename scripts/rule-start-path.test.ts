import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { applyCoachReply, COACH_KEY, COACH_TYPES } from "../lib/plan-builder/coach";
import { LAUNCH_KEY, businessProfile, launchSchema, launchSteps } from "../lib/plan-builder/business-launch";
import { INDUSTRY_PLAYBOOKS } from "../lib/plan-builder/industry-playbooks";
import { ADDRESS_ONLY, startPath } from "../lib/plan-builder/start-path";
import { exploreStart } from "../lib/explore/tasks";
import { funnelEventNames } from "../lib/funnel/domain";
import { planLead, splitWay } from "../lib/plan-builder/plan-lead";
import type { Plan } from "../lib/plan-builder/plan-store";

/*
 * 계획서에서 실제 시작으로(2026-12-26 사장님: 계획서는 사람들이 진짜 시작하게 만드는 입구다)
 *   (a) 맨 끝 '이제 시작해요'의 줄은 모두 실제로 있는 화면이나 되는 대화로 간다 — 막다른 줄이 없다
 *   (b) 사업자등록 · 홈페이지 · 세무 · 홍보는 어느 새 사업에나 있다. 신고가 있는 업종이면 신고가 맨 앞
 *   (c) 사무실 주소는 주소만 있으면 되는 업종에만 — 조리 · 시술 · 제조 업종에 비상주 주소를 권하지 않는다
 *   (d) 끝난 일은 끝났다고 보인다 · 영업 중인 사업에는 두지 않는다
 *   (e) 맨 위 카드는 '한눈에 보기' 글에서만 나온다 — 새 숫자를 만들지 않고, 그 꼴이 아니면 그리지 않는다
 */
const at = "2026-12-26T00:00:00Z";
const make = (text: string, stage: "startup" | "operating" = "startup"): Plan => {
  const coach = applyCoachReply(null, { title: text, message: "좋아요.", stage, depth: "quick", ready: false, suggestions: [], fields: [{ key: "business", value: text, basis: "user", quote: text }] as never }, { id: "m1", role: "user", text, at });
  return { id: "p1", title: text, planType: stage === "operating" ? COACH_TYPES.operating : COACH_TYPES.startup, createdAt: at, updatedAt: at, answers: { [COACH_KEY]: { state: { ...coach, business: { ...coach.business, description: text } } } }, sections: {} } as never;
};
const cases: Array<[string, string | null, boolean]> = [
  ["망원동에서 10평 동네 카페를 열어요", "cafe", false], ["수제 반찬을 만들어 집으로 배송하는 가게", null, false], ["1인 네일샵", null, false],
  ["스마트스토어에서 문구를 파는 온라인 쇼핑몰", "online-store", true], ["소상공인이 예약을 관리하는 앱을 만들어 월 구독으로 팔아요", null, true],
];
for (const [text, playbookId, office] of cases) {
  const plan = make(text), rows = startPath(plan, "none"), ids = rows.map(row => row.id), found = businessProfile(plan).playbook;
  if (playbookId) assert.equal(found?.id, playbookId, `${text}: 업종 가이드 ${found?.id}`);
  for (const id of ["registration", "homepage", "tax", "marketing"]) assert.ok(ids.includes(id as never), `${text}: ${id} 줄`);
  if (found) assert.equal(ids[0], "license", `${text}: 신고가 맨 앞`);
  assert.equal(ids.includes("office"), office, `${text}: 사무실 주소 ${office ? "있음" : "없음"}`);
  if (office) assert.ok(ids.indexOf("office") < ids.indexOf("registration"), "주소가 사업자등록보다 먼저다");
  for (const row of rows) {
    const url = new URL(row.href, "https://x.test"), query = url.searchParams;
    assert.equal(query.get("planId"), plan.id, `${row.id}: 이 사업으로 연다`);
    assert.ok(existsSync(new URL(`../app${url.pathname}/page.tsx`, import.meta.url)) || existsSync(new URL(`../app${url.pathname.replace(/[^/]+$/, "[id]")}/page.tsx`, import.meta.url)), `${row.id}: ${url.pathname} 화면이 있다`);
    if (query.get("task")) assert.ok(exploreStart(query.get("task")), `${row.id}: 대화가 시작되는 일감이다`);
    if (query.get("step")) assert.ok(launchSteps(plan, launchSchema.parse({})).some(step => step.id === query.get("step")), `${row.id}: 시작 준비에 그 단계가 있다`);
    assert.ok(row.title.length <= 10 && row.line.length <= 34, `${row.id}: 짧은 글(${row.line})`);
    assert.equal(row.done, false);
  }
}
// (c) 표에 적은 업종은 모두 실제로 있는 업종이고, 조리 · 시술 · 제조 업종이 섞이지 않는다
for (const id of ADDRESS_ONLY) {
  const guide = INDUSTRY_PLAYBOOKS.find(item => item.id === id);
  assert.ok(guide, `${id}: 업종 가이드에 있다`);
  assert.doesNotMatch(guide.steps.map(step => step.title).join(" "), /영업\s*(?:신고|허가)|건축물 용도|시설 갖추기/, `${guide.name}: 자리나 시설이 있어야 하는 업종이 아니다`);
}
// (d)
{
  const plan = make(cases[0][0]), settings = launchSchema.parse({ configured: true, registered: "yes" }), steps = launchSteps(plan, settings, { homepage: "published" });
  const records = Object.fromEntries(steps.map(step => [step.id, { status: "done", signature: step.signature, note: "", material: "", at }]));
  const done = startPath({ ...plan, answers: { ...plan.answers, [LAUNCH_KEY]: { ...settings, records } as never } }, "published");
  assert.ok(done.length >= 5 && done.every(row => row.done), "끝난 일은 모두 끝났다고 보인다");
  assert.deepEqual(startPath(make("영업 중인 카페", "operating"), "none"), []);
}
// (e)
{
  const rest = "\n\n망원동 주민에게 커피를 팝니다.\n\n## 이번 주에 할 일\n1. 월 고정비를 항목별로 적습니다. 1시간 걸립니다.\n2. 전화합니다.";
  assert.deepEqual(planLead(`길은 있습니다. 월 고정비를 60만 원 줄이고 가격도 12,000원 올리면 해 볼 만한 숫자가 됩니다. 그때 목표를 채우면 한 달에 118만 원이 남습니다. 지금 조건 그대로는 어렵습니다. 목표를 채워도 모자랍니다.${rest}`),
    { title: "길은 있습니다", detail: "월 고정비를 60만 원 줄이고 가격도 12,000원 올리면 해 볼 만한 숫자가 됩니다. 그때 목표를 채우면 한 달에 118만 원이 남습니다.", first: "월 고정비를 항목별로 적습니다." });
  assert.deepEqual(planLead(`길은 둘입니다. 준비 예산을 모두 6,700만 원으로 늘리거나, 보증금과 권리금을 더해 670만 원 안쪽인 자리로 작게 시작합니다. 지금 조건 그대로는 어렵습니다. 모자랍니다.${rest}`),
    { title: "길은 둘입니다", detail: "준비 예산을 모두 6,700만 원으로 늘리거나, 보증금과 권리금을 더해 670만 원 안쪽인 자리로 작게 시작합니다.", first: "월 고정비를 항목별로 적습니다." });
  assert.deepEqual(planLead(`길은 있습니다. 보증금과 권리금을 더해 670만 원 안쪽인 자리를 찾아 작게 시작합니다. 끝내 없으면 준비 예산을 모두 6,700만 원으로 늘려야 합니다. 지금 조건 그대로는 어렵습니다. 모자랍니다.${rest}`),
    { title: "길은 있습니다", detail: "보증금과 권리금을 더해 670만 원 안쪽인 자리를 찾아 작게 시작합니다. 끝내 없으면 준비 예산을 모두 6,700만 원으로 늘려야 합니다.", first: "월 고정비를 항목별로 적습니다." });
  assert.deepEqual(planLead(`이 숫자라면 해 볼 만합니다. 조건은 하루 51잔 이상 팔기입니다.${rest}`), { title: "해 볼 만합니다", detail: "조건은 하루 51잔 이상 팔기입니다.", first: "월 고정비를 항목별로 적습니다." });
  // 오늘 할 일은 마지막 장의 끝 문장이 있으면 그것 — 토막말이 아닌 온전한 문장
  const go = `이 숫자라면 해 볼 만합니다. 조건은 하루 51잔 이상 팔기입니다.${rest}`;
  for (const [closing, first] of [
    ["## 지켜야 할 선\n멈춥니다.\n\n오늘은 네일 면허증을 찾아 사진 한 장을 찍어 둡니다.", "네일 면허증을 찾아 사진 한 장을 찍어 둡니다."],
    ["선입니다.\n\n오늘 할 일은 하나, '유통 전략' 장의 다섯 질문을 부동산 세 곳에 문자로 보내는 것입니다.", "'유통 전략' 장의 다섯 질문을 부동산 세 곳에 문자로 보내는 것입니다."],
    // 저장될 때 시스템이 그 뒤에 돈 표를 붙인다 — 그래도 같은 문장
    ["오늘은 네일 면허증을 찾아 사진 한 장을 찍어 둡니다.\n\n## 가진 돈 나누기\n\n| 순서대로 떼어 둘 돈 | 금액 |\n| --- | ---: |\n| 비상금 | 540만 원 |\n\n목표를 채웠을 때 270만 원입니다.", "네일 면허증을 찾아 사진 한 장을 찍어 둡니다."],
    ["첫걸음이 중요합니다.", "월 고정비를 항목별로 적습니다."], [undefined, "월 고정비를 항목별로 적습니다."],
  ] as const) assert.equal(planLead(go, closing)?.first, first);
  // 결론이 길면 되는 길과 지금 조건 사이에서 문단을 나눈다 — 나눠도 카드는 같은 말을 한다
  const long = "길은 있습니다. 가격을 500원 올리면 해 볼 만한 숫자가 됩니다. 지금 조건 그대로는 어렵습니다. 모자랍니다.";
  assert.equal(splitWay(long), long.replace(" 지금", "\n\n지금")); assert.equal(splitWay(splitWay(long)), splitWay(long));
  assert.deepEqual(planLead(splitWay(long + rest)), planLead(long + rest));
  // 계약 전에 볼 것(대장)은 셋째 문단으로 — 되는 길, 막힌 까닭과 한 덩어리로 섞이지 않게
  const deed = `${long} 건축물대장에 오피스텔(업무시설)로 적힌 호실에서는 신고가 되지 않습니다.`;
  assert.equal(splitWay(deed).split("\n\n").length, 3); assert.equal(splitWay(splitWay(deed)), splitWay(deed)); assert.deepEqual(planLead(splitWay(deed)), planLead(deed));
  for (const text of [undefined, "", "예전 계획서의 첫 문단입니다.", `가격이나 고정비를 조금 바꾸는 것으로는 되지 않습니다.${rest}`]) assert.equal(planLead(text), null);
}
// 화면 — 다 쓴 계획서의 마지막 장에만
assert.match(readFileSync(new URL("../app/plan/document/DocumentWorkspace.tsx", import.meta.url), "utf8"), /showNext && planId && !editing && !factMode && \(continuous \|\| chapter === grouped\.length - 1\) && <StartPath/);
// 어느 줄까지 갔는지 센다 — 사업 이름이나 내용은 보내지 않는다
{
  const screen = readFileSync(new URL("../app/plan/document/DocumentWorkspace.tsx", import.meta.url), "utf8"), calls = [...screen.matchAll(/trackFunnel\("(start_path_[a-z]+)", \{([^}]*)\}/g)];
  assert.deepEqual(calls.map(call => call[1]).sort(), ["start_path_click", "start_path_view"]);
  for (const [, name, meta] of calls) { assert.ok((funnelEventNames as readonly string[]).includes(name)); assert.doesNotMatch(meta, /title|name|answers|plan\./); }
}
console.log("rule-start-path ok");
