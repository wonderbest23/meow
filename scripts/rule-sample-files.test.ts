import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import JSZip from "jszip";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { LISTED_SAMPLE_IDS } from "../lib/plan-builder/sample-id";
import { chaptersForType } from "../lib/plan-builder/blueprint";

/*
 * 규칙: 손님에게 보이는 완성 예시는 PDF · 워드 받기가 된다. 받은 파일의 글은 화면의 예시와 같다(2026-12-26).
 * 왜: 반찬가게 예시로 바꾸며 파일을 굽지 않아, 화면의 받기 단추가 없는 주소(/samples/sample_banchan_easy.pdf · 404)를 열었다. 단추는 늘 켜져 있어 아무도 몰랐다.
 * 고치는 법: npx tsx scripts/bake-sample-files.mts
 */
const letters = (text: string) => text.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/[^가-힣a-zA-Z0-9]/g, "");

async function main() {
  assert.ok(LISTED_SAMPLE_IDS.size > 0);
  for (const id of LISTED_SAMPLE_IDS) {
    const doc = SAMPLE_DOCS.find(item => item.id === id);
    assert.ok(doc, `${id}: 예시 본문이 있다`);
    for (const ext of ["pdf", "docx"]) assert.ok(existsSync(`public/samples/${id}.${ext}`), `${id}.${ext} 가 없다 — npx tsx scripts/bake-sample-files.mts`);
    assert.equal(readFileSync(`public/samples/${id}.pdf`).subarray(0, 5).toString(), "%PDF-", id);
    const zip = await JSZip.loadAsync(readFileSync(`public/samples/${id}.docx`)), text = letters(await zip.file("word/document.xml")!.async("string"));
    let checked = 0;
    for (const chapter of chaptersForType(doc.planType)) for (const section of chapter.sections) {
      const markdown: string = doc.sections?.[`${chapter.id}/${section.id}`]?.markdown ?? "";
      // 표 · 그래프 · 코드가 아닌 문장만 — 줄마다 앞쪽 글자가 파일에 그대로 있다
      for (const line of markdown.replace(/```[\s\S]*?```/g, "").split("\n").filter(item => /^[가-힣].{30,}/.test(item) && !/[|[\]*_`]/.test(item))) {
        assert.ok(text.includes(letters(line).slice(0, 40)), `${id} ${chapter.id}/${section.id}: 파일에 없는 글 — ${line.slice(0, 60)}. npx tsx scripts/bake-sample-files.mts`);
        checked++;
      }
    }
    assert.ok(checked >= 10, `${id}: 견준 문장이 적다(${checked})`);
    console.log(`${id}: 문장 ${checked}개가 받는 파일과 같음`);
  }
  console.log("rule-sample-files ok");
}
main().catch(error => { console.error(error); process.exit(1); });
