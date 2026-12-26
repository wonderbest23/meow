import type { Token, Tokens } from "marked";
import { lexPlanMarkdown, splitLeadLabel } from "../plan-builder/markdown";
import { summaryBasisLabel, type ExecutiveSummary } from "../plan-builder/executive-summary";
import { CHART_FENCE_LANG, parseChartSpec, chartScale, chartTicks, shortWon } from "../plan-builder/chart";
import { subsetTrueType } from "./font-subset";
import { blockLines, inlineText } from "./block-lines";
import { officialDate } from "./official-date";

type PdfDocumentInput = {
  title: string;
  type: string;
  versionLabel: string;
  markdown: string;
  executiveSummary?: ExecutiveSummary;
};

type PdfProjectInput = {
  title: string;
  model: string;
  customer: string;
  generatedAt: string;
  sample: boolean;
  /** 표지 항목을 직접 지정(선택). 없으면 기본 항목을 쓴다. */
  coverFields?: Array<{ label: string; value: string }>;
  /** 첫 장 머리의 '일반 현황' 표 항목(선택) — 입력받은 값만 넣는다 */
  overviewFields?: Array<{ label: string; value: string }>;
  /** 표지 아래 안내 상자 — null 이면 그리지 않는다(계획서가 아닌 문서 — lib/artifacts/document-render.ts). 없으면 기본 안내 */
  coverNotice?: string | null;
};

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
/* 왼쪽 · 오른쪽 여백 20mm — 정부 서식 설계기준(행정업무규정 시행규칙 별표: 위 · 좌우 20mm) */
const LEFT = 56.69;
const CONTENT_WIDTH = PAGE_WIDTH - LEFT * 2;
const BOTTOM = 72;
const TOP = 62;
/** 한 페이지에 들어갈 수 있는 본문 높이 */
const PAGE_BODY = PAGE_HEIGHT - BOTTOM - TOP;
/** 줄 머리에 오면 안 되는 글자(닫는 문장부호)와 줄 끝에 남으면 안 되는 글자(여는 괄호) */
const NO_LINE_START = /^[.,!?;:)\]}%·、。，．！？：；）」』〉》】”’…~]$/;
const NO_LINE_END = /^[(\[{「『〈《【“‘]$/;
const TABLE_HEAD_SIZE = 8.2;
const TABLE_BODY_SIZE = 7.7;
const TABLE_PAD = 6;
const CHART_HEIGHT = 168;
/*
 * 표는 이 높이(머리줄 포함 대여섯 줄)까지만 한 쪽에 통째로 둔다. 더 큰 표는 쪽을 넘겨 이어 그리고 머리줄을 다시 단다
 * (재검증 2026-10-22 2차: 12개월 누적 표를 통째로 다음 쪽으로 미느라 12쪽 아래 절반이 비었다).
 */
const KEEP_TABLE_WHOLE = 180;
/** 표를 시작하려면 이만큼은 한 쪽에 남아 있어야 한다 — 작은 표와 두 줄짜리 표는 통째로, 큰 표는 머리줄과 첫 줄. heights 는 머리줄부터 줄마다 높이 */
export function tableLead(heights: readonly number[]): number {
  const total = heights.reduce((sum, height) => sum + height, 0) + 15;
  return total <= KEEP_TABLE_WHOLE || (heights.length <= 3 && total <= PAGE_BODY) ? total : heights[0] + (heights[1] ?? 0) + 3;
}
/** 이 줄 앞에서 쪽을 넘길까 — 안 들어가면 넘기고, 마지막 한 줄만 다음 쪽에 홀로 남게 되면 그 앞 줄부터 함께 넘긴다. room 은 이 쪽에 남은 높이 */
export function breakTableBefore(heights: readonly number[], at: number, room: number): boolean {
  if (at < 1) return false;
  if (heights[at] + 3 > room) return true;
  return at > 1 && at === heights.length - 2 && heights[at] + heights[at + 1] + 3 > room;
}
/** 쪽을 넘겨 나누는 문단은 앞뒤 쪽에 이만큼 줄을 남긴다 */
const MIN_SPLIT_LINES = 2;
/** 제목이 다음 덩어리까지 내려다보는 깊이 — 장 → 절 → 소제목 → 여는 문장 → 표. 모자라면 아래 제목만 다음 쪽으로 가고 장 제목이 홀로 남는다 */
const LEAD_DEPTH = 6;
/* 공문서 양식 — 검정·회색만 쓴다(차트만 화면과 같은 색) */
const INK = "111111";
const BODY = "222222";
const MUTED = "5F6368";
const BORDER = "9AA0A6";
const FILL = "F1F2F4";
/** 앞의 짧은 문장이 여는 것 — 그 문장과 같은 쪽에 둔다 */
const OPENED = new Set(["table", "blockquote"]);
/** 상자('>' 글) — 글자 크기, 줄 높이, 안쪽 여백, 줄 사이 */
const QUOTE_SIZE = 9, QUOTE_LINE = 14, QUOTE_PAD = 10, QUOTE_GAP = 3, QUOTE_WIDTH = CONTENT_WIDTH - 32;

/** 장(2단계)은 띠 제목, 절(3단계)은 굵은 번호 제목, 그 아래는 '□' 소제목 */
function headingStyle(depth: number) {
  return { size: depth <= 2 ? 14 : depth === 3 ? 12.5 : 10.5, gap: depth <= 2 ? 14 : depth === 3 ? 10 : 6 };
}

function tableRecord(font: Buffer, tag: string) {
  const count = font.readUInt16BE(4);
  for (let index = 0; index < count; index += 1) {
    const offset = 12 + index * 16;
    if (font.toString("ascii", offset, offset + 4) === tag) {
      return { offset: font.readUInt32BE(offset + 8), length: font.readUInt32BE(offset + 12) };
    }
  }
  throw new Error(`PDF_FONT_TABLE_MISSING:${tag}`);
}

type Cmap12Group = { start: number; end: number; glyph: number };

export class TrueTypeFont {
  readonly unitsPerEm: number;
  readonly ascent: number;
  readonly descent: number;
  readonly bbox: [number, number, number, number];
  private readonly advances: number[];
  private readonly cmap12: Cmap12Group[];
  private readonly cmap4Offset: number | null;

  constructor(readonly data: Buffer) {
    const head = tableRecord(data, "head").offset;
    const hhea = tableRecord(data, "hhea").offset;
    const maxp = tableRecord(data, "maxp").offset;
    const hmtx = tableRecord(data, "hmtx").offset;
    this.unitsPerEm = data.readUInt16BE(head + 18);
    this.ascent = data.readInt16BE(hhea + 4);
    this.descent = data.readInt16BE(hhea + 6);
    this.bbox = [data.readInt16BE(head + 36), data.readInt16BE(head + 38), data.readInt16BE(head + 40), data.readInt16BE(head + 42)];
    const glyphCount = data.readUInt16BE(maxp + 4);
    const longMetrics = data.readUInt16BE(hhea + 34);
    this.advances = Array.from({ length: glyphCount }, (_, glyph) => {
      const metric = Math.min(glyph, longMetrics - 1);
      return data.readUInt16BE(hmtx + metric * 4);
    });

    const cmap = tableRecord(data, "cmap").offset;
    const cmapCount = data.readUInt16BE(cmap + 2);
    let format12Offset: number | null = null;
    let format4Offset: number | null = null;
    for (let index = 0; index < cmapCount; index += 1) {
      const record = cmap + 4 + index * 8;
      const platform = data.readUInt16BE(record);
      const encoding = data.readUInt16BE(record + 2);
      const subtable = cmap + data.readUInt32BE(record + 4);
      const format = data.readUInt16BE(subtable);
      if (format === 12 && (platform === 0 || (platform === 3 && encoding === 10))) format12Offset = subtable;
      if (format === 4 && (platform === 0 || platform === 3)) format4Offset = subtable;
    }
    this.cmap12 = [];
    if (format12Offset !== null) {
      const groups = data.readUInt32BE(format12Offset + 12);
      for (let index = 0; index < groups; index += 1) {
        const offset = format12Offset + 16 + index * 12;
        this.cmap12.push({ start: data.readUInt32BE(offset), end: data.readUInt32BE(offset + 4), glyph: data.readUInt32BE(offset + 8) });
      }
    }
    this.cmap4Offset = format4Offset;
  }

  glyph(codePoint: number) {
    let low = 0;
    let high = this.cmap12.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const group = this.cmap12[middle];
      if (codePoint < group.start) high = middle - 1;
      else if (codePoint > group.end) low = middle + 1;
      else return group.glyph + codePoint - group.start;
    }
    if (this.cmap4Offset === null || codePoint > 0xffff) return 0;
    const offset = this.cmap4Offset;
    const segmentCount = this.data.readUInt16BE(offset + 6) / 2;
    const endCodes = offset + 14;
    const startCodes = endCodes + segmentCount * 2 + 2;
    const deltas = startCodes + segmentCount * 2;
    const ranges = deltas + segmentCount * 2;
    for (let index = 0; index < segmentCount; index += 1) {
      const end = this.data.readUInt16BE(endCodes + index * 2);
      if (codePoint > end) continue;
      const start = this.data.readUInt16BE(startCodes + index * 2);
      if (codePoint < start) return 0;
      const delta = this.data.readInt16BE(deltas + index * 2);
      const range = this.data.readUInt16BE(ranges + index * 2);
      if (range === 0) return (codePoint + delta) & 0xffff;
      const glyphOffset = ranges + index * 2 + range + (codePoint - start) * 2;
      if (glyphOffset + 2 > this.data.length) return 0;
      const glyph = this.data.readUInt16BE(glyphOffset);
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }
    return 0;
  }

  width(glyph: number) {
    return this.advances[glyph] ?? this.advances[0] ?? this.unitsPerEm;
  }

  pdfMetric(value: number) {
    return Math.round(value * 1000 / this.unitsPerEm);
  }
}

function rgb(hex: string) {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((index) => (Number.parseInt(value.slice(index, index + 2), 16) / 255).toFixed(3)).join(" ");
}

function utf16Hex(codePoint: number) {
  if (codePoint <= 0xffff) return codePoint.toString(16).padStart(4, "0").toUpperCase();
  const adjusted = codePoint - 0x10000;
  const high = 0xd800 + (adjusted >> 10);
  const low = 0xdc00 + (adjusted & 0x3ff);
  return `${high.toString(16).padStart(4, "0")}${low.toString(16).padStart(4, "0")}`.toUpperCase();
}

type PdfPage = { commands: string[]; cursor: number; kind: "cover" | "summary" | "body"; title: string; chapter: string };

class PdfLayout {
  readonly pages: PdfPage[] = [];
  readonly unicodeByGlyph = new Map<number, number>();
  private page: PdfPage;
  /* 새 쪽이 물려받는 값 — 쪽 머리(문서 이름 · 장 이름)와 쪽 번호 모양을 정한다 */
  private kind: PdfPage["kind"] = "body";
  private title = "";
  private chapter = "";

  constructor(private readonly font: TrueTypeFont) {
    this.page = this.newPage();
  }

  private newPage() {
    const page: PdfPage = { commands: [], cursor: TOP, kind: this.kind, title: this.title, chapter: this.chapter };
    this.pages.push(page);
    this.page = page;
    return page;
  }

  addPage() {
    this.newPage();
  }

  ensure(height: number) {
    if (this.page.cursor + height > PAGE_HEIGHT - BOTTOM) this.newPage();
  }

  private encoded(text: string) {
    let output = "";
    for (const character of text) {
      const codePoint = character.codePointAt(0) ?? 32;
      const glyph = this.font.glyph(codePoint);
      if (glyph !== 0 && !this.unicodeByGlyph.has(glyph)) this.unicodeByGlyph.set(glyph, codePoint);
      output += glyph.toString(16).padStart(4, "0");
    }
    return output.toUpperCase();
  }

  textWidth(text: string, size: number) {
    let width = 0;
    for (const character of text) width += this.font.width(this.font.glyph(character.codePointAt(0) ?? 32));
    return width * size / this.font.unitsPerEm;
  }

  /**
   * 줄 나누기 — 한글 문서 규칙. 낱말(띄어쓰기) 단위로 나누고(word-break: keep-all), 한 줄보다 긴 낱말만 글자 단위로 자른다.
   * 글자 단위로 자를 때도 마침표·쉼표·닫는 괄호는 줄 머리에, 여는 괄호는 줄 끝에 홀로 두지 않는다
   * (실제 생성 2026-10-22: 줄 끝 '생깁니다' 뒤 마침표가 다음 줄 첫 글자로 내려갔다).
   */
  wrap(text: string, width: number, size: number) {
    const lines: string[] = [];
    const fits = (value: string) => this.textWidth(value.trimEnd(), size) <= width;
    for (const explicitLine of text.replace(/\r/g, "").split("\n")) {
      if (!explicitLine) {
        lines.push("");
        continue;
      }
      let line = "";
      for (const word of explicitLine.split(/(?<= )/)) {
        if (fits(line + word)) { line += word; continue; }
        if (line.trim()) { lines.push(line.trimEnd()); line = ""; }
        if (fits(word)) { line = word; continue; }
        for (const character of word) {
          if (!line || fits(line + character)) { line += character; continue; }
          const chars = [...line];
          // 닫는 문장부호가 줄 머리에 오거나 여는 괄호가 줄 끝에 남으면 앞 글자를 함께 내린다
          const carry = NO_LINE_START.test(character) || NO_LINE_END.test(chars.at(-1) ?? "") ? 1 + (NO_LINE_END.test(chars.at(-2) ?? "") ? 1 : 0) : 0;
          if (carry && chars.length > carry) {
            lines.push(chars.slice(0, -carry).join("").trimEnd());
            line = chars.slice(-carry).join("") + character;
          } else {
            lines.push(line.trimEnd());
            line = character.trimStart();
          }
        }
      }
      if (line.trim() || lines.length === 0) lines.push(line.trimEnd());
    }
    return lines;
  }

  drawText(text: string, x: number, top: number, options: { size: number; color?: string; width?: number; lineHeight?: number; bold?: boolean; align?: "left" | "right" | "center" }) {
    const size = options.size;
    const lineHeight = options.lineHeight ?? size * 1.55;
    const width = options.width ?? CONTENT_WIDTH;
    const lines = this.wrap(text, width, size);
    lines.forEach((line, index) => {
      if (!line) return;
      const baseline = PAGE_HEIGHT - top - index * lineHeight - size;
      const spare = Math.max(0, width - this.textWidth(line, size));
      const lineX = x + (options.align === "right" ? spare : options.align === "center" ? spare / 2 : 0);
      const command = `BT /F1 ${size.toFixed(2)} Tf ${rgb(options.color ?? BODY)} rg 1 0 0 1 ${lineX.toFixed(2)} ${baseline.toFixed(2)} Tm <${this.encoded(line)}> Tj ET`;
      this.page.commands.push(command);
      if (options.bold) this.page.commands.push(command.replace(`${lineX.toFixed(2)} ${baseline.toFixed(2)} Tm`, `${(lineX + 0.22).toFixed(2)} ${baseline.toFixed(2)} Tm`));
    });
    return lines.length * lineHeight;
  }

  text(text: string, options?: { size?: number; color?: string; indent?: number; gap?: number; bold?: boolean; width?: number }) {
    const size = options?.size ?? 10;
    const indent = options?.indent ?? 0;
    const width = options?.width ?? CONTENT_WIDTH - indent;
    const gap = options?.gap ?? 8;
    const lines = this.wrap(text, width, size);
    const lineHeight = size * 1.55;
    const height = Math.max(1, lines.length) * lineHeight;
    const draw = (part: string[]) => this.drawText(part.join("\n"), LEFT + indent, this.page.cursor, { size, color: options?.color, width, bold: options?.bold });
    if (this.page.cursor + height + gap > PAGE_HEIGHT - BOTTOM) {
      /* 긴 문단은 통째로 다음 쪽으로 미루지 않고 이어 쓴다 — 앞뒤 쪽에 두 줄 이상씩 남긴다 */
      const fit = Math.min(Math.floor((PAGE_HEIGHT - BOTTOM - this.page.cursor) / lineHeight), lines.length - MIN_SPLIT_LINES);
      if (fit >= MIN_SPLIT_LINES) {
        draw(lines.slice(0, fit));
        this.newPage();
        const rest = lines.slice(fit);
        draw(rest);
        this.page.cursor += rest.length * lineHeight + gap;
        return;
      }
      this.newPage();
    }
    draw(lines);
    this.page.cursor += height + gap;
  }

  rect(x: number, top: number, width: number, height: number, fill: string, stroke?: string) {
    const y = PAGE_HEIGHT - top - height;
    const operation = stroke ? "B" : "f";
    const strokeColor = stroke ? `${rgb(stroke)} RG 0.6 w ` : "";
    this.page.commands.push(`q ${rgb(fill)} rg ${strokeColor}${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re ${operation} Q`);
  }

  rule(top: number, color = BORDER, weight = 0.8, x = LEFT, width = CONTENT_WIDTH) {
    const y = PAGE_HEIGHT - top;
    this.page.commands.push(`q ${rgb(color)} RG ${weight} w ${x.toFixed(2)} ${y.toFixed(2)} m ${(x + width).toFixed(2)} ${y.toFixed(2)} l S Q`);
  }

  /**
   * 항목표(표지 · 일반 현황) — 회색 항목 칸과 값 칸. pairs 가 2면 한 줄에 두 쌍을 놓고, 홀수로 남은 마지막 항목은 줄 끝까지 넓힌다.
   * top 에서부터 그리고 높이를 돌려준다.
   */
  private fieldGrid(fields: Array<[string, string]>, pairs: 1 | 2, x: number, width: number, top: number) {
    const size = 9;
    const labelWidth = pairs === 2 ? 74 : 96;
    let y = top;
    for (let index = 0; index < fields.length; index += pairs) {
      const row = fields.slice(index, index + pairs);
      const cellWidth = width / row.length;
      const valueWidth = cellWidth - labelWidth;
      const lines = Math.max(...row.map(([, value]) => this.wrap(value, valueWidth - TABLE_PAD * 2, size).length));
      const height = Math.max(26, lines * 13 + 12);
      const inset = (count: number) => Math.max(4, (height - ((count - 1) * 13 + size * 0.9)) / 2 - size * 0.24);
      row.forEach(([label, value], column) => {
        const cellX = x + column * cellWidth;
        this.rect(cellX, y, labelWidth, height, FILL, BORDER);
        this.drawText(label, cellX + 4, y + inset(1), { size, color: INK, width: labelWidth - 8, lineHeight: 13, bold: true, align: "center" });
        this.rect(cellX + labelWidth, y, valueWidth, height, "FFFFFF", BORDER);
        this.drawText(value, cellX + labelWidth + TABLE_PAD, y + inset(lines), { size, width: valueWidth - TABLE_PAD * 2, lineHeight: 13 });
      });
      y += height;
    }
    this.rule(top, INK, 1.2, x, width);
    this.rule(y, INK, 0.8, x, width);
    return y - top;
  }

  cover(document: PdfDocumentInput, project: PdfProjectInput, first: boolean) {
    this.kind = "cover";
    if (first) this.page.kind = "cover"; else this.addPage();
    const titleLines = this.wrap(document.title, CONTENT_WIDTH - 40, 26).length;
    const typeTop = 218 + titleLines * 36 + 10;
    this.rule(190, INK, 2);
    this.drawText(document.title, LEFT + 20, 218, { size: 26, color: INK, width: CONTENT_WIDTH - 40, bold: true, lineHeight: 36, align: "center" });
    this.drawText(document.type, LEFT, typeTop, { size: 12, color: MUTED, align: "center" });
    this.rule(typeTop + 46, INK, 2);
    const date: [string, string] = ["작성일", officialDate(project.generatedAt)];
    const details: Array<[string, string]> = project.coverFields?.length
      ? [...project.coverFields.map((f) => [f.label, f.value] as [string, string]), date]
      : [["프로젝트", project.title], ["목표 고객", project.customer], ["수익 방식", project.model], ["문서 버전", document.versionLabel], date];
    const gridTop = Math.max(430, typeTop + 100);
    const noticeTop = Math.max(650, gridTop + this.fieldGrid(details, 1, LEFT + 60, CONTENT_WIDTH - 120, gridTop) + 36);
    if (project.coverNotice !== null) this.rect(LEFT, noticeTop, CONTENT_WIDTH, 50, FILL, BORDER);
    if (project.coverNotice !== null) this.drawText(project.coverNotice ?? (project.sample ? "이 문서는 화면 검증용 가상 사례입니다. 실제 사업 판단에는 사용할 수 없습니다." : "확정 표시가 없는 시장 수치와 가정은 인터뷰, 계약서, 견적서 또는 공식 자료로 다시 확인해야 합니다."), LEFT + 16, noticeTop + 12, { size: 9, color: MUTED, width: CONTENT_WIDTH - 32, lineHeight: 14 });
    this.kind = "body";
    this.title = document.title;
    this.chapter = "";
    this.addPage();
  }

  summary(summary: ExecutiveSummary) {
    this.kind = this.page.kind = "summary";
    const firstPageCount = this.pages.length;
    this.text(summary.title, { size: 19, color: "171C24", bold: true, gap: 6 });
    this.text(`한 장 사업 요약 | ${summary.planType}`, { size: 9, color: "596579", gap: 10 });
    for (const block of summary.blocks) {
      this.page.cursor += 6;
      this.text(block.title, { size: 10.5, color: "171C24", bold: true, gap: 4 });
      for (const line of block.lines) this.text(`${line.label}  ${line.value}  [${summaryBasisLabel(line.basis)}]`, { size: 9, color: "26303E", gap: 3 });
    }
    this.page.cursor += 7;
    this.text(summary.note, { size: 7.5, color: "657286", gap: 0 });
    if (this.pages.length !== firstPageCount) throw new Error("EXECUTIVE_SUMMARY_OVERFLOW");
  }

  private headingLines(text: string, depth: number) {
    const { size } = headingStyle(depth);
    return depth <= 2 ? this.wrap(text, CONTENT_WIDTH - 24, size).length : this.wrap(depth >= 4 ? `□ ${text}` : text, CONTENT_WIDTH, size).length;
  }

  private headingHeight(text: string, depth: number) {
    const { size, gap } = headingStyle(depth);
    return gap + this.headingLines(text, depth) * size * 1.55 + (depth <= 2 ? 26 : depth === 3 ? 7 : 5);
  }

  private heading(text: string, depth: number) {
    const { size, gap } = headingStyle(depth);
    this.page.cursor += gap;
    if (depth > 2) {
      this.text(depth >= 4 ? `□ ${text}` : text, { size, color: INK, bold: true, gap: depth === 3 ? 7 : 5 });
      return;
    }
    // 장 제목 띠 — 위는 굵은 검정 줄, 아래는 가는 줄
    const lines = this.headingLines(text, depth);
    const height = lines * size * 1.55 + 14;
    const top = this.page.cursor;
    this.rect(LEFT, top, CONTENT_WIDTH, height, FILL);
    this.rule(top, INK, 1.6);
    this.rule(top + height, INK, 0.6);
    this.drawText(text, LEFT + 12, top + (height - ((lines - 1) * size * 1.55 + size * 0.9)) / 2 - size * 0.24, { size, color: INK, width: CONTENT_WIDTH - 24, bold: true });
    this.page.cursor += height + 12;
  }

  private list(list: Tokens.List) {
    for (const line of blockLines([list])) {
      // 목차 줄('1.1 …')은 표시 없이 촘촘하게 — 한 장에 들어가도록
      this.text(line.mark ? `${line.mark} ${line.text}` : line.text, { indent: 12 + line.level * 14 + (line.mark || line.numbered ? 0 : 12), gap: line.numbered ? 2 : 5, ...(line.bold ? { bold: true, color: INK } : {}) });
    }
  }

  /** 상자에 그릴 줄 — 글머리표 뒤로 글을 맞추고, 문단과 항목 사이를 조금 띄운다 */
  private quoteRows(tokens: Token[]) {
    return blockLines(tokens).flatMap((line, at) => {
      const x = line.level * 12, hang = line.mark ? this.textWidth(`${line.mark} `, QUOTE_SIZE) : 0;
      return this.wrap(line.text, QUOTE_WIDTH - x - hang, QUOTE_SIZE).map((text, row) => ({ text, mark: row ? "" : line.mark, x, hang, bold: line.bold, gap: at && !row ? QUOTE_GAP : 0 }));
    });
  }

  /** 상자 높이 — 첫 줄 위의 띄움은 빼고 센다 */
  private quoteHeight(rows: ReadonlyArray<{ gap: number }>) {
    return Math.max(38, rows.reduce((sum, row, at) => sum + QUOTE_LINE + (at ? row.gap : 0), 0) + QUOTE_PAD * 2);
  }

  private quote(tokens: Token[]) {
    let rows = this.quoteRows(tokens);
    if (!rows.length) return;
    // 한 쪽에 드는 상자는 통째로 두고, 한 쪽보다 긴 상자만 쪽마다 나눠 그린다
    if (this.quoteHeight(rows) + 10 <= PAGE_BODY) this.ensure(this.quoteHeight(rows) + 10);
    while (rows.length) {
      let fit = rows.length;
      while (fit > 1 && this.page.cursor + this.quoteHeight(rows.slice(0, fit)) > PAGE_HEIGHT - BOTTOM) fit -= 1;
      if (fit < Math.min(MIN_SPLIT_LINES, rows.length) && this.page.cursor > TOP) { this.newPage(); continue; }
      const part = rows.slice(0, fit), height = this.quoteHeight(part), top = this.page.cursor;
      rows = rows.slice(fit);
      this.rect(LEFT, top, CONTENT_WIDTH, height, FILL);
      this.rect(LEFT, top, 3, height, INK);
      let y = top + QUOTE_PAD - 1;
      part.forEach((row, at) => {
        y += at ? row.gap : 0;
        const x = 70 + row.x, style = { size: QUOTE_SIZE, lineHeight: QUOTE_LINE, ...(row.bold ? { bold: true, color: INK } : {}) };
        if (row.mark) this.drawText(row.mark, x, y, style);
        this.drawText(row.text, x + row.hang, y, { ...style, width: QUOTE_WIDTH - row.x - row.hang + 1 });
        y += QUOTE_LINE;
      });
      this.page.cursor += height + 10;
      if (rows.length) this.newPage();
    }
  }

  /** tokens[index] 부터 '떼어 놓으면 안 되는 앞부분'의 높이 — 제목이면 다음 덩어리의 첫 부분까지 더한다 */
  private leadHeight(tokens: Token[], index: number, depth = 0): number {
    const token = tokens[index];
    if (!token) return 0;
    const nextIndex = () => { for (let i = index + 1; i < tokens.length; i += 1) if (tokens[i].type !== "space") return i; return -1; };
    if (token.type === "heading") {
      const next = nextIndex();
      return this.headingHeight(inlineText(token.tokens, token.text), token.depth) + (next >= 0 && depth < LEAD_DEPTH ? this.leadHeight(tokens, next, depth + 1) : 0);
    }
    // 문단·목록은 쪽을 넘겨 나뉠 수 있으므로 첫 몇 줄만(제목과 함께 둘 만큼)
    if (token.type === "paragraph") {
      const lead = splitLeadLabel(token.tokens);
      const body = lead ? inlineText(lead.rest) : inlineText(token.tokens, token.text);
      const next = nextIndex();
      // 머리말('□ 문제')만 있는 문단은 소제목처럼 다음 덩어리와 함께 잰다
      const lines = body ? this.wrap(body, CONTENT_WIDTH, 10).length : 0;
      // 표나 상자를 여는 한두 줄('… 인터넷에서 찾은 값입니다' · '부동산에 이렇게 읽습니다.')은 그것과 같은 쪽에 둔다
      const table = lines && lines <= 2 && next >= 0 && depth < LEAD_DEPTH && OPENED.has(tokens[next].type) ? this.leadHeight(tokens, next, depth + 1) : 0;
      return (lead ? this.headingHeight(lead.label, 4) : 0) + table
        + (body ? Math.min(3, lines) * 15.5 + 8 : next >= 0 && depth < LEAD_DEPTH ? this.leadHeight(tokens, next, depth + 1) : 0);
    }
    if (token.type === "list") {
      const [first] = blockLines([token]);
      return first ? Math.min(3, this.wrap(`ㅇ ${first.text}`, CONTENT_WIDTH - 12, 10).length) * 15.5 + 5 : 0;
    }
    if (token.type === "blockquote") return this.quoteHeight(this.quoteRows(token.tokens ?? [])) + 10;
    if (token.type === "table") {
      const { rows } = this.measureTable(token as Tokens.Table);
      // 작은 표는 통째로 옮겨지므로 표 전체, 큰 표는 머리줄과 첫 줄(나머지는 쪽을 넘겨 이어 그린다)
      return tableLead(rows.map(row => row.height));
    }
    if (token.type === "code") return (token as Tokens.Code).lang === CHART_FENCE_LANG ? CHART_HEIGHT + 34 : this.wrap(token.text, CONTENT_WIDTH - 12, 8).length * 12.4 + 8;
    return 24;
  }

  blocks(document: PdfDocumentInput, overviewFields?: Array<{ label: string; value: string }>) {
    const tokens = lexPlanMarkdown(document.markdown);
    let skippedTitle = false;
    let overview = overviewFields?.length ? overviewFields : null;
    for (const [index, token] of tokens.entries()) {
      if (token.type === "heading") {
        if (!skippedTitle && token.depth === 1) { skippedTitle = true; continue; }
        const text = inlineText(token.tokens, token.text);
        if (token.depth <= 2) this.chapter = text;
        if (overview && token.depth === 2 && /^\d+\.\s/.test(text)) {
          // 첫 장은 새 쪽에서 시작하고(목차와 나눈다) 장 제목 바로 아래에 '일반 현황' 표를 둔다
          if (this.page.cursor > TOP) this.newPage(); else this.page.chapter = text;
          this.heading(text, 2);
          this.heading("일반 현황", 4);
          this.page.cursor += this.fieldGrid(overview.map((field) => [field.label, field.value]), 2, LEFT, CONTENT_WIDTH, this.page.cursor) + 14;
          overview = null;
          continue;
        }
        /*
         * 제목은 다음 덩어리와 같은 쪽에 둔다 — 제목 바로 뒤가 또 제목(장 → 절)이거나 표면, 그 뒤 첫 덩어리까지 함께 잰다.
         * (실제 생성 2026-10-22: '2.2 핵심 고객'만 5쪽 맨 아래에 남고 본문은 6쪽에서 시작했다.)
         */
        const together = this.leadHeight(tokens, index);
        this.ensure(together <= PAGE_BODY ? together : this.headingHeight(text, token.depth) + 24);
        if (token.depth <= 2 && this.page.cursor === TOP) this.page.chapter = text;
        this.heading(text, token.depth);
        continue;
      }
      if (token.type === "paragraph") {
        const lead = splitLeadLabel(token.tokens);
        if (lead) {
          // 굵은 머리말로 시작하는 문단('**문제.** …')은 머리말을 '□ 문제' 줄로 올린다
          const rest = inlineText(lead.rest);
          this.ensure(Math.min(this.leadHeight(tokens, index), PAGE_BODY));
          this.heading(lead.label, 4);
          if (rest) this.text(rest);
          continue;
        }
        // 표나 상자를 여는 한두 줄은 그것과 함께 넘긴다
        const after = tokens.slice(index + 1).find((next) => next.type !== "space");
        if (after && OPENED.has(after.type) && this.wrap(inlineText(token.tokens, token.text), CONTENT_WIDTH, 10).length <= 2) this.ensure(Math.min(this.leadHeight(tokens, index), PAGE_BODY));
        // 목차의 장 이름처럼 통째로 굵은 문단은 굵게 둔다
        const allBold = token.tokens?.length === 1 && token.tokens[0].type === "strong";
        this.text(inlineText(token.tokens, token.text), allBold ? { bold: true, color: INK } : undefined);
        continue;
      }
      if (token.type === "blockquote") {
        this.quote(token.tokens ?? []);
        continue;
      }
      if (token.type === "list") {
        this.list(token as Tokens.List);
        this.page.cursor += 3;
        continue;
      }
      if (token.type === "table") {
        this.table(token as Tokens.Table);
        continue;
      }
      if (token.type === "hr") {
        this.ensure(24);
        this.page.cursor += 8;
        this.rule(this.page.cursor);
        this.page.cursor += 14;
        continue;
      }
      if (token.type === "code") {
        if ((token as Tokens.Code).lang === CHART_FENCE_LANG) {
          const spec = parseChartSpec(token.text);
          // 형식이 어긋나면 원시 JSON을 문서에 흘리지 않는다
          if (spec) this.planChart(spec.points, spec.breakEvenMonth, spec.kind, spec.title);
          continue;
        }
        this.text(token.text, { size: 8, color: MUTED, indent: 12 });
      }
    }
  }

  /**
   * 손익 차트 — 0선을 기준으로 적자·흑자를 나눠 보여준다.
   * 누적은 선, 월별은 막대. 웹 문서(chartToSvg)와 같은 규칙이다.
   */
  private planChart(
    points: Array<{ label: string; value: number }>,
    breakEvenMonth: number | null,
    kind: "cumulative" | "monthly" = "cumulative",
    title = "",
  ) {
    const height = CHART_HEIGHT;
    const padL = 54;
    const padT = 16;
    const padB = 20;
    const caption = title ? 18 : 0;
    this.ensure(caption + height + 16);
    // 화면 차트와 같은 제목을 단다 — 제목이 없으면 무슨 선인지 알 수 없었다
    if (caption) {
      this.drawText(title, LEFT, this.page.cursor, { size: 9, color: INK, bold: true, width: CONTENT_WIDTH - 60 });
      this.drawText("(단위: 원)", LEFT + Math.min(CONTENT_WIDTH - 60, this.textWidth(title, 9) + 6), this.page.cursor + 1, { size: 7.5, color: "8B95A1", width: 60 });
      this.page.cursor += caption;
    }
    const top = this.page.cursor;
    const plotW = CONTENT_WIDTH - padL - 8;
    const plotH = height - padT - padB;

    this.rect(LEFT, top, CONTENT_WIDTH, height, "FCFDFE", "E5E8EB");

    const { min, max } = chartScale(points);
    const range = max - min || 1;
    // PDF 좌표계는 아래가 원점이므로 y를 뒤집어 계산한다
    const px = (i: number) => LEFT + padL + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
    const py = (v: number) => PAGE_HEIGHT - (top + padT) - plotH + ((v - min) / range) * plotH;

    // 눈금선 + 축 라벨 — 웹과 같은 반올림 눈금을 쓴다(0 / 100만 / 200만 …)
    for (const value of chartTicks(points)) {
      const y = py(value);
      this.page.commands.push(`q ${rgb("E9EDF2")} RG 0.6 w ${px(0).toFixed(2)} ${y.toFixed(2)} m ${px(points.length - 1).toFixed(2)} ${y.toFixed(2)} l S Q`);
      this.drawText(shortWon(Math.round(value)), LEFT + 8, PAGE_HEIGHT - y - 3.2, { size: 6.6, color: "8B95A1", width: padL - 12 });
    }

    // 0선
    const zero = py(0);
    this.page.commands.push(`q ${rgb("8B95A1")} RG 1 w ${px(0).toFixed(2)} ${zero.toFixed(2)} m ${px(points.length - 1).toFixed(2)} ${zero.toFixed(2)} l S Q`);

    if (kind === "monthly") {
      // 월별은 달마다 끊긴 값이라 막대로 — 웹(chartToSvg)과 같은 규칙
      const slot = points.length > 1 ? plotW / (points.length - 1) : plotW;
      const barW = Math.max(2, Math.min(7, slot * 0.19)); /* 키트 비율 — 칸의 19% */
      points.forEach((p, i) => {
        const yv = py(p.value);
        const h = Math.abs(yv - zero);
        const bottom = Math.min(yv, zero);
        this.page.commands.push(
          `q ${rgb(p.value < 0 ? "D6455D" : "4A3AFF")} rg ${(px(i) - barW / 2).toFixed(2)} ${bottom.toFixed(2)} ${barW.toFixed(2)} ${Math.max(h, 0.6).toFixed(2)} re f Q`,
        );
      });
    } else {
      // 누적은 이어지는 값이라 선
      const path = points.map((p, i) => `${px(i).toFixed(2)} ${py(p.value).toFixed(2)} ${i === 0 ? "m" : "l"}`).join(" ");
      this.page.commands.push(`q ${rgb("4A3AFF")} RG 1.6 w 1 j 1 J ${path} S Q`);

      // 각 점 — 적자는 붉게, 흑자는 주색으로
      points.forEach((p, i) => {
        this.page.commands.push(
          `q ${rgb(p.value < 0 ? "D6455D" : "4A3AFF")} rg ${(px(i) - 1.4).toFixed(2)} ${(py(p.value) - 1.4).toFixed(2)} 2.8 2.8 re f Q`,
        );
      });
    }

    // 흑자 전환 지점
    if (breakEvenMonth && breakEvenMonth <= points.length) {
      const mx = px(breakEvenMonth - 1);
      this.page.commands.push(`q ${rgb("0F9D66")} RG 0.8 w [3 2] 0 d ${mx.toFixed(2)} ${py(min).toFixed(2)} m ${mx.toFixed(2)} ${py(max).toFixed(2)} l S Q`);
      this.drawText(`${breakEvenMonth}개월차 월 흑자 전환`, Math.min(mx + 4, LEFT + CONTENT_WIDTH - 90), top + padT, { size: 7, color: "0F9D66", width: 90, bold: true });
    }

    // x축 라벨(격월)
    // 라벨 가운데를 점에 맞추고 글자 폭만큼 칸을 준다 — 예전엔 폭 24pt 라 '11개월차'가 두 줄로 쪼개졌다
    points.forEach((p, i) => {
      if (i % 2 !== 0 && i !== points.length - 1) return;
      const labelWidth = this.textWidth(p.label, 6.6) + 1;
      const x = Math.min(Math.max(px(i) - labelWidth / 2, LEFT + 4), LEFT + CONTENT_WIDTH - labelWidth - 4);
      this.drawText(p.label, x, top + height - padB + 6, { size: 6.6, color: "8B95A1", width: labelWidth + 1 });
    });

    this.page.cursor += height + 14;
  }

  /**
   * 표 칸 폭 — 내용에 맞춘다(브라우저 자동 표 배치와 같은 방식). 예전엔 열마다 같은 폭이라 '월'·'주차' 같은 짧은 열이
   * 줄글 열만큼 넓고 줄글은 좁은 칸에서 길게 늘어졌다. 숫자 열은 화면처럼 오른쪽에 맞춘다.
   */
  private measureTable(token: Tokens.Table) {
    const rows = [token.header, ...token.rows].map(row => row.map(cell => inlineText(cell.tokens, cell.text)));
    const columns = token.header.length;
    const size = (rowIndex: number) => rowIndex === 0 ? TABLE_HEAD_SIZE : TABLE_BODY_SIZE;
    const minimum: number[] = [], maximum: number[] = [];
    for (let column = 0; column < columns; column += 1) {
      let longestWord = 0, longestLine = 0;
      rows.forEach((row, rowIndex) => {
        const value = row[column] ?? "";
        for (const line of value.split("\n")) longestLine = Math.max(longestLine, this.textWidth(line, size(rowIndex)));
        for (const word of value.split(/\s+/)) longestWord = Math.max(longestWord, this.textWidth(word, size(rowIndex)));
      });
      minimum.push(Math.min(CONTENT_WIDTH * 0.45, Math.max(26, longestWord + TABLE_PAD * 2 + 1)));
      maximum.push(Math.max(minimum[column], longestLine + TABLE_PAD * 2 + 1));
    }
    const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
    let widths: number[];
    if (sum(maximum) <= CONTENT_WIDTH) {
      const spare = CONTENT_WIDTH - sum(maximum);
      widths = maximum.map(value => value + spare * value / sum(maximum));
    } else if (sum(minimum) >= CONTENT_WIDTH) {
      widths = minimum.map(value => value * CONTENT_WIDTH / sum(minimum));
    } else {
      const spare = CONTENT_WIDTH - sum(minimum);
      const stretch = sum(maximum.map((value, column) => value - minimum[column])) || 1;
      widths = minimum.map((value, column) => value + spare * (maximum[column] - minimum[column]) / stretch);
    }
    // 정렬은 화면과 같다 — 머리줄 정렬, 없으면 금액 열은 오른쪽(lexPlanMarkdown 이 정해 둔다)
    const aligns = Array.from({ length: columns }, (_, column) => token.align[column] === "right" ? "right" as const : token.align[column] === "center" ? "center" as const : "left" as const);
    const measured = rows.map((values, rowIndex) => {
      const lineCounts = values.map((value, column) => this.wrap(value, widths[column] - TABLE_PAD * 2, size(rowIndex)).length);
      const lines = Math.max(...lineCounts);
      return { values, lines, height: Math.max(28, lines * 12 + 12) };
    });
    return { widths, aligns, rows: measured };
  }

  /**
   * 표 — 작은 표는 한 쪽에 통째로, 큰 표는 머리줄과 첫 줄만 붙여 두고 나머지는 쪽을 넘겨 이어 그린다.
   * 넘어간 쪽 첫머리에는 머리줄을 다시 그린다(무슨 칸인지 알 수 있게).
   */
  private table(token: Tokens.Table) {
    const { widths, aligns, rows } = this.measureTable(token), heights = rows.map(row => row.height);
    this.ensure(tableLead(heights));
    const drawRow = ({ values, lines, height }: { values: string[]; lines: number; height: number }, header: boolean) => {
      const top = this.page.cursor;
      /* 글 덩어리를 칸 세로 가운데에 — 예전엔 늘 위 5pt 에 붙어 한 줄 칸은 위 7pt·아래 14pt 로 쏠려 보였다(점검 r41-B).
         한 줄의 보이는 높이는 글자 크기의 약 0.9배, 첫 줄 글자 윗부분은 줄 위에서 약 0.24배 아래에 있다 */
      const size = header ? TABLE_HEAD_SIZE : TABLE_BODY_SIZE;
      const inset = Math.max(4, (height - ((lines - 1) * 12 + size * 0.9)) / 2 - size * 0.24);
      let x = LEFT;
      values.forEach((value, columnIndex) => {
        const width = widths[columnIndex];
        this.rect(x, top, width, height, header ? FILL : "FFFFFF", BORDER);
        // 머리줄은 가운데(숫자 열은 값과 같은 쪽)
        this.drawText(value, x + TABLE_PAD, top + inset, { size, color: header ? INK : BODY, width: width - TABLE_PAD * 2, lineHeight: 12, bold: header, align: header && aligns[columnIndex] === "left" ? "center" : aligns[columnIndex] });
        x += width;
      });
      // 표 위아래는 검정 줄로 닫는다(공문서 표)
      if (header) this.rule(top, INK, 1.2);
      this.page.cursor += height;
    };
    rows.forEach((row, rowIndex) => {
      if (breakTableBefore(heights, rowIndex, PAGE_HEIGHT - BOTTOM - this.page.cursor)) {
        this.rule(this.page.cursor, INK, 0.8);
        this.newPage();
        drawRow(rows[0], true);
      } else this.ensure(row.height + 3);
      drawRow(row, rowIndex === 0);
    });
    this.rule(this.page.cursor, INK, 0.8);
    this.page.cursor += 12;
  }

  addFooters(projectTitle: string) {
    this.pages.forEach((page, index) => {
      const previous = this.page;
      this.page = page;
      if (page.kind === "summary") {
        const pageText = `${index + 1} / ${this.pages.length}`;
        this.drawText(projectTitle, LEFT, 28, { size: 7.5, color: "718078", width: CONTENT_WIDTH });
        const pageWidth = this.textWidth(pageText, 7.5);
        this.drawText(pageText, PAGE_WIDTH - LEFT - pageWidth, PAGE_HEIGHT - 39, { size: 7.5, color: "718078", width: pageWidth + 2 });
      } else if (page.kind === "body") {
        // 쪽 머리: 문서 이름 · 장 이름(한 줄만), 쪽 번호는 아래 가운데 '- n -'
        const half = CONTENT_WIDTH / 2 - 8;
        this.drawText(this.wrap(page.title, half, 7.5)[0] ?? "", LEFT, 32, { size: 7.5, color: MUTED, width: half });
        this.drawText(this.wrap(page.chapter, half, 7.5)[0] ?? "", LEFT + CONTENT_WIDTH - half, 32, { size: 7.5, color: MUTED, width: half, align: "right" });
        this.rule(47, BORDER, 0.5);
        this.drawText(`- ${index + 1} -`, LEFT, PAGE_HEIGHT - 39, { size: 8, color: MUTED, align: "center" });
      }
      this.page = previous;
    });
  }
}

function stream(dictionary: string, data: Buffer) {
  return Buffer.concat([Buffer.from(`<< ${dictionary} /Length ${data.length} >>\nstream\n`, "ascii"), data, Buffer.from("\nendstream", "ascii")]);
}

function toUnicodeCmap(unicodeByGlyph: Map<number, number>) {
  const entries = [...unicodeByGlyph.entries()].sort((left, right) => left[0] - right[0]);
  const chunks: string[] = [];
  for (let index = 0; index < entries.length; index += 100) {
    const group = entries.slice(index, index + 100);
    chunks.push(`${group.length} beginbfchar\n${group.map(([glyph, codePoint]) => `<${glyph.toString(16).padStart(4, "0").toUpperCase()}> <${utf16Hex(codePoint)}>`).join("\n")}\nendbfchar`);
  }
  return Buffer.from(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /TodayStartupUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${chunks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`, "ascii");
}

class PdfObjects {
  private readonly values: Buffer[] = [];

  reserve() {
    this.values.push(Buffer.alloc(0));
    return this.values.length;
  }

  add(value: string | Buffer) {
    const id = this.reserve();
    this.set(id, value);
    return id;
  }

  set(id: number, value: string | Buffer) {
    this.values[id - 1] = typeof value === "string" ? Buffer.from(value, "ascii") : value;
  }

  build(rootId: number) {
    const parts = [Buffer.from("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n", "binary")];
    const offsets = [0];
    let length = parts[0].length;
    this.values.forEach((value, index) => {
      offsets.push(length);
      const object = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, "ascii"), value, Buffer.from("\nendobj\n", "ascii")]);
      parts.push(object);
      length += object.length;
    });
    const xref = length;
    const lines = [`xref`, `0 ${this.values.length + 1}`, "0000000000 65535 f "];
    offsets.slice(1).forEach((offset) => lines.push(`${offset.toString().padStart(10, "0")} 00000 n `));
    lines.push(`trailer`, `<< /Size ${this.values.length + 1} /Root ${rootId} 0 R >>`, `startxref`, String(xref), `%%EOF`);
    parts.push(Buffer.from(`${lines.join("\n")}\n`, "ascii"));
    return Buffer.concat(parts);
  }
}

/** 줄 나누기 확인용(테스트) — PDF 본문과 같은 규칙으로 text 를 width(pt) 안에서 나눈 줄들 */
export function wrapPdfText(fontBytes: Buffer | Uint8Array, text: string, width: number, size = 10): string[] {
  return new PdfLayout(new TrueTypeFont(Buffer.from(fontBytes))).wrap(text, width, size);
}

export function renderLightweightPdf(documents: PdfDocumentInput[], project: PdfProjectInput, fontBytes: Buffer | Uint8Array) {
  const font = new TrueTypeFont(Buffer.from(fontBytes));
  const layout = new PdfLayout(font);
  documents.forEach((document, index) => {
    if (document.executiveSummary) {
      if (index) layout.addPage();
      layout.summary(document.executiveSummary);
    } else {
      layout.cover(document, project, index === 0);
      layout.blocks(document, project.overviewFields);
    }
  });
  layout.addFooters(project.title);

  const objects = new PdfObjects();
  const catalogId = objects.reserve();
  const pagesId = objects.reserve();
  const usedGlyphs = [...layout.unicodeByGlyph.keys()].sort((left, right) => left - right);
  // 실제 쓰인 글리프만 담은 서브셋을 임베드한다(4MB → 수백KB). 실패 시 전체 폰트로 폴백.
  const embeddedFont = subsetTrueType(font.data, usedGlyphs) ?? font.data;
  const fontFileId = objects.add(stream(`/Length1 ${embeddedFont.length}`, embeddedFont));
  const descriptorId = objects.add(`<< /Type /FontDescriptor /FontName /NanumGothic /Flags 32 /FontBBox [${font.bbox.map((value) => font.pdfMetric(value)).join(" ")}] /ItalicAngle 0 /Ascent ${font.pdfMetric(font.ascent)} /Descent ${font.pdfMetric(font.descent)} /CapHeight ${font.pdfMetric(font.ascent)} /StemV 80 /FontFile2 ${fontFileId} 0 R >>`);
  const widths = usedGlyphs.map((glyph) => `${glyph} [${font.pdfMetric(font.width(glyph))}]`).join(" ");
  const cidFontId = objects.add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NanumGothic /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /DW 1000 /W [${widths}] /CIDToGIDMap /Identity >>`);
  const unicodeId = objects.add(stream("", toUnicodeCmap(layout.unicodeByGlyph)));
  const fontId = objects.add(`<< /Type /Font /Subtype /Type0 /BaseFont /NanumGothic /Encoding /Identity-H /DescendantFonts [${cidFontId} 0 R] /ToUnicode ${unicodeId} 0 R >>`);
  const pageIds: number[] = [];
  layout.pages.forEach((page) => {
    const content = Buffer.from(page.commands.join("\n"), "ascii");
    const contentId = objects.add(stream("", content));
    pageIds.push(objects.add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`));
  });
  objects.set(pagesId, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
  objects.set(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  return objects.build(catalogId);
}
