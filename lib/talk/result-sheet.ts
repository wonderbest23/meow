import { STUDIO_PATH, studioTabParam } from "../plan-builder/studio";
import { onTalkFrame } from "./entry";

/*
 * 결과물 시트(app/plan/talk/TalkResultSheet.tsx — 화면 위에 iframe 으로 연 계획서 · 홈페이지) 안에는 결과만 산다.
 * 시트 안에서 아래 화면으로 가면 시트를 연 창이 그 화면으로 간다(components/result-sheet-gate.tsx 한 곳 — 링크 · 주소 이동 모두).
 *   결제(/plan/pay)       카드 결제창은 카드사 화면 · 앱으로 넘어갔다 돌아온다. 작은 틀 안에 갇히면 그 화면이 안 뜨거나 앱에서 못 돌아온다
 *                         (2026-12-29 시험 결제: 시트로 연 홈페이지에서 제작을 신청하니 결제창이 시트 안에 떴다)
 *   대화 틀의 화면(탭 다섯 · 미니앱)   시트 안에 앱이 한 번 더 그려진다
 *   작업실의 대화 칸       결과 자리에 옛 대화가 들어앉는다(2026-12-29 화면 점검 두 번 — ‹ 와 [이어서 작성]). 작업실은 주소만 바꿔 칸을 고르므로 Studio.tsx 가 칸을 바꾸는 세 자리에서 openOutsideSheet 로 보낸다
 * 규칙 시험: scripts/rule-files-open-result.test.ts · 화면 scripts/ui-rules.d/files-open-result.mjs
 */
export const RESULT_SHEET = "[data-talk-sheet]";

export const leavesResultSheet = (path: string, search = ""): boolean => path === "/plan/pay" || path.startsWith("/plan/pay/") || onTalkFrame(path) || (path === STUDIO_PATH && (studioTabParam(new URLSearchParams(search).get("tab")) ?? "chat") === "chat");

/** 지금 문서가 결과물 시트 안이면 시트를 연 창, 아니면 null */
export function resultSheetHost(): Window | null {
  try { return window.frameElement?.closest(RESULT_SHEET) ? window.parent : null; } catch { return null; }
}

/** 시트 안이면 시트를 연 창이 그 주소로 가고 true — 시트 밖이면 아무것도 하지 않고 false */
export function openOutsideSheet(href: string): boolean {
  const host = resultSheetHost();
  if (!host) return false;
  host.location.assign(new URL(href, window.location.href).href);
  return true;
}
