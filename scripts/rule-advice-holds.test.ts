import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { SiteCost } from "../lib/plan-builder/plan-money";

/*
 * 규칙 — 결론이 말하는 숫자는 손님이 그대로 답했을 때 참이다. 업종 · 답 · 답한 차례 · 찾은 자리가 무엇이든.
 *
 * 왜(2026-12-26): 월 고정비 짐작을 예산에 맞추는 일을 세 번 고쳤는데 독립 대조가 매번 다른 틈을 찾았다. '예산을 3,400만 원으로 늘려야 합니다'대로 하면 다시 모자라고,
 *   이미 200만 원인데 '200만 원 안으로 맞추라'고 하고, 우리가 줄인 값을 확인하면 뺐던 직원이 되살아났다. 사례가 아니라 '권한 대로 하면 된다'를 아무 답에나 물어야 잡힌다.
 *
 *   1) 예산 · 가격 · 월 고정비 · 목표를 바꾸라는 말, 얼마 안쪽의 자리, 맞는 크기, 필요한 예산 — 그대로 답하면 '해 볼 만합니다'다.
 *   2) '작게 시작해도 모두 얼마'도 같다 — 함께 말한 크기 · 자리 · 목표까지 그대로 하면 '해 볼 만합니다'다. 찾은 자리가 있으면 그 자리로 되는 돈이거나, 어떤 자리를 찾아야 하는지를 말한다
 *      (독립 대조 4차: 이 시험이 자리를 빼고 '돈 때문에 안 된다는 말만 없으면' 통과시켜, 자리를 모른 채 센 1,400만 원이 새어 나갔다. 여기에는 느슨한 예외를 두지 않는다).
 *   3) 답이 같으면 답한 차례와 상관없이 같은 값 · 같은 결론이다.
 *      아직 아닌 것 하나: 가격을 여러 번 고치면 짐작한 한 건 비용이 마지막 가격만으로 정해지지 않는다(intake-core.ts keepFilledCostBelowPrice, 예전부터 그랬다).
 *   4) 우리가 크기를 줄였을 때만, 그때는 늘, 결론과 카드가 그렇다고 말한다. 줄인 돈으로 직원까지 둔다고 하지 않는다.
 *   5) 맨 끝 '먼저' 할 일은 안 되는 까닭과 같은 것이다.
 * 차례가 정해진 난수라 돌릴 때마다 같다. 유료 AI 호출 없음.
 */
const PLANS = 260;
const BUSINESSES = ["동네 반찬가게", "테이크아웃 커피 카페", "1인 분식집", "동네 떡집", "1인 미용실", "1인 네일샵", "필라테스 1:1 레슨 스튜디오", "초등 영어 공부방", "중등 수학 학원", "꽃집", "동네 서점", "수제 쿠키 스마트스토어", "빈티지 옷 온라인 편집숍", "출장 세차", "반려견 산책 대행", "스터디카페", "제주 소형 펜션", "무인 아이스크림 할인점", "치킨집", "동네 헬스장", "세탁소", "집에서 만드는 수제청 판매"];
const SITES: SiteCost[] = [{ deposit: 5_000_000, rent: 500_000, area: "우리 동네" }, { deposit: 10_000_000, rent: 800_000, area: "우리 동네" }, { deposit: 20_000_000, rent: 1_600_000, area: "우리 동네" }, { deposit: 500_000, rent: 1_600_000, area: "우리 동네" },
  { deposit: 10_000_000, premium: 15_000_000, rent: 900_000, area: "우리 동네" }, { deposit: 5_000_000, premiumUnknown: true, rent: 600_000, area: "우리 동네" }, { deposit: 3_000_000, rent: null, area: "우리 동네" }];
type Step = [key: "budget" | "price" | "unitCost" | "cost" | "capacity" | "goal", value: string | number];

/** 드물어서 난수에만 맡길 수 없는 경우 — 독립 대조가 찾은 것과, 보호 장치를 빼도 난수가 못 잡던 것 */
const FIXED: Array<[business: string, steps: Step[], site: SiteCost | null]> = [
  ["동네 반찬가게", [["budget", 3_000_000]], SITES[0]],
  ["1인 미용실", [["budget", 10_000_000], ["price", 56_000], ["goal", "하루 1명"]], SITES[0]],
  ["1인 네일샵", [["budget", 15_000_000], ["price", 42_000]], SITES[3]],
  ["1인 네일샵", [["budget", 15_000_000], ["price", 78_000], ["capacity", "대표자 혼자 / 하루 1명"]], SITES[3]],
  ["동네 반찬가게", [["budget", 20_000_000], ["capacity", "직원·아르바이트 1~2명 / 하루 50건"]], null],
];

async function main() {
  process.env.SUPABASE_URL = ""; process.env.INTAKE_ESTIMATE = "1"; delete process.env.ANTHROPIC_API_KEY;
  const info = console.info; console.info = () => undefined;
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { readCoach } = await import("../lib/plan-builder/coach");
  const { readIntake, intakeQuestions } = await import("../lib/plan-builder/intake-core");
  const { intakeCashflow, paysPeople } = await import("../lib/plan-builder/plan-cashflow");
  const { planLead } = await import("../lib/plan-builder/plan-lead");
  const money = await import("../lib/plan-builder/plan-money");

  let seed = 20_261_226;
  // mulberry32 — 곱이 2^53 을 넘는 셈은 끝자리가 잘려 금세 되풀이됐다(같은 사업을 여러 번 세었다). 서로 다른 사업 수를 끝에서 센다
  const random = () => { seed = (seed + 0x6d2b79f5) | 0; let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed); mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed; return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296; }, pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  type Saved = Awaited<ReturnType<typeof saveIntakeCommand>>;
  const open = async (business: string, steps: Step[] = []) => {
    const owner = randomUUID();
    let saved: Saved = await saveIntakeCommand(owner, { action: "start", mode: "startup", revision: 0, requestId: randomUUID() });
    const answer = async (questionId: string, value: string | number) => { saved = await saveIntakeCommand(owner, { action: "answer", questionId, value, planId: saved.plan.id, revision: saved.snapshot!.coach.revision, requestId: randomUUID() }); };
    await answer("business", business);
    const idOf = (key: string) => (key === "budget" || key === "price" ? key : intakeQuestions(readIntake(saved.plan.answers)!, readCoach(saved.plan.answers)!).find(question => question.fieldKey === key)!.id);
    for (const [key, value] of steps) await answer(idOf(key), value);
    const intake = readIntake(saved.plan.answers)!, cash = intakeCashflow(saved.plan, readCoach(saved.plan.answers)!);
    const view = (site: SiteCost | null) => { const verdict = money.planVerdict(cash!.flow, site); return { verdict, text: money.conclusion(cash!.flow, cash!.rebuild, verdict, site), facts: money.moneyFacts(cash!.flow, cash!.rebuild, verdict, site) }; };
    return { cash, view, capacity: String(intake.answers[idOf("capacity")]?.value ?? ""), cost: intake.answers[idOf("cost")]?.value };
  };
  /** '1억 5,800만 원' → 158000000 */
  const won = (text: string) => { const part = (unit: string) => Number(text.match(new RegExp(`([\\d,]+)${unit}`))?.[1].replace(/,/g, "") ?? 0); return part("억") * 100_000_000 + part("만") * 10_000; };

  const different = new Set<string>(), seen: Record<string, number> = {}, count = (kind: string) => { seen[kind] = (seen[kind] ?? 0) + 1; };
  for (let at = 0; at < PLANS; at++) {
    const fixed = FIXED[at], business = fixed ? fixed[0] : pick(BUSINESSES), first = await open(business);
    assert.ok(first.cash, business);
    const guess = first.cash.flow.monthlyFixedCost, unit = first.capacity.match(/[\d,]+\s*(\S+)$/)![1], period = first.capacity.match(/\/ (하루|일주일|한 달)/)![1], volume = Number(first.capacity.match(/([\d,]+)\s*\S+$/)![1].replace(/,/g, ""));
    const many = (share: number) => `${period} ${Math.max(1, Math.round(volume * share))}${unit}`;
    const steps: Step[] = fixed ? [...fixed[1]] : [], some = (share: number) => !fixed && random() < share;
    if (some(0.93)) steps.push(["budget", pick([0, 3_000_000, 7_000_000, 10_000_000, 15_000_000, 20_000_000, 25_000_000, 30_000_000, 50_000_000, 100_000_000])]);
    if (some(0.3)) steps.push(["cost", pick([300_000, 800_000, 1_500_000, 2_000_000, 3_000_000, 4_500_000, 8_000_000])]);
    if (some(0.35)) steps.push(["price", Math.round(first.cash.flow.unitPrice * pick([0.5, 0.7, 0.85, 1.3, 2]) / 100) * 100]);
    if (some(0.15)) steps.push(["unitCost", Math.round(first.cash.flow.unitPrice * pick([0.05, 0.2, 0.45]) / 100) * 100]);
    if (some(0.35)) steps.push(["capacity", `${pick(["대표자 혼자", "동업자·가족과 함께", "직원·아르바이트 1~2명", "프리랜서·외주와 함께"])} / ${many(pick([0.2, 0.6, 1, 1.5]))}`]);
    if (some(0.35)) steps.push(["goal", many(pick([0.1, 0.3, 0.6, 1.2]))]);
    const plan = await open(business, steps); if (!plan.cash) { count("셈 없음"); continue; }
    const { flow, rebuild } = plan.cash, site = fixed ? fixed[2] : flow.shape.premises && !flow.online ? pick([null, ...SITES]) : null, { verdict, text, facts } = plan.view(site);
    const name = `${business} · ${JSON.stringify(steps)} · 자리 ${site ? `${site.deposit}/${site.rent}` : "모름"}`, stated = (key: Step[0]) => steps.some(step => step[0] === key);
    count(verdict.kind); different.add(name);

    const follow = async (kind: string, more: Step[], place: SiteCost | null) => {
      count(kind); const after = (await open(business, [...steps, ...more])).view(place);
      assert.equal(after.verdict.kind, "go", `${name}\n${text}\n그대로 답하면(${kind} ${JSON.stringify(more)}): ${after.text}`);
    };
    if (verdict.kind === "change") {
      const way = money.wayForward(flow, rebuild, site), within = (deposit: number): SiteCost => ({ deposit, rent: null, area: "우리 동네" });
      if (way?.place != null) { await follow("자리", [], within(way.place)); if (way.rich) await follow("자리 예산", [["budget", way.rich.budget!]], site); }
      else if (way) {
        const more: Step[] = [], told = /월 고정비를/.test(way.label), cost = way.next.monthlyFixedCost;
        if (way.next.budget !== flow.budget) more.push(["budget", way.next.budget!]);
        if (told) more.push(["cost", cost]);
        if (way.next.unitPrice !== flow.unitPrice) more.push(["price", way.next.unitPrice]);
        // 말한 대로만 답한 뒤의 월 고정비가 결론이 말한 값이다
        assert.equal((await open(business, [...steps, ...more])).cash!.flow.monthlyFixedCost, cost, `${name}: ${text}`);
        if (!told && cost !== flow.monthlyFixedCost) { count("크기도 함께"); assert.ok(cost > flow.monthlyFixedCost && text.includes(`그때 월 고정비는 ${money.man(cost)}까지 쓸 수 있습니다`), `${name}: 월 고정비도 바뀌는데 말하지 않았다 — ${text}`); }
        await follow(`길 ${more.map(step => step[0]).join("+")}`, more, site);
      }
      const goal = way ? null : text.match(/목표를 한 달 ([\d,]+\S+?)(?:으로|로) 올리면/);
      if (goal) await follow("목표", [["goal", `한 달 ${goal[1]}`]], site);
      const size = text.match(/이 예산에 맞는 크기는 월 고정비를 모두 ([^.]+?) 안으로(?:, 보증금과 권리금은 더해서 ([^.]+?) 안으로)?/);
      if (size) { assert.ok(won(size[1]) < flow.monthlyFixedCost, `${name}: 이미 그 크기다 — ${text}`); await follow("맞는 크기", [["cost", won(size[1])]], size[2] ? within(won(size[2])) : site); }
      const need = text.match(/크기로 하려면 준비 예산이 모두 ([^.]+?)은 있어야/);
      if (need) await follow("필요한 예산", [["budget", won(need[1])]], site);
      const least = text.match(/월 고정비를 ([^.]+?)까지 줄여 작게 시작해도 준비 예산이 모두 ([^.]+?)은 있어야/);
      if (least) {
        const goal = text.match(/목표도 한 달 ([\d,]+\S+?) 이상으로 올려/), other = text.match(/그 돈으로는 (?:보증금과 권리금을 더해 ([^.]+?) 안쪽이고 )?월세까지 모두 합쳐 매달 ([^.]+?) 안에 드는 자리를 찾아야 합니다/), here = text.match(/찾은 자리에서 그 크기로 시작하려면 모두 ([^.]+?)이 있어야 합니다/);
        const small = (budget: string): Step[] => [["budget", won(budget)], ["cost", won(least[1])], ...(goal ? [["goal", `한 달 ${goal[1]}`] as Step] : [])];
        if (other) assert.equal(won(other[2]), won(least[1]), name);
        await follow(other ? "가장 작게 다른 자리" : site ? "가장 작게 찾은 자리" : "가장 작게", small(least[2]), other ? { ...within(other[1] ? won(other[1]) : site!.deposit + (site!.premium ?? 0)), rent: won(least[1]) - 10_000 } : site);
        if (here) await follow("가장 작게 찾은 자리 예산", small(here[1]), site);
        if (goal) count("가장 작게 목표");
      }
      const last = text.match(/문을 열기 전에 알았으니, (.+?) 것이 먼저입니다/)?.[1];
      if (last) {
        count("끝 문장"); const short = !!flow.capacity && flow.breakEven > flow.capacity.volume, free = { ...flow, goal: null };
        if (size) assert.match(last, /크기를 줄인 계획/, `${name}: ${text}`);
        else if (short) assert.match(last, /가격과 한 달에 팔 수 있는 양/, `${name}: ${text}`);
        else if (site && site.rent! >= flow.monthlyFixedCost) assert.match(last, /월세가 월 고정비 안에 드는 자리/, `${name}: ${text}`);
        else if (site && !money.wouldWork(free, free, site)) assert.match(last, /드는 돈이 더 적은 자리/, `${name}: ${text}`);
        else assert.match(last, /가격과 한 달에 팔 수 있는 양/, `${name}: ${text}`);
      }
    } else if (site && flow.budget != null) assert.ok(site.rent! < flow.monthlyFixedCost, `${name}: 월세가 월 고정비를 넘는데 된다고 했다 — ${text}`);

    // 사람을 쓴다고 손님이 말했으면 예산을 늘려도 우리 짐작을 줄여 세지 않는다
    if (stated("capacity") && !stated("cost") && flow.budget != null && paysPeople(plan.capacity)) { count("사람을 쓴다고 함"); assert.equal(rebuild({ budgetAdd: 1_000_000 })!.monthlyFixedCost, guess, name); }
    const lowered = !stated("cost") && flow.monthlyFixedCost < guess, says = /처음 어림한 크기/, card = planLead(text);
    if (lowered) count("줄임");
    assert.equal(says.test(text), lowered, `${name}: ${text}`); if (card) assert.equal(says.test(card.detail), lowered, `${name}: ${card.detail}`);
    if (!stated("capacity") && flow.monthlyFixedCost < guess) assert.doesNotMatch(plan.capacity, /^(?:직원|프리랜서|필요할)/, `${name}: 줄인 돈으로 사람까지 둔다`);
    assert.doesNotMatch(facts, /-\d[\d,]*(?:만|억|원)/, `${name}: 음수 금액`);
    if (/직원 없이/.test(facts)) assert.match(plan.capacity, /^(?:대표자 혼자|동업자)/, name);

    const before: Step[] = stated("budget") ? Array.from({ length: Math.floor(random() * 3) }, (): Step => ["budget", pick([1_000_000, 12_000_000, 20_000_000, 80_000_000])]) : [];
    const mixed = [...before, ...steps.slice().sort(() => random() - 0.5)], other = await open(business, mixed);
    assert.deepEqual([other.cost, other.capacity, other.view(site).text], [plan.cost, plan.capacity, text], `${name}: 차례를 바꾸니(${JSON.stringify(mixed)}) 달라졌다`);
  }
  console.info = info;
  for (const kind of ["go", "change", "자리", "자리 예산", "길 cost", "길 price", "길 cost+price", "목표", "맞는 크기", "필요한 예산", "가장 작게", "가장 작게 다른 자리", "가장 작게 찾은 자리 예산", "가장 작게 목표", "크기도 함께", "사람을 쓴다고 함", "끝 문장", "줄임"]) assert.ok(seen[kind] > 0, `${kind}: 시험에 그런 사업이 없다 ${JSON.stringify(seen)}`);
  assert.ok(different.size > PLANS * 0.9, `서로 다른 사업이 ${different.size}가지뿐이다`);
  console.log(`rule-advice-holds: 서로 다른 ${different.size}가지 ${JSON.stringify(seen)} ok`);
}
main().catch(error => { console.error(error); process.exit(1); });
