import PlanHome from "./PlanHome";
import { appHomeHints } from "../../lib/talk/app-home-server";

/*
 * /plan — 내 플랜 목록(대시보드). 화면은 app/plan/PlanHome.tsx(클라이언트)가 그린다.
 * 앱 안(OneulstartApp) · 로그인 전이면 미들웨어(middleware.ts)가 그리기 전에 새 대화의 로그인 안내(/plan/talk)로 보낸다(lib/talk/entry.ts appSignedOutHome).
 * 여기서는 쿠키가 낡은 경우의 화면 안전망에 쓸 두 값(앱 안인가 · 대화가 켜졌나)만 넘긴다. 웹 브라우저는 전과 같다.
 */
export const dynamic = "force-dynamic";

export default async function PlanPage() {
  const { inApp, talkOn } = await appHomeHints();
  return <PlanHome inApp={inApp} talkOn={talkOn} />;
}
