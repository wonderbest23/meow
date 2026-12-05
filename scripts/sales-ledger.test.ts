import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";

/*
 * 운영 개선 — 매출 기록 → 달마다 비교 → 할 일 제안(2026-12-05 사장님 승인). 실제 AI 0원.
 * 뼈대: AI 는 손님 문장을 칸(달 · 매출 · 비용 이름 · 금액 '말한 그대로')으로 읽기만 하고, 모든 숫자(합계 · 남은 돈 · 비율 · 늘고 준 폭)는 코드가 저장된 줄에서 계산한다.
 *       제안은 계산된 숫자로 움직이는 코드 규칙 표(lib/sales/advice.ts)에서만 나온다.
 * 일반 규칙(이 시험이 PR 마다 지킨다):
 *   R1 화면에 보이는 숫자는 모두 저장된 줄에서 코드가 계산한 값이다 — 시험이 저장소에서 다시 읽은 줄로 따로 계산한 값의 글자 말고는 카드 · 장부 · 한 줄에 숫자가 없다
 *   R2 합계가 왕복한다 — 비용 합 = 비용 칸들의 합 · 매출 − 비용 = 남은 돈 · 지난달 + 늘고 준 폭 = 이번 달 · 금액 글 → 원 → 글이 같다 · 저장 → 읽기 → 같은 줄
 *   R3 AI 가 넘기는 칸에는 계산한 값의 자리(합계 · 남은 돈 · 비율 · 바뀐 폭)가 없고, 금액은 손님 말에 그대로 있는 글만 받는다(AI 가 더하거나 뺀 수는 거절)
 *   R4 제안은 규칙 표에서만 · 2~3개 · 숫자 조건대로(남는 비율 하락 · 비용 비율 상승 · 석 달 연속 감소 · 적자 …)
 *   R5 기본 꺼짐 — 운영자 + TALK_SALES_ENABLED=1 + 결과물 스위치(장부가 미니앱이라서). 꺼져 있으면 지침 · 도구가 글자까지 지금 그대로
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** 정해진 씨앗의 난수 — 시험이 매번 같은 장부를 만든다 */
function seeded(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x1_0000_0000; }; }

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.SYNTHETIC_TALK_DELAY_MS = "0";
  await import("./synthetic-e2e/fake-anthropic.mjs" as string);
  const ledger = await import("../lib/sales/ledger");
  const { salesAdvice, SALES_ADVICE_RULES } = await import("../lib/sales/advice");
  const { salesCard, ledgerView, salesSay } = await import("../lib/sales/view");
  const { salesTools, SALES_STATE } = await import("../lib/sales/tool");
  const { findLedger } = await import("../lib/sales/store");
  const { salesOpen, TALK_SALES_ENABLED_ENV } = await import("../lib/sales/config");
  const { LEDGER_HTML, isLedgerHtml, LEDGER_TITLE } = await import("../lib/sales/miniapp-html");
  const { MemoryArtifactStore } = await import("../lib/artifacts/store");
  const { makeMiniapp } = await import("../lib/artifacts/service");
  const { fakeArtifactAuthor } = await import("../lib/artifacts/author");
  const { parseWonAmount } = await import("../lib/plan-builder/answer-number");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { talkSystemPrompt } = await import("../lib/talk/prompt");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { streamToolTurn } = await import("../lib/llm/tool-turn");
  const { talkModel, TALK_USAGE_KIND } = await import("../lib/talk/config");
  const { cleanTalkCard, talkHistory } = await import("../lib/talk/storage");
  type Tool = ReturnType<typeof salesTools>[number];
  type SalesCardT = Extract<TalkCard, { kind: "sales" }>;

  const NOW = new Date("2026-12-05T03:00:00Z");
  /** 도구를 한 번 부른다 — /api/talk 와 같은 모양의 문맥(손님 말 = 근거) */
  async function call(tool: Tool, store: InstanceType<typeof MemoryArtifactStore>, ownerHash: string, planId: string | null, said: string[], input: Record<string, unknown>, now = NOW) {
    const events: TalkEvent[] = [];
    const turn = { say: [] as string[], question: "", cards: 0 };
    const context = { ownerHash, planId, said, store: {} as never, remoteAvailable: false, now: () => now, emit: (event: TalkEvent) => events.push(event), turn };
    const out = await tool.run!(context as never, input, `call-${randomUUID()}`);
    const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
    return { out: out as Record<string, unknown>, cards, say: turn.say };
  }
  const toolsOf = (store: InstanceType<typeof MemoryArtifactStore>) => { const list = salesTools({ store }); return { record: list.find((tool) => tool.name === "record_sales")!, show: list.find((tool) => tool.name === "show_sales")! }; };
  /** 저장소에서 장부 줄을 다시 읽는다(화면 · 카드가 아니라 저장된 값) */
  async function storedRows(store: InstanceType<typeof MemoryArtifactStore>, ownerHash: string, planId: string | null) {
    const found = await findLedger(store, ownerHash, planId);
    assert.ok(found, "장부 미니앱이 저장소에 있다");
    const state = await store.readState(ownerHash, found.id);
    return { id: found.id, rows: ledger.cleanSalesRows(JSON.parse(state!.state[SALES_STATE.rows] ?? "[]")), view: JSON.parse(state!.state[SALES_STATE.view] ?? "null") };
  }

  /* ── 시험이 따로 하는 계산 — 제품 코드의 계산 함수를 쓰지 않는다(R1 · R2 의 기준) ── */
  type Row = { month: string; revenue: number | null; costs: { name: string; amount: number }[] };
  const pct = (part: number, whole: number) => Math.round((part * 100) / whole);
  const tokens = (text: string) => text.match(/\d[\d,]*/g) ?? [];
  /** 그 장부에서 보일 수 있는 숫자 글자 전부 — 저장된 줄에서 시험이 직접 계산해 같은 서식(formatWon)으로 쓴 글의 숫자 */
  function expectedTokens(rows: Row[]) {
    const allowed = new Set<string>();
    const add = (text: string) => tokens(text).forEach((token) => allowed.add(token));
    const won = (value: number) => add(ledger.formatWon(Math.abs(value)));
    const sorted = [...rows].sort((a, b) => a.month.localeCompare(b.month));
    const figures = sorted.map((row) => {
      const cost = row.costs.reduce((sum, item) => sum + item.amount, 0);
      const profit = row.revenue === null ? null : row.revenue - cost;
      const margin = row.revenue && profit !== null ? pct(profit, row.revenue) : null;
      const costRatio = row.revenue ? pct(cost, row.revenue) : null;
      return { ...row, cost, profit, margin, costRatio };
    });
    figures.forEach((now, index) => {
      const [year, month] = now.month.split("-");
      add(year); add(String(Number(month)));
      if (now.revenue !== null) won(now.revenue);
      won(now.cost); if (now.profit !== null) won(now.profit);
      if (now.margin !== null) add(String(Math.abs(now.margin)));
      if (now.costRatio !== null) add(String(now.costRatio));
      for (const item of now.costs) { won(item.amount); if (now.revenue) add(String(pct(item.amount, now.revenue))); }
      const prev = figures[index - 1];
      if (!prev) return;
      if (now.revenue !== null && prev.revenue !== null) { won(now.revenue - prev.revenue); if (prev.revenue) add(String(Math.abs(pct(now.revenue - prev.revenue, prev.revenue)))); }
      won(now.cost - prev.cost); if (prev.cost) add(String(Math.abs(pct(now.cost - prev.cost, prev.cost))));
      if (now.profit !== null && prev.profit !== null) won(now.profit - prev.profit);
      if (now.margin !== null && prev.margin !== null) add(String(Math.abs(now.margin - prev.margin)));
      if (now.costRatio !== null && prev.costRatio !== null) add(String(Math.abs(now.costRatio - prev.costRatio)));
      for (const item of now.costs) {
        const before = prev.costs.find((other) => other.name === item.name);
        if (!before) continue;
        won(item.amount - before.amount); if (before.amount) add(String(Math.abs(pct(item.amount - before.amount, before.amount))));
        if (now.revenue && prev.revenue) add(String(Math.abs(pct(item.amount, now.revenue) - pct(before.amount, prev.revenue))));
      }
      // 연속 감소 달 수(바로 앞 달끼리 매출이 줄어든 횟수)
      let streak = 0;
      for (let at = index; at > 0; at--) { const a = figures[at], b = figures[at - 1]; if (a.revenue === null || b.revenue === null || a.revenue >= b.revenue || ledger.monthGap(b.month, a.month) !== 1) break; streak += 1; }
      if (streak) add(String(streak));
      if (streak >= 2) { const first = figures[index - streak]; if (first.revenue !== null) won(first.revenue); }
    });
    return { allowed, figures };
  }
  const cardTexts = (card: SalesCardT) => [card.title, card.line, ...card.rows.flatMap((row) => [row.label, row.value, row.change ?? ""]), ...card.advice];
  const viewTexts = (view: unknown) => JSON.stringify(view).match(/"(?:[^"\\]|\\.)*"/g)?.map((text) => JSON.parse(text) as string).filter((text) => !/^[a-z][A-Za-z]*$/.test(text) && !/^\d{4}-\d{2}$/.test(text)) ?? [];

  await rule("R5 스위치 — 운영자 + TALK_SALES_ENABLED=1 + 결과물 스위치일 때만, 기본 꺼짐", () => {
    assert.equal(TALK_SALES_ENABLED_ENV, "TALK_SALES_ENABLED");
    assert.equal(salesOpen(true, {}), false, "기본 꺼짐");
    assert.equal(salesOpen(true, { TALK_SALES_ENABLED: "1" }), false, "장부가 미니앱이라 결과물 스위치도 켜져야 한다");
    assert.equal(salesOpen(false, { TALK_SALES_ENABLED: "1", TALK_ARTIFACTS_ENABLED: "1" }), false, "운영자만");
    assert.equal(salesOpen(true, { TALK_SALES_ENABLED: "yes", TALK_ARTIFACTS_ENABLED: "1" }), false, "1 만");
    assert.equal(salesOpen(true, { TALK_SALES_ENABLED: "1", TALK_ARTIFACTS_ENABLED: "1" }), true);
    // 꺼져 있으면 지침 · 도구 표가 지금 그대로 — 기본 도구 표에 매출 도구가 없다
    assert.ok(!TALK_TOOLS.some((tool) => tool.name === "record_sales" || tool.name === "show_sales"), "기본 도구 표에 없다");
    assert.ok(!/record_sales/.test(talkSystemPrompt()), "기본 지침에 없다");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /salesOpen\(agentDeps\.isOperator\(identity\.email\)\)/, "/api/talk 이 운영자 판별과 함께 스위치를 본다");
    assert.match(route, /salesTools\(/);
    assert.ok(!/TALK_SALES_ENABLED/.test(read("wrangler.jsonc")), "운영 설정에는 켜지 않는다");
  });

  await rule("R3 AI 가 넘기는 칸 — 달 · 매출 · 비용(이름 · 금액)만, 금액은 '말한 그대로' 글, 계산 값 칸 없음", () => {
    const { record, show } = toolsOf(new MemoryArtifactStore());
    const schema = record.input_schema as { properties: Record<string, { type: string; items?: { properties: Record<string, { type: string }> } }>; required?: string[] };
    assert.deepEqual(Object.keys(schema.properties).sort(), ["costs", "month", "revenue"]);
    assert.equal(schema.properties.revenue.type, "string", "매출은 손님이 말한 글 그대로");
    assert.deepEqual(Object.keys(schema.properties.costs.items!.properties).sort(), ["amount", "name"]);
    assert.equal(schema.properties.costs.items!.properties.amount.type, "string", "비용 금액도 말한 글 그대로");
    const words = JSON.stringify([record.input_schema, show.input_schema]);
    assert.ok(!/"(total|sum|profit|margin|ratio|percent|change|delta|difference)"/i.test(words), "계산 값의 자리가 없다");
    assert.match(record.description, /never (add|calculate)/i, "AI 에게 계산하지 말라고 적었다");
  });

  await rule("R2 금액 글 → 원 → 글 왕복 (formatWon · parseWonAmount)", () => {
    const random = seeded(7);
    const values = [0, 1, 999, 1_000, 9_999, 10_000, 15_000, 8_200_000, 8_205_000, 3_100_000, 100_000_000, 123_456_789, 1_000_000_000, 99_990_000];
    for (let index = 0; index < 400; index++) values.push(Math.floor(random() * 2_000_000_000));
    for (const value of values) {
      const text = ledger.formatWon(value);
      assert.equal(parseWonAmount(text), value, `${value} → ${text}`);
      assert.match(text, /원$/);
    }
    assert.equal(ledger.formatWon(8_200_000), "820만 원");
    assert.equal(ledger.formatWon(123_450_000), "1억 2,345만 원");
    assert.equal(ledger.formatWon(8_205_000), "820만 5,000원");
  });

  await rule("R3 근거 — 손님 말에 없는 금액(AI 가 더하거나 뺀 수)은 저장하지 않는다", async () => {
    const store = new MemoryArtifactStore(), { record } = toolsOf(store), owner = `sales-${randomUUID()}`;
    const said = ["이번 달 매출 820만 원, 재료비 310만 원이에요"];
    const bad = await call(record, store, owner, "plan-1", said, { month: "this_month", revenue: "820만 원", costs: [{ name: "남은 돈", amount: "510만 원" }] });
    assert.ok(bad.out.error, "510만 원은 손님이 말하지 않았다 — 거절");
    assert.equal(bad.cards.length, 0);
    assert.equal(await findLedger(store, owner, "plan-1"), null, "아무것도 저장하지 않았다");
    const notMoney = await call(record, store, owner, "plan-1", ["이번 달 매출 좀 괜찮았어요"], { month: "this_month", revenue: "괜찮았어요" });
    assert.ok(notMoney.out.error, "금액이 아닌 글은 거절");
    const future = await call(record, store, owner, "plan-1", ["내년 1월 매출 100만 원"], { month: "2027-01", revenue: "100만 원" });
    assert.ok(future.out.error, "아직 오지 않은 달은 거절");
    const ok = await call(record, store, owner, "plan-1", said, { month: "this_month", revenue: "820만원", costs: [{ name: "재료비", amount: "310만 원" }] });
    assert.equal(ok.out.status, "recorded", JSON.stringify(ok.out));
    const { rows } = await storedRows(store, owner, "plan-1");
    assert.deepEqual(rows.map((row) => ({ month: row.month, revenue: row.revenue, costs: row.costs })), [{ month: "2026-12", revenue: 8_200_000, costs: [{ name: "재료비", amount: 3_100_000 }] }]);
  });

  await rule("R1 · R2 무작위 장부 300개 — 카드 · 장부 · 한 줄의 숫자는 모두 저장된 줄에서 계산한 값, 합계 왕복", async () => {
    const random = seeded(20261205);
    const NAMES = ["재료비", "월세", "인건비", "배달 수수료", "관리비", "광고비", "포장재"];
    for (let round = 0; round < 300; round++) {
      const store = new MemoryArtifactStore(), { record, show } = toolsOf(store), owner = `sales-${round}`, planId = `plan-${round}`;
      const months = 1 + Math.floor(random() * 6);
      const startMonth = 1 + Math.floor(random() * 6);
      const expected: Row[] = [];
      let lastCard: SalesCardT | null = null;
      let monthNo = startMonth - 1;
      for (let step = 0; step < months; step++) {
        // 가끔 달을 건너뛴다(지난 기록이 바로 앞 달이 아닐 때 '지난달' 이라고 하지 않아야 한다)
        monthNo += step > 0 && random() < 0.15 ? 2 : 1;
        if (monthNo > 11) break;
        const month = `2026-${String(monthNo).padStart(2, "0")}`;
        const unit = random() < 0.7 ? 10_000 : 1_000;
        const revenue = random() < 0.08 ? null : Math.floor(random() * 3_000) * unit;
        const count = Math.floor(random() * 4);
        const costs = [...new Set(Array.from({ length: count }, () => NAMES[Math.floor(random() * NAMES.length)]))].map((name) => ({ name, amount: Math.floor(random() * (revenue ? revenue / unit : 800) * 0.6) * unit }));
        if (revenue === null && !costs.length) continue;
        // 손님 말 — 금액은 여러 꼴로(820만 원 · 8,200,000원)
        const say = (value: number) => (random() < 0.5 ? ledger.formatWon(value) : `${value.toLocaleString("en-US")}원`);
        const revenueText = revenue === null ? null : say(revenue);
        const costTexts = costs.map((item) => ({ name: item.name, amount: say(item.amount) }));
        const sentence = `${monthNo}월 ${revenueText ? `매출 ${revenueText}` : ""} ${costTexts.map((item) => `${item.name} ${item.amount}`).join(", ")}`;
        const result = await call(record, store, owner, planId, [sentence], { month, ...(revenueText ? { revenue: revenueText } : {}), ...(costTexts.length ? { costs: costTexts } : {}) });
        assert.equal(result.out.status, "recorded", `${sentence} → ${JSON.stringify(result.out)}`);
        expected.push({ month, revenue, costs });
        lastCard = result.cards.find((card): card is SalesCardT => card.kind === "sales") ?? null;
        assert.ok(lastCard, "기록하면 카드 한 장");
        // 저장소에서 다시 읽은 줄 = 넣은 값(저장 → 읽기 왕복)
        const stored = await storedRows(store, owner, planId);
        assert.deepEqual(stored.rows.map((row) => ({ month: row.month, revenue: row.revenue, costs: row.costs })), expected.map((row) => ({ month: row.month, revenue: row.revenue, costs: row.costs })), "저장된 줄이 넣은 값과 같다");
        // 카드 · 장부는 저장된 줄에서 다시 만든 것과 글자까지 같다(화면 숫자가 저장된 줄에서 나온다)
        assert.deepEqual(lastCard, salesCard(stored.rows, month, lastCard.id, stored.id), "카드 = 저장된 줄로 다시 만든 카드");
        assert.deepEqual(stored.view, ledgerView(stored.rows), "장부 화면 자료 = 저장된 줄로 다시 만든 것");
        // R1 — 보이는 숫자 글자는 시험이 따로 계산한 값의 글자뿐
        const { allowed, figures } = expectedTokens(expected);
        for (const text of [...cardTexts(lastCard), ...result.say, ...viewTexts(stored.view)]) for (const token of tokens(text)) assert.ok(allowed.has(token), `계산하지 않은 숫자 '${token}' — "${text}"`);
        // R2 — 카드의 금액은 시험이 따로 더하고 뺀 값과 같다
        const now = figures.find((row) => row.month === month)!;
        const rowOf = (label: string) => lastCard!.rows.find((row) => row.label === label);
        if (now.revenue !== null) assert.equal(parseWonAmount(rowOf("매출")!.value), now.revenue, "매출");
        assert.equal(parseWonAmount(rowOf("비용")!.value), now.cost, "비용 합 = 비용 칸들의 합");
        if (now.profit !== null) { const left = rowOf(now.profit < 0 ? "손해" : "남은 돈")!; assert.equal(parseWonAmount(left.value), Math.abs(now.profit), "매출 − 비용 = 남은 돈"); }
        if (now.margin !== null && now.profit! >= 0) assert.equal(rowOf("남는 비율")!.value, `${now.margin}%`);
        // 늘고 준 폭: 앞 기록 + 폭 = 이번 달
        const prev = figures[figures.indexOf(now) - 1];
        const change = rowOf("매출")?.change;
        if (prev && now.revenue !== null && prev.revenue !== null && prev.revenue > 0 && change) {
          const sign = change.startsWith("↑") ? 1 : change.startsWith("↓") ? -1 : 0;
          assert.equal(sign * Number(change.replace(/[^\d]/g, "")) || 0, pct(now.revenue - prev.revenue, prev.revenue) || 0, `매출 바뀐 비율 ${change} (${prev.revenue} → ${now.revenue})`);
        }
        assert.ok(lastCard.advice.length >= 2 && lastCard.advice.length <= 3, "제안 2~3개");
      }
      // 보기 도구도 같은 저장 줄로 같은 카드를 낸다
      if (lastCard) {
        const shown = await call(show, store, owner, planId, ["지난달이랑 비교해 줘"], {});
        const card = shown.cards.find((item): item is SalesCardT => item.kind === "sales")!;
        assert.deepEqual({ ...card, id: lastCard.id }, lastCard, "다시 보기 = 같은 카드");
        // 총합 왕복 — 모든 달 매출의 합이 넣은 값의 합과 같다
        const stored = await storedRows(store, owner, planId);
        assert.equal(stored.rows.reduce((sum, row) => sum + (row.revenue ?? 0), 0), expected.reduce((sum, row) => sum + (row.revenue ?? 0), 0));
        assert.equal(stored.view.months.length, expected.length);
      }
    }
  });

  await rule("R2 같은 달을 다시 말하면 바뀐 칸만 덮는다(비용 이름별) · 매출만 · 비용만도 된다", async () => {
    const store = new MemoryArtifactStore(), { record } = toolsOf(store), owner = `sales-${randomUUID()}`;
    await call(record, store, owner, null, ["11월 매출 820만 원, 재료비 310만 원"], { month: "2026-11", revenue: "820만 원", costs: [{ name: "재료비", amount: "310만 원" }] });
    await call(record, store, owner, null, ["11월 월세 150만 원도 있어요"], { month: "2026-11", costs: [{ name: "월세", amount: "150만 원" }] });
    await call(record, store, owner, null, ["아 11월 재료비는 290만 원이었어요"], { month: "2026-11", costs: [{ name: "재료비", amount: "290만 원" }] });
    const { rows } = await storedRows(store, owner, null);
    assert.deepEqual(rows.map((row) => ({ revenue: row.revenue, costs: row.costs })), [{ revenue: 8_200_000, costs: [{ name: "재료비", amount: 2_900_000 }, { name: "월세", amount: 1_500_000 }] }]);
    const card = salesCard(rows, "2026-11", "c", "a");
    assert.equal(card.rows.find((row) => row.label === "비용")!.value, "440만 원");
    assert.equal(card.rows.find((row) => row.label === "남은 돈")!.value, "380만 원");
    assert.equal(card.rows.find((row) => row.label === "남는 비율")!.value, "46%");
  });

  /** 저장된 줄 꼴로 장부를 만든다(제안 규칙 시험용) */
  const book = (...months: Array<[string, number | null, Record<string, number>]>) => ledger.cleanSalesRows(months.map(([month, revenue, costs]) => ({ month, revenue, costs: Object.entries(costs).map(([name, amount]) => ({ name, amount })), at: NOW.toISOString() })));
  const idsOf = (rows: ReturnType<typeof book>, month: string) => salesAdvice(ledger.salesSnapshot(rows, month)).map((item) => item.id);

  await rule("R4 제안 규칙 표 — 숫자 조건대로 2~3개, 규칙 표 밖의 제안 없음", () => {
    const ids = new Set(SALES_ADVICE_RULES.map((item) => item.id));
    assert.equal(ids.size, SALES_ADVICE_RULES.length, "규칙 이름이 겹치지 않는다");
    for (const need of ["loss", "revenue_down_streak", "margin_drop", "cost_item_jump", "cost_ratio_up", "first_month", "no_costs"]) assert.ok(ids.has(need), `규칙 ${need}`);
    // 남는 비율 하락: 28% → 18%
    assert.ok(idsOf(book(["2026-10", 1000_0000, { 재료비: 400_0000, 월세: 320_0000 }], ["2026-11", 1000_0000, { 재료비: 500_0000, 월세: 320_0000 }]), "2026-11").includes("margin_drop"));
    // 비용 비율 상승: 재료비 비율 30% → 40%
    assert.ok(idsOf(book(["2026-10", 1000_0000, { 재료비: 300_0000 }], ["2026-11", 1000_0000, { 재료비: 400_0000 }]), "2026-11").includes("cost_ratio_up"));
    // 석 달 연속 감소
    const down = book(["2026-08", 1000_0000, { 재료비: 300_0000 }], ["2026-09", 900_0000, { 재료비: 300_0000 }], ["2026-10", 850_0000, { 재료비: 300_0000 }], ["2026-11", 800_0000, { 재료비: 300_0000 }]);
    assert.equal(idsOf(down, "2026-11")[0], "revenue_down_streak", "석 달 연속 감소가 맨 앞");
    assert.ok(!idsOf(down, "2026-10").includes("revenue_down_streak"), "두 번 줄었으면 아직 아니다");
    // 달을 건너뛰면 연속이 아니다
    assert.ok(!idsOf(book(["2026-06", 1000_0000, {}], ["2026-08", 900_0000, {}], ["2026-09", 850_0000, {}], ["2026-10", 800_0000, {}]), "2026-10").includes("revenue_down_streak"));
    // 적자
    assert.equal(idsOf(book(["2026-11", 500_0000, { 재료비: 400_0000, 월세: 200_0000 }]), "2026-11")[0], "loss");
    // 처음 달 · 비용 없음
    const first = idsOf(book(["2026-11", 500_0000, {}]), "2026-11");
    assert.ok(first.includes("first_month") && first.includes("no_costs"));
    // 언제나 2~3개
    const random = seeded(3);
    for (let index = 0; index < 300; index++) {
      const rows = book(...Array.from({ length: 1 + Math.floor(random() * 5) }, (_, at): [string, number | null, Record<string, number>] => [`2026-${String(at + 1).padStart(2, "0")}`, Math.floor(random() * 2000) * 10_000, random() < 0.3 ? {} : { 재료비: Math.floor(random() * 900) * 10_000, 월세: Math.floor(random() * 300) * 10_000 }]));
      const advice = salesAdvice(ledger.salesSnapshot(rows, rows.at(-1)!.month));
      assert.ok(advice.length >= 2 && advice.length <= 3, `제안 ${advice.length}개`);
      for (const item of advice) assert.ok(ids.has(item.id), "규칙 표의 것만");
    }
    // 카드의 제안은 규칙 표에서만 — 카드를 만드는 곳이 규칙 표 함수를 부르고, 제안 문장을 따로 쓰지 않는다
    const view = code(read("lib/sales/view.ts"));
    assert.match(view, /salesAdvice\(/, "카드는 규칙 표의 제안을 싣는다");
    assert.ok(!/봐요|드려요|하세요/.test(view), "view.ts 에 제안 문장을 쓰지 않는다");
  });

  await rule("장부 미니앱 — 코드가 만든 틀, 화면 안에서 계산하지 않음, 다른 미니앱 만들기로 덮어쓰지 못함", async () => {
    assert.ok(isLedgerHtml(LEDGER_HTML));
    const script = (LEDGER_HTML.match(/<script>([\s\S]*?)<\/script>/) ?? [])[1] ?? "";
    assert.ok(script.includes(SALES_STATE.view), "저장된 화면 자료(코드가 계산한 것)를 그린다");
    for (const banned of ["Number(", "parseInt", "parseFloat", "reduce(", "Math.", "toLocaleString"]) assert.ok(!script.includes(banned), `미니앱 안에서 숫자를 계산하지 않는다(${banned})`);
    assert.ok(!/fetch|XMLHttpRequest|https?:\/\//.test(LEDGER_HTML), "바깥으로 나가지 않는다");
    assert.ok(!/setItem/.test(script), "미니앱은 장부를 고쳐 쓰지 않는다(기록은 대화로만)");
    const store = new MemoryArtifactStore(), { record } = toolsOf(store), owner = `sales-${randomUUID()}`;
    await call(record, store, owner, "p", ["11월 매출 300만 원"], { month: "2026-11", revenue: "300만 원" });
    const found = await findLedger(store, owner, "p");
    assert.equal(found!.title, LEDGER_TITLE);
    const rewrite = await makeMiniapp({ store, author: fakeArtifactAuthor, image: null }, { ownerHash: owner, planId: "p", title: "매출 장부", brief: "색을 바꿔 줘", artifactId: found!.id });
    assert.equal(rewrite.ok, false, "장부 미니앱은 AI 가 다시 쓰지 못한다(숫자가 코드 밖으로 나가지 않게)");
    // 사업마다 따로
    await call(record, store, owner, "q", ["11월 매출 100만 원"], { month: "2026-11", revenue: "100만 원" });
    assert.notEqual((await findLedger(store, owner, "q"))!.id, found!.id, "사업마다 장부 하나");
  });

  await rule("달 — 코드가 정한다(이번 달 · 지난달 · YYYY-MM, 한국 시각)", () => {
    assert.equal(ledger.resolveMonth("this_month", new Date("2026-11-30T16:00:00Z")), "2026-12", "한국은 이미 12월 1일");
    assert.equal(ledger.resolveMonth("last_month", new Date("2026-01-10T03:00:00Z")), "2025-12");
    assert.equal(ledger.resolveMonth("2026-07", NOW), "2026-07");
    assert.equal(ledger.resolveMonth("2027-01", NOW), null, "아직 오지 않은 달");
    assert.equal(ledger.resolveMonth("2026-13", NOW), null);
    assert.equal(ledger.resolveMonth("11월", NOW), null, "모양이 다르면 받지 않는다(AI 가 YYYY-MM 으로 넘긴다)");
    const card = salesCard(book(["2025-12", 100_0000, {}], ["2026-01", 120_0000, {}]), "2026-01", "c", "a");
    assert.match(card.line, /지난달/, "바로 앞 달이면 '지난달'");
    const gap = salesCard(book(["2026-08", 100_0000, {}], ["2026-10", 120_0000, {}]), "2026-10", "c", "a");
    assert.ok(!/지난달/.test(gap.line) && /8월/.test(gap.line), "건너뛴 달이면 그 달 이름으로");
  });

  await rule("카드 저장 · 다시 보낼 기록 — 기기 기록에서 다시 거르고, AI 에게는 숫자 한 줄로", () => {
    const card = salesCard(book(["2026-10", 700_0000, { 재료비: 250_0000 }], ["2026-11", 820_0000, { 재료비: 310_0000 }]), "2026-11", "card-1", "11111111-1111-4111-8111-111111111111");
    assert.deepEqual(cleanTalkCard(JSON.parse(JSON.stringify(card))), card, "그대로 남는다");
    assert.equal(cleanTalkCard({ ...card, artifactId: "../x" }), null, "장부 번호 모양이 아니면 버린다");
    assert.equal((cleanTalkCard({ ...card, advice: ["a", "b", "c", "d", "e"] }) as SalesCardT).advice.length, 3, "제안은 셋까지");
    const history = talkHistory([{ id: "m", role: "assistant", text: "", at: 1, cards: [card] }]);
    assert.match(history[0].text, /매출 장부 카드: 11월/);
    assert.match(history[0].text, /820만 원/);
  });

  await rule("가짜 AI 대화 — '이번 달 매출 820만 원, 재료비 310만 원' → 장부 카드(820만 · 310만 · 510만 · 62%) · 다음 달 비교와 제안", async () => {
    const store = new MemoryArtifactStore(), owner = `sales-ai-${randomUUID()}`;
    const CONFIG = { provider: "anthropic" as const, apiKey: "synthetic-not-a-real-key", model: talkModel({}) };
    const tools = [...TALK_TOOLS, ...salesTools({ store })];
    const system = talkSystemPrompt({ tools });
    assert.match(system, /record_sales/, "켜지면 지침에 매출 도구가 들어간다");
    const shown: Array<{ id: string; role: "user" | "assistant"; text: string; at: number; cards?: TalkCard[] }> = [];
    async function say(message: string, now: Date) {
      const events: TalkEvent[] = [];
      const history = talkHistory(shown);
      const context = { ownerHash: owner, planId: null, said: [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message], store: { async loadPlan() { return null; }, async save() { throw new Error("no"); } } as never, remoteAvailable: false, now: () => now, emit: (event: TalkEvent) => events.push(event) };
      await runTalkTurn({ message, history, state: "[지금 사업 상태] 운영 중인 가게" }, { model: (request) => streamToolTurn(CONFIG, { ...request, maxOutputTokens: 1500, kind: TALK_USAGE_KIND }), system, tools, context, maxSteps: 6 });
      const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
      const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
      shown.push({ id: randomUUID(), role: "user", text: message, at: Date.now() }, { id: randomUUID(), role: "assistant", text, at: Date.now(), ...(cards.length ? { cards } : {}) });
      return { text, card: cards.find((card): card is SalesCardT => card.kind === "sales") };
    }
    const first = await say("이번 달 매출 820만 원, 재료비 310만 원", new Date("2026-11-20T03:00:00Z"));
    assert.ok(first.card, "장부 카드");
    const values = Object.fromEntries(first.card!.rows.map((row) => [row.label, row.value]));
    assert.deepEqual(values, { 매출: "820만 원", 비용: "310만 원", "남은 돈": "510만 원", "남는 비율": "62%" });
    assert.equal(first.card!.title, "11월 매출");
    assert.ok(first.text.trim(), "말풍선 한 줄도 나온다");
    const second = await say("이번 달 매출 700만 원, 재료비 330만 원", new Date("2026-12-20T03:00:00Z"));
    assert.equal(second.card!.title, "12월 매출");
    assert.match(second.card!.line, /지난달보다 매출 15% 줄었어요/);
    const rows = Object.fromEntries(second.card!.rows.map((row) => [row.label, row]));
    assert.equal(rows["매출"].change, "↓15%");
    assert.equal(rows["남는 비율"].value, "53%");
    assert.equal(rows["남는 비율"].change, "↓9%p");
    assert.ok(second.card!.advice.some((line) => /62%에서 53%/.test(line)), "남는 비율 하락 제안(숫자는 코드 값)");
    const again = await say("지난달이랑 비교해 줘", new Date("2026-12-21T03:00:00Z"));
    assert.equal(again.card?.title, "12월 매출", "다시 보기");
  });

  await rule("글 — 화면 문구는 한국어 · '참고 앱'만(다른 앱 이름 없음)", () => {
    for (const path of ["lib/sales/ledger.ts", "lib/sales/advice.ts", "lib/sales/view.ts", "lib/sales/tool.ts", "lib/sales/store.ts", "lib/sales/config.ts", "lib/sales/miniapp-html.ts", "components/talk-sales-card.tsx", "components/talk-sales-card.module.css"]) {
      const source = read(path);
      assert.ok(!/pickle|피클/i.test(source), `${path} 에 다른 앱 이름이 없다`);
    }
    const ui = read("app/plan/talk/TalkCards.tsx");
    assert.match(ui, /card\.kind === "sales"/, "대화 카드가 매출 카드를 그린다");
  });

  if (failures.length) { console.log(`\n${failures.length} sales-ledger rule(s) failed`); process.exit(1); }
  console.log("\nall sales-ledger rules passed");
}

main().catch((error) => { console.error(error); process.exit(1); });
