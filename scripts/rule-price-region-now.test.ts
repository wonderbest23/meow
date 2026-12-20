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
 *   6) 지역에 매인 서비스(동네 서비스 · 전국 줄 페이지 없음 — 표에서 자동) × 물은 종류 × 지역 출처(이번 말 · 같은 사업 앞 말 · 저장된 지금 사업 · 다른 사업 · 없음) × 가짜 페이지(그 지역 줄 있음 · 없음) —
 *      지역을 알면 읽고 카드, 저장된 지역이면 그렇다고 말함, 다른 사업 지역은 안 씀, 끝내 없으면 등록 페이지가 있든 없든 첫 줄에 '없었어요 · 없어요 · 못 찾'이 없고 지역 한 줄 · '없었어요'는 읽었거나 지역을 안 칸에서만(2026-12-20)
 *      (기대 바꿈 2026-12-20 PR #961 대조: 옛 6 은 물은 종류에 등록 페이지가 없는 칸(1인 소호 자리)을 '없었어요' 허용으로 빼 두어 '소호 오피스 찾아 줘'의 '없었어요'를 통과시켰다 — 그 예외를 없앰)
 *   7) 다른 종류를 보여 주겠다는 끝줄(zero.offers)은 같은 지역 조건에서 다음 차례에 카드를 낸다 · 지역을 모르면 약속 대신 지역 한 줄  8) 웹 줄이 있으면 지역을 몰라도 카드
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

  /*
   * 6 · 7 · 8 — 표에 가격 페이지가 등록된 동네 서비스(표에서 자동: regional + sources)에서 '가격을 공개한 곳은 없었어요'는 그 페이지를 실제로 읽고도 줄이 없을 때만.
   *   2026-12-20 손님 대화 점검 '소호 오피스 찾아 줘': 지역이 없으면 등록 페이지를 한 장도 읽지 않고(지역 없이는 읽을 수 없다 — rule-price-seed-sources 그대로) '없었어요'로 단정했고,
   *   끝줄은 '비상주 값은 공개돼 있는데, 보여 드릴까요?' — 같은 조건(지역 없음)에서는 그 약속도 줄을 낼 수 없었다. 저장된 사업의 지역도 쓰지 않았다.
   *   지역은 이번 말 → 같은 사업 앞 말 → 저장된 지금 사업 순. 다른 사업의 지역은 쓰지 않는다(4 · 2026-12-13). 끝내 없으면 '없었어요' 대신 지역을 묻는 한 줄(표 한 곳).
   * 가짜 페이지(실제 사이트 마크업 모양 — rule-price-seed-sources 와 같은 꼴) · 가짜 fetch · 실제 읽는 길(seedRows) · 실제 AI 0 · 네트워크 0
   */
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const { PRICED_SERVICES, scopedService } = await import("../lib/providers/services");
  const { seedRows, clearSeedMemo } = await import("../lib/providers/seed");
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { startBusiness } = await import("../lib/talk/business");
  const servicesTable = (await import("../data/providers/services.json")).default as unknown as { askRegion?: string };
  type Store = Parameters<typeof startBusiness>[0];
  const store: Store = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const ownerHash = `region-saved-${Date.now()}`;
  const started = await startBusiness(store, ownerHash, "서울 마포구에서 혼자 수제 도시락 가게를 열고 싶어요.");
  const savedPlan = started.ok ? started.business.planId : null;
  const fsCard = (id: string, who: string, dong: string, fee: string) => `<li class="pc-card"><a class="pc-card__who" href="https://www.findsemusa.com/user/semusa/semusaview.do?semusa_id=${id}"><span class="pc-card__id"><strong>${who}</strong><em>${who}회계</em></span></a><span class="pc-card__dong">${dong}</span><dl class="pc-card__stats"><div><dt>기장료 (월)</dt><dd class="fee">${fee}</dd></div></dl></li>`;
  const cwPage = (items: Array<[string, string, string, string]>) => `<script type="application/ld+json">${JSON.stringify({ "@graph": [{ "@type": "ItemList", itemListElement: items.map(([name, , , id]) => ({ "@type": "ListItem", name, url: `https://www.coworkcity.co.kr/offices/${id}` })) }] })}</script>` + items.map(([name, address, price]) => `<div><div class="c"><h3 class="t">${name}</h3><p class="a">${address}<!-- --> <!-- -->3층</p><div><span>과밀</span></div><p><span class="p">${price}<!-- -->원</span></p></div></div>`).join("");
  const zsPage = (items: Array<[string, string, string]>) => `<ul>${items.map(([name, address, price]) => `<li><div role="button"><p class="text-[15px] font-bold text-ink-900">${name}<span>NEW</span></p><p class="text-[12px] text-ink-500 mt-1.5 line-clamp-1">${address}</p><span class="text-[11.5px] text-ink-400">12<!-- -->개월 <!-- -->${price}</span><a class="b" href="/locations/${name.replace(/\s+/g, "-")}">지점 상세 · 계약하기</a></div></li>`).join("")}</ul>`;
  /** 가짜 페이지 — here: 마포구 줄이 있음 / 없음(부산 줄만) */
  const fakeFetch = (here: boolean) => {
    const asked: string[] = [];
    const fetcher = async (url: string) => {
      asked.push(url);
      const at = new URL(url);
      if (at.pathname === "/robots.txt") return new Response("User-agent: *\nAllow: /", { status: 200 });
      const [gu, dong, addr] = here ? ["서울 마포구 망원동", "서울 마포구 합정점", "서울 마포구 양화로 1"] : ["부산 해운대구 우동", "부산 해운대점", "부산 해운대구 센텀로 1"];
      const body = at.hostname.includes("findsemusa") ? `<ul>${fsCard("a1", "가 세무사", gu, "88,000원")}${fsCard("a2", "나 세무사", gu, "99,000원")}</ul>`
        : at.hostname.includes("coworkcity") ? cwPage([[dong, addr, "240,000", "11"]]) : zsPage([[`${dong} 2호`, addr.replace("서울 ", "서울특별시 ").replace("부산 ", "부산광역시 "), "250,000원"]]);
      return new Response(body, { status: 200, headers: { "content-type": "text/html" } });
    };
    return { fetcher, asked };
  };
  type Cell = { region: "now" | "earlier" | "saved" | "other" | "nowhere"; here: boolean };
  const turnOf = async (row: (typeof PRICED_SERVICES)[number], word: string, cell: Cell, webRows: Array<{ name: string; price: string; url: string }> = []) => {
    clearSeedMemo();
    const fake = fakeFetch(cell.here);
    const ask = `${word} 가격 찾아 주세요`;
    const said = cell.region === "now" ? [`서울 마포구에서 ${ask}`] : cell.region === "earlier" ? ["서울 마포구에서 혼자 수제 도시락 가게를 열고 싶어요.", ask] : cell.region === "other" ? ["서울 마포구에서 카페를 하고 있어요.", "세탁소도 새로 열려고요.", ask] : [ask];
    const planId = cell.region === "saved" || cell.region === "other" ? savedPlan : null;
    const events: Array<{ type: string; card?: { kind: string; title?: string; compare?: { items: unknown[] } } }> = [], tail: string[] = [];
    const pool = searchPool();
    for (const item of webRows) pool.add({ url: item.url, title: "t", snippet: "s" });
    const [find, show] = tools.pricedProviderTools({ apply: false, seed: ((service: never, region: string, lines: readonly string[]) => seedRows(service, region, lines, { fetch: fake.fetcher as never })) as never });
    const ctx = { ownerHash, planId, said, now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: never) => events.push(event), searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store } as never;
    const input = { service: word, ...(cell.region === "now" ? { region: "서울 마포구" } : {}) };
    const found = await find.run!(ctx, input, "call-f") as { status?: string; seed?: string };
    if (found.status !== "shown") await show.run!(ctx, { ...input, rows: webRows }, "call-s");
    const card = events.find((event) => event.card?.kind === "compare")?.card;
    const tableHosts = row.sources.map((source) => tools.hostOf(source.url.replace(/\{[^}]*\}/g, "x")));
    return { text: tail.join("\n\n"), card, seed: found.seed, readTable: fake.asked.some((url) => tableHosts.includes(tools.hostOf(url)) && !url.endsWith("/robots.txt")) };
  };
  const NONE = /가격을 공개한 곳은 없었어요|가격을 공개한 곳이 없었어요/;
  // 지역에 매인 서비스 — 동네 서비스 · 전국 줄 페이지 없음(표에서 자동: 지금 세무 · 사무실 · 간판 · 정책자금 · 그 밖). 전국 줄 페이지가 있는 서비스(법인 설립)는 지역 없이도 읽는다
  const regional = PRICED_SERVICES.filter((row) => tools.needsRegion(row));
  /** 서비스마다 물은 종류 상태 — 종류 없음(종류 이름이 아닌 서비스 말) · 종류마다 */
  const asks = (row: (typeof PRICED_SERVICES)[number]) => {
    const kinds = row.kinds ?? [];
    const plain = row.names.find((name) => !kinds.some((kind) => kind.names.some((mark) => name.includes(mark) || mark.includes(name)))) ?? row.names[0]!;
    return [{ word: plain, kinds: [] as string[] }, ...kinds.map((kind) => ({ word: kind.names[0]!, kinds: [kind.label] }))];
  };
  const askRegion = servicesTable.askRegion ?? "";

  await rule("6) 지역 — 이번 말 → 같은 사업 앞 말 → 저장된 지금 사업(그렇다고 말함) · 다른 사업의 지역은 쓰지 않는다 · 끝내 없으면 '없었어요' 대신 지역 한 줄(표)", async () => {
    assert.ok(regional.length >= 2, "표의 지역에 매인 서비스 — 사무실 · 세무 …");
    assert.ok(regional.some((row) => asks(row).some(({ kinds }) => !scopedService(row, kinds).sources.length)), "등록 페이지가 없는 지역 종류(1인 소호 자리 등)도 칸에 든다");
    assert.ok(savedPlan, "저장된 사업");
    assert.ok(askRegion.length > 8, "data/providers/services.json askRegion(지역을 묻는 한 줄)");
    for (const row of regional) for (const { word, kinds } of asks(row)) for (const region of ["now", "earlier", "saved", "other", "nowhere"] as const) for (const here of [true, false]) {
      const out = await turnOf(row, word, { region, here });
      const label = `${row.id} '${word}' · 지역 ${region} · 페이지 ${here ? "마포구 줄" : "다른 곳 줄"}`;
      const scoped = scopedService(row, kinds);
      const known = region === "now" || region === "earlier" || region === "saved";
      if (known) {
        if (scoped.sources.length) assert.ok(out.readTable, `${label}: 지역을 아는데 등록된 가격 페이지를 읽지 않았어요`);
        if (scoped.sources.length && here) assert.ok(out.card, `${label}: 마포구 줄이 있는데 카드가 없어요 — ${out.text}`);
        if (region !== "now") assert.ok(out.text.includes(tools.PRICE_SAY.carried("서울 마포구")), `${label}: 가져온 지역이라고 말하지 않았어요 — ${out.text}`);
        assert.ok(!out.text.includes(askRegion), `${label}: 지역을 아는데 물었어요`);
      } else {
        assert.doesNotMatch(out.text, /마포/, `${label}: 다른 사업 · 없는 지역을 썼어요 — ${out.text}`);
        // 등록 페이지가 있든 없든 — 첫 줄에 못 찾았다는 말 없이 지역을 묻는 한 줄
        assert.doesNotMatch(out.text.split("\n\n")[0] ?? "", /없었어요|없어요|못 찾/, `${label}: 지역을 모르는데 못 찾았다고 했어요 — ${out.text}`);
        assert.doesNotMatch(out.text, NONE, `${label}: 지역을 모르는데 '없었어요' — ${out.text}`);
        assert.ok(out.text.includes(askRegion), `${label}: 지역을 묻는 한 줄이 없어요 — ${out.text}`);
        if (scoped.sources.length) assert.equal(out.seed, "no_region", `${label}: 기록 메모(seed)가 지역 없음으로 갈리지 않았어요`);
      }
      // 일반 판정 — '없었어요'는 표 페이지를 실제로 읽었거나, 지역을 알고 물은 종류에 표 페이지가 없을 때(웹 검색만 한 차례)만
      if (NONE.test(out.text)) assert.ok(out.readTable || (known && !scoped.sources.length), `${label}: 읽지 않은 페이지에 '없었어요' — ${out.text}`);
    }
  });

  await rule("7) 끝줄이 약속한 다음 길은 같은 조건에서 줄을 낸다 — 지역을 알면 그 종류로 다음 차례에 카드, 모르면 약속 대신 지역 한 줄", async () => {
    let promises = 0;
    for (const row of regional) for (const kind of row.kinds ?? []) {
      const offers = (kind.zero as { offers?: string } | undefined)?.offers;
      if (!offers) continue;
      promises++;
      const offered = (row.kinds ?? []).find((item) => item.label === offers);
      assert.ok(offered, `${row.id}/${kind.label}: zero.offers '${offers}'가 종류 표에 없어요`);
      const promise = [kind.zero!.say, kind.zero!.else ?? ""].filter(Boolean);
      // 지역을 앎 — 약속 줄이 나오고, 그 종류로 다음 차례를 돌리면 카드
      const known = await turnOf(row, kind.names[0]!, { region: "now", here: true });
      assert.ok(promise.some((line) => known.text.includes(line)), `${row.id}/${kind.label}: 지역을 아는데 약속 줄이 없어요 — ${known.text}`);
      const next = await turnOf(row, offered!.names[0]!, { region: "now", here: true });
      assert.ok(next.card && (next.card.compare?.items.length ?? 0) >= 1, `${row.id}/${kind.label} → ${offers}: 약속한 다음 길이 카드를 내지 못해요 — ${next.text}`);
      // 지역을 모름 — 약속 줄 대신 지역 한 줄(같은 조건에서 약속을 지킬 수 없다)
      const unknown = await turnOf(row, kind.names[0]!, { region: "nowhere", here: true });
      assert.ok(!promise.some((line) => unknown.text.includes(line)), `${row.id}/${kind.label}: 지역을 모르는데 지킬 수 없는 약속 — ${unknown.text}`);
      assert.ok(unknown.text.includes(askRegion), `${row.id}/${kind.label}: 지역 한 줄이 없어요 — ${unknown.text}`);
    }
    assert.ok(promises >= 1, "다른 종류를 보여 주겠다는 끝줄(zero.offers)이 표에 하나 이상");
  });

  await rule("8) 지역을 몰라도 웹 검색에 나온 가격 줄이 있으면 카드는 그대로", async () => {
    for (const row of regional) {
      const word = asks(row)[0]!.word;
      const out = await turnOf(row, word, { region: "nowhere", here: true }, [{ name: "가나 센터", price: "월 99,000원", url: "https://gana-web.example.kr/p" }]);
      assert.ok(out.card, `${row.id}: 웹 줄이 있는데 카드가 없어요 — ${out.text}`);
      assert.ok(!out.text.includes(askRegion), `${row.id}: 카드가 있는데 지역을 물었어요`);
    }
  });

  await rule("9) 손님이 지역을 말했으면 다시 묻지 않는다 — 동네 이름 표(areas)의 모든 이름 × 쓰는 꼴(시도 + 동네 · 동네에서 · 동네역 근처)은 지역으로 읽히고 표의 시군구로 간다", async () => {
    const { regionInLine } = await import("../lib/providers/region");
    const { placeOf } = await import("../lib/providers/place");
    const areas = (await import("../data/providers/regions.json")).default.areas as Record<string, string>;
    let cells = 0;
    for (const [area, where] of Object.entries(areas)) {
      const [sido, unit] = where.split("|");
      for (const line of [`${sido} ${area}에서 세무사 기장료 비교해 주세요`, `${area}에서 소호 사무실 찾아 주세요`, `${sido} ${area} 쪽 비상주 사무실 가격 알려 주세요`, `${area.replace(/역$/, "")}역 근처 세무사 가격`]) {
        const found = regionInLine(line);
        assert.ok(found, `'${line}': 지역을 못 읽었어요`);
        const place = placeOf(found);
        assert.ok(place && place.sido === sido && (!place.unit || place.unit === unit), `'${line}' → '${found}' → ${JSON.stringify(place)} (표: ${where})`);
        cells++;
      }
      // 지역을 말한 차례에는 지역을 묻는 한 줄이 없다(줄 0개인 보여 주기 차례)
      for (const row of regional) {
        const tail: string[] = [];
        const [, show] = tools.pricedProviderTools({ apply: false });
        const said = `${sido} ${area}에서 ${row.names[0]} 가격 찾아 주세요`;
        await show.run!({ ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-20T08:00:00Z"), emit: () => undefined, searched: searchPool(), turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never, { service: row.names[0], rows: [] }, "call-a");
        assert.ok(!tail.join("\n\n").includes(askRegion), `'${said}': 지역을 말했는데 물었어요 — ${tail.join(" / ")}`);
      }
    }
    for (const line of ["서면으로 제출해 주세요", "계약 내용은 서면에 적어 두세요", "송도하다"]) assert.equal(regionInLine(line), "", `'${line}'은 지역이 아니에요`);
    assert.ok(cells >= Object.keys(areas).length * 4, `칸 ${cells}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-region-now: all rules passed");
}
void main();
