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
  // 기대 바꿈(2026-12-20 PR #961 대조 2차): 표시 없는 값(보증금)은 어느 종류 몫인지 확실히 못 읽는다 — 떼어 낸 몫이 따로 적은 몫과 같다고 할 수 없어 줄째 뺀다(3번 규칙)
  { why: "표시 값, 보증금 값 · 표시 값", price: (m, o) => `${m} 월 ${A}, 보증금 ${D} · ${o} 월 ${B}`, keep: [] },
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

  /*
   * 3) 섞인 줄에서 물은 종류 몫을 떼어 낸 결과 = 그 몫만 따로 적은 줄 — 같은 값 · 같은 꼴(범위 · 부터 · 할인가 · 최저/최고 · 부가세 · 월/연/1회) · 같은 픽 · 같은 '가장 저렴한' 문장.
   *    그렇게 떼어 낼 수 없으면 줄째 빠진다(잘린 값이 보이는 칸은 하나도 없다). 몫 안에 이음표가 없는 칸은 늘 떼어 낼 수 있다(지나치게 빼지 않는다).
   *    2026-12-20 PR #961 독립 대조 2차: 값마다 마디를 나눈 뒤 표시 없는 마디를 버려 '비상주 월 30,000원~50,000원'의 윗값 · '→ 할인가 30,000원' · '최고 …'가 잘렸고,
   *    줄 앞 '부가세 별도:'가 물은 종류 값에서 사라졌다 — 범위가 한 점 값이 되어 '가장 저렴해요' 픽까지 받았다.
   *    칸: 표의 종류 쌍 전부 × 두 종류의 표시 말 전부 × 몫 꼴 10 × 섞는 꼴 3(앞 표시 · 뒤 괄호 표시 · 줄 앞 공통 말) × 이음표 5('·' ',' '/' ' | ' 빈칸) × 순서 2 — kindRows 글자
   *        + 표시 말 첫 낱말끼리는 보여 주기 도구 끝까지(카드 줄 글자 · 픽 · 찾은 수 · '가장 저렴한' 문장 — 끝 글 전체)
   */
  await rule("3) 섞인 줄의 물은 몫 = 따로 적은 몫(값 · 꼴 · 픽 · 문장) — 아니면 줄째 빠짐 · 몫 안에 이음표가 없으면 늘 떼어 낸다", async () => {
    type Form = { why: string; body: (low: string, high: string) => string };
    const FORMS: Form[] = [
      { why: "값", body: (low) => `월 ${low}` },
      { why: "범위 ~", body: (low, high) => `월 ${low}~${high}` },
      { why: "부터", body: (low) => `월 ${low}부터` },
      { why: "→ 할인가", body: (low, high) => `월 ${high} → 할인가 ${low}` },
      { why: "최저 … 최고", body: (low, high) => `최저 월 ${low} 최고 월 ${high}` },
      { why: "부가세 별도", body: (low) => `월 ${low} 부가세 별도` },
      { why: "괄호 부가세 별도", body: (low) => `월 ${low}(부가세 별도)` },
      { why: "괄호 부가세 포함", body: (low) => `월 ${low}(부가세 포함)` },
      { why: "연", body: (low) => `연 ${low}` },
      { why: "1회", body: (low) => `1회 ${low}` },
    ];
    const MIXES = ["front", "back", "common"] as const;
    const SEPARATORS = [" · ", ", ", " / ", " | ", " "];
    const share = (mix: (typeof MIXES)[number], mark: string, body: string) => (mix === "back" ? `${body} (${mark})` : `${mark} ${body}`);
    const COMMON = "부가세 별도: ";
    const cellsOf = function* (row: (typeof kinded)[number], marksFor: (kind: NonNullable<(typeof kinded)[number]["kinds"]>[number]) => string[]) {
      for (const asked of row.kinds!) for (const other of row.kinds!.filter((kind) => kind !== asked)) for (const mine of marksFor(asked)) for (const theirs of marksFor(other))
        for (const form of FORMS) for (const mix of MIXES) for (const separator of SEPARATORS) for (const first of ["asked", "other"] as const) {
          const ours = share(mix, mine, form.body("30,000원", "50,000원")), their = share(mix, theirs, form.body("450,000원", "600,000원"));
          const head = mix === "common" ? COMMON : "";
          const mixed = `${head}${(first === "asked" ? [ours, their] : [their, ours]).join(separator)}`;
          yield { asked, label: `${row.id}/${asked.label} ← '${theirs}' · ${form.why} · ${mix} · ${JSON.stringify(separator)} · ${first} 먼저: '${mixed}'`, mixed, alone: `${head}${ours}` };
        }
    };
    let cells = 0;
    for (const row of kinded) for (const cell of cellsOf(row, kindMarks)) {
      const url = "https://eks-mixed.example.kr/p";
      const alone = tools.kindRows(row, [cell.asked.label], [{ name: "엑스 센터", price: cell.alone, url }]);
      assert.equal(alone.kept[0]?.price, cell.alone, `${cell.label}: 따로 적은 몫이 그대로가 아니에요`);
      const out = tools.kindRows(row, [cell.asked.label], [{ name: "엑스 센터", price: cell.mixed, url }]);
      assert.equal(out.kept[0]?.price, cell.alone, `${cell.label} → '${out.kept[0]?.price ?? "(줄째 빠짐)"}'`);
      cells++;
    }
    assert.ok(cells >= 5000, `칸 ${cells}`);
    // 보여 주기 끝까지 — 카드 줄 · 픽 · 끝 글 전체가 따로 적은 몫의 차례와 같다
    const showTurn = async (mine: string, price: string) => {
      const rows = [{ name: "엑스 센터", price, url: "https://eks-mixed.example.kr/p" }, { name: "와이 센터", price: `${mine} 월 40,000원`, url: "https://wai-plain.example.kr/p" }, { name: "지 센터", price: `${mine} 월 60,000원`, url: "https://ji-plain.example.kr/p" }];
      const pool = searchPool();
      for (const item of rows) pool.add({ url: item.url, title: "t", snippet: "s" });
      const tail: string[] = [], cards: Array<{ kind: string; compare?: { items: Array<{ name: string; sub: string; pick?: string }> } }> = [];
      const [, show] = tools.pricedProviderTools({ apply: false });
      const ctx = { ownerHash: "o", planId: null, said: [`서울 마포구 ${mine} 가격 비교해 주세요`], now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: { type: string; card?: (typeof cards)[number] }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
      await show.run!(ctx, { service: mine, rows, region: "서울 마포구" }, "call-s");
      return JSON.stringify({ items: (cards.find((card) => card.kind === "compare")?.compare?.items ?? []).map((item) => [item.name, item.sub, item.pick ?? ""]), tail });
    };
    let shown = 0;
    for (const row of kinded) for (const cell of cellsOf(row, (kind) => [kind.names[0]!])) {
      const mine = cell.asked.names[0]!;
      assert.equal(await showTurn(mine, cell.mixed), await showTurn(mine, cell.alone), `${cell.label}: 보여 주기 끝 글이 따로 적은 몫과 달라요`);
      shown++;
    }
    assert.ok(shown >= 1000, `끝까지 본 칸 ${shown}`);
  });

  /*
   * 4) 표시 말은 쓴 자리 그대로 — 코드가 표시 말을 값 뒤 괄호로 옮기지 않는다(옮기면 '가장 저렴한 곳은 월 30,000원 (비상주)인 엑스 센터예요.'처럼 괄호 뒤 조사가 어색했다 · PR #961 대조 2차 틈 6).
   *    값의 기간은 표시 말 뒤에서도 읽혀 다른 줄과 같은 기준으로 견준다(lib/providers/rank.ts pricePeriod) — 표시 말이 앞에 선 줄이 기간을 몰라 견주기에서 빠지지 않는다.
   */
  await rule("4) 표시 말은 쓴 자리 그대로 · 기간은 표시 말 뒤에서도 — '가장 저렴한 곳은 <표시> 월 30,000원인 …'", async () => {
    const { pricePeriod } = await import("../lib/providers/rank");
    for (const row of kinded) for (const asked of row.kinds!) for (const other of row.kinds!.filter((kind) => kind !== asked)) {
      const mine = asked.names[0]!, theirs = other.names[0]!;
      for (const price of [`${mine} 월 30,000원`, `(${mine}) 월 30,000원`, `부가세 별도: ${mine} 월 30,000원`]) assert.equal(pricePeriod(price), "월", `'${price}'의 기간`);
      const rows = [{ name: "엑스 센터", price: `${theirs} 월 450,000원 · ${mine} 월 30,000원`, url: "https://eks-front.example.kr/p" }, { name: "와이 센터", price: `월 40,000원 (${mine})`, url: "https://wai-front.example.kr/p" }, { name: "지 센터", price: "월 50,000원", url: "https://ji-front.example.kr/p" }];
      const pool = searchPool();
      for (const item of rows) pool.add({ url: item.url, title: "t", snippet: "s" });
      const tail: string[] = [], cards: Array<{ kind: string; compare?: { items: Array<{ name: string; sub: string; pick?: string }> } }> = [];
      const [, show] = tools.pricedProviderTools({ apply: false });
      const ctx = { ownerHash: "o", planId: null, said: [`서울 마포구 ${mine} 가격 비교해 주세요`], now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: { type: string; card?: (typeof cards)[number] }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
      await show.run!(ctx, { service: mine, rows, region: "서울 마포구" }, "call-f");
      const items = cards.find((card) => card.kind === "compare")?.compare?.items ?? [];
      const label = `${row.id}/${asked.label} ← '${theirs}'`;
      assert.deepEqual(items.map((item) => [item.name, item.sub]), [["엑스 센터", `${mine} 월 30,000원`], ["와이 센터", `월 40,000원 (${mine})`], ["지 센터", "월 50,000원"]], `${label}: ${JSON.stringify(items)}`);
      assert.equal(items[0]!.pick ? "pick" : "", "pick", `${label}: 픽이 없어요`);
      const cheapest = tail.join("\n\n").split("\n\n").find((line) => line.startsWith("가장 저렴한"));
      assert.equal(cheapest, `가장 저렴한 곳은 ${mine} 월 30,000원인 엑스 센터예요.`, `${label}: ${tail.join(" / ")}`);
    }
  });

  /*
   * 5) 3번 규칙의 나머지 칸 — 떼어 낼 수 있으면 따로 적은 몫과 글자까지 같고, 아니면 줄째 빠진다(이 칸들은 빠져도 된다 · 잘린 값 · 남은 이음 말 · 남의 값이 보이는 칸은 실패).
   *    ⓐ 3번 표에 없는 이음 말(' 및 ' · ' - ' · ' ㅣ ' · ' + ' · ' & ' · ' — ') — 떼어 낸 몫 앞뒤에 이음 말이 남으면 안 된다
   *    ⓑ 줄 끝에 줄 전체 조건('(모두 12개월 약정 시)' · '— 모두 연 계약 기준' · '(부가세 10% 별도)' …) — 따로 적은 몫은 그 조건을 단다. 조건이 빠진 값이 보이면 안 된다
   *    ⓒ 표시 없는 값(보증금 · 관리비)이 다른 종류 값 곁에 — 줄 이름이 물은 종류를 말해도 그 값은 물은 종류 몫이 아니다(남의 값이 보이면 안 된다)
   * 2026-12-20 PR #961 3차 깨 보기: '비상주 월 30,000원 ㅣ 1인실 …' → '비상주 월 30,000원 ㅣ' · '… 1인실 월 450,000원 (모두 12개월 약정 시)' → '비상주 월 30,000원'(조건 빠짐) ·
   *   이름 '가나 비상주센터' · '1인실 월 450,000원, 보증금 1,000,000원 · 비상주 월 30,000원' → '보증금 1,000,000원 · 비상주 월 30,000원'(1,000,000원으로 순위)
   */
  await rule("5) 이음 말 · 줄 끝 조건 · 표시 없는 값 — 섞인 줄의 물은 몫 = 따로 적은 몫, 아니면 줄째 빠짐", async () => {
    const FORMS: Array<(low: string, high: string) => string> = [(low) => `월 ${low}`, (low, high) => `월 ${low}~${high}`, (low) => `월 ${low}부터`, (low, high) => `최저 월 ${low} 최고 월 ${high}`, (low) => `월 ${low}(부가세 별도)`, (low) => `연 ${low}`];
    const JOINERS = [" 및 ", " - ", " ㅣ ", " + ", " & ", " — "];
    const TAILS = [" (모두 12개월 약정 시)", " (모두 첫 달 50% 할인)", " — 모두 연 계약 기준", " (부가세 10% 별도)", " (세금 별도)", ", 모두 VAT 별도", " (전 상품 1년 계약 기준)"];
    const share = (back: boolean, mark: string, body: string) => (back ? `${body} (${mark})` : `${mark} ${body}`);
    let cells = 0, kept = 0;
    const { vatBasis } = await import("../lib/providers/rank");
    const check = (row: (typeof kinded)[number], asked: string, name: string, mixed: string, alone: string, label: string, /** 줄 끝 부가세 말이 몫의 제 부가세 기준과 같으면 그 말 없이 남아도 값 뜻이 같다 */ same = "") => {
      const out = tools.kindRows(row, [asked], [{ name, price: mixed, url: "https://eks-more.example.kr/p" }]);
      cells++;
      if (!out.kept.length) return;
      kept++;
      if (same && out.kept[0]!.price === same) return;
      assert.equal(out.kept[0]!.price, alone, `${label}: '${mixed}' → '${out.kept[0]!.price}' (따로 적은 몫 '${alone}' 이거나 줄째 빠져야 해요)`);
    };
    for (const row of kinded) for (const asked of row.kinds!) for (const other of row.kinds!.filter((kind) => kind !== asked)) for (const mine of kindMarks(asked)) for (const theirs of kindMarks(other).slice(0, 2)) for (const form of FORMS) for (const back of [false, true]) for (const first of ["asked", "other"] as const) {
      const ours = share(back, mine, form("30,000원", "50,000원")), their = share(back, theirs, form("450,000원", "600,000원"));
      const pair = first === "asked" ? [ours, their] : [their, ours];
      const label = `${row.id}/${asked.label} ← '${theirs}' · ${back ? "뒤 괄호" : "앞 표시"} · ${first} 먼저`;
      // ⓐ 이음 말
      for (const joiner of JOINERS) check(row, asked.label, "엑스 센터", pair.join(joiner), ours, `${label} · 이음 ${JSON.stringify(joiner)}`);
      // ⓑ 줄 끝 조건 — 따로 적은 몫도 그 조건을 단다
      for (const tail of TAILS) check(row, asked.label, "엑스 센터", `${pair.join(" · ")}${tail}`, `${ours}${tail}`, `${label} · 끝 ${JSON.stringify(tail)}`, vatBasis(tail) !== "unknown" && vatBasis(tail) === vatBasis(ours) ? ours : "");
    }
    // ⓒ 표시 없는 값 — 줄 이름이 물은 종류를 말해도(가나 <물은 종류>센터) 다른 종류 곁의 값은 물은 몫이 아니다. 남는다면 따로 적은 몫('<표시> 월 30,000원')과 같아야 한다
    for (const row of kinded) for (const asked of row.kinds!) for (const other of row.kinds!.filter((kind) => kind !== asked)) for (const mine of kindMarks(asked)) for (const theirs of kindMarks(other)) {
      const ours = `${mine} 월 30,000원`;
      const name = `가나 ${asked.names[0]}센터`;
      for (const extra of ["보증금 1,000,000원", "관리비 70,000원", "설치비 90,000원"]) {
        const label = `${row.id}/${asked.label} ← '${theirs}' · 이름 '${name}' · '${extra}'`;
        for (const mixed of [`${theirs} 월 450,000원, ${extra} · ${ours}`, `${extra} · ${theirs} 월 450,000원 · ${ours}`, `${ours} · ${theirs} 월 450,000원, ${extra}`, `${theirs} 월 450,000원 · ${extra} · ${ours}`]) check(row, asked.label, name, mixed, ours, label);
        // 물은 종류 값이 표시 없이 하나뿐인 줄의 다른 종류 곁 값 — 어느 쪽 것인지 모른다(줄째 빠짐)
        const out = tools.kindRows(row, [asked.label], [{ name, price: `${theirs} 월 450,000원, ${extra}`, url: "https://eks-more.example.kr/p" }]);
        assert.equal(out.kept.length, 0, `${label}: '${theirs} 월 450,000원, ${extra}' → '${out.kept[0]?.price}' (다른 종류 곁 값이 물은 몫으로 남았어요)`);
        cells++;
      }
    }
    assert.ok(cells >= 3000, `칸 ${cells}`);
    // 지나치게 빼지 않는다 — 이음 말 · 줄 끝 조건 칸의 일부는 떼어 낸다(물은 종류가 끝에 선 줄은 조건째 그 몫)
    assert.ok(kept >= cells / 10, `남은 칸 ${kept} / ${cells}`);
    // 보여 주기 끝까지(3차 깨 보기 그 줄) — 카드 줄 · 픽 · '가장 저렴한' 문장에 1,000,000원이 없다
    const office = kinded.find((row) => row.id === "office")!;
    const nonResident = office.kinds!.find((kind) => kind.names.includes("비상주"))!;
    const solo = office.kinds!.find((kind) => kind !== nonResident && kind.names.includes("1인실"))!;
    assert.ok(nonResident && solo, "사무실 표의 비상주 · 1인실 종류");
    const rows = [{ name: "가나 비상주센터", price: "1인실 월 450,000원, 보증금 1,000,000원 · 비상주 월 30,000원", url: "https://gana-deposit.example.kr/p" }, { name: "와이 센터", price: "비상주 월 40,000원", url: "https://wai-deposit.example.kr/p" }];
    const pool = searchPool();
    for (const item of rows) pool.add({ url: item.url, title: "t", snippet: "s" });
    const tail: string[] = [], cards: Array<{ kind: string; compare?: { items: Array<{ name: string; sub: string; pick?: string }> } }> = [];
    const [, show] = tools.pricedProviderTools({ apply: false });
    const ctx = { ownerHash: "o", planId: null, said: ["서울 마포구 비상주 사무실 가격 비교해 주세요"], now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: { type: string; card?: (typeof cards)[number] }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    await show.run!(ctx, { service: "비상주 사무실", rows, region: "서울 마포구" }, "call-deposit");
    const subs = (cards.find((card) => card.kind === "compare")?.compare?.items ?? []).map((item) => item.sub);
    assert.ok(!subs.some((sub) => sub.includes("1,000,000원")) && !tail.join(" ").includes("1,000,000원"), `보증금 값이 카드나 글에 — ${subs.join(" | ")} / ${tail.join(" / ")}`);
  });

  /*
   * 6) 두 몫의 기간이 다른 섞인 줄(물은 몫 '연 …' · 다른 몫 '월 …') — 카드 줄 순서까지 따로 적은 줄의 차례와 같다.
   *    줄 순서는 AI 가 넘긴 줄을 받을 때(checkPriceRows) 섞인 글로 한 번 세워져, 떼어 낸 몫으로 견줄 수 없는 줄(기간이 다름)이 섞인 글의 자리에 남았다(2026-12-20 PR #961 3차 깨 보기 kdiff: 662칸)
   */
  await rule("6) 기간이 다른 두 몫 — 떼어 낸 줄의 카드 순서 · 픽 · 끝 글 = 따로 적은 줄", async () => {
    let cells = 0;
    for (const row of kinded) for (const asked of row.kinds!) for (const other of row.kinds!.filter((kind) => kind !== asked)) for (const [ourForm, theirForm] of [["연 1,500,000원", "월 1,500,000원"], ["월 150,000원", "연 9,000,000원"], ["1회 150,000원", "월 900,000원"]] as const) for (const first of ["asked", "other"] as const) {
      const mine = asked.names[0]!, theirs = other.names[0]!;
      const ours = `${mine} ${ourForm}`, their = `${theirs} ${theirForm}`;
      const mixed = (first === "asked" ? [ours, their] : [their, ours]).join(" · ");
      const turn = async (price: string) => {
        const rows = [{ name: "엑스 센터", price, url: "https://eks-period.example.kr/p" }, { name: "와이 센터", price: `${mine} 월 180,000원`, url: "https://wai-period.example.kr/p" }];
        const pool = searchPool();
        for (const item of rows) pool.add({ url: item.url, title: "t", snippet: "s" });
        const tail: string[] = [], cards: Array<{ kind: string; compare?: { items: Array<{ name: string; sub: string; pick?: string }> } }> = [];
        const [, show] = tools.pricedProviderTools({ apply: false });
        const ctx = { ownerHash: "o", planId: null, said: [`서울 마포구 ${mine} 가격 비교해 주세요`], now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: { type: string; card?: (typeof cards)[number] }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
        const out = await show.run!(ctx, { service: mine, rows, region: "서울 마포구" }, "call-period") as { dropped?: { kind_mismatch?: number } };
        return { dropped: out.dropped?.kind_mismatch ?? 0, text: JSON.stringify({ items: (cards.find((card) => card.kind === "compare")?.compare?.items ?? []).map((item) => [item.name, item.sub, item.pick ?? ""]), tail }) };
      };
      const got = await turn(mixed), want = await turn(ours);
      cells++;
      if (got.dropped) continue;
      assert.equal(got.text, want.text, `${row.id}/${asked.label} · '${mixed}': 카드 · 끝 글이 따로 적은 줄 '${ours}'과 달라요`);
    }
    assert.ok(cells >= 12, `칸 ${cells}`);
  });

  /*
   * 7) 3번 규칙의 남은 칸 — 다른 종류 몫에는 그 표시 말과 값 말(월 · 연 · ~ · 부터 · 할인가 …)만 있어야 떼어 낸다. 그 밖의 말(줄 앞 '부가세 별도 ' · '12개월 약정 시 ' · 줄 끝 '(모두 부가세 별도)' ·
   *    '보증금 …')이 다른 종류 몫에 붙어 있으면 그 말이 줄 전체에 걸렸는지 모른다 — 줄째 뺀다. 남는다면 따로 적은 몫과 글자까지 같아야 하고, 남의 값(보증금)이 보이면 실패.
   *    ⓐ 줄 앞 공통 말(쌍점 없이) × 값 뒤 표시 꼴 ⓑ 다른 종류 값이 괄호 안('1인실 (월 450,000원)') × 줄 끝 말 ⓒ 표시 없는 값(보증금)이 KIND_SPLIT 밖 이음 말(' 및 ' · ' - ' · 줄바꿈)로 물은 몫에 붙은 꼴
   *    — 카드 줄 · 픽 · '가장 저렴한' 문장까지(보여 주기 끝까지) 따로 적은 줄의 차례와 같거나 줄째 빠진다.
   * 2026-12-20 PR #961 3차 깨 보기 둘째: 'VAT 별도 월 450,000원 (1인실) · 월 30,000원 (비상주)' → '월 30,000원 (비상주)'(부가세 환산 빠짐 · 픽 바뀜) ·
   *   '비상주 월 30,000원 · 1인실 (월 450,000원) (모두 부가세 별도)' → '비상주 월 30,000원' · '월 450,000원 (1인실), 보증금 1,000,000원 및 월 30,000원 (비상주)' → '보증금 1,000,000원 및 월 30,000원 (비상주)'
   */
  await rule("7) 다른 종류 몫엔 표시 말과 값 말만 — 줄 앞 말 · 괄호 안 값 · 이음 말로 붙은 보증금 칸도 따로 적은 몫과 같거나 줄째 빠짐(보여 주기 끝까지)", async () => {
    const DEPOSIT = "1,000,000원";
    const LEADS = ["VAT 별도 ", "(VAT 별도) ", "부가세 별도 ", "12개월 약정 시 ", "연 계약 기준 ", "VAT 포함 "];
    const AFTER: Array<(mark: string, body: string) => string> = [(mark, body) => `${body} (${mark})`, (mark, body) => `${body} ${mark}`, (mark, body) => `${body}(${mark})`];
    const BEFORE: Array<(mark: string, body: string) => string> = [(mark, body) => `${mark} ${body}`, (mark, body) => `(${mark}) ${body}`];
    const showTurn = async (mine: string, price: string) => {
      const rows = [{ name: "엑스 센터", price, url: "https://eks-lead.example.kr/p" }, { name: "와이 센터", price: `${mine} 월 32,000원 (VAT 포함)`, url: "https://wai-lead.example.kr/p" }, { name: "지 센터", price: `${mine} 월 40,000원`, url: "https://ji-lead.example.kr/p" }];
      const pool = searchPool();
      for (const item of rows) pool.add({ url: item.url, title: "t", snippet: "s" });
      const tail: string[] = [], cards: Array<{ kind: string; compare?: { items: Array<{ name: string; sub: string; pick?: string }> } }> = [];
      const [, show] = tools.pricedProviderTools({ apply: false });
      const ctx = { ownerHash: "o", planId: null, said: [`서울 마포구 ${mine} 가격 비교해 주세요`], now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: { type: string; card?: (typeof cards)[number] }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
      const out = await show.run!(ctx, { service: mine, rows, region: "서울 마포구" }, "call-lead") as { dropped?: { kind_mismatch?: number } };
      return { dropped: out.dropped?.kind_mismatch ?? 0, text: JSON.stringify({ items: (cards.find((card) => card.kind === "compare")?.compare?.items ?? []).map((item) => [item.name, item.sub, item.pick ?? ""]), tail }) };
    };
    let cells = 0, shown = 0;
    const check = async (row: (typeof kinded)[number], asked: NonNullable<(typeof kinded)[number]["kinds"]>[number], mixed: string, alone: string, label: string, end: boolean) => {
      const out = tools.kindRows(row, [asked.label], [{ name: "엑스 센터", price: mixed, url: "https://eks-lead.example.kr/p" }]);
      cells++;
      if (out.kept.length) {
        assert.ok(!out.kept[0]!.price.includes(DEPOSIT) || alone.includes(DEPOSIT), `${label}: '${mixed}' → '${out.kept[0]!.price}' (다른 종류 곁 보증금이 물은 몫에)`);
        assert.equal(out.kept[0]!.price, alone, `${label}: '${mixed}' → '${out.kept[0]!.price}' (따로 적은 몫 '${alone}' 이거나 줄째 빠져야 해요)`);
      }
      if (!end) return;
      const mine = asked.names[0]!;
      const got = await showTurn(mine, mixed);
      shown++;
      if (got.dropped) return;
      assert.equal(got.text, (await showTurn(mine, alone)).text, `${label}: '${mixed}' 카드 · 픽 · 끝 글이 따로 적은 줄 '${alone}'과 달라요`);
    };
    for (const row of kinded) for (const asked of row.kinds!) for (const other of row.kinds!.filter((kind) => kind !== asked)) for (const [index, mine] of kindMarks(asked).entries()) for (const theirs of kindMarks(other).slice(0, 2)) {
      const end = index === 0 && theirs === kindMarks(other)[0];
      const base = `${row.id}/${asked.label} ← '${theirs}'`;
      // ⓐ 줄 앞 공통 말(쌍점 없이)
      for (const lead of LEADS) for (const [shapeIndex, shape] of [...AFTER, ...BEFORE].entries()) for (const body of [["월 30,000원", "월 450,000원"], ["월 30,000원~50,000원", "월 450,000원~600,000원"]] as const) for (const separator of [" · ", ", ", " 및 ", " / "]) for (const first of ["asked", "other"] as const) {
        const ours = shape(mine, body[0]), their = shape(theirs, body[1]);
        const mixed = `${lead}${(first === "asked" ? [ours, their] : [their, ours]).join(separator)}`;
        await check(row, asked, mixed, `${lead}${ours}`, `${base} · 앞 말 ${JSON.stringify(lead)} · 꼴 ${shapeIndex} · ${JSON.stringify(separator)} · ${first} 먼저`, end && body[0] === "월 30,000원" && separator === " · ");
      }
      // ⓑ 다른 종류 값이 괄호 안 × 줄 끝 말
      for (const their of [`${theirs} (월 450,000원)`, `${theirs}(월 45만 원)`, `(${theirs}) (월 450,000원)`]) for (const ours of [`${mine} 월 30,000원`, `월 30,000원 (${mine})`]) for (const tail of ["", " (모두 부가세 별도)", " — 12개월 약정 기준", " (상담 후 결정)", " (부가세 포함)"]) for (const separator of [" · ", ", ", "; "]) for (const first of ["asked", "other"] as const) {
        const mixed = `${(first === "asked" ? [ours, their] : [their, ours]).join(separator)}${tail}`;
        await check(row, asked, mixed, `${ours}${tail}`, `${base} · 괄호 안 값 '${their}' · 끝 ${JSON.stringify(tail)} · ${first} 먼저`, end && separator === " · ");
      }
      // ⓒ 표시 없는 값(보증금)이 이음 말로 물은 몫에 — 남의 값이 보이면 안 된다
      for (const theirPart of [`월 450,000원 (${theirs})`, `${theirs} 월 450,000원`, `(${theirs}) 월 450,000원`]) for (const ours of [`월 30,000원 (${mine})`, `정가 월 50,000원 할인가 30,000원 (${mine})`, `월 30,000원 ${mine}`]) for (const joiner of [" 및 ", " - ", "\n", " ", " + "]) for (const separator of [", ", " · "]) {
        const mixed = `${theirPart}${separator}보증금 ${DEPOSIT}${joiner}${ours}`;
        await check(row, asked, mixed, ours, `${base} · 보증금 이음 ${JSON.stringify(joiner)} · '${theirPart}'`, end && separator === ", ");
      }
    }
    assert.ok(cells >= 5000 && shown >= 300, `칸 ${cells} · 끝까지 ${shown}`);
    // 따로 적은 줄의 부가세 환산 — 값 앞 별도 표시를 지운 자리에 빈 괄호가 남지 않는다('(VAT 별도) 월 30,000원 비상주' → '( ) 월 33,000원 …' · 3차 깨 보기 둘째에서 함께 보임)
    const { includedPrice } = await import("../lib/providers/rank");
    for (const lead of ["(VAT 별도) ", "(부가세 별도) ", "[VAT 별도] ", "VAT 별도 ", "부가세 별도: ", "(VAT 별도): "]) for (const ours of ["월 30,000원 비상주", "월 30,000원 (비상주)", "비상주 월 30,000원"]) {
      const got = includedPrice(`${lead}${ours}`);
      assert.ok(got.includes("33,000원") && !/[([]\s*[)\]]|^\s*[:：,·]/.test(got), `'${lead}${ours}' → '${got}'(빈 괄호 · 앞 이음표)`);
    }
  });

  /*
   * 8) 값의 기간은 그 값 바로 앞의 기간 말 — 값 앞 조건 말 속 기간 말('최소 1년 약정' · '보증금 없이 1년 계약' · '첫 1년' · '12개월 약정 시')은 값의 기간이 아니다.
   *    픽과 '가장 저렴한' 문장은 같은 기간의 값끼리만 견준다.
   * 2026-12-20 PR #961 3차 깨 보기 둘째: '최소 1년 약정 월 45,000원'을 연 값으로 읽어 '비상주 연 300,000원'과 견주고 '가장 저렴해요'를 받았다(월 45,000원 = 연 540,000원으로 가장 비쌈 · main 은 월 줄끼리)
   */
  await rule("8) 값의 기간은 값 바로 앞 기간 말 — 조건 말 속 '1년' · '12개월'은 아니다 · 픽은 같은 기간끼리", async () => {
    const { pricePeriod, periodOf } = await import("../lib/providers/rank");
    let cells = 0;
    for (const label of ["", "비상주 ", "(1인실) ", "부가세 별도: "]) for (const cond of ["최소 1년 약정", "보증금 없이 1년 계약", "법인 첫 1년 기장료", "12개월 약정 시", "1년 계약 기준", "연 계약 시", "1년 선납하면"]) for (const period of ["월", "연", "1회", "건당", "1년"]) {
      const price = `${label}${cond} ${period} 45,000원`;
      assert.equal(pricePeriod(price), periodOf(`${period} 45,000원`), `'${price}'의 기간`);
      cells++;
    }
    // 바로 앞 기간 말이 없으면 예전 그대로 맨 앞 기간 말('1년 이용료 300,000원' · '월 기장료 150,000원')
    for (const [price, want] of [["1년 이용료 300,000원", "년"], ["월 기장료 150,000원", "월"], ["비상주 월 30,000원", "월"], ["건당 대행 수수료 50,000원", "건"], ["대행 수수료 50,000원", ""]] as const) { assert.equal(pricePeriod(price), want, `'${price}'의 기간`); cells++; }
    assert.ok(cells >= 140, `칸 ${cells}`);
    const rows = [{ name: "엑스 센터", price: "최소 1년 약정 월 45,000원", url: "https://eks-period2.example.kr/p" }, { name: "와이 센터", price: "비상주 연 300,000원", url: "https://wai-period2.example.kr/p" }, { name: "지 센터", price: "비상주 월 40,000원", url: "https://ji-period2.example.kr/p" }];
    const pool = searchPool();
    for (const item of rows) pool.add({ url: item.url, title: "t", snippet: "s" });
    const tail: string[] = [], cards: Array<{ kind: string; compare?: { items: Array<{ name: string; sub: string; pick?: string }> } }> = [];
    const [, show] = tools.pricedProviderTools({ apply: false });
    const ctx = { ownerHash: "o", planId: null, said: ["서울 마포구 비상주 사무실 가격 비교해 주세요"], now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: { type: string; card?: (typeof cards)[number] }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    await show.run!(ctx, { service: "비상주 사무실", rows, region: "서울 마포구" }, "call-period2");
    const items = cards.find((card) => card.kind === "compare")?.compare?.items ?? [];
    assert.deepEqual(items.filter((item) => item.pick).map((item) => item.name), ["지 센터"], `픽 — ${JSON.stringify(items)}`);
    const cheapest = tail.join("\n\n").split("\n\n").find((line) => line.startsWith("가장 저렴한"));
    assert.ok(cheapest?.includes("지 센터"), `'가장 저렴한' 문장 — ${cheapest ?? tail.join(" / ")}`);
  });

  /*
   * 9) 3번 규칙의 남은 칸 — ⓐ 이음표 없이 이어 쓴 두 몫(' 및 ' · ' - ' · ' ㅣ ' · 빈칸 …) 사이에 덧말(보증금 · 약정 · 부가세 · 꾸밈말)이 끼면 그 말이 어느 몫의 것인지 모른다:
   *      떼어 낸 몫은 따로 적은 몫과 글자까지 같거나 줄째 빠진다(덧말 · 남의 값이 물은 몫에 붙어 카드 · 픽 · 끝 글에 나가면 실패).
   *    ⓑ 줄 이름이 물은 종류를 말해도, 표시 없는 값에 값 이름(가입비 · 관리비 · 보증금 · 설치비 · 우편 대행 · 주차 · 위약금)이 붙었으면 그 종류 값인지 모른다 — 줄째 빠진다.
   *      값 말뿐인 표시 없는 값('월 280,000원')은 예전처럼 그 종류 값으로 남는다(지나치게 빼지 않는다).
   * 2026-12-20 PR #961 3차 깨 보기 셋째: '비상주 월 30,000원 및 보증금 1,000,000원 1인실 월 450,000원' → '비상주 월 30,000원 및 보증금 1,000,000원'(252칸 모두) ·
   *   '가나 비상주 센터' · '가입비 10,000원 · 1인실 월 450,000원' → '가입비 10,000원'이 '가장 저렴해요'(168칸 중 84칸 보임 · 42칸 픽). main 은 두 꼴 모두 줄째 뺐다
   */
  await rule("9) 이음표 없이 이은 두 몫 사이 덧말 · 값 이름 붙은 표시 없는 값 — 따로 적은 몫과 같거나 줄째 빠짐(보여 주기 끝까지)", async () => {
    const MODS = ["보증금 1,000,000원", "12개월 약정 시", "부가세 별도", "VAT 포함", "첫 달 무료", "창가", "할인 중인", "설치비 별도", "1년 계약 기준", "무인"];
    const JOINS = [" 및 ", " ㅣ ", " - ", " + ", " 그리고 ", " ", " & ", "\n"];
    const turn = async (mine: string, rows: Array<{ name: string; price: string }>) => {
      const pool = searchPool();
      const full = rows.map((item, index) => ({ ...item, url: `https://nine${index}-kind.example.kr/p` }));
      for (const item of full) pool.add({ url: item.url, title: "t", snippet: "s" });
      const tail: string[] = [], cards: Array<{ kind: string; compare?: { items: Array<{ name: string; sub: string; pick?: string }> } }> = [];
      const [, show] = tools.pricedProviderTools({ apply: false });
      const ctx = { ownerHash: "o", planId: null, said: [`서울 마포구 ${mine} 가격 비교해 주세요`], now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: { type: string; card?: (typeof cards)[number] }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
      const out = await show.run!(ctx, { service: mine, rows: full, region: "서울 마포구" }, "call-nine") as { dropped?: { kind_mismatch?: number } };
      return { dropped: out.dropped?.kind_mismatch ?? 0, text: JSON.stringify({ items: (cards.find((card) => card.kind === "compare")?.compare?.items ?? []).map((item) => [item.name, item.sub, item.pick ?? ""]), tail }) };
    };
    let cells = 0, shown = 0;
    for (const row of kinded) for (const asked of row.kinds!) for (const other of row.kinds!.filter((kind) => kind !== asked)) for (const [index, mine] of kindMarks(asked).slice(0, 2).entries()) for (const theirs of kindMarks(other).slice(0, 2)) {
      // ⓐ 물은 몫 · 덧말 · 다른 몫 — 앞 표시 · 뒤 괄호 표시 · 값 뒤 표시
      for (const [ours, their] of [[`${mine} 월 30,000원`, `${theirs} 월 450,000원`], [`월 30,000원 (${mine})`, `월 450,000원 (${theirs})`], [`${mine} 월 30,000원~50,000원`, `${theirs} 월 450,000원`]] as const) for (const mod of MODS) for (const join of JOINS) {
        const mixed = `${ours}${join}${mod} ${their}`;
        const out = tools.kindRows(row, [asked.label], [{ name: "엑스 센터", price: mixed, url: "https://nine-a.example.kr/p" }]);
        cells++;
        const label = `${row.id}/${asked.label} ← '${theirs}' · 덧말 '${mod}' · 이음 ${JSON.stringify(join)}: '${mixed}'`;
        if (out.kept.length) assert.equal(out.kept[0]!.price, ours, `${label} → '${out.kept[0]!.price}' (따로 적은 몫 '${ours}' 이거나 줄째 빠져야 해요)`);
        if (index || theirs !== kindMarks(other)[0] || ours.includes("~") || ![" 및 ", " - "].includes(join)) continue;
        const comp = { name: "와이 센터", price: `${mine} 월 40,000원` };
        const got = await turn(mine, [{ name: "엑스 센터", price: mixed }, comp]);
        shown++;
        if (got.dropped) continue;
        assert.equal(got.text, (await turn(mine, [{ name: "엑스 센터", price: ours }, comp])).text, `${label}: 카드 · 픽 · 끝 글이 따로 적은 줄과 달라요`);
      }
      // ⓑ 값 이름 붙은 표시 없는 값 — 줄 이름이 물은 종류만 말해도 줄째 빠진다
      const name = `가나 ${asked.names[0]} 센터`;
      for (const unlabeled of ["가입비 10,000원", "보증금 1,000,000원", "관리비 월 5,000원", "설치비 30,000원", "우편 대행 월 5,000원", "주차 월 100,000원", "위약금 50,000원"]) for (const separator of [" · ", ", ", " / "]) for (const first of [true, false]) {
        const price = first ? `${unlabeled}${separator}${theirs} 월 450,000원` : `${theirs} 월 450,000원${separator}${unlabeled}`;
        const out = tools.kindRows(row, [asked.label], [{ name, price, url: "https://nine-b.example.kr/p" }]);
        cells++;
        assert.equal(out.kept.length, 0, `${row.id}/${asked.label} · 이름 '${name}' · '${price}' → '${out.kept[0]?.price}' (어느 종류 값인지 모르는 값이 물은 종류 값으로)`);
      }
      // 값 말뿐인 표시 없는 값은 그 종류 값으로 남는다
      const plain = tools.kindRows(row, [asked.label], [{ name, price: `월 280,000원, ${theirs} 월 450,000원`, url: "https://nine-c.example.kr/p" }]);
      assert.equal(plain.kept[0]?.price, "월 280,000원", `${row.id}/${asked.label} · 이름 '${name}' · 값 말뿐인 표시 없는 값이 빠졌어요`);
    }
    assert.ok(cells >= 3000 && shown >= 30, `칸 ${cells} · 끝까지 ${shown}`);
    // 깨 보기 그 줄 — 보여 주기 끝까지 1,000,000원 · 가입비가 카드 · 글에 없다
    for (const [service, rows] of [["비상주 사무실", [{ name: "엑스 센터", price: "비상주 월 30,000원 및 보증금 1,000,000원 1인실 월 450,000원" }, { name: "와이 센터", price: "비상주 월 40,000원" }]], ["비상주 사무실", [{ name: "가나 비상주 센터", price: "가입비 10,000원 · 1인실 월 450,000원" }, { name: "와이 센터", price: "비상주 월 40,000원" }]]] as const) {
      const got = await turn(service, rows.map((item) => ({ ...item })));
      assert.ok(!/1,000,000원|가입비/.test(got.text), `${rows[0].price}: ${got.text}`);
    }
  });

  /*
   * 10) 물은 종류 줄은 남는다 — 업체 이름에 서비스 이름 · 곳 이름(표 서비스 notAlone — 코워킹 · 렌탈 오피스처럼 여러 종류를 함께 파는 곳)만 있고 종류 표시 말이 없으면,
   *     가격 글이 물은 종류를 말하거나(비상주 월 33,000원) 종류를 말하지 않을 때(월 30,000원) 그 줄은 빠지지 않는다(main 과 같다).
   * 2026-12-20 PR #961 3차 깨 보기 셋째: '1인 소호' 종류 이름에 코워킹 · 렌탈 오피스 · 서비스드 오피스 · 공용 오피스를 더하자, 비상주를 물은 차례에
   *   '스파크플러스 코워킹 스페이스' | '비상주 월 33,000원' 같은 줄이 이름째 빠졌다(main 은 카드에 보였고 '가장 저렴해요')
   */
  await rule("10) 곳 이름 · 서비스 이름만 든 업체 이름 — 물은 종류 · 종류 없는 가격 글의 줄은 남는다", () => {
    const squashed = (text: string) => text.toLowerCase().replace(/\s+/g, "");
    let cells = 0;
    for (const row of kinded) {
      const marks = row.kinds!.flatMap((kind) => kindMarks(kind)).map(squashed);
      const venue = [...row.names, ...(((row as { notAlone?: Array<{ names: string[] }> }).notAlone ?? []).flatMap((alone) => alone.names))].filter((name) => !marks.some((mark) => squashed(name).includes(mark)));
      for (const asked of row.kinds!) for (const name of venue) for (const business of [`가나 ${name}`, `${name} 마포점`, `스파크 ${name} 센터`]) for (const price of [`${asked.names[0]} 월 33,000원`, "월 30,000원"]) {
        const out = tools.kindRows(row, [asked.label], [{ name: business, price, url: "https://ten-venue.example.kr/p" }]);
        assert.equal(out.kept[0]?.price, price, `${row.id}/${asked.label} · '${business}' | '${price}' → ${out.kept.length ? out.kept[0]!.price : "(줄째 빠짐)"}`);
        cells++;
      }
    }
    const office = kinded.find((row) => row.id === "office")!, nonResident = office.kinds!.find((kind) => kind.names.includes("비상주"))!;
    for (const [business, price] of [["스파크플러스 코워킹 스페이스", "비상주 월 33,000원"], ["마포 렌탈 오피스 센터", "비상주 월 30,000원"], ["르호봇 서비스드 오피스 마포점", "주소지 제공 월 30,000원"], ["가나 공용 오피스", "월 30,000원"], ["가나 코워킹", "비상주 사무실 월 30,000원"]]) {
      const out = tools.kindRows(office, [nonResident.label], [{ name: business, price, url: "https://ten-fixed.example.kr/p" }]);
      assert.equal(out.kept[0]?.price, price, `'${business}' | '${price}' → 빠짐`);
      cells++;
    }
    assert.ok(cells >= 40, `칸 ${cells}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-kind-values: all rules passed");
}
void main();
