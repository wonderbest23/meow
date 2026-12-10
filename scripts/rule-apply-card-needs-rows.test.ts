import assert from "node:assert/strict";

/*
 * 규칙: 신청서가 있는 서비스(세무사 · 사무실 — 표 next tax · office)의 가격 차례에 신청 카드는 코드가 붙이되,
 *   물은 종류의 견줄 수 있는 줄을 하나라도 보였거나(비교 카드) 손님이 이번 말로 신청하겠다고 했을 때만(lib/apply/asked.ts applyAsked — '신청하겠다는 말엔 그 차례에 신청 카드').
 *   못 찾은 차례(줄 0)에 신청하겠다는 말이 없으면 카드가 없고, 끝줄은 그 종류(없으면 서비스)의 가장 가까운 길 한 문장(표의 zero.else — 예: '비상주(주소만 쓰는) 사무실 값은 공개돼 있는데, 보여 드릴까요?').
 * 2026-12-10 점검 11차 11(독립 대조): '부산 서면에서 1인 소호오피스를 구하고 있어요…' — 소호 자리 값을 못 찾았다고 한 뒤 비상주 값을 권하면서 사무실 계약 신청 카드를 바로 띄웠다.
 * 칸(실제 AI · 네트워크 0): 모든 서비스 × (종류 없음 + 종류마다) × {줄 있음 · 줄 0} × {신청하겠다는 말 · 아님} × 신청 흐름 켜짐/꺼짐
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const { searchPool } = await import("../lib/providers/pool");
  const turn = async (service: string, said: string, apply: boolean, rows: Array<{ name: string; price: string; url: string }>) => {
    const tail: string[] = [], cards: Array<{ kind?: string }> = [];
    const pool = searchPool();
    for (const row of rows) pool.add({ url: row.url, title: row.name, snippet: row.price });
    pool.add({ url: "https://soomgo.com/x", title: "t", snippet: "s" });
    const [, show] = tools.pricedProviderTools({ apply });
    const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-10T08:00:00Z"), emit: (event: { type: string; card?: { kind?: string } }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    await show.run!(ctx, { service, rows, region: "부산 서면" }, "call-a");
    return { tail: tail.join("\n\n"), apply: cards.filter((card) => card.kind === "apply").length, compare: cards.filter((card) => card.kind === "compare").length };
  };

  await rule("1) 모든 서비스 × 종류 × 줄 있음/0 × 신청 말 있음/없음 × 흐름 켜짐/꺼짐 — 신청 카드는 (줄 있음 또는 신청 말) · 흐름 켜짐 · 신청서 서비스일 때만", async () => {
    let cells = 0;
    for (const row of PRICED_SERVICES) {
      const kinds = [null, ...(row.kinds ?? [])];
      for (const kind of kinds) for (const withRows of [true, false]) for (const asks of [true, false]) for (const apply of [true, false]) {
        const words = kind ? kind.names[0]! : row.names[0] ?? row.label;
        const said = `부산 서면에서 ${words} 가격 비교해 주세요${asks ? ". 마음에 드는 곳이 있으면 계약 신청까지 하고 싶어요" : ""}`;
        const rows = withRows ? [{ name: "부산 서면 가 업체", price: "월 50,000원", url: "https://a.example.kr/p" }, { name: "부산 서면 나 업체", price: "월 60,000원", url: "https://b.example.kr/p" }] : [];
        const out = await turn(words, said, apply, rows);
        const label = `${row.id}/${kind?.label ?? "-"} 줄${withRows ? "있음" : "0"} 신청말${asks ? "O" : "X"} 흐름${apply ? "O" : "X"}`;
        const form = row.next === "tax" || row.next === "office";
        const shown = out.compare > 0;
        const want = form && apply && (shown || asks);
        assert.equal(out.apply, want ? 1 : 0, `${label}: 신청 카드 ${out.apply}\n${out.tail}`);
        if (!shown && !want) assert.doesNotMatch(out.tail, /신청서로/, `${label}: 카드 없는 차례에 신청서를 말함 — ${out.tail}`);
        cells++;
      }
    }
    assert.ok(cells >= PRICED_SERVICES.length * 8, `칸 ${cells}`);
  });

  await rule("2) 11차 11 그대로 — 소호 자리 못 찾음 · 신청 말 없음 → 신청 카드 없음 · 끝줄은 비상주 값을 보여 드릴지 한 문장", async () => {
    const office = PRICED_SERVICES.find((row) => row.id === "office")!;
    const desk = (office.kinds ?? []).find((kind) => kind.label.includes("소호"))!;
    const out = await turn("1인 소호오피스", "부산 서면에서 1인 소호오피스를 구하고 있어요. 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요", true, []);
    assert.equal(out.apply, 0, out.tail);
    // 22차 11: 비상주 제안 한 문장 뒤에 소호 · 공유오피스 문의 글(표의 ask — scripts/rule-price-zero-kind-cautions.test.ts)
    assert.equal(out.tail.split("\n\n").at(-1), `${desk.zero!.else} ${desk.zero!.ask}`);
    assert.equal(desk.zero!.else, "비상주(주소만 쓰는) 사무실 값은 공개돼 있는데, 보여 드릴까요?");
    // 같은 말에 신청하겠다는 말이 붙으면 카드 + 그 길을 말하는 문장
    const asked = await turn("1인 소호오피스", "부산 서면에서 1인 소호오피스를 구하고 있어요. 계약 신청까지 하고 싶어요", true, []);
    assert.equal(asked.apply, 1);
    assert.equal(asked.tail.split("\n\n").at(-1), desk.zero!.say);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-apply-card-needs-rows: all rules passed");
}
void main();
