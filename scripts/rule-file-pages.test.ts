import assert from "node:assert/strict";
import JSZip from "jszip";
import { breakTableBefore, tableLead } from "../lib/delivery/lightweight-pdf";
import { renderDocx } from "../lib/delivery/document-renderer";

/*
 * 규칙 — 돈 내고 받는 파일의 쪽은 읽는 사람이 앞뒤로 넘기지 않게 나뉜다.
 * 왜(2026-12-26): 카페 계획서 PDF 에서 '숫자로 보면' 표의 마지막 한 줄만 다음 쪽에 머리줄과 함께 홀로 남았고,
 * 워드는 쪽 넘김 글자가 아이폰 · 맥 미리보기에서 빈 네모(□)로 보였다.
 */
/** 그리는 차례 그대로 — 쪽마다 그 표의 본문 줄이 몇 개인지 */
function pages(heights: number[], room: number, body: number): number[] {
  let left = tableLead(heights) > room ? body : room;
  const counts = [0];
  heights.forEach((height, at) => {
    if (breakTableBefore(heights, at, left)) { left = body - heights[0]; counts.push(0); }
    left -= height;
    assert.ok(left >= 0 || height > body - heights[0], `줄이 쪽 밖으로 나감: ${heights.join(",")} / ${room}`);
    if (at > 0) counts[counts.length - 1] += 1;
  });
  return counts;
}

async function main() {
  // 1) 본문이 두 줄 넘는 표는 어디서 시작해도 한 줄만 홀로 남는 마지막 쪽이 없다
  const BODY = 690;
  let split = 0;
  for (const count of [2, 3, 4, 5, 6, 9, 14, 30]) for (const tall of [28, 36, 48, 60]) for (let room = 0; room <= BODY; room += 7) {
    const heights = [28, ...Array.from({ length: count }, (_, at) => (at % 3 === 1 ? tall : 28))];
    const counts = pages(heights, room, BODY);
    assert.equal(counts.reduce((sum, value) => sum + value, 0), count);
    assert.ok(counts.every(value => value > 0), `머리줄만 남은 쪽: ${counts.join("+")} (${count}줄 · ${room})`);
    if (counts.length > 1) { split += 1; assert.ok(counts[counts.length - 1] >= 2, `마지막 쪽에 한 줄: ${counts.join("+")} (${count}줄 · ${room})`); }
  }
  assert.ok(split > 100, "넘어가는 표가 시험에 들어 있다");

  // 2) 워드는 쪽 넘김 글자를 쓰지 않고, 표지 뒤 본문은 새 쪽에서 시작한다
  const document = { id: "a", title: "동네 카페", type: "일반 사업계획서", versionLabel: "1", markdown: "# 동네 카페\n\n## 목차\n\n1. 사업 개요\n" };
  const bytes = await renderDocx([document, { ...document, id: "b" }] as never, { title: "동네 카페", generatedAt: "2026-12-26T00:00:00.000Z", coverFields: [{ label: "사업명", value: "동네 카페" }] } as never);
  const xml = await (await JSZip.loadAsync(bytes)).file("word/document.xml")!.async("string");
  assert.equal((xml.match(/<w:br w:type="page"\/>/g) ?? []).length, 0, "쪽 넘김 글자는 미리보기에서 빈 네모로 보인다");
  assert.equal((xml.match(/<w:pageBreakBefore\/>/g) ?? []).length, 3, "표지 뒤 둘 · 둘째 문서 앞 하나");
  console.log("ok rule-file-pages");
}
main().catch(error => { console.error(error); process.exit(1); });
