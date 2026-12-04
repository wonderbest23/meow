import { detectPii } from "../talk/pii";
import { canMake } from "./intake";
import { squash, type Fact, type WorkItem, type WorkTable } from "./types";
import { buildXlsx, type XlsxCell } from "./xlsx";
import { stripBidiControls } from "../text/bidi";

/*
 * 서류 만들기 — '작성' 항목을 실제 파일(엑셀 · 워드)로 만든다. AI 를 부르지 않는 순수 조립이다.
 * 칸에 들어가는 값은 두 곳에서만 온다: 사업 정보(계획서 값 중 손님이 말한 것)와 손님이 답한 값. 모르는 칸은 비워 두고 옆 칸에 '확인 필요'.
 * 고정 글(칸 이름 · 안내 줄)은 TEMPLATE_TEXT 에 다 모아 둔다 — 시험이 "파일 안의 글 = 고정 글 + 입력 값"인지 칸마다 견준다.
 * 초안이다: 기관 · 세무사 양식이 따로 있으면 그 양식이 먼저다(안내 줄에 적는다). 주민등록번호 · 카드 번호 · 비밀번호 모양의 값은 넣지 않는다.
 */
export const NEED = "확인 필요";
export const HEADER_FIELDS = ["상호", "대표자", "사업자등록번호", "사업장 주소", "업종"] as const;
export const TABLE_COLUMNS = ["날짜", "거래처", "내용", "금액", "비고"] as const;
const BODY_FIELD = "내용";
export const DOC_LABEL = { item: "항목", value: "내용", mark: "확인", request: "요청 내용", due: "기한", date: "작성일", table: "표 내용", sign: "작성자 (서명)", sheet: "서류" } as const;
export const NOTE_BLANK = "노란 칸 · '확인 필요' 칸은 아직 모르는 값입니다. 채운 뒤에 보내 주세요.";
export const NOTE_DRAFT = "오늘창업이 손님이 알려 준 값으로 만든 초안입니다. 세무사 · 기관이 정한 양식이 있으면 그 양식을 따릅니다.";
/** 서류의 알맹이 칸 — 이것이 비어 있으면 보낼 서류가 아니다(상황판에서 준비됨이 되지 않는다). 머리 칸(대표자 · 주소 …)이 빈 것은 빈칸 표시만 한다 */
export const BODY_BLANKS: readonly string[] = [DOC_LABEL.table, BODY_FIELD];
export const TEMPLATE_TEXT: readonly string[] = [NEED, ...HEADER_FIELDS, ...TABLE_COLUMNS, ...Object.values(DOC_LABEL), NOTE_BLANK, NOTE_DRAFT];

export type WorkTemplate = "table" | "statement";
export type { WorkTable };
export type MakeInput = {
  item: WorkItem;
  /** 사업 정보 — 계획서 · 대화에서 손님이 말한 값만(짐작 값은 넣지 않는다: lib/work/business.ts) */
  business: readonly Fact[];
  /** 손님이 이 서류를 위해 답한 값 — 같은 칸이면 사업 정보보다 먼저다 */
  answers?: readonly Fact[];
  /** 손님이 준 표(명세 · 내역) — 없으면 빈 줄과 '확인 필요' */
  table?: WorkTable;
  /** 작성일(한국 날짜 YYYY-MM-DD) — 부르는 쪽이 준다 */
  today: string;
  formats?: Array<"xlsx" | "docx">;
};
export type DocModel = { title: string; meta: Array<{ label: string; value: string }>; table: WorkTable | null; notes: string[] };
export type MadeFile = { name: string; mime: string; bytes: Uint8Array };
export type MakeResult =
  | { ok: true; template: WorkTemplate; model: DocModel; files: MadeFile[]; filled: Fact[]; blanks: string[] }
  | { ok: false; why: "not-makeable" }
  /** 알맹이(표 내용 · 내용)를 아직 모른다 — 빈 껍데기 파일은 만들지 않는다. blanks 는 손님에게 물을 칸 */
  | { ok: false; why: "needs-content"; blanks: string[] };

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const tidy = (value: string, max = 300) => value.replace(/\s+/g, " ").trim().slice(0, max);
/** 넣어도 되는 값 — 개인 식별 정보 모양이면 비운다(확인 필요로 남는다) */
const safe = (value: string, max = 300) => { const text = tidy(value, max); return text && !detectPii(text) ? text : ""; };
export const safeFileName = (value: string) => stripBidiControls(value).replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "서류";
export const templateFor = (name: string): WorkTemplate => (/확인서|사유서|소명|경위서|설명서|계획서/.test(name) ? "statement" : "table");

/** 서류의 내용(칸과 값) — 파일 형식과 상관없는 한 벌. 엑셀 · 워드 · PDF 가 같은 것을 그린다 */
export function docModel(input: MakeInput): { model: DocModel; template: WorkTemplate; filled: Fact[]; blanks: string[] } {
  const template = templateFor(input.item.name);
  const given = new Map<string, string>();
  for (const fact of [...input.business, ...(input.answers ?? [])]) { const value = safe(fact.value); if (fact.label.trim() && value) given.set(squash(fact.label), value); }
  const meta: DocModel["meta"] = HEADER_FIELDS.map((label) => ({ label, value: given.get(squash(label)) ?? "" }));
  // 손님이 따로 답한 칸(머리 칸 · 내용 칸이 아닌 것)은 답한 이름 그대로 덧붙인다
  const known = new Set([...HEADER_FIELDS, BODY_FIELD].map(squash));
  for (const fact of input.answers ?? []) { const label = tidy(fact.label, 40), value = safe(fact.value); if (label && value && !known.has(squash(label))) { known.add(squash(label)); meta.push({ label, value }); } }
  if (template === "statement") meta.push({ label: BODY_FIELD, value: given.get(squash(BODY_FIELD)) ?? "" });
  const fixed: DocModel["meta"] = [{ label: DOC_LABEL.request, value: tidy(input.item.reason, 400) }, ...(input.item.due ? [{ label: DOC_LABEL.due, value: input.item.due }] : []), { label: DOC_LABEL.date, value: input.today }];
  let table: WorkTable | null = null;
  const blanks = meta.filter((row) => !row.value).map((row) => row.label);
  if (template === "table") {
    const columns = (input.table?.columns.map((name) => tidy(name, 30)).filter(Boolean).slice(0, 12)) ?? [];
    const rows = (input.table?.rows ?? []).slice(0, 500).map((row) => row.map((cell) => safe(String(cell ?? ""), 200)));
    table = columns.length && rows.length ? { columns, rows: rows.map((row) => columns.map((_, index) => row[index] ?? "")) } : { columns: [...TABLE_COLUMNS], rows: [] };
    if (!table.rows.length) blanks.push(DOC_LABEL.table);
  }
  const model: DocModel = { title: tidy(input.item.name, 60), meta: [...meta, ...fixed], table, notes: [...(blanks.length ? [NOTE_BLANK] : []), NOTE_DRAFT] };
  return { model, template, filled: meta.filter((row) => row.value), blanks };
}

export const EMPTY_ROWS = 3;
function xlsxRows(model: DocModel): XlsxCell[][] {
  const rows: XlsxCell[][] = [[{ text: model.title, style: 1 }], [], [{ text: DOC_LABEL.item, style: 1 }, { text: DOC_LABEL.value, style: 1 }, { text: DOC_LABEL.mark, style: 1 }]];
  for (const row of model.meta) rows.push([{ text: row.label }, row.value ? { text: row.value } : { text: "", style: 2 }, { text: row.value ? "" : NEED }]);
  if (model.table) {
    rows.push([], model.table.columns.map((name) => ({ text: name, style: 1 as const })));
    if (model.table.rows.length) for (const row of model.table.rows) rows.push(row.map((cell) => ({ text: cell })));
    else for (let index = 0; index < EMPTY_ROWS; index++) rows.push(model.table.columns.map((_, c) => (c === model.table!.columns.length - 1 && index === 0 ? { text: NEED, style: 2 as const } : { text: "", style: 2 as const })));
  }
  rows.push([], ...model.notes.map((note) => [{ text: note }]));
  return rows;
}

/** PDF 로 그릴 때 쓰는 글(마크다운) — 엑셀 · 워드와 같은 칸과 값. PDF 는 lib/work/make-pdf.ts(서버 전용: 글꼴 파일이 필요하다) */
export function docMarkdown(model: DocModel): string {
  const md = (text: string) => text.replace(/\|/g, "\\|") || " ";
  const lines = [`| ${DOC_LABEL.item} | ${DOC_LABEL.value} | ${DOC_LABEL.mark} |`, "| --- | --- | --- |", ...model.meta.map((row) => `| ${md(row.label)} | ${md(row.value)} | ${row.value ? " " : NEED} |`)];
  if (model.table) {
    const columns = model.table.columns;
    lines.push("", `| ${columns.map(md).join(" | ")} |`, `| ${columns.map(() => "---").join(" | ")} |`);
    if (model.table.rows.length) for (const row of model.table.rows) lines.push(`| ${row.map(md).join(" | ")} |`);
    else lines.push(`| ${columns.map((_, c) => (c === columns.length - 1 ? NEED : " ")).join(" | ")} |`);
  }
  return [...lines, "", ...model.notes].join("\n");
}

/** '작성' 항목 하나를 파일로 — 표 · 명세는 엑셀, 확인서 · 사유서는 워드(formats 로 바꿀 수 있다). 기관이 떼어 주는 서류는 만들지 않는다 */
export async function makeDocument(input: MakeInput): Promise<MakeResult> {
  if (input.item.source !== "make" || !canMake(input.item.name)) return { ok: false, why: "not-makeable" };
  const { model, template, filled, blanks } = docModel(input);
  if (blanks.some((blank) => BODY_BLANKS.includes(blank))) return { ok: false, why: "needs-content", blanks };
  const formats = input.formats?.length ? [...new Set(input.formats)] : [template === "table" ? "xlsx" as const : "docx" as const];
  const base = safeFileName(model.title), files: MadeFile[] = [];
  for (const format of formats) {
    if (format === "xlsx") files.push({ name: `${base}.xlsx`, mime: XLSX_MIME, bytes: await buildXlsx({ name: DOC_LABEL.sheet, rows: xlsxRows(model), widths: [24, 44, 14, 16, 16] }, model.title) });
    // 워드 그리개(docx 라이브러리)는 쓸 때만 불러온다 — 서버에서만 돈다(브라우저 개발 묶음에서는 이 라이브러리가 깨진다)
    else files.push({ name: `${base}.docx`, mime: DOCX_MIME, bytes: await (await import("./make-docx")).docxBytes(model, template) });
  }
  return { ok: true, template, model, files, filled, blanks };
}
