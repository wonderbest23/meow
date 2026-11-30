import type { ReactNode } from "react";
import { amountRanges } from "../../../../lib/client/amount-highlight";

/*
 * 사업 방향 결과의 핵심 숫자 · 낱말에 노란 형광펜(2026-11-30 사장님: "강조만 노란색 펜으로 칠해서 맥락만 보여 주면 되잖아").
 * 계획서 본문의 금액 형광펜(lib/client/amount-highlight.ts · --app-marker)과 같은 색이다. 규칙으로만 찾는다(AI 호출 없음).
 * 계획서 쪽은 CSS Custom Highlight 를 쓰지만 이름표 하나를 화면 전체가 같이 써서, 작업실에서 계획서 칸과 대화 칸이 함께 열리면 서로 지운다 —
 * 여기는 글을 <mark> 로 감싼다(저장되는 글은 그대로, 그리기만).
 *
 * 칠하는 것:
 *  - 금액 · 비율(계획서와 같은 규칙)
 *  - 숫자 + 세는 말('주 2회', '3종', '하루 20개', '6개월') · 한/두/세 + 세는 말('한 곳', '두 가지')
 *  - 따옴표로 묶은 말(‘새벽 배송’) — AI가 핵심 말을 따옴표로 묶는다
 *  - 함께 넘긴 낱말(사업 이름)
 */
const COUNTER = "(?:개월|시간|가구|가지|인분|박스|세트|개|명|곳|회|종|건|일|주|달|분|잔|번|평|km|kg)";
const COUNTED = new RegExp(`(?:(?:주|하루|한 ?달|월|매주|매일|매달|일주일에?)\\s?)?(?:\\d[\\d,.]*\\s?(?:[만천]\\s?)?${COUNTER}|(?:한|두|세|네|다섯)\\s${COUNTER})(?:\\s?(?:이상|이하|안팎|정도))?`, "g");
const QUOTED = /[‘“'"]([^‘’“”'"\n]{1,24})[’”'"]/g;

/** 글 안의 칠할 자리 [시작, 끝) — 겹치면 합친다 */
export function keyMarkRanges(text: string, words: readonly string[] = []): [number, number][] {
  const ranges: [number, number][] = [...amountRanges(text)];
  for (const match of text.matchAll(COUNTED)) ranges.push([match.index, match.index + match[0].length]);
  for (const match of text.matchAll(QUOTED)) ranges.push([match.index, match.index + match[0].length]);
  for (const word of words) {
    const clean = word.trim();
    if (clean.length < 2) continue;
    for (let at = text.indexOf(clean); at >= 0; at = text.indexOf(clean, at + clean.length)) ranges.push([at, at + clean.length]);
  }
  const merged: [number, number][] = [];
  for (const [start, end] of ranges.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end); else merged.push([start, end]);
  }
  return merged;
}

/** 칠한 글 — 칠할 곳이 없으면 글 그대로 */
export function KeyMarked({ text, words = [], className }: { text: string; words?: readonly string[]; className?: string }) {
  const ranges = keyMarkRanges(text, words);
  if (!ranges.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach(([start, end], index) => {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(<mark key={index} className={className}>{text.slice(start, end)}</mark>);
    at = end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}
