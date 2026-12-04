import { renderLightweightPdf } from "../delivery/lightweight-pdf";
import { docMarkdown, safeFileName, type DocModel, type MadeFile } from "./make";

/*
 * 만든 서류를 PDF 로 — 계획서 PDF 와 같은 그리개(lib/delivery/lightweight-pdf.ts)를 그대로 쓴다. 새 의존성 없음.
 * 글꼴 파일(public/fonts/NanumGothic-Regular.ttf, 4MB)을 부르는 쪽이 넘겨야 해서 서버 전용이다 — 브라우저 묶음에 섞이지 않게 make.ts 와 파일을 나눴다.
 * 내용은 엑셀 · 워드와 같은 한 벌(docMarkdown)이고, 표지 칸에는 서류 이름만 넣는다(작성일은 그리개가 붙인다. 계획서 표지의 고객 · 수익 방식 칸은 쓰지 않는다).
 * 아직 대화 도구(lib/work/tool.ts)에는 잇지 않았다: 그리개가 계획서용 표지 한 쪽과 계획서용 안내 문장("확정 표시가 없는 시장 수치 …")을 늘 붙여서
 * 세무 서류에는 어색하다. 그리개에 "표지 없이" 선택지를 더한 뒤에 잇는다(기존 파일을 고쳐야 해서 이 조각에서는 하지 않았다).
 */
export function makePdf(model: DocModel, today: string, fontBytes: Uint8Array): MadeFile {
  const bytes = renderLightweightPdf(
    [{ title: model.title, type: "서류 초안", versionLabel: today, markdown: docMarkdown(model).replace(/−/g, "-") }],
    { title: model.title, model: "", customer: "", generatedAt: today, sample: false, coverFields: [{ label: "서류", value: model.title }] },
    fontBytes,
  );
  return { name: `${safeFileName(model.title)}.pdf`, mime: "application/pdf", bytes: new Uint8Array(bytes) };
}
