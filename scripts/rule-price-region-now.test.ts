import assert from "node:assert/strict";

/*
 * 규칙: 가격 찾기의 글 · 카드 제목에 나오는 지역은 손님의 '이번 말'에서 온다.
 *   이번 말에 지역이 없으면 — 동네에서 받는 서비스(표의 regional: 세무 · 사무실 …)만 이 대화 앞 말의 지역을 쓰고, 그렇다고 글이 말한다.
 *   전국에서 맡기는 서비스(regional: false — 상표 · 단말기 · 통신판매업 신고 · 로고)와 전국 줄(area 전국)에는 지역이 글 · 제목 어디에도 없다.
 * 2026-12-09 손님 대화 점검 5차: 앞 차례의 '인천 연수구'가 상표(14)에, '청주'가 단말기(16)에, '울산'이 통신판매업(18) · 로고(19)에 붙었다.
 * 판정은 코드 한 곳(lib/providers/tools.ts regionPlan). 칸(실제 AI · 네트워크 0):
 *   1) 전국 서비스 + 앞 말의 지역 — 글 · 카드 제목에 그 지역 없음(줄이 있을 때 · 없을 때)
 *   2) AI 가 지역 칸에 앞 말의 지역을 넣어도 이번 말에 없으면 쓰지 않는다
 *   3) 이번 말에 지역이 있고 줄이 전국이면 — 제목 · 첫 줄에 지역 없음, 전국 줄이라는 한 줄에만 이번 말의 지역('인천 연수구에서도 맡길 수 있는, 지역과 상관없는 곳' — 17차 13)
 *   4) 동네 서비스 + 이번 말에 지역 없음 + 앞 말에 지역 — 그 지역으로 찾고 '지역을 따로 말하지 않으셔서 …' 한 줄
 *   5) 동네 서비스 + 이번 말의 지역 — 예전 그대로(제목 · 첫 줄에 그 지역, 가져왔다는 줄 없음)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const tools = await import("../lib/providers/tools") as typeof import("../lib/providers/tools") & Record<string, unknown>;
  const { searchPool } = await import("../lib/providers/pool");

  /** 한 차례 — said: 이 대화 손님 말(마지막이 이번 말). rows: 코드가 읽은 줄 수 · national: 그 줄이 전국 줄인가 */
  const run = async (said: string[], input: Record<string, unknown>, opts: { rows: number; national?: boolean; label?: string }) => {
    const events: Array<{ type: string; card?: { kind: string; title: string } }> = [], tail: string[] = [];
    const seen: { region?: string; said?: readonly string[] } = {};
    const rows = Array.from({ length: opts.rows }, (_, i) => ({ name: `업체 ${i + 1}`, price: `${(i + 9) * 10_000}원`, unit: "값", region: "", url: `https://p${i}.example.kr/price`, place: null }));
    const seed = async (_row: unknown, region: string, lines: readonly string[]) => { seen.region = region; seen.said = lines; return { rows, scope: opts.rows ? (opts.national ? "national" : "unit") : "none", label: opts.national ? "전국" : opts.label ?? region, hosts: [], read: [], skipped: [] }; };
    const [find, show] = tools.pricedProviderTools({ apply: false, seed: seed as never });
    const ctx = { ownerHash: "o", planId: null, said, now: () => new Date("2026-12-09T08:00:00Z"), emit: (event: never) => events.push(event), searched: searchPool(), turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    const out = await find.run!(ctx, input, "call-1") as { status?: string };
    if (out.status !== "shown") await show.run!(ctx, { ...input, rows: [] }, "call-2");
    const card = events.find((event) => event.card?.kind === "compare")?.card;
    return { text: tail.join("\n\n"), title: card?.title ?? "", seen };
  };
  const EARLIER = {
    incheon: "법인을 세우려는데 법무사 비용이 얼마나 들어요? 인천 연수구 기준으로 비교해 주세요",
    cheongju: "청주에 미용실 간판을 달려고 하는데 견적이 어느 정도인지 근처 업체로 알려 주세요",
    ulsan: "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요",
  };

  await rule("1) 전국 서비스 + 앞 말의 지역 — 글 · 카드 제목에 그 지역 없음", async () => {
    for (const [earlier, now, service, rows, place] of [
      [EARLIER.incheon, "브랜드 이름을 상표로 등록하고 싶어요. 변리사 비용을 세 곳 정도 비교해 주세요", "상표 출원 변리사", 4, /인천|연수구/],
      [EARLIER.cheongju, "카드 단말기랑 키오스크를 놓으려는데 어디가 얼마인지 비교해 주세요", "카드 단말기 키오스크", 5, /청주/],
      [EARLIER.ulsan, "통신판매업 신고를 대신 해 주는 곳과 비용을 알려 주세요", "통신판매업 신고 대행", 0, /울산/],
      [EARLIER.ulsan, "가게 홍보용 로고를 만들어 주는 곳이 얼마인지 비교해 주세요", "로고 제작", 0, /울산/],
    ] as const) {
      const out = await run([earlier, now], { service }, { rows, national: true });
      assert.doesNotMatch(out.text, place, `${service} 글에 앞 말의 지역: ${out.text.split("\n\n")[0]}`);
      assert.doesNotMatch(out.title, place, `${service} 카드 제목에 앞 말의 지역: ${out.title}`);
    }
  });

  await rule("2) AI 가 지역 칸에 앞 말의 지역을 넣어도 이번 말에 없으면 쓰지 않는다", async () => {
    const out = await run([EARLIER.ulsan, "가게 홍보용 로고를 만들어 주는 곳이 얼마인지 비교해 주세요"], { service: "로고 제작", region: "울산" }, { rows: 0 });
    assert.doesNotMatch(out.text, /울산/, out.text);
    const tax = await run([EARLIER.ulsan, "브랜드 이름을 상표로 등록하고 싶어요"], { service: "상표 출원", region: "울산" }, { rows: 3, national: true });
    assert.doesNotMatch(`${tax.text} ${tax.title}`, /울산/, tax.text);
  });

  // 17차 13: 예전 기대('어느 지역에서나' — 지역 이름 없이)를 바꿈 — 물은 지역을 그 한 줄에만 넣어 그곳에서도 맡길 수 있다고 한다. 그 줄 밖(제목 · 첫 줄 · 다른 줄)에는 여전히 없다
  await rule("3) 이번 말의 지역 + 전국 줄 — 제목 · 첫 줄에 지역 없음, 전국 줄이라는 한 줄에만 이번 말의 지역", async () => {
    const out = await run([EARLIER.incheon], { service: "법인 설립 법무사", region: "인천 연수구" }, { rows: 4, national: true });
    const line = (tools.PRICE_SAY.national as (region?: string) => string)("인천 연수구");
    assert.equal(line, "인천 연수구에서도 맡길 수 있는, 지역과 상관없는 곳의 공개 가격이에요.");
    assert.doesNotMatch(out.title, /인천|연수구/, out.title);
    assert.ok(out.text.includes(line), out.text);
    assert.doesNotMatch(out.text.replace(line, ""), /인천|연수구/, out.text);
    assert.doesNotMatch(out.text.split("\n\n")[0]!, /인천|연수구/, "첫 줄에 지역 없음");
  });

  await rule("4) 동네 서비스 + 이번 말에 지역 없음 + 앞 말에 지역 — 그 지역으로 찾고 그렇다고 말한다", async () => {
    const out = await run(["대구 수성구에서 음식점을 해요", "세무사 기장료도 가격 공개된 곳으로 비교해 주세요"], { service: "세무사 기장료" }, { rows: 0 });
    assert.ok(out.text.includes("지역을 따로 말하지 않으셔서"), `가져온 지역이라고 말한다: ${out.text}`);
    const tax = await run([EARLIER.cheongju, "세무사 기장료도 비교해 주세요"], { service: "세무사 기장료" }, { rows: 3, label: "청주" });
    assert.equal(tax.seen.region, "청주", "앞 말의 지역으로 찾는다");
    assert.ok(tax.text.includes((tools.PRICE_SAY as unknown as Record<string, (r: string) => string>).carried("청주")), tax.text);
  });

  await rule("5) 동네 서비스 + 이번 말의 지역 — 예전 그대로", async () => {
    const out = await run([EARLIER.ulsan, "광주 서구에서 온라인 쇼핑몰을 해요. 세무사 기장료가 가격이 공개된 곳으로 얼마인지 찾아 주세요"], { service: "세무사 기장료", region: "광주 서구" }, { rows: 4 });
    assert.match(out.title, /^광주 서구 /, out.title);
    assert.match(out.text.split("\n\n")[0] ?? "", /^가격을 공개한 곳에서 광주 서구 /, out.text); // 2026-12-10 점검 7차: 첫 줄 어순이 '가격을 공개한 곳에서 X를'(scripts/rule-price-intro-order.test.ts)
    assert.doesNotMatch(out.text, /울산|따로 말하지 않으셔서/, out.text);
    assert.deepEqual(out.seen.said, ["광주 서구에서 온라인 쇼핑몰을 해요. 세무사 기장료가 가격이 공개된 곳으로 얼마인지 찾아 주세요"], "동 · 동네를 더 찾을 때도 이번 말만 본다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-region-now: all rules passed");
}
void main();
