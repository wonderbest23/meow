import { authenticatorBegin, authenticatorConfirm, authenticatorDisable, authenticatorStatus, protectionGate } from "../../../../lib/account-protection-server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";

export const runtime = "nodejs";

/*
 * 계정 2단계 인증(인증 앱) — 참고 앱 authenticator_enroll_begin · enroll_confirm · disable 과 같은 일을 로그인 서버(Supabase Auth TOTP)로.
 * GET 켜짐 여부 · POST 등록 시작(QR · 비밀 문자열) · PUT {factorId, code} 확인 · DELETE {code} 끄기. 스위치 ACCOUNT_PROTECTION_ENABLED + 운영자만(아니면 404). AI 를 부르지 않는다
 */
export async function GET() { const open = await protectionGate(); return "user" in open ? authenticatorStatus(open) : open; }
export async function POST(request: Request) { const cross = crossSiteBlocked(request); if (cross) return cross; const open = await protectionGate(); return "user" in open ? authenticatorBegin(open) : open; }
export async function PUT(request: Request) { const cross = crossSiteBlocked(request); if (cross) return cross; const open = await protectionGate(); return "user" in open ? authenticatorConfirm(open, await request.json().catch(() => null)) : open; }
export async function DELETE(request: Request) { const cross = crossSiteBlocked(request); if (cross) return cross; const open = await protectionGate(); return "user" in open ? authenticatorDisable(open, await request.json().catch(() => null)) : open; }
