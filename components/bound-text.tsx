import { Fragment, type ReactNode } from "react";
import { BUBBLE_MAX_EM, lineBreakRuns, NOWRAP_MAX_EM, tagTailRuns } from "../lib/talk/line-breaks";
import { keyOn, keyRanges, type KeyMark } from "../lib/talk/key-values";
import { KeyValue } from "./talk-key-value";

/*
 * 화면에 그리는 글 — 숫자 · 괄호 · 따옴표 · 기호가 든 낱말과 숫자 + 단위는 줄이 안 바뀌는 묶음(white-space: nowrap · data-nobreak), 나머지는 bindLineBreaks 글(lib/talk/line-breaks.ts).
 * 줄은 빈칸에서만 바뀐다. 상한보다 넓은 낱말을 나눈 조각 사이에는 줄바꿈 자리(<wbr />)를 둔다(옆으로 넘치지 않게).
 * 말풍선 · 연결 카드 뒤 말풍선 · 비교 카드 · 모두 보기가 모두 이 함수로 그린다. 저장 · 복사 글은 그대로(그릴 때만).
 * 2026-12-10 점검 9차: WORD JOINER 만으로는 iOS WebKit 이 여는 괄호 뒤에서 줄을 바꿨다. 10차: 낱말 안('226,' / '400원' · '4.72%' / '예요' · "'" / '어벤져스')에서 바꿨다.
 * 12 · 13차: 묶음 바로 뒤 빈칸 하나는 data-gap 조각(white-space: normal) — 줄 첫머리에 빈칸이 남지 않는다.
 * 집중 값(2026-12-12 사장님 '가격 쪽에는 굵기 볼드 처리해서') — 말풍선 자리는 글 안의 금액 · 비율 꼴을, 카드가 표의 역할(key)을 넘기면 그 꼴을 굵은 조각(KeyValue)으로 감싼다.
 *   묶음은 그대로 나누고(같은 조각 · 같은 빈칸) 조각 안에서만 감싸므로 줄바꿈 자리 · 글자는 하나도 바뀌지 않는다(scripts/rule-key-values.test.ts 6 · rule-text-letters-kept).
 * 규칙 시험: scripts/rule-line-break-binding.test.ts · scripts/ui-rules.d/line-break-binding.mjs · scripts/ui-rules.d/key-values.mjs
 */
export const NOBREAK_STYLE = { whiteSpace: "nowrap" } as const;
/** 묶음 바로 뒤 빈칸 — pre-wrap 말풍선 안에서도 줄 첫머리 · 끝에서 사라지는 빈칸(2026-12-10 점검 12차 17: WebKit 이 묶음 경계에서 줄을 바꿔 ' 이하)이'처럼 빈칸으로 줄이 시작했다) */
export const GAP_STYLE = { whiteSpace: "normal" } as const;
/** 말풍선 글의 집중 값 — 금액 · 비율 꼴(data/talk/card-text.json emphasis.bubble) */
const BUBBLE_KEY: KeyMark = { kind: "bubble", role: "amount" };

/** 조각 글 가운데 [from, from + 길이) 와 겹치는 집중 값 자리를 굵은 조각으로 — 나머지 글은 그대로 */
function marked(text: string, from: number, ranges: readonly [number, number][], key: KeyMark): ReactNode {
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    const left = Math.max(start - from, 0), right = Math.min(end - from, text.length);
    if (right <= left || right <= at) continue;
    if (left > at) pieces.push(text.slice(at, left));
    pieces.push(<KeyValue key={pieces.length} kind={key.kind} role={key.role}>{text.slice(Math.max(left, at), right)}</KeyValue>);
    at = right;
  }
  if (!pieces.length) return text;
  if (at < text.length) pieces.push(text.slice(at));
  return pieces;
}

/**
 * place: 그리는 자리 — "bubble"(말풍선 · 넓은 글 자리 BUBBLE_MAX_EM) · 없으면 카드 · 모두 보기 · 문서 보기(NOWRAP_MAX_EM). 2026-12-10 점검 17차 13
 * key: 카드의 집중 값 역할(표의 종류 · 역할) — 그 글 안의 금액 · 비율 꼴을 굵게. 말풍선 자리는 넘기지 않아도 금액 · 비율을 굵게(BUBBLE_KEY)
 */
export function boundText(text: string, place?: "bubble", key?: KeyMark): ReactNode {
  const runs = lineBreakRuns(text, place === "bubble" ? BUBBLE_MAX_EM : NOWRAP_MAX_EM);
  const mark = key ?? (place === "bubble" ? BUBBLE_KEY : undefined);
  const ranges = mark && keyOn(mark.kind, mark.role) ? keyRanges(runs.map((run) => run.text).join(""), mark.kind) : [];
  if (!ranges.length && runs.length === 1 && !runs[0]!.keep) return runs[0]!.text;
  let from = 0;
  return runs.map((run, index) => {
    const body = ranges.length && !run.gap ? marked(run.text, from, ranges, mark!) : run.text;
    from += run.text.length;
    return <Fragment key={index}>
      {run.wbr ? <wbr /> : null}
      {run.keep ? <span data-nobreak="" style={NOBREAK_STYLE}>{body}</span> : run.gap ? <span data-gap="" style={GAP_STYLE}>{body}</span> : body}
    </Fragment>;
  });
}

/**
 * 글 + 끝의 작은 표(믿을 수 있는 픽 알약 · 서명 상태 표) — 글은 boundText 와 같은 묶음으로 그리고, 마지막 묶음(또는 마지막 낱말)과 표를 줄이 안 바뀌는 한 묶음으로 둔다.
 * 표만 홀로 다음 줄에 서지 않는다. 끝 묶음 + 표가 폭 상한을 넘으면 묶지 않고 표는 사이 빈칸 뒤(옆으로 넘치지 않게). 나눔은 lib/talk/line-breaks.ts tagTailRuns 한 곳
 * 2026-12-11 사장님 '믿을수있는픽 이게 옆에 그냥 카테고리 하나로 제목 옆에 표시되고' · 규칙 시험 scripts/rule-card-text-plain.test.ts · scripts/ui-rules.d/card-text-plain.mjs
 */
export function boundTextWithTag(text: string, tag: ReactNode): ReactNode {
  const { runs, tail } = tagTailRuns(text);
  const piece = (run: { text: string; keep: boolean; wbr?: boolean; gap?: boolean }, index: number) => (
    <Fragment key={index}>
      {run.wbr ? <wbr /> : null}
      {run.keep ? <span data-nobreak="" style={NOBREAK_STYLE}>{run.text}</span> : run.gap ? <span data-gap="" style={GAP_STYLE}>{run.text}</span> : run.text}
    </Fragment>
  );
  return <>{runs.map(piece)}{tail !== null ? <span data-nobreak="" style={NOBREAK_STYLE}>{tail}{" "}{tag}</span> : <><span data-gap="" style={GAP_STYLE}>{" "}</span>{tag}</>}</>;
}
