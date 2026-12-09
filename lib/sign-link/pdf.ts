import { subsetTrueType } from "../delivery/font-subset";
import { TrueTypeFont } from "../delivery/lightweight-pdf";
import type { Stroke } from "./domain";
import { SIGN_LIMITS } from "./config";

/*
 * 서명본 = 원본 PDF 바이트 그대로 + 뒤에 덧붙인 '서명 확인서' 쪽(PDF 증분 갱신 — 원본 뒤에 새 객체 · 새 xref · /Prev 만 붙인다).
 *   그래서 서명본의 앞 docBytes 바이트는 원본과 한 바이트도 다르지 않다 — 앞부분의 SHA-256 이 확인서에 적힌 문서 지문과 같다(누구나 다시 셀 수 있다)
 *   글꼴   계획서 PDF 와 같은 나눔고딕(TrueTypeFont · subsetTrueType — 새 의존성 없음). 확인서 쪽에 쓴 글자만 담은 서브셋을 따로 넣는다(한글이 깨지지 않게 그림이 아니라 글자로)
 *   서명   그림 파일이 아니라 획(정수 좌표)을 PDF 선으로 그린다 — 같은 값이면 같은 바이트(서명본 지문을 다시 셀 수 있다)
 *   읽기   원본의 끝(trailer · startxref · xref 표)에서 /Root · /Pages · /Size 만 읽는다. 우리 그리개(lib/delivery/lightweight-pdf.ts)가 만든 모양만 받고, 다르면 오류(pdf_unsupported)
 * 규칙 시험: scripts/sign-link.test.ts
 */
export type CertRow = { label: string; value: string };
export type CertSignature = { caption: string; strokes: Stroke[] };
export type CertBlock = { heading: string; rows: CertRow[]; signature?: CertSignature };
export type Certificate = { title: string; lead: string; blocks: CertBlock[]; notes: string[] };

const PAGE_W = 595.28, PAGE_H = 841.89, LEFT = 56.69, RIGHT = PAGE_W - 56.69, TOP = PAGE_H - 62, BOTTOM = 60;
const LABEL_W = 118, ROW_SIZE = 9.2, LINE = 13.2;
const SIG_W = 200, SIG_H = SIG_W * SIGN_LIMITS.height / SIGN_LIMITS.width;
const latin1 = new TextDecoder("latin1");
const ascii = (text: string) => new TextEncoder().encode(text);

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
const streamObject = (dictionary: string, data: Uint8Array) => concat([ascii(`<< ${dictionary}${dictionary ? " " : ""}/Length ${data.length} >>\nstream\n`), data, ascii("\nendstream")]);

class Ink {
  readonly pages: string[][] = [[]];
  readonly unicode = new Map<number, number>();
  y = TOP;
  constructor(private readonly font: TrueTypeFont) {}
  private get commands() { return this.pages[this.pages.length - 1]; }
  width(text: string, size: number) {
    let total = 0;
    for (const char of text) total += this.font.width(this.font.glyph(char.codePointAt(0) ?? 32));
    return total * size / this.font.unitsPerEm;
  }
  private encode(text: string) {
    let out = "";
    for (const char of text) {
      const code = char.codePointAt(0) ?? 32, glyph = this.font.glyph(code);
      if (glyph) this.unicode.set(glyph, code);
      out += glyph.toString(16).padStart(4, "0").toUpperCase();
    }
    return out;
  }
  wrap(text: string, width: number, size: number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const word of paragraph.split(/(\s+)/)) {
        if (!word) continue;
        if (this.width(line + word, size) <= width) { line += word; continue; }
        if (line.trim()) lines.push(line.trimEnd());
        line = word.trimStart();
        // 한 낱말이 칸보다 길면(지문 · 기기 정보) 글자 단위로 자른다
        while (this.width(line, size) > width) {
          let cut = line.length;
          while (cut > 1 && this.width(line.slice(0, cut), size) > width) cut -= 1;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
      lines.push(line.trimEnd());
    }
    return lines.length ? lines : [""];
  }
  room(height: number) {
    if (this.y - height >= BOTTOM) return;
    this.pages.push([]);
    this.y = TOP;
  }
  text(x: number, text: string, size: number, gray = 0.13) {
    if (!text) return;
    this.commands.push(`BT /F1 ${size.toFixed(2)} Tf ${gray.toFixed(2)} g 1 0 0 1 ${x.toFixed(2)} ${this.y.toFixed(2)} Tm <${this.encode(text)}> Tj ET`);
  }
  rule(gray = 0.75) {
    this.commands.push(`${gray.toFixed(2)} G 0.6 w ${LEFT.toFixed(2)} ${this.y.toFixed(2)} m ${RIGHT.toFixed(2)} ${this.y.toFixed(2)} l S`);
  }
  signature(x: number, top: number, strokes: readonly Stroke[]) {
    const scale = SIG_W / SIGN_LIMITS.width, bottom = top - SIG_H;
    const cmds = [`0.80 G 0.6 w ${x.toFixed(2)} ${bottom.toFixed(2)} ${SIG_W.toFixed(2)} ${SIG_H.toFixed(2)} re S`, "0.08 0.08 0.10 RG 1.3 w 1 J 1 j"];
    for (const stroke of strokes) {
      const parts: string[] = [];
      for (let index = 0; index < stroke.length; index += 2) parts.push(`${(x + stroke[index] * scale).toFixed(2)} ${(top - stroke[index + 1] * scale).toFixed(2)} ${index ? "l" : "m"}`);
      cmds.push(`${parts.join(" ")} S`);
    }
    this.commands.push(...cmds);
  }
}

/** 확인서 쪽을 그린다 — 쪽마다의 그리기 명령과 쓴 글리프 */
export function drawCertificate(fontBytes: Uint8Array, cert: Certificate) {
  const font = new TrueTypeFont(Buffer.from(fontBytes));
  const ink = new Ink(font);
  ink.text(LEFT, cert.title, 18, 0.07);
  ink.y -= 22;
  for (const line of ink.wrap(cert.lead, RIGHT - LEFT, 9)) { ink.text(LEFT, line, 9, 0.36); ink.y -= 12.5; }
  ink.y -= 6;
  for (const block of cert.blocks) {
    ink.room(LINE * 3);
    ink.rule(0.55);
    ink.y -= 16;
    ink.text(LEFT, block.heading, 11.5, 0.07);
    ink.y -= 17;
    for (const row of block.rows) {
      const lines = ink.wrap(row.value || "-", RIGHT - LEFT - LABEL_W, ROW_SIZE);
      ink.room(lines.length * LINE + 2);
      ink.text(LEFT, row.label, ROW_SIZE, 0.40);
      for (const line of lines) { ink.text(LEFT + LABEL_W, line, ROW_SIZE); ink.y -= LINE; }
      ink.y -= 2;
    }
    if (block.signature) {
      ink.room(SIG_H + LINE + 8);
      ink.text(LEFT, block.signature.caption, ROW_SIZE, 0.40);
      ink.signature(LEFT + LABEL_W, ink.y + ROW_SIZE, block.signature.strokes);
      ink.y -= SIG_H + 8;
    }
    ink.y -= 8;
  }
  ink.room(cert.notes.length * 26);
  ink.rule(0.55);
  ink.y -= 14;
  for (const note of cert.notes) for (const line of ink.wrap(note, RIGHT - LEFT, 8.4)) { ink.room(12); ink.text(LEFT, line, 8.4, 0.36); ink.y -= 11.6; }
  return { font, pages: ink.pages, unicode: ink.unicode };
}

type Tail = { size: number; root: number; prev: number; pagesId: number; kids: string; count: number };
/** 원본 끝에서 증분 갱신에 필요한 값만 읽는다 — 모양이 다르면 null */
export function readPdfTail(pdf: Uint8Array): Tail | null {
  if (pdf.length < 64 || latin1.decode(pdf.subarray(0, 5)) !== "%PDF-") return null;
  const end = latin1.decode(pdf.subarray(Math.max(0, pdf.length - 1024)));
  const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(end);
  const trailer = /trailer\s*<<([^]*?)>>\s*startxref/.exec(end);
  if (!start || !trailer) return null;
  const size = Number(/\/Size\s+(\d+)/.exec(trailer[1])?.[1]), root = Number(/\/Root\s+(\d+)\s+0\s+R/.exec(trailer[1])?.[1]), prev = Number(start[1]);
  if (!size || !root || !(prev > 0 && prev < pdf.length)) return null;
  // xref 표(한 구역 · 줄마다 20바이트)에서 객체 자리를 찾는다
  const table = latin1.decode(pdf.subarray(prev, Math.min(pdf.length, prev + 24 + size * 20 + 16)));
  const head = /^xref\s+0\s+(\d+)\s*\n/.exec(table);
  if (!head || Number(head[1]) !== size) return null;
  const entries = table.slice(head[0].length).split("\n");
  const offsetOf = (id: number) => { const row = /^(\d{10}) \d{5} n/.exec(entries[id] ?? ""); return row ? Number(row[1]) : -1; };
  const objectAt = (id: number) => {
    const at = offsetOf(id);
    if (at < 0 || at >= pdf.length) return null;
    const text = latin1.decode(pdf.subarray(at, Math.min(pdf.length, at + 4096)));
    const found = new RegExp(`^${id} 0 obj\\s*<<([^]*?)>>\\s*endobj`).exec(text);
    return found ? found[1] : null;
  };
  const catalog = objectAt(root);
  const pagesId = Number(catalog && /\/Type\s*\/Catalog/.test(catalog) ? /\/Pages\s+(\d+)\s+0\s+R/.exec(catalog)?.[1] : NaN);
  const pages = pagesId ? objectAt(pagesId) : null;
  const kids = pages ? /\/Kids\s*\[([^\]]*)\]/.exec(pages)?.[1] : undefined;
  const count = Number(pages ? /\/Count\s+(\d+)/.exec(pages)?.[1] : NaN);
  if (!pages || kids === undefined || !count) return null;
  return { size, root, prev, pagesId, kids: kids.trim(), count };
}

export class PdfShapeError extends Error { constructor() { super("pdf_unsupported"); } }

/** 원본 뒤에 확인서 쪽을 덧붙인 서명본 — 원본 바이트는 그대로 앞에 남는다 */
export function appendCertificate(original: Uint8Array, fontBytes: Uint8Array, cert: Certificate): Uint8Array {
  const tail = readPdfTail(original);
  if (!tail) throw new PdfShapeError();
  const drawn = drawCertificate(fontBytes, cert);
  const { font } = drawn;
  const used = [...drawn.unicode.keys()].sort((a, b) => a - b);
  const embedded = subsetTrueType(font.data, used) ?? font.data;
  const objects: Uint8Array[] = [];
  const add = (value: string | Uint8Array) => { objects.push(typeof value === "string" ? ascii(value) : value); return tail.size + objects.length - 1; };
  const fileId = add(streamObject(`/Length1 ${embedded.length}`, new Uint8Array(embedded)));
  const descriptorId = add(`<< /Type /FontDescriptor /FontName /SignNanumGothic /Flags 32 /FontBBox [${font.bbox.map((value) => font.pdfMetric(value)).join(" ")}] /ItalicAngle 0 /Ascent ${font.pdfMetric(font.ascent)} /Descent ${font.pdfMetric(font.descent)} /CapHeight ${font.pdfMetric(font.ascent)} /StemV 80 /FontFile2 ${fileId} 0 R >>`);
  const widths = used.map((glyph) => `${glyph} [${font.pdfMetric(font.width(glyph))}]`).join(" ");
  const cidId = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /SignNanumGothic /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /DW 1000 /W [${widths}] /CIDToGIDMap /Identity >>`);
  const cmap = [...drawn.unicode.entries()].sort((a, b) => a[0] - b[0]);
  const chunks: string[] = [];
  for (let index = 0; index < cmap.length; index += 100) {
    const group = cmap.slice(index, index + 100);
    chunks.push(`${group.length} beginbfchar\n${group.map(([glyph, code]) => `<${glyph.toString(16).padStart(4, "0").toUpperCase()}> <${code.toString(16).padStart(4, "0").toUpperCase()}>`).join("\n")}\nendbfchar`);
  }
  const unicodeId = add(streamObject("", ascii(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /SignLinkUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${chunks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`)));
  const fontId = add(`<< /Type /Font /Subtype /Type0 /BaseFont /SignNanumGothic /Encoding /Identity-H /DescendantFonts [${cidId} 0 R] /ToUnicode ${unicodeId} 0 R >>`);
  const pageIds = drawn.pages.map((commands) => {
    const contentId = add(streamObject("", ascii(commands.join("\n"))));
    return add(`<< /Type /Page /Parent ${tail.pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
  });
  const pagesValue = ascii(`<< /Type /Pages /Kids [${tail.kids} ${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${tail.count + pageIds.length} >>`);

  const parts: Uint8Array[] = [original, ascii("\n")];
  let at = original.length + 1;
  const offsets: number[] = [];
  const push = (id: number, value: Uint8Array) => {
    const bytes = concat([ascii(`${id} 0 obj\n`), value, ascii("\nendobj\n")]);
    offsets[id] = at; parts.push(bytes); at += bytes.length;
  };
  objects.forEach((value, index) => push(tail.size + index, value));
  push(tail.pagesId, pagesValue);
  const row = (offset: number) => `${String(offset).padStart(10, "0")} 00000 n `;
  const xref = at, newSize = tail.size + objects.length;
  const lines = ["xref", `${tail.pagesId} 1`, row(offsets[tail.pagesId]), `${tail.size} ${objects.length}`, ...objects.map((_, index) => row(offsets[tail.size + index])),
    "trailer", `<< /Size ${newSize} /Root ${tail.root} 0 R /Prev ${tail.prev} >>`, "startxref", String(xref), "%%EOF"];
  parts.push(ascii(`${lines.join("\n")}\n`));
  return concat(parts);
}

/** 쪽 수 — 우리 그리개 모양에서 /Count 를 읽는다(모르면 1) */
export const pdfPageCount = (pdf: Uint8Array) => readPdfTail(pdf)?.count ?? 1;
