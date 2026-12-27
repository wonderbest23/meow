import { readableUrl } from "./readable-url";
import { blockLines, inlineText, isBreak, tableText } from "./block-lines";
import { chapterName, FORM, isAppendix, isBoxTitle, isTableName, NOTE_LENGTH, type PlanForm } from "./form-style";
import JSZip from "jszip";
import { DOCX_TEXT_WIDTH, docxShares, docxTableLayout } from "./docx-columns";
import { officialDate } from "./official-date";
import { stripBidiControls } from "../text/bidi";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  LineRuleType,
  Paragraph,
  ShadingType,
  VerticalAlign,
  Table,
  TableCell,
  TableRow,
  TextRun as DocxTextRun,
  WidthType,
  type IRunOptions,
  type ITableCellOptions,
} from "docx";
import type { Token, Tokens } from "marked";
import { lexPlanMarkdown, splitLeadLabel } from "../plan-builder/markdown";
import { CHART_FENCE_LANG, chartScale, parseChartSpec, shortWon, type ChartPoint } from "../plan-builder/chart";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderLightweightPdf } from "./lightweight-pdf";
import { subsetTrueType, glyphIdsForText } from "./font-subset";
import { summaryBasisLabel, type ExecutiveSummary } from "../plan-builder/executive-summary";

export type BusinessDocument = {
  id: string;
  title: string;
  type: string;
  versionLabel: string;
  markdown: string;
  executiveSummary?: ExecutiveSummary;
};

export type DocumentProjectMeta = {
  title: string;
  sector: string;
  model: string;
  customer: string;
  generatedAt: string;
  sample: boolean;
  /**
   * 표지에 표시할 항목을 직접 지정한다(선택).
   * 지정하지 않으면 기존 기본 항목(프로젝트·목표 고객·수익 방식·문서 버전)을 사용한다.
   */
  coverFields?: Array<{ label: string; value: string }>;
  /** 정부 양식의 첫 쪽과 요약 표(선택) — 주면 표지 대신 제목 띠 · 일반현황 · 목차로 시작한다(plan-form.ts) */
  form?: PlanForm;
};

// 공문서 양식처럼 검정·회색만 쓴다(PDF 와 같은 값 — form-style.ts)
const colors = { ink: FORM.ink, body: FORM.body_ink, muted: FORM.muted, line: FORM.line, head: FORM.grey, pale: FORM.box_fill };
/** 워드 글자 크기(반 포인트) · 줄 사이(240 = 한 줄) */
const half = (pt: number) => Math.round(pt * 2);
const LINE = Math.round(240 * FORM.leading * 0.86);
const rule = (color: string, size: number, space = 0) => ({ style: BorderStyle.SINGLE, color, size, space });
/** 양식 표 테두리 — 위·아래는 검정, 안쪽은 회색 */
const formBorders = {
  top: rule(colors.ink, 12),
  bottom: rule(colors.ink, 12),
  left: rule(colors.line, 4),
  right: rule(colors.line, 4),
  insideHorizontal: rule(colors.line, 4),
  insideVertical: rule(colors.line, 4),
};

const docxFont = "NanumGothic";
const docxFontAttributes = {
  ascii: docxFont,
  cs: docxFont,
  eastAsia: docxFont,
  hAnsi: docxFont,
  hint: "eastAsia",
} as const;

class TextRun extends DocxTextRun {
  constructor(options: IRunOptions) {
    const font = options.font === undefined || options.font === docxFont ? docxFontAttributes : options.font;
    super({
      ...options,
      font,
      language: options.language ?? { value: "ko-KR", eastAsia: "ko-KR" },
    });
  }
}

function docxRuns(tokens: Token[] | undefined, fallback = ""): TextRun[] {
  if (!tokens?.length) return [new TextRun({ text: fallback, font: docxFont })];
  return tokens.flatMap((token): TextRun[] => {
    if (token.type === "strong") {
      return [new TextRun({ text: inlineText(token.tokens, token.text), bold: true, font: docxFont })];
    }
    if (token.type === "em") {
      return [new TextRun({ text: inlineText(token.tokens, token.text), italics: true, font: docxFont })];
    }
    if (token.type === "codespan") {
      return [new TextRun({ text: token.text, font: "Consolas", shading: { type: ShadingType.CLEAR, fill: "EEF2F0" } })];
    }
    if (token.type === "link") {
      return [new TextRun({ text: `${inlineText(token.tokens, token.text)} (${readableUrl(token.href)})`, color: colors.ink, underline: {} })];
    }
    if (isBreak(token)) return [new TextRun({ break: 1 })];
    if ("tokens" in token && Array.isArray(token.tokens)) return docxRuns(token.tokens, "text" in token ? String(token.text) : "");
    return [new TextRun({ text: "text" in token ? String(token.text) : "", font: docxFont })];
  });
}

type CellAlign = "left" | "right" | "center";
const docxAlign = (align: CellAlign) => align === "right" ? AlignmentType.RIGHT : align === "center" ? AlignmentType.CENTER : AlignmentType.LEFT;

function docxTableCell(text: string, header: boolean, align: CellAlign = "left", extra: Partial<ITableCellOptions> = {}, fit: { size: number; pad: number } = { size: FORM.table, pad: 110 }, keepNext = false): TableCell {
  const options: ITableCellOptions = {
    ...extra,
    shading: header ? { type: ShadingType.CLEAR, fill: colors.head } : undefined,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 90, bottom: 90, left: fit.pad, right: fit.pad },
    children: [new Paragraph({
      keepNext,
      // 머리칸은 양식처럼 가운데(숫자 열은 오른쪽 그대로)
      alignment: header && align === "left" ? AlignmentType.CENTER : docxAlign(align),
      children: textRuns(text, { bold: header, size: half(fit.size), color: header ? colors.ink : colors.body }),
      spacing: { after: 0, line: 290 },
    })],
  };
  return new TableCell(options);
}

/** 표지·일반 현황의 '항목 | 값' 표 — pairs 가 2면 한 줄에 두 쌍을 놓는다 */
function fieldTable(fields: Array<{ label: string; value: string }>, pairs: 1 | 2, width = 100, labelWidth = pairs === 2 ? 17 : 28): Table {
  const rows: TableRow[] = [];
  for (let index = 0; index < fields.length; index += pairs) {
    const row = fields.slice(index, index + pairs);
    rows.push(new TableRow({
      cantSplit: true,
      children: row.flatMap((field) => [
        docxTableCell(field.label, true, "center", { width: { size: labelWidth, type: WidthType.PERCENTAGE } }),
        // 짝이 안 맞는 마지막 칸은 남은 너비를 다 쓴다
        docxTableCell(field.value, false, "left", row.length < pairs ? { columnSpan: 3 } : { width: { size: 100 / pairs - labelWidth, type: WidthType.PERCENTAGE } }),
      ]),
    }));
  }
  const shares = pairs === 2 ? [labelWidth, 50 - labelWidth, labelWidth, 50 - labelWidth] : [labelWidth, 100 - labelWidth];
  return new Table({ width: { size: width, type: WidthType.PERCENTAGE }, columnWidths: docxShares(shares, Math.round(DOCX_TEXT_WIDTH * width / 100)), alignment: AlignmentType.CENTER, borders: formBorders, rows });
}

/** 제목 뒤 문단이 어떤 모양인지 — 절 바로 아래 '◦', '◦' 제목 아래 '-', 표 이름 아래 '※' (PDF 와 같은 규칙) */
type Mark = "" | "◦" | "-" | "·" | "※";
/**
 * 표시와 글 — 둘째 줄부터는 글에 맞춘다(1/20pt). 표시 폭만큼 내어 쓰고 빈칸 하나로 잇는다.
 * 탭으로 맞추면 휴대폰 · 맥의 미리보기가 탭 자리를 읽지 못해 표시와 글이 한참 벌어졌다(2026-12-27 미리보기로 확인).
 */
const HANG = 260;
const markWidth = (mark: string) => (mark === "-" || mark === "·" ? 150 : HANG);
const markRun = (mark: string, options: IRunOptions = {}) => new TextRun({ ...options, text: `${mark} `, font: docxFont });
const hanging = (left: number, mark: string) => ({ indent: { left: left + markWidth(mark), hanging: markWidth(mark) } });

/** '◦ 소제목' 줄 — 본문 안 작은 제목과 굵은 머리말 문단이 같이 쓴다. 더 작은 제목은 '-' */
function pointHeading(runs: TextRun[], depth = 4): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    children: [markRun(depth <= 4 ? "◦" : "-"), ...runs],
    keepNext: true,
    keepLines: true,
    ...hanging(depth <= 4 ? 0 : HANG, depth <= 4 ? "◦" : "-"),
    spacing: { before: 170, after: 60 },
  });
}
/** 표 이름 — '< 사업추진 일정 >'처럼 가운데 */
const tableName = (text: string) => new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, keepLines: true, spacing: { before: 200, after: 90 }, children: [new TextRun({ text: `< ${text} >`, bold: true, size: half(FORM.caption), color: colors.ink, font: docxFont })] });
/** 작은 안내 줄 — '※ …' */
const noteLine = (runs: TextRun[], mark: string, keepNext = false, after = 120) => new Paragraph({ keepNext, children: [markRun(mark, { size: half(FORM.note), color: colors.muted }), ...runs], ...hanging(0, mark), spacing: { after, line: 280 } });
/** '□ 일반현황' 같은 큰 제목 */
const boxTitle = (text: string) => new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, keepLines: true, spacing: { before: 280, after: 120 }, children: [new TextRun({ text, bold: true, size: half(FORM.box), color: colors.ink, font: docxFont })] });
const gapLine = (after = 140, keepNext = false) => new Paragraph({ keepNext, children: [], spacing: { before: 0, after, line: 20, lineRule: LineRuleType.EXACT } });

/** 목록 — 'ㅇ', 안쪽은 '-'. 양식 모양에서는 '-' 줄 아래라 한 칸 안으로, 표시는 '·' */
function listBlocks(list: Tokens.List, formed: boolean, noted = false): Paragraph[] {
  const base = formed ? HANG * 2 : 240;
  return blockLines([list]).map(({ mark, level, text, tokens, bold, numbered }, at, all) => new Paragraph({
    keepNext: noted && at === all.length - 1,
    children: [...(mark ? [markRun(formed && mark === "ㅇ" ? "·" : mark)] : []), ...(tokens && !bold ? docxRuns(tokens, text) : textRuns(text, { bold }))],
    ...(mark ? hanging(base + level * 280, "·") : { indent: { left: base + level * 280 + (numbered ? 0 : HANG) } }),
    spacing: { after: numbered ? 20 : 70, line: LINE },
  }));
}

/** 줄 바꿈이 든 글 → 줄마다 끊어 쓴 글자 */
function textRuns(text: string, options: IRunOptions = {}): TextRun[] {
  return text.split("\n").map((line, at) => new TextRun({ ...options, text: line, font: docxFont, ...(at ? { break: 1 } : {}) }));
}

/** 막대 한 칸 — 공백에 음영을 넣어 길이로 크기를 표현한다(Word에 그림을 넣지 않고 그린다). */
function barCell(width: number, fill: string, align: (typeof AlignmentType)[keyof typeof AlignmentType]): TableCell {
  const blocks = "\u00a0".repeat(Math.max(0, Math.round(width)));
  return new TableCell({
    margins: { top: 40, bottom: 40, left: 60, right: 60 },
    children: [new Paragraph({
      alignment: align,
      children: blocks ? [new TextRun({ text: blocks, size: 16, shading: { type: ShadingType.CLEAR, fill }, font: docxFont })] : [],
      spacing: { after: 0 },
    })],
  });
}

/**
 * 누적 손익 곡선을 Word에서 표현한다.
 * 이미지를 넣을 수 없으므로 0을 가운데 두고 좌(적자)·우(흑자)로 뻗는 막대표로 그린다.
 */
function chartTable(points: ChartPoint[], breakEvenMonth: number | null): Table {
  /*
   * 막대 길이 기준은 웹·PDF 와 같은 반올림 눈금을 쓴다. 예전에는 실제 최댓값을
   * 기준으로 삼아, 같은 플랜인데 PDF 와 Word 의 막대 비율이 서로 달랐다.
   */
  const scale = chartScale(points);
  const peak = Math.max(1, Math.abs(scale.min), Math.abs(scale.max));
  const MAX_BLOCKS = 26;
  const label = (p: ChartPoint, i: number) =>
    breakEvenMonth === i + 1 ? `${p.label} ◀ 월 흑자 전환` : p.label;

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: docxShares([22, 28, 28, 22]),
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    },
    rows: points.map((p, i) => {
      const blocks = (Math.abs(p.value) / peak) * MAX_BLOCKS;
      const negative = p.value < 0;
      return new TableRow({
        children: [
          new TableCell({
            width: { size: 22, type: WidthType.PERCENTAGE },
            margins: { top: 40, bottom: 40, left: 0, right: 80 },
            children: [new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [new TextRun({ text: label(p, i), size: 17, color: breakEvenMonth === i + 1 ? colors.ink : colors.muted, bold: breakEvenMonth === i + 1, font: docxFont })],
              spacing: { after: 0 },
            })],
          }),
          barCell(negative ? blocks : 0, "BFBFBF", AlignmentType.RIGHT),
          barCell(negative ? 0 : blocks, "595959", AlignmentType.LEFT),
          new TableCell({
            width: { size: 22, type: WidthType.PERCENTAGE },
            margins: { top: 40, bottom: 40, left: 80, right: 0 },
            children: [new Paragraph({
              children: [new TextRun({ text: `${shortWon(p.value)}원`, size: 17, color: negative ? colors.muted : colors.ink, font: docxFont })],
              spacing: { after: 0 },
            })],
          }),
        ],
      });
    }),
  });
}

function docxBlocks(document: BusinessDocument, form?: PlanForm): Array<Paragraph | Table> {
  const blocks: Array<Paragraph | Table> = [];
  const tokens = lexPlanMarkdown(document.markdown), formed = !!form;
  let skippedTitle = false, mark: Mark = "";
  const after = (index: number) => tokens.slice(index + 1).filter(next => next.type !== "space");
  /** 바로 아래가 딸린 줄('※' 안내)인지 — 표 · 문단 · 상자의 끝을 그것과 같은 쪽에 둔다(PDF 의 tailHeight 와 같은 규칙) */
  const noted = (index: number) => {
    const [next] = after(index);
    return formed && next?.type === "paragraph" && !splitLeadLabel(next.tokens) && ((tokens[index].type === "table" && mark === "※") || inlineText(next.tokens, next.text).startsWith("※"));
  };
  const paragraph = (runs: TextRun[], text: string, keepNext = false) => {
    if (formed && (mark === "※" || text.startsWith("※"))) return noteLine(text.startsWith("※") ? textRuns(text.replace(/^※\s*/, ""), { size: half(FORM.note), color: colors.muted }) : textRuns(text, { size: half(FORM.note) }), "※", keepNext);
    const left = mark === "-" ? HANG : mark === "·" ? HANG * 2 : 0;
    return new Paragraph({ keepNext, children: mark ? [markRun(mark), ...runs] : runs, ...(mark ? hanging(left, mark) : {}), spacing: { after: 110, line: LINE } });
  };

  for (const [index, token] of tokens.entries()) {
    if (token.type === "heading") {
      if (!skippedTitle && token.depth === 1) {
        skippedTitle = true;
        continue;
      }
      const text = inlineText(token.tokens, token.text);
      if (token.depth >= 4) {
        const [first, second] = after(index);
        const named = formed && isTableName(text) && (first?.type === "table" || (first?.type === "paragraph" && second?.type === "table" && inlineText(first.tokens, first.text).length <= NOTE_LENGTH));
        blocks.push(named ? tableName(text) : pointHeading(docxRuns(token.tokens, token.text), token.depth));
        mark = !formed ? "" : named ? "※" : token.depth === 4 ? "-" : "·";
        continue;
      }
      mark = formed ? "◦" : "";
      if (token.depth <= 2 && isBoxTitle(text)) {
        blocks.push(boxTitle(text));
        if (form?.overview.length) blocks.push(fieldTable(form.overview, 1, 100, 18), gapLine());
        continue;
      }
      const { name, sub } = chapterName(text);
      if (formed && isAppendix(text)) blocks.push(nextPage());
      blocks.push(new Paragraph({
        heading: token.depth <= 2 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
        children: sub ? [new TextRun({ text: name, font: docxFont }), new TextRun({ text: `_${sub}`, bold: false, size: half(FORM.chapterSub), font: docxFont })] : docxRuns(token.tokens, token.text),
        // 제목만 쪽 끝에 홀로 남지 않게 다음 문단과 붙여 둔다
        keepNext: true,
        keepLines: true,
        // 장 제목 — 검은 테두리 이름표
        ...(token.depth <= 2 ? { indent: { left: 100, right: 100 }, border: { top: rule(colors.ink, 10, 5), bottom: rule(colors.ink, 10, 5), left: rule(colors.ink, 10, 5), right: rule(colors.ink, 10, 5) } } : {}),
        spacing: { before: token.depth <= 2 ? 400 : 240, after: token.depth <= 2 ? 200 : 90 },
      }));
      continue;
    }
    if (token.type === "paragraph") {
      const lead = splitLeadLabel(token.tokens);
      if (lead) {
        blocks.push(pointHeading([new TextRun({ text: lead.label, font: docxFont })]));
        mark = formed ? "-" : "";
        const [head, ...tail] = lead.rest;
        if (!lead.rest.some((rest) => rest.raw.trim())) continue;
        blocks.push(paragraph(docxRuns(head.type === "text" ? [{ ...head, text: head.text.trimStart() } as Token, ...tail] : lead.rest), inlineText(lead.rest), noted(index)));
        continue;
      }
      // 상자나 표를 여는 문장은 그것과 같은 쪽에 둔다(PDF 와 같은 규칙)
      blocks.push(paragraph(docxRuns(token.tokens, token.text), inlineText(token.tokens, token.text), ["blockquote", "table"].includes(after(index)[0]?.type) || noted(index)));
      continue;
    }
    if (token.type === "blockquote") {
      blocks.push(new Paragraph({
        keepNext: noted(index),
        keepLines: true,
        // 상자 하나는 문단 하나다 — 문단을 나누면 미리보기에서 상자가 줄마다 끊긴다
        children: textRuns(blockLines(token.tokens ?? []).map(line => `${"\u00a0".repeat(line.level * 3)}${line.mark ? `${line.mark} ` : ""}${line.text}`).join("\n"), { color: colors.body }),
        shading: { type: ShadingType.CLEAR, fill: colors.pale },
        border: { left: rule(colors.ink, 18, 8) },
        indent: { left: 180 },
        spacing: { before: 80, after: 180, line: LINE },
      }));
      continue;
    }
    if (token.type === "list") {
      blocks.push(...listBlocks(token as Tokens.List, formed, noted(index)));
      continue;
    }
    if (token.type === "table") {
      const table = token as Tokens.Table, { rows, sources } = tableText(table);
      // 숫자 열은 화면처럼 오른쪽에 맞춘다(머리줄 ---:, 없으면 금액 열 — lexPlanMarkdown 이 정해 둔다)
      const aligns = table.header.map((_, column): CellAlign => table.align[column] === "center" ? "center" : table.align[column] === "right" ? "right" : "left");
      const layout = docxTableLayout(rows), below = noted(index), kept = below || sources.length > 0;
      blocks.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        columnWidths: layout.widths,
        borders: formBorders,
        rows: rows.map((row, rowIndex) => new TableRow({
          tableHeader: rowIndex === 0,
          cantSplit: true,
          children: row.map((cell, column) => docxTableCell(cell, rowIndex === 0, aligns[column], {}, layout, kept && rowIndex === rows.length - 1)),
        })),
      }));
      // 칸에는 이름과 번호만 두고, 주소는 표 아래에 모은다
      blocks.push(gapLine(sources.length ? 40 : 140, kept), ...sources.map((source, at) => new Paragraph({ keepNext: below || at < sources.length - 1, children: [new TextRun({ text: `${at ? "" : "출처 "}${source}`, size: half(FORM.source), color: colors.muted, font: docxFont })], ...(at ? { indent: { left: 380 } } : {}), spacing: { after: at === sources.length - 1 ? 160 : 10, line: 260 } })));
      continue;
    }
    if (token.type === "hr") {
      blocks.push(new Paragraph({ border: { bottom: { color: colors.line, size: 6, style: BorderStyle.SINGLE } }, spacing: { before: 120, after: 160 } }));
      continue;
    }
    if (token.type === "code") {
      if ((token as Tokens.Code).lang === CHART_FENCE_LANG) {
        const spec = parseChartSpec(token.text);
        // 형식이 어긋나면 원시 JSON을 문서에 흘리지 않는다
        if (spec) {
          // 화면 차트와 같은 제목 — 막대표만 있으면 무슨 값인지 알 수 없었다
          if (spec.title) blocks.push(tableName(spec.title), new Paragraph({ keepNext: true, alignment: AlignmentType.RIGHT, spacing: { after: 40 }, children: [new TextRun({ text: "(단위: 원)", size: half(FORM.source), color: colors.muted, font: docxFont })] }));
          blocks.push(chartTable(spec.points, spec.breakEvenMonth));
          blocks.push(gapLine(160));
        }
        continue;
      }
      blocks.push(new Paragraph({
        children: [new TextRun({ text: token.text, font: "Consolas", size: 18 })],
        shading: { type: ShadingType.CLEAR, fill: colors.pale },
        spacing: { after: 150 },
      }));
    }
  }
  return blocks;
}

/** 목차의 항목 칸 — 회색 바탕에 굵게, 머리줄만 가운데 */
const contentsCell = (text: string, header: boolean) => new TableCell({
  shading: { type: ShadingType.CLEAR, fill: colors.head }, verticalAlign: VerticalAlign.CENTER, margins: { top: 90, bottom: 90, left: 140, right: 110 },
  children: [new Paragraph({ alignment: header ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { after: 0, line: 290 }, children: [new TextRun({ text, bold: true, size: half(FORM.table), color: colors.ink, font: docxFont })] })],
});
/** 정부 양식의 첫 쪽 — 회색 제목 띠, 안내 한 줄, □ 일반현황, □ 목차(항목 · 세부항목) */
function frontBlocks(document: BusinessDocument, form: PlanForm, first: boolean): Array<Paragraph | Table> {
  const contents: string[][] = [["항목", "세부항목"]];
  for (const token of lexPlanMarkdown(document.markdown)) {
    if (token.type !== "heading" || (token.depth !== 2 && token.depth !== 3)) continue;
    const text = inlineText(token.tokens, token.text), row = contents[contents.length - 1];
    if (token.depth === 3 && contents.length > 1) row[1] += `${row[1] ? "\n" : ""}${text}`;
    else if (token.depth === 2) {
      if (contents.length > 1 && !row[1]) row[1] = chapterName(row[0]).sub;
      contents.push([text, ""]);
    }
  }
  const last = contents[contents.length - 1];
  if (!last[1]) last[1] = chapterName(last[0]).sub;
  const title = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: [DOCX_TEXT_WIDTH],
    borders: { ...formBorders, left: rule(colors.ink, 8), right: rule(colors.ink, 8), top: rule(colors.ink, 8), bottom: rule(colors.ink, 8) },
    rows: [new TableRow({ children: [new TableCell({ shading: { type: ShadingType.CLEAR, fill: colors.head }, margins: { top: 160, bottom: 160, left: 160, right: 160 }, children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0, line: 360 }, children: [new TextRun({ text: form.heading, bold: true, size: half(FORM.title), color: colors.ink, font: docxFont })] })] })] })],
  });
  return [
    ...(first ? [] : [nextPage()]),
    title, gapLine(100),
    noteLine([new TextRun({ text: form.notice, size: half(FORM.note), color: colors.muted, font: docxFont })], "※", false, 60),
    boxTitle("□ 일반현황"), fieldTable(form.status, 2), gapLine(60),
    boxTitle("□ 목차"),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: docxShares([36, 64]), borders: formBorders,
      rows: contents.map(([part, items], at) => new TableRow({ cantSplit: true, tableHeader: at === 0, children: [contentsCell(chapterName(part).name, at === 0), docxTableCell(items, at === 0)] })),
    }),
    nextPage(),
  ];
}

/** 새 쪽에서 시작 — 쪽 넘김 글자(PageBreak)는 아이폰 · 맥 미리보기에서 빈 네모로 보여, 높이 없는 문단의 '앞에서 쪽 나누기'로 넘긴다 */
const nextPage = () => new Paragraph({ pageBreakBefore: true, spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT }, children: [] });

function coverBlocks(document: BusinessDocument, project: DocumentProjectMeta, first: boolean): Array<Paragraph | Table> {
  const fields = project.coverFields?.length ? project.coverFields : [
    { label: "프로젝트", value: project.title },
    { label: "목표 고객", value: project.customer },
    { label: "수익 방식", value: project.model },
    { label: "문서 버전", value: document.versionLabel },
  ];
  return [
    ...(!first ? [nextPage()] : []),
    // 제목을 굵은 검정 줄 두 개 사이에 가운데로 둔다
    new Paragraph({
      alignment: AlignmentType.CENTER,
      border: { top: rule(colors.ink, 18, 24) },
      children: [new TextRun({ text: document.title, bold: true, color: colors.ink, size: 48, font: docxFont })],
      spacing: { before: first ? 2600 : 2000, after: 160 },
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      border: { bottom: rule(colors.ink, 18, 24) },
      children: [new TextRun({ text: document.type, color: colors.muted, size: 23, font: docxFont })],
      spacing: { after: 2000 },
    }),
    fieldTable([...fields, { label: "작성일", value: officialDate(project.generatedAt) }], 1, 70),
    new Paragraph({
      children: [new TextRun({
        text: project.sample
          ? "이 문서는 화면 검증용 가상 사례입니다. 실제 사업 판단에는 사용할 수 없습니다."
          : "확정 표시가 없는 시장 수치와 가정은 인터뷰, 계약서, 견적서 또는 공식 자료로 다시 확인해야 합니다.",
        color: colors.muted,
        size: 18,
        font: docxFont,
      })],
      shading: { type: ShadingType.CLEAR, fill: colors.pale },
      border: { top: rule(colors.line, 4, 6), bottom: rule(colors.line, 4, 6), left: rule(colors.line, 4, 6), right: rule(colors.line, 4, 6) },
      indent: { left: 120, right: 120 },
      spacing: { before: 2000, after: 100 },
    }),
    nextPage(),
  ];
}

type DeliveryFontData = Buffer | Uint8Array;

function deliveryFontData(fontData?: DeliveryFontData) {
  return fontData ? Buffer.from(fontData) : readFileSync(deliveryFontPath());
}

// NanumGothic으로 렌더되는 모든 텍스트를 모은다(서브셋 커버리지의 상한 집합).
// 본문은 마크다운에 있고, 나머지는 표지·바닥글 고정 라벨과 프로젝트/문서 필드다.
// 코드스팬은 Consolas로 렌더되므로 NanumGothic 커버리지 대상이 아니다.
function collectDeliveryText(documents: BusinessDocument[], project: DocumentProjectMeta): string {
  const parts: string[] = [
    // 표지·바닥글·메타에서 쓰는 고정 라벨(coverBlocks/footer/Document)
    "창업 실행 캔버스 프로젝트 목표 고객 수익 방식 문서 버전 작성일 일반현황 목차 항목 세부항목 출처 □ ㅇ ◦ · ※ - < > _ 전체 창업 실행 문서 한국 초보 창업자를 위한 실행 문서 년 월 일 (단위: 원) 개월차 월 흑자 전환",
    // 숫자·영문·문장부호 안전망
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,·|()[]{}<>-–—:;/%~!?\"'`@#&*+=₩$…“”‘’",
    project.title,
    project.customer,
    project.model,
    project.sector,
    officialDate(project.generatedAt),
    // 커스텀 표지 항목(라벨·값)도 서브셋 대상에 포함
    ...([...(project.coverFields ?? []), ...(project.form?.status ?? []), ...(project.form?.overview ?? [])].flatMap((f) => [f.label, f.value])),
    project.form?.heading ?? "", project.form?.notice ?? "",
  ];
  for (const document of documents) {
    parts.push(document.title, document.type, document.versionLabel, document.markdown);
    if (document.executiveSummary) parts.push("한 장 사업 요약 입력 제안 계산 확인 필요", JSON.stringify(document.executiveSummary));
  }
  return parts.join("\n");
}

/** 눈에 안 보이는 제어 문자 · 짝 잃은 글자를 덜어 낸다 — 하나만 있어도 워드가 파일을 열지 못한다 */
const printable = <T>(value: T): T => (typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
  : Array.isArray(value) ? value.map(printable) : value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, printable(one)])) : value) as T;

export async function renderDocx(
  documents: BusinessDocument[],
  project: DocumentProjectMeta,
  fontData?: DeliveryFontData,
): Promise<Buffer> {
  [documents, project] = printable([documents, project] as const) as [BusinessDocument[], DocumentProjectMeta];
  const onePage = documents.length === 1 && !!documents[0].executiveSummary;
  const children = documents.flatMap((document, index) => document.executiveSummary ? summaryDocxBlocks(document.executiveSummary) : [
    ...(project.form ? frontBlocks(document, project.form, index === 0) : coverBlocks(document, project, index === 0)),
    ...docxBlocks(document, project.form),
  ]);
  // 실제 쓰인 글리프만 담은 서브셋을 임베드한다(4MB → 수백KB). 실패 시 전체 폰트로 폴백.
  const fullFont = deliveryFontData(fontData);
  const embeddedFont = subsetTrueType(fullFont, glyphIdsForText(fullFont, collectDeliveryText(documents, project))) ?? fullFont;
  const doc = new Document({
    creator: "창업 실행 캔버스",
    title: documents.length === 1 ? documents[0].title : `${project.title} 전체 창업 실행 문서`,
    description: "한국 초보 창업자를 위한 실행 문서",
    fonts: [{ name: docxFont, data: embeddedFont }],
    styles: {
      default: {
        document: { run: { font: docxFontAttributes, language: { value: "ko-KR", eastAsia: "ko-KR" }, size: half(FORM.body), color: colors.body }, paragraph: { spacing: { line: LINE } } },
        heading1: { run: { font: docxFontAttributes, language: { value: "ko-KR", eastAsia: "ko-KR" }, size: half(FORM.chapter), bold: true, color: colors.ink } },
        heading2: { run: { font: docxFontAttributes, language: { value: "ko-KR", eastAsia: "ko-KR" }, size: half(FORM.section), bold: true, color: colors.ink } },
        heading3: { run: { font: docxFontAttributes, language: { value: "ko-KR", eastAsia: "ko-KR" }, size: half(FORM.point), bold: true, color: colors.ink } },
      },
    },
    sections: [{
      // 상세 문서는 표지에 머리말·쪽 번호를 찍지 않는다
      // 여백: 위 · 좌우 20mm(1134), 아래 15mm(850) — 정부 서식 설계기준(행정업무규정 시행규칙 별표: 위 · 좌우 20mm). 한 장 요약은 한 쪽에 담으려고 예전 값 그대로
      properties: { titlePage: !onePage && !project.form, page: { ...(onePage ? { size: { width: 11906, height: 16838 } } : {}), margin: onePage ? { top: 760, right: 900, bottom: 760, left: 900 } : { top: 1134, right: 1134, bottom: 850, left: 1134 } } },
      children,
      footers: onePage ? {
        default: new Footer({ children: [new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [
            new TextRun({ text: `${project.title}  |  `, color: "65766F", size: 16, font: docxFont }),
            new TextRun({ children: [PageNumber.CURRENT], color: "65766F", size: 16 }),
          ],
        })] }),
      } : {
        default: new Footer({ children: [new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: "- ", color: colors.ink, size: half(FORM.page), font: docxFont }),
            new TextRun({ children: [PageNumber.CURRENT], color: colors.ink, size: half(FORM.page) }),
            new TextRun({ text: " -", color: colors.ink, size: half(FORM.page), font: docxFont }),
          ],
        })] }),
        first: new Footer({ children: [new Paragraph("")] }),
      },
    }],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}

function summaryDocxBlocks(summary: ExecutiveSummary): Paragraph[] {
  const paragraphs = [
    new Paragraph({ style: "Title", children: [new TextRun({ text: summary.title, size: 32, bold: true, color: "171C24" })], spacing: { after: 80, line: 360 } }),
    new Paragraph({ children: [new TextRun({ text: `한 장 사업 요약 | ${summary.planType}`, size: 18, color: "596579" })], spacing: { after: 150, line: 240 } }),
  ];
  for (const block of summary.blocks) {
    paragraphs.push(new Paragraph({ children: [new TextRun({ text: block.title, size: 21, bold: true, color: "171C24" })], keepNext: true, spacing: { before: 110, after: 45, line: 250 } }));
    for (const line of block.lines) paragraphs.push(new Paragraph({ children: [
      new TextRun({ text: `${line.label}  `, bold: true, size: 17, color: "394659" }),
      new TextRun({ text: line.value, size: 18, color: "26303E" }),
      new TextRun({ text: `  [${summaryBasisLabel(line.basis)}]`, size: 15, color: "657286" }),
    ], spacing: { after: 40, line: 245 } }));
  }
  paragraphs.push(new Paragraph({ children: [new TextRun({ text: summary.note, size: 15, color: "657286" })], spacing: { before: 150, after: 0, line: 220 } }));
  return paragraphs;
}

function deliveryFontPath() {
  return path.join(process.cwd(), "public", "fonts", "NanumGothic-Regular.ttf");
}
export async function renderPdf(
  documents: BusinessDocument[],
  project: DocumentProjectMeta,
  fontData?: DeliveryFontData,
): Promise<Buffer> {
  // 수학 빼기 기호(−, U+2212)는 나눔고딕에 글자가 없어 PDF에서 빈 네모로 찍힌다 — 붙임표로 바꿔 그린다
  // shortcut: 지금 본문에서 글꼴에 없는 글자는 이것 하나다(2026-11-13 실제 계획서 4건 대조), 다른 글자가 보이면 여기에 더한다
  [documents, project] = printable([documents, project] as const) as [BusinessDocument[], DocumentProjectMeta];
  return renderLightweightPdf(documents.map(document => ({ ...document, markdown: document.markdown.replace(/\u2212/g, "-") })), project, deliveryFontData(fontData));
}

function safeFileName(value: string) {
  return stripBidiControls(value).replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, "-").slice(0, 80);
}

export async function renderDeliveryZip(
  documents: BusinessDocument[],
  project: DocumentProjectMeta,
  fontData?: DeliveryFontData,
): Promise<Buffer> {
  const [pdf, docx] = await Promise.all([
    renderPdf(documents, project, fontData),
    renderDocx(documents, project, fontData),
  ]);
  return packageDeliveryZip(pdf, docx, project);
}

export async function packageDeliveryZip(
  pdf: Buffer | Uint8Array,
  docx: Buffer | Uint8Array,
  project: DocumentProjectMeta,
): Promise<Buffer> {
  const archive = new JSZip();
  const combinedName = safeFileName(`${project.title}-전체-창업-실행-문서`);
  archive.file(`00_${combinedName}.pdf`, pdf);
  archive.file(`00_${combinedName}.docx`, docx);
  return await archive.generateAsync({ type: "nodebuffer", compression: "STORE" });
}
