/*
 * 이름 붙은 큰 일 규칙(참고 앱 앱 코드 — 저장소 밖 명세 02 §8 · 작업표 21 S9)
 *   1) 큰 일 = plan.md · log.md · result.md 세 장(결과는 생긴 뒤에만)
 *   2) 동작은 셋뿐 — request_handoff · cancel_handoff · acknowledge_handoff_result, 모두 동작 한 길(/api/talk/actions)로. 그 밖의 이름은 400
 *   3) 같은 action_id 는 한 번만 · 없는 이름 = not_found · 제때 안 끝나면 timeout
 *   4) 결과 확인함 전까지 배지가 남는다 · 결과가 없으면 확인할 수 없다
 *   5) 보조 일꾼 말은 path + title 둘 다 있어야 보인다
 *   6) 스위치(TALK_HANDOFF_ENABLED) 꺼짐이면 404 · 이어 둔 작업이 끝나면 결과 한 장 · 글은 가린다 · 탈퇴하면 지운다
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanHandoffName, finishHandoffRun, handoffAction, handoffBadge, handoffEnabled, handoffFiles, MemoryHandoffStore, subagentVisible, type HandoffStore } from "../lib/handoff/handoffs";
import { parseTalkAction, runTalkAction } from "../lib/schedule/actions";

async function main() {
  const store = new MemoryHandoffStore();
  const now = new Date("2026-12-07T01:00:00Z");
  const started: string[] = [], stopped: string[] = [];
  const deps = { store, ownerHash: "owner-a", now, startRun: async (goal: string) => { started.push(goal); return { ok: true as const, runId: `run-${started.length}` }; }, stopRun: async (runId: string) => { stopped.push(runId); } };

  // 이름
  assert.equal(cleanHandoffName(" 주간 보고 "), "주간-보고"); assert.equal(cleanHandoffName("../etc"), null, "경로가 되는 글자는 안 된다"); assert.equal(cleanHandoffName(""), null);

  // 2) · 3) 시작 — 같은 동작 번호는 한 번
  const first = await handoffAction("request_handoff", { name: "주간 보고", goal: "이번 주 매출 정리해 줘" }, "act-1", deps);
  assert.equal(first.status, 200);
  assert.deepEqual(started, ["이번 주 매출 정리해 줘"], "목표가 있으면 서버 작업으로 시작");
  const again = await handoffAction("request_handoff", { name: "주간 보고", goal: "이번 주 매출 정리해 줘" }, "act-1", deps);
  assert.equal((again.body as { repeated?: boolean }).repeated, true); assert.equal(started.length, 1, "같은 action_id 두 번 = 한 번");
  await handoffAction("request_handoff", { name: "주간 보고", goal: "x" }, "act-2", deps);
  assert.equal(started.length, 1, "돌고 있는 같은 이름은 그 일 그대로");
  assert.equal((await handoffAction("cancel_handoff", { name: "없는일" }, "act-3", deps)).status, 404, "없는 이름 = not_found");
  assert.equal((await handoffAction("request_handoff", { name: "" }, null, deps)).status, 400);
  const slow: HandoffStore = { ...store, get: () => new Promise(() => {}), list: store.list.bind(store), save: store.save.bind(store), byRun: store.byRun.bind(store), removeOwner: store.removeOwner.bind(store) };
  assert.equal((await handoffAction("request_handoff", { name: "느림" }, null, { ...deps, store: slow, timeoutMs: 20 })).status, 504, "제때 안 끝나면 timeout");

  // 1) · 4) 파일 · 배지
  let entry = (await store.get("owner-a", "주간-보고"))!;
  assert.deepEqual(handoffFiles(entry).map((file) => file.path), ["handoffs/주간-보고/plan.md", "handoffs/주간-보고/log.md"], "결과 전에는 두 장");
  assert.equal((await handoffAction("acknowledge_handoff_result", { name: "주간 보고" }, "act-4", deps)).status, 409, "결과가 없으면 확인할 수 없다");
  await finishHandoffRun(store, "run-1", { status: "done", summary: "매출 1,234,000원 · 주민 900101-1234567" }, now);
  entry = (await store.get("owner-a", "주간-보고"))!;
  assert.equal(entry.status, "done");
  assert.deepEqual(handoffFiles(entry).map((file) => file.title), ["계획", "진행 기록", "결과"]);
  assert.ok(!entry.result!.includes("900101-1234567") && entry.result!.includes("1,234,000원"), "결과 글은 개인 식별 번호만 가린다(대화 기록과 같은 maskPii)");
  assert.equal(handoffBadge(await store.list("owner-a")), 1, "결과 확인 전 배지");
  assert.equal((await handoffAction("acknowledge_handoff_result", { name: "주간 보고" }, "act-5", deps)).status, 200);
  assert.equal(handoffBadge(await store.list("owner-a")), 0, "확인하면 배지가 사라진다");
  assert.equal(await finishHandoffRun(store, "run-9", { status: "done", summary: "" }, now), null, "이어 둔 큰 일이 없으면 아무것도 안 한다");

  // 멈춤
  await handoffAction("request_handoff", { name: "가게 찾기", goal: "근처 꽃집 찾아 줘" }, "act-6", deps);
  const cancel = await handoffAction("cancel_handoff", { name: "가게 찾기" }, "act-7", deps);
  assert.equal((cancel.body as { handoff: { status: string } }).handoff.status, "cancelled"); assert.deepEqual(stopped, ["run-2"], "돌던 서버 작업도 멈춘다");

  // 5) 보조 일꾼 말
  assert.equal(subagentVisible({ path: "handoffs/a/plan.md", title: "계획" }), true);
  assert.equal(subagentVisible({ path: "handoffs/a/plan.md" }), false); assert.equal(subagentVisible({ title: "계획" }), false); assert.equal(subagentVisible({ path: " ", title: "x" }), false);

  // 동작 한 길
  assert.equal(parseTalkAction({ kind: "request_handoff", action_id: "a1", payload: { name: "x" } })!.kind, "request_handoff");
  assert.equal(parseTalkAction({ kind: "delete_handoff" }), null, "세 동작 말고는 없다");
  const base = { ownerHash: "owner-a", now, scheduleOn: false, suggestOn: false, schedules: () => { throw new Error("no"); }, offers: () => { throw new Error("no"); }, confirmInput: async () => { throw new Error("no"); } };
  assert.equal((await runTalkAction({ kind: "request_handoff", payload: { name: "x" } }, base as never)).status, 404, "스위치가 꺼져 있으면 404");
  const on = await runTalkAction({ kind: "request_handoff", action_id: "b1", payload: { name: "새일" } }, { ...base, handoffOn: true, handoff: () => ({ store }) } as never);
  assert.equal(on.status, 200, "켜면 같은 길로 받는다(서버 브라우저가 없으면 기록만)");

  // 6) 스위치 · 연결
  assert.equal(handoffEnabled({}), false); assert.equal(handoffEnabled({ TALK_HANDOFF_ENABLED: "1" }), true);
  const events = readFileSync("lib/agent/remote/events.ts", "utf8"), notices = readFileSync("lib/agent/remote/notices.ts", "utf8");
  assert.ok(/deps\.onRunEnd && \(run\.status === "done"/.test(events) && /handoffEnabled\(\) \? \{ onRunEnd/.test(notices), "작업이 끝나면 결과 — 스위치가 켜졌을 때만");
  assert.ok(/talk_handoffs/.test(readFileSync("lib/account-delete.ts", "utf8")) || /SupabaseHandoffStore\(supabase\)\.removeOwner/.test(readFileSync("lib/account-delete.ts", "utf8")), "탈퇴하면 지운다");
  assert.ok(/20261207180000_talk_handoffs\.sql[\s\S]*?onlyWhen: \{ env: "TALK_HANDOFF_ENABLED"/.test(readFileSync("lib/schema-readiness.ts", "utf8")), "운영 상태 검사는 스위치를 켰을 때만");
  console.log("talk-handoff: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
