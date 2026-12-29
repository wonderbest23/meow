import type { Metadata } from "next";
import PlanShell from "./PlanShell";
import SkipLink from "./SkipLink";
import theme from "../../components/workspace-theme.module.css";
import { AppThemeBoot, AppThemeSync } from "../../components/app-theme";
import AppPushSync from "../../components/app-push-sync";
import { AppLockGate } from "../../components/app-lock-gate";
import { ResultSheetGate } from "../../components/result-sheet-gate";

/* 로그인한 사람의 작업 화면 — 홈과 다른 제목, 검색에는 올리지 않는다(app/robots.ts 도 /plan 을 막는다) */
export const metadata: Metadata = { title: "내 사업 | 오늘창업", robots: { index: false, follow: false } };

/**
 * /plan 이하 모든 화면이 고정 레일 셸을 공유한다.
 *
 * plan-ui 클래스는 globals.css의 사이트 전역 버튼 정규화
 * (모든 button에 14px 라운드·굵기 800 강제, svg 숨김)에서
 * 이 영역을 빼내는 표식이다. 덕분에 여기서는 모듈 CSS가 그대로 먹는다.
 */
export default function PlanLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`plan-ui ${theme.theme}`} data-workspace-theme="light">
      {/* 화면 테마(시스템/라이트/다크) — 그리기 전에 붙이고, 이 화면을 떠나면 뗀다 */}
      <AppThemeBoot />
      <AppThemeSync />
      <SkipLink />
      {/* 앱 안에서만: 알림 기기 등록 · 진행 표시 맞추기 · 휴대폰 금고 갱신(웹 브라우저에서는 아무것도 하지 않는다) */}
      <AppPushSync />
      {/* 결과물 시트 안이면 결제 · 탭 화면은 시트를 연 창에서(lib/talk/result-sheet.ts) */}
      <ResultSheetGate><PlanShell>{children}</PlanShell></ResultSheetGate>
      {/* 앱 잠금을 켠 기기에서만 잠긴 화면(lib/app-lock.ts) — 켜지 않았으면 아무것도 그리지 않는다 */}
      <AppLockGate />
    </div>
  );
}
