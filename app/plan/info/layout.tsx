import type { ReactNode } from "react";

/* 약관·정책 — 틀은 화면이 직접 그린다(내 설정 하위 화면 SubScreen, app/plan/info/page.tsx). 예전 설정 틀(AppFrame)은 옛 2칸 아래 막대 · ← /plan 이었다 */
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
