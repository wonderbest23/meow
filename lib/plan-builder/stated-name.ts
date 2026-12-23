import raw from "../../data/talk/stated-name.json";

/*
 * 손님이 사업을 시작하는 말에서 댄 가게 · 업체 · 상호 이름을 코드가 읽는다 — 표현 틀은 표 한 곳(data/talk/stated-name.json · 까닭과 사례는 표의 about).
 *   statedBusinessName  이름을 분명히 댔으면 그 이름, 아니면 null.
 *     읽은 이름은 확정 이름이 된다(뒤에 아무도 덮지 않고 가게 이름 물음도 꺼진다) — 그래서 틀리게 읽느니 안 읽는다.
 *     '아닌 말 목록'을 두지 않고 확정하는 틀을 하나로 좁혔다. 따옴표가 있어야 하고(어디까지가 이름인지 손님이 그어 준 것만), 문장이 그 틀로 끝나야 한다.
 *     틀 — [앞말] [우리 · 저희 · 제] 이름표 [토] 따옴표 + 맺는 말로 문장 끝
 *            가게 이름은 '꽃담'이에요 · 상호: "꽃담" · 우리 가게 이름은 '달콤공방'으로 정했어요 · 회사 이름을 「하루」라고 지었어요
 *     이름표 없이 "'꽃담'이라는 가게를 열려고 해요"로 댄 말은 읽지 않는다 — 같은 틀이 지금 하고 있는 가게도 말한다
 *            ("지금 '꽃담'이라는 가게를 하고 있어요. 새로 반찬가게를 내려고 해요" → 새 사업 이름이 '꽃담'으로 확정됐다 · 2026-12-24 두 번째 독립 대조)
 *     읽지 않는 말(틀 밖이라 저절로)
 *            따옴표 없음        가게 이름은 정하는 중이에요 · 상호는 개인사업자예요 · 가게 이름은 민수네 떡볶이예요(어디까지가 이름인지 모른다)
 *            맨 '이름'          이름은 '김민수'입니다
 *            이름표 앞의 말      친구 가게 이름은 '꽃담'이에요 · 이전 회사 이름은 …
 *            맺는 틀 밖의 말     '꽃담'은 안 돼요 · '꽃담'이었는데 바꿀 거예요 · '꽃'이 들어가면 · '꽃담', '꽃길' 중에 · '꽃담'이에요 근데 …
 *            이름표 없음        '꽃담'이라는 가게를 열려고 해요 · '성심당'이라는 가게에서 일했어요 · 언니가 '꽃담'이라는 가게를 해요
 *            물음               가게 이름은 '꽃담'이 어떨까요?
 *     글 전체 — 이름표가 든 문장은 모두 같은 이름으로 읽혀야 한다(하나라도 못 읽으면 · 읽은 이름이 둘이면 읽지 않는다).
 *                따옴표 친 말이 글 어디에든 그 이름 말고 또 있으면 읽지 않는다(가게 이름은 '꽃담'이에요. 아니다 '꽃길'로 할게요 — 어느 쪽인지 모른다).
 *     이름 값 — 따옴표 안 글자 그대로(자르지 않는다). 빈 값 · 글자 없는 값 · 40자 넘는 값 · 꺾쇠가 든 값 · 번호는 읽지 않는다(직접 정하는 길 action "name" 과 같은 40자).
 *   withoutProcedure    절차 말('새 사업으로 시작할게요')을 뺀 글 — 통째로 절차 말인 문장, 그리고 문장 맨 앞의 절차 말(쉼표 · 부호 없이 사업 이야기가 이어질 때 그 앞만)
 *   statedNamePhrase    이름을 댄 구절과 그 구절을 뺀 글 — 업종을 찾는 쪽(intake-estimate)이 이름 속 낱말에 끌려가지 않게 쓴다
 * 사업 낱말(업종 이름)은 여기에도 표에도 없다. 쓰는 곳: lib/plan-builder/intake-service.ts(start) · intake-core.ts(draftNameFromIdea) · intake-estimate.ts(estimateIntake)
 * 규칙 시험: scripts/rule-stated-business-name.test.ts
 */
const TABLE = raw as {
  owners: string[]; labels: string[]; standalone: string[]; leadIns: string[]; possessors: string[]; fillers: string[]; particles: string[]; quotes: string[][];
  copulas: string[]; markers: string[]; verbs: string[];
  notNames: string[]; unsafe: string[]; nameMax: number; procedure: string[]; procedureLead: string[];
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const any = (words: readonly string[]) => [...words].sort((a, b) => b.length - a.length).map((word) => escape(word).replace(/ /g, "\\s*")).join("|");
const CLOSE = new Map(TABLE.quotes.map((pair) => [pair[0]!, pair[1]!] as const));
/** 이름표 — 가게 이름 · 업체명 · 상호 …(맨 '이름'은 이름표가 아니다) */
const LABEL = new RegExp(`(?:${any(TABLE.owners)})\\s*(?:${any(TABLE.labels)})|${any(TABLE.standalone)}`, "g");
/** 이름표 앞에 올 수 있는 말 — 없거나, 앞말(그리고 · 참고로)이거나, 우리 · 저희 · 제. 그 밖의 말(친구 · 옆 · 이전)이 있으면 내 가게 이름이 아니다 */
const BEFORE_LABEL = new RegExp(`^(?:(?:${any(TABLE.leadIns)})[\\s,]+)?(?:(?:${any(TABLE.possessors)})\\s+)?$`);
/** 이름표와 따옴표 사이 — 토 하나 · 꾸밈말 하나까지 */
const BEFORE_QUOTE = new RegExp(`^\\s*(?:${any(TABLE.particles)})?\\s*(?:(?:${any(TABLE.fillers)})\\s+)?`);
/** 따옴표 뒤 — 맺는 말(이에요 · 입니다) 또는 (이)라고 · (으)로 + 지었어요 · 정했어요 · 할게요 …, 그리고 문장 끝. 아무 말 없이 끝나도 된다(상호: '꽃담') */
const CLOSING = new RegExp(`^(?:(?:${any(TABLE.copulas)})|(?:${any(TABLE.markers)})\\s*(?:${any(TABLE.verbs)}))?\\s*$`);
const PROCEDURE = TABLE.procedure.map((source) => new RegExp(source)), PROCEDURE_LEAD = TABLE.procedureLead.map((source) => new RegExp(source));

const tidy = (value: string) => value.replace(/\s+/g, " ").trim();
/** 이름 값 — 따옴표 안 글자 그대로(빈칸만 고른다). 화면 · 저장에 안전하지 않거나 이름일 수 없는 값은 null */
function validName(value: string): string | null {
  const name = tidy(value);
  if (!name || !/[\p{L}\p{N}]/u.test(name) || TABLE.notNames.includes(name)) return null;
  if (Array.from(name).length > TABLE.nameMax || name.length > TABLE.nameMax || TABLE.unsafe.some((mark) => name.includes(mark))) return null;
  // 번호(전화 · 등록 번호)는 이름이 아니다
  if ((name.match(/\d/g) ?? []).length >= 7) return null;
  return name;
}

type Sentence = { start: number; end: number; body: string; asks: boolean };
/** 문장으로 나눈다 — 따옴표 안의 마침표에서는 끊지 않는다 */
function sentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  let start = 0, closing = "";
  const push = (end: number, next: number, asks: boolean) => { if (text.slice(start, end).trim()) out.push({ start, end: next, body: text.slice(start, end), asks }); start = next; };
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!;
    if (closing) { if (char === closing || char === "\n") closing = ""; if (char !== "\n") continue; }
    // 여는 따옴표 — 같은 줄 안에 닫는 따옴표가 있을 때만 따옴표로 본다(아포스트로피 하나로 글 끝까지 묶이지 않게)
    else if (CLOSE.has(char)) { const close = CLOSE.get(char)!, shut = text.indexOf(close, at + 1), line = text.indexOf("\n", at + 1); if (shut > at && (line < 0 || shut < line)) { closing = close; continue; } }
    if (/[.!?\n]/.test(char)) {
      let next = at + 1;
      while (next < text.length && /[.!?\s]/.test(text[next]!)) next++;
      push(at, next, text.slice(at, next).includes("?"));
      at = next - 1;
    }
  }
  push(text.length, text.length, false);
  return out;
}

/** 문장 안의 따옴표 구절들 — [여는 자리, 닫는 자리] */
function quoted(body: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let open = 0; open < body.length; open++) {
    const close = CLOSE.get(body[open]!), shut = close ? body.indexOf(close, open + 1) : -1;
    if (shut > open) { out.push([open, shut]); open = shut; }
  }
  return out;
}

type Read = { name: string; /** 이름을 댄 구절의 자리(글 전체 기준) */ start: number; end: number };
/** 한 문장을 읽는다 — labeled: 따옴표 밖에 이름표가 있다(이런 문장은 이름으로 읽혀야 글 전체가 읽힌다) · said: 그 문장의 따옴표 친 말들 */
function readSentence(sentence: Sentence): { labeled: boolean; found: Read | null; said: string[] } {
  const { body } = sentence, quotes = quoted(body);
  const labels = [...body.matchAll(LABEL)].filter((label) => !quotes.some(([open, shut]) => label.index! > open && label.index! < shut));
  const labeled = labels.length > 0, said = quotes.map(([open, shut]) => tidy(body.slice(open + 1, shut)));
  const label = labels[0];
  if (sentence.asks || !label) return { labeled, found: null, said };
  // 문장 전체가 '[앞말] [우리] 이름표 [토] 따옴표 맺는 말'
  const after = label.index! + label[0].length, valueAt = after + BEFORE_QUOTE.exec(body.slice(after))![0].length, quote = quotes.find(([open]) => open === valueAt);
  const name = quote && BEFORE_LABEL.test(body.slice(0, label.index!).trim() ? `${body.slice(0, label.index!).trim()} ` : "") && CLOSING.test(body.slice(quote[1] + 1)) ? validName(body.slice(quote[0] + 1, quote[1])) : null;
  // 이름 구절은 문장 전체다
  return { labeled, found: name ? { name, start: sentence.start, end: sentence.end } : null, said };
}

function read(text: string): Read | null {
  const reads: Read[] = [], quoted: string[] = [];
  for (const sentence of sentences(text)) {
    const { labeled, found, said } = readSentence(sentence);
    // 이름표가 든 문장인데 이름을 못 읽었다 — 그 글의 이름은 분명하지 않다
    if (labeled && !found) return null;
    if (found) reads.push(found);
    quoted.push(...said);
  }
  // 읽은 이름이 둘이면, 또는 따옴표 친 다른 말이 글 어디에든 있으면(이름표 문장 밖 포함) 어느 쪽인지 모른다
  return reads.length && reads.every((item) => item.name === reads[0]!.name) && quoted.every((value) => value === reads[0]!.name) ? reads[0]! : null;
}

/** 손님이 그 말에서 분명히 댄 가게 · 업체 · 상호 이름 — 없거나 확실하지 않으면 null */
export function statedBusinessName(text: string): string | null {
  return read(text)?.name ?? null;
}

/** 절차 말('새 사업으로 시작할게요')을 뺀 글 — 통째로 절차 말인 문장은 빼고, 문장 맨 앞의 절차 말은 그 앞만 뺀다. 남는 글이 없으면 그대로 */
export function withoutProcedure(text: string): string {
  const kept = sentences(text).map((sentence) => {
    const piece = text.slice(sentence.start, sentence.end), lead = piece.length - piece.trimStart().length, body = sentence.body.trim();
    if (PROCEDURE.some((pattern) => pattern.test(body))) return "";
    const head = PROCEDURE_LEAD.map((pattern) => pattern.exec(body)?.[0].length ?? 0).reduce((a, b) => Math.max(a, b), 0);
    return head ? piece.slice(lead + head) : piece;
  });
  const out = kept.join("").trim();
  return out || text;
}

/** 이름을 댄 구절(phrase)과 그 구절을 뺀 글(rest) — 이름을 대지 않았거나 남는 글이 없으면 null */
export function statedNamePhrase(text: string): { phrase: string; rest: string } | null {
  const found = read(text);
  if (!found) return null;
  const rest = `${text.slice(0, found.start)} ${text.slice(found.end)}`.replace(/^[\s.,!]+/, "").replace(/\s+/g, " ").trim();
  return rest ? { phrase: text.slice(found.start, found.end), rest } : null;
}
