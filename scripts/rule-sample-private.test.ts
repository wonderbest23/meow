import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { SAMPLE_MASK_NOTE } from "../lib/plan-builder/sample-id";
import { assemblePlanForm } from "../lib/delivery/plan-form";
import { readDocx, readPdf } from "./read-files";

/*
 * 규칙: 누구나 보는 완성 예시에는 웹에서 찾은 실제 가게 이름 · 매물 주소가 없고, 가렸으면 가렸다고 적는다. 지어낸 작성일도 적지 않는다.
 * 왜: 2026-12-27부터 계획서에 실제로 찾은 자리 · 시세와 그 주소가 들어간다. 그 글을 그대로 예시로 걸면 남의 매물과 가게가 공개 화면과 공개 저장소에 남는다.
 * 고치는 법: 예시는 scripts/bake-plan-sample.mts 로만 굽는다(가림표에 없는 줄이 있으면 굽지 않는다).
 */
/** 웹 주소 — 관공서와 협회(go.kr · or.kr · 소상공인24)의 안내처는 남의 가게가 아니라서 둔다 */
const link = /https?:\/\/(?!www\.w3\.org\/)|(?<![\w.-])(?!(?:[a-z0-9-]+\.)+(?:go|or)\.kr\b|sbiz24\.kr\b)(?:[a-z0-9-]+\.)+(?:co\.kr|kr|com|net|re)\b/i;

async function main() {
  let tables = 0;
  for (const doc of SAMPLE_DOCS) {
    for (const [key, section] of Object.entries(doc.sections)) {
      for (const text of [section.markdown, section.html.replace(/xmlns="[^"]*"/g, "")]) assert.ok(!link.test(text), `${doc.id} ${key}: 예시에 실제 주소가 있다 — ${text.match(link)?.[0]}`);
      const blocks = section.markdown.split("\n\n");
      blocks.forEach((block, at) => {
        if (!/^\|[^\n]*\|\s*출처\s*\|/.test(block)) return;
        tables += 1;
        assert.equal(blocks[at + 1], SAMPLE_MASK_NOTE, `${doc.id} ${key}: 찾은 값 표 아래에 가렸다는 안내가 없다`);
      });
    }
    const form = assemblePlanForm({ title: doc.title, planType: doc.planType, sections: [], date: new Date("2026-08-12T00:00:00Z"), sample: true }).form;
    assert.equal(form.status.find(field => field.label === "작성일")?.value, "예시 문서", "예시에는 지어낸 작성일을 적지 않는다");
    for (const ext of ["pdf", "docx"]) {
      const path = `public/samples/${doc.id}.${ext}`;
      if (!existsSync(path)) continue;
      const text = ext === "pdf" ? readPdf(readFileSync(path)).rows.map(row => row.text).join("\n") : await readDocx(readFileSync(path));
      assert.ok(!link.test(text), `${path}: 받는 파일에 실제 주소가 있다 — ${text.match(link)?.[0]}`);
      assert.ok(text.includes("예시 문서"), `${path}: 작성일 칸이 '예시 문서'가 아니다 — npx tsx scripts/bake-sample-files.mts`);
    }
  }
  assert.ok(tables >= 2, "찾은 값 표가 있는 예시를 하나는 본다");
  assert.ok(link.test("[매물](https://example.com/1)") && link.test("shop-abc.co.kr 1)") && link.test("list.example.re 매물") && !link.test("식품안전나라(www.foodsafetykorea.go.kr)"), "주소를 알아본다");
  console.log("rule-sample-private ok");
}
main().catch(error => { console.error(error); process.exit(1); });
