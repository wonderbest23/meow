import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../lib/rate-limit";
import { SIGN_PUBLIC_FAILURE } from "../../../lib/sign-link/copy";
import { requestMeta } from "../../../lib/sign-link/outbound";
import { signLinkDeps } from "../../../lib/sign-link/server";
import { declineLink, publicDocument, publicSignedPdf, signLink, viewLink } from "../../../lib/sign-link/service";

export const runtime = "nodejs";

/*
 * 받은 사람의 서명 링크 화면(app/sign/[token]) 뒤 — 로그인 없음 · 토큰은 주소가 아니라 몸(JSON)으로 받는다(이 API 의 주소 · 기록에 토큰이 남지 않게).
 *   view      화면 값(문서 이름 · 보낸 사람 · 서명할 사람 · 기한 · 상태) — 처음이면 열람 시각을 남긴다
 *   document  원본 PDF(요청 때 지문과 같을 때만)       sign  이름 · 동의 · 서명 그림 → 서명(한 번만) · 서명본을 요청한 계정 모음함에
 *   decline   거절(까닭은 고르는 값만)                 signed  서명본 PDF(서명한 뒤에만)
 * 틀린 · 지난 · 취소된 토큰 · 스위치 꺼짐은 모두 같은 404 한 줄. 사이트 밖 요청 막기 · 횟수 제한 · 캐시 금지. AI 를 부르지 않는다.
 */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
const gone = () => NextResponse.json({ error: { code: "gone", message: SIGN_PUBLIC_FAILURE.gone } }, { status: 404, headers: NO_STORE });
const pdf = (name: string, bytes: Uint8Array) => new Response(new Blob([bytes as BlobPart], { type: "application/pdf" }), { headers: { ...NO_STORE, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`, "X-Content-Type-Options": "nosniff" } });

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("sign-link-public", request, { limit: 40, windowMs: 60_000 });
  if (limited) return limited;
  const deps = signLinkDeps(new URL(request.url).origin);
  if (!deps) return gone();
  const body = (await readBoundedJson(request, 40_000).catch(() => null)) as { action?: unknown; token?: unknown } | null;
  const meta = requestMeta(request);
  const token = body?.token;
  switch (body?.action) {
    case "view": {
      const view = await viewLink(token, meta, deps);
      return view ? NextResponse.json({ ok: true, view }, { headers: NO_STORE }) : gone();
    }
    case "document": {
      const out = await publicDocument(token, deps);
      return out ? pdf(out.name, out.bytes) : gone();
    }
    case "signed": {
      const out = await publicSignedPdf(token, deps);
      return out ? pdf(out.name, out.bytes) : gone();
    }
    case "sign":
    case "decline": {
      // 서명 · 거절은 더 좁게 — 한 사람이 틀린 이름을 계속 넣어 보지 않게
      const tight = await enforceRateLimit("sign-link-submit", request, { limit: 10, windowMs: 10 * 60_000 });
      if (tight) return tight;
      const out = body.action === "sign" ? await signLink(token, body, meta, deps) : await declineLink(token, body, meta, deps);
      if (out.ok) return NextResponse.json({ ok: true, view: out.view }, { headers: NO_STORE });
      if (out.error === "gone") return gone();
      return NextResponse.json({ error: { code: out.error, message: SIGN_PUBLIC_FAILURE[out.error] } }, { status: out.error === "busy" ? 503 : 409, headers: NO_STORE });
    }
    default:
      return NextResponse.json({ error: { code: "bad_request", message: SIGN_PUBLIC_FAILURE.busy } }, { status: 400, headers: NO_STORE });
  }
}
