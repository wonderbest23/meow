import raw from "../../data/talk/document-asks.json";
import type { DocSpec } from "../artifacts/types";
import type { DocumentAskKind } from "./document-asks";
import { amountsIn, amountsOver, changedFrom, numbersIn, withoutChange } from "./numbers-said";
import { changeSaid, dayWords, groundedYear, movedValue, onlyPiece, reckonedDates, samePieces, wholeDays, withoutMoves } from "./value-match";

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
  /** 누구의 계약서든 같은 칸(가게 이름 · 대표자 · 주소) */ shared?: true; /** 약속 칸 — 값의 낱말이 근거로 댄 문장에 있어야 한다 */ own_words?: true;
  /** 문서에 쓸 때 앞말(이미 '매'로 시작하면 그대로) */ prefix?: string;
  /** 문서에 쓸 때 바꾸는 값 */ show?: Record<string, string>;
  /** 날짜에 해가 없으면 다가오는 날의 해 */ year?: "upcoming";
  /** 손님이 말하지 않으면 코드가 정하는 값 */ derive?: "today";
  /** 꼭 필요하지 않지만 AI 가 넘길 수 있는 칸(4대 보험 · 그 밖의 약속 — 개인 정보가 아닌 것만) */ ask_ai?: true; /** 약속 칸 — AI 에게 주는 설명 */ tell?: string; /** 손님이 그 이야기를 꺼냈는지(값을 읽지 않는다) — mention: 그대로 · loose: 다른 칸의 값(가게 이름 · 하는 일)을 덜어 낸 글에서 · touch: 이미 적힌 약속이 있을 때만 · others: 이름이 비슷한 다른 이야기(화재보험) */ mention?: string; loose?: string; touch?: string; others?: string; /** 다시 써 달라고 할 때의 보기 */ example?: string;
};
type FieldParse = { split: string; marker: string; also: string; alsoShapes: string[]; tails: string; change: string; request: string; story: Record<"same" | "nameWord" | "verb" | "plain" | "copula" | "joined" | "other" | "loose", string>; honor: string; unknown: string; instead: string; notNames: string[]; notNameLetters: string; shapes: Record<string, string>; signCells: string[] };
const PARSE = (raw as unknown as { fieldParse: FieldParse }).fieldParse;
const NOT_NAME = new RegExp(PARSE.notNameLetters);
/** 손님이 쓴 글 그대로인 칸 — 가게 이름 · 주소 · 하는 일 */
export const WORDY = new Set(["text", "address", "job"]);
type SignNeedsText = { blanks: string; blanksAny: string };
const NEEDS = (raw as unknown as { signNeeds: SignNeedsText }).signNeeds;
export const BLANK = "확인 필요";

/** 문서 종류의 칸 표(없으면 빈 목록) */
export const kindFields = (kind: DocumentAskKind | null | undefined): DocField[] => ((kind as unknown as { fields?: DocField[] } | null)?.fields ?? []);
const squash = (text: string) => text.replace(/\s+/g, "");
/** 견줄 때의 글 — 빈칸 · 쉼표 · 가운뎃점을 뺀다 */
export const flat = (text: string) => text.replace(/[\s,·]/g, "");

const SPLIT = new RegExp(PARSE.split, "g"), TAILS = new RegExp(PARSE.tails), CHANGE = new RegExp(PARSE.change), REQUEST = new RegExp(PARSE.request), STORY = Object.fromEntries(Object.entries(PARSE.story).map(([key, word]) => [key, new RegExp(word)])) as Record<keyof typeof PARSE.story, RegExp>, HONOR = new RegExp(PARSE.honor), UNKNOWN = new RegExp(PARSE.unknown), INSTEAD = new RegExp(PARSE.instead, "g");
/** 칸 이름과 값 사이 — '을 · 를'은 바꿔 달라는 말('주휴일을 월요일로 바꿔 주세요')에서만. '주소를 알려 드릴게요'의 뒷말은 값이 아니다 */
const MARKER = `(?:${PARSE.marker}|\\s*(?:을|를)\\s+(?=[^\\n]{1,60}?${PARSE.change}))`;
const SHAPES = Object.fromEntries(Object.entries(PARSE.shapes).map(([key, source]) => [key, new RegExp(source)]));
const compiled = new Map<string, { cues: RegExp[]; finds: RegExp[] }>();
function patternsOf(field: DocField) {
  const found = compiled.get(field.id);
  if (found) return found;
  const marker = PARSE.alsoShapes.includes(field.shape) ? `(?:${MARKER}|${PARSE.also})` : MARKER, made = { cues: field.cues.map((cue) => new RegExp(`(?:^|\\s)(?:${cue})${marker}(.+)$`)), finds: field.finds.map((find) => new RegExp(find)) };
  compiled.set(field.id, made);
  return made;
}
const mapCache = new Map<string, RegExp>();
const mapsOf = (source: string) => { let found = mapCache.get(source); if (!found) mapCache.set(source, (found = new RegExp(source))); return found; };
/** 값 다듬기 — 끝말(이에요 · 예요 …) · 이름 뒤 존칭을 떼고, 정해진 말(maps)이면 그 말, 모양이 맞으면 그 값(아니면 빈 글) */
export function cleanValue(field: Pick<DocField, "shape"> & Partial<Pick<DocField, "maps" | "ask_ai">>, value: string): string {
  let out = value.replace(/\s+/g, " ").trim();
  // 약속 칸은 AI 가 다 쓴 말이다 — 끝말을 떼거나 '없음'을 모른다는 말로 보지 않는다
  if (field.ask_ai) { const word = field.maps?.find((item) => mapsOf(item.when).test(out))?.value ?? out; return SHAPES[field.shape]!.test(word) ? word : ""; }
  out = out.replace(CHANGE, "").trim();
  for (let k = 0; k < 2; k++) out = out.replace(TAILS, "").trim();
  if (field.shape === "name") out = out.replace(HONOR, "").trim();
  // 정해진 말로 바꾸는 값('없어요' → '없음' · '계좌이체' → '근로자 명의 계좌로 입금') — '없어 · 정하지'도 여기서는 값이다(16차 23)
  const mapped = out ? field.maps?.find((item) => mapsOf(item.when).test(out)) : undefined;
  if (mapped) return mapped.value;
  if ((field.shape === "name" && (PARSE.notNames.includes(out) || NOT_NAME.test(out))) || UNKNOWN.test(out)) return "";
  if (WORDY.has(field.shape) && REQUEST.test(out)) return "";
  // 날짜는 날짜만 — '1월 4일로 해 줘'의 부탁하는 말은 값이 아니다
  if (field.shape === "date") out = out.match(DATE_PARTS)?.[0].trim() ?? out;
  const shape = SHAPES[field.shape];
  return out && (!shape || shape.test(out)) ? out : "";
}
/** 이어진 빈칸 · 줄바꿈은 하나로(줄은 그대로 나뉜다) — 빈칸 · 줄바꿈만 수천 개 붙여 넣은 글에서 표의 꼴 검사가 몇십 초 걸리지 않게 */
const oneSpace = (line: unknown) => String(line ?? "").replace(/[^\S\n]+/g, " ").replace(/ ?\n[ \n]*/g, "\n");
/** 손님이 물린 값을 덜어 낸 말 */
export const withoutRefused = (line: string): string => oneSpace(line).replace(INSTEAD, "");
/** 손님이 아니라고 한 값 — '월·수·금 말고 화·목으로'의 '월·수·금' · '서빙이 아니라'의 '서빙' */
export const refusedValues = (line: string): string[] => [...oneSpace(line).matchAll(INSTEAD)].flatMap(([run]) => { const word = run.replace(/\s*(?:말고|아니고|아니라|에서)\s*$/, "").trim(); return [...new Set([word, word.replace(/(?:이|가)$/, "").trim()])]; }).filter(Boolean);
/** 글 칸에서 코드가 읽은 글이 값이 아니라 이야기인가(표: story) — '가게가 요즘 바빠서 …'가 가게 이름이 되었다(2026-12-28 독립 대조 14차). named: 칸을 이름으로 부른 말('가게 이름은 …') · run: 다듬기 전 글 */
function isStory(field: DocField, named: boolean, run: string, value: string): boolean {
  if (!WORDY.has(field.shape)) return false;
  // '이사했 · 크게 써 놨어' — 지난 일을 말하는 끝(받침 ㅆ)
  const stem = value.replace(/[어다]$/, "");
  if (STORY.same.test(value) || (stem.charCodeAt(stem.length - 1) - 0xac00) % 28 === 20) return true;
  if (field.shape !== "text" || named) return false;
  const rest = run.slice(run.indexOf(value) + value.length);
  return STORY.verb.test(rest) || (!rest.trim() && STORY.plain.test(value)) || STORY.joined.test(value) || STORY.other.test(value) || (!STORY.copula.test(rest) && STORY.loose.test(value));
}
/** 그 칸을 이름으로 불렀나 — '가게 이름은 · 주소는 · 하는 일은'. '가게는 …'은 가게 이야기일 수 있다 */
export const calledByName = (field: DocField, line: string): boolean => field.shape !== "text" || STORY.nameWord.test(line);
/** 손님 말 한 줄의 짧은 마디들 */
const clauses = (line: string) => line.split(SPLIT).filter((part): part is string => typeof part === "string").map((part) => part.trim()).filter(Boolean);

/**
 * 손님 말 → 칸 값(코드가 읽는 쪽 — AI 가 넘긴 값이 비었을 때의 바탕). 새 말이 먼저(같은 칸을 두 번 말하면 나중 말).
 * 값은 손님이 쓴 글 그대로(모양 검사 — 지어내지 않는다). 약속 칸(ask_ai)은 여기서 읽지 않는다 — 뜻은 AI 가 읽는다(lib/integrations/document-promises.ts)
 */
export function givenFields(kind: DocumentAskKind | null | undefined, lines: readonly string[]): Record<string, string> {
  const fields = kindFields(kind).filter((field) => !field.ask_ai), out: Record<string, string> = {};
  for (const line of [...lines].map((item) => oneSpace(item).replace(INSTEAD, "")).reverse()) {
    // 금액 칸은 '500원 올려 주세요'의 바뀌는 폭을 덜어 낸 글에서 — 시급 500원으로 적힌 계약서에 서명 카드가 나갔다(2026-12-28 독립 대조)
    //   날 · 시간 칸도 같다('월급날을 3일 당겨 주세요'의 3일)
    const whole = withoutMoves(line), parts = clauses(whole), sums = withoutChange(whole), same = sums === whole;
    for (const field of fields) {
      if (out[field.id] !== undefined) continue;
      const line = field.shape === "money" && !same ? sums : whole, every = line === whole ? parts : clauses(line);
      const { cues, finds } = patternsOf(field);
      let value = "";
      for (const find of finds) { const match = line.match(find)?.[1]; if (match && (value = cleanValue(field, match))) break; }
      if (!value) outer: for (const part of every) for (const cue of cues) { const match = part.match(cue)?.[1]; if (match && (value = cleanValue(field, match)) && !isStory(field, STORY.nameWord.test(part.slice(0, part.indexOf(match))), match, value)) break outer; value = ""; }
      // '음료 만들고 계산하는 거예요'에서 끊긴 '음료 만들'은 하는 일이 아니다
      if (value && field.shape === "job" && /^(?:고|며|면서)\s/.test(whole.slice(whole.indexOf(value) + value.length))) value = "";
      if (value) out[field.id] = value;
    }
  }
  return out;
}

/** 다른 칸의 값으로 말한 글자를 덜어 낸 말 — '주휴일은 토요일로'의 토요일은 일하는 요일의 근거가 아니다 */
const apartFrom = (kind: DocumentAskKind | null | undefined, field: DocField, line: string): string => Object.entries(givenFields(kind, [line])).reduce((text, [id, value]) => (id !== field.id && value ? text.split(value).join(" ") : text), line);
/** 적은 까닭을 보일 칸(composed) · 근거를 찾지 못한 값(unfit — 해가 없으면 at 기준 다가오는 해를 붙여 묻는다) */
export type FieldNotes = { /** 바로 앞에 우리가 물은 값 */ offered?: Record<string, string>; /** 지금 적힌 값을 적은 뒤에 한 말들 — 적힌 값을 바꾸는 근거는 여기서만 찾는다. all: '네'라고 한 값 · 셈한 날짜까지 · spoken: 손님이 쓴 그대로 */ since?: (field: DocField, old: string, value: string) => { all: string[]; spoken: string[] } | undefined; /** 손님이 쓴 글자 그대로 — '모레'를 셈한 날짜는 여기에 없어 무엇을 적었는지 보인다 */ own?: readonly string[]; composed: string[]; unfit: Record<string, string>; /** 앞서 적혀 있던 값을 AI 가 다시 넘긴 칸 */ stale?: string[]; /** 물은 값에 '네'라고 한 칸 → 그 값 */ agreed?: Record<string, string>; /** 물은 값을 마다했다('그냥 두세요') */ declined?: boolean; at: Date };
/** AI 가 make_document fields 로 넘기는 칸 — 꼭 필요한 칸 + 표가 허락한 칸(ask_ai) */
const fromTool = (field: DocField) => field.required || field.ask_ai === true;
/** 값이 손님 말에 있나(빈칸 · 쉼표 · 가운뎃점은 견주지 않는다) — AI 가 넘긴 값을 믿기 전에. 수로 시작하는 값은 더 긴 수의 끝이 아니어야 한다('1월 5일' ← '11월 5일') */
export const saidIn = (value: string, lines: readonly string[]) => { const apart = (text: string) => flat(text.replace(/(?<=\d)\s+(?=\d)/g, "|")), needle = apart(value), from = /^\d/.test(needle); return needle.length > 0 && lines.some((line) => { const text = apart(String(line ?? "")); for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) if (!from || !/\d/.test(text[at - 1] ?? "")) return true; return false; }); };
/**
 * 문서에 넣을 칸 값 — AI 가 넘긴 값(make_document fields — 손님이 이 대화에서 말한 것만) 위에, 빈 칸은 손님 말에서 코드가 찾은 값(givenFields)
 */
export function documentFieldValues(kind: DocumentAskKind | null | undefined, lines: readonly string[], fromAi?: unknown, /** 손님 말에서 코드가 읽어 둔 값(한 사람의 것만 — lib/integrations/contract-person.ts personValues) */ read?: Record<string, string>, /** 그 계약서에 지금 적힌 값 — 올리고 내린 금액을 셈하고, 고친 값의 조각을 견줄 때 */ written: Record<string, string> = {}, /** 조각으로 근거를 본 칸(composed) · 근거를 찾지 못한 값(unfit)을 여기에 적어 준다 */ notes?: FieldNotes): Record<string, string> {
  const out = read ? { ...read } : givenFields(kind, lines);
  const ai = fromAi && typeof fromAi === "object" ? fromAi as Record<string, unknown> : {};
  for (const field of kindFields(kind).filter((item) => item.required)) {
    const given = typeof ai[field.id] === "string" ? (ai[field.id] as string).trim() : "", old = written[field.id] ?? "";
    const yes = old ? notes?.agreed?.[field.id] : undefined;
    // 코드가 시각만 읽었으면('민지는 10시부터 2시까지') 적힌 요일을 붙인다 — 요일이 사라진 계약서가 되었다
    if (old && out[field.id] && onlyPiece(field, out[field.id]!, old)) out[field.id] = wholeDays(field, out[field.id]!, old);
    // 우리가 물은 값에 '네'라고 했으면 그 값이 답이다 — AI 가 다르게 넘겨도
    if (yes && !sameValue(field, given, yes)) out[field.id] = yes;
    else if (given) fromReader(kind, field, given, old, lines, out, notes);
    // 코드가 손님 말에서 읽어 적힌 값을 바꾼 칸(AI 는 넘기지 않았거나 다르게 읽었다)은 무엇을 적었는지 보인다
    if (old && out[field.id] && !sameValue(field, out[field.id]!, old) && !sameValue(field, out[field.id]!, given)) notes?.composed.push(field.id);
  }
  return out;
}
/** 같은 뜻으로 적은 값인가 — '11000원'과 '11,000원' · '매주 일요일'과 '일요일' */
const sameValue = (field: DocField, one: string, two: string): boolean => flat(one) === flat(two) || (field.shape === "money" ? numbersIn(one).join() === numbersIn(two).join() : samePieces(field, one, two));
/** AI 가 넘긴 칸 하나(given)를 근거와 견주어 out 에 적거나, 적지 않고 notes.unfit 에 남긴다 */
function fromReader(kind: DocumentAskKind | null | undefined, field: DocField, given: string, old: string, lines: readonly string[], out: Record<string, string>, notes?: FieldNotes): void {
  const put = (value: string, show: boolean) => { out[field.id] = value; if (show) notes?.composed.push(field.id); };
  // 적힌 값을 바꾸는 근거는 그 값을 적은 뒤에 한 말이다 — '주휴일은 토요일로'에 AI 가 앞의 시급까지 다시 넘기자 올린 시급이 말없이 옛 값으로 돌아갔다(2026-12-28 독립 대조 14차)
  const since = old ? notes?.since?.(field, old, given) : undefined, heard = since?.all ?? lines, spoken = (since?.spoken ?? lines).slice(-3).reverse().map((line) => String(line ?? ""));
  // 정해진 말로 바꾼 값('계좌이체' → '근로자 명의 계좌로 입금')은 AI 가 넘긴 글이 손님 말에 있는지로 본다
  // 돈은 수로 견준다 — 손님은 '만이천원', AI 는 '12,000원'.
  //   올리고 내린 금액은 적힌 금액에서 셈해 맞을 때만 — 바뀌는 폭(500원)은 금액이 아니다
  if (field.shape === "money") {
    const clean = cleanValue(field, given), now = numbersIn(old)[0], over = amountsOver(heard), plain = new Set(heard.flatMap((line) => amountsIn(String(line ?? "")))), numbers = numbersIn(clean);
    const wide = (number: number) => now !== undefined && number * 2 >= now && plain.has(number), summed = (number: number) => now !== undefined && changedFrom(now, String(lines.at(-1) ?? "")).includes(number);
    if (clean && numbers.every((number) => number === now || over.has(number) || wide(number) || summed(number))) put(clean, numbers.some((number) => number !== now && !plain.has(number)));
    else if (clean && notes) { if (since && numbers.every((number) => amountsOver(lines).has(number))) (notes.stale ??= []).push(field.id); notes.unfit[field.id] = clean; }
    return;
  }
  // 바뀐 조각만 넘겼으면('월·수·금·토' · '7시까지') 적힌 값의 나머지를 붙인 것이 값이다(clean)
  const clean = cleanValue(field, wholeDays(field, given, old)), dated = field.shape === "date" && clean ? groundedYear(clean, `${old} ${notes?.offered?.[field.id] ?? ""}`, spoken) : clean, value = dated ?? clean;
  if (!value) return;
  // '3일 당겨 주세요 · 10분 더' — 적힌 값에서 코드가 셈한 값과 같아야 한다. 폭(3일)은 값이 아니다
  const moved = spoken.map((line) => movedValue(field, old, line)).find(Boolean) ?? "", words = heard.map((line) => withoutMoves(String(line ?? "")));
  if (moved && samePieces(field, value, moved)) return put(value, true);
  // 적힌 값을 고칠 때는 조각으로도 본다('6시 말고 7시까지' → '월·수·금 오후 2시부터 7시까지'). 한 조각만 넘긴 값으로는 덮지 않는다
  const piece = onlyPiece(field, value, old);
  // 손님 말에서 코드가 온전한 값을 읽었으면 AI 가 넘긴 한 조각보다 그것이 먼저다('화·목 2시부터 7시까지로'에 '7시까지')
  if (onlyPiece(field, given, old) && out[field.id] && out[field.id] !== old && !onlyPiece(field, out[field.id]!, old)) return;
  if (!piece && (saidIn(value, words) || saidIn(given, words))) return put(value, value !== clean || ((field.shape === "days" || field.shape === "date") && !saidIn(value, notes?.own ?? lines)));
  // 코드가 손님 말에서 읽은 값과 같은 뜻이면 그대로
  if (out[field.id] && samePieces(field, value, out[field.id]!)) return;
  const clear = (line: string) => apartFrom(kind, field, withoutMoves(field.shape === "date" ? dayWords(line, value) : line));
  if (!piece && dated !== null && changeSaid(field, value, old, spoken.map(clear), notes?.offered?.[field.id])) return put(value, true);
  if (!notes) return;
  // 마다한 값을 AI 가 또 넘겼다 — 다시 묻지 않는다
  if (notes.declined && notes.offered?.[field.id] && sameValue(field, value, notes.offered[field.id]!)) { if (old) out[field.id] = old; return; }
  if (since && (saidIn(value, lines) || saidIn(given, lines))) (notes.stale ??= []).push(field.id);
  // 글 칸은 코드가 손님 말에서 떼어 낸 글('영어로 바꿔 주세요'의 '영어')도 믿지 않는다 — AI 와 다르면 적힌 값을 두고 묻는다
  if (WORDY.has(field.shape) && old) out[field.id] = old;
  // 묻는 값은 코드가 셈할 수 있으면 셈한 것('내일부터'를 하루 틀리게 넘겼을 때)
  // '일 년만 할게요'에 AI 가 셈한 '2027년 12월 14일'은 해까지 묻는다 — 해를 떼면 나흘 뒤(2026년)로 물었다. 지난 날이면 AI 가 해를 잘못 붙인 것이라 다가오는 해로
  const reckoned = field.shape === "date" ? reckonedDates(spoken[0] ?? "", notes.at) : [], on = field.shape === "date" ? clean.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/) : null;
  const ahead = on !== null && Date.UTC(Number(on[1]), Number(on[2]) - 1, Number(on[3])) >= notes.at.getTime() - 86400_000;
  notes.unfit[field.id] = moved || (reckoned.length === 1 ? reckoned[0]! : ahead ? clean : field.year === "upcoming" ? withYear(value, notes.at) : value);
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
type FieldInput = { type: "string"; description: string } | { type: "object"; description: string; properties: Record<string, unknown>; required: string[] };
/** 약속 칸 하나의 입력 — 값과 근거가 된 손님 문장(lib/integrations/document-promises.ts 가 그 문장이 손님 글에 있는지 본다) */
const promiseInput = (field: DocField): FieldInput => ({
  type: "object", description: field.tell ?? field.label, required: ["value", "said"],
  properties: {
    value: { type: "string", description: "The founder's latest decision as it should read in the contract, numbers written exactly as the founder wrote them. Empty only when the founder decided there is none, or wants it taken out." },
    said: { type: "array", items: { type: "string" }, description: "The founder's own sentences this decision comes from, copied letter for letter - with any sentence that adds a condition or changes an earlier decision." },
  },
});
export function fieldsSchema(kinds: readonly DocumentAskKind[]): { type: "object"; description: string; properties: Record<string, FieldInput> } {
  const properties: Record<string, FieldInput> = {};
  // AI 가 넘기는 자리는 서명에 꼭 필요한 칸과 표가 허락한 칸(ask_ai)만 — 연락처 · 생년월일 같은 개인 정보 칸은 도구 입력에 두지 않는다(agent-identity 시험: 도구 입력에 본인 정보 자리 없음). 그런 칸은 손님 말에서 코드가 찾는다
  for (const kind of kinds) for (const field of kindFields(kind)) if (fromTool(field)) properties[field.id] ??= field.ask_ai ? promiseInput(field) : { type: "string", description: `${field.label} (needed to sign)` };
  const names = kinds.filter((kind) => kindFields(kind).length).map((kind) => kind.title).join(", ");
  return { type: "object", description: `Only for these documents: ${names}. Every value the founder gave in this chat for each field, copied exactly as they wrote it (for example worker_name 김민지, wage 11,000원, shop_name, owner_name, shop_address). Leave out a field they did not give - never guess. When they change one part of a value already in the document (only the end time, one more day), pass that whole value as it should read after the change. ${kinds.flatMap(kindFields).filter((field) => field.ask_ai).map((field) => field.id).join(" and ")} are promises that bind both sides: read everything the founder wrote about it, take the newest decision with all its conditions, and pass \`value\` with \`said\`. A question, a wish, what someone else wants or something still undecided is not a decision - leave that field out.`, properties };
}
/** 이번 말이 올리거나 내린 금액을 적힌 값에서 셈한 것 — '시급 is 11,000원 now, so it becomes 11,500원'. 폭(500원)만 넘긴 AI 가 다시 넘길 값이다. 셈은 코드가, 어느 칸 이야기인지는 AI 가 */
export function changedMoney(kind: DocumentAskKind | null | undefined, written: Record<string, string>, latest: string): string {
  const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
  return kindFields(kind).filter((field) => field.shape === "money" && written[field.id]).flatMap((field) => { const now = numbersIn(written[field.id]!)[0]; return now ? changedFrom(now, latest).map((next) => `${field.label} is ${won(now)} now, so it becomes ${won(next)}`) : []; }).join("; ");
}
