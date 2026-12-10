import assert from "node:assert/strict";

/*
 * 규칙: 한 비교 카드의 줄이 서로 다른 종류(서비스 표 data/providers/services.json 의 kinds · products)에 속하면
 *   (1) 순서는 종류가 먼저 — 견준 종류(물은 종류 · 표의 기본 종류 · 견줄 줄이 가장 많은 종류, 같으면 표 순서)가 맨 위, 나머지 종류는 그 종류의 가장 낮은 값 순서
 *       (종류마다 줄이 하나면 예전 값 순서 그대로 — scripts/rule-pick-always-guides.test.ts 7). 한 종류의 줄은 붙어 있고 그 안에서 저렴한 순.
 *       '저렴한 순 · 값이 같으면 후기 많은 순 · 믿을 수 있는 픽 하나'는 견준 줄 안에서 그대로(픽은 늘 첫 줄 · 그 종류에서 가장 저렴).
 *   (2) 찾은 수 문장은 종류를 이름으로도 센다('카드 단말기 둘, 키오스크 둘, 이렇게 4가지 모두' · '4가지(카드 단말기 둘, 키오스크 둘)') — 표의 종류 이름에서 코드가 만든다. 수 'N가지'는 그대로(scripts/rule-price-count-kind.test.ts C).
 *       종류마다 줄이 하나면 'N가지'만(뒤 문장이 종류를 하나씩 말한다).
 *   (3) 다음 길 문장(문의 글을 써 드릴게요)은 손님이 물은 종류를 모두 말한다 — 둘 이상 물었으면 그 이름들, 아니면 표의 낱말.
 * 2026-12-11 손님 대화 점검 20차 16(iOS 앱): "카드 단말기랑 키오스크를 놓으려는데 어디가 얼마인지 비교해 주세요" — 카드에 포스커넥트 안내 시세 넷이 값 순서로만 섰고,
 *   길잡이는 "4가지 모두 한 곳이 안내하는 시세라, 여러 곳 값을 비교하기는 어려워요.", 끝줄은 "원하시면 단말기 업체에 보낼 문의 글을 써 드릴게요."(키오스크 빠짐).
 *   까닭: lib/providers/rank.ts rankRows 가 견주지 않는 줄(tail)을 값으로만 세웠다 · lib/providers/tools.ts PRICE_SAY 의 찾은 수가 줄 수만 셌다 · 표의 zero 문장이 '단말기' 고정.
 * 칸(실제 AI · 네트워크 0): 종류가 둘 이상인 모든 서비스 × {물은 종류 없음 · 모두 물음} × {견줄 줄(업체 값) · 한 곳의 안내 시세(범위)} + 20차 16 줄 그대로
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const NATIVE = ["", "하나", "둘", "셋", "넷", "다섯"];

async function main() {
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES, rowKinds } = await import("../lib/providers/services");
  type Row = import("../lib/providers/tools").PriceRow;
  const multi = PRICED_SERVICES.filter((service) => rowKinds(service).length >= 2);
  const won = (n: number) => `${n.toLocaleString("en-US")}원`;

  /** 한 종류의 줄이 붙어 있고, 맨 위 무리 다음은 그 무리의 가장 낮은 값 순서, 무리 안은 저렴한 순 */
  const checkOrder = (service: (typeof multi)[number], rows: readonly Row[], label: string) => {
    const order = rowKinds(service).map((kind) => kind.label);
    const kinds = rows.map((row) => row.kind ?? "");
    const groups: string[] = [];
    for (const kind of kinds) if (groups.at(-1) !== kind) groups.push(kind);
    assert.equal(new Set(groups).size, groups.length, `${label}: 같은 종류 줄이 떨어져 있음 — ${kinds.join(" / ")}`);
    const valuesOf = (kind: string) => rows.filter((row) => row.kind === kind).map((row) => Number((row.price.match(/[\d,]+/)?.[0] ?? "0").replace(/,/g, "")));
    const rest = groups.slice(1).filter((kind) => order.includes(kind)).map((kind) => Math.min(...valuesOf(kind)));
    assert.deepEqual(rest, [...rest].sort((a, b) => a - b), `${label}: 맨 위 다음 무리는 가장 낮은 값 순서 — ${groups.join(" / ")}`);
    for (const kind of groups) {
      const values = valuesOf(kind);
      assert.deepEqual(values, [...values].sort((a, b) => a - b), `${label}: '${kind}' 안은 저렴한 순 — ${values.join(", ")}`);
    }
    return groups;
  };

  await rule("1) 종류가 섞인 카드는 종류가 먼저 — 모든 종류 서비스 × 물은 종류(없음 · 모두) · 견줄 줄", () => {
    let cells = 0;
    for (const service of multi) {
      const order = rowKinds(service).map((kind) => kind.label);
      // 뒤 종류일수록 싸게, 표 반대 순서로 넣는다 — 값으로만 세우면 종류가 섞이고, 받은 순으로 고르면 마지막 종류가 맨 위
      const rows: Row[] = [];
      [...order].reverse().forEach((kind) => {
        const at = order.indexOf(kind), base = (order.length - at) * 50_000;
        rows.push({ name: `${kind} 비싼 상품`, price: won(base + 30_000), url: `https://k${at}a.example.kr/p`, kind });
        rows.push({ name: `${kind} 싼 상품`, price: won(base), url: `https://k${at}b.example.kr/p`, kind });
      });
      for (const asked of [[], order]) {
        const ranked = tools.shownRanking(service, rows, "", asked);
        const label = `${service.id}(물은 종류 ${asked.length})`;
        const groups = checkOrder(service, ranked.rows, label);
        // 맨 위는 견준 종류 — 물은 종류 하나 · 표의 기본 종류, 없으면 줄 수가 같으니 표의 첫 종류(나머지는 값 순서 — 뒤 종류일수록 싸게 넣었다)
        const head = rowKinds(service).find((kind) => kind.default)?.label ?? order[0]!;
        assert.equal(groups[0], head, `${label}: 맨 위는 견준 종류 — ${groups.join(" / ")}`);
        assert.deepEqual(groups.slice(1), order.filter((kind) => kind !== head && groups.includes(kind)).reverse(), `${label}: 나머지는 값 순서 — ${groups.join(" / ")}`);
        if (ranked.pick) {
          const first = ranked.rows[0]!;
          assert.ok(ranked.comparable[0], `${label}: 픽은 견준 줄`);
          assert.ok(ranked.rows.filter((row) => row.kind === first.kind).every((row) => tools.parseWon(row.price)! >= tools.parseWon(first.price)!), `${label}: 픽은 그 종류에서 가장 저렴`);
        }
        // 카드 줄도 같은 순서
        const card = tools.priceCompareCard(service, service.label, "", rows, "cmp-1", service.unit, undefined, "", asked);
        assert.deepEqual(card?.compare.items.map((item) => item.name), ranked.rows.map((row) => row.name), `${label}: 카드 줄 순서`);
        cells++;
      }
    }
    assert.ok(cells >= 4, `칸 ${cells}`);
    // 견준 종류의 다른 기간 줄(견주지 않는 줄)도 맨 위 무리에 붙는다 — 다른 종류 무리 뒤로 떨어지지 않는다
    for (const service of multi) {
      const order = rowKinds(service).map((kind) => kind.label);
      // 카드 칸 수(5) 안 — 앞 종류 줄 하나 + 마지막 종류 줄 넷(견줄 줄 셋 · 다른 기간 줄 하나)
      const top = order[order.length - 1]!, other = order[0]!;
      const rows: Row[] = [
        { name: `${other} 가`, price: won(10_000), url: "https://m0.example.kr/p", kind: other },
        { name: `${top} 가`, price: won(20_000), url: "https://m1.example.kr/p", kind: top },
        { name: `${top} 나`, price: won(25_000), url: "https://m2.example.kr/p", kind: top },
        { name: `${top} 다`, price: won(70_000), url: "https://m3.example.kr/p", kind: top },
        { name: `${top} 라`, price: `월 ${won(900_000)}`, url: "https://m4.example.kr/p", kind: top },
      ];
      const ranked = tools.shownRanking(service, rows, "", []);
      checkOrder(service, ranked.rows, `${service.id}(견준 종류의 다른 기간 줄)`);
    }
  });

  await rule("2) 한 곳의 안내 시세(범위 · 견주지 않는 줄)도 종류가 먼저 · 무리는 가장 낮은 값 순서 · 종류 안은 낮은 값부터", () => {
    for (const service of multi) {
      const order = rowKinds(service).map((kind) => kind.label);
      const rows: Row[] = [];
      [...order].reverse().forEach((kind, i) => {
        const base = (i + 1) * 2;
        rows.push({ name: `안내 시세 · ${kind} 큰 것`, price: `${base * 10}만~${base * 10 + 5}만 원`, url: "https://guide.example.kr/p", kind, count: "guide" });
        rows.push({ name: `안내 시세 · ${kind} 작은 것`, price: `${base}만~${base + 3}만 원`, url: "https://guide.example.kr/p", kind, count: "guide" });
      });
      const ranked = tools.shownRanking(service, rows, "", order);
      const groups = checkOrder(service, ranked.rows, `${service.id}(안내 시세)`);
      // 견준 줄이 없으면 모든 무리가 가장 낮은 값 순서(checkOrder) — 맨 위도 가장 싼 종류
      const cheapest = order[order.length - 1]!;
      assert.equal(groups[0], cheapest, `${service.id}(안내 시세): 맨 위는 가장 낮은 값의 종류 — ${groups.join(" / ")}`);
      assert.equal(ranked.pick, null, "한 곳의 시세에는 픽이 없다");
    }
  });

  await rule("3) 찾은 수 문장은 종류를 이름으로도 센다 — 'N가지(표의 종류 이름 + 셈 말)', '모두 한 곳이 안내하는 시세' · 견줄 줄 모두 · 종류마다 하나면 'N가지'만", () => {
    for (const service of multi) {
      const order = rowKinds(service).map((kind) => kind.label);
      const counts = order.map((_, i) => (i % 2 ? 1 : 2));
      const guide: Row[] = [], priced: Row[] = [];
      order.forEach((kind, i) => {
        for (let j = 0; j < counts[i]!; j++) {
          guide.push({ name: `안내 시세 · ${kind} ${j}`, price: `${(i + 1) * 10 + j}만~${(i + 1) * 10 + j + 5}만 원`, url: "https://guide.example.kr/p", kind, count: "guide" });
          priced.push({ name: `${kind} ${j}`, price: won((i + 1) * 10_000 + j * 1_000), url: `https://p${i}${j}.example.kr/p`, kind });
        }
      });
      for (const [name, rows] of [["안내 시세", guide], ["업체 값", priced]] as const) {
        const said = `${order.join("랑 ")} 가격을 비교해 주세요`;
        // 카드에 보이는 줄(칸 수 상한 안)의 종류를 표 순서로 센다
        const shown = tools.shownRanking(service, rows, "", order).rows;
        const phrase = order.filter((kind) => shown.some((row) => row.kind === kind)).map((kind) => `${kind} ${NATIVE[shown.filter((row) => row.kind === kind).length]}`).join(", ");
        assert.ok(phrase.includes(", "), `${service.id}(${name}): 종류 둘 이상이 보인다`);
        const tail = tools.priceTail(service, rows, rows.map((row) => row.url), "", { kinds: order, said, label: order.join(" · "), region: "" });
        // 수는 그대로 · 종류 셈은 그 수와 붙여서('N가지(…)' · 괄호 안 문장이면 'N가지: …' · 한 곳의 시세뿐이면 '…, 이렇게 N가지 모두')
        assert.ok(tail.includes(`${shown.length}가지(${phrase})`) || tail.includes(`${shown.length}가지: ${phrase}`) || tail.includes(`${phrase}, 이렇게 ${shown.length}가지 모두`), `${service.id}(${name}): '${shown.length}가지(${phrase})' — ${tail.split("\n\n").slice(0, 3).join(" | ")}`);
        // 종류마다 줄이 하나면 셈 말 없이 'N가지'만
        const single = order.map((kind, i) => ({ ...priced[0]!, name: `${kind} 하나`, price: won((i + 1) * 10_000), url: `https://s${i}.example.kr/p`, kind }));
        const one = tools.priceTail(service, single, single.map((row) => row.url), "", { kinds: order, said, label: order.join(" · "), region: "" });
        assert.doesNotMatch(one, /하나, /, `${service.id}: 종류마다 하나인데 셈 말 — ${one.split("\n\n").slice(0, 3).join(" | ")}`);
      }
    }
  });

  await rule("4) 20차 16 그대로 — 카드 단말기 둘, 키오스크 둘, 이렇게 4가지 · 문의 글은 물은 두 종류 모두", () => {
    const service = PRICED_SERVICES.find((item) => item.id === "card-terminal")!;
    const said = "카드 단말기랑 키오스크를 놓으려는데 어디가 얼마인지 비교해 주세요";
    const rows: Row[] = [
      { name: "포스커넥트 안내 시세 · 키오스크 스탠드형", price: "구매가 250만~350만 원", url: "https://posconnect.co.kr/device/kiosk/", kind: "키오스크", count: "guide", unit: "기기 값" },
      { name: "포스커넥트 안내 시세 · 카드 단말기 무선", price: "기기값 4.3만~16.5만 원", url: "https://posconnect.co.kr/device/card-terminal/", kind: "카드 단말기", count: "guide", unit: "기기 값" },
      { name: "포스커넥트 안내 시세 · 키오스크 탁상형", price: "구매가 100만~150만 원", url: "https://posconnect.co.kr/device/kiosk/", kind: "키오스크", count: "guide", unit: "기기 값" },
      { name: "포스커넥트 안내 시세 · 카드 단말기 유선", price: "기기값 3만~10만 원", url: "https://posconnect.co.kr/device/card-terminal/", kind: "카드 단말기", count: "guide", unit: "기기 값" },
    ];
    const kinds = ["카드 단말기", "키오스크"];
    const ranked = tools.shownRanking(service, rows, "", kinds);
    assert.deepEqual(ranked.rows.map((row) => row.name.split(" · ")[1]), ["카드 단말기 유선", "카드 단말기 무선", "키오스크 탁상형", "키오스크 스탠드형"]);
    const tail = tools.priceTail(service, rows, rows.map((row) => row.url), tools.PRICE_SAY.page, { kinds, said, label: "카드 단말기 · 키오스크", region: "", unit: "기기 값", have: {} });
    assert.ok(tail.includes("카드 단말기 둘, 키오스크 둘, 이렇게 4가지 모두 한 곳이 안내하는 시세라, 여러 곳 값을 비교하기는 어려워요."), tail);
    assert.ok(tail.includes("원하시면 카드 단말기와 키오스크 업체에 보낼 문의 글을 써 드릴게요."), tail);
    // 한 종류만 물었으면 표의 낱말 그대로(예전 문장)
    const one = tools.zeroNextLine(service, {}, ["카드 단말기"]);
    assert.ok(one.startsWith("원하시면 단말기 업체에 보낼 문의 글을 써 드릴게요."), one);
    // 셋 모두 물었으면 셋 다
    assert.ok(tools.zeroNextLine(service, {}, ["카드 단말기", "키오스크", "포스"]).startsWith("원하시면 카드 단말기, 키오스크와 포스 업체에"), tools.zeroNextLine(service, {}, ["카드 단말기", "키오스크", "포스"]));
    // 표의 문장 틀에 빈 자리가 남지 않는다
    for (const row of PRICED_SERVICES) for (const asked of [[], rowKinds(row).map((kind) => kind.label)]) assert.doesNotMatch(tools.zeroNextLine(row, { apply: true, image: true }, asked), /[{}]/, `${row.id}: 빈 자리`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-kind-order: all rules passed");
}
void main();
