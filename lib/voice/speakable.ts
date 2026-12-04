/*
 * AI 가 쓴 글을 소리 내어 읽기 좋은 문장으로 — 화면에 보이는 글은 그대로 두고, 읽는 말만 따로 만든다.
 *   읽지 않는 것   서식 기호(# * _ ` ~ > |) · 링크 주소 · 그림 · 표 줄 · 코드 블록 · HTML 태그
 *   읽지 않는 번호 주민등록번호 · 카드 번호 · 전화번호 모양 — 번호 대신 "화면에 적힌 번호"라고 읽는다(금고 · 본인 정보는 소리로 새지 않는다)
 *   흘려보내기     글 조각이 오는 대로 문장이 끝날 때마다 내보낸다(createSpeechCutter) — 답이 다 오기 전에 첫 문장부터 말한다
 * 카드 · 보기 칩은 글이 아니라 따로 오는 조각이므로 여기까지 오지 않는다(lib/voice/reply.ts 가 글 조각만 넘긴다).
 * 규칙 시험: scripts/voice-core.test.ts (f)
 */
export const SPOKEN_INSTEAD_OF_NUMBER = "화면에 적힌 번호";

/** 주민등록번호 · 외국인등록번호 모양: 6자리 + 성별 자리(1~8) + 6자리 */
const RESIDENT = /(?<!\d)\d{6}\s*[-–]?\s*[1-8]\d{6}(?!\d)/g;
/** 카드 번호 모양: 13~19자리 숫자(띄어 · 줄표로 적은 것 포함) — 읽는 말에서는 검증 없이 모두 가린다 */
const CARD = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g;
/** 전화번호 모양: 010-1234-5678 · 02-123-4567 · +82 10 1234 5678 · 1588-1234 */
const PHONE = /(?<![\d.,])(?:\+82[-. ]?\d{1,2}|0\d{1,2})[-. )]{0,2}\d{3,4}[-. ]?\d{4}(?!\d)|(?<![\d.,-])1[5-8]\d{2}-\d{4}(?!\d)/g;

export function hideNumbers(text: string): string {
  return text.replace(CARD, SPOKEN_INSTEAD_OF_NUMBER).replace(RESIDENT, SPOKEN_INSTEAD_OF_NUMBER).replace(PHONE, SPOKEN_INSTEAD_OF_NUMBER);
}

const LINE_PREFIX = /^\s*(?:>\s?)*(?:#{1,6}\s+|[-*+•]\s+|\d{1,2}[.)]\s+)?/;
const FENCE = /^\s*(?:```|~~~)/;
const TABLE_ROW = /^\s*\|/;
const RULE = /^\s*(?:[-*_]\s*){3,}$/;

/** 문장 하나(또는 한 줄)를 읽는 말로. 읽을 것이 없으면 빈 글 */
export function speakable(text: string): string {
  const spoken = hideNumbers(text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/(?:https?:\/\/|www\.)[^\s)>\]]+/gi, " ")
    .replace(LINE_PREFIX, ""))
    .replace(/[*_`~]+/g, "")
    .replace(/[#|>\\]+/g, " ")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .trim();
  return /[\p{L}\p{N}]/u.test(spoken) ? spoken : "";
}

/** 문장 끝 — 마침표(숫자 뒤 마침표는 소수점 · 날짜 · 목록 번호일 수 있어 끊지 않는다) · 느낌표 · 물음표 뒤 빈칸 */
const SENTENCE_END = /(?:(?<!\d)\.|[!?…。])+["'”’)\]]*\s+/g;
const LONG = 160;

function cut(prose: string): { done: string[]; rest: string } {
  const done: string[] = [];
  let from = 0;
  for (const match of prose.matchAll(SENTENCE_END)) { const end = match.index + match[0].length; done.push(prose.slice(from, end)); from = end; }
  let rest = prose.slice(from);
  // 끝이 안 보이는 긴 글은 빈칸에서 끊는다(숫자 사이 빈칸은 번호일 수 있어 끊지 않는다)
  while (rest.length > LONG) {
    let at = -1;
    for (let i = LONG; i > 20; i--) if (rest[i] === " " && !(/\d/.test(rest[i - 1] ?? "") && /\d/.test(rest[i + 1] ?? ""))) { at = i; break; }
    if (at < 0) break;
    done.push(rest.slice(0, at)); rest = rest.slice(at + 1);
  }
  return { done, rest };
}

/** 글 조각을 넣으면 다 된 문장(읽는 말)을 돌려준다. 끝나면 flush 로 남은 글을 꺼낸다 */
export function createSpeechCutter() {
  let line = "", fenced = false;
  const say = (parts: string[]) => parts.map(speakable).filter(Boolean);
  /** 줄 하나가 다 왔을 때 — 코드 블록 · 표 · 가로줄은 읽지 않는다 */
  const wholeLine = (text: string): string[] => {
    if (FENCE.test(text)) { fenced = !fenced; return []; }
    if (fenced || TABLE_ROW.test(text) || RULE.test(text)) return [];
    const { done, rest } = cut(`${text.replace(LINE_PREFIX, "")} `);
    return say([...done, rest]);
  };
  return {
    push(chunk: string): string[] {
      line += chunk;
      const out: string[] = [];
      for (let at = line.indexOf("\n"); at >= 0; at = line.indexOf("\n")) { out.push(...wholeLine(line.slice(0, at))); line = line.slice(at + 1); }
      // 아직 끝나지 않은 줄 — 표 · 코드 · 목록 머리일 수 있으면(기호로 시작) 줄이 끝날 때까지 기다린다
      if (fenced || /^\s*(?:[|`~#>*+•-]|\d+[.)]?\s?$|$)/.test(line)) return out;
      const { done, rest } = cut(line);
      if (done.length) { out.push(...say(done)); line = rest; }
      return out;
    },
    flush(): string[] { const rest = line; line = ""; return rest ? wholeLine(rest) : []; },
  };
}

/** 글 전체를 읽는 문장들로 */
export function speakableSentences(text: string): string[] {
  const cutter = createSpeechCutter();
  return [...cutter.push(text), ...cutter.flush()];
}
