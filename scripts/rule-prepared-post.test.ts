import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkAction, type GuardContext } from "../lib/agent/run/guard";
import { AgentRun } from "../lib/agent/run/runner";
import { POST_LIMITS, PUBLISH_SITES, publishButton, publishDone, type PostProgress } from "../lib/agent/run/prepared-post";
import { customTools, postTools, POST_RULES } from "../lib/agent/run/claude-brain";
import type { AgentAction, Brain, BrainInput, BrowserDriver, Observation, ScreenElement, ScreenRead } from "../lib/agent/run/types";
import { cleanPost } from "./agent-runner/remote/core";
import { browserPostView, browserState, cancelBrowserPost, createBrowserPost, readBrowserPost, sweepBrowserPosts, type BrowserDeps, type IgRunView, type IgWho } from "../lib/instagram/browser";
import { MemoryIgBrowserStore } from "../lib/instagram/browser-store";
import { INSTAGRAM_LIMITS } from "../lib/instagram/config";
import { IG_ERROR_KEYS, IG_STATE_KEYS, igSendStage, igSendView, readInstagramPost, sendInstagram } from "../lib/channel/instagram-view";
import { AI_CONSENT_ROUTES } from "../lib/consent/ai-routes";
import { CATALOGS, t } from "../lib/i18n";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";
import { FEATURE_SWITCHES } from "../ops/feature-switches";

/*
 * 준비된 게시물(인스타그램에 대신 올리기 · 브라우저 제어 길)의 규칙 — 바깥으로 아무것도 보내지 않는다(가짜 화면 · 대본 두뇌 · 메모리 저장소).
 *   (1) 공개 글을 올리는 단추는 표의 것: 준비된 게시물 일이 아니면 늘 손님이 직접(승인 카드 · hand) — 어떤 단계(알아서 포함)에서도 엔진이 누르지 않는다
 *   (2) 준비된 게시물 일에서도 순서대로만: 사진 → 글 → 만들기 창의 올리기 단추 한 번. 두 번 누르지 않는다. 두뇌가 직접 치는 글 · 다른 사이트는 막는다
 *   (3) 사진 · 글은 엔진만 쥔다: 두뇌 입력 · 걸음 기록 · 상태 어디에도 글과 파일 경로가 없다. 도구 입력에 값 칸이 없다
 *   (4) 올라간 것을 본 뒤에만 끝낸다: 엔진은 '공유되었습니다'를 본 뒤 스스로 끝내고(confirmed), 못 봤으면 confirmed 가 아니다
 *   (5) 작업 서버는 우리 보관소의 사진 주소만 받는다: 다른 호스트 · http · 쿼리 · 경로 밖 · 장수 · 글 길이
 *   (6) 꺼져 있으면 없다(404 · 예약 실행은 저장소도 부르지 않는다) · 연결이 없으면 올리지 않는다
 *   (7) 한 번만 띄운다: 같은 글을 두 실행기가 집어도 서버 브라우저는 한 번. 바빠서 못 띄우면 다음 차례에 다시(상한까지)
 *   (8) 올라간 뒤에만 올렸다고 말한다: published 는 confirmed 뿐 · 눌렀는데 못 봤으면 IG_UNSURE(다시 올리지 않는다) · 로그인이 풀렸으면 IG_RECONNECT · 늦은 예약은 IG_MISSED
 *   (9) 남기지 않는다: 올린 뒤 · 실패 뒤 · 취소 뒤 공개 보관소에 사진이 없다
 *   (11) 독립 대조 지적(2026-12-19): 시작 요청의 답이 늦어도 다시 띄우지 않는다 · 다른 일을 멈추지 않는다 · 글자를 만들거나 지우는 키가 없다 · 사진 · 글은 만들기 창에서만 · 이름 없는 단추로 올라가도 '확인하지 못함' 쪽
 *   (10) 등록: 스위치 표 · 마이그레이션 표 · AI 동의 표 · 탈퇴 길 · 5분 실행 · 화면 글 다섯 언어 · 손님 몸통에서 post 를 읽지 않는다
 */
const ROOT = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const IG = "https://www.instagram.com/";
const el = (label: string, x: number, y: number, kind: ScreenElement["kind"] = "button"): ScreenElement => ({ label, kind, rect: { x: x - 40, y: y - 15, w: 80, h: 30 } });
const SHARE = el("공유하기", 900, 60), NEXT = el("다음", 900, 60), PICK = el("컴퓨터에서 선택", 640, 500), NEW = el("게시물", 60, 400);
const obs = (text: string, elements: ScreenElement[], url = IG): Observation => ({ url, title: "Instagram", text, elements, focused: null });
const ctx = (observation: Observation, post: PostProgress | null, more: Partial<GuardContext> = {}): GuardContext => ({ observation, allow: ["instagram.com"], allowedTexts: [], typing: "free", post, pin: true, ...more });
const press = (target: ScreenElement): AgentAction => ({ kind: "click", x: target.rect.x + 40, y: target.rect.y + 15 });
const CREATE = "새 게시물 만들기 문구 입력...";

/** 가짜 인스타그램 화면 — 홈 → 만들기 창 → 자르기 → 편집 → 문구 → 공유됨. 파일 · 글이 실제로 들어왔는지 적어 둔다 */
function fakeInstagram(opts: { neverConfirms?: boolean; icon?: boolean; throws?: boolean } = {}) {
  type Screen = "home" | "pick" | "crop" | "edit" | "caption" | "shared" | "stuck";
  let screen = "home" as Screen, focus = false;
  const got = { files: [] as string[], text: "", shares: 0, typed: [] as string[] };
  const screens: Record<Screen, () => ScreenRead> = {
    home: () => ({ text: "홈 릴스 메시지", elements: [NEW, el("공유하기", 300, 700)], focused: null }),
    pick: () => ({ text: "새 게시물 만들기 사진과 동영상을 여기에 끌어다 놓으세요", elements: [PICK], focused: null }),
    crop: () => ({ text: "자르기", elements: [NEXT], focused: null }),
    edit: () => ({ text: "편집", elements: [NEXT], focused: null }),
    // icon: 올리기 단추에 이름이 없다(그림 단추)
    caption: () => ({ text: CREATE, elements: [opts.icon ? { ...SHARE, label: "" } : SHARE], focused: null }),
    shared: () => ({ text: "게시물이 공유되었습니다.", elements: [], focused: null }),
    stuck: () => ({ text: "문제가 발생했습니다. 다시 시도해보세요.", elements: [], focused: null }),
  };
  const hit = (x: number, y: number) => screens[screen]().elements.find((item) => x >= item.rect.x && x <= item.rect.x + item.rect.w && y >= item.rect.y && y <= item.rect.y + item.rect.h);
  const driver: BrowserDriver = {
    async open() {}, async goto() { screen = "home"; }, async screenshot() { return new Uint8Array(); },
    async click(x, y) {
      const target = hit(x, y);
      if (screen === "home" && target === NEW) screen = "pick";
      else if (screen === "crop" && target === NEXT) screen = "edit";
      else if (screen === "edit" && target === NEXT) screen = "caption";
      else if (screen === "caption" && target && target.rect.x === SHARE.rect.x) { got.shares++; screen = opts.neverConfirms ? "stuck" : "shared"; if (opts.throws) throw new Error("click lost"); }
      else if (screen === "caption" && !target) focus = true;
    },
    async type(text) { got.typed.push(text); }, async key() {}, async scroll() {}, async select() { return false; },
    async attach(x, y, paths) { if (screen !== "pick" || hit(x, y) !== PICK) return false; got.files = [...paths]; screen = "crop"; return true; },
    async putText(text) { if (screen !== "caption" || !focus) return false; got.text = text; return true; },
    async url() { return IG; }, async title() { return "Instagram"; }, async read() { return screens[screen](); },
    async human() {}, async exportSession() { return ""; }, async restoreSession() {}, async close() {},
  };
  return { driver, got, at: () => screen };
}
/** 대본 두뇌 — 화면을 보고 다음 걸음을 고른다(사진 · 글 값은 받은 적이 없다). 받은 입력을 모두 적어 둔다 */
function scriptedBrain(seen: BrainInput[], extra: { doubleShare?: boolean } = {}): Brain {
  let clickedBox = false;
  return { async next(input) {
    seen.push(JSON.parse(JSON.stringify(input)) as BrainInput);
    const has = (label: string) => input.observation.elements?.find((item) => item.label === label);
    if (has("컴퓨터에서 선택")) return { kind: "attach", x: 640, y: 500 };
    if (has("다음")) return press(NEXT);
    if (input.observation.text?.includes("문구 입력")) {
      if (!input.post?.texted) { if (!clickedBox) { clickedBox = true; return { kind: "click", x: 640, y: 300 }; } return { kind: "put_post_text" }; }
      return press(SHARE);
    }
    if (has("게시물")) return press(NEW);
    return extra.doubleShare ? press(SHARE) : { kind: "wait", ms: 0 };
  } };
}
const FILES = ["/work/run/r/files/post-1.jpg", "/work/run/r/files/post-2.jpg"], CAPTION = "오늘 들어온 튤립이에요 🌷\n망원동에서 만나요";
const runPost = (site: ReturnType<typeof fakeInstagram>, seen: BrainInput[], more: { caption?: string; maxSteps?: number } = {}) => new AgentRun({
  id: "r", task: { goal: "인스타그램에 준비된 게시물 올리기", start: IG }, vault: {}, brain: scriptedBrain(seen), driver: site.driver, allow: ["instagram.com"], pin: true,
  post: { files: FILES, caption: more.caption ?? CAPTION }, sleep: async () => {}, stepDelayMs: 0, limits: { maxSteps: more.maxSteps ?? 30, maxRepeat: 3 },
}).start();

/** 가장 작은 JPEG 꼴 — 머리 + SOF0(세로 · 가로) */
function jpeg(width: number, height: number): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
}
const ME: IgWho = { userId: "11111111-1111-4111-8111-111111111111", email: "me@example.com", ownerHash: "owner-1-owner-1-owner-1" };
function world(env: Record<string, string | undefined> = { INSTAGRAM_BROWSER_POST_ENABLED: "1" }) {
  const store = new MemoryIgBrowserStore(), kept = new Map<string, number>(), clock = { at: Date.parse("2026-12-18T03:00:00.000Z") };
  const runs = new Map<string, IgRunView>(), knobs = { connected: true, busy: 0, lost: false, consent: true, storeCalls: 0, starts: [] as string[], stops: [] as string[], captions: [] as string[] };
  const deps: BrowserDeps = {
    env, now: () => new Date(clock.at), store: () => { knobs.storeCalls++; return store; },
    images: () => ({ async put(userId, bytes) { const path = `${userId}/ig-${kept.size}-${Math.random().toString(36).slice(2)}.jpg`; kept.set(path, bytes.length); return { url: `https://files.example/storage/v1/object/public/landing-images/${path}`, path }; }, async remove(paths) { for (const path of paths) kept.delete(path); } }),
    admit: async () => true,
    connection: async () => ({ connected: knobs.connected, canConnect: true }),
    whoFor: async (post) => (knobs.consent ? { ...ME, userId: post.userId, ownerHash: post.ownerHash } : null),
    async start(_who, post) {
      if (knobs.busy > 0) { knobs.busy--; return { ok: false, started: "no", retry: true }; }
      // 작업 서버는 시작했는데 답이 늦어 못 받았다
      if (knobs.lost) { knobs.starts.push(post.id); return { ok: false, started: "unknown", retry: false }; }
      const runId = `run-${knobs.starts.length + 1}`; knobs.starts.push(post.id); knobs.captions.push(post.caption);
      runs.set(runId, { status: "running", login: false, post: { shared: false, confirmed: false } });
      return { ok: true, runId };
    },
    read: async (_who, runId) => runs.get(runId) ?? null,
    stop: async (_who, runId) => { knobs.stops.push(runId); },
  };
  const send = (when: number | null, caption = "튤립 들어왔어요") => createBrowserPost(ME, { caption, when, photos: [jpeg(1080, 1350), jpeg(1080, 1350)] }, deps);
  return { store, kept, clock, runs, knobs, deps, send };
}
const postOf = (result: Awaited<ReturnType<typeof createBrowserPost>>) => { assert.equal(result.status, 200, JSON.stringify(result.body)); return (result.body as { post: ReturnType<typeof browserPostView> }).post; };

async function main() {
  // (1) 공개 글을 올리는 단추 — 준비된 게시물 일이 아니면 어떤 단계에서도 손님이 직접
  assert.equal(publishButton(SHARE, IG), true);
  assert.equal(publishButton(el("Share", 1, 1), "https://instagram.com/x"), true);
  assert.equal(publishButton(SHARE, "https://example.com/"), false, "다른 사이트의 '공유하기'는 이 표의 단추가 아니다");
  assert.equal(publishButton(el("공유하기 대상 추가", 1, 1), IG), false);
  assert.equal(publishButton(el("공유하기", 1, 1, "input"), IG), false);
  for (const autonomy of ["ask_all", "ask_irreversible", "max_auto"]) {
    const verdict = checkAction(press(SHARE), ctx(obs(CREATE, [SHARE]), null, { autonomy, pin: false }));
    assert.equal(verdict.verdict, "ask", `준비된 게시물 일이 아니면 묻는다(${autonomy})`);
    assert.equal(verdict.verdict === "ask" && verdict.ask.kind === "approve" && verdict.ask.tier, "hand", "엔진이 누르지 않는다 — 손님이 직접");
  }
  for (const row of PUBLISH_SITES) { assert.match(row.start, /^https:\/\//); assert.ok(row.button.source.startsWith("^") && row.button.source.endsWith("$"), "단추 글은 통째로 맞춘다"); }

  // (2) 순서대로만 · 한 번만
  const ready: PostProgress = { attached: true, texted: true, shared: false, confirmed: false };
  const at = (post: PostProgress, action: AgentAction, observation = obs(CREATE, [SHARE, PICK])) => checkAction(action, ctx(observation, post)).verdict;
  assert.equal(at({ ...ready, attached: false, texted: false }, press(SHARE)), "block", "사진 전에는 올리기를 누르지 않는다");
  assert.equal(at({ ...ready, texted: false }, press(SHARE)), "block", "글 전에는 올리기를 누르지 않는다");
  assert.equal(at(ready, press(SHARE)), "allow");
  assert.equal(at({ ...ready, shared: true }, press(SHARE)), "block", "두 번 누르지 않는다");
  assert.equal(at(ready, press(el("공유하기", 300, 700)), obs("홈 릴스", [el("공유하기", 300, 700)])), "block", "만들기 창이 아닌 화면의 '공유하기'(남의 글 보내기)는 누르지 않는다");
  assert.equal(at({ ...ready, attached: false, texted: false }, { kind: "attach", x: 640, y: 500 }), "allow");
  // 만들기 창을 여는 단추('게시물')는 준비된 게시물 일에서 사진 전에만 묻지 않는다 — 다른 일에서는 여느 제출 단추처럼 묻는다
  assert.equal(at({ ...ready, attached: false, texted: false }, press(NEW), obs("홈", [NEW])), "allow");
  assert.equal(at(ready, press(NEW), obs("홈", [NEW])), "ask");
  assert.equal(checkAction(press(NEW), ctx(obs("홈", [NEW]), null)).verdict, "ask");
  assert.equal(at({ ...ready, attached: false, texted: false }, press(el("게시", 60, 400)), obs("홈", [el("게시", 60, 400)])), "ask", "표에 없는 이름은 그대로 묻는다");
  assert.equal(at(ready, { kind: "attach", x: 640, y: 500 }), "block", "사진은 한 번만");
  assert.equal(at({ ...ready, attached: false, texted: false }, { kind: "put_post_text" }), "block", "글은 사진 뒤에");
  assert.equal(at({ ...ready, texted: false }, { kind: "put_post_text" }), "allow");
  assert.equal(at(ready, { kind: "put_post_text" }), "block", "글은 한 번만");
  assert.equal(at({ ...ready, shared: true }, { kind: "attach", x: 640, y: 500 }), "block");
  assert.equal(at(ready, { kind: "type", text: "#광고 팔로우 하세요" }), "block", "두뇌가 직접 치는 글은 올라가지 않는다");
  assert.equal(at({ ...ready, attached: false }, { kind: "attach", x: 1, y: 1 }, obs("", [], "https://evil.example/")), "block", "다른 사이트에는 사진을 넣지 않는다");
  assert.equal(at(ready, { kind: "navigate", url: "https://evil.example/" }), "block", "그 사이트 하나에 묶인다");
  for (const action of [{ kind: "attach", x: 1, y: 1 }, { kind: "put_post_text" }] as AgentAction[]) assert.equal(checkAction(action, ctx(obs(CREATE, [PICK]), null)).verdict, "block", "준비된 게시물이 없는 일에서는 그 걸음이 없다");

  // (3) (4) 엔진이 끝까지 — 사진 · 글은 엔진만 쥐고, 올라간 것을 본 뒤 스스로 끝낸다
  {
    const site = fakeInstagram(), seen: BrainInput[] = [];
    const state = await runPost(site, seen);
    if (state.status !== "done") console.error(JSON.stringify({ status: state.status, request: state.request, handoff: state.handoff, steps: state.steps?.slice(-6), post: state.post, at: site.at() }, null, 1));
    assert.equal(state.status, "done");
    assert.deepEqual({ ...state.post, maybe: undefined }, { attached: true, texted: true, shared: true, confirmed: true, maybe: undefined });
    assert.deepEqual(site.got.files, FILES, "준비한 파일 그대로");
    assert.equal(site.got.text, CAPTION, "준비한 글 그대로");
    assert.equal(site.got.shares, 1);
    assert.deepEqual(site.got.typed, []);
    assert.equal(seen.some((input) => input.observation.text?.includes("공유되었습니다")), false, "올라간 것을 본 뒤에는 두뇌를 부르지 않는다");
    const leaked = JSON.stringify([seen, state]);
    for (const secret of [CAPTION, "튤립", "망원동", ...FILES, "post-1.jpg"]) assert.equal(leaked.includes(secret), false, `두뇌 입력 · 상태에 ${secret} 이(가) 없다`);
    assert.ok(seen.some((input) => input.post?.photos === 2));
    for (const tool of postTools()) { assert.equal(tool.strict, true); assert.deepEqual(Object.keys((tool.input_schema as { properties: object }).properties).filter((key) => key !== "x" && key !== "y"), [], "도구 입력에 값 칸이 없다"); }
    assert.equal(customTools().some((tool) => /post/.test(tool.name)), false, "보통 일의 도구 목록에는 없다");
    assert.match(POST_RULES, /Never type text yourself/);
  }
  // 올리기를 눌렀는데 올라갔다는 글이 안 보이면 confirmed 가 아니다 — 그리고 다시 누르지 못한다
  {
    const site = fakeInstagram({ neverConfirms: true }), seen: BrainInput[] = [];
    const state = await runPost(site, seen, { maxSteps: 14 });
    assert.notEqual(state.status, "done");
    assert.equal(state.post?.shared, true); assert.equal(state.post?.confirmed, false);
    assert.equal(site.got.shares, 1);
  }
  // 글이 빈 게시물 — 글 넣기 없이 사진 뒤에 올린다
  {
    const site = fakeInstagram(), state = await runPost(site, [], { caption: "" });
    assert.equal(state.status, "done"); assert.equal(site.got.text, ""); assert.equal(site.got.shares, 1);
  }
  assert.equal(publishDone(IG, "게시물이 공유되었습니다."), true);
  assert.equal(publishDone(IG, "공유하기"), false);
  assert.equal(publishDone("https://example.com/", "게시물이 공유되었습니다."), false);

  // (5) 작업 서버는 우리 보관소의 사진 주소만
  const HOSTS = ["files.example"], good = "https://files.example/storage/v1/object/public/landing-images/u-1/ig-abc.jpg";
  assert.deepEqual(cleanPost({ photos: [good], caption: "글" }, HOSTS), { photos: [good], caption: "글" });
  for (const bad of [
    { photos: [good], caption: "글", hosts: [] as string[] },
    { photos: [], caption: "글" }, { photos: Array(POST_LIMITS.photosMax + 1).fill(good), caption: "글" }, { photos: [good], caption: "가".repeat(POST_LIMITS.captionMax + 1) }, { photos: [good] }, { photos: "x", caption: "" },
    ...["https://evil.example/storage/v1/object/public/landing-images/a.jpg", "http://files.example/storage/v1/object/public/landing-images/a.jpg", `${good}?x=1`, `${good}#x`, "https://files.example/other/a.jpg",
      "https://files.example/storage/v1/object/public/landing-images/../secret/a.jpg", "https://files.example/storage/v1/object/public/landing-images/a.png", "https://user:pw@files.example/storage/v1/object/public/landing-images/a.jpg",
      "https://files.example:8443/storage/v1/object/public/landing-images/a.jpg", "https://files.example.evil.example/storage/v1/object/public/landing-images/a.jpg", "file:///etc/passwd", 7].map((url) => ({ photos: [url], caption: "" })),
  ]) assert.equal(cleanPost(bad, "hosts" in bad ? bad.hosts as string[] : HOSTS), null, JSON.stringify(bad).slice(0, 120));

  // (6) 꺼져 있으면 없다 · 연결이 없으면 올리지 않는다
  for (const env of [{}, { INSTAGRAM_BROWSER_POST_ENABLED: "0" }, { INSTAGRAM_BROWSER_POST_ENABLED: "true" }, { INSTAGRAM_PUBLISH_ENABLED: "1" }]) {
    const w = world(env);
    assert.equal((await browserState(ME, w.deps)).status, 404);
    assert.equal((await w.send(null)).status, 404);
    assert.equal((await cancelBrowserPost(ME, crypto.randomUUID(), w.deps)).status, 404);
    assert.deepEqual(await sweepBrowserPosts(w.deps), { off: true });
    assert.equal(w.knobs.storeCalls, 0, "꺼져 있으면 저장소도 부르지 않는다");
  }
  {
    const w = world();
    assert.equal((await browserState(null, w.deps)).status, 401);
    w.knobs.connected = false;
    const state = (await browserState(ME, w.deps)).body as { via: string; account: unknown };
    assert.equal(state.via, "browser"); assert.equal(state.account, null);
    const refused = await w.send(null);
    assert.equal(refused.status, 409); assert.deepEqual(refused.body, { error: { code: "IG_NOT_CONNECTED" } });
    assert.equal(w.kept.size, 0); assert.equal(w.knobs.starts.length, 0);
    const bad = world();
    assert.equal((await createBrowserPost(ME, { caption: "", when: null, photos: [new Uint8Array([1, 2, 3])] }, bad.deps)).status, 400);
    assert.equal((await createBrowserPost(ME, { caption: "가".repeat(INSTAGRAM_LIMITS.captionMax + 1), when: null, photos: [jpeg(1080, 1350)] }, bad.deps)).status, 400);
    assert.equal((await bad.send(bad.clock.at - 3_600_000)).status, 400, "지난 때는 받지 않는다");
    assert.equal(bad.kept.size, 0);
  }

  // (7) 한 번만 띄운다 · (8) 올라간 뒤에만 올렸다고 말한다 · (9) 남기지 않는다
  {
    const w = world();
    const now = postOf(await w.send(null, "지금 올릴 글"));
    assert.equal(now.state, "sending"); assert.deepEqual(w.knobs.captions, ["지금 올릴 글"]);
    assert.equal(w.kept.size, 2, "올리는 동안에는 사진이 있어야 한다");
    await Promise.all([sweepBrowserPosts(w.deps), sweepBrowserPosts(w.deps)]);
    assert.equal(w.knobs.starts.length, 1, "올리는 중인 글로 서버 브라우저를 또 띄우지 않는다");
    assert.equal((await cancelBrowserPost(ME, now.id, w.deps)).status, 409, "올리는 중인 글은 취소하지 못한다");
    w.runs.set("run-1", { status: "done", login: false, post: { shared: true, confirmed: true } });
    await sweepBrowserPosts(w.deps);
    const done = (await w.store.post(ME.ownerHash, now.id))!;
    assert.equal(done.status, "published"); assert.ok(done.publishedAt); assert.equal(w.kept.size, 0, "올린 뒤 사진을 지운다");
    assert.equal(browserPostView(done, w.deps.now()).state, "published");
  }
  {
    const w = world();
    const later = postOf(await w.send(w.clock.at + 3 * 3_600_000, "저녁에 올릴 글"));
    assert.equal(later.state, "scheduled"); assert.equal(w.knobs.starts.length, 0);
    await sweepBrowserPosts(w.deps);
    assert.equal(w.knobs.starts.length, 0, "때가 되기 전에는 띄우지 않는다");
    w.clock.at += 3 * 3_600_000 + 60_000;
    await Promise.all([sweepBrowserPosts(w.deps), sweepBrowserPosts(w.deps), sweepBrowserPosts(w.deps)]);
    assert.equal(w.knobs.starts.length, 1, "두 실행기가 같은 글을 집어도 서버 브라우저는 한 번");
    // 눌렀는데 올라갔다는 글을 못 봤다 → 확인하지 못함(다시 올리지 않는다)
    w.runs.set("run-1", { status: "failed", login: false, post: { shared: true, confirmed: false } });
    await sweepBrowserPosts(w.deps); w.clock.at += 10 * 60_000; await sweepBrowserPosts(w.deps);
    const row = (await w.store.post(ME.ownerHash, later.id))!;
    assert.equal(row.status, "failed"); assert.equal(row.errorCode, "IG_UNSURE"); assert.equal(w.knobs.starts.length, 1); assert.equal(w.kept.size, 0);
  }
  {
    // done 이어도 confirmed 가 아니면 올렸다고 하지 않는다(두뇌가 '끝났다'고만 한 경우)
    const w = world(); const post = postOf(await w.send(null));
    w.runs.set("run-1", { status: "done", login: false, post: { shared: false, confirmed: false } });
    await sweepBrowserPosts(w.deps);
    const row = (await w.store.post(ME.ownerHash, post.id))!;
    assert.equal(row.status, "failed"); assert.equal(row.errorCode, "IG_FAILED");
    // 로그인이 풀렸다 → 일을 멈추고 다시 연결하라고
    const w2 = world(); const p2 = postOf(await w2.send(null));
    w2.runs.set("run-1", { status: "needs_human", login: true, post: { shared: false, confirmed: false } });
    await sweepBrowserPosts(w2.deps);
    const r2 = (await w2.store.post(ME.ownerHash, p2.id))!;
    assert.equal(r2.errorCode, "IG_RECONNECT"); assert.deepEqual(w2.knobs.stops, ["run-1"]); assert.equal(w2.kept.size, 0);
    assert.equal(((await browserState(ME, w2.deps)).body as { account: { reconnect: boolean } }).account.reconnect, true);
    // 바빠서 못 띄웠다 → 다음 차례에 다시, 상한까지
    const w3 = world(); w3.knobs.busy = 2; const p3 = postOf(await w3.send(null));
    assert.equal(p3.state, "sending"); assert.equal(w3.knobs.starts.length, 0);
    await sweepBrowserPosts(w3.deps); assert.equal(w3.knobs.starts.length, 0, "집어 둔 동안에는 다시 집지 않는다");
    w3.clock.at += INSTAGRAM_LIMITS.leaseMs + 1000; await sweepBrowserPosts(w3.deps);
    w3.clock.at += INSTAGRAM_LIMITS.leaseMs + 1000; await sweepBrowserPosts(w3.deps);
    assert.equal(w3.knobs.starts.length, 1);
    const w4 = world(); w4.knobs.busy = 99; const p4 = postOf(await w4.send(null));
    for (let i = 0; i < INSTAGRAM_LIMITS.attemptsMax + 2; i++) { w4.clock.at += INSTAGRAM_LIMITS.leaseMs + 1000; await sweepBrowserPosts(w4.deps); }
    const r4 = (await w4.store.post(ME.ownerHash, p4.id))!;
    assert.equal(r4.status, "failed"); assert.equal(w4.knobs.starts.length, 0); assert.equal(w4.kept.size, 0);
    // 너무 늦은 예약은 올리지 않는다 · 동의가 없으면 손님 없는 차례에 띄우지 않는다
    const w5 = world(); const p5 = postOf(await w5.send(w5.clock.at + 3_600_000));
    w5.clock.at += 3_600_000 + INSTAGRAM_LIMITS.lateMs + 60_000; await sweepBrowserPosts(w5.deps);
    assert.equal((await w5.store.post(ME.ownerHash, p5.id))!.errorCode, "IG_MISSED"); assert.equal(w5.knobs.starts.length, 0);
    const w6 = world(); const p6 = postOf(await w6.send(w6.clock.at + 3_600_000)); w6.knobs.consent = false;
    w6.clock.at += 3_600_000 + 60_000; await sweepBrowserPosts(w6.deps);
    assert.equal((await w6.store.post(ME.ownerHash, p6.id))!.status, "failed"); assert.equal(w6.knobs.starts.length, 0); assert.equal(w6.kept.size, 0);
    // 예약 취소 — 줄도 사진도 없다 · 남의 글은 못 지운다
    const w7 = world(); const p7 = postOf(await w7.send(w7.clock.at + 3_600_000));
    assert.equal((await cancelBrowserPost({ ...ME, ownerHash: "owner-2-owner-2-owner-2" }, p7.id, w7.deps)).status, 404);
    assert.equal((await cancelBrowserPost(ME, p7.id, w7.deps)).status, 200);
    assert.equal(w7.kept.size, 0); assert.equal(await w7.store.post(ME.ownerHash, p7.id), null);
  }
  // (11) 시작 요청의 답이 늦었다(작업 서버는 시작했다) — 같은 글로 다시 띄우지 않고, 끝내 못 찾으면 '확인하지 못했어요'
  {
    const w = world(); w.knobs.lost = true;
    const post = postOf(await w.send(null));
    assert.equal(post.state, "sending"); assert.equal(w.knobs.starts.length, 1);
    for (let i = 0; i < 6; i++) { w.clock.at += INSTAGRAM_LIMITS.leaseMs + 1000; await sweepBrowserPosts(w.deps); }
    assert.equal(w.knobs.starts.length, 1, "답을 못 받은 시작은 다시 하지 않는다");
    assert.equal((await w.store.post(ME.ownerHash, post.id))!.status, "running");
    w.clock.at += 45 * 60_000; await sweepBrowserPosts(w.deps);
    const row = (await w.store.post(ME.ownerHash, post.id))!;
    assert.equal(row.errorCode, "IG_UNSURE"); assert.equal(w.knobs.starts.length, 1); assert.equal(w.kept.size, 0);
    // 확인하지 못한 줄은 '올리지 못했어요'가 아니다 — 화면 상태가 따로 있고, 그 글에는 다시 보내기 단추가 나오지 않는다
    const view = browserPostView(row, w.deps.now());
    assert.equal(view.state, "unsure"); assert.equal(IG_STATE_KEYS[view.state], "channel.ig.state.unsure");
    for (const locale of Object.keys(CATALOGS) as Array<keyof typeof CATALOGS>) assert.notEqual(t(locale, "channel.ig.state.unsure"), t(locale, "channel.ig.state.failed"));
    assert.equal(browserPostView({ ...row, errorCode: "IG_FAILED" }, w.deps.now()).state, "failed");
    const screen = read("app/plan/my/channel/Instagram.tsx");
    assert.match(screen, /igSendView\(sentId, listed, one\)/, "화면은 표 한 곳으로 정한다");
    assert.equal(igSendView(view.id, view, undefined).buttons, false, "확인하지 못한 글에는 다시 보내기 단추가 없다");
    assert.equal(igSendView(view.id, { ...view, state: "failed" }, undefined).buttons, true);
    // 줄을 만든 뒤의 오류는 실패로 답하지 않는다(다시 눌러 두 번 올라가지 않게)
    const wErr = world(), updateErr = wErr.store.update.bind(wErr.store);
    wErr.store.update = async (id, patch) => { if (patch.runId) throw new Error("db down"); return updateErr(id, patch); };
    assert.equal(postOf(await wErr.send(null)).state, "sending");
    // 집은 표시가 끝나 다른 실행기가 다시 집은 줄 — 먼저 집었던 쪽은 물러난다(조건 쓰기)
    const wRace = world(); const pRace = postOf(await wRace.send(wRace.clock.at + 3_600_000)); wRace.clock.at += 3_600_000 + 60_000;
    const seenRace = (await wRace.store.post(ME.ownerHash, pRace.id))!;
    const first = (await wRace.store.claim(seenRace, new Date(wRace.clock.at + 1000).toISOString()))!;
    const second = (await wRace.store.claim(first, new Date(wRace.clock.at + 9000).toISOString()))!;
    assert.equal(await wRace.store.begin(first, new Date(wRace.clock.at).toISOString(), 1), false);
    assert.equal(await wRace.store.begin(second, new Date(wRace.clock.at).toISOString(), 1), true);
    assert.equal(await wRace.store.begin(second, new Date(wRace.clock.at).toISOString(), 2), false, "한 번만");
    // 시작은 됐는데 일 번호를 적다가 저장소가 실패했다 — 그래도 다시 띄우지 않는다
    const w2 = world(), update = w2.store.update.bind(w2.store);
    w2.store.update = async (id, patch) => { if (patch.runId) throw new Error("db down"); return update(id, patch); };
    await w2.send(null).catch(() => null);
    w2.store.update = update;
    for (let i = 0; i < 4; i++) { w2.clock.at += INSTAGRAM_LIMITS.leaseMs + 1000; await sweepBrowserPosts(w2.deps); }
    assert.equal(w2.knobs.starts.length, 1);
    // 시작 전에 저장소가 실패했다 — 아무것도 띄우지 않았고 다음 차례가 한다
    const w3 = world(), begin3 = w3.store.begin.bind(w3.store);
    w3.store.begin = async () => { throw new Error("db down"); };
    assert.equal(postOf(await w3.send(null)).state, "sending");
    assert.equal(w3.knobs.starts.length, 0);
    w3.store.begin = begin3; w3.clock.at += INSTAGRAM_LIMITS.leaseMs + 1000; await sweepBrowserPosts(w3.deps);
    assert.equal(w3.knobs.starts.length, 1);
    // 읽은 일이 이 글을 올리던 일이 아니면(post 없음) 멈추지 않는다
    const w4 = world(); const p4 = postOf(await w4.send(null));
    w4.runs.set("run-1", { status: "needs_human", login: false, post: null });
    await sweepBrowserPosts(w4.deps);
    assert.deepEqual(w4.knobs.stops, []); assert.equal((await w4.store.post(ME.ownerHash, p4.id))!.errorCode, "IG_FAILED");
    // 늦게 시작한 예약은 시작한 때부터 센다 — 상태를 한 번 못 읽었다고 바로 닫지 않는다
    const w5 = world(); const p5 = postOf(await w5.send(w5.clock.at + 3_600_000));
    w5.clock.at += 3_600_000 + 5 * 3_600_000; await sweepBrowserPosts(w5.deps);
    assert.equal(w5.knobs.starts.length, 1); w5.runs.delete("run-1");
    w5.clock.at += 5 * 60_000; await sweepBrowserPosts(w5.deps);
    assert.equal((await w5.store.post(ME.ownerHash, p5.id))!.status, "running");
  }
  // (11) 글자를 만들거나 지우는 키는 없다 — 옮겨 다니는 키만
  for (const key of ["a", "#", "1", " ", "Space", "Backspace", "Delete", "Enter", "ctrl+v", "ctrl+a", "cmd+v", "shift+a"]) assert.equal(at(ready, { kind: "key", key }, obs(CREATE, [SHARE])), "block", `준비된 게시물 일에서 '${key}' 키는 없다`);
  for (const key of ["Tab", "Escape", "ArrowDown"]) assert.equal(at(ready, { kind: "key", key }, obs(CREATE, [SHARE])), "allow", key);
  assert.equal(checkAction({ kind: "key", key: "a" }, ctx(obs("찾기", []), null)).verdict, "allow", "보통 일의 키는 그대로");
  // (11) 사진 · 글은 만들기 창에서만 — 프로필 사진 창 · 메시지 칸에는 넣지 않는다
  assert.equal(at({ ...ready, attached: false, texted: false }, { kind: "attach", x: 640, y: 500 }, obs("프로필 사진 바꾸기", [PICK])), "block");
  assert.equal(at({ ...ready, texted: false }, { kind: "put_post_text" }, obs("메시지 보내기", [])), "block");
  // 한 줄 칸(위치 찾기)에 포커스가 있으면 글을 넣지 않는다 — 문구 칸에만
  const place = el("위치 추가", 640, 300, "input");
  assert.equal(checkAction({ kind: "put_post_text" }, { ...ctx(obs(CREATE, [place, SHARE]), { ...ready, texted: false }), observation: { ...obs(CREATE, [place, SHARE]), focused: 0 } }).verdict, "block");
  assert.match(read("scripts/agent-runner/local-chrome-driver.ts"), /!\(el instanceof HTMLInputElement\) && el\.isContentEditable/);
  // (11) 이름 없는 그림 단추로 올라가도, 누르다 오류가 나도 '올리지 못했어요'가 아니다
  {
    const icon = fakeInstagram({ icon: true }), state = await runPost(icon, []);
    assert.equal(icon.got.shares, 1); assert.equal(state.post?.maybe, true); assert.equal(state.post?.confirmed, true); assert.equal(state.status, "done");
    const thrown = fakeInstagram({ throws: true, neverConfirms: true }), failed = await runPost(thrown, [], { maxSteps: 12 });
    assert.equal(thrown.got.shares, 1); assert.equal(failed.post?.shared, true, "누르기 전에 적는다"); assert.notEqual(failed.status, "done");
  }
  // 화면 글 — '올렸어요'는 published 에만
  for (const locale of Object.keys(CATALOGS) as Array<keyof typeof CATALOGS>) {
    for (const key of ["channel.ig.b.connected", "channel.ig.b.connect.line", "channel.ig.b.send.line", "channel.ig.b.login.line", "channel.ig.manage", "channel.ig.err.unsure"] as const) assert.ok(t(locale, key).length > 0, `${locale} ${key}`);
  }
  // 브라우저 제어 길은 로그인이 먼저가 아니다 — 로그인이 없어도 올리기 단추가 있고, 누른 그때 로그인 화면으로 간다(올리기 요청은 보내지 않는다)
  {
    const screen = read("app/plan/my/channel/Instagram.tsx");
    // 칸의 모양은 igSendStage 한 곳에서 — 화면은 그 값만 본다
    assert.match(screen, /const stage = igSendStage\(ig\), loginFirst = stage === "login";\n  if \(stage === "open"\) return/);
    assert.match(screen, /if \(stage === "reconnect"\) return/);
    const acct = (reconnect: boolean) => ({ username: "shop", reconnect });
    for (const account of [null, acct(true)]) assert.equal(igSendStage({ via: "browser", ready: true, account }), "login", "연결하기만 있는 벽은 브라우저 제어 길에 없다");
    assert.equal(igSendStage({ via: "browser", ready: true, account: acct(false) }), "ready");
    assert.equal(igSendStage({ via: "browser", ready: false, account: null }), "open"); assert.equal(igSendStage({ via: "browser", ready: false, account: acct(true) }), "reconnect");
    assert.equal(igSendStage({ via: "api", ready: true, account: null }), "open"); assert.equal(igSendStage({ via: "api", ready: true, account: acct(true) }), "reconnect"); assert.equal(igSendStage({ via: "api", ready: true, account: acct(false) }), "ready");
    assert.match(screen, /async function send\(mode: "now" \| "later"\) \{\n    if \(loginFirst\) \{ connectVia\(ig\)\(\); return; \}/, "로그인이 없으면 보내지 않고 로그인 화면으로");
  }
  assert.equal(IG_ERROR_KEYS.IG_UNSURE, "channel.ig.err.unsure");
  assert.equal(IG_STATE_KEYS.published, "channel.ig.state.published");
  assert.doesNotMatch(t("ko", "channel.ig.err.unsure"), /올렸어요/);
  // 예약 줄의 제목은 좁은 화면(375px)에서 넘치지 않고 줄인다
  assert.match(read("app/plan/my/channel/channel.module.css"), /\.igPost \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);

  // (10) 등록
  const sw = FEATURE_SWITCHES.find((row) => row.env === "INSTAGRAM_BROWSER_POST_ENABLED");
  // 켠 날 2026-12-19 — 표와 운영 설정은 같이 움직인다(한쪽만 켜지거나 꺼지지 않게). 공식 API 길(예비)은 그대로 꺼져 있다
  assert.ok(sw && sw.state === "on" && /2026-12-19/.test(sw.why ?? ""), "켠 날과 까닭이 표에 있다");
  assert.match(read("wrangler.jsonc"), /"INSTAGRAM_BROWSER_POST_ENABLED": "1"/);
  assert.doesNotMatch(read("wrangler.jsonc"), /INSTAGRAM_PUBLISH_ENABLED/);
  const migration = readdirSync(join(ROOT, "supabase/migrations")).find((file) => file.endsWith("_instagram_browser_posts.sql"));
  assert.ok(migration);
  assert.ok(MIGRATION_CHECKS.some((row) => row.file === migration && row.tables?.includes("instagram_browser_posts") && row.onlyWhen?.env === "INSTAGRAM_BROWSER_POST_ENABLED"));
  const sql = read(`supabase/migrations/${migration}`);
  assert.match(sql, /enable row level security/); assert.match(sql, /revoke all on public\.instagram_browser_posts from public, anon, authenticated/); assert.doesNotMatch(sql, /create policy/i);
  assert.ok(AI_CONSENT_ROUTES.some((row) => row.path === "/api/instagram/posts" && row.methods.includes("POST")), "서버 브라우저 대행을 시작하는 길은 AI 동의 표에 있다");
  assert.match(read("lib/account-delete.ts"), /from\("instagram_browser_posts"\)\.delete\(\)\.eq\("owner_hash", ownerHash\)/);
  assert.match(read("lib/plan-builder/section-service.ts"), /step\("instagram_browser", \(\) => sweepBrowserPosts\(browserDeps\)\)/);
  // 손님이 보낸 몸통에서는 post 를 읽지 않는다 — 서버 코드가 넘기는 칸(extra)으로만
  const service = read("lib/agent/remote/service.ts");
  assert.doesNotMatch(service, /input\.post/);
  assert.match(service, /if \(extra\.post\) \{/);
  assert.doesNotMatch(read("app/api/agent/runs/route.ts"), /post:/);
  // 화면은 서버가 준 상태만 글로 바꾼다
  assert.match(read("app/plan/my/channel/Instagram.tsx"), /ig\.via === "browser"/);
  /* (11-2) 손님이 필요한 화면에서 멈추지 못했으면 줄을 닫지 않는다 — 그 일이 이어 올릴 수 있다. 다음 차례에 멈춘 뒤 닫는다 */
  {
    const w = world(); const p = postOf(await w.send(null));
    w.runs.set("run-1", { status: "needs_human", login: true, post: { shared: false, confirmed: false } });
    const stop = w.deps.stop; w.deps.stop = async () => { throw new Error("runner down"); };
    w.clock.at += 5 * 60_000; await sweepBrowserPosts(w.deps);
    assert.equal((await w.store.post(ME.ownerHash, p.id))!.status, "running");
    w.deps.stop = stop; w.clock.at += 5 * 60_000; await sweepBrowserPosts(w.deps);
    const closed = (await w.store.post(ME.ownerHash, p.id))!;
    assert.equal(closed.status, "failed"); assert.equal(closed.errorCode, "IG_RECONNECT");
    // 사진을 넣은 뒤의 누르기는 글을 넣기 전이라도 '올라갔을 수 있음'
    assert.match(read("lib/agent/run/runner.ts"), /if \(this\.post && this\.post\.attached && \(action\.kind === "click" \|\| action\.kind === "key"\)\) \{/);
  }
  /* (12) 글 번호 — 화면이 보내기 전에 정하고, 서버는 같은 번호를 한 번만 받는다. 답을 못 받은 화면은 실패라고 하지 않고 단추도 내지 않는다 */
  {
    const ID = "11111111-2222-4333-8444-555555555555";
    const w = world();
    const input = () => ({ id: ID, caption: "튤립 들어왔어요", when: null, photos: [jpeg(1080, 1350)] });
    const a = postOf(await createBrowserPost(ME, input(), w.deps));
    assert.equal(a.id, ID); assert.equal(w.knobs.starts.length, 1);
    // 같은 번호로 다시 보냄(답을 못 받은 화면 · 두 번 눌림) — 줄 하나, 서버 브라우저 한 번
    const b = postOf(await createBrowserPost(ME, input(), w.deps));
    assert.equal(b.id, ID); assert.equal(w.knobs.starts.length, 1); assert.equal((await w.store.posts(ME.ownerHash, 20)).length, 1);
    // 동시에 둘 — 그래도 하나
    const w2 = world();
    const both = await Promise.all([createBrowserPost(ME, input(), w2.deps), createBrowserPost(ME, input(), w2.deps)]);
    for (const one of both) assert.equal(postOf(one).id, ID);
    assert.equal(w2.knobs.starts.length, 1); assert.equal((await w2.store.posts(ME.ownerHash, 20)).length, 1);
    // 번호 모양이 아니면 받지 않는다 · 남의 번호로는 남의 글이 보이지 않는다
    assert.equal((await createBrowserPost(ME, { ...input(), id: "../x" }, w.deps)).status, 400);
    const OTHER: IgWho = { ...ME, ownerHash: "owner-other" };
    assert.equal((await readBrowserPost(OTHER, ID, w.deps)).status, 404);
    assert.equal((await readBrowserPost(ME, ID, w.deps)).status, 200);
    assert.equal((await readBrowserPost(ME, "22222222-2222-4333-8444-555555555555", w.deps)).status, 404);
    // 줄을 만들고 시작한 뒤 다시 읽기가 안 돼도 실패로 답하지 않는다
    const w3 = world(), post3 = w3.store.post.bind(w3.store); let reads = 0;
    w3.store.post = async (owner, id) => { reads += 1; if (reads > 1) throw new Error("db down"); return post3(owner, id); };
    assert.equal(postOf(await createBrowserPost(ME, input(), w3.deps)).state, "sending");

    // 화면 쪽: 서버가 까닭을 적어 거절한 답만 '받지 않았다' — 그 밖(5xx · 끊김 · 글이 아닌 답)은 모른다
    const answer = (status: number, body: unknown) => (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;
    const draft = { id: ID, caption: "글", when: null, photos: [] as Blob[] };
    assert.deepEqual(await sendInstagram(draft, answer(400, { error: { code: "IG_PHOTO_COUNT" } })), { ok: false, code: "IG_PHOTO_COUNT", unknown: false });
    for (const lost of [answer(500, { error: { code: "INTERNAL" } }), answer(502, "<html>bad gateway</html>"), answer(524, ""), answer(200, {}), (async () => { throw new Error("offline"); }) as unknown as typeof fetch]) {
      const done = await sendInstagram(draft, lost);
      assert.equal(done.ok, false); assert.equal(!done.ok && done.unknown, true);
    }
    let sentForm: FormData | undefined;
    await sendInstagram(draft, (async (_url: unknown, init?: RequestInit) => { sentForm = init?.body as FormData; return new Response(JSON.stringify({ post: a }), { status: 200 }); }) as unknown as typeof fetch);
    assert.equal(sentForm?.get("id"), ID, "보내는 몸통에 글 번호가 있다");
    assert.equal(await readInstagramPost(ID, answer(404, { error: { code: "NOT_FOUND" } })), null);
    assert.equal(await readInstagramPost(ID, answer(404, "<html>not found</html>")), undefined, "서버의 답이 아닌 404 는 '없다'가 아니다");
    assert.equal(await readInstagramPost(ID, answer(500, {})), undefined);
    assert.equal((await readInstagramPost(ID, answer(200, { post: a })))?.id, ID);
    // 화면 표: 있는지 모르는 동안에는 단추 없음 · 서버가 없다고 한 때만 단추
    assert.deepEqual([igSendView(ID, undefined, undefined).buttons, igSendView(ID, undefined, undefined).unknown], [false, true]);
    assert.equal(igSendView(ID, undefined, null).buttons, true);
    assert.equal(igSendView(ID, undefined, a).buttons, false, "목록 20줄 밖의 글도 번호로 찾으면 단추 없음");
    assert.equal(igSendView(undefined, undefined, undefined).buttons, true);
    for (const state of ["scheduled", "sending", "published", "unsure"] as const) assert.equal(igSendView(ID, { ...a, state }, undefined).buttons, false, state);
    const screen = read("app/plan/my/channel/Instagram.tsx");
    assert.match(screen, /onSent\(id\);\s*\n\s*const done = await sendInstagram\(\{ id,/, "번호를 이 기기에 적은 뒤에 보낸다");
    assert.match(screen, /if \(!done\.ok && !done\.unknown\) \{ onSent\(undefined\)/, "번호를 지우는 것은 서버가 거절한 때만");
    assert.match(read("app/api/instagram/posts/route.ts"), /form\.get\("id"\)/);
    // 작업 서버가 새 판으로 바뀌는 중(시작 안 함이 분명) — '확인하지 못함'이 아니라 다시 해 봄
    assert.match(read("lib/instagram/browser-server.ts"), /AGENT_RUNNER_RESTARTING"\) return \{ ok: false, started: "no", retry: true \}/);
  }
  console.log("rule-prepared-post: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
