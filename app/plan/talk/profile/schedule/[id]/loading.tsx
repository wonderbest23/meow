"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useT } from "../../../../../../lib/i18n/client";
import { profileHref } from "../../../../../../lib/talk/profile-view";
import { ScreenBackdrop } from "../../../../../../components/screen-backdrop";
import profile from "../../profile.module.css";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← 원)를 먼저 그린다(route-loading 시험) — 이름 · 카드는 진짜 화면이 뜬 뒤에 */
export default function Loading() {
  const tr = useT();
  return <main className={profile.page} aria-busy="true" data-screen-bg="white">
    <ScreenBackdrop />
    <Link href={profileHref("scheduled")} className={profile.back} aria-label={tr("profile.back.scheduled")}><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
  </main>;
}
