import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { apiFail, featureGate, NO_STORE } from "../../../../lib/schedule/api";
import { noticeSettingsServer } from "../../../../lib/schedule/server";

export const runtime = "nodejs";

/*
 * 알림 설정 — 참고 앱 PUT api/notification-settings 의 '에이전트가 스스로 한 일'(system_owned_actions) 칸. 몸통 { system_owned_actions: 참/거짓 } 만.
 * 끄면 예약한 일의 끝 · 실패 메일을 보내지 않는다(확인이 필요한 일 · 멈춘 일은 그대로 — lib/schedule/notices.ts). AI 없음
 */
export async function PUT(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const gate = await featureGate("schedule");
  if (!gate.ok) return gate.response;
  const body = await readBoundedJson(request, 1_000).catch(() => null) as Record<string, unknown> | null;
  const keys = body && typeof body === "object" ? Object.keys(body) : [];
  if (keys.length !== 1 || keys[0] !== "system_owned_actions" || typeof body!.system_owned_actions !== "boolean") return apiFail(400, "SETTINGS_BAD_VALUE", "바꿀 수 없는 값이에요.");
  try { return NextResponse.json({ system_owned_actions: (await noticeSettingsServer().write(gate.identity.ownerHash, { systemOwnedActions: body!.system_owned_actions as boolean })).systemOwnedActions }, { headers: NO_STORE }); }
  catch { return apiFail(503, "SETTINGS_NOT_SAVED", "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요."); }
}
