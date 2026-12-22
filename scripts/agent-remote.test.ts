import assert from "node:assert/strict";
import { LIVE_TOKEN_TTL_SECONDS, runnerKeyMatches, signLiveToken, usableRunnerKey, verifyLiveToken } from "../lib/agent/remote/token";
import { flipTail } from "./test-tamper";

/*
 * 작업 서버 잠금 규칙 — 입장권은 작업 하나 · 손님 한 명 · 짧은 시간에만 통한다.
 * 1) 맞는 열쇠 · 맞는 작업 · 만료 전에만 통한다  2) 다른 작업 · 만료 뒤 · 다른 열쇠 · 한 글자 바뀜 · 모양이 다르면 모두 안 통한다
 * 3) 입장권에 열쇠가 들어 있지 않다  4) 짧은 열쇠로는 만들지도, 통과시키지도 않는다  5) 서버 열쇠 견주기는 정확히 같을 때만
 */
(async () => {
  const key = "k".repeat(40), other = "x".repeat(40), now = 1_800_000_000;
  const token = await signLiveToken(key, { runId: "run-1", owner: "owner-a" }, now);
  const ok = await verifyLiveToken(key, token, { runId: "run-1" }, now + 10);
  assert.deepEqual(ok, { runId: "run-1", owner: "owner-a", exp: now + LIVE_TOKEN_TTL_SECONDS });
  assert.equal(await verifyLiveToken(key, token, { runId: "run-2" }, now + 10), null, "다른 작업");
  assert.equal(await verifyLiveToken(key, token, { runId: "run-1" }, now + LIVE_TOKEN_TTL_SECONDS), null, "만료");
  assert.equal(await verifyLiveToken(other, token, { runId: "run-1" }, now + 10), null, "다른 열쇠");
  const [body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ runId: "run-1", owner: "owner-b", exp: now + 9999 })).toString("base64url");
  assert.equal(await verifyLiveToken(key, `${forged}.${sig}`, { runId: "run-1" }, now + 10), null, "내용 바꿔치기");
  assert.equal(await verifyLiveToken(key, `${body}.${flipTail(sig)}`, { runId: "run-1" }, now + 10), null, "서명 바뀜");
  for (const bad of ["", "a", "a.b.c", `${body}.`, `.${sig}`, "가".repeat(3000)]) assert.equal(await verifyLiveToken(key, bad, { runId: "run-1" }, now + 10), null, `모양: ${bad.slice(0, 8)}`);
  assert.ok(!token.includes(key) && !Buffer.from(body, "base64url").toString().includes(key), "입장권에 열쇠가 없다");
  await assert.rejects(signLiveToken("short", { runId: "r", owner: "o" }, now));
  await assert.rejects(signLiveToken(key, { runId: "", owner: "o" }, now));
  assert.equal(await verifyLiveToken("short", token, { runId: "run-1" }, now + 10), null);
  assert.equal(usableRunnerKey(undefined), false);
  assert.equal(runnerKeyMatches(key, key), true);
  for (const bad of [other, key + "k", key.slice(1), "", null, undefined]) assert.equal(runnerKeyMatches(key, bad as string), false);
  console.log("agent-remote ok");
})().catch((error) => { console.error(error); process.exit(1); });
