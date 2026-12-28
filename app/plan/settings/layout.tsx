import type { Metadata } from "next";
import type { ReactNode } from "react";

/* 내 설정이 여는 예전 주소의 화면(화면 · 알림 설정 · 로그아웃 · 회원 탈퇴) — 화면마다 자기 틀(SubScreen)을 둔다 */
export const metadata: Metadata = { title: "내 설정 | 오늘창업" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
