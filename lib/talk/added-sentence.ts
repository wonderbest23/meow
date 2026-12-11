/*
 * 코드가 AI 답에 덧붙이는 문장의 자리 — 한 곳.
 * 2026-12-11 손님 대화 점검 28차 17: 정책자금 답에 코드가 넣은 '아직 열기 전이라면 …' 문장이 답의 첫마디('울산에서 카페를 준비 중이시군요 …') 앞에 서서
 *   답이 말 중간부터 시작했고, 같은 '소상공인정책자금 사이트나 전화 1533-0100' 안내가 두 번 나왔다.
 * 2026-12-11 점검 29차 17: AI 가 같은 두 문장을 상태 덩어리에서 그대로 옮겨 답의 맨 끝(자금 목록 · 주의 · 재단 안내 다음)에 두었다 — 조건이 맨 끝이라 지금 받을 수 있다고 읽혔다.
 * 규칙: ① 덧붙인 문장은 답의 첫 문단 앞에 서지 않는다 — 관련된 사실을 이미 말한 문단(anchor) 바로 뒤, 그런 문단이 없으면 첫 문단 바로 뒤(한 문단뿐이면 그 뒤)
 *   ② 그 문단 안에 목록(번호 · 글머리 줄)이 이어지면 목록 앞 — 첫마디와 목록 사이(목록보다 먼저 읽히게)
 *   ③ 먼저 말해야 하는 문장을 AI 가 늦게(목록 뒤 · 셋째 문단 이후) 말했으면 그 문장을 같은 자리로 옮긴다(liftAfterOpening) — 남기지 않고, 두 번 해도 같다
 *   ④ 답이 이미 준 안내(같은 사이트 이름 · 같은 전화번호)를 다시 넣지 않는 것은 부르는 쪽이 표의 짧은 문장으로 고른다(lib/facts/policy-funds.ts preOpeningTail)
 * 규칙 시험: scripts/rule-added-sentence-after-opening.test.ts
 */
export const PARAGRAPH_BREAK = /\n[ \t]*\n/;
/** 목록 줄 — 줄 첫머리의 'N. ' · 'N) ' · '- ' · '• ' */
export const LIST_LINE = /^[ \t]*(?:\d{1,2}[.)]|[-•])[ \t]+\S/m;

/** 문단으로 나눈다(빈 문단은 뺀다) */
export const paragraphsOf = (text: string): string[] => text.split(PARAGRAPH_BREAK).filter((paragraph) => paragraph.trim());

/** 문단 안 목록이 시작하는 자리(목록 앞 글이 있을 때만 — 없으면 -1) */
function listStart(paragraph: string): number {
  const match = LIST_LINE.exec(paragraph);
  return match && match.index > 0 && paragraph.slice(0, match.index).trim() ? match.index : -1;
}

/** addition 을 제 문단으로 — anchor 에 맞는 첫 문단 바로 뒤, 없으면 첫 문단 바로 뒤. 그 문단 안에 목록이 이어지면 목록 앞. 빈 답 · 빈 문장은 그대로 */
export function addAfterOpening(text: string, addition: string, anchor?: (paragraph: string) => boolean): string {
  const extra = addition.trim();
  if (!text.trim() || !extra) return text;
  const paragraphs = paragraphsOf(text);
  const found = anchor ? paragraphs.findIndex(anchor) : -1;
  const at = found >= 0 ? found : 0;
  const host = paragraphs[at]!;
  const split = listStart(host);
  const head = split >= 0 ? host.slice(0, split).trim() : "";
  if (split >= 0 && (!anchor || found < 0 || anchor(head))) {
    return [...paragraphs.slice(0, at), head, extra, host.slice(split).trim(), ...paragraphs.slice(at + 1)].join("\n\n");
  }
  return [...paragraphs.slice(0, at + 1), extra, ...paragraphs.slice(at + 1)].join("\n\n");
}

/** 문장으로 나눈다 — 문장 끝(. ? !) 뒤 빈칸, 숫자 뒤 마침표('1. ')는 끝이 아니다 */
const sentencesOf = (paragraph: string): string[] => paragraph.split(/(?<=[^\d\s][.!?])[ \t]+/).filter((sentence) => sentence.trim());

/** 첫마디 뒤 · 목록 앞에 있는가 — 첫 문단(목록 앞 부분) 또는 첫 문단 바로 다음 문단이고, 그보다 앞에 목록 줄이 없을 때 */
function early(paragraphs: readonly string[], index: number, sentence: string): boolean {
  if (index === 0) { const split = listStart(paragraphs[0]!); return split < 0 || paragraphs[0]!.indexOf(sentence) < split; }
  return index === 1 && !LIST_LINE.test(paragraphs[0]!);
}

/**
 * 먼저 말해야 하는 문장(lead)을 AI 가 늦게 말했으면 첫마디 바로 뒤(목록 앞)로 옮긴다. follow 는 그 문장과 같은 문단에서 함께 옮기는 문장(예: 예비창업자 문장).
 * 문단이 그 문장들뿐이면 문단째, 아니면 그 문장들만 빼서 옮긴다(남은 글은 그대로). 이미 앞에 있거나 없으면 그대로 — 두 번 해도 같다
 */
export function liftAfterOpening(text: string, lead: (sentence: string) => boolean, follow: (sentence: string) => boolean = () => false): string {
  if (!text.trim()) return text;
  const paragraphs = paragraphsOf(text);
  const index = paragraphs.findIndex((paragraph) => sentencesOf(paragraph).some(lead));
  if (index < 0) return text;
  const sentences = sentencesOf(paragraphs[index]!);
  const first = sentences.find(lead)!;
  if (early(paragraphs, index, first)) return text;
  const moved = sentences.filter((sentence) => lead(sentence) || follow(sentence));
  const rest = moved.reduce((paragraph, sentence) => paragraph.replace(sentence, ""), paragraphs[index]!).replace(/[ \t]{2,}/g, " ").replace(/^[ \t]+|[ \t]+$/gm, "").trim();
  const left = [...paragraphs.slice(0, index), ...(rest ? [rest] : []), ...paragraphs.slice(index + 1)].join("\n\n");
  return left.trim() ? addAfterOpening(left, moved.join(" ")) : moved.join(" ");
}
