/*
 * 창업 정보 카드의 노란 형광펜 — 공고 요약에서 핵심(얼마 · 몇 곳 · 얼마 동안)만 칠한다(2026-12-18 사장님: "핵심내용도 노란색 마스킹해서 아 이게 핵심이구나").
 * 규칙으로만 찾는다(AI 호출 없음) · 글은 그대로 두고 조각으로 나누기만 한다(조각을 이으면 원래 글).
 * 칠하는 것
 *   금액    '1,500만 원' · '최대 1억 원' · '5천만원 한도' · '100만원 이내' · '1억 5천만 원'
 *   비율    '30% 이상' · '2.5% 이내'
 *   혜택 · 규모를 말하는 수   N개사 · N개팀 · N개소 · N명 · N팀 · N개월 · N년 · N회 · N곳 (앞의 '최대 · 총 · 약 · 연', 뒤의 '이내 · 이하 · 이상 · 내외 · 미만 · 한도' 같이)
 * 칠하지 않는 것 — 연도('2026년' · '26년도' · "'26년") · 날짜('12월 31일' · '2026.12.31') · 차수('제3회') · 칠할 것이 없는 글(한 조각 그대로)
 * 화면: app/plan/explore/StartupInfoSection.tsx(<mark> · --app-marker). 규칙 시험: scripts/rule-startup-highlight.test.ts
 */
export type KeyPart = { text: string; key: boolean };

const BEFORE = "(?:(?:최대|최고|총|약|연간?|월)\\s?)?";
const AFTER = "(?:\\s?(?:이내|이하|이상|내외|미만|안팎|한도))?";
/** 금액 — '1억 5천만 원'처럼 큰 단위가 이어지는 것까지 */
const MONEY = `\\d[\\d,.]*\\s?(?:[조억만천]{1,2}\\s?(?:\\d[\\d,.]*\\s?[조억만천]{0,2}\\s?)*)?원`;
const PERCENT = "\\d[\\d,.]*\\s?(?:%|퍼센트)";
/** 수 + 세는 말 — 년은 한두 자리만(연도가 아니다) · '년도'는 연도 */
const COUNT = "(?:\\d{1,2}\\s?년(?!도)|\\d[\\d,]*\\s?(?:개사|개팀|개소|개월|명|팀|회|곳))";
/* 앞이 숫자 · 쉼표 · 점 · 따옴표 · '제'면 시작하지 않는다(연도 끝자리 · 날짜 · 차수) */
const KEY = new RegExp(`(?<![\\d,.'’제])${BEFORE}(?:${MONEY}|${PERCENT}|${COUNT})${AFTER}`, "g");

/** 글 → 칠한 조각 · 안 칠한 조각(이으면 원래 글, 빈 조각 없음) */
export function keyParts(text: string): KeyPart[] {
  if (!text) return [];
  const parts: KeyPart[] = [];
  let at = 0;
  for (const match of text.matchAll(KEY)) {
    const start = match.index, end = start + match[0].length;
    if (end <= start) continue;
    if (start > at) parts.push({ text: text.slice(at, start), key: false });
    const last = parts.at(-1);
    if (last?.key && start === at) last.text += match[0]; else parts.push({ text: match[0], key: true });
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), key: false });
  return parts;
}
