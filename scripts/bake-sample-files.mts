/*
 * 샘플 문서의 PDF·Word 파일을 미리 구워 public/samples 에 둔다.
 *
 * 샘플은 결제 대상이 아니라서 /api/plan/document 가 막는다(resolvePlanAccess 에
 * 샘플 예외가 없다). 그렇다고 서버 검사에 구멍을 내면 그 구멍으로 실제 문서도
 * 새어 나간다. 파일을 미리 만들어 두고 그냥 내려주면 검사에 손댈 일이 없다.
 *
 * 조립은 app/api/plan/document 라우트와 같은 한 곳(lib/delivery/plan-form.ts)에서 한다.
 * 샘플 본문이나 파일 모양이 바뀌면 이 스크립트를 다시 돌린다.
 *   npx tsx scripts/bake-sample-files.mts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { renderPdf, renderDocx, type BusinessDocument, type DocumentProjectMeta } from "../lib/delivery/document-renderer";
import { chaptersForType } from "../lib/plan-builder/blueprint";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { assemblePlanForm } from "../lib/delivery/plan-form";

const OUT = "public/samples";
mkdirSync(OUT, { recursive: true });

for (const doc of SAMPLE_DOCS) {
  const title = doc.title.replace(/^샘플\s*·\s*/, "").trim() || doc.title;
  const sections = chaptersForType(doc.planType).flatMap(chapter => chapter.sections.map(section => ({ key: `${chapter.id}/${section.id}`, chapterTitle: chapter.title, sectionTitle: section.title, markdown: doc.sections?.[`${chapter.id}/${section.id}`]?.markdown ?? "" }))).filter(section => section.markdown.trim());
  if (!sections.length) {
    console.log(`건너뜀 ${doc.id} — 본문이 없다`);
    continue;
  }
  /* 고정값 — 돌릴 때마다 파일이 달라지면 무엇이 바뀐 건지 알 수 없다 */
  const date = "2026-08-12T00:00:00.000Z";
  // 내려받기(app/api/plan/document)와 같은 한 곳에서 조립한다. 표의 값은 예시가 가진 답에서만 온다
  const { markdown, form } = assemblePlanForm({
    title, planType: doc.planType, sections, business: { industry: doc.industry }, date: new Date(date), sample: true,
    plan: { id: doc.id, title, planType: doc.planType, updatedAt: date, answers: doc.answers as never, sections: doc.sections },
  });
  const document: BusinessDocument = { id: "plan", title, type: doc.planType, versionLabel: "초안", markdown };
  const project: DocumentProjectMeta = { title, sector: doc.industry || "사업계획", model: doc.planType, customer: "-", generatedAt: date, sample: true, form };

  const pdf = await renderPdf([document], project);
  const docx = await renderDocx([document], project);
  writeFileSync(`${OUT}/${doc.id}.pdf`, pdf);
  writeFileSync(`${OUT}/${doc.id}.docx`, docx);
  console.log(`${doc.id} — pdf ${Math.round(pdf.length / 1024)}KB · docx ${Math.round(docx.length / 1024)}KB · ${sections.length}절`);
}
