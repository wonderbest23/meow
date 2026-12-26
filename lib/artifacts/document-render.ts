import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import PptxGenJS from "pptxgenjs";
import { docxColumnWidths } from "../delivery/docx-columns";
import { renderLightweightPdf } from "../delivery/lightweight-pdf";
import { safeFileName } from "../work/make";
import { buildXlsx, type XlsxCell } from "../work/xlsx";
import { docSpecMarkdown } from "./document";
import { DOC_FORMAT_INFO, type DocFormat, type DocSpec } from "./types";

/*
 * 문서 한 판(DocSpec)을 파일로 — 이미 쓰는 그리개를 그대로 쓴다(새 의존성 없음). 서버(Workers · Node) 전용이다(docx · pptxgenjs 는 브라우저 묶음에 넣지 않는다).
 *   워드  docx(서류 · 계획서 Word 와 같은 라이브러리)          PPT  pptxgenjs(계획서 발표 자료와 같은 라이브러리) — 장마다 한 장
 *   엑셀  lib/work/xlsx.ts(jszip, 글자 칸 시트 하나)              PDF  lib/delivery/lightweight-pdf.ts(계획서 PDF 와 같은 그리개 · 나눔고딕) — 표지 안내 상자 없음(계획서가 아니다)
 * 파일 안의 글은 DocSpec 의 글뿐이다(고정 글 없음 — 엑셀의 칸 이름도 문서의 표 머리). AI 를 부르지 않는다.
 * 규칙 시험: scripts/artifacts.test.ts
 */
export type MadeDocFile = { name: string; mime: string; bytes: Uint8Array };

const FONT = "맑은 고딕";
const run = (text: string, options: { bold?: boolean; size?: number; color?: string } = {}) => new TextRun({ text, bold: options.bold, font: FONT, size: options.size ?? 21, ...(options.color ? { color: options.color } : {}) });
const cell = (text: string, head = false) => new TableCell({ children: [new Paragraph({ children: [run(text, { bold: head })] })], ...(head ? { shading: { type: ShadingType.CLEAR, color: "auto", fill: "F1F2F4" } } : {}), margins: { top: 60, bottom: 60, left: 100, right: 100 } });

async function docx(spec: DocSpec): Promise<Uint8Array> {
  const children: Array<Paragraph | Table> = [new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [run(spec.title, { bold: true, size: 32 })] })];
  for (const section of spec.sections) {
    if (section.title) children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 }, children: [run(section.title, { bold: true, size: 26 })] }));
    for (const block of section.blocks) {
      if (block.type === "paragraph") children.push(new Paragraph({ spacing: { after: 120 }, children: [run(block.text)] }));
      else if (block.type === "bullets") for (const item of block.items) children.push(new Paragraph({ bullet: { level: 0 }, children: [run(item)] }));
      else children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: docxColumnWidths([block.columns, ...block.rows]), rows: [new TableRow({ tableHeader: true, children: block.columns.map((name) => cell(name, true)) }), ...block.rows.map((row) => new TableRow({ children: row.map((text) => cell(text)) }))] }), new Paragraph({ spacing: { after: 120 }, children: [] }));
    }
  }
  const doc = new Document({ creator: "오늘창업", title: spec.title, sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }] });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}

async function pptx(spec: DocSpec): Promise<Uint8Array> {
  const deck = new PptxGenJS();
  deck.defineLayout({ name: "ART16x9", width: 13.33, height: 7.5 });
  deck.layout = "ART16x9";
  deck.title = spec.title;
  const cover = deck.addSlide();
  cover.addText(spec.title, { x: 0.8, y: 2.8, w: 11.73, h: 1.4, fontFace: "Malgun Gothic", fontSize: 36, bold: true, color: "191F28", align: "center", valign: "middle" });
  for (const section of spec.sections) {
    const slide = deck.addSlide();
    let y = 0.5;
    if (section.title) { slide.addText(section.title, { x: 0.6, y, w: 12.1, h: 0.8, fontFace: "Malgun Gothic", fontSize: 26, bold: true, color: "191F28" }); y += 1.0; }
    for (const block of section.blocks) {
      if (y > 6.8) break;
      if (block.type === "paragraph") { slide.addText(block.text, { x: 0.6, y, w: 12.1, h: 0.9, fontFace: "Malgun Gothic", fontSize: 16, color: "333D4B", valign: "top", fit: "shrink" }); y += 1.0; }
      else if (block.type === "bullets") { const h = Math.min(6.9 - y, 0.42 * block.items.length + 0.2); slide.addText(block.items.map((item) => ({ text: item, options: { bullet: true, breakLine: true } })), { x: 0.6, y, w: 12.1, h, fontFace: "Malgun Gothic", fontSize: 16, color: "333D4B", valign: "top", fit: "shrink" }); y += h + 0.15; }
      else { const rows = [block.columns.map((text) => ({ text, options: { bold: true, fill: { color: "F1F2F4" } } })), ...block.rows.slice(0, 12).map((row) => row.map((text) => ({ text })))]; slide.addTable(rows, { x: 0.6, y, w: 12.1, fontFace: "Malgun Gothic", fontSize: 12, color: "333D4B", border: { type: "solid", color: "D1D6DB", pt: 0.75 } }); y += 0.4 * rows.length + 0.2; }
    }
  }
  return new Uint8Array((await deck.write({ outputType: "nodebuffer" })) as Buffer);
}

async function xlsx(spec: DocSpec): Promise<Uint8Array> {
  const rows: XlsxCell[][] = [[{ text: spec.title, style: 1 }], []];
  let widest = 1;
  for (const section of spec.sections) {
    if (section.title) rows.push([{ text: section.title, style: 1 }]);
    for (const block of section.blocks) {
      if (block.type === "paragraph") rows.push([{ text: block.text }]);
      else if (block.type === "bullets") rows.push(...block.items.map((item) => [{ text: `• ${item}` }]));
      else { widest = Math.max(widest, block.columns.length); rows.push(block.columns.map((text) => ({ text, style: 1 as const })), ...block.rows.map((row) => row.map((text) => ({ text })))); }
    }
    rows.push([]);
  }
  return buildXlsx({ name: spec.title, rows, widths: Array.from({ length: widest }, (_, index) => (index === 0 ? 40 : 20)) }, spec.title);
}

function pdf(spec: DocSpec, today: string, fontBytes: Uint8Array): Uint8Array {
  const bytes = renderLightweightPdf(
    [{ title: spec.title, type: "문서", versionLabel: today, markdown: docSpecMarkdown(spec).replace(/−/g, "-") }],
    { title: spec.title, model: "", customer: "", generatedAt: today, sample: false, coverFields: [{ label: "문서", value: spec.title }], coverNotice: null },
    fontBytes,
  );
  return new Uint8Array(bytes);
}

/** 문서 한 판 → 파일 하나. PDF 는 한글 글꼴 바이트가 필요하다(부르는 쪽이 public/fonts/NanumGothic-Regular.ttf 를 읽어 넘긴다) */
export async function renderDocFile(spec: DocSpec, format: DocFormat, options: { today: string; font?: () => Promise<Uint8Array> }): Promise<MadeDocFile> {
  const info = DOC_FORMAT_INFO[format];
  const name = `${safeFileName(spec.title)}.${info.ext}`;
  if (format === "docx") return { name, mime: info.mime, bytes: await docx(spec) };
  if (format === "pptx") return { name, mime: info.mime, bytes: await pptx(spec) };
  if (format === "xlsx") return { name, mime: info.mime, bytes: await xlsx(spec) };
  if (!options.font) throw new Error("ARTIFACT_PDF_FONT_REQUIRED");
  return { name, mime: info.mime, bytes: pdf(spec, options.today, await options.font()) };
}
