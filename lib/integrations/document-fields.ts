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
export type DocField = {
  id: string; ask: number | null; label: string; labels: string[]; required: boolean; shape: string; cues: string[]; finds: string[];
  /** 빈 칸을 다시 물을 때 그 칸 한 줄 */ need?: string;
  /** 끝말을 뗀 값이 이 꼴이면 이 값(모른다는 말 검사보다 먼저) */ maps?: Array<{ when: string; value: string }>;
  /** 문서에 쓸 때 앞말(이미 '매'로 시작하면 그대로) */ prefix?: string;
  /** 문서에 쓸 때 바꾸는 값 */ show?: Record<string, string>;
  /** 날짜에 해가 없으면 다가오는 날의 해 */ year?: "upcoming";
  /** 손님이 말하지 않으면 코드가 정하는 값 */ derive?: "today";
  /** 꼭 필요하지 않지만 AI 가 넘길 수 있는 칸(4대 보험 · 그 밖의 약속 — 개인 정보가 아닌 것만) */ ask_ai?: true;
  /** 정해진 말뿐인 약속 칸(4대 보험)을 읽는 표 — 문장 전체가 yes · no 꼴일 때만 정해진 말, own 은 문장 그대로, slot 은 칸 이야기, 그 밖은 비운다 */ read?: { parts: Record<string, string>; yes: string[]; no: string[]; own: string; open: string; slot: string; again: string; undo: string };
};
type PromiseWord = "request" | "bare" | "keepOut" | "none" | "lead" | "against" | "plain" | "term" | "field" | "limit" | "undo" | "depends";
type FieldParse = { split: string; marker: string; tails: string; honor: string; unknown: string; question: string; promise: Record<PromiseWord, string>; instead: string; otherTopic: string; notNames: string[]; shapes: Record<string, string>; signCells: string[] };
const PARSE = (raw as unknown as { fieldParse: FieldParse }).fieldParse;
type SignNeedsText = { blanks: string; blanksAny: string };
const NEEDS = (raw as unknown as { signNeeds: SignNeedsText }).signNeeds;
export const BLANK = "확인 필요";

/** 문서 종류의 칸 표(없으면 빈 목록) */
export const kindFields = (kind: DocumentAskKind | null | undefined): DocField[] => ((kind as unknown as { fields?: DocField[] } | null)?.fields ?? []);
const squash = (text: string) => text.replace(/\s+/g, "");
/** 견줄 때의 글 — 빈칸 · 쉼표 · 가운뎃점을 뺀다 */
export const flat = (text: string) => text.replace(/[\s,·]/g, "");

const SPLIT = new RegExp(PARSE.split, "g"), TAILS = new RegExp(PARSE.tails), HONOR = new RegExp(PARSE.honor), UNKNOWN = new RegExp(PARSE.unknown), QUESTION = new RegExp(PARSE.question), INSTEAD = new RegExp(PARSE.instead, "g"), OTHER_TOPIC = new RegExp(PARSE.otherTopic), MARKER = PARSE.marker;
const PROMISE = Object.fromEntries(Object.entries(PARSE.promise).map(([key, source]) => [key, new RegExp(source)])) as Record<PromiseWord, RegExp>;
const SHAPES = Object.fromEntries(Object.entries(PARSE.shapes).map(([key, source]) => [key, new RegExp(source)]));
const compiled = new Map<string, { cues: RegExp[]; finds: RegExp[] }>();
function patternsOf(field: DocField) {
  const found = compiled.get(field.id);
  if (found) return found;
  const made = { cues: field.cues.map((cue) => new RegExp(`(?:^|\\s)(?:${cue})${MARKER}(.+)$`)), finds: field.finds.map((find) => new RegExp(find)) };
  compiled.set(field.id, made);
  return made;
}
const mapCache = new Map<string, RegExp>();
const mapsOf = (source: string) => { let found = mapCache.get(source); if (!found) mapCache.set(source, (found = new RegExp(source))); return found; };
/** 값 다듬기 — 끝말(이에요 · 예요 …) · 이름 뒤 존칭을 떼고, 정해진 말(maps)이면 그 말, 모양이 맞으면 그 값(아니면 빈 글) */
export function cleanValue(field: Pick<DocField, "shape"> & Partial<Pick<DocField, "maps">>, value: string): string {
  let out = value.replace(/\s+/g, " ").trim();
  for (let k = 0; k < 2; k++) out = out.replace(TAILS, "").trim();
  if (field.shape === "name") out = out.replace(HONOR, "").trim();
  // 정해진 말로 바꾸는 값('없어요' → '없음' · '계좌이체' → '근로자 명의 계좌로 입금') — '없어 · 정하지'도 여기서는 값이다(16차 23)
  const mapped = out ? field.maps?.find((item) => mapsOf(item.when).test(out)) : undefined;
  if (mapped) return mapped.value;
  if ((field.shape === "name" && PARSE.notNames.includes(out)) || UNKNOWN.test(out)) return "";
  // 날짜는 날짜만 — '1월 4일로 해 줘'의 부탁하는 말은 값이 아니다
  if (field.shape === "date") out = out.match(DATE_PARTS)?.[0].trim() ?? out;
  const shape = SHAPES[field.shape];
  return out && (!shape || shape.test(out)) ? out : "";
}
/** 묻는 문장을 뺀 글 — 마디로 자르면 물음표가 사라지므로 문장에서 먼저 본다('4대보험 꼭 들어야 해?') */
const toldPart = (line: string) => (line.match(/[^.!?\n]*[.!?\n]?/g) ?? []).filter((sentence) => !QUESTION.test(sentence.trim())).join("");
/** 약속 칸을 아직 정하지 못했다는 말 — 앞에 한 말도, 앞 판의 값도 쓰지 않는다 */
const UNDECIDED = "미정";
/** 이어진 빈칸은 하나로(줄바꿈은 그대로) — 빈칸만 수천 개 붙여 넣은 글에서 표의 꼴 검사가 몇십 초 걸리지 않게 */
const oneSpace = (line: unknown) => String(line ?? "").replace(/[^\S\n]+/g, " ");
/** 손님 말 한 줄의 짧은 마디들 */
const clauses = (line: string) => line.split(SPLIT).filter((part): part is string => typeof part === "string").map((part) => part.trim()).filter(Boolean);

/** 끝의 부탁하는 말 · 앞의 군말을 뗀 글 */
const bareWords = (text: string) => { let out = text.replace(/\s+/g, " ").trim().replace(PROMISE.lead, "").replace(PROMISE.request, "").trim(); for (let k = 0; k < 2; k++) out = out.replace(TAILS, "").trim(); return out; };
/** 한 문장씩 — 쉼표로 이어진 조각은 joined('3.3%'의 점은 문장 끝이 아니다). 마디('하고 · 이고')로는 자르지 않는다: 자르면 뜻이 뒤집힌다 */
type Part = { text: string; joined: boolean };
const partsOf = (line: string): Part[] => toldPart(line).split(/[!?\n]|\.(?!\d)/).filter((item) => item.trim() && !QUESTION.test(item.trim())).flatMap((item) => item.split(/,(?!\d{3})/).map((part) => part.trim()).filter(Boolean).map((text, at) => ({ text, joined: at > 0 })));

type ReadTable = { yes: RegExp[]; no: RegExp[]; own: RegExp; open: RegExp; slot: RegExp; again: RegExp; undo: RegExp; other: RegExp };
const readCache = new Map<string, ReadTable>();
function readTable(field: DocField): ReadTable {
  const found = readCache.get(field.id);
  if (found) return found;
  const { parts, yes, no, own, open, slot, again, undo } = field.read!;
  const full = (source: string): string => { const next = source.replace(/\{([a-z_]+)\}/g, (all, name: string) => parts[name] ?? all); return next === source ? next : full(next); };
  const made = { yes: yes.map((item) => new RegExp(full(item))), no: no.map((item) => new RegExp(full(item))), own: new RegExp(full(own)), open: new RegExp(open), slot: new RegExp(slot), again: new RegExp(again), undo: new RegExp(undo), other: new RegExp(`^${full("{other}")}`) };
  readCache.set(field.id, made);
  return made;
}
/** 정해진 말뿐인 칸 — 문장 전체가 아는 꼴인가. 빈 글: 칸 이야기(앞에 한 말을 그대로) · UNDECIDED: 알아듣지 못했다(비운다) */
function fixedWord(field: DocField, text: string): string {
  const table = readTable(field), said = text.replace(/[~^ㅎㅋㅠㅜ;]+/g, "").replace(/\s+/g, " ").trim();
  if (table.yes.some((item) => item.test(said))) return "가입";
  if (table.no.some((item) => item.test(said))) return "가입하지 않음";
  if (table.own.test(said)) { const own = bareWords(said); if (SHAPES[field.shape]!.test(own)) return own; }
  return table.slot.test(said) && !table.open.test(said) ? "" : UNDECIDED;
}
/** 약속 뒤에 이어진 조건 · 약속을 떼지 않고 붙인다('식대 지급' + '단 주말만'). 뒤집는 말이면 UNDECIDED */
function withLimits(value: string, parts: readonly Part[], at: number, listed = false): string {
  let out = value;
  for (const next of parts.slice(at + 1)) {
    if (PROMISE.undo.test(next.text)) return UNDECIDED;
    const more = bareWords(next.text);
    if (PROMISE.field.test(next.text) || PROMISE.keepOut.test(next.text) || !(PROMISE.limit.test(next.text) || (listed && next.joined && PROMISE.term.test(more)))) break;
    out += `, ${more}`;
  }
  return out;
}
/** 칸 이름 앞에 건 조건('직원이 원하면 4대보험 가입') — 떼면 약속이 넓어진다 */
const dependsBefore = (parts: readonly Part[], at: number, before: string) => PROMISE.depends.test((before.split(/(?:고|며)\s/).at(-1) ?? "").trim() || (parts[at]!.joined ? parts[at - 1]!.text : ""));
/**
 * 약속 칸을 손님 말 한 번(line)에서 읽는다 — 계약서에는 손님 말의 뜻만 들어간다: 문장 전체가 아는 꼴이면 정해진 말, 아니면 손님이 쓴 문장 그대로, 그도 아니면 비운다.
 * 답: 값 · UNDECIDED(약속이 없거나 알아듣지 못했다 — 앞에 한 말도 쓰지 않는다) · 빈 글(이 말에는 이 칸 이야기가 없다)
 */
function promiseIn(field: DocField, line: string, cues: readonly RegExp[]): string {
  const parts = partsOf(line);
  for (let at = parts.length - 1; at >= 0; at--) {
    const text = parts[at]!.text, found = cues.map((cue) => cue.exec(text)).find((item) => item?.[1]);
    if (!found) continue;
    const said = found[1]!.trim(), before = text.slice(0, found.index);
    if (field.read) {
      const word = fixedWord(field, said.replace(/^(?:중에?서?|아니고)\s+/, ""));
      if (!word) continue;
      const table = readTable(field), after = parts.slice(at + 1);
      const next = after.findIndex((item) => table.other.test(item.text)), near = next < 0 ? after : after.slice(0, next);
      return dependsBefore(parts, at, before) || near.some((item) => table.undo.test(item.text)) ? UNDECIDED : word;
    }
    const value = bareWords(said);
    if (PROMISE.none.test(value) || PROMISE.none.test(said.replace(PROMISE.lead, ""))) return UNDECIDED;
    if (PROMISE.keepOut.test(said) || PROMISE.bare.test(value) || !PROMISE.term.test(value)) continue;
    const whole = dependsBefore(parts, at, before) ? UNDECIDED : withLimits(value, parts, at, true);
    return whole === UNDECIDED || SHAPES[field.shape]!.test(whole) ? whole : UNDECIDED;
  }
  return "";
}
/** 앞에 정한 약속을 칸 이름 없이 뒤집은 나중 말 — '식대 지급은 취소해 주세요 · 식대는 빼 줘' */
function takenBack(value: string, later: readonly string[]): boolean {
  const head = value.split(/\s/)[0]!.replace(/(?:은|는|을|를|이|가|도)$/, "");
  return head.length > 1 && later.some((line) => partsOf(line).some((part) => part.text.includes(head) && (PROMISE.against.test(part.text) || PROMISE.keepOut.test(part.text))));
}

/**
 * 손님 말 → 칸 값(코드가 읽는 쪽 — AI 가 넘긴 값이 비었을 때의 바탕). 새 말이 먼저(같은 칸을 두 번 말하면 나중 말).
 * 값은 손님이 쓴 글 그대로(모양 검사 — 지어내지 않는다). 빈 글: 약속 칸을 아직 정하지 못했다고 한 것(앞 판의 값도 덮는다)
 */
export function givenFields(kind: DocumentAskKind | null | undefined, lines: readonly string[]): Record<string, string> {
  const fields = kindFields(kind), out: Record<string, string> = {};
  const later: string[] = [];
  for (const line of [...lines].map((item) => oneSpace(item).replace(INSTEAD, "")).reverse()) {
    const every = clauses(line);
    for (const field of fields) {
      if (out[field.id] !== undefined) continue;
      const { cues, finds } = patternsOf(field);
      // 약속 칸(4대 보험 …)은 묻는 말('가입해야 하나요?')에서 읽지 않는다
      if (field.ask_ai) {
        let value = promiseIn(field, line, cues);
        if (!value) continue;
        // 칸 이름 없이 바꾼 나중 말('아니 가입 안 할래요 · 식대는 빼 줘')이 앞말을 이긴다
        if (field.read) for (const part of later.flatMap(partsOf)) { if (!readTable(field).again.test(part.text)) continue; const word = fixedWord(field, part.text.replace(/^(?:아니다?|근데)\s+/, "")); if (word) { value = word; break; } }
        else if (value !== UNDECIDED && takenBack(value, later)) value = UNDECIDED;
        out[field.id] = value === UNDECIDED ? "" : value;
        continue;
      }
      let value = "";
      for (const find of finds) { const match = line.match(find)?.[1]; if (match && (value = cleanValue(field, match))) break; }
      if (!value) outer: for (const part of every) for (const cue of cues) { const match = part.match(cue)?.[1]; if (match && (value = cleanValue(field, match))) break outer; }
      if (value) out[field.id] = value;
    }
    later.push(line);
  }
  return out;
}

/** AI 가 make_document fields 로 넘기는 칸 — 꼭 필요한 칸 + 표가 허락한 칸(ask_ai) */
const fromTool = (field: DocField) => field.required || field.ask_ai === true;
/** 값이 손님 말에 있나(빈칸 · 쉼표 · 가운뎃점은 견주지 않는다) — AI 가 넘긴 값을 믿기 전에 */
const saidIn = (value: string, lines: readonly string[]) => { const needle = flat(value); return needle.length > 0 && lines.some((line) => flat(String(line ?? "")).includes(needle)); };
/**
 * 약속 칸(ask_ai — 4대 보험 · 그 밖의 약속)에 AI 가 넘긴 글 — 계약서에 손님 말과 반대인 약속이 들어가지 않게 필수 칸보다 좁게 믿는다.
 *   정해진 말뿐인 칸: 손님이 칸 이름과 함께 말했으면 코드가 읽은 값 그대로(AI 값은 보지 않는다), 아니면 답만 한 줄('네 가입이요')에서 코드가 다시 읽는다
 *   글 칸: 손님이 칸 이름('특약은 …')으로 말했으면 코드가 읽은 문장 그대로. 아니면 AI 가 넘긴 글이 든 문장을 찾아
 *     앞에 건 조건이 없고 뒤가 뜻을 바꾸지 않는 말뿐이면(plain) 그 글, 약속으로 끝나는 문장이면 손님이 쓴 문장 그대로, 그 밖에는 비운다
 * 2026-12-27 독립 대조: '4대보험은 가입 안 해요'에 AI 가 '가입'을 넘기면 '4대 보험: 가입'이, '주말에만 식대 지급해요'에 '식대 지급'을 넘기면 그대로 들어갔다. 규칙 시험: scripts/rule-doc-edit-changes.test
 */
function promised(field: DocField, given: string, lines: readonly string[], read: string | undefined): string {
  if (read !== undefined) return read;
  const all = lines.map(oneSpace).reverse();
  if (field.read) {
    for (const part of all.flatMap((line) => partsOf(line).reverse())) {
      if (!/가입|들/.test(part.text)) continue;
      const word = fixedWord(field, part.text);
      if (word === "가입" || word === "가입하지 않음") return word;
    }
    return "";
  }
  const value = bareWords(given), needle = flat(value);
  if (!needle || PROMISE.none.test(value) || !SHAPES[field.shape]!.test(value)) return "";
  const wanted = new RegExp([...needle].map(escape).join("[\\s,·]*"));
  for (const [back, line] of all.entries()) {
    const parts = partsOf(line);
    for (let at = parts.length - 1; at >= 0; at--) {
      const text = parts[at]!.text, found = wanted.exec(text);
      if (!found) continue;
      const before = text.slice(0, found.index), after = text.slice(found.index + found[0].length);
      if (PROMISE.keepOut.test(text) || takenBack(value, all.slice(0, back))) return "";
      const own = !before.trim() || /(?:고|며)\s*$/.test(before) || PROMISE.lead.test(before);
      const whole = own && PROMISE.plain.test(flat(after.split(OTHER_TOPIC)[0]!)) ? value : !PROMISE.against.test(text) && PROMISE.term.test(bareWords(text)) ? bareWords(text) : "";
      const full = whole ? withLimits(whole, parts, at) : "";
      return full !== UNDECIDED && SHAPES[field.shape]!.test(full) ? full : "";
    }
  }
  return "";
}
/**
 * 문서에 넣을 칸 값 — AI 가 넘긴 값(make_document fields — 손님이 이 대화에서 말한 것만) 위에, 빈 칸은 손님 말에서 코드가 찾은 값(givenFields)
 */
export function documentFieldValues(kind: DocumentAskKind | null | undefined, lines: readonly string[], fromAi?: unknown): Record<string, string> {
  const out = givenFields(kind, lines);
  const ai = fromAi && typeof fromAi === "object" ? fromAi as Record<string, unknown> : {};
  for (const field of kindFields(kind).filter(fromTool)) {
    const given = typeof ai[field.id] === "string" ? (ai[field.id] as string).trim() : "";
    if (field.ask_ai) { const value = given ? promised(field, given, lines, out[field.id]) : ""; if (value) out[field.id] = value; continue; }
    const value = given ? cleanValue(field, given) : "";
    // 정해진 말로 바꾼 값('계좌이체' → '근로자 명의 계좌로 입금')은 AI 가 넘긴 글이 손님 말에 있는지로 본다
    if (value && (saidIn(value, lines) || saidIn(given, lines))) out[field.id] = value;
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
        // 서명 칸('서명 또는 인')은 서명하는 자리 — 이름 · 값을 넣지 않는다(16차 23: 근로자 서명 칸에 서명 전부터 '김민지')
        if (!isBlank(row[index]) || isSignCell(block.columns?.[index])) continue;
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
  return blankFieldList(spec, kind).map((field) => field.label);
}
/** 서명을 막는 빈 칸(표의 칸 그대로 — 표 순서) */
export function blankFieldList(spec: DocSpec | null | undefined, kind: DocumentAskKind | null | undefined): DocField[] {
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
  return fields.filter((field) => blank.has(field.id));
}

/** 서명 칸인가 — 열 이름에 표의 서명 낱말(fieldParse.signCells)이 있다 */
export const isSignCell = (column: unknown): boolean => { const name = String(column ?? ""); return Boolean(name) && PARSE.signCells.some((word) => name.includes(word)); };
/** 문서 어디든 '확인 필요'가 남았나(제목 · 절 이름 · 글 · 목록 · 표 칸) — 남았으면 서명 카드를 내지 않는다(16차 23 규칙 a) */
export function hasBlank(spec: DocSpec | null | undefined): boolean {
  return Boolean(spec) && documentText(spec!).includes(BLANK);
}
/**
 * 서명할 문서에 '확인 필요'가 남았을 때 손님에게 다시 묻는 글 — 남지 않았으면 null.
 *   표의 칸으로 무엇인지 아는 빈 칸: 번호 목록(칸의 need — 묻는 목록 한 줄의 칸이 모두 비면 그 줄 그대로) · 모르는 빈 칸만: blanksAny 한 문장
 * 2026-12-10 점검 16차 23 — 규칙 시험: scripts/rule-sign-doc-ready.test.ts
 */
export function needsLine(kind: DocumentAskKind | null | undefined, spec: DocSpec | null | undefined, title?: string): string | null {
  if (!spec) return null;
  // 문서 틀이 있는 종류(근로계약서)는 꼭 필요한 칸이 문서에서 읽혀야 한다 — 예전(작성자가 쓴) 문서에 그 칸 줄이 아예 없어도 빈 칸이다
  const known = kindTemplate(kind) ? readFields(kind, spec) : null;
  const marked = blankFieldList(spec, kind);
  const blanks = kindFields(kind).filter((field) => marked.includes(field) || (known && field.required && !known[field.id]));
  if (!hasBlank(spec) && !blanks.length) return null;
  if (!blanks.length) return NEEDS.blanksAny.replaceAll("{title}", kind?.title ?? title ?? spec?.title ?? "문서");
  const lines: string[] = [], done = new Set<string>();
  for (const field of blanks) {
    if (done.has(field.id)) continue;
    const group = field.ask ? kindFields(kind).filter((item) => item.required && item.ask === field.ask) : [];
    const whole = group.length > 1 && group.every((item) => blanks.some((blank) => blank.id === item.id));
    if (whole && kind?.asks[field.ask! - 1]) { lines.push(kind.asks[field.ask! - 1]!); group.forEach((item) => done.add(item.id)); continue; }
    lines.push(field.need ?? field.label);
    done.add(field.id);
  }
  return NEEDS.blanks.replaceAll("{n}", String(lines.length)).replaceAll("{list}", lines.map((line, index) => `${index + 1}. ${line}`).join("\n"));
}

/*
 * 문서 틀(data/talk/document-asks.json kinds[].doc) — 칸 표가 있는 문서 종류(근로계약서)는 코드가 칸 값으로 문서를 쓴다(AI 작성자를 부르지 않는다).
 * 2026-12-10 점검 16차 23(운영 rev 8e597963): 작성자(AI)가 쓴 계약서에 '확인 필요'가 여덟 군데(종료일 · 업무 · 휴게 · 주휴일 · 지급일 · 지급 방법 · 4대 보험 · 체결일) 남았는데
 *   빈 칸 검사는 칸 표의 칸만 보아서 서명 카드가 나갔다. 작성자가 쓴 글의 '확인 필요'는 칸 표로 다 알아볼 수 없다(무엇을 물을지 모른다) — 그래서 문서를 표에서 쓴다.
 *   꼭 필요한 칸이 비면 그 자리만 '확인 필요'(서명 카드 없음 · 빈 칸만 다시 묻는다), 꼭 필요하지 않은 칸이 비면 그 줄을 뺀다. 계약 체결일은 오늘(한국 시각). 서명 칸은 늘 빈칸.
 */
type TemplateBlock = { type: "paragraph"; text: string } | { type: "bullets"; items: string[] } | { type: "table"; columns: string[]; rows: string[][] };
type TemplateSection = { title: string; blocks: TemplateBlock[] };
/** 문서 종류의 문서 틀(없으면 null) */
export const kindTemplate = (kind: DocumentAskKind | null | undefined): TemplateSection[] | null => ((kind as unknown as { doc?: TemplateSection[] } | null)?.doc ?? null);
const PLACE = /\{(\w+)\}/g;
/** 한국 시각의 오늘 — [해, 달, 날] */
export function koreaDay(now: Date): [number, number, number] {
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  return [kst.getUTCFullYear(), kst.getUTCMonth() + 1, kst.getUTCDate()];
}
const DATE_PARTS = /(?:(\d{4})\s*년|(내년)|(올해))?\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/;
/** 날짜에 해를 붙인다 — 해가 없으면 오늘 기준 다가오는 날(두 달 넘게 지난 달 · 날이면 내년) */
export function withYear(value: string, now: Date): string {
  const match = value.match(DATE_PARTS);
  if (!match) return value;
  const [y, m, d] = koreaDay(now);
  const month = Number(match[4]), day = Number(match[5]);
  let year = match[1] ? Number(match[1]) : match[2] ? y + 1 : y;
  if (!match[1] && !match[2] && !match[3] && Date.UTC(year, month - 1, day) < Date.UTC(y, m - 1, d) - 60 * 86400000) year += 1;
  return value.replace(match[0], `${year}년 ${month}월 ${day}일`);
}
/** 문서에 쓰는 값 — show · year · prefix 를 거쳐 */
function showValue(field: DocField, value: string, now: Date): string {
  let out = field.show?.[value] ?? value;
  if (field.year === "upcoming") out = withYear(out, now);
  if (field.prefix && !/^매/.test(out) && !field.show?.[value]) out = `${field.prefix}${out}`;
  return out;
}
/** 손님이 코드가 정하는 칸에 '오늘'이라고 말한 값(표의 maps) */
const TODAY = "오늘";
/** 코드가 정하는 값(derive) — 손님이 말하지 않았을 때 */
function derived(field: DocField, now: Date): string {
  if (field.derive !== "today") return "";
  const [y, m, d] = koreaDay(now);
  return `${y}년 ${m}월 ${d}일`;
}
/**
 * 칸 값 → 문서(틀 그대로). 꼭 필요한 칸이 빈 글 조각은 그 칸(표 칸 · 글 줄)을 '확인 필요'로, 꼭 필요하지 않은 칸이 빈 줄 · 글은 뺀다. 틀이 없는 종류면 null
 */
export function templateDoc(kind: DocumentAskKind | null | undefined, values: Record<string, string>, title: string, now: Date): DocSpec | null {
  const template = kindTemplate(kind);
  if (!kind || !template) return null;
  const byId = new Map(kindFields(kind).map((field) => [field.id, field]));
  /** 틀 글 하나 — 값을 채운 글, 꼭 필요한 칸이 비면 BLANK, 꼭 필요하지 않은 칸이 비면 null(뺀다) */
  const fill = (text: string): string | null => {
    let missingRequired = false, missingOptional = false;
    const out = text.replace(PLACE, (_, id: string) => {
      const field = byId.get(id);
      if (!field) return "";
      const value = (field.derive && values[id] === TODAY ? "" : values[id]) || derived(field, now);
      if (!value) { if (field.required) missingRequired = true; else missingOptional = true; return ""; }
      return showValue(field, value, now);
    });
    if (missingOptional) return null;
    if (missingRequired) return text.includes(":") ? `${text.slice(0, text.indexOf(":") + 1)} ${BLANK}` : BLANK;
    return out;
  };
  const sections = template.map((section) => ({
    title: section.title,
    blocks: section.blocks.flatMap((block): DocSpec["sections"][number]["blocks"] => {
      if (block.type === "paragraph") { const text = fill(block.text); return text === null ? [] : [{ type: "paragraph", text }]; }
      if (block.type === "bullets") { const items = block.items.map(fill).filter((item): item is string => item !== null); return items.length ? [{ type: "bullets", items }] : []; }
      const rows = block.rows.flatMap((row) => { const cells = row.map((cell) => fill(cell)); return cells.some((cell) => cell === null) ? [] : [cells as string[]]; });
      return rows.length ? [{ type: "table", columns: [...block.columns], rows }] : [];
    }),
  })).filter((section) => section.blocks.length);
  return { title, sections };
}
/** 예전 판 문서에서 칸 값을 읽는다(고칠 때 — 이번 대화에 없는 값을 잃지 않게). '확인 필요' · 빈 칸 · 서명 칸은 읽지 않는다. 코드가 정하는 칸(체결일)은 withDerived 에 든 것만 */
export function readFields(kind: DocumentAskKind | null | undefined, spec: DocSpec | null | undefined, withDerived: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  if (!kind || !spec) return out;
  const skip = (field: DocField) => Boolean(field.derive) && !withDerived.includes(field.id);
  for (const section of spec.sections ?? []) for (const block of section.blocks) {
    if (block.type !== "table") {
      // 글 · 목록의 '칸 이름: 값' 줄(4대 보험: 가입 · 계약 체결일: …)
      for (const line of block.type === "paragraph" ? [block.text] : block.items) {
        const match = line.match(/^\s*([^:：]{1,20})[:：]\s*(.+)$/);
        const field = match ? fieldForLabel(kind, match[1]!) : null;
        if (!field || out[field.id] || skip(field) || isBlank(match![2])) continue;
        const value = cleanValue(field, match![2]!);
        if (value) out[field.id] = value;
      }
      continue;
    }
    for (const row of block.rows) for (let index = 1; index < row.length; index++) {
      if (isBlank(row[index]) || isSignCell(block.columns?.[index])) continue;
      const field = labelField(kind, block.columns ?? [], row, index);
      if (!field || out[field.id] || skip(field)) continue;
      const value = cleanValue(field, String(row[index]));
      if (value) out[field.id] = value;
    }
  }
  return out;
}

/*
 * 서명할 사람 · 제목은 칸 표에서(data/talk/document-asks.json kinds[].signer). 2026-12-10 손님 대화 점검 17차 23: AI 가 지은 제목 '민지네커피 근로계약서'에서
 *   한글 네 자('민지네커')를 서명할 사람으로 골랐다(lib/integrations/sign-follow.ts signerName) — 서명할 사람은 문서의 칸 값, 제목도 코드가 그 값으로 쓴다.
 * 규칙 시험: scripts/rule-sign-signer-from-fields.test.ts
 */
/** 문서 종류의 서명할 사람 칸 id(없으면 null) */
export const signerField = (kind: DocumentAskKind | null | undefined): string | null => ((kind as unknown as { signer?: string } | null)?.signer ?? null);
/** 칸 표가 있는 문서 종류의 제목 — '근로계약서 (김민지)'(서명할 사람 칸 값이 없으면 종류 이름만) */
export function kindTitle(kind: DocumentAskKind, values: Record<string, string>): string {
  const id = signerField(kind);
  const name = id ? String(values[id] ?? "").trim() : "";
  return name ? `${kind.title} (${name})` : kind.title;
}
/** 서명할 문서의 서명할 사람 — 칸 표의 signer 칸 값(문서에서 읽는다). 표에 그 칸이 없는 종류면 null, 칸 값이 비면 "" */
export function kindSigner(kind: DocumentAskKind | null | undefined, spec: DocSpec | null | undefined): string | null {
  const id = signerField(kind);
  if (!kind || !id) return null;
  return readFields(kind, spec)[id] ?? "";
}

/** AI 도구 입력 모양 — make_document 의 fields(표의 칸마다 한 글). 표에 칸이 있는 문서 종류의 이름 */
export function fieldsSchema(kinds: readonly DocumentAskKind[]): { type: "object"; description: string; properties: Record<string, { type: "string"; description: string }> } {
  const properties: Record<string, { type: "string"; description: string }> = {};
  // AI 가 넘기는 자리는 서명에 꼭 필요한 칸과 표가 허락한 칸(ask_ai)만 — 연락처 · 생년월일 같은 개인 정보 칸은 도구 입력에 두지 않는다(agent-identity 시험: 도구 입력에 본인 정보 자리 없음). 그런 칸은 손님 말에서 코드가 찾는다
  for (const kind of kinds) for (const field of kindFields(kind)) if (fromTool(field)) properties[field.id] ??= { type: "string", description: `${field.label} (${field.required ? "needed to sign" : "only if the founder said it"})` };
  const names = kinds.filter((kind) => kindFields(kind).length).map((kind) => kind.title).join(", ");
  return { type: "object", description: `Only for these documents: ${names}. Every value the founder gave in this chat for each field, copied exactly as they wrote it (for example worker_name 김민지, wage 11,000원, shop_name, owner_name, shop_address). Leave out a field they did not give - never guess.`, properties };
}
