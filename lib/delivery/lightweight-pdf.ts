import type { Token, Tokens } from "marked";
import { lexPlanMarkdown, splitLeadLabel } from "../plan-builder/markdown";
import { summaryBasisLabel, type ExecutiveSummary } from "../plan-builder/executive-summary";
import { CHART_FENCE_LANG, parseChartSpec, chartScale, chartTicks, shortWon } from "../plan-builder/chart";
import { subsetTrueType } from "./font-subset";
import { blockLines, inlineText, tableText } from "./block-lines";
import { chapterName, FORM, isAppendix, isBoxTitle, isTableName, NOTE_LENGTH, type FormField, type PlanForm } from "./form-style";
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
  /** 정부 양식의 첫 쪽과 요약 표(선택) — 주면 표지 대신 제목 띠 · 일반현황 · 목차로 시작하고, 본문을 '◦ → -' 차례로 그린다(plan-form.ts) */
  form?: PlanForm;
  /** 표지 아래 안내 상자 — null 이면 그리지 않는다(계획서가 아닌 문서 — lib/artifacts/document-render.ts). 없으면 기본 안내 */
  coverNotice?: string | null;
};

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
/* 왼쪽 · 오른쪽 여백 20mm — 정부 서식 설계기준(행정업무규정 시행규칙 별표: 위 · 좌우 20mm) */
const LEFT = 56.69;
const CONTENT_WIDTH = PAGE_WIDTH - LEFT * 2;
const BOTTOM = 64;
const TOP = LEFT;
/** 한 페이지에 들어갈 수 있는 본문 높이 */
const PAGE_BODY = PAGE_HEIGHT - BOTTOM - TOP;
/** 줄 머리에 오면 안 되는 글자(닫는 문장부호)와 줄 끝에 남으면 안 되는 글자(여는 괄호) */
const NO_LINE_START = /^[.,!?;:)\]}%·、。，．！？：；）」』〉》】”’…~]$/;
const NO_LINE_END = /^[(\[{「『〈《【“‘]$/;
/** 한 덩어리로 다루는 수 — '109,920,000원' · '-4.5%' · '12개월'. 줄이 모자라도 수 한가운데서 자르지 않는다 */
const NUMBER_PIECE = /[-−]?\d(?:[\d,.]*\d)?(?:[만억천백]?원|개월|[만억천백%가-힣])?|[\s\S]/gu;
/** 줄을 나눌 수 있는 빈칸 — '1,234만 원'의 빈칸은 아니다 */
const BREAKS = /(?<=(?<!\d[만억천]) )|(?<=\d[만억천] )(?!원)/;
const TABLE_SIZE = FORM.table;
const TABLE_LINE = 14.5;
const TABLE_PAD = 6;
/** 표에 수가 많아 폭이 모자랄 때 차례로 줄이는 [글자 크기, 좌우 여백] — 앞의 넷까지는 양식의 가장 작은 글자(9pt)보다 작지 않다 */
const TABLE_FITS: ReadonlyArray<readonly [number, number]> = [[TABLE_SIZE, TABLE_PAD], [TABLE_SIZE, 4], [9.5, 3.5], [9, 3], [8.5, 3], [8, 2.5], [7.5, 2.5], [7, 2]];
/** 칸 안에서 자르지 않는 수 — '1,234만 원'은 빈칸까지 하나다 */
const NUMBER_IN_CELL = /[-−]?\d(?:[\d,.]*\d)?(?:[만억천백] ?원|개월|[만억천백원%가-힣])?/gu;
const CHART_HEIGHT = 176, CHART_TEXT = FORM.source;
/*
 * 표는 이 높이(머리줄 포함 대여섯 줄)까지만 한 쪽에 통째로 둔다. 더 큰 표는 쪽을 넘겨 이어 그리고 머리줄을 다시 단다
 * (재검증 2026-10-22 2차: 12개월 누적 표를 통째로 다음 쪽으로 미느라 12쪽 아래 절반이 비었다).
 */
const KEEP_TABLE_WHOLE = 230;
/** 표를 시작하려면 이만큼은 한 쪽에 남아 있어야 한다 — 작은 표와 두 줄짜리 표는 통째로, 큰 표는 머리줄과 첫 줄. heights 는 머리줄부터 줄마다 높이 */
export function tableLead(heights: readonly number[]): number {
  const total = heights.reduce((sum, height) => sum + height, 0) + 15;
  return total <= KEEP_TABLE_WHOLE || (heights.length <= 3 && total <= PAGE_BODY) ? total : heights[0] + (heights[1] ?? 0) + 3;
}
/**
 * 이 줄 앞에서 쪽을 넘길까 — 안 들어가면 넘기고, 마지막 한 줄만 다음 쪽에 홀로 남게 되면 그 앞 줄부터 함께 넘긴다. room 은 이 쪽에 남은 높이,
 * tail 은 표 바로 아래 딸린 줄(출처 · 안내)의 높이 — 마지막 줄은 딸린 줄까지 들어갈 때만 이 쪽에 둔다
 */
export function breakTableBefore(heights: readonly number[], at: number, room: number, tail = 0): boolean {
  if (at < 1) return false;
  if (heights[at] + 3 + (at === heights.length - 1 ? tail : 0) > room) return true;
  return at > 1 && at === heights.length - 2 && heights[at] + heights[at + 1] + 3 + tail > room;
}
/** 딸린 줄은 이 높이(안내 대여섯 줄)까지 위의 글과 붙여 둔다 — 더 길면 넘치는 만큼은 이어 쓴다 */
const KEEP_TAIL = 120;
/** 상자는 이 높이까지 통째로 옮긴다 — 한 쪽에서 위의 제목들(장 · 절 · 소제목과 여는 말)이 놓일 자리를 뺀 만큼. 더 길면 쪽마다 나눠 그려 제목과 떨어지지 않게 한다 */
const KEEP_QUOTE_WHOLE = PAGE_BODY - 160;
/** 쪽을 넘겨 나누는 문단은 앞뒤 쪽에 이만큼 줄을 남긴다 */
const MIN_SPLIT_LINES = 2;
/** 제목이 다음 덩어리까지 내려다보는 깊이 — 장 → 절 → 소제목 → 여는 문장 → 표. 모자라면 아래 제목만 다음 쪽으로 가고 장 제목이 홀로 남는다 */
const LEAD_DEPTH = 6;
/* 공문서 양식 — 검정과 회색만 쓴다. 값은 form-style.ts 한 곳 */
const INK = FORM.ink, BODY = FORM.body_ink, MUTED = FORM.muted, BORDER = FORM.line, FILL = FORM.grey;
/** '◦' 아래 글이 시작하는 자리와, 본문 높이를 미리 잴 때 쓰는 폭(가장 좁은 줄) */
const STEP = 13, BODY_WIDTH = CONTENT_WIDTH - STEP * 3, BODY_LINE = FORM.body * FORM.leading;
/** 표의 칸 — page 는 목차의 쪽수 자리(본문을 다 그린 뒤 채운다), repeat 는 다음 쪽에도 다시 적는 항목 이름, middle 은 제 글만으로 세로 가운데 */
type GridCell = {
  x: number; width: number; pad: number; right?: number; fill: string; color: string; bold?: boolean; align?: "left" | "right" | "center"; middle?: boolean; repeat?: boolean;
  lines: Array<{ text: string; mark?: string; hang?: number; page?: string }>;
};
/** 앞의 짧은 문장이 여는 것 — 그 문장과 같은 쪽에 둔다 */
const OPENED = new Set(["table", "blockquote"]);
/** 상자('>' 글) — 글자 크기, 줄 높이, 안쪽 여백, 줄 사이 */
const QUOTE_SIZE = 10.5, QUOTE_LINE = 16.5, QUOTE_PAD = 10, QUOTE_GAP = 3, QUOTE_WIDTH = CONTENT_WIDTH - 32;

/** 장(2단계)은 검은 테두리 이름표, 절(3단계)은 '1-1.' 굵은 제목, 그 아래(4단계)는 '◦' 줄, 더 아래는 '-' 줄 */
function headingStyle(depth: number) {
  if (depth <= 2) return { size: FORM.chapter, gap: 18, after: 12 };
  if (depth === 3) return { size: FORM.section, gap: 12, after: 5 };
  return { size: depth === 4 ? FORM.point : FORM.body, gap: 7, after: 3 };
}
/** 표 이름('< 사업추진 일정 >') 위 · 아래 띄움 */
const CAPTION_GAP = 9, CAPTION_AFTER = 5;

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

type PdfPage = { commands: string[]; cursor: number; kind: "cover" | "summary" | "body" };

class PdfLayout {
  readonly pages: PdfPage[] = [];
  readonly unicodeByGlyph = new Map<number, number>();
  private page: PdfPage;
  /* 새 쪽이 물려받는 값 — 쪽 번호를 달지 정한다 */
  private kind: PdfPage["kind"] = "body";

  constructor(private readonly font: TrueTypeFont) {
    this.page = this.newPage();
  }

  private newPage() {
    const page: PdfPage = { commands: [], cursor: TOP, kind: this.kind };
    this.pages.push(page);
    this.page = page;
    return page;
  }

  addPage() {
    this.newPage();
  }

  ensure(height: number) {
    if (this.page.cursor > TOP && this.page.cursor + height > PAGE_HEIGHT - BOTTOM) this.newPage();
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
      for (const word of explicitLine.split(BREAKS)) {
        if (fits(line + word)) { line += word; continue; }
        if (line.trim()) { lines.push(line.trimEnd()); line = ""; }
        if (fits(word)) { line = word; continue; }
        // 낱말 하나가 줄보다 길 때 — 글자마다 자르되 수는 통째로 둔다(수 하나가 줄보다 길면 그때만 글자마다)
        let held: string[] = [];
        for (const piece of (word.match(NUMBER_PIECE) ?? []).flatMap(one => (fits(one) ? [one] : [...one]))) {
          if (!held.length || fits(held.join("") + piece)) { held.push(piece); continue; }
          // 닫는 문장부호가 줄 머리에 오거나 여는 괄호가 줄 끝에 남으면 앞 글자(수면 수 전체)를 함께 내린다
          const carry = NO_LINE_START.test(piece) || NO_LINE_END.test(held.at(-1) ?? "") ? 1 + (NO_LINE_END.test(held.at(-2) ?? "") ? 1 : 0) : 0;
          if (carry && held.length > carry && fits(held.slice(-carry).join("") + piece)) {
            lines.push(held.slice(0, -carry).join("").trimEnd());
            held = [...held.slice(-carry), piece];
          } else {
            lines.push(held.join("").trimEnd());
            held = [piece.trimStart()];
          }
        }
        line = held.join("");
      }
      if (line.trim() || lines.length === 0) lines.push(line.trimEnd());
    }
    return lines;
  }

  drawText(text: string, x: number, top: number, options: { size: number; color?: string; width?: number; lineHeight?: number; bold?: boolean; align?: "left" | "right" | "center" }) {
    const size = options.size;
    const lineHeight = options.lineHeight ?? size * FORM.leading;
    const width = options.width ?? CONTENT_WIDTH;
    const lines = this.wrap(text, width, size);
    lines.forEach((line, index) => {
      if (!line) return;
      const baseline = PAGE_HEIGHT - top - index * lineHeight - size;
      const spare = Math.max(0, width - this.textWidth(line, size));
      const lineX = x + (options.align === "right" ? spare : options.align === "center" ? spare / 2 : 0);
      const color = rgb(options.color ?? BODY);
      // 굵은 글씨 — 글자 둘레를 같은 색으로 한 겹 더 그린다. 예전엔 조금 옮겨 두 번 그려 흐릿했고, 복사하면 글이 두 번 나왔다
      const bold = options.bold ? `${color} RG ${(size * 0.034).toFixed(3)} w 2 Tr ` : "";
      this.page.commands.push(`${bold ? "q " : ""}BT /F1 ${size.toFixed(2)} Tf ${bold}${color} rg 1 0 0 1 ${lineX.toFixed(2)} ${baseline.toFixed(2)} Tm <${this.encoded(line)}> Tj ET${bold ? " Q" : ""}`);
    });
    return lines.length * lineHeight;
  }

  /** 마지막으로 그린 글의 첫 줄이 놓인 쪽 — 목차 쪽수가 쓴다 */
  private started: PdfPage | null = null;
  /** tail: 바로 아래 딸린 줄의 높이 — 끝 두 줄은 그것과 같은 쪽에 둔다. mark: 첫 줄 앞 표시('◦' · '-' · '※' · '1.') — 둘째 줄부터는 표시 뒤 글에 맞춘다. 글보다 먼저 그린다(파일에서 글을 복사하면 그린 차례로 나온다) */
  text(text: string, options: { size?: number; color?: string; indent?: number; gap?: number; bold?: boolean; width?: number; mark?: string; tail?: number } = {}) {
    const { mark, color, bold, tail = 0 } = options, size = options.size ?? FORM.body, left = LEFT + (options.indent ?? 0);
    const hang = mark ? Math.max(STEP - 2, this.textWidth(`${mark} `, size)) : 0;
    const width = (options.width ?? CONTENT_WIDTH - (options.indent ?? 0)) - hang, gap = options.gap ?? 8;
    const lineHeight = size * FORM.leading;
    let rest = this.wrap(text, width, size), first = true;
    const draw = (part: string[]) => {
      if (first) this.started = this.page;
      if (first && mark) this.drawText(mark, left, this.page.cursor, { size, color, bold, width: hang });
      this.drawText(part.join("\n"), left + hang, this.page.cursor, { size, color, width, bold });
      first = false;
    };
    /* 긴 문단은 통째로 다음 쪽으로 미루지 않고 이어 쓴다(몇 쪽이든) — 앞뒤 쪽에 두 줄 이상씩 남긴다 */
    while (this.page.cursor + Math.max(1, rest.length) * lineHeight + gap + tail > PAGE_HEIGHT - BOTTOM) {
      const fit = Math.min(Math.floor((PAGE_HEIGHT - BOTTOM - this.page.cursor) / lineHeight), rest.length - MIN_SPLIT_LINES);
      if (fit >= MIN_SPLIT_LINES) { draw(rest.slice(0, fit)); rest = rest.slice(fit); } else if (this.page.cursor <= TOP) break;
      this.newPage();
    }
    const height = Math.max(1, rest.length) * lineHeight;
    draw(rest);
    this.page.cursor += height + gap;
  }

  rect(x: number, top: number, width: number, height: number, fill: string, stroke?: string) {
    const y = PAGE_HEIGHT - top - height;
    const operation = stroke ? "B" : "f";
    const strokeColor = stroke ? `${rgb(stroke)} RG 0.6 w ` : "";
    this.page.commands.push(`q ${rgb(fill)} rg ${strokeColor}${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re ${operation} Q`);
  }

  rule(top: number, color: string = BORDER, weight = 0.8, x = LEFT, width = CONTENT_WIDTH) {
    const y = PAGE_HEIGHT - top;
    this.page.commands.push(`q ${rgb(color)} RG ${weight} w ${x.toFixed(2)} ${y.toFixed(2)} m ${(x + width).toFixed(2)} ${y.toFixed(2)} l S Q`);
  }

  /**
   * 칸 여럿으로 된 표의 한 줄 — 모든 표(항목표 · 목차 · 본문 표)가 이것으로 그린다. 이 쪽에 들지 않는 줄은 통째로 넘기고, 큰 줄은 들어가는 만큼 그린 뒤 다음 쪽에 이어 그린다.
   * 그래서 칸에 글이 아무리 길어도 종이 밖으로 나가지 않는다(rule-file-inside-paper). turn 은 쪽을 넘기는 일 — 표를 닫고 새 쪽에 머리줄을 다시 그린다.
   */
  private gridRow(cells: readonly GridCell[], size: number, turn: () => void) {
    const line = TABLE_LINE * size / TABLE_SIZE, total = Math.max(1, ...cells.map(cell => (cell.repeat ? 1 : cell.lines.length))), least = Math.max(1, ...cells.map(cell => (cell.repeat ? cell.lines.length : 1)));
    let from = 0, turned = false;
    for (;;) {
      const room = PAGE_HEIGHT - BOTTOM - this.page.cursor, left = total - from, whole = Math.max(27, Math.max(left, least) * line + 11);
      let count = left;
      if (whole > room) {
        count = Math.min(Math.floor((room - 11) / line), left - MIN_SPLIT_LINES);
        if (!turned && ((!from && whole <= KEEP_TABLE_WHOLE) || count < Math.max(MIN_SPLIT_LINES, least))) { turn(); turned = true; continue; }
        count = Math.max(1, count);
      }
      const height = Math.max(27, Math.max(count, least) * line + 11), top = this.page.cursor;
      for (const cell of cells) {
        const lines = cell.repeat ? cell.lines : cell.lines.slice(from, from + count), left_ = cell.x + cell.pad;
        this.rect(cell.x, top, cell.width, height, cell.fill, BORDER);
        let y = top + this.inset(height, cell.middle ? lines.length : count, size);
        for (const { text, mark, hang = 0, page } of lines) {
          if (page) this.pageCells.push({ page: this.page, at: this.page.commands.push("") - 1, top: y, x: cell.x, width: cell.width, heading: page });
          if (mark) this.drawText(mark, left_, y, { size, width: hang + 1, lineHeight: line });
          this.drawText(text, left_ + hang, y, { size, color: cell.color, width: cell.width - cell.pad - (cell.right ?? cell.pad) - hang, lineHeight: line, bold: cell.bold, align: cell.align });
          y += line;
        }
      }
      this.page.cursor += height;
      from += count; turned = false;
      if (from >= total) return;
      turn(); turned = true;
    }
  }

  /**
   * 항목표(표지 · 일반현황 · 개요) — 회색 항목 칸과 값 칸. pairs 가 2면 한 줄에 두 쌍을 놓고, 홀수로 남은 마지막 항목은 줄 끝까지 넓힌다.
   * 지금 자리에서부터 그린다. 양식처럼 위아래는 굵은 줄이다.
   */
  private fieldGrid(fields: Array<[string, string]>, pairs: 1 | 2, x: number, width: number, labelWidth = 84) {
    const size = TABLE_SIZE, edge = () => this.rule(this.page.cursor, INK, 1.4, x, width), turn = () => { edge(); this.newPage(); edges.push([this.page, this.page.cursor]); };
    const edges: Array<[PdfPage, number]> = [[this.page, this.page.cursor]];
    for (let at = 0; at < fields.length; at += pairs) {
      const row = fields.slice(at, at + pairs), cellWidth = width / row.length, valueWidth = cellWidth - labelWidth;
      this.gridRow(row.flatMap(([label, value], column): GridCell[] => {
        const left = x + column * cellWidth;
        return [
          { x: left, width: labelWidth, pad: 4, fill: FILL, color: INK, bold: true, align: "center", middle: true, repeat: true, lines: this.wrap(label, labelWidth - 8, size).map(text => ({ text })) },
          { x: left + labelWidth, width: valueWidth, pad: TABLE_PAD, fill: "FFFFFF", color: BODY, middle: true, lines: value.split("\n").flatMap(line => {
            // '◦ 고객: …'은 둘째 줄부터 글에 맞춘다
            const mark = line.startsWith("◦ ") ? "◦" : undefined, hang = mark ? 11 : 0;
            return this.wrap(mark ? line.slice(2) : line, valueWidth - TABLE_PAD * 2 - hang, size).map((text, index) => ({ text, hang, mark: index ? undefined : mark }));
          }) },
        ];
      }), size, turn);
    }
    edge();
    this.topEdges(edges, x, width);
  }
  /** 표 윗줄은 칸을 다 그린 뒤에 긋는다 — 먼저 그으면 칸 테두리가 덮는다 */
  private topEdges(edges: ReadonlyArray<[PdfPage, number]>, x = LEFT, width = CONTENT_WIDTH) {
    const now = this.page;
    for (const [page, top] of edges) { this.page = page; this.rule(top, INK, 1.4, x, width); }
    this.page = now;
  }
  /** 글 덩어리를 칸 세로 가운데에 두는 띄움 — 한 줄의 보이는 높이는 글자 크기의 약 0.9배, 글자 윗부분은 줄 위에서 약 0.24배 아래에 있다 */
  private inset(height: number, lines: number, size: number = TABLE_SIZE) {
    return Math.max(4, (height - ((lines - 1) * TABLE_LINE * size / TABLE_SIZE + size * 0.9)) / 2 - size * 0.24);
  }

  /** 목차의 쪽수 칸 — 본문을 다 그린 뒤에 채운다 */
  private readonly pageCells: Array<{ page: PdfPage; at: number; top: number; x: number; width: number; heading: string }> = [];
  private readonly headingPages = new Map<string, number>();

  /** 정부 양식의 첫 쪽 — 회색 제목 띠, 안내 한 줄, □ 일반현황, □ 목차(항목 · 세부항목 · 쪽) */
  frontPage(document: PdfDocumentInput, form: PlanForm, first: boolean) {
    if (!first) this.addPage();
    const lines = this.wrap(form.heading, CONTENT_WIDTH - 24, FORM.title).length, height = lines * 26 + 18, top = this.page.cursor;
    this.rect(LEFT, top, CONTENT_WIDTH, height, FILL, INK);
    this.drawText(form.heading, LEFT + 12, top + (height - lines * 26) / 2 + 1, { size: FORM.title, color: INK, width: CONTENT_WIDTH - 24, bold: true, lineHeight: 26, align: "center" });
    this.page.cursor += height + 9;
    this.text(form.notice, { size: FORM.note, color: MUTED, mark: "※", gap: 4 });
    this.boxTitle("□ 일반현황");
    this.fieldGrid(form.status.map((field) => [field.label, field.value]), 2, LEFT, CONTENT_WIDTH);
    this.page.cursor += 6;
    this.boxTitle("□ 목차");
    this.contents(lexPlanMarkdown(document.markdown).filter((token): token is Tokens.Heading => token.type === "heading" && (token.depth === 2 || token.depth === 3)).map((token) => ({ depth: token.depth, text: inlineText(token.tokens, token.text) })));
    this.addPage();
  }

  private contents(headings: Array<{ depth: number; text: string }>) {
    const size = TABLE_SIZE, widths = [176, CONTENT_WIDTH - 176 - 44, 44], edges: Array<[PdfPage, number]> = [];
    const head = () => {
      edges.push([this.page, this.page.cursor]);
      this.gridRow(["항목", "세부항목", "쪽"].map((text, column) => ({ x: LEFT + widths.slice(0, column).reduce((sum, one) => sum + one, 0), width: widths[column], pad: 6, fill: FILL, color: INK, bold: true, align: "center" as const, lines: [{ text }] })), size, () => undefined);
    };
    const turn = () => { this.rule(this.page.cursor, INK, 1.4); this.newPage(); head(); };
    this.ensure(80);
    head();
    const parts: Array<{ text: string; items: string[] }> = [];
    for (const heading of headings) {
      if (heading.depth === 2) parts.push({ text: heading.text, items: [] });
      else parts[parts.length - 1]?.items.push(heading.text);
    }
    for (const part of parts) {
      const { name, sub } = chapterName(part.text), wrapped = part.items.map((item) => this.wrap(item, widths[1] - 12, size));
      // 긴 이름은 두 줄로 잇고, 쪽수는 그 이름의 첫 줄에 적는다
      this.gridRow([
        { x: LEFT, width: widths[0], pad: 8, right: 4, fill: FILL, color: INK, bold: true, middle: true, repeat: true, lines: this.wrap(name, widths[0] - 12, size).map(text => ({ text })) },
        { x: LEFT + widths[0], width: widths[1], pad: 8, right: 4, fill: "FFFFFF", color: INK, middle: true, lines: (part.items.length ? wrapped.flat() : [sub ?? ""]).map(text => ({ text })) },
        { x: LEFT + widths[0] + widths[1], width: widths[2], pad: 0, fill: "FFFFFF", color: INK, middle: true, lines: part.items.length ? wrapped.flatMap((lines, at) => lines.map((_, line) => (line ? { text: "" } : { text: "", page: part.items[at] }))) : [{ text: "", page: part.text }] },
      ], size, turn);
    }
    this.rule(this.page.cursor, INK, 1.4);
    this.topEdges(edges);
  }
  fillPageNumbers() {
    for (const cell of this.pageCells) {
      const at = this.headingPages.get(cell.heading);
      if (at === undefined) continue;
      this.page = cell.page;
      this.drawText(String(at + 1), cell.x, cell.top, { size: TABLE_SIZE, width: cell.width, lineHeight: TABLE_LINE, align: "center" });
      // 맡아 둔 자리(그 줄의 세부항목 바로 뒤)에 넣는다
      cell.page.commands[cell.at] = cell.page.commands.pop()!;
    }
  }

  private boxTitle(text: string) {
    this.page.cursor += 14;
    this.text(text, { size: FORM.box, color: INK, bold: true, gap: 6 });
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
    this.page.cursor = gridTop;
    this.fieldGrid(details, 1, LEFT + 60, CONTENT_WIDTH - 120);
    this.ensure(36 + 50);
    const noticeTop = Math.max(650, this.page.cursor + 36);
    if (project.coverNotice !== null) this.rect(LEFT, noticeTop, CONTENT_WIDTH, 50, FORM.box_fill, BORDER);
    if (project.coverNotice !== null) this.drawText(project.coverNotice ?? (project.sample ? "이 문서는 화면 검증용 가상 사례입니다. 실제 사업 판단에는 사용할 수 없습니다." : "확정 표시가 없는 시장 수치와 가정은 인터뷰, 계약서, 견적서 또는 공식 자료로 다시 확인해야 합니다."), LEFT + 16, noticeTop + 12, { size: 9, color: MUTED, width: CONTENT_WIDTH - 32, lineHeight: 14 });
    this.kind = "body";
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

  /** 표 바로 앞 제목인지 — 표 이름은 '< … >'로 가운데에 올린다(양식의 '< 사업추진 일정 >'). 표와의 사이에 짧은 '※' 한 줄까지 */
  private tableName(tokens: Token[], index: number): boolean {
    const token = tokens[index] as Tokens.Heading, rest = tokens.slice(index + 1).filter((next) => next.type !== "space");
    if (!this.formed || token.depth < 4 || !isTableName(inlineText(token.tokens, token.text))) return false;
    return rest[0]?.type === "table" || (rest[0]?.type === "paragraph" && rest[1]?.type === "table" && inlineText(rest[0].tokens, rest[0].text).length <= NOTE_LENGTH);
  }

  private headingHeight(text: string, depth: number, table = false) {
    if (table) return CAPTION_GAP + this.wrap(`< ${text} >`, CONTENT_WIDTH, FORM.caption).length * FORM.caption * FORM.leading + CAPTION_AFTER;
    const { size, gap, after } = headingStyle(depth);
    if (depth <= 2) return isBoxTitle(text) ? 14 + FORM.box * FORM.leading + 6 : gap + this.chapterBox(text).height + after;
    return gap + this.wrap(text, CONTENT_WIDTH - (depth === 3 ? 0 : STEP), size).length * size * FORM.leading + after;
  }
  private chapterBox(text: string) {
    const { name, sub } = chapterName(text), lines = this.wrap(name, CONTENT_WIDTH - 44, FORM.chapter);
    const subWidth = sub ? this.textWidth(`_${sub}`, FORM.chapterSub) : 0, oneLine = lines.length === 1 && this.textWidth(name, FORM.chapter) + subWidth <= CONTENT_WIDTH - 44;
    return { name, sub, lines, oneLine, height: (lines.length + (sub && !oneLine ? 1 : 0)) * FORM.chapter * 1.5 + 12, width: Math.min(CONTENT_WIDTH, (oneLine ? this.textWidth(name, FORM.chapter) + subWidth : CONTENT_WIDTH - 44) + 44) };
  }

  private heading(text: string, depth: number, table = false) {
    if (table) {
      this.page.cursor += CAPTION_GAP;
      this.started = this.page;
      this.page.cursor += this.drawText(`< ${text} >`, LEFT, this.page.cursor, { size: FORM.caption, color: INK, bold: true, align: "center" }) + CAPTION_AFTER;
      return;
    }
    if (depth <= 2 && isBoxTitle(text)) { this.boxTitle(text); return; }
    const { size, gap, after } = headingStyle(depth);
    // 쪽 맨 위에서 시작하는 장 제목은 띄우지 않는다
    if (depth > 2 || this.page.cursor > TOP) this.page.cursor += gap;
    if (depth > 2) {
      this.text(text, { size, color: INK, bold: true, gap: after, ...(depth === 3 ? {} : { mark: depth === 4 ? "◦" : "-", indent: depth === 4 ? 0 : STEP }) });
      return;
    }
    // 장 제목 — 오른쪽 끝이 비스듬한 검은 테두리 이름표, 아래로 글 폭만큼 줄
    const box = this.chapterBox(text), top = this.page.cursor, slant = 14, y = (offset: number) => (PAGE_HEIGHT - top - offset).toFixed(2);
    this.started = this.page;
    this.page.commands.push(`q ${rgb("FFFFFF")} rg ${rgb(INK)} RG 1.2 w ${LEFT.toFixed(2)} ${y(box.height)} m ${LEFT.toFixed(2)} ${y(0)} l ${(LEFT + box.width - slant).toFixed(2)} ${y(0)} l ${(LEFT + box.width).toFixed(2)} ${y(box.height)} l b Q`);
    this.rule(top + box.height, INK, 1.2);
    const line = FORM.chapter * 1.5, first = top + 6;
    this.drawText(box.lines.join("\n"), LEFT + 12, first, { size: FORM.chapter, color: INK, width: CONTENT_WIDTH - 44, bold: true, lineHeight: line });
    if (box.sub) this.drawText(box.oneLine ? `_${box.sub}` : box.sub, LEFT + 12 + (box.oneLine ? this.textWidth(box.name, FORM.chapter) + 1 : 0), first + (box.oneLine ? 2.2 : box.lines.length * line), { size: FORM.chapterSub, color: INK, width: CONTENT_WIDTH - 24 });
    this.page.cursor += box.height + after;
  }

  private list(list: Tokens.List, tail = 0) {
    const lines = blockLines([list]);
    for (const [at, line] of lines.entries()) {
      // 양식 모양에서는 '-' 줄 아래의 목록이라 한 칸 안으로, 표시는 '·'
      const mark = this.formed && line.mark === "ㅇ" ? "·" : line.mark, base = this.formed ? STEP * 2 : 12;
      this.text(line.text, { mark, indent: base + line.level * 14 + (line.mark || line.numbered ? 0 : STEP), gap: line.numbered ? 2 : 4, tail: at === lines.length - 1 && tail ? tail + 3 : 0, ...(line.bold ? { bold: true, color: INK } : {}) });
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

  private quote(tokens: Token[], tail = 0) {
    let rows = this.quoteRows(tokens);
    if (!rows.length) return;
    // 제목과 함께 한 쪽에 드는 상자는 통째로 두고, 그보다 긴 상자만 쪽마다 나눠 그린다
    if (this.quoteHeight(rows) + 10 + tail <= KEEP_QUOTE_WHOLE) this.ensure(this.quoteHeight(rows) + 10 + tail);
    while (rows.length) {
      let fit = rows.length;
      while (fit > 1 && this.page.cursor + this.quoteHeight(rows.slice(0, fit)) + (fit === rows.length ? 10 + tail : 0) > PAGE_HEIGHT - BOTTOM) fit -= 1;
      if (fit < Math.min(MIN_SPLIT_LINES, rows.length) && this.page.cursor > TOP) { this.newPage(); continue; }
      const part = rows.slice(0, fit), height = this.quoteHeight(part), top = this.page.cursor;
      rows = rows.slice(fit);
      this.rect(LEFT, top, CONTENT_WIDTH, height, FORM.box_fill);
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

  /**
   * 바로 아래 딸린 줄('※' 안내)의 높이 — 표 · 문단 · 상자의 끝과 같은 쪽에 둘 만큼.
   * (2026-12-27 실제 AI 계획서: 팀 구성 표는 13쪽 끝에 있고 안내 한 줄만 14쪽으로 넘어가 한 줄뿐인 쪽이 생겼다. 규칙 시험: scripts/rule-file-notes.test.ts)
   */
  private tailHeight(tokens: Token[], index: number): number {
    if (!this.formed) return 0;
    const rest = tokens.slice(index + 1).filter(next => next.type !== "space"), named = tokens[index].type === "table" && this.underTableName(tokens, index);
    let height = 0;
    for (const [at, token] of rest.entries()) {
      if (token.type !== "paragraph" || splitLeadLabel(token.tokens)) break;
      const text = inlineText(token.tokens, token.text), own = text.startsWith("※");
      if (!own && !named) break;
      const lines = this.wrap(text.replace(/^※\s*/, ""), CONTENT_WIDTH - STEP, FORM.note).length;
      // 다음 표나 상자를 여는 한두 줄은 그쪽에 붙는다
      if (rest[at + 1] && OPENED.has(rest[at + 1].type) && lines <= 2) break;
      height += lines * FORM.note * FORM.leading + 6;
    }
    return Math.min(height, KEEP_TAIL);
  }
  /** 이 덩어리가 표 이름('< 입지 조사 >') 아래인지 — 그 아래 문단은 모두 '※' 안내로 그린다 */
  private underTableName(tokens: Token[], index: number): boolean {
    for (let at = index - 1; at >= 0; at -= 1) {
      if (tokens[at].type === "heading") return this.tableName(tokens, at);
      if (tokens[at].type === "paragraph" && splitLeadLabel((tokens[at] as Tokens.Paragraph).tokens)) return false;
    }
    return false;
  }
  /** 표 아래 출처 줄의 높이 */
  private sourcesHeight(sources: readonly string[]): number {
    return sources.reduce((sum, source) => sum + this.wrap(source, CONTENT_WIDTH - 40, FORM.source).length * FORM.source * FORM.leading + 1, sources.length ? 10 : 0);
  }

  /** tokens[index] 부터 '떼어 놓으면 안 되는 앞부분'의 높이 — 제목이면 다음 덩어리의 첫 부분까지 더한다 */
  private leadHeight(tokens: Token[], index: number, depth = 0): number {
    const token = tokens[index];
    if (!token) return 0;
    const nextIndex = () => { for (let i = index + 1; i < tokens.length; i += 1) if (tokens[i].type !== "space") return i; return -1; };
    if (token.type === "heading") {
      const next = nextIndex();
      return this.headingHeight(inlineText(token.tokens, token.text), token.depth, this.tableName(tokens, index)) + (next >= 0 && depth < LEAD_DEPTH ? this.leadHeight(tokens, next, depth + 1) : 0);
    }
    // 문단·목록은 쪽을 넘겨 나뉠 수 있으므로 첫 몇 줄만(제목과 함께 둘 만큼). 나뉘지 않는 짧은 글은 딸린 줄까지 함께 옮겨지므로 그 높이도 더한다
    const opening = (lines: number, tail: number) => Math.min(3, lines) * BODY_LINE + (lines <= MIN_SPLIT_LINES * 2 ? tail : 0);
    if (token.type === "paragraph") {
      const lead = splitLeadLabel(token.tokens);
      const body = lead ? inlineText(lead.rest) : inlineText(token.tokens, token.text);
      const next = nextIndex();
      // 머리말('□ 문제')만 있는 문단은 소제목처럼 다음 덩어리와 함께 잰다
      const lines = body ? this.wrap(body, BODY_WIDTH, FORM.body).length : 0;
      // 표나 상자를 여는 한두 줄('… 인터넷에서 찾은 값입니다' · '부동산에 이렇게 읽습니다.')은 그것과 같은 쪽에 둔다
      const table = lines && lines <= 2 && next >= 0 && depth < LEAD_DEPTH && OPENED.has(tokens[next].type) ? this.leadHeight(tokens, next, depth + 1) : 0;
      return (lead ? this.headingHeight(lead.label, 4) : 0) + table
        + (body ? opening(lines, body.startsWith("※") ? 0 : this.tailHeight(tokens, index)) + 8 : next >= 0 && depth < LEAD_DEPTH ? this.leadHeight(tokens, next, depth + 1) : 0);
    }
    if (token.type === "list") {
      const [first, second] = blockLines([token]);
      return first ? opening(this.wrap(`ㅇ ${first.text}`, BODY_WIDTH, FORM.body).length, second ? 0 : this.tailHeight(tokens, index) + 3) + 5 : 0;
    }
    if (token.type === "blockquote") {
      const rows = this.quoteRows(token.tokens ?? []), whole = this.quoteHeight(rows) + 10 + this.tailHeight(tokens, index);
      return whole <= KEEP_QUOTE_WHOLE ? whole : this.quoteHeight(rows.slice(0, MIN_SPLIT_LINES)) + 10;
    }
    if (token.type === "table") {
      const { rows, sources } = this.measureTable(token as Tokens.Table);
      // 작은 표는 딸린 줄까지 통째로 옮겨지므로 표 전체, 큰 표는 머리줄과 첫 줄(나머지는 쪽을 넘겨 이어 그린다)
      return this.tableStart(rows.map(row => Math.min(row.height, KEEP_TABLE_WHOLE)), this.tableTail(tokens, index, sources));
    }
    if (token.type === "code") return (token as Tokens.Code).lang === CHART_FENCE_LANG ? CHART_HEIGHT + 40 : this.wrap(token.text, CONTENT_WIDTH - 12, FORM.source).length * FORM.source * FORM.leading + 8;
    return 24;
  }

  private tableTail(tokens: Token[], index: number, sources: readonly string[]): number {
    return Math.min(this.sourcesHeight(sources) + this.tailHeight(tokens, index), KEEP_TAIL);
  }
  /** 표를 시작할 자리 — 한 쪽에 통째로 두는 표는 딸린 줄까지 */
  private tableStart(heights: readonly number[], tail: number): number {
    const lead = tableLead(heights), whole = heights.reduce((sum, height) => sum + height, 0) + 15;
    return lead === whole && whole + tail <= PAGE_BODY ? whole + tail : lead;
  }

  /** 정부 양식 모양으로 그리는지 — 글머리표(◦ · - · ※)와 표 이름이 붙는다. 대화에서 만든 문서는 문단을 그대로 둔다 */
  private formed = false;
  blocks(document: PdfDocumentInput, form?: PlanForm) {
    this.formed = !!form;
    const tokens = lexPlanMarkdown(document.markdown);
    let skippedTitle = false;
    /* 지금 문단 앞에 붙일 표시 — 절 바로 아래는 '◦', '◦' 제목 아래는 '-', 표 이름 아래는 '※' */
    let mark = "";
    const paragraph = (text: string, tail: number, bold = false) => {
      if (!this.formed || bold) { this.text(text, bold ? { bold: true, color: INK, tail } : {}); return; }
      if (text.startsWith("※")) { this.text(text.replace(/^※\s*/, ""), { mark: "※", size: FORM.note, color: MUTED, gap: 6 }); return; }
      if (mark === "※") { this.text(text, { mark, size: FORM.note, color: BODY, gap: 6 }); return; }
      this.text(text, { mark, indent: mark === "◦" || !mark ? 0 : mark === "-" ? STEP : STEP * 2, gap: 5, tail });
    };
    for (const [index, token] of tokens.entries()) {
      if (token.type === "heading") {
        if (!skippedTitle && token.depth === 1) { skippedTitle = true; continue; }
        const text = inlineText(token.tokens, token.text), table = this.tableName(tokens, index);
        /*
         * 제목은 다음 덩어리와 같은 쪽에 둔다 — 제목 바로 뒤가 또 제목(장 → 절)이거나 표면, 그 뒤 첫 덩어리까지 함께 잰다.
         * (실제 생성 2026-10-22: '2.2 핵심 고객'만 5쪽 맨 아래에 남고 본문은 6쪽에서 시작했다.)
         */
        const together = this.leadHeight(tokens, index), opens = token.depth <= 2 && form?.overview.length && isBoxTitle(text);
        if (this.formed && isAppendix(text) && this.page.cursor > TOP) this.newPage();
        this.ensure(opens ? 200 : together <= PAGE_BODY ? together : this.headingHeight(text, token.depth, table) + 24);
        this.heading(text, token.depth, table);
        this.headingPages.set(text, this.pages.indexOf(this.started!));
        mark = !this.formed ? "" : table ? "※" : token.depth <= 3 ? "◦" : token.depth === 4 ? "-" : "·";
        if (opens) { this.fieldGrid(form.overview.map((field) => [field.label, field.value]), 1, LEFT, CONTENT_WIDTH, 92); this.page.cursor += 8; }
        continue;
      }
      if (token.type === "paragraph") {
        const lead = splitLeadLabel(token.tokens);
        if (lead) {
          // 굵은 머리말로 시작하는 문단('**문제.** …')은 머리말을 '◦ 문제' 줄로 올린다
          const rest = inlineText(lead.rest);
          this.ensure(Math.min(this.leadHeight(tokens, index), PAGE_BODY));
          this.heading(lead.label, 4);
          mark = this.formed ? "-" : "";
          if (rest) paragraph(rest, this.tailHeight(tokens, index));
          continue;
        }
        // 표나 상자를 여는 한두 줄은 그것과 함께 넘긴다
        const after = tokens.slice(index + 1).find((next) => next.type !== "space"), text = inlineText(token.tokens, token.text);
        if (after && OPENED.has(after.type) && this.wrap(text, BODY_WIDTH, FORM.body).length <= 2) this.ensure(Math.min(this.leadHeight(tokens, index), PAGE_BODY));
        // 통째로 굵은 문단은 굵게 둔다
        paragraph(text, this.tailHeight(tokens, index), token.tokens?.length === 1 && token.tokens[0].type === "strong");
        continue;
      }
      if (token.type === "blockquote") {
        this.quote(token.tokens ?? [], this.tailHeight(tokens, index));
        continue;
      }
      if (token.type === "list") {
        this.list(token as Tokens.List, this.tailHeight(tokens, index));
        this.page.cursor += 3;
        continue;
      }
      if (token.type === "table") {
        this.table(token as Tokens.Table, this.tailHeight(tokens, index));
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
        this.text(token.text, { size: FORM.source, color: MUTED, indent: 12 });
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
    const padL = 62;
    const padT = 16;
    const padB = 24;
    const caption = title ? 24 + CAPTION_GAP : 0;
    this.ensure(caption + height + 16);
    // 화면 차트와 같은 제목을 단다 — 제목이 없으면 무슨 선인지 알 수 없었다
    if (caption) {
      this.page.cursor += CAPTION_GAP;
      this.drawText(`< ${title} >`, LEFT, this.page.cursor, { size: FORM.caption, color: INK, bold: true, align: "center" });
      this.drawText("(단위: 원)", LEFT, this.page.cursor + 4, { size: FORM.source, color: MUTED, align: "right" });
      this.page.cursor += caption - CAPTION_GAP;
    }
    const top = this.page.cursor;
    const plotW = CONTENT_WIDTH - padL - 8;
    const plotH = height - padT - padB;

    this.rect(LEFT, top, CONTENT_WIDTH, height, "FFFFFF", BORDER);

    const { min, max } = chartScale(points);
    const range = max - min || 1;
    // PDF 좌표계는 아래가 원점이므로 y를 뒤집어 계산한다
    const px = (i: number) => LEFT + padL + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
    const py = (v: number) => PAGE_HEIGHT - (top + padT) - plotH + ((v - min) / range) * plotH;

    // 눈금선 + 축 라벨 — 웹과 같은 반올림 눈금을 쓴다(0 / 100만 / 200만 …)
    for (const value of chartTicks(points)) {
      const y = py(value);
      this.page.commands.push(`q ${rgb(FILL)} RG 0.6 w ${px(0).toFixed(2)} ${y.toFixed(2)} m ${px(points.length - 1).toFixed(2)} ${y.toFixed(2)} l S Q`);
      this.drawText(shortWon(Math.round(value)), LEFT + 8, PAGE_HEIGHT - y - 5, { size: CHART_TEXT, color: MUTED, width: padL - 10 });
    }

    // 0선
    const zero = py(0);
    this.page.commands.push(`q ${rgb(INK)} RG 0.8 w ${px(0).toFixed(2)} ${zero.toFixed(2)} m ${px(points.length - 1).toFixed(2)} ${zero.toFixed(2)} l S Q`);

    if (kind === "monthly") {
      // 월별은 달마다 끊긴 값이라 막대로 — 웹(chartToSvg)과 같은 규칙
      const slot = points.length > 1 ? plotW / (points.length - 1) : plotW;
      const barW = Math.max(2, Math.min(7, slot * 0.19)); /* 키트 비율 — 칸의 19% */
      points.forEach((p, i) => {
        const yv = py(p.value);
        const h = Math.abs(yv - zero);
        const bottom = Math.min(yv, zero);
        this.page.commands.push(
          `q ${rgb(p.value < 0 ? "8C8C8C" : INK)} rg ${(px(i) - barW / 2).toFixed(2)} ${bottom.toFixed(2)} ${barW.toFixed(2)} ${Math.max(h, 0.6).toFixed(2)} re f Q`,
        );
      });
    } else {
      // 누적은 이어지는 값이라 선
      const path = points.map((p, i) => `${px(i).toFixed(2)} ${py(p.value).toFixed(2)} ${i === 0 ? "m" : "l"}`).join(" ");
      this.page.commands.push(`q ${rgb(INK)} RG 1.6 w 1 j 1 J ${path} S Q`);

      // 각 점 — 0 아래는 회색, 위는 검정
      points.forEach((p, i) => {
        this.page.commands.push(
          `q ${rgb(p.value < 0 ? "8C8C8C" : INK)} rg ${(px(i) - 1.4).toFixed(2)} ${(py(p.value) - 1.4).toFixed(2)} 2.8 2.8 re f Q`,
        );
      });
    }

    // 흑자 전환 지점
    if (breakEvenMonth && breakEvenMonth <= points.length) {
      const mx = px(breakEvenMonth - 1);
      this.page.commands.push(`q ${rgb(INK)} RG 0.8 w [3 2] 0 d ${mx.toFixed(2)} ${py(min).toFixed(2)} m ${mx.toFixed(2)} ${py(max).toFixed(2)} l S Q`);
      this.drawText(`${breakEvenMonth}개월차 월 흑자 전환`, Math.min(mx + 4, LEFT + CONTENT_WIDTH - 118), top + padT, { size: CHART_TEXT, color: INK, width: 116, bold: true });
    }

    // x축 라벨(격월)
    // 라벨 가운데를 점에 맞추고 글자 폭만큼 칸을 준다 — 예전엔 폭 24pt 라 '11개월차'가 두 줄로 쪼개졌다
    // 마지막 달은 늘 적고, 그 바로 앞 라벨과 겹치면 앞 것을 뺀다('11개월차'와 '12개월차'가 포개졌다)
    points.forEach((p, i) => {
      if (i !== points.length - 1 && (i % 2 !== 0 || i === points.length - 2)) return;
      const labelWidth = this.textWidth(p.label, CHART_TEXT) + 1;
      const x = Math.min(Math.max(px(i) - labelWidth / 2, LEFT + 4), LEFT + CONTENT_WIDTH - labelWidth - 4);
      this.drawText(p.label, x, top + height - padB + 5, { size: CHART_TEXT, color: MUTED, width: labelWidth + 1 });
    });

    this.page.cursor += height + 14;
  }

  /**
   * 표 칸 폭 — 내용에 맞춘다(브라우저 자동 표 배치와 같은 방식). 예전엔 열마다 같은 폭이라 '월'·'주차' 같은 짧은 열이
   * 줄글 열만큼 넓고 줄글은 좁은 칸에서 길게 늘어졌다. 숫자 열은 화면처럼 오른쪽에 맞춘다.
   */
  private measureTable(token: Tokens.Table) {
    const { rows, sources } = tableText(token);
    const columns = token.header.length, sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
    // 수와 짧은 머리말이 한 줄에 들어갈 때까지 여백을 먼저 줄이고, 그래도 모자라면 글자를 줄인다
    let [size, pad] = TABLE_FITS[0], hard: number[] = [], minimum: number[] = [], maximum: number[] = [];
    for ([size, pad] of TABLE_FITS) {
      hard = []; minimum = []; maximum = [];
      for (let column = 0; column < columns; column += 1) {
        let longestNumber = 0, longestWord = 0, longestLine = 0;
        rows.forEach((row, rowIndex) => {
          const value = row[column] ?? "";
          for (const line of value.split("\n")) {
            longestLine = Math.max(longestLine, this.textWidth(line, size));
            for (const word of line.split(BREAKS)) {
              longestWord = Math.max(longestWord, this.textWidth(word.trimEnd(), size));
              for (const piece of rowIndex || word.trim().length > 4 ? word.match(NUMBER_IN_CELL) ?? [] : [word.trimEnd()]) longestNumber = Math.max(longestNumber, this.textWidth(piece, size));
            }
          }
        });
        hard.push(Math.max(size * 2 + pad, longestNumber + pad * 2 + 1));
        minimum.push(Math.max(hard[column], Math.min(CONTENT_WIDTH * 0.45, Math.max(26, longestWord + pad * 2 + 1))));
        maximum.push(Math.max(minimum[column], longestLine + pad * 2 + 1));
      }
      if (sum(hard) <= CONTENT_WIDTH) break;
    }
    let widths: number[];
    if (sum(maximum) <= CONTENT_WIDTH) {
      const spare = CONTENT_WIDTH - sum(maximum);
      widths = maximum.map(value => value + spare * value / sum(maximum));
    } else if (sum(minimum) >= CONTENT_WIDTH) {
      // 긴 낱말은 나뉘어도 수는 나뉘지 않게 — 수의 폭을 먼저 주고 남는 폭을 긴 낱말에 나눈다
      const spare = CONTENT_WIDTH - sum(hard), stretch = sum(minimum) - sum(hard);
      widths = spare >= 0 && stretch > 0 ? hard.map((value, column) => value + spare * (minimum[column] - value) / stretch) : hard.map(value => value * CONTENT_WIDTH / sum(hard));
    } else {
      const spare = CONTENT_WIDTH - sum(minimum);
      const stretch = sum(maximum.map((value, column) => value - minimum[column])) || 1;
      widths = minimum.map((value, column) => value + spare * (maximum[column] - minimum[column]) / stretch);
    }
    // 정렬은 화면과 같다 — 머리줄 정렬, 없으면 금액 열은 오른쪽(lexPlanMarkdown 이 정해 둔다)
    const aligns = Array.from({ length: columns }, (_, column) => token.align[column] === "right" ? "right" as const : token.align[column] === "center" ? "center" as const : "left" as const);
    const measured = rows.map((values) => {
      const lineCounts = values.map((value, column) => this.wrap(value, widths[column] - pad * 2, size).length);
      const lines = Math.max(...lineCounts);
      return { values, lines, height: Math.max(27, lines * TABLE_LINE * size / TABLE_SIZE + 11) };
    });
    return { widths, aligns, rows: measured, sources, size, pad };
  }

  /**
   * 표 — 작은 표는 한 쪽에 통째로, 큰 표는 머리줄과 첫 줄만 붙여 두고 나머지는 쪽을 넘겨 이어 그린다.
   * 넘어간 쪽 첫머리에는 머리줄을 다시 그린다(무슨 칸인지 알 수 있게).
   */
  private table(token: Tokens.Table, notes = 0) {
    // 큰 줄은 나눠 그리므로, 쪽을 넘길지 정할 때는 '이만큼은 있어야 한다'까지만 센다
    const { widths, aligns, rows, sources, size, pad } = this.measureTable(token), heights = rows.map(row => Math.min(row.height, KEEP_TABLE_WHOLE)), edges: Array<[PdfPage, number]> = [];
    // 출처와 안내는 표의 마지막 줄과 같은 쪽에 둔다(11은 표 아래 띄움)
    const tail = Math.min(this.sourcesHeight(sources) + notes, KEEP_TAIL), below = tail ? tail + 11 : 0;
    this.ensure(this.tableStart(heights, tail));
    const cells = (values: string[], header: boolean): GridCell[] => values.map((value, column) => ({
      x: LEFT + widths.slice(0, column).reduce((sum, one) => sum + one, 0), width: widths[column], pad, fill: header ? FILL : "FFFFFF", color: header ? INK : BODY, bold: header,
      // 머리줄은 가운데(숫자 열은 값과 같은 쪽)
      align: header && aligns[column] === "left" ? "center" : aligns[column], lines: this.wrap(value, widths[column] - pad * 2, size).map(text => ({ text })),
    }));
    // 머리줄이 쪽의 반을 넘게 길면 새 쪽에 다시 그리지 않는다
    const head = (again: boolean) => { edges.push([this.page, this.page.cursor]); if (!again || rows[0].height < PAGE_BODY / 2) this.gridRow(cells(rows[0].values, true), size, () => { this.rule(this.page.cursor, INK, 1.4); this.newPage(); edges.push([this.page, this.page.cursor]); }); };
    const turn = () => { this.rule(this.page.cursor, INK, 1.4); this.newPage(); head(true); };
    rows.forEach((row, rowIndex) => {
      if (!rowIndex) { head(false); return; }
      if (breakTableBefore(heights, rowIndex, PAGE_HEIGHT - BOTTOM - this.page.cursor, below)) turn();
      this.gridRow(cells(row.values, false), size, turn);
    });
    this.topEdges(edges);
    this.rule(this.page.cursor, INK, 1.4);
    this.page.cursor += sources.length ? 5 : 11;
    // 칸에는 이름과 번호만 두고, 주소는 표 아래에 모은다
    sources.forEach((source, at) => {
      const [, number, url] = source.match(/^(\d+\)) (.+)$/)!;
      this.text(url, { size: FORM.source, color: MUTED, gap: at === sources.length - 1 ? 11 : 1, mark: at ? number : `출처 ${number}`, indent: at ? this.textWidth("출처 ", FORM.source) : 0 });
    });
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
        // 양식처럼 쪽 번호만 아래 가운데 '- n -'
        this.drawText(`- ${index + 1} -`, LEFT, PAGE_HEIGHT - 42, { size: FORM.page, color: INK, align: "center" });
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
      if (project.form) layout.frontPage(document, project.form, index === 0); else layout.cover(document, project, index === 0);
      layout.blocks(document, project.form);
    }
  });
  layout.fillPageNumbers();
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
