/*
 * 저장 직전 글 다듬기 — 읽기 쉬움(사업계획서 품질기준 12번 '짧고 읽기 쉬움')을 해치는 두 가지를 코드로 막는다.
 * 1) 괄호 안의 괄호: '대표 목표(흑자(본전 월 1,315잔 넘기기))'처럼 겹친 괄호는 안쪽을 쉼표로 편다 → '대표 목표(흑자, 본전 월 1,315잔 넘기기)'.
 * 2) 표 칸의 줄인 끝맺음: '평일 아침에 삼' · '기록함' · '변동 없음'처럼 동사를 -ㅁ으로 줄여 끝낸 칸은 본문과 같은 '~합니다'로 바꾼다.
 *    본문 말투 규칙(section-prompt-v3.ts <writing>)이 '~합니다'라서 표 칸도 명사로 끝내거나 '~합니다'로 끝낸다.
 *    바꾸는 말은 닫힌 목록뿐이다 — '보증금'·'점심'·'상담'처럼 ㅁ 받침으로 끝나는 명사가 많아 받침만 보고 바꾸면 안 된다.
 * 왜(2026-12-13 망원동 카페 전체 점검): 계획서 24,774자 · 가장 긴 장 6,148자로 12번만 떨어졌고, 겹친 괄호와 '평일 아침에 삼' 같은 칸이 읽기를 막았다.
 */

/** 한 줄에서 괄호 안의 괄호를 쉼표로 편다. 괄호 짝이 맞지 않거나 링크(](…))가 있는 줄은 그대로 둔다. */
export function flattenNestedParens(line: string): string {
  if (!/\([^()]*\(/.test(line) || line.includes("](")) return line;
  let depth = 0;
  for (const char of line) {
    if (char === "(") depth++;
    else if (char === ")" && --depth < 0) return line;
  }
  if (depth !== 0) return line;
  let out = "";
  depth = 0;
  for (const char of line) {
    if (char === "(") {
      depth++;
      out += depth === 1 ? "(" : out.endsWith("(") ? "" : ", ";
    } else if (char === ")") {
      out += depth === 1 ? ")" : "";
      depth--;
    } else out += char;
  }
  return out.replace(/\s+,\s/g, ", ").replace(/,\s*,\s/g, ", ").replace(/,\s*\)/g, ")");
}

/** 괄호를 풀어 쉼표로 — 다른 괄호 안에 넣을 이름표('흑자(본전 월 1,315잔 넘기기)' → '흑자, 본전 월 1,315잔 넘기기') */
export function unwrapParens(text: string): string {
  return text.replace(/\s*\(\s*/g, ", ").replace(/\s*\)\s*/g, " ").replace(/\s+/g, " ").replace(/,\s*,/g, ",").replace(/^,\s*|[\s,]+$/g, "");
}

/** 마크다운 한 덩어리의 겹친 괄호를 편다 — 코드 블록(```)과 그래프 줄은 건드리지 않는다 */
export function flattenNestedParensInMarkdown(markdown: string): string {
  let fenced = false;
  return markdown.split("\n").map(line => {
    if (line.trim().startsWith("```")) { fenced = !fenced; return line; }
    return fenced ? line : flattenNestedParens(line);
  }).join("\n");
}

/** 표 칸에 남겨 두는 이름표 — 돈 장의 '알아본 뒤 채움'은 칸 상태를 뜻하는 고정 이름표라 바꾸지 않는다(cashflow-scenarios.ts UNKNOWN_CELL). '있음' · '없음' 한 낱말은 문장이 아니라 답이다('위반건축물 | 없음' 이 '없습니다'로 바뀌었다) */
export const FIXED_CELL_LABELS = ["알아본 뒤 채움", "있음", "없음", "아님"] as const;

/* 받침 있는 줄기 + 음 → 줄기 + 습니다 (있음 → 있습니다) */
const CONSONANT_STEMS = ["있", "없", "않", "같", "많", "적", "받", "남", "좋", "작", "높", "낮", "넓", "좁", "맞", "찾", "읽", "짧", "늦", "놓", "넣", "씻", "닦", "찍", "먹", "막", "갚", "쌓", "괜찮", "싫", "얕", "깊", "옳", "붙잡", "넘"];
/* 받침 없는 줄기(또는 ㄹ 줄기) + ㅁ → 줄기 + ㅂ니다 (삼 → 삽니다, 채움 → 채웁니다, 만듦 → 만듭니다) */
const VOWEL_FORMS: Record<string, string> = {
  삼: "삽니다", 씀: "씁니다", 냄: "냅니다", 둠: "둡니다", 줌: "줍니다", 옴: "옵니다", 됨: "됩니다", 듦: "듭니다", 떠남: "떠납니다", 비쌈: "비쌉니다", 아님: "아닙니다", 번거로움: "번거롭습니다",
  채움: "채웁니다", 비움: "비웁니다", 세움: "세웁니다", 키움: "키웁니다", 메움: "메웁니다", 데움: "데웁니다", 지움: "지웁니다", 띄움: "띄웁니다", 끼움: "끼웁니다",
  고름: "고릅니다", 따름: "따릅니다", 다름: "다릅니다", 바꿈: "바꿉니다", 고침: "고칩니다", 바뀜: "바뀝니다", 만듦: "만듭니다", 늚: "늡니다", 앎: "압니다", 엶: "엽니다", 팖: "팝니다",
  늘어남: "늘어납니다", 줄어듦: "줄어듭니다", 끝남: "끝납니다", 드러남: "드러납니다", 일어남: "일어납니다", 나타남: "나타납니다", 벗어남: "벗어납니다",
  나옴: "나옵니다", 들어옴: "들어옵니다", 보냄: "보냅니다", 생김: "생깁니다", 맡김: "맡깁니다", 넘김: "넘깁니다", 남김: "남깁니다", 옮김: "옮깁니다", 지킴: "지킵니다",
  늘림: "늘립니다", 걸림: "걸립니다", 열림: "열립니다", 팔림: "팔립니다", 몰림: "몰립니다", 줄임: "줄입니다", 붙임: "붙입니다", 보임: "보입니다", 낮춤: "낮춥니다", 갖춤: "갖춥니다", 늦춤: "늦춥니다", 버팀: "버팁니다", 빌림: "빌립니다", 멈춤: "멈춥니다",
};
/* '함'으로 끝나도 명사인 말 — 상자(보관함 등)와 '포함' · '결함' */
const HAM_NOUNS = /(?:보관|우편|사서|수납|수거|건의|신고|투표|분리수거|휴지|서류|모금|저금|상자|도구|공구|사물|택배|신발|우산|열쇠|보온|구급|약품|반찬|서랍|포|결)함$|^명?함$/;
/** 물건 이름이기도 하고 하는 일이기도 한 말 — 앞말이 조사나 때를 가리킬 때만 하는 일이다('도구를 소독함'은 일, '네일 소독함'은 물건) */
const HAM_EITHER = /^(?:소독|진열)함$/, ACTING = /(?:[을를로에게고서뒤후전은는씩]|마다|매일|바로|따로|직접|번)\s+$/;

/** 낱말 하나의 줄인 끝맺음을 '~합니다'로 — 목록에 없는 말은 그대로 */
export function politeEnding(word: string, before = ""): string {
  if (word === "줌" && /(?:^|[은는])\s*$/.test(before) || HAM_EITHER.test(word) && before && !ACTING.test(before)) return word;
  if (/함$/.test(word) && word.length >= 2 && !HAM_NOUNS.test(word)) return `${word.slice(0, -1)}합니다`;
  if (/됨$/.test(word)) return `${word.slice(0, -1)}됩니다`;
  for (const stem of CONSONANT_STEMS) if (word.endsWith(`${stem}음`) && (word.length === stem.length + 1 || /[가-힣]/.test(word.at(-stem.length - 2) ?? ""))) return `${word.slice(0, -1)}습니다`;
  for (const [form, polite] of Object.entries(VOWEL_FORMS)) if (word === form || (word.endsWith(form) && form.length >= 2)) return `${word.slice(0, -form.length)}${polite}`;
  // 아/어/해 뒤의 '짐'(정해짐 · 달라짐 · 비싸짐) — '짐'(짐 꾸러미) · '다짐'은 그대로
  if (/[아어여해워와져라러려커싸빠]짐$/.test(word)) return `${word.slice(0, -1)}집니다`;
  return word;
}

/**
 * 표 칸 하나 — 문장 끝(칸 끝 또는 '. ' 앞)의 낱말만 바꾼다. 이름은 문장이 아니라 그대로 둔다:
 * 첫 칸(name)의 띄어쓰기 없는 말('도구함')과 가운뎃점이나 쉼표로 이은 말('의자·램프·소독함' · '전단, 명함') — 물건 이름이 '소독합니다'가 됐다(2026-12-26).
 * 쉼표 앞이 '받고' · '새면'처럼 이어지는 말이면 이름을 늘어놓은 것이 아니다.
 */
export function politeCell(cell: string, name = false): string {
  const trimmed = cell.trim();
  if (!trimmed || (FIXED_CELL_LABELS as readonly string[]).includes(trimmed.replace(/\*/g, "")) || (name && !/\s/.test(trimmed))) return cell;
  return cell.replace(/(?<![가-힣·])([가-힣]+)(?=(?:\*\*)?(?:\.(?:\s|$)|\s*$))/g, (word, _word, at: number) => (/[^고며서면뒤후전지]\s*,\s*$/.test(cell.slice(0, at)) ? word : politeEnding(word, cell.slice(0, at).trimStart()))).replace(/(?<!가)([을를]) 봄(?=(?:\*\*)?(?:\.(?:\s|$)|\s*$))/g, "$1 봅니다").replace(/(야) 함(?=(?:\*\*)?(?:\.(?:\s|$)|\s*$))/g, "$1 합니다");
}

/** 마크다운 표 칸의 줄인 끝맺음을 '~합니다'로 — 표 머리글 · 구분 줄 · 코드 블록은 그대로 */
export function politeTableCells(markdown: string): string {
  let fenced = false, header = false;
  return markdown.split("\n").map(line => {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) { fenced = !fenced; return line; }
    if (fenced || !trimmed.startsWith("|") || !trimmed.endsWith("|")) { header = false; return line; }
    const cells = trimmed.slice(1, -1).split("|");
    if (cells.every(cell => /^\s*:?-{2,}:?\s*$/.test(cell))) return line;
    if (!header) { header = true; return line; }
    return `|${cells.map((cell, at) => politeCell(cell, at === 0)).join("|")}|`;
  }).join("\n");
}

/** 표 칸에 줄인 끝맺음이 남았는지(규칙 시험용) — 남은 칸 글을 돌려준다 */
export function terseCells(markdown: string): string[] {
  const found: string[] = [];
  let fenced = false, header = false;
  for (const line of markdown.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) { fenced = !fenced; continue; }
    if (fenced || !trimmed.startsWith("|") || !trimmed.endsWith("|")) { header = false; continue; }
    const cells = trimmed.slice(1, -1).split("|");
    if (cells.every(cell => /^\s*:?-{2,}:?\s*$/.test(cell))) continue;
    if (!header) { header = true; continue; }
    for (const [at, cell] of cells.entries()) if (politeCell(cell, at === 0) !== cell) found.push(cell.trim());
  }
  return found;
}

/**
 * '12주 할 일' 표의 주차 칸은 늘 'N주' — 머리 칸이 '주차'(또는 '주')인 열에서 숫자만 온 칸('1' · '11~12')을 'N주'로 바꾼다.
 * 칸 모양은 지시문(section-generator.ts '1주부터 12주까지 한 줄씩')이 정한 고정 꼴이라 코드가 맡는다.
 * 왜(2026-12-13): 분량 예산을 받은 AI 가 '| 1 | …'로 줄여 써서 주차별 할 일(품질기준 9번, 반드시 통과)이 주차 줄 0개로 떨어졌다.
 * 이미 'N주' · 'N주차'인 칸, 주차가 아닌 표, 코드 블록은 그대로 — 규칙 scripts/rule-plan-length-budget.test.ts 7.
 */
export function weekCells(markdown: string): string {
  let fenced = false, weekCol = -1, header = false;
  return markdown.split("\n").map(line => {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) { fenced = !fenced; return line; }
    if (fenced || !trimmed.startsWith("|") || !trimmed.endsWith("|")) { header = false; weekCol = -1; return line; }
    const cells = trimmed.slice(1, -1).split("|");
    if (!header) { header = true; weekCol = cells.findIndex(cell => /^\s*주차?\s*$/.test(cell)); return line; }
    if (weekCol < 0 || cells.every(cell => /^\s*:?-{2,}:?\s*$/.test(cell))) return line;
    const cell = cells[weekCol] ?? "";
    const bare = /^\s*(\d{1,2}(?:\s*[~～\-–]\s*\d{1,2})?)\s*$/.exec(cell);
    if (!bare) return line;
    cells[weekCol] = ` ${bare[1]!.replace(/\s+/g, "")}주 `;
    return `|${cells.join("|")}|`;
  }).join("\n");
}

/** 글에 괄호 안의 괄호가 남았는지(규칙 시험용) — 남은 줄을 돌려준다 */
export function nestedParenLines(markdown: string): string[] {
  let fenced = false;
  return markdown.split("\n").filter(line => {
    if (line.trim().startsWith("```")) { fenced = !fenced; return false; }
    return !fenced && flattenNestedParens(line) !== line;
  });
}
