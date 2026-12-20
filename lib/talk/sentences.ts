/*
 * 손님 글의 문장 · 목록 줄 — 한 곳.
 * 2026-12-20 월 돌아보기 답: 셋째 항목 '단체 주문은 …로 정리돼요. 한 번에 큰 매출이 생겨요.'에서 거름이 첫 문장을 빼자 '3. 한 번에 큰 매출이 생겨요.'라는 조각이 남았다.
 *   거름마다 같은 문장 나누기를 따로 복사해 썼고, 그 나누기는 번호 '3.' 뒤에서도 끊어 번호를 한 '문장'으로 떼어 냈다(항목 문장이 다 빠지면 '3.'만 홀로,
 *   글머리표 '- '는 첫 문장에 붙어 함께 사라지고, 항목 한 줄이 빠지면 번호가 비었다). 목록 꼴도 세 곳에 서로 다르게 있었다.
 * 규칙: 문장을 덜 때 목록 항목(번호 · 글머리표 줄, 한 줄에 붙은 번호 항목)은 머리 문장이 기준 — 머리가 빠지면 항목째 덜고, 머리가 남으면 걸린 문장만 던다(2026-12-20 PR #961 대조:
 *   항목째 덜면 멀쩡한 서류 이름 · '한도는 7천만 원'까지 사라졌다). 조각 · 표시만 남은 줄을 남기지 않는다. 번호 항목을 덜면 같은 목록의 뒤 번호를 당긴다.
 *   하위 항목은 윗 항목의 몫 — 윗 항목이 빠지면 머리로 거르는 길(drop · replace)은 함께 빼고, 옮기는 길(move)은 그 자리로 올린다(앞 항목 밑에 붙어 번호가 겹치지 않는다).
 *   문장 나누기 · 목록 꼴은 이 파일에만 둔다. 규칙 시험: scripts/rule-list-item-head-kept.test.ts · scripts/rule-numbered-items-own-line.test.ts 5 · 6 · 7
 */

/** 목록 표시 꼴(정규식 조각) — 번호(1. · 1)) · 글머리표(- · * · • · ·) */
export const LIST_MARK_SOURCE = "(?:\\d{1,2}[.)]|[-*•·])";
/** 목록 줄의 들여쓰기 꼴(정규식 조각) — 빈칸 · 탭만(마크다운이 목록으로 그리는 꼴). 목록 줄을 보는 곳(문장 덜기 · 말풍선 가르기 lib/talk/bubbles.ts)은 모두 이것을 쓴다(2026-12-20 PR #961 대조 4차: 두 곳이 달랐다) */
export const LIST_INDENT_SOURCE = "[ \\t]";
/** 목록 줄의 머리 — [1] 들여쓰기 [2] 표시와 뒤 빈칸 [3] 번호(번호 목록일 때) [4] 번호 뒤 부호(. 또는 )) */
export const LIST_MARK = new RegExp(`^(${LIST_INDENT_SOURCE}*)((?:(\\d{1,2})([.)])|[-*•·])[ \\t]+)(?=\\S)`);
/** 줄 첫머리가 목록 표시인가 */
export const isListLine = (line: string): boolean => LIST_MARK.test(line);
/** 글이 목록 표시로 시작하는가 — 뒤 글이 아직 오지 않았어도('12. ' — 흘러나오는 중인 말풍선 가르기 · lib/talk/bubbles.ts) */
export const startsList = (text: string): boolean => new RegExp(`^\\s*${LIST_MARK_SOURCE}\\s+`).test(text);
/** 글 속 줄 첫머리 목록 표시(여러 줄 글 — 문단 안 목록이 시작하는 자리 찾기) */
export const LIST_LINE_IN = new RegExp(`^${LIST_INDENT_SOURCE}*${LIST_MARK_SOURCE}[ \\t]+\\S`, "m");
/** 목록 줄의 표시를 뗀 본문 — 목록 줄이 아니면 줄 그대로(앞뒤 빈칸만 뺀다) */
export const listBody = (line: string): string => line.replace(LIST_MARK, "").trim();

/**
 * 한 줄 안에 붙은 번호 항목('…요. 1. A. 2. B.')의 번호 자리 — 줄 첫머리이거나 문장 끝(. ? ! : 또는 닫는 괄호 — 그 앞 글자가 숫자 · 쉼표 · 마침표가 아님) 뒤 빈칸 다음의 'N. '.
 * [1] 번호. 옮기는 쪽은 lib/talk/list-items.ts numberedItemsOnOwnLines
 */
export const INLINE_ITEM = /(?:(?<=^|\n)[ \t]*|(?<=[^\d\s,.][.!?。:)）])[ \t]+)(\d{1,2})\.(?=[ \t]+\S)/g;

/**
 * 문장 끝 — . ! ? 。 뒤 빈칸(부호 앞이 빈칸이어도 — '중요해요 ! 다음' · 2026-12-20 PR #961 대조 5차). 숫자 뒤 마침표는 끝이 아닐 때가 있다: 홀로 선 한두 자리 번호('3. ' — 한 줄에 붙은 목록 번호 · 날짜 끝 '20. ')와 뒤에 수가 오는 날짜('2026. 12.').
 *   그 밖의 숫자 뒤 마침표('번호는 1588-0001. 다음 …' · '자본금은 5000. 위치는 …')는 문장 끝이다(2026-12-20 PR #961 대조 — 끊지 않으면 앞 문장이 뒤 문장의 거름에 같이 빠졌다).
 */
const SENTENCE_BREAK = /(?:(?<=[^\d][.!?。])|(?<=\d[.!?。])(?<!(?:^|\s)\d{1,2}\.)(?=\s+[^\s\d]))\s+/;
/** 글을 문장으로 — 앞뒤 빈칸을 뺀 문장들(빈 것은 뺀다) */
export const sentencesOf = (text: string): string[] => text.trim().split(SENTENCE_BREAK).map((sentence) => sentence.trim()).filter(Boolean);

/** 한 줄에 붙은 번호 항목의 머리 문장('1. 영업신고증은 …') — [1] 번호 [2] 번호와 뒤 빈칸 */
const INLINE_HEAD = /^((\d{1,2})\.[ \t]+)(?=\S)/;
/** 한 줄의 문장들 중 한 줄에 붙은 번호 항목의 머리 자리 — 1부터 1씩 이어지는 번호가 둘 이상일 때만(lib/talk/list-items.ts numberedItemsOnOwnLines 와 같은 기준) */
function inlineHeads(sentences: readonly string[]): number[] {
  const heads: number[] = [];
  sentences.forEach((sentence, index) => { const head = INLINE_HEAD.exec(sentence); if (head && Number(head[2]) === heads.length + 1) heads.push(index); });
  return heads.length >= 2 ? heads : [];
}

type LineInfo = { /** 목록 줄인가 */ list: boolean; /** 줄 그대로 */ line: string };
/**
 * 곁말로 뺀다 — edit 가 ""대신 이 값을 돌려주면 그 문장은 이야기 밖 말(카드 자리 · 채움 말 · 내가 누르는 일 · 서명 약속 · 도구를 썼다는 말)이라 뺀다.
 *   목록 항목의 머리여도 그 문장만 빠지고 뒷 문장 · 하위 항목은 남는다(뒷 문장은 곁말에 기대지 않는다 — 2026-12-20 PR #961 독립 대조 5차: 머리가 곁말인 항목을 통째로 빼서 서류 이름 · 값이 사라졌다).
 *   ""(내용 문장 빼기)는 그대로 머리 기준 — 머리가 빠지면 항목째(앞이 잘린 조각 '3. 한 번에 큰 매출이 생겨요.'를 남기지 않는다). 규칙 시험: scripts/rule-list-item-head-kept.test.ts 8
 */
export const DROP_ASIDE = "\u0000곁말";
type ItemMode = "drop" | "replace" | "move";
/**
 * 목록 항목 하나(머리 문장부터 다음 항목 앞까지)의 고친 본문 — null 이면 항목째 뺀다.
 *   drop: 머리 문장(첫 문장)이 빠지면 항목째 뺀다(머리 없는 조각 '3. 한 번에 큰 매출이 생겨요.'를 남기지 않는다). 머리가 남으면 걸린 문장만 빼고 항목은 남는다(멀쩡한 정보를 같이 잃지 않는다).
 *   replace: 머리가 바뀌거나 빠지면 항목을 고친 문장(표의 사실 한 줄 등)만으로 바꾼다(없으면 항목째 뺀다). 머리가 그대로면 drop 과 같다.
 *   move: 덜지 않고 옮기는 거름 — 남은 문장은 그대로 두고, 다 옮겨져 비면 항목째 뺀다.
 */
/** 항목 머리 문장 앞의 이름 — 짧은 말 뒤 ': '(한 번 이상, '10:30' 같은 시각은 아니다) */
const ITEM_TITLE = /^((?:[^.!?。:\n]{1,40}:[ \t]+)+)\S/;
function keptItem(sentences: readonly string[], out: readonly string[], mode: ItemMode, aside: readonly boolean[]): string | null {
  const kept = out.filter(Boolean);
  if (mode === "move") return kept.length ? kept.join(" ") : null;
  // 머리 = 곁말로 빠진 문장을 건너뛴 첫 문장 — 곁말만 있던 항목은 빠진다
  const head = aside.findIndex((one) => !one);
  if (head < 0) return null;
  // 곁말로 빠진 첫 문장 앞의 항목 이름('신메뉴: ' · '이름: 부제: ')은 항목의 것 — 남은 첫 문장 앞에 둔다
  const title = head > 0 ? ITEM_TITLE.exec(sentences[0]!)?.[1] : undefined;
  if (title && out[head] && !out[head]!.startsWith(title)) return keptItem([...sentences.slice(0, head), `${title}${sentences[head]}`, ...sentences.slice(head + 1)], [...out.slice(0, head), `${title}${out[head]}`, ...out.slice(head + 1)], mode, aside);
  if (mode === "replace" && out[head] !== sentences[head]) {
    const replaced = out.filter((sentence, index) => sentence && sentence !== sentences[index]);
    return replaced.length ? replaced.join(" ") : null;
  }
  return out[head] ? kept.join(" ") : null;
}
/**
 * 문장 고치기 · 덜기 — 한 곳. edit 는 한 줄의 문장들(목록 줄이면 표시를 뗀 본문의 문장들, 한 줄에 붙은 번호 항목이면 번호를 뗀 문장들)을 받아 같은 길이의 배열을 돌려준다: 그대로 · 고친 문장 · ""(뺀다).
 *   보통 줄: 남은 문장을 빈칸으로 잇고 앞 들여쓰기는 그대로, 다 빠지면 줄째 뺀다.
 *   목록 항목(번호 · 글머리표 줄, 한 줄에 붙은 '1. … 2. …'의 항목 하나): 머리 문장이 빠지면 항목째 빼고, 머리가 남으면 걸린 문장만 뺀다(keptItem). 표시 · 번호만 남는 조각은 없다.
 *   번호 항목을 빼면 같은 목록(같은 들여쓰기 · 같은 부호 · 1씩 이어지던 번호, 한 줄에 붙은 목록은 그 줄)의 남은 번호를 처음 번호부터 다시 잇는다.
 *   바뀐 것이 없으면 같은 글. 바뀌었으면 빈 줄 셋 이상은 둘로, 앞뒤 빈칸은 뺀다.
 *   규칙 시험: scripts/rule-list-item-head-kept.test.ts · scripts/rule-numbered-items-own-line.test.ts 5 · 6 · 7
 */
export function editSentences(text: string, edit: (sentences: string[], line: LineInfo) => string[], options: { items?: ItemMode } = {}): string {
  if (!text) return text;
  const mode: ItemMode = options.items ?? "drop";
  type Row = { line: string | null; lead: string; closer: string; number: number | null; run: number; /** 목록 항목 줄 */ item: boolean; /** 항목 표시 그대로('1. ' · '- ') */ marker: string; /** 곁말만 있어 빠진 항목 — 하위 항목은 그 자리로 올라서 이 항목의 표시 · 번호를 잇는다 */ asideOnly?: boolean };
  let changed = false, run = 0;
  const open = new Map<string, { run: number; next: number }>();
  const rows: Row[] = text.split("\n").map((line) => {
    // 줄 맨 앞 '1. '로 시작하는 한 줄에 붙은 번호 목록('1. A. 2. B.')은 목록 줄 하나가 아니라 한 줄 목록 — 항목마다 본다(2026-12-20 PR #961 3차 깨 보기: '1. … 2. <줄> 3. …'에서 '2.'만 남았다)
    const listed = LIST_MARK.exec(line);
    const mark = listed && /^\s*1\.[ \t]/.test(line) && inlineHeads(sentencesOf(line.trim())).length >= 2 ? null : listed;
    // 번호 목록 묶음 — 같은 들여쓰기 · 같은 부호에서 번호가 1씩 이어지면 한 묶음
    let row: Row = { line, lead: mark?.[1] ?? "", closer: mark?.[4] ?? "", number: mark?.[3] ? Number(mark[3]) : null, run: -1, item: Boolean(mark), marker: mark?.[2] ?? "" };
    if (row.number !== null) {
      const key = `${row.lead}${row.closer}`, at = open.get(key);
      const id = at && at.next === row.number ? at.run : ++run;
      open.set(key, { run: id, next: row.number + 1 });
      row = { ...row, run: id };
    }
    if (!line.trim()) return row;
    const body = mark ? line.slice(mark[0].length) : line.trim();
    const sentences = sentencesOf(body);
    // 한 줄에 붙은 번호 항목 — 번호를 뗀 문장을 넘기고(목록 줄과 같은 본문) 항목마다 따로 본다
    const heads = mark ? [] : inlineHeads(sentences);
    const numbers = heads.map((index) => INLINE_HEAD.exec(sentences[index]!)!);
    const bodies = sentences.map((sentence, index) => { const at = heads.indexOf(index); return at < 0 ? sentence : sentence.slice(numbers[at]![1]!.length); });
    const edited = edit(bodies, { list: Boolean(mark), line });
    const aside = edited.map((sentence) => sentence === DROP_ASIDE);
    const out = edited.map((sentence) => (sentence === DROP_ASIDE ? "" : sentence));
    if (out.length === bodies.length && out.every((sentence, index) => sentence === bodies[index])) return row;
    changed = true;
    if (mark) { const kept = keptItem(bodies, out, mode, aside); return { ...row, line: kept === null ? null : `${mark[0]}${kept}`, asideOnly: kept === null && aside.every(Boolean) }; }
    const lead = line.match(/^\s*/)?.[0] ?? "";
    if (!heads.length) { const kept = out.filter(Boolean); return { ...row, line: kept.length ? `${lead}${kept.join(" ")}` : null }; }
    // 목록 앞 글은 문장마다, 항목은 항목마다 — 남은 항목 번호는 1부터 다시
    const parts = out.slice(0, heads[0]).filter(Boolean);
    let next = 1;
    heads.forEach((from, at) => {
      const to = heads[at + 1] ?? bodies.length;
      const kept = keptItem(bodies.slice(from, to), out.slice(from, to), mode, aside.slice(from, to));
      if (kept !== null) parts.push(`${next++}. ${kept}`);
    });
    return { ...row, line: parts.length ? `${lead}${parts.join(" ")}` : null };
  });
  if (!changed) return text;
  // 빠진 항목의 하위 항목(바로 뒤 더 들여쓴 줄들 — 빈 줄이나 같은 · 얕은 들여쓰기 줄 앞까지)은 그 항목의 몫 — drop · replace 는 함께 빠지고(머리가 기준),
  //   move 는 덜지 않는 거름이라 그 자리로 올라선다(들여쓰기를 항목 자리로 · 같은 부호 번호면 윗 목록 번호에 잇는다). 하위 항목이 앞 항목 밑에 붙어 번호가 겹치지 않는다
  //   (2026-12-20 PR #961 3차 깨 보기: '1. <줄>\n   1. 1층이 좋아요.\n2. …' → '1. 1층이 좋아요.\n1. …')
  const indentOf = (row: Row) => (row.line ?? "").match(/^[ \t]*/)![0];
  //   깊은 항목부터 본다 — 빠진 하위 항목의 하위는 먼저 그 하위 자리로, 다시 윗 항목 자리로 올라선다
  for (let at = rows.length - 1; at >= 0; at--) {
    const row = rows[at]!;
    if (row.line !== null || !row.item) continue;
    const parent = row.lead;
    let base: string | null = null;
    for (let next = at + 1; next < rows.length; next++) {
      const child = rows[next]!;
      if (child.line === null) { if (child.item && child.lead.length > parent.length) { base ??= child.lead; continue; } break; }
      const indent = indentOf(child);
      if (!child.line.trim() || indent.length <= parent.length) break;
      // 곁말만 있어 빠진 항목의 하위는 내용이다 — 옮기는 길처럼 그 자리로 올라선다(서류 이름 · 값을 잃지 않는다)
      if (mode !== "move" && !row.asideOnly) { child.line = null; continue; }
      base ??= indent;
      const cut = Math.min(indent.length, base.length) - parent.length;
      child.line = `${parent}${child.line.slice(parent.length + cut)}`;
      if (child.item) {
        const lead = `${parent}${child.lead.slice(parent.length + cut)}`;
        // 곁말만 있던 항목의 바로 아래 하위 항목은 그 항목 자리를 잇는다 — 그 항목의 표시 · 번호 묶음으로(서류 이름 · 값이 윗 목록의 항목이 된다: '1. <곁말>\n   - 강남 …' → '1. 강남 …')
        if (row.asideOnly && lead === parent) {
          child.line = child.line.replace(LIST_MARK, (_whole, indent: string) => `${indent}${row.marker}`);
          rows[next] = { ...child, lead, number: row.number, closer: row.closer, run: row.run, marker: row.marker };
          continue;
        }
        // 올라선 번호 항목이 윗 목록과 같은 자리 · 같은 부호면 윗 목록 묶음에 든다
        rows[next] = { ...child, lead, run: child.number !== null && row.number !== null && lead === parent && child.closer === row.closer ? row.run : child.run };
      }
    }
  }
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

/**
 * 고른 문장을 뺀다(목록 항목은 머리 문장이 빠질 때만 통째로) — drop 은 문장마다 차례대로 불린다.
 * aside: 뺀 문장이 곁말(이야기 밖 말)인가 — 참이면 머리여도 그 문장만 빠진다(DROP_ASIDE). 거름 전체가 곁말이면 true, 문장마다 다르면 함수
 */
export const dropSentences = (text: string, drop: (sentence: string, line: LineInfo) => boolean, options: { aside?: boolean | ((sentence: string) => boolean) } = {}): string =>
  editSentences(text, (sentences, line) => sentences.map((sentence) => {
    if (!drop(sentence, line)) return sentence;
    const aside = typeof options.aside === "function" ? options.aside(sentence) : Boolean(options.aside);
    return aside ? DROP_ASIDE : "";
  }));

/** 문장마다 고친다(목록 표시는 그대로 두고 본문 문장만) — fn 이 ""을 돌려주면 그 문장을 뺀다(목록 항목의 머리 문장이면 항목째) */
export const mapSentences = (text: string, fn: (sentence: string, line: LineInfo) => string): string =>
  editSentences(text, (sentences, line) => sentences.map((sentence) => fn(sentence, line)));
