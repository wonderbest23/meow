import assert from "node:assert/strict";

/*
 * 규칙: 종류가 있는 서비스(표 kinds)에서 손님이 한 종류를 물었을 때, 가격 글 한 줄에 여러 종류의 값이 섞여 있으면 값마다 종류를 묶어 읽는다(lib/providers/tools.ts kindRows · askedKindPrice).
 *   ① 남은 값마다 그 값의 마디(앞 · 뒤 · 바로 뒤 괄호)에 물은 종류 표시가 묶여 있다 ② 다른 종류 표시가 묶인 값 · 종류를 모르는 값(보증금 같은 값 이름만 붙은 값)은 남지 않는다
 *   ③ 물은 종류의 값이 하나도 없으면 줄째 빠진다 ④ '가장 저렴한' 문장의 값은 남은 값 가운데 가장 싼 것이다(다른 종류의 싼 값이 끼어들지 않는다)
 * 2026-12-20 PR #961 독립 대조: '월 300,000원 (1인실) · 월 30,000원 (비상주)'에서 표시 말 괄호만 덜자 1인실 값 300,000원이 이름표 없이 비상주 카드에 남았고,
 *   순서와 '가장 저렴한 곳' 문장까지 틀렸다(14꼴 중 6꼴).
 * 칸(실제 AI · 네트워크 0): 표의 종류 있는 서비스 × 물은 종류 × 다른 종류 × 두 종류의 표시 말 모두 × 줄 꼴 12 — kindRows 직접 · 보여 주기 도구 끝까지('가장 저렴한' 문장)
 *   줄 꼴은 모두 월 값 — 값의 기간은 가격 글 맨 앞에서 읽는다(lib/providers/rank.ts periodOf). 표시 말이 기간 말 앞에 선 마디는 표시 말이 뒤 괄호로 가서 같은 기준으로 견준다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/** 물은 종류 값 A · C, 다른 종류 값 B, 종류를 모르는 값 D — 값마다 다른 수라 어떤 값이 남았는지 글자로 가린다 */
const A = "310,000원", C = "320,000원", B = "40,000원", D = "150,000원";
type Shape = { why: string; price: (mine: string, other: string) => string; keep: string[] };
const SHAPES: Shape[] = [
  { why: "값 (표시) · 값 (표시)", price: (m, o) => `월 ${A} (${m}) · 월 ${B} (${o})`, keep: [A] },
  { why: "괄호 순서 바꿈 — 다른 종류 먼저", price: (m, o) => `월 ${B} (${o}) · 월 ${A} (${m})`, keep: [A] },
  { why: "표시 값 · 표시 값", price: (m, o) => `${m} 월 ${A}부터 · ${o} 월 ${B}`, keep: [A] },
  { why: "값 표시 · 값 표시", price: (m, o) => `월 ${A} ${m} · 월 ${B} ${o}`, keep: [A] },
  { why: "값 / 값 (표시) — 앞 값은 종류 모름", price: (_m, o) => `월 ${D} / 월 ${B} (${o})`, keep: [] },
  // 다른 종류 표시가 없는 줄은 묶어 읽지 않는다 — 줄째 물은 종류의 것(종류 모르는 값도 그대로)
  { why: "값 / 값 (물은 종류) — 다른 종류 표시 없는 줄", price: (m) => `월 ${D} / 월 ${A} (${m})`, keep: [D, A] },
  { why: "표시 값, 보증금 값 · 표시 값", price: (m, o) => `${m} 월 ${A}, 보증금 ${D} · ${o} 월 ${B}`, keep: [A] },
  { why: "이음표 없이 표시 값 표시 값", price: (m, o) => `${o} 월 ${B} ${m} 월 ${A}`, keep: [A] },
  { why: "이음표 없이 값 표시 값 표시", price: (m, o) => `월 ${A} ${m} 월 ${B} ${o}`, keep: [A] },
  { why: "괄호가 값 앞 — (표시) 값", price: (m, o) => `(${o}) 월 ${B} · (${m}) 월 ${A}`, keep: [A] },
  { why: "한 줄에 셋 — 물은 종류 둘", price: (m, o) => `${m} 월 ${C} · ${o} 월 ${B} · ${m} 월 ${A}`, keep: [C, A] },
  { why: "값 괄호 안에 두 종류 — 종류를 모름", price: (m, o) => `월 ${A} (${m}, ${o} 가능) · 월 ${B} (${o})`, keep: [] },
];
const VALUES = [A, B, C, D];

async function main() {
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES, kindMarks } = await import("../lib/providers/services");
  const { searchPool } = await import("../lib/providers/pool");
  const kinded = PRICED_SERVICES.filter((row) => (row.kinds ?? []).length > 1);

  await rule("1) 종류 쌍 × 표시 말 × 줄 꼴 — 남은 값은 물은 종류에 묶인 값뿐 · 다른 종류 · 종류 모르는 값은 없다 · 없으면 줄째 빠짐(kindRows)", () => {
    assert.ok(kinded.length >= 2, "종류 있는 서비스(사무실 · 카드 단말기)");
    let cells = 0;
    for (const row of kinded) for (const asked of row.kinds!) for (const other of row.kinds!.filter((kind) => kind !== asked)) for (const mine of kindMarks(asked)) for (const theirs of kindMarks(other)) for (const shape of SHAPES) {
      const price = shape.price(mine, theirs);
      const out = tools.kindRows(row, [asked.label], [{ name: "가나 센터", price, url: "https://gana-values.example.kr/p" }]);
      const label = `${row.id}/${asked.label} ← '${theirs}' · ${shape.why}: '${price}'`;
      if (!shape.keep.length) { assert.equal(out.kept.length, 0, `${label} → 줄이 남았어요 '${out.kept[0]?.price}'`); cells++; continue; }
      assert.equal(out.kept.length, 1, `${label} → 물은 종류 값이 든 줄이 빠졌어요`);
      const left = out.kept[0]!.price;
      for (const value of VALUES) assert.equal(left.includes(value), shape.keep.includes(value), `${label} → '${left}' (${value} ${shape.keep.includes(value) ? "없음" : "남음"})`);
      assert.ok(!left.replace(/\s+/g, "").toLowerCase().includes(theirs.replace(/\s+/g, "").toLowerCase()), `${label} → 다른 종류 표시가 남았어요 '${left}'`);
      cells++;
    }
    assert.ok(cells >= 1000, `칸 ${cells}`);
  });

  await rule("2) 보여 주기 끝까지 — 카드 줄 · '가장 저렴한' 문장의 값은 남은 값 가운데 가장 싼 값(다른 종류의 싼 값이 끼어들지 않는다)", async () => {
    let cells = 0;
    for (const row of kinded) for (const asked of row.kinds!) for (const other of row.kinds!.filter((kind) => kind !== asked)) for (const shape of SHAPES) {
      const mine = asked.names[0]!, theirs = other.names[0]!;
      const rows = [{ name: "가나 센터", price: shape.price(mine, theirs), url: "https://gana-mixed.example.kr/p" }, { name: `다라 ${mine}`, price: "월 330,500원", url: "https://dara-plain.example.kr/p" }, { name: `마바 ${mine}`, price: "월 340,500원", url: "https://maba-plain.example.kr/p" }];
      const pool = searchPool();
      for (const item of rows) pool.add({ url: item.url, title: "t", snippet: "s" });
      const tail: string[] = [], cards: Array<{ kind: string; compare?: { items: Array<{ name: string; sub: string }> } }> = [];
      const [, show] = tools.pricedProviderTools({ apply: false });
      const ctx = { ownerHash: "o", planId: null, said: [`서울 마포구 ${mine} 가격 비교해 주세요`], now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: { type: string; card?: (typeof cards)[number] }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
      await show.run!(ctx, { service: mine, rows, region: "서울 마포구" }, "call-v");
      const label = `${row.id}/${asked.label} ← '${theirs}' · ${shape.why}`;
      const items = cards.find((card) => card.kind === "compare")?.compare?.items ?? [];
      const subs = items.map((item) => item.sub).join(" | ");
      for (const value of [B, D]) assert.equal(subs.includes(value), shape.keep.includes(value), `${label}: 다른 종류 · 종류 모르는 값이 카드에 — ${subs}`);
      const want = [...shape.keep, "330,500원"].sort((x, y) => Number(x.replace(/\D/g, "")) - Number(y.replace(/\D/g, "")))[0]!;
      const cheapest = tail.join("\n\n").split("\n\n").find((line) => line.startsWith("가장 저렴한"));
      assert.ok(cheapest?.includes(want), `${label}: '가장 저렴한' 문장의 값이 ${want} 가 아니에요 — ${cheapest ?? tail.join(" / ")}`);
      assert.ok(!cheapest!.includes(B), `${label}: 다른 종류 값이 '가장 저렴한' 문장에 — ${cheapest}`);
      cells++;
    }
    assert.ok(cells >= 50, `칸 ${cells}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-kind-values: all rules passed");
}
void main();
