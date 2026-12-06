"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useT } from "../../../../../../../../lib/i18n/client";
import { scheduleDetailHref } from "../../../../../../../../lib/talk/profile-view";
import { ScreenBackdrop } from "../../../../../../../../components/screen-backdrop";
import profile from "../../../../profile.module.css";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← 원 → 그 예약 상세)를 먼저 그린다(route-loading 시험) — 날짜 · 줄은 진짜 화면이 뜬 뒤에 */
export default function Loading() {
  const tr = useT();
  const { id } = useParams<{ id: string }>();
  return <main className={profile.page} aria-busy="true" data-screen-bg="white">
    <ScreenBackdrop />
    <Link href={scheduleDetailHref(String(id ?? ""))} className={profile.back} aria-label={tr("profile.back.detail")}><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
  </main>;
}
