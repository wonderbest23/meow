import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 믿을 수 있는 픽 — 손님에게 보이는 업체 · 선택지 목록은 한 문(lib/providers/rank.ts)을 지난다.
 * 2026-12-10 사장님: "항상 모든건 저렴한거위주로, 리뷰가많거나 그런순으로 추천해줘야해 믿을수있는픽 같은개념으로 어떤 항목이든 사용자가 헷갈리지않게"
 * 칸(실제 AI · 네트워크 0):
 *   1) 모든 서비스 × 종류(없음 포함) — 순서는 값 낮은 순 → 값이 같으면 후기 많은 순 · 픽은 0 또는 1 · 견줄 수 없는 줄(안내 시세 · 범위 · 원 값 없음 · 다른 기간 · 다른 종류)은 뒤에 있고 픽이 되지 않는다
 *   2) 픽 조건 — (가) 견줄 줄 둘 이상 · 서로 다른 곳 둘 이상, 또는 후기 수가 있는 견줄 줄 둘 이상 (나) 가장 싸거나, 같은 값 가운데 후기가 가장 많을 때만
 *   3) 이유 글은 사실과 맞다 — 후기 수가 없으면 '후기'라는 말이 없고, 있으면 그 수 그대로
 *   4) 후기 수는 출처 페이지의 수만 — 읽는 법(찾아줘세무사 카드의 '후기 N건')이 읽은 수 · 웹 검색 줄은 그 결과 글에 적힌 수일 때만(다르면 버린다)
 *   5) 과장 말(표의 banned) 없음 — 표의 글 · 이유 · 말풍선 문장 · 카드 설명 줄
 *   6) 카드 설명 줄 — 예전 '고른 순서가 아니에요'가 없고, 견줄 줄이 둘 이상이면 순서 말
 *   7) 말풍선 한 문장은 픽이 있을 때만(이름 · 가격 · 맞는 조사) · 후기 문장은 정말 가장 많을 때만
 *   8) 카드 · 모두 보기 화면 — 픽 줄 이름 끝에 '믿을 수 있는 픽' 알약(이유 글 없음 — 2026-12-11 사장님), 다른 줄에 '후기 N개' · 픽은 첫 줄 하나뿐(cleanCompare 가 지킨다)
 *   9) 맡긴 일(작업 서버)의 비교 카드도 같은 문 — 저렴한 순 · 작업 서버가 보낸 후기 수 · 픽은 버린다
 *  10) 지침 — 가격 비교 도구 설명 · 대처 규칙이 픽과 어긋나지 않는다(순위 금지 문장 없음 · 저렴한 순 · 다른 픽을 말하지 않음)
 *  11) 기간이 섞인 가격 글 — '1년 330,000원(월 27,500원꼴)'은 1년 값으로 읽고 월 값 줄과 견주지 않는다
 *  12) 부가세 기준 — '부가세 별도'는 ×1.1 로 견주고(보이는 글 그대로) 픽이면 '부가세를 더해도', 맨 위 두 줄이 10% 안이고 한쪽만 기준을 모르면 픽 없음 · '공과금 별도'는 부가세 표시가 아님(헬프미 vs 코워크시티 법인설립 실제 줄)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const rank = await import("../lib/providers/rank");
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const seed = await import("../lib/providers/seed");
  const compare = await import("../lib/talk/compare");
  const { PICK_TEXT, rankRows, pickSentence, orderText } = rank;
  const BANNED = new RegExp(PICK_TEXT.banned.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"));
  type Row = import("../lib/providers/rank").RankRow;
  const at = (host: string, path = "") => `https://${host}/${path}`;

  await rule("1) 모든 서비스 × 종류 — 값 낮은 순 · 같은 값은 후기 많은 순 · 픽 0 또는 1 · 견줄 수 없는 줄은 뒤 · 픽 아님", () => {
    let cells = 0;
    for (const service of PRICED_SERVICES) {
      for (const kind of [undefined, ...(service.kinds ?? []).map((item) => item.label)]) {
        const base = { unit: service.unit, ...(kind ? { kind } : {}) };
        const rows: Row[] = [
          { name: "가 업체", price: "90,000원", url: at("ga.example.kr"), ...base },
          { name: "안내 시세", price: "10,000원", url: at("guide.example.kr"), count: "guide", ...base },
          { name: "나 업체", price: "50,000원", url: at("na.example.kr"), reviews: 10, ...base },
          { name: "범위 업체", price: "1만~3만 원", url: at("range.example.kr"), ...base },
          { name: "다 업체", price: "5만 원", url: at("da.example.kr"), reviews: 30, ...base },
          { name: "문의 업체", price: "전화 1588-0000", url: at("call.example.kr"), ...base },
          { name: "다른 종류", price: "20,000원", url: at("other.example.kr"), unit: service.unit, kind: "다른 종류" },
        ];
        const ranked = rankRows(rows, service.unit);
        const label = `${service.id}${kind ? `/${kind}` : ""}`;
        assert.deepEqual(ranked.rows.slice(0, 3).map((row) => row.name), ["다 업체", "나 업체", "가 업체"], `${label} 순서: ${ranked.rows.map((row) => row.name)}`);
        assert.deepEqual(ranked.comparable, [true, true, true, false, false, false, false], `${label} 견줄 수 없는 줄은 뒤`);
        assert.ok(ranked.rows.slice(3).every((row) => ["안내 시세", "범위 업체", "문의 업체", "다른 종류"].includes(row.name)), label);
        assert.equal(ranked.pick?.text, "값이 같은 곳 중 후기가 가장 많아요(30개)", `${label} 같은 값 · 후기 많은 줄이 픽`);
        assert.equal(ranked.pick?.tie, true);
        // 견줄 수 없는 줄만 있으면 픽 없음
        const loose = rankRows(rows.filter((row) => ["안내 시세", "범위 업체", "문의 업체"].includes(row.name)), service.unit);
        assert.equal(loose.pick, null, `${label} 견줄 줄 없음 → 픽 없음`);
        assert.equal(orderText(loose), "", `${label} 견줄 줄 없음 → 순서 말 없음`);
        cells++;
      }
    }
    assert.ok(cells >= PRICED_SERVICES.length + 5, `칸 ${cells}`);
  });

  await rule("2) 픽 조건 (가)(나) — 한 곳뿐 · 값도 후기도 같음 · 한 사이트 시세 줄은 픽 없음", () => {
    const one = (name: string, price: string, host: string, extra: Partial<Row> = {}): Row => ({ name, price, url: at(host, name), ...extra });
    // (가) 한 곳(같은 사이트의 요금제 둘) · 후기 없음 → 없음
    assert.equal(rankRows([one("기본", "월 3만 원", "a.kr"), one("고급", "월 5만 원", "a.kr")]).pick, null, "한 사이트 요금제 둘");
    // (가) 같은 사이트라도 places 줄(업체마다)이면 서로 다른 곳
    assert.equal(rankRows([one("가 세무", "월 3만 원", "a.kr", { count: "places" }), one("나 세무", "월 5만 원", "a.kr", { count: "places" })]).pick?.text, "가장 저렴해요");
    // (가) 한 사이트 · 후기 수가 있는 줄 둘 → 있음
    assert.equal(rankRows([one("기본", "월 3만 원", "a.kr", { reviews: 4 }), one("고급", "월 5만 원", "a.kr", { reviews: 9 })]).pick?.text, "가장 저렴하고 후기 4개예요");
    // 줄 하나 → 없음
    assert.equal(rankRows([one("혼자", "월 3만 원", "a.kr", { reviews: 100 })]).pick, null, "줄 하나");
    // (나) 같은 값 · 후기 없음 → 없음 / 같은 값 · 같은 후기 → 없음
    assert.equal(rankRows([one("가", "월 3만 원", "a.kr"), one("나", "월 3만 원", "b.kr")]).pick, null, "같은 값 · 후기 없음");
    assert.equal(rankRows([one("가", "월 3만 원", "a.kr", { reviews: 5 }), one("나", "월 3만 원", "b.kr", { reviews: 5 })]).pick, null, "같은 값 · 같은 후기");
    // 한 사이트가 안내하는 시세 줄(카드 단말기 · 로고) → 없음
    const guide = PRICED_SERVICES.filter((service) => service.sources.some((source) => source.rows === "guide"));
    assert.ok(guide.length >= 2, "시세 줄 서비스");
    for (const service of guide) {
      const source = service.sources.find((item) => item.rows === "guide")!;
      const rows: Row[] = [one(`${source.name} 갑`, "기기값 150,000원", source.url.replace(/^https:\/\//, "").split("/")[0]!, { count: "guide", unit: source.unit }), one(`${source.name} 을`, "기기값 250,000원", source.url.replace(/^https:\/\//, "").split("/")[0]!, { count: "guide", unit: source.unit })];
      assert.equal(rankRows(rows, service.unit).pick, null, `${service.id} 시세 줄은 픽 없음`);
    }
  });

  await rule("3) 이유 글은 사실과 맞다 — 후기 수가 없으면 '후기'라는 말이 없다", () => {
    const plain = rankRows([{ name: "가", price: "월 3만 원", url: at("a.kr") }, { name: "나", price: "월 4만 원", url: at("b.kr"), reviews: 50 }]);
    assert.equal(plain.pick?.text, "가장 저렴해요");
    assert.doesNotMatch(plain.pick!.text, /후기/);
    const reviewed = rankRows([{ name: "가", price: "월 3만 원", url: at("a.kr"), reviews: 1204 }, { name: "나", price: "월 4만 원", url: at("b.kr") }]);
    assert.equal(reviewed.pick?.text, "가장 저렴하고 후기 1,204개예요");
    for (const text of Object.values(PICK_TEXT.reason)) assert.ok(/[가-힣]/.test(text) && !/[A-Za-z]/.test(text.replace(/\{\w+\}/g, "")), `이유 글은 한국어: ${text}`);
  });

  await rule("4) 후기 수는 출처 페이지의 수만 — 읽는 법이 읽은 수 · 웹 검색 줄은 결과 글에 적힌 수일 때만", async () => {
    const card = (fee: string, reviews?: string) => `<li class="pc-card"><a class="pc-card__who" href="/user/semusa/view.do?id=${fee}"><span class="pc-card__id"><strong>김 세무사</strong><em>${fee}세무회계</em></span></a><span class="pc-card__dong">역삼동</span><dl class="pc-card__stats"><div><dt>만족도</dt><dd>99<small>%</small></dd></div>${reviews ? `<div><dt>후기</dt><dd>${reviews}<small>건</small></dd></div>` : ""}<div><dt>기장료 (월)</dt><dd class="fee">${fee}원</dd></div></dl></li>`;
    const rows = seed.readFindsemusaHub(`<ul>${card("99,000", "373")}${card("88,000")}${card("77,000", "1,204")}</ul>`, "https://www.findsemusa.com/hub/seoul/gangnam-gu", null);
    assert.deepEqual(rows.map((row) => row.reviews), [373, undefined, 1204], "카드의 '후기 N건' 그대로 · 없으면 비움");
    assert.equal(rows[0]!.price, "월 99,000원", "가격 글은 그대로");
    // 웹 검색 줄 — AI 가 넘긴 수가 결과 글에 있어야
    const pool = (await import("../lib/providers/pool")).searchPool();
    pool.add({ url: "https://a.example.kr/price", title: "가 세무회계 기장료", snippet: "월 기장료 5만 원 · 후기 373건" });
    pool.add({ url: "https://b.example.kr/price", title: "나 세무회계", snippet: "월 6만 원" });
    const checked = tools.checkPriceRows([
      { name: "가 세무회계", price: "월 5만 원", url: "https://a.example.kr/price", reviews: 373 },
      { name: "나 세무회계", price: "월 6만 원", url: "https://b.example.kr/price", reviews: 900 },
    ], pool);
    assert.deepEqual(checked.accepted.map((row) => row.reviews), [373, undefined], "결과 글에 없는 수(900)는 버린다");
    const lied = tools.checkPriceRows([{ name: "가 세무회계", price: "월 5만 원", url: "https://a.example.kr/price", reviews: 500 }], pool);
    assert.equal(lied.accepted[0]!.reviews, undefined, "결과 글과 다른 수는 버린다");
    assert.equal(rank.verifiedReviews(12, "리뷰 1,204개 · 평점 4.9"), undefined);
    assert.equal(rank.verifiedReviews(1204, "리뷰 1,204개 · 평점 4.9"), 1204);
    assert.equal(rank.verifiedReviews(52, "52개의 이용 후기"), 52);
  });

  await rule("5) 과장 말 없음 — 표의 글 · 이유 · 말풍선 문장", () => {
    const texts = [PICK_TEXT.badge, PICK_TEXT.reviews, ...Object.values(PICK_TEXT.reason), ...Object.values(PICK_TEXT.order), ...Object.values(PICK_TEXT.say)];
    for (const text of texts) assert.doesNotMatch(text, BANNED, text);
    assert.ok(PICK_TEXT.banned.includes("최고") && PICK_TEXT.banned.includes("1위") && PICK_TEXT.banned.includes("베스트"));
    assert.equal(PICK_TEXT.badge, "믿을 수 있는 픽");
  });

  const office = PRICED_SERVICES.find((service) => service.id === "office")!;
  const tax = PRICED_SERVICES.find((service) => service.id === "tax")!;
  const taxRows = [
    { name: "나세무회계(나 세무사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/2", unit: "월 기장료", count: "places" as const, reviews: 76 },
    { name: "가세무회계(가 세무사)", price: "월 99,000원", url: "https://www.findsemusa.com/user/1", unit: "월 기장료", count: "places" as const, reviews: 373 },
    { name: "다세무회계(다 세무사)", price: "월 77,000원", url: "https://www.findsemusa.com/user/3", unit: "월 기장료", count: "places" as const },
  ];

  await rule("6) 카드 설명 줄 — '고른 순서가 아니에요' 없음 · 견줄 줄이 둘 이상이면 순서 말", () => {
    for (const service of PRICED_SERVICES) {
      const card = tools.priceCompareCard(service, service.label, "", [{ name: "가", price: "30,000원", url: at("a.kr") }, { name: "나", price: "40,000원", url: at("b.kr") }], "c")!;
      assert.doesNotMatch(card.compare.line, /고른 순서/, `${service.id}: ${card.compare.line}`);
      assert.ok(card.compare.line.includes(PICK_TEXT.order.price) && card.compare.line.endsWith(PICK_TEXT.order.price) && !card.compare.line.includes("누르면"), `${service.id}: 설명 줄은 기준 · 곳 수 · 순서로 끝나고 누르는 법은 없다(2026-12-11 사장님): ${card.compare.line}`);
      assert.doesNotMatch(card.compare.line, BANNED);
    }
    const card = tools.priceCompareCard(tax, "세무 기장료", "서울 강남구", taxRows, "t")!;
    // 2026-12-11 사장님 결정('가독성이 떨어지잖아' — 375 폭에서 설명 줄이 '… · 값이' / '같으면 후기 많은 순' 두 줄): 후기 수가 있어도 설명 줄은 '저렴한 순'까지.
    //   값이 같을 때의 기준은 말풍선(pickSentence)이 말하고 줄마다 '후기 N개'가 보인다 — 예전 단언(설명 줄에 '값이 같으면 후기 많은 순')을 바꿨다
    assert.ok(card.compare.line.endsWith(PICK_TEXT.order.price) && !/후기/.test(card.compare.line), `후기 수가 있어도 설명 줄은 '저렴한 순'까지: ${card.compare.line}`);
    assert.deepEqual(card.compare.items.map((item) => item.name), ["다세무회계(다 세무사)", "나세무회계(나 세무사)", "가세무회계(가 세무사)"]);
    assert.equal(card.compare.items[0]!.pick, "가장 저렴해요", "세무사에도 픽(객관 기준만)");
    assert.deepEqual(card.compare.items.map((item) => item.reviews), [undefined, 76, 373]);
    assert.equal(card.compare.items.filter((item) => item.pick).length, 1);
    // 한 사이트 시세 줄 하나 — 순서 말 · 픽 없음
    const terminal = PRICED_SERVICES.find((service) => service.id === "card-terminal")!;
    const guide = tools.priceCompareCard(terminal, "카드 단말기", "", [{ name: "포스커넥트 안내 시세 · 카드 단말기 유선", price: "기기값 15만 원", url: "https://posconnect.co.kr/device/card-terminal/", count: "guide" }], "g")!;
    assert.ok(!guide.compare.items.some((item) => item.pick) && !guide.compare.line.includes(PICK_TEXT.order.price), guide.compare.line);
  });

  await rule("7) 말풍선 한 문장은 픽이 있을 때만 — 이름 · 가격 · 맞는 조사, 후기 문장은 정말 가장 많을 때만", () => {
    const tail = tools.priceTail(tax, taxRows, [], "", { label: "세무 기장료", region: "서울 강남구" });
    assert.ok(tail.includes("가장 저렴한 곳은 월 77,000원(부가세 포함)인 다세무회계(다 세무사)예요."), tail);
    assert.doesNotMatch(tail, /후기도/, "픽 줄에 후기 수가 없으면 후기 문장 없음");
    assert.ok(tail.includes("금액은 세무사가 직접 공개한 값이라 기준으로만 봐 주세요") && tail.includes("어느 세무사가 맞는지는 상담에서 확인하셔야 해요"), "세무사 주의 줄 그대로");
    const most = tools.priceTail(tax, [{ ...taxRows[2]!, reviews: 500 }, taxRows[0]!, taxRows[1]!], [], "", { label: "세무 기장료" });
    assert.ok(most.includes("다세무회계(다 세무사)예요. 후기도 500개로 가장 많아요."), most);
    const notMost = tools.priceTail(tax, [{ ...taxRows[2]!, reviews: 100 }, taxRows[0]!, taxRows[1]!], [], "", { label: "세무 기장료" });
    assert.doesNotMatch(notMost, /후기도/, "373개가 더 많으면 후기 문장 없음");
    const tie = pickSentence(rankRows([{ name: "코워크시티 강남점", price: "1년 330,000원", url: at("a.kr"), reviews: 9 }, { name: "작심스페이스 역삼점", price: "1년 330,000원", url: at("b.kr"), reviews: 3 }]));
    assert.equal(tie, "가장 저렴한 값(1년 330,000원)인 곳 중 후기가 가장 많은 곳은 코워크시티 강남점이에요.");
    // 픽이 없으면 픽 문장은 없고, 같은 값이면 같음 문장 하나(2026-12-10 점검 11차 10 · 12 — 길잡이 없는 목록 없음 · scripts/rule-pick-always-guides.test.ts)
    // 2026-12-11 점검 25차 10: 한 업체(코워크시티)의 두 지점이 같은 값이면 그 업체가 픽 — 같음 문장은 서로 다른 업체일 때만(scripts/rule-tie-pick-resolves.test.ts). 예전 줄은 코워크시티 A · B 였다
    const none = tools.priceTail(office, [{ name: "코워크시티 A", price: "1년 330,000원", url: "https://www.coworkcity.co.kr/offices/a", count: "places" }, { name: "작심스페이스 B", price: "1년 330,000원", url: "https://zaksimspace.co.kr/locations/b", count: "places" }], [], "", { label: "비상주 사무실" });
    const branches = tools.priceTail(office, [{ name: "코워크시티 A", price: "1년 330,000원", url: "https://www.coworkcity.co.kr/offices/a", count: "places" }, { name: "코워크시티 B", price: "1년 330,000원", url: "https://www.coworkcity.co.kr/offices/b", count: "places" }], [], "", { label: "비상주 사무실" });
    assert.ok(branches.includes("가장 저렴한 곳은 1년 330,000원인 코워크시티예요. 두 지점이 같은 값이에요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요."), branches);
    assert.doesNotMatch(none, /가장 저렴한 곳은|인 곳 중/, none);
    // 비상주 사무실은 주소만 쓰는 곳 — 고르는 법은 표의 그 종류 한 줄(2026-12-10 점검 12차 B · scripts/rule-pick-always-guides.test.ts 6)
    assert.ok(none.includes("가장 저렴한 값은 1년 330,000원이고, 두 곳이 같아요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요."), none);
    for (const text of [tail, most, tie]) assert.doesNotMatch(text, BANNED, text);
  });

  await rule("8) 카드 · 모두 보기 — 픽 알약은 이름 줄 끝(이유 글 없음 — 2026-12-11 사장님), 다른 줄 '후기 N개' · 픽은 첫 줄 하나뿐", () => {
    (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
    const req = Module.createRequire(import.meta.url);
    const { TalkCompareCard } = req("../components/talk-compare-card") as typeof import("../components/talk-compare-card");
    const card = tools.priceCompareCard(tax, "세무 기장료", "서울 강남구", taxRows, "t")!;
    const html = renderToStaticMarkup(createElement(TalkCompareCard, { compare: card.compare })).replace(/<[^>]*data-nobreak[^>]*>([^<]*)<\/span>/g, "$1").replace(/[⁠]/g, "").replace(/ /g, " ");
    assert.equal((html.match(/data-talk-compare-pick=""/g) ?? []).length, 1, "픽 줄 하나");
    // 알약은 줄 이름 칸 안(이름 끝 낱말 뒤)이고, 이유 글('가장 저렴해요')은 카드에 없다 — 이유는 카드 다음 말풍선(pickSentence)
    assert.match(html, new RegExp(`data-talk-compare-name=""[^>]*>[^]*?${PICK_TEXT.badge}</b></span>`), html.slice(0, 600));
    assert.ok(!html.includes("가장 저렴해요"), "카드에 픽 이유 글이 없다");
    assert.equal(card.compare.items[0]!.pick, "가장 저렴해요", "이유는 자료에 남는다(AI 에게 주는 자료 — lib/talk/report.ts)");
    assert.ok(html.includes(">후기 76개<") && html.includes(">후기 373개<"), "다른 줄의 후기 수");
    // 모두 보기는 원본 파일에서 같은 칸을 쓰는지 본다(포털이라 서버 그림이 없다)
    const all = readFileSync(new URL("../components/talk-compare-all.tsx", import.meta.url), "utf8");
    assert.match(all, /<span className=\{styles\.listName\} data-talk-compare-name=""><PickName lead=\{COMPARE_KEYCAPS\[index\]\} name=\{item\.name\} pick=\{Boolean\(item\.pick\)\} badge=\{styles\.badge\} \/><\/span>/); // 카드와 같은 부품 — 알약은 이름 줄 끝, 이유 글 없음
    assert.match(all, /data-talk-compare-reviews="">\{reviewsText\(item\.reviews\)\}/);
    // cleanCompare — 첫 줄이 아닌 픽은 버리고, 후기 수는 정수만
    const cleaned = compare.cleanCompare({ title: "t", items: [{ name: "a", url: at("a.kr"), sub: "1원" }, { name: "b", url: at("b.kr"), pick: "가장 저렴해요", reviews: 3.5 }] })!;
    assert.ok(!cleaned.items.some((item) => item.pick), "둘째 줄의 픽은 버린다");
    assert.equal(cleaned.items[1]!.reviews, undefined, "정수가 아닌 후기 수는 버린다");
  });

  await rule("9) 맡긴 일의 비교 카드 — 저렴한 순 · 작업 서버의 후기 수 · 픽은 버린다", () => {
    const ranked = compare.rankedCompare({ title: "쿠팡 비교", line: "", columns: ["", ""], rows: [], items: [
      { name: "비싼 것", sub: "29,900원 · 무료배송", url: "https://www.coupang.com/vp/1", pick: "최고", reviews: 99 },
      { name: "싼 것", sub: "12,900원", url: "https://www.coupang.com/vp/2" },
      { name: "다른 가게", sub: "15,000원", url: "https://shop.example.kr/3" },
    ] });
    assert.deepEqual(ranked.items.map((item) => item.name), ["싼 것", "다른 가게", "비싼 것"]);
    assert.ok(!ranked.items.some((item) => item.reviews !== undefined), "작업 서버의 후기 수는 버린다");
    assert.equal(ranked.items[0]!.pick, "가장 저렴해요", "서로 다른 곳 둘 이상 → 코드가 정한 픽");
    assert.ok(!ranked.items.slice(1).some((item) => item.pick));
    const same = compare.rankedCompare({ title: "t", line: "", columns: ["", ""], rows: [], items: [{ name: "a", sub: "2,000원", url: "https://www.coupang.com/1" }, { name: "b", sub: "1,000원", url: "https://www.coupang.com/2" }] });
    assert.deepEqual(same.items.map((item) => item.name), ["b", "a"]);
    assert.ok(!same.items.some((item) => item.pick), "한 사이트 상품뿐 · 후기 없음 → 픽 없음");
    const report = readFileSync(new URL("../lib/talk/report.ts", import.meta.url), "utf8");
    assert.match(report, /rankedCompare\(cleaned\.compare\)/, "맡긴 일 카드도 같은 문");
    assert.doesNotMatch(report, /say the best one/);
  });

  await rule("10) 지침 — 순위 금지 문장 없음 · 저렴한 순 · 다른 픽을 말하지 않음", async () => {
    const [, show] = tools.pricedProviderTools({ apply: false });
    assert.doesNotMatch(show!.description, /Do not rank providers/);
    assert.match(show!.description, /cheapest first/);
    assert.match(show!.description, /do not name a different pick/);
    const { GENERAL_HANDLING } = await import("../lib/talk/prompt");
    const many = GENERAL_HANDLING.find((item) => item.id === "many-results")!.text;
    assert.match(many, /cheapest first/);
    assert.match(many, /which one is cheapest/);
    assert.doesNotMatch(many, /best few/);
  });

  await rule("11) 기간이 섞인 가격 글 — 1년 값은 1년 값끼리 · 가격 글 맨 앞 기간 말", () => {
    assert.equal(rank.parseWon("1년 330,000원(월 27,500원꼴)"), 330000);
    assert.equal(rank.parseWon("12개월 330,000원"), 330000);
    assert.equal(rank.periodOf("1년 이용료"), "년");
    assert.equal(rank.periodOf("월 기장료"), "월");
    assert.equal(rank.periodOf("건당 대행 수수료"), "건");
    assert.equal(rank.periodOf("대행 수수료"), "");
    // 웹 검색 줄(표 단위 없음) — 월 값 둘 · 1년 값 하나: 1년 값이 아무리 커도 · 작아도 월 줄 뒤
    const mixed = rankRows([{ name: "연 업체", price: "1년 200,000원", url: at("y.kr") }, { name: "월 업체 갑", price: "월 30,000원", url: at("a.kr") }, { name: "월 업체 을", price: "월 25,000원", url: at("b.kr") }], office.unit);
    assert.deepEqual(mixed.rows.map((row) => row.name), ["월 업체 을", "월 업체 갑", "연 업체"]);
    assert.deepEqual(mixed.comparable, [true, true, false]);
    // 표 단위가 같은 읽은 줄 — 가격 글의 '월 …꼴'에 끌려가지 않는다
    const seeded = rankRows([{ name: "A", price: "1년 330,000원(월 27,500원꼴)", url: at("a.kr"), unit: "1년 이용료" }, { name: "B", price: "1년 300,000원(월 25,000원꼴)", url: at("b.kr"), unit: "1년 이용료" }], office.unit);
    assert.deepEqual(seeded.rows.map((row) => row.name), ["B", "A"]);
    assert.equal(seeded.pick?.text, "가장 저렴해요");
  });

  await rule("12) 부가세 기준 — 별도는 ×1.1 로 견줌(보이는 글 그대로) · 별도 픽은 '부가세를 더해도' · 한쪽만 모름 + 10% 안이면 픽 없음 · '공과금 별도'는 부가세 표시가 아님", () => {
    const row = (name: string, price: string, host: string): Row => ({ name, price, url: at(host) });
    assert.equal(rank.vatBasis("수수료 240,900원(공과금 155,000원 별도)"), "unknown", "공과금 별도는 부가세 표시가 아니다");
    assert.equal(rank.vatBasis("건당 300,000원(부가세 별도)"), "excluded");
    assert.equal(rank.vatBasis("월 20,000원 (VAT 포함)"), "included");
    assert.equal(rank.vatBasis("월 20,000원 vat별도"), "excluded");
    assert.equal(rank.comparedWon("건당 300,000원(부가세 별도)"), 330000);
    assert.equal(rank.comparedWon("월 33,333원 부가세 제외"), 36666, "원 단위 반올림");
    // 별도 vs 포함 — 별도 100,000(→110,000)가 포함 105,000 보다 뒤로(순서가 뒤집힘) · 둘 다 아는 기준이라 픽은 포함 줄
    const flip = rankRows([row("별도 업체", "100,000원(부가세 별도)", "a.kr"), row("포함 업체", "105,000원(부가세 포함)", "b.kr")]);
    assert.deepEqual(flip.rows.map((item) => item.name), ["포함 업체", "별도 업체"]);
    assert.equal(flip.pick?.text, "가장 저렴해요");
    assert.equal(flip.rows[1]!.price, "100,000원(부가세 별도)", "보이는 가격 글은 그대로");
    // 별도 줄이 더해도 가장 쌈 — 이유 · 말풍선이 그렇게 말한다
    const vatPick = rankRows([row("별도 업체", "90,000원(부가세 별도)", "a.kr"), row("포함 업체", "105,000원(부가세 포함)", "b.kr")]);
    assert.equal(vatPick.pick?.text, "부가세를 더해도 가장 저렴해요");
    assert.equal(pickSentence(vatPick), "부가세를 더해도 가장 저렴한 곳은 90,000원(부가세 별도)인 별도 업체예요.");
    const vatReviews = rankRows([{ ...row("별도 업체", "90,000원(부가세 별도)", "a.kr"), reviews: 12 }, { ...row("포함 업체", "105,000원(부가세 포함)", "b.kr"), reviews: 3 }]);
    assert.equal(vatReviews.pick?.text, "부가세를 더해도 가장 저렴하고 후기 12개예요");
    // 포함 줄이 픽이면 '부가세' 말이 없다
    assert.doesNotMatch(flip.pick!.text + pickSentence(flip), /부가세를 더해도/);
    // 한쪽만 모름 + 10% 안 → 픽 없음. 2026-12-10 점검 16차 13: 기준을 모르는 줄은 아는 줄 뒤에 선다(예전 기대 '순서는 그대로 — 모름 업체 먼저'를 바꿈:
    //   한 카드는 한 기준으로 줄을 세운다 — 기준을 모르는 100,000원을 포함 105,000원 앞에 두면 다른 기준의 숫자를 그대로 견준 순서가 된다)
    const unsure = rankRows([row("모름 업체", "100,000원", "a.kr"), row("포함 업체", "105,000원(부가세 포함)", "b.kr")]);
    assert.equal(unsure.pick, null, "모름 100,000 vs 포함 105,000 — 5% 차이");
    assert.deepEqual(unsure.rows.map((item) => item.name), ["포함 업체", "모름 업체"], "기준을 아는 줄이 먼저 · 모르는 줄은 뒤");
    assert.equal(unsure.verdict.kind, "unsure", "모름 문장");
    assert.ok(unsure.ordered, "순서 말은 그대로");
    const unsure2 = rankRows([row("포함 업체", "100,000원(VAT 포함)", "a.kr"), row("모름 업체", "108,000원", "b.kr")]);
    assert.equal(unsure2.pick, null, "위가 아는 기준 · 둘째가 모름 · 8% 차이");
    // 아는 줄이 모르는 줄보다 10% 이상 낮으면 픽은 남는다 · 둘 다 모름이면 같은 기준이라 남는다.
    // 16차 13: 모르는 줄이 더 낮으면(예전 기대: 모름 100,000 vs 포함 110,000 → 모름 업체가 픽) 모르는 줄은 아는 줄 뒤 · 픽 없음 · '뒤에 두었어요' 모름 문장으로 바꿈
    //   (기준을 모르는 줄에 '믿을 수 있는 픽'을 주면 다른 기준의 숫자를 그대로 견준 픽이 된다)
    assert.equal(rankRows([row("포함 업체", "100,000원(부가세 포함)", "a.kr"), row("모름 업체", "110,000원", "b.kr")]).pick?.text, "가장 저렴해요", "아는 줄이 10% 낮음");
    const lower = rankRows([row("모름 업체", "100,000원", "a.kr"), row("포함 업체", "110,000원(부가세 포함)", "b.kr")]);
    assert.equal(lower.pick, null, "모르는 줄이 더 낮음 — 픽 없음");
    assert.deepEqual(lower.rows.map((item) => item.name), ["포함 업체", "모름 업체"]);
    assert.equal(pickSentence(lower), "부가세 기준이 적힌 곳 중 가장 낮은 값은 포함 업체(110,000원, 부가세 포함)예요. 모름 업체(100,000원)는 더 낮지만 부가세가 들어간 값인지 적혀 있지 않아 뒤에 두었어요. 함께 비교해 보세요.");
    assert.equal(rankRows([row("가", "100,000원", "a.kr"), row("나", "101,000원", "b.kr")]).pick?.text, "가장 저렴해요", "둘 다 모름");
    // 실제 줄 — 헬프미(공과금 별도 = 모름) vs 코워크시티 법인설립지원센터(부가세 별도 ×1.1 = 330,000): 37% 차이라 헬프미가 픽
    const corp = PRICED_SERVICES.find((service) => service.id === "corp-registration")!;
    const real = [
      { name: "코워크시티 법인설립지원센터 법인설립", price: "건당 300,000원(부가세 별도)", url: "https://k-incorp.org/price", unit: "대행 수수료" },
      { name: "헬프미 주식회사 일반", price: "수수료 240,900원(공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/a", unit: "대행 수수료" },
    ];
    const card = tools.priceCompareCard(corp, "법인 설립 대행 비용", "", real, "corp")!;
    // 16차 13: 한 카드에 '포함' 줄과 '별도' 줄 — '별도' 줄은 부가세를 더한 값으로(페이지가 올린 값은 괄호에). 예전 기대 '건당 300,000원(부가세 별도)' 그대로를 바꿈
    assert.deepEqual(card.compare.items.map((item) => item.sub), ["수수료 240,900원(부가세 포함, 공과금 155,000원 별도)", "건당 330,000원(부가세 포함 · 부가세 전 300,000원)"]); // 25차: 괄호 말 '올린 값' → '부가세 전'(손님이 알아듣는 말 · scripts/rule-price-tail-plain.test.ts)
    assert.equal(card.compare.items[0]!.pick, "가장 저렴해요");
    const tail = tools.priceTail(corp, real, [], "", { label: "법인 설립 대행 비용" });
    assert.ok(tail.includes("가장 저렴한 곳은 수수료 240,900원(부가세 포함, 공과금 155,000원 별도)인 헬프미 주식회사 일반이에요."), tail);
    // 코워크시티 값이 22만 원(→ 242,000, 0.5% 차이)이어도 — 헬프미 페이지가 수수료 묶음 안에 부가가치세를 적어(services.json helpme-corp vat: included) 두 기준을 모두 안다 → 헬프미가 픽
    // (2026-12-10 점검 11차: 예전에는 헬프미 기준을 '모름'으로 봐 픽이 없었다)
    const close = tools.priceCompareCard(corp, "법인 설립 대행 비용", "", [{ ...real[0]!, price: "건당 220,000원(부가세 별도)" }, real[1]!], "corp2")!;
    assert.equal(close.compare.items[0]!.pick, "가장 저렴해요", JSON.stringify(close.compare.items.map((item) => [item.sub, item.pick])));
    // 출처 표에 기준이 없는 사이트의 줄이면 그대로 모름 → 픽 없음 · 모름 문장
    const odd = [{ ...real[0]!, price: "건당 220,000원(부가세 별도)" }, { ...real[1]!, url: "https://odd.example.kr/corp" }];
    assert.ok(!tools.priceCompareCard(corp, "법인 설립 대행 비용", "", odd, "corp3")!.compare.items.some((item) => item.pick), "기준 모름 · 0.5% 차이");
    for (const text of [PICK_TEXT.reason.cheapestVat, PICK_TEXT.reason.cheapestReviewsVat, PICK_TEXT.reason.tieReviewsVat, PICK_TEXT.say.cheapestVat, PICK_TEXT.say.tieVat]) assert.doesNotMatch(text, BANNED, text);
  });

  if (failed) { console.log(`${failed} rule(s) failed`); process.exit(1); }
  console.log("rule-trusted-pick: all rules passed");
}
main().catch((error) => { console.error(error); process.exit(1); });
