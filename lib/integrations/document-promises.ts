import raw from "../../data/talk/document-asks.json";
import { saidByFounder, squashSaid } from "../talk/said";
import type { DocumentAskKind } from "./document-asks";
import { BLANK, cleanValue, flat, givenFields, kindFields, type DocField } from "./document-fields";
import { amountsIn, moneyIn, numbersIn } from "./numbers-said";
import { backTo, mayChange, movedValue, strays, withoutPassing } from "./value-match";
import { withEunNeun, withRo } from "../josa";

/*
 * 계약서의 약속 칸(표의 ask_ai — 4대 보험 · 그 밖의 약속) — 뜻은 AI 가 읽고, 코드는 그 근거가 손님 말에 있는지만 본다.
 * 2026-12-27: 코드가 손님 말을 낱말로 읽었더니 독립 대조 네 번이 모두 뜻이 뒤집힌 값을 찾았다('안 넣으면 안 돼요' → 가입하지 않음 · '생각해보니 가입 안 할래요' 뒤에도 가입 · '주말만요'가 사라진 식대 지급).
 *   낱말을 더하면 다음 손님 말에서 또 뒤집힌다. 그래서 이 칸은 코드가 손님 말에서 값을 읽지 않는다.
 *   ① AI 가 값(value)과 근거가 된 손님 문장(said)을 함께 넘긴다  ② 코드는 그 문장이 손님 글에 그대로 있는지, 값의 숫자가 손님 글에 있는지만 본다 — 아니면 비운다(앞 판의 값도 남기지 않는다)
 *   ③ 적은 것 · 뺀 것 · 적지 못한 것을 코드가 답 끝에 그대로 보여 준다 — 잘못 읽었으면 손님이 서명 전에 바로잡는다(promiseLine)
 *   ④ 서명 카드 앞의 문(lib/sign-link/tool.ts holdPromises) — 문을 켜는 것은 손님이 쓴 낱말이 아니라 문서다: 약속이 적힌 계약서는 서명 카드 곁에 그 약속이 늘 보인다.
 *     이번 말이 그 약속을 말했는데 AI 가 뜻을 읽어 문서와 맞추지 않았으면 카드를 잡는다. 약속이 적혀 있고 이번 말에 서명 부탁 말고 다른 이야기가 있으면 AI 에게 적힌 것과 한 번 견주게 한다(lib/integrations/tools.ts)
 *   ⑤ 아직 적히지 않은 약속은 손님이 꺼낸 뒤 한 번만 알린다(openPromises) — 카드마다 되풀이하지 않는다. 가게 이름 · 하는 일에 든 '보험 · 숙소'는 약속 이야기가 아니다(2026-12-28 독립 대조: '하는 일은 보험 상담'에 계약서도 카드도 나오지 않았다)
 * 규칙 시험: scripts/rule-doc-edit-changes.test.ts ⑤⑦⑧⑨ · scripts/rule-sign-doc-terms.test.ts 6) ~ 6-5)
 */
type Say = { /** 한 차례에 계약서가 여럿일 때 — 누구 것인지 */ whose: string; lead: string; stands: string; keep: string; keepOf: string; row: string; wrong: string; removed: string; dropped: string; cleared: string; left: string; /** 근거를 찾지 못해 고치지 못한 칸 값 */ unfit: string };
/** 어느 말에나 나오는 낱말(표의 promiseCommon) */
const COMMON = new RegExp((raw as unknown as { promiseCommon: string }).promiseCommon);
const SAY = (raw as unknown as { promiseSay: Say }).promiseSay;
export const promiseFields = (kind: DocumentAskKind | null | undefined): DocField[] => kindFields(kind).filter((field) => field.ask_ai);

/** AI 가 읽어 넘긴 약속 칸 — read: 근거가 있는 값(빈 글은 빼 달라는 말) · unsure: 근거를 찾지 못한 값(적지 않는다) */
export type PromiseRead = { read: Record<string, string>; unsure: Record<string, string> };

/** 손님이 쓴 문장들(문장부호 · 줄에서 자른다) */
const sentences = (text: string) => text.split(/[.!?\n]+/).map(squashSaid).filter(Boolean);
/** 이보다 짧은 근거('네')는 어느 글에나 들어 있다 — 손님이 쓴 문장 하나와 똑같을 때만 */
const SHORT = 4;
/** 근거를 문장 중간에서 잘랐나 — 손님 글에서 바로 뒤가 '안 · 못 · 말고 · 빼고'면 뜻이 뒤집힌 조각이다('4대보험은 가입' ← '4대보험은 가입 안 해요') */
const TURNED = /^(?:을|를|은|는|이|가|도|하지|하진|하지는|하기|하기는|할)?(?:절대|전혀|아직|좀|생각|마음|계획)?(?:은|이|도)?(?:안|않|못|말고|말아|빼|아니|없|싫|어려|어렵|무리|힘들|곤란|나중|할까|할지|하나요|되나요|인가요|어떻게|달라고|(?:하|들|넣으)?면(?:안|못)|해야(?:하나|할까|되나))/;
/** 바로 앞 글자가 뜻을 뒤집나 — '미가입해요'의 '가입해요' */
const DENIED = /(?:미|비|안|못|불)$/;
/** 뒤이어 거둔 말인가 — '식대는 주기로' ← '주기로 했다가 취소했어요' */
const UNDONE = new RegExp((raw as unknown as { promiseUndone: string }).promiseUndone);
/** 조각이 든 마디의 남은 말에 '않 · 못 · 없'이 있나 — '4대보험 가입' ← '4대보험 가입시키지 않아요'. 다음 마디(고 · 며 · 요 …)의 다른 이야기는 보지 않는다 */
const DENIES = new RegExp((raw as unknown as { promiseDenied: string }).promiseDenied);
const cutShort = (needle: string, whole: Iterable<string>) => { let cut = false; for (const line of whole) { const at = line.indexOf(needle); if (at < 0) continue; const rest = line.slice(at + needle.length); if (!TURNED.test(rest) && !UNDONE.test(rest) && !DENIED.test(line.slice(0, at))) return false; cut = true; } return cut; };
/** 쉼표로 나눈 마디 안에서 본다 — '4대보험은 가입, 특약은 야간수당 없음'의 '없음'은 뒤 마디의 것이다 */
const denied = (needle: string, said: readonly string[]) => { const rests = said.flatMap((text) => text.split(/[.!?\n,;·]+/)).map(squashSaid).filter((part) => part.includes(needle)).map((part) => part.slice(part.indexOf(needle) + needle.length)); return !/(?:요|다|음|함|죠)$/.test(needle) && rests.length > 0 && rests.every((rest) => DENIES.test(rest)); };
function grounded(quotes: readonly string[], said: readonly string[]): boolean {
  const parts = [...new Set(quotes.flatMap((quote) => quote.split(/[.!?\n]+/)).map(squashSaid).filter(Boolean))], whole = new Set(said.flatMap(sentences));
  return parts.length > 0 && parts.every((needle) => (needle.length < SHORT ? whole.has(needle) : saidByFounder(needle, said) && !cutShort(needle, whole) && !denied(needle, said)));
}
/** 값의 수가 모두 근거로 댄 그 문장에 있나 — 대화 전체를 보면 '매달 10일'의 10 이 '교통비 월 10만원'의 근거가 된다 */
const numbersSaid = (value: string, quotes: readonly string[]) => { const all = new Set(quotes.flatMap(numbersIn)), money = new Set(quotes.flatMap(amountsIn)); return numbersIn(value).every((number) => all.has(number)) && moneyIn(value).every((amount) => money.has(amount)) && spanSaid(value, quotes); };
/** 금액 앞의 '월 · 주 · 연'도 근거와 같아야 한다 — '월 5만원'이라고 했는데 '주 5만원'으로 적지 않게. 근거에 그런 말이 아예 없으면 보지 않는다 */
const SPANS = { 일: /매일|하루|날마다|일당|(?<![가-힣])일\s*(?=\d)/, 월: /월|달/, 주: /(?<![가-힣])(?:매주|주(?![가-힣])|일주일|한\s*주)|주(?=\s*\d)/, 연: /(?<![가-힣])(?:매년|연|년|일\s*년)|해마다/ };
const spanSaid = (value: string, quotes: readonly string[]) => { const from = quotes.join("\n"), said = Object.entries(SPANS).filter(([, mark]) => mark.test(from)).map(([span]) => span); return !said.length || [...value.matchAll(/(?<![가-힣])(?:매?(월|주|연|일)|하루)\s*(?=\d)/g)].every(([, span]) => said.includes(span ?? "일")); };

/** 약속마다(가운뎃점 · 쉼표로 나눈 것) 그 낱말 하나는 근거로 댄 문장에 있나 — 지어낸 특약('무단결근 시 벌금')이 아무 문장이나 대고 들어가지 않게 */
//   정해진 말(표의 maps — '가입하지 않음')은 낱말을 견주지 않는다. 그 밖에 붙은 말은 어느 약속 칸이든 같은 확인을 받는다(4대 보험 칸으로 '무단결근 시 벌금'이 들어갔다 — 2026-12-28 독립 대조)
function worded(field: DocField, value: string, quotes: readonly string[]): boolean {
  const from = quotes.join("\n"), squashed = quotes.map(squashSaid).join("\n"), parts = partsOf(value).filter((part) => !field.maps?.some((item) => item.value === part.trim())), rest = parts.join(" · ");
  return HEAVY.every((heavy) => !heavy.test(rest) || heavy.test(from)) && parts.every((part) => { const words = wordsOf(part).filter((word) => !HEAVY.some((heavy) => heavy.test(word))), found = words.filter((word) => squashed.includes(word.slice(0, 2))).length; return !words.length || (found > 0 && found * 3 >= words.length); });
}
/** 약속 하나하나 · 그 안의 낱말(어느 말에나 나오는 것은 뺀다) */
const partsOf = (value: string) => value.split(/\s*[·,;()]\s*(?!\d{3})|\s+(?:및|그리고)\s+/).filter(Boolean), wordsOf = (part: string) => (part.match(/[가-힣]{2,}/g) ?? []).filter((word) => !COMMON.test(word));
/** 뜻이 무거운 말(벌금 · 공제 · 해고 · '없음' …)은 값에 있으면 근거 문장에도 같은 뜻의 말이 있어야 한다 — '밥값은 매일 줘요'를 대고 '지각 시 벌금 부과'를 붙여 넣지 못하게(2026-12-28 독립 대조). 넣는 데 쓰지 않고 막는 데만 쓴다 */
const HEAVY = (raw as unknown as { promiseHeavy: string[] }).promiseHeavy.map((source) => new RegExp(source));
/** 우리 물음에 짧게 답한 말('네' · '안 해요')의 길이 */
const ANSWER = 6;
/** 근거로 댄 문장이 이 칸 이야기인가 — 짚는 말(표의 touch)이 있는 칸만. 이름이 비슷한 다른 이야기(표의 others — 화재보험)는 아니다. 문장에 그 말이 없으면('그냥 다 들어 주는 걸로') 이 대화에서 꺼낸 이야기이고 다른 칸의 값('쉬는 시간 없음')이나 서명 부탁이 아닐 때만 */
function aboutField(kind: DocumentAskKind | null | undefined, field: DocField, quotes: readonly string[], lines: readonly string[], ours: readonly string[]): boolean {
  if (!field.touch) return true;
  const touch = pattern(field.touch), other = (line: string) => Boolean(field.others && pattern(field.others).test(line)), about = (line: string) => mentioned(kind, field, line) || (!other(line) && stands(kind, line, (text) => touch.test(text)));
  return quotes.some(about) || ((lines.some(about) || (quotes.every((quote) => squashSaid(quote).length <= ANSWER) && ours.some((line) => mentioned(kind, field, line)))) && quotes.every((quote) => !other(quote) && !Object.keys(givenFields(kind, [quote])).length && (squashSaid(quote).length <= ANSWER || !onlySigning(quote))));
}
/** make_document fields 의 약속 칸을 읽는다. said: 이 대화에서 손님이 쓴 말 전부 · theirs: 그 가운데 다른 사람만 말한 것 — 근거가 모두 그 말이면 이 사람의 약속이 아니다 · ours: 우리가 한 말 — '네'는 그 약속을 물었을 때만 답이다 */
export function readPromises(kind: DocumentAskKind | null | undefined, fromAi: unknown, said: readonly string[], theirs: ReadonlySet<string> = new Set(), ours: readonly string[] = []): PromiseRead {
  const out: PromiseRead = { read: {}, unsure: {} }, lines = said.map((line) => String(line ?? "")), own = lines.filter((line) => !theirs.has(line));
  const ai = fromAi && typeof fromAi === "object" ? fromAi as Record<string, unknown> : {};
  for (const field of promiseFields(kind)) {
    const given = ai[field.id];
    if (given === undefined || given === null) continue;
    const { value, said: from } = typeof given === "object" ? given as { value?: unknown; said?: unknown } : { value: given, said: undefined };
    const text = typeof value === "string" || typeof value === "number" ? String(value).trim().replace(/\s*\n\s*/g, " · ") : "", quotes = (Array.isArray(from) ? from : [from]).filter((item): item is string => typeof item === "string").slice(0, 12).map((item) => item.slice(0, 600));
    // 글이 아닌 값 · '확인 필요'는 약속이 아니다 — 적지 않고 다시 묻는다
    const odd = value !== undefined && value !== null && (typeof value === "object" || typeof value === "boolean" || text.includes(BLANK)), clean = text && !odd ? cleanValue(field, text) : "";
    if (!text && !odd && !quotes.length) continue;
    if (!odd && grounded(quotes, lines) && (own.length === lines.length || quotes.some((quote) => grounded([quote], own))) && (!text || (clean && numbersSaid(clean, quotes) && aboutField(kind, field, quotes, lines, ours) && worded(field, clean, quotes)))) out.read[field.id] = clean;
    else out.unsure[field.id] = clean;
  }
  return out;
}
/** 앞 판의 값 위에 이번에 읽은 약속 — 근거를 찾지 못한 값은 앞 판과 같을 때만 그대로 두고, 다르면 비운다(바뀐 약속 자리에 옛 약속이 남지 않게) */
export function withPromises(kind: DocumentAskKind | null | undefined, before: Record<string, string>, promises: PromiseRead): Record<string, string> {
  const out = { ...before, ...promises.read };
  for (const [id, value] of Object.entries(promises.unsure)) if (!value || value !== before[id]) out[id] = "";
  return out;
}
const patterns = new Map<string, RegExp>();
const pattern = (source: string) => { let found = patterns.get(source); if (!found) patterns.set(source, (found = new RegExp(source))); return found; };
/** 다른 칸의 값(가게 이름 '한빛보험' · 하는 일 '숙소 청소')을 덜어 낸 글 — 그 글자는 약속 이야기가 아니다 */
const apart = (kind: DocumentAskKind | null | undefined, line: string) => Object.values(givenFields(kind, [line])).reduce((text, value) => (value ? text.split(value).join(" ") : text), line.replace(/[^\S\n]+/g, " ").replace(/ ?\n[ \n]*/g, "\n"));
/** 이 글에 그 꼴이 있나 — 다른 칸의 값을 덜어 낸 뒤에도 남는 것만(덜어 내는 셈은 꼴이 보일 때만) */
const stands = (kind: DocumentAskKind | null | undefined, line: string, test: (text: string) => boolean) => test(line) && test(apart(kind, line));
/** 손님 말이 이 칸 이야기를 꺼냈나 — 값을 읽지 않는다. 적은 것을 보여 줄지, AI 에게 다시 읽게 할지만 정한다 */
export const mentioned = (kind: DocumentAskKind | null | undefined, field: DocField, line: string): boolean =>
  Boolean(field.mention && pattern(field.mention).test(line)) || Boolean(field.loose && stands(kind, line, (text) => pattern(field.loose!).test(text)));
/** 이 말이 그 약속을 짚었나 — 꺼낸 말이거나, 이미 적힌 값(value)이 있으면 그 값의 낱말('교통비 월 5만원 지원'의 교통비)까지. 카드를 잡고 다시 물을지만 정한다 */
export function touches(kind: DocumentAskKind | null | undefined, field: DocField, value: string, line: string): boolean {
  if (mentioned(kind, field, line)) return true;
  if (!value) return false;
  const words = (value.match(/[가-힣]{2,}/g) ?? []).filter((word) => !COMMON.test(word));
  return stands(kind, line, (text) => Boolean(field.touch && pattern(field.touch).test(text)) || words.some((word) => text.includes(word)));
}
const REMOVED = SAY.removed.split("{labels}")[1]!, CLEARED = SAY.cleared.split("{value}")[0]!;
type Heard = { said: readonly string[]; history?: ReadonlyArray<{ role: string; text: string }> };
const rowOf = (field: DocField, value: string) => (value ? SAY.row.replace("{value}", value) : SAY.left.split(".")[0]!).replace("{label}", field.label);
/** 손님이 말한 뒤 아직 답을 못 본 약속 칸(값이 true 면 이번 말이 꺼낸 것) — 그 약속을 마지막으로 말한 뒤에 지금 적힌 것(또는 '아직 적지 않았어요')을 보여 주었으면 아니다 */
export function openPromises(kind: DocumentAskKind | null | undefined, now: Record<string, string>, { said, history = [] }: Heard): Map<string, boolean> {
  const open = new Map<string, boolean>(), latest = String(said.at(-1) ?? "");
  for (const field of promiseFields(kind)) {
    const value = now[field.id] ?? "", talks = (line: string) => touches(kind, field, value, line), row = rowOf(field, value);
    // 뺐다 · 비웠다고 알린 것도 본 것이다 — 뺀 뒤의 서명 부탁에 '아직 적지 않았어요'를 또 말하지 않는다
    const shown = (line: string) => line.includes(row) || (!value && ((line.includes(field.label) && line.endsWith(REMOVED)) || line.includes(CLEARED.replace("{label}", field.label))));
    const last = talks(latest) ? { role: "user" } : [...history].reverse().find((turn) => (turn.role === "assistant" ? turn.text.split("\n").some(shown) : turn.role === "user" && talks(turn.text)));
    if (last ? last.role === "user" : said.some((line) => talks(String(line ?? "")))) open.set(field.id, talks(latest));
  }
  return open;
}
const SIGN_ONLY = new RegExp((raw as unknown as { signOnly: string }).signOnly, "g");
/** 서명 부탁뿐인 말인가('이대로 서명 받아 줘') — 다른 이야기가 조금이라도 있으면 아니다(모르는 말은 있는 것으로 본다) */
export const onlySigning = (line: string): boolean => !/[\p{L}\p{N}]/u.test(line.replace(SIGN_ONLY, ""));
/** 그 문서에 적힌 약속 칸 — 하나라도 있으면 서명 앞에서 보인다 */
export const writtenPromises = (kind: DocumentAskKind | null | undefined, now: Record<string, string>): DocField[] => promiseFields(kind).filter((field) => now[field.id]);
/**
 * 계약서의 약속을 손님에게 그대로 보여 주는 글 — 보일 것이 없으면 빈 글.
 * 적은 것: 바뀌었거나 · AI 가 이번에 읽어 넘기지 않았거나(앞 판의 약속이 말없이 남지 않게) · 이번 말이 그 이야기이거나 · 서명 흐름(all)이면 늘. 뺀 것: 앞 판에 있던 것이 없어졌을 때 — 근거를 찾지 못해 비운 것이면 앞에 적힌 값과 함께. 적지 못한 것: AI 가 근거 없이 넘겼거나, 손님이 꺼낸 이야기를 AI 가 넘기지 않았을 때(한 번).
 */
export function promiseLine(kind: DocumentAskKind | null | undefined, now: Record<string, string>, before: Record<string, string> | null, promises: PromiseRead, open: ReadonlyMap<string, boolean>, all = false): string {
  const rows: string[] = [], removed: string[] = [], left: string[] = [];
  let wrote = false;
  for (const field of promiseFields(kind)) {
    const value = now[field.id] ?? "", old = before?.[field.id] ?? "";
    if (value) {
      if (all || value !== old || promises.read[field.id] === undefined || open.get(field.id)) { rows.push(rowOf(field, value)); wrote ||= value !== old; }
      // 새 약속을 적으며 앞의 약속이 통째로 빠졌으면 그것도 — 말없이 사라지지 않게
      if (value !== old && field.own_words) rows.push(...partsOf(old).filter((part) => wordsOf(part).length > 0 && !wordsOf(part).some((word) => value.includes(word.slice(0, 2)))).map((part) => SAY.dropped.replace("{value}", part)));
    }
    else if (promises.read[field.id] === "") { if (old) removed.push(field.label); }
    else if (old && field.id in promises.unsure) left.push(SAY.cleared.replace("{label}", field.label).replace("{value}", old).replace("{example}", field.example ?? ""));
    else if (field.id in promises.unsure || open.has(field.id)) left.push(SAY.left.replace("{label}", field.label).replace("{example}", field.example ?? ""));
  }
  return [...(rows.length ? [wrote ? SAY.lead : SAY.stands, ...rows, SAY.wrong] : []), ...(removed.length ? [SAY.removed.replace("{labels}", removed.join(" · "))] : []), ...left].join("\n");
}
/** 이미 만든 계약서에 적힌 약속 전부 · 손님이 꺼냈는데 적지 않은 칸(고치지 않고 서명할 때). 보일 것이 없으면 빈 글 */
export const promisesOn = (kind: DocumentAskKind | null | undefined, now: Record<string, string>, open: ReadonlyMap<string, boolean>): string => promiseLine(kind, now, now, { read: {}, unsure: {} }, open);
/** 누구 것인지와 함께 — 한 차례에 여럿(bare)이면 되풀이되는 앞뒤 말은 빼고 줄만 */
export const promisesOf = (title: string, line: string, bare = false): string => [SAY.whose.replace("{title}", title), ...line.split("\n").filter((item) => !bare || ![SAY.lead, SAY.stands, SAY.wrong].includes(item))].join("\n");
export const PROMISE_WRONG = SAY.wrong;
/** 카드를 잡았을 때의 글 — 적힌 약속 + 그대로 서명받는 길(계약서가 여럿이면 이름을 넣어) */
export const promisesHeld = (line: string, name = ""): string => `${line}\n${name ? SAY.keepOf.replace("{name}", name) : SAY.keep}`;
const named = (field: DocField, part: string) => [field.label, ...(field.labels ?? [])].some((label) => part.includes(label)) || field.cues.some((cue) => pattern(cue).test(part));
const partsIn = (text: string) => text.split(/[.!?\n]|,(?!\d)|(?<=고)\s/);
/** 이번 말에 이 칸을 바꾸라는 이야기가 있을 수 있나 — 다른 칸의 값을 말한 마디('시작일은 12월 20일로')와 서명 부탁은 뺀다. AI 가 지어낸 값(손님은 날짜만 말했는데 시급)을 손님께 권하지 않게. stale: 앞서 적혀 있던 값을 다시 넘긴 것 — 그 칸을 불렀거나 되돌려 달라는 말일 때만 */
export function maybeAbout(kind: DocumentAskKind | null | undefined, field: DocField, latest: string, stale = false): boolean {
  const others = Object.entries(givenFields(kind, [latest])).filter(([id]) => id !== field.id).map(([, value]) => flat(value));
  return partsIn(latest).some((part) => part.trim() && !onlySigning(part) && !others.some((value) => flat(part).includes(value)) && (stale ? named(field, part) || backTo(part) : ["text", "address", "money"].includes(field.shape) ? named(field, part) && mayChange(part) : (field.shape === "job" && named(field, part)) || mayChange(part)));
}
/** 손님이 말한 요일 · 시각 · 날인데 그 칸에 적히지 않은 것('토요일도 나와요 · 시작일을 20일로 할 수 있어요?') — 이 계약 이야기인지는 AI 가 읽는다. 날짜는 그 칸을 불렀을 때만 */
export function strayFields(kind: DocumentAskKind | null | undefined, written: Record<string, string>, linesOf: (field: DocField) => string): DocField[] {
  return kindFields(kind).filter((field) => {
    if (field.ask_ai || field.derive || !written[field.id] || !["days", "date", "payday"].includes(field.shape)) return false;
    const text = withoutPassing(linesOf(field)), others = Object.entries(givenFields(kind, [text])).filter(([id]) => id !== field.id).map(([, value]) => flat(value));
    // '밥값은 주말에만 줘요'의 주말은 약속에 든 요일이다
    return partsIn(text).some((part) => part.trim() && !onlySigning(part) && !promiseFields(kind).some((other) => mentioned(kind, other, part)) && strays(field, part, written[field.id]!) && (field.shape === "days" || named(field, part)) && !others.some((value) => flat(part).includes(value)));
  });
}
/** '월급날을 3일 당겨 주세요'가 그 이름을 부른 칸과, 적힌 값에서 코드가 셈한 값(lib/integrations/value-match.ts movedValue) */
export const movedFields = (kind: DocumentAskKind | null | undefined, written: Record<string, string>, line: string): Array<{ field: DocField; value: string }> => kindFields(kind).filter((field) => !field.ask_ai && !field.derive && written[field.id]).flatMap((field) => { const value = movedValue(field, written[field.id]!, line); return value && named(field, line) ? [{ field, value }] : []; });
/** 고친 칸(put — 무엇을 적었는지)과 근거를 찾지 못해 고치지 못한 값(unfit)을 약속 글에 더한다 */
export type Unfit = { field: DocField; value: string };
export function fieldsOn(line: string, now: Record<string, string>, put: readonly DocField[], unfit: readonly Unfit[]): string {
  const rows = put.map((field) => rowOf(field, now[field.id] ?? "")), head = [SAY.lead, SAY.stands].find((item) => line.startsWith(item));
  const top = !rows.length ? line : head ? [SAY.lead, ...rows, line.slice(head.length + 1)].join("\n") : [SAY.lead, ...rows, SAY.wrong, ...(line ? [line] : [])].join("\n");
  return [...(top ? [top] : []), ...unfit.map(({ field, value }) => SAY.unfit.replace("{label}", () => withEunNeun(field.label)).replace("{offer}", () => withRo(`‘${withEunNeun(field.label)} ${value}’`)))].join("\n");
}
/** 이미 만든 계약서에 적힌 것 — 이번 말이 다른 값을 준 칸(changed)을 먼저, 이어서 약속(promisesOn) */
export function termsOn(kind: DocumentAskKind | null | undefined, now: Record<string, string>, open: ReadonlyMap<string, boolean>, changed: readonly DocField[]): string {
  const line = promisesOn(kind, now, open), rows = changed.map((field) => SAY.row.replace("{label}", field.label).replace("{value}", now[field.id] || BLANK));
  if (!rows.length) return line;
  return line.startsWith(SAY.stands) ? [SAY.stands, ...rows, line.slice(SAY.stands.length + 1)].join("\n") : [SAY.stands, ...rows, SAY.wrong, ...(line ? [line] : [])].join("\n");
}
