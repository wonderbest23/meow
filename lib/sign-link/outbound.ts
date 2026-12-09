import { NextResponse } from "next/server";
import { readSignTicket } from "../integrations/ticket";
import { SIGN_LINK_FAILURE_LINES, type SignLinkFailure } from "./copy";
import { signLinkDeps } from "./server";
import { cancelLink, createLink, linkStatus, ownerPdf, relink, type Meta } from "./service";

/*
 * /api/talk/outbound 의 자체 서명 링크 갈래 — 표의 provider 가 "own" 일 때만 여기서 답하고, 아니면 null(예전 길 그대로).
 *   sign         [서명 링크 만들기] — 손님이 먼저 넣은 서명(owner_mark: 이름 · 획)을 함께 받을 수 있다 → { live, link }
 *   sign_status  상태 다시 읽기(열람 · 끝남 · 거절 · 취소) · 끝났으면 서명본을 모음함에(한 번)
 *   sign_cancel  기다림일 때 요청 취소
 *   sign_relink  새 링크 받기(옛 링크는 끊김) — 링크는 카드 · 기록에 저장하지 않아 다시 열면 이 길로만 다시 받는다
 *   sign_pdf     서명본 PDF 바이트(카드의 [서명본 보기])
 * 답에는 토큰 해시 · 기록 · 받은 분 IP 가 없다. 링크(토큰)는 만든 그 답에 한 번만 — 기록 · 오류 글에 남기지 않는다.
 */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const OWN_ACTIONS = new Set(["sign", "sign_status", "sign_cancel", "sign_relink", "sign_pdf"]);
const failed = (error: SignLinkFailure) => NextResponse.json({ error: { code: error, message: SIGN_LINK_FAILURE_LINES[error] } }, { status: error === "daily_limit" ? 429 : error === "not_found" ? 404 : 409, headers: NO_STORE });
export const requestMeta = (request: Request): Meta => ({ ip: request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for"), agent: request.headers.get("user-agent") });

export async function ownOutbound(owner: string, request: Request, body: { action?: unknown; ticket?: unknown; owner_mark?: unknown } | null): Promise<Response | null> {
  if (!body || typeof body.action !== "string" || !OWN_ACTIONS.has(body.action)) return null;
  const deps = signLinkDeps(new URL(request.url).origin);
  if (!deps) return null;
  const ticket = await readSignTicket(body.ticket, deps.key, deps.now());
  if (!ticket || ticket.provider !== "own") return null;
  const meta = requestMeta(request);
  if (body.action === "sign") {
    const out = await createLink(owner, body.ticket, body.owner_mark ?? null, meta, deps);
    return out.ok ? NextResponse.json({ ok: true, live: out.live, link: out.link }, { headers: NO_STORE }) : failed(out.error);
  }
  if (body.action === "sign_status") {
    const out = await linkStatus(owner, body.ticket, deps);
    return out.ok ? NextResponse.json(out, { headers: NO_STORE }) : failed(out.error);
  }
  if (body.action === "sign_cancel") {
    const out = await cancelLink(owner, body.ticket, meta, deps);
    return out.ok ? NextResponse.json({ ok: true, state: "canceled", line: out.line }, { headers: NO_STORE }) : failed(out.error);
  }
  if (body.action === "sign_relink") {
    const out = await relink(owner, body.ticket, meta, deps);
    return out.ok ? NextResponse.json({ ok: true, link: out.link }, { headers: NO_STORE }) : failed(out.error);
  }
  const out = await ownerPdf(owner, body.ticket, deps);
  if (!out.ok) return failed(out.error);
  return new Response(new Blob([out.bytes as BlobPart], { type: "application/pdf" }), { headers: { ...NO_STORE, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="signed.pdf"; filename*=UTF-8''${encodeURIComponent(out.name)}`, "X-Content-Type-Options": "nosniff" } });
}
