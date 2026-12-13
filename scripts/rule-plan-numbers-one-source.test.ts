import assert from "node:assert/strict";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CoachState } from "../lib/plan-builder/coach";
import type { IntakeState, IntakeValue } from "../lib/plan-builder/intake-types";
import type { ServerPlan } from "../lib/plan-builder/plan-server-store";

/*
 * 규칙: 계획서에 보이는 판매 건수 · 남는 돈은 한 곳(한 계산 결과)에서만 온다.
 *   계획서 맨 위 숫자 띠 · 돈 장의 경우 표 · 돈 장 머리의 좋은 점 · 본문을 쓰는 AI에게 넘기는 참고 문장이 같은 경우 이름 · 같은 판매량 · 같은 한 달 남는 돈을 쓴다.
 *   본전은 '본전(이익 0원)' 한 가지 말로 쓰고 '대표님 몫은 0원' · '가져가는 돈은 0원'은 어디에도 남지 않는다(AI 본문은 저장 전에 바꾼다).
 * 왜(2026-12-13 손님 눈 점검, 중고 명품 가방 계획서 '1.1 한눈에 보기'): 띠는 '한 달 31건 팔면 17만 원'(본전 + 1 — 표에 없는 판매량)인데
 *   본문은 '본전 30개, 39건이면 86만 원'이었고, '목표 경우에서 본전에 닿으면 대표님 몫은 0원'이 힘 빠지고 어색했다.
 * 숫자는 시험에 적지 않는다 — 모두 계산 결과(cashflowFromFields)에서 읽는다. 유료 AI 호출 없음.
 * 사업 6가지(온라인 판매 · 동네 카페 · 네일 서비스 · 과외(등록) · 도시락(하루 판매) · 캔들 스마트스토어) + 운영 중인 가게 2가지.
 */
// 시험에서는 CSS 모듈을 '이름 그대로' 돌려준다
(Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
const strip = Module.createRequire(import.meta.url)("../app/plan/document/MoneyStrip") as typeof import("../app/plan/document/MoneyStrip");

let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}

const AT = "2026-12-13T00:00:00.000Z";
type Case = { name: string; industry: string; business: string; fields: Array<[string, string]> };
const CASES: Case[] = [
  // 점검에서 본 모양: 온라인 판매 · 목표가 흑자(본전)라 목표 경우가 본전에서 멈춘다 → 잘 되는 경우
  { name: "중고 명품 가방(온라인)", industry: "retail_commerce", business: "검수한 중고 명품 가방 온라인 판매(스마트스토어·중고 거래 앱)", fields: [["offer", "검수한 중고 명품 가방"], ["customer", "20~40대 직장인"], ["price", "350,000원"], ["unitCost", "250,000원"], ["cost", "1,500,000원"], ["budget", "10,000,000원"], ["hoursPerWeek", "40시간"], ["capacity", "대표 혼자 / 한 달 60건"], ["goal", "6개월 안에 흑자"]] },
  // 매출 목표가 본전 위 → 목표 경우가 띠 경우
  { name: "동네 카페", industry: "food_beverage", business: "마포구 망원동 10평 동네 카페", fields: [["offer", "핸드드립 · 에스프레소 커피"], ["customer", "동네 주민"], ["price", "4,500원"], ["unitCost", "1,300원"], ["cost", "3,500,000원"], ["budget", "30,000,000원"], ["hoursPerWeek", "60시간"], ["capacity", "대표 혼자 / 하루 150잔"], ["goal", "6개월 안에 월 매출 1,500만원"]] },
  { name: "네일(서비스)", industry: "local_service", business: "연남동 1인 네일숍 매장", fields: [["offer", "젤 네일 기본·아트"], ["customer", "근처 직장인 20~30대 여성"], ["price", "50,000원"], ["unitCost", "8,000원"], ["cost", "1,800,000원"], ["budget", "20,000,000원"], ["hoursPerWeek", "48시간"], ["capacity", "대표 혼자 / 하루 6건"]] },
  { name: "과외(등록)", industry: "education", business: "대치동 중학생 1:1 수학 방문·화상 과외", fields: [["offer", "중학 수학 1:1 주 2회"], ["customer", "대치동 중학생 학부모"], ["price", "600,000원"], ["unitCost", "20,000원"], ["cost", "200,000원"], ["budget", "2,000,000원"], ["hoursPerWeek", "25시간"], ["capacity", "대표 혼자 / 한 달 8명"]] },
  { name: "도시락(하루 판매)", industry: "food_beverage", business: "망원동 1인 수제 도시락", fields: [["price", "9,000원"], ["unitCost", "3,500원"], ["cost", "2,000,000원"], ["budget", "15,000,000원"], ["hoursPerWeek", "45시간"], ["capacity", "대표자 혼자 / 하루 40개"], ["goal", "6개월 안에 손익분기"]] },
  { name: "캔들(스마트스토어)", industry: "retail_commerce", business: "집에서 만드는 수제 소이 캔들 스마트스토어", fields: [["offer", "수제 소이 캔들"], ["customer", "선물을 찾는 20~30대"], ["price", "25,000원"], ["unitCost", "8,000원"], ["cost", "300,000원"], ["budget", "5,000,000원"], ["hoursPerWeek", "20시간"], ["capacity", "대표 혼자 / 하루 20개 제작"]] },
];

const num = (value: number) => Math.round(value).toLocaleString("ko-KR");
const won = (value: number) => `${num(value)}원`;
/** 띠가 쓰는 만 원 반올림 — 계산 결과를 화면 단위로 바꾸기만 한다 */
const man = (value: number) => Math.round(Math.abs(value) / 10000).toLocaleString("ko-KR");
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

async function main() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("plan numbers one-source tests must not fetch"); };
  try {
    const { emptyCoach } = await import("../lib/plan-builder/coach-job");
    const { COACH_KEY, COACH_TYPES, coachContext } = await import("../lib/plan-builder/coach");
    const { INTAKE_KEY } = await import("../lib/plan-builder/intake-types");
    const { createIntake, applyIntakeAnswer, planFinancialReference, intakeScenarioInputs, intakeCashflowMoney } = await import("../lib/plan-builder/intake-core");
    const { intakeFinancialTable } = await import("../lib/plan-builder/section-service");
    const { chaptersForType, financialTableOwner } = await import("../lib/plan-builder/blueprint");
    const { confirmedIntakeContext } = await import("../lib/plan-builder/intake-context");
    const { buildUserPrompt, sectionSystemPrompt, finishSection } = await import("../lib/plan-builder/section-generator");
    const { buildExecutiveSummary } = await import("../lib/plan-builder/executive-summary");
    const { buildCashflowScenarios, cashflowMarkdown, cashflowReference, cashflowFromFields, cashflowShapeFor, headlineScenario } = await import("../lib/plan-builder/cashflow-scenarios");
    const { findZeroShare, rewriteZeroShare } = await import("../lib/plan-builder/break-even-wording");
    const { SAMPLE_DOCS } = await import("../lib/plan-builder/samples");

    let serial = 0;
    const build = (item: Case) => {
      const coach: CoachState = emptyCoach();
      coach.stage = "startup"; coach.business.stage = "사업 기획";
      const intake: IntakeState = createIntake(coach, "startup", AT);
      const plan: ServerPlan = { id: `rule-plan-numbers-${serial}`, title: item.business, planType: COACH_TYPES.startup, createdAt: AT, updatedAt: AT, sections: {},
        answers: { [COACH_KEY]: { state: coach }, [INTAKE_KEY]: { state: intake } } };
      for (const [questionId, value] of [["industry", item.industry], ["business", item.business]] as Array<[string, IntakeValue]>) {
        applyIntakeAnswer(plan, coach, intake, { action: "answer", revision: coach.revision, requestId: `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`, questionId, value }, AT);
      }
      for (const [key, value] of item.fields) coach.fields.push({ key, value, basis: "user", quote: value, messageId: "m-test" } as CoachState["fields"][number]);
      const scenario = intakeScenarioInputs(coach, intake);
      assert.ok(!("missing" in scenario), `${item.name}: 돈 입력이 다 있다`);
      // 계획서 요약(띠)과 같은 길로 만든 계산 결과 — 시험의 숫자는 모두 여기서 읽는다
      const flow = cashflowFromFields(coach.fields, intakeCashflowMoney(intake, scenario))!;
      assert.ok(flow, `${item.name}: 계산이 된다`);
      const chapters = chaptersForType(plan.planType);
      const find = (key: string) => {
        const [chapterId, sectionId] = key.split("/");
        const chapter = chapters.find(entry => entry.id === chapterId)!;
        return { chapter, section: chapter.sections.find(entry => entry.id === sectionId)! };
      };
      const owner = financialTableOwner(plan.planType)!;
      const table = intakeFinancialTable(plan, coach, owner)!;
      const reference = planFinancialReference(coach, plan.answers);
      const intakeContext = confirmedIntakeContext(plan.answers);
      const input = (key: string) => ({ ...find(key), answers: {}, planId: plan.id, planType: plan.planType, business: coach.business, coachContext: coachContext(coach, reference), intakeContext, financialsMarkdown: key === owner ? table : undefined, financialsReference: key === owner ? undefined : reference });
      const summary = buildExecutiveSummary(plan, coach.business);
      return { flow, table, reference, summary, input, owner, keys: chapters.flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`)) };
    };
    const built = CASES.map(item => ({ item, ...build(item) }));

    for (const { item, flow, table, reference, summary } of built) {
      rule(`${item.name}: 띠 경우는 계산 결과의 한 경우 그대로(이름 · 판매량 · 한 달 남는 돈)`, () => {
        const easy = summary.easy!;
        assert.ok(easy, "띠가 있다");
        const head = easy.headline!;
        assert.ok(head, "띠 경우가 있다");
        const scenario = headlineScenario(flow)!;
        assert.ok(scenario, "계산 결과에 띠 경우가 있다");
        assert.deepEqual([head.key, head.label, head.volume, head.net], [scenario.key, scenario.label, scenario.volumes.at(-1), scenario.net.at(-1)]);
        assert.ok(head.volume > flow.breakEven, `띠 경우는 본전 위(본전 ${flow.breakEven} · 띠 ${head.volume})`);
      });
      rule(`${item.name}: 띠의 첫 자리 = 돈 장 표의 그 경우 줄`, () => {
        const easy = summary.easy!, head = easy.headline!;
        const html = renderToStaticMarkup(createElement(strip.default, { easy }));
        const shown = text(html);
        assert.ok(html.includes(`value="${head.count}"`), `막대가 띠 경우(${head.count})에서 시작한다: ${shown}`);
        assert.ok(shown.includes(`${head.label} · `), `띠가 경우 이름을 보인다: ${shown}`);
        assert.ok(shown.includes(`${num(head.count)}${easy.unit} ${easy.enroll ? "오면" : "팔면"}`), `띠 판매량: ${shown}`);
        assert.ok(shown.includes(`${man(head.net)}만 원 ${head.net > 0 ? "남아요" : "모자라요"}`), `띠의 남는 돈 = 표의 한 달 남는 돈(${won(head.net)}): ${shown}`);
        // 하루로 보이면 돈 장 · 참고 문장의 '(하루 약 ○개)'와 같은 수
        if (easy.perDay) assert.ok(reference.includes(`하루 약 ${num(head.count)}${easy.unit}`), "하루 판매가 본문과 같다");
        else assert.equal(head.count, head.volume, "한 달로 보이면 표의 판매량 그대로");
        const row = table.split("\n").find(line => line.startsWith(`| ${head.label} |`));
        assert.ok(row, `돈 장 표에 '${head.label}' 줄이 있다`);
        const cells = row!.split("|").map(cell => cell.trim());
        assert.ok(cells[2].endsWith(`${num(head.volume)}${easy.unit}`), `표의 판매량(마지막 달): ${cells[2]}`);
        assert.ok(cells[5].endsWith(won(head.net)), `표의 남는 돈(마지막 달): ${cells[5]}`);
        assert.match(table, new RegExp(`"title":"${head.label} 통장`), "그래프도 같은 경우");
      });
      rule(`${item.name}: 본문 AI 참고 문장에 띠 경우 줄(같은 이름 · 같은 숫자)`, () => {
        const head = summary.easy!.headline!;
        const line = reference.split("\n").find(entry => entry.startsWith("- 계획서 맨 위 숫자 띠:"));
        assert.ok(line, "참고 문장에 띠 줄이 있다");
        assert.ok(line!.startsWith(`- 계획서 맨 위 숫자 띠: ${head.label} — 월 ${num(head.volume)}${flow.unit}`), line);
        assert.ok(line!.includes(`한 달에 ${won(head.net)}`), line);
      });
      rule(`${item.name}: 돈 장 머리의 좋은 점도 띠 경우로만 남는 돈을 말한다`, () => {
        const easy = summary.easy!, head = easy.headline!;
        const shown = text(renderToStaticMarkup(createElement(strip.GoodPoints, { easy })));
        assert.ok(shown.includes(`${head.label}(한 달 ${num(head.volume)}${easy.unit})에는 한 달 ${man(head.net)}만 원이 남습니다`), shown);
        assert.doesNotMatch(shown, /최대\(/, "표에 없는 판매량(처리량 최대치)의 남는 돈을 말하지 않는다");
      });
      rule(`${item.name}: '대표 몫 0원' 꼴의 말이 없고 본전은 '본전(이익 0원)'`, () => {
        const easy = summary.easy!;
        const screens = [text(renderToStaticMarkup(createElement(strip.default, { easy }))), text(renderToStaticMarkup(createElement(strip.GoodPoints, { easy })))];
        const lines = summary.blocks.flatMap(block => block.lines.map(line => line.value));
        assert.deepEqual(findZeroShare([table, reference, ...lines, ...screens].join("\n")), []);
        assert.match(table, /본전\(이익 0원\)은 사업 비용만 메우는/);
        assert.match(reference, /본전\(이익 0원\)은 사업 비용만 메우는/);
      });
      // 본전은 1개·1건 단위로 올려 세어 남는 돈 칸이 딱 0원이 아닐 때가 많다 — 같은 줄에 '이익 0원'과 그 숫자가 함께 보이면 어긋난다(2026-12-13 망원동 카페 전체 점검: '1,665원 | …, 이익 0원')
      rule(`${item.name}: '이익 0원'이라고 쓴 줄은 숫자도 0원 — 본전 줄은 올려 센 만큼 남는 돈을 그 숫자로`, () => {
        for (const doc of [table, reference]) {
          for (const line of doc.split("\n").filter(entry => entry.includes("이익 0원"))) {
            if (line.trim().startsWith("|")) assert.equal(line.split("|").map(cell => cell.trim())[5], "0원", `표 줄이 '이익 0원'이면 남는 돈 칸도 0원: ${line}`);
            else assert.match(line, /본전\(이익 0원\)은 사업 비용만 메우는/, `'이익 0원'은 본전의 뜻을 밝히는 문장에서만 쓴다: ${line}`);
          }
        }
        const net = flow.scenarios.find(scenario => scenario.key === "breakeven")!.net.at(-1)!;
        const row = table.split("\n").find(line => line.startsWith("| 본전 |"));
        assert.ok(row, "돈 장 표에 본전 줄이 있다");
        assert.ok(row!.split("|").map(cell => cell.trim())[5] === won(net), `본전 줄의 남는 돈 칸 = 계산 결과(${won(net)}): ${row}`);
        if (net !== 0) assert.ok(row!.includes(`${won(net)}이 남습니다`), `본전 줄 근거 칸이 남는 돈 숫자를 같은 값으로 밝힌다: ${row}`);
      });
      // 숫자 + 단위 뒤 조사는 단위 글자의 받침에 맞춘다(2026-12-13 망원동 카페 전체 점검: '월 1,973잔(하루 약 76잔)를 팔면')
      rule(`${item.name}: 숫자 + 단위 뒤 조사(을/를 · 이/가 · 은/는)가 받침에 맞다`, () => {
        const easy = summary.easy!;
        const screens = [text(renderToStaticMarkup(createElement(strip.default, { easy }))), text(renderToStaticMarkup(createElement(strip.GoodPoints, { easy })))];
        const lines = summary.blocks.flatMap(block => block.lines.map(line => line.value));
        const hasFinal = (char: string) => { const code = char.charCodeAt(0) - 0xac00; return code >= 0 && code < 11172 && code % 28 > 0; };
        const pairs: Record<string, [string, string]> = { 을: ["을", "를"], 를: ["을", "를"], 이: ["이", "가"], 가: ["이", "가"], 은: ["은", "는"], 는: ["은", "는"] };
        const wrong: string[] = [];
        for (const doc of [table, reference, ...lines, ...screens]) {
          for (const match of doc.matchAll(/\d[\d,]*([가-힣])(\([^()]*\))?(을|를|이|가|은|는)(?=[\s.,)]|$)/g)) {
            const [withFinal, withoutFinal] = pairs[match[3]];
            if (match[3] !== (hasFinal(match[1]) ? withFinal : withoutFinal)) wrong.push(match[0]);
          }
        }
        assert.deepEqual(wrong, []);
      });
    }

    rule("본문을 쓰는 AI 지시: 남는 돈은 띠 경우 줄로, 본전은 '본전(이익 0원)'", () => {
      const { input, keys } = built[0];
      const system = sectionSystemPrompt(input(keys[0]));
      assert.ok(keys.every(key => sectionSystemPrompt(input(key)) === system), "시스템 지시문은 장마다 같다(캐시)");
      assert.match(system, /안전선을 넘겼을 때 남는 돈은 계산 자료의 '계획서 맨 위 숫자 띠' 줄에 있는 경우 이름과 숫자만 씁니다/);
      assert.match(system, /'본전\(이익 0원\)' 줄로 밝히고, '대표 몫 0원'·'가져가는 돈은 0원'이라고 쓰지 않습니다/);
      assert.doesNotMatch(system, /목표 경우의 대표 몫은|목표에 닿았을 때 대표 몫|본전에서 대표가 가져가는 돈은 0원이라는 점/);
      for (const key of ["overview/summary", "summary/executive"]) {
        const prompt = buildUserPrompt(input(key));
        assert.match(prompt, /안전선을 넘겼을 때 남는 돈은 계산 자료의 '계획서 맨 위 숫자 띠' 줄에 있는 경우 이름과 숫자 그대로 씁니다/, key);
        assert.match(prompt, /- 계획서 맨 위 숫자 띠: /, `${key}: 띠 줄이 작성 자료에 들어간다`);
        assert.doesNotMatch(prompt, /목표에서의 대표 몫/, key);
      }
    });

    rule("AI가 쓴 본문의 '대표님 몫은 0원'은 저장 전에 '이익은 0원'으로(한 번에 쓰기 · 흘려 쓰기 같은 길)", () => {
      const { input, owner } = built[0];
      const written = [
        "## 한 달 39건이면 해 볼 만합니다",
        "목표 경우에서 본전에 닿으면 대표님 몫은 0원입니다. 본전에서 대표님이 가져가는 돈은 0원이고, 대표 몫이 0원인 달도 있습니다.",
        "| 경우 | 남는 돈 |", "| --- | --- |", "| 본전 | 대표 몫 0원 |",
      ].join("\n");
      const overview = finishSection(written, input("overview/summary"));
      assert.deepEqual(findZeroShare(overview), []);
      assert.match(overview, /본전에 닿으면 이익은 0원입니다\. 본전에서 이익은 0원이고, 이익이 0원인 달도 있습니다\./);
      assert.match(overview, /\| 본전 \| 이익 0원 \|/, "표 칸도 바꾸되 표는 깨지지 않는다");
      const money = finishSection(written, input(owner));
      assert.deepEqual(findZeroShare(money), []);
      assert.ok(money.endsWith(built[0].table.trim()), "돈 장에는 계산 표가 그대로 붙는다");
      assert.equal(rewriteZeroShare("대표님 몫으로 한 달 약 86만 원이 남습니다.").count, 0, "남는 돈을 말하는 문장은 그대로");
    });

    rule("운영 중인 가게도 띠 경우 = 표 줄 = 참고 문장(목표 있음 · 없음)", () => {
      const shape = cashflowShapeFor({ typeId: "store", description: "동네 김밥집 매장 운영" });
      for (const goal of ["6개월 안에 월 매출 1,200만원", undefined]) {
        const flow = buildCashflowScenarios({ unitPrice: 8000, unitVariableCost: 3000, monthlyFixedCost: 3_000_000, capacity: "대표 혼자 / 하루 100개", goal, operating: { actualVolume: 900 }, shape })!;
        const head = headlineScenario(flow)!;
        assert.equal(head.key, goal ? "goal" : "careful");
        const table = cashflowMarkdown(flow), reference = cashflowReference(flow);
        const row = table.split("\n").find(line => line.startsWith(`| ${head.label} |`))!;
        assert.ok(row && row.split("|")[5].trim().endsWith(won(head.net.at(-1)!)), row);
        assert.match(reference, new RegExp(`- 계획서 맨 위 숫자 띠: ${head.label} — 월 ${num(head.volumes.at(-1)!)}${flow.unit}.*한 달에 ${won(head.net.at(-1)!)}`));
        assert.deepEqual(findZeroShare(table + reference), []);
      }
    });

    rule("손님에게 보이는 예시 계획서에도 '대표 몫 0원' 꼴의 말이 없다", () => {
      for (const doc of SAMPLE_DOCS) {
        for (const [key, section] of Object.entries(doc.sections ?? {}) as Array<[string, { markdown?: string; html?: string }]>) {
          assert.deepEqual(findZeroShare(`${section.markdown ?? ""}\n${section.html ?? ""}`), [], `${doc.id} ${key}`);
        }
      }
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  if (failed) { console.log(`rule-plan-numbers-one-source: ${failed} failed`); process.exit(1); }
  console.log("rule-plan-numbers-one-source: passed");
}

main().catch(error => { console.error(error); process.exit(1); });
