import assert from "node:assert/strict";
import { igSendView } from "../lib/channel/instagram-view";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { INSTAGRAM, INSTAGRAM_LIMITS, INSTAGRAM_PENDING_COOKIE, INSTAGRAM_SCOPES } from "../lib/instagram/config";
import { FAKE_INSTAGRAM_CLIENT, FAKE_INSTAGRAM_ENDS, fakeInstagram } from "../lib/instagram/fake";
import { cancelInstagramPost, createInstagramPost, readInstagramPostOne, disconnectInstagram, finishInstagramConnect, instagramState, jpegSize, photoProblem, postView, removeOwnerInstagram, startInstagramConnect, sweepInstagram, type IgIdentity, type InstagramDeps } from "../lib/instagram/service";
import { MemoryInstagramStore, type IgPost } from "../lib/instagram/store";
import { IG_STATE_KEYS } from "../lib/channel/instagram-view";
import { CATALOGS, t } from "../lib/i18n";
import { FEATURE_SWITCHES } from "../ops/feature-switches";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";
import { flipTail } from "./test-tamper";

/*
 * 인스타그램에 대신 올리기의 규칙 — 바깥으로 아무것도 보내지 않는다(가짜 인스타그램 lib/instagram/fake.ts · 메모리 저장소).
 *   (1) 꺼져 있으면 없다: 스위치가 "1" 이 아니면 모든 길이 404, 예약 실행은 저장소도 부르지 않는다. 로그인이 없으면 401
 *   (2) 연결은 내가 시작한 것만: state 가 다르거나 · 다른 계정이거나 · 10분이 지났으면 코드를 바꾸지 않는다. 올리기 권한을 못 받았으면 저장하지 않는다
 *   (3) 열쇠는 봉인해서만: 저장된 줄 · 응답 · 돌아가는 주소 어디에도 열쇠 · 앱 시크릿 · 코드가 평문으로 없다. 부르는 주소는 고정 주소뿐
 *   (4) 받는 사진은 인스타그램이 받는 것만: JPEG · 8MB · 비율 4:5~1.91:1 · 10장까지. 글은 2,200자까지
 *   (5) 한 번만 올라간다: 같은 글을 두 실행기가 집어도, 올린 답을 놓쳐도, 준비가 늦어도 글은 하나
 *   (6) 올라간 뒤에만 올렸다고 말한다: published 는 Meta 가 답한 뒤에만. 화면 글 '올렸어요'는 published 에만, '예약'은 때가 안 된 줄에만 붙는다
 *   (7) 실패는 그대로 말하고 멈춘다: 한도 · 열쇠 끊김 · 사진 거절은 다시 두드리지 않는다. 닿지 못함만 몇 번 다시. 너무 늦은 예약은 올리지 않는다
 *   (8) 남기지 않는다: 올린 뒤 · 실패 뒤 · 취소 · 끊기 · 탈퇴 뒤 공개 보관소에 사진이 남지 않는다
 *   (9) 등록: 스위치 표 · 마이그레이션 표 · 탈퇴 길 · 예약 실행 · 화면 글 다섯 언어
 */
const ROOT = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** 가장 작은 JPEG 꼴 — 머리 + SOF0(세로 · 가로) */
function jpeg(width: number, height: number, pad = 0): Uint8Array {
  const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9];
  const bytes = new Uint8Array(head.length + pad); bytes.set(head); return bytes;
}
const ME: IgIdentity = { userId: "user-1", ownerHash: "owner-1" }, OTHER: IgIdentity = { userId: "user-2", ownerHash: "owner-2" };

async function world(env: Record<string, string | undefined> = { INSTAGRAM_PUBLISH_ENABLED: "1" }) {
  const fake = fakeInstagram(), store = new MemoryInstagramStore(), ring = await ephemeralKeyRing(), kept = new Map<string, number>();
  const clock = { at: Date.parse("2026-12-18T03:00:00.000Z") };
  let admitted = 0, storeCalls = 0;
  const deps: InstagramDeps = {
    env, fetch: fake.fetch, now: () => new Date(clock.at), store: () => { storeCalls++; return store; }, keyRing: async () => ring,
    images: () => ({ async put(userId, bytes) { const path = `${userId}/ig-${kept.size}-${Math.random().toString(36).slice(2)}.jpg`; kept.set(path, bytes.length); return { url: `https://files.example/${path}`, path }; }, async remove(paths) { for (const path of paths) kept.delete(path); } }),
    admit: async (_owner, limit) => ++admitted <= limit,
    client: FAKE_INSTAGRAM_CLIENT, ends: FAKE_INSTAGRAM_ENDS, sleep: async () => undefined,
  };
  async function connect(who: IgIdentity = ME) {
    const start = await startInstagramConnect(who, deps);
    const state = new URL(start.redirect!).searchParams.get("state");
    return finishInstagramConnect(who, { code: "the-code#_", state }, start.cookie, deps);
  }
  return { fake, store, deps, kept, clock, connect, storeCalls: () => storeCalls };
}
const only = <T,>(posts: T[]): T => { assert.equal(posts.length, 1); return posts[0]; };

async function main() {
// (1) 꺼져 있으면 없다
for (const env of [{}, { INSTAGRAM_PUBLISH_ENABLED: "0" }, { INSTAGRAM_PUBLISH_ENABLED: "true" }]) {
  const w = await world(env);
  assert.equal((await instagramState(ME, w.deps)).status, 404);
  assert.equal((await startInstagramConnect(ME, w.deps)).status, 404);
  assert.equal((await finishInstagramConnect(ME, { code: "x", state: "y" }, "z", w.deps)).status, 404);
  assert.equal((await createInstagramPost(ME, { caption: "", when: null, photos: [jpeg(1080, 1350)] }, w.deps)).status, 404);
  assert.equal((await cancelInstagramPost(ME, "x", w.deps)).status, 404);
  assert.equal((await disconnectInstagram(ME, w.deps)).status, 404);
  assert.deepEqual(await sweepInstagram(w.deps), { off: true });
  assert.equal(w.storeCalls(), 0, "꺼져 있으면 저장소도 부르지 않는다");
  assert.equal(w.fake.calls.length, 0, "꺼져 있으면 인스타그램을 부르지 않는다");
}
{
  const w = await world();
  assert.equal((await instagramState(null, w.deps)).status, 401);
  assert.equal((await createInstagramPost(null, { caption: "", when: null, photos: [jpeg(1080, 1350)] }, w.deps)).status, 401);
  const row = FEATURE_SWITCHES.find((item) => item.env === "INSTAGRAM_PUBLISH_ENABLED");
  assert.ok(row && row.state !== "on" && row.state !== "secret-on", "스위치 표에 있고, 기본은 꺼짐(Meta 앱 · 심사 · 처리방침 먼저)");
  assert.ok(!/INSTAGRAM_PUBLISH_ENABLED/.test(read("wrangler.jsonc")), "운영 설정에 켜 두지 않았다");
}

// (2) 연결은 내가 시작한 것만
{
  const w = await world();
  const start = await startInstagramConnect(ME, w.deps);
  const url = new URL(start.redirect!), state = url.searchParams.get("state")!;
  assert.equal(url.origin + url.pathname, FAKE_INSTAGRAM_ENDS.authorize);
  assert.equal(url.searchParams.get("scope"), INSTAGRAM_SCOPES.join(","), "받는 권한은 둘뿐");
  assert.deepEqual([...INSTAGRAM_SCOPES], ["instagram_business_basic", "instagram_business_content_publish"], "댓글 · DM 권한은 받지 않는다");
  assert.ok(/^[A-Za-z0-9_-]{43}$/.test(state) && start.cookie!.startsWith(`${state}.`));
  const bad = async (who: IgIdentity | null, query: { code?: string | null; state?: string | null; error?: string | null }, cookie: string | undefined, want: string) => {
    const before = w.fake.calls.length, done = await finishInstagramConnect(who, query, cookie, w.deps);
    assert.equal(done.redirect, `/plan/my/channel?ig=${want}`);
    assert.equal(w.fake.calls.length, before, `${want}: 코드를 바꾸러 가지 않는다`);
    assert.equal(await w.store.account(ME.ownerHash), null);
  };
  await bad(ME, { code: "c", state: "x".repeat(43) }, start.cookie, "IG_STATE");
  await bad(ME, { code: "c", state }, undefined, "IG_STATE");
  await bad(OTHER, { code: "c", state }, start.cookie, "IG_STATE");
  await bad(ME, { code: "c", state }, `${state}.${flipTail(start.cookie!.split(".")[1])}`, "IG_STATE");
  await bad(ME, { state, error: "access_denied" }, start.cookie, "IG_DENIED");
  await bad(ME, { state }, start.cookie, "IG_DENIED");
  w.clock.at += 11 * 60 * 1000;
  await bad(ME, { code: "c", state }, start.cookie, "IG_STATE");
  // 올리기 권한을 못 받았으면 저장하지 않는다
  w.fake.knobs.permissions = "instagram_business_basic";
  assert.equal((await w.connect()).redirect, "/plan/my/channel?ig=IG_SCOPE");
  assert.equal(await w.store.account(ME.ownerHash), null);
  w.fake.knobs.permissions = "instagram_business_basic,instagram_business_content_publish";
  w.fake.knobs.tokenFails = true;
  assert.equal((await w.connect()).redirect, "/plan/my/channel?ig=IG_TOKEN");
  w.fake.knobs.tokenFails = false;
  // 앱 열쇠가 없으면 허락 화면으로 보내지 않는다
  assert.equal((await startInstagramConnect(ME, { ...w.deps, client: null })).redirect, "/plan/my/channel?ig=IG_NOT_READY");
  assert.equal((await w.connect()).redirect, "/plan/my/channel?ig=connected");
  const state1 = await instagramState(ME, w.deps);
  assert.deepEqual((state1.body as { account: unknown }).account, { username: "our.flower.shop", reconnect: false });
  assert.equal((await instagramState(OTHER, w.deps)).body && ((await instagramState(OTHER, w.deps)).body as { account: unknown }).account, null, "남의 연결은 보이지 않는다");
  // 다시 연결하면 줄은 하나
  await w.connect();
  assert.equal(w.store.accounts.size, 1);
}

// (3) 열쇠는 봉인해서만
{
  const w = await world();
  const done = await w.connect();
  const stored = JSON.stringify([...w.store.accounts.values()]);
  for (const secret of ["long-token", "short-token", FAKE_INSTAGRAM_CLIENT.clientSecret, "the-code"]) {
    assert.ok(!stored.includes(secret), `저장된 줄에 ${secret} 평문이 없다`);
    assert.ok(!JSON.stringify(done).includes(secret), "돌아가는 주소에 없다");
    assert.ok(!JSON.stringify(await instagramState(ME, w.deps)).includes(secret), "화면이 읽는 상태에 없다");
  }
  const exchange = w.fake.calls.find((call) => call.url === FAKE_INSTAGRAM_ENDS.token)!;
  assert.ok(exchange.method === "POST" && !exchange.url.includes("secret") && new URLSearchParams(exchange.body).get("code") === "the-code", "코드 끝의 #_ 는 떼고, 앱 시크릿은 본문으로만");
  for (const call of w.fake.calls) assert.ok([FAKE_INSTAGRAM_ENDS.token, FAKE_INSTAGRAM_ENDS.graph].some((base) => call.url.startsWith(base)), `고정 주소만 부른다 — ${call.url.split("?")[0]}`);
  assert.deepEqual([INSTAGRAM.authorize, INSTAGRAM.token, INSTAGRAM.graph], ["https://www.instagram.com/oauth/authorize", "https://api.instagram.com/oauth/access_token", "https://graph.instagram.com"]);
  // 코드 안: 마이그레이션에 평문 열쇠 칸이 없고, 손님이 쓸 수 있는 정책이 없다
  const file = readdirSync(join(ROOT, "supabase/migrations")).find((name) => name.endsWith("_instagram_publish.sql"));
  assert.ok(file, "마이그레이션 파일");
  const sql = read(`supabase/migrations/${file}`);
  assert.ok(!/access_token|refresh_token|\btoken\s+text|secret/i.test(sql.replace(/--.*$/gm, "")), "평문 열쇠 칸이 없다");
  assert.ok(/enable row level security/.test(sql) && /revoke all on[^;]+from public, anon, authenticated/.test(sql) && !/create policy/i.test(sql), "서비스 역할만");
  for (const source of ["lib/instagram/service.ts", "lib/instagram/api.ts", "lib/instagram/server.ts", "lib/instagram/store.ts"]) assert.ok(!/console\.(log|info|warn|error)\([^)]*(token|secret|code\b)/i.test(read(source)), `${source}: 열쇠를 기록하지 않는다`);
  assert.ok(INSTAGRAM_PENDING_COOKIE.length > 0 && /httpOnly: true, secure: true/.test(read("lib/instagram/server.ts")), "진행 쪽지는 자바스크립트로 못 읽는 쿠키");
}

// (4) 받는 사진 · 글
{
  assert.deepEqual(jpegSize(jpeg(1080, 1350)), { width: 1080, height: 1350 });
  assert.equal(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])), null, "PNG 는 받지 않는다");
  assert.equal(photoProblem(jpeg(1080, 1350)), null); assert.equal(photoProblem(jpeg(1080, 1080)), null); assert.equal(photoProblem(jpeg(1080, 566)), null);
  assert.equal(photoProblem(jpeg(1080, 1920)), "IG_PHOTO_RATIO", "9:16 은 피드가 받지 않는다");
  assert.equal(photoProblem(jpeg(1080, 400)), "IG_PHOTO_RATIO"); assert.equal(photoProblem(jpeg(200, 250)), "IG_PHOTO_RATIO");
  assert.equal(photoProblem(new Uint8Array(40)), "IG_PHOTO_TYPE");
  assert.equal(photoProblem(jpeg(1080, 1350, INSTAGRAM_LIMITS.photoBytesMax)), "IG_PHOTO_BIG");
  const w = await world(); await w.connect();
  const send = (input: Partial<{ caption: string; when: number | null; photos: Uint8Array[] }>) => createInstagramPost(ME, { caption: "글", when: null, photos: [jpeg(1080, 1350)], ...input }, w.deps);
  const code = (result: Awaited<ReturnType<typeof send>>) => (result.body as { error?: { code: string } }).error?.code;
  assert.equal(code(await send({ photos: [] })), "IG_PHOTO_COUNT");
  assert.equal(code(await send({ photos: Array.from({ length: 11 }, () => jpeg(1080, 1350)) })), "IG_PHOTO_COUNT");
  assert.equal(code(await send({ photos: [jpeg(1080, 1350), new Uint8Array(30)] })), "IG_PHOTO_TYPE");
  assert.equal(code(await send({ caption: "가".repeat(2201) })), "IG_CAPTION_LONG");
  assert.equal(code(await send({ when: w.clock.at + INSTAGRAM_LIMITS.farMs + 60_000 })), "IG_WHEN_FAR");
  assert.equal(code(await send({ when: w.clock.at - 60 * 60 * 1000 })), "IG_WHEN_PAST", "지난 날의 예약을 '바로 올리기'로 바꾸지 않는다");
  assert.equal(code(await send({ when: Number.NaN })), "IG_WHEN");
  assert.equal(code(await createInstagramPost(OTHER, { caption: "", when: null, photos: [jpeg(1080, 1350)] }, w.deps)), "IG_NOT_CONNECTED");
  assert.equal(w.kept.size, 0, "거절한 글의 사진은 보관소에 가지 않는다");
  assert.equal(w.fake.published.length, 0);
}

// (5-1) 글 번호 — 화면이 정한 같은 번호는 한 번만 받는다(답을 못 받은 화면이 다시 보내도 글은 하나) · 글 하나 읽기는 내 것만
{
  const ID = "11111111-2222-4333-8444-555555555555";
  const w = await world(); await w.connect();
  const input = () => ({ id: ID, caption: "글", when: null, photos: [jpeg(1080, 1350)] });
  const first = await createInstagramPost(ME, input(), w.deps);
  assert.equal(first.status, 200); assert.equal((first.body as { post: { id: string } }).post.id, ID);
  const again = await createInstagramPost(ME, input(), w.deps);
  assert.equal(again.status, 200); assert.equal((again.body as { post: { id: string } }).post.id, ID);
  assert.equal(w.fake.published.length, 1, "같은 번호는 한 번만 올라간다");
  assert.equal((await createInstagramPost(ME, { ...input(), id: "../x" }, w.deps)).status, 400);
  assert.equal((await readInstagramPostOne(ME, ID, w.deps)).status, 200);
  assert.equal((await readInstagramPostOne(OTHER, ID, w.deps)).status, 404);
  assert.equal((await readInstagramPostOne(ME, "22222222-2222-4333-8444-555555555555", w.deps)).status, 404);
  const route = readFileSync(join(process.cwd(), "app/api/instagram/posts/[id]/route.ts"), "utf8");
  assert.match(route, /readBrowserPost\(.*\) : await readInstagramPostOne\(/, "글 하나 읽기는 두 길 모두");
}

// (5) 한 번만 올라간다 · (6) 올라간 뒤에만 · (8) 남기지 않는다
{
  // 바로 올리기 — 한 장
  const w = await world(); await w.connect();
  const now = await createInstagramPost(ME, { caption: "<딸기 밀피유>\n오늘부터 나와요", when: null, photos: [jpeg(1080, 1350)] }, w.deps);
  const view = (now.body as { post: ReturnType<typeof postView> }).post;
  assert.deepEqual([now.status, view.state, view.line, view.photos], [200, "published", "<딸기 밀피유>", 1]);
  assert.match(view.link ?? "", /^https:\/\/www\.instagram\.com\//);
  assert.equal(only(w.fake.published).caption, "<딸기 밀피유>\n오늘부터 나와요");
  assert.match(only(w.fake.published).images[0], /^https:\/\/files\.example\/user-1\/ig-/);
  assert.equal(w.kept.size, 0, "올린 뒤 공개 보관소의 사진을 지운다");
  assert.deepEqual(await sweepInstagram(w.deps), { off: false, claimed: 0, published: 0, waiting: 0, retry: 0, failed: 0, missed: 0, refreshed: 0 });
  assert.equal(w.fake.published.length, 1, "예약 실행이 다시 올리지 않는다");

  // 예약 — 여러 장. 때가 되기 전에는 인스타그램에 아무것도 보내지 않는다
  const when = w.clock.at + 3 * 24 * 60 * 60 * 1000, calls = w.fake.calls.length;
  const later = await createInstagramPost(ME, { caption: "주말 행사", when, photos: [jpeg(1080, 1350), jpeg(1080, 1350), jpeg(1080, 1350)] }, w.deps);
  const queued = (later.body as { post: ReturnType<typeof postView> }).post;
  assert.deepEqual([queued.state, queued.at, queued.link, queued.photos], ["scheduled", when, null, 3]);
  assert.equal(w.fake.calls.length, calls, "예약만 했을 때는 인스타그램을 부르지 않는다");
  assert.equal(w.kept.size, 3);
  assert.equal((await sweepInstagram(w.deps) as { claimed: number }).claimed, 0);
  w.clock.at = when + 1000;
  // 두 실행기가 동시에 돈다 — 글은 하나
  const [a, b] = await Promise.all([sweepInstagram(w.deps), sweepInstagram(w.deps)]) as { claimed: number; published: number }[];
  assert.equal(a.claimed + b.claimed, 1, "같은 줄은 한 실행기만 집는다");
  assert.equal(a.published + b.published, 1);
  assert.equal(w.fake.published.length, 2);
  assert.equal(w.fake.published[1].images.length, 3, "여러 장은 한 글(묶음)로");
  assert.equal(w.fake.published[1].caption, "주말 행사");
  assert.equal(w.kept.size, 0);
  const rows = await w.store.posts(ME.ownerHash, 20);
  assert.ok(rows.every((row) => row.status === "published" && row.imagePaths.length === 0 && row.claimedUntil === null));
}
{
  // 올린 답을 놓쳤다 — 글은 올라갔고, 다음 차례는 다시 올리지 않고 '올라감'으로 맞춘다
  const w = await world(); await w.connect();
  w.fake.knobs.dropPublishAnswer = true;
  const sent = await createInstagramPost(ME, { caption: "답을 놓친 글", when: null, photos: [jpeg(1080, 1080)] }, w.deps);
  const view = (sent.body as { post: ReturnType<typeof postView> }).post;
  assert.equal(view.state, "sending", "답을 못 받았으면 올렸다고 말하지 않는다");
  assert.equal(w.fake.published.length, 1);
  w.clock.at += 5 * 60 * 1000;
  assert.equal((await sweepInstagram(w.deps) as { published: number }).published, 1);
  assert.equal(w.fake.published.length, 1, "두 번 올라가지 않는다");
  assert.equal(only(await w.store.posts(ME.ownerHash, 5)).status, "published");
  assert.equal(w.kept.size, 0);
}
{
  // 올리기를 요청한 뒤(답을 놓침) 끝내 확인하지 못한 줄 — '올리지 못했어요'가 아니라 '확인하지 못함'(다시 보내기 단추가 나오지 않는다)
  const w = await world(); await w.connect();
  w.fake.knobs.dropPublishAnswer = true;
  const sent = await createInstagramPost(ME, { caption: "확인하지 못한 글", when: null, photos: [jpeg(1080, 1080)] }, w.deps);
  assert.equal((sent.body as { post: ReturnType<typeof postView> }).post.state, "sending");
  // 다음 차례에는 Meta 가 연결이 끊겼다고 답한다(다시 해 볼 수 없는 오류) — 올라갔는지 알 길이 없다
  w.fake.knobs.graphError = { status: 400, code: 190 };
  w.clock.at += 5 * 60 * 1000;
  await sweepInstagram(w.deps);
  const row = only(await w.store.posts(ME.ownerHash, 5));
  assert.equal(row.status, "failed"); assert.equal(row.errorCode, "IG_UNSURE");
  const view = postView(row, new Date(w.clock.at));
  assert.equal(view.state, "unsure"); assert.equal(igSendView(view.id, view, undefined).buttons, false);
  assert.equal(w.fake.published.length, 1);
  // 요청하기 전의 실패는 그대로 실패(다시 보낼 수 있다)
  const w2 = await world(); await w2.connect();
  w2.fake.knobs.statuses = ["ERROR"];
  const bad = await createInstagramPost(ME, { caption: "사진이 안 되는 글", when: null, photos: [jpeg(1080, 1080)] }, w2.deps);
  assert.equal((bad.body as { post: ReturnType<typeof postView> }).post.state, "failed");
}
{
  // 준비가 늦다 — 기다렸다가 같은 그릇으로 잇는다(그릇을 새로 만들지 않는다)
  const w = await world(); await w.connect();
  w.fake.knobs.statuses = Array.from({ length: INSTAGRAM_LIMITS.inlineChecks + 1 }, () => "IN_PROGRESS" as const);
  const sent = await createInstagramPost(ME, { caption: "늦는 글", when: null, photos: [jpeg(1080, 1350)] }, w.deps);
  assert.equal((sent.body as { post: ReturnType<typeof postView> }).post.state, "sending");
  assert.equal(w.fake.published.length, 0);
  const made = w.fake.calls.filter((call) => call.method === "POST" && call.url.endsWith("/media")).length;
  w.clock.at += 5 * 60 * 1000;
  assert.equal((await sweepInstagram(w.deps) as { published: number }).published, 1);
  assert.equal(w.fake.calls.filter((call) => call.method === "POST" && call.url.endsWith("/media")).length, made, "그릇을 다시 만들지 않는다");
  assert.equal(w.fake.published.length, 1);
}

// (6) 화면 글 — '올렸어요'는 published 에만, '예약'은 때가 안 된 줄에만
{
  const base: IgPost = { id: "p", ownerHash: "o", accountId: "a", caption: "첫 줄\n둘째 줄", imagePaths: [], imageUrls: ["u"], publishAt: "2026-12-20T00:00:00.000Z", claimedUntil: null, status: "scheduled", attempts: 0, containerId: null, childIds: [], mediaId: null, permalink: "https://www.instagram.com/p/x/", errorCode: "IG_UNREACHABLE", createdAt: "2026-12-18T00:00:00.000Z", publishedAt: null };
  assert.equal(postView(base, new Date("2026-12-19T00:00:00Z")).state, "scheduled");
  assert.equal(postView(base, new Date("2026-12-20T00:00:01Z")).state, "sending");
  assert.equal(postView(base, new Date("2026-12-21T00:00:00Z")).link, null, "올라가지 않은 글에는 보기 주소가 없다");
  assert.equal(postView(base, new Date("2026-12-21T00:00:00Z")).error, null, "다시 해 보는 중의 실패 이름은 보이지 않는다");
  assert.equal(postView({ ...base, status: "failed", errorCode: "IG_LIMIT" }, new Date()).error, "IG_LIMIT");
  assert.deepEqual(Object.keys(IG_STATE_KEYS).sort(), ["failed", "published", "scheduled", "sending", "unsure"]);
  for (const [locale, table] of Object.entries(CATALOGS)) {
    const said = (key: string) => (table as Record<string, string>)[key] ?? "";
    const done = /올렸어요|\bposted\b|投稿しました|已发布|đã đăng/i, booked = /예약|scheduled|予約|预约|lên lịch/i;
    assert.match(said(IG_STATE_KEYS.published), done, `${locale}: 올라간 줄의 글`);
    for (const state of ["scheduled", "sending", "failed", "unsure"] as const) assert.ok(!done.test(said(IG_STATE_KEYS[state])), `${locale}: ${state} 줄은 올렸다고 말하지 않는다`);
    assert.match(said(IG_STATE_KEYS.scheduled), booked, `${locale}: 예약 줄의 글`);
    // 올렸다 · 예약됐다는 글은 channel.ig.state.* 밖의 내 채널 글에 없다(단추 이름 '지금 올리기 · 예약하기'는 할 일이지 한 일이 아니다)
    for (const [key, value] of Object.entries(table)) if (key.startsWith("channel.") && !key.startsWith("channel.ig.state.")) assert.ok(!/올렸어요|예약됐어요|예약됨|\b(posted|published)\b|投稿しました|予約しました|已发布|已預約|已预约|đã đăng|đã lên lịch/i.test(value), `${locale} ${key}: 한 일처럼 말하지 않는다`);
    for (const key of Object.keys(CATALOGS.ko)) if (key.startsWith("channel.ig.")) assert.ok(said(key), `${locale}: ${key} 가 있다`);
  }
  assert.equal(t("ko", "channel.ig.state.published"), "올렸어요");
  // 화면은 서버가 준 상태를 표로만 글로 바꾼다 — 제 손으로 '올렸어요'를 고르지 않는다
  const panel = read("app/plan/my/channel/Instagram.tsx");
  assert.ok(panel.includes("IG_STATE_KEYS[") && !/channel\.ig\.state\.published/.test(panel), "화면은 상태 → 글 표(IG_STATE_KEYS)로만 말한다");
}

// (7) 실패는 그대로 말하고 멈춘다
{
  const cases: [{ status: number; code: number; subcode?: number }, string, boolean][] = [[{ status: 400, code: 190 }, "IG_RECONNECT", false], [{ status: 400, code: 9, subcode: 2207042 }, "IG_LIMIT", false], [{ status: 400, code: 4 }, "IG_LIMIT", false], [{ status: 400, code: 36003 }, "IG_MEDIA", false], [{ status: 500, code: 2 }, "IG_UNREACHABLE", true]];
  for (const [graphError, want, retry] of cases) {
    const w = await world(); await w.connect();
    w.fake.knobs.graphError = graphError;
    const sent = await createInstagramPost(ME, { caption: "글", when: null, photos: [jpeg(1080, 1350)] }, w.deps);
    const view = (sent.body as { post: ReturnType<typeof postView> }).post;
    if (!retry) {
      assert.deepEqual([view.state, view.error], ["failed", want]);
      assert.equal(w.kept.size, 0, `${want}: 실패한 글의 사진을 지운다`);
      const before = w.fake.calls.length;
      w.clock.at += 10 * 60 * 1000;
      await sweepInstagram(w.deps);
      assert.equal(w.fake.calls.length, before, `${want}: 다시 두드리지 않는다`);
      if (want === "IG_RECONNECT") {
        assert.deepEqual(((await instagramState(ME, w.deps)).body as { account: unknown }).account, { username: "our.flower.shop", reconnect: true }, "다시 연결을 청한다");
        w.fake.knobs.graphError = null;
        assert.equal(((await createInstagramPost(ME, { caption: "글", when: null, photos: [jpeg(1080, 1350)] }, w.deps)).body as { error: { code: string } }).error.code, "IG_RECONNECT");
      }
    } else {
      assert.equal(view.state, "sending");
      for (let round = 0; round < INSTAGRAM_LIMITS.attemptsMax + 2; round++) { w.clock.at += 5 * 60 * 1000; await sweepInstagram(w.deps); }
      const row = only(await w.store.posts(ME.ownerHash, 5));
      assert.deepEqual([row.status, row.errorCode, row.attempts], ["failed", "IG_UNREACHABLE", INSTAGRAM_LIMITS.attemptsMax], "닿지 못함은 몇 번만 다시");
      assert.equal(w.kept.size, 0);
    }
    assert.equal(w.fake.published.length, 0);
  }
  // 그릇이 ERROR 면 사진 거절
  const w = await world(); await w.connect();
  w.fake.knobs.statuses = ["ERROR"];
  assert.equal(((await createInstagramPost(ME, { caption: "", when: null, photos: [jpeg(1080, 1350)] }, w.deps)).body as { post: { error: string } }).post.error, "IG_MEDIA");
  // 너무 늦은 예약은 올리지 않는다
  const when = w.clock.at + 60 * 60 * 1000;
  await createInstagramPost(ME, { caption: "늦은 예약", when, photos: [jpeg(1080, 1350)] }, w.deps);
  w.clock.at = when + INSTAGRAM_LIMITS.lateMs + 60_000;
  assert.equal((await sweepInstagram(w.deps) as { missed: number }).missed, 1);
  assert.equal(w.fake.published.length, 0);
  assert.equal((await w.store.posts(ME.ownerHash, 5)).find((row) => row.caption === "늦은 예약")?.errorCode, "IG_MISSED");
  assert.equal(w.kept.size, 0);
  // 하루 수 · 기다리는 예약 수
  const many = await world(); await many.connect();
  for (let index = 0; index < INSTAGRAM_LIMITS.postsPerDay; index++) assert.equal((await createInstagramPost(ME, { caption: `글 ${index}`, when: many.clock.at + (index + 1) * 3_600_000, photos: [jpeg(1080, 1350)] }, many.deps)).status, 200);
  assert.equal(((await createInstagramPost(ME, { caption: "넘침", when: many.clock.at + 3_600_000, photos: [jpeg(1080, 1350)] }, many.deps)).body as { error: { code: string } }).error.code, "IG_DAILY");
  assert.ok(INSTAGRAM_LIMITS.postsPerDay < 50 && INSTAGRAM_LIMITS.photosMax <= 20 && INSTAGRAM_LIMITS.captionMax === 2200, "우리 상한은 Meta 상한 안");
}

// (8) 취소 · 끊기 · 탈퇴 · 열쇠 새로 고침
{
  const w = await world(); await w.connect();
  const when = w.clock.at + 86_400_000;
  const id = ((await createInstagramPost(ME, { caption: "취소할 글", when, photos: [jpeg(1080, 1350), jpeg(1080, 1350)] }, w.deps)).body as { post: { id: string } }).post.id;
  assert.equal((await cancelInstagramPost(OTHER, id, w.deps)).status, 404, "남의 글은 취소하지 못한다");
  assert.equal((await cancelInstagramPost(ME, "../x", w.deps)).status, 404);
  assert.equal((await cancelInstagramPost(ME, id, w.deps)).status, 200);
  assert.equal(w.kept.size, 0);
  w.clock.at = when + 1000;
  assert.equal((await sweepInstagram(w.deps) as { claimed: number }).claimed, 0, "취소한 글은 올라가지 않는다");
  const done = ((await createInstagramPost(ME, { caption: "올린 글", when: null, photos: [jpeg(1080, 1350)] }, w.deps)).body as { post: { id: string } }).post.id;
  assert.equal((await cancelInstagramPost(ME, done, w.deps)).status, 404, "올라간 글을 지웠다고 말하지 않는다");
  await createInstagramPost(ME, { caption: "남은 예약", when: w.clock.at + 86_400_000, photos: [jpeg(1080, 1350)] }, w.deps);
  assert.equal(w.kept.size, 1);
  assert.equal((await disconnectInstagram(ME, w.deps)).status, 200);
  assert.equal(w.kept.size, 0, "끊으면 올리지 않은 글의 사진도 지운다");
  assert.equal(await w.store.account(ME.ownerHash), null);
  assert.equal((await w.store.posts(ME.ownerHash, 20)).filter((row) => row.status === "scheduled").length, 0);
  // 탈퇴
  await w.connect();
  await createInstagramPost(ME, { caption: "탈퇴 전 예약", when: w.clock.at + 86_400_000, photos: [jpeg(1080, 1350)] }, w.deps);
  await removeOwnerInstagram(ME.ownerHash, w.store, w.deps.images());
  assert.deepEqual([w.kept.size, w.store.accounts.size, (await w.store.posts(ME.ownerHash, 20)).length], [0, 0, 0]);
  // 열쇠 새로 고침 — 받은 지 하루가 지나고 끝나기 30일 전부터. 고친 열쇠도 봉인해서
  const r = await world(); await r.connect();
  await sweepInstagram(r.deps);
  assert.equal(r.fake.knobs.refreshes, 0, "방금 받은 열쇠는 고치지 않는다");
  r.clock.at += 35 * 86_400_000;
  assert.equal((await sweepInstagram(r.deps) as { refreshed: number }).refreshed, 1);
  await sweepInstagram(r.deps);
  assert.equal(r.fake.knobs.refreshes, 1, "5분마다 두드리지 않는다");
  assert.ok(!JSON.stringify([...r.store.accounts.values()]).includes("long-token"));
  assert.equal((await createInstagramPost(ME, { caption: "고친 열쇠로", when: null, photos: [jpeg(1080, 1350)] }, r.deps)).status, 200);
  assert.equal(r.fake.published.length, 1);
  assert.equal(r.fake.calls.at(-1)!.auth, "Bearer long-token-2", "고친 열쇠로 부른다");
  r.clock.at += 70 * 86_400_000;
  await sweepInstagram(r.deps);
  assert.equal(((await instagramState(ME, r.deps)).body as { account: { reconnect: boolean } }).account.reconnect, true, "끝난 열쇠는 다시 연결을 청한다");
}

// (9) 등록
{
  const file = readdirSync(join(ROOT, "supabase/migrations")).find((name) => name.endsWith("_instagram_publish.sql"))!;
  const check = MIGRATION_CHECKS.find((item) => item.file === file);
  assert.ok(check && check.onlyWhen?.env === "INSTAGRAM_PUBLISH_ENABLED" && ["instagram_accounts", "instagram_posts"].every((table) => check.tables?.includes(table)), "마이그레이션 표 — 켰을 때만 본다");
  { const gone = read("lib/account-delete.ts"); assert.ok(/from\("instagram_posts"\)\.delete\(\)/.test(gone) && /optionalDelete\("instagram_accounts"/.test(gone) && /removeLandingImages\(\(\(instagramPosts/.test(gone), "탈퇴 길이 연결 · 글 · 사진을 지운다"); }
  assert.ok(/step\("instagram_publish"/.test(read("lib/plan-builder/section-service.ts")), "5분 예약 실행에 걸려 있다");
  for (const route of ["app/api/instagram/connect/route.ts", "app/api/instagram/connect/callback/route.ts", "app/api/instagram/posts/route.ts", "app/api/instagram/posts/[id]/route.ts"]) {
    const source = read(route);
    assert.ok(/instagramDeps/.test(source) && /agentIdentity\(\)/.test(source), `${route}: 같은 문 · 같은 로그인`);
    if (!route.includes("callback") && /export async function (POST|DELETE)/.test(source)) assert.ok(/crossSiteBlocked\(/.test(source), `${route}: 다른 사이트가 건 요청은 받지 않는다`);
  }
  assert.ok(/sec-fetch-site/.test(read("app/api/instagram/connect/route.ts")), "연결 시작은 다른 사이트에서 건 이동을 받지 않는다");
}

console.log("instagram-publish: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
