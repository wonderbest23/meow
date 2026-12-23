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
 *   7) 다른 종류를 보여 주겠다는 끝줄(zero.offers)은 같은 지역 조건에서 다음 차례에 카드를 낸다 · 지역을 모르면 약속 대신 지역 한 줄
 *   8) 지역을 모르면 웹 줄이 있어도 먼저 지역을 묻는다 · 한 번 물은 뒤에는 지역 없이도 웹 줄로 카드(기대 바꿈 2026-12-22 — 아래 8번 주석 · scripts/rule-region-pick.test.ts)
 */
/** 한자 수 말(일 ~ 구천구백구십구 · 만 단위) — 지역 이름과 같은 꼴이 있으면 짧은 답으로 읽지 않는다(12번) */
const NUMBER_WORDS = (() => {
  const digits = ["", "이", "삼", "사", "오", "육", "칠", "팔", "구"], out = new Set<string>();
  for (const thousand of [null, ...digits]) for (const hundred of [null, ...digits]) for (const ten of [null, ...digits]) {
    const word = `${thousand === null ? "" : `${thousand}천`}${hundred === null ? "" : `${hundred}백`}${ten === null ? "" : `${ten}십`}`;
    if (word) { out.add(word); out.add(`${word}만`); }
  }
  for (const digit of digits) out.add(`${digit}만`);
  return out;
})();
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
  const turnOf = async (row: (typeof PRICED_SERVICES)[number], word: string, cell: Cell, webRows: Array<{ name: string; price: string; url: string }> = [], /** 바로 앞 AI 말 — 지역을 이미 한 번 물은 차례를 만들 때 */ before?: string) => {
    clearSeedMemo();
    const fake = fakeFetch(cell.here);
    const ask = `${word} 가격 찾아 주세요`;
    const said = cell.region === "now" ? [`서울 마포구에서 ${ask}`] : cell.region === "earlier" ? ["서울 마포구에서 혼자 수제 도시락 가게를 열고 싶어요.", ask] : cell.region === "other" ? ["서울 마포구에서 카페를 하고 있어요.", "세탁소도 새로 열려고요.", ask] : [ask];
    const planId = cell.region === "saved" || cell.region === "other" ? savedPlan : null;
    const events: Array<{ type: string; card?: { kind: string; title?: string; compare?: { items: unknown[] } } }> = [], tail: string[] = [];
    const pool = searchPool();
    for (const item of webRows) pool.add({ url: item.url, title: "t", snippet: "s" });
    const [find, show] = tools.pricedProviderTools({ apply: false, seed: ((service: never, region: string, lines: readonly string[]) => seedRows(service, region, lines, { fetch: fake.fetcher as never })) as never });
    const ctx = { ownerHash, planId, said, history: before ? [{ role: "assistant", text: before }] : [], now: () => new Date("2026-12-20T08:00:00Z"), emit: (event: never) => events.push(event), searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store } as never;
    const input = { service: word, ...(cell.region === "now" ? { region: "서울 마포구" } : {}) };
    const found = await find.run!(ctx, input, "call-f") as { status?: string; seed?: string };
    if (found.status !== "shown") await show.run!(ctx, { ...input, rows: webRows }, "call-s");
    const card = events.find((event) => event.card?.kind === "compare")?.card;
    const tableHosts = row.sources.map((source) => tools.hostOf(source.url.replace(/\{[^}]*\}/g, "x")));
    return { text: tail.join("\n\n"), card, regionCards: events.filter((event) => event.card?.kind === "region").length, seed: found.seed, readTable: fake.asked.some((url) => tableHosts.includes(tools.hostOf(url)) && !url.endsWith("/robots.txt")) };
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

  /*
   * 8 — 기대 바꿈(2026-12-22). 옛 8: '지역을 몰라도 웹 검색에 나온 가격 줄이 있으면 카드는 그대로'(지역 없이 웹부터 찾고, 줄이 없을 때만 지역을 물었다).
   *   사장님(운영 캡처 '소호 오피스 찾아 줘'): "소호오피스를 찾을 때 지역을 고르게 해 줘야 하는 거 아니야?" — 동네에서 찾는 일은 찾기 전에 지역부터 고르게 한다(물음 한 줄 + 지역 고르기 카드).
   *   그래서 지역을 모르는 첫 차례에는 웹 줄이 있어도 비교 카드가 아니라 물음이다. 옛 8 의 '웹 줄이 있으면 카드'는 지역을 한 번 물은 뒤의 차례(손님이 고르지 않고 다시 찾아 달라고 함)에서 그대로 지킨다 — 같은 물음을 되풀이하지 않는다.
   *   전체 규칙(모든 서비스 × 종류 × 길 · 카드가 보내는 글의 왕복)은 scripts/rule-region-pick.test.ts
   */
  await rule("8) 지역을 모르면 웹 줄이 있어도 먼저 지역을 묻는다(물음 + 지역 카드) · 한 번 물은 뒤에는 지역 없이도 웹 줄로 카드", async () => {
    const web = [{ name: "가나 센터", price: "월 99,000원", url: "https://gana-web.example.kr/p" }];
    for (const row of regional) {
      const word = asks(row)[0]!.word;
      const first = await turnOf(row, word, { region: "nowhere", here: true }, web);
      assert.equal(first.card, undefined, `${row.id}: 지역을 고르기 전에 비교 카드 — ${first.text}`);
      assert.equal(first.text, askRegion, `${row.id}: 물음 한 줄만 — ${first.text}`);
      assert.equal(first.regionCards, 1, `${row.id}: 지역 고르기 카드 ${first.regionCards}장`);
      const again = await turnOf(row, word, { region: "nowhere", here: true }, web, askRegion);
      assert.ok(again.card, `${row.id}: 한 번 물은 뒤 · 웹 줄이 있는데 카드가 없어요 — ${again.text}`);
      assert.ok(!again.text.includes(askRegion), `${row.id}: 한 번 물은 뒤에 또 물었어요 — ${again.text}`);
      assert.equal(again.regionCards, 0, `${row.id}: 한 번 물은 뒤에 또 지역 카드`);
    }
  });

  await rule("9) 손님이 지역을 말했으면 다시 묻지 않는다 — 동네 이름 표(areas)의 모든 이름 × 쓰는 꼴(시도 + 동네 · 동네에서 · 동네역 근처)은 지역으로 읽히고 표의 시군구로 간다", async () => {
    const { regionInLine } = await import("../lib/providers/region");
    const { placeOf } = await import("../lib/providers/place");
    const areas = (await import("../data/providers/regions.json")).default.areas as Record<string, string>;
    const ordinaryNames = new Set(((await import("../data/providers/regions.json")).default as unknown as { ordinary?: { names: string[] } }).ordinary?.names ?? []);
    let cells = 0;
    for (const [area, where] of Object.entries(areas)) {
      const [sido, unit] = where.split("|");
      for (const line of [`${sido} ${area}에서 세무사 기장료 비교해 주세요`, `${area}에서 소호 사무실 찾아 주세요`, `${sido} ${area} 쪽 비상주 사무실 가격 알려 주세요`, `${area.replace(/역$/, "")}역 근처 세무사 가격`]) {
        // 기대 바꿈(2026-12-20 PR #961 3차 깨 보기): 흔한 낱말이기도 한 동네 이름(표 ordinary — 서면)은 '에서'만으로는 지역이 아니다('계약은 서면에서 하고 사무실 알아봐 주세요'가 부산 서면이 됐다 · 10번)
        if (ordinaryNames.has(area) && line === `${area}에서 소호 사무실 찾아 주세요`) { assert.equal(regionInLine(line), "", `'${line}': 흔한 낱말 이름 + '에서'만`); cells++; continue; }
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

  await rule("10) 지역을 묻고 받은 짧은 답(마포구요 · 강남이요 · 해운대 · 서울 · 판교요 · 성수동이요 · 부산 서면이요)은 지역 — 표의 모든 이름 × 짧은 답 꼴. 흔한 낱말이기도 한 이름(표 ordinary)과 '역사 · 역할' 같은 말은 지역이 아니다", async () => {
    // 2026-12-20 PR #961 대조 2차: 지역 한 줄('어느 동네에서 찾을까요?')에 손님이 '마포구요' · '강남이요'로 답하면 지역을 못 읽어 같은 질문을 되풀이할 뻔했다.
    //   거꾸로 '서면에서 서명해 주세요' · '서면역할 분담' · '마곡역사 앞'은 지역으로 읽었다
    const { regionInLine } = await import("../lib/providers/region");
    const table = (await import("../data/providers/regions.json")).default as unknown as { sido: string[]; sigungu: string[]; areas: Record<string, string>; ordinary?: { names: string[]; why: string; joined?: string[] } };
    /** 이름 + '이'가 흔한 낱말인 말(고양이) — 그 말로 시작하는 짧은 답은 지역이 아니다 */
    const joined = table.ordinary?.joined ?? [];
    const emd = (await import("../lib/korea-emd.json")).default as unknown as Record<string, string>;
    const ordinary = new Set(table.ordinary?.names ?? []);
    assert.ok(ordinary.size >= 1 && (table.ordinary?.why ?? "").trim().length >= 8, "흔한 낱말 표와 까닭");
    // 시군구 온이름 → 시도(줄인 이름 · 흔한 낱말에 시도를 붙여 볼 때)
    const sidoOf = new Map<string, string>();
    for (const value of Object.values(emd)) for (const part of value.split(";")) { const [sido, unit] = part.split("|"); for (const word of (unit ?? "").split(" ").filter(Boolean)) if (!sidoOf.has(word)) sidoOf.set(word, sido!); }
    const stems = new Map<string, string>();
    for (const full of table.sigungu) { const stem = full.replace(/[시군구]$/, ""); if (stem !== full && stem.length >= 2 && !stems.has(stem)) stems.set(stem, full); }
    const known = new Set([...table.sido, ...table.sigungu, ...stems.keys(), ...Object.keys(table.areas)]);
    for (const name of ordinary) assert.ok(known.has(name), `흔한 낱말 표의 '${name}'은 지역 이름 표에 있어야`);
    const batchim = (word: string) => { const code = word.charCodeAt(word.length - 1) - 0xac00; return code >= 0 && code % 28 !== 0; };
    const weak = (name: string) => ["", ".", batchim(name) ? "이요" : "요", batchim(name) ? "이에요" : "예요", "입니다", "에서요"].map((tail) => `${name}${tail}`);
    const strong = (name: string) => [" 쪽이요", "쪽이요", " 근처요"].map((tail) => `${name}${tail}`);
    let cells = 0;
    const isRegion = (line: string, name: string) => { const found = regionInLine(line); assert.ok(found && found.replace(/\s+/g, "").includes(name.replace(/\s+/g, "")), `'${line}' → '${found}'(지역 '${name}'을 못 읽었어요)`); cells++; };
    const notRegion = (line: string) => { assert.equal(regionInLine(line), "", `'${line}'은 지역이 아니에요`); cells++; };
    // 시군구 온이름 · 시도 — 흔한 낱말이 아니면 그대로 · 요 · 이요 …
    for (const name of [...table.sigungu, ...table.sido]) if (!ordinary.has(name)) for (const line of [...weak(name), ...strong(name)]) isRegion(line, name);
    // 줄인 이름 · 동네 이름 — 흔한 낱말이면 시도를 앞에 붙이거나 쪽 · 근처 · 역일 때만
    const short = new Map<string, string>([...[...stems].map(([stem, full]) => [stem, sidoOf.get(full) ?? ""] as [string, string]), ...Object.entries(table.areas).map(([area, where]) => [area, where.split("|")[0]!] as [string, string])]);
    for (const [name, sido] of short) {
      if (table.sido.includes(name)) continue;
      if (ordinary.has(name)) { for (const line of weak(name)) notRegion(line); }
      // 기대 바꿈(2026-12-20 PR #961 3차 깨 보기 둘째): 이름 + '이'가 흔한 낱말(표 ordinary.joined — 고양이)이면 그 꼴('고양이요')은 지역이 아니다 — 고양 · 진주 · 경주 …가 흔한 낱말 표에서 빠져 짧은 답으로 읽히게 됐다
      // 기대 바꿈(2026-12-20 PR #961 3차 깨 보기 셋째): 수 말과 같은 이름(이천 · 사천 = 2천 · 4천)의 짧은 답('이천이요')은 예산 · 수량 답과 같아 지역이 아니다(12번)
      else for (const line of weak(name)) if (joined.some((word) => line.startsWith(word)) || (NUMBER_WORDS.has(name) && !line.endsWith("에서요"))) notRegion(line); else isRegion(line, name);
      for (const line of strong(name)) isRegion(line, name);
      if (sido) for (const tail of ["", batchim(name) ? "이요" : "요"]) isRegion(`${sido} ${name}${tail}`, name);
      if (!name.endsWith("역")) {
        isRegion(`${name}역이요`, `${name}역`); notRegion(`${name}역사 앞 가게`); notRegion(`${name}역할 나눠 주세요`); notRegion(`${name}역량을 키우고 싶어요`); notRegion(`${name}역대 매출이에요`);
        for (const word of ["역효과가 나요", "역주행 중이에요", "역부족이에요", "역발상으로 가요", "역차별이에요"]) notRegion(`${name}${word}`);
        // 역 + 토씨 · 장소 말은 main 처럼 역이다(2026-12-20 PR #961 독립 대조 7차: '강남역이 가까운 · 마포역을 기준으로 · 강남역도'를 놓쳐 손님이 말한 지역을 되물었다)
        for (const tail of ["이 가까운 사무실", "을 기준으로 사무실", "도 괜찮아요", "만 보면 돼요", "과 가까운 곳", "이랑 홍대 사이", "하고 가까운 곳", "은 비싸요", "으로 가요", "입구 근처", "사거리 사무실", "출구 앞 가게", "에서요", "근처에서 찾아 주세요", "앞에 있어요", "도요", "쪽으로 가요", "이에요", "일대 사무실",
          // 8차 대조: main 은 '역' 뒤를 무엇이든 받았다 — 역 + 이음 말 · 자리 말도 역이다('역'으로 시작하는 낱말만 아니다)
          "인데 사무실", "이면 좋겠어요", "이라서 좋아요", "이나 홍대", "이든 상관없어요", "이고 싶어요", "이지만 괜찮아요", "이니까 가까워요", "쯤 사무실", "정도면 돼요", "보다 싼 곳", "처럼 가까운 곳", "말고 다른 곳",
          "옆 사무실", "뒤 골목", "맞은편 건물", "건너편 사무실", "도보 5분", "방면 사무실", "근방 사무실", "반경 1km", "기준으로 찾아요", "바로 앞", "아래 상가", "위쪽 사무실", "한가운데", "과의 거리", "이랑은 달라요",
          "점 매장", "광장 앞", "동쪽 출구", "사거리에서", "경유 버스", "행 버스", "임 ㅋㅋ",
          // 9차 대조: 막을 낱말의 앞머리(사 · 모 · 학 · 경 · 대 · 술 · 적 · 설 · 작)로 시작하는 역 쪽 말도 역이다 — 막을 낱말은 그 뒤가 끊길 때만 막는다
          "사무실 비상주 얼마예요", "모텔 근처", "모임 장소", "학원 근처", "경찰서 쪽 사무실", "대로변 사무실", "술집 골목", "적당한 곳", "설치 기사", "사우나 옆", "대학로", "작은 사무실", "대합실", "대로 사무실", "대로변", "광 사무실", "대형 빌딩"]) isRegion(`${name}역${tail}`, `${name}역`);
      }
    }
    // 시도 + '역 …'은 main 처럼 시도다 — 역을 막는 낱말('역사')이어도 시도 이름은 남는다(2026-12-20 PR #961 독립 대조 9차 탐침: '서울역사 박물관 앞에서 사무실' main '서울' → '')
    for (const sido of table.sido) for (const tail of ["역사 박물관 앞에서 사무실", "역 근처 사무실", "역대로 찾아 주세요"]) isRegion(`${sido}${tail}`, sido);
    // 동네 + 동 · 시도 + 동네
    // 기대 바꿈(2026-12-20 PR #961 3차 깨 보기): '서면에서 소호 사무실 찾아 주세요'는 지역이 아니다 — 흔한 낱말 이름은 '에서'만으로 읽지 않는다(아래 ⓔ)
    for (const [line, name] of [["성수동이요", "성수동"], ["합정동이요", "합정동"], ["판교동이요", "판교동"], ["천호동요", "천호동"], ["부산 서면이요", "부산 서면"], ["서울 마포구요", "서울 마포구"], ["서면역 근처요", "서면역"], ["서면 쪽 사무실 찾아 주세요", "서면"], ["부산 서면에서 소호 사무실 찾아 주세요", "서면"], ["성남 수정구요", "성남 수정구"], ["수원시 영통구요", "수원시 영통구"]] as const) isRegion(line, name);
    // 흔한 낱말로 쓴 문장 — 서비스를 찾는 말이 없으면 '에서 · 에'가 붙어도 지역이 아니다
    for (const name of ordinary) for (const template of ["{n}에서 서명해 주세요", "{n}에 맞게 고쳐 주세요", "{n}에서 막혔어요"]) notRegion(template.replace("{n}", name));
    for (const line of ["서면으로 주세요", "서면에 적어 주세요", "서면에서 동의받아야 해요", "서면 동의서 양식", "계약은 서면에서 진행", "역삼각형 로고 만들어 줘", "성수기에는 비싸요", "일산화탄소 경보기 설치", "1분당 3천원이에요", "1분당에 얼마예요", "기장이요", "수정이요", "고양이요", "상주요", "예산에서 빼 주세요", "보안 강화에 신경 써 주세요"]) notRegion(line);
    /*
     * ⓔ 흔한 낱말 이름 + '에서 · 에'는 같은 말에 동네 서비스(세무사 · 사무실)가 있어도 지역이 아니다 — 지역임이 분명한 꼴(시도 앞 · 역 · 쪽 · 근처 · 시군구동 뒤붙이)일 때만.
     *    3차 깨 보기: '계약은 서면에서 하고 사무실 알아봐 주세요' · '세무사 계약은 서면에서 하나요?' → '서면'(가격 찾기 · 신청서 지역 칸으로 들어갔다)
     */
    for (const name of ordinary) for (const template of ["계약은 {n}에서 하고 사무실 알아봐 주세요", "세무사 계약은 {n}에서 하나요?", "세무사 상담은 {n}에서 해도 되나요?", "{n}에서 세무사랑 계약해야 하나요", "{n}에서 소호 사무실 찾아 주세요", "{n}에 사무실 계약서 내야 해요"]) notRegion(template.replace("{n}", name));
    /*
     * ⓕ 읽은 지역은 있는 이름뿐 — 시도 · 시도 온이름(서울시 · 경기도) · 시군구 · 그 줄인 이름 · 동네 표 · 법정동(lib/korea-emd.json) · 이름+역. 시도를 붙였으면 그 시도 안의 이름.
     *    3차 깨 보기: '강남도요'('강남도 봐 주세요') → '강남도' · '마포시요' → '마포시' · '부산 강남이요' → '부산 강남' — 없는 지역 이름이 카드 제목과 글에 나갔다
     */
    const sidosOf = new Map<string, Set<string>>();
    const addSido = (name: string, sido: string) => { if (!sidosOf.has(name)) sidosOf.set(name, new Set()); sidosOf.get(name)!.add(sido); };
    for (const [dong, value] of Object.entries(emd)) for (const part of value.split(";")) { const [sido, unit] = part.split("|"); addSido(dong, sido!); for (const word of (unit ?? "").split(" ").filter(Boolean)) { addSido(word, sido!); const stem = word.replace(/[시군구]$/, ""); if (stem !== word && stem.length >= 2) addSido(stem, sido!); } }
    for (const [area, where] of Object.entries(table.areas)) addSido(area, where.split("|")[0]!);
    const SIDO_FULL = new Set(["서울시", "부산시", "대구시", "인천시", "광주시", "대전시", "울산시", "세종시", "경기도", "강원도", "제주도", "서울특별시", "부산광역시", "대구광역시", "인천광역시", "광주광역시", "대전광역시", "울산광역시"]);
    const real = (found: string) => {
      const words = found.split(" ").filter(Boolean);
      const last = words.at(-1)!.replace(/역$/, "");
      const sido = words.length === 2 ? words[0]!.replace(/(?:특별시|광역시|시|도)$/, "") : "";
      if (table.sido.includes(words.at(-1)!) || SIDO_FULL.has(words.at(-1)!)) return words.length === 1;
      return sidosOf.has(last) && (!sido || (table.sido.includes(sido) && sidosOf.get(last)!.has(sido)));
    };
    const fake = (line: string) => { const found = regionInLine(line); assert.ok(!found || real(found), `'${line}' → '${found}'(없는 지역 이름)`); cells++; };
    for (const line of ["강남도요", "마포도요", "부산도요", "서울도요", "판교도요", "마포시요", "강남시요", "부산 강남이요", "부산 판교요", "서울 해운대요", "서울 수정구요", "대구 마포구요"]) fake(line);
    for (const [name] of short) for (const tail of ["도요", "시요", "군이요"]) fake(`${name}${tail}`);
    for (const [name, sido] of short) for (const other of table.sido.filter((item) => item !== sido).slice(0, 3)) fake(`${other} ${name}${batchim(name) ? "이요" : "요"}`);
    assert.ok(cells >= 1500, `칸 ${cells}`);
  });

  /*
   * 11) 예전에 읽던 지역은 그대로 · 없는 지역을 손님 말로 만들지 않는다
   *   ⓐ 흔한 낱말 표(ordinary)에 없는 모든 시군구 이름(온이름 · 줄인 이름) × '에서 · 에' 부탁 문장 · 짧은 답 '에서요' → 그 지역(옛 코드가 읽던 꼴 — '진주에서 세무사 기장료 비교해 주세요')
   *   ⓑ 흔한 낱말 표는 '에서 · 에'가 붙어도 흔한 낱말로 쓰이는 이름뿐이고, 표의 이름마다 흔한 낱말로 쓴 문장('{이름}에 맞게' …)은 지역이 아니다(10번)
   *   ⓒ 짧은 답은 있는 이름 가운데 시도 · 시군구(온이름 · 줄인 이름) · 동네 표 · 세 글자 넘는 법정동만 — 두 글자 법정동(수동 · 이동 · 작동 · 변동 · 행동 · 동면 …)은 흔한 낱말과 같아 짧은 답으로 읽지 않는다
   *      그 '지역'이 다음 가격 찾기에 앞 말 지역으로 쓰이지 않는다(regionPlan)
   * 2026-12-20 PR #961 3차 깨 보기 둘째: 흔한 낱말 표에 고양 · 진주 · 경주 · 구미 …가 들어가 '진주에서 세무사 기장료 비교해 주세요'를 못 읽었고(옛 코드는 읽음),
   *   짧은 답이 법정동 '수동'을 읽어 ['자동이체로 할까요?', '수동이요', '비상주 사무실 가격 찾아 주세요']가 '수동'에서 찾았다
   */
  await rule("11) 예전에 읽던 지역은 그대로('진주에서 세무사 …') · 두 글자 법정동 짧은 답('수동이요')은 지역 아님 · 앞 말 지역으로도 안 씀", async () => {
    const { regionInLine } = await import("../lib/providers/region");
    const table = (await import("../data/providers/regions.json")).default as unknown as { sido: string[]; sigungu: string[]; areas: Record<string, string>; ordinary: { names: string[]; joined?: string[] } };
    const emd = (await import("../lib/korea-emd.json")).default as unknown as Record<string, string>;
    const ordinary = new Set(table.ordinary.names);
    let cells = 0;
    const stems = table.sigungu.map((full) => full.replace(/[시군구]$/, "")).filter((stem, index) => stem !== table.sigungu[index] && stem.length >= 2);
    for (const name of new Set([...table.sigungu, ...stems])) {
      if (ordinary.has(name)) continue;
      for (const template of ["{n}에서 세무사 기장료 비교해 주세요", "{n}에 사무실 알아봐 주세요", "{n}에서 카페 하려고요 비상주 사무실 가격 알려 주세요", "{n}에서 세무사 찾아 주세요", "{n}에서요"]) {
        const line = template.replace("{n}", name), found = regionInLine(line);
        assert.ok(found.replace(/\s+/g, "").includes(name), `'${line}' → '${found}'(지역 '${name}'을 못 읽었어요)`);
        cells++;
      }
    }
    // 흔한 낱말 표는 짧게 — 큰 시군구 이름이 '에서 · 에'로 못 읽히지 않게(표의 이름은 흔한 낱말 뜻이 사업 대화에 흔한 것만 · 까닭은 표에)
    for (const name of ["진주", "고양", "경주", "구미", "이천", "공주", "광명", "오산", "사천", "구리", "양주", "남해", "동해", "부여", "유성", "고성", "광산"]) assert.ok(!ordinary.has(name), `흔한 낱말 표의 '${name}'`);
    const known = new Set([...table.sido, ...table.sigungu, ...stems, ...Object.keys(table.areas)]);
    const batchim = (word: string) => { const code = word.charCodeAt(word.length - 1) - 0xac00; return code >= 0 && code % 28 !== 0; };
    for (const dong of Object.keys(emd)) {
      if (dong.length > 2 || known.has(dong)) continue;
      for (const line of [dong, `${dong}${batchim(dong) ? "이요" : "요"}`, `${dong}${batchim(dong) ? "이에요" : "예요"}`, `${dong}입니다`]) { assert.equal(regionInLine(line), "", `'${line}'은 지역이 아니에요`); cells++; }
    }
    const office = (await import("../lib/providers/services")).PRICED_SERVICES.find((row) => row.id === "office")!;
    for (const answer of ["수동이요", "이동이요", "변동이요", "행동이요", "동면이요"]) {
      const plan = tools.regionPlan(office, "", ["자동이체로 할까요?", answer, "비상주 사무실 가격 찾아 주세요"]);
      assert.equal(plan.region, "", `['자동이체로 할까요?', '${answer}', …] → '${plan.region}'`);
      cells++;
    }
    // 세 글자 넘는 법정동 · 시군구 짧은 답은 그대로 지역(지역을 묻고 받은 답) — 기대 바꿈(3차 깨 보기 셋째): '이천이요'는 수 말(2천)이라 지역 아님(12번) · 시를 붙인 '이천시요'는 지역
    for (const [line, name] of [["성수동이요", "성수동"], ["역삼동이요", "역삼동"], ["진주요", "진주"], ["경주요", "경주"], ["이천시요", "이천시"], ["구미요", "구미"], ["고양시요", "고양시"], ["강남역은 어때요", "강남역"], ["잠실역까지 가요", "잠실역"]] as const) { assert.ok(regionInLine(line).includes(name), `'${line}' → '${regionInLine(line)}'`); cells++; }
    assert.ok(cells >= 1500, `칸 ${cells}`);
  });

  /*
   * 12) ⓐ 지역임이 분명하면 읽는다 — 흔한 낱말 이름(표 ordinary)도 그 이름을 품은 시도('부산 기장') · 그 구의 시('용인 수지')를 바로 앞에 붙였으면 '에서 · 에' 부탁 문장에서 지역이다(main 과 같다)
   *     ⓑ 수 말과 같은 이름(이천 · 사천 — 한자 수 말 표 전부와 겹치는 이름)의 짧은 답(그대로 · 요 · 이요 · 이에요 · 에요 · 입니다)은 지역 아님 · 앞 말 지역으로도 안 씀.
   *        시도를 앞에 붙였거나('경기 이천이요') 시를 붙였거나('이천시요') '에서'로 부탁한 말('이천에서 카페 해요')은 지역
   * 2026-12-20 PR #961 3차 깨 보기 셋째: '부산 기장에서 세무사 찾아 주세요' → ''(75칸 · main 은 '부산 기장') · regionPlan(세무사, ['카페 창업 준비해요','이천이요','세무사 기장료 비교해 주세요']) → 이천(main 은 지역을 물음)
   */
  await rule("12) 시도 · 시를 앞에 붙인 흔한 낱말 이름은 지역 · 수 말과 같은 이름의 짧은 답('이천이요')은 지역 아님", async () => {
    const { regionInLine } = await import("../lib/providers/region");
    const table = (await import("../data/providers/regions.json")).default as unknown as { sido: string[]; sigungu: string[]; areas: Record<string, string>; ordinary: { names: string[] } };
    const emd = (await import("../lib/korea-emd.json")).default as unknown as Record<string, string>;
    const services = (await import("../lib/providers/services")).PRICED_SERVICES;
    const tax = services.find((row) => row.id === "tax")!, office = services.find((row) => row.id === "office")!;
    let cells = 0;
    // ⓐ 시도 + 흔한 낱말 시군구 이름 · 시 + 흔한 낱말 구 이름
    const sidosOf = new Map<string, Set<string>>(), cityOf = new Map<string, Set<string>>();
    for (const value of Object.values(emd)) for (const part of value.split(";")) {
      const [sido = "", unit = ""] = part.split("|"), words = unit.split(" ").filter(Boolean);
      for (const word of words) for (const name of [word, word.replace(/[시군구]$/, "")]) { if (!sidosOf.has(name)) sidosOf.set(name, new Set()); sidosOf.get(name)!.add(sido); }
      if (words.length === 2) { const ward = words[1]!.replace(/[시군구]$/, ""); if (!cityOf.has(ward)) cityOf.set(ward, new Set()); cityOf.get(ward)!.add(words[0]!.replace(/시$/, "")); }
    }
    for (const name of table.ordinary.names) {
      if (!sidosOf.has(name) || table.sido.includes(name)) continue;
      for (const prefix of [...sidosOf.get(name)!, ...(cityOf.get(name) ?? [])]) for (const template of ["{p} {n}에서 세무사 찾아 주세요", "{p} {n}에 비상주 사무실 알아봐 주세요", "{p} {n}에서 카페 하려고요"]) {
        const line = template.replace("{p}", prefix).replace("{n}", name), found = regionInLine(line);
        assert.ok(found.replace(/\s+/g, "").includes(name), `'${line}' → '${found}'(지역 '${prefix} ${name}'을 못 읽었어요)`);
        cells++;
      }
    }
    const carried = tools.regionPlan(tax, "", ["부산 기장에서 카페 해요", "세무사 기장료 비교해 주세요"]);
    assert.deepEqual([carried.region, carried.carried], ["부산 기장", true], `앞 말 '부산 기장' → ${JSON.stringify(carried)}`);
    // ⓑ 수 말과 같은 이름
    const known = new Set([...table.sigungu, ...table.sigungu.map((full) => full.replace(/[시군구]$/, "")), ...Object.keys(table.areas), ...Object.keys(emd)]);
    const numbers = [...NUMBER_WORDS].filter((word) => known.has(word));
    assert.ok(numbers.includes("이천") && numbers.includes("사천"), `수 말과 같은 이름 ${numbers.join(" · ")}`);
    const batchim = (word: string) => { const code = word.charCodeAt(word.length - 1) - 0xac00; return code >= 0 && code % 28 !== 0; };
    for (const name of numbers) {
      for (const line of [name, `${name}.`, `${name}${batchim(name) ? "이요" : "요"}`, `${name}${batchim(name) ? "이에요" : "예요"}`, `${name}입니다`, `${name}요`]) { assert.equal(regionInLine(line), "", `'${line}'은 수 말이에요`); cells++; }
      for (const row of [tax, office]) for (const ask of ["예산은 얼마예요?", "어느 동네에서 찾을까요?"]) {
        const plan = tools.regionPlan(row, "", ["카페 창업 준비해요", ask, `${name}${batchim(name) ? "이요" : "요"}`, row.id === "tax" ? "세무사 기장료 비교해 주세요" : "비상주 사무실 가격 찾아 주세요"]);
        assert.equal(plan.region, "", `${row.id} · '${name}' 짧은 답 → 앞 말 지역 '${plan.region}'`);
        cells++;
      }
      const sido = [...(sidosOf.get(name) ?? [])][0];
      for (const line of [`${name}에서 카페 해요`, `${name}에서 세무사 찾아 주세요`, `${name}에서요`, ...(table.sigungu.includes(`${name}시`) ? [`${name}시요`] : []), ...(sido ? [`${sido} ${name}${batchim(name) ? "이요" : "요"}`] : []), `${name} 쪽이요`]) {
        assert.ok(regionInLine(line).includes(name), `'${line}' → '${regionInLine(line)}'(지역)`);
        cells++;
      }
    }
    assert.ok(cells >= 100, `칸 ${cells}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-region-now: all rules passed");
}
void main();
