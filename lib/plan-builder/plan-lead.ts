/*
 * 계획서 맨 위 카드 — 결론 하나, 오늘 할 일 하나(2026-12-26 사장님: 읽고 나면 실제로 시작하게).
 * 휴대폰에서 계획서를 열면 첫 말이 숫자 띠의 '한 달에 190만 원 모자라요'였고, 무엇을 하면 되는지는 한참 아래에 있었다.
 *
 * 새로 셈하지 않는다. '한눈에 보기' 장에 적힌 글에서 그대로 뽑는다 — 첫 문단은 계산이 정한 결론(plan-money.ts)이고,
 * 카드와 본문이 다른 말을 할 수 없다. 그 꼴이 아니면(예전 계획서 · 손님이 고친 글) 카드를 그리지 않는다.
 */
export type PlanLead = { title: string; detail: string; first: string | null };

const plain = (text: string) => text.replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();

/** 마지막 장의 끝 문장 — 지시문이 '오늘 할 일 하나'로 끝맺게 한다. 그 뒤에 시스템이 돈 표를 붙이므로 맨 끝 문단이 아니라 '오늘 …'으로 끝나는 마지막 문단을 찾는다 */
function todayTask(markdown: string | undefined | null): string | null {
  const last = (markdown ?? "").split(/\n\s*\n/).reverse().map(block => plain(block).match(/(?:^|[.!?]\s+)(오늘(?=[은\s:]).{8,140}?[.!?])$/)?.[1]).find(Boolean);
  const task = last?.replace(/^오늘(?:\s*(?:할|하실)\s*일)?(?:은|:)?\s*(?:하나(?:입니다)?[,.:]?\s*)?/, "").trim();
  return task && task.length >= 8 ? task : null;
}

/** '이번 주에 할 일' 첫 줄의 첫 문장 */
function firstTask(markdown: string): string | null {
  const lines = markdown.split("\n"), at = lines.findIndex(line => /^#{2,3}\s*이번 주에 할 일/.test(line));
  if (at < 0) return null;
  const after = lines.slice(at + 1), end = after.findIndex(line => /^#{1,3}\s/.test(line));
  const item = (end < 0 ? after : after.slice(0, end)).find(line => /^\s*(?:1[.)]|[-*])\s+/.test(line));
  const text = item ? plain(item.replace(/^\s*(?:1[.)]|[-*])\s+/, "")) : "";
  return text.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? (text || null);
}

/** 결론이 길면 한 문단이 벽처럼 보인다 — 되는 길 · 지금 조건 · 계약 전에 볼 것을 문단으로 나눈다(글은 그대로) */
export const splitWay = (markdown: string) => markdown.replace(/^((?:[^\n]*[.!?] )?길은 [^\n]*?[.!?])[ \t]+(?=지금 조건 그대로는 어렵습니다\.)/m, "$1\n\n").replace(/^(지금 조건 그대로는 어렵습니다\.[^\n]*?[.!?])[ \t]+(?=건축물대장에 오피스텔)/m, "$1\n\n");

const GO = "해 볼 만합니다";

/**
 * 카드에 덧붙이는 한 줄. '길은 있습니다'면 없다 — 바로 아래 '한눈에 보기' 장이 그 길로 시작해서, 카드에 옮기면 첫 화면에
 * 같은 글이 두 번 섰다(2026-12-29 화면 점검: 아홉 줄을 한 줄로 줄여도 그 한 줄이 되풀이였다). 카드는 결론과 오늘 할 일만 말한다.
 * 결론이 '해 볼 만합니다'면 조건과 크기를 줄였다는 말까지 — 짧고, 빼면 보통 크기로도 된다고 읽힌다.
 */
export const leadLine = (lead: PlanLead): string => (lead.title === GO ? lead.detail : "");

/** summary: '한눈에 보기' 장 · closing: 마지막 장 */
export function planLead(markdown: string | undefined | null, closing?: string | null): PlanLead | null {
  if (!markdown) return null;
  const first = plain(markdown.replace(/^\s*#.*\n/, "").split(/^#{1,3}\s/m)[0]);
  const way = first.match(/^(길은 (?:있습니다|하나입니다|둘입니다))\. (.+?[.!?])(?= 지금 조건 그대로는 어렵습니다\.|$)/);
  const task = todayTask(closing) ?? firstTask(markdown);
  if (way) return { title: way[1], detail: way[2], first: task };
  // 준비 예산에 맞춰 크기를 줄였으면 카드에서도 말한다 — 조건만 보이면 보통 크기로도 된다고 읽힌다(plan-money.ts fittedNote)
  const go = first.match(/이 숫자라면 해 볼 만합니다\.(?: 조건은 (.+?)입니다\.)?( 처음 어림한 크기\([^)]*\)로 하기에는 .+?잡았습니다\.)?/);
  if (go) return { title: GO, detail: `${go[1] ? `조건은 ${go[1]}입니다.` : ""}${go[2] ?? ""}`.trim(), first: task };
  return null;
}
