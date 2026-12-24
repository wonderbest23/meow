import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentIdentity } from "../lib/agent/remote/service";
import { SHOWCASE_BUSINESSES } from "../lib/explore/showcase-data";
import { EXPLORE_PEOPLE_HASH, exploreCleanHash, exploreViewOf } from "../lib/explore/tasks";
import { listOpen, memoryOpenStore, openTextProblem, readOpen, reportOpen, writeOpen, type OpenDeps } from "../lib/open/open-businesses";
import { isOpenDraft, OPEN_BUSINESSES_ENV, OPEN_DRAFT_KEY, OPEN_LIMITS, OPEN_LIST_HREF, OPEN_TALK_HREF, openBusinessesOn, openDraft, readFrom, readHidden, sampleFrom, type OpenBusinessView } from "../lib/open/open-config";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";
import { takeTalkOpen } from "../lib/talk/explore-start";

/*
 * 사람들 사업(lib/open) — 2026-12-25 사장님 "사람들끼리 사업공유하고 개선도 쉽게". 이 시험이 지키는 일반 규칙
 *   가 꺼져 있으면 없다 — 보기 · 쓰기 · 신고가 모두 404(표를 부르지도 않는다)
 *   나 계정을 가리키는 값이 나가지 않는다 — 어느 답에도 ownerHash · 신고한 계정 표시가 없다
 *   다 연락처 · 링크 · 투자 모집 글은 받지 않고, 보통 창업 이야기(금액 · 날짜 · '투자금 500만 원 들었어요')는 막지 않는다
 *   라 올린 사람만 고치고 내린다 · 남에게는 '없는 사업'과 같은 답 · 하루 한도와 열 개
 *   마 고칠 점 — 남이 적고 올린 사람이 반영 · 숨김. 숨긴 제안은 적은 사람에게만 보인다
 *   바 신고 — 서로 다른 계정 셋이면 내려간다. 같은 계정이 여러 번 · 로그인 전 · 내가 내 글을 신고해서는 내려가지 않는다
 *   사 가져와서 고치기 — 초안은 이 기기에만 · 주소의 글은 쓰지 않는다 · 보내지 않는다
 *   아 새 표 — 준비 점검 · 탈퇴 지우기 · 잠금(RLS)이 함께 있다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const who = (name: string) => ({ ownerHash: `hash-of-${name}`, userId: name }) as unknown as AgentIdentity;
const A = who("a"), B = who("b"), C = who("c"), D = who("d");
const setup = (on = true) => {
  const store = memoryOpenStore();
  let tick = 0, serial = 0, calls = 0;
  const counts = new Map<string, number>();
  const deps: OpenDeps = {
    env: on ? { [OPEN_BUSINESSES_ENV]: "1" } : {}, previewCookie: async () => false, store: () => { calls++; return store; },
    admit: async (kind, owner, limit) => { const key = `${kind}:${owner}`, next = (counts.get(key) ?? 0) + 1; counts.set(key, next); return next <= limit; },
    now: () => new Date(Date.UTC(2026, 11, 25, 0, 0, ++tick)), newId: () => `a${"bcdefghijk"[Math.floor(++serial / 10)]}${"abcdefghjk"[serial % 10]}aaaaaaa`,
  };
  return { deps, store, calls: () => calls, counts };
};
const good = { op: "share", name: "저녁 반찬 배달", category: "food", stage: "open", region: "부산", line: "동네 1인 가구에 저녁 반찬을 배달해요", costBand: "under5m", learned: "세 가지로 줄이니 버리는 것이 없어졌어요.", from: null, agree: true };
const share = async (identity: AgentIdentity, deps: OpenDeps, more: Record<string, unknown> = {}) => { const result = await writeOpen(identity, { ...good, ...more }, deps); assert.equal(result.status, 200, JSON.stringify(result.body)); return (result.body as { id: string }).id; };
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
  assert.equal(codeOf(await writeOpen(A, good, many.deps)), "OPEN_MANY");
  const daily = setup(); for (let i = 0; i < OPEN_LIMITS.sharesPerDay; i++) await share(A, daily.deps);
  assert.equal((await writeOpen(A, good, daily.deps)).status, 429);

  /* 다 */
  for (const text of ["010-1234-5678 로 연락 주세요", "010 1234 5678", "02.123.4567", "+82 10-1234-5678", "1588-1234567", "me@example.com", "https://a.b/c", "shop.example.co.kr 로 오세요", "카톡 아이디: abc", "오픈채팅방 링크 : 여기"]) assert.equal(openTextProblem(text), "OPEN_CONTACT", text);
  for (const text of ["투자자 모집해요", "투자 받아요", "지분을 나눠 드려요", "월 수익 배분해 드립니다", "원금 보장", "배당금을 드려요"]) assert.equal(openTextProblem(text), "OPEN_MONEY", text);
  for (const text of ["처음 투자금 500만 원 들었어요", "보증금 30,000,000원에 월세 1,200,000원", "2026년 12월 25일에 열었어요", "돼지분식", "하루 120그릇 · 한 그릇 9,000원", "온라인 주문이 매출의 60%예요", "라인업을 세 가지로 줄였어요", "영업 11:00~21:00, 월요일 쉬어요"]) assert.equal(openTextProblem(text), null, `막으면 안 되는 글: ${text}`);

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
  assert.equal((await writeOpen(A, { op: "mark", id, suggestion, state: "used" }, deps)).status, 200); assert.equal((await list(null, deps))[0].id, id, "반영하면 목록에서 위로"); assert.equal((await list(null, deps))[0].used, 1);
  assert.equal((await writeOpen(D, { op: "mark", id: fromPerson, suggestion, state: "hidden" }, deps)).status, 404, "다른 사업의 제안을 건드렸다");
  await writeOpen(A, { op: "mark", id, suggestion, state: "hidden" }, deps);
  assert.deepEqual([(await suggestions(A)).length, (await suggestions(C)).length, (await suggestions(B)).length], [0, 0, 1]);

  /* 바 */
  assert.deepEqual(await reportOpen("business", id, null, deps), { label: "새 이름", held: false });
  for (const reporter of ["r1", "r1", "r1", "r2", A.ownerHash]) assert.equal((await reportOpen("business", id, reporter, deps))?.held, false);
  assert.doesNotMatch(JSON.stringify((await s.store.get(id))!.reporters), /r1|r2/, "신고한 계정이 그대로 남았다");
  assert.equal((await reportOpen("business", id, "r3", deps))?.held, true);
  assert.equal((await readOpen(A, id, deps)).status, 404); assert.ok(!(await list(null, deps)).some((item) => item.id === id));
  assert.equal((await list(null, deps)).find((item) => item.id === fromPerson)!.from, null, "내려간 사업으로 이어진다");
  assert.equal(await reportOpen("business", "../etc", "r1", deps), null);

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

  /* 아 */
  const sql = read("supabase/migrations/20261225120000_open_businesses.sql"), check = MIGRATION_CHECKS.find((row) => row.file === "20261225120000_open_businesses.sql");
  assert.ok(check && check.onlyWhen?.env === OPEN_BUSINESSES_ENV);
  for (const table of ["open_businesses", "open_suggestions"]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`)); assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(read("lib/account-delete.ts"), new RegExp(`optionalDelete\\("${table}", "owner_hash", ownerHash\\)`), `탈퇴할 때 ${table} 를 지우지 않는다`);
  }
  assert.match(sql, /revoke all on public\.open_businesses, public\.open_suggestions from public, anon, authenticated/);
  // 올리기 화면은 사람 이름 · 연락처 칸을 두지 않고, 모든 화면이 서버 판단만 믿는다
  assert.doesNotMatch(read("app/plan/explore/open/new/OpenForm.tsx"), /type="(?:tel|email|url)"/);
  console.log("open-businesses ok");
})().catch((error) => { console.error(error); process.exit(1); });
