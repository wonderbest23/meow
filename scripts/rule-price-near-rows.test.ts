import assert from "node:assert/strict";

/*
 * 규칙: 손님이 동네 이름(판교 · 성수 · 서면 …)으로 물었는데 코드가 읽은 줄을 그 동네가 든 시군구(성남 분당 · 성동구 · 부산진구)로 받았고
 *   줄 이름에 그 동네가 없는 줄이 섞였으면, 찾은 수 문장 바로 뒤에 두 무리를 쉬운 말로 한 문장 — "판교 한 곳과 가까운 성남 분당 세 곳을 모았어요."
 *   (동네가 든 줄이 없으면 "판교 이름이 붙은 곳은 없고, 가까운 성남 분당 두 곳을 모았어요.") 수는 우리말(한 곳 · 두 곳 …). 줄이 모두 그 동네면 이 문장이 없다.
 *   시군구를 그대로 물었으면(분당 · 분당구 · 마포구) 이 문장이 없다. 카드 설명 줄은 그대로.
 * 2026-12-10 손님 대화 점검 9차 12: '판교 비상주 사무실 가격' 카드에 코워크시티 판교 직영점 + 성남 분당 1 · 2 · 3호점 — 나머지가 가까운 지점이라는 말이 없었다.
 * 칸(실제 AI · 네트워크 0 — 코드가 읽은 줄은 가짜로 준다): 1) 9차 12 그대로  2) 표의 동네 이름(regions.json areas) 모두 × 동네 줄 수(0 · 1 · 2) × 밖 줄 수(0 · 1 · 3)
 *   3) 시군구를 물음 → 문장 없음  4) 카드 설명 줄은 이 문장과 상관없이 같다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
type Card = { kind: string; compare?: { line: string; items: Array<{ name: string }> } };
const NATIVE = ["", "한 곳", "두 곳", "세 곳", "네 곳", "다섯 곳"];

async function main() {
  const tools = await import("../lib/providers/tools");
  const regions = (await import("../data/providers/regions.json")).default as unknown as { areas: Record<string, string> };
  const run = async (region: string, names: string[]) => {
    const tail: string[] = [], cards: Card[] = [];
    const rows = names.map((name, index) => ({ name, price: "1년 240,000원(월 20,000원꼴)", unit: "1년 이용료", region, url: `https://www.coworkcity.co.kr/offices/${index}`, place: null, kind: "비상주 사무실", count: "places" as const }));
    const seed = async () => ({ rows, scope: "unit" as const, label: region, hosts: ["coworkcity.co.kr"], read: ["https://www.coworkcity.co.kr/offices"], skipped: [] });
    const [find] = tools.pricedProviderTools({ apply: true, seed: seed as never });
    const said = `${region} 비상주 사무실 가격 알려 주세요`;
    const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-10T08:00:00Z"), emit: (event: { type: string; card?: Card }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: null, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    await find.run!(ctx, { service: "비상주 사무실", region }, "call-n");
    return { text: tail.join("\n\n"), line: cards.find((card) => card.kind === "compare")?.compare?.line ?? "" };
  };
  /** 시군구 짧은 이름 — '성남시 분당구' → '성남 분당', 한 낱말이면 그대로 */
  const shortUnit = (unit: string) => { const parts = unit.split(" "); return parts.length > 1 ? parts.map((part) => part.replace(/[시군구]$/, "")).join(" ") : unit; };

  await rule("1) 9차 12 그대로 — 판교 한 곳과 가까운 성남 분당 세 곳", async () => {
    const { text } = await run("판교", ["코워크시티 판교 직영점", "코워크시티 성남 분당 3호점", "코워크시티 성남 분당 2호점", "코워크시티 성남 분당 1호점"]);
    const count = text.split("\n\n").find((line) => line.includes("모았어요")) ?? "";
    assert.equal(count, "판교 한 곳과 가까운 성남 분당 세 곳을 모았어요.", text); // 25차: 찾은 수 문장은 첫 줄의 '가격이 공개된 곳'을 되풀이하지 않는다(scripts/rule-price-tail-plain.test.ts) · 29차: 카드 설명 줄의 '4곳 · 1년 이용료'도 되풀이하지 않는다(scripts/rule-count-not-in-subtitle.test.ts)
  });

  await rule("2) 표의 동네 이름 모두 × 동네 줄 0 · 1 · 2 × 밖 줄 0 · 1 · 3 — 두 무리를 맞는 수로, 모두 동네면 문장 없음", async () => {
    let cells = 0;
    for (const [area, where] of Object.entries(regions.areas)) {
      const unit = where.split("|")[1]!, wider = shortUnit(unit);
      // 동네 이름이 시군구 이름의 일부면(분당 → 성남 분당) 동네가 곧 시군구 — 3번 칸
      if (wider.split(" ").some((part) => part.replace(/[시군구]$/, "") === area.replace(/[시군구동역]$/, ""))) continue;
      for (const inside of [0, 1, 2]) for (const outside of [0, 1, 3]) {
        if (!inside && !outside) continue;
        const names = [...Array.from({ length: inside }, (_, i) => `가나 ${area} ${i + 1}호점`), ...Array.from({ length: outside }, (_, i) => `가나 ${wider} ${i + 1}호점`)];
        const { text } = await run(area, names);
        const near = text.split(/(?<=[.!?])\s+|\n\n/).filter((sentence) => sentence.includes("가까운"));
        const label = `${area}(${wider}) 안 ${inside} · 밖 ${outside}`;
        if (!outside) assert.deepEqual(near, [], `${label}: 모두 동네인데 — ${text}`);
        else if (inside) assert.deepEqual(near, [`${area} ${NATIVE[inside]}과 가까운 ${wider} ${NATIVE[outside]}을 모았어요.`], `${label}: ${text}`);
        else assert.deepEqual(near, [`${area} 이름이 붙은 곳은 없고, 가까운 ${wider} ${NATIVE[outside]}을 모았어요.`], `${label}: ${text}`);
        cells++;
      }
    }
    assert.ok(cells >= 100, `칸 ${cells}`);
  });

  await rule("3) 시군구를 그대로 물음(분당 · 분당구 · 성남 분당 · 마포구) → 문장 없음", async () => {
    for (const [region, names] of [["분당", ["코워크시티 판교 직영점", "코워크시티 성남 분당 1호점"]], ["분당구", ["코워크시티 성남 분당 1호점", "코워크시티 판교 직영점"]], ["성남 분당", ["코워크시티 판교 직영점", "코워크시티 성남 분당 1호점"]], ["마포구", ["가나 합정점", "가나 공덕점"]]] as const) {
      const { text } = await run(region, [...names]);
      assert.doesNotMatch(text, /가까운/, `${region}: ${text}`);
    }
  });

  await rule("4) 카드 설명 줄은 그대로", async () => {
    const mixed = await run("판교", ["코워크시티 판교 직영점", "코워크시티 성남 분당 3호점"]);
    const inside = await run("판교", ["코워크시티 판교 직영점", "코워크시티 판교 2호점"]);
    assert.equal(mixed.line, inside.line);
    assert.doesNotMatch(mixed.line, /가까운/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-near-rows: all rules passed");
}
void main();
