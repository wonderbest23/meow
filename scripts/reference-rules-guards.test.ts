import assert from "node:assert/strict";
import { buildWorkNotice, type WorkEvent, type WorkStatus } from "../lib/notify-work/content";
import { isNewer, isWatching, noticeViolations } from "../lib/notify-work/rules";
import { AUTONOMY_LEVELS, mustAsk, type ActionKind } from "../lib/prefs/autonomy";
import { epochChanged, placeLive } from "../lib/talk/seq-sync";
import { LIVE_STEPS_MS, reconnectDelay, renewAfterMs } from "../lib/talk/live-events";
import { establishmentStep, isStarting, QUEUE_GIVE_UP_MS, runnerEstablishment, startingDelay, waitUntilReady, withStartingRetry, type Establishment } from "../lib/agent/remote/session-ready";
import { accessView, renewOnVisit, serverAccess, setAccessDays, turnAccessOff, turnAccessOn } from "../lib/agent/vault-access";
import { mergeGets, type VaultLogEntry } from "../lib/agent/vault-log";
import { overlayAnswer, overlayEntry, overlayForget, shownStatus } from "../lib/agent/run/request-card";

/*
 * 참고 앱 규칙 표(lib/rules/reference-rules.json)의 ✅ 줄 가운데, 원래 시험 파일에 이름 붙은 선언(rule · test · it)이 없던 것의 행동 시험.
 * 시험 이름은 표의 guardedBy.test 와 글자 하나까지 같아야 한다(scripts/rules-inventory.test.ts 가 본다). 원래 시험은 그대로 두고, 여기서는 규칙 한 줄을 한 시험으로 다시 부른다.
 */
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}

async function main() {
const event = (status: WorkStatus): WorkEvent => ({ runId: "run-1", owner: "owner-a", stamp: 1, status, siteName: "예시 가게" });

await rule("알림에는 승인 단추도 바깥 주소도 없다 — 승인은 앱 안 카드에서만", () => {
  // 규칙 표: approval-not-from-notification · status-notice-own-links
  const notice = buildWorkNotice(event({ kind: "needs_human", need: "approval" }));
  assert.deepEqual(noticeViolations(notice), [], "만든 알림은 규칙 그대로");
  assert.ok(noticeViolations({ ...notice, action: { label: "승인하기", link: notice.link } as never }).length > 0, "승인 단추는 위반");
  assert.ok(noticeViolations({ ...notice, link: "https://bad.invalid/" }).length > 0, "바깥 주소는 위반");
});

await rule("작업 알림은 더 큰 번호만 덮어쓴다 — 같거나 옛 번호는 버린다", () => {
  // 규칙 표: status-notice-newer-only
  assert.equal(isNewer(3, 2), true);
  assert.equal(isNewer(3, 3), false, "같은 번호는 버린다");
  assert.equal(isNewer(2, 3), false, "옛 번호는 버린다");
  assert.equal(isNewer(1, null), true, "처음이면 받는다");
});

await rule("손님이 지금 화면을 보고 있으면 알림을 보내지 않는다", () => {
  // 규칙 표: status-notice-not-when-watching
  const now = Date.parse("2026-12-05T03:00:00Z");
  assert.equal(isWatching(now - 10_000, now), true);
  assert.equal(isWatching(now - 10 * 60_000, now), false);
  assert.equal(isWatching(null, now), false);
});

await rule("자율 단계는 셋 · 모르는 행동과 되돌리기 어려운 행동은 어느 단계에서도 묻는다", () => {
  // 규칙 표: autonomy-three-levels · autonomy-always-ask-list · approval-unclear-scope-asks
  const levels = AUTONOMY_LEVELS.map((level) => level.id);
  assert.deepEqual(levels, ["ask_all", "ask_irreversible", "max_auto"]);
  for (const level of levels) for (const kind of ["pay", "transfer", "submit_final", "delete", "auth"] as ActionKind[]) assert.equal(mustAsk(level, kind), true, `${level} · ${kind}`);
  for (const level of levels) for (const unknown of ["", "wire", "PAY", null, undefined]) assert.equal(mustAsk(level, unknown as ActionKind), true, `${level} · 모르는 행동`);
});

await rule("실시간 말은 앞 번호가 이어지면 붙이고 비면 받아 오며, epoch 이 바뀌면 처음부터", () => {
  // 규칙 표: retry-seq-gap-epoch
  assert.equal(placeLive(9, { seq: 10, prevSeq: 9 }), "append");
  assert.equal(placeLive(9, { seq: 12, prevSeq: 11 }), "fetch", "빈 곳은 받아 온다");
  assert.equal(placeLive(9, { seq: 9, prevSeq: 8 }), "have");
  assert.equal(epochChanged(1, 2), true);
  assert.equal(epochChanged(undefined, 1), false, "처음 보는 epoch 은 바뀜이 아니다");
});

await rule("실시간 통로는 만료 25초 전에 연장하고, 끊기면 1 · 2 · 4 · 8 · 15 · 30초로 다시 붙는다", () => {
  // 규칙 표: retry-reconnect-steps · retry-stream-renew-25s
  assert.equal(renewAfterMs(3600), 3575_000);
  assert.deepEqual([...LIVE_STEPS_MS], [1000, 2000, 4000, 8000, 15000, 30000]);
  assert.equal(reconnectDelay(2, null), 4000);
  assert.equal(reconnectDelay(0, "7"), 7000, "Retry-After 를 따른다");
});

await rule("실행 단위가 준비 중일 때만 1 · 2 · 4 · 8초(× 0.8~1.2) 넷까지 다시 한다", async () => {
  // 규칙 표: retry-session-starting-backoff
  assert.equal(startingDelay(0, () => 0), 800);
  assert.equal(startingDelay(0, () => 1), 1200);
  assert.equal(isStarting({ status: 503, json: { error: "core_starting" } }), true);
  assert.equal(isStarting({ status: 503, json: { error: "vault_off" } }), false);
  const slept: number[] = [];
  let calls = 0;
  assert.equal(await withStartingRetry(async () => { calls++; return null; }, { sleep: async (ms) => { slept.push(ms); }, random: () => 0.5 }), null);
  assert.deepEqual(slept, [1000, 2000, 4000, 8000]); assert.equal(calls, slept.length + 1, "처음 + 넷");
});

await rule("실행 단위가 대기 중이면 poll_after_s 뒤 다시 묻고, 붐비면 대기열에서 준비될 때까지 기다린다(상한 지나면 그만)", async () => {
  // 규칙 표: retry-session-starting-backoff
  assert.equal(establishmentStep("core_queued"), "poll"); assert.equal(establishmentStep("core_spawning"), "poll");
  assert.equal(establishmentStep("core_ready"), "ready"); assert.equal(establishmentStep("failed"), "retry");
  assert.deepEqual(runnerEstablishment({ closing: false, ownerActive: false, busy: true, pollAfterS: 3 }), { state: "core_queued", pollAfterS: 3 }, "붐비면 대기열");
  assert.deepEqual(runnerEstablishment({ closing: false, ownerActive: false, busy: false, pollAfterS: 3 }), { state: "core_ready" });
  assert.deepEqual(runnerEstablishment({ closing: true, ownerActive: false, busy: false, pollAfterS: 3 }), { state: "failed", retryAfterS: 3 });
  let clock = 0;
  const slept: number[] = [];
  const answers: Establishment[] = [{ state: "core_spawning", pollAfterS: 5 }, { state: "core_ready" }];
  const ready = await waitUntilReady({ state: "core_queued", pollAfterS: 3 }, { ask: async () => answers.shift() ?? null, sleep: async (ms) => { slept.push(ms); clock += ms; }, now: () => clock });
  assert.equal(ready, true);
  assert.deepEqual(slept, [3000, 5000], "서버가 준 poll_after_s 만큼 기다렸다가 다시 묻는다");
  clock = 0;
  const never = await waitUntilReady({ state: "core_queued", pollAfterS: 60 }, { ask: async () => ({ state: "core_queued", pollAfterS: 60 }), sleep: async (ms) => { clock += ms; }, now: () => clock });
  assert.equal(never, false, "상한이 지나면 그만");
  assert.ok(clock >= QUEUE_GIVE_UP_MS);
});

await rule("금고 허락은 1~30일 · 없거나 기간이 지나거나 끄면 작업 서버가 못 열고, 손님이 다시 열거나 켜면 열린다(마지막 조작이 이긴다)", () => {
  // 규칙 표: connections-vault-grant-days · connections-grant-required-off
  const T0 = Date.parse("2026-12-07T03:00:00Z"), D = 86_400_000, H = 3_600_000;
  assert.equal(accessView(setAccessDays(null, 7, T0), T0).days, 7);
  assert.equal(accessView(setAccessDays(null, 31, T0), T0).days, 30, "30일을 넘지 않는다");
  assert.equal(serverAccess(null, T0), "grant_required");
  const first = renewOnVisit(null, T0)!;
  assert.equal(serverAccess(first, T0), "open");
  assert.equal(serverAccess(first, T0 + 30 * D), "grant_required", "30일 동안 안 열면 닫힌다");
  assert.equal(serverAccess(renewOnVisit(first, T0 + 31 * D)!, T0 + 31 * D), "open");
  const off = turnAccessOff(first, T0 + H);
  assert.equal(serverAccess(off, T0 + H), "delegation_off", "끄면 바로 막힌다");
  assert.equal(renewOnVisit(off, T0 + 3 * D), null, "꺼진 동안 열어도 갱신하지 않는다");
  const on = turnAccessOn(off, T0 + 2 * H);
  assert.equal(serverAccess(on, T0 + 2 * H), "open");
  assert.ok(Date.parse(turnAccessOff(on, T0).offAt!) > Date.parse(on.resumedAt!), "시계가 거꾸로 가도 마지막 조작이 이긴다");
});

await rule("같은 주소의 같은 GET 은 5분 안이면 한 사건 — GET 이 아니거나 주소가 다르면 따로", () => {
  // 규칙 표: connections-vault-log-merge-get
  const T0 = Date.parse("2026-12-07T03:00:00Z"), MIN = 60_000;
  const at = (ms: number, extra: Partial<VaultLogEntry> = {}): VaultLogEntry => ({ owner: "o".repeat(16), at: new Date(T0 + ms).toISOString(), event: "provider_request", action: "read", host: "mail.invalid", method: "GET", path: "/messages", field: null, context: "mail:read", runId: null, ...extra } as VaultLogEntry);
  assert.deepEqual(mergeGets([at(0), at(2 * MIN), at(5 * MIN), at(5 * MIN + 1)]).map((item) => item.requests.length), [1, 3]);
  assert.equal(mergeGets([at(0, { method: "POST", action: "change" }), at(MIN, { method: "POST", action: "change" })]).length, 2);
  assert.equal(mergeGets([at(0), at(MIN, { path: "/other" })]).length, 2);
});

await rule("카드 상태는 기기 기록 > 서버 상태 > pending — 서버가 닫은 상태는 서버 것, 받지 못했으면 되돌린다", () => {
  // 규칙 표: approval-shown-status-order
  let overlay = overlayAnswer({}, "run-1", "req-1", { action: "approve" }, 1);
  assert.equal(shownStatus(overlayEntry(overlay, "run-1", "req-1"), "pending"), "answered", "누르자마자 답함");
  assert.equal(shownStatus(overlayEntry(overlay, "run-1", "req-1"), "superseded"), "superseded", "서버가 닫은 상태가 이긴다");
  overlay = overlayForget(overlay, "run-1", "req-1");
  assert.equal(shownStatus(overlayEntry(overlay, "run-1", "req-1"), "pending"), "pending", "되돌리면 다시 pending");
  assert.equal(shownStatus(undefined, undefined), "pending");
});

if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
}
void main();
