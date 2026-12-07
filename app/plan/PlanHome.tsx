"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PlanList from "./PlanList";
import PlanLoading from "./PlanLoading";
import { useAccount } from "./use-account";
import { useTalkEntry } from "./use-talk-entry";
import { appSignedOutHome, talkHomeRedirect } from "../../lib/talk/entry";

/*
 * 첫 화면을 대화로(lib/talk/entry.ts) — /plan 을 열면 대화를 쓸 수 있는 계정은 열 때마다 /plan/talk 로, 로그인 전이면 새 대화의 로그인 안내로 보낸다(앱 · 웹 같다).
 * 어디로 갈지 알기 전에는 옛 사업 첫 화면(PlanList) 대신 불러오는 모양만 그린다 — 옛 화면이 잠깐 보였다 바뀌거나, 한 번 다녀온 뒤 옛 화면이 그대로 남던 것을 막는다
 * (2026-12-06 사장님: "배포했다며 하단바도 그대로인데?"). 옛 화면을 그리는 것은 대화를 못 쓰는 계정 · 대화가 꺼져 있을 때 · /plan?view=all 같은 다른 주소뿐이다.
 * 로그인 전 보내기는 보통 미들웨어(middleware.ts)가 그리기 전에 한다 — 여기는 쿠키가 낡은 경우의 안전망. inApp · talkOn 은 서버가 넘긴다(lib/talk/app-home-server.ts).
 */
export default function PlanHome({ inApp, talkOn }: { inApp: boolean; talkOn: boolean }) {
  const router = useRouter();
  const account = useAccount("/plan");
  const entry = useTalkEntry(account);
  const [stay, setStay] = useState(false);
  useEffect(() => {
    if (!account) return;
    const { pathname, search } = window.location;
    if (!account.authenticated) {
      const signedOut = appSignedOutHome({ inApp, talkOn, signedIn: false, pathname });
      if (signedOut) router.replace(signedOut); else setStay(true);
      return;
    }
    if (!entry) return;
    const target = talkHomeRedirect({ entry, pathname, search });
    if (target) router.replace(target); else setStay(true);
  }, [account, entry, inApp, talkOn, router]);
  /* 정하는 동안 빈 화면(null)이 아니라 불러오는 모양 — 앱에서는 로고 덮개가 걷힌 뒤 회색 빈 화면만 보였다(2026-12-06 · scripts/first-screen-one-hop.test.ts) */
  return stay ? <PlanList /> : <PlanLoading fullPage />;
}
