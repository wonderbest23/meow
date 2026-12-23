import raw from "../../data/talk/stated-name.json";

/*
 * 손님이 사업을 시작하는 말에서 댄 가게 · 업체 · 상호 이름을 코드가 읽는다 — 표현 틀은 표 한 곳(data/talk/stated-name.json · 까닭과 사례는 표의 about).
 *   statedBusinessName  이름을 분명히 댔으면 그 이름, 아니면 null. 확실하지 않으면 읽지 않는다(잘못 확정한 이름이 못 읽은 이름보다 나쁘다)
 *     틀 ① 이름표 + 따옴표     가게 이름은 '꽃담'이에요 · 상호: "꽃담" · 이름은 '하루 수학 공부방'이에요
 *     틀 ② 이름표 + 맺는 말    업체 이름은 말끔 입주청소예요 · 상호는 꽃담이라고 지었어요 (받침과 맺는 말이 맞을 때만 · '영어로 지었어요' 같은 '(으)로'는 읽지 않는다)
 *     틀 ③ ○○(이)라는 가게     '꽃담'이라는 가게 · (문장 맨 앞일 때만) 숨 필라테스라는 가게
 *     읽지 않는 말             이름은 아직 못 정했어요 · '꽃담'으로 할까 고민 중이에요 · 제 이름은 김민수예요 · 가게 이름이 뭐가 좋을까요?
 *   withoutProcedure    사업 이야기가 아닌 절차 말만 있는 문장('새 사업으로 시작할게요')을 뺀 글 — 이름을 짓거나 업종을 찾을 때 절차 말의 낱말을 쓰지 않는다
 *   withoutStatedName   이름을 댄 구절을 뺀 글 — 가게 이름 속 낱말이 업종 찾기를 끌고 가지 않게(업종을 찾는 쪽이 '빼고도 찾을 수 있을 때만' 쓴다)
 * 사업 낱말(업종 이름)은 여기에도 표에도 없다. 쓰는 곳: lib/plan-builder/intake-service.ts(start) · intake-core.ts(draftNameFromIdea) · intake-estimate.ts(estimateIntake)
 * 규칙 시험: scripts/rule-stated-business-name.test.ts
 */
const TABLE = raw as {
  owners: string[]; labels: string[]; standalone: string[]; leadIns: string[]; fillers: string[]; particles: string[]; quotes: string[][];
  consonantEndings: string[]; vowelEndings: string[]; calledConsonant: string; calledVowel: string; undecided: string[]; notNames: string[]; notNameWords: string[]; roleParticles: string[]; innerParticles: string[];
  nameMax: number; plainNameMax: number; plainWordsMax: number; procedure: string[];
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const any = (words: readonly string[]) => [...words].sort((a, b) => b.length - a.length).map((word) => escape(word).replace(/ /g, "\\s*")).join("|");
const OPEN = TABLE.quotes.map(([open]) => open), CLOSE = new Map(TABLE.quotes.map((pair) => [pair[0]!, pair[1]!] as const));
const OWNED = `(?:${any(TABLE.owners)})\\s*(?:${any(TABLE.labels)})`, ALONE = any(TABLE.standalone), BARE = any(TABLE.labels.filter((label) => label.length > 1));
/** 이름표 — 가게 이름 · 업체명 · 상호 …(owned) 또는 맨 '이름'(bare) */
const LABEL = new RegExp(`(?<owned>${OWNED}|${ALONE})|(?<bare>${BARE})`, "g");
const PARTICLE = new RegExp(`^\\s*(?<particle>${any(TABLE.particles)})?\\s*(?:(?:${any(TABLE.fillers)})\\s+)?`);
const CALLED_NOUN = new RegExp(`^\\s*(?:${any(TABLE.owners)}|${ALONE}|${BARE})`);
const LEAD_IN = new RegExp(`^(?:(?:${any(TABLE.leadIns)})[\\s,]*)?$`);
const PROCEDURE = TABLE.procedure.map((source) => new RegExp(source));
const ENDINGS = (list: readonly string[]) => [...list].sort((a, b) => b.length - a.length).map((ending) => new RegExp(`^${escape(ending).replace(/ /g, "\\s*")}(?=$|[\\s,])`));
const CONSONANT = ENDINGS(TABLE.consonantEndings), VOWEL = ENDINGS(TABLE.vowelEndings);
/** 이름 낱말에 붙으면 이름이 아니라 문장 성분인 토 — 곳 · 사람 · 범위('분당에서 꽃담이라는 가게'의 '분당에서') */
const ROLE_WORD = new RegExp(`(?:${any(TABLE.roleParticles)})$`);
/** 따옴표 없는 이름의 앞 낱말에 붙으면 이름 밖의 말인 토('분당에 꽃담' · '저는 꽃담') — 마지막 낱말은 보지 않는다 */
const INNER_PARTICLE = new RegExp(`(?:${any(TABLE.innerParticles)})$`);

/** 끝 글자의 받침 — 한글이 아니면(숫자 · 영문) null: 어느 맺는 말이든 붙을 수 있다 */
function finalConsonant(text: string): boolean | null {
  const code = text.charCodeAt(text.length - 1);
  return code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : null;
}
const undecided = (text: string) => { const flat = text.replace(/\s+/g, " "); return TABLE.undecided.some((word) => flat.includes(word)); };

function validName(value: string, plain: boolean, strict = false): string | null {
  const name = value.replace(/\s+/g, " ").trim();
  if (!name || !/[가-힣a-z0-9]/i.test(name) || TABLE.notNames.includes(name)) return null;
  if (Array.from(name).length > (plain ? TABLE.plainNameMax : TABLE.nameMax)) return null;
  // 번호(전화 · 등록 번호)는 이름이 아니다
  if ((name.match(/\d/g) ?? []).length >= 7) return null;
  const words = name.split(" ");
  if (plain && (words.length > TABLE.plainWordsMax || words.some((word) => ROLE_WORD.test(word) || TABLE.notNameWords.includes(word)) || undecided(name))) return null;
  if (plain && strict && words.slice(0, -1).some((word) => INNER_PARTICLE.test(word))) return null;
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

/** 맺는 말을 읽는다 — rest 가 '○○ + 맺는 말'이면 이름과 맺는 말 끝 자리. 받침과 맺는 말이 맞아야 한다('꽃담이에요' · '아이스24예요') */
function beforeEnding(rest: string): { name: string; end: number } | null {
  for (let at = 1; at < rest.length; at++) {
    const head = rest.slice(0, at), tail = rest.slice(at), final = finalConsonant(head.trimEnd());
    if (/\s$/.test(head)) continue;
    for (const [list, fits] of [[CONSONANT, final !== false], [VOWEL, final !== true]] as const) {
      if (!fits) continue;
      const hit = list.map((pattern) => pattern.exec(tail)).find(Boolean);
      if (hit) return { name: head, end: at + hit[0].length };
    }
  }
  return null;
}
/** 따옴표 이름 뒤에 바로 붙은 맺는 말의 길이('…'이에요 · '…'이고) — 없으면 0 */
const endingLength = (tail: string) => [...CONSONANT, ...VOWEL].map((pattern) => pattern.exec(tail)?.[0].length ?? 0).reduce((a, b) => Math.max(a, b), 0);

type Read = { name: string; /** 이름을 댄 구절의 자리(글 전체 기준) */ start: number; end: number };

function readSentence(sentence: Sentence): Read | null {
  const { body } = sentence;
  if (sentence.asks) return null;
  const at = (from: number, to: number, name: string): Read => ({ name, start: sentence.start + from, end: sentence.start + to });
  // 틀 ① ② — 이름표 뒤
  for (const label of body.matchAll(LABEL)) {
    const from = label.index!, after = from + label[0].length;
    // 맨 '이름'은 문장 맨 앞일 때만 — '제 이름은 …' · '강아지 이름은 …'은 가게 이름이 아니다
    if (label.groups?.bare && !LEAD_IN.test(body.slice(0, from).trim())) continue;
    const lead = PARTICLE.exec(body.slice(after))!, particle = lead.groups?.particle ?? "", valueAt = after + lead[0].length, rest = body.slice(valueAt);
    const close = CLOSE.get(rest[0] ?? "");
    if (close) {
      const shut = rest.indexOf(close, 1);
      if (shut < 0) continue;
      const name = validName(rest.slice(1, shut), false), tail = rest.slice(shut + 1);
      if (!name || undecided(tail)) return null;
      return at(from, valueAt + shut + 1 + endingLength(tail), name);
    }
    if (!particle || !rest.trim()) continue;
    if (undecided(rest)) return null;
    const clause = rest.split(",")[0]!, ended = beforeEnding(clause);
    const plain = ended ?? ([":", "="].includes(particle) ? { name: clause, end: clause.length } : null);
    const name = plain && validName(plain.name, true);
    if (name) return at(from, valueAt + plain.end, name);
  }
  // 틀 ③ — 따옴표 + (이)라는 + 가게 · 이름 · 상호
  for (let open = 0; open < body.length; open++) {
    const close = CLOSE.get(body[open]!);
    if (!close) continue;
    const shut = body.indexOf(close, open + 1);
    if (shut < 0) continue;
    const called = new RegExp(`^(?:${escape(TABLE.calledConsonant)}|${escape(TABLE.calledVowel)})`).exec(body.slice(shut + 1));
    const tail = called ? body.slice(shut + 1 + called[0].length) : "", noun = called ? CALLED_NOUN.exec(tail) : null;
    if (noun) {
      const name = validName(body.slice(open + 1, shut), false);
      if (!name || undecided(tail)) return null;
      return at(open, shut + 1 + called![0].length + noun[0].length, name);
    }
    open = shut;
  }
  // 틀 ③ 따옴표 없이 — 문장 맨 앞의 '○○(이)라는 가게'만(어디부터가 이름인지 분명할 때)
  for (const [word, wantsConsonant] of [[TABLE.calledConsonant, true], [TABLE.calledVowel, false]] as const) {
    for (let from = body.indexOf(word); from > 0; from = body.indexOf(word, from + 1)) {
      const head = body.slice(0, from), tail = body.slice(from + word.length), noun = CALLED_NOUN.exec(tail), final = finalConsonant(head);
      if (!noun || /\s$/.test(head) || (final !== null && final !== wantsConsonant)) continue;
      const lead = head.length - head.trimStart().length, name = validName(head, true, true);
      if (!name || OPEN.some((quote) => head.includes(quote)) || undecided(tail)) continue;
      return at(lead, from + word.length + noun[0].length, name);
    }
  }
  return null;
}

function read(text: string): Read | null {
  for (const sentence of sentences(text)) { const found = readSentence(sentence); if (found) return found; }
  return null;
}

/** 손님이 그 말에서 분명히 댄 가게 · 업체 · 상호 이름 — 없거나 확실하지 않으면 null */
export function statedBusinessName(text: string): string | null {
  return read(text)?.name ?? null;
}

/** 절차 말만 있는 문장('새 사업으로 시작할게요')을 뺀 글 — 남는 글이 없으면 그대로 */
export function withoutProcedure(text: string): string {
  const kept = sentences(text).filter((sentence) => !PROCEDURE.some((pattern) => pattern.test(sentence.body.trim())));
  const out = kept.map((sentence) => text.slice(sentence.start, sentence.end)).join("").trim();
  return out || text;
}

/** 이름을 댄 구절을 뺀 글 — 이름을 대지 않았거나 남는 글이 없으면 그대로 */
export function withoutStatedName(text: string): string {
  const found = read(text);
  if (!found) return text;
  const out = `${text.slice(0, found.start)} ${text.slice(found.end)}`.replace(/^[\s.,!]+/, "").replace(/\s+/g, " ").trim();
  return out || text;
}
