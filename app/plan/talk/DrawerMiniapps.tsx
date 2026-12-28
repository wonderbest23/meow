"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { miniappHref } from "../../../lib/artifacts/archive-actions";
import type { ArtifactSummary } from "../../../lib/artifacts/types";
import { goTalkAction } from "./use-talk-extras";
import styles from "./frame.module.css";

/*
 * ☰ 서랍의 미니앱 줄 — 참고 앱 실측 12-1-a: 탭 줄 다음에 사용자 미니앱 줄(이모지 아이콘 24) + '새 미니앱 만들기'. 참고 앱의 흐린 글 · 회색 안내 2줄은 두지 않는다(2026-12-29 — 못 누르는 줄로 보이고, 설명은 만들 때 대화가 묻는다).
 *   줄 = 서랍 줄(.drawerRow — 실측 48 · 아이콘 24 · 글 17)과 같다. 미니앱 ⋯ 시트 '탭에서 빼기'로 뺀 것(inTab false)은 없다.
 *   '새 미니앱 만들기' = 보관함 시트 '미니앱' 줄과 같은 길(대화로 가서 바로 보내기 — lib/talk/send-once.ts, 실측 12-8).
 *     이미 대화 탭이면 주소를 바꾸지 않고 지금 대화에서 바로 보낸다(goTalkAction — 2026-12-07 점검 A-46: 대화 탭에서는 아무 말도 안 보내졌다)
 *   목록은 /api/artifacts — 결과물 스위치를 켠 운영자가 아니면 404 라 이 묶음이 통째로 없다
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
      <Link href="/plan/talk" className={styles.drawerRow} onClick={(event) => goTalkAction({ send: "miniapp", planId: null }, event)} data-drawer-miniapp-new=""><Plus aria-hidden="true" />새 미니앱 만들기</Link>
    </nav>
  </div>;
}
