import assert from "node:assert/strict";

/*
 * 규칙: 가격을 공개한 곳을 하나도 못 찾은 답은 막다른 곳으로 끝나지 않는다 — 서비스 표의 모든 줄에 다음 길이 있고, 못 찾은 답의 끝줄은 늘 그 다음 길이다.
 *   '찾아본 곳'에는 그 서비스 표에 등록된 가격 페이지만 오른다(웹 검색에 나온 아무 사이트는 올리지 않는다 — 막는 표 대신 허락 표).
 * 2026-12-09 손님 대화 점검 5차: 간판(15) · 로고(19)는 '찾지 못했어요' + 주의 줄로 끝났다. 통신판매업 신고(18)의 '찾아본 곳: ai.bznav.com, windly.cc, coworkcity.co.kr',
 *   로고(19)의 'soomgo.com, daangn.com, ulsan.picosoft.kr' — 막는 표(data/providers/not-price-sources.json)에 없는 곳이 계속 샜다.
 * 다음 길은 표 한 곳(data/providers/services.json: none = 사람이 공식 페이지에서 확인한 밖의 길 · zero = 이 앱이 이어서 해 줄 일). 칸(실제 AI · 네트워크 0):
 *   1) 표의 모든 줄에 none 또는 zero 가 있다 · zero 의 needs 는 apply · image 뿐이고 needs 가 있으면 else 줄도 있다
 *   2) 못 찾은 답의 끝줄 = 다음 길(줄마다) — 그 일이 이 차례에 없으면(신청 카드 꺼짐 · 그림 도구 없음) else 줄, 없는 기능을 말하지 않는다
 *   3) 로고 — 그림 도구가 있는 차례에만 '초안을 그려 드릴게요'(도구: make_image · lib/artifacts/talk.ts)
 *   4) '찾아본 곳' — 5차 점검의 실제 목록은 어느 것도 오르지 않고, 등록된 가격 페이지(찾아줘세무사 — 표의 이름)는 오른다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const tools = await import("../lib/providers/tools") as typeof import("../lib/providers/tools") & Record<string, unknown>;
  const { PRICED_SERVICES, matchService } = await import("../lib/providers/services");
  const { searchPool } = await import("../lib/providers/pool");
  type Row = (typeof PRICED_SERVICES)[number] & { zero?: { say: string; needs?: string; else?: string } };
  const zeroOf = (row: Row) => row.zero;

  /** 못 찾은 차례 하나 — 보여 주기 도구에 줄 0개. apply: 신청 도구가 켜졌나 · image: 그림 도구가 있나 */
  const zeroTurn = async (service: string, said: string, opts: { apply: boolean; image: boolean; searched?: string[] }) => {
    const tail: string[] = [];
    const pool = searchPool();
    for (const url of opts.searched ?? []) pool.add({ url, title: "t", snippet: "s" });
    const [, show] = tools.pricedProviderTools({ apply: opts.apply });
    const ctx = { ownerHash: "o", planId: null, said: [said], now: () => new Date("2026-12-09T08:00:00Z"), emit: () => undefined, searched: pool, turn: { say: [], tail, cards: 0, question: "" }, store: {}, ...(opts.image ? { artifacts: { image: { name: "fake" } } } : {}) } as never;
    await show.run!(ctx, { service, rows: [] }, "call-z");
    return tail.join("\n\n");
  };

  await rule("1) 표의 모든 줄에 다음 길(none 또는 zero) · needs 는 apply · image · needs 가 있으면 else 줄", () => {
    for (const row of PRICED_SERVICES as Row[]) {
      const zero = zeroOf(row);
      assert.ok(row.none || zero, `${row.id}: 못 찾았을 때의 다음 길이 없어요`);
      if (zero) {
        assert.ok(zero.say.trim().length > 10, `${row.id}: zero.say`);
        if (zero.needs) { assert.ok(["apply", "image"].includes(zero.needs), `${row.id}: needs ${zero.needs}`); assert.ok(zero.else?.trim(), `${row.id}: needs 가 있으면 else 줄`); }
        assert.doesNotMatch(`${zero.say} ${zero.else ?? ""}`, /\d[\d,]*\s*(?:만\s*)?원/, `${row.id}: 다음 길에 지어낸 값 없음`);
      }
    }
    assert.ok(PRICED_SERVICES.some((row) => row.id === "logo"), "로고 줄(표에 없어 'other' 의 약정 주의 줄을 받았다 — 5차 19)");
  });

  await rule("2) 못 찾은 답의 끝줄 = 다음 길(줄마다) · 그 일이 이 차례에 없으면 else 줄", async () => {
    for (const row of PRICED_SERVICES as Row[]) {
      const service = row.id === "other" ? "꽃 배달 대행" : row.names[0] ?? row.label;
      // 신청하겠다는 말(asks)도 칸 — 못 찾은 차례의 신청 카드는 그 말이 있을 때만(2026-12-10 점검 11차 11 · scripts/rule-apply-card-needs-rows.test.ts)
      // 2026-12-20 기대 바꿈: 지역이 있어야 읽는 서비스(세무 · 사무실 — tools.needsRegion)는 지역을 말한 차례로 이 규칙을 본다. 지역이 어디에도 없으면 끝줄 대신 지역 한 줄(scripts/rule-price-region-now.test.ts 6 — 읽지 않은 페이지에 '없었어요' 금지)
      const where = tools.needsRegion(row) ? "광주 서구에서 " : "";
      if (where) {
        const bare = await zeroTurn(service, `${service} 가격을 비교해 주세요`, { apply: true, image: true });
        assert.equal(bare, tools.PRICE_SAY.askRegion, `${row.id}: 지역이 없으면 지역 한 줄만 — ${bare}`);
      }
      for (const apply of [true, false]) for (const image of [true, false]) for (const asks of [true, false]) {
        const text = await zeroTurn(service, `${where}${service} 가격을 비교해 주세요${asks ? ". 계약 신청까지 하고 싶어요" : ""}`, { apply, image });
        const last = text.split("\n\n").at(-1) ?? "";
        const want = tools.zeroNextLine(row, { apply: apply && asks && (row.next === "tax" || row.next === "office"), image });
        assert.ok(want, `${row.id}: 다음 길 글`);
        assert.equal(last, want, `${row.id}(신청 ${apply} · 그림 ${image}) 끝줄: ${text}`);
        if (row.zero?.needs === "apply" && !(apply && asks && (row.next === "tax" || row.next === "office"))) assert.doesNotMatch(last, /신청서/, `${row.id}: 신청 카드 없는 차례에 신청서 말: ${last}`);
        if (row.zero?.needs === "image" && !image) assert.doesNotMatch(last, /그려/, `${row.id}: 그림 도구 없는 차례에 그려 준다는 말: ${last}`);
      }
    }
  });

  await rule("3) 로고 — 그림 도구가 있는 차례에만 초안을 그려 준다고 말한다 · 간판은 견적 문의 글(무엇을 넣을지)", async () => {
    const said = "가게 홍보용 로고를 만들어 주는 곳이 얼마인지 비교해 주세요";
    assert.match(await zeroTurn("로고 제작", said, { apply: false, image: true }), /로고 초안을 여기서 바로 그려 드릴게요/);
    assert.doesNotMatch(await zeroTurn("로고 제작", said, { apply: false, image: false }), /그려 드릴게요/);
    const sign = await zeroTurn("간판", "청주에 미용실 간판을 달려고 하는데 견적이 어느 정도인지 근처 업체로 알려 주세요", { apply: false, image: false });
    for (const word of ["견적 문의 글", "크기", "재질", "조명", "사진", "설치"]) assert.ok(sign.includes(word), `간판 다음 길에 '${word}': ${sign}`);
    assert.match(sign, /구청 신고나 허가/, "간판 주의 줄(구청 신고)은 그대로");
  });

  await rule("4) '찾아본 곳' — 5차 점검의 실제 목록은 오르지 않고, 등록된 가격 페이지는 오른다", async () => {
    for (const [service, said, searched] of [
      ["통신판매업 신고 대행", "통신판매업 신고를 대신 해 주는 곳과 비용을 알려 주세요", ["https://ai.bznav.com/a", "https://windly.cc/b", "https://www.coworkcity.co.kr/c"]],
      ["로고 제작", "가게 홍보용 로고를 만들어 주는 곳이 얼마인지 비교해 주세요", ["https://soomgo.com/a", "https://www.daangn.com/b", "https://ulsan.picosoft.kr/c"]],
      ["간판", "청주 간판 견적 알려 주세요", ["https://miso.kr/a", "https://soomgo.com/b", "https://signfactorys.co.kr/c"]],
    ] as const) {
      const text = await zeroTurn(service, said, { apply: false, image: false, searched: [...searched] });
      assert.doesNotMatch(text, /찾아본 곳/, `${service}: ${text}`);
      for (const url of searched) assert.ok(!text.includes(new URL(url).hostname.replace(/^www\./, "")), `${service}: ${url}`);
    }
    const tax = tools.priceTail(matchService("세무사 기장료"), [], ["https://www.findsemusa.com/hub/gwangju", "https://soomgo.com/x"], "", { label: "세무 기장료", region: "광주 서구" });
    // 2026-12-10 점검 7차 11: 주소 날것이 아니라 표의 이름으로 한 문장(lookedNames — scripts/rule-price-zero-clean.test.ts)
    assert.match(tax, /찾아본 곳은 찾아줘세무사예요\./, tax);
    assert.doesNotMatch(tax, /findsemusa\.com/, tax);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-zero-next: all rules passed");
}
void main();
