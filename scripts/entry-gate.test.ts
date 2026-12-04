/*
 * 입장 제한 규칙(참고 앱 — 저장소 밖 명세 00a 8장 L114 · 작업표 21 S10)
 *   1) 스위치(ENTRY_GATE_ENABLED) 꺼짐이면 누구나 통과 — 저장소를 부르지도 않는다
 *   2) 운영자는 언제나 통과
 *   3) 초대가 필요하면 통과 표 없는 손님은 invite_required · 코드를 넣으면 계속 통과
 *   4) 코드 — 해시로만 비교 · 횟수 · 끝나는 날 · 대소문자 · 공백 같게 · 모양 틀리면 쓰지 않음 · 이미 통과면 코드를 쓰지 않음
 *   5) 혼잡 — 상한을 넘으면 새로 온 손님은 crowded(60초 뒤), 방금 쓰던 손님은 그대로
 *   6) 연결 — 대화 길은 하루 말 수를 세기 전에 본다 · 코드 넣기 1분 5번 · 표는 마이그레이션 파일만 · 못 읽으면 통과
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { codeHash, CROWDED_RETRY_S, entryDecision, ENTRY_MESSAGES, MemoryEntryStore, redeemInvite, type EntryStore } from "../lib/entry/gate";

async function main() {
  const now = new Date("2026-12-07T03:00:00Z");
  const on = { ENTRY_GATE_ENABLED: "1", ENTRY_INVITE_REQUIRED: "1" };

  // 1) 꺼짐
  const untouched: EntryStore = new Proxy({} as EntryStore, { get: () => () => { throw new Error("꺼져 있으면 저장소를 부르지 않는다"); } });
  assert.deepEqual(await entryDecision({ userId: "u1", operator: false, now, env: {} }, untouched), { ok: true });
  // 2) 운영자
  assert.deepEqual(await entryDecision({ userId: "op", operator: true, now, env: { ...on, ENTRY_MAX_ACTIVE: "1" } }, untouched), { ok: true });

  // 3) · 4) 초대
  const store = new MemoryEntryStore();
  store.codes.set(await codeHash("SPRING-26"), { hash: await codeHash("SPRING-26"), maxUses: 2, used: 0, expiresAt: "2026-12-31T00:00:00Z" });
  store.codes.set(await codeHash("OLD-1"), { hash: await codeHash("OLD-1"), maxUses: 9, used: 0, expiresAt: "2026-12-01T00:00:00Z" });
  const refused = await entryDecision({ userId: "u1", operator: false, now, env: on }, store);
  assert.deepEqual(refused, { ok: false, code: "ENTRY_INVITE_REQUIRED", message: ENTRY_MESSAGES.invite });
  assert.equal((await redeemInvite({ userId: "u1", code: "nope", now }, store)).ok, false, "없는 코드");
  assert.equal((await redeemInvite({ userId: "u1", code: "OLD-1", now }, store)).ok, false, "끝난 코드");
  assert.equal((await redeemInvite({ userId: "u1", code: "a b<", now }, store)).ok, false, "모양이 틀리면 쓰지 않는다");
  assert.equal((await redeemInvite({ userId: "u1", code: " spring-26 ", now }, store)).ok, true, "대소문자 · 공백은 같게");
  assert.equal((await redeemInvite({ userId: "u1", code: "SPRING-26", now }, store)).ok, true, "이미 통과한 계정");
  assert.equal(store.codes.get(await codeHash("SPRING-26"))!.used, 1, "이미 통과면 코드를 쓰지 않는다");
  assert.equal((await redeemInvite({ userId: "u2", code: "SPRING-26", now }, store)).ok, true);
  assert.equal((await redeemInvite({ userId: "u3", code: "SPRING-26", now }, store)).ok, false, "횟수를 다 쓴 코드");
  assert.ok(![...store.codes.keys()].some((key) => /SPRING/i.test(key)), "코드 글은 표에 없다(해시만)");
  assert.deepEqual(await entryDecision({ userId: "u1", operator: false, now, env: on }, store), { ok: true }, "한 번 통과하면 계속");

  // 5) 혼잡
  const crowd = new MemoryEntryStore();
  const env = { ENTRY_GATE_ENABLED: "1", ENTRY_MAX_ACTIVE: "2" };
  assert.deepEqual(await entryDecision({ userId: "a", operator: false, now, env }, crowd), { ok: true });
  assert.deepEqual(await entryDecision({ userId: "b", operator: false, now, env }, crowd), { ok: true });
  assert.deepEqual(await entryDecision({ userId: "c", operator: false, now, env }, crowd), { ok: false, code: "ENTRY_CROWDED", message: ENTRY_MESSAGES.crowded, retryAfterS: CROWDED_RETRY_S });
  assert.equal(ENTRY_MESSAGES.crowded.startsWith("지금은 이용자가 많아 입장할 수 없어요"), true, "참고 앱 문구 그대로");
  assert.deepEqual(await entryDecision({ userId: "a", operator: false, now: new Date(now.getTime() + 60_000), env }, crowd), { ok: true }, "방금 쓰던 손님은 그대로");
  assert.deepEqual(await entryDecision({ userId: "c", operator: false, now: new Date(now.getTime() + 11 * 60_000), env }, crowd), { ok: true }, "10분 지나면 자리가 난다");

  // 6) 연결
  const route = readFileSync("app/api/talk/route.ts", "utf8");
  assert.ok(route.indexOf("entryDecision(") > 0 && route.indexOf("entryDecision(") < route.indexOf("admitTalkTurn(who"), "하루 말 수를 세기 전에 본다");
  assert.ok(/"Retry-After": String\(entry\.retryAfterS\)/.test(route), "혼잡이면 Retry-After");
  const api = readFileSync("app/api/entry/route.ts", "utf8");
  assert.ok(/enforceRateLimit\("entry-code", request, \{ limit: 5, windowMs: 60_000/.test(api) && /crossSiteBlocked/.test(api), "코드 넣기 1분 5번 · 다른 사이트 막기");
  const server = readFileSync("lib/entry/server.ts", "utf8");
  assert.ok(/active\(userId: string, since: Date\) \{ return this\.safe\(\(\) => this\.inner\.active\(userId, since\), \{ count: 0, me: true \}\)/.test(server), "못 읽으면 통과");
  assert.ok(/20261207181000_entry_gate\.sql[\s\S]*?onlyWhen: \{ env: "ENTRY_GATE_ENABLED"/.test(readFileSync("lib/schema-readiness.ts", "utf8")));
  assert.ok(/ENTRY_INVITE_REQUIRED"\) window\.location\.assign\("\/plan\/entry"\)/.test(readFileSync("app/plan/talk/Talk.tsx", "utf8")), "초대가 필요하면 코드 넣는 화면으로");
  console.log("entry-gate: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
