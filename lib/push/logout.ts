import { cookies } from "next/headers";
import { getAuthenticatedUser } from "../account-auth";
import { getServerSupabase } from "../persistence";
import { memoryPushDevices, pushDevicesFor, type PushDeviceStore } from "./devices";

/*
 * 로그아웃 때 이 브라우저의 알림 받을 기기 줄을 지운다(명세 04 규칙 14 — 다른 계정의 알림이 이 브라우저에 오지 않게).
 * 로그아웃 길(app/api/auth/logout)이 부른다. 이 파일은 AI · 대화 쪽을 가져오지 않는다(로그아웃이 'AI 에 닿는 길'이 되지 않게 — scripts/ai-transfer-consent.test.ts).
 * 기기 번호는 등록할 때 적어 둔 쿠키(PUSH_DEVICE_COOKIE)에서 읽는다. 실패해도 로그아웃은 이어 간다.
 */
export const PUSH_DEVICE_COOKIE = "oneul_push_device";
const MEMORY = globalThis as typeof globalThis & { __pushDeviceMemory?: PushDeviceStore };
export const pushDevicesServer = (): PushDeviceStore => pushDevicesFor(getServerSupabase(), (MEMORY.__pushDeviceMemory ??= memoryPushDevices()));

export async function forgetPushDeviceOnLogout(): Promise<void> {
  const jar = await cookies();
  const deviceId = jar.get(PUSH_DEVICE_COOKIE)?.value ?? "";
  if (!deviceId) return;
  const user = await getAuthenticatedUser().catch(() => null);
  jar.delete(PUSH_DEVICE_COOKIE);
  if (user) await pushDevicesServer().remove(user.id, deviceId).catch(() => false);
}
