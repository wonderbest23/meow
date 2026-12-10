import { Fragment, type ReactNode } from "react";
import { lineBreakRuns } from "../lib/talk/line-breaks";

/*
 * 화면에 그리는 글 — 숫자 · 괄호 · 따옴표 · 기호가 든 낱말과 숫자 + 단위는 줄이 안 바뀌는 묶음(white-space: nowrap · data-nobreak), 나머지는 bindLineBreaks 글(lib/talk/line-breaks.ts).
 * 줄은 빈칸에서만 바뀐다. 상한보다 넓은 낱말을 나눈 조각 사이에는 줄바꿈 자리(<wbr />)를 둔다(옆으로 넘치지 않게).
 * 말풍선 · 연결 카드 뒤 말풍선 · 비교 카드 · 모두 보기가 모두 이 함수로 그린다. 저장 · 복사 글은 그대로(그릴 때만).
 * 2026-12-10 점검 9차: WORD JOINER 만으로는 iOS WebKit 이 여는 괄호 뒤에서 줄을 바꿨다. 10차: 낱말 안('226,' / '400원' · '4.72%' / '예요' · "'" / '어벤져스')에서 바꿨다.
 * 규칙 시험: scripts/rule-line-break-binding.test.ts · scripts/ui-rules.d/line-break-binding.mjs
 */
export const NOBREAK_STYLE = { whiteSpace: "nowrap" } as const;
export function boundText(text: string): ReactNode {
  const runs = lineBreakRuns(text);
  if (runs.length === 1 && !runs[0]!.keep) return runs[0]!.text;
  return runs.map((run, index) => (
    <Fragment key={index}>
      {run.wbr ? <wbr /> : null}
      {run.keep ? <span data-nobreak="" style={NOBREAK_STYLE}>{run.text}</span> : run.text}
    </Fragment>
  ));
}
