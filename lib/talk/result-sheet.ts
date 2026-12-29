import { onTalkFrame } from "./entry";

/*
 * 결과물 시트(app/plan/talk/TalkResultSheet.tsx — 화면 위에 iframe 으로 연 계획서 · 홈페이지) 안에는 결과만 산다.
 * 시트 안에서 아래 화면으로 가면 시트를 연 창이 그 화면으로 간다(components/result-sheet-gate.tsx 한 곳 — 링크 · 주소 이동 모두).
 *   결제(/plan/pay)       카드 결제창은 카드사 화면 · 앱으로 넘어갔다 돌아온다. 작은 틀 안에 갇히면 그 화면이 안 뜨거나 앱에서 못 돌아온다
 *                         (2026-12-29 시험 결제: 시트로 연 홈페이지에서 제작을 신청하니 결제창이 시트 안에 떴다)
 *   대화 틀의 화면(탭 다섯 · 미니앱)   시트 안에 앱이 한 번 더 그려진다
 * 규칙 시험: scripts/rule-files-open-result.test.ts · 화면 scripts/ui-rules.d/files-open-result.mjs
 */
export const RESULT_SHEET = "[data-talk-sheet]";

export const leavesResultSheet = (path: string): boolean => path === "/plan/pay" || path.startsWith("/plan/pay/") || onTalkFrame(path);

/** 지금 문서가 결과물 시트 안이면 시트를 연 창, 아니면 null */
export function resultSheetHost(): Window | null {
  try { return window.frameElement?.closest(RESULT_SHEET) ? window.parent : null; } catch { return null; }
}
