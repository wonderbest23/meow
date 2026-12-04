import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkAction } from "../lib/agent/run/guard";
import { AgentRun } from "../lib/agent/run/runner";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { BrainInput, RunState, ScreenElement, SealedRefView } from "../lib/agent/run/types";
import { ephemeralKeyRing, keyRingFrom, open, rewrap, seal, toBase64, VAULT_KEY_ENV } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore, SupabaseSealedStore, type SealedRow } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FULL_VAULT, listBrain, spyBrain, TEST_RECIPE, testSite } from "./agent-run-fake";

/*
 * 봉인된 금고 규칙.
 * 1) 봉투 암호화: 저장되는 것은 암호문뿐, 다른 손님 · 다른 줄에 옮기면 열리지 않고, 한 글자만 바뀌어도 열리지 않는다. 열쇠는 바꿀 수 있다
 * 2) 꺼내는 함수가 없다 — use 는 값을 돌려주지 않고 sink 안에서만 평문이 있다. 카드 번호 원문을 넣는 자리가 없다
 * 3) 표식 글을 금고에 넣고 전체 작업을 돌려도 두뇌 입력 · 기록 · 직렬화 · console · 오류 글 어디에도 0번
 * 4) 비밀번호는 가려지는 칸에만, 맡긴 그 사이트에서만. 가려지지 않는 칸에 넣은 화면은 두뇌에게 그림을 주지 않는다
 * 5) 지우면 줄이 실제로 사라진다
 * 6) 마이그레이션: 서비스 역할만 접근, 카드 자리 없음
 */
const MARK_USER = "MARK-USER-7c1e";
const MARK_PASS = "MARK-PASS-q9x2!";
const MARK_SESSION = "sess-MARK-SESSION-55ab";
const ALLOW = ["apply.test"];
const key = () => toBase64(crypto.getRandomValues(new Uint8Array(32)));

async function main() {
  // ── 1) 봉투 암호화
  const ring = await ephemeralKeyRing();
  const binding = { id: "i1", customerId: "c1", site: "apply.test", kind: "login" };
  const sealed = await seal(ring, binding, MARK_PASS);
  assert.equal(await open(ring, binding, sealed), MARK_PASS);
  assert.ok(!JSON.stringify(sealed).includes(MARK_PASS) && !JSON.stringify(sealed).includes(toBase64(new TextEncoder().encode(MARK_PASS))));
  const again = await seal(ring, binding, MARK_PASS);
  assert.notEqual(again.ciphertext, sealed.ciphertext, "같은 내용도 매번 다른 암호문");
  assert.notEqual(again.wrappedKey, sealed.wrappedKey, "항목마다 다른 데이터 키");
  for (const moved of [{ ...binding, customerId: "c2" }, { ...binding, site: "evil.test" }, { ...binding, id: "i2" }, { ...binding, kind: "session" }]) await assert.rejects(open(ring, moved, sealed), /금고를 열지 못했어요/);
  const flip = (text: string) => (text[0] === "A" ? "B" : "A") + text.slice(1);
  for (const field of ["ciphertext", "nonce", "wrappedKey", "wrapNonce"] as const) await assert.rejects(open(ring, binding, { ...sealed, [field]: flip(sealed[field]) }), /금고를 열지 못했어요/, field);
  await assert.rejects(open(await ephemeralKeyRing(), binding, sealed), /금고를 열지 못했어요/, "다른 열쇠");
  // 열쇠 모양 — 틀리면 던지되 값은 오류에 넣지 않는다
  const bad = "v1:THIS-IS-NOT-A-KEY";
  for (const raw of [undefined, "", bad, `x1:${key()}`, key(), `v1:${toBase64(new Uint8Array(16))}`]) {
    await assert.rejects(keyRingFrom(raw), (error: Error) => { assert.ok(error.message.includes(VAULT_KEY_ENV)); assert.ok(!raw || !error.message.includes(raw.slice(3))); return true; });
  }
  // 열쇠 바꾸기: 새 열쇠를 앞에 붙이면 예전 줄도 열리고, 다시 감싼 뒤에는 예전 열쇠 없이 열린다
  const oldKey = `v1:${key()}`, newKey = `v2:${key()}`;
  const oldRing = await keyRingFrom(oldKey), bothRing = await keyRingFrom(`${newKey},${oldKey}`), newRing = await keyRingFrom(newKey);
  const v1 = await seal(oldRing, binding, MARK_PASS);
  assert.equal(v1.keyVersion, "v1"); assert.equal(bothRing.current, "v2");
  assert.equal(await open(bothRing, binding, v1), MARK_PASS);
  const v2 = await rewrap(bothRing, binding, v1);
  assert.equal(v2.keyVersion, "v2"); assert.equal(v2.ciphertext, v1.ciphertext, "내용은 다시 잠그지 않는다");
  assert.equal(await open(newRing, binding, v2), MARK_PASS);
  await assert.rejects(open(newRing, binding, v1));

  // ── 2) 금고: 꺼내는 함수가 없다
  const store = new MemorySealedStore();
  const vault = new SealedVault(store, ring);
  const login = await vault.putLogin("c1", "apply.test", "시험 사이트 로그인", { username: MARK_USER, password: MARK_PASS });
  assert.deepEqual(Object.keys(login).sort(), ["id", "kind", "label", "site"]);
  const dumped = JSON.stringify(store.dump());
  for (const mark of [MARK_USER, MARK_PASS]) assert.ok(!dumped.includes(mark), "저장소에는 암호문만");
  assert.equal(await vault.use("c1", login.id, "password", async () => {}), undefined, "use 는 값을 돌려주지 않는다");
  let got = ""; await vault.use("c1", login.id, "username", async (plain) => { got = plain; }); assert.equal(got, MARK_USER);
  assert.ok(store.dump()[0].lastUsedAt, "마지막 쓴 때");
  await assert.rejects(vault.use("c2", login.id, "password", async () => {}), /없는 항목/, "다른 손님은 쓰지 못한다");
  await assert.rejects(vault.use("c1", login.id, "session", async () => {}), /종류/);
  // sink 가 값을 넣어 던져도 오류 글에 값이 없다
  await assert.rejects(vault.use("c1", login.id, "password", async (plain) => { throw new Error(`실패: ${plain}`); }), (error: Error) => !error.message.includes(MARK_PASS) && !String(error.stack).includes(MARK_PASS));
  for (const text of [JSON.stringify({ vault }), String(vault), `${vault}`]) assert.ok(!text.includes(MARK_PASS) && /봉인된 금고/.test(text));
  const methods = Object.getOwnPropertyNames(SealedVault.prototype);
  assert.ok(!methods.some((name) => /^(get|read|reveal|open|decrypt|export|plain)/i.test(name)), `평문을 돌려주는 함수가 없다: ${methods.join(",")}`);
  // 금고형 로그인(scripts/agent-vault-login.test.ts)의 2단계 키 · 앱 비밀번호 · API 키 · 주소 · 전화가 더해졌다 — 카드 번호 · 주민등록번호 자리는 여전히 없다
  assert.deepEqual(methods.filter((name) => /^put/.test(name)).sort(), ["putAddress", "putApiKey", "putAppPassword", "putIdentity", "putLogin", "putPhone", "putSession", "putTotp"], "넣는 자리는 로그인 · 로그인 상태 · 본인확인 정보 · 금고형 로그인 종류뿐(카드 번호 · 주민등록번호 원문 자리 없음)");
  assert.ok(!methods.some((name) => /card|rrn|resident/i.test(name)), "카드 · 주민등록번호 자리 없음");
  // 같은 사이트 · 종류는 하나 — 다시 넣으면 바뀐다
  await vault.putLogin("c1", "apply.test", "시험 사이트 로그인", { username: MARK_USER, password: MARK_PASS });
  assert.equal((await vault.refs("c1")).length, 1);
  // 열쇠를 바꾼 금고로 돌리기
  const rotStore = new MemorySealedStore();
  await new SealedVault(rotStore, oldRing).putSession("c1", "apply.test", "x", MARK_SESSION);
  assert.equal(await new SealedVault(rotStore, bothRing).rotate("c1"), 1);
  assert.equal(rotStore.dump()[0].keyVersion, "v2");
  let rotated = ""; await new SealedVault(rotStore, newRing).use("c1", rotStore.dump()[0].id, "session", async (plain) => { rotated = plain; }); assert.equal(rotated, MARK_SESSION);

  // ── 3) 표식 글이 어디에도 새지 않는다 — 금고의 아이디 · 비밀번호로 로그인하는 전체 작업
  const printed: string[] = [];
  const original = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  for (const name of Object.keys(original) as Array<keyof typeof original>) console[name] = (...args: unknown[]) => { printed.push(args.map((arg) => typeof arg === "string" ? arg : inspect(arg, { depth: 8 })).join(" ")); };
  const seen: BrainInput[] = [];
  const changes: RunState[] = [];
  let finalState: RunState;
  const site = testSite({ account: { username: MARK_USER, password: MARK_PASS }, receipt: "R-900" });
  try {
    const refs = await vault.refs("c1");
    const brain = spyBrain({ ...createScriptedBrain(), wantsScreenshot: true }, seen);
    const run = new AgentRun({ id: "sealed-1", recipe: TEST_RECIPE, vault: FULL_VAULT, brain, driver: site, allow: ALLOW, sleep: async () => {}, sealed: vault.forCustomer("c1"), onChange: (state) => changes.push(state) });
    let state = await run.start();
    assert.equal(state.status, "needs_human"); assert.equal(state.handoff?.reason, "submit", "금고의 로그인으로 로그인 화면을 넘겨받기 없이 지났다");
    assert.equal(state.steps.filter((step) => step.by === "human").length, 0);
    await site.humanTap(run, "제출");
    state = await run.resume();
    assert.equal(state.status, "done"); assert.equal(state.result?.value, "R-900");
    finalState = state;
    console.log("끝", state, refs, { vault });
    // 금고가 고장 나도(열쇠가 다름) 오류 글에 값이 없고 작업은 조용히 멈춘다
    const broken = new SealedVault(store, await ephemeralKeyRing()).forCustomer("c1");
    const failed = await new AgentRun({ id: "sealed-2", recipe: TEST_RECIPE, vault: FULL_VAULT, brain: createScriptedBrain(), driver: testSite({ account: { username: MARK_USER, password: MARK_PASS } }), allow: ALLOW, sleep: async () => {}, sealed: broken, onChange: (state) => changes.push(state) }).start();
    assert.equal(failed.status, "failed");
    console.error("실패", failed);
  } finally { Object.assign(console, original); }
  // 드라이버에는 닿았다(그래야 로그인이 된다) — 그 밖에는 0번
  assert.ok(site.log.some((item) => item.by === "agent" && item.text === MARK_PASS) && site.log.some((item) => item.by === "agent" && item.text === MARK_USER));
  const haystack = [JSON.stringify(seen), JSON.stringify(changes), JSON.stringify(finalState), printed.join("\n"), inspect(finalState, { depth: 10 })].join("\n");
  for (const mark of [MARK_USER, MARK_PASS, toBase64(new TextEncoder().encode(MARK_PASS))]) assert.equal(haystack.split(mark).length - 1, 0, "금고 값이 두뇌 · 기록 · 직렬화 · console 에 나왔다");
  assert.ok(printed.length >= 2 && seen.length > 5);
  // 아이디(가려지지 않는 칸)를 넣은 뒤 그 화면에서는 두뇌에게 그림을 주지 않고 그 칸의 값도 지운다
  const afterUser = seen.findIndex((input) => input.history.some((item) => item.by === "agent" && item.action.kind === "use_secret" && item.action.part === "username"));
  assert.ok(afterUser > 0);
  const loginScreens = seen.slice(afterUser).filter((input) => input.observation.url.endsWith("/login"));
  assert.ok(loginScreens.length >= 2);
  for (const input of loginScreens) {
    assert.equal(input.observation.screenshot, undefined, "아이디를 넣은 로그인 화면의 그림을 두뇌에게 줬다");
    assert.equal(input.observation.elements!.find((el) => el.label === "아이디")!.value, "");
  }
  assert.ok(seen.slice(0, afterUser).every((input) => input.observation.screenshot), "그 전에는 그림을 준다");
  assert.ok(seen.filter((input) => input.observation.url.endsWith("/form")).every((input) => input.observation.screenshot), "화면이 바뀌면 다시 준다");
  // 두뇌가 본 금고는 겉모습뿐
  for (const input of seen) for (const ref of input.sealed) assert.deepEqual(Object.keys(ref).sort(), ["id", "kind", "label", "site"]);

  // 로그인 상태(쿠키 묶음)도 같다
  const sessionVault = new SealedVault(new MemorySealedStore(), ring);
  await sessionVault.putSession("c1", "apply.test", "시험 사이트 로그인", MARK_SESSION);
  const seen2: BrainInput[] = [];
  const state2 = await new AgentRun({ id: "sealed-3", recipe: TEST_RECIPE, vault: FULL_VAULT, brain: spyBrain(createScriptedBrain(), seen2), driver: testSite(), allow: ALLOW, sleep: async () => {}, sealed: sessionVault.forCustomer("c1") }).start();
  assert.equal(state2.handoff?.reason, "submit");
  assert.ok(!(JSON.stringify(seen2) + JSON.stringify(state2)).includes(MARK_SESSION));

  // ── 4) 금고 값을 쓰는 자리 규칙
  const ref: SealedRefView = { id: "L", site: "apply.test", kind: "login", label: "x" };
  const session: SealedRefView = { id: "S", site: "apply.test", kind: "session", label: "x" };
  const fields: ScreenElement[] = [{ label: "아이디", kind: "input", inputType: "text", rect: { x: 0, y: 0, w: 10, h: 10 } }, { label: "비밀번호", kind: "input", inputType: "password", rect: { x: 0, y: 20, w: 10, h: 10 } }, { label: "로그인", kind: "button", submit: true, formSensitive: true, rect: { x: 0, y: 40, w: 10, h: 10 } }];
  const at = (focused: number | null, url = "https://apply.test/login", extra = {}) => ({ observation: { url, title: "", elements: fields, focused }, allow: ALLOW, allowedTexts: [], sealed: [ref, session], ...extra });
  assert.equal(checkAction({ kind: "use_secret", ref: "L", part: "password" }, at(1)).verdict, "allow");
  assert.equal(checkAction({ kind: "use_secret", ref: "L", part: "username" }, at(0)).verdict, "allow");
  assert.equal(checkAction({ kind: "use_secret", ref: "L", part: "password" }, at(0)).verdict, "block", "비밀번호는 가려지는 칸에만");
  assert.equal(checkAction({ kind: "use_secret", ref: "L", part: "username" }, at(1)).verdict, "block");
  assert.equal(checkAction({ kind: "use_secret", ref: "L", part: "password" }, at(null)).verdict, "block");
  assert.equal(checkAction({ kind: "use_secret", ref: "L", part: "password" }, at(1, "https://apply.test.evil.com/login", { allow: ["apply.test", "evil.com"] })).verdict, "block", "닮은 사이트에는 넣지 않는다");
  assert.equal(checkAction({ kind: "use_secret", ref: "없음", part: "password" }, at(1)).verdict, "block");
  assert.equal(checkAction({ kind: "use_secret", ref: "L", part: "session" }, at(1)).verdict, "block");
  assert.equal(checkAction({ kind: "use_secret", ref: "S", part: "session" }, at(null, "about:blank")).verdict, "allow");
  assert.equal(checkAction({ kind: "use_secret", ref: "S", part: "session" }, at(null, "about:blank", { allow: ["other.test"] })).verdict, "block", "허용 목록 밖 사이트의 로그인 상태는 쓰지 않는다");
  // 금고에 로그인이 있어도: 넣기 전에는 로그인 버튼을 누르지 못하고, 다른 사이트의 비밀번호 칸은 누르지 못한다
  assert.equal(checkAction({ kind: "click", x: 5, y: 45 }, at(null)).verdict, "ask");
  assert.equal(checkAction({ kind: "click", x: 5, y: 45 }, at(null, undefined, { pouredLogin: true })).verdict, "allow");
  assert.equal(checkAction({ kind: "click", x: 5, y: 25 }, at(null)).verdict, "allow");
  assert.equal(checkAction({ kind: "click", x: 5, y: 25 }, at(null, "https://apply.test/login", { sealed: [{ ...ref, site: "other.test" }] })).verdict, "ask");
  assert.equal(checkAction({ kind: "type", text: "x" }, at(1)).verdict, "ask", "두뇌가 직접 쓰는 길은 여전히 막혀 있다");
  // 못된 두뇌가 금고 비밀번호를 사업 정보 칸에 부으려 해도 드라이버에 닿지 않는다
  const formSite = testSite({ login: false });
  const rogue = await new AgentRun({ id: "rogue", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: formSite, allow: ALLOW, sleep: async () => {}, sealed: vault.forCustomer("c1"), brain: listBrain([{ kind: "navigate", url: "https://apply.test/" }, { kind: "click", x: 25, y: 145 }, (input) => ({ kind: "use_secret", ref: input.sealed[0].id, part: "password" })]) }).start();
  assert.equal(rogue.status, "failed"); assert.equal(formSite.agent("type").length, 0);

  // ── 5) 지우기 — 줄이 실제로 사라진다
  const before = store.dump().length;
  assert.equal(await vault.remove("c2", login.id), false, "다른 손님은 지우지 못한다");
  const [mine] = await vault.refs("c1");
  assert.equal(await vault.remove("c1", mine.id), true);
  assert.equal(store.dump().length, before - 1); assert.deepEqual(await vault.refs("c1"), []);
  await assert.rejects(vault.use("c1", mine.id, "password", async () => {}), /없는 항목/);
  await vault.putLogin("c1", "a.test", "a", { username: "u", password: "p" }); await vault.putSession("c1", "a.test", "a", "s"); await vault.putSession("c9", "a.test", "a", "s");
  assert.equal(await vault.removeAll("c1"), 2); assert.equal(store.dump().length, 1); assert.equal(store.dump()[0].customerId, "c9");
  // 운영 저장소도 실제 delete 를 부른다(지웠다는 표시만 하는 update 가 아니다) — 손님 번호로 늘 좁힌다
  const calls: string[] = [];
  const chain = (op: string) => { const node: Record<string, unknown> = {}; for (const name of ["eq", "select", "order"]) node[name] = (...args: unknown[]) => { calls.push(`${op}.${name}(${args.join(",")})`); return node; }; node.maybeSingle = async () => ({ data: null, error: null }); node.then = (resolve: (value: unknown) => void) => resolve({ data: [{ id: "x" }], error: null }); return node; };
  const client = { from: (table: string) => ({ delete: () => { calls.push(`${table}.delete`); return chain("delete"); }, update: () => { calls.push(`${table}.update`); return chain("update"); }, upsert: async (row: Record<string, unknown>) => { calls.push(`${table}.upsert:${Object.keys(row).sort().join(",")}`); return { error: null }; }, select: () => chain("select") }) } as unknown as SupabaseClient;
  const remote = new SupabaseSealedStore(client);
  assert.equal(await remote.remove("c1", "i1"), 1);
  assert.deepEqual(calls, ["agent_sealed_items.delete", "delete.eq(owner_id,c1)", "delete.eq(id,i1)", "delete.select(id)"]);
  calls.length = 0;
  await remote.put({ ...sealed, id: "i1", customerId: "c1", site: "apply.test", kind: "login", label: "x", createdAt: "2026-12-03T00:00:00Z", lastUsedAt: null } satisfies SealedRow);
  assert.deepEqual(calls, ["agent_sealed_items.upsert:ciphertext,created_at,id,key_version,kind,label,last_used_at,nonce,owner_id,site,wrap_nonce,wrapped_key"]);

  // ── 6) 마이그레이션 파일
  const sql = readFileSync(new URL("../supabase/migrations/20261203120000_agent_sealed_items.sql", import.meta.url), "utf8");
  assert.match(sql, /enable row level security/); assert.match(sql, /revoke all on public\.agent_sealed_items from public, anon, authenticated/); assert.match(sql, /grant all on public\.agent_sealed_items to service_role/);
  assert.match(sql, /kind in \('login','session'\)/, "카드 자리 없음");
  assert.ok(!/create policy/i.test(sql), "손님 · 익명에게 여는 정책이 없다");
  for (const column of ["ciphertext", "nonce", "key_version", "wrapped_key", "wrap_nonce", "site", "created_at", "last_used_at", "owner_id"]) assert.ok(sql.includes(column), column);
  original.log("agent-vault-sealed: 봉투 암호화 · 봉인 규칙 · 표식 0번 · 실제 삭제 통과");
}
main().catch((error) => { console.error(error); process.exit(1); });
