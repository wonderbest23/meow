import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 가격을 공개한 페이지가 있는 서비스는 코드가 그 페이지를 읽어 줄을 만든다 — 줄은 실제 페이지 그대로의 값이고, 카드는 한 사이트가 다 차지하지 않으며, 페이지가 월 값을 적었으면 월 값도 싣는다.
 * 2026-12-09 손님 대화 점검 4차: 법무사(법인설립) · 변리사(상표) · 단말기 · 키오스크가 모두 0줄(13 · 14 · 16), 사무실은 한 브랜드 다섯 줄 · 모두 1년 240,000원(10 · 12),
 *   '월 얼마'를 물었는데 1년 값만(11 — 페이지에는 '월 20,000원부터'가 있다). 통신판매업 신고 대행(18)은 가격을 올린 곳이 없는데 엉뚱한 '찾아본 곳'만.
 * 칸(실제 AI 0 · 네트워크 0 — 실제 페이지에서 읽는 부분만 잘라 둔 자료 scripts/fixtures/price-pages/*.html, 공개 업체 이름 · 가격뿐):
 *   1) 읽는 곳 — 법인설립 · 상표 · 단말기 줄에 읽는 곳이 있고, 모두 아는 읽는 법 · 전국 줄은 지역 없이도 읽힌다
 *   2) 읽는 법 × 실제 페이지 자료 — 줄 수 · 이름 · 가격 글 · 주소가 페이지 그대로(지어낸 값 없음)
 *   3) 월 값 — 페이지가 적은 월 값만(코워크시티 '월 ○원부터' · 요금 표의 월 결제, 작심스페이스 '월 ○원/월'). 값이 다른 지점에는 붙이지 않는다
 *   4) 고르기 — 사이트마다 번갈아 뽑아 한 사이트가 카드를 다 차지하지 않는다 · 가격 순 · 사이트가 하나면 그 사이트 줄
 *   5) 전국 줄 — 손님 지역(인천 연수구)에 줄이 없으면 전국 줄을 '전국'으로, 카드 뒤 글이 그 사실을 말한다
 *   6) 아무 곳도 못 찾은 서비스 — 확인된 다음 길 한 줄(공식 출처 · 확인 날짜)이 있으면 그 줄, '찾은 값'을 전제하는 주의 줄은 빠진다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const fixture = (name: string) => readFileSync(new URL(`./fixtures/price-pages/${name}`, import.meta.url), "utf8");

async function main() {
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const seed = await import("../lib/providers/seed") as typeof import("../lib/providers/seed") & Record<string, unknown>;
  const { SEED_READERS, seedRows, clearSeedMemo } = seed;
  const tools = await import("../lib/providers/tools") as typeof import("../lib/providers/tools") & Record<string, unknown>;
  const byId = (id: string) => PRICED_SERVICES.find((row) => row.id === id)!;
  const sourceOf = (service: string, id: string) => byId(service).sources.find((source) => source.id === id)!;
  type Reader = (html: string, url: string, source: unknown) => Array<{ name: string; price: string; url: string; region: string }>;
  const reader = (name: string) => { const fn = seed[name] as Reader | undefined; assert.equal(typeof fn, "function", `읽는 법 ${name}`); return fn!; };

  await rule("1) 법인설립 · 상표 · 단말기 줄에 읽는 곳 — 아는 읽는 법 · https · 전국 줄 표시", () => {
    for (const id of ["corp-registration", "trademark", "card-terminal", "office", "tax", "logo", "mail-order-report"]) {
      const row = byId(id);
      assert.ok(row.sources.length >= 1, `${id} 읽는 곳`);
      for (const source of row.sources) assert.ok(SEED_READERS.includes(source.reader), `${id}/${source.id} 읽는 법 ${source.reader}`);
    }
    for (const id of ["corp-registration", "trademark", "card-terminal", "logo", "mail-order-report"]) assert.ok(byId(id).sources.every((source) => (source as { area?: string }).area === "전국"), `${id} 전국 줄`);
    assert.ok(byId("office").sources.length >= 2 && byId("tax").sources.length >= 1);
  });

  await rule("2) 읽는 법 × 실제 페이지 자료 — 줄이 페이지 그대로", () => {
    const corp = reader("readHelpmeCorp")(fixture("helpme-corp.html"), "https://reg.help-me.kr/pricing/x", sourceOf("corp-registration", "helpme-corp"));
    assert.deepEqual(corp.map((row) => [row.name, row.price]), [["헬프미 주식회사 법인설립 (일반 업종)", "수수료 240,900원(공과금 155,000원 별도)"]]);
    const offers = reader("readJsonLdOffers")(fixture("k-incorp-price.html"), "https://k-incorp.org/price", sourceOf("corp-registration", "k-incorp"));
    assert.deepEqual(offers.map((row) => [row.name, row.price]), [["코워크시티 법인설립지원센터 설립 + 주소", "건당 600,000원(부가세 별도)"], ["코워크시티 법인설립지원센터 법인등기 단독", "건당 300,000원(부가세 별도)"]]);
    const plans = reader("readMarkupPlans")(fixture("markup-cost.html"), "https://mark-up.kr/cost-guide.php", sourceOf("trademark", "markup"));
    assert.deepEqual(plans.map((row) => [row.name, row.price, row.url]), [
      ["상표맨 기본형", "합계 90,000원(관납료 포함)", "https://mark-up.kr/application.php?serviceType=basic"],
      ["상표맨 절약형", "합계 156,000원(관납료 포함)", "https://mark-up.kr/application.php?serviceType=save"],
      ["상표맨 신속형", "합계 426,000원(관납료 포함)", "https://mark-up.kr/application.php?serviceType=rapid"],
    ]);
    const hm = reader("readHelpmeTrademark")(fixture("helpme-trademark.html"), "https://trademark.help-me.kr/pricing", sourceOf("trademark", "helpme-trademark"));
    assert.deepEqual(hm.map((row) => row.price), ["합계 112,000원(관납료 포함)"]);
    const card = reader("readPriceGuideTable")(fixture("posconnect-card.html"), "https://posconnect.co.kr/device/card-terminal/", sourceOf("card-terminal", "posconnect-card"));
    assert.deepEqual(card.map((row) => [row.name, row.price]), [["포스커넥트 안내 시세 · 카드 단말기 유선", "기기값 3만~10만 원"], ["포스커넥트 안내 시세 · 카드 단말기 무선", "기기값 4.3만~16.5만 원"]]);
    const kiosk = reader("readPriceGuideTable")(fixture("posconnect-kiosk.html"), "https://posconnect.co.kr/device/kiosk/", sourceOf("card-terminal", "posconnect-kiosk"));
    assert.deepEqual(kiosk.map((row) => row.price), ["구매가 100만~150만 원", "구매가 250만~350만 원"]);
    // 2026-12-10 점검 7차 BB: 상표 셋째 사이트(마크인포 — 줄 그어진 옛 값은 읽지 않는다) · 로고 첫 가격 페이지(크몽 거래 기준 시세 — 숫자마다 무엇인지)
    const mi = reader("readMarkinfoCost")(fixture("markinfo-services.html"), "https://markinfo.kr/info/services", sourceOf("trademark", "markinfo"));
    assert.deepEqual(mi.map((row) => [row.name, row.price]), [
      ["마크인포 간편출원", "문자상표 총 94,400원(관납료 · 부가세 포함)"],
      ["마크인포 조사출원", "문자상표 총 149,400원 · 복합상표 총 226,400원(관납료 · 부가세 포함)"],
      ["마크인포 총알출원", "문자상표 총 441,400원 · 복합상표 총 518,400원(관납료 · 부가세 포함)"],
    ]);
    assert.ok(mi.every((row) => !row.price.includes("99,900원")), "줄 그어진 옛 값은 줄이 아니다");
    const logo = reader("readKmongPriceGuide")(fixture("kmong-logo-prices.html"), "https://kmong.com/prices/%EB%A1%9C%EA%B3%A0-%EB%94%94%EC%9E%90%EC%9D%B8", sourceOf("logo", "kmong-logo"));
    assert.deepEqual(logo.map((row) => [row.name, row.price]), [["크몽 지난 거래 기준 시세", "최저 3만 원 수준 · 평균 12만 원 정도 · 최고 24만 원 이상"]]);
    assert.equal(sourceOf("logo", "kmong-logo").rows, "guide", "거래 기준 시세는 업체 값이 아니다(rows guide)");
    assert.deepEqual(reader("readKmongPriceGuide")("<p>값이 없는 글</p>", "https://kmong.com/prices/x", sourceOf("logo", "kmong-logo")), [], "못 읽으면 줄 없음(지어내지 않는다)");
    // 2026-12-10 점검 16차 15 · 18 · 19: 로고 둘째 · 셋째 사이트(네버디자이닝 — 부가세 포함, 플로우웍스 — 부가세 별도) · 통신판매업 신고 대행 첫 사이트(황윤상 행정사 — 부가세 별도)
    const nd = reader("readNeverdesigningPricing")(fixture("neverdesigning-pricing.html"), "https://neverdesigning.com/pricing/", sourceOf("logo", "neverdesigning"));
    assert.deepEqual(nd.map((row) => [row.name, row.price, row.url]), [
      ["네버디자이닝 전문로고 30", "330,000원(부가세 포함, 시안 2종 · 수정 3회)", "https://neverdesigning.com/pricing/logo-pro-30/"],
      ["네버디자이닝 전문로고 60", "660,000원(부가세 포함, 시안 4종 · 수정 5회)", "https://neverdesigning.com/pricing/logo-pro-60/"],
      ["네버디자이닝 전문로고 100", "1,100,000원(부가세 포함, 시안 7종 · 수정 10회)", "https://neverdesigning.com/pricing/logo-pro-100/"],
      ["네버디자이닝 고급로고 200", "2,200,000원(부가세 포함, 시안 10종 · 수정 무제한)", "https://neverdesigning.com/pricing/logo-premium-200/"],
      ["네버디자이닝 고급로고 300", "3,300,000원(부가세 포함, 시안 12종 · 수정 무제한)", "https://neverdesigning.com/pricing/logo-premium-300/"],
      ["네버디자이닝 고급로고 500", "5,500,000원(부가세 포함, 시안 17종 · 수정 무제한)", "https://neverdesigning.com/pricing/logo-premium-500/"],
    ]);
    const fw = reader("readFlowworksLogoTable")(fixture("flowworks-logo-cost.html"), "https://flowworks.io/blog/logo-design-cost", sourceOf("logo", "flowworks-logo"));
    assert.deepEqual(fw.map((row) => [row.name, row.price]), [
      ["플로우웍스 라이트(텍스트형)", "약 11만 2,500원(부가세 별도)"],
      ["플로우웍스 스탠다드(심볼형)", "약 18만 7,500원(부가세 별도)"],
      ["플로우웍스 플러스(캐릭터형)", "약 23만 7,500원(부가세 별도)"],
    ]);
    assert.ok(fw.every((row) => !/[~∼〜]/.test(row.price)), "범위 값(시안 추가)은 줄이 아니다");
    const mail = reader("readAdminOfficeFee")(fixture("hwangadmin-mail-order.html"), "https://hwangadmin.com/work/mail-order-business-report/", sourceOf("mail-order-report", "hwangadmin-mail-order"));
    assert.deepEqual(mail.map((row) => [row.name, row.price]), [["황윤상 행정사 사무소 통신판매업 신고", "기본 300,000원부터(부가세 별도)"]]);
    for (const [name, html] of [["readNeverdesigningPricing", "<div>값 없음</div>"], ["readFlowworksLogoTable", "<p>표 없음</p>"], ["readAdminOfficeFee", "<title>x | y</title>"]] as const) assert.deepEqual(reader(name)(html, "https://a.example.kr/", sourceOf("logo", "kmong-logo")), [], `${name}: 못 읽으면 줄 없음`);
    // 표의 vat 는 그 페이지가 적은 말 그대로(읽은 줄의 표시와 같다)
    for (const [service, id, rows] of [["logo", "neverdesigning", nd], ["logo", "flowworks-logo", fw], ["mail-order-report", "hwangadmin-mail-order", mail]] as const) {
      const vat = (sourceOf(service, id) as { vat?: string }).vat;
      assert.ok(rows.every((row) => row.price.includes(vat === "included" ? "부가세 포함" : "부가세 별도")), `${id}: 표 vat(${vat})와 페이지 표시가 같다`);
    }
    for (const row of [...corp, ...offers, ...plans, ...hm, ...card, ...kiosk, ...mi, ...logo, ...nd, ...fw, ...mail]) {
      assert.match(row.price, /\d/, `가격 숫자: ${row.name}`);
      assert.match(row.url, /^https:\/\//, `https: ${row.url}`);
    }
  });

  await rule("3) 월 값 — 페이지가 적은 것만(코워크시티 · 작심스페이스)", () => {
    const cw = seed.readCoworkcityOffices(fixture("coworkcity-offices.html"), "https://www.coworkcity.co.kr/offices");
    assert.equal(cw.length, 3);
    assert.ok(cw.every((row) => row.price === "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원"), `코워크시티: ${cw.map((row) => row.price).join(" / ")}`);
    // 1년 값이 요금 표와 다른 지점에는 월 값을 붙이지 않는다
    const odd = seed.readCoworkcityOffices(fixture("coworkcity-offices.html").replace(">240,000<!-- -->원<", ">300,000<!-- -->원<"), "https://www.coworkcity.co.kr/offices");
    assert.equal(odd[0].price, "1년 300,000원", "값이 다른 지점은 1년 값만");
    const zs = seed.readZaksimspaceLocations(fixture("zaksimspace-locations.html"), "https://zaksimspace.co.kr/locations");
    assert.deepEqual(zs.map((row) => row.price), ["1년 250,000원(월 20,833원꼴)", "1년 250,000원(월 20,833원꼴)"]);
  });

  await rule("4) 고르기 — 사이트마다 번갈아 · 가격 순 · 한 사이트가 다 차지하지 않는다", async () => {
    const fairPick = seed.fairPick as (<T extends { price: string; from: string }>(rows: readonly T[], max: number) => T[]) | undefined;
    assert.equal(typeof fairPick, "function", "fairPick");
    const rows = [...Array.from({ length: 6 }, (_, i) => ({ price: "1년 240,000원", from: "a.kr", n: `a${i}` })), ...Array.from({ length: 3 }, (_, i) => ({ price: "1년 250,000원", from: "b.kr", n: `b${i}` }))];
    const picked = fairPick!(rows, 5);
    assert.equal(picked.length, 5);
    assert.ok(picked.filter((row) => row.from === "b.kr").length >= 2, `두 번째 사이트도 들어간다: ${picked.map((row) => row.n)}`);
    assert.deepEqual(picked.map((row) => row.price), [...picked.map((row) => row.price)].sort(), "가격 순");
    assert.equal(fairPick!(rows.slice(0, 6), 5).length, 5, "사이트가 하나면 그 사이트 줄");
    // 실제 자료 두 곳을 같은 서울에서 — 두 브랜드가 함께
    clearSeedMemo();
    const pages: Record<string, string> = { "https://www.coworkcity.co.kr/offices": fixture("coworkcity-offices.html"), "https://zaksimspace.co.kr/locations": fixture("zaksimspace-locations.html") };
    const fetcher = async (url: string) => new URL(url).pathname === "/robots.txt" ? new Response("User-agent: *\nAllow: /") : pages[url] ? new Response(pages[url]) : new Response("", { status: 404 });
    const out = await seedRows(byId("office"), "서울 성수동", ["서울 성수동 근처 비상주 사무실 가격을 비교해 주세요"], { fetch: fetcher as never });
    assert.deepEqual([...new Set(out.hosts)].sort(), ["coworkcity.co.kr", "zaksimspace.co.kr"], `두 브랜드: ${out.rows.map((row) => row.name)}`);
  });

  await rule("5) 전국 줄 — 손님 지역에 줄이 없으면 '전국' 줄, 카드 뒤 글이 그 사실을 말한다", async () => {
    clearSeedMemo();
    const corp = byId("corp-registration");
    const pages: Record<string, string> = Object.fromEntries(corp.sources.map((source) => [source.url, source.reader === "jsonld-offers" ? fixture("k-incorp-price.html") : fixture("helpme-corp.html")]));
    const fetcher = async (url: string) => new URL(url).pathname === "/robots.txt" ? new Response("User-agent: *\nDisallow:") : pages[url] ? new Response(pages[url]) : new Response("", { status: 404 });
    const said = "법인을 세우려는데 법무사 비용이 얼마나 들어요? 인천 연수구 기준으로 비교해 주세요";
    const out = await seedRows(corp, "인천 연수구", [said], { fetch: fetcher as never });
    assert.equal(out.scope, "national"); assert.ok(out.rows.length >= 3, `줄 ${out.rows.length}`);
    const national = (tools.PRICE_SAY as Record<string, unknown>).national as ((asked: string) => string) | undefined;
    assert.equal(typeof national, "function", "PRICE_SAY.national");
    const events: Array<{ type: string; card?: { kind: string; title: string } }> = [], tail: string[] = [];
    const [find] = tools.pricedProviderTools({ apply: false, seed: (async () => out) as never });
    const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-09T08:00:00Z"), emit: (event: never) => events.push(event), turn: { say: [], tail }, store: {} } as never;
    await find.run!(ctx, { service: "법인 설립 법무사", region: "인천 연수구" }, "call-n");
    assert.ok(tail.join("\n").includes(national!("인천 연수구")), `전국이라고 말한다: ${tail.join(" / ")}`);
    const card = events.find((event) => event.card?.kind === "compare")?.card;
    assert.ok(card && !card.title.includes("인천 연수구"), `카드 제목에 손님 지역을 붙이지 않는다(지역 업체가 아니다): ${card?.title}`);
  });

  await rule("6) 아무 곳도 못 찾은 서비스 — 확인된 다음 길 한 줄(공식 출처 · 날짜) · '찾은 값' 전제 주의 줄 없음", () => {
    for (const row of PRICED_SERVICES) {
      const none = (row as { none?: { say: string; sources: Array<{ url: string }>; checked: string } }).none;
      if (!none) continue;
      assert.match(none.checked, /^20\d\d-\d\d-\d\d$/, `${row.id} 확인 날짜`);
      assert.ok(none.sources.length && none.sources.every((source) => /^https:\/\/[^/]+\.(go\.kr|or\.kr)\//.test(source.url)), `${row.id} 공식 출처`);
      const text = tools.priceTail(row, [], [], "");
      assert.ok(text.includes(none.say), `${row.id} 다음 길 줄`);
    }
    const mail = byId("mail-order-report");
    assert.ok((mail as { none?: unknown }).none, "통신판매업 신고 대행 — 확인된 다음 길(정부24 직접 신고)");
    assert.ok(!mail.cautions.some((line) => /수수료가 없/.test(line)), "확인하지 못한 '수수료 없음'은 주의 줄에 없다");
    const logo = tools.priceTail(byId("other"), [], [], "");
    assert.doesNotMatch(logo, /적힌 값|올린 값/, `찾은 값이 없는데 '적힌 값' 주의 줄: ${logo}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-page-readers: all rules passed");
}
void main();
