import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/*
 * 기준 시각 이전 것 숨기기(HIDE_BEFORE, lib/visibility/hidden-before.ts) 규칙 — 실제 AI 0 · 운영 DB 0(메모리 저장소 · 가짜 기기 저장소).
 * 일반 규칙: "목록을 읽는 모든 길이 같은 한 관문을 지난다" — 관문을 비켜 가는 읽기가 하나라도 생기면 옛것이 다시 보인다.
 *   R1 한 관문    plan_states · talk_messages · talk_memories · talk_artifacts 를 읽는 파일은 정해진 곳뿐 · 저장소는 관문을 씌워서만 만든다 ·
 *                 /api/plan/state 를 직접 받는 화면 · 기기 사업 저장본 열쇠 · 기기 대화 저장본은 정해진 파일에서만
 *   R2 다 사라짐  켜면 사업(만든 시각) · 대화(사업 전 · 사업) · 기억 · 결과물이 기준 전 것 0, 기준 뒤 것 그대로 · 응답에 hiddenBefore
 *   R3 지우지 않음 저장(옛 사업 빠진 몸 · 옛 사업 낡은 사본) · 새 대화 · 대화 기록 지우기 · 사업 지우기 뒤에도 원본의 옛것이 그대로
 *   R4 되돌림     기준을 지우면 넣은 값이 그대로 다시 보인다
 *   R5 기기       기기 사업 저장본 · 대화 저장본이 같은 기준으로 걸러지고(올리는 몸에도 없음) · 숨기기 전 사본이 백업 열쇠에 남는다
 *   R6 결제 그대로 결제 · 환불 · 주문 내역 길은 관문을 지나지 않는다(사업 숨김과 무관)
 *   R7 끄면 무변화 기준이 없으면 모든 결과가 지금과 같다(hiddenBefore 칸도 없다)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const path = join(dir, name);
    if (statSync(join(ROOT, path)).isDirectory()) { if (name !== "node_modules") out.push(...sources(path)); }
    else if (/\.(ts|tsx|mts|mjs)$/.test(name) && !/\.test\./.test(name)) out.push(path);
  }
  return out;
}
const CODE = ["app", "lib", "components"].flatMap(sources).concat(["middleware.ts", "cloudflare-worker.ts"]);
const filesMatching = (pattern: RegExp) => CODE.filter((path) => pattern.test(read(path))).map((path) => relative(ROOT, join(ROOT, path))).sort();

const CUT = "2026-12-06T13:00:00+09:00";
const OLD = "2026-12-05T09:00:00.000Z", NEW = "2026-12-06T05:00:00.000Z"; // 기준(04:00Z) 전 · 뒤
const plan = (id: string, createdAt: string, title = id) => ({ id, title, planType: "창업 초기 · 사업계획서", createdAt, updatedAt: createdAt, sections: {}, answers: {} });
const business = (name: string) => ({ name, description: "", role: "", industry: "", region: "", stage: "" });

async function main() {
  const gate = await import("../lib/visibility/hidden-before");
  const store = await import("../lib/plan-builder/plan-server-store");
  const { MemoryTalkHistoryStore, TalkHistory } = await import("../lib/talk/history");
  const { talkHistoryServer } = await import("../lib/talk/history-server");
  const { MemoryTalkMemoryStore } = await import("../lib/talk/memory");
  const { hideOldMemories } = await import("../lib/talk/memory-server");
  const { MemoryArtifactStore } = await import("../lib/artifacts/store");
  const { hideOldArtifacts } = await import("../lib/artifacts/server");
  const cut = new Date(CUT);

  await rule("R1 한 관문 — 목록을 읽는 모든 길이 같은 한 관문을 지난다", () => {
    // 사업: plan_states 는 저장소(loadPlanState = 거름) 밖에서는 쓰기 · 지운 번호 · 로그인 옮기기 · 탈퇴 · 관리자 · 그림 지우기 확인만 읽는다
    assert.deepEqual(filesMatching(/from\(\s*["'`]plan_states["'`]\s*\)/), [
      "app/api/admin/stats/route.ts", // 관리자 숫자(계정 수) — 화면 목록 아님
      "app/api/uploads/route.ts", // 그림 지우기 전 '쓰이는 중' 확인 — 숨긴 사업의 그림도 지우지 않게 원본을 본다
      "lib/account-auth.ts", // 로그인 옮기기 전 '옮길 것이 있나'
      "lib/account-delete.ts", // 탈퇴
      "lib/plan-builder/plan-server-store.ts", // 관문 · 저장(원본 병합)
    ], "plan_states 를 새 곳에서 읽으면 숨김 관문을 비켜 간다 — loadPlanState 를 쓴다");
    assert.deepEqual(filesMatching(/planStateReadTable\(\)/), ["lib/plan-builder/plan-server-store.ts", "lib/plan-builder/quarantine.server.ts"]);
    const server = read("lib/plan-builder/plan-server-store.ts");
    assert.match(server, /export async function loadPlanState[\s\S]{0,80}visiblePlanState\(await loadRawPlanState\(ownerHash\), hiddenBefore\(\)/, "loadPlanState = 원본 + 관문");
    assert.deepEqual(filesMatching(/loadRawPlanState\(/), ["app/api/plan/state/route.ts", "lib/plan-builder/plan-server-store.ts"], "원본 읽기는 저장 길(PUT)과 저장소 안에서만");
    // 대화 · 기억 · 결과물: 표를 읽는 파일은 각각 저장소 한 곳(+ 알림 미리보기 한 곳 — 새 말에만 울린다)
    assert.deepEqual(filesMatching(/from\(\s*(MESSAGES|["'`]talk_messages["'`])\s*\)/), ["lib/push/room-server.ts", "lib/talk/history-supabase.ts"]);
    assert.deepEqual(filesMatching(/from\(\s*(TABLE|["'`]talk_memories["'`])\s*\)/).filter((path) => /talk_memories/.test(read(path))), ["lib/talk/memory-supabase.ts"]);
    assert.deepEqual(filesMatching(/from\(\s*(ARTIFACTS|["'`]talk_artifacts["'`])\s*\)/), ["lib/artifacts/store.ts"]);
    // 저장소는 관문을 씌워서만 만든다
    assert.deepEqual(filesMatching(/new TalkHistory\(/), ["lib/talk/history-server.ts"]);
    assert.match(read("lib/talk/history-server.ts"), /hideBefore = hiddenBefore\(env\)[\s\S]*\{ down: [^}]*\}\), hideBefore \}\)[\s\S]*\{ hideBefore \}\)/, "대화 기록 서비스는 두 저장소 모두 기준을 받는다");
    assert.deepEqual(filesMatching(/new (Supabase|Memory)TalkMemoryStore\(/), ["lib/talk/memory-server.ts"]);
    assert.match(read("lib/talk/memory-server.ts"), /new TalkMemory\(hideOldMemories\(new SupabaseTalkMemoryStore/, "운영 기억 저장소는 관문을 쓴다");
    assert.deepEqual(filesMatching(/new (Supabase|Memory)ArtifactStore\(/), ["lib/artifacts/server.ts"]);
    assert.equal((read("lib/artifacts/server.ts").match(/return hideOldArtifacts\(/g) ?? []).length, 2, "결과물 저장소는 운영 · 메모리 모두 관문을 쓴다");
    // 화면: /api/plan/state 를 직접 받는 곳은 plan-store + 서버가 거른 값을 그대로 쓰는 두 화면뿐
    assert.deepEqual(filesMatching(/fetch(WithTimeout)?\(\s*["'`]\/api\/plan\/state/), ["app/plan/BusinessRailTree.tsx", "app/plan/studio/Studio.tsx", "lib/plan-builder/plan-store.ts"]);
    // 기기 사업 저장본 열쇠 · 기기 대화 저장본은 정해진 파일에서만(거르기를 비켜 가는 읽기 금지)
    assert.deepEqual(filesMatching(/["'`]oneul-plan-demo-v1/), ["lib/plan-builder/plan-store.ts"]);
    assert.deepEqual(filesMatching(/talkKey\(/), ["lib/talk/storage.ts"]);
    assert.match(read("lib/plan-builder/plan-store.ts"), /function safeCachedState[\s\S]{0,400}visiblePlanState\(allowed, deviceHiddenBefore\(\)/, "기기 사업 저장본 거르기");
    // 기기 대화 저장본은 주인 확인을 거친 한 길(openTalkDevice — scripts/rule-device-talk-owner.test.ts)로만 읽고 쓴다. 그 길의 읽기 · 쓰기가 모두 거른다
    assert.match(read("lib/talk/storage.ts"), /const read = \(planId: string \| null\): TalkMessage\[\] => \{[\s\S]{0,400}shownTalk\(cleanTalkMessages\(copy\.messages\)\)/, "기기 대화 저장본 거르기(읽기)");
    assert.match(read("lib/talk/storage.ts"), /storage\.setItem\(key, sealTalkCopy\(account, shownTalk\(cleanTalkMessages\(messages\)\)\)\)/, "기기 대화 저장본 거르기(쓰기)");
    assert.match(read("lib/talk/history-sync.ts"), /const device = shownTalk\(\[\.\.\.allDevice\], cut\)/, "합치기 · 올리기 전에 거른다");
  });

  // 메모리 DB 에 기준 전/후 사업을 넣는다(기준 없이)
  delete process.env.HIDE_BEFORE;
  const owner = "owner-hidden-before-test";
  await store.savePlanState(owner, { business: business("옛 사업"), plans: [plan("old-a", OLD), plan("old-b", OLD), plan("new-a", NEW)], activePlanId: "old-a" });
  const only = "owner-only-old";
  await store.savePlanState(only, { business: business("옛 사업 하나"), plans: [plan("old-only", OLD)], activePlanId: "old-only" });
  const seeded = structuredClone(await store.loadPlanState(owner));
  const seededOnly = structuredClone(await store.loadPlanState(only));

  // 대화 · 기억 · 결과물
  const talkStore = new MemoryTalkHistoryStore();
  const row = (id: string, at: string, role: "user" | "assistant" = "user") => ({ clientMsgId: id, role, kind: role === "user" ? "said" as const : "answer" as const, status: role === "user" ? "received" as const : "done" as const, text: `말 ${id}`, cards: null, choices: null, meta: null, at });
  for (const [key, id, at] of [["new", "n-old", OLD], ["new", "n-new", NEW], ["old-a", "a-old", OLD], ["new-a", "b-old", OLD], ["new-a", "b-new", NEW]] as const) await talkStore.put(owner, key, row(id, at));
  const memories = new MemoryTalkMemoryStore();
  await memories.create(owner, { path: "/memories/old", planKey: "new", sourceMsg: "m-old", title: "옛 기억", content: "옛", quotes: [], at: OLD });
  await memories.create(owner, { path: "/memories/new", planKey: "new", sourceMsg: "m-new", title: "새 기억", content: "새", quotes: [], at: NEW });
  const artifacts = new MemoryArtifactStore();
  const made = async (title: string) => { const result = await artifacts.create(owner, { kind: "document", title, planId: null, format: "md", note: "", content: { kind: "document", markdown: title } } as never); assert.notEqual(result, "full"); return (result as { summary: { id: string } }).summary.id; };
  const oldArtifact = await made("옛 결과물"), newArtifact = await made("새 결과물");
  // 만든 시각을 기준 전으로(메모리 저장소의 줄을 직접 — 시험 전용)
  const rows = (artifacts as unknown as { rows: Map<string, { createdAt: string }> }).rows;
  rows.get(oldArtifact)!.createdAt = OLD; rows.get(newArtifact)!.createdAt = NEW;

  await rule("R2 다 사라짐 — 켜면 기준 전 사업 · 대화 · 기억 · 결과물 0, 기준 뒤 것은 그대로", async () => {
    process.env.HIDE_BEFORE = CUT;
    const state = await store.loadPlanState(owner);
    assert.deepEqual(state.plans.map((item) => item.id), ["new-a"]);
    assert.equal(state.activePlanId, "new-a", "고른 사업이 숨으면 남은 첫 사업으로");
    assert.equal(state.business.name, "옛 사업", "보이는 사업이 있으면 사업 정보 칸은 그대로");
    const lone = await store.loadPlanState(only);
    assert.deepEqual([lone.plans.length, lone.activePlanId, lone.business.name], [0, null, ""], "보이는 사업이 0개면 사업 정보 칸도 빈 칸");
    assert.match(read("app/api/plan/state/route.ts"), /const state = await loadPlanState\(identity\.hash\)[\s\S]*\.\.\.\(cut \? \{ hiddenBefore: cut\.toISOString\(\) \} : \{\}\)/, "GET 은 관문을 지나고 기준을 싣는다");
    const history = new TalkHistory(talkStore, { hideBefore: gate.hiddenBefore() });
    const said = (got: { messages: Array<{ id: string }> } | null) => got!.messages.map((message) => message.id);
    assert.deepEqual(said(await history.read(owner, null)), ["n-new"], "사업 전 대화는 새 말만");
    assert.deepEqual(said(await history.read(owner, "old-a")), [], "숨긴 사업의 대화는 통째로");
    assert.deepEqual(said(await history.read(owner, "new-a")), ["b-new"], "보이는 사업 대화도 기준 전 말은 뺀다");
    assert.equal((await history.read(owner, null))!.hiddenBefore, cut.toISOString(), "대화 응답에도 기준");
    const page = await history.page(owner, "new-a", {});
    assert.deepEqual(page!.messages.map((message) => message.id), ["b-new"]);
    const older = await history.page(owner, "new-a", { beforeSeq: 999 });
    assert.deepEqual([older!.messages.map((message) => message.id), older!.hasMore], [["b-new"], false], "앞쪽에 숨긴 말만 남았으면 더 없음");
    assert.deepEqual((await history.tail(owner, "new", 0))!.rows.map((item) => item.clientMsgId), ["n-new"], "실시간 통로도 같은 관문");
    assert.equal(talkHistoryServer({ TALK_HISTORY_ENABLED: "1", HIDE_BEFORE: CUT })!.hideBefore?.toISOString(), cut.toISOString(), "서비스를 고르는 한 곳이 기준을 넘긴다");
    const memory = hideOldMemories(memories, gate.hiddenBefore());
    assert.deepEqual((await memory.list(owner, { limit: 10 })).map((item) => item.title), ["새 기억"]);
    assert.deepEqual(await memory.get(owner, "/memories/old"), null);
    assert.deepEqual((await memory.times(owner, "2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z")).length, 1);
    const files = hideOldArtifacts(artifacts, gate.hiddenBefore());
    assert.deepEqual((await files.list(owner)).map((item) => item.title), ["새 결과물"], "보관함 목록");
    assert.equal(await files.read(owner, oldArtifact), null, "숨긴 결과물은 열리지 않는다");
    assert.equal(await files.version(owner, oldArtifact), null);
    assert.ok(await files.read(owner, newArtifact));
  });

  await rule("R3 지우지 않음 — 저장 · 새 대화 · 대화 기록 지우기 · 사업 지우기 뒤에도 원본의 옛것이 그대로", async () => {
    process.env.HIDE_BEFORE = CUT;
    // 옛 사업이 빠진 몸 + 옛 사업의 낡은 사본(제목을 바꾼) 든 몸
    await store.savePlanState(owner, { business: business(""), plans: [{ ...plan("new-a", NEW), updatedAt: "2026-12-06T06:00:00.000Z", title: "새 이름" }], activePlanId: "new-a" });
    await store.savePlanState(owner, { business: business(""), plans: [{ ...plan("old-b", OLD, "덮으려는 옛 사본"), updatedAt: "2026-12-07T00:00:00.000Z" }, plan("old-new-copy", OLD)], activePlanId: "old-b" });
    assert.deepEqual((await store.loadPlanState(owner)).plans.map((item) => item.id), ["new-a"], "원본에 없던 기준 전 사본은 받아 두되(버리지 않음) 보이지 않는다");
    await store.deletePlanById(owner, "new-a");
    delete process.env.HIDE_BEFORE;
    const raw = await store.loadPlanState(owner);
    for (const id of ["old-a", "old-b"]) assert.deepEqual(raw.plans.find((item) => item.id === id), seeded.plans.find((item) => item.id === id), `${id} 바이트까지 그대로`);
    assert.ok(raw.plans.some((item) => item.id === "old-new-copy"), "원본에 없던 사업은 버리지 않는다(되돌리면 보인다)");
    assert.equal(raw.business.name, "옛 사업", "빈 사업 정보로 덮지 않는다");
    // 다시 넣어 둔다(뒤 규칙이 쓰게)
    await store.savePlanState(owner, { business: business("옛 사업"), plans: [plan("new-a", NEW)], activePlanId: "old-a" });
    process.env.HIDE_BEFORE = CUT;
    const history = new TalkHistory(talkStore, { hideBefore: gate.hiddenBefore() });
    await history.clear(owner, null); // 새 대화(?new=1)
    await history.clear(owner, "old-a"); // 사업 대화 지우기
    assert.equal(await history.upload(owner, null, [{ id: "dev-old", role: "user", text: "옛 기기 말", at: Date.parse(OLD) }]), 0, "숨긴 말은 올리지 않는다");
    const left = talkStore.dump().map((item) => item.clientMsgId).sort();
    assert.deepEqual(left, ["a-old", "b-new", "b-old", "n-old"], "새 대화 · 지우기는 기준 뒤 말만");
    await history.clearAll(owner);
    assert.deepEqual(talkStore.dump().map((item) => item.clientMsgId).sort(), ["a-old", "b-old", "n-old"], "대화 기록 지우기도 숨긴 말은 남긴다");
    // 다시 넣어 둔다
    await talkStore.put(owner, "new", row("n-new", NEW)); await talkStore.put(owner, "new-a", row("b-new", NEW));
    const files = hideOldArtifacts(artifacts, gate.hiddenBefore());
    assert.equal(await files.remove(owner, oldArtifact), false, "숨긴 결과물은 지워지지 않는다");
    assert.ok(await artifacts.read(owner, oldArtifact));
    const memory = hideOldMemories(memories, gate.hiddenBefore());
    assert.equal(await memory.remove(owner, "/memories/old"), false, "숨긴 기억은 지워지지 않는다");
    assert.ok(await memories.get(owner, "/memories/old"));
    const supabase = read("lib/talk/history-supabase.ts");
    assert.match(supabase, /keepBefore \? all\.gte\("at", keepBefore\.toISOString\(\)\) : all/, "운영 저장소 지우기도 기준 뒤 말만");
    assert.match(supabase, /async removeOwner\(ownerHash: string, keepBefore\?: Date \| null\) \{\n\s*if \(!keepBefore\) return removeTalkHistoryRows/, "탈퇴(기준 없음)만 모두 지운다");
    assert.match(read("app/api/plan/state/route.ts"), /const stored = await loadRawPlanState\(identity\.hash\);\n[\s\S]{0,40}await savePlanState\(identity\.hash, preserveServerCoachRecords\(normalizeState\(body\), stored\)\)/, "PUT 의 작업 기록 지키기는 원본으로");
  });

  await rule("R4 되돌림 — 기준을 지우면 넣은 값이 그대로 다시 보인다", async () => {
    delete process.env.HIDE_BEFORE;
    const state = await store.loadPlanState(owner);
    for (const id of ["old-a", "old-b"]) assert.deepEqual(state.plans.find((item) => item.id === id), seeded.plans.find((item) => item.id === id));
    assert.deepEqual(await store.loadPlanState(only), seededOnly);
    const history = new TalkHistory(talkStore, { hideBefore: gate.hiddenBefore() });
    assert.deepEqual((await history.read(owner, null))!.messages.map((message) => message.id), ["n-old", "n-new"]);
    assert.deepEqual((await history.read(owner, "old-a"))!.messages.map((message) => message.id), ["a-old"]);
    assert.equal((await hideOldMemories(memories, gate.hiddenBefore()).list(owner, { limit: 10 })).length, 2);
    assert.equal((await hideOldArtifacts(artifacts, gate.hiddenBefore()).list(owner)).length, 2);
  });

  await rule("R5 기기 — 사업 · 대화 저장본이 같은 기준으로 걸러지고, 올리는 몸에 없고, 숨기기 전 사본이 백업에 남는다", async () => {
    const values = new Map<string, string>();
    const local = { get length() { return values.size; }, key: (index: number) => [...values.keys()][index] ?? null, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
    Object.assign(globalThis, { window: { localStorage: local, location: { reload: () => {} }, addEventListener: () => {} }, localStorage: local, sessionStorage: local, document: { visibilityState: "visible", addEventListener: () => {} } });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { sendBeacon: () => true } });
    const original = JSON.stringify({ business: business("옛 사업"), plans: [plan("old-a", OLD), plan("new-a", NEW)], activePlanId: "old-a" });
    local.setItem("oneul-plan-demo-v1", original);
    const puts: Array<{ plans: Array<{ id: string }> }> = [];
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") { puts.push(JSON.parse(String(init.body))); return Response.json({ ok: true }); }
      return Response.json({ business: business("옛 사업"), plans: [plan("new-a", NEW)], activePlanId: "new-a", deletedPlanIds: [], quarantine: null, authenticated: false, hiddenBefore: cut.toISOString() });
    }) as typeof fetch;
    const api = await import("../lib/plan-builder/plan-store");
    const own = () => api.loadState().plans.filter((item) => !api.isSamplePlan(item.id)).map((item) => item.id);
    assert.deepEqual(own(), ["old-a", "new-a"], "기준을 듣기 전에는 그대로(기본 꺼짐)");
    await api.hydrateFromServer(false);
    assert.equal(local.getItem(gate.HIDDEN_BEFORE_DEVICE_KEY), cut.toISOString(), "서버가 알려 준 기준을 기억한다");
    assert.deepEqual(own(), ["new-a"], "기기 사업 저장본도 기준 전 사업을 뺀다");
    assert.equal(local.getItem("oneul-plan-demo-v1:hidden-backup"), original, "숨기기 전 기기 사본이 백업 열쇠에");
    await api.pushToServer();
    assert.ok(puts.length && puts.every((body) => !body.plans.some((item) => item.id === "old-a")), "올리는 몸에 숨긴 사업이 없다");
    const talk = await import("../lib/talk/storage");
    const sync = await import("../lib/talk/history-sync");
    const device = [{ id: "d-old", role: "user" as const, text: "옛 말", at: Date.parse(OLD) }, { id: "d-new", role: "user" as const, text: "새 말", at: Date.parse(NEW) }];
    // 기기 사본은 주인(계정 구분값)과 함께 적히고, 그 계정으로 열어야 읽힌다(lib/talk/device-owner.ts)
    const who = "account-hidden-before-test", mine = talk.openTalkDevice(who)!;
    local.setItem(talk.talkKey(null), JSON.stringify({ v: 1, owner: who, messages: device }));
    assert.deepEqual(mine.read(null).map((message) => message.id), ["d-new"], "기기 대화 저장본 읽기");
    const merged = sync.mergeTalk([], device);
    assert.deepEqual([merged.merged.map((message) => message.id), merged.upload.map((message) => message.id)], [["d-new"], ["d-new"]], "합치기 · 올리기에 옛 말 없음");
    mine.write(null, merged.merged);
    const kept = JSON.parse(local.getItem(`${talk.talkKey(null)}:hidden-backup`)!) as { owner: string; messages: Array<{ id: string }> };
    assert.deepEqual(kept.messages.map((message) => message.id), ["d-old", "d-new"], "덮기 전 대화 사본이 백업 열쇠에");
    assert.equal(kept.owner, who, "보관본에도 주인이 그대로 적혀 있다");
    assert.deepEqual((JSON.parse(local.getItem(talk.talkKey(null))!) as { messages: Array<{ id: string }> }).messages.map((message) => message.id), ["d-new"], "덮은 사본에는 숨긴 말이 없다");
    // 되돌림 — 서버가 기준 없이 답하면 기기도 기준을 지운다
    gate.rememberHiddenBefore(undefined);
    assert.equal(gate.deviceHiddenBefore(), null);
  });

  await rule("R5 기기 — 주인 표시 없이 남은 옛 대화 사본(기기 계정 표식 = 지금 계정)도 같다: 숨길 말이 있으면 덮기 전에 그 사본 그대로 보관본에 남긴다 · 이어받지 못하는 옛 사본은 보관본이 되지 않는다", async () => {
    // (위 칸은 주인이 적힌 사본만 심는다 — 주인을 적기 전 화면이 남긴 사본은 말 목록만 있고, 여는 때의 기기 계정 표식이 지금 계정일 때만 이어받는다: lib/talk/device-owner.ts)
    const talk = await import("../lib/talk/storage");
    const MARK = (JSON.parse(read("lib/client/device-keys.json")) as { accountMark: string }).accountMark;
    const who = "account-hidden-before-old-copy", key = talk.talkKey("plan-old-copy"), backup = `${key}:hidden-backup`;
    const said = (id: string, at: string) => ({ id, role: "user" as const, text: id, at: Date.parse(at) });
    const raw = JSON.stringify([said("o-old", OLD), said("o-new", NEW)]);
    const copy = () => JSON.parse(localStorage.getItem(key)!) as { owner?: string; messages: Array<{ id: string }> };
    gate.rememberHiddenBefore(cut.toISOString());
    try {
      localStorage.setItem(MARK, who); localStorage.setItem(key, raw);
      const mine = talk.openTalkDevice(who)!;
      assert.deepEqual(mine.read("plan-old-copy").map((message) => message.id), ["o-new"], "쓰던 계정의 옛 사본은 이어받되 기준 전 말은 보이지 않는다");
      assert.equal(localStorage.getItem(backup), null, "읽기만 해서는 보관본을 만들지 않는다");
      mine.write("plan-old-copy", mine.read("plan-old-copy"));
      assert.equal(localStorage.getItem(backup), raw, "덮기 전 옛 사본이 숨긴 말까지 그대로 보관본에 남는다");
      assert.deepEqual([copy().owner, copy().messages.map((message) => message.id)], [who, ["o-new"]], "덮은 사본에는 주인이 적히고 숨긴 말이 없다");
      // 보관본은 한 번만 — 그 뒤에 적어도 처음 남긴 것을 덮지 않는다
      mine.write("plan-old-copy", [...mine.read("plan-old-copy"), said("o-next", NEW)]);
      assert.equal(localStorage.getItem(backup), raw, "뒤에 적을 때 보관본을 덮었다");
      assert.deepEqual(talk.openTalkDevice(who)!.read("plan-old-copy").map((message) => message.id), ["o-new", "o-next"]);
      // 견줌 — 기기 계정 표식이 다른 계정 · 없음이면 옛 사본은 이어받지 않는다: 읽히지 않고, 적을 때 지금 계정의 보관본으로 남지도 않는다
      for (const mark of ["account-someone-else", null]) {
        localStorage.removeItem(backup); localStorage.setItem(key, raw);
        if (mark) localStorage.setItem(MARK, mark); else localStorage.removeItem(MARK);
        const other = talk.openTalkDevice(who)!;
        other.write("plan-old-copy", [said("mine-new", NEW)]);
        assert.equal(localStorage.getItem(backup), null, `기기 표식 ${mark ?? "없음"}: 이어받지 못하는 옛 사본이 지금 계정의 보관본이 됐다`);
        assert.deepEqual(copy().messages.map((message) => message.id), ["mine-new"], `기기 표식 ${mark ?? "없음"}: 이어받지 못하는 옛 사본의 말이 남았다`);
      }
    } finally {
      for (const name of [MARK, key, backup]) localStorage.removeItem(name);
      gate.rememberHiddenBefore(undefined);
    }
  });

  await rule("R6 결제 그대로 — 결제 · 환불 · 주문 내역 길은 숨김 관문을 지나지 않는다", () => {
    for (const path of ["app/api/auth/payments/route.ts", "lib/payments/plan-orders.ts", "app/api/plan/refund/route.ts"]) {
      const text = read(path);
      assert.doesNotMatch(text, /hidden-before|hiddenBefore|HIDE_BEFORE/, `${path} 는 숨김과 무관`);
    }
    assert.doesNotMatch(read("lib/payments/plan-orders.ts"), /loadPlanState/, "결제 내역 목록은 사업 숨김에 따라 줄지 않는다");
  });

  await rule("R7 끄면 무변화 — 기준이 없으면 결과가 지금과 같다(hiddenBefore 칸도 없다)", async () => {
    delete process.env.HIDE_BEFORE;
    assert.equal(gate.hiddenBefore({}), null);
    assert.equal(gate.hiddenBefore({ HIDE_BEFORE: "" }), null);
    assert.equal(gate.hiddenBefore({ HIDE_BEFORE: "아님" }), null, "날짜가 아니면 꺼짐");
    const state = { business: business("x"), plans: [plan("a", OLD)], activePlanId: "a" };
    assert.equal(gate.visiblePlanState(state, null, business("")), state, "같은 물건 그대로");
    const history = new TalkHistory(talkStore, {});
    const got = await history.read(owner, null);
    assert.equal("hiddenBefore" in got!, false);
    assert.equal("hiddenBefore" in (await history.page(owner, null, {}))!, false);
    const memory = new MemoryTalkMemoryStore(), files = new MemoryArtifactStore();
    assert.equal(hideOldMemories(memory, null), memory);
    assert.equal(hideOldArtifacts(files, null), files);
    assert.equal(talkHistoryServer({ TALK_HISTORY_ENABLED: "1" })!.hideBefore, null);
    for (const path of ["scripts/preview/env.sh", "wrangler.staging.jsonc", ".env.example", ".env.production"]) assert.doesNotMatch(read(path), /HIDE_BEFORE/, `${path} — 미리보기 · 시험 환경은 기본 꺼짐`);
    assert.match(read("wrangler.jsonc"), /"HIDE_BEFORE": "2026-12-06T13:00:00\+09:00"/, "운영은 배포만으로 켜진다(값을 지우면 원래대로)");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nall hidden-before rules passed");
}
main().catch((error) => { console.error(error); process.exit(1); });
