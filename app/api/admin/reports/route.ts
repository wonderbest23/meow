import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSupabase } from "../../../../lib/persistence";
import { ADMIN_REPORTS_TEXT as T, contentReportsTableOn } from "../../../../lib/reports/report-config";
import { adminReportView } from "../../../../lib/reports/reports";
import { reportStore } from "../../../../lib/reports/reports-server";
import { isMissingSchemaError } from "../../../../lib/schema-readiness";
import { hasAdminSession } from "../../../../lib/support-chat/admin-auth";

export const runtime = "nodejs";

// 어드민 신고 목록 — 최신순 읽기와 '처리함' 표시(lib/reports/reports.ts). 표가 꺼져 있거나 없으면 빈 목록 + 까닭(신고는 메일로 받는다).

const patchSchema = z.object({ id: z.string().uuid(), status: z.enum(["open", "handled"]) });

function privateJson(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}
async function authorize() {
  if (await hasAdminSession("support")) return null;
  return privateJson({ error: { code: "ADMIN_AUTH_REQUIRED", message: T.needLogin } }, { status: 401 });
}
const OFF_NOTE = T.offNote;
const MISSING_NOTE = T.missingNote;

export async function GET() {
  const unauthorized = await authorize();
  if (unauthorized) return unauthorized;
  const store = reportStore();
  if (!store) return privateJson({ reports: [], note: getServerSupabase() && !contentReportsTableOn() ? OFF_NOTE : null });
  try {
    return privateJson({ reports: (await store.list(300)).map(adminReportView), note: null });
  } catch (error) {
    if (isMissingSchemaError(error as { code?: string })) return privateJson({ reports: [], note: MISSING_NOTE });
    console.error("[admin/reports] list failed", error);
    return privateJson({ error: { code: "REPORT_LIST_FAILED", message: T.listError } }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const unauthorized = await authorize();
  if (unauthorized) return unauthorized;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return privateJson({ error: { code: "BAD_REQUEST", message: T.badRequest } }, { status: 400 });
  const store = reportStore();
  if (!store) return privateJson({ error: { code: "REPORTS_OFF", message: OFF_NOTE } }, { status: 409 });
  try {
    const row = await store.mark(parsed.data.id, parsed.data.status, new Date().toISOString());
    if (!row) return privateJson({ error: { code: "NOT_FOUND", message: T.notFound } }, { status: 404 });
    return privateJson({ report: adminReportView(row) });
  } catch (error) {
    if (isMissingSchemaError(error as { code?: string })) return privateJson({ error: { code: "REPORTS_OFF", message: MISSING_NOTE } }, { status: 409 });
    console.error("[admin/reports] update failed", error);
    return privateJson({ error: { code: "REPORT_UPDATE_FAILED", message: T.updateFailed } }, { status: 500 });
  }
}
