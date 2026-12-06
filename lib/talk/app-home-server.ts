import { headers } from "next/headers";
import { isAppRequest } from "../landing/app-download";
import { talkEnabled } from "./config";

/*
 * /plan 화면(app/plan/PlanHome.tsx)이 앱 안 · 로그인 전 규칙(lib/talk/entry.ts appSignedOutHome)을 부를 때 넘겨받는 두 값 — 서버만 안다(사용자 에이전트 · 대화 스위치).
 * 보내기 자체는 그리기 전에 미들웨어(middleware.ts)가 한다. 이 값은 쿠키가 낡아 미들웨어가 로그인으로 본 경우의 안전망에만 쓴다.
 */
export async function appHomeHints(): Promise<{ inApp: boolean; talkOn: boolean }> {
  const inApp = isAppRequest((await headers()).get("user-agent"));
  return { inApp, talkOn: inApp && talkEnabled() };
}
