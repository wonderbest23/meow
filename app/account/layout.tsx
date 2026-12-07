import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppThemeBoot, AppThemeSync } from "../../components/app-theme";

/* 로그인·계정 복구 화면 — 홈과 다른 제목, 검색에는 올리지 않는다(app/robots.ts 도 /account 를 막는다). 고객센터는 자기 제목이 있다 */
export const metadata: Metadata = { title: "로그인 | 오늘창업", robots: { index: false, follow: false } };

/*
 * 화면 테마(시스템 / 라이트 / 다크 — lib/client/app-theme.ts)는 로그인 · AI 동의 화면에도 걸린다. 기본은 라이트 그대로(고른 적 없으면 예전 모양).
 * 2026-12-07 사이트 점검 A-60: '시스템' + 기기 어두움인데 로그인 · 동의 화면만 밝고 대화 탭부터 갑자기 어두워졌다. 규칙 시험: scripts/app-theme.test.ts
 */
export default function AccountLayout({ children }: { children: ReactNode }) {
  return <><AppThemeBoot /><AppThemeSync />{children}</>;
}
