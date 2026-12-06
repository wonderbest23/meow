import { nativePlatform } from "./native-app";
import { parseSharedIn, type SharedIn } from "./talk/share-in";

/*
 * 앱 기기 부품(OneulDevice — 아이폰 OneulDevicePlugin.swift · 안드로이드 device/OneulDevicePlugin.kt)을 웹 화면에서 부르는 다리.
 * 웹 브라우저나 이 부품이 없는 옛 앱(1.0.x)에서는 아무것도 하지 않는다 — 앱 잠금 줄은 보이지 않고, 마이크는 브라우저가 묻는다.
 * 규칙 시험: scripts/app-device.test.ts
 *   앱 잠금(명세 10 의 12-3): 기기 잠금을 빌려 쓴다(앱 비밀번호 없음). 기기에 화면 잠금이 없으면 켜지지 않는다(reason "no_device_lock").
 *   마이크(명세 10 의 12-6): 앱 설명 없이 곧바로 시스템 창 · 거절은 조용히 · 다시 물을 수 없으면 앱 안내 창([취소] [설정 열기]) — 모두 앱 안에서.
 *   공유 받기: 다른 앱의 '공유'로 받아 기기에 둔 것을 대화 화면이 꺼낸다(takeShared · 신호 shareIn — 규칙 시험 scripts/share-in.test.ts).
 */
export const DEVICE_PLUGIN = "OneulDevice";
export const NO_DEVICE_LOCK = "no_device_lock";

type DevicePlugin = {
  appLock(): Promise<{ enabled: boolean; available: boolean }>;
  setAppLock(input: { enabled: boolean }): Promise<{ enabled: boolean; reason?: string }>;
  microphone(): Promise<{ granted: boolean }>;
  callShow(input: { name: string; connectedAt?: number; muted: boolean }): Promise<void>;
  callHide(): Promise<void>;
  openSettings(input?: { target?: "notifications" }): Promise<void>;
  /** 다른 앱에서 공유 받아 기기에 둔 것 — 꺼내면 기기에서 지워진다(lib/talk/share-in.ts). 이 메서드가 없는 옛 앱도 있다 */
  takeShared?(): Promise<unknown>;
  addListener?(event: "callHangUp" | "shareIn", callback: () => void): Promise<{ remove(): void }> | { remove(): void };
};
type CapacitorLike = { Plugins?: Record<string, unknown>; isPluginAvailable?: (name: string) => boolean; registerPlugin?: (name: string) => unknown };

function capacitor(): CapacitorLike | null {
  if (typeof window === "undefined" || !nativePlatform()) return null;
  return (window as unknown as { Capacitor?: CapacitorLike }).Capacitor ?? null;
}

/** 이 앱에 기기 부품이 있는지 — 옛 앱은 없다(registerPlugin 은 없어도 빈 껍데기를 주므로 isPluginAvailable 로만 본다) */
export function deviceAvailable(): boolean {
  return capacitor()?.isPluginAvailable?.(DEVICE_PLUGIN) === true;
}

function device(): DevicePlugin | null {
  if (!deviceAvailable()) return null;
  const cap = capacitor();
  return ((cap?.Plugins?.[DEVICE_PLUGIN] as DevicePlugin | undefined) ?? (cap?.registerPlugin?.(DEVICE_PLUGIN) as DevicePlugin | undefined)) ?? null;
}

/** 앱 잠금 상태 — 부품이 없으면 null(웹 · 옛 앱) */
export async function readAppLock(): Promise<{ enabled: boolean; available: boolean } | null> {
  const plugin = device();
  return plugin ? plugin.appLock().catch(() => null) : null;
}

/** 앱 잠금 켜기 · 끄기 — 기기에 화면 잠금이 없으면 { enabled: false, reason: "no_device_lock" } */
export async function changeAppLock(enabled: boolean): Promise<{ enabled: boolean; reason?: string } | null> {
  const plugin = device();
  return plugin ? plugin.setAppLock({ enabled }).catch(() => null) : null;
}

/** 음성 대화 · 받아쓰기 단추를 누른 직후에 부른다. 앱 밖(웹)이면 true — 브라우저가 마이크를 직접 묻는다 */
export async function ensureMicrophone(): Promise<boolean> {
  const plugin = device();
  if (!plugin) return true;
  return plugin.microphone().then((result) => result.granted === true).catch(() => false);
}

/** 통화 중 알림(안드로이드: 채널 calls · 4001 · [끊기], 명세 04 5장) — 통화 화면이 상태가 바뀔 때마다 부른다. 웹 · 옛 앱은 아무것도 안 함 */
export async function showCallNotice(input: { name: string; connectedAt?: number; muted: boolean }) { await device()?.callShow(input).catch(() => undefined); }
export async function hideCallNotice() { await device()?.callHide().catch(() => undefined); }
/** 알림의 [끊기] — 앱을 열지 않고 통화를 끝낸다 */
export async function onCallHangUp(callback: () => void): Promise<() => void> {
  const handle = await device()?.addListener?.("callHangUp", callback);
  return () => handle?.remove();
}

/** 이 앱의 휴대폰 설정 화면(알림 · 마이크를 거절한 뒤) — 옛 앱 · 웹은 false.
 *  target "notifications" = 참고 앱 코드 `os_settings: notifications` — 앱 부품이 운영체제의 이 앱 '알림' 설정 화면을 연다(옛 앱은 target 을 모르고 앱 설정 화면) */
export async function openAppSettings(target?: "notifications"): Promise<boolean> {
  const plugin = device();
  if (!plugin) return false;
  return plugin.openSettings(target ? { target } : undefined).then(() => true, () => false);
}

/** 다른 앱에서 공유 받은 것 꺼내기(대화 화면만 부른다 — 로그인 뒤) — 꺼내면 기기에서 지워진다. 웹 · 옛 앱 · 받은 것 없음 · 모양이 틀림은 null */
export async function takeSharedIn(): Promise<SharedIn | null> {
  const plugin = device();
  if (!plugin?.takeShared) return null;
  return parseSharedIn(await plugin.takeShared().catch(() => null));
}
/** 대화 화면이 떠 있는 동안 기기가 새로 공유 받았다는 신호(안드로이드: 앱이 떠 있을 때 공유 · 아이폰: 앱이 다시 앞으로 왔을 때) */
export async function onSharedIn(callback: () => void): Promise<() => void> {
  const handle = await device()?.addListener?.("shareIn", callback);
  return () => handle?.remove();
}
