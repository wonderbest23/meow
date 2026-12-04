import { protectionGate, revokeOtherSessions } from "../../../../../lib/account-protection-server";
import { crossSiteBlocked } from "../../../../../lib/agent/remote/server";

export const runtime = "nodejs";

/* 다른 기기 모두 로그아웃 — 참고 앱 login_session_revoke_others(). 로그인 서버의 others 로그아웃 + 표에 끊음 표시. 스위치 + 운영자만. AI 를 부르지 않는다 */
export async function POST(request: Request) { const cross = crossSiteBlocked(request); if (cross) return cross; const open = await protectionGate(); return "user" in open ? revokeOtherSessions(open) : open; }
