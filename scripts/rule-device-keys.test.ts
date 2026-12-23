/**
 * 규칙 시험 — 기기 저장소 열쇠 표(lib/client/device-keys.json) 한 곳.
 * 앱이 이 기기(localStorage · sessionStorage)에 적는 열쇠는 모두 표에 있고, 표가 '계정 것'이라 한 열쇠는 로그아웃 · 계정 바뀜 뒤 하나도 남지 않는다.
 * (2026-12-23: 대화 사본 oneulstart.talk.* 가 로그아웃에서 지워지지 않아 다음 계정에 보였다 — 열쇠를 새로 만들 때 '누구 것인지'를 정하는 자리가 없었다)
 *   가) 표의 모양        줄마다 저장소 · 이름 · 종류(account 계정 것 · device 기기 것 · held 계정 것인데 아직 남김)와 까닭. 남기는 계정 것은 이 시험의 목록에도 있어야 한다(조용히 늘지 않게)
 *   나) 모르는 열쇠 = 빨강 소스의 저장소 자리(getItem · setItem · removeItem — scripts/device-keys-scan.ts)를 모두 찾아 표에 있는지 본다. 식으로 만든 열쇠는 표의 computed 에 이름이 있어야 한다
 *   다) 낡은 줄 = 빨강    표에만 있고 소스에 없는 열쇠 · 자리 없는 computed
 *   라) 경계에서 지움     저장소를 표의 모든 열쇠로 채우고 로그아웃(clearLocalState) · 계정 바뀜 · 로그인 풀림을 지나면 '계정 것'은 없고 나머지는 그대로.
 *                        표식 없는 기기의 첫 로그인은 값마다 주인이 적히는 줄(stamped)만 본다 — 주인이 지금 계정이 아닌 값(주인 모를 옛 값 포함)은 지우고,
 *                        주인이 안 적히는 줄은 그대로 둔다(로그아웃이 계정 것을 모두 지우므로 남은 것은 비회원이 쓰던 것이거나 새 계정이 방금 적은 것이다)
 *   마) 지우기는 표를 읽는다 지우는 목록을 코드에 한 번 더 적지 않는다
 * 표 밖: IndexedDB(대화 사진 썸네일 · 채널 사진) · 쿠키 · 문자열 안의 코드(부팅 스크립트 · 미니앱 샌드박스)는 이 표가 보지 않는다. (실제 DB · AI 호출 없음)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import raw from "../lib/client/device-keys.json";
import { scanStorageOdd, scanStorageSites, type FoundKey, type StoreKind } from "./device-keys-scan";

const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => { try { return readFileSync(join(ROOT, path), "utf8"); } catch { return ""; } };

type Row = { store: "local" | "session"; match: "exact" | "prefix"; key: string; class: "account" | "device" | "held"; wipe?: "logout" | "boundary"; stamped?: boolean; group?: string; seen?: "next" | "split" | "none"; why: string };
type Computed = { file: string; expr: string; keys: string[]; why: string };
const rows = raw.keys as Row[], computed = raw.computed as Computed[];
const label = (row: Pick<Row, "store" | "match" | "key">) => `${row.store} ${row.key}${row.match === "prefix" ? "…" : ""}`;
/** 열쇠 하나가 표의 어느 줄인가 — 이름이 그대로 같은 줄이 먼저, 아니면 가장 긴 앞머리 */
const rowOf = (store: "local" | "session", key: string): Row | null => rows.filter((row) => row.store === store && (row.match === "exact" ? row.key === key : key.startsWith(row.key))).sort((a, b) => Number(b.match === "exact") - Number(a.match === "exact") || b.key.length - a.key.length)[0] ?? null;

/*
 * 계정 것인데 아직 남기는 열쇠 — 표와 여기, 두 곳에 있어야 한다. 새 열쇠를 '남김'으로 슬쩍 넣어 지우기를 피하지 못하게.
 *   next  다음 계정 화면에 보일 수 있다(이 기기에만 있는 하나뿐인 사본이라 지우면 되살릴 수 없다 — 계정별로 나누는 일이 남았다)
 *   split 사업 · 주인 번호로 나뉘어 다른 계정 화면이 읽지 않는다    none 내용 없이 번호뿐
 */
const HELD: Record<NonNullable<Row["seen"]>, string[]> = {
  next: ["local oneulstart:people:v1", "local oneulstart:channel:v1", "local oneulstart:channel-footer:v1", "local oneulstart:channel-voice:v1", "local oneulstart.workmap.v1", "local oneul_showcase_v1", "local oneul.startup-profile.v1"],
  split: ["local oneulstart.agent.vault.…", "local oneulstart.agent.run.…", "local oneulstart:name-ask:…", "local answer-suggestions:…", "session oneulstart:homepage-status", "session oneulstart:support-draft:…", "session business-intake:v2:…", "session oneul:paid-autostart:…",
    "session oneul-reply-hint:…", "session oneul:studio-text:…", "session oneul:studio-edit-turns:…", "session oneul:studio-request-queue:…", "session oneulstart:document-complete:…", "session oneul:homepage-editor:…"],
  none: ["local plan-builder-deleted-ids", "local oneulstart:talk:pay-opened:v1"],
};

/*
 * 값마다 주인이 적히는 줄(stamped) — 표와 여기, 두 곳에 있어야 한다. 계정이 바뀔 때 '주인이 지금 계정인 값'은 남기는 줄이라,
 * 주인을 읽는 법(lib/talk/device-owner.ts talkValueStays — 봉투 { v, owner, … })을 따르지 않는 열쇠를 슬쩍 stamped 로 적으면 앞 계정 것이 남는다.
 */
const STAMPED = ["local oneulstart.talk.…"];
/** 주인이 적힌 값 한 칸(대화 사본의 봉투 모양 — lib/talk/device-owner.ts sealTalkCopy 가 적는 것과 같다) */
const stampedValue = (owner: string) => JSON.stringify({ v: 1, owner, messages: [] });

function storage() {
  const values = new Map<string, string>();
  return { values, get length() { return values.size; }, key: (index: number) => [...values.keys()][index] ?? null, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, String(value)); }, removeItem: (key: string) => { values.delete(key); }, clear: () => { values.clear(); } };
}
const local = storage(), session = storage();
const stores = { local, session };

const failures: string[] = [];
async function rule(name: string, run: () => void | Promise<void>) {
  try { await run(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${String((error as Error)?.message ?? error).split("\n").slice(0, 40).join("\n     ")}`); }
}

async function main() {
  const sites = scanStorageSites(ROOT);

  await rule("가) 표의 모양 — 줄마다 저장소 · 이름 · 종류 · 까닭, 같은 줄 두 번 없음 · 남기는 계정 것은 시험의 목록과 같다", () => {
    const seen = new Set<string>();
    for (const row of rows) {
      const name = label(row);
      assert.ok(row.store === "local" || row.store === "session", `${name}: 저장소는 local · session`);
      assert.ok(row.match === "exact" || row.match === "prefix", `${name}: match 는 exact · prefix`);
      assert.ok(typeof row.key === "string" && row.key.trim() === row.key && row.key.length > 0, `${name}: 이름이 비었다`);
      assert.ok(typeof row.why === "string" && row.why.trim().length > 0, `${name}: 까닭 한 줄이 없다`);
      assert.ok(!seen.has(`${row.store} ${row.match} ${row.key}`), `${name}: 같은 줄이 두 번`);
      seen.add(`${row.store} ${row.match} ${row.key}`);
      if (row.class === "account") assert.ok(row.wipe === "logout" || row.wipe === "boundary", `${name}: 계정 것은 언제 지우는지(wipe: logout · boundary)`);
      else assert.ok(row.wipe === undefined && row.stamped === undefined && row.group === undefined, `${name}: 지우지 않는 줄에 지우기 칸이 있다`);
      if (row.stamped !== undefined) assert.ok(row.stamped === true && row.wipe === "boundary", `${name}: stamped 는 true 뿐이고 경계에서 지우는 줄(wipe: boundary)에만`);
      if (row.class === "held") assert.ok(row.seen === "next" || row.seen === "split" || row.seen === "none", `${name}: 남기는 계정 것은 다음 계정에 보이는지(seen)`);
      else assert.equal(row.seen, undefined, `${name}: seen 은 남기는 계정 것(held)에만`);
      assert.ok(row.class === "account" || row.class === "device" || row.class === "held", `${name}: 종류는 account · device · held`);
    }
    assert.deepEqual(rows.filter((row) => row.stamped === true).map(label).sort(), [...STAMPED].sort(), "값마다 주인이 적히는 줄(stamped)이 시험의 목록과 다르다 — 그 열쇠가 주인을 함께 적는지 확인하고 두 곳을 같이 고친다");
    for (const kind of ["next", "split", "none"] as const) assert.deepEqual(rows.filter((row) => row.class === "held" && row.seen === kind).map(label).sort(), [...HELD[kind]].sort(), `계정 것인데 남기는 열쇠(${kind})가 시험의 목록과 다르다 — 남기는 까닭을 확인하고 두 곳을 같이 고친다`);
    // 한 열쇠가 두 줄에 걸리면(정확한 이름 + 앞머리) 종류가 갈리지 않는다 — 가장 가까운 줄 하나로 정해진다
    for (const row of rows.filter((one) => one.match === "exact")) assert.equal(rowOf(row.store, row.key), row, `${label(row)}: 다른 줄에 가려진다`);
  });

  await rule("나) 모르는 열쇠 = 빨강 — 소스의 저장소 자리는 모두 표에 있다(식으로 만든 열쇠는 computed 에 이름을 적는다)", () => {
    // 찾는 눈이 살아 있는가 — 잘 아는 자리 몇 곳을 실제로 찾았는지
    for (const known of ["oneul-theme", "oneul-plan-cache-account", "oneulstart.hidden-before", "oneul:guest-next"]) assert.ok(sites.some((site) => (site.keys ?? []).some((found) => found.key === known)), `찾기가 ${known} 자리를 못 찾았다 — scripts/device-keys-scan.ts 를 본다`);
    assert.ok(sites.some((site) => site.keys === null), "식으로 만든 열쇠 자리를 하나도 못 찾았다");
    assert.deepEqual(scanStorageOdd(ROOT).map((use) => `${use.file}:${use.line} ${use.expr}`), [], "저장소를 메서드 말고 다른 길로 만진다(localStorage.이름 · localStorage[이름]) — 표가 못 본다");
    const fits = (store: StoreKind, row: Row) => store === "any" || store === row.store;
    const covered = (store: StoreKind, found: FoundKey) => rows.some((row) => fits(store, row) && (found.match === "exact" ? (row.match === "exact" ? row.key === found.key : found.key.startsWith(row.key)) : row.match === "prefix" && found.key.startsWith(row.key)));
    const unknown: string[] = [];
    for (const site of sites) {
      const at = `${site.file}:${site.line} ${site.store} ${site.call}(${site.expr})`;
      if (site.call === "clear") { unknown.push(`${at} — 저장소를 통째로 비운다(기기 것까지 지운다)`); continue; }
      const named = computed.filter((one) => one.file === site.file && one.expr === site.expr);
      if (site.keys === null) { if (!named.length) unknown.push(`${at} — 식으로 만든 열쇠: 표의 computed 에 이 자리의 열쇠 이름을 적는다`); continue; }
      for (const found of site.keys) if (!covered(site.store, found)) unknown.push(`${at} → ${found.key}${found.match === "prefix" ? "…" : ""} — 표에 없는 열쇠(또는 저장소가 다르다)`);
    }
    assert.deepEqual(unknown, [], "표(lib/client/device-keys.json)에 없는 기기 저장소 열쇠 — 계정 것인지 기기 것인지 정해 한 줄을 더한다");
  });

  await rule("다) 낡은 줄 = 빨강 — 표의 줄 · computed 는 모두 소스에 쓰이는 자리가 있다", () => {
    const stale: string[] = [];
    for (const one of computed) {
      const hits = sites.filter((site) => site.file === one.file && site.expr === one.expr);
      if (!hits.length) stale.push(`computed ${one.file} ${one.expr} — 그런 자리가 없다`);
      else if (hits.every((site) => site.keys !== null)) stale.push(`computed ${one.file} ${one.expr} — 이제 찾기가 스스로 푼다(적어 둔 이름을 지운다)`);
      for (const key of one.keys) if (!rows.some((row) => row.key === key)) stale.push(`computed ${one.file} ${one.expr} → ${key} — 표에 없는 이름`);
      if (!one.why?.trim()) stale.push(`computed ${one.file} ${one.expr} — 까닭 한 줄이 없다`);
    }
    const used = (row: Row) => computed.some((one) => one.keys.includes(row.key))
      || sites.some((site) => (site.store === "any" || site.store === row.store) && (site.keys ?? []).some((found) => (row.match === "exact" ? found.match === "exact" && found.key === row.key : found.key.startsWith(row.key))));
    for (const row of rows) if (!used(row)) stale.push(`${label(row)} — 소스에 쓰는 자리가 없다(줄을 지운다)`);
    assert.deepEqual(stale, [], "열쇠 표에 낡은 줄");
  });

  /* ───────── 라) 경계에서 지움 — 표의 모든 열쇠로 채운 저장소 ───────── */
  let server: Record<string, unknown> = { business: { name: "" }, plans: [], activePlanId: null, authenticated: false };
  Object.assign(globalThis, { window: { localStorage: local, sessionStorage: session, location: { reload: () => {} }, addEventListener: () => {} }, localStorage: local, sessionStorage: session, document: { visibilityState: "visible", addEventListener: () => {} } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { sendBeacon: () => true } });
  globalThis.fetch = (async (url: unknown) => (String(url).includes("/api/plan/state") ? Response.json(server) : Response.json({}))) as typeof fetch;
  const store = await import("../lib/plan-builder/plan-store");
  const A = "account-a", B = "account-b";
  const account = (key: string | null, linking: boolean) => ({ business: { name: "" }, plans: [], activePlanId: null, authenticated: key !== null, ...(key ? { accountKey: key } : {}), ...(linking ? { ownerKey: key ? `owner-${key}` : "owner-guest" } : {}) });
  /** 표의 줄마다 열쇠 하나씩 — 앞머리 줄은 뒤에 이름을 붙인다. 서버 답이 올 때마다 다시 적는 값(기기 계정 표식 · 주인 구분값 · 로그인했었다는 표시 · 숨김 기준 시각)은 적힌 그대로 둔다 */
  const MARKS = new Set(["oneul-plan-cache-account", "oneul-plan-cache-owner", "oneul-plan-authed", "oneulstart.hidden-before"]);
  const sample = (row: Row) => (row.match === "exact" ? row.key : `${row.key}sample`);
  const fill = () => { for (const row of rows) if (!MARKS.has(row.key) && stores[row.store].getItem(sample(row)) === null) stores[row.store].setItem(sample(row), row.key === "oneul-plan-demo-v1" ? JSON.stringify({ business: { name: "" }, plans: [], activePlanId: null }) : "[]"); };
  const left = (pick: (row: Row) => boolean) => rows.filter((row) => !MARKS.has(row.key) && pick(row) && stores[row.store].getItem(sample(row)) !== null).map(label).sort();
  const start = async (first: string | null, linking: boolean) => { store.clearLocalState(); local.clear(); session.clear(); server = account(first, linking); await store.hydrateFromServer(false); fill(); };
  const kept = (row: Row) => row.class !== "account";

  for (const linking of [false, true]) {
    const mode = linking ? "계정 연결 켬(운영)" : "계정 연결 끔(미리보기)";
    await rule(`라-1) 로그아웃(clearLocalState) 뒤 '계정 것'은 하나도 없고, 기기 것 · 남기는 것은 그대로 — ${mode}`, async () => {
      await start(A, linking);
      const before = left(kept);
      store.clearLocalState();
      assert.deepEqual(left((row) => row.class === "account"), [], "로그아웃 뒤에도 남은 '계정 것'");
      assert.deepEqual(left(kept), before, "로그아웃이 기기 것 · 남기는 것을 지웠다");
      assert.equal(local.getItem("oneul-plan-cache-account"), null, "기기 계정 표식");
      assert.equal(local.getItem("oneul-plan-cache-owner"), null, "주인 구분값");
      assert.equal(local.getItem("oneul-plan-authed"), "0", "로그인했었다는 표시는 0 으로 적는다(지우지 않는다)");
    });
    await rule(`라-2) 로그아웃 없이 다른 계정으로 바뀌면 '경계에서 지우는 계정 것'(wipe: boundary)은 하나도 없다 — 주인이 앞 계정으로 적힌 값도 — ${mode}`, async () => {
      await start(A, linking);
      const before = left(kept);
      for (const row of rows.filter((one) => one.stamped === true)) stores[row.store].setItem(`${row.key}of-a`, stampedValue(A));
      server = account(B, linking); await store.hydrateFromServer(false);
      assert.deepEqual(left((row) => row.class === "account" && row.wipe === "boundary"), [], "계정이 바뀐 뒤에도 남은 '계정 것'");
      assert.deepEqual(rows.filter((row) => row.stamped === true && stores[row.store].getItem(`${row.key}of-a`) !== null).map(label), [], "주인이 앞 계정으로 적힌 값이 계정이 바뀐 뒤에도 남았다");
      // 계정 연결을 끈 곳은 저장본이 계정별로 나뉘지 않아 사업 저장본 묶음까지 비운다. 켠 곳은 주인별로 나뉜 채 남는다(다른 주인은 읽지 않는다)
      if (!linking) assert.deepEqual(left((row) => row.class === "account" && row.key !== "oneul-plan-demo-v1"), [], "계정이 바뀐 뒤에도 남은 사업 저장본 묶음");
      assert.deepEqual(left(kept), before, "계정 바뀜이 기기 것 · 남기는 것을 지웠다");
      assert.equal(local.getItem("oneul-plan-cache-account"), B);
    });
    await rule(`라-3) 로그인이 풀리면(세션 만료) '경계에서 지우는 계정 것'은 하나도 없다 — ${mode}`, async () => {
      await start(A, linking);
      const before = left(kept);
      server = account(null, linking); await store.hydrateFromServer(false);
      assert.deepEqual(left((row) => row.class === "account" && row.wipe === "boundary"), [], "로그인이 풀린 뒤에도 남은 '계정 것'");
      assert.deepEqual(left(kept), before, "로그인 풀림이 기기 것 · 남기는 것을 지웠다");
    });
    await rule(`라-4) 표식 없는 기기의 첫 로그인 — 주인이 적히는 줄(stamped)은 주인이 지금 계정인 값만 남고(주인 모를 옛 값 · 남의 값은 지움), 주인이 안 적히는 줄은 그대로 — ${mode}`, async () => {
      await start(null, linking);
      const before = left(kept);
      const stamped = rows.filter((row) => row.stamped === true);
      for (const row of stamped) { stores[row.store].setItem(`${row.key}of-a`, stampedValue(A)); stores[row.store].setItem(`${row.key}of-b`, stampedValue(B)); }
      server = account(B, linking); await store.hydrateFromServer(false);
      // 주인 모를 옛 값(sample — 봉투 없이 적힌 것)과 남의 값은 지워지고, 지금 계정이 주인인 값만 남는다(대화 화면이 서버 확인보다 먼저 열려 방금 적은 것)
      assert.deepEqual(left((row) => row.class === "account" && row.stamped === true), [], "주인 모를 옛 값이 처음 로그인한 계정에게 넘어갔다");
      assert.deepEqual(stamped.filter((row) => stores[row.store].getItem(`${row.key}of-a`) !== null).map(label), [], "주인이 다른 계정으로 적힌 값이 처음 로그인한 계정에게 넘어갔다");
      assert.deepEqual(stamped.filter((row) => stores[row.store].getItem(`${row.key}of-b`) === null).map(label), [], "지금 계정이 주인으로 적힌 값을 지웠다");
      // 주인이 안 적히는 줄은 건드리지 않는다 — 비회원이 쓰던 것 · 새 계정의 화면이 서버 확인보다 먼저 적은 것(알림 기준 시각 등)이다. 앞 계정 것은 로그아웃(라-1) · 계정 바뀜(라-2) · 로그인 풀림(라-3)이 이미 지웠다.
      // 계정 연결을 켠 곳은 주인이 바뀔 때 쓰던 대화 입력을 비운다(앞에서부터 그랬다 — plan-store clearConversationDrafts)
      const stays = (row: Row) => row.class === "account" && row.wipe === "boundary" && row.stamped !== true;
      assert.deepEqual(left(stays), rows.filter((row) => stays(row) && !(linking && row.group === "conversation-draft")).map(label).sort(), "표식 없는 기기의 첫 로그인이 주인이 안 적히는 열쇠를 지웠다(비회원이 쓰던 것 · 새 계정이 방금 적은 것)");
      assert.deepEqual(left(kept), before, "첫 로그인이 기기 것 · 남기는 것을 지웠다");
    });
    await rule(`라-5) 같은 계정이 계속 쓰면 아무것도 지우지 않는다 — ${mode}`, async () => {
      await start(A, linking);
      const before = left(() => true);
      await store.hydrateFromServer(false); await store.hydrateFromServer(false);
      assert.deepEqual(left(() => true), before, "같은 계정인데 기기 저장소를 지웠다");
    });
  }

  await rule("마) 지우기는 표를 읽는다 — 로그아웃 · 계정 바뀜이 지우는 목록을 코드에 한 번 더 적지 않는다", () => {
    const planStore = read("lib/plan-builder/plan-store.ts");
    const body = planStore.match(/export function clearLocalState\(next: string \| null = null\) \{\n([\s\S]*?)\n\}\n/)?.[1] ?? "";
    assert.match(body, /wipeAccountKeys\("logout"\)/, "clearLocalState 가 표를 읽어 지우지 않는다");
    assert.doesNotMatch(body, /removeItem\(|startsWith\(/, "clearLocalState 에 지우는 열쇠를 따로 적었다");
    assert.match(planStore, /wipeAccountKeys\("boundary"/, "계정이 바뀌는 자리가 표를 읽어 지우지 않는다");
    assert.doesNotMatch(planStore.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1"), /"oneul-document-draft:|"coach-input:|oneulstart\.talk\.|oneulstart\.away\./, "plan-store 에 지우는 열쇠 이름을 한 번 더 적었다");
    const helper = read("lib/client/device-keys.ts");
    assert.match(helper, /from "\.\/device-keys\.json"/, "지우는 쪽(lib/client/device-keys.ts)이 표를 읽지 않는다");
    assert.doesNotMatch(helper.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1"), /"(?:oneul|oneulstart|coach-input|venture|business-intake|answer-suggestions|plan-builder)[-.:_]/, "지우는 쪽에 열쇠 이름을 따로 적었다(기기 계정 표식 이름도 표의 accountMark 에서 읽는다)");
  });

  console.log(failures.length ? `\n규칙 ${failures.length}개가 틀렸다:\n- ${failures.join("\n- ")}` : JSON.stringify({ deviceKeys: "ok", rows: rows.length }));
  try { store.clearLocalState(); } catch { /* 끝 */ }
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exit(1); });
