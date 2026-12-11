import assert from "node:assert/strict";

/*
 * 규칙: 못 찾은 가격 차례는 '못 찾았다'를 한 번만 말하고(첫 줄 — PRICE_SAY.noneIntro · none), 끝줄은 늘 이 앱이 이어서 해 줄 수 있는 일을 담는다.
 * 2026-12-10 손님 대화 점검 8차 11: 첫 말풍선 "…찾아봤지만, 가격을 올려 둔 곳은 없었어요." 뒤 셋째 말풍선이 또 "1인 소호 자리는 값을 올려 둔 곳이 없고 …"(종류 zero 줄).
 *   8차 18(통신판매업 신고 대행): 끝줄이 밖의 길(none — '정부24에서 직접 …')뿐이라 이 앱이 해 줄 일이 없었다 — 표에 zero 줄이 없었다.
 * 칸(실제 AI 0):
 *   1) 표의 모든 서비스 · 종류의 zero 줄(say · else)과 none 줄에 '못 찾았다' 말(PRICE_SAY.none · noneIntro 가 쓰는 말)이 없다
 *   2) 서비스 × 물은 종류(없음 · 종류마다) × 신청 카드 × 그림 도구 — 못 찾은 차례 글 전체에서 '못 찾았다' 말은 한 번
 *   3) 밖의 길(none)이 있는 서비스는 이 앱의 일(zero)도 있고, 끝줄에 둘 다 있다
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  // '못 찾았다' 말 — 코드가 쓰는 첫 줄에서 뽑는다(손으로 두 번 적지 않는다)
  const none = tools.PRICE_SAY.none("");
  const NOT_FOUND = [none.match(/(공개한 곳)/)![1]!, "올려 둔 곳", "올린 곳", "찾지 못", "없었어요"];
  const notFound = (text: string) => NOT_FOUND.filter((word) => text.includes(word));
  type Zero = { say: string; else?: string };
  type Row = (typeof PRICED_SERVICES)[number] & { zero?: Zero; none?: { say: string }; kinds?: Array<{ label: string; zero?: Zero }> };
  const rows = PRICED_SERVICES as readonly Row[];

  rule("1) 표의 다음 길 줄에 '못 찾았다' 말이 없다", () => {
    let lines = 0;
    for (const row of rows) {
      const all = [row.zero?.say, row.zero?.else, row.none?.say, ...(row.kinds ?? []).flatMap((kind) => [kind.zero?.say, kind.zero?.else])].filter((line): line is string => Boolean(line));
      for (const line of all) { lines++; assert.deepEqual(notFound(line), [], `${row.id}: ${line}`); }
    }
    assert.ok(lines >= rows.length, `줄 ${lines}`);
  });

  rule("2) 못 찾은 차례 글 전체 — '못 찾았다'는 한 번", () => {
    let cells = 0;
    for (const row of rows) for (const kind of [undefined, ...(row.kinds ?? []).map((item) => item.label)]) for (const apply of [true, false]) for (const image of [true, false]) {
      const text = tools.priceTail(row, [], [], "", { label: kind ?? row.label, region: row.regional ? "부산 서면" : "", have: { apply, image }, kinds: kind ? [kind] : [] });
      const count = text.split(/(?<=[.!?])\s+/).filter((sentence) => notFound(sentence).length > 0).length; // '못 찾았다' 말이 든 문장 수
      assert.equal(count, 1, `${row.id}/${kind ?? "-"}(신청 ${apply} · 그림 ${image}): ${text}`);
      cells++;
    }
    assert.ok(cells >= rows.length * 4, `칸 ${cells}`);
  });

  rule("3) 밖의 길이 있는 서비스는 이 앱의 일도 · 끝줄에 둘 다", () => {
    for (const row of rows.filter((item) => item.none)) {
      assert.ok(row.zero?.say, `${row.id}: 밖의 길(none)만 있고 이 앱의 일(zero)이 없다`);
      const last = tools.zeroNextLine(row, {}, []);
      assert.ok(last.includes(row.none!.say) && last.includes(row.zero!.say), `${row.id}: ${last}`);
    }
    const mail = rows.find((row) => row.id === "mail-order-report")!;
    assert.match(tools.zeroNextLine(mail, {}, []), /정부24[\s\S]*원하시면/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-zero-once: all rules passed");
}
void main();
