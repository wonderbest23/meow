/*
 * 손님 여정 2회차 점검(2026-11-30, #497 반영 뒤 가짜 AI 미리보기 86장면)에서 나온 10가지를 구조로 고친 것 — 다시 깨지지 않게 지킨다.
 * 화면 확인은 외장하드의 after/ 캡처, 여기서는 규칙(순수 함수)과 연결(소스)을 본다.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanUnderstood, understoodAnswers, WORKPLACE_SIGNAL } from "../lib/plan-builder/idea-understanding";
import { applyCoachReply, COACH_KEY, COACH_TYPES } from "../lib/plan-builder/coach";
import { applyUnderstood, createIntake, intakeQuestions } from "../lib/plan-builder/intake-core";
import { INTAKE_KEY } from "../lib/plan-builder/intake-types";
import { breakEvenPer, cashflowFromFields, cashflowMarkdown, cashflowReference } from "../lib/plan-builder/cashflow-scenarios";
import { journeyGuide } from "../lib/plan-builder/journey-guides";
import { standingJourneyGuide } from "../lib/plan-builder/journey";
import { planStage } from "../lib/plan-builder/business-hub";
import { chaptersForType } from "../lib/plan-builder/blueprint";
import type { Plan } from "../lib/plan-builder/plan-store";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
let passed = 0;
const ok = (fn: () => void) => { fn(); passed += 1; };

const sentence = "아파트 단지 상가 1층에서 혼자 수제 도시락을 포장으로 파는 가게";
const at = new Date().toISOString();
const coach = applyCoachReply(null, { title: "단지 앞 수제 도시락", message: "정리했어요.", stage: "startup", depth: "quick", ready: true, suggestions: [], fields: [
  { key: "business", value: sentence, basis: "user", quote: sentence, messageId: "first" },
] }, { id: "first", role: "user", at, text: sentence });

// 1 — '이렇게 알아들었어요'에는 손님이 말한 것만: 운영 범위의 업종 기준값('하루 60개')은 빠지고, 일할 곳('상가 1층')은 들어간다
ok(() => {
  const understood = cleanUnderstood({ staff: "solo", staffQuote: "혼자", place: "shop", placeQuote: "상가 1층" }, sentence);
  assert.equal(understood.placeQuote, "상가 1층", "근거 구절을 남긴다");
  const long = cleanUnderstood({ place: "shop", placeQuote: "단지 상가 1층에서 혼자 수제 도시락을 포장으로 파는 가게" }, sentence);
  assert.equal(long.place, "shop");
  assert.equal(long.placeQuote, undefined, "문장처럼 긴 구절은 줄에 쓰지 않는다");
  const intake = createIntake(coach, "startup", at);
  const questions = intakeQuestions(intake, coach);
  const items = understoodAnswers(understood, questions, "대표자 혼자 / 하루 60개");
  const capacity = items.find(item => questions.find(question => question.id === item.questionId)?.fieldKey === "capacity");
  assert.ok(capacity, "운영 범위 답이 나온다");
  assert.equal(capacity!.value, "대표자 혼자 / 하루 60개", "계산에 쓰는 값은 그대로(말하지 않은 양은 기준값)");
  assert.equal(capacity!.quote, "대표자 혼자", "보이는 말에는 읽은 쪽만");
  assert.equal(items.find(item => item.questionId === WORKPLACE_SIGNAL)?.quote, "상가 1층");
  // 저장 — 기준값으로 채운 칸만 바꾸므로 운영 범위를 기준값으로 먼저 넣어 둔다
  intake.answers[capacity!.questionId] = { status: "answered", value: "대표자 혼자 / 하루 60개", messageId: "r:estimate", at };
  applyUnderstood(coach, intake, items, "r", at);
  assert.equal(intake.answers[capacity!.questionId].quote, "대표자 혼자");
  assert.equal(coach.fields.find(field => field.key === "capacity")?.quote, "대표자 혼자", "화면이 다시 읽는 칸의 인용도 읽은 쪽만");
  assert.equal(intake.workplace, "shop");
  assert.equal(intake.workplaceQuote, "상가 1층");
});
ok(() => {
  // 양을 말했으면 양도 보인다
  const intake = createIntake(coach, "startup", at), questions = intakeQuestions(intake, coach);
  const items = understoodAnswers({ count: { period: "하루", number: 40, unit: "개" } }, questions, "대표자 혼자 / 하루 60개");
  assert.equal(items.find(item => questions.find(question => question.id === item.questionId)?.fieldKey === "capacity")?.quote, "하루 40개");
});
ok(() => {
  const intakeUi = read("../app/plan/chat/BusinessIntake.tsx");
  assert.match(intakeUi, /plan\.intake\.workplaceQuote \? \[\{ id: "__workplace", label: "일할 곳"/, "일할 곳이 알아들은 줄에 보인다");
  assert.match(read("../lib/plan-builder/intake-command.ts"), /quote: z\.string\(\)\.max\(200\)\.optional\(\)/, "저장 명령이 읽은 말을 받는다");
});

// 2 — 본전은 올린다: 313개 ÷ 26일은 12가 아니라 13(12개로는 모자란다)
ok(() => {
  assert.equal(breakEvenPer(313, 26), 13);
  assert.equal(breakEvenPer(312, 26), 12, "나누어떨어지면 그대로");
  assert.equal(breakEvenPer(1, 26), 1);
  const flow = cashflowFromFields([{ key: "capacity", value: "대표자 혼자 / 하루 60개" }], { unitPrice: 9000, unitVariableCost: 3500, monthlyFixedCost: 1_500_000 })!;
  const daily = breakEvenPer(flow.breakEven, flow.days);
  assert.ok(daily * flow.days * flow.contribution >= flow.monthlyFixedCost, "하루 본전만큼 팔면 월 비용을 메운다");
  assert.ok((daily - 1) * flow.days * flow.contribution < flow.monthlyFixedCost, "하나 덜 팔면 모자란다");
  const doc = `${cashflowMarkdown(flow)}\n${cashflowReference(flow)}`;
  assert.match(doc, new RegExp(`하루 약 ${daily}개`), "계획서 돈 장도 같은 하루 본전");
  assert.match(doc, new RegExp(`하루 환산\\(월 ${flow.days}일 영업 가정\\): 본전 하루 약 ${daily}개`), "하루 환산 줄도 올린 값");
});
ok(() => {
  const strip = read("../app/plan/document/MoneyStrip.tsx");
  assert.match(strip, /easy\.perDay \? easy\.dailyBreakEven : easy\.breakEven/, "숫자 띠는 계산 모듈의 하루 본전을 쓴다");
  assert.ok(!/Math\.round\(easy\.breakEven \/ days/.test(strip), "숫자 띠가 따로 반올림하지 않는다");
  assert.match(read("../lib/plan-builder/executive-summary.ts"), /dailyBreakEven: breakEvenPer\(flow\.breakEven, flow\.days\)/);
});

// 3 — 새로고침해도 다음 단계 안내가 남는다(주소에 guide 가 없어도). 휴대폰에서는 '오른쪽 목록'이라 하지 않는다
const plan = (complete: boolean): Plan => {
  const keys = chaptersForType(COACH_TYPES.startup).flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`));
  return { id: "walkthrough-2", title: coach.business.name, createdAt: at, updatedAt: at, planType: COACH_TYPES.startup,
    sections: complete ? Object.fromEntries(keys.map(key => [key, { markdown: "본문", html: "", generatedAt: at }])) as unknown as Plan["sections"] : {},
    answers: { [COACH_KEY]: { state: coach }, [INTAKE_KEY]: { state: createIntake(coach, "startup", at) } } };
};
ok(() => {
  assert.equal(standingJourneyGuide(plan(true), null), null, "홈페이지 상태를 모르면 안내하지 않는다");
  assert.equal(standingJourneyGuide(plan(false), "none"), null, "계획서가 덜 됐으면 안내하지 않는다");
  assert.equal(standingJourneyGuide(plan(true), "none"), "plan-complete");
  assert.equal(standingJourneyGuide(plan(true), "draft"), "plan-complete");
  assert.equal(standingJourneyGuide(plan(true), "published"), "homepage-published");
});
ok(() => {
  assert.match(journeyGuide("homepage-published", "p1", { listBeside: true }).message, /오른쪽 목록/, "PC 에서 옆에 목록이 열렸을 때만");
  const narrow = journeyGuide("homepage-published", "p1", {}).message;
  assert.ok(!/오른쪽/.test(narrow), "휴대폰에는 오른쪽 목록이 없다");
  assert.match(narrow, /첫 준비 단계 열기/, "아래 단추를 가리킨다");
  assert.match(read("../app/plan/chat/BusinessIntake.tsx"), /standingJourneyGuide\(guidePlan, guideHomepage\)/);
  assert.match(read("../app/plan/chat/BusinessIntake.tsx"), /listBeside: pro && !!guideShown/, "새로고침한 PC 는 옆 칸이 목록이 아닐 수 있다");
});

// 4 — 시작 준비가 남았으면 유지보수의 '지금 할 일'(실적 기록)은 그리지 않는다
ok(() => {
  assert.match(read("../app/plan/workspace/OperationsHub.tsx"), /\{!launchPending && <div className=\{styles\.now\}>/);
  assert.match(read("../app/plan/workspace/BusinessWorkspace.tsx"), /launchPending=\{embedded && !isSamplePlan\(plan\.id\) && launchProgress\(plan, homepage\.status\) !== "done"\}/);
});

// 5 — 서버 초안이 바뀌어 와도 화면에 저장 안 한 수정이 없으면 충돌이 아니다
ok(() => {
  const screen = read("../app/plan/homepage/HomepageScreen.tsx");
  const update = screen.slice(screen.indexOf("const updateSite = "), screen.indexOf("const applySourceSite"));
  assert.match(update, /if \(draft && landingDraftFingerprint\(draft\) !== landingDraftFingerprint\(held\.draft\)\) \{\s*setMessage\("다른 화면에서 초안이 바뀌었어요/, "충돌은 저장 안 한 수정이 있을 때만");
  assert.match(update, /siteRef\.current = next; setSite\(next\); setDraft\(next\.draft\);/, "고친 게 없으면 새 초안을 받는다");
});

// 6 — 편집기가 열려 있다는 것만으로 '나갈까요?'를 묻지 않는다(편집기가 저장 상태를 알린다)
ok(() => {
  assert.match(read("../components/brainwave-editor.tsx"), /const dirtyNow = !isSaved \|\| persistence\.saving \|\| !!uploading;/);
  const screen = read("../app/plan/homepage/HomepageScreen.tsx");
  assert.match(screen, /builderOpen && builderDirty !== false/);
  assert.match(screen, /onDirtyChange: setBuilderDirty/);
});

// 7 — 큰 제목을 고친 뒤 '사업 이름도 바꿀까요?'를 놓쳐도 한 줄 + 단추로 남는다
ok(() => {
  const screen = read("../app/plan/homepage/HomepageScreen.tsx");
  assert.match(screen, /oneulstart:name-ask:/, "묻지 못한 이름을 사업마다 기억한다");
  assert.match(screen, /noteTitleEdit\(\{ \.\.\.draft, pageData \}\)/, "편집기가 저장할 때 적어 둔다(닫기 전에 떠나도 남는다)");
  assert.match(screen, /data-name-ask[\s\S]{0,300}사업 이름 바꾸기/);
});

// 8 — 같은 사업의 단계 이름은 한 함수(planStage)로: 내 사업 목록과 내 계정이 같다
ok(() => {
  const hub = { status: "문서 완성", statusTone: "success" as const, complete: true, documents: ["a"] };
  assert.equal(planStage(hub, "published", true).label, "유지보수");
  assert.equal(planStage(hub, "published", false).label, "홈페이지 공개 중");
  assert.equal(planStage(hub, "none", false).label, "계획서 완성");
  assert.equal(planStage({ ...hub, status: "수정 내용 반영 필요" }, "published", true).label, "수정 내용 반영 필요");
  const me = read("../app/plan/me/page.tsx");
  assert.match(me, /usePlanStage\(plan\)/);
  assert.ok(!/\{hub\.status\}<\/StatusBadge>/.test(me), "내 계정이 따로 정한 상태 이름을 쓰지 않는다");
  assert.match(read("../app/plan/PlanList.tsx"), /import \{ usePlanStage \} from "\.\/use-plan-stage";/);
});

// 9 — 문의 양식이 보이면 아래 고정 '문의하기'는 뺀다
ok(() => {
  const client = read("../components/public-landing-client.tsx");
  assert.match(client, /new IntersectionObserver/);
  assert.match(client, /formInView \? quickAll\.filter\(action => action\.key !== "form"\) : quickAll/);
});

// 10 — 색칠 켜짐/꺼짐을 글로도, 가격 창은 색에 기대지 않는 말로
ok(() => {
  assert.match(read("../app/plan/document/DocumentWorkspace.tsx"), /\{emphasis \? "켜짐" : "꺼짐"\}/);
  assert.ok(!/노란 금액/.test(read("../app/plan/document/FactEdit.tsx")));
});

console.log(`walkthrough-fixes-2: ${passed} checks passed`);
