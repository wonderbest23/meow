import { factsRequest } from "../lib/plan-builder/local-facts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import type { CoachState } from "../lib/plan-builder/coach";
import type { IntakeState, IntakeValue } from "../lib/plan-builder/intake-types";
import type { LocalFacts } from "../lib/plan-builder/local-facts";
import { assertNoSecrets } from "./lib/no-secrets";

/*
 * 규칙: 돈을 받는 계획서에는 무료 챗봇이 주지 못하는 것이 들어 있다(2026-12-25 사장님 "계획서를 9,900원 값어치 하게 고쳐").
 *   1) 돈 나누기 — 준비 예산을 어디에 떼어 두는지 줄마다 적고, 줄을 더하면 준비 예산이다.
 *   2) 남길 돈별 판매 — 0 · 100 · 200 · 300만 원을 남기려면 몇 개인지. 남길 돈이 커지면 판매도 커지고, 할 수 있는 양을 넘으면 넘는다고 말한다.
 *   3) 바꾸면 어떻게 되는지 — 고정비 · 가격 · 예산을 하나씩 바꾼 값. '지금 그대로' 줄은 돈 나누기의 값과 같다.
 *   4) 결론은 코드가 정한다 — 찾은 보증금이 한도의 절반을 넘으면 '해 볼 만합니다'라고 하지 않는다. 영업 중이면 지금 판매로 말한다.
 *   5) 찾은 값은 출처와 함께 한 곳에만 붙는다. 못 찾아도 계획서는 나온다.
 *   6) 전체를 한 번에 쓰되, 앞 장부터 차례로 저장한다. 대표가 고친 장 · 잠근 장은 건드리지 않고, 근거 없는 금액이 남은 장은 저장하지 않는다(예전 길이 채운다).
 *   7) 짧다 — 장 예산과 붙이는 표를 더해도 한도(length-budget.ts) 안이다. 철학자의 말은 시작하는 문단과 마지막 문단, 두 곳에만.
 *   8) 내 생활비 · 전화번호는 AI 에게 넘기지 않는다.
 * 왜: 눈가림 비교에서 채점자 둘 다 5,319원 들여 쓴 16,108자 계획서보다 4,805자 무료 챗봇 글이 낫다고 했다 — 동네 값이 없고, 길고, 결론이 돈 계산과 안 맞았다.
 * 숫자는 시험에 적지 않는다 — 계산 결과와 한도 표에서 읽는다. 유료 AI 호출 없음(가짜 답).
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}
const AT = "2026-12-25T00:00:00.000Z";
type Case = { name: string; industry: string; business: string; fields: Array<[string, string]> };
const CASES: Case[] = [
  { name: "중고 명품 가방(온라인)", industry: "retail_commerce", business: "검수한 중고 명품 가방 온라인 판매(스마트스토어·중고 거래 앱)", fields: [["offer", "검수한 중고 명품 가방"], ["customer", "20~40대 직장인"], ["price", "350,000원"], ["unitCost", "250,000원"], ["cost", "1,500,000원"], ["budget", "10,000,000원"], ["hoursPerWeek", "40시간"], ["capacity", "대표 혼자 / 한 달 60건"], ["goal", "6개월 안에 흑자"]] },
  { name: "망원동 카페(실제 점검)", industry: "food_beverage", business: "마포구 망원동 10평 동네 카페", fields: [["offer", "핸드드립 · 에스프레소 커피"], ["customer", "동네 주민"], ["price", "4,500원"], ["unitCost", "1,200원"], ["cost", "3,800,000원"], ["budget", "40,000,000원"], ["hoursPerWeek", "60시간"], ["capacity", "대표 혼자 / 하루 120잔"], ["goal", "6개월 안에 흑자"]] },
  { name: "네일(서비스)", industry: "local_service", business: "연남동 1인 네일숍 매장", fields: [["offer", "젤 네일 기본·아트"], ["customer", "근처 직장인 20~30대 여성"], ["price", "50,000원"], ["unitCost", "8,000원"], ["cost", "1,800,000원"], ["budget", "20,000,000원"], ["hoursPerWeek", "48시간"], ["capacity", "대표 혼자 / 하루 6건"]] },
  { name: "과외(등록)", industry: "education", business: "대치동 중학생 1:1 수학 방문·화상 과외", fields: [["offer", "중학 수학 1:1 주 2회"], ["customer", "대치동 중학생 학부모"], ["price", "600,000원"], ["unitCost", "20,000원"], ["cost", "200,000원"], ["budget", "2,000,000원"], ["hoursPerWeek", "25시간"], ["capacity", "대표 혼자 / 한 달 8명"]] },
  { name: "도시락(하루 판매)", industry: "food_beverage", business: "망원동 1인 수제 도시락", fields: [["price", "9,000원"], ["unitCost", "3,500원"], ["cost", "2,000,000원"], ["budget", "15,000,000원"], ["hoursPerWeek", "45시간"], ["capacity", "대표자 혼자 / 하루 40개"], ["goal", "6개월 안에 손익분기"]] },
  { name: "캔들(스마트스토어)", industry: "retail_commerce", business: "집에서 만드는 수제 소이 캔들 스마트스토어", fields: [["offer", "수제 소이 캔들"], ["customer", "선물을 찾는 20~30대"], ["price", "25,000원"], ["unitCost", "8,000원"], ["cost", "300,000원"], ["budget", "5,000,000원"], ["hoursPerWeek", "20시간"], ["capacity", "대표 혼자 / 하루 20개 제작"]] },
];
const NAIL: Case = { name: "네일(목표 단골 100명)", industry: "local_service", business: "합정역 근처 오피스텔에서 1인 예약제 네일샵", fields: [["offer", "젤네일 원컬러·아트"], ["customer", "20~30대 직장인 여성"], ["price", "45,000원"], ["unitCost", "6,000원"], ["cost", "1,800,000원"], ["budget", "15,000,000원"], ["hoursPerWeek", "50시간"], ["capacity", "대표자 혼자 / 하루 6건"], ["goal", "6개월 안에 재방문 고객 100명"]] };
const SIDE: Case = { name: "반찬 정기배송(목표 80가구)", industry: "food_beverage", business: "마포구 30대 맞벌이 부부에게 반찬 4종을 주 2회 정기배송", fields: [["offer", "반찬 4종 주 2회 정기배송"], ["customer", "30대 맞벌이 부부"], ["price", "59,000원"], ["unitCost", "26,000원"], ["cost", "2,500,000원"], ["budget", "20,000,000원"], ["hoursPerWeek", "50시간"], ["goal", "1년 안에 정기 구독 80가구"]] };
const PHONE = "010-9876-5432", LIVING = "2,170,000원";

async function main() {
  process.env.SUPABASE_URL = ""; process.env.ANTHROPIC_API_KEY = "synthetic-not-a-real-key"; process.env.LLM_TEXT_PROVIDER = "anthropic";
  delete process.env.PLAN_WHOLE_WRITER; delete process.env.PLAN_LOCAL_FACTS;
  const { chaptersForType, financialTableOwner } = await import("../lib/plan-builder/blueprint");
  const { emptyCoach } = await import("../lib/plan-builder/coach-job");
  const { COACH_KEY, COACH_TYPES, coachDocumentRevision, readCoach } = await import("../lib/plan-builder/coach");
  const { INTAKE_KEY } = await import("../lib/plan-builder/intake-types");
  const { createIntake, applyIntakeAnswer } = await import("../lib/plan-builder/intake-core");
  const { PLAN_LENGTH_LIMITS, sectionCharCount } = await import("../lib/plan-builder/length-budget");
  const { buildCashflowScenarios, cashflowMarkdown, cashflowShapeFor, headlineFigures } = await import("../lib/plan-builder/cashflow-scenarios");
  const { intakeCashflow } = await import("../lib/plan-builder/plan-cashflow");
  const { buildExecutiveSummary } = await import("../lib/plan-builder/executive-summary");
  const money = await import("../lib/plan-builder/plan-money");
  const { playbookForText } = await import("../lib/plan-builder/industry-playbooks");
  const whole = await import("../lib/plan-builder/whole-plan");
  const service = await import("../lib/plan-builder/whole-plan-service");
  const store = await import("../lib/plan-builder/plan-server-store");
  type Plan = Awaited<ReturnType<typeof store.loadPlanState>>["plans"][number];

  let serial = 0;
  const build = (item: Case) => {
    const coach: CoachState = emptyCoach();
    coach.stage = "startup"; coach.business.stage = "사업 기획";
    const intake: IntakeState = createIntake(coach, "startup", AT);
    const plan = { id: `rule-plan-worth-${++serial}`, title: item.business, planType: COACH_TYPES.startup, createdAt: AT, updatedAt: AT, sections: {}, answers: { [COACH_KEY]: { state: coach }, [INTAKE_KEY]: { state: intake } } } as unknown as Plan;
    for (const [questionId, value] of [["industry", item.industry], ["business", item.business]] as Array<[string, IntakeValue]>) {
      applyIntakeAnswer(plan, coach, intake, { action: "answer", revision: coach.revision, requestId: `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`, questionId, value }, AT);
    }
    for (const [key, value] of item.fields) coach.fields.push({ key, value, basis: "user", quote: value, messageId: "m-test" } as CoachState["fields"][number]);
    return { coach, plan };
  };
  const keysOf = (planType: string) => chaptersForType(planType).flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`));
  const facts: LocalFacts = { checkedOn: "2026-12-25", area: "망원동", facts: [
    { kind: "competitor", name: "커피오름", value: "아메리카노 4,000원", note: "역 앞", url: "https://a.example.com/1", source: "a.example.com" },
    { kind: "site", name: "망원동 1층 10평", value: "보증금 1,000만 원, 월세 100만 원", note: "", url: "https://b.example.com/2", source: "b.example.com" },
    { kind: "setup", name: "커피 머신", value: "300만 원", note: "중고", url: "https://c.example.com/3", source: "c.example.com" },
  ] };

  for (const item of [...CASES, NAIL, SIDE]) {
    const { coach, plan } = build(item), cash = intakeCashflow(plan, coach);
    await rule(`${item.name}: 돈 나누기를 더하면 준비 예산`, () => {
      assert.ok(cash);
      const split = money.budgetSplit(cash.flow);
      assert.ok(split.length >= 2);
      assert.equal(split.reduce((sum, row) => sum + row.amount, 0), cash.flow.budget);
      const block = money.glanceBlock(cash.flow, cash.rebuild);
      for (const row of split) assert.ok(block.includes(row.label), `표에 '${row.label}' 줄이 있다`);
    });
    await rule(`${item.name}: 남길 돈별 판매`, () => {
      const rows = money.profitTargets(cash!.flow);
      assert.deepEqual(rows.map(row => row.profit), [...money.PROFIT_TARGETS]);
      rows.forEach((row, i) => {
        if (i) assert.ok(row.volume > rows[i - 1].volume, "남길 돈이 크면 더 팔아야 한다");
        assert.ok(row.volume * cash!.flow.contribution - cash!.flow.monthlyFixedCost >= row.profit - 1, "그만큼 팔면 정말 남는다");
        if (cash!.flow.capacity) assert.equal(row.possible, row.load! <= 100);
      });
      const table = money.moneyBlock(cash!.flow);
      assert.ok(rows.some(row => row.possible) || /넘/.test(table), "할 수 있는 양을 넘으면 넘는다고 말한다");
    });
    await rule(`${item.name}: 그래프의 '월 흑자 전환'은 그달에 돈이 남는 달`, () => {
      for (const text of [money.moneyBlock(cash!.flow), cashflowMarkdown(cash!.flow)]) {
        const spec = JSON.parse(/```plan-chart\n(.+)\n```/.exec(text)?.[1] ?? "null") as { points: Array<{ value: number }>; breakEvenMonth: number | null } | null;
        if (!spec) continue;
        // 통장 잔고가 전달보다 늘어난 첫 달. 첫 달은 그림만으로 알 수 없어 둘째 달부터 본다
        const rises = spec.points.findIndex((point, i) => i > 0 && point.value > spec.points[i - 1].value);
        if (spec.breakEvenMonth && spec.breakEvenMonth > 1) assert.equal(spec.breakEvenMonth, rises + 1);
        else if (spec.breakEvenMonth === 1) assert.ok(spec.points[1].value >= spec.points[0].value, "첫 달부터 남는다면 둘째 달 잔고도 줄지 않는다");
      }
    });
    await rule(`${item.name}: 하나씩 바꾼 값`, () => {
      const rows = money.whatIf(cash!.flow, cash!.rebuild), room = money.moneyRoom(cash!.flow)!;
      assert.equal(rows[0].breakEven, cash!.flow.breakEven);
      assert.equal(rows[0].limit, room.limit, "'지금 그대로'는 돈 나누기와 같은 값");
      // 가격만 올리면 본전은 내려가도 처음에 쓸 돈은 그대로다(본전 절반을 올림한 만큼만 다르다). 고정비를 줄이거나 예산을 늘려야 늘어난다
      const loose = cash!.flow.unitPrice * room.months * 2;
      for (const row of rows.slice(1)) { if (row.label.startsWith("가격을")) assert.ok(Math.abs(row.limit! - rows[0].limit!) <= loose, row.label); else assert.ok(row.limit! >= rows[0].limit!, `${row.label}: 처음에 쓸 돈이 늘어난다`); }
    });
    await rule(`${item.name}: 표에 빈 칸 · 겹친 괄호 · 어긋난 말이 없다`, () => {
      const text = Object.values(service.appendedBlocks(plan, coach, facts)).flat().join("\n\n");
      assert.ok(!/\|\s*\|/.test(text.replace(/\n/g, "¶")), "빈 칸");
      const nested = (value: string) => /\([^()\n]*\([^()\n]*\)[^\n]{0,20}/.exec(value.replace(/\]\([^)]*\)/g, "]"))?.[0];
      assert.equal(nested(text), undefined, "괄호 안의 괄호");
      assert.doesNotMatch(text, /명\([^)]*\)를 |가구를를/, "을 · 를");
      assert.doesNotMatch(text, /undefined|NaN|Infinity/);
      const balances = text.split("\n").filter(line => /^\| \d+개월차 \|/.test(line));
      // 표는 견줄 네 달만, 열두 달은 모두 그래프에 있다
      assert.deepEqual(balances.map(line => Number(line.match(/\d+/)![0])), [...money.TABLE_MONTHS]);
      const drawn = [...text.matchAll(/"kind":"cumulative".*?"points":(\[.*?\])/g)].map(match => JSON.parse(match[1]).length);
      assert.ok(drawn.length >= 1 && drawn.every(count => count === 12), `그래프는 열두 달: ${drawn}`);
      // 표는 만 원으로 반올림해 '0원'인데 그래프는 '1,896원'이었다(2026-12-29)
      assert.ok([...text.matchAll(/"kind":"cumulative".*?"points":(\[.*?\])/g)].every(match => (JSON.parse(match[1]) as Array<{ value: number }>).every(point => point.value % 10_000 === 0)), "그래프의 값도 표와 같은 만 원 단위다");
      assert.ok(balances.every(line => line.split("|").slice(2, -1).every(cell => /^ (?:0원|-?[\d,]+만 원) $/.test(cell))), "통장 잔고는 만 원 단위로만(반올림 찌꺼기 '12원' 없이)");
      assert.doesNotMatch(text.split("\n").filter(line => !balances.includes(line)).join("\n"), /-\d[\d,]*만 원/, "잔고 표 밖에는 빠지는 돈을 음수로 쓰지 않는다");
      assert.doesNotMatch(text, /생활비 \d|대표님 몫은 0원/);
    });
    await rule(`${item.name}: 짧다`, () => {
      const blocks = service.appendedBlocks(plan, coach, facts), briefs = whole.briefsFor(plan.planType)!, keys = keysOf(plan.planType);
      const sizes = keys.map(key => briefs[key].chars + sectionCharCount((blocks[key] ?? []).join("\n\n")));
      sizes.forEach((size, i) => assert.ok(size <= PLAN_LENGTH_LIMITS.sectionChars, `${keys[i]} ${size}자`));
      assert.ok(sizes.reduce((sum, size) => sum + size, 0) <= PLAN_LENGTH_LIMITS.documentChars * 0.6, "전체는 한도의 60% 안");
      // 2026-12-26 심사 세 편이 모두 읽기 쉬움에 2점을 주고 '절반으로 줄여야'라고 했다. 글 쓰는 AI 는 한도에 맞춰 쓰므로 한도가 곧 길이다
      assert.ok(keys.reduce((sum, key) => sum + briefs[key].chars, 0) <= 6_000, "본문은 모두 합쳐 6,000자 안");
    });
    await rule(`${item.name}: AI 에게 넘기지 않는 것`, () => {
      coach.fields.push({ key: "livingCost", value: LIVING, basis: "user", quote: LIVING, messageId: "m-test" } as CoachState["fields"][number]);
      const { input } = service.wholePlanInput(plan, coach, facts, keysOf(plan.planType)), prompt = whole.wholeUserPrompt(input);
      coach.fields.pop();
      assert.ok(!prompt.includes(LIVING), "내 생활비");
      assert.ok(!prompt.includes("https://"), "출처 주소는 표에만");
      assert.ok(prompt.includes("커피오름"), "찾은 값은 넘긴다");
      assert.equal(prompt.split("- 결론:").length, 2, "결론은 하나");
    });
  }

  await rule("장마다 맡는 일이 두 계획서 모두 빠짐없이 있다", () => {
    for (const type of [COACH_TYPES.startup, COACH_TYPES.operating]) assert.deepEqual(Object.keys(whole.briefsFor(type)!).sort(), keysOf(type).sort());
    assert.equal(whole.briefsFor("창업 초기 · 사업계획서"), null, "예전 종류의 계획서는 예전 길로");
  });

  const cafe = CASES.find(item => item.name.startsWith("망원동 카페"))!;
  await rule("결론은 찾은 보증금과 견준다", () => {
    const { coach, plan } = build(cafe), flow = intakeCashflow(plan, coach)!.flow, limit = money.moneyRoom(flow)!.limit;
    assert.equal(money.planVerdict(flow, null).kind, "go");
    assert.equal(money.planVerdict(flow, { deposit: Math.floor(limit * 0.4), rent: null, area: "망원동" }).kind, "go");
    const hard = money.planVerdict(flow, { deposit: Math.ceil(limit * 0.7), rent: null, area: "망원동" });
    // 권리금이 있다는데 액수를 모르는 자리의 보증금은 들어갈 때 드는 돈 전부가 아니다
    assert.match(money.planVerdict(flow, { deposit: Math.ceil(limit * 0.7), rent: null, area: "망원동", premiumUnknown: true }).lines.join(" "), /망원동에서 찾은 자리 하나는 보증금\(권리금은 따로\)이/);
    // 권리금을 모르는데 된다고만 말하지 않는다 — 얼마까지면 되는지 함께 말한다
    const open = money.planVerdict(flow, { deposit: Math.floor(limit * 0.4), rent: null, area: "망원동", premiumUnknown: true });
    assert.equal(open.kind, "go"); assert.match(open.lines.join(" "), /찾은 자리의 권리금은 따로 확인해야 합니다\. 보증금과 권리금을 더해 [\d,억 ]+만 원 안쪽일 때만 계약합니다/);
    assert.equal(hard.kind, "change");
    assert.doesNotMatch(hard.lines.join(" "), /해 볼 만합니다/);
    assert.match(hard.lines.join(" "), /망원동에서 찾은 자리 가운데 글에 적힌 보증금과 권리금의 합이 가장 적은 곳도 보증금이/);
    // 권리금을 확인해야 하는 자리를 빼고 견줬으면 그렇다고 말하고, 뺀 자리도 알린다
    const left = money.planVerdict(flow, { deposit: Math.ceil(limit * 0.7), rent: null, area: "망원동", unpriced: 5_000_000 });
    assert.equal(left.kind, "change"); assert.match(left.lines.join(" "), /권리금을 확인해야 하는 자리를 빼고 글에 적힌 보증금과 권리금의 합이 가장 적은 곳도 .*보증금 500만 원인 자리도 찾았지만, 권리금이 얼마인지 먼저 물어봐야 합니다/);
    // '어렵다'가 무엇을 떼어 둔 뒤의 말인지 함께 말한다(2026-12-25 눈가림 채점: '꽤 엄격한 가정이라는 점이 첫머리에 없다')
    assert.match(hard.lines.join(" "), /비상금과 문 연 뒤 \d개월 동안 모자랄 돈을 떼어 두면 자리와 시설에 쓸 돈은/);
  });
  await rule("바꾼 뒤에도 보증금을 뺀 돈까지 말하고, 월세 한도를 고정비 전체로 두지 않는다", () => {
    const { coach, plan } = build(cafe), cash = intakeCashflow(plan, coach)!, { flow } = cash, limit = money.moneyRoom(flow)!.limit;
    const site = { deposit: Math.round(limit * 0.7 / 100_000) * 100_000, rent: 1_000_000, area: "망원동" }, verdict = money.planVerdict(flow, site);
    const lines = money.moneyFacts(flow, cash.rebuild, verdict, site).split("\n");
    const way = money.wayForward(flow, cash.rebuild, site)!, next = money.changedOf(flow, way), base = next ?? flow;
    if (next) { const row = money.budgetSplit(flow, next).find(item => item.strong)!; assert.ok(lines.some(line => line.startsWith("- 가진 돈 나누기") && line.includes(`공사와 장비에 ${money.man(row.amount - site.deposit, Math.floor)}`)), way.label); }
    assert.ok(lines.some(line => line.startsWith("- 월세를 낸 뒤 남는 고정비") && line.includes(money.man(base.monthlyFixedCost - site.rent))));
    assert.ok(!money.moneyFacts(flow, cash.rebuild, money.planVerdict(flow, null), null).includes("월세를 낸 뒤"), "찾은 자리가 없으면 만들지 않는다");
    // 하나씩 바꾼 값은 길을 정하지 못했을 때만 준다. 가격을 올리면 처음에 쓸 돈도 늘어난다고 읽히면 안 된다
    const open = money.moneyFacts(flow, cash.rebuild, money.planVerdict(flow, null), null).split("\n");
    assert.match(open.find(line => line.startsWith("- 가격을") && line.includes("올리면"))!, /처음에 쓸 돈은 늘지 않고/);
  });
  await rule("'계속'과 '바꿈' 사이에 할 일이 있다", () => {
    for (const item of CASES) {
      const { coach, plan } = build(item), cash = intakeCashflow(plan, coach)!;
      const line = money.moneyFacts(cash.flow, cash.rebuild, money.planVerdict(cash.flow)).split("\n").find(text => text.includes("계속할지 정하는 선"))!;
      // 하나와 하나도 없음 사이에는 수가 없다 — 그때만 두 갈래다
      assert.match(line, /그 사이면 하던 방법에서 한 가지만 고치고 4주를 더 봄|그보다 적으면 .*바꿈|한 달 1[가-힣]+ 이상이면 계속[^,]*, 한 [가-힣]+도 없으면 .*바꿈/, item.name);
    }
  });
  await rule("시스템이 붙이는 표는 세 칸까지 — 휴대폰에서 네 칸 표는 한 줄이 카드 한 장으로 쪼개진다", () => {
    let tables = 0;
    for (const item of CASES) {
      const { coach, plan } = build(item);
      for (const line of Object.values(service.appendedBlocks(plan, coach, facts)).flat().join("\n").split("\n").filter(text => /^\| *:?---/.test(text))) { tables++; assert.ok(line.split("|").length - 2 <= 3, `${item.name}: ${line}`); }
    }
    assert.ok(tables > CASES.length);
  });
  await rule("12개월 표는 대표가 가져가는 돈을 빼지 않은 값이라고 말한다", () => {
    for (const item of CASES) {
      const { coach, plan } = build(item), cash = intakeCashflow(plan, coach);
      if (cash && !cash.flow.operating) assert.match(money.moneyBlock(cash.flow).split("## 12개월")[1], /대표님이 따로 가져가는 돈은 빼지 않은 값/, item.name);
    }
  });
  await rule("12개월 표는 무엇의 표인지 머리 칸에서 말한다", () => {
    const { coach, plan } = build(cafe), head = money.moneyBlock(intakeCashflow(plan, coach)!.flow).split("\n");
    assert.match(head[head.findIndex(line => line.startsWith("| 1개월차")) - 2], /^\| 통장 (잔고|누적) \|/);
  });
  await rule("결론이 어렵다면 그래프도 조심스러운 경우", () => {
    const { coach, plan } = build(cafe), { flow } = intakeCashflow(plan, coach)!;
    assert.match(money.moneyBlock(flow, "change"), /"title":"조심스러운 경우 통장 잔고"/);
    assert.doesNotMatch(money.moneyBlock(flow, "go"), /"title":"조심스러운/);
    // 맨 위 숫자 띠도 그래프와 같은 경우에서 시작한다 — '어렵습니다' 위에 '190만 원 남아요'가 먼저 보였다(2026-12-25)
    const at = (kind: "go" | "change") => buildExecutiveSummary({ ...plan, sections: { "summary/roadmap": { markdown: money.moneyBlock(flow, kind) } } } as never).easy!.headline!;
    const careful = flow.scenarios.find(s => s.key === "careful")!;
    assert.deepEqual([at("change").key, at("change").net], ["careful", careful.net.at(-1)]);
    assert.equal(at("go").key, headlineFigures(flow)!.key);
  });
  await rule("영업 중인 가게는 지금 판매로 말한다 — '적으면 바꿈' 선이 '계속' 선보다 높지 않다", () => {
    const at = (actualVolume: number) => buildCashflowScenarios({ unitPrice: 4500, unitVariableCost: 2000, monthlyFixedCost: 6_000_000, capacity: "대표 부부 / 하루 250개", operating: { actualVolume }, shape: cashflowShapeFor({ sector: "food_beverage", text: "주택가 김밥집" } as never) } as never)!;
    const over = at(4000), under = at(2000);
    assert.equal(money.planVerdict(over).kind, "go");
    assert.equal(money.planVerdict(under).kind, "change");
    assert.match(money.planVerdict(under).lines[0], /못 미쳐/);
    for (const flow of [over, under]) {
      const line = money.moneyFacts(flow, () => null, money.planVerdict(flow)).split("\n").find(item => item.includes("계속할지 정하는 선"))!;
      assert.match(line, /지금\(/);
      assert.doesNotMatch(line, /가까우면 계속/, "새로 여는 가게의 선을 쓰지 않는다");
    }
  });
  await rule("자리를 빌리는 가게에는 영업신고가 안 되면 해제하는 특약이 자료에 있다", () => {
    const rulesOf = (item: Case) => { const { coach, plan } = build(item); return service.wholePlanInput(plan, coach, null, keysOf(plan.planType)).input.rules!; };
    assert.ok(rulesOf(cafe).includes(whole.LEASE_CLAUSE));
    assert.ok(!rulesOf(CASES.find(item => item.name.startsWith("캔들"))!).includes(whole.LEASE_CLAUSE), "온라인 가게에는 없다");
  });
  await rule("억대 보증금 — 결론 · 남는 돈 · 월세가 그 자리의 값으로 맞는다", () => {
    const { coach, plan } = build({ ...cafe, name: "성수동 카페", business: "성수동 카페", fields: cafe.fields.map(([key, value]) => [key, key === "budget" ? "250,000,000원" : key === "cost" ? "7,000,000원" : value] as [string, string]) });
    const cash = intakeCashflow(plan, coach)!, limit = money.moneyRoom(cash.flow)!.limit;
    const site = { deposit: 120_000_000, rent: 3_800_000, area: "성수동" }, lines = money.moneyFacts(cash.flow, cash.rebuild, money.planVerdict(cash.flow, site), site);
    assert.ok(limit > 120_000_000 && limit < 240_000_000, String(limit));
    assert.equal(money.planVerdict(cash.flow, site).kind, "change");
    assert.ok(lines.includes(`1억 2,000만 원`) && lines.includes(money.man(limit - site.deposit, Math.floor)));
    assert.doesNotMatch([lines, money.moneyBlock(cash.flow), money.glanceBlock(cash.flow, cash.rebuild)].join("\n"), /\d{2},\d{3}만 원/, "1억이 넘으면 '억'으로 읽는다");
    assert.deepEqual([100_000_000, 251_000_000, -120_000_000, 99_990_000].map(value => money.man(value)), ["1억 원", "2억 5,100만 원", "-1억 2,000만 원", "9,999만 원"]);
  });
  await rule("권리금이 붙은 자리는 권리금까지 더해 견준다", () => {
    const { coach, plan } = build(cafe), cash = intakeCashflow(plan, coach)!, limit = money.moneyRoom(cash.flow)!.limit;
    const site = { deposit: 5_000_000, premium: 3_000_000, rent: 800_000, area: "망원동" }, verdict = money.planVerdict(cash.flow, site), all = `${verdict.lines.join(" ")}\n${money.moneyFacts(cash.flow, cash.rebuild, verdict, site)}`;
    assert.match(all, /보증금과 권리금/);
    assert.ok(all.includes("800만 원") && all.includes(money.man(limit - 8_000_000, Math.floor)), all);
    assert.ok(!all.includes(money.man(limit - 5_000_000, Math.floor)), "권리금을 뺀 값이 남아 있다");
    assert.equal(money.planVerdict(cash.flow, { ...site, premium: 25_000_000 }).kind, "change");
  });
  await rule("떼어 둘 돈이 예산보다 많으면 '모자라는 돈'이라고 말하고, 하나만 바꿔서는 안 될 때 고르라고 하지 않는다", () => {
    const { coach, plan } = build({ ...cafe, fields: cafe.fields.map(([key, value]) => [key, key === "budget" ? "5,000,000원" : value] as [string, string]) });
    const cash = intakeCashflow(plan, coach)!, block = money.glanceBlock(cash.flow, cash.rebuild), lines = money.moneyFacts(cash.flow, cash.rebuild, money.planVerdict(cash.flow), null);
    assert.ok(money.moneyRoom(cash.flow)!.limit < 0);
    assert.doesNotMatch(block, /-[\d,억 ]+만? 원/);
    assert.match(block, /모자라는 돈/);
    assert.match(lines, /조금 바꾸는 것으로는 되지 않습니다/);
    assert.doesNotMatch(lines, /하나나 둘을 골라|길은 있습니다/);
  });
  await rule("고정비가 없거나 준비한 돈을 모를 때도 결론이 말이 된다", () => {
    const with_ = (patch: Record<string, string | null>) => { const { coach, plan } = build({ ...cafe, fields: cafe.fields.flatMap(([key, value]) => (key in patch ? (patch[key] === null ? [] : [[key, patch[key]!] as [string, string]]) : [[key, value] as [string, string]])) }); return intakeCashflow(plan, coach); };
    const site = { deposit: 20_000_000, rent: 1_500_000, area: "망원동" }, { flow } = with_({})!;
    // 월 고정비 0원 — '한 잔도 없음 이상 팔기'라고 하지 않는다
    assert.doesNotMatch(money.planVerdict({ ...flow, monthlyFixedCost: 0, breakEven: 0 } as never).lines.join(" "), /없음 이상|0잔 이상/);
    // 준비한 돈을 모르면 찾은 보증금과 견줘 보라고 먼저 말한다
    const unknown = with_({ budget: null });
    assert.ok(unknown);
    assert.match(money.planVerdict(unknown!.flow, site).lines.join(" "), /준비한 돈[^.]*2,000만 원/);
    // 떼어 둘 돈이 예산보다 많으면 통장 표가 마이너스에서 시작한다고 하지 않는다
    const short = with_({ budget: "3,000,000원" })!;
    assert.doesNotMatch(money.moneyBlock(short.flow), /한도\(0원\)|에서 시작합니다[^\n]*-|-[\d,]+만 원에서 시작/);
  });
  await rule("영업 중인 가게에는 새 자리 보증금을 찾지도 말하지도 않는다", () => {
    const { coach, plan } = build(cafe), { flow, rebuild } = intakeCashflow(plan, coach)!, operating = { ...flow, operating: { ...(flow.operating ?? {}), actualVolume: undefined } } as never;
    const site = { deposit: 20_000_000, rent: 1_500_000, area: "망원동" };
    assert.doesNotMatch(money.moneyFacts(operating, rebuild, money.planVerdict(operating, site), site), /찾은 자리|권리금/);
  });
  await rule("대표가 말한 목표를 채워도 본전에 못 미치면 결론이 그렇게 말하고, 무엇을 바꾸면 닿는지 준다", () => {
    const goal = (text: string, fixed = "3,800,000원") => { const { coach, plan } = build({ ...cafe, fields: cafe.fields.map(([key, value]) => [key, key === "goal" ? text : key === "fixedCost" ? fixed : value] as [string, string]) }); return intakeCashflow(plan, coach)!; };
    const low = goal("1년 안에 하루 48잔"), verdict = money.planVerdict(low.flow);
    assert.equal(verdict.kind, "change");
    assert.match(verdict.lines.join(" "), /목표인 [^.]*채워도 본전[^.]*못 미쳐 한 달에 약 [\d,]+만 원이 모자랍니다/);
    assert.doesNotMatch(verdict.lines.join(" "), /해 볼 만합니다/);
    assert.match(money.moneyFacts(low.flow, low.rebuild, verdict).split("\n")[0], /길은 있습니다\. [^.]*(?:줄이면|올리면) 해 볼 만한 숫자/);
    for (const text of ["6개월 안에 흑자", "1년 안에 하루 80잔"]) assert.match(money.planVerdict(goal(text).flow).lines.join(" "), /해 볼 만합니다/, text);
    // 석 달짜리 첫 목표는 도중의 값이다 — 본전보다 적어도 어렵다고 하지 않는다
    assert.match(money.planVerdict(goal("3개월 안에 하루 30잔").flow).lines.join(" "), /해 볼 만합니다/);
  });
  await rule("12개월 표 앞의 말은 표와 같은 달 · 같은 판매량을 말한다", () => {
    for (const text of ["6개월 안에 흑자", "1년 안에 하루 48잔", "1년 안에 하루 80잔", "6개월 안에 하루 80잔"]) {
      const { coach, plan } = build({ ...cafe, fields: cafe.fields.map(([key, value]) => [key, key === "goal" ? text : value] as [string, string]) }), { flow } = intakeCashflow(plan, coach)!;
      const other = flow.scenarios.find(item => item.key === "good") ?? flow.scenarios.find(item => item.key === "goal")!, last = other.volumes.at(-1)!;
      assert.match(money.moneyBlock(flow), new RegExp(`- ${other.label}: 첫 달 [^\\n]*에서 ${other.volumes.indexOf(last) + 1}개월째 [^\\n]*까지 늘 때`), text);
    }
  });
  await rule("정기로 파는 값은 한 번 값으로도 말하고, 할 수 있는 양을 모르면 시간표의 양과 견주라고 말한다", () => {
    const side: Case = { name: "반찬 정기배송", industry: "food_beverage", business: "맞벌이 가정에 주 2회 반찬을 정기배송하는 반찬 가게", fields: [["offer", "반찬 4종 주 2회 정기배송"], ["customer", "마포구 맞벌이 부부"], ["price", "59,000원"], ["unitCost", "26,000원"], ["cost", "2,500,000원"], ["budget", "20,000,000원"], ["hoursPerWeek", "45시간"], ["goal", "1년 안에 정기 구독 80가구"]] };
    const { coach, plan } = build(side), cash = intakeCashflow(plan, coach)!, { input } = service.wholePlanInput(plan, coach, null, keysOf(plan.planType));
    assert.equal(cash.flow.shape.cycle, "enroll");
    // 문서의 조건(바꾼 가격)을 나눈 값이라야 한다 — 71,000원을 권하면서 '한 번에 7,375원'(59,000원의 것)이라고 쓴 일(2026-12-26)
    const price = (money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild)) ?? cash.flow).unitPrice;
    assert.ok(input.calculation.split("\n").find(line => line.startsWith("- 한 번에:"))?.includes(`한 번에 ${money.won(Math.round(price / 8))}을 받고`)); assert.match(input.calculation, /한 번에: [^\n]*3,250원/);
    if (!cash.flow.capacity) assert.match(money.targetTable(cash.flow), /하루 시간표에 적은 양보다 많은 줄이 있으면/);
    assert.match(input.calculation, /결론: 길은 있습니다\. [^\n]*지금 조건 그대로는 어렵습니다\. 목표인 한 달 80가구를 채워도/);
    // '4주 8회'는 한 주에 여덟 번이 아니다
    assert.equal(money.perVisit(cash.flow, "4주 8회 정기배송"), "");
    assert.match(money.perVisit(cash.flow, "매주 1번 정기배송"), /4번으로 나누면/);
    // 한 번씩 사는 가게에는 없다
    const one = build(cafe); assert.doesNotMatch(service.wholePlanInput(one.plan, one.coach, null, keysOf(one.plan.planType)).input.calculation, /한 번에:/);
  });
  await rule("주마다 정하는 판매 목표의 위쪽 끝을 자료에서 준다 — 지시문이 가리키는 값이 자료에 있다", () => {
    assert.match(whole.WHOLE_SYSTEM, /'첫 석 달'/);
    for (const item of CASES) {
      const { coach, plan } = build(item), cash = intakeCashflow(plan, coach); if (!cash || cash.flow.operating) continue;
      const line = service.wholePlanInput(plan, coach, null, keysOf(plan.planType)).input.calculation.split("\n").find(text => /첫 석 달/.test(text));
      const top = money.bankCases(cash.flow, money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild))).find(s => s.key !== "careful");
      assert.ok(line && top, item.name);
      for (const volume of top!.volumes.slice(0, 3)) assert.ok(line!.includes(volume.toLocaleString("ko-KR")), `${item.name}: ${line}`);
    }
  });
  // 2026-12-26 눈가림 심사: 권한 가격으로 목표를 다 채워도 한 달 15만 원인데 '본전을 넘음'만 말했고, 재방문 고객 100명 목표를 '대표님 목표인 한 달 109건'이라 불렀다
  await rule("가격이나 고정비를 바꾸라고 할 때는 목표를 채웠을 때 남는 돈을 지금 조건과 나란히 말한다", () => {
    let seen = 0;
    const said = (profit: number) => (Math.abs(profit) < 10_000 ? "거의 없음" : profit < 0 ? `${money.man(-profit, Math.ceil)} 모자람` : money.man(profit, Math.floor));
    for (const item of [...CASES, SIDE, NAIL]) {
      const { coach, plan } = build(item), cash = intakeCashflow(plan, coach)!, at = money.atGoal(cash.flow, cash.rebuild);
      if (!at || /^흑자/.test(cash.flow.goal?.label ?? "")) continue;
      seen++;
      const calculation = service.wholePlanInput(plan, coach, null, keysOf(plan.planType)).input.calculation, next = money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild));
      const shown = money.glanceBlock(cash.flow, cash.rebuild, money.recommendedWay(cash.flow, cash.rebuild));
      for (const flow of [cash.flow, ...(next ? [next] : [])]) for (const text of [calculation, shown]) assert.ok(text.includes(said(Math.round(at.volume * flow.contribution - flow.monthlyFixedCost))), item.name);
      if (!next && at.price) { const priced = cash.rebuild({ unitPrice: at.price })!; assert.ok(priced.contribution * at.volume - priced.monthlyFixedCost >= money.GOAL_PROFIT, `${item.name}: ${at.price}`); assert.ok(calculation.includes(money.won(at.price)), item.name); }
    }
    assert.ok(seen >= 2, `본 사업 ${seen}`);
  });
  await rule("대표님 목표는 대표님이 말한 말로 부른다 — 우리가 바꿔 센 판매량을 대표님 목표라고 하지 않는다", () => {
    const { coach, plan } = build(NAIL), text = Object.values(service.appendedBlocks(plan, coach, null)).flat().join("\n");
    assert.match(text, /대표님 목표인 재방문 고객 100명/);
    assert.doesNotMatch(text, /대표님 목표인 한 달 \d/);
  });
  // 2026-12-26: 업종 자료에는 '미용원은 제1종 근린생활시설'이 있었는데 글쓴이에게는 '건축물 용도 확인'이라는 제목만 갔다 → 오피스텔에서 하라고 썼다
  await rule("업종이 들어갈 수 있는 건물 용도를 알면 글쓴이에게 그대로 준다", () => {
    for (const item of [...CASES, NAIL]) {
      const { coach, plan } = build(item), industry = service.wholePlanInput(plan, coach, null, keysOf(plan.planType)).input.industry, guide = playbookForText(item.business, {});
      const known = guide?.steps.filter(step => /용도/.test(step.title)).map(step => step.detail).filter(detail => /근린생활시설/.test(detail)) ?? [];
      if (known.length) assert.match(industry ?? "", /근린생활시설/, item.name);
    }
    assert.match(service.wholePlanInput(build(NAIL).plan, build(NAIL).coach, null, []).input.industry ?? "", /근린생활시설/);
  });
  /*
   * 2026-12-26 눈가림 심사 세 편(이겼지만 5,000~7,000원)에서 겹친 흠 — 모두 글이 아니라 계산이 글쓴이에게 덜 준 것이었다.
   */
  const everyCase = [...CASES, NAIL, SIDE], materials = (item: Case, found: LocalFacts | null = null) => { const { coach, plan } = build(item), cash = intakeCashflow(plan, coach)!, calculation = service.wholePlanInput(plan, coach, found, keysOf(plan.planType)).input.calculation; return { coach, plan, cash, calculation, shown: Object.values(service.appendedBlocks(plan, coach, found)).flat().join("\n\n") }; };
  // 넘어야 하는 양(본전 · 목표)은 올린 수, 이미 있는 양과 앞날의 어림은 '평균' — 표는 '16세트 (한 달 393세트)', 바로 아래 글은 '한 달 393세트(하루 약 15세트)'였다(2026-12-29 화면 점검)
  const perPeriod = (text: string, label: string) => { const read = (one: string) => Number(one.replace(/,/g, "")); return [...[...text.matchAll(/한 달 ([\d,]+)[^\d\s()]*\((하루|일주일) (평균 |약 )?([\d,.]+)/g)].filter(m => m[2] === label).map(m => ({ month: read(m[1]), each: read(m[4]), mean: m[3] })), ...[...text.matchAll(/\| ([\d,.]+)[^\d\s()|]* \(한 달 ([\d,]+)/g)].map(m => ({ month: read(m[2]), each: read(m[1]), mean: undefined }))]; };
  await rule("한 달 수를 하루로 나눈 값은 다시 곱하면 그 한 달 수다 — '평균'이거나, 넘어야 하는 양을 올린 수. 올림한 '하루 5건'으로 '날마다 다섯 자리가 차야 한다'고 쓰지 않게", () => {
    for (const item of everyCase) {
      const { cash, calculation, shown } = materials(item), period = money.countPeriod(cash.flow); if (!period) continue;
      for (const { month, each, mean } of perPeriod(`${shown}\n${calculation}`, period.label)) {
        assert.notEqual(mean, "약 ", `${item.name}: 한 달 ${month} — 어림이라고만 적지 않는다`);
        assert.ok(mean || month / period.days < 10 ? Math.abs(each - month / period.days) <= 0.051 : each === Math.ceil(month / period.days - 1e-9), `${item.name}: 한 달 ${month} = ${period.label} ${mean ?? ""}${each}`);
      }
      // 계획서 위 숫자 띠('하루 76잔 팔면')와 본문의 평균(76.3잔)은 같은 수다(2026-12-29 독립 대조: 본문만 올려 77잔)
      const head = headlineFigures(cash.flow); if (period.label !== "하루" || !head?.daily) continue;
      for (const { month, each, mean } of perPeriod(shown, period.label)) if (mean && month === head.volume) assert.ok(Math.abs(each - head.daily) <= 0.5, `${item.name}: 띠 ${head.daily} · 본문 ${each}`);
    }
    assert.ok(materials(NAIL).shown.includes("하루 평균 "), "작은 수는 평균이라고 밝힌다");
  });
  await rule("견주는 두 판매량은 다르면 다르게 보이고, 지금 파는 양과 할 수 있는 양은 실제보다 크게 적지 않는다", () => {
    // 2026-12-29 화면 점검 · 독립 대조: 지금 한 달 420 · 본전 428 이 '지금 판매(하루 17세트)는 본전(하루 17세트)에 못 미쳐', 한 달 365(하루 14.04)가 '하루 15세트'
    const flowOf = (patch: object) => buildCashflowScenarios({ unitPrice: 9000, unitVariableCost: 3500, monthlyFixedCost: 2_000_000, capacity: "대표자 혼자 / 하루 40세트", shape: cashflowShapeFor({ sector: "food_beverage", text: "골목 도시락집" } as never), ...patch } as never)!;
    const monthOf = (text: string, days: number) => { const read = (one: string) => Number(one.replace(/,/g, "")), month = text.match(/^한 달 ([\d,]+)/), day = text.match(/^하루 ([\d,]+)/); assert.ok(month || day, text); return month ? read(month[1]) : read(day![1]) * days; };
    for (let actualVolume = 100; actualVolume <= 560; actualVolume++) {
      const flow = flowOf({ operating: { actualVolume } }), line = money.planVerdict(flow, null).lines[0], said = line.match(/^지금 판매\((.+?)\)는 본전\((.+?)\)(을 넘어|에 못 미쳐) 한 달에 약 (?:([\d,]+)만 )?/);
      if (actualVolume === flow.breakEven) { assert.match(line, /^지금 판매\(한 달 [\d,]+세트\)는 본전과 같아 /); continue; }
      assert.ok(said, line);
      const now = monthOf(said[1], flow.days), even = monthOf(said[2], flow.days);
      assert.equal(now, actualVolume, `지금 파는 양은 그대로 적는다: ${line}`);
      assert.equal(now >= even, said[3] === "을 넘어", `적힌 두 수로 견줘도 같은 말이다: ${line}`);
      if (said[4]) assert.ok(Math.abs(Math.abs(now - even) * flow.contribution - Number(said[4].replace(/,/g, "")) * 10_000) < 15_000, `적힌 두 수로 셈하면 적힌 돈이다: ${line}`);
      for (const goal of [0, 520, 545]) for (const monthlyFixedCost of [2_000_000, 1_200_000]) {
        const lines = money.planVerdict(flowOf({ operating: { actualVolume }, monthlyFixedCost, ...(goal ? { goal: `6개월 안에 월 매출 ${goal * 9000}원` } : {}) }), null).lines.slice(0, goal ? 2 : 1).join(" ");
        const kinds = new Set([...lines.matchAll(/(?:판매\(|본전\(|목표까지는 )(한 달|하루) [\d,]+/g)].map(one => one[1])); assert.equal(kinds.size, 1, `견주는 수는 모두 하루이거나 모두 한 달이다: ${lines}`);
      }
    }
    let seenGoals = 0;
    // 목표를 채워도 본전이 안 될 때 — 목표 · 할 수 있는 양과 본전
    for (let goal = 300; goal <= 427; goal++) {
      const flow = flowOf({ goal: `6개월 안에 월 매출 ${goal * 9000}원`, ...(goal % 2 ? { capacity: `대표자 혼자 / 한 달 ${goal - 5}세트` } : {}) });
      const line = money.planVerdict(flow, null).lines.find(text => text.includes("채워도 본전")); if (!line) continue;
      const said = line.match(/^(?:목표인|할 수 있는 가장 많은 양인) (한 달 [\d,]+|하루 [\d,]+).*?채워도 본전\((한 달 [\d,]+|하루 [\d,]+)/);
      assert.ok(said, line); assert.ok(monthOf(said[1], flow.days) < monthOf(said[2], flow.days), line); seenGoals++;
    }
    assert.ok(seenGoals > 20, `목표와 본전을 견준 줄 ${seenGoals}`);
    // 나란히 놓인 표와 줄 — 비용이 조금 다른 본전들이 같은 수로 보이지 않는다
    for (let cost = 1_800_000; cost <= 2_600_000; cost += 40_000) for (const unitPrice of [9000, 16000]) {
      const flow = flowOf({ monthlyFixedCost: cost, unitPrice }), steps = money.costSteps(flow), rows = [...money.moneyBlock(flow).matchAll(/^\| [\d,]+원 \| (.+?) \|$/gm)].map(m => m[1]);
      if (steps.length && flow.breakEven > 0) { assert.equal(rows.length, steps.length); assert.equal(new Set(rows).size, new Set(steps.map(step => step.volume)).size, `월 고정비 ${cost}: ${rows.join(" · ")}`); }
    }
  });
  await rule("남길 돈 표에는 '몇 %'가 없다 — 대표가 말한 양(하루 6건)으로 센 70%가, 시간표로는 못 하는 양(하루 4건의 105%)을 여유 있어 보이게 했다", () => {
    for (const item of everyCase) {
      const { cash } = materials(item), table = money.targetTable(cash.flow); if (!table) continue;
      assert.doesNotMatch(table, /%/, item.name);
      if (cash.flow.operating) continue;
      const over = money.profitTargets(cash.flow).filter(row => !row.possible).length;
      assert.equal(table.split("말씀하신 양을 넘음").length - 1, over, `${item.name}: 말한 양을 넘는 줄은 넘는다고 적는다`);
      assert.match(table, /하루 시간표에 적은 양보다 많은 줄이 있으면/, item.name);
      assert.doesNotMatch(table, /견주지 않았습니다/, item.name);
    }
  });
  await rule("하루에 얼마나 팔면 한 달에 얼마 남는지 준다 — 시간표로 다시 짠 양이 몇이든 글이 '꽉 채워도 얼마'라고 말할 수 있게", () => {
    let seen = 0;
    for (const item of everyCase) {
      const { cash, calculation } = materials(item), flow = money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild)) ?? cash.flow, rows = money.profitByPace(flow), period = money.countPeriod(flow);
      if (!period || flow.operating || flow.breakEven <= 0) { assert.deepEqual(rows, [], item.name); continue; }
      seen++;
      assert.ok(rows.length >= 2 && rows.length <= 7, `${item.name}: ${rows.length}줄`);
      for (const [index, row] of rows.entries()) {
        assert.equal(row.profit, Math.round(row.volume * flow.contribution - flow.monthlyFixedCost), item.name);
        assert.ok(Math.abs(row.volume - row.each * period.days) <= 1, item.name);
        if (index) assert.ok(row.each > rows[index - 1].each && row.profit > rows[index - 1].profit, item.name);
        if (flow.capacity) assert.ok(row.volume <= flow.capacity.volume, `${item.name}: 할 수 있는 양 안에서만`);
      }
      assert.ok(calculation.includes(`${period.label} ${rows.at(-1)!.each}${flow.unit}이면`) || calculation.includes(`${period.label} ${rows.at(-1)!.each}${flow.unit}면`), `${item.name}: 글쓴이에게 간다`);
    }
    assert.ok(seen >= 3);
    const nail = materials(NAIL).cash.flow;
    assert.ok(money.profitByPace(nail).some(row => row.each === 4), "하루 네 건일 때도 있다");
  });
  await rule("'어렵습니다'로 끝내지 않는다 — 무엇을 바꾸면 되는지 말하되, 같은 셈으로 정말 되는 것만 길이라고 한다", () => {
    let found = 0, none = 0;
    const tight: Case = { ...cafe, name: "카페(예산 1,000만 원)", fields: cafe.fields.map(([key, value]) => [key, key === "budget" ? "10,000,000원" : value]) };
    for (const item of [...everyCase, tight]) for (const site of [null, { deposit: 20_000_000, rent: 1_500_000, area: "망원동" }]) {
      const { cash } = materials(item), { flow, rebuild } = cash, place = site && flow.shape.premises && !flow.online ? site : null;
      const verdict = money.planVerdict(flow, place), facts = money.moneyFacts(flow, rebuild, verdict, place), line = facts.split("\n")[0];
      if (!flow.operating) assert.equal(money.wouldWork(flow, flow, place), verdict.kind === "go", `${item.name}: 길을 보는 선과 결론의 선이 같다`);
      if (verdict.kind === "go" || flow.operating) { assert.doesNotMatch(line, /길은 (?:있습니다|둘|하나)/, item.name); continue; }
      const way = money.wayForward(flow, rebuild, place);
      if (!way) {
        none++;
        // 절반으로 줄여도 안 되는 예산이면 '줄여서 다시 셈하라'는 틀린 말이다 — 모두 얼마가 있어야 하는지 말하고, 그 돈이면 정말 되고 100만 원 적으면 안 된다(2026-12-26)
        const need = line.match(/월 고정비를 ([\d,]+)만 원까지 줄여 작게 시작해도 준비 예산이 모두 ([\d,]+)만 원은 있어야 합니다/)?.slice(1).map(text => Number(text.replace(/,/g, "")) * 10_000);
        // 무엇을 다시 정할지 — 줄이면 되는 크기를 말했을 때만 '크기를 줄인 계획으로', 아니면 까닭대로(가격 · 양, 또는 월세)
        if (!need) { assert.match(line, /이 예산에 맞는 크기는/.test(line) ? /크기를 줄인 계획으로 다시 셈하는 것이 먼저/ : /(?:가격과 한 달에 팔 수 있는 양을 다시 정하는|월세가 월 고정비 안에 드는 자리를 찾거나 월 고정비를 다시 정하는|처음에 드는 돈이 더 적은 자리를 찾는) 것이 먼저/, item.name); continue; }
        const at = (budget: number) => money.fitsBudget(rebuild({ monthlyFixedCost: need[0], budgetAdd: budget - flow.budget! })!);
        assert.ok(at(need[1]) && !at(need[1] - 1_000_000), `${item.name}: ${line}`);
        continue;
      }
      found++;
      // 되는 길이 먼저, 왜 어려운지가 다음 — '어렵습니다'로 시작하면 거기서 덮는다(2026-12-26 심사)
      assert.match(line, /^- 결론: 길은 .*지금 조건 그대로는 어렵습니다\./, item.name);
      if (way.place == null) assert.ok(line.includes(`길은 있습니다. ${way.label} `), item.name);
      else {
        assert.ok(line.includes(`${money.man(way.place)} 안쪽인 자리`), item.name);
        // 찾은 자리로 하려면 모두 얼마가 있어야 하는지 — 그 돈이면 되고, 100만 원 적으면 안 된다
        assert.match(line, /결론: 길은 있습니다\. 보증금과 권리금을 더해/, `${item.name}: 권하는 길 하나가 먼저`);
        if (way.rich) { assert.ok(line.includes(`그런 자리가 끝내 없으면 준비 예산을 모두 ${money.man(way.rich.budget!)}으로`), item.name); assert.ok(money.wouldWork(flow, way.rich, place)); assert.ok(!money.wouldWork(flow, rebuild({ budgetAdd: way.rich.budget! - flow.budget! - 1_000_000 })!, place), `${item.name}: 더 적은 돈으로도 된다`); }
      }
      const at = way.place == null ? place : { ...place!, deposit: way.place, premium: 0 };
      assert.ok(money.wouldWork(flow, way.next, at), `${item.name}: ${way.label}`);
      if (way.place != null) { assert.equal(way.next, flow); assert.equal(money.planVerdict(flow, at).kind, "go", `${item.name}: 그 값의 자리면 결론이 바뀐다`); }
      if (way.profit != null) {
        assert.ok(way.profit >= money.WAY_PROFIT, `${item.name}: 목표를 채워도 ${way.profit}원 남는 조건은 길이 아니다`);
        assert.equal(way.profit, Math.round(money.atGoal(flow, rebuild)!.volume * way.next.contribution - way.next.monthlyFixedCost), item.name);
        // 남는 돈은 빠진 비용까지 넣은 값과 함께 — 좋은 쪽 숫자 하나만 앞에 두지 않는다(2026-12-26 7차 심사: '118만 원 대신 54만 원을 앞에')
        const extra = money.costSteps(way.next)[1]?.extra, low = extra ? Math.round(money.atGoal(flow, rebuild)!.volume * (way.next.contribution - extra) - way.next.monthlyFixedCost) : null, top = money.man(way.profit, Math.floor);
        assert.ok(line.includes(low != null && low >= 100_000 ? `한 달에 ${money.man(low, Math.floor)}에서 ${top}이 남습니다` : `한 달에 많아야 ${top}이 남습니다`), `${item.name}: ${line}`);
      }
    }
    assert.ok(found >= 3 && none >= 1, `길이 있는 경우 ${found}, 없는 경우 ${none}`);
  });
  await rule("자리와 시설에 쓸 돈이 월 고정비 세 달치도 안 되는데 자리를 못 찾았으면 '해 볼 만합니다'라고 하지 않는다", () => {
    for (const item of everyCase) {
      const { cash } = materials(item), room = money.moneyRoom(cash.flow);
      if (!room || room.setup != null || !cash.flow.shape.premises || cash.flow.online) continue;
      const verdict = money.planVerdict(cash.flow, null), text = verdict.lines.join(" ");
      if (room.limit < cash.flow.monthlyFixedCost * 3) { assert.equal(verdict.kind, "change", item.name); assert.doesNotMatch(text, /해 볼 만합니다/, item.name); }
      else assert.match(text, /해 볼 만합니다|못 미쳐|한 달 [\d,]+/, item.name);
    }
    assert.match(money.planVerdict(materials(NAIL).cash.flow, null).lines.join(" "), /빠듯합니다/);
  });
  await rule("가장 적게 드는 자리는 보증금과 권리금을 더해 고른 것이라고 말한다", () => {
    const { cash } = materials(cafe), { limit } = money.moneyRoom(cash.flow)!, site = { deposit: Math.ceil(limit * 1.5 / 1_000_000) * 1_000_000, rent: 1_500_000, area: "망원동" }, verdict = money.planVerdict(cash.flow, site), all = `${verdict.lines.join(" ")}\n${money.moneyFacts(cash.flow, cash.rebuild, verdict, site)}`;
    assert.doesNotMatch(all, /가장 싼 자리/, "보증금만 더 싼 자리가 표에 있으면 틀린 말이 된다");
    assert.match(verdict.lines.join(" "), /글에 적힌 보증금과 권리금의 합이 가장 적은/);
  });
  await rule("하나로 안 될 때 고정비와 가격을 함께 바꾼 값도 셈한다", () => {
    for (const item of everyCase) {
      const { cash } = materials(item), rows = money.whatIf(cash.flow, cash.rebuild), both = rows.find(row => row.both);
      if (rows.length < 4) continue;
      assert.ok(both, item.name);
      for (const row of rows.filter(one => !one.both && !one.label.startsWith("준비 예산"))) assert.ok(both!.breakEven <= row.breakEven && both!.limit! >= row.limit! - cash.flow.unitPrice * 12, `${item.name}: ${row.label}`);
    }
  });
  /*
   * 2026-12-26 다섯 번째 심사(세 편 모두 근소하게 이김, 값 4,000~5,000원)에서 겹친 흠 — 문장이 아니라 구조였다.
   */
  await rule("권하는 조건과 표 · 글의 조건이 하나다 — 권하는 값은 71,000원인데 표와 통장은 59,000원이던 일이 없게", () => {
    let seen = 0;
    for (const item of everyCase) {
      const { cash, calculation, shown } = materials(item), { flow, rebuild } = cash, next = money.changedOf(flow, money.recommendedWay(flow, rebuild));
      if (!next) { assert.doesNotMatch(shown, /\| 지금 \| 바꾸면 \|/, item.name); continue; }
      seen++;
      const row = (label: string) => shown.split("\n").find(line => line.startsWith(`| ${label}`)) ?? "";
      const pair = (a: string, b: string) => (row("항목").includes("바꾸면") ? `${a} | ${b}` : (assert.equal(a, b, `${item.name}: 다른 값을 한 칸에 숨겼다`), a));
      assert.equal(row("판매가"), `| 판매가 | ${pair(money.won(flow.unitPrice), money.won(next.unitPrice))} |`, item.name);
      assert.equal(row("월 고정비"), `| 월 고정비 | ${pair(money.man(flow.monthlyFixedCost), money.man(next.monthlyFixedCost))} |`, item.name);
      assert.ok(row("준비 예산").split("|").length === 5, item.name);
      assert.ok(row("0원(본전)").includes(String(next.breakEven.toLocaleString("ko-KR"))), `${item.name}: 뒤의 표는 바꾼 조건 하나`);
      // 통장 표 · 글쓴이에게 준 '돈이 남기 시작하는 때'가 바꾼 조건의 같은 셈에서 나온다
      const [careful, best] = money.bankCases(flow, next);
      assert.equal(careful.net[0], Math.round(careful.volumes[0] * next.contribution - next.monthlyFixedCost), item.name);
      assert.ok(shown.includes(`| 통장 잔고 | ${careful.label} | ${best.label} |`), item.name); assert.match(shown, /바꾼 조건으로 셈했습니다/);
      const lines = calculation.split("\n");
      assert.ok(lines.find(line => line.startsWith("- 이 문서의 조건:"))?.includes(money.won(flow.unitPrice)), item.name);
      assert.ok(lines.find(line => line.startsWith("- 월 고정비:"))!.includes(money.won(next.monthlyFixedCost)), item.name);
      // 지금 조건의 본전은 결론 · 견주는 줄에만
      if (next.breakEven !== flow.breakEven) for (const line of lines.filter(text => !/^- (?:결론|이 문서의 조건|가격을 바꾸면|목표를 채웠을 때)/.test(text))) assert.ok(!line.includes(`본전 한 달 ${money.volumeText(flow, flow.breakEven).replace(/^한 달 /, "")}`), `${item.name}: ${line}`);
    }
    assert.ok(seen >= 2, `바꾼 조건이 있는 사업 ${seen}`);
  });
  await rule("드문 값에서도 말과 표가 맞는다 — 목표가 아주 크거나 작을 때 · 고정비가 거의 없을 때 · 만 원으로 안 떨어질 때 · 예산만 늘릴 때", () => {
    // 2026-12-26 4차 독립 대조가 값 900가지를 돌려 찾은 것. 넷 다 흔한 사업에서는 안 보인다
    const nail = (fields: Record<string, string>): Case => ({ ...NAIL, name: JSON.stringify(fields), fields: Object.entries({ offer: "젤네일", customer: "직장인", price: "45,000원", unitCost: "6,000원", cost: "1,800,000원", budget: "15,000,000원", hoursPerWeek: "50시간", capacity: "대표자 혼자 / 하루 6건", ...fields }) });
    const lesson = (fields: Record<string, string>): Case => ({ name: JSON.stringify(fields), industry: "education", business: "대치동 중학생 1:1 수학 방문·화상 과외", fields: Object.entries({ offer: "중학 수학 1:1 주 2회", customer: "학부모", price: "150,000원", unitCost: "45,000원", cost: "100,000원", budget: "2,000,000원", hoursPerWeek: "25시간", capacity: "대표 혼자 / 한 달 8명", ...fields }) });
    const all = [...CASES, NAIL, SIDE,
      ...["1,234,567원", "1,800,000원", "987,654원", "2,345,678원"].flatMap(cost => ["7,000,000원", "10,000,000원", "20,000,000원", "33,333,333원"].flatMap(budget => ["재방문 고객 100명", "재방문 고객 5명", "6개월 안에 흑자", ""].flatMap(goal => ["하루 2건", "하루 6건"].map(volume => nail({ cost, budget, capacity: `대표자 혼자 / ${volume}`, ...(goal ? { goal } : {}) }))))),
      nail({ cost: "0원", budget: "5,000,000원" }), lesson({ cost: "0원" }), nail({ setupCost: "15,000,000원", budget: "20,000,000원" }), lesson({}), lesson({ cost: "50,000원" }), lesson({ cost: "300,000원", goal: "한 달 3명" })];
    const kinds = { over: 0, small: 0, budget: 0, free: 0, split: 0, few: 0 }, shown = (text: string) => { const back = text.includes("모자람") ? -1 : 1, eok = Number(text.match(/([\d,]+)억/)?.[1].replace(/,/g, "") ?? 0), ten = Number(text.match(/([\d,]+)만/)?.[1].replace(/,/g, "") ?? 0); return back * (eok * 10_000 + ten); };
    for (const item of all) {
      const { coach, plan } = build(item), cash = intakeCashflow(plan, coach);
      if (!cash) continue;
      const { flow, rebuild } = cash, verdict = money.planVerdict(flow), way = money.recommendedWay(flow, rebuild), next = money.changedOf(flow, way), facts = money.moneyFacts(flow, rebuild, verdict), glance = money.glanceBlock(flow, rebuild, way), block = money.moneyBlock(flow, verdict.kind, way), text = `${facts}\n${glance}\n${block}`;
      const keep = facts.split("\n").find(line => line.includes("계속할지 정하는 선"))!;
      assert.doesNotMatch(text, /없음 이상|(?<!\d)0명\(|한 [가-힣]+도 없음/, `${item.name}\n${text.match(/.*(?:없음 이상|0명\(|한 [가-힣]+도 없음).*/)?.[0]}`);
      if (/한 [가-힣]+도 없으면/.test(keep)) { kinds.few++; assert.doesNotMatch(keep, /한 달 1[가-힣]+ 이상이면 계속.*그 사이면/, keep); }
      // 말한 목표가 할 수 있는 양보다 많으면, 줄인 양을 '목표'라고 부르지 않는다
      const said = flow.goal ? Math.ceil(flow.goal.revenue / flow.unitPrice) : 0;
      if (flow.capacity && said > flow.capacity.volume) { kinds.over++; assert.doesNotMatch(`${facts.split("\n")[0]}\n${glance}`, /목표\(|목표를 채/, item.name); }
      // 표의 줄을 보이는 수 그대로 더하면 준비 예산이다
      const rows = glance.split("## 가진 돈 나누기")[1]?.split("\n").filter(line => line.startsWith("| ")).slice(2).map(line => line.split("|").slice(2, -1).map(shown));
      if (rows) { kinds.split++; const total = rows.pop()!; total.forEach((value, at) => assert.equal(rows.reduce((sum, row) => sum + row[at], 0), value, `${item.name}\n${glance}`)); }
      // 목표만 작은 사업에 '크기를 줄이라'고 하지 않는다 — 목표를 얼마로 올리면 되는지 말한다
      const conclusion = facts.split("\n")[0];
      if (said && said < flow.breakEven && /목표를 한 달/.test(conclusion)) { kinds.small++; assert.match(conclusion, /길은 있습니다\. 목표를 한 달 [\d,]+건/); }
      // 예산만 늘리는 길이면 바꾼 조건에 그 예산이 적힌다
      if (next && next.unitPrice === flow.unitPrice && next.monthlyFixedCost === flow.monthlyFixedCost) { kinds.budget++; assert.ok(block.includes(`바꾼 조건으로 셈했습니다(준비 예산 ${money.man(next.budget!)})`), block.slice(0, 200)); assert.match(facts, /지금 조건은 [^\n]*준비 예산/); }
      // 매달 나가는 돈이 없으면 본전 줄도, 0원뿐인 12개월 표도 없다
      if (flow.monthlyFixedCost === 0) { kinds.free++; assert.doesNotMatch(block, /^## 12개월|0원\(본전\)|\| 0[가-힣]* \|/m); assert.match(glance, /\| 본전 \| 한 [가-힣]+부터 남음/); assert.doesNotMatch(glance, /더 들면 본전/); }
    }
    for (const [kind, count] of Object.entries(kinds)) assert.ok(count > 0, `${kind}: 시험에 그런 사업이 없다`);
  });
  await rule("가장 중요한 돈 표(숫자로 보면 · 가진 돈 나누기)는 첫 장에 있고, 맨 끝 장에는 표를 붙이지 않는다", () => {
    for (const item of everyCase) {
      const { coach, plan } = build(item), blocks = service.appendedBlocks(plan, coach, facts), order = Object.keys(blocks).filter(key => /가진 돈 나누기/.test(blocks[key].join("\n")));
      assert.deepEqual(order, [money.GLANCE_HOME], item.name); assert.equal(keysOf(plan.planType)[0], money.GLANCE_HOME);
      assert.equal(blocks["summary/executive"], undefined, item.name);
      assert.equal(Object.values(blocks).flat().join("\n").split("| 순서대로 떼어 둘 돈 |").length, 2, "한 번만");
    }
  });
  await rule("통장 표의 잘 되는 경우도 할 수 있는 양을 넘지 않고, 조심스러운 경우가 첫 달부터의 값이라고 밝힌다", () => {
    let sameStart = 0;
    for (const item of everyCase) {
      const { cash, shown } = materials(item), { flow } = cash, cases = money.bankCases(flow, money.changedOf(flow, money.recommendedWay(flow, cash.rebuild)));
      if (flow.capacity) for (const one of cases) assert.ok(Math.max(...one.volumes) <= flow.capacity.volume, `${item.name}: ${one.label}`);
      if (cases[0].volumes[0] > 0) assert.match(shown, /- 조심스러운 경우: 첫 달부터 [^\n]*에서 더 늘지 않는데 그대로 이어 갈 때/, item.name);
      // 첫 달이 같은 두 경우는 같은 수로 적는다 — 한쪽은 25잔, 한쪽은 26잔이라 하지 않게
      const from = [shown.match(/- 조심스러운 경우: 첫 달부터 (?:한 달 )?([^\n(]*?)(?:\([^\n)]*\))?에서 더/)?.[1], shown.match(/- (?!조심)[^\n:]+: 첫 달 ([^\n(]*?)(?:\([^\n)]*\))?에서 \d+개월째/)?.[1]];
      if (from[0] && from[1] && cases[0].volumes[0] === cases.find(one => one.key !== "careful")?.volumes[0]) { assert.equal(from[1], from[0], item.name); sameStart++; }
    }
    assert.ok(sameStart >= 3, `견준 사업 ${sameStart}`);
  });
  /*
   * 2026-12-27 예전 글과 새 글의 숫자를 다시 셈해 본 검사 둘이 같은 흠을 찾았다: 글은 '하루 25잔에서 더 늘지 않는데'인데 표는 한 달 658잔(하루 25.3잔)으로 셈했다.
   * 하루 25잔으로 다시 셈하면 12개월째는 1만 원 남는 것이 아니라 26만 원이 모자란다. 읽는 사람은 글에 적힌 수로만 다시 셈할 수 있다.
   */
  await rule("글에 적힌 판매량으로 다시 셈하면 통장 표와 같다", () => {
    const read = (text: string) => { const flat = text.replace(/[,\s*]/g, ""), eok = Number(flat.match(/([\d.]+)억/)?.[1] ?? 0), rest = Number(flat.match(/([\d.]+)만/)?.[1] ?? 0); return (flat.startsWith("-") ? -1 : 1) * (eok * 10_000 + rest); };
    let counted = 0;
    for (const item of everyCase) {
      const { cash, shown } = materials(item), next = money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild)), base = next ?? cash.flow;
      const said = shown.match(/- 조심스러운 경우: 첫 달부터 ([^\n]*?)에서 더 늘지 않는데/)?.[1];
      if (!said) continue;
      const monthly = Number(said.match(/한 달 ([\d,]+)/)?.[1].replace(/,/g, "") ?? NaN);
      assert.ok(monthly > 0, `${item.name}: 표를 셈한 한 달 수가 글에 없다 — ${said}`);
      const opening = read(shown.match(/고정비를? ?(?:만 )?뺀 ([^\n]*?원)에서 시작합니다/)?.[1] ?? "0만 원");
      for (const month of money.TABLE_MONTHS) {
        const cell = shown.match(new RegExp(`^\\| ${month}개월차 \\| ([^|]+) \\|`, "m"))?.[1];
        if (!cell) continue;
        const again = opening + month * (monthly * base.contribution - base.monthlyFixedCost) / 10_000;
        assert.ok(Math.abs(read(cell) - again) <= 2, `${item.name} ${month}개월차: 표는 ${cell}, 글의 수로는 ${Math.round(again)}만 원`);
        counted++;
      }
      const best = shown.match(/- (?!조심)[^\n:]+: 첫 달 ([\d,]+)[^\n]*에서 \d+개월째 ([^\n]*)까지 늘 때/), other = money.bankCases(cash.flow, next).find(one => one.key !== "careful");
      if (best) { assert.equal(Number(best[1].replace(/,/g, "")), other!.volumes[0], item.name); assert.ok(best[2].includes(`${other!.volumes.at(-1)!.toLocaleString("ko-KR")}`), `${item.name}: 닿는 한 달 수가 글에 없다 — ${best[2]}`); }
    }
    assert.ok(counted >= 20, `다시 셈한 칸 ${counted}`);
  });
  await rule("첫 표의 '지금'과 '바꾸면'이 모든 줄에서 같으면 한 칸만 둔다 — 준비 예산만 늘리는 길", () => {
    let one = 0, two = 0;
    for (const item of everyCase) {
      const { flow, rebuild } = materials(item).cash;
      if (!flow.budget || flow.operating) continue;
      const ways = [["준비 예산을 800만 원 늘리면", { budgetAdd: 8_000_000 }], ["가격을 1,000원 올리면", { unitPrice: flow.unitPrice + 1_000 }], ["월 고정비를 50만 원 줄이면", { monthlyFixedCost: flow.monthlyFixedCost - 500_000 }]] as const;
      for (const [label, change] of ways) {
        const next = rebuild(change); if (!next || next.monthlyFixedCost <= 0) continue;
        const block = money.glanceBlock(flow, rebuild, { label, next, profit: null });
        const table = block.split("## 가진 돈 나누기")[0].split("\n").filter(line => /^\| (?!항목|---)/.test(line)).map(line => line.split("|").slice(1, -1).map(text => text.trim()));
        assert.ok(table.length >= 3 && new Set(table.map(cells => cells.length)).size === 1, item.name);
        if (table[0].length === 3) { assert.ok(table.some(cells => cells[1] !== cells[2]), `${item.name} · ${label}: 견줄 것이 없는 두 칸`); two++; }
        else { assert.ok(next.unitPrice === flow.unitPrice && next.monthlyFixedCost === flow.monthlyFixedCost, `${item.name} · ${label}: 달라지는 값을 숨겼다`); one++; }
        // 무엇을 바꾼 것인지는 '바꾸면' 칸이 처음 나온 표 뒤에 한 번만 말한다
        const says = block.indexOf("'바꾸면'은 "), column = block.indexOf("지금 | 바꾸면");
        assert.ok(column >= 0 && says > column && block.indexOf("'바꾸면'은 ", says + 1) < 0, `${item.name} · ${label}: 바꾼 조건의 설명`);
      }
    }
    assert.ok(one >= 5 && two >= 10, `한 칸 ${one} · 두 칸 ${two}`);
  });
  await rule("바꾼 조건의 첫 달은 그 조건의 본전 절반에서 시작한다 — 본전 50가구에 첫 달부터 46가구라고 하지 않게", () => {
    let seen = 0;
    for (const item of everyCase) {
      const { cash } = materials(item), next = money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild)), base = next ?? cash.flow;
      if (next) seen++;
      // 첫 달 · 조심스러운 경우 · 멈출 선이 한 값이다. 셋이 다르면 첫 달 목표를 채우고도 '바꿉니다' 선에 걸리거나 그 반대가 된다
      for (const one of money.bankCases(cash.flow, next)) assert.ok(one.volumes[0] <= Math.ceil(base.breakEven / 2), `${item.name}: ${one.label} 첫 달 ${one.volumes[0]} · 본전 ${base.breakEven}`);
      if (base.breakEven > 1) assert.equal(money.bankCases(cash.flow, next)[0].volumes[0], base.decision.floor, item.name);
    }
    assert.ok(seen >= 2, `바꾼 조건이 있는 사업 ${seen}`);
  });
  await rule("찾은 값은 쓰는 장에 나눠 붙고, 글쓴이에게 넘긴 값은 모두 출처 표에 있다 — 한 장에 열 줄짜리 시세표가 붙지 않게", () => {
    const many: LocalFacts = { ...facts, facts: (["competitor", "site", "setup", "fee"] as const).flatMap(kind => Array.from({ length: kind === "site" || kind === "competitor" ? 3 : 7 }, (_, i) => ({ kind, name: `${kind}-${i}`, value: kind === "site" ? `보증금 ${i + 1},000만 원, 월세 100만 원` : `${i + 1}0만 원`, note: "", url: `https://${kind}.example.com/${i}`, source: `${kind}.example.com` }))) };
    for (const item of everyCase) {
      const { coach, plan } = build(item), blocks = service.appendedBlocks(plan, coach, many), rows = (key: string) => (blocks[key] ?? []).join("\n").split("\n").filter(line => line.includes(".example.com"));
      for (const key of Object.keys(blocks)) assert.ok(rows(key).length <= 7, `${item.name} ${key}: ${rows(key).length}줄`);
      assert.ok(rows("strategy/distribution").every(line => line.includes("site-")) && rows("financials/expenses").every(line => /setup-|fee-/.test(line)), item.name);
      const given = service.wholePlanInput(plan, coach, many, keysOf(plan.planType)).input.found ?? "", shown = Object.keys(blocks).flatMap(rows).join("\n");
      for (const [name] of given.matchAll(/(?:competitor|site|setup|fee)-\d/g)) assert.ok(shown.includes(name), `${item.name}: ${name} 의 출처가 없다`);
    }
  });
  await rule("괄호가 붙은 말의 조사는 괄호 앞 낱말을 따른다 — '흑자(하루 51잔)을'이 아니라 '흑자(하루 51잔)를'", () => {
    for (const item of everyCase) {
      const { calculation, shown } = materials(item);
      for (const [all, word, particle] of `${calculation}\n${shown}`.matchAll(/([가-힣])\([^()\n]*\)(을|를|은|는)(?=[ ,.])/g)) { const final = (word.charCodeAt(0) - 0xac00) % 28 > 0; assert.equal(particle === "을" || particle === "은", final, `${item.name}: ${all}`); }
    }
  });
  await rule("찾은 자리가 비싸면 '얼마면 되는지'와 '더 작은 자리' 두 길을 함께 준다", () => {
    const { cash } = materials(cafe), at = (deposit: number) => { const site = { deposit, rent: 1_500_000, area: "망원동" }; return money.moneyFacts(cash.flow, cash.rebuild, money.planVerdict(cash.flow, site), site); };
    assert.match(at(20_000_000).split("\n")[0], /길은 있습니다\. 보증금과 권리금을 더해 [\d,]+만 원 안쪽인 자리를 찾아 작게 시작합니다\. .*끝내 없으면 준비 예산을 모두 [\d,억 ]+만 원으로 늘려야/);
    assert.match(at(20_000_000), /찾은 자리 가운데는 없으니/);
    assert.match(money.glanceBlock(cash.flow, cash.rebuild, money.recommendedWay(cash.flow, cash.rebuild, { deposit: 20_000_000, rent: 1_500_000, area: "망원동" })), /\| 지금 \| 예산을 늘리면 \|/);
  });
  await rule("흑자가 되는 달을 경우마다 준다 — '6개월 안에 흑자'에 글쓴이가 짐작으로 답하지 않게", () => {
    for (const item of everyCase) {
      const { cash, calculation } = materials(item), line = calculation.split("\n").find(text => text.includes("달마다 돈이 남기 시작하는 때"));
      assert.ok(line, item.name);
      for (const one of money.bankCases(cash.flow, money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild)))) { const month = one.net.findIndex(value => value > 0); assert.ok(line!.includes(month < 0 ? `${one.label} 12개월 안에는 안 됨` : `${one.label} ${month + 1}개월째`), `${item.name}: ${line}`); }
    }
  });
  await rule("빠진 비용은 세 단계로 보이고, 권하는 조건에서 비용이 늘면 어떻게 되는지 준다", () => {
    for (const item of everyCase) {
      const { cash, calculation, shown } = materials(item), flow = money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild)) ?? cash.flow, steps = money.costSteps(flow);
      if (!steps.length) continue;
      steps.forEach((step, i) => { assert.ok(step.volume * (flow.contribution - step.extra) >= flow.monthlyFixedCost - 1, item.name); if (i) assert.ok(step.extra > steps[i - 1].extra); assert.ok(shown.includes(money.won(step.extra)) && calculation.includes(money.won(step.extra)), `${item.name}: ${step.extra}`); });
    }
    assert.equal(money.costSteps(materials(SIDE).cash.flow).length, 3);
  });
  await rule("다시 오는 손님으로 돌아가는 사업은 매달 새 손님이 몇 명 필요한지 준다", () => {
    for (const item of everyCase) {
      const { cash, calculation, shown } = materials(item), rows = money.newcomers(money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild)) ?? cash.flow);
      if (!["visits", "enroll"].includes(cash.flow.shape.cycle)) { assert.equal(rows.length, 0, item.name); continue; }
      if (!rows.length) continue;
      assert.ok(rows.length >= 2, item.name);
      rows.forEach((row, i) => { if (i) assert.ok(row.people <= rows[i - 1].people && row.keep > rows[i - 1].keep, item.name); const said = (text: string) => text.includes(`${row.keep}%`) && (text.includes(`${row.people}명`) || text.includes(`${row.people}${cash.flow.unit}`)); assert.ok(said(calculation), `${item.name}: ${row.keep}% ${row.people}`); if (i === 1) assert.ok(said(shown), item.name); });
      // 한 문장에 숫자 여섯 개를 늘어놓지 않는다 — 붙이는 글에는 가운데 하나만
      assert.ok((shown.match(/[^\n]*새 손님[^\n]*/)?.[0].match(/\d[\d,]*%/g) ?? []).length <= 1, item.name);
    }
    assert.ok(money.newcomers(materials(NAIL).cash.flow).length && money.newcomers(materials(SIDE).cash.flow).length);
  });
  await rule("할 수 있는 양은 누가 정한 양인지 밝히고, 시간표로 다시 짠 양과 부딪치지 않게 말한다", () => {
    for (const item of everyCase) {
      const { cash } = materials(item), table = money.targetTable(cash.flow);
      if (cash.flow.capacity) { assert.doesNotMatch(table, /할 수 있는 양에서/); assert.match(table, /시간표/, item.name); }
      else assert.doesNotMatch(table, /아직 몰라 견주지 않았습니다/, item.name);
    }
  });
  await rule("조심스러운 경우보다 나쁠 수 있다는 것과, 한 달을 통째로 못 팔면 얼마가 빠지는지 말한다", () => {
    for (const item of everyCase) { const { cash, shown } = materials(item); if (cash.flow.scenarios[0].volumes[0] > 0) assert.match(shown, new RegExp(`한 ${cash.flow.unit}도 [^\\n]*달은 ${money.man((money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild)) ?? cash.flow).monthlyFixedCost)}`), item.name); }
  });
  /*
   * 2026-12-26 6차 눈가림 심사 — 세 편 다 이겼지만 5,000원이었고, 세 심사자가 같은 것을 짚었다: 읽기 쉬움 2점, 멈추는 선과 목표가 따로 놂, 돈을 나눈 내역이 빈칸, 수수료가 빠졌다는 말이 맨 뒤.
   */
  const newOnes = everyCase.map(item => ({ item, ...materials(item) })).filter(entry => !entry.cash.flow.operating);
  await rule("계속할지 정하는 선은 그달의 목표와 같은 수다 — 목표대로 가고 있는데 바꾸라고 하지 않게", () => {
    for (const { item, cash, calculation } of newOnes) {
      const line = calculation.split("\n").find(text => text.includes("계속할지 정하는 선"))!, way = money.recommendedWay(cash.flow, cash.rebuild), base = money.changedOf(cash.flow, way) ?? cash.flow;
      const best = money.bankCases(cash.flow, money.changedOf(cash.flow, way)).find(entry => entry.key !== "careful");
      if (!best || base.breakEven <= 0) continue;
      const go = Math.max(1, Math.min(best.volumes[1], base.breakEven));
      assert.ok(line.includes(money.volumeText(base, go)), `${item.name}: ${line}`);
      // 둘째 달 목표가 아직 본전 아래면, 계속하는 동안 얼마가 빠지는지도 말한다
      // 빠지는 돈은 화면에 적힌 수로 셈한 값 — '하루 35잔이면 114만 원'을 손님이 셈하면 117만 원이었다(2026-12-26 7차 심사)
      const said = money.volumeText(base, go).match(/^하루 ([\d,]+)/), loss = base.monthlyFixedCost - (said ? Number(said[1].replace(/,/g, "")) * money.countPeriod(base)!.days : go) * base.contribution;
      if (loss >= 10_000) assert.ok(line.includes(`약 ${money.man(loss)}이 빠지는 것`), `${item.name}: ${line}`);
      if (best.volumes[0] === 0 && go === 1) assert.match(line, /한 [가-힣]+도 없으면 새로 돈 쓰는 일을 멈추고 [^,]+ 하나를 바꿈/, item.name);
      else if (best.volumes[0] < go) assert.match(line, /적으면 새로 돈 쓰는 일을 멈추고 [^,]+ 하나를 바꿈, 그 사이면 하던 방법에서 한 가지만 고치고 4주/, item.name);
    }
  });
  await rule("하루 시간표가 결론의 목표를 담는다 — 결론은 '목표를 채우면'인데 시간표로는 목표에 못 닿는 글이 되지 않게", () => {
    // 2026-12-26 7차 심사 네일샵: 첫 문단은 한 달 109건을 채우면 240만 원, 시간표는 하루 네 칸(한 달 104건)
    let seen = 0;
    for (const { item, cash, calculation } of newOnes) {
      const way = money.recommendedWay(cash.flow, cash.rebuild), base = money.changedOf(cash.flow, way) ?? cash.flow, goal = money.atGoal(cash.flow, cash.rebuild), period = money.countPeriod(base);
      const line = calculation.split("\n").find(text => text.includes("시간표가 담을 양"));
      if (!way || way.profit == null || !goal || period?.label !== "하루") { assert.equal(line, undefined, item.name); continue; }
      seen++;
      assert.ok(line!.includes(`하루 ${Math.ceil(goal.volume / period.days - 1e-9).toLocaleString("ko-KR")}${base.unit}`), `${item.name}: ${line}`);
    }
    assert.ok(seen >= 1, `본 사업 ${seen}`);
  });
  await rule("한 문서 안의 가정끼리 부딪치지 않게 말한다 — 단골 수와 다시 오는 비율 · 부가세 돌려받는 몫(2026-12-26 8차 심사)", () => {
    let kept = 0, vat = 0;
    for (const item of everyCase) {
      const { shown } = materials(item);
      // '38명이 4주에 한 번 올 때 본전'(모두 다시 온다) 뒤에 '38명 가운데 50%'가 오면 서로 다른 말로 읽힌다 — 모두 오지는 않는다고 먼저 말한다
      if (/본전을 지키려면 새 손님도 계속 와야 합니다/.test(shown)) { kept++; assert.match(shown, /모두 다시 오지는 않습니다\. 본전을 지키려면 새 손님도/, item.name); }
      // 일반과세자 부가세는 돌려받는 몫을 빼 주지 않은 값이라 실제보다 크다 — 표 아래에서 그렇게 말한다
      if (/\| 부가세\(일반과세자로 볼 때\) \|/.test(shown)) { vat++; assert.match(shown, /세금계산서를 받은 재료와 월세의 부가세는 돌려받는데, 그 몫은 넣지 않은 값입니다/, item.name); }
    }
    assert.ok(kept >= 1 && vat >= 3, `본 사업 ${kept} · ${vat}`);
  });
  await rule("쓰는 AI의 지시문: 표 칸의 끝맺음 · 월세 칸 · 빠진 비용 · 빌리는 조건으로 본전에 닿는지", () => {
    assert.match(whole.WHOLE_SYSTEM, /표 칸도 명사나 '~합니다'로 끝냅니다/);
    assert.match(whole.WHOLE_SYSTEM, /'아직 넣지 않은 비용'을 '들어 있는지 보라'고 쓰지 않습니다/);
    assert.match(whole.WHOLE_SYSTEM, /빌리는 요일이나 시간/);
    // 실제 AI 글의 심사(2026-12-26): '평일 저녁' 손님인데 주말 저녁까지 세어 본전에 닿는다고 했고, 기준 금액 없이 '기준 안인지 묻습니다'라고 했다
    assert.match(whole.WHOLE_SYSTEM, /그 요일에 있는 자리만/); assert.match(whole.WHOLE_SYSTEM, /무엇과 견줄지 모르는 확인/); assert.match(whole.WHOLE_SYSTEM, /'표기 지역: ○○'/);
    assert.match(whole.STARTUP_BRIEFS["strategy/distribution"].role, /월세 칸은 '월세를 내고 [^']+ 남으면'처럼/);
    // 지시문 예시의 금액은 글에 그대로 옮겨 적힐 수 있다 — 자리 줄의 예시에는 금액을 두지 않는다
    assert.doesNotMatch(whole.STARTUP_BRIEFS["strategy/distribution"].role, /\d[\d,]*(?:만 )?원/);
    // 비율이 1%도 안 되면 '0%쯤'이라고 쓰지 않는다
    for (const item of everyCase) assert.doesNotMatch(materials(item).shown, /판매가의 0%/, item.name);
  });
  await rule("첫 표에 빠진 비용까지 넣은 본전이 있고, 남는 돈이 대표가 가져가기 전 값이라고 그 자리에서 말한다", () => {
    for (const { item, cash } of newOnes) {
      const way = money.recommendedWay(cash.flow, cash.rebuild), glance = money.glanceBlock(cash.flow, cash.rebuild, way).split("## 가진 돈")[0], base = money.changedOf(cash.flow, way) ?? cash.flow, step = money.costSteps(base)[1];
      assert.match(glance, /대표님이 가져가기 전/, item.name);
      if (step) { assert.ok(glance.includes(`${money.won(step.extra)}은 판매가의 ${Math.max(1, Math.round(step.extra / base.unitPrice * 100))}%쯤으로 잡은 값입니다(가정)`), `${item.name}: 어디서 나온 값인지 말한다(8차 심사 '8,000원이 어디서 나온 값인지 몰라 막혔습니다')`); assert.ok(glance.includes(`${money.won(step.extra)} 더 들면`), item.name); assert.ok(glance.includes(money.volumeText(base, step.volume).replace(/\([^)]*\)$/, "")), item.name); }
    }
  });
  await rule("'지금 | 바꾸면' 두 줄 표는 첫 장에만 있다 — 뒤의 계산은 바꾼 조건 하나로", () => {
    let changed = 0;
    for (const { item, coach, plan, cash } of newOnes) {
      const way = money.recommendedWay(cash.flow, cash.rebuild), next = money.changedOf(cash.flow, way), blocks = service.appendedBlocks(plan, coach, null);
      for (const [key, list] of Object.entries(blocks)) if (key !== money.GLANCE_HOME) assert.doesNotMatch(list.join("\n"), /지금 \| (?:바꾸면|예산을 늘리면)/, `${item.name} ${key}`);
      if (!next) continue;
      changed++;
      const text = money.moneyBlock(cash.flow, "change", way);
      assert.match(text, /바꾼 조건/, item.name); assert.ok(text.includes(`| ${money.won(next.unitPrice)} |`), item.name);
    }
    assert.ok(changed >= 2, `본 사업 ${changed}`);
  });
  await rule("처음 쓸 돈과 월 고정비는 항목마다 한도로 나누고, 더하면 나눌 돈과 같다", async () => {
    const { fitSplits, splitAmounts } = await import("../lib/plan-builder/plan-split");
    const table = (rows: string[]) => `## 처음 쓸 돈을 이렇게 나눕니다\n| 항목 | 한도(제안) | 넘으면 이렇게 |\n|---|---|---|\n${rows.join("\n")}\n\n견적을 받아 확인합니다.`, totals = { first: 5_390_000, monthly: 1_400_000 };
    const sum = (text: string) => [...text.matchAll(/^\| (?!\*\*)[^|]+ \| ([\d,]+)만 원/gm)].reduce((all, match) => all + Number(match[1].replace(/,/g, "")), 0);
    const exact = fitSplits(table(["| 보증금 | 300만 원 | 다른 자리로 |", "| 장비 | 150만 원 | 중고로 |", "| 예비 | 89만 원 | 쓰지 않습니다 |"]), totals);
    assert.equal(sum(exact), 539); assert.match(exact, /\*\*모두\*\* \| \*\*539만 원\*\*/); assert.equal(fitSplits(exact, totals), exact, "두 번 지나도 같다");
    assert.ok(splitAmounts(exact, totals).includes("300만 원"));
    // 제목과 표 사이에 글이 있어도 같은 표다(2026-12-26 네일샵: '아래는 견적을 받기 전 제안입니다' 한 줄 때문에 표를 못 읽어 비용 장이 통째로 저장되지 않았다)
    const led = fitSplits(exact.replace("나눕니다\n", "나눕니다\n아래는 견적을 받기 전 제안입니다.\n\n"), totals);
    assert.ok(splitAmounts(led, totals).includes("89만 원")); assert.match(led, /제안입니다\.\n\n\| 항목/);
    // 다른 제목 아래의 표는 이 표가 아니다
    assert.deepEqual(splitAmounts(exact.replace("나눕니다\n", "나눕니다\n글뿐입니다.\n\n## 다른 표\n"), totals), []);
    // 조금 틀린 합은 코드가 예비에서 맞춘다 · 많이 틀린 표 · 숫자가 없는 표는 싣지 않는다
    const near = fitSplits(table(["| 보증금 | 300만 원 | 다른 자리로 |", "| 장비 | 150만 원 | 중고로 |", "| 예비 | 100만 원 | 쓰지 않습니다 |"]), totals);
    assert.equal(sum(near), 539); assert.match(near, /\| 보증금 \| 300만 원/);
    for (const rows of [["| 보증금 | 500만 원 | 다른 자리로 |", "| 장비 | 350만 원 | 중고로 |"], ["| 보증금 | 부동산에 묻기 | 다른 자리로 |", "| 장비 | 150만 원 | 중고로 |"]]) {
      const out = fitSplits(table(rows), totals); assert.doesNotMatch(out, /\|/); assert.match(out, /견적을 받아 확인합니다/); assert.deepEqual(splitAmounts(out, totals), []);
    }
    // 합이 맞지 않는 표의 금액은 근거로 치지 않는다 — 지어낸 금액이 이 표를 빌려 들어오지 못하게
    assert.deepEqual(splitAmounts(table(["| 보증금 | 300만 원 | 다른 자리로 |"]), totals), []);
    for (const { item, plan, coach, cash } of newOnes) {
      const { input } = service.wholePlanInput(plan, coach, null, keysOf(plan.planType)), base = money.changedOf(cash.flow, money.recommendedWay(cash.flow, cash.rebuild)) ?? cash.flow;
      assert.equal(input.splits?.monthly ?? 0, base.monthlyFixedCost, item.name);
      for (const total of Object.values(input.splits ?? {})) if (total) assert.ok(input.calculation.includes(`나눌 돈`) && input.calculation.includes(money.man(total, Math.floor)), item.name);
    }
    assert.match(whole.STARTUP_BRIEFS["financials/expenses"].role, /처음 쓸 돈을 이렇게 나눕니다[\s\S]*월 고정비를 이렇게 맞춥니다/);
  });
  await rule("작은 자리로 시작하라고 할 때는 그 값이 어디서 왔는지와, 찾은 자리에는 없다는 것을 함께 말한다", () => {
    const { cash } = materials(CASES.find(item => item.name.startsWith("망원동 카페"))!), site = { deposit: 20_000_000, rent: 1_500_000, area: "망원동" }, way = money.recommendedWay(cash.flow, cash.rebuild, site);
    assert.ok(way?.place != null);
    const text = money.wayText(cash.flow, cash.rebuild, site), facts = money.moneyFacts(cash.flow, cash.rebuild, money.planVerdict(cash.flow, site), site);
    assert.match(text, /절반/); assert.match(text, /찾은 자리 가운데는 아직 없/);
    assert.doesNotMatch(facts, /앞을 지나는 사람 100명/, "골목 안 작은 자리를 권하면서 큰길의 유동 인구를 요구하지 않는다");
  });
  await rule("한 번에 쓰는 길은 시험한 모델로 쓴다 — 예전 길에 걸어 둔 모델 설정을 물려받지 않는다", () => {
    // 2026-12-26: 운영에는 예전 길(장마다 쓰기) 비용을 줄이려고 넣은 PLAN_ANTHROPIC_MODEL 이 남아 있었다 — 그대로면 Opus 5.6 으로 시험한 글을 Sonnet 5.5 가 쓴다
    assert.equal(service.wholePlanModel({ PLAN_ANTHROPIC_MODEL: "claude-sonnet-5-5" }), service.WHOLE_DEFAULT_MODEL);
    assert.equal(service.wholePlanModel({}), service.WHOLE_DEFAULT_MODEL);
    // 새 모델을 견줄 때만 따로 바꾼다. 요금을 모르는 이름은 무시한다
    assert.equal(service.wholePlanModel({ PLAN_WHOLE_MODEL: "claude-sonnet-5-6" }), "claude-sonnet-5-6");
    assert.equal(service.wholePlanModel({ PLAN_WHOLE_MODEL: "claude-opsu-5-6" }), service.WHOLE_DEFAULT_MODEL);
  });
  await rule("장끼리 맞는지 보게 하고, 글쓴이가 한 조건으로 끝까지 쓰게 한다", () => {
    assert.match(whole.WHOLE_SYSTEM, /'이 문서의 조건'/);
    for (const text of [whole.WHOLE_SYSTEM, service.WHOLE_REVIEW_SYSTEM]) assert.match(text, /신호/);
  });
  await rule("자료의 범위(500~1,500만 원)는 앞 금액도 자료에 있는 값이다 — 없는 금액은 여전히 막는다", async () => {
    const { checkDocumentQuality } = await import("../lib/plan-builder/document-quality");
    const ok = (text: string, source: string) => !checkDocumentQuality(`${text} 이 값은 견적을 받아 확인한 다음 정합니다. 근거는 찾은 값입니다.`, source).issues.some(item => item.code === "unsupported_number");
    const source = "- [시설] 1인 샵 시공: 500~1,500만 원\n- [수수료] 카드: 1.5 ~ 3%\n- [시설] 의자: 5만 원 ~ 20만 원";
    for (const text of ["새 공사는 가장 싼 500만 원도 한도를 넘습니다.", "비싸면 1,500만 원입니다.", "수수료는 1.5%부터입니다.", "의자는 5만 원부터 20만 원까지입니다."]) assert.ok(ok(text, source), text);
    for (const text of ["새 공사는 500원입니다.", "새 공사는 700만 원입니다.", "새 공사는 1,000만 원입니다.", "수수료는 2%입니다.", "공사는 500억 원입니다."]) assert.ok(!ok(text, source), text);
  });
  await rule("오피스텔 호실에 신고가 필요한 가게를 연다고 하면 대장부터 보라고 먼저 말하고, 그 호실이 안 된다고 단정하지 않는다", () => {
    const first = (item: Case) => { const { coach, plan } = build(item); return { line: service.wholePlanInput(plan, coach, null, keysOf(plan.planType)).input.calculation.split("\n")[0], coach, plan }; };
    const told = (business: string, item: Case = NAIL) => /오피스텔\(업무시설\)로 적힌 호실에서는/.test(first({ ...item, business }).line);
    for (const business of [NAIL.business, "합정 오피스텔 네일샵", "합정역 오피스텔에 1인 네일샵을 열려고 합니다", "합정역 오피스텔에서 1인 네일샵"]) assert.ok(told(business), business);
    assert.ok(told("망원동 오피스텔에서 여는 10평 카페", cafe), "음식점도 근린생활시설이라야 신고된다");
    // 2026-12-26 독립 대조: 오피스텔 건물의 상가는 근린생활시설인 경우가 흔하고, '오피스텔에서 일하는 직장인'은 손님이다. 신고 업종이 아닌 곳에도 붙었다
    for (const business of ["합정역 오피스텔 상가 1층에서 1인 네일샵", "합정역 오피스텔 1층 근린생활시설 상가 네일샵", "오피스텔에서 일하는 직장인 대상 합정역 상가 네일샵", "오피스텔에 사는 직장인을 위한 네일샵", "합정역 근처 상가 2층에서 1인 예약제 네일샵"]) assert.ok(!told(business), business);
    for (const business of ["망원동 오피스텔 1층 상가 10평 카페", "망원동 오피스텔 상가에 내는 10평 동네 카페"]) assert.ok(!told(business, cafe), business);
    for (const [industry, business] of [["local_service", "합정역 오피스텔에서 1인 필라테스 스튜디오"], ["local_service", "합정역 오피스텔에서 1인 요가원"], ["education", "대치동 오피스텔에서 초등 수학 공부방"]]) assert.ok(!told(business, { ...NAIL, industry, fields: NAIL.fields.map(([key, value]) => [key, key === "offer" ? business.split("에서 ")[1] : value] as [string, string]) }), business);
    const { line, coach, plan } = first(NAIL);
    assert.match(line, /대장/); assert.doesNotMatch(line, /말씀하신 (?:오피스텔|호실)|자리를 바꾸는 것이 먼저/, "대장을 보지 않고 그 호실이 안 된다고 하지 않는다");
    assert.doesNotMatch(factsRequest(service.factRequestFor(coach, plan.answers)).split("</사업>")[1], /오피스텔/);
    // 자리를 빌리지 않는 온라인 판매는 오피스텔에서 해도 이 말을 하지 않는다
    const online = build({ ...CASES.find(item => item.name.startsWith("캔들"))!, business: "오피스텔에서 만드는 수제 소이 캔들 스마트스토어" });
    assert.doesNotMatch(service.wholePlanInput(online.plan, online.coach, null, []).input.calculation, /업무시설/);
  });
  await rule("처음 드는 비용 · 고정비 0원 · 할 수 있는 양을 넘는 목표에서도 말과 표가 맞는다", () => {
    const with_ = (patch: Record<string, string>) => { const { coach, plan } = build({ ...cafe, fields: [...cafe.fields.map(([key, value]) => [key, patch[key] ?? value] as [string, string]), ...Object.entries(patch).filter(([key]) => !cafe.fields.some(([name]) => name === key))] }), cash = intakeCashflow(plan, coach)!; return { cash, text: `${money.moneyBlock(cash.flow)}\n${money.glanceBlock(cash.flow, cash.rebuild)}\n${money.moneyFacts(cash.flow, cash.rebuild, money.planVerdict(cash.flow))}` }; };
    const spent = with_({ setupCost: "30,000,000원" });
    if (spent.cash.flow.setupCost && spent.cash.flow.budget! - spent.cash.flow.setupCost - spent.cash.flow.prepCost < spent.cash.flow.stopReserve!) assert.match(spent.text, /처음부터 비상금 [\d,]+만 원보다 적습니다/);
    const far = with_({ goal: "6개월 안에 하루 500잔" });
    assert.doesNotMatch(far.text, /대표님 목표인 하루 120잔|목표인 하루 120잔/); assert.match(far.text, /하루 500잔/);
    const { cash } = with_({}), free = { ...cash.flow, monthlyFixedCost: 0, breakEven: 0, stopReserve: null } as never;
    assert.doesNotMatch(`${money.moneyBlock(free)}\n${money.moneyFacts(free, () => null, money.planVerdict(free))}`, /준비 예산을 정하면|한 잔도 없음에 가까우면/);
  });
  await rule("같은 한 달 판매를 하루로 나눈 수가 표마다 다르지 않다", () => {
    // 2026-12-25 네일: 표는 '5건 (한 달 109건)', 바로 아래 글은 '한 달 109건(하루 4건)'
    for (const item of [...CASES, NAIL]) {
      const { coach, plan } = build(item), text = [...Object.values(service.appendedBlocks(plan, coach, null)).flat(), service.wholePlanInput(plan, coach, null, keysOf(plan.planType)).input.calculation].join("\n"), seen = new Map<string, string>();
      const pairs = [...[...text.matchAll(/한 달 ([\d,]+)[^\d\s()]*\((?:하루|일주일) (평균 )?([\d,.]+)/g)].map(m => [`${m[1]}${m[2] ?? ""}`, m[3]]), ...[...text.matchAll(/\| ([\d,.]+)[^\d\s()|]* \(한 달 ([\d,]+)/g)].map(m => [m[2], m[1]])];
      for (const [month, day] of pairs) { assert.equal(seen.get(month) ?? day, day, `${item.name}: 한 달 ${month}`); seen.set(month, day); }
    }
  });
  await rule("붙는 표는 앞 소제목에 딸린 것처럼 보이지 않는다 — 제목이 본문 소제목과 같은 크기다", () => {
    for (const item of CASES) { const { coach, plan } = build(item); for (const text of Object.values(service.appendedBlocks(plan, coach, null)).flat()) assert.doesNotMatch(text, /^### /m, item.name); }
  });
  await rule("가게 없이 음식을 만들어 파는 일도 만들 곳의 값을 찾고, 처음 쓸 돈에서 낸다고 말한다", () => {
    // 2026-12-25 실제 AI: 반찬 배송 계획서에 주방 자리의 값이 하나도 없었다 — 음식은 집에서 만들어 팔 수 없다
    const make = (business: string, industry: string) => build({ name: business, industry, business, fields: [["offer", "반찬 4종 주 2회 정기배송"], ["customer", "마포구 맞벌이 부부"], ["price", "59,000원"], ["unitCost", "26,000원"], ["cost", "2,500,000원"], ["budget", "20,000,000원"], ["hoursPerWeek", "45시간"]] });
    const { coach, plan } = make("맞벌이 가정에 주 2회 반찬을 정기배송하는 반찬 가게", "food_beverage"), request = service.factRequestFor(coach, plan.answers);
    if (!request.premises) assert.match(factsRequest(request), /\d\. 자리: [^\n]*공유주방/);
    assert.match(service.wholePlanInput(plan, coach, null, keysOf(plan.planType)).input.calculation, /만들 곳: /);
    const shop = build(cafe); assert.doesNotMatch(service.wholePlanInput(shop.plan, shop.coach, null, keysOf(shop.plan.planType)).input.calculation, /만들 곳: /);
    const other = build(CASES.find(item => /캔들/.test(item.name))!); assert.doesNotMatch(factsRequest(service.factRequestFor(other.coach, other.plan.answers)), /공유주방/);
  });
  await rule("맞는 자리를 못 찾았으면 자리 값을 아직 모른다고 말한다", () => {
    const { coach, plan } = build(cafe), { flow } = intakeCashflow(plan, coach)!;
    assert.match(money.planVerdict(flow, null).lines.join(" "), /자리가 있는지는 아직 모릅니다/);
    assert.doesNotMatch(money.planVerdict(flow, { deposit: 1_000_000, rent: null, area: "망원동" }).lines.join(" "), /아직 모릅니다/);
  });
  await rule("팔수록 손해면 값이 모자란다고 하지 않고 그렇게 말한다", () => {
    const { coach, plan } = build({ ...cafe, fields: cafe.fields.map(([key, value]) => [key, key === "unitCost" ? "4,400원" : value] as [string, string]) });
    const { input, blocks } = service.wholePlanInput(plan, coach, null, keysOf(plan.planType)), all = Object.values(blocks).flat().join("\n");
    assert.match(input.calculation, /팔 때마다/);
    assert.doesNotMatch(input.calculation, /값이 모자라/);
    assert.match(all, /-309원/);
    assert.doesNotMatch(all, /공헌이익/);
  });
  await rule("한 번에 쓴 장이 있으면 예전 길이 채우는 장도 같은 계산을 붙인다 — 한 문서에 한도가 둘이 되지 않게", async () => {
    const { intakeSectionBlocks } = await import("../lib/plan-builder/section-service");
    for (const item of CASES) {
      const { coach, plan } = build(item), cash = intakeCashflow(plan, coach)!, blocks = service.appendedBlocks(plan, coach, null);
      const home = money.GLANCE_HOME, owner = financialTableOwner(plan.planType)!, way = money.recommendedWay(cash.flow, cash.rebuild), saved = (key: string) => ({ ...plan, sections: { [key]: { markdown: blocks[key].join("\n\n") } } }) as never;
      assert.equal(intakeSectionBlocks(saved(owner), coach, home).decisionsMarkdown, money.glanceBlock(cash.flow, cash.rebuild, way), item.name);
      assert.equal(intakeSectionBlocks(saved(home), coach, owner).financialsMarkdown, money.moneyBlock(cash.flow, money.planVerdict(cash.flow).kind, way), item.name);
      assert.deepEqual(intakeSectionBlocks(saved(owner), coach, whole.decisionHome(plan.planType)), {}, "맨 끝 장에는 붙이지 않는다");
      assert.deepEqual(intakeSectionBlocks(plan, coach, home), {}, "예전 길로만 쓴 문서의 첫 장은 예전 그대로");
      assert.ok(intakeSectionBlocks(plan, coach, whole.decisionHome(plan.planType)).decisionsMarkdown, "예전 길로만 쓴 문서는 예전 계산 그대로");
    }
  });
  await rule("예전 길이 채우는 돈 장도 찾은 보증금을 본 결론과 같은 그래프를 그린다", async () => {
    const { intakeSectionBlocks } = await import("../lib/plan-builder/section-service");
    const { coach, plan } = build(cafe), { flow } = intakeCashflow(plan, coach)!, owner = financialTableOwner(plan.planType)!, home = money.GLANCE_HOME, { rebuild } = intakeCashflow(plan, coach)!;
    const deposit = 20_000_000, facts: LocalFacts = { checkedOn: "2026-12-25", area: "망원동", facts: [{ kind: "site", name: "망원동 1층", value: `보증금 ${deposit / 10_000}만 원, 월세 150만 원`, note: "", url: "https://a.example.com/", source: "a.example.com" }] };
    const verdict = money.planVerdict(flow, { deposit, rent: 1_500_000, area: "망원동" }).kind;
    assert.notEqual(verdict, money.planVerdict(flow).kind, "이 보증금은 결론을 바꾸는 값이어야 시험이 된다");
    const saved = { ...plan, sections: { [home]: { markdown: service.appendedBlocks(plan, coach, null)[home].join("\n\n") } } } as never;
    assert.equal(intakeSectionBlocks(saved, coach, owner, JSON.stringify(facts)).financialsMarkdown, money.moneyBlock(flow, verdict, money.recommendedWay(flow, rebuild, { deposit, rent: 1_500_000, area: "망원동" })));
    const workflow = readFileSync("lib/plan-builder/section-workflow.ts", "utf8");
    assert.match(workflow, /const job: PlanSectionJob = [^\n]*facts/, "찾은 값이 장마다 쓰는 길에도 간다");
  });
  await rule("영업 중인데 판매 기록이 없으면 결론을 정한 척하지 않는다", () => {
    const { coach, plan } = build(cafe), { flow } = intakeCashflow(plan, coach)!;
    const verdict = money.planVerdict({ ...flow, operating: { ...(flow.operating ?? {}), actualVolume: undefined } } as never);
    assert.doesNotMatch(verdict.lines.join(" "), /해 볼 만합니다/);
    assert.match(verdict.lines.join(" "), /지난달 판매/);
  });
  await rule("본문에 태그 · 위험한 주소 · 장 표시가 남지 않는다", async () => {
    const { renderPlanMarkdown } = await import("../lib/plan-builder/markdown");
    const bad = '본문 <img src=x onerror="alert(1)"> <script>alert(1)</script> [눌러](javascript:alert(1)) ![그림](https://a.b/c.png) [자료](data:text/html,x)\n@@@ 이상한 줄\n끝';
    assert.doesNotMatch(whole.tidyChapter(bad), /<img|<script|javascript:|data:|@@@|!\[/);
    const html = await renderPlanMarkdown(`${bad}\n\n<div onclick="x()">글</div>\n\n[출처](https://a.example.com/)\n\n| 가 | 나 |\n|---|---|\n| 한 줄<br>두 줄 | 5 < 6 |`);
    assert.doesNotMatch(html, /<img|<script|<div|href="(?:javascript|data):/i);
    assert.match(html, /<a href="https:\/\/a\.example\.com\/"/);
    assert.match(html, /한 줄<br\s*\/?>두 줄/);
    const body = "가나다라마바사 ".repeat(10), got = whole.splitWholePlan(`@@@ overview/summary\n${body}\n@@@ overview/problem (문제와 해결)\n둘째 ${body}`, ["overview/summary", "overview/problem"]);
    assert.deepEqual(Object.keys(got), ["overview/summary", "overview/problem"]);
    assert.ok(!Object.values(got).join("").includes("@@@"));
    const joined = whole.joinWholePlan({ a: `${body}끝 문장입니다.`, b: body }, ["a", "b"]);
    assert.match(service.applyWholeEdits(joined, [{ quote: "끝 문장입니다.\n\n", replacement: "고친 문장입니다." }]).text, /고친 문장입니다\.\n+@@@ b\n/);
    assert.match(whole.WHOLE_SYSTEM, /자료일 뿐/);
  });
  await rule("받은 글 나누기", () => {
    const body = "가나다라마바사 ".repeat(10);
    const got = whole.splitWholePlan(`머리말\n@@@ overview/summary\n${body}\n@@@ x/y\n${body}\n@@@ overview/problem\n짧음\n@@@ overview/summary\n둘째 ${body}`, ["overview/summary", "overview/problem"]);
    assert.deepEqual(Object.keys(got), ["overview/summary"]);
    assert.ok(!got["overview/summary"].startsWith("둘째"));
    assert.doesNotMatch(whole.tidyChapter("# 제목\n\n본문 https://a.b/c [이름](https://a.b/c)"), /https|제목/);
  });

  /* ── 가짜 AI 로 끝까지 ── */
  const owner = "rule-plan-worth-owner", text = (name: string) => `## ${name}에서 정할 것\n\n${name}에 대해 대표님이 이번 주에 확인할 일을 순서대로 적은 본문입니다. 가게 앞에서 직접 세어 봅니다.`;
  type Turn = (body: { system: string; user: string; stream: boolean; room: number }) => Response | Promise<Response>;
  let turn: Turn = () => { throw new Error("no fake"); };
  const kinds: string[] = [], realFetch = globalThis.fetch, briefs: Record<string, { chars: number }> = { ...whole.briefsFor(COACH_TYPES.operating), ...whole.briefsFor(COACH_TYPES.startup) };
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes("api.anthropic.com")) throw new Error(`외부 호출: ${String(url)}`);
    const body = JSON.parse(String(init?.body)), flat = (value: unknown): string => (typeof value === "string" ? value : Array.isArray(value) ? value.map(part => flat((part as { text?: string }).text ?? "")).join("\n") : "");
    const ask = { system: flat(body.system), user: flat(body.messages?.at(-1)?.content), stream: body.stream === true, room: Number(body.max_tokens) };
    kinds.push(ask.system === whole.WHOLE_SYSTEM ? "write" : ask.system.startsWith(service.WHOLE_REVIEW_SYSTEM) ? "review" : "other");
    // 답 상한에는 글 몫과 생각 몫이 따로 있어야 한다 — 전체 쓰기는 생각에 9,659토큰까지 썼고, 그때 마지막 장이 잘렸다(2026-12-26 실제 AI). 잰 값의 1.5배를 남긴다
    if (ask.system === whole.WHOLE_SYSTEM) {
      const asked = [...ask.user.matchAll(/^- ([a-z]+\/[a-z]+) \(/gm)].reduce((sum, [, key]) => sum + (briefs[key]?.chars ?? 0), 0);
      assert.ok(asked > 0, "쓸 장을 읽는다"); assert.ok(ask.room - asked * 1.8 >= 9_659 * 1.5, `생각 몫 ${ask.room - asked * 1.8}`);
    }
    return turn(ask);
  };
  const sse = (answer: string, options: { cut?: boolean; pause?: () => Promise<void> } = {}) => {
    const send = (event: unknown) => new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`), usage = { input_tokens: 1, output_tokens: 1 };
    return new Response(new ReadableStream({ async start(controller) {
      controller.enqueue(send({ type: "message_start", message: { usage } }));
      controller.enqueue(send({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }));
      for (const line of answer.split(/(?<=\n)/)) controller.enqueue(send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: line } }));
      await options.pause?.();
      controller.enqueue(send({ type: "content_block_stop", index: 0 }));
      controller.enqueue(send({ type: "message_delta", delta: { stop_reason: options.cut ? "max_tokens" : "end_turn" }, usage }));
      controller.enqueue(send({ type: "message_stop" }));
      controller.close();
    } }), { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  const edits = (list: unknown[]) => new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ edits: list }) }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
  const seed = async (change: (plan: Plan, coach: CoachState) => void = () => {}) => {
    const { coach, plan } = build(cafe);
    for (const key of keysOf(plan.planType)) plan.answers[key] = { note: ["답"] } as never;
    change(plan, coach);
    const hash = `${owner}-${serial}`;
    await store.savePlanState(hash, store.normalizeState({ business: { name: "", description: "", role: "", industry: "", region: "", stage: "" }, activePlanId: plan.id, plans: [plan] } as never));
    const keys = keysOf(plan.planType), sections = keys.map(key => { const [chapterId, sectionId] = key.split("/"); return { chapterId, sectionId }; });
    return { keys, run: (raw?: string) => service.generateAndSaveWholePlan({ ownerHash: hash, planId: plan.id, sections, ...(raw ? { facts: raw } : {}) } as never), load: async () => (await store.loadPlanState(hash)).plans[0], hash, planId: plan.id };
  };
  const draft = (keys: string[], change: Record<string, string> = {}) => keys.map(key => `@@@ ${key}\n${change[key] ?? text(key)}`).join("\n");
  try {
    await rule("한 번에 써서 장마다 저장하고, 찾은 값 · 돈 표를 한 번씩만 붙인다", async () => {
      const job = await seed();
      let early: string[] = [];
      turn = ask => ask.system === whole.WHOLE_SYSTEM
        ? sse(draft(job.keys), { pause: async () => { for (let i = 0; i < 200 && early.length < 9; i++) { await new Promise(resolve => setTimeout(resolve, 5)); early = Object.keys((await job.load()).sections); } } })
        : edits([{ quote: "overview/problem에 대해", replacement: "손님 문제에 대해" }]);
      kinds.length = 0;
      const done = await job.run(JSON.stringify(facts)), plan = await job.load();
      assert.deepEqual([...done.written!].sort(), [...job.keys].sort());
      assert.deepEqual(kinds, ["write", "review"]);
      assert.equal(early.length, job.keys.length - 1, "글이 다 오기 전에 앞 장들이 저장돼 있다(진행이 올라간다)");
      assert.match(plan.sections["overview/problem"].markdown, /손님 문제에 대해/, "검토에서 고친 글이 저장된다");
      const all = job.keys.map(key => plan.sections[key].markdown).join("\n");
      for (const fact of facts.facts) assert.equal(all.split(fact.url).length, 2, `${fact.name} 출처는 한 번`);
      assert.ok(plan.sections[financialTableOwner(plan.planType)!].markdown.length > text("financials/expenses").length + 300, "돈 표가 붙는다");
      const revision = coachDocumentRevision(readCoach(plan.answers)!);
      assert.ok(job.keys.every(key => plan.sections[key].coachRevision === revision && plan.sections[key].html));
      kinds.length = 0;
      assert.deepEqual(await job.run(), { ok: false }, "다시 불러도 이미 쓴 장은 쓰지 않는다");
      assert.deepEqual(kinds, []);
    });
    await rule("고친 장 · 잠근 장은 그대로, 쓰는 동안 고친 장도 그대로", async () => {
      const mine = (markdown: string, more: object) => ({ markdown, html: `<p>${markdown}</p>`, generatedAt: AT, coachRevision: 0, ...more });
      const job = await seed(plan => { plan.sections = { "overview/problem": mine("내가 고친 글", { edited: true }), "market/products": mine("잠근 글", { locked: true }) } as never; });
      turn = async ask => {
        if (ask.system === whole.WHOLE_SYSTEM) { assert.ok(!ask.user.includes("- overview/problem ("), "쓸 장 목록에 없다"); return sse(draft(job.keys)); }
        const now = await store.loadPlanState(job.hash), section = now.plans[0].sections["market/personas"];
        now.plans[0].sections["market/personas"] = { ...section, markdown: "쓰는 동안 고친 글", html: "<p>쓰는 동안 고친 글</p>", edited: true };
        await store.savePlanState(job.hash, now);
        return edits([{ quote: "market/personas에 대해", replacement: "손님에 대해" }]);
      };
      await job.run();
      const plan = await job.load();
      assert.equal(plan.sections["overview/problem"].markdown, "내가 고친 글");
      assert.equal(plan.sections["market/products"].markdown, "잠근 글");
      assert.equal(plan.sections["market/personas"].markdown, "쓰는 동안 고친 글");
      assert.ok(plan.sections["summary/executive"].markdown);
    });
    await rule("결제 전에 써 본 첫 장은 첫 결제 작성에서 새 결론에 맞춰 한 번만 다시 쓴다", async () => {
      const preview = (free: boolean) => seed((plan, coach) => {
        const revision = coachDocumentRevision(coach);
        plan.sections = { "overview/summary": { markdown: "결제 전에 받아 본 첫 장입니다. 이 숫자라면 해 볼 만합니다.", html: "<p>첫 장</p>", generatedAt: AT, coachRevision: revision } } as never;
        plan.answers.__coach_generation = { revision, ...(free ? { free: true } : {}) } as never;
      });
      const job = await preview(true);
      // 첫 장은 코드 검사에 걸려 맨 끝에야 저장되는 때도 바뀐다(다른 장이 먼저 저장된 뒤)
      const line = "근처 가게는 보통 7,770원에 팝니다.";
      turn = ask => {
        if (ask.system !== whole.WHOLE_SYSTEM) return edits([{ quote: line, replacement: "근처 가게 세 곳의 가격을 직접 적어 봅니다." }]);
        assert.match(ask.user, /<before_payment>[\s\S]*결제 전에 받아 본 첫 장입니다/);
        return sse(draft(job.keys, { "overview/summary": `${text("새 첫 장")}\n\n${line}` }));
      };
      assert.deepEqual((await job.run()).written!.sort(), [...job.keys].sort());
      const saved = (await job.load()).sections["overview/summary"] as { markdown: string; previous?: { markdown: string } };
      assert.match(saved.markdown, /새 첫 장/);
      assert.match(saved.previous!.markdown, /결제 전에 받아 본/, "받아 본 글은 이전 글로 남는다");
      kinds.length = 0;
      assert.deepEqual(await job.run(), { ok: false });
      assert.deepEqual(kinds, [], "다시 불러도 또 쓰지 않는다");
      const paid = await preview(false);
      turn = ask => (ask.system === whole.WHOLE_SYSTEM ? sse(draft(paid.keys)) : edits([]));
      assert.ok(!(await paid.run()).written!.includes("overview/summary"), "첫 결제 작성이 아니면 쓴 장을 다시 쓰지 않는다");
    });
    await rule("근거 없는 금액이 남은 장은 저장하지 않는다", async () => {
      const job = await seed(), bad = `${text("가격")}\n\n근처 가게는 보통 7,770원에 팝니다.`;
      turn = ask => (ask.system === whole.WHOLE_SYSTEM ? sse(draft(job.keys, { "strategy/price": bad })) : edits([]));
      const done = await job.run(), plan = await job.load();
      assert.ok(!done.written!.includes("strategy/price"));
      assert.equal(plan.sections["strategy/price"], undefined);
      assert.equal(done.written!.length, job.keys.length - 1);
      turn = ask => { assert.ok(ask.user.includes("7,770원")); return edits([]); };
    });
    await rule("코드가 찾은 문제는 검토에 넘기고, 고치면 저장한다", async () => {
      const job = await seed(), line = "근처 가게는 보통 7,770원에 팝니다.";
      turn = ask => {
        if (ask.system === whole.WHOLE_SYSTEM) return sse(draft(job.keys, { "strategy/price": `${text("가격")}\n\n${line}` }));
        assert.match(ask.user, /<must_fix>[\s\S]*strategy\/price/);
        return edits([{ quote: line, replacement: "근처 가게 세 곳의 가격을 직접 적어 봅니다." }]);
      };
      assert.equal((await job.run()).written!.length, job.keys.length);
    });
    await rule("글이 중간에 끊기면 끊긴 장만 버리고 앞 장은 살린다", async () => {
      const job = await seed();
      turn = ask => (ask.system === whole.WHOLE_SYSTEM ? sse(draft(job.keys.slice(0, 5)), { cut: true }) : edits([]));
      assert.deepEqual((await job.run()).written!.sort(), job.keys.slice(0, 4).sort());
    });
    await rule("쓰는 동안 답이 바뀌면 저장하지 않는다", async () => {
      const job = await seed();
      turn = async ask => {
        if (ask.system !== whole.WHOLE_SYSTEM) return edits([]);
        const now = await store.loadPlanState(job.hash), coach = readCoach(now.plans[0].answers)!;
        coach.fields = coach.fields.map(field => (field.key === "price" ? { ...field, value: "9,000원" } : field));
        coach.revision = (coach.revision ?? 0) + 1;
        (coach as { documentRevision?: number }).documentRevision = coachDocumentRevision(coach) + 1;
        now.plans[0].answers[COACH_KEY] = { state: coach } as never;
        await store.savePlanState(job.hash, now);
        return sse(draft(job.keys));
      };
      await assert.rejects(job.run(), /BUSINESS_CONTEXT_CHANGED/);
      assert.deepEqual(Object.keys((await job.load()).sections), []);
    });
    await rule("AI 가 실패하면 넘기고(예전 길이 쓴다), 끄기 스위치가 듣는다", async () => {
      const job = await seed();
      turn = () => new Response(JSON.stringify({ error: { message: "credit exhausted" } }), { status: 402 });
      assert.deepEqual(await job.run(), { ok: false });
      assert.deepEqual(await service.findPlanFacts({ ownerHash: job.hash, planId: job.planId }), { ok: false }, "조사 실패도 넘긴다");
      process.env.PLAN_WHOLE_WRITER = "0"; kinds.length = 0;
      assert.deepEqual(await job.run(), { ok: false });
      assert.deepEqual(kinds, []);
      delete process.env.PLAN_WHOLE_WRITER;
    });
    await rule("철학자의 말은 시작하는 문단과 마지막 문단 두 곳에만 — 후보에 있는 말만, 장마다 하나", async () => {
      const homes = whole.QUOTE_HOMES.map(home => home.key), job = await seed(), plan = await job.load(), coach = readCoach(plan.answers)!, offered = service.wholePlanInput(plan as never, coach, null, job.keys).input.quotes!;
      assert.deepEqual(homes, ["overview/summary", "summary/executive"]);
      for (const key of homes) assert.ok(offered[key]?.length, `${key}에 고를 말이 있다`);
      assert.equal(new Set(homes.flatMap(key => offered[key])).size, homes.flatMap(key => offered[key]).length, "두 자리에 같은 말이 가지 않는다");
      const line = (text: string) => text.replace(/ \([^()]*\)$/, ""), said = (text: string) => line(text).match(/"(.+)"/)![1];
      const mine = Object.fromEntries(homes.map(key => [key, line(offered[key][0])])), stranger = '노자는 "세상은 용기 있는 자의 것이다."라고 했습니다.';
      turn = ask => (ask.system === whole.WHOLE_SYSTEM ? sse(draft(job.keys, { ...Object.fromEntries(homes.map(key => [key, `${text(key)}\n\n${mine[key]}`])), "strategy/price": `${text("가격")}\n\n${mine[homes[0]]}`, "strategy/product": `${text("상품")}\n\n${stranger}` })) : edits([]));
      await job.run();
      const { sections } = await job.load();
      for (const key of homes) assert.ok(sections[key].markdown.includes(said(offered[key][0])), `${key}: 고른 말이 남는다`);
      for (const key of ["strategy/price", "strategy/product"]) assert.doesNotMatch(sections[key]?.markdown ?? "", new RegExp(`${said(offered[homes[0]][0]).slice(0, 12)}|용기 있는 자의 것`), `${key}: 다른 장에는 없다`);
    });
    await rule("전화번호는 조사 부탁에 들어가지 않는다", () => {
      const { coach, plan } = build({ ...cafe, business: `${cafe.business} 문의 ${PHONE}`, fields: cafe.fields.map(([key, value]) => [key, key === "customer" ? `${value} ${PHONE}` : value] as [string, string]) });
      assert.ok(JSON.stringify(service.factRequestFor(coach, plan.answers)).includes(PHONE), "번호가 읽히는 칸에 있어야 시험이 된다");
      assertNoSecrets(factsRequest(service.factRequestFor(coach, plan.answers)), [PHONE], "조사 부탁");
    });
    /* 작업 차례(section-workflow.ts) — Cloudflare 안에서만 있는 모듈은 빈 껍데기로 */
    registerHooks({
      resolve: (specifier, context, next) => (specifier === "cloudflare:workers" ? { url: "stub:workers", format: "commonjs", shortCircuit: true } : next(specifier, context)),
      load: (url, context, next) => (url === "stub:workers" ? { format: "commonjs", source: "exports.WorkflowEntrypoint = class { constructor(ctx, env) { this.env = env; } };", shortCircuit: true } : next(url, context)),
    });
    const { PlanSectionsWorkflow } = await import("../lib/plan-builder/section-workflow");
    const { serviceRequestSchema } = await import("../lib/plan-builder/section-service");
    const runWorkflow = async (keys: string[], answer: (operation: string, job: { sections?: Array<{ chapterId: string; sectionId: string }>; facts?: string }) => object | null, reviewedBusiness = true) => {
      const calls: string[] = [];
      const service = { fetch: async (_url: string, init: RequestInit) => {
        const { operation, job } = JSON.parse(String(init.body));
        // 가짜 서비스도 진짜 요청 검사를 지난다 — 'facts' 칸이 빠져 못 쓴 장이 모두 400으로 실패했는데 시험은 초록이었다(2026-12-26 독립 대조)
        assert.ok(serviceRequestSchema.safeParse({ operation, job }).success, `${operation} 부탁이 요청 검사를 지나지 못함: ${Object.keys(job)}`);
        calls.push(operation === "generateSection" ? `${job.chapterId}/${job.sectionId}` : operation);
        const result = answer(operation, job);
        return result ? new Response(JSON.stringify({ result })) : new Response(JSON.stringify({ error: "x" }), { status: 500 });
      } };
      const flow = new (PlanSectionsWorkflow as unknown as new (ctx: unknown, env: unknown) => { run: (event: unknown, step: unknown) => Promise<{ done: string[]; failed: string[] }> })({}, { WORKER_SELF_REFERENCE: service, SUPABASE_SERVICE_ROLE_KEY: "synthetic" });
      const sections = keys.map(key => { const [chapterId, sectionId] = key.split("/"); return { chapterId, sectionId }; });
      const out = await flow.run({ payload: { ownerHash: "o", planId: "p", sections, reviewedBusiness } }, { do: async (_name: string, _options: unknown, body: () => Promise<unknown>) => body() });
      return { calls, out };
    };
    const every = keysOf(COACH_TYPES.startup);
    await rule("작업 차례: 조사 → 전체 쓰기 → 못 쓴 장만 예전 길", async () => {
      const { calls, out } = await runWorkflow(every, (operation, job) => operation === "planFacts" ? { ok: true, facts: "F" } : operation === "wholePlan" ? (assert.equal(job.facts, "F"), { ok: true, written: every.filter(key => key !== "strategy/price") }) : { ok: true });
      assert.deepEqual(calls, ["planFacts", "wholePlan", "strategy/price"]);
      assert.deepEqual([...out.done].sort(), [...every].sort());
    });
    await rule("작업 차례: 조사가 실패해도 쓰고, 전체 쓰기가 실패하면 예전 길이 모두 쓴다", async () => {
      const first = await runWorkflow(every, operation => (operation === "planFacts" ? null : { ok: true, written: every }));
      assert.deepEqual(first.calls, ["planFacts", "wholePlan"]);
      for (const broken of [null, { ok: false }]) {
        const { calls, out } = await runWorkflow(every, operation => (operation === "wholePlan" ? broken : operation === "planOutline" ? { ok: true, outline: "설계도" } : { ok: true }));
        assert.deepEqual(calls.slice(0, 3), ["planFacts", "wholePlan", "planOutline"]);
        assert.deepEqual([...out.done].sort(), [...every].sort());
        assert.deepEqual(out.failed, []);
      }
    });
    await rule("작업 차례: 찾은 값이 있어도 못 쓴 장을 예전 길이 모두 채운다", async () => {
      const found = JSON.stringify(facts), { calls, out } = await runWorkflow(every, (operation, job) => operation === "planFacts" ? { ok: true, facts: found } : operation === "wholePlan" ? { ok: true, written: every.slice(0, 2) } : operation === "planOutline" ? { ok: true, outline: "설계도" } : (assert.equal(job.facts, found), { ok: true }));
      assert.deepEqual(out.failed, []); assert.deepEqual([...out.done].sort(), [...every].sort()); assert.ok(calls.length > 5);
    });
    await rule("작업 차례: 계획서 만들기(prepare)가 아닌 부탁은 조사도 전체 쓰기도 하지 않는다", async () => {
      const { calls } = await runWorkflow(every, () => ({ ok: true }), false);
      assert.ok(!calls.includes("planFacts") && !calls.includes("wholePlan"));
    });
    await rule("작업 차례: 한두 장만 다시 쓸 때는 조사도 전체 쓰기도 하지 않는다", async () => {
      assert.deepEqual((await runWorkflow(every.slice(0, 2), () => ({ ok: true }))).calls, every.slice(0, 2));
    });
  } finally { globalThis.fetch = realFetch; }

  if (failed) { console.log(`${failed}개 실패`); process.exit(1); }
  console.log("rule-plan-worth ok");
}
void main().catch(error => { console.error(error); process.exit(1); });
