import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { INTAKE_KEY, type IntakeCommand } from "../lib/plan-builder/intake-types";
import type { MoneyRebuild, SiteCost } from "../lib/plan-builder/plan-money";
import type { LocalFacts } from "../lib/plan-builder/local-facts";

/*
 * 규칙: 우리가 짐작해 넣은 값 때문에 손님에게 '어렵습니다 · 예산을 늘리세요'라고 하지 않는다(2026-12-26).
 * 왜: 실제 AI 로 만든 반찬가게 계획서가 '준비 예산이 모두 6,000만 원은 있어야 합니다'로 끝났다. 손님이 말한 것은 사업 · 예산 2,000만 원 · 주 60시간뿐이고,
 *     어렵게 만든 월 고정비 350만 원은 AI 가 짐작한 값이었다. 질문 네 개만 답한 손님(가장 흔하다)은 예산 2,000만 원까지 업종 대부분이 '길 없음'이었다.
 *   1) 손님이 답한 예산이 있고 월 고정비가 짐작이면, 짐작을 그 예산에서 되는 가장 큰 값으로 맞춘다. 되는 짐작은 그대로 둔다. 짐작보다 올리지 않고 짐작의 절반 아래로 줄이지 않는다.
 *   2) 절반으로도 안 되면 짐작을 그대로 두고 '된다'고 하지 않는다. 준비 예산이 모두 얼마여야 하는지 말한다 — 그 돈이면 정말 된다.
 *   3) 가격 · 할 수 있는 양 때문에 안 되거나 예산을 답하지 않았으면 줄이지 않고, 예산이 모자란다고 하지 않는다(독립 대조: 예산 1억 원인데 '준비 예산이 모자라').
 *   4) 예산을 다시 답하면 처음 짐작에서 다시 맞춘다. 사람을 쓰는 짐작이면 줄인 만큼 사람과 할 수 있는 양도 줄인다.
 *   5) 손님이 말한 월 고정비 · 이미 글을 쓴 계획서 · 영업 중인 사업은 건드리지 않는다. 말한 고정비로 안 되면 되는 크기나 필요한 돈을 셈해서 말한다.
 *   6) 맞춘 뒤의 결론은 되거나(줄였다는 말과 월 고정비 선이 들어 있다), 찾은 자리가 비싸면 얼마 안쪽 자리여야 하는지 말한다. 찾은 자리의 월세만으로 월 고정비를 넘으면 된다고 하지 않는다.
 *   7) 손님이 말하지 않은 값을 '말씀하신 · 대표님 목표 · 생각하신 값'이라고 부르지 않는다. 말한 값이면 그렇게 부른다.
 *   8) 같은 답이면 답한 차례와 상관없이 같은 결론이다. 줄였던 흔적(사람 · 할 수 있는 양)이 까닭이 없어진 뒤에 남지 않는다(독립 대조 2차: 예산을 먼저 답했다는 것만으로 '해 볼 만'이 '어렵다'가 됐다).
 *   9) 줄였으면 결론이 무엇이든(된다 · 길이 있다) 결론과 맨 위 카드가 그렇다고 말한다. 지금 예산으로 처음 크기가 되면 '예산이 모자라'라고 하지 않는다 — 글을 쓴 뒤 예산을 올린 계획서도.
 *  10) 권한 대로 답하면(예산을 그만큼 늘리거나 가격 · 월 고정비를 그만큼 바꾸면) 정말 '해 볼 만합니다'가 된다. 예산을 늘리면 우리가 크기도 다시 키우므로, 필요한 예산은 키운 크기로 센다 —
 *      줄인 크기로 세어 '3,400만 원으로 늘려야 합니다'라 하고, 그대로 답하면 다시 모자란다고 했다(200가지 가운데 200가지).
 *  11) 짐작한 사람과 할 수 있는 양은 늘 월 고정비를 따라간다. 손님이 우리가 맞춘 월 고정비를 그대로 확인해도 뺐던 직원이 되살아나지 않는다(독립 대조 3차: 월 200만 원에 직원 1~2명으로 '해 볼 만합니다').
 *  12) '이 예산에 맞는 크기는 …'은 지금보다 작은 크기이고, 그대로 답하면 정말 될 때만 말한다(독립 대조 3차: 이미 200만 원인데 '200만 원 안으로 맞추는 것입니다').
 * 유료 AI 호출 없음. 숫자는 시험에 적지 않고 계산에서 읽는다.
 */
process.env.SUPABASE_URL = ""; process.env.INTAKE_ESTIMATE = "1"; delete process.env.ANTHROPIC_API_KEY;

const BUSINESSES = ["동네 반찬가게", "테이크아웃 커피 카페", "1인 분식집", "동네 떡집", "1인 미용실", "1인 네일샵", "필라테스 1:1 레슨 스튜디오", "초등 영어 공부방", "중등 수학 학원", "꽃집", "동네 서점", "수제 쿠키 스마트스토어", "빈티지 옷 온라인 편집숍", "캔들 공방", "출장 세차", "반려견 미용실", "동네 사진관", "무인 아이스크림 할인점", "스터디카페", "코인 세탁소", "제주 소형 펜션", "인스타 게시물 제작 대행", "반려견 산책 대행", "1인 피부관리실"];
const BUDGETS = [0, 1_000_000, 3_000_000, 10_000_000, 20_000_000, 30_000_000, 50_000_000];
const SITES: SiteCost[] = [
  { deposit: 3_000_000, rent: 300_000, area: "우리 동네" },
  // 보증금은 싸고 월세만 비싼 자리 — 들어갈 돈만 견주면 된다고 하게 된다
  { deposit: 500_000, rent: 1_600_000, area: "우리 동네" },
  { deposit: 10_000_000, rent: 800_000, area: "우리 동네" },
  { deposit: 20_000_000, rent: 1_600_000, area: "우리 동네", premiumUnknown: true },
];

async function main() {
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { readCoach } = await import("../lib/plan-builder/coach");
  const { readIntake, intakeQuestions } = await import("../lib/plan-builder/intake-core");
  const { intakeCashflow, sizeForBudget } = await import("../lib/plan-builder/plan-cashflow");
  const { CAPACITY_PEOPLE } = await import("../lib/plan-builder/intake-options");
  const { fitGuessedCost } = await import("../lib/plan-builder/fit-guess");
  const { planLead } = await import("../lib/plan-builder/plan-lead");
  const money = await import("../lib/plan-builder/plan-money");
  const service = await import("../lib/plan-builder/whole-plan-service");

  type Saved = Awaited<ReturnType<typeof saveIntakeCommand>>;
  const open = async (business: string) => {
    const owner = `fit-${randomUUID()}`;
    let saved: Saved = await saveIntakeCommand(owner, { action: "start", mode: "startup", revision: 0, requestId: randomUUID() });
    const answer = async (questionId: string, value: IntakeCommand["value"]) => { saved = await saveIntakeCommand(owner, { action: "answer", questionId, value, planId: saved.plan.id, revision: saved.snapshot.coach.revision, requestId: randomUUID() }); return saved; };
    await answer("business", business);
    const read = () => {
      const coach = readCoach(saved.plan.answers)!, intake = readIntake(saved.plan.answers)!, cash = intakeCashflow(saved.plan, coach);
      const question = intakeQuestions(intake, coach).find(item => item.fieldKey === "cost")!;
      const people = intakeQuestions(intake, coach).find(item => item.fieldKey === "capacity")!;
      return { plan: saved.plan, coach, intake, cash, question, people, capacity: String(intake.answers[people.id]?.value ?? ""), cost: intake.answers[question.id]?.value as number, field: coach.fields.find(item => item.key === "cost")! };
    };
    const id = (key: string) => intakeQuestions(readIntake(saved.plan.answers)!, readCoach(saved.plan.answers)!).find(item => item.fieldKey === key)!.id;
    return { owner, answer, read, id };
  };
  const HIRED = /^(?:직원|프리랜서|필요할)/;
  const seen = { kept: 0, lowered: 0, short: 0, go: 0, place: 0, other: 0 };

  let hired = 0;
  for (const business of BUSINESSES) {
    const plan = await open(business), guess = plan.read().cost, team = plan.read().capacity;
    assert.ok(guess > 0, `${business}: 짐작한 월 고정비가 있다`);
    let last = 0;
    for (const budget of BUDGETS) {
      const name = `${business} · 예산 ${budget / 10_000}만 원`;
      await plan.answer("budget", budget);
      const { cash, cost, field, coach, capacity, plan: saved } = plan.read();
      assert.ok(cash, `${name}: 셈이 된다`);
      const { flow, rebuild } = cash;
      // 화면 · AI 에 보이는 칸과 셈이 같은 값이고, 여전히 우리 제안이다
      assert.equal(Number(field.value.replace(/[^\d]/g, "")), cost, name); assert.equal(field.basis, "proposal", name); assert.equal(flow.monthlyFixedCost, cost, name);
      assert.ok(cost <= guess, `${name}: 짐작보다 올리지 않는다`);
      assert.ok(cost >= guess / 2, `${name}: 짐작의 절반 아래로 줄이지 않는다(${cost})`);
      const alone = money.planVerdict(flow, null), said = money.conclusion(flow, rebuild, alone), why = `처음 어림한 크기(월 고정비 ${money.man(guess)})`;
      const facts: LocalFacts = { checkedOn: "2026-12-26", area: "우리 동네", facts: [{ kind: "site", name: "1층 10평", value: "보증금 2,000만 원, 월세 160만 원", note: "", url: "https://example.com/1", source: "example.com" }] };
      const input = service.wholePlanInput(saved, coach, facts, ["overview/summary"]).input, all = [input.calculation, ...Object.values(service.appendedBlocks(saved, coach, facts)).flat()].join("\n");
      assert.doesNotMatch(all, /말씀하신|대표님 목표|대표님이 정한 값|생각하신/, `${name}: 말하지 않은 값을 말했다고 했다 — ${all.match(/.{0,30}(?:말씀하신|대표님 목표|대표님이 정한 값|생각하신).{0,30}/)?.[0]}`);

      if (!money.fitsBudget(flow)) {
        // 절반까지 줄여도 안 된다 — 짐작을 그대로 두고, 더 작은 값을 적어 되는 척하지 않는다
        seen.short++;
        assert.equal(last, 0, `${name}: 더 적은 예산에서는 됐다`);
        assert.equal(cost, guess, `${name}: 안 되면 짐작을 그대로 둔다`); assert.equal(capacity, team, name);
        for (let value = money.costStepDown(cost); value >= money.smallestCost(guess); value = money.costStepDown(value)) assert.ok(!money.fitsBudget(rebuild({ monthlyFixedCost: value })!), `${name}: ${value}이면 되는데 안 줄였다`);
        assert.ok(!`${said}${all}`.includes("처음 어림한 크기"), `${name}: 줄이지 않았는데 줄였다고 했다`);
        if (alone.kind === "change" && !money.recommendedWay(flow, rebuild)) {
          const need = said.match(/월 고정비를 ([\d,]+)만 원까지 줄여 작게 시작해도 준비 예산이 모두 ([\d,]+)만 원은 있어야 합니다/)?.slice(1).map(text => Number(text.replace(/,/g, "")) * 10_000);
          assert.ok(need, `${name}: 얼마를 모으면 되는지 말한다 — ${said}`);
          assert.ok(need[1] > budget && money.fitsBudget(rebuild({ monthlyFixedCost: need[0], budgetAdd: need[1] - budget })!), `${name}: 말한 돈이면 정말 된다 — ${said}`);
          assert.ok(need[0] >= guess / 2, said);
        }
        continue;
      }
      assert.ok(cost >= last, `${name}: 예산이 늘면 줄지 않는다`); last = cost;
      if (cost === guess) { seen.kept++; assert.equal(capacity, team, name); }
      else {
        seen.lowered++;
        // 되는 값 가운데 가장 크다 — 한 칸만 올려도 안 된다
        assert.ok(!money.fitsBudget(rebuild({ monthlyFixedCost: money.costStepUp(cost) })!), `${name}: 더 크게 해도 되는데 줄였다(${cost})`);
        // 줄였다는 것을 결론과 맨 위 카드가 함께 말한다 — 말없이 줄이면 보통 크기로도 된다고 읽힌다
        assert.ok(said.includes(why), name); assert.ok(planLead(said)!.detail.includes(why), name);
        const count = (text: string) => Number(text.match(/\/.*?(\d[\d,]*)/)?.[1].replace(/,/g, ""));
        if (HIRED.test(team)) { hired++; assert.match(capacity, /^대표자 혼자 \//, name); assert.equal(count(capacity), Math.floor(count(team) * cost / guess), `${name}: 직원을 빼면 할 수 있는 양도 준다`); } else assert.equal(capacity, team, name);
      }
      const room = money.moneyRoom(flow)!;
      assert.ok(room.limit >= cost * 3, `${name}: 처음에 쓸 돈이 월 고정비 세 달치는 남는다(${room.limit})`);
      assert.equal(alone.kind, "go", `${name}: ${said}`);
      assert.ok(said.includes(`월 고정비를 ${money.man(cost)} 안으로`), `${name}: 우리가 정한 고정비 선을 조건으로 말한다 — ${said}`);

      for (const site of [null, ...SITES]) {
        if (site && !(flow.shape.premises && !flow.online)) continue;
        const verdict = money.planVerdict(flow, site), way = money.recommendedWay(flow, rebuild, site), text = money.conclusion(flow, rebuild, verdict, site);
        if (cost < guess) { assert.ok(text.includes(why), `${name}: 줄였다고 말하지 않는다 — ${text}`); assert.ok(planLead(text)!.detail.includes(why), `${name}: 카드가 말하지 않는다 — ${text}`); }
        assert.equal(money.wouldWork(flow, flow, site), verdict.kind === "go", `${name}: 길을 보는 선과 결론의 선이 같다`);
        if (way && way.place == null && site) assert.ok(site.rent! < way.next.monthlyFixedCost, `${name}: 권하는 길에서도 월세가 월 고정비 안에 든다`);
        assert.doesNotMatch(text, /조금 바꾸는 것으로는 되지 않습니다|크기를 줄인 계획으로 다시/, `${name}: ${text}`);
        if (verdict.kind === "go") { seen.go++; if (site?.rent) assert.ok(site.rent < flow.monthlyFixedCost, `${name}: 월세 ${site.rent}만으로 고정비를 넘는데 된다고 했다`); }
        else { assert.ok(way, `${name}: 길이 있다`); assert.match(text, /^길은 있습니다\. /, name); if (way.place != null) { seen.place++; assert.ok(text.includes(`월세까지 모두 합쳐 매달 ${money.man(flow.monthlyFixedCost)} 안`), name); } else seen.other++; }
      }
    }
    // 예산을 도로 줄이면 다시 작아지고, 다시 늘리면 처음 짐작에서 센다
    const end = plan.read().cost, endTeam = plan.read().capacity;
    for (const budget of [20_000_000, BUDGETS.at(-1)!]) await plan.answer("budget", budget);
    assert.equal(plan.read().cost, end, `${business}: 다시 늘리면 같은 값으로 돌아온다`); assert.equal(plan.read().capacity, endTeam, business);
  }
  assert.ok(hired > 0 && seen.kept > 10 && seen.lowered > 10 && seen.short > 10 && seen.go > 10 && seen.place > 10, `갈래를 모두 지났다 ${JSON.stringify(seen)}`);

  // 답한 차례와 상관없이 같은 결론 — 예산을 여러 번 바꾸거나 고정비 · 양 · 목표를 나중에 말해도
  const state = (plan: Awaited<ReturnType<typeof open>>) => { const { cash, cost, capacity } = plan.read(); return JSON.stringify([cost, capacity, cash && money.conclusion(cash.flow, cash.rebuild, money.planVerdict(cash.flow))]); };
  type Step = ["budget" | "cost" | "capacity" | "goal", string | number];
  for (const business of ["동네 반찬가게", "테이크아웃 커피 카페", "필라테스 1:1 레슨 스튜디오", "빈티지 옷 온라인 편집숍"]) for (const last of [[["budget", 200_000_000]], [["budget", 200_000_000], ["cost", 6_000_000]], [["budget", 200_000_000], ["cost", 3_500_000]], [["budget", 20_000_000], ["goal", "3개월 안에 흑자"]], [["budget", 20_000_000], ["capacity", "대표자 혼자 / 하루 20개"]], [["cost", 2_000_000], ["budget", 30_000_000]]] as Step[][]) {
    const say = async (plan: Awaited<ReturnType<typeof open>>, steps: Step[]) => { for (const [key, value] of steps) await plan.answer(key === "budget" ? "budget" : plan.id(key), value); return state(plan); };
    const direct = await say(await open(business), last), name = `${business} · ${JSON.stringify(last)}`;
    for (const before of [[["budget", 20_000_000]], [["budget", 15_000_000], ["budget", 1_000_000], ["budget", 30_000_000]]] as Step[][]) {
      assert.equal(await say(await open(business), [...before, ...last]), direct, `${name}: 앞서 다른 예산을 답했다고 결론이 달라졌다`);
      assert.equal(await say(await open(business), [...before, ...last.slice().reverse()]), direct, `${name}: 차례를 바꾸니 결론이 달라졌다`);
    }
  }
  // 직원을 빼고 양까지 줄인 사업도, 가격이 얼마든 줄였으면 말한다 — 줄이기 전 크기를 이미 줄인 양으로 셈하면 말이 빠진다(무작위 16,492가지 가운데 한 가지)
  {
    let lowered = 0;
    for (const business of ["1인 분식집", "동네 반찬가게", "테이크아웃 커피 카페"]) {
      const plan = await open(business), guess = plan.read().cost, price = plan.read().cash!.flow.unitPrice; await plan.answer("budget", 20_000_000);
      for (let share = 60; share <= 130; share += 2) {
        await plan.answer("price", Math.round(price * share / 10_000) * 100);
        const { cash, cost } = plan.read(); if (!cash) continue;
        const text = money.conclusion(cash.flow, cash.rebuild, money.planVerdict(cash.flow));
        assert.equal(text.includes("처음 어림한 크기"), cost < guess, `${business} · 가격 ${share}% · 월 고정비 ${cost}: ${text}`); if (cost < guess) lowered++;
        // 줄인 값은 줄인 양으로도 된다 — 양을 줄이니 본전에 못 미치면 줄이지 않는다
        if (cost < guess) assert.ok(money.fitsBudget(cash.flow), `${business} · 가격 ${share}% · 월 고정비 ${cost}: 줄였는데 안 된다`);
      }
    }
    assert.ok(lowered > 30, String(lowered));
    // 하루 몇 건뿐인 사업은 양을 줄여 내림하면 본전에 못 미친다 — 그런 값은 줄이지 않고 처음 짐작을 둔다
    const plan = await open("동네 반찬가게"), guess = plan.read().cost; await plan.answer("budget", 20_000_000); const { cash } = plan.read(); let kept = 0;
    for (let count = 2; count <= 12; count++) for (let price = 10_000; price <= 90_000; price += 1_000) {
      const team = `${CAPACITY_PEOPLE[2]} / 하루 ${count}건`, by = (one: string | null): MoneyRebuild => patch => cash!.withTeam(one)({ ...patch, unitPrice: price }), size = sizeForBudget(guess, team, by);
      if (size.cost < guess) assert.ok(money.fitsBudget(size.flow!), `하루 ${count}건 · ${price}원: 줄였는데 안 된다`); else if (money.sizeThatFits(guess, by(team))) kept++;
    }
    assert.ok(kept > 0, String(kept));
  }
  // 이미 줄인 월 고정비를 더 줄이라고 권할 때도 처음 짐작의 절반 아래로는 가지 않는다 — 줄인 값의 절반이면 처음의 3분의 1이 된다
  {
    let further = 0, held = 0;
    for (const business of ["동네 반찬가게", "1인 분식집", "테이크아웃 커피 카페", "1인 네일샵", "필라테스 1:1 레슨 스튜디오", "동네 서점"]) for (const budget of [15_000_000, 20_000_000, 25_000_000]) {
      const plan = await open(business), guess = plan.read().cost, price = plan.read().cash!.flow.unitPrice; await plan.answer("budget", budget);
      for (const share of [60, 70, 80, 100]) for (const goal of ["하루 5개", "하루 10개", "하루 20개"]) {
        await plan.answer("price", Math.round(price * share / 10_000) * 100); await plan.answer(plan.id("goal"), goal);
        const { cash, cost } = plan.read(); if (!cash || cost >= guess) continue;
        const { flow, rebuild } = cash, name = `${business} · ${budget} · 가격 ${share}% · ${goal}`;
        for (const site of [null, ...SITES]) {
          if (money.planVerdict(flow, site).kind !== "change") continue;
          const way = money.recommendedWay(flow, rebuild, site); if (!way) continue;
          assert.ok(way.next.monthlyFixedCost >= guess / 2, `${name}: 처음 ${guess} → ${cost} → ${way.next.monthlyFixedCost}`);
          if (way.next.monthlyFixedCost < cost) further++; else held++;
        }
      }
    }
    assert.ok(further > 0 && held > 0, `더 줄이라고 한 경우 ${further}, 다른 길 ${held}`);
  }
  // 직원을 쓴다고 손님이 말했으면 사람 값까지 줄인 크기로 '된다'고 하지 않는다 — '직원 1~2명'이라고 답했는데 월 고정비 200만 원에 '직원 없이'라고 적었다
  for (const business of ["동네 반찬가게", "치킨집", "필라테스 1:1 레슨 스튜디오"]) {
    const plan = await open(business), guess = plan.read().cost, name = `${business} · 직원을 쓴다고 말함`;
    for (const kind of CAPACITY_PEOPLE.slice(3)) { const other = await open(business); await other.answer(other.read().people.id, `${kind} / 하루 50건`); await other.answer("budget", 20_000_000); assert.equal(other.read().cost, guess, `${business} · ${kind}`); }
    await plan.answer("budget", 20_000_000);
    await plan.answer(plan.read().people.id, "직원·아르바이트 1~2명 / 하루 50건");
    const { cash, cost, capacity } = plan.read(), verdict = money.planVerdict(cash!.flow);
    assert.equal(cost, guess, name); assert.equal(capacity, "직원·아르바이트 1~2명 / 하루 50건", name); assert.equal(verdict.kind, "change", name);
    assert.doesNotMatch(money.moneyFacts(cash!.flow, cash!.rebuild, verdict), /직원 없이|처음 어림한 크기/, name);
    // 필요한 돈을 말하더라도 직원까지 두는 크기가 그 돈으로 된다고 하지 않는다
    assert.ok(!money.fitsBudget(cash!.flow), name);
    // 혼자 한다고 고쳐 말하면 다시 맞춘다
    await plan.answer(plan.read().people.id, "대표자 혼자 / 하루 35건"); assert.ok(plan.read().cost < guess, name);
  }
  // 우리가 맞춘 월 고정비를 손님이 그대로(또는 더 적게) 말해도 사람과 양은 그 돈에 맞는 크기다
  {
    let confirmed = 0;
    for (const business of BUSINESSES) for (const budget of [15_000_000, 20_000_000, 100_000_000]) {
      const plan = await open(business), guess = plan.read().cost, team = plan.read().capacity; await plan.answer("budget", budget);
      const fitted = plan.read(), said = fitted.cost < guess ? fitted.cost : money.smallestCost(guess), name = `${business} · ${budget} · 월 고정비 ${said}`;
      await plan.answer(plan.id("cost"), said); const now = plan.read();
      assert.equal(now.cost, said, name); assert.equal(now.field.basis, "user", name);
      if (HIRED.test(team)) assert.match(now.capacity, /^대표자 혼자 \//, `${name}: 줄인 돈으로 직원까지 둔다고 했다 — ${now.capacity}`);
      if (fitted.cost < guess) { confirmed++; assert.equal(now.capacity, fitted.capacity, name); assert.equal(money.planVerdict(now.cash!.flow).kind, "go", name); }
      // 처음 짐작만큼 쓴다고 하면 처음 사람과 양으로 돌아온다. 손님이 말한 양은 월 고정비가 얼마든 그대로다
      await plan.answer(plan.id("cost"), guess); assert.equal(plan.read().capacity, team, name);
      await plan.answer(plan.read().people.id, "대표자 혼자 / 하루 9건"); await plan.answer(plan.id("cost"), said); assert.equal(plan.read().capacity, "대표자 혼자 / 하루 9건", name);
    }
    assert.ok(confirmed > 10, String(confirmed));
    // 이 표시(forCost)가 없던 때 저장한 계획서도 같다 — 첫 저장이 '월 고정비는 이만큼'이어도 직원이 남지 않는다(독립 대조 4차)
    const { loadPlanState, savePlanState } = await import("../lib/plan-builder/plan-server-store");
    const old = await open("동네 반찬가게"), was = old.read(), state = structuredClone(await loadPlanState(old.owner)), stored = (state.plans[0].answers[INTAKE_KEY] as { state: { answers: Record<string, { forCost?: number }> } }).state.answers[was.people.id];
    assert.match(was.capacity, HIRED); assert.equal(stored.forCost, was.cost); delete stored.forCost; await savePlanState(old.owner, state);
    await old.answer(was.question.id, money.smallestCost(was.cost)); assert.match(old.read().capacity, /^대표자 혼자 \//);
  }
  // '이 예산에 맞는 크기'는 지금보다 작고, 그대로 답하면(그 값 안쪽의 자리로) 정말 된다
  {
    const said = { size: 0, none: 0 };
    for (const business of ["동네 서점", "동네 반찬가게", "필라테스 1:1 레슨 스튜디오", "무인 아이스크림 할인점", "치킨집"]) for (const budget of [15_000_000, 20_000_000, 30_000_000]) for (const extra of [[], [["goal", "하루 3개"]], [["capacity", "대표자 혼자 / 하루 5개"]], [["capacity", "직원·아르바이트 1~2명 / 하루 50건"]], [["cost", 5_000_000]], [["cost", 500_000]], [["cost", 5_000_000], ["goal", "하루 3개"]]] as Array<Array<[string, string | number]>>) {
      const start = async () => { const plan = await open(business); await plan.answer("budget", budget); for (const [key, value] of extra) await plan.answer(plan.id(key), value); return plan; };
      const { cash } = (await start()).read(); if (!cash) continue;
      const { flow, rebuild } = cash;
      for (const site of flow.shape.premises && !flow.online ? [null, ...SITES] : [null]) {
        const verdict = money.planVerdict(flow, site), text = verdict.kind === "change" ? money.conclusion(flow, rebuild, verdict, site) : "", name = `${business} · ${budget} · ${JSON.stringify(extra)} · 자리 ${site?.deposit}`;
        const size = text.match(/이 예산에 맞는 크기는 월 고정비를 모두 ([\d,]+)만 원 안으로(?:, 보증금과 권리금은 더해서 ([\d,]+)만 원 안으로)?/)?.slice(1).map(one => (one ? Number(one.replace(/,/g, "")) * 10_000 : null));
        if (!size) { said.none++; continue; }
        said.size++; assert.ok(size[0]! < flow.monthlyFixedCost, `${name}: 이미 그 크기다 — ${text}`);
        const plan = await start(); await plan.answer(plan.id("cost"), size[0]!); const after = plan.read().cash!, at = size[1] == null ? null : { deposit: size[1], rent: null, area: "망원동" };
        assert.equal(money.planVerdict(after.flow, at).kind, "go", `${name}: ${text}\n그대로 답하면: ${money.conclusion(after.flow, after.rebuild, money.planVerdict(after.flow, at), at)}`);
      }
    }
    assert.ok(said.size > 5 && said.none > 20, JSON.stringify(said));
  }
  // 권한 대로 답하면 정말 된다 — 셈 함수끼리가 아니라 손님이 답하는 길 그대로
  {
    const done: Record<string, number> = {};
    for (const business of ["동네 반찬가게", "필라테스 1:1 레슨 스튜디오", "치킨집", "꽃집", "무인 아이스크림 할인점"]) for (const budget of [15_000_000, 20_000_000, 30_000_000]) for (const share of [70, 100]) for (const goal of ["", "하루 15개"]) {
      const start = async () => { const plan = await open(business), price = plan.read().cash!.flow.unitPrice; await plan.answer("budget", budget); if (share < 100) await plan.answer("price", Math.round(price * share / 10_000) * 100); if (goal) await plan.answer(plan.id("goal"), goal); return plan; };
      const { cash } = (await start()).read(); if (!cash) continue;
      const { flow, rebuild } = cash;
      for (const site of flow.shape.premises && !flow.online ? [null, { deposit: 5_000_000, rent: 500_000, area: "망원동" }, { deposit: 10_000_000, rent: 800_000, area: "망원동" }] : [null]) {
        const way = money.recommendedWay(flow, rebuild, site), next = way?.rich ?? (way?.place == null ? way?.next : null); if (!next) continue;
        const plan = await start(), kinds: string[] = [];
        if (next.budget !== flow.budget) { await plan.answer("budget", next.budget!); kinds.push("budget"); }
        if (!way!.rich && next.unitPrice !== flow.unitPrice) { await plan.answer("price", next.unitPrice); kinds.push("price"); }
        if (!way!.rich && next.budget === flow.budget && next.monthlyFixedCost !== flow.monthlyFixedCost) { await plan.answer(plan.id("cost"), next.monthlyFixedCost); kinds.push("cost"); }
        const after = plan.read().cash!, verdict = money.planVerdict(after.flow, site), key = `${kinds.join("+")}${flow.proposed?.costFrom ? " 줄인 뒤" : ""}`;
        assert.equal(verdict.kind, "go", `${business} · ${budget} · 가격 ${share}% · ${goal} · 자리 ${site?.deposit}: ${money.conclusion(flow, rebuild, money.planVerdict(flow, site), site)}\n그대로 답하면: ${money.conclusion(after.flow, after.rebuild, verdict, site)}`);
        done[key] = (done[key] ?? 0) + 1;
      }
    }
    assert.ok(done["budget 줄인 뒤"] > 5 && done.budget > 3 && (done.cost ?? 0) + (done["cost 줄인 뒤"] ?? 0) > 3, JSON.stringify(done));
  }
  // 글을 쓴 뒤 예산을 올리거나 내려도, 줄인 까닭은 지금 예산으로 참일 때만 말한다
  {
    const plan = await open("동네 반찬가게"), guess = plan.read().cost; await plan.answer("budget", 20_000_000);
    const small = plan.read(), text = (budget: number) => { const coach = structuredClone(small.coach); coach.fields.find(field => field.key === "budget")!.value = `${budget}원`; const cash = intakeCashflow(small.plan, coach)!; return `${money.conclusion(cash.flow, cash.rebuild, money.planVerdict(cash.flow))}\n${money.moneyFacts(cash.flow, cash.rebuild, money.planVerdict(cash.flow))}`; };
    assert.ok(small.cost < guess); assert.match(text(20_000_000), /예산이 모자라/);
    for (const budget of [40_000_000, 100_000_000]) assert.doesNotMatch(text(budget), /예산이 모자라|처음 어림한 크기|준비 예산에 맞춰/, `예산 ${budget}`);
  }

  let wouldFit = 0;
  // 예산이 까닭이 아니면 줄이지 않고, 예산이 모자란다고도 하지 않는다 — 가격이 낮거나 할 수 있는 양이 적거나 예산을 답하지 않았다
  for (const [business, budget, key, value] of [["동네 반찬가게", 100_000_000, "price", 9_000], ["동네 반찬가게", 100_000_000, "capacity", "대표자 혼자 / 하루 5개"], ["동네 반찬가게", null, "capacity", "대표자 혼자 / 하루 5개"], ["동네 반찬가게", 100_000_000, "capacity", "대표자 혼자 / 하루 12개"], ["동네 반찬가게", null, "capacity", "대표자 혼자 / 하루 12개"], ["1인 미용실", 100_000_000, "price", 12_000], ["빈티지 옷 온라인 편집숍", 100_000_000, "capacity", "대표자 혼자 / 하루 1명"], ["동네 반찬가게", null, "", 0]] as const) {
    const plan = await open(business), guess = plan.read().cost, name = `${business} · ${budget ?? "예산 모름"} · ${key} ${value}`;
    if (budget != null) await plan.answer("budget", budget);
    if (key) await plan.answer(key === "price" ? "price" : plan.read().people.id, value);
    const { cash, cost, field } = plan.read(), text = money.conclusion(cash!.flow, cash!.rebuild, money.planVerdict(cash!.flow)), facts = money.moneyFacts(cash!.flow, cash!.rebuild, money.planVerdict(cash!.flow));
    assert.equal(cost, guess, `${name}: 줄이지 않는다`); assert.equal(field.basis, "proposal");
    assert.doesNotMatch(`${text}\n${facts}`, /예산이 모자라|처음 어림한 크기|준비 예산에 맞춰|준비 예산이 모두/, `${name}: ${text}`);
    if (key) assert.equal(money.planVerdict(cash!.flow).kind, "change", `${name}: ${text}`);
    // 절반으로 줄이면 되는 사업도 있어야 이 규칙을 정말 본 것이다
    if (key && money.fitsBudget(cash!.rebuild({ monthlyFixedCost: money.smallestCost(guess) })!)) wouldFit++;
  }
  assert.ok(wouldFit >= 2, `줄이면 되지만 예산 탓이 아닌 경우 ${wouldFit}`);

  // 손님이 말한 고정비는 그대로 — 안 되면 되는 크기를 숫자로 말한다
  const told = { size: 0, need: 0 };
  for (const [budget, cost] of [[10_000_000, 2_500_000], [20_000_000, 3_500_000], [5_000_000, 3_000_000]]) {
    const plan = await open("동네 반찬가게"); await plan.answer("budget", budget); await plan.answer(plan.read().question.id, cost);
    const { cash, cost: kept, field } = plan.read(), { flow, rebuild } = cash!;
    assert.equal(kept, cost); assert.equal(field.basis, "user");
    const verdict = money.planVerdict(flow, SITES.at(-1)!), text = money.conclusion(flow, rebuild, verdict, SITES.at(-1)!);
    assert.equal(verdict.kind, "change");
    if (!money.recommendedWay(flow, rebuild, SITES.at(-1)!)) {
      const size = text.match(/월 고정비를 모두 ([\d,]+)만 원 안으로/), need = text.match(/준비 예산이 모두 ([\d,]+)만 원은 있어야 합니다\.(?: [^.]+\.)* 그 돈을 모으기 전에는/);
      assert.ok(size || need, `되는 크기나 필요한 돈을 말한다 — ${text}`); size ? told.size++ : told.need++;
      if (size) assert.ok(money.fitsBudget(rebuild({ monthlyFixedCost: Number(size[1].replace(/,/g, "")) * 10_000 })!), text);
    }
  }
  assert.ok(told.size && told.need, JSON.stringify(told));
  // 손님이 말한 양 · 목표는 말했다고 부른다
  {
    const plan = await open("동네 반찬가게"); await plan.answer("budget", 30_000_000); await plan.answer(plan.read().question.id, 2_000_000); await plan.answer("capacity", "대표자 혼자 / 하루 15개");
    const { cash } = plan.read(); assert.match(money.targetTable(cash!.flow), /말씀하신 양을 넘음/);
  }

  // 글을 쓴 계획서 · 영업 중인 사업은 건드리지 않는다
  {
    const plan = await open("동네 반찬가게"), before = plan.read();
    before.coach.fields.push({ key: "budget", value: "20000000원", basis: "user", quote: "2000만원", messageId: "m" });
    const copy = () => ({ plan: structuredClone(before.plan), coach: structuredClone(before.coach), intake: structuredClone(before.intake) });
    const fresh = copy(); assert.equal(fitGuessedCost(fresh.plan, fresh.coach, fresh.intake), true);
    assert.equal(fitGuessedCost(fresh.plan, fresh.coach, fresh.intake), false, "두 번 맞춰도 같은 값");
    const written = copy(); written.plan.sections["overview/summary"] = { markdown: "글", html: "<p>글</p>", status: "done" } as never; assert.equal(fitGuessedCost(written.plan, written.coach, written.intake), false);
    const running = copy(); running.intake.running = true; assert.equal(fitGuessedCost(running.plan, running.coach, running.intake), false);
    const operating = copy(); operating.intake.mode = "operating"; assert.equal(fitGuessedCost(operating.plan, operating.coach, operating.intake), false);
  }
  // 사업 방향을 정리하기 직전 AI 가 다시 짐작한 값도 맞춘다 — 방향 글과 계획서가 같은 수를 쓴다
  const { readFileSync } = await import("node:fs"), source = readFileSync(new URL("../lib/plan-builder/intake-service.ts", import.meta.url), "utf8");
  assert.match(source, /claimed = await refitGuesses\(request, claimed, job\.id\);\n\s*claimed = await fitClaimed\(request, claimed\);/);
  console.log(`rule-guess-fits-budget: ${BUSINESSES.length * BUDGETS.length}가지 ${JSON.stringify(seen)} ok`);
}
main().catch(error => { console.error(error); process.exit(1); });
