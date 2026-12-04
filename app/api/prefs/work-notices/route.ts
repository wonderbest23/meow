import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { parseWorkPrefsPatch } from "../../../../lib/prefs/work-notice-prefs";
import { serverWorkPrefsStore, workNoticeOwner } from "../../../../lib/prefs/work-notice-prefs-server";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const fail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: NO_STORE });

// 대신 하는 일 알림 설정 — 로그인한 본인 것만 읽기 · 바꾸기(켜고 끄기 · 진행 알림 · 내용 숨김). 규칙은 lib/prefs/work-notice-prefs.ts, 시험은 scripts/settings-store.test.ts
async function owner() {
  const identity = await agentIdentity();
  if (!identity) return { error: fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.") };
  const alias = await workNoticeOwner(identity.userId).catch(() => null);
  if (!alias) return { error: fail(503, "WORK_NOTICE_OFF", "지금은 대신 하는 일이 꺼져 있어 바꿀 수 없어요.") };
  return { alias };
}

export async function GET() {
  const found = await owner();
  if ("error" in found) return found.error;
  try { return NextResponse.json({ prefs: await serverWorkPrefsStore().read(found.alias) }, { headers: NO_STORE }); }
  catch { return fail(503, "PREFS_NOT_READ", "알림 설정을 불러오지 못했어요."); }
}

export async function PUT(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const found = await owner();
  if ("error" in found) return found.error;
  const patch = parseWorkPrefsPatch(await request.json().catch(() => null));
  if (!patch) return fail(400, "PREFS_BAD_VALUE", "바꿀 수 없는 값이에요.");
  try { return NextResponse.json({ prefs: await serverWorkPrefsStore().write(found.alias, patch) }, { headers: NO_STORE }); }
  catch { return fail(503, "PREFS_NOT_SAVED", "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요."); }
}
