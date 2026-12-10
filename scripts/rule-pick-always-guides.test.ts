import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 견줄 수 있는 줄이 둘 이상인 비교 카드(서로 다른 곳 둘 이상 · 또는 후기 수가 있는 줄 둘 이상)는 늘 길잡이 하나를 갖는다 — 셋 가운데 정확히 하나:
 *   (픽)  첫 줄의 '믿을 수 있는 픽' 알약 + 이유, 카드 뒤 픽 문장
 *   (같음) 알약 없음 · 가장 낮은 값을 여러 곳이 같이 가졌다는 한 문장(값 · 곳 수는 줄에서, 세는 말은 한국어로) + 고르는 법
 *   (모름) 알약 없음 · 맨 위 두 줄 가운데 한쪽 부가세 기준을 몰라 정할 수 없다는 한 문장(두 줄의 이름 · 가격 · 아는 기준)
 *   없음 · 둘 다는 안 된다. 문장의 숫자는 모두 줄의 글에 있다. 과장 말 없음. 한 사이트 안내 시세(카드 단말기 · 로고)는 제 문장('비교하기는 어려워요') 그대로 — 이 규칙 밖.
 * 값이 같을 때 고르는 차례: 물은 곳(줄 이름에 손님이 말한 동네 — nearLine 과 같은 신호) → 후기 많은 순(이긴 줄의 후기가 minReviews 이상일 때만) → 같음 문장.
 * 부가세: 줄 글에 표시가 없으면 출처 표(data/providers/services.json sources[].vat)를 쓴다 — 그 페이지가 스스로 적은 것만(vatSaid 에 그 말).
 * 2026-12-10 사장님: "어떤 항목이든 사용자가 헷갈리지않게". 점검 11차 10 · 12(코워크시티 여러 지점 1년 240,000원 같은 값 · 후기 없음 → 알약도 문장도 없음),
 *   14(상표맨 합계 90,000원 vs 마크인포 총 94,400원 부가세 포함 — 10% 안 · 한쪽 기준 모름 → 아무것도 없음), 8(후기 1개 대 0개로 알약 — 너무 약함).
 * 칸(실제 AI 0): 모든 서비스 × 종류 × 줄 묶음 여섯 · 11차 실제 줄 · minReviews 문턱 양쪽 · 출처 부가세 표
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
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
  });
  /** 길잡이 문장 속 숫자는 모두 줄 글(가격 · 후기 수)에 있다 */
  const numbersFromRows = (tail: string, rows: readonly Row[]) => {
    const pool = rows.map((row) => `${row.price} ${row.reviews ?? ""}`).join(" ");
    const sentence = tail.split("\n\n").filter((part) => /가장 저렴한|가장 낮은 값/.test(part)).join(" ");
    for (const number of sentence.match(/\d[\d,]*/g) ?? []) assert.ok(pool.includes(number), `줄에 없는 숫자 ${number}: ${sentence}`);
  };

  rule("0) 표 — minReviews 3 · 길잡이 문장 글은 한 곳(data/providers/trusted-pick.json)", () => {
    assert.equal(T.minReviews, 3);
    assert.ok(T.guide && T.guide.tie && T.guide.unsureFirst && T.guide.unsureSecond && T.guide.national && T.guide.fewReviews, "guide 글");
    // 같음 문장의 고르는 법은 서비스 · 종류 표(data/providers/services.json tieClose)에 — 12차 B. 픽 표에는 기본(전국) 한 줄만
    assert.equal(T.guide!.regional, undefined, "'다니기 편한 곳' 한 줄을 모든 동네 서비스에 쓰지 않는다");
    for (const text of Object.values(T.guide!)) assert.doesNotMatch(text, BANNED, text);
  });

  rule("1) 모든 서비스 × 종류 × 줄 묶음 — 견줄 줄 둘 이상이면 길잡이는 정확히 하나 · 숫자는 줄에서 · 과장 말 없음", () => {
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
          const count = [found.pick && badge === 1, found.tie, found.unsure].filter(Boolean).length;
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

  rule("2) 값이 같을 때 — 물은 곳(줄 이름) → 후기(minReviews 이상) → 같음 문장, 세는 말은 한국어", () => {
    const r = (name: string, price: string, extra: Partial<Row> = {}): Row => ({ name, price, url: `https://www.coworkcity.co.kr/offices/${encodeURIComponent(name)}`, unit: "1년 이용료", count: "places", ...extra });
    // 문턱 아래(2개) — 같음 문장 + 후기는 아직 거의 없어요(모든 같은 값 줄이 3개 미만)
    const few = rank.rankRows([r("가", "1년 240,000원", { reviews: 2 }), r("나", "1년 240,000원", { reviews: 0 })], office.unit);
    assert.equal(few.pick, null, "후기 2개는 문턱(3) 아래 — 알약 없음");
    const close = tools.tieClose(office, "비상주 사무실");
    assert.equal(rank.pickSentence(few, { close }), "가장 저렴한 값은 1년 240,000원이고, 두 곳이 같아요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요. 후기는 아직 거의 없어요.");
    // 문턱(3) — 픽
    const enough = rank.rankRows([r("가", "1년 240,000원", { reviews: 3 }), r("나", "1년 240,000원", { reviews: 0 })], office.unit);
    assert.equal(enough.pick?.text, "값이 같은 곳 중 후기가 가장 많아요(3개)");
    // 문턱 아래인데 한 줄은 후기 수를 모름 — '거의 없어요'는 말하지 않는다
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

  rule("3) 11차 실제 줄 — 10(서울 전체 같은 값) · 12(판교) · 14(상표 — 출처 부가세 표로 정해짐) · 모름 문장", () => {
    const cw = (name: string, slug: string): Row => ({ name, price: "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원", url: `https://www.coworkcity.co.kr/offices/${slug}`, unit: "1년 이용료", count: "places" });
    const zs = (name: string, slug: string): Row => ({ name, price: "1년 250,000원(월 20,833원꼴)", url: `https://zaksimspace.co.kr/locations/${slug}`, unit: "1년 이용료", count: "places" });
    const seoul = [cw("코워크시티 서울 강남구청 직영점", "a"), cw("코워크시티 서울 신촌 직영점", "b"), cw("코워크시티 서울 강서구 직영점", "c"), zs("작심스페이스 신설동 1호점", "d"), zs("작심스페이스 교대역 1호점", "e")];
    const t10 = tools.priceTail(office, seoul, [], "", { label: "비상주 사무실", region: "서울 성수동", area: "서울 성수동" });
    assert.ok(t10.includes("가장 저렴한 값은 1년 240,000원이고, 세 곳이 같아요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요."), t10);
    assert.ok(!tools.priceCompareCard(office, "비상주 사무실", "서울 전체", seoul, "c10", undefined, undefined, "서울 성수동")!.compare.items.some((item) => item.pick), "같은 값 · 알약 없음");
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
    assert.equal(c14.compare.items[0]!.sub, "합계 90,000원(관납료 포함)", "보이는 가격 글은 그대로");
    // 모름 — 출처 표에 없는 사이트의 줄(기준을 모름) vs 마크인포(포함)
    const odd: Row[] = [{ name: "상표 갑 기본형", price: "합계 90,000원", url: "https://odd.example.kr/p", unit: "한 분류 출원 비용" }, marks[1]!];
    const t14 = tools.priceTail(trademark, odd, [], "", { label: "상표 출원 비용" });
    assert.ok(t14.includes("가장 낮은 값은 상표 갑 기본형(합계 90,000원)이에요. 부가세가 들어간 값인지는 적혀 있지 않아, 마크인포 간편출원(문자상표 총 94,400원, 부가세 포함)과 견줘 보세요."), t14);
    assert.ok(!tools.priceCompareCard(trademark, "상표 출원 비용", "", odd, "c14b")!.compare.items.some((item) => item.pick), "모름 · 알약 없음");
    const odd2: Row[] = [{ name: "포함 업체", price: "합계 90,000원(부가세 포함)", url: "https://in.example.kr/p", unit: "한 분류 출원 비용" }, { name: "모름 업체", price: "합계 95,000원", url: "https://odd.example.kr/q", unit: "한 분류 출원 비용" }];
    const t14b = tools.priceTail(trademark, odd2, [], "", { label: "상표 출원 비용" });
    assert.ok(t14b.includes("가장 낮은 값은 포함 업체(합계 90,000원, 부가세 포함)예요. 모름 업체(합계 95,000원)는 부가세가 들어간 값인지 적혀 있지 않아, 함께 견줘 보세요."), t14b);
    // 8 — 후기 1개 대 0개는 알약이 아니다
    const t8rows: Row[] = [
      { name: "김시현세무회계(김시현 세무사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/1", unit: "월 기장료", count: "places", reviews: 1 },
      { name: "회계법인아성(김시영 회계사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/2", unit: "월 기장료", count: "places", reviews: 0 },
      { name: "일우회계법인(노우준 회계사)", price: "월 88,000원", url: "https://www.findsemusa.com/user/3", unit: "월 기장료", count: "places", reviews: 0 },
      { name: "세무법인 청명(김상인 세무사)", price: "월 110,000원", url: "https://www.findsemusa.com/user/4", unit: "월 기장료", count: "places", reviews: 0 },
    ];
    assert.ok(!tools.priceCompareCard(tax, "세무 기장료", "광주 서구", t8rows, "c8", undefined, undefined, "광주 서구")!.compare.items.some((item) => item.pick), "후기 1개는 알약 아님");
    const t8 = tools.priceTail(tax, t8rows, [], "", { label: "세무 기장료", region: "광주 서구", area: "광주 서구" });
    assert.ok(t8.includes("가장 저렴한 값은 월 88,000원이고, 세 곳이 같아요. 상담해 보고 맞는 곳으로 고르시면 돼요. 후기는 아직 거의 없어요."), t8);
  });

  rule("4) 출처 부가세 표 — 값은 included · excluded 만, 그 페이지가 적은 말(vatSaid)과 함께 · 쓰는 곳은 줄 글에 표시가 없을 때만", () => {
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

  rule("5) 한 사이트 안내 시세(카드 단말기 · 로고)는 이 규칙 밖 — 제 문장 그대로 · 길잡이 문장 없음", () => {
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


  rule("6) 같음 문장의 고르는 법은 서비스 · 종류 표 한 곳 — 모든 서비스 × 종류에 한 줄 · '다니기'는 직접 다니는 종류에만 (12차 B · 8 · 10)", () => {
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

  rule("7) 종류가 여럿인 서비스 — 픽 · 가장 저렴한 문장은 물은 종류(안 물었으면 표의 기본 종류) 줄끼리만 · 문장이 그 종류를 말한다 (12차 D · 13)", () => {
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
    // 13 — 실제 줄(헬프미 주식회사 · 코워크시티 등기 단독 · 헬프미 유한회사 · 설립 + 주소): 주식회사 줄이 하나뿐이라 견줄 수 없다 — 알약도 '가장 저렴한' 문장도 없다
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
    assert.ok(!/가장 저렴한/.test(tools.priceTail(corp, r13, [], "", { label: corp.label })), "가장 저렴한 문장 없음");
    // 주식회사 줄이 둘이면(웹 검색 줄 — 종류 표시가 없는 '법인설립' 줄은 기본 종류로 본다) 그 둘 사이에서만 고르고 종류를 말한다
    const r13b: Row[] = [...r13, { name: "가나 법무사 법인설립", price: "건당 280,000원(부가세 포함)", url: "https://gana.example.kr/p", unit: "대행 수수료" }];
    const c13b = tools.priceCompareCard(corp, corp.label, "", r13b, "c13b")!;
    const t13b = tools.priceTail(corp, r13b, [], "", { label: corp.label });
    assert.equal(c13b.compare.items[0]!.name, "헬프미 주식회사 법인설립 (일반 업종)");
    assert.equal(c13b.compare.items[0]!.pick, "주식회사 설립 중 가장 저렴해요");
    assert.ok(t13b.includes("주식회사 설립 중 가장 저렴한 곳은 수수료 240,900원(공과금 155,000원 별도)인 헬프미 주식회사 법인설립 (일반 업종)이에요."), t13b);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-pick-always-guides: all rules passed");
}
void main();
