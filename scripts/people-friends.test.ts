import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentIdentity } from "../lib/agent/remote/service";
import { aiConsentRoute } from "../lib/consent/ai-routes";
import { FRIEND_LIMITS, peopleAgentChatEnabled, peopleFriendsEnabled, peopleFriendsOn, PEOPLE_AGENT_CHAT_ENV, PEOPLE_FRIENDS_ENV, type FriendView } from "../lib/people/friends-config";
import { actOnFriend, friendName, linkId, listFriends, makeInvite, memoryLinkStore, openInvite, readInvite, sealInvite, seedPreviewRequest, sendRequest, type FriendsDeps, type LinkStore } from "../lib/people/friends";
import { peerAgentGate, peerAgentHandler, peerDisclosureLines } from "../lib/people/peer-agent";
import { disclosureLevel, PERSON_KINDS, peopleRows } from "../lib/people/people-table";
import { PEOPLE_GROUPS, type Person } from "../lib/people/store";

/*
 * 친구(계정끼리) · 사람별 공개 범위 4단계 · 한 사람 막기 · 남의 AI 와 대화 자리 — 실제 AI · 운영 DB 없이(메모리 저장소 · 가짜 계정) PR 마다.
 *   가) 꺼짐 = 변화 없음 — "1" 만 켜짐 · 켜면 로그인한 모든 계정(운영자만으로 짓지 않는다) · 꺼지면 모든 길 404 · 사람 탭 친구 칸 자리는 null · 운영 · 미리보기 설정에 켜 두지 않았다
 *   나) 한 표 — 사람 한 명 = 관계 종류(직원 · 거래처 · 친구) + 공개 단계(1~4, 없으면 1) + 막힘. 기기 사람 · 친구 줄이 같은 모양
 *   다) 요청 · 수락 — 초대 링크 → 요청 → 받은 요청 → 수락이면 양쪽 친구 · 거절이면 양쪽 없음 · 내 링크 · 지난 링크 · 지어낸 링크는 안 됨 · 엇갈린 요청은 친구
 *   라) 막기 — 막으면 상대 쪽 줄이 사라지고 상대는 요청을 못 보낸다(누가 막았는지 말하지 않음) · 풀면 줄이 없어진다 · 공개 단계는 친구에게만
 *   라3) 말하지 말 것(사람별 한 마디) — 친구에게만 · 300자 · 내 줄에만 · 막으면 지움 · 상대 AI 단계 줄에 실린다(막힘이면 없음)
 *   마) 남의 AI 와 대화는 자리만 — 꺼지면 404 · 켜도 친구가 아니면 403 · 친구여도 501(AI 없음) · 단계 줄은 막힘 0 · 없으면 가장 좁게
 *   바) 계정 값 · 개인정보 — 화면에 가는 답에 상대 계정 값이 없다 · 링크에 계정 값이 맨글로 없다 · 이름은 숨은 방향 글자를 지우고 40자까지 · 하루 요청 상한
 *   사) 운영 DB — 새 표 하나(기존 표 안 바꿈) · 서비스 열쇠만 · 탈퇴하면 양쪽 줄 · 준비 표는 스위치를 켠 경우만
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 3).join(" / ") : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const NOW = new Date("2026-12-07T01:00:00.000Z");
const SECRET = "people-v1|test-only-secret";
const who = (n: string): AgentIdentity => ({ userId: `u-${n}`, email: `${n}@example.com`, ownerHash: `owner-hash-${n}` });
const A = who("a"), B = who("b"), C = who("c"), GUEST = who("guest");

function deps(patch: Partial<FriendsDeps> & { store?: () => LinkStore | null } = {}): FriendsDeps {
  const store = memoryLinkStore();
  return {
    env: { [PEOPLE_FRIENDS_ENV]: "1" },
    synthetic: () => false,
    previewCookie: async () => false,
    store: () => store,
    secret: () => SECRET,
    admitRequest: async () => true,
    now: () => NOW,
    ...patch,
  };
}
const inviteOf = async (identity: AgentIdentity, name: string, d: FriendsDeps) => {
  const made = await makeInvite(identity, { name }, d);
  assert.equal(made.status, 200);
  return new URL(`https://x.example${(made.body as { href: string }).href}`).searchParams.get("invite")!;
};
const listOf = async (identity: AgentIdentity, d: FriendsDeps) => {
  const result = await listFriends(identity, d);
  assert.equal(result.status, 200);
  return (result.body as { friends: FriendView[] }).friends;
};

(async () => {
  /* ── 가) 꺼짐 = 변화 없음 ── */
  await rule("가) 스위치는 \"1\" 일 때만 · 미리보기 쿠키 — 진리표", () => {
    for (const value of ["true", "0", "", "on", " 1", undefined]) assert.equal(peopleFriendsEnabled({ [PEOPLE_FRIENDS_ENV]: value }), false, `"${value}"`);
    assert.equal(peopleFriendsEnabled({ [PEOPLE_FRIENDS_ENV]: "1" }), true);
    assert.equal(peopleFriendsOn({ env: { [PEOPLE_FRIENDS_ENV]: "1" } }), true);
    assert.equal(peopleFriendsOn({ env: {}, previewCookie: true }), true);
    assert.equal(peopleFriendsOn({ env: {} }), false);
    assert.equal(peopleFriendsOn({ env: {}, previewCookie: false }), false);
    for (const value of ["true", "0", "", undefined]) assert.equal(peopleAgentChatEnabled({ [PEOPLE_AGENT_CHAT_ENV]: value }), false);
  });

  await rule("가2) 꺼져 있으면 모든 길이 404(로그인 여부와 상관없이 같은 답) · 켜면 로그인한 모든 계정(손님도) · 미리보기 쿠키는 합성 미리보기에서만", async () => {
    const off = deps({ env: {} });
    for (const identity of [A, GUEST, null]) {
      assert.equal((await listFriends(identity, off)).status, 404);
      assert.equal((await makeInvite(identity, { name: "가" }, off)).status, 404);
      assert.equal((await readInvite(identity, "x", off)).status, 404);
      assert.equal((await sendRequest(identity, {}, off)).status, 404);
      assert.equal((await actOnFriend(identity, {}, off)).status, 404);
      assert.equal((await peerAgentHandler(identity, {}, off)).status, 404);
      assert.equal((await seedPreviewRequest(identity, 1, off)).status, 404);
    }
    const on = deps();
    assert.equal((await listFriends(GUEST, on)).status, 200, "켜면 운영자가 아닌 계정도 쓴다(운영자만으로 짓지 않는다)");
    assert.equal((await makeInvite(GUEST, { name: "손님" }, on)).status, 200);
    assert.equal((await listFriends(null, on)).status, 401);
    // 운영(synthetic=false)에서는 쿠키가 있어도 꺼짐 · 시험 요청 만들기도 없음
    assert.equal((await listFriends(A, deps({ env: {}, previewCookie: async () => true }))).status, 404);
    assert.equal((await seedPreviewRequest(A, 1, on)).status, 404);
    assert.equal((await listFriends(A, deps({ env: {}, synthetic: () => true, previewCookie: async () => true }))).status, 200);
    // 저장소 · 비밀값이 없으면 준비 중
    assert.equal((await listFriends(A, deps({ store: () => null }))).status, 503);
    assert.equal((await listFriends(A, deps({ secret: () => null }))).status, 503);
  });

  await rule("가3) 화면 — 사람 탭은 꺼지면 그대로(친구 칸 자리는 null) · 초대 받는 화면은 404 · 운영 설정 · 미리보기 설정에 켜 두지 않았다", () => {
    const page = code(read("app/plan/people/page.tsx")), people = code(read("app/plan/people/People.tsx")), slot = code(read("app/plan/people/FriendsSection.tsx"));
    assert.match(page, /friends=\{await friendsPageOn\(\)\}/, "스위치(또는 미리보기 쿠키)로만 — 화면 문은 사람 탭 문이 먼저");
    assert.ok(!/isOperator|operator/.test(code(read("lib/people/friends.ts"))), "친구 문에 운영자 조건을 두지 않는다");
    assert.match(people, /friends = false/, "넘겨받지 않으면 꺼짐");
    assert.match(people, /<FriendsSlot on=\{friends\} \/>/);
    assert.match(slot, /export function FriendsSlot\(\{ on \}: \{ on: boolean \}\) \{\s*return on \? <FriendsSection \/> : null;\s*\}/, "꺼져 있으면 아무것도 그리지 않는다(요청도 보내지 않는다)");
    const add = code(read("app/plan/people/add/page.tsx"));
    assert.match(add, /if \(!gate\.ok\) \{[\s\S]*?notFound\(\); \}\s*if \(!\(await friendsPageOn\(\)\)\) notFound\(\);/, "사람 탭 문을 먼저 지나고 스위치가 꺼져 있으면 없는 화면");
    assert.ok(existsSync(join(ROOT, "app/plan/people/add/loading.tsx")), "들어가는 동안 화면");
    // 2026-12-08 사장님 "막고있던 모든기능을 다 열어" — 친구는 운영에서 켠다(표 people_links 운영 적용 확인). 남의 AI 대화는 자리만이라 그대로 꺼 둔다
    assert.match(read("wrangler.jsonc"), new RegExp(`"${PEOPLE_FRIENDS_ENV}": "1"`), "운영 설정에서 친구를 켠다");
    for (const file of ["wrangler.jsonc", "scripts/preview/env.sh", ".env.example", ".env.production"]) {
      if (!existsSync(join(ROOT, file))) continue;
      assert.ok(!new RegExp(`${PEOPLE_AGENT_CHAT_ENV}"?\\s*[:=]\\s*"?1`).test(read(file)), `${file} 에 남의 AI 대화를 켜 두지 않는다`);
    }
  });

  /* ── 나) 한 표 ── */
  await rule("나) 한 표 — 사람 한 명 = 관계 종류(직원 · 거래처 · 친구) + 공개 단계(없으면 1) + 막힘 · 기기 사람과 친구 줄이 같은 모양", () => {
    assert.deepEqual([...PERSON_KINDS], [...PEOPLE_GROUPS.map((group) => group.id), "friend"], "기기 묶음 + 친구 — 종류는 한 곳에서");
    const device: Person[] = [
      { id: "p1", name: "김직원", group: "staff", at: 1 },
      { id: "p2", name: "한거래", group: "partner", at: 2, level: 3, blocked: true },
      { id: "p3", name: "망가진 단계", group: "partner", at: 3, level: 9 as never },
    ];
    const friends: FriendView[] = [
      { link: "l_a", name: "친구가", state: "friends", level: 4, brief: "가족 이야기", at: "x" },
      { link: "l_b", name: "요청나", state: "received", level: 3, brief: "", at: "x" },
      { link: "l_c", name: "막은다", state: "blocked", level: 2, brief: "남은 글", at: "x" },
    ];
    const rows = peopleRows(device, friends);
    assert.equal(rows.length, 6);
    for (const row of rows) {
      assert.deepEqual(Object.keys(row).sort(), ["blocked", "brief", "key", "kind", "level", "name", "state"], "모든 줄이 같은 칸");
      assert.ok(PERSON_KINDS.includes(row.kind));
      assert.ok([1, 2, 3, 4].includes(row.level));
      assert.equal(typeof row.blocked, "boolean");
    }
    const by = (name: string) => rows.find((row) => row.name === name)!;
    assert.equal(by("김직원").level, 1, "단계가 없으면 가장 좁은 1");
    assert.equal(by("망가진 단계").level, 1);
    assert.equal(by("친구가").kind, "friend");
    assert.equal(by("요청나").level, 1, "친구가 아니면(요청 중) 단계는 1");
    assert.equal(by("막은다").blocked, true);
    assert.equal(by("친구가").brief, "가족 이야기", "말하지 말 것 글은 공개 단계와 함께 한 줄에");
    assert.equal(by("막은다").brief, "", "막힌 사람에게는 어차피 아무것도 말하지 않는다 — 글도 없다");
    assert.equal(by("김직원").brief, "");
    // 내 AI 가 그 사람에게 나를 말하는 단계 — 막힘 0 · 요청 중 1 · 친구는 고른 단계
    assert.equal(disclosureLevel(by("한거래")), 0);
    assert.equal(disclosureLevel(by("막은다")), 0);
    assert.equal(disclosureLevel(by("요청나")), 1);
    assert.equal(disclosureLevel(by("친구가")), 4);
  });

  /* ── 다) 요청 · 수락 ── */
  await rule("다) 초대 링크 → 요청 → 받은 요청 → 수락이면 양쪽 친구 · 이름은 서로 적은 이름", async () => {
    const d = deps();
    const invite = await inviteOf(A, "가나 상회", d);
    const seen = await readInvite(B, invite, d);
    assert.equal(seen.status, 200);
    assert.deepEqual(seen.body, { name: "가나 상회", state: null });
    assert.equal((await sendRequest(B, { invite, name: "다라 카페" }, d)).status, 200);
    const bList = await listOf(B, d), aList = await listOf(A, d);
    assert.deepEqual(bList.map((row) => [row.name, row.state]), [["가나 상회", "sent"]]);
    assert.deepEqual(aList.map((row) => [row.name, row.state]), [["다라 카페", "received"]]);
    assert.deepEqual((await readInvite(B, invite, d)).body, { name: "가나 상회", state: "sent" });
    const accepted = await actOnFriend(A, { action: "accept", link: aList[0].link }, d);
    assert.deepEqual(accepted, { status: 200, body: { state: "friends" } });
    assert.deepEqual((await listOf(A, d)).map((row) => row.state), ["friends"]);
    assert.deepEqual((await listOf(B, d)).map((row) => row.state), ["friends"]);
    // 같은 링크로 또 보내도 그대로 친구
    assert.deepEqual((await sendRequest(B, { invite, name: "다라 카페" }, d)).body, { state: "friends" });
    // 끊으면 양쪽 모두 없음
    assert.equal((await actOnFriend(B, { action: "remove", link: (await listOf(B, d))[0].link }, d)).status, 200);
    assert.deepEqual(await listOf(A, d), []);
    assert.deepEqual(await listOf(B, d), []);
  });

  await rule("다2) 거절 · 요청 취소는 양쪽 줄을 지운다 · 상대가 거둔 요청은 수락되지 않는다 · 엇갈린 요청은 바로 친구", async () => {
    const d = deps();
    const aInvite = await inviteOf(A, "가", d), bInvite = await inviteOf(B, "나", d);
    await sendRequest(B, { invite: aInvite, name: "나" }, d);
    const declined = await actOnFriend(A, { action: "decline", link: (await listOf(A, d))[0].link }, d);
    assert.equal(declined.status, 200);
    assert.deepEqual([await listOf(A, d), await listOf(B, d)], [[], []]);
    await sendRequest(B, { invite: aInvite, name: "나" }, d);
    const pending = (await listOf(A, d))[0].link;
    await actOnFriend(B, { action: "cancel", link: (await listOf(B, d))[0].link }, d);
    assert.deepEqual([await listOf(A, d), await listOf(B, d)], [[], []]);
    assert.equal((await actOnFriend(A, { action: "accept", link: pending }, d)).status, 404, "거둔 요청은 수락할 수 없다");
    // 엇갈림 — B 가 A 에게 보낸 뒤 A 가 B 의 링크로 보내면 바로 친구
    await sendRequest(B, { invite: aInvite, name: "나" }, d);
    assert.deepEqual((await sendRequest(A, { invite: bInvite, name: "가" }, d)).body, { state: "friends" });
    assert.deepEqual([(await listOf(A, d))[0].state, (await listOf(B, d))[0].state], ["friends", "friends"]);
  });

  await rule("다3) 내 링크 · 지난 링크 · 지어낸 링크 · 다른 비밀값의 링크는 안 된다 · 이름은 1~40자", async () => {
    const d = deps();
    const invite = await inviteOf(A, "가", d);
    assert.equal((await sendRequest(A, { invite, name: "가" }, d)).status, 400);
    assert.equal(((await readInvite(A, invite, d)).body as { error: { code: string } }).error.code, "FRIEND_SELF");
    const later = deps({ now: () => new Date(NOW.getTime() + FRIEND_LIMITS.inviteTtlMs + 1000) });
    assert.equal(((await readInvite(B, invite, later)).body as { error: { code: string } }).error.code, "FRIEND_INVITE_EXPIRED");
    for (const bad of ["", "x", invite.slice(0, -4) + "AAAA", `${invite}A`, 42, null, "../../etc"]) {
      const result = await readInvite(B, bad, d);
      assert.equal(result.status, 400, `지어낸 링크 ${String(bad).slice(0, 10)}`);
    }
    const otherSecret = await sealInvite("people-v1|another-secret", { o: A.ownerHash, n: "가", e: NOW.getTime() + 1000 });
    assert.equal((await readInvite(B, otherSecret, d)).status, 400, "다른 비밀값으로 만든 링크");
    assert.equal((await makeInvite(A, { name: "" }, d)).status, 400);
    assert.equal((await makeInvite(A, { name: "가".repeat(41) }, d)).status, 400);
    assert.equal((await sendRequest(B, { invite, name: "  " }, d)).status, 400);
  });

  /* ── 라) 막기 ── */
  await rule("라) 막기 — 상대 쪽 줄은 사라지고(친구 · 요청 모두) 상대는 요청을 못 보낸다 · 누가 막았는지 말하지 않는다 · 막은 사람에게는 단계가 없다", async () => {
    const d = deps();
    const aInvite = await inviteOf(A, "가", d), bInvite = await inviteOf(B, "나", d);
    await sendRequest(B, { invite: aInvite, name: "나" }, d);
    await actOnFriend(A, { action: "accept", link: (await listOf(A, d))[0].link }, d);
    const link = (await listOf(A, d))[0].link;
    assert.deepEqual((await actOnFriend(A, { action: "block", link }, d)).body, { state: "blocked" });
    assert.deepEqual((await listOf(A, d)).map((row) => [row.state, row.level]), [["blocked", 1]]);
    assert.deepEqual(await listOf(B, d), [], "막힌 사람의 목록에서 사라진다");
    const blockedTry = await sendRequest(B, { invite: aInvite, name: "나" }, d);
    const reverseTry = await sendRequest(A, { invite: bInvite, name: "가" }, d);
    assert.equal(blockedTry.status, 403);
    assert.equal(reverseTry.status, 403);
    assert.deepEqual(blockedTry.body, reverseTry.body, "막은 쪽 · 막힌 쪽이 같은 답 — 누가 막았는지 말하지 않는다");
    assert.ok(!/막|차단/.test(JSON.stringify(blockedTry.body)));
    assert.equal((await readInvite(B, aInvite, d)).status, 403);
    assert.equal((await actOnFriend(A, { action: "level", link, level: 4 }, d)).status, 404, "막은 사람에게는 단계를 줄 수 없다");
    // 풀면 줄이 없어지고, 다시 요청할 수 있다
    assert.equal((await actOnFriend(A, { action: "unblock", link }, d)).status, 200);
    assert.deepEqual(await listOf(A, d), []);
    assert.equal((await sendRequest(B, { invite: aInvite, name: "나" }, d)).status, 200);
  });

  await rule("라2) 받은 요청에서 바로 막기 · 공개 단계는 친구에게만 1~4 · 다른 계정의 줄 번호로는 아무것도 못 한다", async () => {
    const d = deps();
    const aInvite = await inviteOf(A, "가", d);
    await sendRequest(B, { invite: aInvite, name: "나" }, d);
    await sendRequest(C, { invite: aInvite, name: "다" }, d);
    const rows = await listOf(A, d);
    const fromB = rows.find((row) => row.name === "나")!, fromC = rows.find((row) => row.name === "다")!;
    assert.equal((await actOnFriend(A, { action: "level", link: fromC.link, level: 3 }, d)).status, 404, "요청 중에는 단계를 못 정한다");
    await actOnFriend(A, { action: "block", link: fromB.link }, d);
    assert.deepEqual(await listOf(B, d), []);
    await actOnFriend(A, { action: "accept", link: fromC.link }, d);
    for (const level of [0, 5, "4", null, 2.5]) assert.equal((await actOnFriend(A, { action: "level", link: fromC.link, level }, d)).status, 400, `단계 ${String(level)}`);
    assert.equal((await actOnFriend(A, { action: "level", link: fromC.link, level: 3 }, d)).status, 200);
    assert.equal((await listOf(A, d)).find((row) => row.name === "다")!.level, 3);
    assert.equal((await listOf(C, d))[0].level, 1, "내가 정한 단계는 내 줄에만 — 상대 단계는 그대로");
    // C 가 A 의 줄 번호를 들고 와도 C 의 줄이 아니다
    assert.equal((await actOnFriend(C, { action: "remove", link: fromC.link }, d)).status, 404);
    for (const bad of [{}, { action: "accept" }, { action: "nuke", link: fromC.link }, { action: "accept", link: "l_" + "A".repeat(22) }]) assert.ok([400, 404].includes((await actOnFriend(A, bad, d)).status));
  });

  await rule("라3) 말하지 말 것(사람별 한 마디) — 친구에게만 · 300자까지 · 숨은 방향 글자 지움 · 내 줄에만 · 막으면 지움 · 상대 AI 단계 줄에 실린다(막힘이면 없음)", async () => {
    const d = deps();
    const aInvite = await inviteOf(A, "가", d);
    await sendRequest(B, { invite: aInvite, name: "나" }, d);
    const link = (await listOf(A, d))[0].link;
    assert.equal((await actOnFriend(A, { action: "brief", link, brief: "매출" }, d)).status, 404, "요청 중에는 못 적는다");
    await actOnFriend(A, { action: "accept", link }, d);
    for (const bad of [123, null, undefined, "가".repeat(FRIEND_LIMITS.briefMax + 1)]) assert.equal((await actOnFriend(A, { action: "brief", link, brief: bad }, d)).status, 400, `글 ${String(bad).slice(0, 10)}`);
    assert.equal((await actOnFriend(A, { action: "brief", link, brief: "  가게 매출\u202e 이야기는\n하지 마  " }, d)).status, 200);
    assert.equal((await listOf(A, d))[0].brief, "가게 매출 이야기는 하지 마", "숨은 방향 글자 · 줄바꿈 · 앞뒤 빈칸을 지운다");
    assert.equal((await listOf(B, d))[0].brief, "", "내가 적은 글은 내 줄에만 — 상대 화면에 가지 않는다");
    assert.equal((await actOnFriend(A, { action: "brief", link, brief: "" }, d)).status, 200, "비우기");
    assert.equal((await listOf(A, d))[0].brief, "");
    await actOnFriend(A, { action: "brief", link, brief: "가족 이야기" }, d);
    await actOnFriend(A, { action: "level", link, level: 3 }, d);
    assert.equal((await listOf(A, d))[0].brief, "가족 이야기", "단계를 바꿔도 글은 그대로");
    // 상대 AI 단계 줄 — 단계 + 그 글(막힘이면 아무것도)
    assert.ok(peerDisclosureLines(2, "가족 이야기").some((line) => line.includes("가족 이야기")));
    assert.ok(!peerDisclosureLines(0, "가족 이야기").join(" ").includes("가족 이야기"));
    assert.deepEqual(peerDisclosureLines(2, ""), peerDisclosureLines(2));
    // 막으면 글도 지운다
    await actOnFriend(A, { action: "block", link }, d);
    assert.equal((await listOf(A, d))[0].brief, "");
  });

  /* ── 마) 남의 AI 와 대화 자리 ── */
  await rule("마) 남의 AI 와 대화는 자리만 — 꺼지면 404 · 켜도 친구가 아니면 403 · 친구여도 501 · AI 를 가져오지 않는다 · 동의 표 밖(AI 없음)", async () => {
    assert.deepEqual(peerAgentGate({ state: "friends" }, {}), { ok: false, status: 404, code: "NOT_FOUND" });
    assert.deepEqual(peerAgentGate(null, { [PEOPLE_AGENT_CHAT_ENV]: "1" }), { ok: false, status: 403, code: "PEER_NOT_FRIEND" });
    for (const state of ["sent", "received", "blocked"] as const) assert.equal(peerAgentGate({ state }, { [PEOPLE_AGENT_CHAT_ENV]: "1" }).ok, false);
    assert.deepEqual(peerAgentGate({ state: "friends" }, { [PEOPLE_AGENT_CHAT_ENV]: "1" }), { ok: true });
    const d = deps(), on = deps({ env: { [PEOPLE_FRIENDS_ENV]: "1", [PEOPLE_AGENT_CHAT_ENV]: "1" }, store: d.store });
    const aInvite = await inviteOf(A, "가", d);
    await sendRequest(B, { invite: aInvite, name: "나" }, d);
    const link = (await listOf(A, d))[0].link;
    assert.equal((await peerAgentHandler(A, { link, text: "안녕" }, d)).status, 404, "스위치가 꺼져 있으면 없는 길");
    assert.equal((await peerAgentHandler(A, { link, text: "안녕" }, on)).status, 403, "요청 중");
    await actOnFriend(A, { action: "accept", link }, d);
    assert.equal((await peerAgentHandler(A, { link, text: "안녕" }, on)).status, 501, "친구여도 지금은 준비 중");
    assert.equal((await peerAgentHandler(A, { link, text: "" }, on)).status, 400);
    for (const file of ["lib/people/peer-agent.ts", "lib/people/friends.ts", "lib/people/friends-server.ts", "app/api/people/agent-chat/route.ts", "app/api/people/friends/route.ts"]) {
      assert.ok(!/lib\/llm|\.\.\/llm\/|completeJson|anthropic/i.test(code(read(file))), `${file} 는 AI 를 가져오지 않는다`);
    }
    assert.equal(aiConsentRoute("/api/people/agent-chat", "POST"), null, "AI 가 없는 동안은 동의 표 밖 — 켜는 PR 에서 막는 길로");
    assert.equal(aiConsentRoute("/api/people/friends", "POST"), null);
  });

  await rule("마2) 단계 줄 — 막힘 0 은 아무것도 · 단계가 없거나 틀리면 가장 좁은 1 · 늘 '말하지 말라고 한 것은 말하지 않는다'", () => {
    assert.match(peerDisclosureLines(0).join(" "), /아무것도 말하지 않는다/);
    assert.deepEqual(peerDisclosureLines(null), peerDisclosureLines(1));
    assert.deepEqual(peerDisclosureLines(undefined), peerDisclosureLines(1));
    for (const level of [1, 2, 3, 4] as const) {
      const lines = peerDisclosureLines(level);
      assert.match(lines.at(-1)!, /말하지 말라고 한 것은/);
    }
    assert.notDeepEqual(peerDisclosureLines(1), peerDisclosureLines(4));
  });

  /* ── 바) 계정 값 · 개인정보 ── */
  await rule("바) 화면에 가는 답 · 링크에 상대 계정 값이 없다 · 줄 번호는 계정마다 다르다 · 이름은 숨은 방향 글자를 지운다 · 하루 요청 상한", async () => {
    const d = deps();
    const invite = await inviteOf(A, "가‮나", d);
    assert.ok(!invite.includes(A.ownerHash) && !Buffer.from(invite.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8").includes(A.ownerHash), "링크에 계정 값이 맨글로 없다");
    assert.deepEqual(await openInvite(SECRET, invite, NOW), { ok: true, owner: A.ownerHash, name: "가나" });
    await sendRequest(B, { invite, name: "나⁦다" }, d);
    const aList = await listOf(A, d), bList = await listOf(B, d);
    const text = JSON.stringify([aList, bList, await readInvite(B, invite, d)]);
    for (const identity of [A, B]) { assert.ok(!text.includes(identity.ownerHash)); assert.ok(!text.includes(identity.email!)); assert.ok(!text.includes(identity.userId)); }
    assert.equal(aList[0].name, "나다");
    assert.equal(bList[0].name, "가나");
    assert.notEqual(aList[0].link, bList[0].link, "같은 사이라도 계정마다 다른 번호");
    assert.equal(await linkId(SECRET, A.ownerHash, B.ownerHash), aList[0].link);
    assert.equal(friendName("‎가‪"), "가");
    assert.equal(friendName("가".repeat(40))?.length, 40);
    assert.equal(friendName("가".repeat(41)), null);
    // 하루 상한 — 넘으면 줄을 만들지 않는다
    const tight = deps({ admitRequest: async () => false });
    const cInvite = await inviteOf(C, "다", tight);
    assert.equal((await sendRequest(A, { invite: cInvite, name: "가" }, tight)).status, 429);
    assert.deepEqual(await listOf(C, tight), []);
  });

  await rule("바2) 한 계정 줄 상한 — 넘으면 요청을 만들지 않는다 · 시험 요청 만들기는 합성 미리보기에서만", async () => {
    const store = memoryLinkStore();
    const full = deps({ store: () => store });
    const at = NOW.toISOString();
    for (let i = 0; i < FRIEND_LIMITS.linksMax; i++) await store.put({ owner: A.ownerHash, peer: `p-${i}`, state: "friends", name: `친구${i}`, level: 1, brief: "", createdAt: at, updatedAt: at });
    const bInvite = await inviteOf(B, "나", full);
    assert.equal((await sendRequest(A, { invite: bInvite, name: "가" }, full)).status, 409);
    assert.deepEqual(await listOf(B, full), []);
    const preview = deps({ env: {}, synthetic: () => true, previewCookie: async () => true });
    assert.equal((await seedPreviewRequest(A, 1, preview)).status, 200);
    assert.deepEqual((await listOf(A, preview)).map((row) => [row.name, row.state]), [["시험 친구 1", "received"]]);
  });

  /* ── 사) 운영 DB ── */
  await rule("사) 새 표 people_links 하나 · 서비스 열쇠만 · 기존 표는 안 바꾼다 · 탈퇴하면 양쪽 줄 · 준비 표는 스위치를 켠 경우만", () => {
    const sql = read("supabase/migrations/20261209100000_people_links.sql");
    assert.match(sql, /create table if not exists public\.people_links/);
    assert.match(sql, /enable row level security/);
    assert.match(sql, /revoke all on public\.people_links from public, anon, authenticated/);
    assert.match(sql, /grant all on public\.people_links to service_role/);
    const statements = code(sql.replace(/^--.*$/gm, ""));
    assert.ok(!/alter table public\.(?!people_links\b)/.test(statements) && !/drop /i.test(statements), "다른 표를 바꾸지 않는다");
    assert.ok(!/email|phone|전화/.test(statements), "연락처 칸이 없다");
    assert.match(sql, /brief\s+text not null default ''/, "말하지 말 것 글 칸");
    assert.match(sql, new RegExp(`char_length\\(brief\\) <= ${FRIEND_LIMITS.briefMax}\\)`), "표의 글 상한과 코드 상한이 같다");
    const remove = read("lib/account-delete.ts");
    assert.match(remove, /optionalDelete\("people_links", "owner_hash", ownerHash\)/);
    assert.match(remove, /optionalDelete\("people_links", "peer_hash", ownerHash\)/);
    assert.match(read("lib/schema-readiness.ts"), /20261209100000_people_links\.sql.*onlyWhen: \{ env: "PEOPLE_FRIENDS_ENABLED"/);
    assert.match(read("scripts/reliability-tests.mts"), /suites\.push\("people-friends"\)/);
  });

  if (failures.length) { console.log(`\npeople-friends: ${failures.length} FAIL`); process.exitCode = 1; }
  else console.log("people-friends: ok");
})();
