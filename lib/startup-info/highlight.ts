/*
 * 창업 정보 카드의 노란 형광펜 — 공고 요약에서 핵심(얼마 · 몇 곳 · 얼마 동안)만 칠한다(2026-12-18 사장님: "핵심내용도 노란색 마스킹해서 아 이게 핵심이구나").
 * 규칙으로만 찾는다(AI 호출 없음) · 글은 그대로 두고 조각으로 나누기만 한다(조각을 이으면 원래 글).
 * 칠하는 것
 *   금액    '1,500만 원' · '최대 1억 원' · '5천만원 한도' · '100만원 이내' · '1억 5천만 원'
 *   비율    '30% 이상' · '2.5% 이내'
 *   혜택 · 규모를 말하는 수   N개사 · N개팀 · N개소 · N명 · N팀 · N개월 · N년 · N회 · N곳 (앞의 '최대 · 총 · 약 · 연', 뒤의 '이내 · 이하 · 이상 · 내외 · 미만 · 한도' 같이)
 * 칠하지 않는 것 — 연도('2026년' · '26년도' · "'26년") · 날짜('12월 31일' · '2026.12.31') · 차수('제3회') · 칠할 것이 없는 글(한 조각 그대로)
 * 화면: app/plan/explore/StartupInfoSection.tsx(<mark> · --app-marker). 규칙 시험: scripts/rule-startup-highlight.test.ts
 * 2026-12-19 — 카드 요약은 혜택 낱말도 칠한다(summaryParts). 글에서 금액을 뽑아 따로 보여 주지는 않는다(틀린 금액을 낸다 — scripts/startup-info.test.ts H). 규칙 시험: scripts/rule-startup-useful.test.ts
 */
import { NOT_CLAUSE, WON_END } from "../client/amount-highlight";
import { BENEFIT_SOURCE } from "./benefits";

export type KeyPart = { text: string; key: boolean };

const BEFORE = "(?:(?:최대|최고|총|약|연간?|월)\\s?)?";
const AFTER = "(?:\\s?(?:이내|이하|이상|내외|미만|안팎|한도))?";
/** 금액 — '1억 5천만 원'처럼 큰 단위가 이어지는 것까지. 단위(조 · 억 · 만 · 천 · 백)가 붙거나 네 자리 이상인 수만 금액이다('3원칙'의 '3원'은 아니다).
 *  이어지는 조각마다 단위가 꼭 있어야 한다 — 숫자만 이어지는 글에서 되짚기가 불어나지 않게(긴 숫자열에도 바로 끝난다). */
const NUM = "\\d[\\d,.]*";
const UNIT = "[조억만천백]{1,2}";
/* '원' 뒤는 금액 끝 꼴 한 곳(lib/client/amount-highlight.ts WON_END) — '7조 원상복구' · '3억 원칙'의 '원'은 낱말 첫 글자다(규칙 시험: scripts/rule-key-values.test.ts 8) */
const MONEY = `(?:${NUM}\\s?${UNIT}\\s?(?:${NUM}\\s?${UNIT}\\s?){0,3}|\\d{1,3}(?:,\\d{3})+\\s?|\\d{4,}\\s?)${WON_END}`;
const PERCENT = "\\d[\\d,.]*\\s?(?:%|퍼센트)";
/** 수 + 세는 말 — 년은 한두 자리만(연도가 아니다) · '년도'는 연도 */
const COUNT = "(?:\\d{1,2}\\s?년(?!도)|\\d[\\d,]*\\s?(?:개사|개팀|개소|개월|명|팀|회|곳))";
/* 앞이 숫자 · 따옴표이거나 숫자 뒤의 쉼표 · 점이면 시작하지 않는다(연도 끝자리 · 날짜 · 숫자 가운데 — '1,000원,2,000원'의 둘째는 금액 · PR #961 대조 3차). 낱말 첫머리 '제'에 붙은 차수 · 조항(제3회 · 제7조)도 아니다 — '제' 꼴은 금액 꼴 한 곳(lib/client/amount-highlight.ts NOT_CLAUSE).
   '결제 · 공제'처럼 '제'로 끝나는 낱말 뒤의 금액은 칠한다(2026-12-20 PR #961 대조) */
const NOT_AFTER = `(?<![\\d'’])(?<!\\d[,.])${NOT_CLAUSE}`;
const KEY = new RegExp(`${NOT_AFTER}${BEFORE}(?:${MONEY}|${PERCENT}|${COUNT})${AFTER}`, "g");
/** 글 → 칠한 조각 · 안 칠한 조각(이으면 원래 글, 빈 조각 없음) */
export function keyParts(text: string): KeyPart[] {
  return partsBy(text, KEY);
}
/** 카드 요약 칠하기 — 금액 · 비율 · 수(keyParts) + 혜택 낱말(keypoint.ts 혜택 표에서 만든 글) */
export function summaryParts(text: string, benefitSource: string = BENEFIT_SOURCE): KeyPart[] {
  return partsBy(text, new RegExp(`${NOT_AFTER}${BEFORE}(?:${MONEY}|${PERCENT}|${COUNT})${AFTER}|${benefitSource}`, "g"));
}

function partsBy(text: string, pattern: RegExp): KeyPart[] {
  if (!text) return [];
  const parts: KeyPart[] = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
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
