import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 견줄 수 있는 줄이 둘 이상인 비교 카드(서로 다른 곳 둘 이상 · 또는 후기 수가 있는 줄 둘 이상)는 늘 길잡이 하나를 갖는다 — 셋 가운데 정확히 하나:
 *   (픽)  첫 줄의 '믿을 수 있는 픽' 알약 + 이유, 카드 뒤 픽 문장
 *   (같음) 알약 없음 · 가장 낮은 값을 여러 곳이 같이 가졌다는 한 문장(값 · 곳 수는 줄에서, 세는 말은 한국어로) + 고르는 법
 *   (모름) 알약 없음 · 맨 위 두 줄 가운데 한쪽 부가세 기준을 몰라 정할 수 없다는 한 문장(두 줄의 이름 · 가격 · 아는 기준)
 *   없음 · 둘 다는 안 된다. 문장의 숫자는 모두 줄의 글에 있다. 과장 말 없음. 한 사이트 안내 시세(카드 단말기 · 로고)는 제 문장('비교하기는 어려워요') 그대로 — 이 규칙 밖.
 * 값이 같을 때 고르는 차례: 물은 곳(줄 이름에 손님이 말한 동네 — nearLine 과 같은 신호) → 후기가 다른 같은 값 줄보다 많은 줄 하나(2026-12-11 점검 25차 8: 1개 대 0개도 — 예전 문턱 minReviews 는
 *   '후기는 아직 거의 없어요' 문턱으로만 남는다) → 모두 한 업체의 지점이면 그 업체(25차 10) → 같음 문장. 칸 · 문장은 scripts/rule-tie-pick-resolves.test.ts
 * 부가세: 줄 글에 표시가 없으면 출처 표(data/providers/services.json sources[].vat)를 쓴다 — 그 페이지가 스스로 적은 것만(vatSaid 에 그 말).
 * 2026-12-10 사장님: "어떤 항목이든 사용자가 헷갈리지않게". 점검 11차 10 · 12(코워크시티 여러 지점 1년 240,000원 같은 값 · 후기 없음 → 알약도 문장도 없음),
 *   14(상표맨 합계 90,000원 vs 마크인포 총 94,400원 부가세 포함 — 10% 안 · 한쪽 기준 모름 → 아무것도 없음), 8(후기 1개 대 0개로 알약 — 너무 약함).
 * 칸(실제 AI 0): 모든 서비스 × 종류 × 줄 묶음 여섯 · 11차 실제 줄 · minReviews 문턱 양쪽 · 출처 부가세 표
 * 2026-12-10 점검 13차 13(되돌아감): 법인 설립 카드에 값 줄 넷(주식회사 하나 · 등기만 · 유한회사 · 설립 + 주소) — 물은(기본) 상품 줄이 하나뿐이라 '견줄 수 없음' → 아무 말도 없었다.
 *   규칙을 넓힌다: 카드에 값 줄이 둘 이상 보이면 길잡이는 늘 정확히 하나 — 넷째 (하나) 그 기준의 줄 하나와 함께 보이는 다른 종류를 말하는 문장, 다섯째 (한 곳) 모두 한 곳의 값이면 가장 낮은 값.
 *   손으로 만든 줄은 실제 줄과 어긋날 수 있다(13차가 그랬다) — 8) 은 등록된 모든 가격 페이지를 실제 읽는 법으로 읽은 줄(scripts/fixtures/price-pages — 실제 페이지를 잘라 둔 글)로 실제 길(find_priced_providers → 카드 · 카드 뒤 글)을 돈다.
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const rank = await import("../lib/providers/rank");
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const { PICK_TEXT } = rank;
  const T = PICK_TEXT as typeof PICK_TEXT & { minReviews?: number; guide?: Record<string, string> };
  const BANNED = new RegExp(PICK_TEXT.banned.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"));
  type Row = import("../lib/providers/tools").PriceRow;
  const office = PRICED_SERVICES.find((service) => service.id === "office")!;
  const trademark = PRICED_SERVICES.find((service) => service.id === "trademark")!;
  const tax = PRICED_SERVICES.find((service) => service.id === "tax")!;

  /** 카드 뒤 글에서 길잡이 문장 찾기 — 픽 문장(say 의 앞머리) · 같음 문장 · 모름 문장 */
  const kinds = (tail: string) => ({
    pick: /가장 저렴한 곳은|가장 저렴한 값\(.+\)인 곳 중/.test(tail),
    tie: /가장 저렴한 값은 .+이고, .+ 같아요\./.test(tail),
    unsure: /가장 낮은 값은 .+이에요\.|가장 낮은 값은 .+예요\./.test(tail) && /부가세가 들어간 값인지/.test(tail),
    single: /값을 공개한 곳은 .+ 한 곳\(.+\)이에요\./.test(tail),
    one: /한 곳의 값이에요\. 가장 낮은 값은 |^가장 낮은 값은 [^\n]+\.$/m.test(tail) && !/부가세가 들어간 값인지/.test(tail),
  });
  const guideCount = (found: ReturnType<typeof kinds>, badge: number) => [found.pick && badge === 1, found.tie, found.unsure, found.single, found.one].filter(Boolean).length;
  /**
   * 16차 13 — 한 카드는 한 부가세 기준: 보이는 줄의 아는 기준(포함 · 별도)은 하나뿐, 견줄 줄(같은 종류 · 기간의 원 값 — 범위 · 시세 줄 빼고)은
   * 아는 줄이 먼저(그 기준의 값 낮은 순) · 기준을 모르는 줄은 그 뒤(값 낮은 순)
   */
  const oneBasis = (items: ReadonlyArray<{ name: string; sub: string; url: string }>, label: string, comparable: (item: { name: string; sub: string; url: string }) => boolean = () => true) => {
    const known = new Set(items.map((item) => rank.vatBasis(item.sub)).filter((basis) => basis !== "unknown"));
    assert.ok(known.size <= 1, `${label}: 한 카드에 두 부가세 기준 — ${items.map((item) => item.sub).join(" | ")}`);
    const line = items.filter((item) => comparable(item) && rank.parseWon(item.sub) !== null && !/[~∼〜]|최저[\s\S]*최고/.test(item.sub));
    const firstUnknown = line.findIndex((item) => rank.vatBasis(item.sub) === "unknown");
    if (firstUnknown >= 0) assert.ok(line.slice(firstUnknown).every((item) => rank.vatBasis(item.sub) === "unknown"), `${label}: 기준을 모르는 줄이 아는 줄 앞 — ${line.map((item) => item.sub).join(" | ")}`);
    const knownValues = line.filter((item) => rank.vatBasis(item.sub) !== "unknown").map((item) => rank.comparedWon(item.sub)!);
    assert.deepEqual(knownValues, [...knownValues].sort((a, b) => a - b), `${label}: 아는 줄은 한 기준의 값 낮은 순 — ${line.map((item) => item.sub).join(" | ")}`);
  };
  /** 길잡이 문장 속 숫자는 모두 줄 글(가격 · 후기 수)에 있다 */
  const numbersFromRows = (tail: string, rows: readonly Row[]) => {
    const pool = rows.map((row) => `${row.price} ${row.reviews ?? ""}`).join(" ");
    const sentence = tail.split("\n\n").filter((part) => /가장 저렴한|가장 낮은 값|값을 공개한 곳은/.test(part)).join(" ");
    for (const number of sentence.match(/\d[\d,]*/g) ?? []) assert.ok(pool.includes(number), `줄에 없는 숫자 ${number}: ${sentence}`);
  };

  await rule("0) 표 — minReviews 3 · 길잡이 문장 글은 한 곳(data/providers/trusted-pick.json)", () => {
    assert.equal(T.minReviews, 3);
    assert.ok(T.guide && T.guide.tie && T.guide.unsureFirst && T.guide.unsureSecond && T.guide.national && T.guide.fewReviews, "guide 글");
    // 같음 문장의 고르는 법은 서비스 · 종류 표(data/providers/services.json tieClose)에 — 12차 B. 픽 표에는 기본(전국) 한 줄만
    assert.equal(T.guide!.regional, undefined, "'다니기 편한 곳' 한 줄을 모든 동네 서비스에 쓰지 않는다");
    for (const text of Object.values(T.guide!)) assert.doesNotMatch(text, BANNED, text);
  });

  await rule("1) 모든 서비스 × 종류 × 줄 묶음 — 견줄 줄 둘 이상이면 길잡이는 정확히 하나 · 숫자는 줄에서 · 과장 말 없음", () => {
    let cells = 0;
    for (const service of PRICED_SERVICES) {
      for (const kind of [undefined, ...(service.kinds ?? []).map((item) => item.label)]) {
        const base = { unit: service.unit, ...(kind ? { kind } : {}) };
        const r = (name: string, price: string, host: string, extra: Partial<Row> = {}): Row => ({ name, price, url: `https://${host}/${encodeURIComponent(name)}`, ...base, ...extra });
        const sets: Record<string, Row[]> = {
          cheapest: [r("가 업체", "50,000원", "a.example.kr"), r("나 업체", "70,000원", "b.example.kr")],
          tieNone: [r("가 업체", "50,000원", "a.example.kr"), r("나 업체", "50,000원", "b.example.kr"), r("다 업체", "60,000원", "c.example.kr")],
          tieReviews: [r("가 업체", "50,000원", "a.example.kr", { reviews: 2 }), r("나 업체", "50,000원", "b.example.kr", { reviews: 40 })],
          tieFew: [r("가 업체", "50,000원", "a.example.kr", { reviews: 1 }), r("나 업체", "50,000원", "b.example.kr", { reviews: 0 }), r("다 업체", "50,000원", "c.example.kr", { reviews: 0 })],
          area: [r("가 업체 강남점", "50,000원", "a.example.kr", { count: "places" }), r("가 업체 판교점", "50,000원", "a.example.kr", { count: "places" }), r("가 업체 분당점", "50,000원", "a.example.kr", { count: "places" })],
          unsure: [r("가 업체", "100,000원", "a.example.kr"), r("나 업체", "105,000원(부가세 포함)", "b.example.kr")],
        };
        for (const [name, rows] of Object.entries(sets)) {
          const label = `${service.id}${kind ? `/${kind}` : ""} · ${name}`;
          const card = tools.priceCompareCard(service, kind ?? service.label, "", rows, "c", undefined, undefined, "판교")!;
          const tail = tools.priceTail(service, rows, [], "", { label: kind ?? service.label, area: "판교" });
          const found = kinds(tail), badge = card.compare.items.filter((item) => item.pick).length;
          const count = guideCount(found, badge);
          assert.equal(count, 1, `${label}: 길잡이 ${JSON.stringify({ ...found, badge })}\n${tail}`);
          assert.equal(badge, found.pick ? 1 : 0, `${label}: 알약은 픽 문장과 함께만`);
          if (badge) assert.ok(card.compare.items[0]!.pick, `${label}: 알약은 첫 줄`);
          numbersFromRows(tail, rows);
          assert.doesNotMatch(tail, BANNED, `${label}: ${tail}`);
          cells++;
        }
      }
    }
    assert.ok(cells >= PRICED_SERVICES.length * 6, `칸 ${cells}`);
  });

  await rule("2) 값이 같을 때 — 물은 곳(줄 이름) → 후기(다른 같은 값 줄보다 많은 줄 하나) → 같음 문장, 세는 말은 한국어", () => {
    const r = (name: string, price: string, extra: Partial<Row> = {}): Row => ({ name, price, url: `https://www.coworkcity.co.kr/offices/${encodeURIComponent(name)}`, unit: "1년 이용료", count: "places", ...extra });
    // 후기 수가 같아 고를 줄이 없음(2 대 2) — 같음 문장 + 후기는 아직 거의 없어요(모든 같은 값 줄이 minReviews 3개 미만).
    //   25차 8: 예전 칸은 2 대 0 이었다 — 이제 2 대 0 은 픽(아래)이라 '고를 줄이 없는' 칸을 2 대 2 로 바꿈
    const few = rank.rankRows([r("가", "1년 240,000원", { reviews: 2 }), r("나", "1년 240,000원", { reviews: 2 })], office.unit);
    assert.equal(few.pick, null, "후기 수가 같음 — 알약 없음");
    const close = tools.tieClose(office, "비상주 사무실");
    assert.equal(rank.pickSentence(few, { close }), "가장 저렴한 값은 1년 240,000원이고, 두 곳이 같아요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요. 후기는 아직 거의 없어요.");
    // 후기가 다른 줄보다 많은 줄 하나 — 1개 대 0개도 픽, 이유는 그 수 그대로(25차 8 — 예전에는 문턱 3 아래면 알약 없음)
    assert.equal(rank.rankRows([r("가", "1년 240,000원", { reviews: 2 }), r("나", "1년 240,000원", { reviews: 0 })], office.unit).pick?.text, "값이 같은 곳 중 후기가 있는 곳이에요(2개)");
    assert.equal(rank.rankRows([r("가", "1년 240,000원", { reviews: 3 }), r("나", "1년 240,000원", { reviews: 0 })], office.unit).pick?.text, "값이 같은 곳 중 후기가 있는 곳이에요(3개)");
    const enough = rank.rankRows([r("가", "1년 240,000원", { reviews: 3 }), r("나", "1년 240,000원", { reviews: 1 })], office.unit);
    assert.equal(enough.pick?.text, "값이 같은 곳 중 후기가 가장 많아요(3개)");
    // 한 줄은 후기 수를 모름 — '거의 없어요'는 말하지 않는다(후기 수가 있는 줄이 픽)
    const unknown = rank.rankRows([r("가", "1년 240,000원", { reviews: 2 }), r("나", "1년 240,000원")], office.unit);
    assert.doesNotMatch(rank.pickSentence(unknown, { close }), /거의 없어요/);
    // 물은 곳이 먼저 — 판교 줄 하나
    const area = rank.rankRows([r("코워크시티 성남 분당 3호점", "1년 240,000원", { reviews: 50 }), r("코워크시티 판교 직영점", "1년 240,000원"), r("코워크시티 성남 분당 2호점", "1년 240,000원")], office.unit, { area: "판교" });
    assert.equal(area.rows[0]!.name, "코워크시티 판교 직영점", "물은 곳 줄이 맨 위");
    assert.equal(area.pick?.text, "값이 같은 곳 중 판교에 있어요");
    assert.equal(rank.pickSentence(area, { close }), "가장 저렴한 값(1년 240,000원)인 곳 중 판교에 있는 곳은 코워크시티 판교 직영점이에요.");
    // 세는 말
    for (const [n, word] of [[2, "두 곳이"], [3, "세 곳이"], [4, "네 곳이"], [5, "다섯 곳이"], [11, "11곳이"]] as const) {
      const rows = Array.from({ length: n }, (_, k) => r(`지점 ${k + 1}`, "1년 240,000원"));
      assert.ok(rank.pickSentence(rank.rankRows(rows, office.unit), { close }).includes(`, ${word} 같아요.`), `${n}`);
    }
    // 전국 서비스는 '가까운 곳'이 아니라 출처 페이지
    const national = rank.pickSentence(rank.rankRows([{ name: "가", price: "합계 90,000원", url: "https://a.kr/1" }, { name: "나", price: "합계 90,000원", url: "https://b.kr/1" }]));
    assert.equal(national, `가장 저렴한 값은 합계 90,000원이고, 두 곳이 같아요. ${T.guide!.national}`);
  });

  await rule("3) 11차 실제 줄 — 10(서울 전체 같은 값) · 12(판교) · 14(상표 — 출처 부가세 표로 정해짐) · 모름 문장", () => {
    const cw = (name: string, slug: string): Row => ({ name, price: "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원", url: `https://www.coworkcity.co.kr/offices/${slug}`, unit: "1년 이용료", count: "places" });
    const zs = (name: string, slug: string): Row => ({ name, price: "1년 250,000원(월 20,833원꼴)", url: `https://zaksimspace.co.kr/locations/${slug}`, unit: "1년 이용료", count: "places" });
    const seoul = [cw("코워크시티 서울 강남구청 직영점", "a"), cw("코워크시티 서울 신촌 직영점", "b"), cw("코워크시티 서울 강서구 직영점", "c"), zs("작심스페이스 신설동 1호점", "d"), zs("작심스페이스 교대역 1호점", "e")];
    const t10 = tools.priceTail(office, seoul, [], "", { label: "비상주 사무실", region: "서울 성수동", area: "서울 성수동" });
    // 25차 10: 같은 값 세 줄이 모두 코워크시티 지점 — 그 업체가 픽(예전 기대 '세 곳이 같아요' · 알약 없음을 바꿈 · scripts/rule-tie-pick-resolves.test.ts)
    assert.ok(t10.includes("가장 저렴한 곳은 1년 240,000원인 코워크시티예요. 세 지점이 같은 값이에요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요."), t10);
    assert.equal(tools.priceCompareCard(office, "비상주 사무실", "서울 전체", seoul, "c10", undefined, undefined, "서울 성수동")!.compare.items[0]!.pick, "가장 저렴해요 · 지점만 고르시면 돼요");
    const pangyo = [cw("코워크시티 판교 직영점", "p"), cw("코워크시티 성남 분당 3호점", "b3"), cw("코워크시티 성남 분당 2호점", "b2"), cw("코워크시티 성남 분당 1호점", "b1")];
    const c12 = tools.priceCompareCard(office, "비상주 사무실", "판교", pangyo, "c12", undefined, undefined, "판교")!;
    assert.equal(c12.compare.items[0]!.name, "코워크시티 판교 직영점");
    assert.equal(c12.compare.items[0]!.pick, "값이 같은 곳 중 판교에 있어요");
    const t12 = tools.priceTail(office, pangyo, [], "", { label: "비상주 사무실", region: "판교", area: "판교" });
    assert.ok(t12.includes("가장 저렴한 값(1년 240,000원)인 곳 중 판교에 있는 곳은 코워크시티 판교 직영점이에요."), t12);
    const marks: Row[] = [
      { name: "상표맨 기본형", price: "합계 90,000원(관납료 포함)", url: "https://mark-up.kr/apply.php?plan=basic", unit: "한 분류 출원 비용" },
      { name: "마크인포 간편출원", price: "문자상표 총 94,400원(관납료 · 부가세 포함)", url: "https://markinfo.kr/info/services", unit: "한 분류 출원 비용" },
      { name: "헬프미 상표 상표출원 베이직 서비스", price: "합계 112,000원(관납료 포함)", url: "https://trademark.help-me.kr/pricing", unit: "한 분류 출원 비용" },
    ];
    const c14 = tools.priceCompareCard(trademark, "상표 출원 비용", "", marks, "c14")!;
    assert.equal(c14.compare.items[0]!.pick, "가장 저렴해요", "상표맨 페이지가 '관납료와 부가세가 모두 포함된 금액'이라 적었다 — 둘 다 포함, 상표맨이 픽");
    // 14차 14: 손님 눈에 기준이 다른 두 줄을 견준 픽으로 보였다 — 출처 표로 안 기준은 보이는 글에도(숫자는 그대로 · rank.ts shownBasisPrice)
    assert.equal(c14.compare.items[0]!.sub, "합계 90,000원(관납료 · 부가세 포함)", "출처 페이지가 적은 부가세 기준을 보이는 가격 글에(숫자는 그대로)");
    // 모름 — 출처 표에 없는 사이트의 줄(기준을 모름) vs 마크인포(포함)
    const odd: Row[] = [{ name: "상표 갑 기본형", price: "합계 90,000원", url: "https://odd.example.kr/p", unit: "한 분류 출원 비용" }, marks[1]!];
    const t14 = tools.priceTail(trademark, odd, [], "", { label: "상표 출원 비용" });
    // 16차 13: 기준을 모르는 줄은 아는 줄 뒤에 선다 — 더 낮아 보이면 '뒤에 두었어요'라고 말한다(예전 기대 '가장 낮은 값은 상표 갑 기본형…'을 바꿈: 다른 기준의 숫자를 '가장 낮은 값'이라 하지 않는다)
    assert.ok(t14.includes("부가세 기준이 적힌 곳 중 가장 낮은 값은 마크인포 간편출원(문자상표 총 94,400원, 부가세 포함)이에요. 상표 갑 기본형(합계 90,000원)은 더 낮지만 부가세가 들어간 값인지 적혀 있지 않아 뒤에 두었어요. 함께 비교해 보세요."), t14);
    assert.deepEqual(tools.priceCompareCard(trademark, "상표 출원 비용", "", odd, "c14o")!.compare.items.map((item) => item.name), ["마크인포 간편출원", "상표 갑 기본형"], "기준을 아는 줄이 먼저");
    assert.ok(!tools.priceCompareCard(trademark, "상표 출원 비용", "", odd, "c14b")!.compare.items.some((item) => item.pick), "모름 · 알약 없음");
    const odd2: Row[] = [{ name: "포함 업체", price: "합계 90,000원(부가세 포함)", url: "https://in.example.kr/p", unit: "한 분류 출원 비용" }, { name: "모름 업체", price: "합계 95,000원", url: "https://odd.example.kr/q", unit: "한 분류 출원 비용" }];
    const t14b = tools.priceTail(trademark, odd2, [], "", { label: "상표 출원 비용" });
    assert.ok(t14b.includes("가장 낮은 값은 포함 업체(합계 90,000원, 부가세 포함)예요. 모름 업체(합계 95,000원)는 부가세가 들어간 값인지 적혀 있지 않아, 함께 비교해 보세요."), t14b);
    // 8 — 25차 8: 후기 1개 대 0개도 픽(이유는 그 수 그대로 — 예전 기대 '알약 없음 · 세 곳이 같아요 · 후기는 아직 거의 없어요'를 바꿈)
    const t8rows: Row[] = [
      { name: "김시현세무회계(김시현 세무사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/1", unit: "월 기장료", count: "places", reviews: 1 },
      { name: "회계법인아성(김시영 회계사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/2", unit: "월 기장료", count: "places", reviews: 0 },
      { name: "일우회계법인(노우준 회계사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/3", unit: "월 기장료", count: "places", reviews: 0 },
      { name: "세무법인 청명(김상인 세무사)", price: "월 110,000원", url: "https://www.findsemusa.com/user/4", unit: "월 기장료", count: "places", reviews: 0 },
    ];
    assert.equal(tools.priceCompareCard(tax, "세무 기장료", "광주 서구", t8rows, "c8", undefined, undefined, "광주 서구")!.compare.items[0]!.pick, "값이 같은 곳 중 후기가 있는 곳이에요(1개)");
    const t8 = tools.priceTail(tax, t8rows, [], "", { label: "세무 기장료", region: "광주 서구", area: "광주 서구" });
    assert.ok(t8.includes("가장 저렴한 값(월 88,000원)인 곳 중 후기가 있는 곳은 김시현세무회계(김시현 세무사)예요."), t8);
  });

  await rule("4) 출처 부가세 표 — 값은 included · excluded 만, 그 페이지가 적은 말(vatSaid)과 함께 · 쓰는 곳은 줄 글에 표시가 없을 때만", () => {
    const table = JSON.parse(readFileSync(new URL("../data/providers/services.json", import.meta.url), "utf8")) as { services: Array<{ id: string; sources: Array<{ id: string; vat?: string; vatSaid?: string }> }> };
    const withVat = table.services.flatMap((service) => service.sources.filter((source) => source.vat !== undefined).map((source) => ({ service: service.id, ...source })));
    assert.ok(withVat.length >= 4, `부가세 기준을 적은 출처 ${withVat.length}`);
    for (const source of withVat) {
      assert.ok(source.vat === "included" || source.vat === "excluded", `${source.id}: ${source.vat}`);
      assert.ok(source.vatSaid && /부가세|부가가치세|VAT/.test(source.vatSaid), `${source.id}: 페이지가 적은 말`);
    }
    for (const source of table.services.flatMap((service) => service.sources)) if (source.vatSaid !== undefined) assert.ok(source.vat, `${source.id}: vatSaid 만 있음`);
    // 줄 글의 표시가 이긴다 — 상표맨 줄인데 글에 '부가세 별도'면 별도
    const marks = [{ name: "상표맨 기본형", price: "합계 90,000원(부가세 별도)", url: "https://mark-up.kr/x", unit: "한 분류 출원 비용" }, { name: "마크인포", price: "총 95,000원(부가세 포함)", url: "https://markinfo.kr/info/services", unit: "한 분류 출원 비용" }];
    const card = tools.priceCompareCard(trademark, "상표 출원 비용", "", marks, "v")!;
    assert.equal(card.compare.items[0]!.name, "마크인포", "별도 90,000(→ 99,000) 은 포함 95,000 뒤");
  });

  await rule("5) 한 사이트 안내 시세(카드 단말기 · 로고)는 이 규칙 밖 — 제 문장 그대로 · 길잡이 문장 없음", () => {
    for (const id of ["card-terminal", "logo"]) {
      const service = PRICED_SERVICES.find((item) => item.id === id)!;
      const source = service.sources.find((item) => item.rows === "guide")!;
      const rows: Row[] = [{ name: `${source.name} 갑`, price: "기기값 150,000원", url: source.url, count: "guide", unit: source.unit }, { name: `${source.name} 을`, price: "기기값 250,000원", url: source.url, count: "guide", unit: source.unit }];
      const tail = tools.priceTail(service, rows, [], "", { label: service.label, said: "비교해 주세요" });
      const found = kinds(tail);
      assert.ok(!found.pick && !found.tie && !found.unsure, `${id}: ${tail}`);
      assert.match(tail, /비교하기는 어려워요/, `${id}: ${tail}`);
    }
  });


  await rule("6) 같음 문장의 고르는 법은 서비스 · 종류 표 한 곳 — 모든 서비스 × 종류에 한 줄 · '다니기'는 직접 다니는 종류에만 (12차 B · 8 · 10)", () => {
    const services = PRICED_SERVICES as ReadonlyArray<(typeof PRICED_SERVICES)[number] & { tieClose?: string; visited?: boolean }>;
    let cells = 0;
    for (const service of services) {
      assert.ok(service.tieClose && /고르시면 돼요\.$/.test(service.tieClose), `${service.id}: 서비스 줄의 tieClose(${service.tieClose})`);
      for (const kind of [undefined, ...(service.kinds ?? [])] as Array<{ label: string; tieClose?: string; visited?: boolean } | undefined>) {
        const close = tools.tieClose(service, kind?.label);
        const label = `${service.id}${kind ? `/${kind.label}` : ""}`;
        assert.ok(close && /고르시면 돼요\.$/.test(close), `${label}: ${close}`);
        assert.doesNotMatch(close, BANNED, label);
        const visited = kind ? (kind.visited ?? service.visited) : service.visited;
        if (close.includes("다니기")) assert.equal(visited, true, `${label}: 직접 다니지 않는 종류에 '다니기'(${close})`);
        cells++;
      }
    }
    assert.ok(cells >= services.length, `칸 ${cells}`);
    // 사장님이 본 두 칸 — 비상주(주소만 쓴다) · 온라인 쇼핑몰의 세무사
    assert.equal(tools.tieClose(office, "비상주 사무실"), "사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요.");
    assert.equal(tools.tieClose(office, "1인 소호 · 공유오피스 자리"), "다니기 편한 곳으로 고르시면 돼요.");
    assert.equal(tools.tieClose(tax), "상담해 보고 맞는 곳으로 고르시면 돼요.");
    assert.equal(tools.tieClose(trademark), T.guide!.national);
    // 같음 문장은 같은 값 줄의 종류에 맞는 한 줄 — 소호 자리 줄이면 '다니기 편한 곳'
    const soho = (name: string): Row => ({ name, price: "월 300,000원", url: `https://soho.example.kr/${encodeURIComponent(name)}`, unit: "월 이용료", kind: "1인 소호 · 공유오피스 자리", count: "places" });
    const tail = tools.priceTail(office, [soho("가 소호 1호점"), soho("가 소호 2호점")], [], "", { label: "1인 소호 · 공유오피스 자리", kinds: ["1인 소호 · 공유오피스 자리"] });
    assert.ok(tail.includes("다니기 편한 곳으로 고르시면 돼요."), tail);
  });

  await rule("7) 종류가 여럿인 서비스 — 픽 · 가장 저렴한 문장은 물은 종류(안 물었으면 표의 기본 종류) 줄끼리만 · 문장이 그 종류를 말한다 (12차 D · 13)", () => {
    type Kind = { label: string; names: string[]; marks?: string[]; default?: boolean };
    // kinds(읽는 곳 · 카드 줄을 종류로 가른다) · products(같은 카드에 함께 남는 상품) 모두
    type Service = (typeof PRICED_SERVICES)[number] & { products?: Kind[] };
    const all = (service: Service) => [...((service.kinds ?? []) as Kind[]), ...(service.products ?? [])];
    const multi = (PRICED_SERVICES as readonly Service[]).filter((service) => all(service).length > 1);
    assert.ok(multi.some((service) => service.id === "corp-registration" && (service.products ?? []).length > 1), "법인 설립 대행은 상품이 여럿(주식회사 · 유한회사 · 등기만 · 설립 + 주소)");
    for (const service of multi) {
      const kindsOf = all(service);
      assert.ok(kindsOf.filter((kind) => kind.default).length <= 1, `${service.id}: 기본 종류는 하나까지`);
      const priced = kindsOf.filter(() => true);
      for (const asked of [undefined, ...priced.map((kind) => kind.label)]) {
        const target = asked ?? kindsOf.find((kind) => kind.default)?.label;
        if (!target) continue;
        // 줄: 물은(기본) 종류 둘 · 다른 종류마다 둘 — 다른 종류 줄이 가장 싸다
        const rows: Row[] = [];
        let host = 0;
        for (const kind of priced) for (const base of kind.label === target ? [80_000, 90_000] : [10_000, 20_000]) rows.push({ name: `업체${++host} ${kind.label}`, price: `${base.toLocaleString("en-US")}원`, url: `https://k${host}.example.kr/p`, unit: service.unit, kind: kind.label });
        // kinds 는 물은 종류의 줄만 카드에(lib/providers/tools.ts kindRows) · products 는 모두 남는다
        const isKind = (service.kinds ?? []).some((kind) => kind.label === asked);
        const shownRows = asked && isKind ? rows.filter((row) => row.kind === asked) : rows;
        const card = tools.priceCompareCard(service, service.label, "", shownRows, "k", undefined, undefined, "", asked ? [asked] : [])!;
        const tail = tools.priceTail(service, shownRows, [], "", { label: service.label, kinds: asked ? [asked] : [] });
        const label = `${service.id} · 물은 종류 ${asked ?? "(없음 — 기본)"}`;
        const picked = card.compare.items.find((item) => item.pick);
        assert.ok(picked, `${label}: 물은 종류 줄 둘 — 픽이 있다`);
        assert.ok(picked!.name.endsWith(target), `${label}: 다른 종류 줄이 픽(${picked!.name})`);
        const sentence = tail.split("\n\n").find((part) => /가장 저렴한/.test(part)) ?? "";
        assert.ok(sentence.includes(picked!.name), `${label}: 문장이 픽 줄을 말한다 — ${sentence}`);
        if (shownRows.some((row) => row.kind !== target)) {
          assert.ok(sentence.startsWith(`${target} 중 `), `${label}: 여러 종류가 섞인 카드의 문장은 종류를 말한다 — ${sentence}`);
          assert.ok(picked!.pick!.startsWith(`${target} 중 `), `${label}: 이유도 종류를 말한다 — ${picked!.pick}`);
        }
      }
    }
    // 13 — 실제 줄(헬프미 주식회사 · 코워크시티 등기 단독 · 헬프미 유한회사 · 설립 + 주소): 주식회사 줄이 하나뿐이라 견줄 수 없다 — 알약도 '가장 저렴한' 문장도 없다.
    //   대신 (하나) 문장 — 13차에 아무 말도 없던 것을 고친다(예전 기대 '아무 문장 없음'을 바꿈)
    const corp = PRICED_SERVICES.find((service) => service.id === "corp-registration")!;
    const r13: Row[] = [
      { name: "헬프미 주식회사 법인설립 (일반 업종)", price: "수수료 240,900원(공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/a", unit: "대행 수수료" },
      { name: "코워크시티 법인설립지원센터 법인등기 단독", price: "건당 300,000원(부가세 별도)", url: "https://k-incorp.org/price", unit: "대행 수수료" },
      { name: "헬프미 유한회사 법인설립", price: "수수료 383,900원(공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/b", unit: "대행 수수료" },
      { name: "코워크시티 법인설립지원센터 설립 + 주소", price: "건당 600,000원(부가세 별도)", url: "https://k-incorp.org/price", unit: "대행 수수료" },
    ];
    const c13 = tools.priceCompareCard(corp, corp.label, "", r13, "c13")!;
    assert.ok(!c13.compare.items.some((item) => item.pick), "주식회사 줄 하나 — 다른 종류와 견주지 않는다(알약 없음)");
    assert.equal(c13.compare.items[0]!.name, "헬프미 주식회사 법인설립 (일반 업종)", "물은(기본) 종류 줄이 맨 위");
    const t13 = tools.priceTail(corp, r13, [], "", { label: corp.label });
    assert.ok(!/가장 저렴한/.test(t13), "가장 저렴한 문장 없음");
    // 17차 13: 어느 줄이 견줄 줄인지(맨 위 줄) · 다른 줄은 왜 그대로 견줄 수 없는지까지(예전 기대 '… 묶은 값도 함께 보여 드려요.'를 바꿈 — 독립 판정이 '헷갈린다')
    // 26차 C: 둘째 문장은 다른 종류를 늘어놓지 않는 짧은 문장(예전 기대 '함께 보이는 등기만 맡기는 값, 유한회사 설립 값과 주소까지 묶은 값은 …'을 바꿈 — 읽기 어려웠다 · scripts/rule-mixed-kind-plain.test.ts)
    assert.ok(t13.includes("주식회사 설립 값을 공개한 곳은 맨 위 줄의 헬프미 한 곳(수수료 240,900원, 부가세 포함, 공과금 155,000원 별도)이에요. 종류가 다른 줄은 맡기는 일이 달라서 값을 바로 비교하기는 어려워요."), t13);
    assert.equal(guideCount(kinds(t13), 0), 1, t13);
    // 주식회사 줄이 둘이면(웹 검색 줄 — 종류 표시가 없는 '법인설립' 줄은 기본 종류로 본다) 그 둘 사이에서만 고르고 종류를 말한다
    const r13b: Row[] = [...r13, { name: "가나 법무사 법인설립", price: "건당 280,000원(부가세 포함)", url: "https://gana.example.kr/p", unit: "대행 수수료" }];
    const c13b = tools.priceCompareCard(corp, corp.label, "", r13b, "c13b")!;
    const t13b = tools.priceTail(corp, r13b, [], "", { label: corp.label });
    assert.equal(c13b.compare.items[0]!.name, "헬프미 주식회사 법인설립 (일반 업종)");
    assert.equal(c13b.compare.items[0]!.pick, "주식회사 설립 중 가장 저렴해요");
    assert.ok(t13b.includes("주식회사 설립 중 가장 저렴한 곳은 수수료 240,900원(부가세 포함, 공과금 155,000원 별도)인 헬프미 주식회사 법인설립 (일반 업종)이에요."), t13b);
  });

  await rule("8) 등록된 모든 가격 페이지 × 물은 종류 — 실제 읽는 법이 실제 페이지 자료에서 읽은 줄로 실제 길(찾기 도구 → 카드 · 카드 뒤 글): 값 줄 둘 이상이면 길잡이 정확히 하나 (13차 13)", async () => {
    const seed = await import("../lib/providers/seed");
    const { rowKinds } = await import("../lib/providers/services");
    // 출처 id → 실제 페이지에서 잘라 둔 자료. 새 출처를 표에 더하면 여기에 자료를 더해야 이 시험이 돈다
    const FIXTURES: Record<string, string> = { findsemusa: "findsemusa-hub-gangnam.html", "helpme-corp": "helpme-corp.html", "helpme-corp-llc": "helpme-corp-llc.html", "k-incorp": "k-incorp-price.html", neverdesigning: "neverdesigning-pricing.html", "flowworks-logo": "flowworks-logo-cost.html", "hwangadmin-mail-order": "hwangadmin-mail-order.html", markup: "markup-cost.html", "helpme-trademark": "helpme-trademark.html", markinfo: "markinfo-services.html", coworkcity: "coworkcity-offices.html", zaksimspace: "zaksimspace-locations.html", "posconnect-card": "posconnect-card.html", "posconnect-kiosk": "posconnect-kiosk.html", "posconnect-pos": "posconnect-pos.html", "kmong-logo": "kmong-logo-prices.html" };
    const REGION: Record<string, string> = { tax: "서울 강남구", office: "서울 강남구" };
    const plainUrl = (url: string) => new URL(url.replace(/\{[^}]*\}/g, "x"));
    let cards = 0, guided = 0;
    for (const service of PRICED_SERVICES.filter((item) => item.sources.length)) {
      const pages: Array<[string, string]> = service.sources.map((source) => {
        assert.ok(FIXTURES[source.id], `${service.id}/${source.id}: 실제 페이지 자료가 없다(scripts/fixtures/price-pages)`);
        const url = plainUrl(source.url);
        return [`${url.host}${url.pathname.replace(/\/x$/, "")}`, readFileSync(new URL(`./fixtures/price-pages/${FIXTURES[source.id]}`, import.meta.url), "utf8")];
      });
      const fetcher = async (address: string) => {
        const url = new URL(address);
        if (url.pathname === "/robots.txt") return new Response("User-agent: *\nAllow: /");
        const hit = pages.find(([key]) => `${url.host}${url.pathname}`.startsWith(key));
        return hit ? new Response(hit[1]) : new Response("", { status: 404 });
      };
      for (const kind of [undefined, ...rowKinds(service)]) {
        seed.clearSeedMemo();
        const region = REGION[service.id] ?? "";
        const said = [region, kind?.names[0] ?? "", service.names[0], "가격 비교해 주세요"].filter(Boolean).join(" ");
        const label = `${service.id}${kind ? `/${kind.label}` : ""}`;
        const events: Array<{ type: string; card?: { kind: string; compare: { items: Array<{ name: string; sub: string; url: string; pick?: string }> } } }> = [], tail: string[] = [];
        const [find] = tools.pricedProviderTools({ apply: false, seed: ((row: never, words: string, lines: readonly string[]) => seed.seedRows(row, words, lines, { fetch: fetcher as never, now: () => 1 })) as never });
        const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-10T08:00:00Z"), emit: (event: never) => events.push(event), turn: { say: [], tail }, store: {} } as never;
        const out = await find.run!(ctx, { service: [kind?.names[0] ?? "", service.names[0]].filter(Boolean).join(" "), ...(region ? { region } : {}) }, "c8") as { status?: string };
        assert.equal(out.status, "shown", `${label}: 실제 자료에서 줄을 읽어 카드를 낸다(${JSON.stringify(out)})`);
        const card = events.find((event) => event.card?.kind === "compare")?.card;
        assert.ok(card, `${label}: 카드`);
        const guideHost = new Set(service.sources.filter((source) => source.rows === "guide").map((source) => plainUrl(source.url).host));
        const priced = card!.compare.items.filter((item) => !guideHost.has(new URL(item.url).host) && rank.parseWon(item.sub) !== null && !/[~∼〜]|최저[\s\S]*최고/.test(item.sub));
        const text = tail.join("\n\n"), badge = card!.compare.items.filter((item) => item.pick).length;
        const rowsOf = priced.map((item) => ({ name: item.name, price: item.sub, url: item.url })) as Row[];
        cards++;
        // 16차 13: 실제 카드도 한 부가세 기준(종류가 섞인 카드는 기준만 — 순서는 종류마다라 10 · 11 에서 본다)
        const known8 = new Set(card!.compare.items.map((item) => rank.vatBasis(item.sub)).filter((basis) => basis !== "unknown"));
        assert.ok(known8.size <= 1, `${label}: 한 카드에 두 부가세 기준 — ${card!.compare.items.map((item) => item.sub).join(" | ")}`);
        if (priced.length >= 2) {
          guided++;
          assert.equal(guideCount(kinds(text), badge), 1, `${label}: 값 줄 ${priced.length} — 길잡이 ${JSON.stringify({ ...kinds(text), badge })}\n${text}`);
          assert.equal(badge, kinds(text).pick ? 1 : 0, `${label}: 알약은 픽 문장과 함께만`);
          numbersFromRows(text, rowsOf);
        } else {
          assert.equal(badge, 0, `${label}: 값 줄이 하나 이하면 알약 없음`);
        }
        assert.doesNotMatch(text, BANNED, `${label}: ${text}`);
      }
    }
    assert.ok(cards >= 10 && guided >= 6, `칸 ${cards} · 길잡이 칸 ${guided}`);
  });

  await rule("9) (하나) · (한 곳) 문장 — 그 기준의 줄 하나 · 함께 보이는 다른 종류 / 모두 한 곳이면 가장 낮은 값, 찾은 수 문장이 이미 '한 곳'이면 가장 낮은 값만 · 알약 없음", () => {
    // 종류 표가 없는 서비스 — 기간이 다른 줄(월 · 1년)이 하나씩: 기준이 달라 함께 보인다
    const mixed: Row[] = [{ name: "가 사무실", price: "월 50,000원", url: "https://a.example.kr/p", unit: "월 이용료" }, { name: "나 사무실", price: "1년 400,000원", url: "https://b.example.kr/p", unit: "1년 이용료" }];
    const other = PRICED_SERVICES.find((service) => service.id === "other")!;
    const tm = tools.priceTail(other, mixed, [], "", { label: "공유 사무실" });
    assert.equal(guideCount(kinds(tm), 0), 1, tm);
    // 17차 13: '맨 위 줄의' · '그대로 비교하기는 어려워요'(예전 기대 '함께 보여 드려요'를 바꿈)
    assert.ok(/같은 기준으로 비교할 값을 공개한 곳은 맨 위 줄의 (가|나) 사무실 한 곳\((월 50,000원|1년 400,000원)\)이에요\. 다른 줄은 기간이나 종류가 달라 그대로 비교하기는 어려워요\./.test(tm), tm);
    assert.ok(!tools.priceCompareCard(other, "공유 사무실", "", mixed, "m")!.compare.items.some((item) => item.pick), "알약 없음");
    // 한 곳의 요금제 둘 — 찾은 수 문장이 '한 곳만'이라 했으니 가장 낮은 값만
    const plans: Row[] = [{ name: "상표맨 기본형", price: "합계 90,000원(관납료 포함)", url: "https://mark-up.kr/a", unit: "한 분류 출원 비용" }, { name: "상표맨 절약형", price: "합계 156,000원(관납료 포함)", url: "https://mark-up.kr/b", unit: "한 분류 출원 비용" }];
    const tp = tools.priceTail(trademark, plans, [], "", { label: "상표 출원 비용" });
    assert.ok(tp.includes("가격이 공개된 곳은 한 곳만 찾았어요(2가지).\n\n가장 낮은 값은 상표맨 기본형(합계 90,000원, 관납료 · 부가세 포함)이에요."), tp);
    assert.equal(guideCount(kinds(tp), 0), 1, tp);
    // 한 곳의 줄 둘 + 다른 곳의 다른 종류 줄 — 찾은 수가 두 곳이라 '모두 한 곳의 값' 문장까지
    const corp = PRICED_SERVICES.find((service) => service.id === "corp-registration")!;
    const two: Row[] = [{ name: "가 법무사 주식회사 설립", price: "건당 300,000원(부가세 포함)", url: "https://ga.example.kr/a", unit: "대행 수수료" }, { name: "가 법무사 주식회사 설립 빠른형", price: "건당 400,000원(부가세 포함)", url: "https://ga.example.kr/b", unit: "대행 수수료" }, { name: "나 법무사 유한회사 설립", price: "건당 350,000원(부가세 포함)", url: "https://na.example.kr/a", unit: "대행 수수료" }];
    const t2 = tools.priceTail(corp, two, [], "", { label: corp.label });
    assert.ok(t2.includes("주식회사 설립 값 두 가지 모두 ga.example.kr 한 곳의 값이에요. 가장 낮은 값은 가 법무사 주식회사 설립(건당 300,000원, 부가세 포함)이에요."), t2);
    assert.equal(guideCount(kinds(t2), 0), 1, t2);
  });

  /*
   * 10) 2026-12-10 점검 14차 14: '믿을 수 있는 픽 · 가장 저렴해요'가 '합계 90,000원(관납료 포함)'(상표맨 — 페이지는 부가세 포함이라 적음)에, 둘째 줄은 '총 94,400원(관납료 · 부가세 포함)' —
   *     손님 눈에는 기준이 다른 두 줄을 견준 픽이었다. 규칙: 픽 · '가장 저렴한' 문장은 손님이 보는 같은 기준끼리만 견준다 —
   *       (가) 출처 표(services.json sources[].vat)로 안 기준은 보이는 가격 글에 있다(숫자는 그대로)
   *       (나) 맨 위 두 줄의 보이는 기준이 한쪽만 모름이고 값 차이가 부가세로 뒤집힐 수 있으면(uncertainGap 안) 픽 없음 · 모름 문장(맨 위 두 곳에서 부가세를 확인하라는 말)
   *       (다) 픽 줄이 '부가세 별도'면 이유가 '부가세를 더해도 …'
   *     칸: 등록된 모든 출처(실제 읽는 법 × 실제 페이지 자료 — 안내 시세 출처는 이 규칙 밖) × 출처 표 기준(포함 · 별도 · 없음) × 견줄 줄의 기준(포함 · 별도 · 모름) × 값 차이(-5% · +5% · +20%)
   */
  await rule("10) 등록된 모든 출처 × 부가세 기준 — 출처 표로 안 기준은 보이는 글에 · 픽은 보이는 같은 기준끼리 · 한쪽만 모름 + 차이 안이면 모름 문장 (14차 14)", async () => {
    const seed = await import("../lib/providers/seed");
    const FIXTURES: Record<string, string> = { findsemusa: "findsemusa-hub-gangnam.html", "helpme-corp": "helpme-corp.html", "helpme-corp-llc": "helpme-corp-llc.html", "k-incorp": "k-incorp-price.html", neverdesigning: "neverdesigning-pricing.html", "flowworks-logo": "flowworks-logo-cost.html", "hwangadmin-mail-order": "hwangadmin-mail-order.html", markup: "markup-cost.html", "helpme-trademark": "helpme-trademark.html", markinfo: "markinfo-services.html", coworkcity: "coworkcity-offices.html", zaksimspace: "zaksimspace-locations.html", "posconnect-card": "posconnect-card.html", "posconnect-kiosk": "posconnect-kiosk.html", "posconnect-pos": "posconnect-pos.html", "kmong-logo": "kmong-logo-prices.html" };
    const REGION: Record<string, string> = { tax: "서울 강남구", office: "서울 강남구" };
    const plainUrl = (url: string) => new URL(url.replace(/\{[^}]*\}/g, "x"));
    const BASIS = { included: T.guide!.included, excluded: T.guide!.excluded } as const;
    let cells = 0, unsureCells = 0, pickCells = 0, sources = 0;
    // 14차 14 그대로 — 상표맨(출처 표: 포함) vs 마크인포
    const c14 = tools.priceCompareCard(trademark, "상표 출원 비용", "", [
      { name: "상표맨 기본형", price: "합계 90,000원(관납료 포함)", url: "https://mark-up.kr/apply.php?plan=basic", unit: "한 분류 출원 비용" },
      { name: "마크인포 간편출원", price: "문자상표 총 94,400원(관납료 · 부가세 포함)", url: "https://markinfo.kr/info/services", unit: "한 분류 출원 비용" },
    ], "c14r")!;
    assert.equal(c14.compare.items[0]!.sub, "합계 90,000원(관납료 · 부가세 포함)", "픽 줄이 보이는 글에 부가세 기준을 말한다");
    for (const service of PRICED_SERVICES.filter((item) => item.sources.length)) {
      const pages: Array<[string, string]> = service.sources.map((source) => {
        assert.ok(FIXTURES[source.id], `${service.id}/${source.id}: 실제 페이지 자료가 없다(scripts/fixtures/price-pages)`);
        const url = plainUrl(source.url);
        return [`${url.host}${url.pathname.replace(/\/x$/, "")}`, readFileSync(new URL(`./fixtures/price-pages/${FIXTURES[source.id]}`, import.meta.url), "utf8")];
      });
      const fetcher = async (address: string) => {
        const url = new URL(address);
        if (url.pathname === "/robots.txt") return new Response("User-agent: *\nAllow: /");
        const hit = pages.find(([key]) => `${url.host}${url.pathname}`.startsWith(key));
        return hit ? new Response(hit[1]) : new Response("", { status: 404 });
      };
      const region = REGION[service.id] ?? "";
      for (const source of service.sources.filter((item) => item.rows !== "guide")) {
        const host = plainUrl(source.url).host;
        // 출처 하나씩 실제 읽는 법으로(다른 출처 줄에 밀려 잘리지 않게)
        seed.clearSeedMemo();
        const read = await seed.seedRows({ ...service, sources: [source] }, region, [[region, service.names[0], "가격 비교해 주세요"].filter(Boolean).join(" ")], { fetch: fetcher as never, now: () => 1 });
        const own = read.rows.filter((row) => { try { return new URL(row.url).host === host; } catch { return false; } }).filter((row) => rank.parseWon(row.price) !== null);
        assert.ok(own.length, `${service.id}/${source.id}: 실제 읽는 법이 실제 자료에서 값 줄을 읽는다`);
        sources++;
        const real = own.sort((a, b) => rank.parseWon(a.price)! - rank.parseWon(b.price)!)[0]!;
        for (const vat of ["included", "excluded", undefined] as const) {
          const table = { ...service, sources: service.sources.map((item) => (plainUrl(item.url).host === host ? { ...item, vat } : item)) } as typeof service; // 같은 사이트의 출처는 함께(한 사이트 = 한 기준)
          for (const basis of ["included", "excluded", "unknown"] as const) {
            for (const ratio of [0.95, 1.05, 1.2]) {
              const head = rank.headPrice(real.price), won = rank.parseWon(head)!;
              const otherWon = Math.round((won * ratio) / 100) * 100;
              const otherPrice = `${head.replace(/\d[\d,]*(?=\s*원)/, otherWon.toLocaleString("en-US"))}${basis === "unknown" ? "" : `(${BASIS[basis]})`}`;
              const rows: Row[] = [{ ...real } as Row, { ...(real as Row), name: `견줌 ${real.name}`, price: otherPrice, url: "https://odd.example.kr/p", reviews: undefined }];
              const label = `${service.id}/${source.id} 출처 ${vat ?? "없음"} × 견줌 ${basis} × ${ratio}`;
              const card = tools.priceCompareCard(table, service.label, region, rows, "v10", undefined, undefined, region)!;
              const tail = tools.priceTail(table, rows, [], "", { label: service.label, region, area: region });
              cells++;
              const items = card.compare.items;
              // (가) 출처 표로 안 기준은 보이는 글에(숫자는 그대로)
              const realItem = items.find((item) => item.url === real.url && item.name === real.name)!;
              assert.ok(realItem, `${label}: 줄`);
              // 16차 13: 출처 기준이 '별도'이고 견줄 줄이 '포함'이면 한 카드 두 기준 — '별도' 줄은 부가세를 더한 값으로(페이지 값은 괄호에). 그 밖에는 예전 그대로
              const realBasis = rank.vatBasis(real.price) !== "unknown" ? rank.vatBasis(real.price) : vat ?? "unknown";
              const converted = realBasis === "excluded" && basis === "included";
              if (converted) {
                assert.equal(rank.vatBasis(realItem.sub), "included", `${label}: 한 기준(포함)으로 — '${realItem.sub}'`);
                assert.equal(rank.parseWon(realItem.sub), Math.round(rank.parseWon(real.price)! * T.vat.rate), `${label}: 부가세를 더한 값 — '${realItem.sub}'`);
                // 17차 19: 페이지가 올린 값은 더한 값과 같은 숫자 꼴로('올린 값 112,500원' — 페이지 글이 '11만 2,500원'이어도). 예전 기대는 페이지 글 그대로였다
                assert.ok(realItem.sub.includes(`부가세 전 ${rank.parseWon(real.price)!.toLocaleString("en-US")}원`), `${label}: 페이지가 적은 부가세 전 값이 같은 숫자 꼴로 보인다 — '${realItem.sub}'`); // 25차: '올린 값' → '부가세 전'
              } else {
                if (vat && rank.vatBasis(real.price) === "unknown") assert.equal(rank.vatBasis(realItem.sub), vat, `${label}: 보이는 글에 출처 기준 — '${realItem.sub}'`);
                assert.equal(rank.parseWon(realItem.sub), rank.parseWon(real.price), `${label}: 숫자는 그대로`);
              }
              oneBasis(items, label);
              // (나) 보이는 기준끼리 — 맨 위 두 줄
              const shown = items.map((item) => ({ item, basis: rank.vatBasis(item.sub), value: rank.comparedWon(item.sub)! })).sort((a, b) => a.value - b.value);
              const [a, b] = shown;
              const oneUnknown = (a!.basis === "unknown") !== (b!.basis === "unknown");
              const close = (b!.value - a!.value) / a!.value < T.vat.uncertainGap;
              const badge = items.filter((item) => item.pick);
              if (oneUnknown && close && a!.value !== b!.value) {
                unsureCells++;
                assert.equal(badge.length, 0, `${label}: 보이는 기준이 한쪽만 모름 · ${Math.round(((b!.value - a!.value) / a!.value) * 100)}% — 픽 없음 (${items.map((item) => item.sub).join(" | ")})`);
                assert.match(tail, /부가세가 들어간 값인지/, `${label}: 모름 문장\n${tail}`);
                assert.doesNotMatch(tail, /가장 저렴한 곳은/, `${label}: '가장 저렴한' 문장 없음`);
              }
              if (badge.length) {
                pickCells++;
                assert.ok(!(oneUnknown && close), `${label}: 기준이 다른 두 줄을 견준 픽 (${items.map((item) => item.sub).join(" | ")})`);
                assert.equal(badge[0], items[0], `${label}: 픽은 첫 줄`);
                if (rank.vatBasis(items[0]!.sub) === "excluded") assert.match(badge[0]!.pick!, /부가세를 더해도/, `${label}: 별도 줄 픽의 이유`);
                const sentence = tail.split("\n\n").find((part) => part.includes("가장 저렴한 곳은")) ?? "";
                if (sentence) assert.ok(sentence.includes(items[0]!.sub), `${label}: 문장의 가격은 보이는 글 그대로 — ${sentence}`);
              }
            }
          }
        }
      }
    }
    assert.ok(sources >= 9 && cells >= 200 && unsureCells >= 20 && pickCells >= 20, `출처 ${sources} · 칸 ${cells} · 모름 칸 ${unsureCells} · 픽 칸 ${pickCells}`);
  });

  /*
   * 11) 2026-12-10 점검 16차 13(법인 설립 · 인천 연수구): 한 목록에 '수수료 240,900원(부가세 포함, 공과금 …)' · '건당 300,000원(부가세 별도)' · '수수료 383,900원(부가세 포함, …)' · '600,000원(부가세 별도)'이
   *     날 숫자 순으로 섞여 보였다. 규칙: 한 카드의 모든 줄은 한 부가세 기준으로 보이고 그 기준의 값으로 선다 — '별도'는 코드가 ×rate(원 반올림)로 더해 보여 주고 페이지 값은 괄호에,
   *     기준을 모르는 줄은 아는 줄 뒤(모름 문장). 칸: 등록된 모든 출처(실제 읽는 법 × 실제 페이지 자료 — 시세 출처 빼고) × 견줄 줄 둘의 기준(포함 · 별도 · 모름)² × 값(-30% · -5% · +5% · +30%)
   */
  await rule("11) 등록된 모든 출처 × 견줄 줄 기준 둘 × 값 — 한 카드는 한 부가세 기준 · 그 기준의 값 낮은 순 · 모르는 줄은 뒤 · 길잡이 정확히 하나 (16차 13)", async () => {
    const seed = await import("../lib/providers/seed");
    const FIXTURES: Record<string, string> = { findsemusa: "findsemusa-hub-gangnam.html", "helpme-corp": "helpme-corp.html", "helpme-corp-llc": "helpme-corp-llc.html", "k-incorp": "k-incorp-price.html", neverdesigning: "neverdesigning-pricing.html", "flowworks-logo": "flowworks-logo-cost.html", "hwangadmin-mail-order": "hwangadmin-mail-order.html", markup: "markup-cost.html", "helpme-trademark": "helpme-trademark.html", markinfo: "markinfo-services.html", coworkcity: "coworkcity-offices.html", zaksimspace: "zaksimspace-locations.html" };
    const REGION: Record<string, string> = { tax: "서울 강남구", office: "서울 강남구" };
    const plainUrl = (url: string) => new URL(url.replace(/\{[^}]*\}/g, "x"));
    const BASIS = { included: T.guide!.included, excluded: T.guide!.excluded } as const;
    let cells = 0, converted = 0, behind = 0, sources = 0;
    for (const service of PRICED_SERVICES.filter((item) => item.sources.length)) {
      const region = REGION[service.id] ?? "";
      for (const source of service.sources.filter((item) => item.rows !== "guide")) {
        assert.ok(FIXTURES[source.id], `${service.id}/${source.id}: 실제 페이지 자료가 없다(scripts/fixtures/price-pages)`);
        const url = plainUrl(source.url), html = readFileSync(new URL(`./fixtures/price-pages/${FIXTURES[source.id]}`, import.meta.url), "utf8");
        const fetcher = async (address: string) => new URL(address).pathname === "/robots.txt" ? new Response("User-agent: *\nAllow: /") : `${new URL(address).host}${new URL(address).pathname}`.startsWith(`${url.host}${url.pathname.replace(/\/x$/, "")}`) ? new Response(html) : new Response("", { status: 404 });
        seed.clearSeedMemo();
        const read = await seed.seedRows({ ...service, sources: [source] }, region, [[region, service.names[0], "가격 비교해 주세요"].filter(Boolean).join(" ")], { fetch: fetcher as never, now: () => 1 });
        const real = read.rows.filter((row) => rank.parseWon(row.price) !== null).sort((a, b) => rank.parseWon(a.price)! - rank.parseWon(b.price)!)[0];
        assert.ok(real, `${service.id}/${source.id}: 실제 읽는 법이 실제 자료에서 값 줄을 읽는다`);
        sources++;
        const head = rank.headPrice(real!.price), won = rank.parseWon(head)!;
        for (const a of ["included", "excluded", "unknown"] as const) for (const b of ["included", "excluded", "unknown"] as const) for (const ratio of [0.7, 0.95, 1.05, 1.3]) {
          const other = (name: string, basis: typeof a, r: number, host: string): Row => ({ ...(real as Row), name, price: `${head.replace(/\d[\d,]*(?=\s*원)/, (Math.round((won * r) / 100) * 100).toLocaleString("en-US"))}${basis === "unknown" ? "" : `(${BASIS[basis]})`}`, url: `https://${host}/p`, reviews: undefined });
          const rows: Row[] = [{ ...(real as Row) }, other(`견줌 갑 ${real!.name}`, a, ratio, "odd-a.example.kr"), other(`견줌 을 ${real!.name}`, b, 2 - ratio, "odd-b.example.kr")];
          const label = `${service.id}/${source.id} × ${a}/${b} × ${ratio}`;
          const card = tools.priceCompareCard(service, service.label, region, rows, "v11", undefined, undefined, region)!;
          const tail = tools.priceTail(service, rows, [], "", { label: service.label, region, area: region });
          const items = card.compare.items;
          oneBasis(items, label);
          const bases = rows.map((row, index) => (index === 0 ? (rank.vatBasis(row.price) !== "unknown" ? rank.vatBasis(row.price) : source.vat ?? "unknown") : rank.vatBasis(row.price)));
          if (bases.includes("included") && bases.includes("excluded")) {
            converted++;
            for (const item of items) if (/부가세 전/.test(item.sub)) assert.equal(rank.vatBasis(item.sub), "included", `${label}: ${item.sub}`);
            assert.ok(items.some((item) => item.sub.includes(T.guide!.vatAdded.split(" · ")[0]!) && /부가세 전 [\d,만천 ]+원/.test(item.sub)), `${label}: 별도 줄에 부가세를 더한 값 · 부가세 전 값 — ${items.map((item) => item.sub).join(" | ")}`);
          }
          if (items.some((item) => rank.vatBasis(item.sub) === "unknown") && items.some((item) => rank.vatBasis(item.sub) !== "unknown")) behind++;
          const found = kinds(tail), badge = items.filter((item) => item.pick).length;
          assert.equal(guideCount(found, badge), 1, `${label}: 길잡이 ${JSON.stringify({ ...found, badge })}\n${tail}`);
          numbersFromRows(tail, items.map((item) => ({ name: item.name, price: item.sub, url: item.url })) as Row[]);
          assert.doesNotMatch(tail, BANNED, label);
          cells++;
        }
      }
    }
    assert.ok(sources >= 12 && cells >= 400 && converted >= 100 && behind >= 100, `출처 ${sources} · 칸 ${cells} · 더한 칸 ${converted} · 모름 뒤 칸 ${behind}`);
  });

  await rule("12) 16차 13 실제 줄 그대로 — 법인 설립 카드의 '별도' 줄은 부가세를 더한 값 · 맡긴 일의 비교 카드도 같은 문 (16차 13)", async () => {
    const corp = PRICED_SERVICES.find((service) => service.id === "corp-registration")!;
    const r16: Row[] = [
      { name: "헬프미 주식회사 법인설립 (일반 업종)", price: "수수료 240,900원(공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/a", unit: "대행 수수료" },
      { name: "코워크시티 법인설립지원센터 법인등기 단독", price: "건당 300,000원(부가세 별도)", url: "https://k-incorp.org/price", unit: "대행 수수료" },
      { name: "헬프미 유한회사 법인설립", price: "수수료 383,900원(공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/b", unit: "대행 수수료" },
      { name: "코워크시티 법인설립지원센터 설립 + 주소", price: "건당 600,000원(부가세 별도)", url: "https://k-incorp.org/price", unit: "대행 수수료" },
    ];
    const card = tools.priceCompareCard(corp, corp.label, "", r16, "c16")!;
    assert.deepEqual(card.compare.items.map((item) => item.sub), [
      "수수료 240,900원(부가세 포함, 공과금 155,000원 별도)",
      "건당 330,000원(부가세 포함 · 부가세 전 300,000원)",
      "수수료 383,900원(부가세 포함, 공과금 155,000원 별도)",
      "건당 660,000원(부가세 포함 · 부가세 전 600,000원)",
    ]);
    oneBasis(card.compare.items, "16차 13", (item) => item.name.includes("주식회사"));
    // 모두 '별도'면 이미 한 기준 — 그대로
    const allOut = tools.priceCompareCard(corp, corp.label, "", r16.filter((row) => row.url.includes("k-incorp")), "c16b")!;
    assert.deepEqual(allOut.compare.items.map((item) => item.sub), ["건당 300,000원(부가세 별도)", "건당 600,000원(부가세 별도)"]);
    // 맡긴 일(작업 서버)의 비교 카드도 같은 한 문
    const { rankedCompare } = await import("../lib/talk/compare");
    const job = rankedCompare({ title: "견적", line: "", columns: ["", ""], rows: [], items: [{ name: "가", sub: "월 50,000원(VAT 별도)", url: "https://a.example.kr/" }, { name: "나", sub: "월 53,000원(부가세 포함)", url: "https://b.example.kr/" }, { name: "다", sub: "월 40,000원", url: "https://c.example.kr/" }] });
    assert.deepEqual(job.items.map((item) => [item.name, item.sub]), [["나", "월 53,000원(부가세 포함)"], ["가", "월 55,000원(부가세 포함 · 부가세 전 50,000원)"], ["다", "월 40,000원"]]);
    oneBasis(job.items, "맡긴 일");
  });

  /*
   * 13) 2026-12-10 점검 17차 13 · 19 — 카드에 서로 다른 종류의 값 줄이 섞이면(주식회사 설립 · 등기만 · 유한회사 · 설립 + 주소 / 업체 값 줄 + 한 사이트의 시세 줄)
   *     (가) 길잡이 문장이 그 차이를 말한다 — 종류가 섞였으면 '그대로 비교하기는 어려워요'와 다른 종류의 '… 값'을 모두, 하나(single) 문장이면 견줄 줄이 '맨 위 줄'이라고
   *     (나) 시세 · 범위 줄(한 업체 값이 아님)이 업체 값 줄과 함께면 그 줄 이름과 '안내하는 시세'를 말하는 한 문장 — 정확히 한 번. 알약 '가장 저렴해요'가 시세 줄의 더 낮은 숫자 위에 서도 그 문장이 있다
   *     (다) 값 줄이 둘 이상인 카드에 알약도 길잡이 문장도 없는 일은 없다
   *     칸: 종류가 여럿인 모든 서비스 × 물은 종류 × (다른 종류 줄 있음 · 없음) × (시세 줄 있음 · 없음) + 17차 실제 줄(13 · 19)
   */
  await rule("13) 종류 · 시세가 섞인 카드 — 차이를 말하는 길잡이 한 문장 · 시세 줄 문장 정확히 한 번 · 알약도 문장도 없는 카드 없음 (17차 13 · 19)", () => {
    const G = T.guide as Record<string, string>;
    assert.ok(G.goingRate && G.goingRate.includes("{names}") && /시세/.test(G.goingRate), "표에 시세 줄 문장(goingRate)");
    // 시세 줄 문장의 뒷부분 전부(서비스 주의 줄의 '… 줄은 한 업체 값이 아니라 그곳이 안내하는 시세예요'와 헷갈리지 않게)
    const rateWords = G.goingRate.split("{names}")[1]!.trim();
    type Kind = { label: string; names: string[]; value?: string; default?: boolean };
    type Service = (typeof PRICED_SERVICES)[number] & { products?: Kind[] };
    const rateRow = (n: number): Row => ({ name: `가나 마켓 지난 거래 기준 시세${n ? ` ${n}` : ""}`, price: "최저 1만 원 수준 · 평균 5만 원 정도 · 최고 9만 원 이상", url: "https://market.example.kr/prices", count: "guide", unit: "값" });
    const check = (service: Service, rows: Row[], label: string) => {
      const card = tools.priceCompareCard(service, service.label, "", rows, "g13")!;
      const tail = tools.priceTail(service, rows, [], "", { label: service.label });
      const badge = card.compare.items.filter((item) => item.pick).length;
      const found = kinds(tail);
      const rates = rows.filter((row) => row.count === "guide");
      const valued = rows.filter((row) => row.count !== "guide");
      if (valued.length >= 2) assert.ok(badge === 1 || guideCount(found, badge) >= 1, `${label}: 알약도 길잡이도 없다\n${tail}`);
      const kindsShown = [...new Set(valued.map((row) => row.kind ?? ""))];
      if (kindsShown.length > 1) {
        // 26차 C: 다른 종류 줄 문장은 표의 짧은 문장(G.singleOthers — '… 값을 바로 비교하기는 어려워요.'), 기간 · 종류를 모르는 줄은 예전 문장(singleOthersBasis)
        assert.ok(tail.includes(G.singleOthers!) || tail.includes(G.singleOthersBasis!), `${label}: 종류가 섞였는데 차이를 말하지 않는다\n${tail}`);
        if (found.single) assert.ok(/맨 위 줄의 /.test(tail), `${label}: 하나 문장은 견줄 줄이 맨 위 줄이라고\n${tail}`);
      }
      const rateSaid = tail.split(rateWords).length - 1;
      if (rates.length && valued.length) {
        assert.equal(rateSaid, 1, `${label}: 시세 줄 문장 정확히 한 번\n${tail}`);
        for (const row of rates) assert.ok(tail.includes(row.name), `${label}: 시세 줄 이름(${row.name})\n${tail}`);
      } else assert.equal(rateSaid, 0, `${label}: 시세 줄이 없거나 모두 시세면 그 문장 없음\n${tail}`);
      assert.doesNotMatch(tail, BANNED, `${label}: ${tail}`);
      return { tail, card };
    };
    let cells = 0;
    for (const service of PRICED_SERVICES as readonly Service[]) {
      const all = [...((service.kinds ?? []) as Kind[]), ...(service.products ?? [])];
      const target = all.find((kind) => kind.default)?.label ?? all[0]?.label;
      for (const others of [false, true]) for (const rate of [0, 1, 2]) {
        if (others && all.length < 2) continue;
        const rows: Row[] = [];
        let host = 0;
        for (const base of [90_000, 120_000]) rows.push({ name: `업체${++host}${target ? ` ${target}` : ""}`, price: `${base.toLocaleString("en-US")}원`, url: `https://s${host}.example.kr/p`, unit: service.unit, ...(target ? { kind: target } : {}) });
        if (others) for (const kind of all.filter((item) => item.label !== target)) rows.push({ name: `업체${++host} ${kind.label}`, price: "50,000원", url: `https://s${host}.example.kr/p`, unit: service.unit, kind: kind.label });
        for (let n = 0; n < rate; n++) rows.push(rateRow(n));
        check(service, rows, `${service.id} · 다른 종류 ${others} · 시세 줄 ${rate}`);
        cells++;
      }
    }
    // 17차 13 실제 줄
    const corp = PRICED_SERVICES.find((service) => service.id === "corp-registration")! as Service;
    const r13: Row[] = [
      { name: "헬프미 주식회사 법인설립 (일반 업종)", price: "수수료 240,900원(공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/a", unit: "대행 수수료" },
      { name: "코워크시티 법인설립지원센터 법인등기 단독", price: "건당 300,000원(부가세 별도)", url: "https://k-incorp.org/price", unit: "대행 수수료" },
      { name: "헬프미 유한회사 법인설립", price: "수수료 383,900원(공과금 155,000원 별도)", url: "https://reg.help-me.kr/pricing/b", unit: "대행 수수료" },
      { name: "코워크시티 법인설립지원센터 설립 + 주소", price: "건당 600,000원(부가세 별도)", url: "https://k-incorp.org/price", unit: "대행 수수료" },
    ];
    const t13 = tools.priceTail(corp, r13, [], "", { label: corp.label });
    // 26차 C: 다른 종류를 늘어놓지 않는 짧은 문장(예전 기대 '등기만 맡기는 값, 유한회사 설립 값과 주소까지 묶은 값은 …'을 바꿈)
    assert.ok(/맨 위 줄의 헬프미/.test(t13) && t13.includes(G.singleOthers!), t13);
    // 17차 19 실제 줄 — 로고: 플로우웍스 · 네버디자이닝 + 크몽 시세
    const logo = PRICED_SERVICES.find((service) => service.id === "logo")! as Service;
    const kmong = logo.sources.find((source) => source.rows === "guide")!;
    const r19: Row[] = [
      { name: "플로우웍스 라이트(텍스트형)", price: "112,500원", url: "https://flowworks.io/logo-cost", unit: "디자인 값" },
      { name: "플로우웍스 스탠다드(심볼형)", price: "187,500원", url: "https://flowworks.io/logo-cost", unit: "디자인 값" },
      { name: "네버디자이닝 전문로고 30", price: "330,000원(부가세 포함, 시안 2종 · 수정 3회)", url: "https://neverdesigning.com/pricing", unit: "디자인 값" },
      { name: "네버디자이닝 전문로고 60", price: "660,000원(부가세 포함, 시안 4종 · 수정 5회)", url: "https://neverdesigning.com/pricing", unit: "디자인 값" },
      { name: kmong.name, price: "최저 3만 원 수준 · 평균 12만 원 정도 · 최고 24만 원 이상", url: kmong.url, count: "guide", unit: kmong.unit ?? "디자인 값" },
    ];
    const { tail: t19, card: c19 } = check(logo, r19, "17차 19");
    assert.equal(c19.compare.items.at(-1)!.name, kmong.name, "시세 줄은 견줄 줄 뒤");
    assert.ok(t19.includes(`${kmong.name} 줄은 한 업체 값이 아니라 그 사이트가 안내하는 시세라, 비교하지 않고 따로 보여 드려요.`), t19);
    // 범위 줄('5만~10만 원')도 한 업체 값이 아니다
    const range: Row[] = [...r19.slice(0, 2), { name: "다라 디자인 범위", price: "5만~10만 원", url: "https://dara.example.kr/p", unit: "디자인 값" }];
    assert.ok(tools.priceTail(logo, range, [], "", { label: logo.label }).includes("다라 디자인 범위 줄은 한 업체 값이 아니라"), "범위 줄");
    assert.ok(cells >= 20, `칸 ${cells}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-pick-always-guides: all rules passed");
}
void main();
