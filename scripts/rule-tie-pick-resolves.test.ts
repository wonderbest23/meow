import assert from "node:assert/strict";

/*
 * 규칙 — 가장 낮은 값이 같아도 손님이 고를 곳이 남지 않게(사장님 2026-12-10: "항상 모든건 저렴한거위주로, 리뷰가많거나 그런순으로 … 믿을수있는픽 … 사용자가 헷갈리지않게").
 *   가장 낮은 값이 같은 줄들 가운데
 *     (가) 후기 수가 다른 줄보다 많은 줄이 딱 하나면(1개 대 0개도) 그 줄이 픽 — 이유는 그 수를 그대로 말한다
 *          ('값이 같은 곳 중 후기가 가장 많아요(9개)' · 다른 줄에 후기가 없으면 '값이 같은 곳 중 후기가 있는 곳이에요(1개)')
 *     (나) 모두 한 업체의 지점(같은 출처 사이트 · 줄 이름이 그 업체 이름으로 시작)이면 그 업체가 픽 — 지점 줄들을 업체 한 줄('코워크시티 · 지점 3곳' · 지점 링크 줄)로 합쳐
 *          알약 '가장 저렴해요 · 지점만 고르시면 돼요'(30차 10 — scripts/rule-pick-names-one-thing.test.ts), 말풍선은 업체 이름과 지점이 같은 값이라는 말 + 고르는 법
 *     (다) 서로 다른 업체이고 값도 후기도 같을 때만 알약 없음 — 지금의 같음 문장 그대로
 *   알약 줄과 말풍선 문장은 늘 같은 줄(업체)을 말한다. 종류가 섞인 카드(종류끼리 무리)는 지금 그대로.
 * 2026-12-11 손님 대화 점검 25차: 8(광주 서구 세무 기장료 — 월 88,000원 세 곳, 후기 1 · 0 · 0 → 알약 없음 '세 곳이 같아요 … 후기는 아직 거의 없어요'),
 *   10(서울 비상주 — 맨 아래 세 줄이 코워크시티 강남구청 · 신촌 · 강서, 같은 값 → 알약 없음 '세 곳이 같아요').
 * 칸(실제 AI · 네트워크 0): 가장 낮은 줄 하나 · 같은 값 + 후기 하나만 많음(1 대 0 · 9 대 2 · 2 대 1) · 같은 값 + 한 업체 지점 · 같은 값 + 다른 업체 차이 없음(후기 없음 · 1 대 1)
 *   · 줄 하나 · 종류가 섞인 카드 · 8 · 10 실제 줄
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  type Row = import("../lib/providers/tools").PriceRow;
  const tax = PRICED_SERVICES.find((service) => service.id === "tax")!;
  const office = PRICED_SERVICES.find((service) => service.id === "office")!;
  const corp = PRICED_SERVICES.find((service) => service.id === "corp-registration")!;
  type Service = typeof tax;

  /** 카드 · 카드 뒤 글 — 알약 줄과 길잡이 문장 */
  const look = (service: Service, rows: readonly Row[], label: string, area = "") => {
    const card = tools.priceCompareCard(service, label, "", rows, "c", undefined, undefined, area)!;
    const tail = tools.priceTail(service, rows, [], "", { label, area });
    const items = card.compare.items;
    const badges = items.map((item, index) => (item.pick ? index : -1)).filter((index) => index >= 0);
    const guide = tail.split("\n\n").find((part) => /가장 저렴한|가장 낮은 값/.test(part)) ?? "";
    return { items, badges, guide, tail };
  };
  /** 알약과 문장이 같은 줄 — 알약은 첫 줄에만, 문장은 그 줄 이름(또는 그 줄이 속한 업체 이름)을 말한다 */
  const agree = (seen: ReturnType<typeof look>, label: string, brand = "") => {
    assert.deepEqual(seen.badges, [0], `${label}: 알약은 첫 줄 하나 — ${JSON.stringify(seen.badges)}`);
    const first = seen.items[0]!;
    assert.ok(seen.guide.includes(brand || first.name), `${label}: 문장이 알약 줄(${brand || first.name})을 말한다 — ${seen.guide}`);
    for (const other of seen.items.slice(1)) if (!brand && !first.name.includes(other.name)) assert.ok(!seen.guide.includes(`곳은 ${other.name}`), `${label}: 문장이 다른 줄(${other.name})을 고름 — ${seen.guide}`);
  };
  const t = (name: string, price: string, n: number | undefined, host: string, extra: Partial<Row> = {}): Row => ({ name, price, url: `https://${host}/${encodeURIComponent(name)}`, unit: "월 기장료", ...(n !== undefined ? { reviews: n } : {}), ...extra });

  await rule("1) 가장 낮은 줄 하나 — 픽 '가장 저렴해요' · 문장이 그 줄", () => {
    const seen = look(tax, [t("나 세무", "월 99,000원", undefined, "b.example.kr"), t("가 세무", "월 88,000원", undefined, "a.example.kr")], "세무 기장료");
    assert.equal(seen.items[0]!.pick, "가장 저렴해요");
    agree(seen, "하나");
  });

  await rule("2) 같은 값 + 후기 하나만 많음 — 1 대 0 · 9 대 2 · 2 대 1 · 후기 수를 모르는 줄 대 1 은 모두 픽(이유는 그 수 그대로)", () => {
    const cells: Array<[string, Array<number | undefined>, string]> = [
      ["1 대 0 대 0", [0, 1, 0], "값이 같은 곳 중 후기가 있는 곳이에요(1개)"],
      ["1 대 모름", [undefined, 1], "값이 같은 곳 중 후기가 있는 곳이에요(1개)"],
      ["9 대 2", [2, 9], "값이 같은 곳 중 후기가 가장 많아요(9개)"],
      ["2 대 1", [1, 2], "값이 같은 곳 중 후기가 가장 많아요(2개)"],
    ];
    for (const [label, counts, reason] of cells) {
      const rows = counts.map((n, k) => t(`세무 ${"가나다라"[k]}`, "월 88,000원", n, `${k}.example.kr`));
      const seen = look(tax, rows, "세무 기장료");
      assert.equal(seen.items[0]!.pick, reason, `${label}: ${JSON.stringify(seen.items.map((item) => [item.name, item.reviews, item.pick]))}`);
      agree(seen, label);
      const top = Math.max(...counts.map((n) => n ?? -1));
      assert.equal(seen.items[0]!.reviews, top, `${label}: 알약 줄이 후기가 가장 많은 줄`);
      assert.ok(seen.guide.includes(`가장 저렴한 값(월 88,000원)인 곳 중 후기가 ${counts.some((n) => (n ?? 0) > 0 && n !== top) ? "가장 많은" : "있는"} 곳은 ${seen.items[0]!.name}`), `${label}: ${seen.guide}`);
      assert.doesNotMatch(seen.tail, /같아요\. .*후기는 아직 거의 없어요/, `${label}: 같음 문장이 남음 — ${seen.tail}`);
    }
  });

  await rule("3) 같은 값 + 한 업체의 지점 — 업체가 픽(지점 줄들을 합친 업체 한 줄에 알약 · 30차 10) · 문장은 업체 이름 + 지점이 같은 값 + 고르는 법", async () => {
    const cw = (name: string, slug: string): Row => ({ name, price: "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원", url: `https://www.coworkcity.co.kr/offices/${slug}`, unit: "1년 이용료", count: "places" });
    const zs = (name: string, slug: string): Row => ({ name, price: "1년 250,000원(월 20,833원꼴)", url: `https://zaksimspace.co.kr/locations/${slug}`, unit: "1년 이용료", count: "places" });
    // 10 실제 줄(서울 성수동 → 서울 전체로 넓힘)
    const seoul = [zs("작심스페이스 신설동 1호점", "d"), cw("코워크시티 서울 강남구청 직영점", "a"), cw("코워크시티 서울 신촌 직영점", "b"), cw("코워크시티 서울 강서구 직영점", "c"), zs("작심스페이스 교대역 1호점", "e")];
    const seen = look(office, seoul, "비상주 사무실", "서울 성수동");
    assert.equal(seen.items[0]!.name, "코워크시티 · 지점 3곳");
    assert.deepEqual(seen.items[0]!.branches?.map((branch) => branch.name), ["서울 강남구청 직영점", "서울 신촌 직영점", "서울 강서구 직영점"]);
    assert.equal(seen.items[0]!.pick, "가장 저렴해요 · 지점만 고르시면 돼요");
    agree(seen, "10", "코워크시티");
    assert.equal(seen.guide, "가장 저렴한 곳은 1년 240,000원인 코워크시티예요. 세 지점이 같은 값이에요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요.");
    assert.doesNotMatch(seen.tail, /세 곳이 같아요/, seen.tail);
    // 신청서 사무실 칸도 같은 업체(픽이 있으니 미리 고른다 — 20차 12 와 같은 문)
    const { officeOfUrl } = await import("../lib/apply/fields");
    assert.ok(officeOfUrl(seen.items[0]!.url), "픽 줄의 업체가 신청 칸 사무실 표에 있다");
  });

  await rule("4) 같은 값 + 다른 업체 + 차이 없음 — 알약 없음 · 같음 문장 그대로(후기 없음 · 1 대 1 · 모두 0)", () => {
    for (const [label, counts] of [["후기 모름", [undefined, undefined, undefined]], ["1 대 1 대 0", [1, 1, 0]], ["모두 0", [0, 0]]] as Array<[string, Array<number | undefined>]>) {
      const rows = [...counts.map((n, k) => t(`세무 ${"가나다"[k]}`, "월 88,000원", n, `${k}.example.kr`)), t("세무 라", "월 99,000원", 0, "z.example.kr")];
      const seen = look(tax, rows, "세무 기장료");
      assert.deepEqual(seen.badges, [], `${label}: 알약 없음 — ${JSON.stringify(seen.items.map((item) => item.pick))}`);
      assert.match(seen.guide, /^가장 저렴한 값은 월 88,000원이고, (두|세) 곳이 같아요\. 상담해 보고 맞는 곳으로 고르시면 돼요\./, `${label}: ${seen.guide}`);
    }
    // 같은 사이트의 서로 다른 업체(찾아줘세무사 같은 모음 사이트 — 줄 이름이 그 사이트 이름으로 시작하지 않는다)는 한 업체가 아니다
    const fs = (name: string, id: number): Row => ({ name, price: "월 88,000원", url: `https://www.findsemusa.com/user/${id}`, unit: "월 기장료", count: "places", reviews: 0 });
    const seen = look(tax, [fs("세무법인 가", 1), fs("세무법인 나", 2), fs("세무법인 다", 3)], "세무 기장료");
    assert.deepEqual(seen.badges, [], `모음 사이트의 다른 업체: ${seen.guide}`);
    assert.match(seen.guide, /세 곳이 같아요/);
  });

  await rule("5) 8 실제 줄 — 월 88,000원 세 곳(후기 1 · 0 · 0) → 후기가 있는 곳이 픽, 알약과 문장이 같은 줄", () => {
    const t8rows: Row[] = [
      { name: "회계법인아성(김시영 회계사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/2", unit: "월 기장료", count: "places", reviews: 0 },
      { name: "김시현세무회계(김시현 세무사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/1", unit: "월 기장료", count: "places", reviews: 1 },
      { name: "일우회계법인(노우준 회계사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/3", unit: "월 기장료", count: "places", reviews: 0 },
      { name: "세무법인 청명(김상인 세무사)", price: "월 110,000원", url: "https://www.findsemusa.com/user/4", unit: "월 기장료", count: "places", reviews: 0 },
    ];
    const seen = look(tax, t8rows, "세무 기장료", "광주 서구");
    assert.equal(seen.items[0]!.name, "김시현세무회계(김시현 세무사)");
    assert.equal(seen.items[0]!.pick, "값이 같은 곳 중 후기가 있는 곳이에요(1개)");
    agree(seen, "8");
    assert.equal(seen.guide, "가장 저렴한 값(월 88,000원)인 곳 중 후기가 있는 곳은 김시현세무회계(김시현 세무사)예요.");
  });

  await rule("6) 줄 하나 — 알약도 길잡이 문장도 없음", () => {
    const seen = look(tax, [t("가 세무", "월 88,000원", 1, "a.example.kr")], "세무 기장료");
    assert.deepEqual(seen.badges, []);
    assert.equal(seen.guide, "");
  });

  await rule("7) 종류가 섞인 카드 — 견준 종류 안에서만, 종류를 앞에 말하는 지금 그대로(같은 값 + 후기 하나만 많음도 그 종류 안에서)", () => {
    const c = (name: string, price: string, host: string, n?: number): Row => ({ name, price, url: `https://${host}/p`, unit: "건당 대행 수수료", ...(n !== undefined ? { reviews: n } : {}) });
    const unique = look(corp, [c("갑 주식회사 설립", "건당 300,000원(부가세 포함)", "a.example.kr"), c("을 주식회사 설립", "건당 350,000원(부가세 포함)", "b.example.kr"), c("병 유한회사 설립", "건당 200,000원(부가세 포함)", "c.example.kr")], "법인 설립 대행 비용");
    assert.equal(unique.items[0]!.name, "갑 주식회사 설립");
    assert.equal(unique.items[0]!.pick, "주식회사 설립 중 가장 저렴해요");
    assert.match(unique.guide, /^주식회사 설립 중 가장 저렴한 곳은 건당 300,000원\(부가세 포함\)인 갑 주식회사 설립이에요\./, unique.guide);
    const tied = look(corp, [c("갑 주식회사 설립", "건당 300,000원(부가세 포함)", "a.example.kr", 0), c("을 주식회사 설립", "건당 300,000원(부가세 포함)", "b.example.kr", 2), c("병 유한회사 설립", "건당 200,000원(부가세 포함)", "c.example.kr", 7)], "법인 설립 대행 비용");
    assert.equal(tied.items[0]!.name, "을 주식회사 설립", "다른 종류 줄(후기 7)은 견주지 않는다");
    assert.equal(tied.items[0]!.pick, "주식회사 설립에서 값이 같은 곳 중 후기가 있는 곳이에요(2개)");
    agree(tied, "종류 같은 값");
    const none = look(corp, [c("갑 주식회사 설립", "건당 300,000원(부가세 포함)", "a.example.kr"), c("을 주식회사 설립", "건당 300,000원(부가세 포함)", "b.example.kr"), c("병 유한회사 설립", "건당 200,000원(부가세 포함)", "c.example.kr")], "법인 설립 대행 비용");
    assert.deepEqual(none.badges, []);
    assert.match(none.guide, /^주식회사 설립 중 가장 저렴한 값은 건당 300,000원이고, 두 곳이 같아요\./, none.guide);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-tie-pick-resolves: all rules passed");
}
void main();
