"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";

/*
 * 기억(lib/talk/memory.ts)이 이 계정에 켜져 있는가 — 대화 화면(page.tsx)이 서버에서 정해 넘긴다(TALK_MEMORY_ENABLED + 운영자). 꺼지면 아래 둘 다 없다.
 *   머리줄 가운데(로고 · 이름 알약)를 누르면 대화 상대 프로필(기억)로 간다 — 참고 앱 실측 10 문서 12-2 '들어가는 길'.
 *   화면이 숨겨지거나 닫힐 때 대화 한 덩어리를 기억 하나로 정리해 달라고 보낸다(참고 앱: 앱을 열었다 닫으면 한 덩어리 — /api/talk/memory-archive).
 * 규칙 시험: scripts/talk-memory.test.ts · 화면 규칙 ⑮(scripts/ui-rules.mjs)
 */
export const TALK_PROFILE_HREF = "/plan/talk/profile";
export const TALK_MEMORY_ARCHIVE_PATH = "/api/talk/memory-archive";
const TalkMemoryOn = createContext(false);

export function TalkMemoryProvider({ on, children }: { on: boolean; children: ReactNode }) {
  return <TalkMemoryOn.Provider value={on}>{children}</TalkMemoryOn.Provider>;
}
export const useTalkMemory = () => useContext(TalkMemoryOn);

/** 화면이 숨겨질 때(앱 전환 · 탭 닫기) 한 번 — 다시 보였다가 숨겨지면 또 한 번(새 덩어리). 같은 덩어리를 두 번 보내도 서버가 한 줄로 만든다 */
export function useMemoryArchiveBeacon(on: boolean, planId: string | null | undefined) {
  useEffect(() => {
    if (!on) return;
    let sent = false;
    const send = () => {
      if (sent) return;
      sent = true;
      const body = new Blob([JSON.stringify(planId ? { planId } : {})], { type: "application/json" });
      if (!navigator.sendBeacon?.(TALK_MEMORY_ARCHIVE_PATH, body)) void fetch(TALK_MEMORY_ARCHIVE_PATH, { method: "POST", body, keepalive: true }).catch(() => undefined);
    };
    const change = () => { if (document.visibilityState === "hidden") send(); else sent = false; };
    document.addEventListener("visibilitychange", change);
    window.addEventListener("pagehide", send);
    return () => { document.removeEventListener("visibilitychange", change); window.removeEventListener("pagehide", send); };
  }, [on, planId]);
}
