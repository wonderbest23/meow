/*
 * 손님 글의 문장 · 목록 줄 — 한 곳.
 * 2026-12-20 월 돌아보기 답: 셋째 항목 '단체 주문은 …로 정리돼요. 한 번에 큰 매출이 생겨요.'에서 거름이 첫 문장을 빼자 '3. 한 번에 큰 매출이 생겨요.'라는 조각이 남았다.
 *   거름마다 같은 문장 나누기를 따로 복사해 썼고, 그 나누기는 번호 '3.' 뒤에서도 끊어 번호를 한 '문장'으로 떼어 냈다(항목 문장이 다 빠지면 '3.'만 홀로,
 *   글머리표 '- '는 첫 문장에 붙어 함께 사라지고, 항목 한 줄이 빠지면 번호가 비었다). 목록 꼴도 세 곳에 서로 다르게 있었다.
 * 규칙: 문장을 덜 때 목록 줄(번호 · 글머리표)은 한 덩어리 — 통째로 덜거나 그대로 두고 조각 · 표시만 남은 줄을 남기지 않는다. 번호 줄을 덜면 같은 목록의 뒤 번호를 당긴다.
 *   문장 나누기 · 목록 꼴은 이 파일에만 둔다. 규칙 시험: scripts/rule-numbered-items-own-line.test.ts 5 · 6 · 7
 */

/** 목록 표시 꼴(정규식 조각) — 번호(1. · 1)) · 글머리표(- · * · • · ·) */
export const LIST_MARK_SOURCE = "(?:\\d{1,2}[.)]|[-*•·])";
/** 목록 줄의 머리 — [1] 들여쓰기 [2] 표시와 뒤 빈칸 [3] 번호(번호 목록일 때) [4] 번호 뒤 부호(. 또는 )) */
export const LIST_MARK = /^([ \t]*)((?:(\d{1,2})([.)])|[-*•·])[ \t]+)(?=\S)/;
/** 줄 첫머리가 목록 표시인가 */
export const isListLine = (line: string): boolean => LIST_MARK.test(line);
/** 글이 목록 표시로 시작하는가 — 뒤 글이 아직 오지 않았어도('12. ' — 흘러나오는 중인 말풍선 가르기 · lib/talk/bubbles.ts) */
export const startsList = (text: string): boolean => new RegExp(`^\\s*${LIST_MARK_SOURCE}\\s+`).test(text);
/** 글 속 줄 첫머리 목록 표시(여러 줄 글 — 문단 안 목록이 시작하는 자리 찾기) */
export const LIST_LINE_IN = new RegExp(`^[ \\t]*${LIST_MARK_SOURCE}[ \\t]+\\S`, "m");
/** 목록 줄의 표시를 뗀 본문 — 목록 줄이 아니면 줄 그대로(앞뒤 빈칸만 뺀다) */
export const listBody = (line: string): string => line.replace(LIST_MARK, "").trim();

/**
 * 한 줄 안에 붙은 번호 항목('…요. 1. A. 2. B.')의 번호 자리 — 줄 첫머리이거나 문장 끝(. ? ! : 또는 닫는 괄호 — 그 앞 글자가 숫자 · 쉼표 · 마침표가 아님) 뒤 빈칸 다음의 'N. '.
 * [1] 번호. 옮기는 쪽은 lib/talk/list-items.ts numberedItemsOnOwnLines
 */
export const INLINE_ITEM = /(?:(?<=^|\n)[ \t]*|(?<=[^\d\s,.][.!?。:)）])[ \t]+)(\d{1,2})\.(?=[ \t]+\S)/g;

/** 문장 끝 — . ! ? 。 뒤 빈칸. 숫자 뒤 마침표(목록 번호 '3.' · 소수 · 날짜 '2026. 12.')는 끝이 아니다 */
const SENTENCE_BREAK = /(?<=[^\d\s][.!?。])\s+/;
/** 글을 문장으로 — 앞뒤 빈칸을 뺀 문장들(빈 것은 뺀다) */
export const sentencesOf = (text: string): string[] => text.trim().split(SENTENCE_BREAK).map((sentence) => sentence.trim()).filter(Boolean);

type LineInfo = { /** 목록 줄인가 */ list: boolean; /** 줄 그대로 */ line: string };
/**
 * 문장 고치기 · 덜기 — 한 곳. edit 는 한 줄의 문장들(목록 줄이면 표시를 뗀 본문의 문장들)을 받아 같은 길이의 배열을 돌려준다: 그대로 · 고친 문장 · ""(뺀다).
 *   보통 줄: 남은 문장을 빈칸으로 잇고 앞 들여쓰기는 그대로, 다 빠지면 줄째 뺀다.
 *   목록 줄(항목 하나가 한 덩어리): 한 문장이라도 빠지면 줄째 뺀다(조각 · 표시만 남기지 않는다). 빠진 것 없이 고치기만 했으면 표시는 그대로 두고 본문만 고친다.
 *     items: "replace" — 걸린 항목을 고친 문장(표의 사실 한 줄 등)만으로 바꾸고 표시 · 번호는 지킨다(고친 문장이 없으면 줄째 뺀다).
 *     items: "move" — 문장을 덜지 않고 다른 자리로 옮기는 거름(같은 말풍선의 출처 문장 합치기)만: 항목의 남은 문장은 표시와 함께 두고, 다 옮겨져 비면 줄째 뺀다.
 *   번호 줄을 빼면 같은 목록(같은 들여쓰기 · 같은 부호 · 1씩 이어지던 번호)의 남은 줄 번호를 처음 번호부터 다시 잇는다.
 *   바뀐 것이 없으면 같은 글. 바뀌었으면 빈 줄 셋 이상은 둘로, 앞뒤 빈칸은 뺀다.
 */
export function editSentences(text: string, edit: (sentences: string[], line: LineInfo) => string[], options: { items?: "drop" | "replace" | "move" } = {}): string {
  if (!text) return text;
  type Row = { line: string | null; lead: string; closer: string; number: number | null; run: number };
  let changed = false, run = 0;
  const open = new Map<string, { run: number; next: number }>();
  const rows: Row[] = text.split("\n").map((line) => {
    const mark = LIST_MARK.exec(line);
    // 번호 목록 묶음 — 같은 들여쓰기 · 같은 부호에서 번호가 1씩 이어지면 한 묶음
    let row: Row = { line, lead: mark?.[1] ?? "", closer: mark?.[4] ?? "", number: mark?.[3] ? Number(mark[3]) : null, run: -1 };
    if (row.number !== null) {
      const key = `${row.lead}${row.closer}`, at = open.get(key);
      const id = at && at.next === row.number ? at.run : ++run;
      open.set(key, { run: id, next: row.number + 1 });
      row = { ...row, run: id };
    }
    if (!line.trim()) return row;
    const body = mark ? line.slice(mark[0].length) : line.trim();
    const sentences = sentencesOf(body);
    const out = edit(sentences, { list: Boolean(mark), line });
    if (out.length === sentences.length && out.every((sentence, index) => sentence === sentences[index])) return row;
    changed = true;
    if (!mark) {
      const kept = out.filter(Boolean);
      return { ...row, line: kept.length ? `${line.match(/^\s*/)?.[0] ?? ""}${kept.join(" ")}` : null };
    }
    const dropped = out.some((sentence) => !sentence);
    if (options.items === "move") { const kept = out.filter(Boolean); return { ...row, line: kept.length ? `${mark[0]}${kept.join(" ")}` : null }; }
    if (options.items === "replace") {
      const replaced = out.filter((sentence, index) => sentence && sentence !== sentences[index]);
      if (dropped || replaced.length) return { ...row, line: replaced.length ? `${mark[0]}${replaced.join(" ")}` : null };
    }
    return { ...row, line: dropped ? null : `${mark[0]}${out.join(" ")}` };
  });
  if (!changed) return text;
  // 빠진 번호 줄이 있는 묶음은 남은 줄 번호를 처음 번호부터 다시 잇는다
  const starts = new Map<number, number>(), counts = new Map<number, number>();
  for (const row of rows) if (row.run >= 0 && !starts.has(row.run)) starts.set(row.run, row.number!);
  const lines = rows.flatMap((row) => {
    if (row.line === null) return [];
    if (row.run < 0) return [row.line];
    const seen = counts.get(row.run) ?? 0;
    counts.set(row.run, seen + 1);
    const want = starts.get(row.run)! + seen;
    return [want === row.number ? row.line : row.line.replace(LIST_MARK, (_whole, lead: string, marker: string) => `${lead}${marker.replace(/^\d{1,2}/, String(want))}`)];
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
}

/** 고른 문장을 뺀다(목록 줄은 통째로) — drop 은 문장마다 차례대로 불린다 */
export const dropSentences = (text: string, drop: (sentence: string, line: LineInfo) => boolean): string =>
  editSentences(text, (sentences, line) => sentences.map((sentence) => (drop(sentence, line) ? "" : sentence)));

/** 문장마다 고친다(목록 표시는 그대로 두고 본문 문장만) — fn 이 ""을 돌려주면 그 문장을 뺀다(목록 줄이면 줄째) */
export const mapSentences = (text: string, fn: (sentence: string, line: LineInfo) => string): string =>
  editSentences(text, (sentences, line) => sentences.map((sentence) => fn(sentence, line)));
