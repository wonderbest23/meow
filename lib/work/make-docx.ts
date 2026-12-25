import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { docxColumnWidths, docxShares } from "../delivery/docx-columns";
import { DOC_LABEL, EMPTY_ROWS, NEED, type DocModel, type WorkTemplate } from "./make";

/*
 * 워드(.docx) 그리기 — 계획서 Word 내보내기와 같은 라이브러리(docx). 내용은 make.ts 의 한 벌(DocModel)을 그대로 그린다.
 * make.ts 와 파일을 나눈 까닭: 이 라이브러리는 서버(Workers · Node)에서만 쓴다. 브라우저 개발 묶음(Turbopack)에 넣으면 문법 오류가 난다.
 */
const FONT = "맑은 고딕";
const run = (text: string, bold = false) => new TextRun({ text, bold, font: FONT, size: 21 });
const cell = (text: string, options: { bold?: boolean; fill?: string; width?: number } = {}) => new TableCell({ children: [new Paragraph({ children: [run(text, options.bold)] })], ...(options.fill ? { shading: { type: ShadingType.CLEAR, color: "auto", fill: options.fill } } : {}), ...(options.width ? { width: { size: options.width, type: WidthType.PERCENTAGE } } : {}), margins: { top: 60, bottom: 60, left: 100, right: 100 } });
export async function docxBytes(model: DocModel, template: WorkTemplate): Promise<Uint8Array> {
  const children: Array<Paragraph | Table> = [
    new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: model.title, bold: true, font: FONT, size: 32 })] }),
    new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: docxShares([24, 58, 18]), rows: [
      new TableRow({ tableHeader: true, children: [cell(DOC_LABEL.item, { bold: true, fill: "F1F2F4", width: 24 }), cell(DOC_LABEL.value, { bold: true, fill: "F1F2F4", width: 58 }), cell(DOC_LABEL.mark, { bold: true, fill: "F1F2F4", width: 18 })] }),
      ...model.meta.map((row) => new TableRow({ children: [cell(row.label), cell(row.value, row.value ? {} : { fill: "FFF2CC" }), cell(row.value ? "" : NEED)] })),
    ] }),
  ];
  if (model.table) {
    const columns = model.table.columns;
    const body = model.table.rows.length ? model.table.rows.map((row) => new TableRow({ children: row.map((text) => cell(text)) })) : Array.from({ length: EMPTY_ROWS }, (_, index) => new TableRow({ children: columns.map((_, c) => cell(c === columns.length - 1 && index === 0 ? NEED : "", { fill: "FFF2CC" })) }));
    children.push(new Paragraph({ spacing: { after: 160 }, children: [] }), new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: docxColumnWidths([columns, ...model.table.rows]), rows: [new TableRow({ tableHeader: true, children: columns.map((name) => cell(name, { bold: true, fill: "F1F2F4" })) }), ...body] }));
  }
  if (template === "statement") children.push(new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 480 }, children: [run(DOC_LABEL.sign)] }));
  for (const note of model.notes) children.push(new Paragraph({ spacing: { before: 160 }, children: [new TextRun({ text: note, font: FONT, size: 18, color: "5F6368" })] }));
  const doc = new Document({ creator: "오늘창업", title: model.title, sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }] });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}
