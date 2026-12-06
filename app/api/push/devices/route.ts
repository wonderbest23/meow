import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { deviceInput, DEVICE_ID } from "../../../../lib/push/devices";
import { PUSH_DEVICE_COOKIE, pushDevicesServer } from "../../../../lib/push/logout";
import { pushAccount, vapidConfig, webPushEnabled } from "../../../../lib/push/web-push";
import { pushJson, pushServiceDeps } from "../../../../lib/push/app-server";
import { isAppRegistration, registerPushDevice } from "../../../../lib/push/service";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { talkIdentity } from "../../../../lib/talk/server";
import { seesOperatorFeatures } from "../../../../lib/landing/editor-preview";

export const runtime = "nodejs";

/*
 * 알림 받을 기기(웹 푸시) — 명세 06 의 POST/DELETE /api/push/devices(앱 푸시도 같은 길 · 같은 표 push_devices).
 *   GET     { enabled, publicKey } — 켜져 있고 열쇠가 있을 때만 공개 열쇠(비밀값 아님)를 준다. 브라우저가 구독을 만들 때 쓴다
 *   POST    { device_id, endpoint, keys:{p256dh, auth}, content_hidden? } → { ok, account } — 기기 등록(같은 브라우저는 한 줄)
 *   DELETE  { device_id } — 그 기기 줄 지우기(알림 끄기 · 로그아웃)
 * 앱(아이폰 · 안드로이드)은 같은 POST 에 { deviceId, token, platform:'ios'|'android', … } 을 보낸다 → lib/push/service.ts(PUSH_ENABLED · 운영자,
 *   provider 'apns' | 'fcm' 을 채워 같은 표의 다른 줄로). 앱 로그아웃은 DELETE /api/push/devices/:deviceId.
 * 운영자 + WEB_PUSH_ENABLED="1" 일 때만(새 기능은 운영자만 · 기본 꺼짐). AI 를 부르지 않는다.
 */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const fail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: NO_STORE });

async function gate() {
  const identity = await talkIdentity();
  if (!identity) return { ok: false as const, response: fail(401, "LOGIN_REQUIRED", "로그인이 필요해요.") };
  if (!seesOperatorFeatures(identity) || !webPushEnabled() || !vapidConfig()) return { ok: false as const, response: fail(404, "PUSH_CLOSED", "아직 준비 중이에요.") };
  return { ok: true as const, identity };
}

export async function GET() {
  const identity = await talkIdentity();
  const config = vapidConfig();
  const open = Boolean(seesOperatorFeatures(identity) && webPushEnabled() && config);
  return NextResponse.json(open ? { enabled: true, publicKey: config!.publicKey } : { enabled: false, publicKey: null }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("push-devices", request, { limit: 20, windowMs: 60_000, message: "잠시 후 다시 해 주세요." });
  if (limited) return limited;
  const body = await readBoundedJson(request, 4_000).catch(() => null);
  // 앱 등록은 앱 길로(웹 푸시 스위치와 따로 — PUSH_ENABLED)
  if (isAppRegistration(body)) return pushJson(await registerPushDevice(await agentIdentity(), body, pushServiceDeps()));
  const open = await gate();
  if (!open.ok) return open.response;
  const checked = deviceInput(open.identity.userId, body);
  if (!checked.ok) return fail(400, "PUSH_BAD_DEVICE", "알림을 켜지 못했어요. 다시 해 주세요.");
  try {
    await pushDevicesServer().upsert(checked.input, new Date());
    const response = NextResponse.json({ ok: true, account: await pushAccount(open.identity.userId) }, { headers: NO_STORE });
    // 로그아웃 때 이 기기 줄을 지우려고 기기 번호만 적어 둔다(비밀값 아님 · 1년)
    response.cookies.set(PUSH_DEVICE_COOKIE, checked.input.deviceId, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 365 * 24 * 3600 });
    return response;
  } catch {
    return fail(503, "PUSH_NOT_SAVED", "지금은 알림을 켜지 못했어요. 잠시 후 다시 해 주세요.");
  }
}

export async function DELETE(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const identity = await talkIdentity();
  if (!identity) return fail(401, "LOGIN_REQUIRED", "로그인이 필요해요.");
  const body = await readBoundedJson(request, 1_000).catch(() => null) as { device_id?: unknown } | null;
  const deviceId = typeof body?.device_id === "string" && DEVICE_ID.test(body.device_id) ? body.device_id : "";
  if (!deviceId) return fail(400, "PUSH_BAD_DEVICE", "기기를 찾지 못했어요.");
  try {
    // 끄기는 스위치 · 운영자와 상관없이 늘 된다(켜 둔 기기를 못 끄는 일이 없게)
    const removed = await pushDevicesServer().remove(identity.userId, deviceId);
    const response = NextResponse.json({ ok: true, removed }, { headers: NO_STORE });
    response.cookies.delete(PUSH_DEVICE_COOKIE);
    return response;
  } catch {
    return fail(503, "PUSH_NOT_SAVED", "지금은 알림을 끄지 못했어요. 잠시 후 다시 해 주세요.");
  }
}
