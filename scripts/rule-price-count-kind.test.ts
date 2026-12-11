import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 가격 비교 차례의 '몇 곳' · '무엇'은 줄과 맞는다.
 *   C  '곳'은 서로 다른 업체 · 출처 수, 줄은 '가지'. 한 사이트가 안내하는 시세 줄이면 그렇다고(한 곳이 안내하는 시세 N가지). 말풍선 · 카드 한 줄이 같은 수.
 *   I  한 곳만 찾았을 때 말풍선에 '출처: 사이트'를 덧붙이지 않는다 — 출처는 카드 줄에 있다.
 *   M  손님이 말한 곳에 줄이 없어 넓혔으면 — 카드 위 첫 줄부터 그렇게 말하고(○○에는 없어서 △△에서), 첫 줄 · 카드 제목 · 뒤 말풍선의 지역이 같다(넓힌 말은 한 번).
 *   N  손님이 한 종류를 말했으면(사업자등록용 주소만 = 비상주 · 1인 소호 자리) 그 종류 줄만. 그 종류 줄이 없으면 다른 종류 줄을 내지 않고 못 찾았다고 + 다음 길.
 *   O  카드 제목(서비스 이름)은 줄들의 종류를 모두 덮는다(카드 단말기 · 키오스크 줄인데 '카드 단말기 · 포스 가격'이 아니다).
 * 2026-12-10 손님 대화 점검 6차 7 · 10 · 11 · 12 · 14 · 16 · 19.
 * 칸(실제 AI 0 · 네트워크 0 — 줄은 실제 페이지 자료 scripts/fixtures/price-pages 를 코드가 읽은 것):
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const fixture = (name: string) => readFileSync(new URL(`./fixtures/price-pages/${name}`, import.meta.url), "utf8");
const PAGES: Record<string, string> = {
  "https://posconnect.co.kr/device/card-terminal/": "posconnect-card.html",
  "https://posconnect.co.kr/device/kiosk/": "posconnect-kiosk.html",
  "https://posconnect.co.kr/device/pos/": "posconnect-pos.html",
  "https://mark-up.kr/cost-guide.php": "markup-cost.html",
  "https://trademark.help-me.kr/pricing": "helpme-trademark.html",
  "https://www.coworkcity.co.kr/offices": "coworkcity-offices.html",
  "https://zaksimspace.co.kr/locations": "zaksimspace-locations.html",
};

async function main() {
  const tools = await import("../lib/providers/tools");
  const seed = await import("../lib/providers/seed");
  const { searchPool } = await import("../lib/providers/pool");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const fetch = async (url: string) => (PAGES[url] ? new Response(fixture(PAGES[url]!), { status: 200 }) : new Response("", { status: 404 }));

  type Card = { kind: string; title: string; compare?: { line: string; items: Array<{ name: string; source?: string }> } };
  /** 한 차례 — 코드가 실제 페이지 자료를 읽는다(seedRows). fake: 줄을 직접 준다 */
  const run = async (said: string, input: Record<string, unknown>, opts: { fake?: Awaited<ReturnType<typeof seed.seedRows>>; showRows?: Array<{ name: string; price: string; url: string }> } = {}) => {
    seed.clearSeedMemo();
    const cards: Card[] = [], tail: string[] = [], seen: { sources?: string[] } = {};
    const seedFn = async (row: Parameters<typeof seed.seedRows>[0], region: string, lines: readonly string[]) => { seen.sources = row.sources.map((source) => source.id); return opts.fake ?? seed.seedRows(row, region, lines, { fetch: fetch as never, now: () => 1 }); };
    const [find, show] = tools.pricedProviderTools({ apply: false, seed: seedFn as never });
    const pool = searchPool();
    for (const row of opts.showRows ?? []) pool.add({ title: row.name, url: row.url, snippet: "" });
    const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-10T08:00:00Z"), emit: (event: { card?: Card }) => { if (event.card) cards.push(event.card); }, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {} } as never;
    const out = await find.run!(ctx, input, "call-1") as { status?: string };
    if (out.status !== "shown") await show.run!(ctx, { ...input, rows: opts.showRows ?? [] }, "call-2");
    const card = cards.find((item) => item.kind === "compare") as (Card & { compare: NonNullable<Card["compare"]> }) | undefined;
    return { text: tail.join("\n\n"), card, seen };
  };

  await rule("C1) 한 사이트의 안내 시세 줄 — '한 곳이 안내하는 시세 N가지' · 'N곳'이 아니다(말풍선 · 카드 한 줄)", async () => {
    const out = await run("카드 단말기랑 키오스크랑 포스를 놓으려는데 어디가 얼마인지 비교해 주세요", { service: "카드 단말기 키오스크 포스" });
    assert.ok(out.card, `카드: ${out.text}`);
    const n = out.card!.compare.items.length;
    assert.ok(n >= 3, `줄 ${n}`);
    for (const where of [out.text, out.card!.compare.line]) {
      assert.doesNotMatch(where, new RegExp(`${n}곳`), `줄 수를 '곳'으로 셌다: ${where}`);
      assert.match(where, new RegExp(`${n}가지`), `줄은 가지: ${where}`);
    }
    // 2026-12-10 점검 7차 16: 비교를 물었는데 한 곳의 시세뿐이면 그렇다고(PRICE_SAY.short — scripts/rule-price-shortfall.test.ts)
    assert.match(out.text, new RegExp(`${n}가지 모두 한 곳이 안내하는 시세라, 여러 곳 값을 비교하기는 어려워요`), out.text);
    assert.match(out.card!.compare.line, /한 곳/, out.card!.compare.line);
  });

  await rule("C2) 두 사이트의 요금제 넷 — '2곳' · '4가지', '4곳'이 아니다", async () => {
    const out = await run("브랜드 이름을 상표로 등록하고 싶어요. 변리사 비용을 세 곳 정도 비교해 주세요", { service: "상표 출원 변리사" });
    const n = out.card!.compare.items.length, hosts = new Set(out.card!.compare.items.map((item) => item.source)).size;
    assert.ok(n > hosts, `줄 ${n} · 사이트 ${hosts}`);
    for (const where of [out.text, out.card!.compare.line]) {
      assert.doesNotMatch(where, new RegExp(`${n}곳`), where);
      // 2026-12-10 점검 7차 14: 말풍선은 '세 곳'을 물었는데 두 곳뿐이라고 우리말 수로('두 곳뿐이었어요' — scripts/rule-price-shortfall.test.ts), 카드 한 줄은 예전 그대로 '2곳'
      assert.match(where, where === out.text ? /두 곳뿐이었어요/ : new RegExp(`${hosts}곳`), where);
      assert.match(where, new RegExp(`${n}가지`), where);
    }
  });

  await rule("C3) 서로 다른 업체 줄(세무사 다섯 · 한 사이트에 모인 것) — 'N곳' 그대로", async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ name: `세무회계 ${i + 1}`, price: `월 ${(i + 7) * 11_000}원`, unit: "월 기장료", region: "", url: `https://www.findsemusa.com/semusa/${i}`, place: null, count: "places" as const }));
    const out = await run("대구 수성구 세무사 기장료 비교해 주세요", { service: "세무사 기장료", region: "대구 수성구" }, { fake: { rows, scope: "unit", label: "대구 수성구", hosts: ["findsemusa.com"], read: [], skipped: [] } as never });
    assert.doesNotMatch(out.text, /5가지/, out.text); // 29차: 찾은 수는 카드 설명 줄에(말풍선은 되풀이하지 않는다 — scripts/rule-count-not-in-subtitle.test.ts) · 서로 다른 업체 줄을 '가지'로 세지 않는다
    assert.match(out.card!.compare.line, /5곳/, out.card!.compare.line);
  });

  await rule("C4 · I) 웹에서 찾은 한 사이트 줄 — '1곳', 말풍선에 '출처:' 없음(출처는 카드 줄에)", async () => {
    const showRows = [{ name: "크몽 로고 디자인", price: "최저 5,000원부터", url: "https://kmong.com/category/logo" }];
    const out = await run("가게 홍보용 로고를 만들어 주는 곳이 얼마인지 비교해 주세요", { service: "로고 디자인" }, { showRows });
    assert.ok(out.card, out.text);
    assert.match(out.text, /한 곳뿐이라 비교는 어려워요/, out.text); // 2026-12-10 점검 7차 19: 비교를 물었는데 한 곳뿐(scripts/rule-price-shortfall.test.ts)
    assert.doesNotMatch(out.text, /출처/, `말풍선에 출처를 또 적었다: ${out.text}`);
    assert.equal(out.card!.compare.items[0]!.source, "kmong.com", "출처는 카드 줄에");
  });

  await rule("M) 넓힌 차례 — 카드 위 첫 줄부터 넓힌 사실 · 첫 줄 · 제목 · 뒤 줄의 지역이 같다 · 넓힌 말은 한 번", async () => {
    const rows = [{ name: "코워크시티 서울 강남구청 직영점", price: "1년 240,000원", unit: "1년 이용료", region: "서울 강남구", url: "https://www.coworkcity.co.kr/offices/1", place: null, kind: "비상주 사무실", count: "places" as const }];
    const out = await run("서울 성수동 근처 비상주 사무실 가격을 비교해 주세요", { service: "비상주 사무실", region: "서울 성수동" }, { fake: { rows, scope: "sido", label: "서울 전체", hosts: ["coworkcity.co.kr"], read: [], skipped: [] } as never });
    const first = out.text.split("\n\n")[0]!;
    assert.match(first, /성수동에는[^\n]*없어서[^\n]*서울 전체/, `첫 줄에 넓힌 사실: ${first}`);
    assert.match(out.card!.title, /^서울 전체 /, out.card!.title);
    assert.equal((out.text.match(/없어서/g) ?? []).length, 1, `넓힌 말은 한 번: ${out.text}`);
    assert.doesNotMatch(first, /서울 성수동 비상주/, `첫 줄이 손님 지역에서 찾은 것처럼 말한다: ${first}`);
  });

  await rule("N) 손님이 말한 종류의 줄만 — 1인 소호 자리를 물었는데 비상주(주소만) 줄을 내지 않는다 · 주소만이면 비상주 줄", async () => {
    const desk = await run("부산 서면에서 1인 소호오피스를 구하고 있어요. 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요", { service: "1인 소호오피스", region: "부산 서면" });
    assert.equal(desk.card, undefined, `비상주 줄 카드가 떴다: ${desk.card?.title}`);
    assert.match(desk.text, /가격을 공개한 곳은 없었어요/, desk.text); // 2026-12-10 점검 7차: 못 찾은 끝말
    assert.match(desk.text, /소호/, `물은 종류 이름으로 말한다: ${desk.text}`);
    const address = await run("판교에서 사업자등록용 주소만 빌리고 싶어요. 마음에 드는 곳이 있으면 계약 신청까지 하고 싶어요", { service: "사업자등록용 주소", region: "판교" });
    assert.ok(address.card, address.text);
    assert.match(address.card!.title, /비상주 사무실/, address.card!.title);
    assert.doesNotMatch(address.card!.title, /소호/, address.card!.title);
  });

  await rule("O) 카드 제목은 줄의 종류를 모두 덮는다 — 물은 종류만 읽고, 제목에 그 종류가 다 있다", async () => {
    const out = await run("카드 단말기랑 키오스크를 놓으려는데 어디가 얼마인지 비교해 주세요", { service: "카드 단말기 키오스크" });
    assert.deepEqual(out.seen.sources, ["posconnect-card", "posconnect-kiosk"], "물은 종류의 페이지만 읽는다");
    assert.match(out.card!.title, /카드 단말기/, out.card!.title);
    assert.match(out.card!.title, /키오스크/, out.card!.title);
    assert.doesNotMatch(out.card!.title, /포스/, out.card!.title);
    // 표의 종류가 있는 모든 (전국) 서비스 — 모든 종류를 물으면 모든 페이지를 읽고, 제목이 모든 줄의 종류를 덮는다
    for (const row of PRICED_SERVICES.filter((item) => item.kinds?.length && item.sources.length && !item.regional)) {
      const kinds = [...new Set(row.sources.map((source) => source.label).filter((label): label is string => Boolean(label)))];
      const all = await run(`${kinds.join("랑 ")} 가격 비교해 주세요`, { service: kinds.join(" ") });
      assert.deepEqual(all.seen.sources, row.sources.map((source) => source.id), `${row.id}: 모든 페이지`);
      for (const kind of kinds) assert.ok(all.card!.title.includes(kind), `${row.id}: 제목 '${all.card!.title}'에 '${kind}' 없음`);
    }
    // 표 검사 — 종류가 있는 서비스의 모든 읽는 곳은 종류 이름(label)이 표의 kinds 에 있다(제목이 덮을 수 있게)
    for (const row of PRICED_SERVICES.filter((item) => item.kinds?.length)) for (const source of row.sources) assert.ok(row.kinds!.some((kind) => kind.label === source.label), `${row.id}/${source.id}: 종류 '${source.label}' 이 kinds 에 없다`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-count-kind: all rules passed");
}
void main();
