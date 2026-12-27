import raw from "../../data/talk/document-asks.json";
import type { DocField } from "./document-fields";
import { numbersIn } from "./numbers-said";

/*
 * 계약서 칸의 값 견주기 — 요일 · 시각 · 날 · 길이 · 하는 일을 조각으로 본다. '오후 2시부터 6시까지'와 '오후 2시~6시 · 14시~18시'는 같은 값이다.
 * 2026-12-28 스스로 잰 것: '6시 말고 7시까지예요 · 토요일도 일하기로 했어요'에 AI 가 바르게 고쳐 넘긴 값을, 그 글자가 손님 말에 그대로 없다고 42가지 말 가운데 21가지를 말없이 버렸다. 계약서에는 옛 시간이 남았다.
 * AI 가 뜻을 읽고 코드는 근거를 본다: 값의 조각이 모두 손님 말이나 지금 적힌 값에 있으면 적는다(무엇을 적었는지 답에 보인다). 셈해야 나오는 값('한 시간 늦게')은 적지 않고 손님께 알린다.
 * 읽는 곳: document-fields.ts documentFieldValues · which-contract.ts differs · contract-person.ts ofThisTalk. 규칙 시험: scripts/rule-sign-doc-terms.test.ts 6-14)
 */
const WORDS = (raw as unknown as { valueWords: { spelled: Array<[string, string]>; morning: string; afternoon: string; yes: string; yesNot: string; change: string } }).valueWords;
const SPELLED = WORDS.spelled.map(([from, to]) => [new RegExp(from, "g"), to] as const), MORNING = new RegExp(WORDS.morning), AFTERNOON = new RegExp(WORDS.afternoon), YES = new RegExp(WORDS.yes), NO = new RegExp(WORDS.yesNot), CHANGE = new RegExp(WORDS.change);
const HOURS = ["한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열", "열한", "열두"], NATIVE_HOUR = new RegExp(`(?<![가-힣])(${[...HOURS].reverse().join("|")})\\s*(?=시)`, "g");
/** 셈해 읽을 글 — '한 시간 반' → '1시간 30분' · '두 시' → '2시' · '마지막 날' → '말일' · '평일' → '월·화·수·목·금'(표: data/talk/document-asks.json valueWords) */
export const spelled = (text: string): string => SPELLED.reduce((out, [from, to]) => out.replace(from, to), text.normalize("NFKC").replace(/[^\S\n]+/g, " ").replace(NATIVE_HOUR, (_all, word: string) => String(HOURS.indexOf(word) + 1)));
/** 짧게 그렇다고 한 답('네 그렇게 해 주세요') — 바로 앞에 우리가 쓴 값(offer)에 대한 답일 때만 쓴다. 아니라거나 되묻거나 미루는 말, 다른 수를 말한 답('네 근데 6일로요')은 아니다 */
export const saysYes = (line: string, offer: string): boolean => line.replace(/\s/g, "").length <= 24 && YES.test(line.trim()) && !NO.test(line) && holdsMarks(line, offer);

const WEEK = "월화수목금토일", UNITS = /\d+\s*[년월일시분]/g;
/** 글에 나온 요일 — '월·수·금' · '월수금' · '토요일도' · '월~금' · '월요일부터 목요일까지' */
export function daysIn(text: string): string[] {
  const plain = spelled(text).replace(UNITS, " "), out = new Set<string>();
  for (const [, from, to] of plain.matchAll(/([월화수목금토일])(?:요일)?\s?(?:~|-|부터)\s?([월화수목금토일])(?=요일|까지|\s|$|[^가-힣])/g)) for (let at = WEEK.indexOf(from!); at <= WEEK.indexOf(to!); at++) out.add(WEEK[at]!);
  for (const [, day] of plain.matchAll(/([월화수목금토일])\s?요일/g)) out.add(day!);
  for (const [run] of plain.matchAll(/(?<![가-힣])[월화수목금토일](?:\s?[·,/]\s?[월화수목금토일]|[월화수목금토일])+(?=요일|에|은|는|만|도|으로|로|이|과|와|랑|하고|날|[^가-힣]|$)/g)) for (const day of run) if (WEEK.includes(day)) out.add(day);
  return [...out];
}
const CLOCK = /(?<!\d)(\d{1,2})\s?(?::\s?(\d{2})|시(?!\s?간)(?:\s?(\d{1,2})\s?분|\s?(반))?)/g, SPAN = /(\d+)\s?시간(?:\s?(\d+)\s?분)?|(\d+)\s?분/g;
/** 글 속의 시각(열두 시간 눈금의 분) · 길이(분) · 그 밖의 수(해는 뺀다) */
function marks(text: string) {
  const plain = spelled(text).replace(/\d{4}\s*년/g, " "), clocks = [...plain.matchAll(CLOCK)].map(([, hour, minute, minutes, half]) => ({ pm: Number(hour) > 12, at: (Number(hour) % 12) * 60 + (half ? 30 : Number(minute ?? minutes ?? 0)) }));
  const rest = plain.replace(CLOCK, " "), spans = [...rest.matchAll(SPAN)].map(([, hours, more, only]) => Number(hours ?? 0) * 60 + Number(more ?? only ?? 0)), numbers = numbersIn(rest.replace(SPAN, " "));
  return { clocks, spans, numbers, morning: MORNING.test(plain), afternoon: AFTERNOON.test(plain) || clocks.some((clock) => clock.pm) };
}
const DAY = 86400_000;
/** 오늘에서 셈한 날짜 — '다음 달 5일 · 이번 달 말 · 내년 6월 말 · 내일 · 모레'(한국 시각 · 해까지). 뜻이 하나뿐인 말만 셈한다('새해 · 설 지나고'는 AI 가 읽고 손님께 묻는다) */
export function reckonedDates(line: string, at: Date): string[] {
  const today = new Date(at.getTime() + 9 * 3600_000), out: string[] = [], thisYear = today.getUTCFullYear(), lastDay = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)), put = (date: Date) => out.push(`${date.getUTCFullYear()}년 ${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일`);
  for (const [, word, day] of line.matchAll(/(다다음|다음|담|이번)\s?달\s?(?:(\d{1,2})\s?일|말일?(?!고)|마지막\s?날)/g)) {
    const month = today.getUTCMonth() + (word === "이번" ? 0 : word === "다다음" ? 2 : 1), last = lastDay(thisYear, month).getUTCDate();
    if (!day || (Number(day) >= 1 && Number(day) <= last)) put(new Date(Date.UTC(thisYear, month, day ? Number(day) : last)));
  }
  // '6월 말' — 해를 말하지 않았으면 다가오는 그 달
  for (const [, word, year, month] of line.matchAll(/(?:(내년|올해)\s?|(\d{4})\s?년\s?)?(?<!\d)(1[0-2]|[1-9])\s?월\s?(?:말일?(?!고)|마지막\s?날)/g)) { const at = Number(month) - 1; put(lastDay(year ? Number(year) : thisYear + (word === "내년" || (!word && at < today.getUTCMonth()) ? 1 : 0), at)); }
  for (const [word] of line.matchAll(/내일모레|(?<![가-힣])(?:내일|모레)/g)) put(new Date(today.getTime() + (word === "내일" ? 1 : 2) * DAY));
  return out;
}
/** 수로 견주는 칸의 모양 — 주소의 '월드컵로 10'은 글로 견준다 */
const COUNTED = new Set(["money", "days", "date", "payday", "break"]);
export const countedShape = (field: Pick<DocField, "shape">): boolean => COUNTED.has(field.shape);
/** 말한 수가 적힌 값에 다 있나 */
export function holdsMarks(told: string, written: string): boolean {
  const a = marks(told), b = marks(written);
  if ((a.morning && !b.morning && b.afternoon) || (a.afternoon && !b.afternoon && b.morning)) return false;
  return a.clocks.every((one) => b.clocks.some((two) => one.at === two.at)) && a.spans.every((span) => b.spans.includes(span)) && a.numbers.every((number) => b.numbers.includes(number));
}
/** 값을 이루는 조각들 */
function parts(field: Pick<DocField, "shape">, text: string): Set<string> {
  if (field.shape === "job") return new Set(text.split(/\s*[·,/&]\s*|\s+(?:및|그리고)\s+/).map((part) => part.replace(/\s/g, "")).filter(Boolean));
  if (field.shape === "text" || field.shape === "address") return new Set(text.split(/[\s,]+/).filter(Boolean));
  if (field.shape === "weekday") return new Set(daysIn(text));
  const { clocks, spans, numbers, morning, afternoon } = marks(text), plain = spelled(text), out = new Set<string>();
  if (field.shape === "days") daysIn(text).forEach((day) => out.add(day));
  if (field.shape === "days" || field.shape === "break") { clocks.forEach((clock) => out.add(`${clock.at}시각`)); if (morning) out.add("오전"); if (afternoon) out.add("오후"); }
  if (field.shape === "break") { spans.forEach((span) => out.add(`${span}분`)); if (/없/.test(plain)) out.add("없음"); }
  if (field.shape === "date") { const year = plain.match(/(\d{4})\s?년|내년|올해/); if (year) out.add(year[1] ? `${year[1]}년` : year[0]); }
  if (field.shape === "date") for (const [, number, unit] of plain.matchAll(/(\d{1,2})\s?(월|일)(?!요일)/g)) out.add(`${Number(number)}${unit}`);
  if (field.shape === "payday") { numbers.forEach((number) => out.add(`${number}일`)); if (/말일|\d\s?월\s?말/.test(plain)) out.add("말일"); }
  return out;
}
const YEAR = /^\d{4}년$|^내년$|^올해$/;
/** 조각이 모두 같은 값 — '15일'과 '매달 15일' · 해는 둘 다 말했을 때만 견준다 */
export function samePieces(field: Pick<DocField, "shape">, one: string, two: string): boolean {
  const a = parts(field, one), b = parts(field, two);
  if (field.shape === "date" && [a, b].some((side) => ![...side].some((part) => YEAR.test(part)))) for (const side of [a, b]) for (const part of side) if (YEAR.test(part)) side.delete(part);
  return a.size > 0 && a.size === b.size && [...a].every((part) => b.has(part));
}
/**
 * AI 가 넘긴 날짜의 해 — 손님이 쓴 해나 지금 적힌 해가 아니면 손님 말로 되돌린다('내년' · 말하지 않았으면 비워 다가오는 날로). '내후년 · 2년 뒤'처럼 셈해야 하면 null(적지 않고 묻는다)
 */
export function groundedYear(value: string, written: string, recent: readonly string[]): string | null {
  const year = value.match(/(\d{4})\s*년\s*/);
  if (!year || [written, ...recent].some((line) => line.includes(year[1]!))) return value;
  const text = recent.join("\n");
  if (/후년|년\s*(?:뒤|후|있다가)/.test(text)) return null;
  return value.replace(year[0], text.includes("내년") ? "내년 " : text.includes("올해") ? "올해 " : "");
}
const PIECED = ["days", "date", "payday", "break", "weekday", "job", "text", "address"], WORDY = new Set(["job", "text", "address"]);
/** 글 조각이 손님 말에 있나 — '만들기'는 '만들고'에서도. 수로 시작하고 끝나는 조각은 더 긴 수의 일부가 아니어야 한다('3번지' ← '13번지') */
export function wordIn(part: string, line: string): boolean {
  const text = line.replace(/\s/g, ""), stem = part.length >= 3 && part.endsWith("기") ? part.slice(0, -1) : part;
  if (part.length < 2) return false;
  return new RegExp(`${/^\d/.test(stem) ? "(?<!\\d)" : ""}${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${/\d$/.test(stem) ? "(?!\\d)" : ""}`).test(text);
}
const TIMES = /(?:(?:오전|오후|아침|점심|저녁|밤|새벽)\s*)?\d{1,2}\s*(?::|시(?!\s*간))/, TIME = /((?:오전|오후|아침|점심|저녁|밤|새벽)\s*)?(\d{1,2}\s*(?::\s*\d{2}|시(?!\s*간)(?:\s*\d{1,2}\s*분|\s*반)?))/g;
/** 요일만('월·수·금·토') · 시각만('오후 2시부터 7시까지' · '7시까지') 넘긴 값에 적힌 값의 나머지를 붙인다 — 붙일 것이 없으면 그대로 */
export function wholeDays(field: Pick<DocField, "shape">, value: string, written: string): string {
  if (field.shape !== "days" || !value || !written) return value;
  const at = written.search(TIMES), days = daysIn(value), clocks = marks(value).clocks.length;
  if (at <= 0 || !daysIn(written).length || marks(written).clocks.length !== 2) return value;
  if (days.length && !clocks) return `${value.replace(/\s*(?:에|만|로|으로)$/, "")} ${written.slice(at)}`;
  if (days.length) return value;
  if (clocks === 2) return `${written.slice(0, at)}${value}`;
  const [one] = [...value.matchAll(TIME)], end = /까지/.test(value), start = /부터/.test(value);
  if (clocks !== 1 || !one || end === start) return value;
  let count = 0;
  return written.replace(TIME, (all, half: string | undefined) => (++count === (end ? 2 : 1) ? `${one[1] ?? half ?? ""}${one[2]}` : all));
}
/**
 * AI 가 고쳐 넘긴 값의 조각이 손님 말과 지금 적힌 값에 다 있나 — 그리고 손님이 정말 그 조각을 더하거나 뺐나('고마워요'에 요일이 바뀌지 않게).
 * recent: 이번 말부터 거슬러 본 말들. 지금 값을 그대로 되풀이한 말(계약서를 쓰게 한 첫 말)은 고치는 말이 아니다
 */
export function changeSaid(field: Pick<DocField, "shape">, value: string, written: string, recent: readonly string[], /** 바로 앞에 우리가 물은 값('1월 5일로 고칠까요?') — '6일이요'의 1월은 여기서 온다 */ offered = ""): boolean {
  if (!PIECED.includes(field.shape)) return false;
  const want = parts(field, value), now = parts(field, written), asked = parts(field, offered);
  if (!want.size || samePieces(field, value, written)) return false;
  return recent.some((line, index) => {
    const said = WORDY.has(field.shape) ? null : parts(field, line), has = (part: string) => (said ? said.has(part) : wordIn(part, line));
    // 우리가 물은 값에서 이어받는 것은 손님이 이번 말에 쓴 조각이 모두 그 값에 있을 때만('네 근데 6일로요'에 '5일'은 아니다)
    const follows = index === 0 && asked.size > 0 && said !== null && said.size > 0 && [...said].every((part) => want.has(part));
    if (![...want].every((part) => now.has(part) || has(part) || (follows && asked.has(part)))) return false;
    if ([...want].some((part) => !now.has(part) && has(part))) return true;
    return [...now].some((part) => !want.has(part) && has(part)) && (index === 0 || ![...now].every(has));
  });
}
/** 적힌 값의 한 조각뿐인 값('7시까지') — 이것으로 덮으면 요일이 사라진다 */
export function onlyPiece(field: Pick<DocField, "shape">, value: string, written: string): boolean {
  if (field.shape !== "days" || !written) return false;
  return (daysIn(written).length > 0 && !daysIn(value).length) || marks(value).clocks.length < Math.min(2, marks(written).clocks.length);
}
/** 값을 바꾸는 이야기일 수 있는 말인가 */
export const mayChange = (line: string): boolean => CHANGE.test(line);
/** 뜻이 다른 값인가 — 같은 값을 달리 쓴 것('14시~18시')이면 아니다. 하는 일은 새로 붙은 말이 이번 말에 나올 때만('서빙 업무'는 '서빙'과 같다) */
export function otherValue(field: Pick<DocField, "shape">, value: string, written: string, latest: string): boolean {
  if (field.shape === "job") { const fresh = (value.match(/[가-힣A-Za-z]{2,}/g) ?? []).filter((word) => !written.includes(word)); return fresh.some((word) => latest.includes(word.slice(0, 2))); }
  // 터무니없는 금액(적힌 것의 절반 아래 · 두 배 위 — '10일'의 10원)은 견줄 값이 아니다
  if (field.shape === "money") { const [now] = numbersIn(written), [told] = numbersIn(value); return now !== undefined && told !== undefined && told !== now && told * 2 >= now && told <= now * 2; }
  if (!PIECED.includes(field.shape)) return false;
  return parts(field, value).size > 0 && !samePieces(field, value, written);
}
