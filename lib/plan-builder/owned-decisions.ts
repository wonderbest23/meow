/*
 * 한 장이 맡아 정하는 일을 다른 장이 '아직 정하지 않았다'고 쓰지 못하게 지운다(코드가 검사한다, AI 0회).
 *
 * 장은 서로를 보지 못한 채 따로 쓰인다. 판매 방식 장은 결제 수단 · 영업시간 · 마감 시각 · 남은 상품 처리를 하나로 정하는데,
 * 지시문으로 "다른 장은 정하지 않았다고 쓰지 않는다"고 해도 가격 장이 "팔지 못한 도시락을 어떻게 처리할지는 아직 정하지 않았습니다(확인 필요)"라고 썼다
 * (2026-11-29 실제 결제 샘플 두 편 모두). 돈 내고 받은 문서 안에서 두 장이 서로 다른 말을 한다.
 * 그래서 지시문에 더해, 맡지 않은 장의 본문에서 '맡은 장의 일 + 정하지 않았다'가 한 문장에 있으면 그 문장을 뺀다.
 * 문장을 고쳐 쓰지 않고 빼기만 한다 — 지어내지 않는다. 표의 줄과 제목은 건드리지 않는다(표가 깨지지 않게).
 */
export const DECISION_OWNER = "strategy/distribution";

/** 판매 방식 장이 정하는 일을 가리키는 말 */
const OWNED_TOPIC = /(?:남은|남는|남긴|팔지\s?못한|못\s?판|안\s?팔린|팔리지\s?않은)\s?(?:상품|도시락|음식|메뉴|빵|반찬|재고|물량|수량|제품|것|몫)|결제\s?수단|영업\s?시간|쉬는\s?날|휴무일|마감\s?시각|예약\s?(?:받는\s?)?방법/;
/** 아직 정하지 않았다 · 나중에 정한다 · 대표가 정한다 */
const UNDECIDED = /정하지\s?않았|정해지지\s?않았|아직\s?(?:정하지|미정|못\s?정)|미정입니다|미정이라|\(확인\s?필요\)|(?:대표님?(?:이|가|께서)?|직접)\s?정(?:합니다|해야|할\s?일)|정해야\s?합니다|\d+\s?주차에\s?정(?:합니다|한다|함)|나중에\s?정/;

function dropSentences(text: string, removed: string[]): string {
  // 마침표 · 물음표 · 느낌표 뒤 빈칸에서 문장을 나눈다. 숫자 사이의 점(1.5배)은 뒤에 빈칸이 없어 나뉘지 않는다
  const parts = text.split(/(?<=[.!?。])\s+/);
  const kept = parts.filter(sentence => {
    if (OWNED_TOPIC.test(sentence) && UNDECIDED.test(sentence)) { removed.push(sentence.trim()); return false; }
    return true;
  });
  return kept.join(" ");
}

/**
 * sectionKey 장의 본문에서, 판매 방식 장이 맡은 일을 '정하지 않았다'고 쓴 문장을 뺀다.
 * 판매 방식 장 자신과, 그 장이 없는 계획서(present 에 없음)는 그대로 둔다.
 */
export function removeUndecidedOwned(markdown: string, sectionKey: string, present: ReadonlySet<string>): { markdown: string; removed: string[] } {
  if (sectionKey === DECISION_OWNER || !present.has(DECISION_OWNER)) return { markdown, removed: [] };
  const removed: string[] = [];
  const lines = markdown.split("\n").flatMap(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("|") || trimmed.startsWith("#") || !OWNED_TOPIC.test(line) || !UNDECIDED.test(line)) return [line];
    const bullet = line.match(/^(\s*(?:[-*+]|\d+[.)]|ㅇ|□|·)\s+)([\s\S]*)$/);
    const body = dropSentences(bullet ? bullet[2] : line, removed);
    // 문장을 빼고 남은 글이 없으면 그 줄(목록 항목 · 문단)을 통째로 뺀다
    if (!body.trim()) return [];
    return [bullet ? `${bullet[1]}${body}` : body];
  });
  return removed.length ? { markdown: lines.join("\n").replace(/\n{3,}/g, "\n\n"), removed } : { markdown, removed };
}
