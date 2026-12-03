"use client";

import { ChevronRight, FolderSearch } from "lucide-react";
import type { ReactNode } from "react";
import BusinessAppChrome from "../BusinessAppChrome";
import { EmptyState } from "../BusinessEmptyState";
import PlanLoading from "../PlanLoading";
import frame from "../chat/page.module.css";
import { AppButton } from "../../../components/app-button";

export const BOARD_TITLE = "대신 준비해 드리는 일";

/* 실행판 · 준비 화면의 틀 — 머리줄(제목 · 뒤로)과 왼쪽 목록은 다른 /plan 화면과 같다 */
export function AgentFrame({ title, subtitle, backHref, children }: { title: string; subtitle?: string; backHref?: string; children: ReactNode }) {
  return <main className={frame.page}><BusinessAppChrome title={title} subtitle={subtitle} backHref={backHref}>{children}</BusinessAppChrome></main>;
}

export function AgentLoading({ title = BOARD_TITLE }: { title?: string }) {
  return <AgentFrame title={title}><PlanLoading fill variant="compact" note="화면을 불러오고 있어요" /></AgentFrame>;
}

/** 사업이나 일을 찾지 못했을 때 — 한 줄과 갈 곳 하나 */
export function AgentMissing({ title, href, label }: { title: string; href: string; label: string }) {
  return <EmptyState icon={FolderSearch} title={title} actions={<AppButton variant="primary" href={href}>{label}<ChevronRight size={18} aria-hidden="true" /></AppButton>} />;
}
