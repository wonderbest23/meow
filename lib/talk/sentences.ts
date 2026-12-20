/*
 * 손님 글의 문장 · 목록 줄 — 한 곳.
 * 2026-12-20 월 돌아보기 답: 셋째 항목 '단체 주문은 …로 정리돼요. 한 번에 큰 매출이 생겨요.'에서 거름이 첫 문장을 빼자 '3. 한 번에 큰 매출이 생겨요.'라는 조각이 남았다.
 *   거름마다 같은 문장 나누기를 따로 복사해 썼고, 그 나누기는 번호 '3.' 뒤에서도 끊어 번호를 한 '문장'으로 떼어 냈다(항목 문장이 다 빠지면 '3.'만 홀로,
 *   글머리표 '- '는 첫 문장에 붙어 함께 사라지고, 항목 한 줄이 빠지면 번호가 비었다). 목록 꼴도 세 곳에 서로 다르게 있었다.
 * 규칙: 문장을 덜거나 고칠 때 목록 항목(번호 · 글머리표 줄, 한 줄에 붙은 번호 항목)도 그 문장만 — 머리 문장이어도 뒷 문장 · 하위 항목의 사실은 남는다(2026-12-20 PR #961 독립 대조 1 · 5 · 6 · 7차).
 *   머리 앞의 항목 이름('단체 주문 받기: ')은 거름이 따로 본다 — 걸리지 않으면 머리가 지워져도 남은 첫 문장 앞에 남고, 이름이 걸리면 머리 문장째 빠진다(8 · 9차).
 *   쌍점 앞 말이 문장처럼 끝나면('…않아요:') 이름이 아니다. 문장이 다 빠진 항목만 빠지고 같은 목록의 뒤 번호를 당긴다. 조각 · 표시만 남은 줄을 남기지 않는다.
 *   다 빠진 항목의 하위 항목은 그 자리로 올라선다(앞 항목 밑에 붙어 번호가 겹치지 않는다) — 덜어 낸 거름은 바로 아래 하위가 그 항목의 표시 · 번호를 잇고, 옮기는 길(move)은 같은 부호 번호면 윗 목록 번호에 잇는다.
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
type ItemMode = "drop" | "move";
/** 항목 머리 문장 앞의 이름 — 짧은 말 뒤 ': '(한 번 이상, '10:30' 같은 시각은 아니다). 따옴표 · 괄호 안의 쌍점('이름: 홍길동' 칸)은 이름이 아니다 */
const ITEM_TITLE = /^((?:[^.!?。:\n'"‘’“”()（）[\]]{1,40}:[ \t]+)+)\S/;
/** 문장처럼 끝나는 말('…누르지 않아요' · '…눌러 주세요' · '확인했어요' · '이렇게 했다') — 쌍점 앞이 이렇게 끝나면 이름이 아니라 문장이다 */
const PREDICATE_END = /(?:요|다|죠|까|니다)[*_~\s]*$/;
/**
 * 항목 머리 문장 앞의 이름(뒤 빈칸까지) — 없으면 undefined. 이름 뒤에 본문이 있어야 하고, 쌍점 앞 말이 문장처럼 끝나면 이름이 아니다
 *   (2026-12-20 PR #961 독립 대조 8차: '단체 주문 결제는 제가 대신 누르지 않아요: …' · '위에 이미 띄운 카드에서 눌러 주세요: …'의 앞 토막을 이름으로 남겼다 — 그 문장째 거름이 본다).
 */
function titleOf(head: string): string | undefined {
  const title = ITEM_TITLE.exec(head)?.[1];
  if (!title || head.length <= title.length) return undefined;
  return title.split(/:[ \t]+/).some((part) => part && PREDICATE_END.test(part)) ? undefined : title;
}
/** 항목 이름의 고친 덩이 — orig: 이름 그대로(뒤 빈칸까지) · out: 거름을 지난 이름 */
type ItemTitle = { orig: string; out: string };
/** 거름을 지난 이름이 아직 이름 꼴인가('…:' — 약어 풀이 'VAT:' → '부가세(VAT):') */
const LABEL_END = /:[*_~]*$/;
/**
 * 머리 문장 하나(이름 + 본문)를 거름 판정대로 정한다 — 남길 이름(없으면 undefined)과 머리 본문(""이면 뺀다).
 *   이름이 걸려 빠지면 머리 문장째 뺀다 — 이름이 본문의 주어 · 부정 · 소속이라 이름 없는 본문은 뜻이 바뀐다(2026-12-20 PR #961 독립 대조 9차:
 *     '대신 누르지 않는 단계: 세금계산서 발행' → '세금계산서 발행'이 도와드리는 일처럼 · '중고 명품 가방: 정품 인증 …'이 카페 목록에 남았다. main 은 그 문장째 뺐다).
 *     (거름이 이름만 따로 빼도 머리 문장째 본 판정과 같다 — 거름은 걸리는 말이 든 문장을 뺀다. 카드 자리 말 '위에 띄운 카드: 강남은 …'도 한 문장으로 보면 빠진다 — main 은 목록 줄을 건너뛰어 남겼다)
 *   이름이 문장으로 바뀌면(사실 한 줄) 머리는 그 문장 하나(main 이 머리 문장을 통째로 사실 한 줄로 바꾸던 것과 같다).
 *   곁말만 덜려 쌍점만 남으면 이름 없이 본문.
 *   이름이 그대로거나 이름 꼴로 고쳐지면 그 이름이 남고 본문은 본문 판정대로(본문만 빠지면 이름은 남은 첫 문장 앞에).
 */
function settleHead(title: ItemTitle, body: string): { title?: ItemTitle; head: string } {
  if (!title.out) return { head: "" };
  // 곁말만 덜려 쌍점만 남은 이름('앞서 말씀드린 대로:' → ':')은 이름 없이 본문 — 거름이 이름을 내용이 아니라 곁말로 봤다(main 은 '1. : 강남은 …'을 남겼다)
  if (!/[\p{L}\p{N}]/u.test(title.out)) return { head: body };
  if (!LABEL_END.test(title.out)) return { head: title.out };
  return { title, head: body };
}
/**
 * 목록 항목 하나(머리 문장부터 다음 항목 앞까지)의 고친 본문 — null 이면 항목째 뺀다(남은 문장이 없다).
 *   drop: 고친 문장은 그 자리만 바뀌고 뺀 문장은 그 문장만 빠진다 — 머리 문장이어도. 뒷 문장(서류 이름 · 값)은 머리에 기대지 않는다
 *     (2026-12-20 PR #961 독립 대조 1 · 5 · 6 · 7차: 머리가 빠지거나 사실 한 줄로 바뀌면 항목째 · 바꾼 문장만 남기던 규칙은 '강남은 월 30만 원' · '가장 저렴한 곳' · 서류 둘을 함께 지웠고,
 *     걸린 문장을 곁말 · 내용으로 가르던 표는 표 밖 말에서 다시 지웠다 — main 은 그 문장만 빼거나 바꿨다).
 *   move: 덜지 않고 옮기는 거름 — 남은 문장은 그대로 두고, 다 옮겨지면 항목째 뺀다.
 *   머리 문장 앞의 항목 이름('단체 주문 받기: ' · '이름: 부제: ')은 덜어 내는 길(drop)에서 따로 한 덩이로 거름에 넘긴다 — 거름이 이름도 따로 본다(title.out).
 *     머리 문장이 지워져도 이름이 남으면 남은 첫 문장 앞에 남는다 — 앞이 잘린 조각('3. 한 번에 큰 매출이 생겨요.' · 2026-12-19 월 돌아보기 답)을 남기지 않는다.
 *     이름에 걸리는 말(도구 이름 'find_offices 로 찾은 곳: ' · 저장된 다른 사업 · 내가 안 누르는 일)이 있으면 머리 문장째 빠진다(settleHead — 8 · 9차 대조).
 *     이름을 고쳐 쓰면(약어 풀이 'VAT:' → '부가세(VAT):') 고친 이름 그대로 — 두 번 붙지 않는다(7차 대조).
 *   규칙 시험: scripts/rule-list-item-head-kept.test.ts 1 · 8 · 10 · 11
 */
function keptItem(out: readonly string[], title?: ItemTitle): string | null {
  const kept = out.filter(Boolean);
  if (!kept.length) return null;
  return title?.out ? `${title.out}${title.orig.slice(title.orig.trimEnd().length)}${kept.join(" ")}` : kept.join(" ");
}
/**
 * 문장 고치기 · 덜기 — 한 곳. edit 는 한 줄의 문장들(목록 줄이면 표시를 뗀 본문의 문장들, 한 줄에 붙은 번호 항목이면 번호를 뗀 문장들)을 받아 같은 길이의 배열을 돌려준다: 그대로 · 고친 문장 · ""(뺀다).
 *   보통 줄: 남은 문장을 빈칸으로 잇고 앞 들여쓰기는 그대로, 다 빠지면 줄째 뺀다.
 *   목록 항목(번호 · 글머리표 줄, 한 줄에 붙은 '1. … 2. …'의 항목 하나): 걸린 문장만 빼고(머리여도) 항목 이름은 남긴다 · 문장이 다 빠진 항목만 뺀다(keptItem). 표시 · 번호만 남는 조각은 없다.
 *   다 빠진 항목의 하위 항목은 그 자리로 올라선다(바로 아래 하위는 그 항목의 표시 · 번호를 잇는다) — 이름('사무실 값: ')이 있던 항목은 이름 줄이 남고 하위 항목은 그 밑에 그대로.
 *   번호 항목을 빼면 같은 목록(같은 들여쓰기 · 같은 부호 · 1씩 이어지던 번호, 한 줄에 붙은 목록은 그 줄)의 남은 번호를 처음 번호부터 다시 잇는다.
 *   바뀐 것이 없으면 같은 글. 바뀌었으면 빈 줄 셋 이상은 둘로, 앞뒤 빈칸은 뺀다.
 *   규칙 시험: scripts/rule-list-item-head-kept.test.ts · scripts/rule-numbered-items-own-line.test.ts 5 · 6 · 7
 */
export function editSentences(text: string, edit: (sentences: string[], line: LineInfo) => string[], options: { items?: ItemMode } = {}): string {
  if (!text) return text;
  const mode: ItemMode = options.items ?? "drop";
  type Row = { line: string | null; lead: string; closer: string; number: number | null; run: number; /** 목록 항목 줄 */ item: boolean; /** 항목 표시 그대로('1. ' · '- ') */ marker: string; /** 문장이 다 빠진 항목의 이름 줄('1. 사무실 값:') — 하위 항목이 있으면 남는다 */ titleLine?: string };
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
    // 덜어 내는 길은 항목 머리 앞의 이름을 따로 한 덩이로 넘긴다 — 거름이 이름도 본다(2026-12-20 PR #961 독립 대조 8차). 옮기는 길(move)은 문장 자리를 세므로 그대로
    const titles = new Map<number, string>();
    if (mode === "drop") for (const index of mark ? [0] : heads) { const title = bodies[index] === undefined ? undefined : titleOf(bodies[index]!); if (title) titles.set(index, title); }
    const units: string[] = [], unitAt: number[] = [];
    bodies.forEach((body, index) => { const title = titles.get(index); if (title) units.push(title.trimEnd()); unitAt.push(units.length); units.push(title ? body.slice(title.length) : body); });
    const unitOut = edit(units, { list: Boolean(mark), line });
    if (unitOut.length === units.length && unitOut.every((unit, index) => unit === units[index])) return row;
    changed = true;
    const out = bodies.map((_body, index) => unitOut[unitAt[index]!] ?? "");
    const kept = new Map<number, ItemTitle | undefined>();
    for (const [index, title] of titles) { const settled = settleHead({ orig: title, out: unitOut[unitAt[index]! - 1] ?? "" }, out[index]!); out[index] = settled.head; kept.set(index, settled.title); }
    const titleAt = (index: number): ItemTitle | undefined => kept.get(index);
    if (mark) {
      const title = titleAt(0), kept = keptItem(out, title);
      return { ...row, line: kept === null ? null : `${mark[0]}${kept}`, titleLine: kept === null && title?.out ? `${mark[0]}${title.out}` : undefined };
    }
    const lead = line.match(/^\s*/)?.[0] ?? "";
    if (!heads.length) { const kept = out.filter(Boolean); return { ...row, line: kept.length ? `${lead}${kept.join(" ")}` : null }; }
    // 목록 앞 글은 문장마다, 항목은 항목마다 — 남은 항목 번호는 1부터 다시
    const parts = out.slice(0, heads[0]).filter(Boolean);
    let next = 1;
    heads.forEach((from, at) => {
      const to = heads[at + 1] ?? bodies.length;
      const kept = keptItem(out.slice(from, to), titleAt(from));
      if (kept !== null) parts.push(`${next++}. ${kept}`);
    });
    return { ...row, line: parts.length ? `${lead}${parts.join(" ")}` : null };
  });
  if (!changed) return text;
  // 빠진 항목의 하위 항목(바로 뒤 더 들여쓴 줄들 — 빈 줄이나 같은 · 얕은 들여쓰기 줄 앞까지)은 내용이다 — 그 자리로 올라선다(들여쓰기를 항목 자리로).
  //   덜어 낸 거름(drop)은 바로 아래 하위가 빠진 항목의 표시 · 번호를 잇고('1. <빠진 문장>\n   - 강남 …' → '1. 강남 …' — 2026-12-20 PR #961 독립 대조 5차: 하위의 값이 함께 사라졌다),
  //   옮기는 길(move)은 같은 부호 번호면 윗 목록 번호에 잇는다. 하위 항목이 앞 항목 밑에 붙어 번호가 겹치지 않는다(3차 깨 보기: '1. <줄>\n   1. 1층이 좋아요.\n2. …' → '1. 1층이 좋아요.\n1. …')
  //   이름이 있던 항목('1. 사무실 값: <빠진 문장>')은 이름 줄이 남고 하위 항목은 그 밑에 그대로 — 이름이 하위 목록의 머리다
  const indentOf = (row: Row) => (row.line ?? "").match(/^[ \t]*/)![0];
  //   깊은 항목부터 본다 — 빠진 하위 항목의 하위는 먼저 그 하위 자리로, 다시 윗 항목 자리로 올라선다
  for (let at = rows.length - 1; at >= 0; at--) {
    const row = rows[at]!;
    if (row.line !== null || !row.item) continue;
    const parent = row.lead;
    const below = rows.slice(at + 1).find((next) => next.line !== null);
    if (row.titleLine && below?.line?.trim() && indentOf(below).length > parent.length) { row.line = row.titleLine; continue; }
    let base: string | null = null;
    for (let next = at + 1; next < rows.length; next++) {
      const child = rows[next]!;
      if (child.line === null) { if (child.item && child.lead.length > parent.length) { base ??= child.lead; continue; } break; }
      const indent = indentOf(child);
      if (!child.line.trim() || indent.length <= parent.length) break;
      base ??= indent;
      const cut = Math.min(indent.length, base.length) - parent.length;
      child.line = `${parent}${child.line.slice(parent.length + cut)}`;
      if (child.item) {
        const lead = `${parent}${child.lead.slice(parent.length + cut)}`;
        if (mode !== "move" && lead === parent) {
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

/** 고른 문장을 뺀다(목록 항목은 문장이 다 빠질 때만 통째로 · 항목 이름은 남는다) — drop 은 문장마다 차례대로 불린다 */
export const dropSentences = (text: string, drop: (sentence: string, line: LineInfo) => boolean): string =>
  editSentences(text, (sentences, line) => sentences.map((sentence) => (drop(sentence, line) ? "" : sentence)));

/** 문장마다 고친다(목록 표시는 그대로 두고 본문 문장만) — fn 이 ""을 돌려주면 그 문장을 뺀다(문장이 다 빠진 항목만 항목째) */
export const mapSentences = (text: string, fn: (sentence: string, line: LineInfo) => string): string =>
  editSentences(text, (sentences, line) => sentences.map((sentence) => fn(sentence, line)));
