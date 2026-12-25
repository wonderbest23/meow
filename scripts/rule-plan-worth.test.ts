import assert from "node:assert/strict";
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
 *   7) 짧다 — 장 예산과 붙이는 표를 더해도 한도(length-budget.ts) 안이다. 철학자의 말은 문서 전체에서 많아야 하나, 마지막 장에만.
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

  for (const item of CASES) {
    const { coach, plan } = build(item), cash = intakeCashflow(plan, coach);
    await rule(`${item.name}: 돈 나누기를 더하면 준비 예산`, () => {
      assert.ok(cash);
      const split = money.budgetSplit(cash.flow);
      assert.ok(split.length >= 2);
      assert.equal(split.reduce((sum, row) => sum + row.amount, 0), cash.flow.budget);
      const block = money.decisionBlock(cash.flow, cash.rebuild);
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
      for (const row of rows.slice(1)) assert.ok(row.limit! >= rows[0].limit!, `${row.label}: 처음에 쓸 돈이 늘어난다`);
    });
    await rule(`${item.name}: 표에 빈 칸 · 겹친 괄호 · 어긋난 말이 없다`, () => {
      const text = Object.values(service.appendedBlocks(plan, coach, facts)).flat().join("\n\n");
      assert.ok(!/\|\s*\|/.test(text.replace(/\n/g, "¶")), "빈 칸");
      assert.ok(!/\([^()\n]*\([^()\n]*\)/.test(text.replace(/\]\([^)]*\)/g, "]")), "괄호 안의 괄호");
      assert.doesNotMatch(text, /undefined|NaN|Infinity/);
      const balances = text.split("\n").filter(line => /^\| \d+개월차 \|/.test(line));
      assert.equal(balances.length, 12);
      assert.ok(balances.every(line => line.split("|").slice(2, -1).every(cell => /^ (?:0원|-?[\d,]+만 원) $/.test(cell))), "통장 잔고는 만 원 단위로만(반올림 찌꺼기 '12원' 없이)");
      assert.doesNotMatch(text.split("\n").filter(line => !balances.includes(line)).join("\n"), /-\d[\d,]*만 원/, "잔고 표 밖에는 빠지는 돈을 음수로 쓰지 않는다");
      assert.doesNotMatch(text, /생활비 \d|대표님 몫은 0원/);
    });
    await rule(`${item.name}: 짧다`, () => {
      const blocks = service.appendedBlocks(plan, coach, facts), briefs = whole.briefsFor(plan.planType)!, keys = keysOf(plan.planType);
      const sizes = keys.map(key => briefs[key].chars + sectionCharCount((blocks[key] ?? []).join("\n\n")));
      sizes.forEach((size, i) => assert.ok(size <= PLAN_LENGTH_LIMITS.sectionChars, `${keys[i]} ${size}자`));
      assert.ok(sizes.reduce((sum, size) => sum + size, 0) <= PLAN_LENGTH_LIMITS.documentChars * 0.8, "전체는 한도의 80% 안(예전보다 짧게)");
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
    assert.equal(hard.kind, "change");
    assert.doesNotMatch(hard.lines.join(" "), /해 볼 만합니다/);
    assert.match(hard.lines.join(" "), /망원동에서 찾은 가장 낮은 보증금/);
    // '어렵다'가 무엇을 떼어 둔 뒤의 말인지 함께 말한다(2026-12-25 눈가림 채점: '꽤 엄격한 가정이라는 점이 첫머리에 없다')
    assert.match(hard.lines.join(" "), /비상금과 문 연 뒤 \d개월 동안 모자랄 돈을 떼어 두면 자리와 시설에 쓸 돈은/);
  });
  await rule("바꾼 뒤에도 보증금을 뺀 돈까지 말하고, 월세 한도를 고정비 전체로 두지 않는다", () => {
    const { coach, plan } = build(cafe), cash = intakeCashflow(plan, coach)!, { flow } = cash, limit = money.moneyRoom(flow)!.limit;
    const site = { deposit: Math.round(limit * 0.7 / 100_000) * 100_000, rent: 1_000_000, area: "망원동" }, verdict = money.planVerdict(flow, site);
    const lines = money.moneyFacts(flow, cash.rebuild, verdict, site).split("\n");
    const changed = money.whatIf(flow, cash.rebuild).slice(1).filter(row => row.limit! > site.deposit);
    assert.ok(changed.length);
    for (const row of changed) assert.ok(lines.some(line => line.includes(row.label) && line.includes(`공사와 장비에 ${money.man(row.limit! - site.deposit, Math.floor)}`)), row.label);
    assert.ok(lines.some(line => line.startsWith("- 월세를 낸 뒤 남는 고정비") && line.includes(money.man(flow.monthlyFixedCost - site.rent))));
    assert.ok(!money.moneyFacts(flow, cash.rebuild, money.planVerdict(flow, null), null).includes("월세를 낸 뒤"), "찾은 자리가 없으면 만들지 않는다");
    // 고정비를 줄이라고 권하면 월세를 뺀 여유도 줄어든 값이라야 한다(2026-12-25 채점: 결론은 40만 원 줄이라는데 자리 기준은 줄이기 전 280만 원)
    const cut = money.whatIf(flow, cash.rebuild).find(row => row.label.startsWith("월 고정비를"))!.label.match(/([\d,]+)만 원/)![1].replace(/,/g, "");
    assert.ok(lines.some(line => line.startsWith("- 월세를 낸 뒤 남는 고정비") && line.includes(`줄이면 ${money.man(flow.monthlyFixedCost - site.rent - Number(cut) * 10_000)}`)));
    // 가격을 올린 값은 판매량이 그대로일 때만 맞다
    assert.match(lines.find(line => line.startsWith("- 가격을") && line.includes("올리면"))!, /판매량이 그대로일 때/);
  });
  await rule("'계속'과 '바꿈' 사이에 할 일이 있다", () => {
    for (const item of CASES) {
      const { coach, plan } = build(item), cash = intakeCashflow(plan, coach)!;
      const line = money.moneyFacts(cash.flow, cash.rebuild, money.planVerdict(cash.flow)).split("\n").find(text => text.includes("계속할지 정하는 선"))!;
      assert.match(line, /그 사이면 .*한 달 약 [\d,]+만 원\)이니 4주마다/, item.name);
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
      if (cash && !cash.flow.operating) assert.match(money.moneyBlock(cash.flow).split("### 12개월")[1], /대표님이 따로 가져가는 돈은 빼지 않은 값/, item.name);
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
    assert.doesNotMatch([lines, money.moneyBlock(cash.flow), money.decisionBlock(cash.flow, cash.rebuild)].join("\n"), /\d{2},\d{3}만 원/, "1억이 넘으면 '억'으로 읽는다");
    assert.deepEqual([100_000_000, 251_000_000, -120_000_000, 99_990_000].map(value => money.man(value)), ["1억 원", "2억 5,100만 원", "-1억 2,000만 원", "9,999만 원"]);
  });
  await rule("떼어 둘 돈이 예산보다 많으면 '모자라는 돈'이라고 말하고, 하나만 바꿔서는 안 될 때 고르라고 하지 않는다", () => {
    const { coach, plan } = build({ ...cafe, fields: cafe.fields.map(([key, value]) => [key, key === "budget" ? "5,000,000원" : value] as [string, string]) });
    const cash = intakeCashflow(plan, coach)!, block = money.decisionBlock(cash.flow, cash.rebuild), lines = money.moneyFacts(cash.flow, cash.rebuild, money.planVerdict(cash.flow), null);
    assert.ok(money.moneyRoom(cash.flow)!.limit < 0);
    assert.doesNotMatch(block, /-[\d,억 ]+만? 원/);
    assert.match(block, /모자라는 돈/);
    assert.match(lines, /하나만 바꿔서는/);
    assert.doesNotMatch(lines, /하나나 둘을 골라/);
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
      const home = whole.decisionHome(plan.planType), owner = financialTableOwner(plan.planType)!, saved = (key: string) => ({ ...plan, sections: { [key]: { markdown: blocks[key].join("\n\n") } } }) as never;
      assert.equal(intakeSectionBlocks(saved(owner), coach, home).decisionsMarkdown, money.decisionBlock(cash.flow, cash.rebuild), item.name);
      assert.equal(intakeSectionBlocks(saved(home), coach, owner).financialsMarkdown, money.moneyBlock(cash.flow, money.planVerdict(cash.flow).kind), item.name);
      assert.notEqual(intakeSectionBlocks(plan, coach, home).decisionsMarkdown, money.decisionBlock(cash.flow, cash.rebuild), "예전 길로만 쓴 문서는 예전 계산 그대로");
    }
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
  type Turn = (body: { system: string; user: string; stream: boolean }) => Response | Promise<Response>;
  let turn: Turn = () => { throw new Error("no fake"); };
  const kinds: string[] = [], realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes("api.anthropic.com")) throw new Error(`외부 호출: ${String(url)}`);
    const body = JSON.parse(String(init?.body)), flat = (value: unknown): string => (typeof value === "string" ? value : Array.isArray(value) ? value.map(part => flat((part as { text?: string }).text ?? "")).join("\n") : "");
    const ask = { system: flat(body.system), user: flat(body.messages?.at(-1)?.content), stream: body.stream === true };
    kinds.push(ask.system === whole.WHOLE_SYSTEM ? "write" : ask.system.startsWith(service.WHOLE_REVIEW_SYSTEM) ? "review" : "other");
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
    await rule("철학자의 말은 마지막 장에만, 많아야 하나", async () => {
      const job = await seed(), quote = '노자 『도덕경』: "천 리 길도 발밑 한 걸음에서 시작된다."';
      turn = ask => (ask.system === whole.WHOLE_SYSTEM ? sse(draft(job.keys, { "overview/summary": `${text("요약")}\n\n> ${quote}` })) : edits([]));
      await job.run();
      assert.doesNotMatch((await job.load()).sections["overview/summary"]?.markdown ?? "", /노자/);
    });
    await rule("전화번호는 조사 부탁에 들어가지 않는다", () => {
      const { coach, plan } = build({ ...cafe, fields: [...cafe.fields, ["contact", PHONE]] });
      assertNoSecrets(service.factRequestFor(coach, plan.answers), [PHONE], "조사 부탁");
    });
    /* 작업 차례(section-workflow.ts) — Cloudflare 안에서만 있는 모듈은 빈 껍데기로 */
    registerHooks({
      resolve: (specifier, context, next) => (specifier === "cloudflare:workers" ? { url: "stub:workers", format: "commonjs", shortCircuit: true } : next(specifier, context)),
      load: (url, context, next) => (url === "stub:workers" ? { format: "commonjs", source: "exports.WorkflowEntrypoint = class { constructor(ctx, env) { this.env = env; } };", shortCircuit: true } : next(url, context)),
    });
    const { PlanSectionsWorkflow } = await import("../lib/plan-builder/section-workflow");
    const runWorkflow = async (keys: string[], answer: (operation: string, job: { sections?: Array<{ chapterId: string; sectionId: string }>; facts?: string }) => object | null, reviewedBusiness = true) => {
      const calls: string[] = [];
      const service = { fetch: async (_url: string, init: RequestInit) => {
        const { operation, job } = JSON.parse(String(init.body));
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
