import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { signDeps, textDeps } from "../../../../lib/integrations/server";
import { checkSignature, requestSignature, SIGN_FAILURE_LINES } from "../../../../lib/integrations/sign";
import { sendText, TEXT_FAILURE_LINES } from "../../../../lib/integrations/text";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { talkIdentity } from "../../../../lib/talk/server";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const notFound = () => NextResponse.json({ error: { code: "NOT_FOUND", message: "찾을 수 없어요." } }, { status: 404, headers: NO_STORE });

/*
 * 바깥 연동 보내기 — 승인 카드의 단추 뒤. 화면은 보내기 표(서명)만 보낸다(lib/integrations/ticket.ts).
 *   text         문자 · 알림톡 보내기(lib/integrations/text.ts)
 *   sign         서명 요청 보내기(lib/integrations/sign.ts) — 문서는 서버가 보관함에서 읽는다
 *   sign_status  보낸 서명 요청 상태 다시 읽기 · 끝났으면 서명본을 보관함에(한 번)
 * 문: 로그인 + INTEGRATIONS_SEND_ENABLED(+ 연결 스위치) + 서명 열쇠 + 저장소 · 연결 열쇠 — 하나라도 없으면 404. 답에는 번호 · 글 · 열쇠가 없다(결과 한 줄 · 건수만).
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("talk-outbound", request, { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const identity = await talkIdentity();
  if (!identity) return notFound();
  const body = (await readBoundedJson(request, 14_000).catch(() => null)) as { action?: unknown; ticket?: unknown } | null;
  const action = body?.action, ticket = body?.ticket;
  if (action === "text") {
    const deps = await textDeps(identity);
    if (!deps) return notFound();
    const out = await sendText(identity.ownerHash, ticket, deps);
    if (!out.ok) return NextResponse.json({ error: { code: out.error, message: TEXT_FAILURE_LINES[out.error] } }, { status: out.error === "daily_limit" ? 429 : 409, headers: NO_STORE });
    return NextResponse.json(out, { headers: NO_STORE });
  }
  if (action === "sign" || action === "sign_status") {
    const deps = await signDeps(identity, new URL(request.url).origin);
    if (!deps) return notFound();
    const out = action === "sign" ? await requestSignature(identity.ownerHash, ticket, deps) : await checkSignature(identity.ownerHash, ticket, deps);
    if (!out.ok) return NextResponse.json({ error: { code: out.error, message: SIGN_FAILURE_LINES[out.error] } }, { status: out.error === "daily_limit" ? 429 : 409, headers: NO_STORE });
    return NextResponse.json(out, { headers: NO_STORE });
  }
  return NextResponse.json({ error: { code: "BAD_REQUEST", message: "요청을 읽지 못했어요." } }, { status: 400, headers: NO_STORE });
}
