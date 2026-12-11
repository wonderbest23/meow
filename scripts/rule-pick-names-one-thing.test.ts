import assert from "node:assert/strict";

/*
 * 규칙 — 말풍선이 픽이라 말하는 것과 알약 줄이 말하는 것은 늘 같은 하나다(신청서 사무실 칸도 그것).
 *   사장님 2026-12-10: "믿을수있는픽 같은개념으로 어떤 항목이든 사용자가 헷갈리지않게".
 * 2026-12-11 손님 대화 점검 30차 10('서울 성수동 비상주 사무실' → 성수동에 공개된 값이 없어 서울 전체로 넓힘): 맨 위 같은 값 세 줄이 코워크시티 세 지점이었고,
 *   알약은 첫 지점(강남구청 — 성수동에서 먼 곳) 줄에 '가장 저렴해요 · 지점만 고르시면 돼요', 말풍선은 '가장 저렴한 곳은 1년 240,000원인 코워크시티예요. 세 지점이 같은 값이에요.',
 *   신청서는 '사무실: 코워크시티' — 블라인드 읽기에서 아무 지점 하나에 붙은 알약이 헷갈린다고 했다.
 *   구조: 픽이 업체(같은 값 지점들 · 물은 곳의 지점 없음)면 카드는 그 지점 줄들을 업체 한 줄로 합친다(lib/providers/rank.ts brandRows) —
 *   이름 '코워크시티 · 지점 3곳'(표 data/providers/trusted-pick.json branchRow), 지점마다 이름 · 출처 링크 줄(branches), 알약 · 이유는 그 줄에.
 *   물은 곳의 지점이 픽이면 지금처럼 그 지점 줄. 찾은 수는 합치기 전 줄(지점 하나가 한 곳)로 센다.
 * 칸(실제 AI · 네트워크 0) — 같은 값의 모양마다:
 *   (가) 다른 업체 · 후기로 갈림   (나) 한 업체의 지점 · 하나가 물은 곳   (다) 한 업체의 지점 · 물은 곳에 없음(30차 10 실제 줄)
 *   (라) 같은 값 없음(가장 낮은 줄 하나)   (마) 다른 업체 · 차이 없음(알약도 픽 문장도 없음)
 *   모두: 알약 하나 · 맨 위 줄 · 저렴한 순 · 줄 · 지점 주소는 받은 줄의 주소 · 찾은 수는 정직(설명 줄 '5곳' = 받은 줄 수 = 줄마다 지점 수의 합)
 */
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const { PICK_TEXT, parseWon } = await import("../lib/providers/rank");
  const { officeName, officeOfUrl } = await import("../lib/apply/fields");
  const { rankedCompare } = await import("../lib/talk/compare");
  type Row = import("../lib/providers/tools").PriceRow;
  const tax = PRICED_SERVICES.find((service) => service.id === "tax")!;
  const office = PRICED_SERVICES.find((service) => service.id === "office")!;
  type Service = typeof tax;

  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // 업체 한 줄의 이름 꼴(표 branchRow) — '{name} · 지점 {count}곳'
  const BRANCH_ROW = new RegExp(`^${escape(PICK_TEXT.branchRow).replace("\\{name\\}", "(.+)").replace("\\{count\\}", "(\\d+)")}$`);
  /** 알약 줄이 말하는 것 — 업체 한 줄이면 그 업체, 아니면 줄 이름 */
  const rowNames = (item: { name: string; branches?: unknown[] }) => {
    const hit = item.branches ? BRANCH_ROW.exec(item.name) : null;
    if (item.branches) assert.ok(hit, `지점 줄이 있는 줄의 이름이 표 꼴이 아니다: ${item.name}`);
    return hit ? hit[1]! : item.name;
  };
  /** 말풍선이 픽이라 말하는 것 — 첫 문장 '… 곳은 [값인 ]X예요.'의 X */
  const bubbleNames = (guide: string) => {
    const hit = /곳은 (.+?)(?:이에요|예요)\./.exec(guide);
    return hit ? hit[1]!.replace(/^.*\d원인 /, "") : "";
  };
  const look = (service: Service, rows: readonly Row[], label: string, area = "") => {
    const card = tools.priceCompareCard(service, label, "", rows, "c", undefined, undefined, area)!;
    const tail = tools.priceTail(service, rows, [], "", { label, area });
    const items = card.compare.items;
    const guide = tail.split("\n\n").find((part) => /가장 저렴한|가장 낮은 값/.test(part)) ?? "";
    return { card, items, guide, line: card.compare.line };
  };
  /** 모든 모양에 공통 — 알약 하나 · 맨 위 · 저렴한 순 · 주소는 받은 줄의 것 · 찾은 수 정직 */
  const common = (seen: ReturnType<typeof look>, rows: readonly Row[], label: string) => {
    const urls = new Set(rows.map((row) => new URL(row.url).href));
    const badges = seen.items.map((item, index) => (item.pick ? index : -1)).filter((index) => index >= 0);
    assert.ok(badges.length <= 1 && (badges.length === 0 || badges[0] === 0), `${label}: 알약은 맨 위 하나 — ${JSON.stringify(badges)}`);
    const values = seen.items.map((item) => parseWon(item.sub) ?? Infinity);
    for (let k = 1; k < values.length; k++) assert.ok(values[k - 1]! <= values[k]!, `${label}: 저렴한 순 — ${JSON.stringify(values)}`);
    for (const item of seen.items) {
      assert.ok(urls.has(item.url), `${label}: 줄 주소가 받은 줄의 것 — ${item.url}`);
      for (const branch of item.branches ?? []) assert.ok(urls.has(branch.url), `${label}: 지점 주소가 받은 줄의 것 — ${branch.url}`);
    }
    // 줄마다 지점 수의 합 = 받은 줄 수 = 설명 줄의 곳 수(지점 하나가 한 곳)
    const covered = seen.items.reduce((sum, item) => sum + (item.branches?.length ?? 1), 0);
    assert.equal(covered, rows.length, `${label}: 줄이 받은 줄을 모두 덮는다`);
    assert.ok(seen.line.includes(` · ${rows.length === 1 ? "한 곳" : `${rows.length}곳`} · `) || seen.line.includes(`${rows.length}가지`), `${label}: 설명 줄의 수 — ${seen.line}`);
  };
  /** 알약 줄 · 말풍선 · (사무실이면) 신청서가 같은 하나를 말한다 */
  const same = (seen: ReturnType<typeof look>, label: string, apply: "office" | null) => {
    const row = seen.items.find((item) => item.pick);
    assert.ok(row, `${label}: 알약 줄`);
    const named = bubbleNames(seen.guide);
    assert.equal(named, rowNames(row), `${label}: 말풍선 '${seen.guide}' ↔ 알약 줄 '${row.name}'`);
    if (apply) {
      const pick = officeName(officeOfUrl(row.url));
      assert.ok(pick, `${label}: 신청서 사무실 칸`);
      // 업체 줄이면 셋이 같은 이름, 지점 줄이면 그 지점이 속한 업체
      if (row.branches) assert.equal(pick, named, `${label}: 신청서 '${pick}' ↔ 말풍선 '${named}'`);
      else assert.ok(named.startsWith(pick), `${label}: 신청서 '${pick}' ↔ 말풍선 '${named}'`);
    }
    return row;
  };
  const t = (name: string, price: string, n: number | undefined, host: string): Row => ({ name, price, url: `https://${host}/${encodeURIComponent(name)}`, unit: "월 기장료", ...(n !== undefined ? { reviews: n } : {}) });
  const cw = (name: string, slug: string): Row => ({ name, price: "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원", url: `https://www.coworkcity.co.kr/offices/${slug}`, unit: "1년 이용료", count: "places" });
  const zs = (name: string, slug: string): Row => ({ name, price: "1년 250,000원(월 20,833원꼴)", url: `https://zaksimspace.co.kr/locations/${slug}`, unit: "1년 이용료", count: "places" });

  await rule("(가) 다른 업체 · 같은 값 · 후기로 갈림 — 알약 줄 = 말풍선이 고른 곳(그 줄 이름 그대로)", () => {
    const rows = [t("세무 가", "월 88,000원", 2, "a.example.kr"), t("세무 나", "월 88,000원", 9, "b.example.kr"), t("세무 다", "월 99,000원", 30, "c.example.kr")];
    const seen = look(tax, rows, "세무 기장료");
    common(seen, rows, "가");
    const row = same(seen, "가", null);
    assert.equal(row.name, "세무 나");
    assert.equal(row.branches, undefined);
  });

  await rule("(나) 한 업체의 지점 · 하나가 물은 곳 — 그 지점 줄이 알약(지금 그대로) · 말풍선 · 신청서도 그 지점(의 업체)", () => {
    const rows = [zs("작심스페이스 신설동 1호점", "d"), cw("코워크시티 서울 강남구청 직영점", "a"), cw("코워크시티 서울 성수 직영점", "s"), cw("코워크시티 서울 강서구 직영점", "c")];
    const seen = look(office, rows, "비상주 사무실", "서울 성수동");
    common(seen, rows, "나");
    const row = same(seen, "나", "office");
    assert.equal(row.name, "코워크시티 서울 성수 직영점");
    assert.equal(row.branches, undefined, "물은 곳의 지점이면 합치지 않는다");
    assert.equal(seen.items.length, rows.length);
  });

  await rule("(다) 30차 10 실제 줄 — 한 업체의 지점 셋 · 물은 곳에 없음: 업체 한 줄 '코워크시티 · 지점 3곳'(지점 링크 셋) · 알약 · 말풍선 · 신청서 모두 코워크시티", () => {
    const rows = [zs("작심스페이스 신설동 1호점", "d"), cw("코워크시티 서울 강남구청 직영점", "a"), cw("코워크시티 서울 신촌 직영점", "b"), cw("코워크시티 서울 강서구 직영점", "c"), zs("작심스페이스 교대역 1호점", "e")];
    const seen = look(office, rows, "비상주 사무실", "서울 성수동");
    common(seen, rows, "다");
    const row = same(seen, "다", "office");
    assert.equal(row.name, "코워크시티 · 지점 3곳");
    assert.equal(row.pick, "가장 저렴해요 · 지점만 고르시면 돼요");
    assert.equal(row.sub, "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원");
    assert.deepEqual(row.branches, [
      { name: "서울 강남구청 직영점", url: "https://www.coworkcity.co.kr/offices/a" },
      { name: "서울 신촌 직영점", url: "https://www.coworkcity.co.kr/offices/b" },
      { name: "서울 강서구 직영점", url: "https://www.coworkcity.co.kr/offices/c" },
    ]);
    assert.deepEqual(seen.items.map((item) => item.name), ["코워크시티 · 지점 3곳", "작심스페이스 신설동 1호점", "작심스페이스 교대역 1호점"]);
    assert.equal(seen.guide, "가장 저렴한 곳은 1년 240,000원인 코워크시티예요. 세 지점이 같은 값이에요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요.");
    assert.match(seen.line, / · 5곳 · /, "찾은 수는 지점 하나가 한 곳");
    // 작업 서버가 보낸 지점 묶음은 믿지 않는다(합치기는 이 한 문만)
    const relabeled = rankedCompare(seen.card.compare);
    assert.ok(relabeled.items.every((item) => item.branches === undefined), "맡긴 일 카드의 지점 묶음은 버린다");
  });

  await rule("(라) 같은 값 없음 — 가장 낮은 줄이 알약 · 말풍선도 그 줄", () => {
    const rows = [t("세무 가", "월 99,000원", undefined, "a.example.kr"), t("세무 나", "월 77,000원", undefined, "b.example.kr")];
    const seen = look(tax, rows, "세무 기장료");
    common(seen, rows, "라");
    assert.equal(same(seen, "라", null).name, "세무 나");
  });

  await rule("(마) 다른 업체 · 같은 값 · 차이 없음 — 알약도 픽 문장도 없음(말풍선이 무엇도 고르지 않는다)", () => {
    const rows = [t("세무 가", "월 88,000원", undefined, "a.example.kr"), t("세무 나", "월 88,000원", undefined, "b.example.kr"), t("세무 다", "월 99,000원", undefined, "c.example.kr")];
    const seen = look(tax, rows, "세무 기장료");
    common(seen, rows, "마");
    assert.ok(!seen.items.some((item) => item.pick), "알약 없음");
    assert.equal(bubbleNames(seen.guide), "", `말풍선이 고르지 않는다: ${seen.guide}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-pick-names-one-thing: all rules passed");
}
void main();
