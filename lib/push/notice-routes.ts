import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { agentDeps, crossSiteBlocked } from "../agent/remote/server";
import { runOwnedBy } from "../agent/remote/active-runs";
import { workNoticeStore } from "../agent/remote/notices";
import { readBoundedJson } from "../http/bounded-json";
import { enforceRateLimit } from "../rate-limit";
import { talkIdentity } from "../talk/server";
import { DEVICE_ID } from "./devices";
import { PUSH_DEVICE_COOKIE, pushDevicesServer } from "./logout";
import { DISMISS_MS, SLOT, type Announcement } from "./notice-sync";
import { dismissStoreServer, pushAnnouncement, pushClear } from "./server";
import { vapidConfig, webPushEnabled } from "./web-push";

/*
 * 알림 남은 규칙의 길 네 개(app/api/push/*) — 운영자 + WEB_PUSH_ENABLED + VAPID 열쇠일 때만(새 기능은 운영자만 · 기본 꺼짐). AI 를 부르지 않는다.
 *   POST /api/push/web-read    { run } — 이 기기에서 그 작업을 열었다: 미뤄 둔 알림을 버리고 다른 기기 알림을 닫는다(참고 앱 read · 1-6)
 *                              { hidden: true } — '내용 숨김'을 켰다: 모든 기기의 떠 있는 알림을 닫는다
 *   POST /api/push/dismiss     { tag } — 손님이 알림을 밀어 지웠다(서비스워커가 보냄): 이 기기 · 이 자리 48시간 안 보냄
 *   POST /api/push/announce    { kind: notice, title, body, link?, audience: me } — 운영자 공지(운영자 본인 브라우저로). 광고 수신 동의는 내 계정 › 동의 표(계정 기록, /api/account/consents) · 앱 공지는 #644(/api/push/notice)
 */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const fail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: NO_STORE });
const ok = (body: Record<string, unknown>) => NextResponse.json(body, { headers: NO_STORE });

async function gate(request: Request | null, bucket: string) {
  if (request) {
    const cross = crossSiteBlocked(request);
    if (cross) return { ok: false as const, response: cross };
    const limited = await enforceRateLimit(bucket, request, { limit: 30, windowMs: 60_000, message: "잠시 후 다시 해 주세요." });
    if (limited) return { ok: false as const, response: limited };
  }
  const identity = await talkIdentity();
  if (!identity) return { ok: false as const, response: fail(401, "LOGIN_REQUIRED", "로그인이 필요해요.") };
  if (!agentDeps.isOperator(identity.email) || !webPushEnabled() || !vapidConfig()) return { ok: false as const, response: fail(404, "PUSH_CLOSED", "아직 준비 중이에요.") };
  return { ok: true as const, identity };
}
const deviceCookie = async () => { const value = (await cookies()).get(PUSH_DEVICE_COOKIE)?.value ?? ""; return DEVICE_ID.test(value) ? value : null; };

export async function readRoute(request: Request) {
  const open = await gate(request, "push-read");
  if (!open.ok) return open.response;
  const body = await readBoundedJson(request, 500).catch(() => null) as { run?: unknown; hidden?: unknown } | null;
  // '내용 숨김'을 켰다 — 다른 기기에 이미 뜬 알림을 모두 닫는다(참고 앱 set_notification_content_hidden · w10.java:17700–17738)
  if (body?.hidden === true) { const cleared = await pushClear(open.identity.userId, "*", await deviceCookie()).catch(() => ({ status: "failed" })); return ok({ ok: true, cleared: cleared.status === "sent" }); }
  const runId = typeof body?.run === "string" ? body.run : "";
  if (!SLOT.test(`work:${runId}`)) return fail(400, "PUSH_BAD_RUN", "작업을 찾지 못했어요.");
  if (!(await runOwnedBy(runId, open.identity))) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  await workNoticeStore().dropDeferred(`work:${runId}`, Number.MAX_SAFE_INTEGER).catch(() => undefined);
  const cleared = await pushClear(open.identity.userId, `work:${runId}`, await deviceCookie()).catch(() => ({ status: "failed" }));
  return ok({ ok: true, cleared: cleared.status === "sent" });
}

export async function dismissRoute(request: Request) {
  const open = await gate(request, "push-dismiss");
  if (!open.ok) return open.response;
  const body = await readBoundedJson(request, 500).catch(() => null) as { tag?: unknown } | null;
  const tag = typeof body?.tag === "string" ? body.tag : "";
  const deviceId = await deviceCookie();
  if (!SLOT.test(tag) || !tag.startsWith("work:") || !deviceId) return fail(400, "PUSH_BAD_TAG", "알림을 찾지 못했어요.");
  // 남의 기기 줄이면 기억하지 않는다
  const mine = (await pushDevicesServer().active(open.identity.userId).catch(() => [])).some((device) => device.deviceId === deviceId);
  if (!mine) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  try { await dismissStoreServer().dismiss(deviceId, tag, new Date(Date.now() + DISMISS_MS)); return ok({ ok: true }); }
  catch { return fail(503, "PUSH_NOT_SAVED", "지금은 저장하지 못했어요."); }
}

export async function announceRoute(request: Request) {
  const open = await gate(request, "push-announce");
  if (!open.ok) return open.response;
  const body = await readBoundedJson(request, 2_000).catch(() => null) as Record<string, unknown> | null;
  const kind = body?.kind === "notice" ? "notice" : null;
  if (!kind || typeof body?.title !== "string" || typeof body.body !== "string" || body.audience !== "me") return fail(400, "PUSH_BAD_NOTICE", "보낼 수 없는 알림이에요.");
  const item: Announcement = { kind, title: body.title, body: body.body, link: typeof body.link === "string" ? body.link : undefined };
  const result = await pushAnnouncement(open.identity.userId, item).catch(() => ({ status: "failed" }));
  return ok({ ok: result.status === "sent", status: result.status });
}
