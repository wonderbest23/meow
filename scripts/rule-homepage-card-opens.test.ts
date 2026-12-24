/*
 * 규칙: 대화가 홈페이지 카드를 냈으면, 그 카드를 눌렀을 때 홈페이지가 열린다 — 물음이나 다른 단계가 먼저 나오지 않는다.
 *
 * 깨졌던 것(2026-12-24 운영 앱 · 예시 사업 열 개): 대화의 [홈페이지 · 열기] 카드를 누르면 가격대 · 원가 · '일주일에 몇 시간' 물음과
 * 100초쯤 걸리는 '사업 방향을 정리하고 있어요'가 먼저 나왔다. 카드는 '대표 상품 · 고객을 알면' 섰는데(make_homepage),
 * 작업실 홈페이지 칸은 '대화를 마쳐야' 열렸다 — 조건이 두 곳에 따로 있었다.
 *
 * 구조: 조건은 한 곳(lib/landing/from-plan.ts homepageOpensFor) — 카드(lib/talk/plan-optional.ts) · 서버 초안(app/api/plan/landing 의 planLandingReadiness 와 같은 입력) ·
 * 작업실 칸 잠금(lib/plan-builder/studio.ts studioLockedStep 의 homepageReady)이 모두 이것을 본다.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { homepageOpensFor, planLandingReadiness } from "../lib/landing/from-plan";
import { homepageFillPrompt } from "../lib/landing/ai-fill";
import { studioLockedStep, studioSteps } from "../lib/plan-builder/studio";
import { COACH_KEY, COACH_VERSION, type CoachState } from "../lib/plan-builder/coach";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const steps = (chat: "done" | "active") => studioSteps([
  { id: "chat" as const, state: "active" as const }, { id: "document" as const, state: "todo" as const },
  { id: "homepage" as const, state: "todo" as const }, { id: "care" as const, state: "todo" as const },
], chat === "done");

// 1) 칸 잠금 — 대화를 마치지 않았어도 홈페이지를 세울 만큼 알면 열린다 · 모르면 그대로 막힌다 · 다른 칸은 그대로
assert.equal(studioLockedStep("homepage", steps("active"), false, true), null, "세울 만큼 알면 대화를 마치기 전에도 홈페이지 칸이 열린다");
assert.equal(studioLockedStep("homepage", steps("active"), false, false), "homepage", "모르면 막힌다(물음으로 간다)");
assert.equal(studioLockedStep("homepage", steps("active"), false), "homepage", "넷째 인자를 안 주면 예전 그대로");
assert.equal(studioLockedStep("plan", steps("active"), false, true), "document", "계획서 칸은 이 조건으로 열리지 않는다");
assert.equal(studioLockedStep("operations", steps("active"), false, true), "care", "유지보수 칸도 열리지 않는다");
assert.equal(studioLockedStep("homepage", steps("done"), true, false), null, "대화를 마쳤으면 예전처럼 열린다");

// 2) 조건은 한 곳 — 카드 · 서버 · 작업실이 같은 답
const coach: CoachState = {
  version: COACH_VERSION, revision: 1, stage: "startup", depth: "quick", ready: false, messages: [], suggestions: [],
  business: { name: "달콤공방", description: "", role: "", industry: "", region: "", stage: "사업 기획" },
  fields: [
    { key: "offer", value: "선물용 구움과자 세트", basis: "user", quote: "선물용 구움과자 세트", messageId: "a" },
    { key: "customer", value: "선물을 찾는 직장인", basis: "user", quote: "선물을 찾는 직장인", messageId: "a" },
  ],
};
/* 대화를 마치지 않은 사업(ready false · 사업 방향 없음) — 대표 상품 · 고객만 안다 */
const known = { title: "달콤공방", answers: { [COACH_KEY]: { state: coach } } as Record<string, Record<string, unknown>> };
const onlyOffer = { title: "달콤공방", answers: { [COACH_KEY]: { state: { ...coach, fields: coach.fields.slice(0, 1) } } } as Record<string, Record<string, unknown>> };
assert.equal(homepageOpensFor(known).ready, true, "대표 상품 · 고객을 알면 연다(대화를 마쳤는지 · 사업 방향은 보지 않는다)");
assert.equal(homepageOpensFor(onlyOffer).ready, false, "고객을 모르면 열지 않는다");
assert.equal(studioLockedStep("homepage", steps("active"), false, homepageOpensFor(known).ready), null, "그 사업의 홈페이지 칸은 열린다");
assert.equal(studioLockedStep("homepage", steps("active"), false, homepageOpensFor(onlyOffer).ready), "homepage", "모자란 사업은 물음으로");
for (const plan of [
  { title: "빈 사업", answers: {} }, known, onlyOffer,
] as Array<{ title: string; answers: Record<string, Record<string, unknown>> }>) {
  const one = homepageOpensFor(plan);
  const server = planLandingReadiness({ planTitle: plan.title, business: {}, answers: plan.answers, contactEmail: "someone@example.com" });
  assert.deepEqual(one, server, "한 곳 판정 = 서버의 초안 만들기 조건(연락처 메일은 준비 조건에 들지 않는다)");
}
assert.equal(homepageOpensFor({ title: "빈 사업", answers: {} }).ready, false, "아무것도 모르면 열지 않는다");

// 3) 세 곳이 그 한 곳을 쓴다
const tool = read("lib/talk/plan-optional.ts");
assert.ok(tool.includes("const readiness = homepageOpensFor(now.plan);"), "대화의 홈페이지 카드는 한 곳 판정을 쓴다");
assert.ok(!tool.includes("planLandingReadiness("), "카드 쪽에 조건을 따로 적지 않는다");
const studio = read("app/plan/studio/Studio.tsx");
assert.ok(studio.includes('studioLockedStep(tab, steps, workspaceOpen, tab === "homepage" && homepageOpensFor(plan).ready)'), "작업실 칸 잠금도 한 곳 판정을 쓴다");
const route = read("app/api/plan/landing/route.ts");
assert.ok(route.includes("const source = { planTitle: plan.title, business: {}, answers: plan.answers, contactEmail: access.email ?? \"\" };") && route.includes("planLandingReadiness(source)"), "서버는 같은 입력(제목 · 답)으로 같은 함수를 부른다");

// 4) 같은 홈페이지로 가는 다른 입구 — 왼쪽 메뉴의 홈페이지 줄도 같은 조건(칸은 열렸는데 메뉴는 '잠김'이면 어긋난다 · 독립 대조 2026-12-24)
const rail = read("app/plan/BusinessRailTree.tsx");
assert.ok(rail.includes("const homepageReady = useMemo(() => homepageOpensFor(plan).ready, [plan]);"), "왼쪽 메뉴도 한 곳 판정을 쓴다");
assert.ok(rail.includes('const reachable = step.id === "homepage" && homepageReady ? true : step.id === "care" || step.id === "launch" || step.id === "homepage" ? workspaceOpen :'), "홈페이지 줄은 준비됐으면 열리고 아니면 예전 조건 · 개업 준비 · 유지보수 줄은 그대로");
/* 여는 조건을 따로 적은 곳이 더 없다 — homepage 를 workspaceOpen 만으로 막는 줄은 studioLockedStep 의 한 줄(준비 판정 뒤)뿐 */
const lockLines = [rail, studio, read("lib/plan-builder/studio.ts")].join("\n").split("\n").filter((line) => /"homepage"/.test(line) && /workspaceOpen/.test(line) && !/homepageReady|homepageOpensFor/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line));
assert.deepEqual(lockLines.map((line) => line.trim()), ['if (step === "homepage") return workspaceOpen ? null : step;'], "준비 판정 없이 홈페이지를 막는 줄은 이 한 줄뿐(바로 앞줄이 준비됐으면 연다)");
assert.ok(read("lib/plan-builder/studio.ts").includes('  if (step === "homepage" && homepageReady) return null;\n  if (step === "homepage") return workspaceOpen ? null : step;'), "그 줄 바로 앞이 준비 판정");

// 5) 대화를 마치기 전에 연 홈페이지의 뒤로가기는 잠긴 계획서가 아니라 대화로
const screen = read("app/plan/homepage/HomepageScreen.tsx");
assert.ok(screen.includes("setChatPending(Boolean(plan) && shouldResumeBusinessChat(plan!));") && screen.includes("chatPending ? businessChatHref(screenPlanId) :"), "뒤로가기 — 대화를 안 마쳤으면 대화로");

// 6) 사업 방향 없이 채우는 글 — 손님의 사업 소개(첫 말)가 재료로 간다 · 방향이 있으면 그 한 줄 소개가 대신한다
{
  const about = "분당 정자동에서 꽃집을 열려고 해요. 포장으로만 팔아요.";
  const withAbout = { id: "p", title: "꽃담", answers: { [COACH_KEY]: { state: { ...coach, business: { ...coach.business, description: about } } } } };
  assert.ok(homepageFillPrompt(withAbout as never).user.includes(`손님이 한 사업 소개: ${about}`), "사업 방향이 없으면 사업 소개를 넘긴다");
  assert.ok(!homepageFillPrompt(known as never).user.includes("손님이 한 사업 소개"), "소개가 없으면 줄도 없다");
}

console.log("rule-homepage-card-opens: 홈페이지 카드가 섰으면 누를 때 홈페이지가 열린다 — 조건 한 곳(카드 · 서버 · 작업실 칸) — 통과");
