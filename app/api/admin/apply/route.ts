import { NextResponse } from "next/server";
import { APPLY_FAILURE_LINES, type ApplyFailure } from "../../../../lib/apply/copy";
import { applyDeps } from "../../../../lib/apply/server";
import { adminListApply, adminMemoApply, adminMoveApply } from "../../../../lib/apply/service";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { hasAdminSession } from "../../../../lib/support-chat/admin-auth";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const fail = (error: ApplyFailure, status: number) => NextResponse.json({ error: { code: error, message: APPLY_FAILURE_LINES[error] } }, { status, headers: NO_STORE });

/*
 * 관리자 신청 목록(lib/apply) — 스위치가 꺼졌으면 404, 다음은 관리자 세션(없으면 401), 그다음에만 저장소를 본다.
 *   GET    최신순 목록(값 · 상태 · 메모)
 *   PATCH  { id, expected, state }  상태 옮기기(화면이 본 상태일 때만 · 표의 다음 상태로만) · { id, memo }  메모 저장
 * 신청 값(이름 · 휴대폰)은 이 화면에서만 본다 — 문자 · 메일 · 기록에는 없다.
 */
export async function GET() {
  const deps = applyDeps();
  if (!deps) return fail("not_found", 404);
  if (!(await hasAdminSession("support"))) return fail("admin_login", 401);
  try {
    return NextResponse.json({ requests: await adminListApply(deps) }, { headers: NO_STORE });
  } catch {
    return fail("save_failed", 503);
  }
}

export async function PATCH(request: Request) {
  const deps = applyDeps();
  if (!deps) return fail("not_found", 404);
  if (!(await hasAdminSession("support"))) return fail("admin_login", 401);
  const body = (await readBoundedJson(request, 8_000).catch(() => null)) as Record<string, unknown> | null;
  const out = await (body && "memo" in body ? adminMemoApply(deps, body) : adminMoveApply(deps, body)).catch(() => ({ ok: false as const, error: "save_failed" as const }));
  if (!out.ok) return fail(out.error, out.error === "conflict" ? 409 : out.error === "not_found" ? 404 : out.error === "save_failed" ? 503 : 400);
  return NextResponse.json({ request: out.request }, { headers: NO_STORE });
}
