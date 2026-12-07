/**
 * 보관 기간 청소 규칙 시험 — "기간 지난 줄이 남지 않음" · "새 줄은 남음" · "탈퇴 때 모두 지움" · "날 수 = 코드 상수".
 * lib/retention/rules.ts 표의 줄마다 메모리 DB 에 오래된 줄 · 새 줄을 넣고 청소를 한 번 돌린다(실제 DB · AI 호출 없음).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { AGENT_CONNECTIONS, CONNECTION_KEEP_DAYS } from "../lib/agent/connections";
import { vaultRowExpired } from "../lib/agent/vault-api";
import { loginSaveAllowed } from "../lib/agent/run/site-policy";
import { purgeExpiredRows, retentionRevokeHooks, runRetentionPurgeNow, type PurgeAnswer, type PurgeDb, type PurgeFilter, type PurgeHooks } from "../lib/retention/purge";
import { RETENTION_DAYS, RETENTION_PURGE_ENV, RETENTION_RULES, retentionPurgeDue, type RetentionRule } from "../lib/retention/rules";
import { TALK_HISTORY_LIMITS } from "../lib/talk/history";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const DAY = 86_400_000;
const NOW = new Date("2027-03-01T19:00:00.000Z"); // KST 3월 2일 4시

type Row = Record<string, unknown>;
function memoryDb(seed: Record<string, Row[]>, options: { missing?: string[]; broken?: string[] } = {}): PurgeDb & { tables: Record<string, Row[]> } {
  const tables = seed;
  const match = (row: Row, filters: PurgeFilter[]) => filters.every((filter) => {
    const value = row[filter.column];
    if (filter.op === "is_null") return value === null || value === undefined;
    if (filter.op === "not_null") return value !== null && value !== undefined;
    return filter.op === "lt" && typeof value === "string" && value < filter.value;
  });
  const guard = (table: string): PurgeAnswer<never> | null => options.missing?.includes(table) ? { ok: false, missing: true, code: "PGRST205" }
    : options.broken?.includes(table) ? { ok: false, missing: false, code: "57014" } : null;
  return {
    tables,
    async remove(table, filters) {
      const bad = guard(table); if (bad) return bad;
      const before = (tables[table] ??= []).length;
      tables[table] = tables[table].filter((row) => !match(row, filters));
      return { ok: true, value: before - tables[table].length };
    },
    async select(table, columns, filters, limit) {
      const bad = guard(table); if (bad) return bad;
      return { ok: true, value: (tables[table] ?? []).filter((row) => match(row, filters)).slice(0, limit).map((row) => Object.fromEntries(columns.map((column) => [column, row[column]]))) };
    },
    async removeIds(table, ids) {
      const bad = guard(table); if (bad) return bad;
      const before = (tables[table] ??= []).length;
      tables[table] = tables[table].filter((row) => !ids.includes(String(row.id)));
      return { ok: true, value: before - tables[table].length };
    },
  };
}

const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
/** 철회 기록 — 청소가 지우기 전에 부른 줄(시험용, 실제 철회 요청 없음) */
function revokeSpy(log: string[] = []): PurgeHooks & { log: string[] } {
  return { log, revoke: { connection: async (rows) => { for (const row of rows) log.push(`revoke:${row.id}:${row.ownerHash}`); } } };
}
/** 그 규칙에서 '기간이 지났다'의 정의 — 청소 뒤 이런 줄이 하나도 없어야 한다 */
function expired(rule: RetentionRule, row: Row): boolean {
  if (rule.whereNull && row[rule.whereNull] != null) return false;
  if (rule.whereNotNull && row[rule.whereNotNull] == null) return false;
  const at = Date.parse(String(row[rule.column]));
  const days = rule.daysColumn ? Math.min(Number(row[rule.daysColumn]) || rule.days, rule.days) : rule.days;
  return NOW.getTime() - at > days * DAY;
}
function rowsFor(rule: RetentionRule, n: number): Row[] {
  const base = (id: string, days: number): Row => {
    const row: Row = { id: `${rule.id}-${id}`, [rule.column]: ago(days) };
    if (rule.whereNotNull) row[rule.whereNotNull] = row[rule.column];
    if (rule.whereNull) row[rule.whereNull] = null;
    if (rule.daysColumn) row[rule.daysColumn] = 7;
    return row;
  };
  const span = rule.daysColumn ? 7 : rule.days;
  return [base(`old${n}`, span + 1), base(`older${n}`, span * 3 + 5), base(`fresh${n}`, Math.max(0, span - 1)), base(`new${n}`, 0)];
}

async function main() {
// 1) 기간 지난 줄이 남지 않음 · 새 줄은 남음 — 표의 줄마다
{
  const seed: Record<string, Row[]> = {};
  RETENTION_RULES.forEach((rule, i) => { (seed[rule.table] ??= []).push(...rowsFor(rule, i)); });
  const db = memoryDb(seed);
  const result = await purgeExpiredRows(db, NOW, RETENTION_RULES, revokeSpy());
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.skipped, []);
  for (const rule of RETENTION_RULES) {
    const left = db.tables[rule.table].filter((row) => expired(rule, row));
    assert.deepEqual(left, [], `${rule.id}: 기간 지난 줄이 남았다`);
    assert.ok(db.tables[rule.table].some((row) => String(row.id) === `${rule.id}-new${RETENTION_RULES.indexOf(rule)}`), `${rule.id}: 새 줄까지 지웠다`);
    assert.ok((result.deleted[rule.id] ?? 0) >= 0);
  }
  // 두 번 돌려도 같은 결과(남은 것은 모두 기간 안)
  const again = await purgeExpiredRows(db, NOW, RETENTION_RULES, revokeSpy());
  assert.ok(Object.values(again.deleted).every((count) => count === 0), "두 번째 청소에 지울 것이 남아 있었다");
}

// 1-2) 연결 허락 기간 — 줄마다 다른 날 수(grant_days)대로, 30일 상한
{
  const rule = RETENTION_RULES.find((item) => item.id === "connection-expired");
  assert.ok(rule?.daysColumn === "grant_days");
  const db = memoryDb({ connections: [
    { id: "a", renewed_at: ago(3), grant_days: 1 },   // 1일 허락 · 3일 지남 → 지움
    { id: "b", renewed_at: ago(3), grant_days: 7 },   // 7일 허락 · 3일 → 남김
    { id: "c", renewed_at: ago(31), grant_days: 99 }, // 잘못된 값은 30일 상한 → 지움
  ] });
  await purgeExpiredRows(db, NOW, [rule!], revokeSpy());
  assert.deepEqual(db.tables.connections.map((row) => row.id), ["b"]);
}

// 1-2b) 토큰을 든 줄은 지우기 전에 철회를 먼저 시도한다 — 탈퇴 길(removeOwnerConnections)과 같은 revokeConnection
{
  // 일반 규칙: 바깥 서비스 토큰을 든 표(앱 연결 connections — 토큰 connection_secrets 가 cascade 로 따라 지워짐)는 revokeFirst 가 있어야 한다
  const TOKEN_TABLES: Record<string, "connection"> = { connections: "connection" };
  for (const rule of RETENTION_RULES) {
    if (TOKEN_TABLES[rule.table]) assert.equal(rule.revokeFirst, TOKEN_TABLES[rule.table], `${rule.id}: 토큰을 든 표 ${rule.table} 는 지우기 전에 철회(revokeFirst)를 해야 한다`);
    else assert.equal(rule.revokeFirst, undefined, `${rule.id}: 철회할 토큰이 없는 표에 revokeFirst`);
  }
  const rule = RETENTION_RULES.find((item) => item.id === "connection-expired")!;
  const seed = () => ({ connections: [
    { id: "a", owner_hash: "h1", renewed_at: ago(3), grant_days: 1 },
    { id: "b", owner_hash: "h2", renewed_at: ago(3), grant_days: 7 },
    { id: "c", owner_hash: "h3", renewed_at: ago(31), grant_days: 30 },
  ] });
  // 철회 → 지우기 순서 · 지울 줄만 철회(남는 줄 b 는 철회하지 않음) · 계정까지 맞춰 넘김
  const order: string[] = [];
  const db = memoryDb(seed());
  const removeIds = db.removeIds.bind(db);
  db.removeIds = async (table, ids) => { order.push(`delete:${ids.join(",")}`); return removeIds(table, ids); };
  const result = await purgeExpiredRows(db, NOW, [rule], revokeSpy(order));
  assert.deepEqual(order, ["revoke:a:h1", "revoke:c:h3", "delete:a,c"], "철회를 먼저 시도하고 그다음 지운다");
  assert.deepEqual(db.tables.connections.map((row) => row.id), ["b"]);
  assert.equal(result.deleted[rule.id], 2);
  // 철회가 실패해도 지우기는 이어진다(탈퇴 길과 같음 — 철회는 시도만)
  const failing = memoryDb(seed());
  const failed = await purgeExpiredRows(failing, NOW, [rule], { revoke: { connection: async () => { throw new Error("down"); } } });
  assert.deepEqual(failing.tables.connections.map((row) => row.id), ["b"], "철회가 실패해도 기간 지난 연결은 지운다");
  assert.deepEqual(failed.failed, []);
  // 철회 길을 안 넘기면 지우지 않는다(철회 없이 토큰 줄을 지우는 길이 생기지 않게)
  const bare = memoryDb(seed());
  const refused = await purgeExpiredRows(bare, NOW, [rule]);
  assert.equal(bare.tables.connections.length, 3, "철회 길 없이 연결을 지웠다");
  assert.deepEqual(refused.failed, ["connection-expired:no_revoker"]);
  // 운영 길: 하루 청소가 연결 철회 길을 넘기고, 그 길은 탈퇴와 같은 revokeConnection 을 쓴다
  const purgeSrc = read("lib/retention/purge.ts");
  assert.match(purgeSrc, /revokeExpiredConnections\(/, "하루 청소가 연결 철회 길을 넘기지 않는다");
  const service = read("lib/connect/service.ts");
  const fn = service.slice(service.indexOf("export async function revokeExpiredConnections"));
  assert.ok(service.includes("export async function revokeExpiredConnections") && /await revokeConnection\(store, ring, record, fetcher\)/.test(fn.slice(0, fn.indexOf("\n}\n"))), "청소 철회는 탈퇴와 같은 revokeConnection 을 쓴다");
}

// 1-2c) 철회 길이 통째로 돌 수 없으면(금고 열쇠 CONNECT_VAULT_KEY 를 못 읽음) 그 규칙은 이번에 건너뛴다 — 철회 없이 지우지 않고, 까닭을 남기고, 다음 청소 때 다시
{
  const rule = RETENTION_RULES.find((item) => item.id === "connection-expired")!;
  const seed = () => ({ connections: [
    { id: "a", owner_hash: "h1", renewed_at: ago(3), grant_days: 1 },
    { id: "c", owner_hash: "h3", renewed_at: ago(31), grant_days: 30 },
  ] });
  // 일반 규칙: 철회 길이 '못 씀'이면 지우지 않고 까닭을 남긴다
  const db = memoryDb(seed());
  const skipped = await purgeExpiredRows(db, NOW, [rule], { revoke: { connection: { unavailable: "no_vault_key" } } });
  assert.equal(db.tables.connections.length, 2, "열쇠 없이(철회 없이) 기간 지난 연결을 지웠다");
  assert.deepEqual(skipped.failed, ["connection-expired:revoke_unavailable:no_vault_key"], "까닭을 남긴다");
  assert.equal(skipped.deleted[rule.id], undefined);
  // 다음 청소 때 열쇠가 있으면 그때 철회하고 지운다
  const later = await purgeExpiredRows(db, NOW, [rule], revokeSpy());
  assert.equal(later.deleted[rule.id], 2);
  assert.equal(db.tables.connections.length, 0);
  // 운영 길: 열쇠를 못 읽으면 철회 길이 '못 씀'(no_vault_key), 읽으면 탈퇴와 같은 철회 함수
  const store = {} as Parameters<typeof retentionRevokeHooks>[0];
  const fetcher = (async () => new Response(null)) as typeof fetch;
  assert.deepEqual(retentionRevokeHooks(store, null, fetcher), { revoke: { connection: { unavailable: "no_vault_key" } } }, "열쇠를 못 읽으면 연결 철회 길은 '못 씀'");
  assert.equal(typeof retentionRevokeHooks(store, {} as NonNullable<Parameters<typeof retentionRevokeHooks>[1]>, fetcher).revoke?.connection, "function");
  assert.match(read("lib/retention/purge.ts"), /retentionRevokeHooks\(new SupabaseConnectStore\(client\), await connectDeps\.keyRing\(\)\.catch\(\(\) => null\), connectDeps\.fetch\)/, "하루 청소가 이 길을 쓴다");
  // 연결 하나의 철회가 실패하는 것은 그대로 진행(위 1-2b) — 통째로 못 도는 경우만 건너뛴다
}

// 1-3) 금고 두 줄(vault-used · vault-unused)이 vaultRowExpired 와 같은 판정
{
  const rules = RETENTION_RULES.filter((rule) => rule.table === "agent_sealed_items");
  assert.equal(rules.length, 2);
  const samples: Row[] = [
    { id: "u-old", site: "naver", created_at: ago(90), last_used_at: ago(31) },
    { id: "u-new", site: "naver", created_at: ago(90), last_used_at: ago(29) },
    { id: "n-old", site: "naver", created_at: ago(31), last_used_at: null },
    { id: "n-new", site: "naver", created_at: ago(2), last_used_at: null },
  ];
  const db = memoryDb({ agent_sealed_items: samples.map((row) => ({ ...row })) });
  await purgeExpiredRows(db, NOW, rules);
  for (const row of samples) {
    const gone = !db.tables.agent_sealed_items.some((left) => left.id === row.id);
    const codeSays = vaultRowExpired({ site: String(row.site), createdAt: String(row.created_at), lastUsedAt: (row.last_used_at as string | null) ?? undefined } as never, NOW);
    assert.equal(gone, codeSays, `금고 ${row.id}: 청소와 읽을 때 지우기의 판정이 다르다`);
  }
}

// 2) 표가 없으면 건너뛰고, 한 표가 실패해도 나머지는 지운다
{
  const seed: Record<string, Row[]> = {};
  RETENTION_RULES.forEach((rule, i) => { (seed[rule.table] ??= []).push(...rowsFor(rule, i)); });
  const db = memoryDb(seed, { missing: ["connection_events"], broken: ["talk_memories"] });
  const result = await purgeExpiredRows(db, NOW);
  assert.ok(result.skipped.includes("connection-events"));
  assert.ok(result.failed.some((line) => line.startsWith("memory:delete_failed")), "실패는 sweep 의 attention 정규식(delete_failed)에 걸리게");
  assert.ok((result.deleted["talk-history"] ?? 0) > 0, "한 표 실패로 다른 표 청소가 멈췄다");
}

// 3) 스위치 · 하루 한 번
{
  delete process.env[RETENTION_PURGE_ENV];
  assert.deepEqual(await runRetentionPurgeNow(NOW), { off: true }, "스위치가 꺼져 있으면 DB 를 부르지 않는다");
  process.env[RETENTION_PURGE_ENV] = "1";
  assert.deepEqual(await runRetentionPurgeNow(new Date("2027-03-01T05:00:00Z")), { notDue: true });
  delete process.env[RETENTION_PURGE_ENV];
  assert.equal(retentionPurgeDue(new Date("2027-03-01T19:00:00Z")), true);   // KST 04:00
  assert.equal(retentionPurgeDue(new Date("2027-03-01T19:04:59Z")), true);
  assert.equal(retentionPurgeDue(new Date("2027-03-01T19:05:00Z")), false);
  assert.equal(retentionPurgeDue(new Date("2027-03-01T04:00:00Z")), false);  // UTC 4시 ≠ KST 4시
  // 하루에 정확히 한 번 걸린다(5분 간격 예약 실행)
  let hits = 0;
  for (let t = Date.parse("2027-03-01T00:00:00Z"); t < Date.parse("2027-03-02T00:00:00Z"); t += 5 * 60_000) if (retentionPurgeDue(new Date(t))) hits++;
  assert.equal(hits, 1);
  assert.match(read("lib/plan-builder/section-service.ts"), /step\("retention_purge", \(\) => runRetentionPurgeNow\(\)\)/, "5분 예약 실행이 청소를 부른다");
  assert.match(read("lib/plan-builder/section-service.ts"), /talkSchedules, retention \}/);
}

// 4) 날 수 = 코드 상수 · 근거 표기
{
  assert.equal(RETENTION_DAYS.talkHistory, TALK_HISTORY_LIMITS.keepDays, "대화 기록 날 수가 lib/talk/history.ts 와 다르다");
  assert.equal(RETENTION_DAYS.vault, CONNECTION_KEEP_DAYS);
  // 0일 = 저장하지 않는 사이트(정부 · 공공 — loginSaveAllowed 가 막는다). 그 밖에 30이 아닌 날 수가 생기면 청소 표를 사이트별로 나눠야 한다
  for (const site of AGENT_CONNECTIONS) {
    if (site.keepDays === 0) { assert.equal(loginSaveAllowed(site.loginUrl), false, `${site.id}: 0일인데 로그인 상태 저장이 막혀 있지 않다`); continue; }
    assert.equal(site.keepDays, RETENTION_DAYS.vault, `${site.id}: 사이트별 보관 일수가 30이 아니면 청소 표를 사이트별로 나눠야 한다`);
  }
  for (const rule of RETENTION_RULES) {
    assert.match(rule.basis, /^구현\((앱 코드|대입)\): /, `${rule.id}: 근거는 '구현(앱 코드)' · '구현(대입)' 중 하나`);
    assert.ok(rule.days >= 1 && Number.isInteger(rule.days), rule.id);
  }
  assert.equal(new Set(RETENTION_RULES.map((rule) => rule.id)).size, RETENTION_RULES.length);
}

// 5) main 에 있는 표 · 칸만 optional 없이 — 마이그레이션의 create table 안에 칸이 있어야 한다
{
  const migrations = readdirSync(new URL("../supabase/migrations/", import.meta.url)).map((name) => read(`supabase/migrations/${name}`)).join("\n");
  for (const rule of RETENTION_RULES) {
    const block = new RegExp(`create table if not exists public\\.${rule.table} \\(([\\s\\S]*?)\\n\\);`).exec(migrations)?.[1] ?? null;
    if (rule.optional) { assert.equal(block, null, `${rule.id}: 표 ${rule.table} 가 main 에 들어왔다 — optional 을 빼라`); continue; }
    assert.ok(block, `${rule.id}: 표 ${rule.table} 가 마이그레이션에 없다`);
    for (const column of [rule.column, rule.whereNull, rule.whereNotNull, rule.daysColumn].filter(Boolean) as string[]) {
      assert.match(block!, new RegExp(`\\b${column}\\b`), `${rule.id}: ${rule.table}.${column} 칸이 없다`);
    }
  }
}

// 6) 탈퇴 때 모두 지움 — 청소 표의 main 표는 모두 탈퇴 길(account-delete 와 그 도우미)에서도 지운다
{
  const deletePath = [
    "lib/account-delete.ts", "lib/agent/vault-sealed/store.ts", "lib/agent/work-rows-delete.ts", "lib/talk/history-supabase.ts",
    "lib/talk/memory-supabase.ts", "lib/schedule/delete.ts", "lib/push/devices.ts",
    "lib/connect/store.ts", "lib/agent/vault-log-store.ts", "lib/push/rows-delete.ts",
  ].map(read).join("\n");
  const accountDelete = read("lib/account-delete.ts");
  for (const helper of ["removeAgentVaultFor(", "removeAgentWorkRows(", "removeTalkHistoryRows(", "removeTalkMemoryRows(", "removeScheduleRows(", "removePushDeviceRows("]) assert.ok(accountDelete.includes(helper), `탈퇴가 ${helper} 를 부르지 않는다`);
  for (const rule of RETENTION_RULES.filter((item) => !item.optional && !item.keptOnAccountDelete)) {
    assert.ok(deletePath.includes(`"${rule.table}"`), `${rule.id}: 탈퇴 길에 표 ${rule.table} 가 없다`);
  }
  assert.match(accountDelete, /optionalDelete\("rate_limits", "key", userId\)/, "탈퇴가 계정 번호의 이용 한도 칸을 지운다");
}

// 7) 손님 지우기 길
{
  const history = read("app/api/talk/history/route.ts");
  assert.match(history, /history\.clear\(checked\.ownerHash, planOf\(params\.get\("planId"\)\)\)/, "사업 대화 전체를 지우는 길(DELETE ?planId=)");
  assert.match(history, /params\.get\("all"\) === "1" \? await history\.clearAll\(checked\.ownerHash\)/, "계정의 대화 전부를 지우는 길(DELETE ?all=1 — 내 설정)");
  const offers = read("app/api/talk/offers/route.ts");
  assert.match(offers, /export async function DELETE/);
  assert.match(offers, /\.eq\("owner_hash", gate\.identity\.ownerHash\)\.lt\("day", koreaDay\(new Date\(\)\)\)/, "지난 제안만, 그 계정 안에서");
  assert.match(read("app/api/talk/memories/[path]/route.ts"), /export async function DELETE/, "기억 지우기 길");
  assert.match(read("lib/talk/memory.ts"), /name: "delete_episode"/, "대화로 기억 지우기");
}

console.log(JSON.stringify({ retentionPurge: "ok", rules: RETENTION_RULES.length, optional: RETENTION_RULES.filter((rule) => rule.optional).length }));
}

main().catch((error) => { console.error(error); process.exit(1); });
