import type { Metadata } from "next";
import type { ReactNode } from "react";

/* 브라우저 탭 제목만 정한다 — 화면 틀은 각 page 가 그린다 */
export const metadata: Metadata = { title: "대신 준비해 드리는 일 | 오늘창업" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
