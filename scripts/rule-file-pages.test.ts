import assert from "node:assert/strict";
import JSZip from "jszip";
import { breakTableBefore, tableLead } from "../lib/delivery/lightweight-pdf";
import { readFileSync } from "node:fs";
import { FORM } from "../lib/delivery/form-style";
import { renderDocx, renderPdf } from "../lib/delivery/document-renderer";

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

  // 3) 쪽 맨 아래에 제목만 홀로 남지 않는다 — 장 → 절 → 소제목 → 짧은 문장 → 표로 시작하는 장(2026-12-26 반찬 계획서 PDF 4쪽 · 8쪽 아래에 장 제목만 있었다)
  const font = new Uint8Array(readFileSync(new URL("../public/fonts/NanumGothic-Regular.ttf", import.meta.url)));
  const HEADINGS: number[] = [FORM.chapter, FORM.chapterSub, FORM.section, FORM.point, FORM.caption, FORM.box], table = ["| 상품 | 왜 | 시간 |", "| --- | --- | --- |", ...["가", "나", "다", "라"].map(name => `| ${name} | 저녁 한 끼 | 45분 |`)].join("\n");
  let turned = 0;
  // 정부 양식 모양(form)과 표지로 여는 모양 둘 다 같은 규칙을 지킨다
  const form = { heading: "반찬 사업계획서", notice: "확인해야 합니다.", status: [{ label: "사업명", value: "반찬" }], overview: [] };
  for (const shape of [{}, { form }]) for (const opening of ["## 2. 고객과 시장\n\n### 2.1 상품\n\n#### 네 가지를 같은 틀로 짭니다\n\n메뉴는 매주 바꿉니다.", "#### 묶음 하나만 팝니다\n\n메뉴는 매주 바꿉니다.", "#### 사업추진 일정\n\n12주입니다.", "월 고정비 140만 원일 때입니다."]) for (let lines = 14; lines <= 40; lines += 1) {
    const markdown = `# 반찬\n\n## 1. 개요\n\n${Array.from({ length: lines }, (_, at) => `${at + 1}번째 줄입니다.`).join("\n\n")}\n\n${opening}\n\n${table}\n\n끝입니다.`;
    const pdf = (await renderPdf([{ ...document, markdown }] as never, { title: "반찬", sector: "음식", model: "계획서", customer: "-", generatedAt: "2026-12-26T00:00:00.000Z", sample: false, coverFields: [{ label: "사업명", value: "반찬" }], ...shape } as never, font)).toString("latin1");
    // 쪽마다 글자를 그린 차례대로 크기만 — 쪽 번호는 뺀다
    const sizes = [...pdf.matchAll(/stream\r?\n([\s\S]*?)endstream/g)].map(([, body]) => [...body.matchAll(/\/F1 ([\d.]+) Tf/g)].map(match => Number(match[1])).filter(size => size !== FORM.page)).filter(list => list.length);
    assert.ok(sizes.length >= 2 && sizes.flat().includes(FORM.table) && (!opening.startsWith("#") || sizes.flat().some(size => HEADINGS.includes(size))), "쪽과 장 제목을 읽는다");
    if (sizes.length > 2) turned += 1;
    for (const page of sizes.slice(0, -1)) assert.ok(!HEADINGS.includes(page.at(-1)!), `쪽 맨 아래에 제목만: ${lines}줄`);
    // 표를 여는 한 줄도 표와 같은 쪽에 둔다 — 앞 쪽이 문단으로 끝나고 다음 쪽이 표 머리로 시작하면 갈라진 것이다
    sizes.slice(1).forEach((page, at) => assert.ok(!(page[0] === FORM.table && [FORM.body, FORM.note].includes(sizes[at].at(-1) as never)), `여는 줄과 표가 갈라짐: ${lines}줄`));
  }
  assert.ok(turned > 5, "쪽을 넘기는 경우가 시험에 들어 있다");
  console.log("ok rule-file-pages");
}
main().catch(error => { console.error(error); process.exit(1); });
