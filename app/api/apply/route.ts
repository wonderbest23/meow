import { NextResponse } from "next/server";
import { APPLY_FAILURE_LINES, type ApplyFailure } from "../../../lib/apply/copy";
import { applyDeps, applyOwner } from "../../../lib/apply/server";
import { mineApply, submitApply } from "../../../lib/apply/service";
import { readBoundedJson } from "../../../lib/http/bounded-json";
import { isSameOriginRequest } from "../../../lib/http/same-origin";
import { enforceRateLimit } from "../../../lib/rate-limit";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
/** 같은 사이트에서 온 요청인가 — 프록시 뒤에서 주소의 출처가 달라도 Host 가 같으면 같다(lib/agent/remote/server.ts crossSiteBlocked 와 같은 판단) */
function sameSite(request: Request) {
  if (isSameOriginRequest(request)) return true;
  const origin = request.headers.get("origin"), host = request.headers.get("host");
  try { return Boolean(origin && host && new URL(origin).host === host); } catch { return false; }
}
const fail = (error: ApplyFailure, status: number, extra: Record<string, unknown> = {}) => NextResponse.json({ error: { code: error, message: APPLY_FAILURE_LINES[error], ...extra } }, { status, headers: NO_STORE });

/*
 * 신청(lib/apply) — 손님 길. 스위치(APPLY_REQUEST_ENABLED)가 꺼졌거나 저장소가 없으면 무엇보다 먼저 404.
 *   GET  ?card=<신청 카드 번호>  그 카드로 낸 신청의 상태(없으면 request: null) — 값 · 운영자 메모는 돌려주지 않는다
 *   POST { card, kind, values, consents }  신청 — 검증 · 동의 둘 · 하루 한도 · 같은 카드 한 건은 lib/apply/service.ts 가. 답에는 상태만
 * 상태를 바꾸는 길은 여기 없다(운영자만 — app/api/admin/apply). AI 를 부르지 않는다.
 */
export async function GET(request: Request) {
  const deps = applyDeps();
  if (!deps) return fail("not_found", 404);
  const owner = await applyOwner();
  if (!owner) return fail("not_found", 404);
  const mine = await mineApply(deps, owner, new URL(request.url).searchParams.get("card")).catch(() => "error" as const);
  if (mine === "bad") return fail("bad_request", 400);
  if (mine === "error") return fail("save_failed", 503);
  return NextResponse.json({ request: mine }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const deps = applyDeps();
  if (!deps) return fail("not_found", 404);
  if (!sameSite(request)) return fail("bad_request", 403);
  const limited = await enforceRateLimit("apply-request", request, { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  const owner = await applyOwner();
  if (!owner) return fail("not_found", 404);
  const body = await readBoundedJson(request, 16_000).catch(() => null);
  const out = await submitApply(deps, owner, body).catch(() => ({ ok: false as const, error: "save_failed" as const }));
  if (!out.ok) return fail(out.error, out.error === "daily_limit" ? 429 : out.error === "save_failed" ? 503 : 400, { ...("fields" in out && out.fields ? { fields: out.fields } : {}), ...("missing" in out && out.missing ? { missing: out.missing } : {}) });
  return NextResponse.json({ ok: true, request: out.request, duplicate: out.duplicate }, { headers: NO_STORE });
}
