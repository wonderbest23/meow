import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AGENT_WORK_TABLES, removeAgentWorkRows } from "../lib/agent/work-rows-delete";
import { runnerAutonomy } from "../lib/agent/remote/service";
import { DEFAULT_WORK_PREFS, type ChannelTarget, type WorkChannel } from "../lib/notify-work/channels";
import { dispatchWorkNotice, memoryNoticeStore, type DispatchDeps } from "../lib/notify-work/dispatch";
import type { WorkNotice } from "../lib/notify-work/content";
import { MemoryAutonomyStore, saveAutonomy } from "../lib/prefs/autonomy";
import { layeredAutonomyStore } from "../lib/prefs/autonomy-db";
import { parseWorkPrefsPatch, workNoticePrefsStore } from "../lib/prefs/work-notice-prefs";

/*
 * 내 설정의 저장 규칙(2026-12-04) — 실제 DB 없이 가짜 DB 로. 스키마는 운영 표 그대로(supabase/migrations/20261204120000_agent_work_tables.sql).
 *  1) 작업 알림 스위치 → 저장(work_notice_prefs) → 알림 보내기(dispatch)가 그 설정을 따른다(끈 종류는 아예 안 보냄 · 내용 숨김은 일반 문구)
 *  2) 표가 없거나 DB 모드가 아니면 깨지지 않고 메모리로 떨어지고, 거기서도 왕복한다. 그 밖의 DB 오류는 됐다고 하지 않는다
 *  3) 자율 단계: 저장 왕복과 러너가 읽는 값(runnerAutonomy)이 같다 · 표가 없으면 쿠키로 · 표에 쓴 값이 다른 기기(쿠키 없음)에서도 읽힌다
 *  4) 회원 탈퇴: 6개 표에서 그 계정 줄이 모두 지워지고 남의 줄은 남는다 · 표가 없어도 탈퇴는 이어진다 · 다른 DB 오류면 던진다
 *  5) 연결: 알림 보내기 · 화면 · API · 러너 · 탈퇴가 이 저장들을 실제로 쓴다(소스)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const OWNER_A = "alias-a-0000000000000000000000000", OWNER_B = "alias-b-0000000000000000000000000";
const HASH_A = "a".repeat(64), HASH_B = "b".repeat(64);

/* ── 가짜 DB — 쓰는 모양만(eq · maybeSingle · upsert onConflict · delete count). missing: 표 없음(PGRST205) · broken: 다른 오류 ── */
type Row = Record<string, unknown>;
const PKS: Record<string, string[]> = { account_prefs: ["owner_hash"], work_boards: ["id"], work_notice_slots: ["slot"], work_notice_sends: ["slot", "stamp", "channel"], work_notice_deferred: ["slot", "channel"], work_notice_prefs: ["owner"] };
function fakeDb(options: { missing?: string[]; broken?: string[] } = {}) {
  const tables: Record<string, Row[]> = {};
  for (const name of Object.keys(PKS)) tables[name] = [];
  function from(table: string) {
    let op: "select" | "upsert" | "delete" = "select";
    let values: Row = {};
    let single = false, count = false;
    const filters: Array<(row: Row) => boolean> = [];
    const run = () => {
      if (options.missing?.includes(table)) return { data: null, error: { code: "PGRST205" }, count: null };
      if (options.broken?.includes(table)) return { data: null, error: { code: "57014" }, count: null };
      const rows = tables[table];
      const match = (row: Row) => filters.every((fn) => fn(row));
      if (op === "upsert") { const found = rows.find((row) => PKS[table].every((key) => row[key] === values[key])); if (found) Object.assign(found, values); else rows.push({ ...values }); return { data: null, error: null, count: null }; }
      if (op === "delete") { const hit = rows.filter(match); tables[table] = rows.filter((row) => !match(row)); return { data: null, error: null, count: count ? hit.length : null }; }
      const hit = rows.filter(match).map((row) => ({ ...row }));
      return { data: single ? hit[0] ?? null : hit, error: null, count: null };
    };
    const builder: Record<string, unknown> = {
      select() { return builder; },
      upsert(row: Row) { op = "upsert"; values = row; return builder; },
      delete(opts?: { count?: string }) { op = "delete"; count = opts?.count === "exact"; return builder; },
      eq(col: string, value: unknown) { filters.push((row) => row[col] === value); return builder; },
      maybeSingle() { single = true; return builder; },
      then(resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) { return Promise.resolve(run()).then(resolve, reject); },
    };
    return builder;
  }
  return { tables, client: { from } as unknown as SupabaseClient };
}

/* 가짜 메일 길 — 무엇을 보냈는지 적는다 */
function deps(prefsFor: DispatchDeps["prefsFor"], sent: WorkNotice[]): DispatchDeps {
  // 사이트 이름 · 세부까지 싣는 길(기기 알림 모양) — 내용 숨김이 실제로 걸러 내는지 보려고
  const device: WorkChannel = { id: "web_push", loud: false, canProgress: true, carries: "full", patient: false, wants: "email", ready: () => true, async send(notice: WorkNotice, _t: ChannelTarget) { sent.push(notice); return { status: "sent" as const }; } };
  return { store: memoryNoticeStore(), channels: [device], prefsFor, targetFor: async () => ({ email: "owner@example.com" }), watching: async () => false, now: Date.parse("2026-12-04T12:00:00+09:00"), mailNeedWaitMs: 0 };
}

async function main() {
  /* ── 1) 스위치 → 저장 → dispatch 가 따른다 ── */
  {
    const db = fakeDb();
    const store = workNoticePrefsStore(db.client);
    assert.deepEqual(await store.read(OWNER_A), DEFAULT_WORK_PREFS, "줄이 없으면 기본값(다 켜짐 · 내용 보임)");
    // 화면이 보내는 몸통 그대로
    const patch = parseWorkPrefsPatch({ hidden: true });
    assert.ok(patch);
    assert.deepEqual(await store.write(OWNER_A, patch!), { ...DEFAULT_WORK_PREFS, hidden: true });
    assert.equal(db.tables.work_notice_prefs.length, 1, "운영 표에 한 줄");
    assert.deepEqual(db.tables.work_notice_prefs[0], { owner: OWNER_A, enabled: true, progress: true, done: true, hidden: true, off_channels: [] }, "표의 칸 이름 · 값이 스키마와 같다");
    assert.equal(store.mode(), "db");

    // 내용 숨김 → 보낸 알림에 사이트 이름 · 자세한 글이 없다
    const sent: WorkNotice[] = [];
    await dispatchWorkNotice({ runId: "run_hidden1", owner: OWNER_A, stamp: 1, status: { kind: "done" }, siteName: "비밀가게몰" }, deps(workNoticePrefsStore(db.client).read, sent));
    assert.equal(sent.length, 1, "끝난 소식은 간다");
    assert.equal(sent[0].hidden, true, "내용 숨김을 따른다");
    assert.equal(sent[0].siteName, null, "사이트 이름이 없다");

    // 진행 중 알림 끄기 → 진행 소식은 안 가고, 끝난 소식은 간다
    await store.write(OWNER_A, parseWorkPrefsPatch({ progress: false })!);
    const progress: WorkNotice[] = [];
    const quiet = deps(workNoticePrefsStore(db.client).read, progress);
    await dispatchWorkNotice({ runId: "run_prog001", owner: OWNER_A, stamp: 1, status: { kind: "running", done: 1, total: 3 } }, quiet);
    assert.equal(progress.length, 0, "진행 중 소식은 가지 않는다");
    await dispatchWorkNotice({ runId: "run_prog001", owner: OWNER_A, stamp: 2, status: { kind: "done" } }, quiet);
    assert.equal(progress.length, 1, "끝난 소식은 간다");
    await store.write(OWNER_A, { progress: true });

    // 전체 끄기 → 아예 보내지 않는다
    await store.write(OWNER_A, parseWorkPrefsPatch({ enabled: false })!);
    const none: WorkNotice[] = [];
    const result = await dispatchWorkNotice({ runId: "run_off0001", owner: OWNER_A, stamp: 1, status: { kind: "failed" } }, deps(workNoticePrefsStore(db.client).read, none));
    assert.equal(none.length, 0, "끈 사람에게는 실패 소식도 가지 않는다");
    assert.ok(result.skipped.some((item) => item.why === "turned_off"), "건너뛴 까닭 = 꺼 둠");
    // 남의 설정은 그대로
    assert.deepEqual(await store.read(OWNER_B), DEFAULT_WORK_PREFS, "다른 손님은 기본값");
    // 다시 켜면 간다 · done · off(화면에 없는 칸)는 그대로 남는다
    (db.tables.work_notice_prefs[0] as Row).off_channels = ["sms"];
    assert.deepEqual(await store.write(OWNER_A, { enabled: true }), { enabled: true, progress: true, done: true, hidden: true, off: ["sms"] }, "화면에 없는 칸은 건드리지 않는다");

    // 몸통 검사 — 세 스위치 말고는 저장하지 않는다
    for (const bad of [null, {}, [], { enabled: "yes" }, { done: false }, { off_channels: [] }, { enabled: true, owner: OWNER_B }]) assert.equal(parseWorkPrefsPatch(bad), null, `받지 않는 몸통: ${JSON.stringify(bad)}`);
  }

  /* ── 2) 표가 없거나 DB 모드가 아니면 메모리로 · 다른 오류는 던진다 ── */
  {
    const missing = fakeDb({ missing: ["work_notice_prefs"] });
    const memory = new Map();
    const store = workNoticePrefsStore(missing.client, memory);
    assert.deepEqual(await store.read(OWNER_A), DEFAULT_WORK_PREFS, "표가 없어도 깨지지 않는다");
    assert.equal(store.mode(), "memory", "그 뒤로는 메모리");
    await store.write(OWNER_A, { progress: false });
    assert.equal((await workNoticePrefsStore(missing.client, memory).read(OWNER_A)).progress, false, "메모리에서도 왕복한다(같은 서버의 알림 보내기가 따른다)");
    const sent: WorkNotice[] = [];
    await dispatchWorkNotice({ runId: "run_memory1", owner: OWNER_A, stamp: 1, status: { kind: "done" } }, deps(workNoticePrefsStore(missing.client, memory).read, sent));
    assert.equal(sent.length, 1);

    const noDb = workNoticePrefsStore(null, new Map());
    assert.equal(noDb.mode(), "memory", "DB 모드가 아니면 메모리");
    assert.equal((await noDb.write(OWNER_A, { hidden: true })).hidden, true);
    assert.equal((await noDb.read(OWNER_A)).hidden, true);

    const broken = workNoticePrefsStore(fakeDb({ broken: ["work_notice_prefs"] }).client, new Map());
    await assert.rejects(() => broken.write(OWNER_A, { enabled: false }), "다른 DB 오류는 저장됐다고 하지 않는다");
  }

  /* ── 3) 자율 단계 — 저장 왕복 = 러너가 읽는 값 ── */
  {
    const db = fakeDb();
    const cookie = new MemoryAutonomyStore();
    const store = layeredAutonomyStore(db.client, cookie);
    const identity = { userId: "user-a", email: null, ownerHash: HASH_A };
    assert.equal(await runnerAutonomy(identity, { readAutonomy: store.read }), "ask_irreversible", "아무것도 없으면 기본 단계");
    // 고른 적이 있는가 — 자율 채팅이 첫 대화에서 '어디까지 알아서 할까요'를 물을지 이것으로 정한다(lib/talk/autonomy-choice.ts)
    assert.equal(await store.choice!(HASH_A), null, "아무것도 없으면 아직 안 고름(기본 단계와 다르다)");
    for (const level of ["max_auto", "ask_all", "ask_irreversible"] as const) {
      assert.equal((await saveAutonomy(store, HASH_A, level)).status, 200);
      assert.equal(await store.read(HASH_A), level, `${level}: 왕복`);
      assert.equal(await store.choice!(HASH_A), level, `${level}: 고른 값`);
      assert.equal(await layeredAutonomyStore(db.client, new MemoryAutonomyStore()).choice!(HASH_A), level, `${level}: 쿠키 없는 다른 기기에서도 고른 것으로 읽힌다(표)`);
      assert.equal(await runnerAutonomy(identity, { readAutonomy: layeredAutonomyStore(db.client, new MemoryAutonomyStore()).read }), level, `${level}: 러너가 읽는 값이 같다(쿠키 없는 다른 자리에서도)`);
    }
    await saveAutonomy(store, HASH_A, "max_auto");
    assert.deepEqual(db.tables.account_prefs.map((row) => [row.owner_hash, row.autonomy]), [[HASH_A, "max_auto"]], "운영 표에 계정 해시 · 세 값 중 하나로 한 줄");
    assert.equal(await cookie.read(HASH_A), "max_auto", "쿠키에도 같은 값(표가 잠시 안 보일 때)");
    assert.equal(await store.read(HASH_B), "ask_irreversible", "남의 단계는 섞이지 않는다");
    assert.equal((await saveAutonomy(store, HASH_A, "auto")).status, 400, "틀린 값은 저장하지 않는다");
    assert.equal(await store.read(HASH_A), "max_auto");
    // 표에 깨진 값이 있어도 기본 쪽(쿠키 → 기본)으로 읽는다
    db.tables.account_prefs[0].autonomy = "everything";
    assert.equal(await layeredAutonomyStore(db.client, new MemoryAutonomyStore()).read(HASH_A), "ask_irreversible", "깨진 값 → 기본 단계");
    assert.equal(await layeredAutonomyStore(db.client, new MemoryAutonomyStore()).choice!(HASH_A), null, "깨진 값은 고른 것이 아니다(다시 묻는다)");
    assert.equal(await layeredAutonomyStore(null, { read: async () => { throw new Error("no request"); }, write: async () => {}, choice: async () => { throw new Error("no request"); } }).choice!(HASH_A), null, "쿠키를 못 읽는 자리여도 던지지 않는다");

    // 표가 없으면 쿠키로 — 깨지지 않는다
    const cookie2 = new MemoryAutonomyStore();
    const missing = layeredAutonomyStore(fakeDb({ missing: ["account_prefs"] }).client, cookie2);
    assert.equal(await missing.read(HASH_A), "ask_irreversible");
    assert.equal((await saveAutonomy(missing, HASH_A, "ask_all")).status, 200, "표가 없어도 저장된다(쿠키)");
    assert.equal(await missing.read(HASH_A), "ask_all");
    assert.equal(missing.mode(), "cookie");
    // DB 모드가 아니면 쿠키
    const noDb = layeredAutonomyStore(null, new MemoryAutonomyStore());
    assert.equal((await saveAutonomy(noDb, HASH_A, "max_auto")).status, 200);
    assert.equal(await runnerAutonomy(identity, { readAutonomy: noDb.read }), "max_auto");
    // 다른 DB 오류: 쓰기는 '저장하지 못했어요', 읽기는 쿠키로(러너가 멈추지 않게)
    const broken = layeredAutonomyStore(fakeDb({ broken: ["account_prefs"] }).client, new MemoryAutonomyStore());
    assert.equal((await saveAutonomy(broken, HASH_A, "max_auto")).status, 503, "됐다고 하지 않는다");
    assert.equal(await broken.read(HASH_A), "ask_irreversible");
    // 쿠키를 못 읽는 자리(요청 밖)여도 던지지 않는다
    const throwing = layeredAutonomyStore(null, { read: async () => { throw new Error("no request"); }, write: async () => {} });
    assert.equal(await throwing.read(HASH_A), "ask_irreversible");
  }

  /* ── 4) 회원 탈퇴 — 6개 표에서 그 계정 줄이 모두 지워진다 ── */
  {
    assert.deepEqual(AGENT_WORK_TABLES.map((item) => item.table).sort(), ["account_prefs", "work_boards", "work_notice_deferred", "work_notice_prefs", "work_notice_sends", "work_notice_slots"], "새 표 6개 모두");
    const db = fakeDb();
    const seed = (owner: { hash: string; alias: string }, n: number) => {
      db.tables.account_prefs.push({ owner_hash: owner.hash, autonomy: "max_auto" });
      db.tables.work_boards.push({ id: `b${n}`, owner_hash: owner.hash, board: {} });
      db.tables.work_notice_prefs.push({ owner: owner.alias, enabled: false });
      db.tables.work_notice_deferred.push({ slot: `work:r${n}`, channel: "mail", owner: owner.alias });
      db.tables.work_notice_sends.push({ slot: `work:r${n}`, stamp: 1, channel: "mail", owner: owner.alias });
      db.tables.work_notice_slots.push({ slot: `work:r${n}`, owner: owner.alias, stamp: 1 });
    };
    seed({ hash: HASH_A, alias: OWNER_A }, 1); seed({ hash: HASH_A, alias: OWNER_A }, 2); seed({ hash: HASH_B, alias: OWNER_B }, 3);
    const removed = await removeAgentWorkRows(db.client, { ownerHash: HASH_A, alias: OWNER_A });
    for (const { table } of AGENT_WORK_TABLES) {
      assert.ok(!db.tables[table].some((row) => row.owner_hash === HASH_A || row.owner === OWNER_A), `${table}: 그 계정 줄이 남지 않는다`);
      assert.ok(db.tables[table].some((row) => row.owner_hash === HASH_B || row.owner === OWNER_B), `${table}: 남의 줄은 남는다`);
      assert.ok(removed[table] >= 1, `${table}: 지운 수를 센다(${removed[table]})`);
    }
    // 가명이 없으면(작업 서버 열쇠 없음) 계정 해시 표만
    const db2 = fakeDb();
    db2.tables.account_prefs.push({ owner_hash: HASH_A });
    db2.tables.work_notice_prefs.push({ owner: OWNER_A });
    const hashOnly = await removeAgentWorkRows(db2.client, { ownerHash: HASH_A, alias: null });
    assert.equal(hashOnly.account_prefs, 1);
    assert.equal(hashOnly.work_notice_prefs, 0, "가명이 없으면 가명 표는 건드리지 않는다");
    // 표가 없어도 탈퇴는 이어진다 · 다른 오류면 던진다(탈퇴 완료라고 답하지 않게)
    const partly = await removeAgentWorkRows(fakeDb({ missing: ["work_boards", "work_notice_sends"] }).client, { ownerHash: HASH_A, alias: OWNER_A });
    assert.equal(partly.work_boards, 0);
    await assert.rejects(() => removeAgentWorkRows(fakeDb({ broken: ["work_notice_prefs"] }).client, { ownerHash: HASH_A, alias: OWNER_A }), /ACCOUNT_DELETE_FAILED:work_notice_prefs/);
  }

  /* ── 5) 연결(소스) ── */
  {
    assert.match(read("lib/account-delete.ts"), /removeAgentWorkRows\(supabase, \{ ownerHash, alias: usableRunnerKey\(runnerKey\) \? await ownerAlias\(runnerKey, userId\) : null \}\)/, "회원 탈퇴가 6개 표를 지운다(계정 해시 · 작업 서버 가명)");
    assert.match(read("lib/agent/remote/notices.ts"), /prefsFor: \(owner\) => serverWorkPrefsStore\(\)\.read\(owner\)/, "알림 보내기가 화면과 같은 저장을 읽는다");
    assert.match(read("lib/prefs/autonomy-server.ts"), /autonomyStore = \(\): AutonomyStore => layeredAutonomyStore\(getServerSupabase\(\), cookieAutonomyStore\)/, "단계 저장은 표 먼저, 없으면 쿠키");
    assert.match(read("lib/agent/remote/server.ts"), /readAutonomy: \(ownerHash\) => autonomyStore\(\)\.read\(ownerHash\)/, "러너는 같은 저장을 읽는다");
    const api = read("app/api/prefs/work-notices/route.ts");
    assert.match(api, /crossSiteBlocked\(request\)/, "다른 사이트에서 바꾸지 못한다");
    assert.match(api, /parseWorkPrefsPatch\(/, "몸통 검사를 거친다");
    assert.match(api, /workNoticeOwner\(identity\.userId\)/, "로그인한 본인의 가명으로만");
    assert.ok(!/create table|alter table/i.test(read("lib/prefs/work-notice-prefs.ts") + read("lib/prefs/autonomy-db.ts") + read("lib/agent/work-rows-delete.ts")), "스키마를 바꾸지 않는다");
    assert.match(read("lib/prefs/work-notice-prefs-server.ts"), /syntheticPreviewEnabled\(\) \? ownerAlias\(PREVIEW_KEY, userId\) : null/, "미리보기 열쇠는 합성 미리보기에서만");
  }

  console.log("settings-store: 모든 규칙 통과(작업 알림 스위치 · 자율 단계 표 · 탈퇴 6개 표)");
}

main().catch((error) => { console.error(error); process.exit(1); });
