"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import PlanList from "./PlanList";
import { useAccount } from "./use-account";
import { useTalkEntry } from "./use-talk-entry";
import { appSignedOutHome, TALK_HOME_SENT_KEY, talkHomeRedirect } from "../../lib/talk/entry";

/*
 * 첫 화면을 대화로(lib/talk/entry.ts) — 대화를 쓸 수 있는 계정(운영자 · 손님에게 열면 손님도)이 이 탭에서 /plan 을 처음 열면 /plan/talk 로 보낸다(참고 앱처럼 대화가 첫 화면).
 * 로그인 전 · 대화를 못 쓰는 계정 · 상태를 모르는 동안은 아무것도 하지 않는다(그리는 것도 없다 — 아래 목록 화면은 전과 같다).
 * 한 번 보낸 뒤에는 이 탭에서 /plan 이 기존 첫 화면 그대로다(대화 화면의 왼쪽 단추 · '새 대화'가 /plan 으로 온다 — 되돌아가는 고리 막기).
 * 앱 안 · 로그인 전(쿠키는 있는데 로그인이 풀린 경우 — 미들웨어는 쿠키만 보고 지나간다)도 같은 규칙(appSignedOutHome)으로 새 대화의 로그인 안내로 보낸다.
 *   inApp · talkOn 은 서버가 넘긴다(lib/talk/app-home-server.ts). 로그인 전 보내기는 '보냈다' 표시(TALK_HOME_SENT_KEY)를 읽지도 적지도 않는다.
 */
function TalkHome({ inApp, talkOn }: { inApp: boolean; talkOn: boolean }) {
  const router = useRouter();
  const account = useAccount("/plan");
  const entry = useTalkEntry(account);
  useEffect(() => {
    if (account && !account.authenticated) {
      const signedOut = appSignedOutHome({ inApp, talkOn, signedIn: false, pathname: window.location.pathname });
      if (signedOut) router.replace(signedOut);
      return;
    }
    let sent = true;
    try { sent = sessionStorage.getItem(TALK_HOME_SENT_KEY) === "1"; } catch { /* 저장소를 못 쓰면 보내지 않는다 — 고리가 생기지 않게 */ }
    const target = talkHomeRedirect({ entry, pathname: window.location.pathname, search: window.location.search, sent });
    if (!target) return;
    try { sessionStorage.setItem(TALK_HOME_SENT_KEY, "1"); } catch { return; }
    router.replace(target);
  }, [account, entry, inApp, talkOn, router]);
  return null;
}

// /plan — 내 플랜 목록(대시보드). 앱 안 · 로그인 전이면 미들웨어가 그리기 전에 보낸다(쿠키가 없을 때)
export default function PlanHome({ inApp, talkOn }: { inApp: boolean; talkOn: boolean }) {
  return <><TalkHome inApp={inApp} talkOn={talkOn} /><PlanList /></>;
}
