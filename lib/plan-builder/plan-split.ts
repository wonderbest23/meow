import { man } from "./plan-money";

/*
 * 돈을 항목마다 나눈 표 — 처음 쓸 돈 · 월 고정비. 몫은 글을 쓰는 AI 가 제안하고, 더한 값이 나눌 돈과 같은지는 코드가 본다.
 *
 * 왜(2026-12-26 6차 눈가림 심사, 세 편 모두): 칸이 '견적을 받아 적기 · 부동산에 물어 적기'로 비어 있어 "539만 원을 실제로 나눈 예시가 있어야 한다",
 * "월 고정비를 40만 원 줄이라면서 고정비의 내역이 없다"고 했다. 무료 챗봇 글은 나눈 표가 있어서 이겼다(합이 안 맞거나 근거가 없어도).
 * 자료에 없는 금액은 어디서도 못 쓰게 막혀 있어(document-quality.ts), 이 두 표의 몫만 근거로 인정한다 — 합이 나눌 돈과 같을 때만.
 * 규칙 시험: scripts/rule-plan-worth.test.ts '항목마다 한도로 나누고'
 */
export type SplitTotals = { /** 처음 쓸 돈(원) */ first?: number; /** 월 고정비(원) */ monthly?: number };
export const SPLIT_HEADINGS = { first: "처음 쓸 돈을 이렇게 나눕니다", monthly: "월 고정비를 이렇게 맞춥니다" } as const;
const MAN = 10_000;
/** 합이 이만큼까지 틀리면 맞추고, 더 틀리면 표를 싣지 않는다 */
const SLACK = 0.1;
const kindOf = (heading: string): keyof SplitTotals | null => (/^#{2,3}\s+처음\s*쓸\s*돈.*나[눕누]/.test(heading) ? "first" : /^#{2,3}\s+월\s*고정비.*(?:나[눕누]|맞[춥추])/.test(heading) ? "monthly" : null);
const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
const isTotal = (cells: string[]) => /^\*{0,2}(?:모두|합계|총합|합)\*{0,2}$/.test(cells[0] ?? "");
/** '300만 원' · '0원' · '**1,200만 원(제안)**' → 만 원 수. 범위 · 글자만 있는 칸은 못 읽는다 */
const readMan = (cell: string | undefined) => { const found = (cell ?? "").replace(/\*\*/g, "").match(/^(?:약\s*)?(?:([\d,]+)\s*만\s*원|0\s*원)(?:\s*\([^)]*\))?$/); return found ? Number((found[1] ?? "0").replace(/,/g, "")) : null; };

type Found = { kind: keyof SplitTotals; heading: number; from: number; to: number; head: string[]; rows: string[][] };
function findSplits(lines: string[]): Found[] {
  return lines.flatMap((line, heading): Found[] => {
    const kind = kindOf(line);
    if (!kind) return [];
    // 제목과 표 사이의 글은 건너뛴다 — 다음 제목까지만
    let from = heading + 1;
    while (from < lines.length && !/^\s*(?:\||#)/.test(lines[from])) from++;
    if (!lines[from]?.trim().startsWith("|")) return [];
    let to = from;
    while (to < lines.length && lines[to].trim().startsWith("|")) to++;
    return [{ kind, heading, from, to, head: lines.slice(from, from + 2), rows: lines.slice(from + 2, to).map(cellsOf).filter(cells => !isTotal(cells)) }];
  });
}

/** 몫을 나눌 돈에 맞춘다 — 조금 틀린 합은 '예비' 줄(없으면 가장 큰 줄)에서 고치고, 읽을 수 없거나 많이 틀린 표는 제목과 함께 뺀다. 두 번 지나도 같다 */
export function fitSplits(markdown: string, totals: SplitTotals | undefined): string {
  const lines = markdown.split("\n");
  for (const { kind, heading, from, to, head, rows } of findSplits(lines).reverse()) {
    const total = totals?.[kind], amounts = rows.map(cells => readMan(cells[1])), whole = total ? Math.floor(total / MAN) : 0;
    const gap = whole - amounts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    const spare = rows.findIndex(cells => /^\*{0,2}예비/.test(cells[0] ?? "")), at = spare >= 0 && (amounts[spare] ?? 0) + gap >= 0 ? spare : amounts.indexOf(Math.max(...amounts.map(value => value ?? 0)));
    const fits = whole > 0 && rows.length >= 2 && amounts.every(value => value != null) && Math.abs(gap) <= whole * SLACK && (amounts[at] ?? 0) + gap >= 0;
    if (!fits) { lines.splice(heading, to - heading); continue; }
    if (gap) rows[at][1] = man((amounts[at]! + gap) * MAN);
    const rest = Array.from({ length: Math.max(0, cellsOf(head[0]).length - 2) }, () => kind === "first" ? "이 안에서 시작합니다" : "이 안에 들어와야 합니다");
    lines.splice(from, to - from, ...head, ...[...rows, ["**모두**", `**${man(total!, Math.floor)}**`, ...rest]].map(cells => `| ${cells.join(" | ")} |`));
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** 근거로 인정하는 몫 — 합이 나눌 돈과 꼭 같은 표의 금액만 */
export function splitAmounts(markdown: string, totals: SplitTotals | undefined): string[] {
  return findSplits(markdown.split("\n")).flatMap(({ kind, rows }) => {
    const amounts = rows.map(cells => readMan(cells[1])), total = totals?.[kind];
    return total && amounts.every(value => value != null) && amounts.reduce<number>((sum, value) => sum + value!, 0) === Math.floor(total / MAN) ? amounts.map(value => man(value! * MAN)) : [];
  });
}
