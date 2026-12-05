/*
 * 손님 여정 점검(2026-11-30, 가짜 AI 미리보기 76장면)에서 나온 10가지를 구조로 고친 것 — 다시 깨지지 않게 지킨다.
 * 화면 확인은 외장하드의 after/ 캡처, 여기서는 규칙(순수 함수)과 연결(소스)을 본다.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clipName } from "../lib/plan-builder/coach-design";
import { landingSlugAfterRename } from "../lib/landing/domain";
import { cleanUnderstood, understoodAnswers, WORKPLACE_SIGNAL } from "../lib/plan-builder/idea-understanding";
import { applyCoachReply, COACH_KEY, COACH_TYPES } from "../lib/plan-builder/coach";
import { createIntake } from "../lib/plan-builder/intake-core";
import { INTAKE_KEY } from "../lib/plan-builder/intake-types";
import { launchDefaults, launchSchema, launchStatus, launchSteps } from "../lib/plan-builder/business-launch";
import { journeyGuide } from "../lib/plan-builder/journey-guides";
import type { Plan } from "../lib/plan-builder/plan-store";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
let passed = 0;
const ok = (fn: () => void) => { fn(); passed += 1; };

// 4 — 이름은 낱말 중간에서 자르지 않는다(… 도 붙이지 않는다). 한 낱말이 넘치면 쓰지 않는다
ok(() => assert.equal(clipName("동네 수제 도시락", 20), "동네 수제 도시락"));
ok(() => assert.equal(clipName("단골 고객 기준의 합성 설명입니다.", 16), "단골 고객 기준의 합성"));
ok(() => assert.equal(clipName("아주아주긴한낱말로만된이름이에요요요요요", 10), ""));
ok(() => assert.ok(!/…$/.test(clipName("주 2회 제공 기준의 합성 설명입니다.", 20))));

// 3 — 이름을 바꾸면 공개 전·저절로 만든 주소는 새 이름을 따라가고, 공개한 주소 · 직접 고친 주소는 그대로
ok(() => {
  const next = landingSlugAfterRename("ju-2hoe-jegong-e264", "주 2회 제공 기준의 합성 설", "단지 앞 수제 도시락", false);
  assert.match(next, /^danji-ap-suje-[0-9a-f]{4}$/);
});
ok(() => assert.equal(landingSlugAfterRename("ju-2hoe-jegong-e264", "주 2회 제공 기준의 합성 설", "단지 앞 수제 도시락", true), "ju-2hoe-jegong-e264", "한 번 공개한 주소는 그대로"));
ok(() => assert.equal(landingSlugAfterRename("my-lunch", "주 2회 제공 기준의 합성 설", "단지 앞 수제 도시락", false), "my-lunch", "직접 고친 주소는 그대로"));

// 6 — 첫 문장에 일할 곳이 있으면(근거 구절이 원문에 있을 때만) 시작 준비의 '가게 · 사무실'이 그걸 따른다
const sentence = "아파트 단지 상가 1층에서 혼자 수제 도시락을 포장으로 파는 가게";
ok(() => {
  assert.equal(cleanUnderstood({ place: "shop", placeQuote: "아파트 단지 상가 1층" }, sentence).place, "shop");
  assert.equal(cleanUnderstood({ place: "shop", placeQuote: "역 앞 매장" }, sentence).place, undefined, "원문에 없는 근거는 버린다");
  assert.deepEqual(understoodAnswers({ place: "shop" }, []).find(item => item.questionId === WORKPLACE_SIGNAL)?.value, "shop");
});
const at = new Date().toISOString();
const coach = applyCoachReply(null, { title: "단지 앞 수제 도시락", message: "정리했어요.", stage: "startup", depth: "quick", ready: true, suggestions: [], fields: [
  { key: "business", value: sentence, basis: "user", quote: sentence, messageId: "first" },
] }, { id: "first", role: "user", at, text: sentence });
const plan = (workplace?: "shop" | "home"): Plan => ({ id: "walkthrough", title: coach.business.name, createdAt: at, updatedAt: at, planType: COACH_TYPES.startup, sections: {},
  answers: { [COACH_KEY]: { state: coach }, [INTAKE_KEY]: { state: { ...createIntake(coach, "startup", at), ...(workplace ? { workplace } : {}) } } } });
ok(() => assert.equal(launchDefaults(plan("shop")).workplace, "shop"));
ok(() => assert.equal(launchDefaults(plan("home")).workplace, "remote"));
ok(() => assert.equal(launchDefaults(plan()).workplace, "unknown", "적지 않았으면 예전처럼 모른다"));

// 6 — 홈페이지를 공개했으면 '홈페이지를 열었는지 확인해요'는 끝난 것
ok(() => {
  const state = launchSchema.parse({ purpose: "launch", configured: true });
  const published = launchSteps(plan(), state, { homepage: "published" }).find(step => step.id === "website")!;
  assert.equal(launchStatus(state, published), "done");
  assert.equal(published.decidedNote, "홈페이지를 이미 공개했어요");
  assert.equal(launchStatus(state, launchSteps(plan(), state, { homepage: "draft" }).find(step => step.id === "website")!), "pending");
});

// 8 — 홈페이지 초안이 있으면 '초안 만들기'를 다시 권하지 않는다
ok(() => {
  assert.equal(journeyGuide("plan-complete", "p1", {}).actions[0].label, "홈페이지 초안 만들기");
  const drafted = journeyGuide("plan-complete", "p1", { homepage: "draft" });
  assert.equal(drafted.actions[0].label, "홈페이지 다듬기");
  assert.match(drafted.message, /만든 초안이 있어요/);
});
ok(() => {
  const intake = read("../app/plan/chat/BusinessIntake.tsx");
  assert.ok(!/const prefill = journeyGuide\(urlGuide, loadedPlanId\)\.prefill;\s*if \(prefill/.test(intake), "단계 문장을 입력칸에 넣지 않는다");
  assert.match(intake, /shownGuide\?\.prefill && studioRoute === "chat" \? \[\{ label: shownGuide\.prefill, fill: shownGuide\.prefill \}\]/, "추천 칩으로 보인다");
});

// 2 — 동의 체크칸은 앱 색이 없는 공개 홈페이지에서도 보인다(색마다 기본값)
ok(() => {
  const css = read("../components/consent-list.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/var\(--app-[a-z-]+\)/.test(css), "앱 색을 기본값 없이 쓰지 않는다");
  assert.match(css, /--consent-line: var\(--app-line-strong, #[0-9a-f]{6}\);/);
});

// 5 — 시작 준비가 남았으면 넷째 칸 이름은 '시작 준비', 준비 카드가 유지보수 첫 화면보다 먼저
ok(() => {
  const studio = read("../app/plan/studio/Studio.tsx");
  assert.match(studio, /studioTabLabel\(id, \{ open: careOpen && !launchPending, operating \}\)/);
  const workspace = read("../app/plan/workspace/BusinessWorkspace.tsx");
  assert.ok(workspace.indexOf("careOpen && launchFront && !app && launchBlock") < workspace.indexOf("careOpen && !app && <OperationsHub"), "준비 카드가 먼저");
});

// 7 — 첫 답은 '이렇게 알아들었어요: …' 한 줄, '나머지는 먼저 채웠어요'는 대화에 깔지 않는다
ok(() => {
  const panels = read("../app/plan/chat/intake-ui/IntakePanels.tsx");
  assert.match(panels, /if \(typedStart && message\.role === "assistant" && isFillNotice\(message\.text\)\)/);
  assert.match(read("../app/plan/chat/BusinessIntake.tsx"), /`이렇게 알아들었어요: \$\{summary\}`/);
});

// 9 · 10 — 글자 꺾임, 공개 뒤 단추, 숫자 강조 이름, 결제 전 고치기 안내
ok(() => {
  const css = read("../app/plan/document/DocumentWorkspace.module.css");
  assert.match(css, /\.factPopover footer \.primary \{ flex:none; white-space:nowrap; \}/);
  assert.match(css, /\.readingBar\[data-fact-mode\] \.tocToggle \{ min-width:min\(100%, 9rem\); \}/);
  assert.match(read("../app/plan/studio/Studio.tsx"), /rightTab === "homepage" && homepage === "published" && publicUrl[\s\S]{0,200}>공유<\/button>/);
  assert.match(read("../app/plan/document/DocumentWorkspace.tsx"), /금액·숫자에 색 칠하기/);
  assert.match(read("../app/plan/homepage/HomepageScreen.tsx"), /글·사진 고치기와 공개는 로그인하면 열려요\(무료\)/);
});

console.log(`walkthrough-fixes: ${passed} checks passed`);
