import type { SupabaseClient } from "@supabase/supabase-js";
import { pushEndpointOk, pushKeysOk, type PushDeviceTarget, type PushKeys } from "./web-push";

/*
 * 알림 받을 기기(표 push_devices — 명세 06 의 6-3 SQL 그대로, 앱 푸시와 같은 표). 이 PR 은 웹 푸시(platform 'web' · provider 'webpush')만 쓴다.
 *   device_id   브라우저가 처음 켤 때 만든 무작위 번호(기기 식별자 아님). 같은 번호가 다른 계정으로 다시 오면 그 계정으로 옮긴다(같은 브라우저 · 계정 바꿈)
 *   token       웹 푸시 endpoint — 같은 endpoint 의 다른 줄은 지운다(한 브라우저 = 한 줄). 로그 · 화면에 내보내지 않는다
 *   끄기        보내기가 404 · 410(구독이 사라짐)이면 disabled_at. 로그아웃 때는 그 기기 줄을 지운다
 * 표가 없으면(PGRST205 · 42P01) 이 서버의 메모리. 규칙 시험: scripts/web-push.test.ts
 */
export const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/;
export type PushDevice = PushDeviceTarget & { platform: "web"; provider: "webpush"; createdAt: string; lastSeenAt: string; disabledAt: string | null };
export type DeviceInput = { deviceId: string; userId: string; endpoint: string; keys: PushKeys; contentHidden: boolean };

export interface PushDeviceStore {
  upsert(input: DeviceInput, now: Date): Promise<PushDevice>;
  active(userId: string): Promise<PushDevice[]>;
  disable(deviceId: string, why: string, now: Date): Promise<void>;
  remove(userId: string, deviceId: string): Promise<boolean>;
}

/** 등록 몸통 검사 — 모양이 틀리면 까닭 */
export function deviceInput(userId: string, body: unknown): { ok: true; input: DeviceInput } | { ok: false; why: string } {
  const value = body as { device_id?: unknown; endpoint?: unknown; keys?: unknown; content_hidden?: unknown } | null;
  if (typeof value?.device_id !== "string" || !DEVICE_ID.test(value.device_id)) return { ok: false, why: "device_id" };
  if (!pushEndpointOk(value.endpoint)) return { ok: false, why: "endpoint" };
  if (!pushKeysOk(value.keys)) return { ok: false, why: "keys" };
  if (value.content_hidden !== undefined && typeof value.content_hidden !== "boolean") return { ok: false, why: "content_hidden" };
  return { ok: true, input: { deviceId: value.device_id, userId, endpoint: value.endpoint, keys: { p256dh: value.keys.p256dh, auth: value.keys.auth }, contentHidden: value.content_hidden === true } };
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export function memoryPushDevices(): PushDeviceStore & { rows: PushDevice[] } {
  const rows: PushDevice[] = [];
  return {
    rows,
    async upsert(input, now) {
      for (let i = rows.length - 1; i >= 0; i -= 1) if (rows[i].endpoint === input.endpoint && rows[i].deviceId !== input.deviceId) rows.splice(i, 1);
      const at = now.toISOString();
      const found = rows.find((row) => row.deviceId === input.deviceId);
      const next: PushDevice = { ...input, platform: "web", provider: "webpush", createdAt: found?.createdAt ?? at, lastSeenAt: at, disabledAt: null };
      if (found) Object.assign(found, next); else rows.push(next);
      return clone(next);
    },
    async active(userId) { return rows.filter((row) => row.userId === userId && !row.disabledAt).map(clone); },
    async disable(deviceId, _why, now) { const row = rows.find((item) => item.deviceId === deviceId); if (row) row.disabledAt = now.toISOString(); },
    async remove(userId, deviceId) { const index = rows.findIndex((row) => row.deviceId === deviceId && row.userId === userId); if (index < 0) return false; rows.splice(index, 1); return true; },
  };
}

const MISSING = new Set(["PGRST205", "42P01"]);
export class PushTableMissing extends Error {}
const check = (error: { code?: string } | null, what: string) => { if (!error) return; if (MISSING.has(error.code ?? "")) throw new PushTableMissing(what); throw Object.assign(new Error(`push devices ${what} ${error.code ?? "error"}`), { code: error.code }); };
type Row = Record<string, unknown>;
const toDevice = (row: Row): PushDevice => {
  const keys = (row.webpush_keys ?? {}) as Partial<PushKeys>;
  return { deviceId: String(row.device_id), userId: String(row.user_id), endpoint: String(row.token), keys: { p256dh: String(keys.p256dh ?? ""), auth: String(keys.auth ?? "") }, contentHidden: row.content_hidden === true, platform: "web", provider: "webpush", createdAt: String(row.created_at), lastSeenAt: String(row.last_seen_at), disabledAt: typeof row.disabled_at === "string" ? row.disabled_at : null };
};
export function supabasePushDevices(db: SupabaseClient): PushDeviceStore {
  return {
    async upsert(input, now) {
      const at = now.toISOString();
      const gone = await db.from("push_devices").delete().eq("token", input.endpoint).neq("device_id", input.deviceId);
      check(gone.error, "dedupe");
      const saved = await db.from("push_devices").upsert({ device_id: input.deviceId, user_id: input.userId, platform: "web", provider: "webpush", token: input.endpoint, webpush_keys: input.keys, content_hidden: input.contentHidden, last_seen_at: at, disabled_at: null, disabled_why: null }, { onConflict: "device_id" }).select("*").single();
      check(saved.error, "upsert");
      return toDevice(saved.data as Row);
    },
    async active(userId) {
      const found = await db.from("push_devices").select("*").eq("user_id", userId).eq("provider", "webpush").is("disabled_at", null).limit(10);
      check(found.error, "active");
      return ((found.data ?? []) as Row[]).map(toDevice);
    },
    async disable(deviceId, why, now) {
      const result = await db.from("push_devices").update({ disabled_at: now.toISOString(), disabled_why: why.slice(0, 40) }).eq("device_id", deviceId);
      check(result.error, "disable");
    },
    async remove(userId, deviceId) {
      const result = await db.from("push_devices").delete({ count: "exact" }).eq("device_id", deviceId).eq("user_id", userId);
      check(result.error, "remove");
      return (result.count ?? 0) > 0;
    },
  };
}
/** DB 표가 없으면 메모리로 — 한 번 없다고 나오면 이 저장소는 계속 메모리 */
export function pushDevicesFor(db: SupabaseClient | null, memory: PushDeviceStore): PushDeviceStore {
  if (!db) return memory;
  const primary = supabasePushDevices(db);
  let missing = false;
  const pick = <K extends keyof PushDeviceStore>(name: K) => (async (...args: unknown[]) => {
    if (missing) return (memory[name] as (...a: unknown[]) => unknown)(...args);
    try { return await (primary[name] as (...a: unknown[]) => unknown)(...args); }
    catch (error) { if (!(error instanceof PushTableMissing)) throw error; missing = true; return (memory[name] as (...a: unknown[]) => unknown)(...args); }
  }) as PushDeviceStore[K];
  return { upsert: pick("upsert"), active: pick("active"), disable: pick("disable"), remove: pick("remove") };
}

/** 회원 탈퇴 — 그 계정의 기기 줄(계정이 지워지면 표의 on delete cascade 로도 지워지지만, 계정 삭제가 실패해도 먼저 지운다). 표가 없으면 0 */
export async function removePushDeviceRows(db: Pick<SupabaseClient, "from">, userId: string): Promise<number> {
  const result = await db.from("push_devices").delete({ count: "exact" }).eq("user_id", userId);
  if (result.error && !MISSING.has(result.error.code ?? "")) throw Object.assign(new Error("ACCOUNT_DELETE_FAILED:push_devices"), { cause: result.error });
  return result.error ? 0 : result.count ?? 0;
}
