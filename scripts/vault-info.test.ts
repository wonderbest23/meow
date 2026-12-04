import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 금고 주소 · 전화번호 · 카드 이름표 규칙(실제 AI 0 · 운영 DB 0 — 메모리 저장 · 임시 열쇠).
 * 근거: 참고 앱 동작 표(앱 코드 defpackage/dha.java 101~105행) · 명세 05 의 7장 H 값 이름.
 *   a) 동작 이름      참고 앱 이름 그대로 다섯(+ 우리 카드 이름표 하나) — 값 이름도 그대로, 필수 값이 없으면 처리 전에 멈춘다
 *   b) 봉인           저장에는 암호문 · 이름표 · 가린 힌트만 — 번호 · 주소 원문이 저장 문서에 없다 · 다른 사람 열쇠 자리로는 열리지 않는다
 *   c) 카드           카드 번호 · 유효기간 · CVC 는 저장 어디에도 남지 않는다(끝 4자리만) — 다른 길
 *   d) 남의 것        다른 주인 문서는 보이지도 지워지지도 않는다 · 같은 이름으로 다시 넣으면 고친다 · 종류마다 20줄
 *   e) 문 · 스위치    기본 꺼짐(VAULT_INFO_ENABLED 와 열쇠가 둘 다 있어야) · 길은 운영자 문(systemActionsHandlers) · 동의표 예외 · 운영 상태 '선택' · 탈퇴가 지운다
 *   f) 공통 부품      값 읽기(readParams)는 표에 없는 값을 버리고 제어 문자 · 방향 문자를 지운다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const { VAULT_INFO_ACTIONS, VAULT_INFO_TABLE, freshVaultInfo, normalizeVaultInfo, vaultInfoScreen, VAULT_INFO_PER_KIND } = await import("../lib/vault-info/actions");
  const { vaultInfoEnabled } = await import("../lib/vault-info/config");
  const { sealerFor } = await import("../lib/vault-info/server");
  const { memoryDocs, runAction, readParams } = await import("../lib/system-actions/core");
  const { ephemeralKeyRing } = await import("../lib/agent/vault-sealed/crypto");
  const ring = await ephemeralKeyRing();
  const store = memoryDocs(freshVaultInfo, normalizeVaultInfo);
  const ctxFor = (owner: string) => ({ owner, now: new Date("2026-12-05T00:00:00Z"), store, sealer: sealerFor(ring, owner) });
  const run = (owner: string, action: string, params: Record<string, unknown>) => runAction(VAULT_INFO_TABLE, { action, params }, ctxFor(owner));

  await rule("a) 참고 앱 동작 이름 · 값 이름 그대로 · 필수 없으면 멈춤", async () => {
    for (const name of ["vault_put_address", "vault_delete_address", "vault_put_phone", "vault_delete_phone", "vault_delete_payment_card"]) assert.ok((VAULT_INFO_ACTIONS as readonly string[]).includes(name), name);
    assert.deepEqual(Object.keys(VAULT_INFO_TABLE).sort(), [...VAULT_INFO_ACTIONS].sort());
    assert.deepEqual(Object.keys(VAULT_INFO_TABLE.vault_put_address.params), ["name", "label", "recipient", "line1", "line2", "city", "state", "postal_code", "country"]);
    assert.deepEqual(Object.keys(VAULT_INFO_TABLE.vault_put_phone.params), ["name", "label", "number"]);
    for (const [name, def] of Object.entries(VAULT_INFO_TABLE)) for (const [param, spec] of Object.entries(def.params)) if (spec.required) {
      const done = await run("owner-a", name, {});
      assert.equal(done.status, 400, `${name} 은 ${param} 없이 멈춘다`);
    }
    assert.equal((await run("owner-a", "vault_steal_all", {})).status, 404);
  });

  await rule("b) 봉인 — 저장 문서에 원문이 없고 남의 자리로는 안 열린다", async () => {
    assert.equal((await run("owner-a", "vault_put_phone", { label: "가게 전화", number: "010-1234-5678" })).status, 200);
    assert.equal((await run("owner-a", "vault_put_address", { label: "집", recipient: "홍길동", line1: "서울시 중구 세종대로 110", city: "서울", postal_code: "04524" })).status, 200);
    const doc = await store.read("owner-a");
    const raw = JSON.stringify(doc);
    for (const secret of ["1234-5678", "12345678", "세종대로", "홍길동", "04524"]) assert.ok(!raw.includes(secret), `원문 ${secret} 이 저장에 없다`);
    assert.equal(doc.items.find((item) => item.kind === "phone")?.hint, "•••• 5678");
    const phone = doc.items.find((item) => item.kind === "phone")!;
    assert.equal(JSON.parse(await sealerFor(ring, "owner-a").open("phone", phone.name, phone.envelope)).number, "01012345678");
    await assert.rejects(() => sealerFor(ring, "owner-b").open("phone", phone.name, phone.envelope));
  });

  await rule("c) 카드 — 번호 · 유효기간 · CVC 는 남지 않는다(끝 4자리만)", async () => {
    const done = await run("owner-a", "vault_put_payment_card_hint", { label: "사업자 카드", issuer: "국민", last4: "4321", number: "4111111111111111", cvc: "123", expiry: "12/30" });
    assert.equal(done.status, 200);
    assert.equal((await run("owner-a", "vault_put_payment_card_hint", { label: "x", last4: "4111111111111111" })).status, 400, "끝 4자리가 아니면 거절");
    const doc = await store.read("owner-a");
    const card = doc.items.find((item) => item.kind === "payment_card")!;
    const plain = await sealerFor(ring, "owner-a").open("payment_card", card.name, card.envelope);
    // 저장 문서는 봉인된 글(envelope — 무작위 base64)과 저장 시각(updatedAt — 밀리초가 .123 이면)을 빼고 본다 — 우연히 '123' 이 섞여 PR 검사가 가끔 떨어졌다
    const visible = JSON.stringify(doc, (key, value) => (key === "envelope" || key === "updatedAt" ? undefined : value));
    for (const leak of ["4111111111111111", "123", "12/30"]) assert.ok(!plain.includes(leak) && !visible.includes(leak), leak);
    assert.equal((await run("owner-a", "vault_delete_payment_card", { name: card.name })).status, 200);
  });

  await rule("d) 남의 것 · 다시 넣으면 고침 · 종류마다 20줄", async () => {
    const before = await store.read("owner-a");
    const phone = before.items.find((item) => item.kind === "phone")!;
    assert.equal((await run("owner-b", "vault_delete_phone", { name: phone.name })).status, 409, "남의 줄은 없는 줄");
    assert.deepEqual(vaultInfoScreen(await store.read("owner-b")).flatMap((section) => section.rows), []);
    await run("owner-a", "vault_put_phone", { name: phone.name, label: "가게 전화", number: "02-555-0000" });
    assert.equal((await store.read("owner-a")).items.filter((item) => item.kind === "phone").length, 1);
    for (let i = 0; i < VAULT_INFO_PER_KIND; i++) await run("owner-c", "vault_put_phone", { label: `번호 ${i}`, number: "0101111222" + String(i).padStart(2, "0") });
    assert.equal((await run("owner-c", "vault_put_phone", { label: "넘침", number: "01099998888" })).status, 409);
    assert.equal((await run("owner-a", "vault_delete_phone", { name: phone.name })).status, 200);
  });

  await rule("e) 기본 꺼짐 · 운영자 문 · 동의표 · 운영 상태 · 탈퇴", () => {
    assert.equal(vaultInfoEnabled({}), false);
    assert.equal(vaultInfoEnabled({ VAULT_INFO_ENABLED: "1" }), false, "열쇠 없으면 닫힘");
    assert.equal(vaultInfoEnabled({ VAULT_INFO_ENABLED: "1", PROFILE_VAULT_KEY: "v1:x" }), true);
    assert.match(read("app/api/vault-info/route.ts"), /systemActionsHandlers\(/);
    assert.match(read("lib/system-actions/route.ts"), /!gate\.operator \|\| !enabled\(\)/);
    assert.match(read("app/plan/my/vault-info/page.tsx"), /!gate\.operator \|\| !vaultInfoEnabled\(\)/);
    assert.match(read("lib/consent/ai-routes.ts"), /path: "\/api\/vault-info"/);
    assert.match(read("lib/schema-readiness.ts"), /vault_info_docs.*onlyWhen: \{ env: "VAULT_INFO_ENABLED"/);
    assert.match(read("lib/account-delete.ts"), /optionalDelete\("vault_info_docs", "owner_hash", ownerHash\)/);
    const sql = read("supabase/migrations/20261204154923_vault_info_docs.sql");
    assert.match(sql, /create table if not exists/); assert.match(sql, /enable row level security/); assert.match(sql, /revoke all .* from public, anon, authenticated/);
  });

  await rule("f) 공통 값 읽기 — 표에 없는 값 버림 · 제어 · 방향 문자 지움", () => {
    const got = readParams({ label: { kind: "text", max: 10, required: true } }, { label: "가‮게\u0000", extra: "x" });
    assert.ok(got.ok);
    if (got.ok) { assert.deepEqual(Object.keys(got.values), ["label"]); assert.equal(got.values.label, "가 게"); }
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nvault-info rules passed");
}
main().then(() => undefined, (error) => { console.error(error); process.exit(1); });
