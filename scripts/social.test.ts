import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 사람끼리 · 가입 · 프로필 규칙(실제 AI 0 · 운영 DB 0 · 실제 문자 0 — 메모리 저장 · 가짜 업체).
 * 근거: 명세 05 의 7장 D · J(동작 이름 · 값) · 23 문서 C-11(가입 단계 ND15 · 대화방 종류 dm2 · 받는 쪽 상한 ou6:22 · 한 마디 막기 zk2:938~962).
 *   a) 이름 · 값        참고 앱 동작 45가지 · 필수 값이 없으면 멈춘다 · 가입 단계 13개 코드 순서 · 대화방 종류 4개
 *   b) 가명 안 나감      화면 · 응답 어디에도 owner_hash 가 없다(공개 번호 · 핸들만)
 *   c) 친구 · 차단       요청 → 수락 = 친구 · 맞요청은 바로 친구 · 차단하면 친구 끊김 + 서로 못 보냄 + 검색에서 숨김 · 풀기
 *   d) 대화 요청         받는 쪽 하루 20개 상한(넘으면 정해진 한 줄) · 수락하면 direct 방 · 남의 AI 방은 공유 설정을 따른다 · AI 끼리는 친구만
 *   e) R-SHARE-1         단계 없으면 1단계 · 단계별로 더 말함 · 당부(그 사람 · 모두)는 단계보다 먼저 막는다 · 공유 기본값 가장 좁게
 *   f) 찾기 · 초대       전화번호 찾기는 찾히기를 켠 사람만 · 초대 링크 코드로 가입 · 문자 업체 없으면 휴대폰 공유창 · QR 은 우리 주소만
 *   g) 프로필            핸들 유일 · 생일 미래 거절 · 사진은 그림 data URL 만 · 링크 https · 소개 만들기는 AI 없이 · X 는 연결 없으면 안내
 *   h) 문 · 스위치 · 표   기본 꺼짐 · 운영자 문 · 동의표 · 운영 상태 · 탈퇴
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const A = await import("../lib/social/actions");
  const S = await import("../lib/social/share-rule");
  const { memorySocialStore } = await import("../lib/social/store");
  const { hashPhone } = await import("../lib/social/server");
  const { socialEnabled } = await import("../lib/social/config");
  const { runAction } = await import("../lib/system-actions/core");
  let n = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  let clock = new Date("2026-12-05T01:00:00Z");
  const store = memorySocialStore(uuid, () => clock);
  const sent: string[] = [];
  const ctx = (owner: string, sms = false): import("../lib/social/actions").SocialCtx => ({ owner, now: clock, store, origin: "https://oneulstart.com", random: uuid, sms: sms ? { async send(_p, text) { sent.push(text); return { ok: true }; } } : null, x: null, hashPhone });
  const run = (owner: string, action: string, params: Record<string, unknown> = {}, sms = false) => runAction(A.ALL_TABLE, { action, params }, ctx(owner, sms));
  const data = (r: { result: unknown }) => (r.result as { data?: Record<string, unknown> }).data ?? {};
  const okOf = (r: { result: unknown }) => (r.result as { ok: boolean }).ok;
  for (const [owner, handle, name] of [["owner-a", "kim", "김사장"], ["owner-b", "lee", "이사장"], ["owner-c", "park", "박사장"]]) assert.equal((await run(owner!, "profile_update", { handle, display_name: name })).status, 200);

  await rule("a) 이름 · 값 · 가입 단계 · 방 종류", async () => {
    const reference = ["chat_request_accept", "chat_request_decline", "user_chat_request_send", "contact_phone_lookup", "contact_group_save", "contact_group_delete", "contact_group_move", "contacts_match", "contacts_candidate_query", "dismiss_contact_candidate", "dismiss_contact_match", "friend_block", "friend_unblock", "friend_remove", "friend_request_accept", "friend_request_decline", "friend_request_send", "invite_contact", "meet_pickle", "cancel_meeting", "open_character_direct_room", "open_direct_room", "save_character_settings", "save_clone_brief", "save_friend_settings", "scan_friend_qr", "share_invite_link", "share_profile_link", "user_lookup", "user_report", "user_search", "invite_code_use", "invite_waitlist_join", "invite_code_claim", "onboarding_complete", "onboarding_bio_continue", "onboarding_region_check", "bio_generate", "x_bio_read", "profile_photo_choose", "profile_photo_delete", "profile_photo_take", "profile_link_update", "profile_update", "region_waitlist_join"];
    assert.deepEqual(Object.keys(A.ALL_TABLE).sort(), reference.sort());
    assert.deepEqual([...A.SOCIAL_ACTIONS, ...A.PROFILE_ACTIONS].sort(), reference.sort());
    assert.deepEqual(Object.keys(A.SOCIAL_TABLE.save_character_settings!.params), ["share_strangers", "share_friends", "share_plans_free_only", "map_visibility", "roam_radius_m", "disclosure_default_invited", "disclosure_default_address_book", "disclosure_default_unknown"]);
    for (const [name, def] of Object.entries(A.ALL_TABLE)) if (Object.values(def.params).some((p) => p.required)) assert.equal((await run("owner-a", name)).status, 400, name);
    assert.deepEqual(A.ONBOARDING_STEPS, ["login", "phone", "invite_waitlist", "name", "birthday", "consent", "jaum", "character_name", "character_voice", "model_training_consent", "contacts", "guide", "guide_privacy"]);
    assert.deepEqual(A.ROOM_KINDS, ["direct", "character_direct", "character_pair", "group"]);
  });
  await rule("c) 친구 · 차단", async () => {
    assert.equal((await run("owner-a", "friend_request_send", { user_id: "@lee" })).status, 200);
    assert.equal((await run("owner-b", "friend_request_accept", { user_id: "@kim" })).status, 200);
    assert.equal(okOf(await run("owner-a", "friend_request_send", { user_id: "@lee" })), false, "이미 친구");
    await run("owner-a", "friend_request_send", { user_id: "@park" });
    assert.equal(okOf(await run("owner-c", "friend_request_send", { user_id: "@kim" })), true, "맞요청은 바로 친구");
    assert.equal((await store.edges({ kind: "friend" })).length, 2);
    await run("owner-c", "friend_block", { user_id: "@kim" });
    assert.equal((await store.edges({ kind: "friend" })).length, 1, "차단하면 친구 끊김");
    assert.equal(okOf(await run("owner-a", "user_chat_request_send", { user_id: "@park", message: "안녕하세요" })), false, "차단되면 못 보냄");
    assert.deepEqual(data(await run("owner-a", "user_search", { handle: "park" })).users, [], "검색에서 숨김");
    assert.equal((await run("owner-c", "friend_unblock", { user_id: "@kim" })).status, 200);
    assert.equal((await run("owner-a", "user_report", { user_id: "@park", description: "스팸" })).status, 200);
  });
  await rule("d) 대화 요청 · 방 · 받는 쪽 상한", async () => {
    for (let i = 0; i < S.RECEIVE_DAILY_LIMIT; i++) await store.put({ from: `bulk-${i}`, to: "owner-c", kind: "chat_request", data: { message: "x" } });
    const over = await run("owner-a", "user_chat_request_send", { user_id: "@park", message: "안녕하세요" });
    assert.equal((over.result as unknown as { line: string }).line, S.RECEIVE_LIMIT_LINE);
    clock = new Date(clock.getTime() + 86_400_000);
    assert.equal(okOf(await run("owner-a", "user_chat_request_send", { user_id: "@park", message: "안녕하세요" })), true, "다음 날은 다시");
    const request = (await store.edges({ from: "owner-a", to: "owner-c", kind: "chat_request" }))[0]!;
    const room = await run("owner-c", "chat_request_accept", { request_id: request.id });
    assert.equal(data(room).kind, "direct");
    assert.equal(okOf(await run("owner-c", "open_character_direct_room", { user_id: "@kim" })), false, "친구 아니고 모르는 사람 공유 꺼짐");
    await run("owner-a", "save_character_settings", { share_strangers: true });
    assert.equal(data(await run("owner-c", "open_character_direct_room", { user_id: "@kim" })).kind, "character_direct");
    assert.equal(okOf(await run("owner-c", "meet_pickle", { user_id: "@kim" })), false, "AI 끼리는 친구만");
    const meet = await run("owner-a", "meet_pickle", { user_id: "@lee", mode: "plan" });
    assert.equal(data(meet).kind, "character_pair");
    assert.equal((await run("owner-b", "cancel_meeting", { meeting_id: data(meet).meeting_id })).status, 200);
  });
  await rule("e) R-SHARE-1 · 당부 · 기본값", async () => {
    const facts = [{ kind: "name" as const, text: "김사장" }, { kind: "interest" as const, text: "새 메뉴 준비" }, { kind: "schedule" as const, text: "목요일 병원 예약" }, { kind: "location" as const, text: "가게" }];
    assert.deepEqual(S.shareableFacts({ level: null, facts, briefs: {}, person: null }).map((f) => f.kind), ["name"]);
    assert.deepEqual(S.shareableFacts({ level: 4, facts, briefs: {}, person: "p" }).map((f) => f.kind), ["name", "interest", "schedule", "location"]);
    assert.deepEqual(S.shareableFacts({ level: 4, facts, briefs: { "*": ["병원 예약"], p: ["새 메뉴"] }, person: "p" }).map((f) => f.kind), ["name", "location"], "당부가 단계보다 먼저");
    await run("owner-a", "save_clone_brief", { user_id: "@lee", text: "병원 이야기" });
    await run("owner-a", "save_clone_brief", { text: "매출 이야기" });
    const profile = await store.profile("owner-a");
    const lee = await store.find({ handle: "lee" });
    assert.deepEqual([profile.doc.briefs[lee!.publicId], profile.doc.briefs["*"]], [["병원 이야기"], ["매출 이야기"]]);
    const fresh = (await store.profile("never")).doc.sharing;
    assert.deepEqual([fresh.defaultInvited, fresh.defaultAddressBook, fresh.defaultUnknown, fresh.shareStrangers, fresh.mapVisibility], [1, 1, 1, false, "off"]);
  });
  await rule("b) 가명이 화면 · 응답에 없다", async () => {
    const screen = JSON.stringify(await A.socialScreen(ctx("owner-a")));
    const answers = JSON.stringify([await run("owner-a", "user_lookup", { query: "lee" }), await run("owner-a", "user_search", { handle: "lee" })]);
    for (const owner of ["owner-a", "owner-b", "owner-c"]) { assert.ok(!screen.includes(`"${owner}"`) && !screen.includes(`:${owner}`), `화면 ${owner}`); assert.ok(!answers.includes(owner), `응답 ${owner}`); }
  });
  await rule("f) 찾기 · 초대 · QR", async () => {
    const b = await store.profile("owner-b"); b.phoneHash = await hashPhone("01012345678"); await store.save(b);
    assert.deepEqual(data(await run("owner-a", "contact_phone_lookup", { phone: "010-1234-5678", selected_region: "KR" })).users, [], "찾히기 꺼짐");
    await run("owner-b", "profile_update", { discoverable: true });
    assert.equal((data(await run("owner-a", "contact_phone_lookup", { phone: "+82 10-1234-5678", selected_region: "KR" })).users as unknown[]).length, 1);
    const link = await run("owner-a", "share_invite_link");
    const code = String(data(link).url).split("/i/")[1]!;
    assert.match(code, /^[A-Z0-9]{8}$/);
    assert.equal((await run("owner-new", "invite_code_use", { code })).status, 200);
    assert.equal((await store.profile("owner-new")).doc.invite.invitedBy, (await store.profile("owner-a")).publicId);
    assert.equal(okOf(await run("owner-new", "invite_code_use", { code })), false, "한 번만");
    assert.equal(okOf(await run("owner-x", "invite_code_use", { code: "NOPE1234" })), false);
    assert.ok(data(await run("owner-a", "invite_contact", { phone: "01099998888" })).share, "업체 없으면 공유창");
    assert.equal((await run("owner-a", "invite_contact", { phone: "01099998888" }, true)).status, 200); assert.equal(sent.length, 1);
    assert.equal(okOf(await run("owner-new", "scan_friend_qr", { code: "https://evil.example/u/lee" })), false);
    assert.equal(okOf(await run("owner-new", "scan_friend_qr", { code: "https://oneulstart.com/u/lee" })), true);
    assert.equal(data(await run("owner-a", "share_profile_link")).url, "https://oneulstart.com/u/kim");
  });
  await rule("g) 프로필", async () => {
    assert.equal(okOf(await run("owner-new", "profile_update", { handle: "kim" })), false, "핸들 유일");
    assert.equal(okOf(await run("owner-a", "profile_update", { birthday: "2099-01-01" })), false);
    assert.equal((await run("owner-a", "profile_update", { birthday: "1990-03-01" })).status, 200);
    assert.equal(okOf(await run("owner-a", "profile_photo_choose", { photo: ["javascript:alert(1)"] })), false);
    assert.equal(okOf(await run("owner-a", "profile_photo_choose", { photo: ["data:image/jpeg;base64,AAAA"] })), true);
    assert.equal(okOf(await run("owner-a", "profile_link_update", { kind: "website", value: "http://x.com" })), false);
    assert.equal(okOf(await run("owner-a", "profile_link_update", { kind: "instagram", value: "@shop_kim" })), true);
    assert.match(String(data(await run("owner-a", "bio_generate", { role: "분식집 사장", into: "새 메뉴" })).bio), /분식집 사장예요. 요즘 새 메뉴에 빠져 있어요/);
    assert.equal(okOf(await run("owner-a", "x_bio_read")), false);
    assert.equal((await run("owner-a", "onboarding_complete")).status, 200);
    assert.ok(!/anthropic|callModel|openai/i.test(read("lib/social/actions.ts")), "AI 를 부르지 않는다");
  });
  await rule("h) 문 · 스위치 · 표", () => {
    assert.equal(socialEnabled({}), false); assert.equal(socialEnabled({ SOCIAL_ENABLED: "1" }), true);
    assert.match(read("app/api/social/route.ts"), /systemActionsHandlers\(/);
    assert.match(read("app/plan/my/social/page.tsx"), /!gate\.operator \|\| !socialEnabled\(\)/);
    assert.match(read("lib/consent/ai-routes.ts"), /path: "\/api\/social"/);
    assert.match(read("lib/schema-readiness.ts"), /social_profiles.*onlyWhen: \{ env: "SOCIAL_ENABLED"/);
    assert.match(read("lib/account-delete.ts"), /removeSocialRows\(supabase, ownerHash\)/);
  });
  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nsocial rules passed");
}
main().then(() => undefined, (error) => { console.error(error); process.exit(1); });
