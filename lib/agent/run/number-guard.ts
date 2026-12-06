/*
 * 숫자 대조 — 맡긴 일의 답(맺음 글 · 결과 표)에 나가는 숫자는 그 일에서 엔진이 실제로 읽은 화면 글에 그대로 있어야 한다.
 * (2026-12-06 운영 실제 AI 시험: 환율 답에 화면 어디에도 없는 '전일 대비 28.9원(-2.14%)'이 섞였다 — 같은 화면의 다른 값은 맞았다.)
 * 계획서의 인용 지킴이(lib/plan-builder/quote-guard.ts)와 같은 꼴: 판정은 코드가 한다(AI 에게 다시 묻지 않는다).
 *   같은 수   자릿수 쉼표 · 띄어쓰기 · 전각 숫자 · 앞자리 0 · 소수 끝 0 은 가리지 않는다. 3만 1천 = 31,000 · 저녁 7시 = 19:00 · 2026.12.06 의 12 · 6. 부호는 보지 않는다(▲▼ · '하락' 같은 말로 쓴다)
 *   모든 수   단위가 붙은 수 · 퍼센트 · 날짜 · 시각 · 금액 — 숫자가 든 것은 다 본다
 *   계산      화면에 없는 수는 그 줄에 COMPUTED_MARK('(계산)')가 적힌 경우만 지난다(합계 · 차이 — 두뇌 지시문이 그렇게 적게 한다)
 *   줄        글을 줄(문장 · 쉼표 · 가운뎃점 · 줄바꿈)로 나눠 확인 못 한 숫자가 든 줄만 뺀다. 뺀 줄이 있으면 끝에 한 마디(UNCHECKED_NOTE)
 * 화면 글은 남기지 않는다 — 일이 도는 동안 메모리에 숫자 열쇠만 모아 대조하고, 일 기록에는 뺀 줄 수만 남긴다
 * (로그인한 화면의 잔액 · 전화 · 계좌 번호도 숫자다 — 숫자만 남겨도 개인 정보다).
 * 이 파일은 아무것도 가져오지 않는다(작업 서버 · 웹 어디서 불러도 같다). 규칙 시험: scripts/work-number-guard.test.ts
 */

/** 이 표시가 있는 줄의 숫자는 화면에 없어도 지난다 — 두뇌가 직접 셈한 수 */
export const COMPUTED_MARK = "(계산)";
/** 확인 못 한 숫자가 든 줄을 뺐을 때 끝에 붙는 한 마디(숫자 없음) */
export const UNCHECKED_NOTE = "화면에서 확인하지 못한 숫자는 뺐어요.";
/** 한 일에서 모으는 숫자 열쇠의 상한 — 넘으면 더 모으지 않는다(그 뒤 숫자는 확인 못 함 쪽으로 — 틀린 수가 나가는 쪽이 아니다) */
export const NUMBER_BOOK_MAX = 20_000;

/** 숫자 낱말 — 세 자리 묶음(쉼표 · 띄어쓰기)은 한 수로 */
const NUMBER = /\d{1,3}(?:[,   ]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;
/** 한글 자리 낱말 — 3만 1천 · 5천만 · 1.5억 */
const HANGUL_CHAIN = /(?:\d[\d,]*(?:\.\d+)?\s*(?:[천백십]?[조억만]|천)\s*)+(?:\d[\d,]*(?:\.\d+)?)?/g;
const HANGUL_PART = /(\d[\d,]*(?:\.\d+)?)\s*((?:[천백십]?[조억만]|천)?)/g;
/** 날짜 모양 — 연.월.일 · 월.일(앞뒤에 숫자 · 점이 붙지 않은 것) */
const DATE_LIKE = /(?<![\d.])(?:\d{2,4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./]\d{1,2})(?![\d.])/g;
const UNIT: Record<string, number> = { 십: 10, 백: 100, 천: 1_000, 만: 10_000, 억: 100_000_000, 조: 1_000_000_000_000 };

/** 숫자 낱말 하나 → 견줄 열쇠(쉼표 · 띄어쓰기 · 앞자리 0 · 소수 끝 0 을 뗀다) */
export function numberKey(raw: string): string {
  const plain = raw.normalize("NFKC").replace(/[,   ]/g, "");
  const [whole, frac = ""] = plain.split(".");
  const int = whole.replace(/^0+(?=\d)/, ""), dec = frac.replace(/0+$/, "");
  return dec ? `${int}.${dec}` : int;
}

/** 한글 자리 낱말의 값(31000 같은 열쇠) — 셀 수 없으면 null */
function chainKey(chain: string): string | null {
  let total = 0;
  for (const part of chain.matchAll(HANGUL_PART)) {
    const n = Number(part[1].replace(/,/g, ""));
    const unit = [...(part[2] ?? "")].reduce((product, ch) => product * (UNIT[ch] ?? 1), 1);
    total += n * unit;
  }
  const rounded = Math.round(total * 1000) / 1000;
  return Number.isFinite(rounded) && rounded > 0 && Number.isSafeInteger(Math.round(rounded)) ? numberKey(String(rounded)) : null;
}

type Token = { key: string; chain: string | null; clock: string | null };
/** 오후 · 저녁 · 밤 N시 → 24시각(N+12) — 화면이 19:00 이고 글이 '저녁 7시'여도 같은 시각 */
const PM_BEFORE = /(?:오후|저녁|밤)\s*$/u;
function clockKey(plain: string, at: number, raw: string): string | null {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 11 && PM_BEFORE.test(plain.slice(Math.max(0, at - 4), at)) && /^\s*시/u.test(plain.slice(at + raw.length)) ? String(n + 12) : null;
}
/** 글 속 숫자들 — 한글 자리 낱말 안의 숫자는 그 값(chain)도, 오후 N시는 24시각(clock)도 함께 */
function tokens(text: string): Token[] {
  const plain = text.normalize("NFKC");
  const chains: Array<{ from: number; to: number; key: string | null }> = [...plain.matchAll(HANGUL_CHAIN)].map((m) => ({ from: m.index ?? 0, to: (m.index ?? 0) + m[0].length, key: chainKey(m[0]) }));
  return [...plain.matchAll(NUMBER)].map((m) => {
    const at = m.index ?? 0;
    const chain = chains.find((c) => at >= c.from && at < c.to);
    return { key: numberKey(m[0]), chain: chain?.key ?? null, clock: clockKey(plain, at, m[0]) };
  });
}

/** 화면 글에서 모을 열쇠 — 숫자 낱말, 세 자리 묶음을 이룬 낱낱의 수, 한글 자리 낱말의 값 */
function knownKeys(text: string): string[] {
  const out: string[] = [];
  const plain = text.normalize("NFKC");
  for (const m of plain.matchAll(NUMBER)) {
    out.push(numberKey(m[0]));
    const clock = clockKey(plain, m.index ?? 0, m[0]);
    if (clock) out.push(clock);
    if (/[   ]/.test(m[0])) for (const part of m[0].split(/[   ]/)) out.push(numberKey(part));
  }
  for (const m of plain.matchAll(HANGUL_CHAIN)) { const key = chainKey(m[0]); if (key) out.push(key); }
  // 날짜 · 점으로 가른 짧은 수(2026.12.06 · 12.06 · 2026-12-06 · 12/06)는 소수로 읽히므로 마디마다도
  for (const m of plain.matchAll(DATE_LIKE)) for (const part of m[0].split(/[./-]/)) out.push(numberKey(part));
  return out;
}

export type NumberKnown = { has(key: string): boolean };

/** 한 일에서 엔진이 읽은 숫자 열쇠 — 글은 남기지 않고 열쇠만(메모리) */
export class NumberBook implements NumberKnown {
  private readonly keys = new Set<string>();
  constructor(private readonly max = NUMBER_BOOK_MAX) {}
  add(text: string | null | undefined): void {
    if (!text) return;
    for (const key of knownKeys(text)) { if (this.keys.size >= this.max) return; this.keys.add(key); }
  }
  has(key: string): boolean { return this.keys.has(key); }
  get size(): number { return this.keys.size; }
}

/** 이 글이 견줄 숫자 열쇠들 — 대화 쪽(결과 글을 아는 쪽)이 같은 책을 만든다 */
export function numberBookOf(...texts: Array<string | null | undefined>): NumberBook {
  const book = new NumberBook();
  for (const text of texts) book.add(text);
  return book;
}

/** 이 줄의 숫자가 모두 확인되는가 — 숫자가 없으면 그렇다. (계산) 표시가 있으면 지난다 */
export function lineGrounded(line: string, known: NumberKnown): boolean {
  if (line.includes(COMPUTED_MARK)) return true;
  return tokens(line).every((token) => known.has(token.key) || (token.chain !== null && known.has(token.chain)) || (token.clock !== null && known.has(token.clock)));
}

/** 결과 표(여러 칸으로 된 결과)의 글이 모두 확인되는가 — 칸마다 한 줄로 본다. 주소 · 그림 칸(url · image)은 숫자 대조가 아니다(상품 번호 — 받는 쪽이 https 만 거른다) */
export function valuesGrounded(value: unknown, known: NumberKnown, depth = 0): boolean {
  if (depth > 4) return false;
  if (typeof value === "string") return lineGrounded(value, known);
  if (typeof value === "number") return lineGrounded(String(value), known);
  if (Array.isArray(value)) return value.every((item) => valuesGrounded(item, known, depth + 1));
  if (value && typeof value === "object") return Object.entries(value).every(([key, item]) => key === "url" || key === "image" || valuesGrounded(item, known, depth + 1));
  return true;
}

/* 줄 나누기 — 문장 끝(. ! ? 뒤 띄어쓰기 · 글 끝) · 쉼표(뒤 띄어쓰기) · 가운뎃점(앞뒤 띄어쓰기) · 줄바꿈. 나눈 자리 글은 앞 줄에 붙여 둔다 */
const SPLIT = /([.!?。](?=\s|$)\s*|[,、;](?=\s)\s*|\s·\s|\n+)/u;
const SENTENCE_END = /[.!?。]/u;
/* 문장 가운데 줄을 이어 주던 맺음(…이고 · …했고)이 문장 끝이 되면 해요체로 — 한 표 */
const POLITE: ReadonlyArray<readonly [string, string]> = [["이었고", "이었어요"], ["였고", "였어요"], ["했으며", "했어요"], ["했고", "했어요"], ["됐고", "됐어요"], ["이며", "이에요"], ["이고", "이에요"], ["있고", "있어요"], ["없고", "없어요"], ["인데", "이에요"]];
const politeEnd = (body: string) => { const hit = POLITE.find(([from]) => body.endsWith(from)); return hit ? `${body.slice(0, -hit[0].length)}${hit[1]}` : body; };

/**
 * 확인 못 한 숫자가 든 줄을 뺀다. 남은 줄은 글자 그대로(문장 끝이 된 '…이고'만 해요체로), 뺀 줄이 있으면 note 면 끝에 UNCHECKED_NOTE.
 * dropped: 뺀 줄 수(일 기록에 남는 것은 이 수뿐)
 */
export function groundNumbers(text: string, known: NumberKnown, opts: { note?: boolean } = {}): { text: string; dropped: number } {
  const parts = text.split(SPLIT);
  const pieces: Array<{ body: string; sep: string }> = [];
  for (let i = 0; i < parts.length; i += 2) pieces.push({ body: parts[i] ?? "", sep: parts[i + 1] ?? "" });
  const kept: Array<{ body: string; sep: string }> = [];
  let dropped = 0;
  for (const piece of pieces) {
    if (!piece.body.trim() || lineGrounded(piece.body, known)) { kept.push({ ...piece }); continue; }
    dropped += 1;
    // 문장 끝을 가진 줄을 뺐으면 바로 앞 줄(같은 문장)이 문장 끝을 넘겨받는다
    const last = kept.at(-1);
    if (last && !SENTENCE_END.test(last.sep) && (SENTENCE_END.test(piece.sep) || !piece.sep)) { last.body = politeEnd(last.body.trimEnd()); last.sep = piece.sep || "."; }
  }
  if (!dropped) return { text, dropped: 0 };
  let out = kept.map((piece) => `${piece.body}${piece.sep}`).join("").trim();
  // 끝에 남은 쉼표 · 가운뎃점 → 문장 끝
  if (/[,、;·]$/u.test(out)) out = `${politeEnd(out.replace(/[\s,、;·]+$/u, ""))}.`;
  if (out && !/[.!?。)]$/u.test(out) && SENTENCE_END.test(text.trim().slice(-1))) out = `${politeEnd(out)}.`;
  const note = opts.note ?? true;
  return { text: note ? [out, UNCHECKED_NOTE].filter(Boolean).join(" ") : out, dropped };
}
