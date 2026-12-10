import { Fragment, type ReactNode } from "react";
import { lineBreakRuns } from "../lib/talk/line-breaks";

/*
 * 화면에 그리는 글 — 괄호 둘레는 줄이 안 바뀌는 묶음(white-space: nowrap · data-nobreak), 나머지는 bindLineBreaks 글(lib/talk/line-breaks.ts).
 * 말풍선 · 연결 카드 뒤 말풍선 · 비교 카드 · 모두 보기가 모두 이 함수로 그린다. 저장 · 복사 글은 그대로(그릴 때만).
 * 2026-12-10 점검 9차: WORD JOINER 만으로는 iOS WebKit 이 여는 괄호 뒤에서 줄을 바꿨다. 규칙 시험: scripts/rule-line-break-binding.test.ts · scripts/ui-rules.d/line-break-binding.mjs
 */
export const NOBREAK_STYLE = { whiteSpace: "nowrap" } as const;
export function boundText(text: string): ReactNode {
  const runs = lineBreakRuns(text);
  if (runs.length === 1 && !runs[0]!.keep) return runs[0]!.text;
  return runs.map((run, index) => (run.keep ? <span key={index} data-nobreak="" style={NOBREAK_STYLE}>{run.text}</span> : <Fragment key={index}>{run.text}</Fragment>));
}
