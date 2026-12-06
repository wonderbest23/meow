import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ownerAlias } from "../lib/agent/remote/token";
import { memoryAccessStore, turnAccessOff, turnAccessOn, type AccessVerdict } from "../lib/agent/vault-access";
import { DAY_MS } from "../lib/agent/vault-phone/rules";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { ACTIVITY_KINDS, ACTIVITY_REASON_TEXT, ACTIVITY_TEXT, memoryActivityStore, memoryNoticeSettings, type ActivityReason } from "../lib/schedule/notices";
import { sweepSchedules, type SweepDeps } from "../lib/schedule/runner";
import { draftSchedule } from "../lib/schedule/service";
import { runTalkAction } from "../lib/schedule/actions";
import { memoryScheduleStore, type Playbook, type ScheduleStore } from "../lib/schedule/store";
import { scheduleUsesLogin, scheduleVaultGate } from "../lib/schedule/vault-gate";
import { memoryOfferStore } from "../lib/suggest/offers";

/*
 * 금고 허락이 끝나면 그 로그인을 쓰는 예약을 멈추고 알린다 — 규칙 시험(memory-schedule-stop-on-grant-expiry). 가짜 저장소 · AI 0번.
 *   (가) 허락 기간이 지남 + 맡긴 로그인을 쓰는 예약 → 대화 차례 0번 · 실행 줄 '건너뜀(vault_grant)' · 예약과 절차 멈춤 · 알림 한 통(메일 줄 — '스스로 한 일'을 꺼도 간다) · 다음 5분 실행은 다시 집지 않는다
 *   (나) 허락이 열려 있으면 그대로 실행 · 멈추지 않는다
 *   (다) '그 로그인을 쓰는 예약'만 — 맡긴 로그인(로그인 · 2단계 키 · 로그인 상태)이 없으면 그대로 실행. 절차에 연결이 적혀 있으면 그 연결의 로그인만 본다
 *   (라) 손님이 허락을 끔 → 같은 멈춤, 글은 '끔' 줄 · 다시 켜고 예약을 다시 켜면 다음 때 실행
 *   (마) 스위치(AGENT_VAULT_ACCESS_ENABLED)가 꺼져 있으면 문이 없다(지금과 같다) · 허락을 읽지 못하면 멈추지 않는다(작업 서버 금고 API 가 그대로 막는다)
 *   (바) 알림의 저장 종류는 운영 표(talk_activity)의 종류 제약 안 — 표를 바꾸지 않는다. 까닭 글은 표 한 곳(ACTIVITY_REASON_TEXT)
 */
const OWNER = "owner-vault-grant";
const KEY = `runner-key-GRANT-${"g".repeat(40)}`;
const ENV = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, AGENT_VAULT_ACCESS_ENABLED: "1" };
const MON_8 = new Date("2026-12-06T23:00:00Z");
const AT_9 = new Date("2026-12-07T00:01:00Z");
const USER = "user-grant-1";
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${(error as Error).message.split("\n").join("\n     ")}`); }
}

async function confirmed(store: ScheduleStore, name = "주간 매출 정리") {
  const drafted = await draftSchedule(store, { ownerHash: OWNER, planId: "plan-1", name, task: "지난주 매출 정리해 줘", rule: { freq: "weekly", days: [1], at: "09:00" }, autonomy: "max_auto", now: MON_8 });
  assert.ok(drafted.ok);
  const done = await runTalkAction({ kind: "create_scheduled_action", payload: { id: drafted.entry.schedule.id } }, { ownerHash: OWNER, now: MON_8, scheduleOn: true, suggestOn: false, schedules: () => store, offers: () => memoryOfferStore(), confirmInput: async () => ({ autonomy: "max_auto", route: "n1.route" }) });
  assert.equal(done.status, 200);
  return drafted.entry.schedule.id;
}

/** 손님 한 명의 세상 — 허락 줄 · 금고 줄 · 예약 · 5분 실행 준비물(실제 문 scheduleVaultGate 를 그대로 끼운다) */
async function world(input: { grant: "open" | "expired" | "off" | "none"; logins: Array<{ site: string; kind: "login" | "totp" | "session" | "identity" }>; env?: Record<string, string | undefined>; brokenAccess?: boolean }) {
  const store = memoryScheduleStore();
  const access = memoryAccessStore();
  const vault = new MemorySealedStore();
  const owner = await ownerAlias(KEY, USER);
  const now = AT_9.getTime();
  if (input.grant !== "none") {
    const opened = turnAccessOn(null, input.grant === "expired" ? now - 31 * DAY_MS : now - DAY_MS);
    await access.write(USER, owner, input.grant === "off" ? turnAccessOff(opened, now - 60_000) : opened);
  }
  let n = 0;
  for (const item of input.logins) await vault.put({ id: `row-${++n}`, customerId: owner, kind: item.kind, site: item.site, label: `${item.site} ${item.kind}`, createdAt: MON_8.toISOString(), lastUsedAt: null, keyVersion: "v1", wrappedKey: "a", wrapNonce: "b", ciphertext: `c${n}`, nonce: "d" });
  const id = await confirmed(store);
  const activity = memoryActivityStore();
  const settings = memoryNoticeSettings();
  await settings.write(OWNER, { systemOwnedActions: false });
  const turns: string[] = [];
  let clock = AT_9;
  const gate = scheduleVaultGate({ env: input.env ?? ENV, access: input.brokenAccess ? { ...access, read: async () => { throw new Error("db down"); } } : access, vault, now: () => clock.getTime() });
  const deps: SweepDeps = {
    env: { TALK_SCHEDULE_ENABLED: "1" }, now: () => clock, store, activity, settings,
    identityFor: async () => ({ userId: USER, email: "op@example.com", operator: true, consented: true }),
    accountAutonomy: async () => "max_auto",
    turn: async ({ playbook }) => { turns.push(playbook.name); return { reason: "done", text: "정리했어요.", cards: [], costWon: 1, agentRunId: null }; },
    record: async () => true,
    vaultGate: gate,
  };
  return { store, access, vault, owner, id, activity, settings, turns, deps, gate, setClock: (at: Date) => { clock = at; } };
}

(async () => {
  await rule("(가) 허락 기간이 지남 + 맡긴 로그인을 쓰는 예약 → 실행 0 · 건너뜀 줄 · 예약과 절차 멈춤 · 알림 한 통(메일 줄) · 다음 때 다시 집지 않음", async () => {
    const w = await world({ grant: "expired", logins: [{ site: "nid.naver.com", kind: "login" }] });
    const swept = await sweepSchedules(w.deps);
    assert.ok(!swept.off && swept.claimed === 1 && swept.skipped === 1 && swept.ran === 0);
    assert.deepEqual(w.turns, [], "대화 차례(AI)를 부르지 않는다");
    const [entry] = await w.store.entries(OWNER);
    assert.equal(entry.schedule.status, "paused"); assert.equal(entry.schedule.nextRunAt, null); assert.equal(entry.playbook.status, "paused");
    const runs = await w.store.runs(OWNER, w.id, 5);
    assert.equal(runs.length, 1); assert.equal(runs[0].status, "skipped"); assert.equal(runs[0].errorCode, "vault_grant");
    assert.equal(w.activity.rows.length, 1);
    const [row] = w.activity.rows;
    const text = ACTIVITY_REASON_TEXT.vault_grant_expired;
    assert.equal(row.kind, text.kind); assert.equal(row.title, text.title); assert.equal(row.line, text.line.replace("{name}", "‘주간 매출 정리’"));
    assert.equal(row.mailState, "pending", "메일로 알린다 — '스스로 한 일' 알림을 꺼도 멈춤은 간다");
    assert.equal(ACTIVITY_TEXT[text.kind].owned, false);
    // 다음 주 같은 때 — 멈춘 예약은 다시 집지 않는다(알림도 한 통)
    w.setClock(new Date("2026-12-14T00:01:00Z"));
    const again = await sweepSchedules(w.deps);
    assert.ok(!again.off && again.claimed === 0);
    assert.equal(w.activity.rows.length, 1);
  });

  await rule("(나) 허락이 열려 있으면 그대로 실행 · 멈추지 않는다", async () => {
    const w = await world({ grant: "open", logins: [{ site: "nid.naver.com", kind: "login" }] });
    const swept = await sweepSchedules(w.deps);
    assert.ok(!swept.off && swept.ran === 1);
    assert.deepEqual(w.turns, ["주간 매출 정리"]);
    assert.equal((await w.store.entries(OWNER))[0].schedule.status, "active");
    assert.equal(w.activity.rows[0]?.kind, "schedule_done");
  });

  await rule("(다) 그 로그인을 쓰는 예약만 — 맡긴 로그인이 없으면 그대로 실행 · 절차에 연결이 적혀 있으면 그 연결의 로그인만 본다", async () => {
    for (const logins of [[], [{ site: "identity.self", kind: "identity" as const }]]) {
      const w = await world({ grant: "expired", logins });
      const swept = await sweepSchedules(w.deps);
      assert.ok(!swept.off && swept.ran === 1, `맡긴 로그인 ${logins.length ? "없음(본인확인 정보만)" : "없음"} → 그대로`);
      assert.equal((await w.store.entries(OWNER))[0].schedule.status, "active");
    }
    const body = (connections: string[]) => ({ body: { trigger: { kind: "schedule" }, steps: [], connections, checks: [], stops: [], task: "", planId: null, route: null } }) as Pick<Playbook, "body">;
    const saved = [{ site: "hometax.go.kr", kind: "session" as const }];
    assert.equal(scheduleUsesLogin(body([]), saved), true, "연결이 적혀 있지 않은 예약(대화에서 만든 것) — 맡긴 로그인이 있으면 쓴다고 본다(멈추는 쪽이 안전)");
    assert.equal(scheduleUsesLogin(body(["naver"]), saved), false, "네이버 연결만 쓰는 절차 — 홈택스 로그인은 상관없다");
    assert.equal(scheduleUsesLogin(body(["naver"]), [...saved, { site: "nid.naver.com", kind: "totp" }]), true, "그 연결의 2단계 키가 있으면 쓴다");
    assert.equal(scheduleUsesLogin(body(["nid.naver.com"]), [{ site: "nid.naver.com", kind: "login" }]), true, "연결 칸에 주소를 적어도 같은 뜻");
    assert.equal(scheduleUsesLogin(body([]), [{ site: "identity.self", kind: "identity" }]), false, "본인확인 정보는 사이트 로그인이 아니다");
    // 실제 5분 실행 — 절차가 네이버만 쓰고 맡긴 것은 홈택스뿐이면 그대로 돈다
    const w = await world({ grant: "expired", logins: saved });
    const declared = { ...w.store, playbook: async (id: string) => { const found = await w.store.playbook(id); return found && { ...found, body: { ...found.body, connections: ["naver"] } }; } } as ScheduleStore;
    const swept = await sweepSchedules({ ...w.deps, store: declared });
    assert.ok(!swept.off && swept.ran === 1);
  });

  await rule("(라) 손님이 허락을 끔 → 같은 멈춤 · '끔' 글 · 다시 켜고 예약을 다시 켜면 다음 때 실행", async () => {
    const w = await world({ grant: "off", logins: [{ site: "nid.naver.com", kind: "session" }] });
    await sweepSchedules(w.deps);
    assert.deepEqual(w.turns, []);
    const [row] = w.activity.rows;
    assert.equal(row.title, ACTIVITY_REASON_TEXT.vault_grant_off.title);
    assert.equal((await w.store.runs(OWNER, w.id, 5))[0].errorCode, "vault_grant");
    // 다시 켜기 — 허락(손님 길) + 예약 다시 켜기(화면 동작) → 다음 때 실행
    const later = new Date("2026-12-10T00:00:00Z");
    await w.access.write(USER, w.owner, turnAccessOn(await w.access.read(USER), later.getTime()));
    const resumed = await runTalkAction({ kind: "toggle_scheduled_action", payload: { name: "주간 매출 정리", paused: false } }, { ownerHash: OWNER, now: later, scheduleOn: true, suggestOn: false, schedules: () => w.store, offers: () => memoryOfferStore(), confirmInput: async () => ({ autonomy: "max_auto", route: "n1.route" }) });
    assert.equal(resumed.status, 200);
    w.setClock(new Date("2026-12-14T00:01:00Z"));
    const swept = await sweepSchedules(w.deps);
    assert.ok(!swept.off && swept.ran === 1);
    assert.deepEqual(w.turns, ["주간 매출 정리"]);
  });

  await rule("(마) 스위치가 꺼져 있으면 문이 없다(지금과 같다) · 허락을 읽지 못하면 멈추지 않는다 · 실제 5분 실행이 이 문을 끼운다", async () => {
    for (const value of [undefined, "0", "true"]) {
      const w = await world({ grant: "expired", logins: [{ site: "nid.naver.com", kind: "login" }], env: { ...ENV, AGENT_VAULT_ACCESS_ENABLED: value } });
      assert.equal(w.gate, undefined, `스위치 ${value} — 문 없음`);
      const swept = await sweepSchedules(w.deps);
      assert.ok(!swept.off && swept.ran === 1);
    }
    const noRunner = await world({ grant: "expired", logins: [{ site: "nid.naver.com", kind: "login" }], env: { AGENT_VAULT_ACCESS_ENABLED: "1" } });
    assert.equal(noRunner.gate, undefined, "작업 서버 열쇠가 없으면(금고 가명을 못 만듦) 문 없음");
    const broken = await world({ grant: "expired", logins: [{ site: "nid.naver.com", kind: "login" }], brokenAccess: true });
    const swept = await sweepSchedules(broken.deps);
    assert.ok(!swept.off && swept.ran === 1, "허락을 읽지 못하면 멈추지 않는다 — 금고 줄은 작업 서버 금고 API 가 그대로 막는다");
    const verdicts: Array<AccessVerdict | null> = [];
    const w = await world({ grant: "expired", logins: [{ site: "nid.naver.com", kind: "login" }] });
    verdicts.push(await w.gate!((await w.store.entries(OWNER))[0].playbook, { userId: USER, email: null, operator: true, consented: true }));
    assert.deepEqual(verdicts, ["grant_required"]);
    assert.match(read("lib/schedule/server.ts"), /vaultGate: scheduleVaultGate\(\{/, "5분 실행 준비물이 이 문을 끼운다");
  });

  await rule("(바) 알림의 저장 종류는 운영 표의 종류 제약 안(표를 바꾸지 않는다) · 까닭 글은 표 한 곳 · 길이 제약 안", () => {
    const sql = read("supabase/migrations/20261206130000_schedules_offers.sql");
    const allowed = /kind in \(([^)]*)\)/.exec(sql)![1].split(",").map((item) => item.trim().replace(/'/g, ""));
    for (const kind of ACTIVITY_KINDS) assert.ok(allowed.includes(kind), `${kind} 는 표가 받는 종류`);
    for (const reason of Object.keys(ACTIVITY_REASON_TEXT) as ActivityReason[]) {
      const text = ACTIVITY_REASON_TEXT[reason];
      assert.ok(allowed.includes(text.kind), `${reason} 의 저장 종류 ${text.kind} 는 표가 받는 종류`);
      assert.ok(text.title.length >= 1 && text.title.length <= 80, `${reason} 제목 길이`);
      assert.ok(text.line.includes("{name}") && text.line.replace("{name}", "‘".padEnd(42, "가")).length <= 200, `${reason} 한 줄 길이`);
      assert.equal(ACTIVITY_TEXT[text.kind].owned, false, `${reason} 는 끌 수 없는 알림 칸에 둔다`);
    }
    assert.ok(!/vault_grant[a-z_]*'/.test(sql), "운영 표 제약은 그대로");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
  else console.log("\nall schedule-vault-grant rules passed");
})();
