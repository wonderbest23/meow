"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import PlanList from "./PlanList";
import { useAccount } from "./use-account";
import { useTalkEntry } from "./use-talk-entry";
import { TALK_HOME_SENT_KEY, talkHomeRedirect } from "../../lib/talk/entry";

/*
 * 첫 화면을 대화로(lib/talk/entry.ts) — 운영자 계정이 이 탭에서 /plan 을 처음 열면 /plan/talk 로 보낸다(참고 앱처럼 대화가 첫 화면).
 * 손님 · 로그인 전 · 상태를 모르는 동안은 아무것도 하지 않는다(그리는 것도 없다 — 아래 목록 화면은 전과 같다).
 * 한 번 보낸 뒤에는 이 탭에서 /plan 이 기존 첫 화면 그대로다(대화 화면의 왼쪽 단추 · '새 대화'가 /plan 으로 온다 — 되돌아가는 고리 막기).
 */
function TalkHome() {
  const router = useRouter();
  const entry = useTalkEntry(useAccount("/plan"));
  useEffect(() => {
    let sent = true;
    try { sent = sessionStorage.getItem(TALK_HOME_SENT_KEY) === "1"; } catch { /* 저장소를 못 쓰면 보내지 않는다 — 고리가 생기지 않게 */ }
    const target = talkHomeRedirect({ entry, pathname: window.location.pathname, search: window.location.search, sent });
    if (!target) return;
    try { sessionStorage.setItem(TALK_HOME_SENT_KEY, "1"); } catch { return; }
    router.replace(target);
  }, [entry, router]);
  return null;
}

// /plan — 내 플랜 목록(대시보드)
export default function PlanPage() {
  return <><TalkHome /><PlanList /></>;
}
