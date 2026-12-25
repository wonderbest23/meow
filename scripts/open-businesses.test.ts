import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentIdentity } from "../lib/agent/remote/service";
import { SHOWCASE_BUSINESSES } from "../lib/explore/showcase-data";
import { EXPLORE_PEOPLE_HASH, exploreCleanHash, exploreViewOf } from "../lib/explore/tasks";
import { listOpen, readOpen, reportOpen, writeOpen, type OpenDeps } from "../lib/open/open-businesses";
import { memoryOpenStore, supabaseOpenStore, type OpenStore } from "../lib/open/open-store";
import { isOpenDraft, OPEN_BUSINESSES_ENV, OPEN_DRAFT_KEY, OPEN_LIMITS, OPEN_LIST_HREF, OPEN_TALK_HREF, openBusinessesOn, openDraft, readFrom, readHidden, sampleFrom, type OpenBusinessView } from "../lib/open/open-config";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";
import { takeTalkOpen } from "../lib/talk/explore-start";

/*
 * 사람들 사업(lib/open) — 2026-12-25 사장님 "사람들끼리 사업공유하고 개선도 쉽게". 이 시험이 지키는 일반 규칙
 *   가 꺼져 있으면 없다 — 보기 · 쓰기 · 신고가 모두 404(표를 부르지도 않는다)
 *   나 계정을 가리키는 값이 나가지 않는다 — 어느 답에도 ownerHash · 신고한 계정 표시가 없다
 *   다 연락처 · 링크 · 투자 모집 글은 받지 않는다(막을 글 · 지날 글의 표는 scripts/open-text.test.ts)
 *   라 올린 사람만 고치고 내린다 · 남에게는 '없는 사업'과 같은 답 · 하루 한도와 열 개
 *   마 고칠 점 — 남이 적고 올린 사람이 반영 · 숨김. 숨긴 제안은 올린 사람(다시 보이게)과 적은 사람에게만 보인다 · 내 사업에 스스로 적어 수를 올리지 못한다
 *   바 신고 — 서로 다른 계정 셋이면 가려진다 — 올린 사람은 까닭을 보고 내릴 수 있고, 운영자만 되돌린다(되돌린 뒤에는 새 신고만 센다). 같은 계정이 여러 번 · 로그인 전 · 내가 내 글을 신고해서는 내려가지 않는다
 *   사 가져와서 고치기 — 초안은 이 기기에만 · 주소의 글은 쓰지 않는다 · 보내지 않는다
 *   아 새 표 — 준비 점검 · 탈퇴 지우기 · 잠금(RLS)이 함께 있다
 *   자 신고는 글을 따라간다 — 고치기 · 반영과 겹쳐도, 셋이 한꺼번에 눌러도, 내렸다가 다시 올려도 사라지지 않는다. 남기는 것은 글이 아니라 같은 글인지 알아볼 표시뿐이고, 신고가 없던 글은 아무것도 남기지 않는다
 *   차 저장은 바꾼 칸만 — 줄을 통째로 덮어쓰지 않는다(운영 DB 로 보내는 말까지)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const who = (name: string) => ({ ownerHash: `hash-of-${name}`, userId: name }) as unknown as AgentIdentity;
const A = who("a"), B = who("b"), C = who("c"), D = who("d"), OP = who("op");
const setup = (on = true) => {
  const store = memoryOpenStore();
  let tick = 0, serial = 0, calls = 0, days = 0;
  const counts = new Map<string, number>();
  const deps: OpenDeps = {
    env: on ? { [OPEN_BUSINESSES_ENV]: "1" } : {}, previewCookie: async () => false, store: () => { calls++; return store; },
    admit: async (kind, owner, limit) => { const key = `${kind}:${owner}`, next = (counts.get(key) ?? 0) + 1; counts.set(key, next); return next <= limit; },
    now: () => new Date(Date.UTC(2026, 11, 25, 0, 0, ++tick) + days * 86_400_000), operator: (identity) => identity.ownerHash === "hash-of-op", newId: () => `a${"bcdefghijk"[Math.floor(++serial / 10)]}${"abcdefghjk"[serial % 10]}aaaaaaa`,
  };
  return { deps, store, calls: () => calls, counts, nextDay: () => { days++; } };
};
const good = { op: "share", name: "저녁 반찬 배달", category: "food", stage: "open", region: "부산", line: "동네 1인 가구에 저녁 반찬을 배달해요", costBand: "under5m", learned: "세 가지로 줄이니 버리는 것이 없어졌어요.", from: null, agree: true };
let nth = 0;
/** 저마다 다른 글로 — 같은 계정이 같은 글을 두 번 올리면 받지 않는다 */
const fresh = () => ({ line: `${good.line} ${++nth}호점`, learned: `${good.learned} ${nth}` });
const share = async (identity: AgentIdentity, deps: OpenDeps, more: Record<string, unknown> = {}) => { const result = await writeOpen(identity, { ...good, ...fresh(), ...more }, deps); assert.equal(result.status, 200, JSON.stringify(result.body)); return (result.body as { id: string }).id; };
const codeOf = (result: { body: unknown }) => (result.body as { error?: { code: string } }).error?.code;
const list = async (identity: AgentIdentity | null, deps: OpenDeps) => ((await listOpen(identity, deps)).body as { businesses: OpenBusinessView[] }).businesses;

(async () => {
  /* 가 */
  assert.equal(openBusinessesOn({ env: {} }), false); assert.equal(openBusinessesOn({ env: { [OPEN_BUSINESSES_ENV]: "true" } }), false); assert.equal(openBusinessesOn({ env: { [OPEN_BUSINESSES_ENV]: "1" } }), true);
  const off = setup(false);
  for (const result of [await listOpen(A, off.deps), await readOpen(A, "abcabcabca", off.deps), await writeOpen(A, good, off.deps)]) assert.equal(result.status, 404);
  assert.equal(await reportOpen("business", "abcabcabca", "x", off.deps), null);
  assert.equal(off.calls(), 0, "꺼져 있는데 표를 불렀다");

  /* 나 · 라 */
  const s = setup(), { deps } = s;
  assert.equal((await writeOpen(null, good, deps)).status, 401, "로그인 전에는 올리지 못한다");
  const id = await share(A, deps);
  const seen = [await listOpen(null, deps), await listOpen(B, deps), await readOpen(B, id, deps), await readOpen(A, id, deps)];
  for (const result of seen) { assert.equal(result.status, 200); assert.doesNotMatch(JSON.stringify(result.body), /hash-of|owner|reporter/i, "계정을 가리키는 값이 나갔다"); }
  assert.equal((await list(A, deps))[0].mine, true); assert.equal((await list(B, deps))[0].mine, false); assert.equal((await list(null, deps))[0].mine, false);
  for (const op of ["edit", "close", "mark"]) assert.deepEqual([(await writeOpen(B, { ...good, op, id }, deps)).status, codeOf(await writeOpen(B, { ...good, op, id }, deps))], [404, "OPEN_MISSING"], `남이 ${op} 했다`);
  assert.equal((await writeOpen(A, { ...good, op: "edit", id, name: "새 이름" }, deps)).status, 200); assert.equal((await list(A, deps))[0].name, "새 이름");
  for (const [more, code] of [[{ name: " " }, "OPEN_NAME"], [{ line: "" }, "OPEN_LINE"], [{ region: "부산 해운대구 우동" }, "OPEN_PICK"], [{ category: "없는 업종" }, "OPEN_PICK"], [{ agree: false }, "OPEN_AGREE"], [{ name: "가".repeat(OPEN_LIMITS.name + 1) }, "OPEN_NAME"]] as const) assert.equal(codeOf(await writeOpen(A, { ...good, ...more }, deps)), code, JSON.stringify(more));
  assert.equal(await share(B, deps, { name: "숨은\u202e글자\n줄" }).then(async (made) => (await list(B, deps)).find((item) => item.id === made)!.name), "숨은글자 줄", "숨은 방향 글자 · 줄바꿈을 지운다");
  const many = setup(); many.deps.admit = async () => true;
  for (let i = 0; i < OPEN_LIMITS.perAccount; i++) await share(A, many.deps);
  assert.equal(codeOf(await writeOpen(A, { ...good, ...fresh() }, many.deps)), "OPEN_MANY");
  const daily = setup(); for (let i = 0; i < OPEN_LIMITS.sharesPerDay; i++) await share(A, daily.deps);
  assert.equal((await writeOpen(A, { ...good, ...fresh() }, daily.deps)).status, 429);

  /* 다 */
  assert.equal(codeOf(await writeOpen(B, { ...good, line: "０１０-１２３４-５６７８" }, deps)), "OPEN_CONTACT"); assert.equal(codeOf(await writeOpen(B, { ...good, learned: "투자 받고 싶어요" }, deps)), "OPEN_MONEY");
  assert.equal(codeOf(await writeOpen(A, { ...good, op: "edit", id, name: "evil.ai" }, deps)), "OPEN_CONTACT", "고칠 때는 거르지 않는다");

  /* 시작한 곳 — 표에 있는 예시 · 열린 사업만 잇는다 */
  const sample = SHOWCASE_BUSINESSES[0];
  const fromSample = await share(C, deps, { from: sampleFrom(sample.id) }), fromPerson = await share(D, deps, { from: id }), fake = await share(D, deps, { from: "sample:없는사업" });
  const rows = await list(null, deps), row = (key: string) => rows.find((item) => item.id === key)!;
  assert.deepEqual(row(fromSample).from, { id: sampleFrom(sample.id), name: sample.name }); assert.deepEqual(row(fromPerson).from, { id, name: "새 이름" }); assert.equal(row(fake).from, null);
  assert.equal(row(id).started, 1);

  /* 마 */
  const suggestion = ((await writeOpen(B, { op: "suggest", id, text: "요일마다 메뉴를 바꿔 보세요" }, deps)).body as { id: string }).id;
  assert.equal((await writeOpen(null, { op: "suggest", id, text: "글" }, deps)).status, 401); assert.equal(codeOf(await writeOpen(B, { op: "suggest", id, text: "문의 010-1234-5678" }, deps)), "OPEN_CONTACT");
  const suggestions = async (identity: AgentIdentity | null) => { const body = (await readOpen(identity, id, deps)).body; assert.ok("business" in body); return body.suggestions; };
  assert.deepEqual((await suggestions(B)).map((item) => [item.state, item.mine]), [["new", true]]);
  assert.equal(codeOf(await writeOpen(A, { op: "suggest", id, text: "내가 적은 제안" }, deps)), "OPEN_OWN", "내 사업에 스스로 적었다");
  const first = (await list(null, deps))[0].id;
  assert.equal((await writeOpen(A, { ...good, op: "edit", id, name: "새 이름" }, deps)).status, 200); assert.equal((await list(null, deps))[0].id, first, "같은 날 자꾸 고쳐 맨 위로 올라갔다");
  s.nextDay();
  assert.equal((await writeOpen(A, { op: "mark", id, suggestion, state: "used" }, deps)).status, 200); assert.equal((await list(null, deps))[0].id, id, "반영하면 목록에서 위로"); assert.equal((await list(null, deps))[0].used, 1);
  assert.equal((await writeOpen(D, { op: "mark", id: fromPerson, suggestion, state: "hidden" }, deps)).status, 404, "다른 사업의 제안을 건드렸다");
  await writeOpen(A, { op: "mark", id, suggestion, state: "hidden" }, deps);
  assert.deepEqual([(await suggestions(A)).map((item) => item.state), (await suggestions(C)).length, (await suggestions(B)).length], [["hidden"], 0, 1]);
  await writeOpen(A, { op: "mark", id, suggestion, state: "new" }, deps); assert.equal((await suggestions(C)).length, 1, "숨긴 제안을 다시 보이게 하지 못했다");
  const edits = setup(), mineId = await share(A, edits.deps); for (let i = 0; i < OPEN_LIMITS.editsPerDay; i++) assert.equal((await writeOpen(A, { ...good, op: "edit", id: mineId }, edits.deps)).status, 200);
  assert.equal((await writeOpen(A, { ...good, op: "edit", id: mineId }, edits.deps)).status, 429, "고치기에 하루 한도가 없다");

  /* 바 */
  assert.deepEqual(await reportOpen("business", id, null, deps), { label: "새 이름", held: false });
  for (const reporter of ["r1", "r1", "r1", "r2", A.ownerHash]) assert.equal((await reportOpen("business", id, reporter, deps))?.held, false);
  assert.doesNotMatch(JSON.stringify((await s.store.get(id))!.reporters), /r1|r2/, "신고한 계정이 그대로 남았다");
  assert.equal((await reportOpen("business", id, "r3", deps))?.held, true);
  const heldFor = async (identity: AgentIdentity | null) => { const body = (await readOpen(identity, id, deps)).body; return "business" in body ? body.business.held : null; };
  assert.deepEqual([await heldFor(A), await heldFor(B), await heldFor(null), await heldFor(OP)], [true, null, null, true], "가려진 사업은 올린 사람과 운영자만 본다");
  for (const identity of [null, B]) assert.ok(!(await list(identity, deps)).some((item) => item.id === id)); assert.equal((await list(A, deps))[0].held, true, "올린 사람이 가려진 것을 모른다");
  for (const identity of [B, null]) assert.ok((await writeOpen(identity, { ...good, op: "edit", id }, deps)).status >= 400);
  assert.equal((await writeOpen(A, { ...good, op: "edit", id }, deps)).status, 404, "가려진 글을 고쳤다");
  assert.equal((await list(null, deps)).find((item) => item.id === fromPerson)!.from, null, "내려간 사업으로 이어진다");
  for (const identity of [A, B]) assert.equal((await writeOpen(identity, { op: "restore", id }, deps)).status, 404, "운영자가 아닌데 되돌렸다");
  assert.equal((await writeOpen(OP, { op: "restore", id }, deps)).status, 200); assert.equal(await heldFor(null), false);
  assert.equal((await reportOpen("business", id, "r1", deps))?.held, false); assert.equal((await reportOpen("business", id, "r4", deps))?.held, false, "이미 본 신고를 다시 셌다");
  assert.equal((await writeOpen(OP, { op: "close", id }, deps)).status, 404, "가려지지 않은 남의 사업을 운영자가 지웠다");
  for (const reporter of ["r1", "r2", "r3"]) await reportOpen("suggestion", suggestion, reporter, deps);
  assert.deepEqual([(await suggestions(A)).length, (await suggestions(C)).length, (await suggestions(OP)).map((item) => item.state)], [0, 0, ["held"]]);
  assert.equal((await writeOpen(OP, { op: "restore", id, suggestion }, deps)).status, 200); assert.equal((await suggestions(C)).length, 1);
  assert.equal(await reportOpen("business", "../etc", "r1", deps), null);

  /* 자 — 신고는 글을 따라간다 */
  const reports = async (deps: OpenDeps, kind: "business" | "suggestion", ref: string, names: readonly string[]) => { for (const name of names) await reportOpen(kind, ref, name, deps); };
  /** 읽은 다음 쓰기 전에 끼어든다 — 고치기 · 반영이 도는 사이 신고 셋이 들어온 때 */
  const between = (deps: OpenDeps, store: OpenStore, on: "get" | "suggestion", run: () => Promise<void>): OpenDeps => {
    let done = false;
    return { ...deps, store: () => ({ ...store, [on]: async (id: string) => { const row = await store[on](id); if (!done) { done = true; await run(); } return row; } }) };
  };
  for (const op of ["edit", "mark"] as const) {
    const race = setup(), target = await share(A, race.deps), note = ((await writeOpen(B, { op: "suggest", id: target, text: "간판을 바꿔 보세요" }, race.deps)).body as { id: string }).id;
    await writeOpen(A, op === "edit" ? { ...good, op, id: target, name: "고친 이름" } : { op, id: target, suggestion: note, state: "used" }, between(race.deps, race.store, "get", () => reports(race.deps, "business", target, ["r1", "r2", "r3"])));
    assert.equal((await race.store.get(target))!.state, "held", `${op} 가 가려진 사업을 되살렸다`); assert.equal((await race.store.get(target))!.reporters.length, 3);
  }
  const markRace = setup(), raced = await share(A, markRace.deps), racedNote = ((await writeOpen(B, { op: "suggest", id: raced, text: "간판을 바꿔 보세요" }, markRace.deps)).body as { id: string }).id;
  await writeOpen(A, { op: "mark", id: raced, suggestion: racedNote, state: "used" }, between(markRace.deps, markRace.store, "suggestion", () => reports(markRace.deps, "suggestion", racedNote, ["r1", "r2", "r3"])));
  assert.equal((await markRace.store.suggestion(racedNote))!.held, true, "반영이 가려진 고칠 점을 되살렸다");
  const crowd = setup(), crowded = await share(A, crowd.deps);
  const answers = await Promise.all(["r1", "r2", "r3"].map((name) => reportOpen("business", crowded, name, crowd.deps)));
  assert.deepEqual([(await crowd.store.get(crowded))!.state, (await crowd.store.get(crowded))!.reporters.length], ["held", 3], "한꺼번에 들어온 신고가 서로 지웠다"); assert.ok(answers.every((answer) => answer?.label === good.name), "겹친 신고에 '없는 글'이라고 답했다");

  const again = setup(), text = { ...good, line: "하루 만에 두 배로 불려 드리는 모임이에요", learned: "" };
  const sent = async (identity: AgentIdentity, more: Record<string, unknown>) => writeOpen(identity, { ...text, ...more }, again.deps);
  const bad = ((await sent(A, {})).body as { id: string }).id; await reports(again.deps, "business", bad, ["r1", "r2", "r3"]);
  assert.equal(codeOf(await sent(A, { name: "다른 이름" })), "OPEN_HELD", "가려진 글을 그대로 한 번 더 올렸다");
  const other = await share(A, again.deps); assert.equal(codeOf(await sent(A, { op: "edit", id: other })), "OPEN_HELD", "멀쩡한 사업을 가려진 글로 고쳤다");
  assert.equal((await sent(B, {})).status, 200, "다른 사람이 가져다 고친 글까지 막았다");
  assert.equal((await writeOpen(A, { op: "close", id: bad }, again.deps)).status, 200); assert.equal(await again.store.get(bad), null);
  assert.doesNotMatch(JSON.stringify(await again.store.closed(A.ownerHash)), /불려|저녁 반찬|r1/, "내린 글이나 신고한 계정이 그대로 남았다");
  assert.equal(codeOf(await sent(A, { op: "edit", id: other })), "OPEN_HELD", "내린 글로 고쳐 신고를 떼어 냈다");
  const back = await sent(A, { name: "이름만 바꿈", region: "서울", line: "하루 만에, 두 배로  불려 드리는 모임이에요!" });
  assert.equal(back.status, 200); assert.equal((back.body as { id: string }).id, bad); assert.equal((await again.store.get(bad))!.state, "held", "내렸다가 다시 올려 신고가 0 이 됐다"); assert.ok(!(await list(null, again.deps)).some((item) => item.id === bad));
  assert.equal((await again.store.closed(A.ownerHash)).length, 0, "다시 올린 뒤에도 내린 표시가 남았다");
  assert.equal((await writeOpen(OP, { op: "close", id: bad }, again.deps)).status, 200); assert.equal(codeOf(await sent(A, {})), "OPEN_REMOVED", "운영팀이 지운 글이 다시 올라왔다");

  // 내리는 사이 신고가 하나 더 들어와도 그 신고까지 이어진다 · 내리다 만 표시가 남아도 막히지 않는다 · 두 번 눌러도 하나만 올라간다
  const late = setup(), leaving = await share(A, late.deps, { line: text.line }); await reports(late.deps, "business", leaving, ["r1"]);
  assert.equal((await writeOpen(A, { op: "close", id: leaving }, between(late.deps, late.store, "get", () => reports(late.deps, "business", leaving, ["r2"])))).status, 200);
  assert.equal(codeOf(await writeOpen(A, { ...good, op: "edit", id: await share(A, late.deps), line: text.line }, late.deps)), "OPEN_AGAIN", "가려진 적 없는 글을 확인 중이라고 말했다");
  const taps = await Promise.all([1, 2].map(() => writeOpen(A, { ...good, line: text.line }, late.deps))); assert.deepEqual(taps.map((tap) => tap.status).sort(), [200, 409], "두 번 누르니 서버 오류가 났다");
  assert.equal((await late.store.get(leaving))!.reporters.length, 2, "내리는 사이 들어온 신고가 사라졌다");
  const stuck = setup(), live = await share(A, stuck.deps, { line: text.line }); await reports(stuck.deps, "business", live, ["r1"]);
  await writeOpen(A, { op: "close", id: live }, { ...stuck.deps, store: () => ({ ...stuck.store, remove: async () => { throw new Error("끊김"); } }) }).catch(() => null);
  assert.equal((await stuck.store.closed(A.ownerHash)).length, 1); assert.equal((await writeOpen(A, { ...good, ...fresh(), op: "edit", id: live }, stuck.deps)).status, 200);
  assert.equal((await writeOpen(A, { ...good, line: text.line }, stuck.deps)).status, 200, "내리다 만 표시 때문에 올리지 못했다");

  const two = setup(), warned = await share(A, two.deps, { line: text.line }); await reports(two.deps, "business", warned, ["r1", "r2"]);
  await writeOpen(A, { op: "close", id: warned }, two.deps); assert.equal(await share(A, two.deps, { line: text.line }), warned);
  await reports(two.deps, "business", warned, ["r1"]); assert.deepEqual([(await two.store.get(warned))!.state, (await two.store.get(warned))!.reporters.length], ["open", 2], "같은 계정의 신고를 두 번 셌거나 앞의 신고를 잊었다");
  await reports(two.deps, "business", warned, ["r3"]); assert.equal((await two.store.get(warned))!.state, "held", "다시 올린 뒤 앞의 신고를 잊었다");
  await writeOpen(OP, { op: "restore", id: warned }, two.deps); await writeOpen(A, { op: "close", id: warned }, two.deps); assert.equal(await share(A, two.deps, { line: text.line }), warned);
  assert.equal((await reportOpen("business", warned, "r4", two.deps))?.held, false, "운영팀이 괜찮다고 본 신고를 다시 셌다");
  const clean = await share(A, two.deps); await writeOpen(A, { op: "close", id: clean }, two.deps); assert.deepEqual((await two.store.closed(A.ownerHash)).map((item) => item.id), [], "신고가 없던 글을 내렸는데 표시가 남았다");
  assert.equal(codeOf(await writeOpen(A, { ...good, line: text.line }, two.deps)), "OPEN_SAME", "같은 글이 두 번 올라갔다");

  const notes = setup(), shop = await share(A, notes.deps), say = (text: string) => writeOpen(B, { op: "suggest", id: shop, text }, notes.deps);
  const usedNote = ((await say("점심 세트를 만들어 보세요")).body as { id: string }).id;
  await writeOpen(A, { op: "mark", id: shop, suggestion: usedNote, state: "used" }, notes.deps); assert.equal(codeOf(await say("점심 세트를 만들어 보세요!")), "OPEN_SAME");
  await reports(notes.deps, "suggestion", usedNote, ["r1", "r2", "r3"]); assert.equal(codeOf(await say("점심 세트를  만들어 보세요")), "OPEN_HELD", "가려진 고칠 점을 다시 적었다");
  assert.equal((await list(null, notes.deps))[0].used, 0, "가려진 고칠 점을 반영한 수로 셌다");
  await writeOpen(OP, { op: "restore", id: shop, suggestion: usedNote }, notes.deps); assert.equal((await notes.store.suggestion(usedNote))!.state, "used", "되돌리니 반영한 표시가 사라졌다"); assert.equal((await list(null, notes.deps))[0].used, 1);
  for (let i = 1; i < OPEN_LIMITS.marksPerDay; i++) assert.equal((await writeOpen(A, { op: "mark", id: shop, suggestion: usedNote, state: i % 2 ? "new" : "used" }, notes.deps)).status, 200);
  assert.equal((await writeOpen(A, { op: "mark", id: shop, suggestion: usedNote, state: "used" }, notes.deps)).status, 429, "반영에 하루 한도가 없다");

  /* 차 — 운영 DB 로 보내는 말: 고치기는 고친 칸만, 가려지지 않은 줄에만 */
  const asked: Array<{ table: string; verb: string; value?: Record<string, unknown>; where: string[] }> = [];
  const fakeDb = { from: (table: string) => {
    const ask = { table, verb: "", value: undefined as Record<string, unknown> | undefined, where: [] as string[] }; asked.push(ask);
    const chain: Record<string, unknown> = { then: (done: (value: unknown) => void) => done({ data: [{ id: "x" }], error: null }) };
    for (const verb of ["insert", "update", "upsert", "delete", "select"]) chain[verb] = (value: Record<string, unknown>) => { if (!ask.verb) { ask.verb = verb; ask.value = value; } return chain; };
    for (const test of ["eq", "neq", "in"]) chain[test] = (key: string, value: unknown) => { ask.where.push(`${key} ${test} ${String(value)}`); return chain; };
    for (const pass of ["order", "limit", "maybeSingle"]) chain[pass] = () => chain;
    return chain;
  } };
  const real = supabaseOpenStore(fakeDb);
  // 같은 글이 이미 있다는 DB 의 답(23505)은 오류가 아니라 '이미 있다' · 다른 오류는 그대로 오류
  const refusing = (code: string) => supabaseOpenStore({ from: () => ({ insert: async () => ({ data: null, error: { code, message: "x" } }) }) }), line = { id: "a" } as Parameters<OpenStore["add"]>[0];
  assert.equal(await refusing("23505").add(line), false); await assert.rejects(refusing("23514").add(line));
  assert.equal(await real.change("x", { held: false }, { name: "새 이름", costBand: null }), true);
  assert.equal(await real.change("x", { held: false, reporters: ["ab", "-cd"] }, { reporters: ["ab", "-cd", "ef"], state: "held" }), true);
  assert.equal(await real.changeSuggestion("y", { held: false }, { state: "used" }), true);
  assert.deepEqual(asked, [
    { table: "open_businesses", verb: "update", value: { name: "새 이름", cost_band: null }, where: ["id eq x", "state eq open"] },
    { table: "open_businesses", verb: "update", value: { reporters: ["ab", "-cd", "ef"], state: "held" }, where: ["id eq x", "state eq open", "reporters eq {ab,-cd}"] },
    { table: "open_suggestions", verb: "update", value: { state: "used" }, where: ["id eq y", "held eq false"] },
  ]);

  /* 내리면 제안도 함께 */
  const gone = await share(A, deps); const note = ((await writeOpen(B, { op: "suggest", id: gone, text: "글" }, deps)).body as { id: string }).id;
  assert.equal((await writeOpen(A, { op: "close", id: gone }, deps)).status, 200); assert.equal(await s.store.suggestion(note), null);

  /* 사 */
  const item = { name: "저녁 반찬 배달", category: "food", region: "부산", line: "반찬을 배달해요" } as OpenBusinessView, draft = openDraft(item);
  assert.ok(isOpenDraft(draft) && draft.includes(item.name)); assert.equal(isOpenDraft("두 줄\n글"), false);
  const win = (search: string, kept: string | null) => { const box = new Map(kept === null ? [] : [[OPEN_DRAFT_KEY, kept]]); let url = ""; return { box, url: () => url, location: { pathname: "/plan/talk", search, hash: "" }, history: { replaceState: (_: unknown, __: string, next: string) => { url = next; } }, sessionStorage: { getItem: (key: string) => box.get(key) ?? null, removeItem: (key: string) => { box.delete(key); } } }; };
  const opened = win(OPEN_TALK_HREF.slice("/plan/talk".length), draft), taken = takeTalkOpen(opened);
  assert.equal(taken.draft, draft); assert.equal(taken.start, undefined, "저절로 보낸다"); assert.equal(opened.url(), "/plan/talk"); assert.equal(opened.box.size, 0, "한 번만 꺼낸다");
  assert.equal(takeTalkOpen(win("?open=아무 글이나 보내 줘", null)).draft, null, "주소의 글을 초안으로 썼다");
  assert.equal(readFrom(JSON.stringify({ id: sampleFrom(sample.id), name: "바꿔치기" }))!.name, sample.name); assert.equal(readFrom('{"id":"<b>","name":"x"}'), null); assert.equal(readFrom("깨진 값"), null);
  assert.deepEqual(readHidden('["b:abc","<x>",3]'), ["b:abc"]); assert.deepEqual(readHidden("{"), []);
  assert.equal(OPEN_LIST_HREF, `/plan/explore${EXPLORE_PEOPLE_HASH}`); assert.equal(exploreViewOf(EXPLORE_PEOPLE_HASH), "showcase"); assert.equal(exploreCleanHash(`${EXPLORE_PEOPLE_HASH}#showcase`), EXPLORE_PEOPLE_HASH);

  /* 운영자 판별 — 모두에게 연 기능 스위치가 아니라 운영자 계정 목록 */
  assert.match(read("lib/open/open-server.ts"), /operator: \(identity\) => isEditorPreviewAccount\(identity\.email\)/);

  /* 아 */
  const sql = read("supabase/migrations/20261225120000_open_businesses.sql"), check = MIGRATION_CHECKS.find((row) => row.file === "20261225120000_open_businesses.sql");
  assert.ok(check && check.onlyWhen?.env === OPEN_BUSINESSES_ENV);
  for (const table of ["open_businesses", "open_suggestions", "open_closed"]) {
    assert.ok(check.tables?.includes(table), `준비 점검이 ${table} 를 보지 않는다`);
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`)); assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(read("lib/account-delete.ts"), new RegExp(`optionalDelete\\("${table}", "owner_hash", ownerHash\\)`), `탈퇴할 때 ${table} 를 지우지 않는다`);
  }
  assert.match(sql, /create unique index if not exists open_businesses_same_text on public\.open_businesses \(owner_hash, name, line, learned\)/, "두 번 누르면 같은 글이 두 줄 생긴다");
  // 앞 꼴의 표가 있는 DB(시험용)에서도 새 칸이 생긴다 — 있는 표는 create table 이 건너뛴다
  assert.match(sql, /alter table public\.open_suggestions add column if not exists held boolean not null default false/); assert.match(sql, /drop constraint if exists open_suggestions_state;/);
  assert.match(sql, /revoke all on public\.open_businesses, public\.open_suggestions, public\.open_closed from public, anon, authenticated/);
  // 올리기 화면은 사람 이름 · 연락처 칸을 두지 않고, 모든 화면이 서버 판단만 믿는다
  assert.doesNotMatch(read("app/plan/explore/open/new/OpenForm.tsx"), /type="(?:tel|email|url)"/);
  console.log("open-businesses ok");
})().catch((error) => { console.error(error); process.exit(1); });
