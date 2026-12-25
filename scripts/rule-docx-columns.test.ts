import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import JSZip from "jszip";
import { docxColumnWidths, DOCX_TEXT_WIDTH } from "../lib/delivery/docx-columns";
import { renderDocx } from "../lib/delivery/document-renderer";
import { docxBytes } from "../lib/work/make-docx";
import { renderDocFile } from "../lib/artifacts/document-render";

/*
 * 규칙 — 우리가 만드는 워드 파일의 표는 칸마다 실제 폭을 가진다.
 * 왜(2026-12-26): 폭을 안 주면 docx 라이브러리가 칸 폭을 모두 100(약 1.8mm)으로 적는다. 컴퓨터 워드는 알아서 넓히지만
 * 아이폰 · 맥 미리보기는 적힌 폭 그대로 그려, 돈 내고 받은 계획서의 표가 한 글자 폭으로 찌그러졌다.
 */
const MIN = 700; // 두 글자와 여백이 들어가는 폭(1/20pt)
async function grids(bytes: Uint8Array | ArrayBuffer | Buffer): Promise<number[][]> {
  const xml = await (await JSZip.loadAsync(bytes)).file("word/document.xml")!.async("string");
  return [...xml.matchAll(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/g)].map(match => [...match[1].matchAll(/w:w="(\d+)"/g)].map(width => Number(width[1])));
}
function check(name: string, tables: number[][], least: number) {
  assert.ok(tables.length >= least, `${name}: 표 ${tables.length}개`);
  for (const widths of tables) {
    const total = widths.reduce((sum, width) => sum + width, 0);
    assert.ok(widths.every(width => width >= MIN), `${name}: 칸 폭 ${widths.join(" · ")}`);
    assert.ok(total >= DOCX_TEXT_WIDTH * 0.6 && total <= DOCX_TEXT_WIDTH + 1, `${name}: 표 폭 ${total}`);
  }
}

async function main() {
  // 1) 폭 나누기 — 더하면 글 폭과 같고, 긴 글이 든 칸이 넓고, 아무리 짧아도 읽히는 폭
  const widths = docxColumnWidths([["항목", "한도(제안)", "넘으면 이렇게"], ["머신·그라인더", "150만 원", "찾은 중고 한 대가 14,500,000원. 빌립니다. 더 싼 값도 문자로 묻습니다"]]);
  assert.equal(widths.reduce((sum, width) => sum + width, 0), DOCX_TEXT_WIDTH);
  assert.ok(widths[2] > widths[0] && widths[0] > widths[1] && widths[1] >= MIN, widths.join(" · "));
  for (const count of [1, 2, 3, 4, 5, 6, 8]) {
    const even = docxColumnWidths([Array.from({ length: count }, (_, i) => (i ? "가" : "아주 긴 설명이 들어 있는 칸입니다. ".repeat(9)))]);
    assert.ok(even.length === count && even.every(width => width >= MIN), `${count}칸: ${even.join(" · ")}`);
    assert.equal(even.reduce((sum, width) => sum + width, 0), DOCX_TEXT_WIDTH);
  }

  // 2) 워드를 만드는 세 곳을 실제로 만들어 연다
  const plan = {
    id: "plan", title: "동네 카페", type: "일반 사업계획서", subtitle: "", badge: "",
    markdown: "# 비용\n\n| 항목 | 한도(제안) | 넘으면 이렇게 |\n|---|---:|---|\n| 머신·그라인더 | 150만 원 | 찾은 중고 한 대가 14,500,000원. 빌립니다 |\n\n```plan-chart\n{\"kind\":\"cumulative\",\"title\":\"통장 잔고\",\"points\":[{\"label\":\"1개월차\",\"value\":100},{\"label\":\"2개월차\",\"value\":-50}],\"breakEvenMonth\":null,\"paybackMonth\":null}\n```\n",
  };
  const fields = [{ label: "사업명", value: "동네 카페" }, { label: "업종", value: "카페(휴게음식점)" }, { label: "단계", value: "사업 기획" }];
  check("계획서", await grids(await renderDocx([plan] as never, { title: "동네 카페", generatedAt: "2026-12-26T00:00:00.000Z", coverFields: fields, overviewFields: fields } as never)), 3);
  check("업무 서류", await grids(await docxBytes({ title: "거래 명세서", meta: [{ label: "받는 곳", value: "" }, { label: "날짜", value: "2026-12-26" }], table: { columns: ["품목", "수량", "값", "비고"], rows: [["원두", "3", "45,000원", "다음 주 월요일 오전 도착"]] }, notes: [] } as never, "statement" as never)), 2);
  check("대화에서 만든 문서", await grids((await renderDocFile({ title: "비교", sections: [{ title: "값", blocks: [{ type: "table", columns: ["이름", "값"], rows: [["첫 번째 가게", "5,000원"]] }] }] } as never, "docx" as never, { today: "2026-12-26" })).bytes), 1);

  // 3) 새로 만드는 곳도 지킨다 — 'new Table(' 이 있으면 columnWidths 가 있다
  const files = execFileSync("git", ["grep", "-l", "from \"docx\"", "--", "lib", "app"], { encoding: "utf8" }).trim().split("\n").filter(file => /\.tsx?$/.test(file));
  assert.ok(files.length >= 3, files.join(", "));
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.equal((source.match(/columnWidths:/g) ?? []).length, (source.match(/new Table\(/g) ?? []).length, `${file}: 칸 폭 없는 표가 있다`);
  }
  console.log("ok rule-docx-columns");
}
main().catch(error => { console.error(error); process.exit(1); });
