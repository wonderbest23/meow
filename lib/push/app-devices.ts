import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskProgressContent } from "./progress";

/*
 * 푸시 받을 기기와 진행 표시(2026-12-06) — 아이폰 · 안드로이드가 같은 표 · 같은 길을 쓴다. 시험: scripts/app-push.test.ts
 * 근거: 참고 앱 기기 등록(명세 04 1-8) — device_id(앱이 처음 실행 때 만든 무작위 번호) · token · platform · app_build ·
 *       진행 표시를 보여 줄 수 있나(task_progress) · 내용 숨김(content_hidden). 로그아웃이면 그 기기 등록을 지운다.
 *       아이폰만: 진행 표시 시작 토큰(start_token) — 앱이 꺼져 있어도 서버가 잠금 화면 진행 표시를 띄울 수 있게.
 *       앱을 열면 서버의 진행 중 표시 목록과 맞춘다(명세 04 2-6) — 목록은 기기마다 마지막으로 보낸 내용 · 번호.
 * 저장: 운영 DB 표 push_devices(웹 푸시 #596 의 표 — 같은 표 · 다른 줄, provider 'apns' | 'fcm') · push_progress_displays
 *   (앱 칸 · 진행 표시: supabase/migrations/20261206140100_app_push_columns.sql, 서비스 열쇠로만). 웹 푸시 줄(provider 'webpush')은 읽지도 고치지도 않는다.
 * 토큰은 답 · 로그에 싣지 않는다.
 */

export type PushRegistration = { deviceId: string; token: string; platform: "ios" | "android"; appBuild: string | null; taskProgress: boolean; contentHidden: boolean;
  /** 아이폰 17.2 이상: 서버가 진행 표시를 새로 띄우는 토큰(참고 앱은 푸시를 받은 앱이 진행 알림을 만든다 — 아이폰에서 같은 일을 하는 길) */
  startToken: string | null };
export type PushDevice = PushRegistration & { userId: string; accountTag: string; disabledAt: string | null };
export type ProgressDisplay = { deviceId: string; displayId: string; userId: string; activityToken: string | null; stamp: number; content: TaskProgressContent | null; endedAt: string | null };

/** 같은 표의 앱 줄 — 아이폰은 애플(APNs) 직접, 안드로이드는 파이어베이스(FCM). 웹 푸시 줄은 'webpush' */
export const APP_PROVIDERS = ["apns", "fcm"] as const;
export const providerFor = (platform: "ios" | "android") => (platform === "ios" ? "apns" : "fcm");

const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^[0-9a-f]{64,200}$/;
/** 안드로이드 FCM 등록 토큰(글자 · 숫자 · : _ -) — 아이폰 토큰(16진수)과 모양이 다르다 */
const FCM_TOKEN = /^[A-Za-z0-9:_-]{100,4096}$/;
const BUILD = /^[0-9A-Za-z.\-]{1,20}$/;

/** 받은 등록에서 아는 칸만 — 모양이 틀리면 null */
export function cleanRegistration(raw: unknown): PushRegistration | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  const deviceId = typeof body.deviceId === "string" ? body.deviceId.toLowerCase() : "";
  if (body.platform !== "ios" && body.platform !== "android") return null;
  const ios = body.platform === "ios";
  const token = typeof body.token === "string" ? (ios ? body.token.toLowerCase() : body.token) : "";
  if (!DEVICE_ID.test(deviceId) || !(ios ? TOKEN : FCM_TOKEN).test(token)) return null;
  // 시작 토큰은 아이폰 진행 표시(Live Activity)만 — 안드로이드는 같은 FCM 토큰으로 진행 알림까지 받는다
  const startToken = ios && typeof body.startToken === "string" && TOKEN.test(body.startToken.toLowerCase()) ? body.startToken.toLowerCase() : null;
  return { deviceId, token, platform: body.platform, appBuild: typeof body.appBuild === "string" && BUILD.test(body.appBuild) ? body.appBuild : null, taskProgress: body.taskProgress === true, contentHidden: body.contentHidden === true, startToken };
}
export const isDeviceId = (value: unknown): value is string => typeof value === "string" && DEVICE_ID.test(value);
export const isActivityToken = (value: unknown): value is string => typeof value === "string" && TOKEN.test(value);
/** 진행 표시 이름 — 작업 알림 자리(lib/notify-work/content.ts workSlot) 모양만 */
export const isDisplayId = (value: unknown): value is string => typeof value === "string" && /^work:[A-Za-z0-9_-]{1,80}$/.test(value);

/** 계정 꼬리표 — 앱이 받은 알림이 지금 로그인한 계정 것인지 견주는 짧은 표(계정 번호가 보이지 않는다) */
export async function accountTagFor(userId: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`oneulstart:push-account:v1:${userId}`)));
  return Array.from(digest.slice(0, 12), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface PushDeviceStore {
  /** 같은 기기 번호면 바꾼다(다른 계정으로 로그인한 기기면 그 계정으로 옮긴다) — 다시 켜 둔다 */
  register(userId: string, accountTag: string, reg: PushRegistration): Promise<void>;
  /** 그 계정의 그 기기만 지운다 — 지운 수 */
  remove(userId: string, deviceId: string): Promise<number>;
  list(userId: string): Promise<PushDevice[]>;
  disable(deviceId: string, why: string): Promise<void>;
  /** 진행 표시 갱신 토큰(작업 하나 × 기기 하나) — 그 계정의 기기일 때만 true */
  saveActivity(userId: string, deviceId: string, displayId: string, token: string): Promise<boolean>;
  displaysFor(userId: string, displayId: string): Promise<ProgressDisplay[]>;
  /** 그 기기에 보낸 진행 내용 · 번호를 적는다(없으면 만든다 — 앱을 열 때 맞추기용) */
  markDisplay(userId: string, deviceId: string, displayId: string, stamp: number, content: TaskProgressContent, ended: boolean): Promise<void>;
  /** 그 기기의 진행 중 표시(끝나지 않은 것) */
  openDisplays(userId: string, deviceId: string): Promise<ProgressDisplay[]>;
  /** 운영자 공지 · 광고 — 꺼지지 않은 앱 기기 전부(광고는 promo_ok 인 기기만). 한 번에 최대 limit 대 */
  everyone(filter: { promoOnly: boolean; limit: number }): Promise<PushDevice[]>;
  /** 광고 받기 동의 — 그 계정의 앱 기기 전부(동의는 계정 단위로 받는다) */
  setPromo(userId: string, ok: boolean): Promise<number>;
  promoOf(userId: string): Promise<boolean>;
}

export function memoryPushStore(): PushDeviceStore {
  let devices: PushDevice[] = [];
  const promo = new Set<string>();
  let displays: ProgressDisplay[] = [];
  const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  return {
    async register(userId, accountTag, reg) {
      devices = devices.filter((device) => device.deviceId !== reg.deviceId);
      devices.push({ ...reg, userId, accountTag, disabledAt: null });
    },
    async remove(userId, deviceId) {
      const before = devices.length;
      devices = devices.filter((device) => !(device.userId === userId && device.deviceId === deviceId));
      if (before !== devices.length) displays = displays.filter((item) => item.deviceId !== deviceId);
      return before - devices.length;
    },
    async list(userId) { return copy(devices.filter((device) => device.userId === userId)); },
    async disable(deviceId, _why) { const found = devices.find((device) => device.deviceId === deviceId); if (found) found.disabledAt = new Date().toISOString(); },
    async saveActivity(userId, deviceId, displayId, token) {
      if (!devices.some((device) => device.userId === userId && device.deviceId === deviceId)) return false;
      const found = displays.find((item) => item.deviceId === deviceId && item.displayId === displayId);
      if (found) { found.activityToken = token; found.endedAt = null; }
      else displays.push({ deviceId, displayId, userId, activityToken: token, stamp: 0, content: null, endedAt: null });
      return true;
    },
    async displaysFor(userId, displayId) { return copy(displays.filter((item) => item.userId === userId && item.displayId === displayId)); },
    async markDisplay(userId, deviceId, displayId, stamp, content, ended) {
      let found = displays.find((item) => item.deviceId === deviceId && item.displayId === displayId);
      if (!found) { found = { deviceId, displayId, userId, activityToken: null, stamp: 0, content: null, endedAt: null }; displays.push(found); }
      found.stamp = stamp; found.content = copy(content); found.endedAt = ended ? new Date().toISOString() : null;
    },
    async openDisplays(userId, deviceId) { return copy(displays.filter((item) => item.userId === userId && item.deviceId === deviceId && !item.endedAt && item.content)); },
    async everyone({ promoOnly, limit }) { return copy(devices.filter((device) => !device.disabledAt && (!promoOnly || promo.has(device.userId))).slice(0, limit)); },
    async setPromo(userId, ok) { if (ok) promo.add(userId); else promo.delete(userId); return devices.filter((device) => device.userId === userId).length; },
    async promoOf(userId) { return promo.has(userId); },
  };
}

type DbError = { code?: string } | null;
function check(error: DbError) { if (error) throw new Error(`push db ${error.code ?? "error"}`); }
type DeviceRow = { device_id: string; user_id: string; platform: "ios" | "android"; token: string; start_token: string | null; app_build: string | null; task_progress: boolean; content_hidden: boolean; account_tag: string; disabled_at: string | null };
type DisplayRow = { device_id: string; display_id: string; user_id: string; activity_token: string | null; stamp: number | string; content: TaskProgressContent | null; ended_at: string | null };
const device = (row: DeviceRow): PushDevice => ({ deviceId: row.device_id, userId: row.user_id, platform: row.platform, token: row.token, startToken: row.start_token, appBuild: row.app_build, taskProgress: row.task_progress, contentHidden: row.content_hidden, accountTag: row.account_tag, disabledAt: row.disabled_at });
const display = (row: DisplayRow): ProgressDisplay => ({ deviceId: row.device_id, displayId: row.display_id, userId: row.user_id, activityToken: row.activity_token, stamp: Number(row.stamp) || 0, content: row.content, endedAt: row.ended_at });

/** 운영 DB 구현 — 표가 없거나 DB 오류면 던진다(부르는 쪽이 '알림 없음'으로 끝낸다) */
export function supabasePushStore(db: SupabaseClient): PushDeviceStore {
  const now = () => new Date().toISOString();
  return {
    async register(userId, accountTag, reg) {
      check((await db.from("push_devices").upsert({ device_id: reg.deviceId, user_id: userId, platform: reg.platform, provider: providerFor(reg.platform), token: reg.token, start_token: reg.startToken, app_build: reg.appBuild, task_progress: reg.taskProgress, content_hidden: reg.contentHidden, account_tag: accountTag, last_seen_at: now(), disabled_at: null, disabled_why: null }, { onConflict: "device_id" })).error);
    },
    async remove(userId, deviceId) {
      const result = await db.from("push_devices").delete({ count: "exact" }).eq("user_id", userId).eq("device_id", deviceId).in("provider", [...APP_PROVIDERS]);
      check(result.error);
      return result.count ?? 0;
    },
    async list(userId) {
      const result = await db.from("push_devices").select("device_id,user_id,platform,token,start_token,app_build,task_progress,content_hidden,account_tag,disabled_at").eq("user_id", userId).in("provider", [...APP_PROVIDERS]);
      check(result.error);
      return ((result.data ?? []) as DeviceRow[]).map(device);
    },
    async disable(deviceId, why) { check((await db.from("push_devices").update({ disabled_at: now(), disabled_why: why.slice(0, 40) }).eq("device_id", deviceId)).error); },
    async saveActivity(userId, deviceId, displayId, token) {
      const owned = await db.from("push_devices").select("device_id").eq("user_id", userId).eq("device_id", deviceId).in("provider", [...APP_PROVIDERS]).maybeSingle();
      check(owned.error);
      if (!owned.data) return false;
      check((await db.from("push_progress_displays").upsert({ device_id: deviceId, display_id: displayId, user_id: userId, activity_token: token, ended_at: null, updated_at: now() }, { onConflict: "device_id,display_id" })).error);
      return true;
    },
    async displaysFor(userId, displayId) {
      const result = await db.from("push_progress_displays").select("device_id,display_id,user_id,activity_token,stamp,content,ended_at").eq("user_id", userId).eq("display_id", displayId);
      check(result.error);
      return ((result.data ?? []) as DisplayRow[]).map(display);
    },
    async markDisplay(userId, deviceId, displayId, stamp, content, ended) {
      // 넣거나 고친다 — 칸에 없는 갱신 토큰(activity_token)은 그대로 둔다
      check((await db.from("push_progress_displays").upsert({ device_id: deviceId, display_id: displayId, user_id: userId, stamp, content, ended_at: ended ? now() : null, updated_at: now() }, { onConflict: "device_id,display_id" })).error);
    },
    async openDisplays(userId, deviceId) {
      const result = await db.from("push_progress_displays").select("device_id,display_id,user_id,activity_token,stamp,content,ended_at").eq("user_id", userId).eq("device_id", deviceId).is("ended_at", null).not("content", "is", null);
      check(result.error);
      return ((result.data ?? []) as DisplayRow[]).map(display);
    },
    async everyone({ promoOnly, limit }) {
      let query = db.from("push_devices").select("device_id,user_id,platform,token,start_token,app_build,task_progress,content_hidden,account_tag,disabled_at").in("provider", [...APP_PROVIDERS]).is("disabled_at", null);
      if (promoOnly) query = query.eq("promo_ok", true);
      const result = await query.limit(limit);
      check(result.error);
      return ((result.data ?? []) as DeviceRow[]).map(device);
    },
    async setPromo(userId, ok) {
      const result = await db.from("push_devices").update({ promo_ok: ok }, { count: "exact" }).eq("user_id", userId).in("provider", [...APP_PROVIDERS]);
      check(result.error);
      return result.count ?? 0;
    },
    async promoOf(userId) {
      const result = await db.from("push_devices").select("promo_ok").eq("user_id", userId).in("provider", [...APP_PROVIDERS]).eq("promo_ok", true).limit(1);
      check(result.error);
      return (result.data ?? []).length > 0;
    },
  };
}
