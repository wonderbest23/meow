"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { miniappHref } from "../../../lib/artifacts/archive-actions";
import type { ArtifactSummary } from "../../../lib/artifacts/types";
import { goTalkAction } from "./use-talk-extras";
import styles from "./frame.module.css";

/*
 * ☰ 서랍의 미니앱 줄 — 참고 앱 실측 12-1-a: 탭 줄 다음에 사용자 미니앱 줄(이모지 아이콘 24) + 흐린 '새 미니앱 만들기' + 회색 안내 2줄.
 *   줄 = 서랍 줄(.drawerRow — 실측 48 · 아이콘 24 · 글 17)과 같다. 미니앱 ⋯ 시트 '탭에서 빼기'로 뺀 것(inTab false)은 없다.
 *   '새 미니앱 만들기' = 보관함 시트 '미니앱' 줄과 같은 길(대화로 가서 바로 보내기 — lib/talk/send-once.ts, 실측 12-8).
 *     이미 대화 탭이면 주소를 바꾸지 않고 지금 대화에서 바로 보낸다(goTalkAction — 2026-12-07 점검 A-46: 대화 탭에서는 아무 말도 안 보내졌다)
 *   목록은 /api/artifacts — 결과물 스위치를 켠 운영자가 아니면 404 라 이 묶음이 통째로 없다
 * 대입 값: 흐린 글 #B2B2B2(탭 줄 고르지 않은 칸 실측) · 안내 13 #999999(서랍 묶음 라벨 실측). 안내 글은 우리 말.
 * 규칙 시험: scripts/artifacts-archive.test.ts
 */
export function DrawerMiniapps() {
  const [apps, setApps] = useState<ArtifactSummary[] | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch("/api/artifacts", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null))
      .then((body: { items?: ArtifactSummary[] } | null) => { if (alive) setApps(body ? (body.items ?? []).filter((item) => item.kind === "miniapp" && item.inTab !== false) : null); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  if (!apps) return null;
  return <div data-drawer-miniapps="">
    <nav className={styles.drawerList} aria-label="미니앱">
      {apps.map((app) => <Link key={app.id} href={miniappHref(app.id)} className={styles.drawerRow} data-drawer-miniapp=""><span className={styles.drawerEmoji} aria-hidden="true">{app.icon ?? "📱"}</span>{app.title}</Link>)}
      <Link href="/plan/talk" className={`${styles.drawerRow} ${styles.drawerDim}`} onClick={(event) => goTalkAction({ send: "miniapp", planId: null }, event)} data-drawer-miniapp-new=""><Plus aria-hidden="true" />새 미니앱 만들기</Link>
    </nav>
    <p className={styles.drawerNote}>장부 · 예약표처럼 자주 쓰는 작은 앱을<br />말로 만들어 여기에 두세요</p>
  </div>;
}
