import raw from "../../data/talk/document-asks.json";
import type { DocSpec } from "../artifacts/types";
import type { DocumentAskKind } from "./document-asks";

/*
 * 서명할 문서의 칸 한 표(data/talk/document-asks.json kinds[].fields) — 묻는 목록 · 빈 칸 검사 · 대화 → 문서 칸 옮기기가 같은 표를 읽는다.
 * 2026-12-10 손님 대화 점검 15차 23(운영 rev fd40c344): 2차례에 이름 · 시급 · 요일 · 시간 · 시작일 · 가게 이름 · 대표자 · 가게 주소를 모두 말했는데
 *   "서명 링크를 만들려면 근로계약서의 비어 있는 칸(상호, 대표자 성명, 사업장 주소, 연락처)을 채워야 해요." 한 문장만 나왔다(문서 카드 없음 · 서명 카드 없음).
 *   까닭 ① 서명할 문서를 고를 때(lib/integrations/tools.ts freshSignDocument) 이번 말의 조건을 숫자 · '이름은 ○○'만 보았다 — 앞 점검(13 · 14차)에서 같은 이름 · 시급 · 시간으로
 *          만든 예전 계약서가 그 조건을 다 담았으니 '이번 문서'로 다시 썼고, 그 문서의 사업장 칸은 비어 있었다(이번 말의 가게 이름 · 대표자 · 주소는 보지 않았다).
 *        ② 빈 칸 검사가 문서의 '확인 필요' 칸을 모두 물었다 — 묻는 목록에 없던 연락처까지.
 *        ③ 예전 문서로 빈 칸을 물을 때 그 문서 카드를 내지 않았다.
 *   구조: 칸은 표 한 곳. 값은 AI 가 make_document 의 fields 로 넘기고(손님이 말한 값인지 코드가 확인), 비면 코드가 손님 말에서 찾는다(givenFields — 표의 cues · finds · shapes).
 *     문서를 만든 뒤 코드가 그 값을 칸에 넣고(applyFields) 다시 본다 — 빈 칸 검사는 표의 required 칸만(blankFields), 묻는 목록(asks)에 없는 칸은 막지 않는다.
 * 규칙 시험: scripts/rule-sign-doc-fields.test.ts
 */
export type DocField = { id: string; ask: number | null; label: string; labels: string[]; required: boolean; shape: string; cues: string[]; finds: string[] };
type FieldParse = { split: string; marker: string; tails: string; honor: string; unknown: string; notNames: string[]; shapes: Record<string, string> };
const PARSE = (raw as unknown as { fieldParse: FieldParse }).fieldParse;
export const BLANK = "확인 필요";

/** 문서 종류의 칸 표(없으면 빈 목록) */
export const kindFields = (kind: DocumentAskKind | null | undefined): DocField[] => ((kind as unknown as { fields?: DocField[] } | null)?.fields ?? []);
const squash = (text: string) => text.replace(/\s+/g, "");
/** 견줄 때의 글 — 빈칸 · 쉼표 · 가운뎃점을 뺀다 */
export const flat = (text: string) => text.replace(/[\s,·]/g, "");

const SPLIT = new RegExp(PARSE.split, "g"), TAILS = new RegExp(PARSE.tails), HONOR = new RegExp(PARSE.honor), UNKNOWN = new RegExp(PARSE.unknown), MARKER = PARSE.marker;
const SHAPES = Object.fromEntries(Object.entries(PARSE.shapes).map(([key, source]) => [key, new RegExp(source)]));
const compiled = new Map<string, { cues: RegExp[]; finds: RegExp[] }>();
function patternsOf(field: DocField) {
  const found = compiled.get(field.id);
  if (found) return found;
  const made = { cues: field.cues.map((cue) => new RegExp(`(?:^|\\s)(?:${cue})${MARKER}(.+)$`)), finds: field.finds.map((find) => new RegExp(find)) };
  compiled.set(field.id, made);
  return made;
}
/** 값 다듬기 — 끝말(이에요 · 예요 …) · 이름 뒤 존칭을 떼고, 모양이 맞으면 그 값(아니면 빈 글) */
export function cleanValue(field: Pick<DocField, "shape">, value: string): string {
  let out = value.replace(/\s+/g, " ").trim();
  for (let k = 0; k < 2; k++) out = out.replace(TAILS, "").trim();
  if (field.shape === "name") out = out.replace(HONOR, "").trim();
  if ((field.shape === "name" && PARSE.notNames.includes(out)) || UNKNOWN.test(out)) return "";
  const shape = SHAPES[field.shape];
  return out && (!shape || shape.test(out)) ? out : "";
}
/** 손님 말 한 줄의 짧은 마디들 */
const clauses = (line: string) => line.split(SPLIT).filter((part): part is string => typeof part === "string").map((part) => part.trim()).filter(Boolean);

/**
 * 손님 말 → 칸 값(코드가 읽는 쪽 — AI 가 넘긴 값이 비었을 때의 바탕). 새 말이 먼저(같은 칸을 두 번 말하면 나중 말).
 * 값은 손님이 쓴 글 그대로(모양 검사 — 지어내지 않는다)
 */
export function givenFields(kind: DocumentAskKind | null | undefined, lines: readonly string[]): Record<string, string> {
  const fields = kindFields(kind), out: Record<string, string> = {};
  for (const line of [...lines].map((item) => String(item ?? "")).reverse()) {
    const parts = clauses(line);
    for (const field of fields) {
      if (out[field.id]) continue;
      const { cues, finds } = patternsOf(field);
      let value = "";
      for (const find of finds) { const match = line.match(find)?.[1]; if (match && (value = cleanValue(field, match))) break; }
      if (!value) outer: for (const part of parts) for (const cue of cues) { const match = part.match(cue)?.[1]; if (match && (value = cleanValue(field, match))) break outer; }
      if (value) out[field.id] = value;
    }
  }
  return out;
}

/** 값이 손님 말에 있나(빈칸 · 쉼표 · 가운뎃점은 견주지 않는다) — AI 가 넘긴 값을 믿기 전에 */
const saidIn = (value: string, lines: readonly string[]) => { const needle = flat(value); return needle.length > 0 && lines.some((line) => flat(String(line ?? "")).includes(needle)); };
/**
 * 문서에 넣을 칸 값 — AI 가 넘긴 값(make_document fields — 손님이 이 대화에서 말한 것만) 위에, 빈 칸은 손님 말에서 코드가 찾은 값(givenFields)
 */
export function documentFieldValues(kind: DocumentAskKind | null | undefined, lines: readonly string[], fromAi?: unknown): Record<string, string> {
  const out = givenFields(kind, lines);
  const ai = fromAi && typeof fromAi === "object" ? fromAi as Record<string, unknown> : {};
  for (const field of kindFields(kind).filter((item) => item.required)) {
    const value = typeof ai[field.id] === "string" ? cleanValue(field, ai[field.id] as string) : "";
    if (value && saidIn(value, lines)) out[field.id] = value;
  }
  return out;
}

/** 문서 표의 칸 이름 → 표의 칸(끝이 같은 이름 가운데 가장 긴 것 · 괄호 속은 빼고 본다) */
export function fieldForLabel(kind: DocumentAskKind | null | undefined, label: string): DocField | null {
  const name = squash(String(label ?? "").replace(/\([^)]*\)/g, ""));
  if (!name || name === BLANK.replace(/\s/g, "")) return null;
  let best: { field: DocField; length: number } | null = null;
  for (const field of kindFields(kind)) for (const term of field.labels) {
    const want = squash(term);
    if (want && name.endsWith(want) && (!best || want.length > best.length)) best = { field, length: want.length };
  }
  return best?.field ?? null;
}
const GENERIC_COLUMNS = new Set(["내용", "값", "입력", "기재", "비고", "항목", "구분", "내역"]);
const isBlank = (cell: unknown) => { const text = String(cell ?? "").trim(); return !text || text === BLANK; };
/** 표의 칸마다 그 칸이 무엇인지 — [그 칸 이름 후보] (열 이름 + 줄 이름 → 바로 앞 칸) */
function cellLabels(columns: readonly string[], row: readonly string[], index: number): string[] {
  const column = String(columns[index] ?? "").trim();
  if (index <= 0) return [];
  // 열 이름이 칸 주인('사업주' · '근로자')이면 열 이름 + 줄 이름('사업주 성명')이 먼저, 아니면 바로 앞 칸('항목 | 내용' 표)
  return [...(column && !GENERIC_COLUMNS.has(column) && !isBlank(row[0]) ? [`${column} ${row[0]}`] : []), String(row[index - 1] ?? "")];
}
const labelField = (kind: DocumentAskKind, columns: readonly string[], row: readonly string[], index: number) => {
  for (const label of cellLabels(columns, row, index)) { if (isBlank(label)) continue; const field = fieldForLabel(kind, label); if (field) return field; }
  return null;
};
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const inlineBlank = (field: DocField) => new RegExp(`(${field.labels.map(escape).sort((a, b) => b.length - a.length).join("|")})(\\s*[:：]\\s*)${escape(BLANK)}`, "g");
function documentText(spec: DocSpec): string {
  const parts: string[] = [spec.title ?? ""];
  const walk = (value: unknown) => { if (typeof value === "string") parts.push(value); else if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === "object") Object.values(value).forEach(walk); };
  walk(spec.sections);
  return parts.join(" ");
}
export const ADDED_SECTION = "계약 기본 정보";
/**
 * 칸 값을 문서에 넣는다 — '확인 필요'(또는 빈) 칸 가운데 표의 칸 이름인 곳에 값, 글 속 '상호: 확인 필요'도 같다.
 * 값이 문서 어디에도 없으면(그 칸 줄이 없으면) 맨 앞 '계약 기본 정보' 표에 줄을 더한다.
 * 손님이 이미 쓴 값(확인 필요가 아닌 칸)은 바꾸지 않는다. 같은 글을 다시 넣어도 같다
 */
export function applyFields(spec: DocSpec, kind: DocumentAskKind | null | undefined, values: Record<string, string>): DocSpec {
  const fields = kindFields(kind);
  if (!kind || !fields.length) return spec;
  const next: DocSpec = JSON.parse(JSON.stringify(spec));
  for (const section of next.sections ?? []) for (const block of section.blocks) {
    if (block.type === "table") {
      for (const row of block.rows) for (let index = 1; index < row.length; index++) {
        if (!isBlank(row[index])) continue;
        const field = labelField(kind, block.columns ?? [], row, index);
        if (field && values[field.id]) row[index] = values[field.id]!;
      }
    } else if (block.type === "paragraph") {
      for (const field of fields) if (values[field.id]) block.text = block.text.replace(inlineBlank(field), `$1$2${values[field.id]}`);
    } else if (block.type === "bullets") {
      block.items = block.items.map((item) => fields.reduce((text, field) => (values[field.id] ? text.replace(inlineBlank(field), `$1$2${values[field.id]}`) : text), item));
    }
  }
  const text = flat(documentText(next));
  const rows: string[][] = [];
  for (const field of fields) {
    const value = values[field.id];
    if (value && !text.includes(flat(value))) rows.push([field.label, value]);
  }
  if (rows.length) next.sections = [{ title: ADDED_SECTION, blocks: [{ type: "table", columns: ["항목", "내용"], rows }] }, ...(next.sections ?? [])];
  return next;
}

/**
 * 서명을 막는 빈 칸 — 표의 required 칸 가운데 문서에 '확인 필요'로 남은 것(표 순서 · 이름은 표의 label). 묻는 목록(asks)에 없는 칸(연락처 …)은 막지 않는다
 */
export function blankFields(spec: DocSpec | null | undefined, kind: DocumentAskKind | null | undefined): string[] {
  const fields = kindFields(kind).filter((field) => field.required);
  if (!spec || !kind || !fields.length) return [];
  const blank = new Set<string>();
  for (const section of spec.sections ?? []) for (const block of section.blocks) {
    if (block.type === "table") {
      for (const row of block.rows) for (let index = 1; index < row.length; index++) {
        if (String(row[index] ?? "").trim() !== BLANK) continue;
        const field = labelField(kind, block.columns ?? [], row, index);
        if (field?.required) blank.add(field.id);
      }
    } else {
      const lines = block.type === "paragraph" ? [block.text] : block.type === "bullets" ? block.items : [];
      for (const field of fields) if (lines.some((line) => inlineBlank(field).test(line))) blank.add(field.id);
    }
  }
  return fields.filter((field) => blank.has(field.id)).map((field) => field.label);
}

/** AI 도구 입력 모양 — make_document 의 fields(표의 칸마다 한 글). 표에 칸이 있는 문서 종류의 이름 */
export function fieldsSchema(kinds: readonly DocumentAskKind[]): { type: "object"; description: string; properties: Record<string, { type: "string"; description: string }> } {
  const properties: Record<string, { type: "string"; description: string }> = {};
  // AI 가 넘기는 자리는 서명에 꼭 필요한 칸만 — 연락처 · 생년월일 같은 개인 정보 칸은 도구 입력에 두지 않는다(agent-identity 시험: 도구 입력에 본인 정보 자리 없음). 그런 칸은 손님 말에서 코드가 찾는다
  for (const kind of kinds) for (const field of kindFields(kind)) if (field.required) properties[field.id] ??= { type: "string", description: `${field.label} (needed to sign)` };
  const names = kinds.filter((kind) => kindFields(kind).length).map((kind) => kind.title).join(", ");
  return { type: "object", description: `Only for these documents: ${names}. Every value the founder gave in this chat for each field, copied exactly as they wrote it (for example worker_name 김민지, wage 11,000원, shop_name, owner_name, shop_address). Leave out a field they did not give - never guess.`, properties };
}
