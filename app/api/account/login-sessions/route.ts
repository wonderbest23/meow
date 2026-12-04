import { loginSessions, protectionGate, revokeLoginSession } from "../../../../lib/account-protection-server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";

export const runtime = "nodejs";

/* 로그인된 기기 — 참고 앱 login-devices · login_session_revoke(login_session_id). GET 목록(이 기기를 적고) · DELETE {id} 하나 끊기. 스위치 + 운영자만. AI 를 부르지 않는다 */
export async function GET() { const open = await protectionGate(); return "user" in open ? loginSessions(open) : open; }
export async function DELETE(request: Request) { const cross = crossSiteBlocked(request); if (cross) return cross; const open = await protectionGate(); return "user" in open ? revokeLoginSession(open, await request.json().catch(() => null)) : open; }
