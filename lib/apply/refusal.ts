import type { ApplyFieldError } from "./domain";

/*
 * 서버(/api/apply)가 신청을 거절했을 때 신청서 시트가 보일 것 — 화면(app/plan/talk/TalkApply.tsx 의 내기)과 규칙 시험이 같은 표를 쓴다.
 *   ① 폼에 보이는 까닭이 늘 하나 이상이다 — 꼬리표를 붙일 자리(이 시트에 있는 칸 · 빠진 동의)가 있으면 꼬리표로, 없으면 단추 위 한 줄로.
 *      서버가 이 시트에 없는 칸을 잘못이라고 답하면(앱과 서버의 칸 표가 배포 사이에 어긋난 때) 꼬리표를 붙일 곳이 없다 — 그때 꼬리표도 한 줄도 없이
 *      폼으로 돌아오던 틈이 있었다(2026-12-22 다른 모델 대조). 같은 틈의 쌍둥이: 이 시트의 칸에 앱이 모르는 잘못 종류를 답하면 꼬리표에 넣을 글이 없다(빈 꼬리표)
 *      — 글 없는 꼬리표는 붙이지 않고, 그 까닭도 단추 위 한 줄로 간다
 *   ② 같은 까닭을 두 번 말하지 않는다 — 꼬리표가 말한 까닭은 단추 위에서 또 말하지 않는다(2026-12-22 사장님: 두 번이나 뜨는 게 난잡)
 * 규칙 시험: scripts/apply-request.test.ts 15 · 화면 규칙: scripts/ui-rules.d/apply-sheet-simple.mjs ⑭
 */

/** 앱이 꼬리표 글(apply.err.<종류>)을 가진 잘못 종류 — 타입(ApplyFieldError)과 한 가지라도 어긋나면(빠져도 · 남아도) 타입 검사에서 걸린다 */
const TAG_KINDS: Record<ApplyFieldError, true> = { required: true, option: true, phone: true, email: true, date: true, length: true, private: true };
const tagKind = (kind: unknown): kind is ApplyFieldError => typeof kind === "string" && Object.prototype.hasOwnProperty.call(TAG_KINDS, kind);

/** 단추 위 한 줄의 종류 — 하루 한도 · 받지 못함. 글은 화면이 고른다(apply.err.daily · apply.err.failed) */
export type RefusalLine = "daily" | "failed";

export type RefusalShown = {
  /** 꼬리표를 붙일 칸 — 서버가 잘못이라고 한 칸 가운데 이 시트에 있고, 앱이 그 잘못 종류의 글을 가진 칸만(칸 표 순서) */
  marked: Record<string, ApplyFieldError>;
  /** 서버가 동의가 빠졌다고 답했다 — 동의 줄의 꼬리표는 동의가 실제로 빠져 있는 동안만 보인다 */
  lack: boolean;
  /** 단추 위 한 줄 — 꼬리표로 말하지 못하는 까닭만. 없으면 null */
  line: RefusalLine | null;
};

export function refusalShown(input: { code?: string; wrong?: Record<string, ApplyFieldError>; sheetFields: readonly string[]; allAgreed: boolean }): RefusalShown {
  const marked: Record<string, ApplyFieldError> = {};
  // 서버 답은 믿지 않는다 — 칸 이름은 이 시트의 표에서, 잘못 종류는 앱이 글을 가진 것만
  for (const id of input.sheetFields) {
    const kind: unknown = input.wrong?.[id];
    if (tagKind(kind)) marked[id] = kind;
  }
  const lack = input.code === "consent";
  // 꼬리표가 그 까닭을 말하는가 — 칸 잘못은 이 시트의 칸에 붙었을 때, 동의는 실제로 빠져 있을 때
  const tagged = (input.code === "fields" && Object.keys(marked).length > 0) || (lack && !input.allAgreed);
  return { marked, lack, line: input.code === "daily_limit" ? "daily" : tagged ? null : "failed" };
}
