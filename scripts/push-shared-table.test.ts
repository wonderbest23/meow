import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { supabasePushDevices } from "../lib/push/devices";
import { APP_PROVIDERS, accountTagFor, supabasePushStore } from "../lib/push/app-devices";

/*
 * 기기 표 push_devices 하나를 웹 푸시(#596, provider 'webpush')와 앱 푸시(아이폰 'apns' · 안드로이드 'fcm')가 같이 쓴다 — 서로 깨지지 않는지.
 * 표 모양은 마이그레이션 파일에서 읽는다(웹 푸시의 create table + 앱의 add column) — 없는 칸에 쓰거나, 필수 칸(provider 등)을 비우거나,
 * 정해진 값(platform · provider)을 벗어나면 가짜 DB 가 운영 DB 처럼 오류를 낸다. 두 저장소의 실제 코드(supabase 구현)를 그대로 돌린다.
 */
type Row = Record<string, unknown>;
type Spec = { columns: Set<string>; required: Set<string>; defaults: Row; key: string[]; checks: Record<string, string[]> };
const MIG = "supabase/migrations";
const sqlFiles = readdirSync(MIG).filter((name) => name.endsWith(".sql")).map((name) => ({ name, sql: readFileSync(`${MIG}/${name}`, "utf8").replace(/--[^\n]*/g, "") }));

function column(spec: Spec, line: string) {
  const match = /^\s*(\w+)\s+(\w+)(.*)$/.exec(line);
  if (!match || /^(primary|constraint|unique)$/i.test(match[1])) return;
  const [, name, , rest] = match;
  spec.columns.add(name);
  const def = /default\s+('[^']*'|\w+(?:\(\))?)/i.exec(rest)?.[1];
  if (def !== undefined) spec.defaults[name] = def === "false" ? false : def === "true" ? true : def === "now()" ? new Date(0).toISOString() : /^'/.test(def) ? def.slice(1, -1) : Number(def);
  if (/primary key/i.test(rest)) spec.key = [name];
  if (/not null|primary key/i.test(rest) && def === undefined) spec.required.add(name);
}
function tableSpec(table: string): Spec {
  const spec: Spec = { columns: new Set(), required: new Set(), defaults: {}, key: [], checks: {} };
  const creators = sqlFiles.filter((file) => new RegExp(`create table if not exists public\\.${table}\\s*\\(`).test(file.sql));
  assert.equal(creators.length, 1, `${table}: 만드는 파일은 하나`);
  const body = new RegExp(`create table if not exists public\\.${table}\\s*\\(([\\s\\S]*?)\\n\\);`).exec(creators[0].sql)![1];
  for (const line of body.split(/,\s*\n/)) column(spec, line.replace(/\n/g, " "));
  const pk = /primary key \(([^)]+)\)/.exec(body)?.[1];
  if (pk) spec.key = pk.split(",").map((item) => item.trim());
  for (const file of sqlFiles) {
    for (const match of file.sql.matchAll(new RegExp(`alter table public\\.${table} add column if not exists ([^;]+);`, "g"))) column(spec, match[1]);
    for (const match of file.sql.matchAll(new RegExp(`alter table public\\.${table} add constraint \\w+ check \\((\\w+) in \\(([^)]+)\\)\\)`, "g"))) spec.checks[match[1]] = match[2].split(",").map((item) => item.trim().replace(/'/g, ""));
  }
  return spec;
}

function fakeDb(schema: Record<string, Spec>) {
  const tables: Record<string, Row[]> = Object.fromEntries(Object.keys(schema).map((name) => [name, []]));
  const from = (table: string) => {
    const spec = schema[table];
    assert.ok(spec, `알 수 없는 표 ${table}`);
    let op: "select" | "upsert" | "update" | "delete" = "select";
    let payload: Row = {};
    let conflict = spec.key;
    let count = false, single = false, maybe = false, limit = Infinity;
    const filters: Array<(row: Row) => boolean> = [];
    const bad = (row: Row) => {
      for (const key of Object.keys(row)) if (!spec.columns.has(key)) return { code: "PGRST204", message: `없는 칸 ${key}` };
      for (const key of spec.required) if (row[key] === undefined || row[key] === null) return { code: "23502", message: `빈 필수 칸 ${key}` };
      for (const [key, allowed] of Object.entries(spec.checks)) if (row[key] != null && !allowed.includes(String(row[key]))) return { code: "23514", message: `${key}=${String(row[key])}` };
      return null;
    };
    const run = () => {
      const rows = tables[table];
      const hit = rows.filter((row) => filters.every((test) => test(row)));
      if (op === "select") { const data = hit.slice(0, limit).map((row) => ({ ...row })); return single || maybe ? { data: data[0] ?? null, error: single && !data[0] ? { code: "PGRST116" } : null } : { data, error: null }; }
      if (op === "delete") { tables[table] = rows.filter((row) => !hit.includes(row)); return { data: null, error: null, count: count ? hit.length : null }; }
      if (op === "update") { const wrong = Object.keys(payload).find((key) => !spec.columns.has(key)); if (wrong) return { data: null, error: { code: "PGRST204" } }; for (const row of hit) Object.assign(row, payload); return { data: null, error: null }; }
      const found = rows.find((row) => conflict.every((key) => row[key] === payload[key]));
      const next = found ? { ...found, ...payload } : { ...spec.defaults, ...payload };
      const error = bad(next);
      if (error) return { data: null, error };
      if (found) Object.assign(found, next); else rows.push(next);
      return { data: single ? { ...next } : null, error: null };
    };
    const builder = {
      select() { return builder; },
      upsert(row: Row, options?: { onConflict?: string }) { op = "upsert"; payload = row; if (options?.onConflict) conflict = options.onConflict.split(","); return builder; },
      update(row: Row) { op = "update"; payload = row; return builder; },
      delete(options?: { count?: string }) { op = "delete"; count = options?.count === "exact"; return builder; },
      eq(key: string, value: unknown) { filters.push((row) => row[key] === value); return builder; },
      neq(key: string, value: unknown) { filters.push((row) => row[key] !== value); return builder; },
      is(key: string, value: unknown) { filters.push((row) => (row[key] ?? null) === value); return builder; },
      in(key: string, values: unknown[]) { filters.push((row) => values.includes(row[key])); return builder; },
      not(key: string, how: string, value: unknown) { if (how === "is") filters.push((row) => (row[key] ?? null) !== value); return builder; },
      limit(n: number) { limit = n; return builder; },
      single() { single = true; return builder; },
      maybeSingle() { maybe = true; return builder; },
      then(resolve: (value: unknown) => void, reject: (error: unknown) => void) { try { resolve(run()); } catch (error) { reject(error); } },
    };
    return builder;
  };
  return { db: { from } as never, tables };
}

async function main() {
  const devicesSpec = tableSpec("push_devices");
  for (const name of ["provider", "platform", "token", "user_id", "device_id"]) assert.ok(devicesSpec.required.has(name), `push_devices.${name} 는 필수(웹 푸시 표 그대로)`);
  for (const name of ["start_token", "task_progress", "account_tag", "webpush_keys", "attested"]) assert.ok(devicesSpec.columns.has(name), `push_devices.${name} 칸이 있다`);
  assert.equal(devicesSpec.defaults.account_tag, "", "앱이 더한 NOT NULL 칸은 기본값과 함께(웹 줄은 빈 꼬리표)");
  assert.equal(devicesSpec.defaults.task_progress, false);
  assert.deepEqual(devicesSpec.checks.provider, ["fcm", "apns", "webpush"]);
  const { db, tables } = fakeDb({ push_devices: devicesSpec, push_progress_displays: tableSpec("push_progress_displays") });

  const web = supabasePushDevices(db);
  const app = supabasePushStore(db);
  const USER = "11111111-1111-4111-8111-111111111111";
  const OTHER = "22222222-2222-4222-8222-222222222222";
  const IOS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", DROID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", BROWSER = "browser_device_0001";
  const endpoint = "https://fcm.googleapis.com/fcm/send/abc123";
  const keys = { p256dh: "B".repeat(87), auth: "A".repeat(22) };
  const now = new Date("2026-12-05T00:00:00Z");
  const tag = await accountTagFor(USER);

  await web.upsert({ deviceId: BROWSER, userId: USER, endpoint, keys, contentHidden: false }, now);
  await app.register(USER, tag, { deviceId: IOS, token: "a".repeat(64), platform: "ios", appBuild: "7", taskProgress: true, contentHidden: false, startToken: "b".repeat(64) });
  await app.register(USER, tag, { deviceId: DROID, token: "f".repeat(120), platform: "android", appBuild: "1", taskProgress: true, contentHidden: true, startToken: null });
  await app.register(OTHER, await accountTagFor(OTHER), { deviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", token: "c".repeat(64), platform: "ios", appBuild: "7", taskProgress: false, contentHidden: false, startToken: null });

  const byId = (id: string) => tables.push_devices.find((row) => row.device_id === id)!;
  assert.equal(byId(IOS).provider, "apns", "아이폰 줄은 provider 'apns'");
  assert.equal(byId(DROID).provider, "fcm", "안드로이드 줄은 provider 'fcm'");
  assert.equal(byId(BROWSER).provider, "webpush");
  assert.equal(byId(BROWSER).account_tag, "", "웹 줄은 앱 칸을 몰라도 들어간다(기본값)");
  assert.equal(byId(IOS).account_tag, tag);

  // 서로의 줄을 읽지 않는다
  assert.deepEqual((await web.active(USER)).map((device) => device.deviceId), [BROWSER], "웹 푸시는 웹 줄만 보낸다");
  assert.deepEqual((await app.list(USER)).map((device) => device.deviceId).sort(), [IOS, DROID].sort(), "앱 푸시는 앱 줄만 보낸다");
  assert.ok((await app.list(USER)).every((device) => device.platform !== ("web" as string)));

  // 웹의 '같은 endpoint 다른 줄 지우기'는 앱 줄을 건드리지 않는다
  await web.upsert({ deviceId: "browser_device_0002", userId: USER, endpoint, keys, contentHidden: true }, now);
  assert.equal(tables.push_devices.filter((row) => row.provider === "webpush").length, 1, "같은 브라우저 = 한 줄");
  assert.equal(tables.push_devices.filter((row) => APP_PROVIDERS.includes(row.provider as never)).length, 3, "앱 줄은 그대로");

  // 앱 다시 등록 · 끄기 · 진행 표시가 웹 줄을 건드리지 않는다
  await app.register(USER, tag, { deviceId: IOS, token: "d".repeat(64), platform: "ios", appBuild: "8", taskProgress: true, contentHidden: false, startToken: null });
  await app.disable(DROID, "fcm_unregistered");
  assert.equal(await app.saveActivity(USER, "browser_device_0002", "work:run1", "e".repeat(64)), false, "웹 줄에는 진행 표시 토큰을 붙이지 않는다");
  assert.equal(await app.saveActivity(USER, IOS, "work:run1", "e".repeat(64)), true);
  const browser = byId("browser_device_0002");
  assert.deepEqual(browser.webpush_keys, keys, "웹 줄의 열쇠 그대로");
  assert.equal(browser.disabled_at, null);

  // 광고 받기 동의(promo_ok, 20261207150100) — 기본 꺼짐 · 계정 단위 · 웹 줄은 건드리지 않음 · 광고는 동의한 앱 기기에만
  assert.equal(devicesSpec.defaults.promo_ok, false, "promo_ok 기본은 받지 않음");
  assert.equal(byId(IOS).promo_ok, false, "새 기기는 동의 없이 꺼짐");
  assert.equal(await app.promoOf(USER), false);
  await app.setPromo(USER, true);
  assert.equal(await app.promoOf(USER), true);
  assert.equal(byId("browser_device_0002").promo_ok, false, "웹 줄에는 광고 동의를 적지 않는다");
  assert.deepEqual((await app.everyone({ promoOnly: true, limit: 50 })).map((device) => device.deviceId), [IOS], "광고는 동의한 계정의 꺼지지 않은 앱 기기에만");
  assert.equal((await app.everyone({ promoOnly: false, limit: 50 })).length, 2, "공지는 꺼지지 않은 앱 기기 전부(웹 줄 · 꺼진 기기 빼고)");
  await app.setPromo(USER, false);
  assert.equal(await app.promoOf(USER), false, "끄기는 늘 된다");

  // 지우기는 제 줄만
  assert.equal(await app.remove(USER, "browser_device_0002"), 0, "앱 로그아웃은 웹 줄을 지우지 않는다");
  assert.equal(await web.remove(USER, IOS), true, "웹 쪽 지우기(그 계정 그 기기)는 기기 번호로 — 앱 줄도 계정 것이면 지울 수 있다(로그아웃 쿠키는 웹 기기 번호만)");
  assert.deepEqual((await app.list(USER)).map((device) => device.deviceId), [DROID]);
  assert.deepEqual((await web.active(USER)).map((device) => device.deviceId), ["browser_device_0002"]);
  assert.equal((await app.list(OTHER)).length, 1, "남의 계정 줄은 그대로");

  console.log("push shared table: ok (웹 푸시 · 앱 푸시가 push_devices 한 표를 같이 써도 서로 깨지지 않음)");
}
main().catch((error) => { console.error(error); process.exit(1); });
