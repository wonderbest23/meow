import assert from "node:assert/strict";

/*
 * 규칙: 종류가 있는 서비스(표 kinds — 비상주 사무실 · 1인 소호 자리 / 카드 단말기 · 키오스크 · 포스)에서 손님이 종류 하나를 물었으면
 *   (1) 그 종류의 줄만 카드에 든다 — 다른 종류의 표시 말(표 kinds[].names: 비상주 · 주소만 · 사업자등록 주소 …)이 이름 · 가격 글에 든 줄, 표가 다른 종류의 출처로만 등록한 사이트의 줄,
 *       코드가 읽은 줄 중 다른 종류(kind)의 줄은 빠진다. 검색 · AI 가 넘긴 줄(show_price_compare)과 코드가 읽은 줄(seed)이 같은 문을 지난다.
 *   (2) 빼고 나서 남은 줄이 없으면 그 차례는 못 찾은 차례 — 카드 없음 · 끝줄은 그 종류의 zero 한 문장(8차 11 과 같은 답)
 *   (3) 줄 글의 영문 약어에는 손님 말 표(data/talk/customer-words.json latin.glosses)의 쉬운 말 — 'VAT 포함' → '부가세 포함'
 *   종류를 묻지 않았거나 둘 다 물었으면 거르지 않는다.
 * 2026-12-10 손님 대화 점검 9차 11 "부산 서면에서 1인 소호오피스를 구하고 있어요. 월 얼마인지 …": 카드 '부산 서면 1인 소호 · 공유오피스 자리 가격'에
 *   '코워크시티(전국 동일가, 개인 비상주)' · '월 20,000원 (VAT 포함)' 한 줄 — 비상주 값이 소호 자리 카드에(종류가 틀림). 코드가 읽은 줄이 아니라 검색 → AI 줄 길:
 *   종류는 코드가 읽는 페이지(scopedService)만 걸렀고, show_price_compare 가 받은 줄에는 종류 문이 없었다(8차에는 AI 가 줄 없이 불러 우연히 맞았다).
 * 칸(실제 AI · 네트워크 0): 1) 표의 종류 있는 서비스 × 물은 종류 × 다른 종류 × (이름에 표시 말 · 가격에 표시 말 · 다른 종류 출처 사이트) → 카드 없음 · 끝줄 zero
 *   2) 같은 칸의 제 종류 줄(검색에 나온 아무 사이트)은 카드에 남는다 — 지나치게 빼지 않는다 · 종류를 안 물음 / 둘 다 물음은 그대로
 *   3) 코드가 읽은 줄의 kind 문(kindRows)  4) 9차 11 그대로  5) 표의 약어 모두 — 카드 줄 글에 영문 약어가 남지 않고 쉬운 말
 *   6) 섞인 줄(물은 종류 값 + 다른 종류 값)은 빠지지 않고 물은 종류의 값 마디만 남는다(2026-12-20 '소호 오피스' 0곳) · 값 뒤 괄호의 다른 종류 표시는 그 값의 종류(줄째 빠짐)  7) 뺀 줄 수는 dropped.kind_mismatch
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
type Kind = { label: string; names: string[] };
type Card = { kind: string; compare?: { title: string; items: Array<{ name: string; sub: string; url: string }> } };

async function main() {
  const tools = await import("../lib/providers/tools") as typeof import("../lib/providers/tools") & Record<string, unknown>;
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const { searchPool } = await import("../lib/providers/pool");
  const words = (await import("../data/talk/customer-words.json")).default as unknown as { latin: { glosses: Array<{ term: string; word: string }> } };
  const turn = async (service: string, said: string, rows: Array<{ name: string; price: string; url: string }>, region?: string) => {
    const tail: string[] = [], cards: Card[] = [];
    const pool = searchPool();
    for (const row of rows) pool.add({ url: row.url, title: "t", snippet: "s" });
    const [, show] = tools.pricedProviderTools({ apply: true });
    const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-10T08:00:00Z"), emit: (event: { type: string; card?: Card }) => { if (event.type === "card" && event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    await show.run!(ctx, { service, rows, ...(region ? { region } : {}) }, "call-k");
    return { text: tail.join("\n\n"), compare: cards.find((card) => card.kind === "compare")?.compare ?? null };
  };
  const hostOnlyOf = (row: (typeof PRICED_SERVICES)[number], label: string) => {
    const hosts = (source: { url: string }) => tools.hostOf(source.url.replace(/\{[^}]*\}/g, "x"));
    return [...new Set(row.sources.filter((source) => source.label === label).map(hosts))].filter((host) => host && !row.sources.some((source) => hosts(source) === host && source.label !== label));
  };
  const kinded = PRICED_SERVICES.filter((row) => (row.kinds ?? []).length > 1);

  await rule("1) 물은 종류 × 다른 종류의 줄(이름 · 가격의 표시 말 · 다른 종류 출처 사이트) → 카드 없음 · 끝줄은 그 종류의 다음 길", async () => {
    assert.ok(kinded.length >= 2, "종류 있는 서비스가 표에 있다(사무실 · 카드 단말기)");
    for (const row of kinded) for (const asked of row.kinds as Kind[]) for (const other of (row.kinds as Kind[]).filter((kind) => kind !== asked)) {
      const said = `서울 마포구에서 ${asked.names[0]} 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요`;
      const crafted: Array<{ why: string; rows: Array<{ name: string; price: string; url: string }> }> = [];
      for (const marker of other.names) {
        crafted.push({ why: `이름에 '${marker}'`, rows: [{ name: `가나 오피스(${marker})`, price: "월 20,000원", url: "https://ganaoffice.example.kr/p" }] });
        crafted.push({ why: `가격에 '${marker}'`, rows: [{ name: "다라 센터", price: `${marker} 월 33,000원`, url: "https://dara.example.kr/p" }] });
      }
      for (const host of hostOnlyOf(row, other.label)) crafted.push({ why: `다른 종류 출처 ${host}`, rows: [{ name: "마바 지점", price: "월 25,000원", url: `https://www.${host}/branch/1` }] });
      for (const cell of crafted) {
        const { text, compare } = await turn(asked.names[0]!, said, cell.rows, "서울 마포구");
        assert.equal(compare, null, `${row.id}/${asked.label} ← ${other.label} ${cell.why}: 카드가 나왔다 ${JSON.stringify(compare?.items)}`);
        const want = (tools.zeroNextLine as (r: unknown, have: unknown, kinds?: readonly string[]) => string)(row, { apply: false }, [asked.label]); // 줄이 다 빠진 차례 · 신청하겠다는 말 없음 → 신청 카드 없음(2026-12-10 점검 11차 11)
        assert.equal(text.split("\n\n").at(-1), want, `${row.id}/${asked.label} ← ${cell.why}: 끝줄 — ${text}`);
      }
    }
  });

  await rule("2) 제 종류 줄은 남는다 · 종류를 안 물음 / 둘 다 물음은 거르지 않는다", async () => {
    for (const row of kinded) {
      const kinds = row.kinds as Kind[];
      for (const asked of kinds) {
        const mine = { name: `가나 ${asked.names[0]} 기본형`, price: "월 30,000원", url: "https://gana-mine.example.kr/p" };
        const { compare } = await turn(asked.names[0]!, `서울 마포구 ${asked.names[0]} 가격 알려 주세요`, [mine], "서울 마포구");
        assert.deepEqual(compare?.items.map((item) => item.name), [mine.name], `${row.id}/${asked.label}: 제 종류 줄이 빠졌다`);
      }
      const other = { name: `다라 ${kinds[1]!.names[0]}`, price: "월 40,000원", url: "https://dara-other.example.kr/p" };
      // 종류 이름이 아닌 서비스 말(사무실 · 비즈니스 센터)이 있으면 — 종류를 안 물은 차례
      const plain = row.names.find((name) => !kinds.some((kind) => kind.names.some((marker) => name.includes(marker) || marker.includes(name))));
      if (plain) {
        const none = await turn(plain, `서울 마포구 ${plain} 가격 비교해 주세요`, [other], "서울 마포구");
        assert.equal(none.compare?.items.length, 1, `${row.id}: 종류를 안 물었는데('${plain}') 걸렀다`);
      }
      const both = await turn(kinds.map((kind) => kind.names[0]).join(" · "), `서울 마포구 ${kinds.map((kind) => kind.names[0]).join(", ")} 가격 비교해 주세요`, [other], "서울 마포구");
      assert.equal(both.compare?.items.length, 1, `${row.id}: 종류를 모두 물었는데 걸렀다`);
    }
  });

  await rule("3) 코드가 읽은 줄 — kind 가 다른 종류면 빠지고, 물은 종류면 표시 말과 상관없이 남는다", () => {
    const kindRows = tools.kindRows as ((row: unknown, kinds: readonly string[], rows: readonly unknown[]) => { kept: unknown[]; wrong: number }) | undefined;
    assert.ok(kindRows, "lib/providers/tools.ts kindRows");
    for (const row of kinded) {
      const kinds = row.kinds as Kind[];
      const [a, b] = [kinds[0]!, kinds[1]!];
      const rows = [{ name: "가 지점", price: "1년 240,000원", url: "https://a.example.kr/1", kind: b.label }, { name: `나 지점 ${b.names[0]} 겸용`, price: "1년 250,000원", url: "https://a.example.kr/2", kind: a.label }];
      const out = kindRows!(row, [a.label], rows);
      assert.deepEqual(out.kept, [rows[1]], `${row.id}: 코드가 읽은 줄의 종류 문`);
      assert.equal(out.wrong, 1);
    }
  });

  await rule("4) 9차 11 그대로 — 비상주 줄 하나는 소호 자리 카드에 들지 않고 8차 11 과 같은 못 찾은 답", async () => {
    const office = PRICED_SERVICES.find((row) => row.id === "office")!;
    const desk = (office.kinds as Kind[]).find((kind) => kind.label.includes("소호"))!;
    const said = "부산 서면에서 1인 소호오피스를 구하고 있어요. 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요";
    const { text, compare } = await turn("1인 소호오피스", said, [{ name: "코워크시티(전국 동일가, 개인 비상주)", price: "월 20,000원 (VAT 포함)", url: "https://www.coworkcity.co.kr/offices" }], "부산 서면");
    assert.equal(compare, null, "카드가 나왔다");
    // 22차 11: 비상주에만 맞는 주의(사업자등록 주소)는 없고, 끝줄은 비상주 제안 + 소호 · 공유오피스 문의 글(scripts/rule-price-zero-kind-cautions.test.ts)
    assert.equal(text, [tools.PRICE_SAY.noneIntro("부산 서면", desk.label, ""), tools.zeroNextLine(office, { apply: false }, [desk.label])].join("\n\n"), text);
    assert.ok(text.includes((desk as Kind & { zero: { else: string } }).zero.else), "비상주 제안 한 문장");
    // 이름에 표시 말이 없어도 표가 비상주 출처로 등록한 사이트(코워크시티)의 줄이면 빠진다
    const host = await turn("1인 소호오피스", said, [{ name: "코워크시티 서면점", price: "월 20,000원", url: "https://www.coworkcity.co.kr/offices/busan" }], "부산 서면");
    assert.equal(host.compare, null, "비상주 출처 사이트 줄이 소호 자리 카드에");
  });

  await rule("5) 줄 글의 영문 약어는 표의 쉬운 말 — 'VAT 포함' → '부가세 포함'", async () => {
    const glosses = words.latin.glosses;
    assert.ok(glosses.some((gloss) => gloss.term === "VAT" && gloss.word === "부가세"), "표에 VAT → 부가세");
    for (const { term, word } of glosses) {
      const { compare } = await turn("세무사 기장", "서울 마포구 세무사 기장료 비교", [{ name: `가나 세무(${term} 안내)`, price: `월 100,000원 (${term} 포함)`, url: "https://gana-tax.example.kr/p" }, { name: "다라 세무", price: `월 120,000원 ${term} 별도`, url: "https://dara-tax.example.kr/p" }], "서울 마포구");
      assert.ok(compare, `${term}: 카드`);
      for (const item of compare!.items) {
        assert.doesNotMatch(`${item.name} ${item.sub}`, new RegExp(`(?<![A-Za-z])${term}(?![A-Za-z])`), `${term}: 줄 글에 약어가 남음 — ${item.name} / ${item.sub}`);
        assert.match(`${item.name} ${item.sub}`, new RegExp(word), `${term}: 쉬운 말이 없다 — ${item.name} / ${item.sub}`);
      }
    }
    const one = await turn("세무사 기장", "서울 마포구 세무사 기장료", [{ name: "가나 세무", price: "월 20,000원 (VAT 포함)", url: "https://gana-tax.example.kr/q" }], "서울 마포구");
    assert.equal(one.compare?.items[0]?.sub, "월 20,000원 (부가세 포함)");
  });

  await rule("6) 섞인 줄은 물은 종류의 값을 버리지 않는다 — 표의 종류 있는 서비스 × 물은 종류 × 다른 종류 × 다른 종류 표시 말 × 섞인 모양 → 카드에 남고 sub 는 물은 종류의 값 마디만", async () => {
    // 2026-12-20 손님 대화 점검: '소호 오피스 찾아 줘' — 공유오피스 페이지가 흔히 함께 적는 '1인실 월 450,000원부터 · 비상주 월 50,000원' · '월 300,000원 (사업자등록 주소 가능)'이 통째로 빠져 0곳
    let cells = 0;
    for (const row of kinded) for (const asked of row.kinds as Kind[]) for (const other of (row.kinds as Kind[]).filter((kind) => kind !== asked)) for (const marker of other.names) {
      const mine = asked.names[0]!;
      const shapes = [
        { why: "가격 글에 두 종류 값", name: "가나 센터", price: `${mine} 월 450,000원부터 · ${marker} 월 50,000원`, want: "450,000원" },
        // 기대 바꿈(2026-12-20 PR #961 대조): 값 바로 뒤 괄호의 표시 말은 그 값의 종류다 — '월 300,000원 (1인실)'의 값은 1인실 값이라 비상주 카드에 남지 않는다(값마다 종류를 묶음 · scripts/rule-price-kind-values.test.ts)
        { why: "값 뒤 괄호의 다른 종류 표시 — 그 값은 다른 종류(줄째 빠짐)", name: "가나 센터", price: `월 300,000원 (${marker} 가능)`, want: "" },
        { why: "이름은 물은 종류 · 가격 글에 다른 종류 마디", name: `가나 ${mine}`, price: `월 280,000원, ${marker} 월 50,000원`, want: "280,000원" },
      ];
      for (const shape of shapes) {
        const { compare } = await turn(mine, `서울 마포구 ${mine} 월 얼마인지 가격 찾아 주세요`, [{ name: shape.name, price: shape.price, url: "https://gana-mixed.example.kr/p" }], "서울 마포구");
        const label = `${row.id}/${asked.label} ← ${other.label} '${marker}' · ${shape.why}`;
        if (!shape.want) { assert.equal(compare, null, `${label}: 다른 종류에 묶인 값이 카드에 — ${JSON.stringify(compare?.items)}`); cells++; continue; }
        assert.equal(compare?.items.length, 1, `${label}: 물은 종류의 값이 든 줄이 빠졌어요`);
        const sub = compare!.items[0]!.sub;
        assert.ok(sub.includes(shape.want), `${label}: 물은 종류 값이 없어요 — '${sub}'`);
        assert.ok(!/(?<![\d,])50,000원/.test(sub) && !sub.replace(/\s+/g, "").includes(marker.replace(/\s+/g, "")), `${label}: 다른 종류의 값 · 표시 말이 남았어요 — '${sub}'`);
        cells++;
      }
    }
    assert.ok(cells >= 30, `칸 ${cells}개`);
  });

  await rule("7) 종류 문이 뺀 줄은 까닭과 함께 수로 남는다 — show_price_compare 결과 dropped.kind_mismatch", async () => {
    const office = PRICED_SERVICES.find((row) => row.id === "office")!;
    const desk = (office.kinds as Kind[]).find((kind) => kind.label.includes("소호"))!;
    const pool = searchPool();
    const rows = [{ name: "가 비상주", price: "비상주 월 30,000원", url: "https://a-only.example.kr/p" }, { name: "나 센터", price: "1인실 월 400,000원 · 비상주 월 50,000원", url: "https://b-mixed.example.kr/p" }, { name: "다 센터", price: "월 350,000원", url: "https://c-mine.example.kr/p" }];
    for (const row of rows) pool.add({ url: row.url, title: "t", snippet: "s" });
    const [, show] = tools.pricedProviderTools({ apply: false });
    const ctx = { ownerHash: "o", planId: null, said: [`서울 마포구 ${desk.names[0]} 가격`], now: () => new Date("2026-12-10T08:00:00Z"), emit: () => {}, searched: pool, turn: { say: [], tail: [], cards: 0, question: "" }, store: {} } as never;
    const out = await show.run!(ctx, { service: desk.names[0], rows, region: "서울 마포구" }, "call-d") as { shown?: number; dropped?: Record<string, number> };
    assert.equal(out.shown, 2, `남은 줄 ${out.shown}(섞인 줄 · 제 종류 줄)`);
    assert.equal(out.dropped?.kind_mismatch, 1, `dropped ${JSON.stringify(out.dropped)}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-kind-rows: all rules passed");
}
void main();
