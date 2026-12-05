"use client";

import { useEffect } from "react";
import { ghostTags } from "../../../lib/push/notice-sync";
import { markRunSeen, syncShownNotices } from "../../../lib/push/web-client";

/*
 * 그리지 않는 부품 — 진행 중인 일 카드가 화면에 보이면(참고 앱: 작업 화면을 열면 · 앱이 앞으로 오면)
 *   1) 이 기기의 그 작업 알림을 닫고 서버에 '봤음'(미뤄 둔 알림 버림 · 다른 기기 알림 닫기 — 명세 04 규칙 10)
 *   2) 한 화면에 한 번, 진행 중 작업 목록과 맞춰 목록에 없는 작업 알림을 닫는다(규칙 12)
 * 웹 푸시가 꺼져 있으면(서비스워커 없음) 아무것도 하지 않는다.
 */
let synced = false;
export function TalkNoticeSync({ runId }: { runId: string }) {
  useEffect(() => {
    const seen = () => { if (document.visibilityState === "visible") void markRunSeen(runId); };
    seen();
    if (!synced) { synced = true; void syncShownNotices((shown, active) => ghostTags(shown, active)); }
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [runId]);
  return null;
}
