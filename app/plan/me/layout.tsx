import type { Metadata } from "next";
import type { ReactNode } from "react";

/* 브라우저 탭 제목 — 화면마다 다르게(예전엔 /plan 아래가 모두 '내 사업'이었다) */
export const metadata: Metadata = { title: "내 계정 | 오늘창업" };

/* 틀은 화면이 그린다 — 내 설정 하위 화면과 같은 틀(app/plan/my/SubScreen: ← 원 + 가운데 제목 · 회색 바탕, 참고 앱 '내 계정' 실측). 예전 사업용 틀(AppFrame)은 쓰지 않는다 */
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
