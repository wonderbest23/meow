import assert from "node:assert/strict";
import type { CoachState } from "../lib/plan-builder/coach";
import type { IntakeState, IntakeValue } from "../lib/plan-builder/intake-types";
import type { ServerPlan } from "../lib/plan-builder/plan-server-store";
import type { LLMConfig } from "../lib/llm/complete";

/*
 * 규칙: 계획서는 짧고 읽기 쉽다(사업계획서 품질기준 12번, docs/사업계획서-품질기준-최종본-2026-10-09.md).
 *   1) 장별 분량 예산은 한 곳(lib/plan-builder/length-budget.ts)의 표이고, 채점 한도(scripts/plan-eval/grade-code.ts THRESHOLDS)를 넘지 않는다.
 *      예산은 표와 시스템이 붙이는 계산 블록까지 넣은 장 전체 글자 수이고, 프롬프트는 장마다 그 숫자를 받는다(손님에게는 보이지 않는 작성 안내).
 *   2) 시스템이 붙이는 계산 블록은 그 장 예산 안에 든다 — 돈 장 블록이 크면 지켜야 할 선 묶음을 실행 요약 끝으로 옮기고, 두 묶음을 합치면 내용이 하나도 빠지지 않는다.
 *   3) 숫자의 풀이는 그 숫자를 맡은 장 한 곳에서만 — 다른 장은 숫자와 '○○ 장' 한 마디만(지시문 · 장 역할 · 계산 블록).
 *   4) 저장 직전 글에는 괄호 안의 괄호가 없다(AI 본문은 저장 전에 펴고, 계산 블록 · 참고 문장은 만드는 곳에서 없앤다).
 *   5) 표 칸은 명사나 '~합니다'로 끝난다 — '~함 · ~음 · ~삼'으로 줄여 끝내지 않는다(본문 말투 규칙이 '~합니다'라 그것을 따른다).
 *      이름 붙인 예외 하나: 돈 장의 '알아본 뒤 채움'은 칸 상태를 뜻하는 고정 이름표(plain-style.ts FIXED_CELL_LABELS).
 *   6) 장이 예산을 넘으면 품질 보완과 같은 길(patchSectionIssues)로 한 번 줄이고, 숫자 · 링크 · 소제목 · 표 모양 · 반드시 통과 항목의 말을 잃으면 받지 않는다(가짜 AI).
 *   7) '12주 할 일' 표의 주차 칸은 늘 'N주'(숫자만 온 칸은 저장 전에 코드가 'N주'로 — 칸 모양은 지시문이 정한 고정 꼴).
 * 왜(2026-12-13 망원동 카페 실제 AI 전체 점검): 12번만 떨어졌다 — 24,774자(20,000자 넘음) · 가장 긴 장 6,148자(돈 장, 계산 블록만 4,319자) ·
 *   같은 숫자 16번 · '대표 목표(흑자(본전 월 1,315잔 넘기기))' · 표 칸 '평일 아침에 삼'.
 * 숫자는 시험에 적지 않는다 — 한도는 채점 코드(THRESHOLDS), 예산은 length-budget.ts, 계산 숫자는 계산 결과에서 읽는다. 유료 AI 호출 없음.
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}

const AT = "2026-12-13T00:00:00.000Z";
type Case = { name: string; industry: string; business: string; fields: Array<[string, string]> };
// 사업 모양이 다른 여섯 가지 — 온라인 판매 · 매장 카페 · 예약 서비스 · 등록 과외 · 하루 판매 음식 · 집에서 만드는 상품(rule-plan-numbers-one-source와 같은 묶음 + 실제 점검 카페)
const CASES: Case[] = [
  { name: "중고 명품 가방(온라인)", industry: "retail_commerce", business: "검수한 중고 명품 가방 온라인 판매(스마트스토어·중고 거래 앱)", fields: [["offer", "검수한 중고 명품 가방"], ["customer", "20~40대 직장인"], ["price", "350,000원"], ["unitCost", "250,000원"], ["cost", "1,500,000원"], ["budget", "10,000,000원"], ["hoursPerWeek", "40시간"], ["capacity", "대표 혼자 / 한 달 60건"], ["goal", "6개월 안에 흑자"]] },
  { name: "망원동 카페(실제 점검)", industry: "food_beverage", business: "마포구 망원동 10평 동네 카페", fields: [["offer", "핸드드립 · 에스프레소 커피"], ["customer", "동네 주민"], ["price", "4,500원"], ["unitCost", "1,200원"], ["cost", "3,800,000원"], ["budget", "40,000,000원"], ["hoursPerWeek", "60시간"], ["capacity", "대표 혼자 / 하루 120잔"], ["goal", "6개월 안에 흑자"]] },
  { name: "네일(서비스)", industry: "local_service", business: "연남동 1인 네일숍 매장", fields: [["offer", "젤 네일 기본·아트"], ["customer", "근처 직장인 20~30대 여성"], ["price", "50,000원"], ["unitCost", "8,000원"], ["cost", "1,800,000원"], ["budget", "20,000,000원"], ["hoursPerWeek", "48시간"], ["capacity", "대표 혼자 / 하루 6건"]] },
  { name: "과외(등록)", industry: "education", business: "대치동 중학생 1:1 수학 방문·화상 과외", fields: [["offer", "중학 수학 1:1 주 2회"], ["customer", "대치동 중학생 학부모"], ["price", "600,000원"], ["unitCost", "20,000원"], ["cost", "200,000원"], ["budget", "2,000,000원"], ["hoursPerWeek", "25시간"], ["capacity", "대표 혼자 / 한 달 8명"]] },
  { name: "도시락(하루 판매)", industry: "food_beverage", business: "망원동 1인 수제 도시락", fields: [["price", "9,000원"], ["unitCost", "3,500원"], ["cost", "2,000,000원"], ["budget", "15,000,000원"], ["hoursPerWeek", "45시간"], ["capacity", "대표자 혼자 / 하루 40개"], ["goal", "6개월 안에 손익분기"]] },
  { name: "캔들(스마트스토어)", industry: "retail_commerce", business: "집에서 만드는 수제 소이 캔들 스마트스토어", fields: [["offer", "수제 소이 캔들"], ["customer", "선물을 찾는 20~30대"], ["price", "25,000원"], ["unitCost", "8,000원"], ["cost", "300,000원"], ["budget", "5,000,000원"], ["hoursPerWeek", "20시간"], ["capacity", "대표 혼자 / 하루 20개 제작"]] },
];

async function main() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("plan length budget tests must not fetch"); };
  try {
    const { THRESHOLDS, gradeReadability } = await import("./plan-eval/grade-code");
    const budgetLib = await import("../lib/plan-builder/length-budget");
    const { PLAN_LENGTH_LIMITS, PLAN_REPEAT_MAX, FULL_SECTION_BUDGET, PROSE_MIN, APPENDED_BLOCK_MAX, sectionBudgets, sectionBudget, sectionCharCount, decisionBlockOwner, proseBudget } = budgetLib;
    const { PLAN_TYPE_SECTIONS, chaptersForType, financialTableOwner, chapterRef } = await import("../lib/plan-builder/blueprint");
    const { emptyCoach } = await import("../lib/plan-builder/coach-job");
    const { COACH_KEY, COACH_TYPES, coachContext } = await import("../lib/plan-builder/coach");
    const { INTAKE_KEY } = await import("../lib/plan-builder/intake-types");
    const { createIntake, applyIntakeAnswer, planFinancialReference } = await import("../lib/plan-builder/intake-core");
    const { intakeFinancialTable, intakeSectionBlocks } = await import("../lib/plan-builder/section-service");
    const { confirmedIntakeContext } = await import("../lib/plan-builder/intake-context");
    const generator = await import("../lib/plan-builder/section-generator");
    const { buildUserPrompt, sectionSystemPrompt, finishSection, shrinkToBudget, essentialsLost } = generator;
    const { SECTION_PROMPT_V3_EXAMPLES } = await import("../lib/plan-builder/section-prompt-v3");
    const { nestedParenLines, terseCells, politeTableCells, flattenNestedParensInMarkdown, FIXED_CELL_LABELS } = await import("../lib/plan-builder/plain-style");
    const { buildCashflowScenarios, cashflowMarkdownParts, cashflowMarkdown, cashflowReference, cashflowShapeFor } = await import("../lib/plan-builder/cashflow-scenarios");

    let serial = 0;
    const build = (item: Case) => {
      const coach: CoachState = emptyCoach();
      coach.stage = "startup"; coach.business.stage = "사업 기획";
      const intake: IntakeState = createIntake(coach, "startup", AT);
      const plan: ServerPlan = { id: `rule-plan-length-${serial}`, title: item.business, planType: COACH_TYPES.startup, createdAt: AT, updatedAt: AT, sections: {},
        answers: { [COACH_KEY]: { state: coach }, [INTAKE_KEY]: { state: intake } } };
      for (const [questionId, value] of [["industry", item.industry], ["business", item.business]] as Array<[string, IntakeValue]>) {
        applyIntakeAnswer(plan, coach, intake, { action: "answer", revision: coach.revision, requestId: `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`, questionId, value }, AT);
      }
      for (const [key, value] of item.fields) coach.fields.push({ key, value, basis: "user", quote: value, messageId: "m-test" } as CoachState["fields"][number]);
      const chapters = chaptersForType(plan.planType);
      const keys = chapters.flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`));
      const reference = planFinancialReference(coach, plan.answers);
      const intakeContext = confirmedIntakeContext(plan.answers);
      // 생성 경로(section-service.ts)와 같은 입력 — 장마다 붙는 블록은 intakeSectionBlocks에서
      const input = (key: string) => {
        const [chapterId, sectionId] = key.split("/");
        const chapter = chapters.find(entry => entry.id === chapterId)!;
        const blocks = intakeSectionBlocks(plan, coach, key);
        return { chapter, section: chapter.sections.find(entry => entry.id === sectionId)!, answers: {}, planId: plan.id, planType: plan.planType, business: coach.business, coachContext: coachContext(coach, reference), intakeContext,
          financialsMarkdown: blocks.financialsMarkdown, decisionsMarkdown: blocks.decisionsMarkdown, decisionsIn: blocks.decisionsIn, financialsReference: blocks.financialsMarkdown ? undefined : reference };
      };
      return { plan, coach, keys, reference, input, full: intakeFinancialTable(plan, coach, financialTableOwner(plan.planType)!)! };
    };
    const built = CASES.map(item => ({ item, ...build(item) }));
    const owner = financialTableOwner(COACH_TYPES.startup)!, decision = decisionBlockOwner(COACH_TYPES.startup)!;

    await rule("1) 한도는 채점 코드와 같은 값 — 올리지 않는다(장 · 문서 · 같은 숫자 반복)", () => {
      assert.equal(PLAN_LENGTH_LIMITS.sectionChars, THRESHOLDS.sectionCharsMax);
      assert.equal(PLAN_LENGTH_LIMITS.documentChars, THRESHOLDS.totalCharsMax);
      assert.equal(PLAN_REPEAT_MAX, THRESHOLDS.repeatedNumberMax);
      const sample = built[1].full;
      assert.equal(sectionCharCount(sample), gradeReadability({ only: sample }).value, "글자 수 세는 법이 채점과 같다(표 포함, ``` 빼고, 공백 하나)");
    });

    await rule("1) 계획서 종류마다 장별 예산 ≤ 장 한도, 합 ≤ 문서 한도, 모든 장에 예산이 있다", () => {
      for (const planType of [...new Set([...Object.keys(PLAN_TYPE_SECTIONS), ...Object.values(COACH_TYPES)])]) {
        const keys = chaptersForType(planType).flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`));
        const budgets = sectionBudgets(planType);
        assert.deepEqual(Object.keys(budgets).sort(), [...keys].sort(), `${planType}: 장마다 예산`);
        for (const key of keys) assert.ok(budgets[key] > 0 && budgets[key] <= THRESHOLDS.sectionCharsMax, `${planType} ${key}: ${budgets[key]}`);
        const sum = Object.values(budgets).reduce((total, value) => total + value, 0);
        assert.ok(sum <= THRESHOLDS.totalCharsMax, `${planType}: 합 ${sum}`);
      }
    });

    await rule("1) 프롬프트가 장마다 예산(표 · 붙는 블록 포함)을 받는다 — '표를 빼고'가 없다", () => {
      const { input, keys, plan } = built[1];
      const system = sectionSystemPrompt(input(keys[0]));
      assert.ok(keys.every(key => sectionSystemPrompt(input(key)) === system), "시스템 지시문은 장마다 같다(캐시)");
      assert.doesNotMatch(system, /표를 빼고/);
      for (const key of keys) {
        const prompt = buildUserPrompt(input(key));
        const budget = proseBudget(plan.planType, key, [input(key).financialsMarkdown, input(key).decisionsMarkdown]);
        assert.equal(budget.total, sectionBudget(plan.planType, key));
        assert.ok(prompt.includes(`분량: 이 장은 표·소제목을 모두 넣어 ${budget.total.toLocaleString("ko-KR")}자 안입니다`), `${key}: 장 예산`);
        if (budget.appended) assert.ok(prompt.includes(`본문은 표를 포함해 ${budget.prose.toLocaleString("ko-KR")}자 안으로 씁니다`), `${key}: 붙는 블록을 뺀 본문 예산`);
        assert.doesNotMatch(prompt, /표를 빼고/, key);
      }
    });

    for (const { item, plan, coach, full } of built) {
      await rule(`2) ${item.name}: 붙는 계산 블록이 장 예산 안 · 두 묶음을 합치면 빠진 줄이 없다`, () => {
        const money = intakeSectionBlocks(plan, coach, owner).financialsMarkdown!;
        const decisions = intakeSectionBlocks(plan, coach, decision).decisionsMarkdown ?? "";
        assert.ok(sectionCharCount(money) <= APPENDED_BLOCK_MAX, `돈 장 블록 ${sectionCharCount(money)}자 ≤ ${APPENDED_BLOCK_MAX}`);
        assert.ok(sectionCharCount(money) + PROSE_MIN <= sectionBudget(plan.planType, owner));
        assert.ok(sectionCharCount(decisions) + PROSE_MIN <= sectionBudget(plan.planType, decision), `지켜야 할 선 묶음 ${sectionCharCount(decisions)}자`);
        const shown = new Set(`${money}\n${decisions}`.split("\n").map(line => line.trim()).filter(Boolean));
        const missing = full.split("\n").map(line => line.trim()).filter(line => line && !shown.has(line));
        assert.deepEqual(missing, [], "한 장에 모두 붙일 때의 줄이 두 묶음 어딘가에 그대로 있다");
        assert.ok(FULL_SECTION_BUDGET <= THRESHOLDS.sectionCharsMax);
      });
    }

    await rule("2) 운영 중인 가게(목표 있음 · 없음)도 돈 장 블록이 예산 안", () => {
      const shape = cashflowShapeFor({ typeId: "store", description: "동네 김밥집 매장 운영" });
      for (const goal of ["6개월 안에 월 매출 1,200만원", undefined]) {
        const flow = buildCashflowScenarios({ unitPrice: 8000, unitVariableCost: 3000, monthlyFixedCost: 3_000_000, capacity: "대표 혼자 / 하루 100개", goal, operating: { actualVolume: 900 }, shape })!;
        const parts = cashflowMarkdownParts(flow);
        assert.equal(parts.decisions, "", "운영 중인 가게는 지켜야 할 선 묶음이 없다");
        assert.ok(sectionCharCount(parts.money) <= APPENDED_BLOCK_MAX, `${sectionCharCount(parts.money)}자`);
        assert.deepEqual(nestedParenLines(cashflowMarkdown(flow) + "\n" + cashflowReference(flow)), []);
        assert.deepEqual(terseCells(cashflowMarkdown(flow)), []);
      }
    });

    await rule("3) 숫자 풀이는 맡은 장 한 곳 — 지시문 · 장 역할 · 계산 블록", () => {
      const { input, keys, plan, coach } = built[1];
      const system = sectionSystemPrompt(input(keys[0]));
      assert.ok(system.includes(`한 건에 실제 남는 돈·본전 판매량·경우별 한 달 남는 돈·12개월 통장은 ${chapterRef(owner)}, 중단선·초기 지출 한도·한도 나누기·자리 판단·매출이 없어도 버티는 기간은 ${chapterRef(decision)}`), "숫자마다 풀이하는 장 하나");
      assert.match(system, /다른 장은 그 숫자를 풀지 않고 숫자 하나와 '자세한 계산은 ○○ 장' 한 마디만 씁니다/);
      const priceRole = system.split("\n").find(line => line.startsWith(`- ${chapterRef("strategy/price")}`))!;
      assert.doesNotMatch(priceRole, /한 건당 남는 돈은 이 장이 설명한다/, "가격 장은 남는 돈의 풀이를 맡지 않는다");
      assert.match(priceRole, /그 계산은 돈 숫자를 맡은 장을 가리킨다/);
      const moneyRole = system.split("\n").find(line => line.startsWith(`- ${chapterRef(owner)}`))!;
      assert.ok(moneyRole.includes(`중단선·초기 지출 한도·자리 판단·버티는 기간은 ${chapterRef(decision)}이 맡는다`), moneyRole);
      // 계산 블록: 초기 지출 한도의 식은 지켜야 할 선 묶음 한 곳에만
      const money = intakeSectionBlocks(plan, coach, owner).financialsMarkdown!, decisions = intakeSectionBlocks(plan, coach, decision).decisionsMarkdown!;
      assert.doesNotMatch(money, /초기 지출 한도:|중단선:|### 매출이 없어도 버티는 기간/);
      assert.match(decisions, /초기 지출 한도:[^\n]*=/);
      // 지시문: 돈 장은 옮긴 계산을 쓰지 않고, 실행 요약은 붙는 계산을 다시 풀지 않는다
      assert.ok(buildUserPrompt(input(owner)).includes(`시스템이 ${chapterRef(decision)} 끝에 붙이므로 이 장은 쓰지 않습니다`));
      const executive = buildUserPrompt(input(decision));
      assert.match(executive, /<decisions role="이 장 끝에 시스템이 붙이는 지켜야 할 선 계산">/);
      assert.match(executive, /본문은 그 식과 표를 다시 쓰지 않고/);
      // 저장본: 실행 요약 끝에 지켜야 할 선 묶음, 돈 장 끝에 돈 장 묶음
      assert.ok(finishSection("## 하루 51잔이면 해 볼 만합니다\n\n결론 문단입니다.", input(decision)).endsWith(decisions.trim()));
      assert.ok(finishSection("## 하루 51잔이면 안전선을 넘깁니다\n\n결론 문단입니다.", input(owner)).endsWith(money.trim()));
    });

    for (const { item, full, reference } of built) {
      await rule(`4·5) ${item.name}: 계산 블록 · 참고 문장에 괄호 안의 괄호가 없고, 표 칸이 줄인 끝맺음이 아니다`, () => {
        assert.deepEqual(nestedParenLines(full), [], "계산 블록");
        assert.deepEqual(nestedParenLines(reference), [], "다른 장에 넘기는 참고 문장");
        assert.deepEqual(terseCells(full), []);
      });
    }

    await rule("4) AI 본문의 괄호 안의 괄호는 저장 전에 편다(링크 · 그래프는 그대로)", () => {
      const { input } = built[1];
      const written = [
        "## 하루 51잔이면 해 볼 만합니다",
        "대표 목표(흑자(본전 월 1,315잔 넘기기))까지 6개월을 봅니다.",
        "자료는 [통계청(2025)](https://kostat.go.kr/a(b)) 기준입니다(2025(잠정)).",
        "| 할 일 | 기준 |", "| --- | --- |", "| 견적 받기(인테리어(간판 포함)) | 3곳 비교 |",
      ].join("\n");
      const saved = finishSection(written, input("overview/summary"));
      assert.match(saved, /대표 목표\(흑자, 본전 월 1,315잔 넘기기\)까지/);
      assert.match(saved, /\| 견적 받기\(인테리어, 간판 포함\) \|/);
      assert.ok(saved.includes("[통계청(2025)](https://kostat.go.kr/a(b))"), "링크가 있는 줄은 건드리지 않는다");
      assert.deepEqual(nestedParenLines(saved).filter(line => !line.includes("](")), []);
    });

    await rule("5) 표 칸의 줄인 끝맺음은 저장 전에 '~합니다'로 — 명사 · 고정 이름표는 그대로, 지시문 예시에도 없다", () => {
      const { input } = built[1];
      const table = [
        "| 주차 | 할 일 | 끝났다고 볼 기준 |", "| --- | --- | --- |",
        "| 1주 | 평일 아침에 삼 | 문의한 날짜를 기록함 |",
        "| 2주 | 원가표 정리 | 1,200원 안인지 확인됨. 변동 없음 |",
        "| 3주 | 보증금 | 점심 · 상담 · 보관함 · 포함 |",
        `| 4주 | ${FIXED_CELL_LABELS[0]} | 견적 2곳 받음 |`,
      ].join("\n");
      const saved = finishSection(`## 12주 동안 이렇게 합니다\n\n${table}`, input("summary/roadmap"));
      assert.match(saved, /\| 1주 \| 평일 아침에 삽니다 \| 문의한 날짜를 기록합니다 \|/);
      assert.match(saved, /\| 2주 \| 원가표 정리 \| 1,200원 안인지 확인됩니다\. 변동 없습니다 \|/);
      assert.match(saved, /\| 3주 \| 보증금 \| 점심 · 상담 · 보관함 · 포함 \|/, "ㅁ 받침 명사는 그대로");
      assert.ok(saved.includes(`| 4주 | ${FIXED_CELL_LABELS[0]} | 견적 2곳 받습니다 |`), "고정 이름표는 그대로");
      assert.match(saved, /\| 주차 \| 할 일 \| 끝났다고 볼 기준 \|/, "머리글은 그대로");
      assert.deepEqual(terseCells(saved), []);
      assert.equal(politeTableCells("평일 아침에 삼"), "평일 아침에 삼", "표 밖 글은 건드리지 않는다");
      assert.equal(politeTableCells("| 볼 것 | 계약 | 그만 |\n|---|---|---|\n| 위반건축물 | 없음 | 있음 |\n| 시설 | 물이 있음 | 자리가 없음 |"), "| 볼 것 | 계약 | 그만 |\n|---|---|---|\n| 위반건축물 | 없음 | 있음 |\n| 시설 | 물이 있습니다 | 자리가 없습니다 |", "한 낱말 답은 그대로, 문장만 바꾼다");
      // 물건 이름은 문장이 아니다 — '의자·램프·소독함 | 120만 원'이 '의자·램프·소독합니다'가 됐다(2026-12-26 네일샵 글). 이름은 첫 칸의 띄어쓰기 없는 말과 가운뎃점으로 이은 말
      const names = "| 항목 | 한도 | 넘으면 |\n|---|---|---|\n| 의자·램프·소독함 | 120만 원 | 의자·소독함 |\n| 도구함 | 3만 원 | 새로 깔아야 함 |\n| 손님이 25잔보다 적음 | 가격을 바꿈 | 손이 더 듦. 값이 비싸짐 |\n| 라떼 | 날짜를 기록함 | 달라짐 |";
      assert.equal(politeTableCells(names), names.replace("깔아야 함", "깔아야 합니다").replace("적음", "적습니다").replace("바꿈", "바꿉니다").replace("더 듦", "더 듭니다").replace("비싸짐", "비싸집니다").replace("기록함", "기록합니다").replace("달라짐", "달라집니다"));
      assert.deepEqual(terseCells(politeTableCells(names)), []);
      // 쉼표로 늘어놓은 물건 이름 · 띄어 쓴 이름 · 화상 회의 '줌'은 그대로, 같은 글자라도 하는 일이면 바꾼다(2026-12-26 4차 대조: '전단, 명함' → '전단, 명합니다')
      const things = ["의자, 램프, 소독함", "전단, 명함", "로고 명함", "새 도구함", "네일 소독함", "화상 수업은 줌", "줌", "간판, 명함. 전단", "공구함 2개", "사물함", "무인 택배함", "신발함"], doing = [["도구를 소독함", "도구를 소독합니다"], ["쓸 때마다 소독함", "쓸 때마다 소독합니다"], ["견적을 받고, 확인함", "견적을 받고, 확인합니다"], ["첫 손님에게 쿠폰을 줌", "첫 손님에게 쿠폰을 줍니다"], ["다음 예약 날을 알려 줌", "다음 예약 날을 알려 줍니다"], ["물이 새면, 바꿈", "물이 새면, 바꿉니다"]];
      const row = (cell: string) => `| 볼 것 | 할 일 |\n|---|---|\n| ${cell} | ${cell} |`;
      for (const cell of things) assert.equal(politeTableCells(row(cell)), row(cell), cell);
      for (const [cell, polite] of doing) assert.equal(politeTableCells(row(cell)), row(polite), cell);
      // 새 글(2026-12-26)에서 본문 말투와 섞여 남았던 줄인 말 — '을/를' 뒤의 '봄'만 '봅니다'(계절 '봄'은 그대로), '아님' 한 낱말은 답이라 그대로
      const mixed = "| 값 | 이럴 때 |\n|---|---|\n| 자리 | 다른 자리를 봄. 권리금은 못 돌려받습니다 |\n| 4,000원 | 내려도 체인보다 비쌈 |\n| 5,500원 | 지금은 아님. 손질이 번거로움 |\n| 보증금 | 한도를 넘음 |\n| 때 | 가을 봄 |\n| 신고 | 아님 |";
      assert.equal(politeTableCells(mixed), mixed.replace("자리를 봄", "자리를 봅니다").replace("비쌈", "비쌉니다").replace("지금은 아님", "지금은 아닙니다").replace("번거로움", "번거롭습니다").replace("넘음", "넘습니다"));
      assert.deepEqual(terseCells(SECTION_PROMPT_V3_EXAMPLES), [], "지시문 예시 표도 같은 말투");
      assert.deepEqual(nestedParenLines(SECTION_PROMPT_V3_EXAMPLES), []);
      assert.equal(flattenNestedParensInMarkdown("```plan-chart\n{\"a\":\"(b(c))\"}\n```"), "```plan-chart\n{\"a\":\"(b(c))\"}\n```", "그래프 블록은 그대로");
    });

    // 6) 넘치면 줄이기 — 가짜 AI. 실제 AI 호출 없음
    const config: LLMConfig = { provider: "anthropic", model: "fixture-only", apiKey: "fixture-only" };
    type Body = { system: string | Array<{ text?: string }>; messages: Array<{ content: string | Array<{ text?: string }> }>; output_config?: { format?: { schema?: { required?: string[] } } } };
    const systemText = (system: Body["system"]) => (Array.isArray(system) ? system.map(block => block.text ?? "").join("") : system);
    const userText = (body: Body) => body.messages.map(message => (Array.isArray(message.content) ? message.content.map(block => block.text ?? "").join("") : message.content)).join("");
    const longDraft = (input: ReturnType<typeof built[number]["input"]>) => {
      const target = proseBudget(input.planType, `${input.chapter.id}/${input.section.id}`, [input.financialsMarkdown, input.decisionsMarkdown]).prose;
      const filler = "망원동 주민이 출근길에 들르는 작은 카페라서 아침 시간의 손님 흐름을 먼저 보고, 원두와 우유 거래처 견적을 받아 한 잔 비용 1,200원 안인지 확인합니다";
      const paragraphs: string[] = [];
      for (let i = 0; sectionCharCount(paragraphs.join("\n\n")) <= target + 300; i++) paragraphs.push(`${filler}${"(제안)".repeat(i % 2)} — 문단 ${i + 1}번입니다.`);
      return ["## 하루 51잔이면 안전선을 넘깁니다", ...paragraphs, "첫 달 판매는 하루 약 25잔으로 봅니다.", ["| 항목 | 채우는 방법 |", "| --- | --- |", "| 보증금 | 주변 매물 3곳 시세 비교 |", "| 인테리어·간판 | 견적 2~3곳 |"].join("\n"), "본전(이익 0원)을 넘기면 대표 몫이 남습니다."].join("\n\n");
    };
    const withFake = async (reply: (body: Body, quotes: string[]) => unknown, run: () => Promise<void>) => {
      const calls: Body[] = [];
      globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
        const body = JSON.parse(String(init?.body)) as Body;
        calls.push(body);
        const quotes = [...userText(body).matchAll(/"quote":\s*"((?:[^"\\]|\\.)*)"/g)].map(match => JSON.parse(`"${match[1]}"`) as string);
        return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(reply(body, quotes)) }], usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } });
      }) as unknown as typeof fetch;
      try { await run(); } finally { globalThis.fetch = () => { throw new Error("plan length budget tests must not fetch"); }; }
      return calls;
    };
    const tableFix = (draft: string) => draft.split("\n").filter(line => line.startsWith("|")).join("\n");

    await rule("6) 예산을 넘은 장은 품질 보완 길(business-plan-quality-patch)로 한 번 줄이고, 숫자 · 표 · 반드시 통과 말을 지킨 결과만 받는다", async () => {
      const { input } = built[1];
      const money = input(owner), draft = longDraft(money);
      const before = sectionCharCount(draft), target = proseBudget(money.planType, owner, [money.financialsMarkdown, money.decisionsMarkdown]).prose;
      assert.ok(before > target, `시험 글이 예산을 넘는다(${before} > ${target})`);
      let shrunk = "";
      const calls = await withFake((_body, quotes) => ({ edits: quotes.map(quote => ({ quote, replacement: quote.replace("망원동 주민이 출근길에 들르는 작은 카페라서 아침 시간의 손님 흐름을 먼저 보고, ", "").replace(" 견적을 받아", " 견적으로") })) }), async () => { shrunk = await shrinkToBudget(config, money, draft); });
      assert.equal(calls.length, 1, "실제 AI 호출은 한 번");
      assert.ok(systemText(calls[0].system).startsWith("한국 사업계획서 편집자입니다. 검토 의견이 지적한 부분만 고칩니다."), "품질 보완과 같은 편집 지시문");
      assert.ok(calls[0].output_config?.format?.schema?.required?.includes("edits"), "고칠 곳만 바꾸는 편집(JSON edits)");
      assert.ok(userText(calls[0]).includes(`${target.toLocaleString("ko-KR")}자 안이어야`), "예산을 함께 넘긴다");
      assert.ok(sectionCharCount(shrunk) < before, `짧아졌다(${before} → ${sectionCharCount(shrunk)})`);
      assert.deepEqual(essentialsLost(draft, shrunk), []);
      assert.equal(tableFix(shrunk), tableFix(draft), "표는 그대로");
    });

    await rule("6) 줄이다 숫자 · 표 줄 · 반드시 통과 말을 잃으면 받지 않고 원래 글을 쓴다", async () => {
      const { input } = built[1];
      const money = input(owner), draft = longDraft(money);
      const shorten = (quotes: string[]) => quotes.map(quote => ({ quote, replacement: quote.replace("망원동 주민이 출근길에 들르는 작은 카페라서 아침 시간의 손님 흐름을 먼저 보고, ", "") }));
      for (const [what, bad] of [
        ["숫자(하루 약 25잔)", { quote: "첫 달 판매는 하루 약 25잔으로 봅니다.", replacement: "첫 달 판매는 적게 봅니다." }],
        ["반드시 통과 말(본전(이익 0원) · 대표 몫)", { quote: "본전(이익 0원)을 넘기면 대표 몫이 남습니다.", replacement: "본전을 넘기면 남습니다." }],
        ["표 줄", { quote: "\n| 인테리어·간판 | 견적 2~3곳 |", replacement: "" }],
      ] as Array<[string, { quote: string; replacement: string }]>) {
        let kept = "";
        const calls = await withFake((_body, quotes) => ({ edits: [...shorten(quotes), bad] }), async () => { kept = await shrinkToBudget(config, money, draft); });
        assert.equal(calls.length, 1);
        assert.equal(kept, draft, `${what}을 잃은 결과는 받지 않는다`);
      }
    });

    await rule("6) 예산 안이거나 옛 종류면 부르지 않는다 · 한 번에 쓰기 · 흘려 쓰기 두 길 모두 저장 전에 줄이기를 거친다", async () => {
      const { input } = built[1];
      const shortDraft = "## 하루 51잔이면 안전선을 넘깁니다\n\n결론 문단입니다. 한 잔 비용 1,200원 안인지 확인합니다.";
      const calls = await withFake(() => ({ edits: [] }), async () => {
        assert.equal(await shrinkToBudget(config, input(owner), shortDraft), shortDraft);
        // 예산을 지시문으로 받지 않는 옛 종류(대화 자료 없음)는 넘쳐도 부르지 않는다
        const legacy = { ...input(owner), coachContext: undefined };
        assert.equal(await shrinkToBudget(config, legacy, longDraft(input(owner))), longDraft(input(owner)));
      });
      assert.equal(calls.length, 0);
      const source = (await import("node:fs")).readFileSync(new URL("../lib/plan-builder/section-generator.ts", import.meta.url), "utf8");
      assert.equal(source.match(/finishSection\(await shrinkToBudget\(config, input, passed\), input\)/g)?.length, 2, "generateSection · streamSection 모두");
    });
    await rule("7) '12주 할 일' 표의 주차 칸은 늘 'N주' — AI 가 분량을 줄이며 숫자만 써도 저장 전에 코드가 'N주'로(주차별 할 일 채점 · 반드시 통과 항목이 세는 모양)", async () => {
      // 왜(2026-12-13 분량 예산 뒤 실제 AI 다시 점검): 12주 표가 '| 1 | …'로 와서 주차 줄 0개 → 9번(반드시 통과) 실패. 칸 모양은 지시문(section-generator.ts '1주부터 12주까지')이 정한 고정 꼴이라 코드가 맡는다.
      const { gradeWeeklyPlan } = await import("./plan-eval/grade-code");
      const { weekCells } = await import("../lib/plan-builder/plain-style");
      const rows = Array.from({ length: THRESHOLDS.weeklyRowsMin + 4 }, (_, n) => `| ${n + 1} | 할 일 ${n + 1} | 3시간 | 기준 ${n + 1} |`);
      const bare = ["## 12주 할 일", "", "| 주차 | 할 일 | 걸리는 시간 | 끝났다고 볼 기준 |", "|---|---|---|---|", ...rows, "| 11~12 | 개업 | 3시간 | 판매 기록 |"].join("\n");
      assert.equal(gradeWeeklyPlan(bare).pass, false, "숫자만 있는 주차 칸은 채점이 주차 줄로 세지 않는다(채점은 그대로)");
      const fixed = generator.plainStyle(bare);
      assert.equal(fixed.split("\n").length, bare.split("\n").length, "줄 수 그대로");
      assert.match(fixed, /\| 1주 \| 할 일 1 \|/);
      assert.match(fixed, /\| 11~12주 \| 개업 \|/);
      assert.equal(gradeWeeklyPlan(fixed).pass, true, `저장 전 정리 뒤엔 주차 줄로 센다: ${gradeWeeklyPlan(fixed).detail}`);
      // 이미 'N주' · 'N주차'인 칸, 주차가 아닌 표의 숫자 칸, 본문 숫자는 그대로
      const kept = ["| 주차 | 할 일 |", "|---|---|", "| 1주 | 가 |", "| 2주차 | 나 |", "", "| 순서 | 할 일 |", "|---|---|", "| 1 | 다 |", "", "1 단계는 그대로입니다."].join("\n");
      assert.equal(weekCells(kept), kept);
      // 저장 직전 마무리(finishSection)가 이 정리를 거친다
      const source = (await import("node:fs")).readFileSync(new URL("../lib/plan-builder/section-generator.ts", import.meta.url), "utf8");
      assert.match(source, /export function plainStyle\(markdown: string\): string \{\n  return weekCells\(/);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nplan length budget rules: all passed");
}

main().catch(error => { console.error(error); process.exit(1); });
