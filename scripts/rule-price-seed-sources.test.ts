import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 가격을 공개한 페이지는 코드가 읽어 줄을 만들고, 지역은 코드가 맞춘다 — AI 가 업체 · 지역을 고르지 않는다.
 * 2026-12-09 손님 대화 점검 2차: 세무사 1곳뿐(대구 수성구인데 출처는 동구 · 광주는 모음 페이지), 사무실 3건 모두 0곳, 1곳뿐인데 [모두 보기].
 * 칸(실제 AI 0 · 네트워크 0 — 가짜 페이지 · 가짜 fetch):
 *   1) 서비스 표 — 줄마다 sources(빈 줄 = 아직 못 찾음, 웹 검색 길만). 읽는 법은 아는 것만 · 주소는 https 글자 그대로 · {page} 는 pages 표가 있을 때만
 *   2) 동네 이름 표(areas)의 시도 · 시군구는 행정구역 원본(lib/korea-emd.json)에 있는 이름뿐 · 허브 표도 같다
 *   3) 지역 판정 — 주소 · 동 이름 · 손님 말 → 시도 | 시군구(같은 이름 동은 페이지 지역으로 가른다)
 *   4) 읽는 법 — 줄은 업체 상세 주소(읽은 목록 페이지는 줄이 아니다) · 가격은 원 값 · 줄마다 지역 글
 *   5) 고르기 — 목표 시군구 안의 줄만 · 없으면 시도 전체로 넓히고 '○○ 전체' · robots.txt 가 막은 페이지는 열지 않는다 · 한 번에 SEED_PAGES_MAX 장까지
 *   6) 도구 — 읽은 줄이 있으면 카드 + 글을 코드가 내고 차례를 닫는다 · 3곳 못 되면 몇 곳 · 어디서 · 넓혔으면 그 사실 · 카드가 없으면 카드를 말하지 않는다
 *   7) [모두 보기]는 새 화면이 더 보여 줄 때만(넷 이상 · 표 · 사진) — 줄 셋 이하 가격 카드에는 없다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/* 가짜 페이지 — 실제 사이트의 마크업 모양만 따른 합성 자료(이름 · 가격은 지어낸 시험 값) */
const fsCard = (id: string, who: string, office: string, dong: string, fee: string) => `<li class="pc-card"><a class="pc-card__who" href="https://www.findsemusa.com/user/semusa/semusaview.do?semusa_id=${id}"><span class="pc-card__id"><strong>${who}</strong><em>${office}</em></span></a><span class="pc-card__dong">${dong}</span><dl class="pc-card__stats"><div><dt>기장료 (월)</dt><dd class="fee">${fee}</dd></div></dl></li>`;
const fsPage = (...cards: string[]) => `<html><body><ul>${cards.join("")}</ul></body></html>`;
const cwPage = (items: Array<[string, string, string, string]>) => `<script type="application/ld+json">${JSON.stringify({ "@graph": [{ "@type": "ItemList", itemListElement: items.map(([name, , , id]) => ({ "@type": "ListItem", name, url: `https://www.coworkcity.co.kr/offices/${id}` })) }] })}</script>` +
  items.map(([name, address, price]) => `<div><div class="c"><h3 class="t">${name}</h3><p class="a">${address}<!-- --> <!-- -->3층</p><div><span>과밀</span></div><p><span class="p">${price}<!-- -->원</span></p></div></div>`).join("");
const zsPage = (items: Array<[string, string, string]>) => `<ul>${items.map(([name, address, price]) => `<li><div role="button"><p class="text-[15px] font-bold text-ink-900">${name}<span>NEW</span></p><p class="text-[12px] text-ink-500 mt-1.5 line-clamp-1">${address}</p><span class="text-[11.5px] text-ink-400">12<!-- -->개월 <!-- -->${price}</span><a class="b" href="/locations/${name.replace(/\s+/g, "-")}">지점 상세 · 계약하기</a></div></li>`).join("")}</ul>`;

function fakeFetch(pages: Record<string, string>, robots: Record<string, string> = {}) {
  const asked: string[] = [];
  const fetcher = async (url: string) => {
    asked.push(url);
    const parsed = new URL(url);
    if (parsed.pathname === "/robots.txt") return new Response(robots[parsed.origin] ?? "User-agent: *\nAllow: /", { status: 200 });
    const body = pages[url];
    return body === undefined ? new Response("not found", { status: 404 }) : new Response(body, { status: 200, headers: { "content-type": "text/html" } });
  };
  return { fetcher, asked };
}

async function main() {
  const { PRICED_SERVICES, matchService } = await import("../lib/providers/services");
  const { SEED_READERS, SEED_PAGES_MAX, seedRows, readFindsemusaHub, readCoworkcityOffices, readZaksimspaceLocations, robotsAllows, clearSeedMemo, hubPages } = await import("../lib/providers/seed");
  const { placeOf, placeWithin } = await import("../lib/providers/place");
  const { pricedProviderTools, PRICE_SAY, FIND_PRICED } = await import("../lib/providers/tools");
  const { compareHasAll, COMPARE_CARD_ITEMS } = await import("../lib/talk/compare");
  const emd = JSON.parse(read("lib/korea-emd.json")) as Record<string, string>;
  const known = new Set<string>();
  for (const value of Object.values(emd)) for (const part of value.split(";")) { const [sido, unit] = part.split("|"); known.add(`${sido}|${unit}`); known.add(`${sido}|${unit.split(" ")[0]}`); known.add(sido); }
  const tax = PRICED_SERVICES.find((row) => row.id === "tax")!, office = PRICED_SERVICES.find((row) => row.id === "office")!;

  await rule("1) 서비스 표 — 줄마다 sources · 읽는 법은 아는 것 · https 주소 · 빈 줄은 웹 검색 길만", () => {
    for (const row of PRICED_SERVICES) {
      assert.ok(Array.isArray(row.sources), `${row.id} sources 칸`);
      for (const source of row.sources) {
        assert.ok(SEED_READERS.includes(source.reader), `${row.id}/${source.id} 읽는 법: ${source.reader}`);
        assert.match(source.url, /^https:\/\/[a-z0-9.-]+\//, `${source.id} https 주소`);
        assert.equal(source.url.includes("{page}"), Boolean(source.pages), `${source.id} {page} 는 pages 표와 함께`);
        assert.ok(/[가-힣]/.test(source.unit), `${source.id} 가격 단위`);
      }
    }
    assert.ok(tax.sources.length >= 1 && office.sources.length >= 2, "세무사 · 사무실은 읽는 곳이 있다");
    assert.ok(!JSON.stringify(PRICED_SERVICES).includes("bisangju.com"), "robots.txt 가 모든 봇을 막은 곳은 넣지 않는다");
  });

  await rule("2) 동네 이름 표 · 허브 표의 시도 · 시군구는 행정구역 원본에 있는 이름뿐", () => {
    const regions = JSON.parse(read("data/providers/regions.json")) as { areas: Record<string, string> };
    for (const [name, value] of Object.entries(regions.areas)) assert.ok(known.has(value), `${name} → ${value}`);
    const hubs = JSON.parse(read("data/providers/sources/findsemusa-hubs.json")) as { pages: Array<{ path: string; sido: string; sigungu?: string }> };
    for (const hub of hubs.pages) { assert.match(hub.path, /^[a-z0-9-]+(\/[a-z0-9-]+)*$/, hub.path); assert.ok(known.has(hub.sigungu ? `${hub.sido}|${hub.sigungu}` : hub.sido), `${hub.path} → ${hub.sido} ${hub.sigungu ?? ""}`); }
  });

  await rule("3) 지역 판정 — 주소 · 동 · 손님 말 → 시도 | 시군구, 같은 이름 동은 페이지 지역으로", () => {
    const cases: Array<[string, string | null, { sido: string; unit?: string } | null]> = [
      ["대구 수성구", null, { sido: "대구", unit: "수성구" }], ["광주 서구", null, { sido: "광주", unit: "서구" }], ["춘천", null, { sido: "강원", unit: "춘천시" }], ["전주", null, { sido: "전북", unit: "전주시" }],
      ["서울 성수동", null, { sido: "서울", unit: "성동구" }], ["부산 서면", null, { sido: "부산", unit: "부산진구" }], ["판교", null, { sido: "경기", unit: "성남시 분당구" }], ["대전 둔산동", null, { sido: "대전", unit: "서구" }], ["인천 송도", null, { sido: "인천", unit: "연수구" }],
      ["성수동에서 비상주 사무실 가격 비교해 줘", null, { sido: "서울", unit: "성동구" }],
      ["경상남도 창원시 의창구 봉곡동 34-1", null, { sido: "경남", unit: "창원시 의창구" }], ["전북특별자치도 전주시 완산구 효자동3가 1692-6", null, { sido: "전북", unit: "전주시 완산구" }], ["서울특별시 동대문구 왕산로 22(신설동)", null, { sido: "서울", unit: "동대문구" }],
      ["황금동", "대구|수성구", { sido: "대구", unit: "수성구" }], ["대구 신천동", "대구|수성구", { sido: "대구", unit: "동구" }], ["화정동", "광주|", { sido: "광주", unit: "서구" }], ["광주 오룡동", "전북|전주시", { sido: "광주", unit: "북구" }],
      ["고양이 카페", null, null],
    ];
    for (const [text, hint, want] of cases) {
      const [sido, unit] = (hint ?? "").split("|");
      assert.deepEqual(placeOf(text, hint ? (unit ? { sido, unit } : { sido }) : null), want, text);
    }
    assert.equal(placeWithin({ sido: "전북", unit: "전주시 완산구" }, { sido: "전북", unit: "전주시" }, "unit"), true, "목표 시 안의 구");
    assert.equal(placeWithin({ sido: "대구", unit: "동구" }, { sido: "대구", unit: "수성구" }, "unit"), false, "다른 구");
    assert.equal(placeWithin({ sido: "대구" }, { sido: "대구", unit: "수성구" }, "unit"), false, "구를 모르는 줄은 같은 곳이 아니다");
  });

  await rule("4) 읽는 법 — 줄은 업체 상세 주소(목록 페이지가 아니다) · 원 값 · 지역 글", () => {
    const page = "https://www.findsemusa.com/hub/daegu/suseong-gu";
    const fs = readFindsemusaHub(fsPage(fsCard("a1", "가 세무사", "가세무회계", "황금동", "88,000원"), fsCard("a2", "나 세무사", "나세무회계", "대구 신천동", "110,000원"), fsCard("a3", "다 세무사", "", "범어동", "문의")), page, { sido: "대구", unit: "수성구" });
    assert.equal(fs.length, 2, "가격이 원 값이 아닌 카드는 줄이 아니다");
    assert.deepEqual(fs.map((row) => [row.price, row.place?.unit]), [["월 88,000원", "수성구"], ["월 110,000원", "동구"]]);
    const cw = readCoworkcityOffices(cwPage([["대구 수성구 직영점", "대구 수성구 달구벌대로 1", "240,000", "11"]]), "https://www.coworkcity.co.kr/offices");
    assert.deepEqual(cw.map((row) => [row.url, row.price, row.place?.unit]), [["https://www.coworkcity.co.kr/offices/11", "1년 240,000원", "수성구"]]);
    const zs = readZaksimspaceLocations(zsPage([["송도 1호점", "인천광역시 연수구 컨벤시아대로 230", "250,000원"]]), "https://zaksimspace.co.kr/locations");
    assert.deepEqual(zs.map((row) => [row.url, row.price, row.place?.unit]), [[`https://zaksimspace.co.kr/locations/${encodeURIComponent("송도-1호점")}`, "1년 250,000원", "연수구"]]);
    for (const row of [...fs, ...cw, ...zs]) assert.ok(!/\/hub\/|\/offices$|\/locations$/.test(row.url), `목록 페이지는 줄이 아니다: ${row.url}`);
    assert.equal(robotsAllows("User-agent: *\nDisallow: /", "/hub/x"), false);
    assert.equal(robotsAllows("User-agent: *\nAllow: /\nDisallow: /partner/", "/hub/x"), true);
    assert.equal(robotsAllows("User-Agent: Yeti\nAllow: /\n\nUser-Agent: *\nDisallow: /", "/locations"), false, "다른 봇에만 열린 곳은 막힘");
  });

  await rule("5) 고르기 — 목표 시군구 안만 · 없으면 시도 전체로 넓히고 '○○ 전체' · robots 막힘은 열지 않음 · 페이지 상한", async () => {
    clearSeedMemo();
    const hub = "https://www.findsemusa.com/hub/daegu/suseong-gu", city = "https://www.findsemusa.com/hub/daegu";
    const f = fakeFetch({ [hub]: fsPage(fsCard("a1", "가 세무사", "가세무회계", "황금동", "88,000원"), fsCard("a2", "나 세무사", "나세무회계", "대구 신천동", "77,000원")), [city]: fsPage(fsCard("a3", "다 세무사", "다세무회계", "대명동", "66,000원")) });
    const near = await seedRows(tax, "대구 수성구", ["대구 수성구 세무사 기장료 비교"], { fetch: f.fetcher as never });
    assert.equal(near.scope, "unit"); assert.deepEqual(near.rows.map((row) => row.name), ["가세무회계(가 세무사)"], "다른 구(신천동 · 대명동) 줄은 빠진다");
    assert.equal(near.label, "대구 수성구");
    assert.ok(f.asked.filter((url) => !url.endsWith("/robots.txt")).length <= SEED_PAGES_MAX, "페이지 상한");
    clearSeedMemo();
    const g = fakeFetch({ [hub]: fsPage(fsCard("a2", "나 세무사", "나세무회계", "대구 신천동", "77,000원")), [city]: fsPage(fsCard("a3", "다 세무사", "다세무회계", "대구 대명동", "66,000원")) });
    const wide = await seedRows(tax, "대구 수성구", [], { fetch: g.fetcher as never });
    assert.equal(wide.scope, "sido"); assert.equal(wide.label, "대구 전체", "넓혔으면 제목이 그 사실을 말한다");
    assert.equal(wide.rows.length, 2);
    clearSeedMemo();
    const h = fakeFetch({ [hub]: fsPage(fsCard("a1", "가 세무사", "가세무회계", "황금동", "88,000원")) }, { "https://www.findsemusa.com": "User-agent: *\nDisallow: /hub/" });
    const blocked = await seedRows(tax, "대구 수성구", [], { fetch: h.fetcher as never });
    assert.deepEqual(blocked.rows, []); assert.ok(!h.asked.includes(hub), "robots.txt 가 막은 페이지는 열지 않는다");
    clearSeedMemo();
    const none = await seedRows(tax, "", ["세무사 기장료 비교해 줘"], { fetch: f.fetcher as never });
    assert.deepEqual(none.rows, [], "지역 서비스인데 지역이 없으면 읽지 않는다(웹 검색 길)");
    assert.deepEqual(hubPages(placeOf("춘천")), [], "허브가 없는 곳은 읽을 페이지가 없다(지어내지 않는다)");
  });

  const context = (said: string, events: TalkEvent[], tail: string[]) => ({ ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-09T08:00:00Z"), emit: (event: TalkEvent) => events.push(event), turn: { say: [], tail }, store: {} } as unknown as TalkToolContext);
  const seedOf = (rows: number, scope: "unit" | "sido" = "unit") => async () => ({ rows: Array.from({ length: rows }, (_, i) => ({ name: `업체 ${i + 1}`, price: `월 ${(i + 7) * 10_000}원`, unit: "월 기장료", region: "황금동", url: `https://www.findsemusa.com/user/semusa/semusaview.do?semusa_id=x${i}`, place: { sido: "대구", unit: "수성구" }, count: "places" })), scope, label: scope === "sido" ? "대구 전체" : "대구 수성구", hosts: ["findsemusa.com"], read: ["https://www.findsemusa.com/hub/daegu/suseong-gu"], skipped: [] });

  await rule("6) 도구 — 읽은 줄이 있으면 코드가 카드 + 글, 차례를 닫는다 · 3곳 못 되면 몇 곳 · 어디서 · 넓혔으면 그 사실 · 카드 없으면 카드 말 없음", async () => {
    for (const [count, scope] of [[1, "unit"], [2, "sido"], [3, "unit"], [5, "unit"]] as const) {
      const events: TalkEvent[] = [], tail: string[] = [];
      const [find] = pricedProviderTools({ apply: false, seed: seedOf(count, scope) as never });
      const said = "대구 수성구 세무사 기장료 비교해 줘";
      const result = await find.run!(context(said, events, tail), { service: "세무사 기장료", region: "대구 수성구" }, "call-1") as { status: string };
      assert.equal(result.status, "shown"); assert.equal(typeof find.ends === "function" && find.ends(result), true, "차례를 닫는다");
      const cards = events.flatMap((event) => (event.type === "card" && event.card.kind === "compare" ? [event.card] : []));
      assert.equal(cards.length, 1); assert.equal(cards[0].compare.items.length, count);
      assert.ok(cards[0].title.startsWith(scope === "sido" ? "대구 전체 " : "대구 수성구 "), `제목: ${cards[0].title}`);
      const text = tail.join("\n");
      // 2026-12-10 점검 6차: 출처는 카드 줄에(말풍선에 '출처:' 없음 · I) · 넓힌 사실은 카드 위 첫 줄에(M) — scripts/rule-price-count-kind.test.ts
      // 2026-12-10 점검 7차: '비교해 줘'인데 한 곳뿐이면 비교가 어렵다는 한 문장(PRICE_SAY.short — scripts/rule-price-shortfall.test.ts), 두 곳은 예전 그대로
      if (count < 3) assert.ok(text.includes(count === 1 ? PRICE_SAY.short(1, 1, false, "월 기장료") : PRICE_SAY.few(count)) && !text.includes("출처:"), `몇 곳: ${text}`);
      if (scope === "sido") assert.ok(text.split("\n")[0]!.startsWith("대구 수성구에는 가격을 공개한 곳이 없어서, 대구 전체에서 ") /* 2026-12-10 점검 7차: 'X를'은 넓힌 곳 뒤에 한 번(scripts/rule-price-intro-order.test.ts) */, `넓힌 사실은 첫 줄에: ${text}`);
      assert.doesNotMatch(text, /\( /, "괄호 뒤 빈칸 없음");
      assert.equal(compareHasAll(cards[0].compare), count > COMPARE_CARD_ITEMS, `[모두 보기]는 ${count > COMPARE_CARD_ITEMS ? "있다" : "없다"}(줄 ${count})`);
    }
    // 읽은 줄이 없으면 카드도 카드 말도 없이 웹 검색 길(찾는 말을 돌려준다)
    const events: TalkEvent[] = [], tail: string[] = [];
    const [find] = pricedProviderTools({ apply: false, seed: seedOf(0) as never });
    const ctx = { ...context("대구 수성구 세무사 기장료", events, tail), searched: (await import("../lib/providers/pool")).searchPool() } as TalkToolContext;
    const result = await find.run!(ctx, { service: "세무사 기장료", region: "대구 수성구" }, "call-2") as { status: string; seed?: string };
    assert.equal(result.status, "search_now"); assert.equal(result.seed, "seed_sources_had_no_row_in_region");
    assert.equal(events.length, 0); assert.deepEqual(tail, []);
    // 읽는 곳이 없는 서비스는 그렇다고 표시하고 웹 검색 길
    const sign = await find.run!({ ...ctx } as TalkToolContext, { service: "간판 제작", region: "수원" }, "call-3") as { seed?: string };
    assert.equal(matchService("간판 제작").sources.length, 0); assert.equal(sign.seed, "no_seed_source");
    assert.equal(FIND_PRICED, find.name);
  });

  await rule("7) [모두 보기]는 새 화면이 더 보여 줄 때만 — 넷 이상 · 표 줄 · 사진", () => {
    const item = (n: number, image?: string) => ({ name: `업체 ${n}`, sub: "월 1원", url: `https://a.example/${n}`, ...(image ? { image } : {}) });
    assert.equal(compareHasAll({ items: [item(1)], rows: [] }), false);
    assert.equal(compareHasAll({ items: [1, 2, 3].map((n) => item(n)), rows: [] }), false);
    assert.equal(compareHasAll({ items: [1, 2, 3, 4].map((n) => item(n)), rows: [] }), true);
    assert.equal(compareHasAll({ items: [item(1)], rows: [{ name: "a", value: "1" }] }), true);
    assert.equal(compareHasAll({ items: [item(1, "https://a.example/i.png")], rows: [] }), true);
    assert.equal(compareHasAll({ items: [], rows: [{ name: "a", value: "1" }] }), false);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-seed-sources: all rules passed");
}
void main();
