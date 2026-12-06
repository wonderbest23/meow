"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useT } from "../../../../../../lib/i18n/client";
import { ScreenBackdrop } from "../../../../../../components/screen-backdrop";
import { profileHref } from "../../../../../../lib/talk/profile-view";
import styles from "../../profile.module.css";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← 원)를 먼저 그린다(route-loading 시험) — 제목 · 본문은 진짜 화면이 뜬 뒤에 */
export default function Loading() {
  const tr = useT();
  return <main className={`${styles.page} ${styles.detail}`} aria-busy="true" data-screen-bg="white">
    <ScreenBackdrop />
    <Link href={profileHref("memory")} className={styles.back} aria-label={tr("profile.back.memory")}><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
  </main>;
}
