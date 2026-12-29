import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { chaptersForType } from "../lib/plan-builder/blueprint";
import { renderPlanMarkdown } from "../lib/plan-builder/markdown";
import { readDocx, readPdf } from "./read-files";

/*
 * 규칙: 손님에게 보이는 완성 예시는 PDF · 워드 받기가 된다. 받은 파일의 글은 화면의 예시와 같다(2026-12-26).
 * 왜: 반찬가게 예시로 바꾸며 파일을 굽지 않아, 화면의 받기 단추가 없는 주소(/samples/sample_banchan_easy.pdf · 404)를 열었다. 단추는 늘 켜져 있어 아무도 몰랐다.
 * 고치는 법: npx tsx scripts/bake-sample-files.mts
 */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const letters = (text: string) => text.replace(/[^가-힣a-zA-Z0-9]/g, "");

async function main() {
  assert.ok(SAMPLE_DOCS.length > 0);
  // 화면은 html 을, 받는 파일은 markdown 을 읽는다 — 한쪽만 고치면 화면과 파일의 말이 다르다('볼 것' ↔ '확인 항목', '2~3곳' ↔ '2 3곳', 2026-12-29)
  for (const doc of SAMPLE_DOCS) for (const [key, section] of Object.entries(doc.sections ?? {})) assert.equal(words(section.html), words(await renderPlanMarkdown(section.markdown)), `${doc.id} ${key}: 화면의 글(html)과 파일의 글(markdown)이 다르다`);
  // 다듬는 기호와 한자가 글에 남지 않는다 — '**재구매율 25%**는' · '양재花市'가 손님에게 그대로 보였다(2026-12-29 화면 점검)
  for (const doc of SAMPLE_DOCS) for (const [key, section] of Object.entries(doc.sections ?? {})) assert.equal(words(section.html).match(/.{0,12}(?:\*\*|[\u4e00-\u9fff]).{0,12}/)?.[0], undefined, `${doc.id} ${key}`);
  // 만든 쪽의 칸 이름과 값이 글에 남지 않는다 — 'owner_pay 항목' · '(unknown)' · 'knows_breakeven=no'(2026-12-29 화면 점검)
  const inside = /\b[a-z]+_[a-z_]+\b|\(?\bunknown\b|=\s?(?:no|yes)\b|["“](?:no|yes)["”]/;
  for (const text of ["owner_pay 항목", "않았습니다(unknown).", "(knows_breakeven=no)", '"yes"']) assert.match(text, inside);
  for (const doc of SAMPLE_DOCS) for (const [key, section] of Object.entries(doc.sections ?? {})) assert.equal(words(section.html).match(inside)?.[0], undefined, `${doc.id} ${key}`);
  for (const doc of SAMPLE_DOCS) {
    const id = doc.id;
    for (const ext of ["pdf", "docx"]) assert.ok(existsSync(`public/samples/${id}.${ext}`), `${id}.${ext} 가 없다 — npx tsx scripts/bake-sample-files.mts`);
    assert.equal(readFileSync(`public/samples/${id}.pdf`).subarray(0, 5).toString(), "%PDF-", id);
    const files = { pdf: letters(readPdf(readFileSync(`public/samples/${id}.pdf`)).rows.map(row => row.text).join("")), docx: letters(await readDocx(readFileSync(`public/samples/${id}.docx`))) };
    let checked = 0;
    for (const chapter of chaptersForType(doc.planType)) for (const section of chapter.sections) {
      const markdown: string = doc.sections?.[`${chapter.id}/${section.id}`]?.markdown ?? "";
      // 표 · 그래프 · 코드가 아닌 문장만 — 줄마다 앞쪽 글자가 파일에 그대로 있다
      for (const line of markdown.replace(/```[\s\S]*?```/g, "").split("\n").filter(item => /^[가-힣].{30,}/.test(item) && !/[|[\]*_`]/.test(item))) {
        for (const [ext, text] of Object.entries(files)) assert.ok(text.includes(letters(line).slice(0, 40)), `${id}.${ext} ${chapter.id}/${section.id}: 파일에 없는 글 — ${line.slice(0, 60)}. npx tsx scripts/bake-sample-files.mts`);
        checked++;
      }
    }
    assert.ok(checked >= 10, `${id}: 견준 문장이 적다(${checked})`);
    console.log(`${id}: 문장 ${checked}개가 받는 파일과 같음`);
  }
  console.log("rule-sample-files ok");
}
main().catch(error => { console.error(error); process.exit(1); });
