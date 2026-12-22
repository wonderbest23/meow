import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ImageEngine, ImageRequest } from "../lib/artifacts/image";
import { applyHomepageCopy, cleanPhotoPlan, normalizeHomepageCopy } from "../lib/landing/ai-fill";
import { aiPhotosLanded, aiPhotosMark, wantsAiPhotos } from "../lib/landing/ai-fill-auto";
import { showAiPhotoRedo, usedAiPhotoCount } from "../lib/landing/ai-photo-notice";
import { AI_PHOTO_LOGO_ID, AI_PHOTO_PREVIEW_DATA_URL_MAX, applyAiPhotos, openPhotoJobs, planPhotoJobs } from "../lib/landing/ai-photos";
import { fakePngImageEngine, HOMEPAGE_AI_PHOTOS_DAILY_TOTAL_DEFAULT, homepageAiPhotosAvailable, homepageAiPhotosDailyTotal, solidPng } from "../lib/landing/ai-photos-config";
import { AI_PHOTOS_BUDGET_MS, AI_PHOTOS_CONCURRENCY, AI_PHOTOS_USAGE_KIND, recordAiPhotoUsage, runAiPhotos, type AiPhotosDeps } from "../lib/landing/ai-photos-run";
import { LANDING_IMAGE_BUCKET, landingImageHostAllowed, putLandingImage, removeLandingImages, storeLandingImage, type LandingImageStorage } from "../lib/landing/image-store";
import { createBusinessTemplate } from "../lib/landing/brainwave/business-content";
import { landingDraftSchema, type LandingDraft, type LandingSiteRecord } from "../lib/landing/domain";
import { landingDraftFromPlan } from "../lib/landing/from-plan";
import { PHOTO_SLOTS } from "../lib/landing/photo-library";
import { memoryDailyUsageStore, reserveDailyUsage, type DailyUsageKind } from "../lib/daily-usage";
import { AI_CONSENT_ROUTES, aiConsentRoute } from "../lib/consent/ai-routes";
import { freeAiCostKrw } from "../lib/llm/plan-cost-cap";
import { imageUsageModel } from "../lib/llm/cost";
import { HOMEPAGE_AI_PHOTOS_DAILY_LIMIT } from "../lib/payments/domain";
import { IMAGE_BUCKET } from "../lib/schema-readiness";
import { CATALOGS } from "../lib/i18n";
import { FEATURE_SWITCHES } from "../ops/feature-switches";

/*
 * 홈페이지 사진 · 로고 AI 만들기의 '만드는 길'(저장 · 라우트 · 화면 · 공개 페이지) 규칙 — 실제 AI 0번 · 운영 접속 없음(가짜 엔진 · 가짜 저장소 · 메모리 한도).
 *   ① 저장 함수 — 경로 ${계정}/ai-${uuid}.{jpg|png} · 올리기 실패 · 주소 실패 때 정리 · 지우기 · 우리 저장소 주소만 허용
 *   ② 합성 미리보기 전용 주소(data URL) — 합성 미리보기에서만 · 길이 한도 · 운영에서는 절대 타지 않는다
 *   ③ 라우트의 순수 부분(runAiPhotos) — 충돌 · 지시문 없음 · 일 없음 · 한도(계정 · 전체) · 부분 실패 · 동시 4 · 예산 · 저장 충돌 때 정리 · 허용 호스트 · 기록 줄
 *   ④ 라우트 배선 — 순서(rate limit → 엔진 → 신원 → 권한) · 손님 401 · 동의 표 · 값 받는 종류 · 스위치 표
 *   ⑤ 화면 — 스위치 꺼짐이면 두 번째 요청을 보내지 않는다 · 안내 줄 · 다시 만들기 단추 · 공개 확인
 *   ⑥ 공개 페이지 — 생성 사진이 실제로 쓰일 때만 안내 한 줄(없으면 DOM 그대로)
 *   ⑦ 사진 올리기 라우트 — 동작 불변
 */
const root = path.resolve(new URL("..", import.meta.url).pathname);
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").join("\n     ") : String(error)}`); }
}

/* ── 가짜 저장소(Supabase Storage 모양) ── */
const BASE = "https://proj.supabase.co/storage/v1/object/public/landing-images/";
type FakeStorage = LandingImageStorage & { files: Map<string, { type: string; size: number }>; calls: string[]; uploadOptions: unknown[] };
function fakeStorage(options: { failUpload?: (name: string) => boolean; noUrl?: boolean; failRemove?: boolean } = {}): FakeStorage {
  const files = new Map<string, { type: string; size: number }>();
  const calls: string[] = [];
  const uploadOptions: unknown[] = [];
  return {
    files, calls, uploadOptions,
    storage: {
      from(bucket: string) {
        return {
          async upload(name: string, body: Blob | Uint8Array, opts: { contentType: string; upsert: boolean }) {
            calls.push(`upload ${bucket} ${name}`); uploadOptions.push(opts);
            if (options.failUpload?.(name)) return { error: { message: "boom" } };
            files.set(name, { type: opts.contentType, size: body instanceof Uint8Array ? body.length : body.size });
            return { error: null };
          },
          getPublicUrl(name: string) { calls.push(`url ${bucket} ${name}`); return { data: { publicUrl: options.noUrl ? "" : `${BASE.replace("landing-images/", "")}${bucket}/${name}` } }; },
          async remove(paths: string[]) { calls.push(`remove ${bucket} ${paths.join(",")}`); if (options.failRemove) throw new Error("remove failed"); for (const item of paths) files.delete(item); return { error: null }; },
        };
      },
    },
  };
}
const PNG = solidPng(4, 4, [120, 130, 140]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 2, 3, 4, 5]);
const USER = "user-1";
const OWNER = "owner-hash-1";

/* ── 계획서 · 초안 ── */
const SHOP = "골목빵집";
const plan = { title: SHOP, answers: {} as Record<string, Record<string, unknown>> };
const PHOTOS = {
  hero: "나무 도마 위에 갓 구운 소금빵 여러 개",
  menu: ["흰 접시에 담긴 소금빵", "종이 봉투에 담긴 식빵", "유리병에 담긴 딸기잼"],
  cards: ["밀가루가 묻은 나무 밀대", "오븐에서 나온 빵 판", "빵을 담는 손만", "창가에 놓인 빵 바구니"],
  mood: "아침 햇살이 드는 따뜻한 분위기",
  logo: { symbol: "둥근 빵 모양 도형", color: "갈색" },
};
const RAW_COPY = {
  tagline: "아침마다 굽는 동네 빵", cardsTitle: "이렇게 구워요", cardsIntro: "매일 아침 구워요.",
  cards: [{ title: "소금빵", body: "버터를 넣어 구워요." }, { title: "식빵", body: "우유로 반죽해요." }, { title: "딸기잼", body: "직접 졸여요." }],
  process: { title: "이용 순서", steps: ["① 고르기 — 진열대에서 골라요", "② 받기 — 봉투에 담아 드려요"] },
  closing: "오늘 구운 빵을 만나 보세요", closingSub: "편하게 들러 주세요.", cta: "문의하기",
  menu: { title: "메뉴", intro: "", items: [{ name: "소금빵", price: "문의" }, { name: "식빵", price: "문의" }, { name: "딸기잼", price: "문의" }] },
};
const PAGE = "0-2226";
const SLOTS = PHOTO_SLOTS[PAGE];
function blankDraft(page = PAGE): LandingDraft {
  const base = landingDraftFromPlan({ planTitle: SHOP, business: {}, answers: {} });
  return { ...base, pageData: { ...base.pageData!, brainwave: createBusinessTemplate(base.pageData!.businessContent!, page) } };
}
/** 글 채우기를 마친 초안 — withPhotos: 사진 지시문이 저장돼 있는가(스위치 켜짐 때의 모양) */
function filledDraft(withPhotos = true, page = PAGE): LandingDraft {
  const copy = withPhotos ? cleanPhotoPlan(normalizeHomepageCopy({ ...RAW_COPY, photos: PHOTOS }, { photos: true })!, SHOP) : normalizeHomepageCopy(RAW_COPY)!;
  return landingDraftSchema.parse(applyHomepageCopy(blankDraft(page), copy, { now: "2026-12-17T00:00:00.000Z" }));
}
const T0 = "2026-12-17T01:00:00.000Z";
function siteOf(draft: LandingDraft, updatedAt = T0): LandingSiteRecord {
  return { id: "site-1", projectId: "project-1", slug: draft.slug, status: "draft", draft, publishedVersion: null, versions: [], customDomain: null, createdAt: T0, updatedAt, metrics: { pageViews: 0, ctaClicks: 0, leads: 0, conversionRate: 0 } };
}

/* ── 라우트 순수 부분의 가짜 의존 ── */
type Harness = { deps: AiPhotosDeps; storage: FakeStorage; requests: ImageRequest[]; lines: Array<{ ok: boolean; model: string; images: number }>; saved: LandingDraft[]; running: { now: number; max: number } };
function harness(options: { engine?: (request: ImageRequest, index: number) => Promise<Awaited<ReturnType<ImageEngine["generate"]>>>; storage?: FakeStorage; store?: ReturnType<typeof memoryDailyUsageStore>; account?: number; total?: number; conflictOnSave?: boolean; budgetMs?: number; allowHost?: (url: string) => boolean } = {}): Harness {
  const storage = options.storage ?? fakeStorage();
  const usage = options.store ?? memoryDailyUsageStore();
  const requests: ImageRequest[] = [];
  const lines: Harness["lines"] = [];
  const saved: LandingDraft[] = [];
  const running = { now: 0, max: 0 };
  const engine: ImageEngine = {
    name: "gemini",
    async generate(request) {
      const index = requests.push(request) - 1;
      running.now += 1; running.max = Math.max(running.max, running.now);
      try {
        if (options.engine) return await options.engine(request, index);
        await new Promise((resolve) => setTimeout(resolve, 2));
        return request.format === "png" ? { ok: true, mime: "image/png", bytes: PNG } : { ok: true, mime: "image/jpeg", bytes: JPEG };
      } finally { running.now -= 1; }
    },
  };
  const deps: AiPhotosDeps = {
    engine, model: "gemini-nano-banana-3",
    /* 구글 전송 동의는 받은 계정으로 — 동의가 없을 때의 규칙은 scripts/homepage-photo-consent.test.ts ② */
    consented: async () => true,
    limits: { account: options.account ?? HOMEPAGE_AI_PHOTOS_DAILY_LIMIT, total: options.total ?? HOMEPAGE_AI_PHOTOS_DAILY_TOTAL_DEFAULT },
    reserve: (kind: DailyUsageKind, owner: string, limit: number) => reserveDailyUsage(kind, owner, limit, { store: usage, now: Date.parse(T0) }),
    store: (bytes, mime, ownerId) => storeLandingImage(bytes, mime, ownerId, { client: storage, synthetic: false }),
    remove: (paths) => removeLandingImages(paths, { client: storage }),
    allowHost: options.allowHost ?? ((url) => landingImageHostAllowed(url, { client: storage })),
    allowDataUrl: false,
    save: async (draft) => { if (options.conflictOnSave) throw new Error("LANDING_DRAFT_CONFLICT"); saved.push(draft); return siteOf(draft, "2026-12-17T01:00:05.000Z"); },
    record: async (line) => { lines.push({ ok: line.ok, model: line.model, images: line.images }); },
    ...(options.budgetMs !== undefined ? { budgetMs: options.budgetMs } : {}),
  };
  return { deps, storage, requests, lines, saved, running };
}
const input = (draft: LandingDraft, mode: "auto" | "redo" = "auto", expectedUpdatedAt = T0) => ({ userId: USER, ownerHash: OWNER, site: siteOf(draft), plan, expectedUpdatedAt, mode });
type Body = { site?: LandingSiteRecord; made?: number; failed?: number; remaining?: number; error?: { code: string; message: string } };

async function main() {
  /* ───────── ① 저장 함수 ───────── */
  await rule("① 저장 — 경로는 ${계정}/ai-${uuid}.{jpg|png}, 버킷은 landing-images, 덮어쓰지 않는다(upsert false)", async () => {
    assert.equal(LANDING_IMAGE_BUCKET, "landing-images");
    assert.equal(LANDING_IMAGE_BUCKET, IMAGE_BUCKET, "DB 준비 상태 점검(lib/schema-readiness.ts)이 보는 버킷과 같다");
    const storage = fakeStorage();
    const jpg = await storeLandingImage(JPEG, "image/jpeg", USER, { client: storage, synthetic: false });
    const png = await storeLandingImage(PNG, "image/png", USER, { client: storage, synthetic: false });
    assert.match(jpg!.path, /^user-1\/ai-[0-9a-f]{8}-[0-9a-f-]{27}\.jpg$/);
    assert.match(png!.path, /^user-1\/ai-[0-9a-f]{8}-[0-9a-f-]{27}\.png$/);
    assert.equal(jpg!.url, `${BASE}${jpg!.path}`);
    assert.notEqual(jpg!.path, png!.path, "이름은 무작위");
    assert.deepEqual(storage.files.get(jpg!.path), { type: "image/jpeg", size: JPEG.length });
    assert.deepEqual(storage.uploadOptions[0], { contentType: "image/jpeg", upsert: false });
    assert.ok(storage.calls.every((call) => call.split(" ")[1] === "landing-images"));
  });

  await rule("① 저장 — 받지 않는 형식 · 빈 바이트 · 이상한 계정 이름은 올리지 않는다(null)", async () => {
    const storage = fakeStorage();
    for (const mime of ["image/webp", "image/svg+xml", "text/html", ""]) assert.equal(await storeLandingImage(PNG, mime, USER, { client: storage, synthetic: false }), null, mime);
    assert.equal(await storeLandingImage(new Uint8Array(), "image/png", USER, { client: storage, synthetic: false }), null);
    for (const owner of ["", "../other", "a/b", "a b"]) assert.equal(await storeLandingImage(PNG, "image/png", owner, { client: storage, synthetic: false }), null, `계정 '${owner}'`);
    assert.equal(storage.calls.length, 0, "저장소를 부르지 않았다");
  });

  await rule("① 저장 — 올리기 실패는 null · 주소를 못 만들면 올린 파일을 지우고 null", async () => {
    const failing = fakeStorage({ failUpload: () => true });
    assert.equal(await storeLandingImage(PNG, "image/png", USER, { client: failing, synthetic: false }), null);
    assert.ok(!failing.calls.some((call) => call.startsWith("url ") || call.startsWith("remove ")), "올리지 못했으면 주소 · 지우기를 부르지 않는다");
    const noUrl = fakeStorage({ noUrl: true });
    assert.equal(await storeLandingImage(PNG, "image/png", USER, { client: noUrl, synthetic: false }), null);
    assert.equal(noUrl.files.size, 0, "주소가 없으면 올린 파일을 지운다");
    const throwing = { storage: { from() { throw new Error("down"); } } } as unknown as LandingImageStorage;
    assert.equal(await storeLandingImage(PNG, "image/png", USER, { client: throwing, synthetic: false }), null, "저장소 오류는 던지지 않고 null");
  });

  await rule("① 지우기 — 빈 경로는 빼고 한 번에 · 저장소 오류는 삼킨다 · 저장소가 없으면 아무 일도 없다", async () => {
    const storage = fakeStorage();
    const a = await storeLandingImage(PNG, "image/png", USER, { client: storage, synthetic: false });
    const b = await storeLandingImage(PNG, "image/png", USER, { client: storage, synthetic: false });
    await removeLandingImages([a!.path, "", b!.path], { client: storage });
    assert.equal(storage.files.size, 0);
    assert.equal(storage.calls.filter((call) => call.startsWith("remove ")).length, 1);
    await removeLandingImages([], { client: storage });
    await removeLandingImages([""], { client: storage });
    assert.equal(storage.calls.filter((call) => call.startsWith("remove ")).length, 1, "지울 것이 없으면 부르지 않는다");
    await removeLandingImages(["x/ai-1.png"], { client: fakeStorage({ failRemove: true }) });
    await removeLandingImages(["x/ai-1.png"], { client: null });
  });

  await rule("① 허용 호스트 — 우리 저장소(landing-images 버킷)의 공개 주소만", () => {
    const storage = fakeStorage();
    const ok = (url: string) => landingImageHostAllowed(url, { client: storage });
    assert.equal(ok(`${BASE}user-1/ai-1.jpg`), true);
    assert.equal(ok("https://proj.supabase.co/storage/v1/object/public/other-bucket/user-1/ai-1.jpg"), false, "다른 버킷");
    assert.equal(ok("https://evil.example/storage/v1/object/public/landing-images/user-1/ai-1.jpg"), false, "다른 호스트");
    assert.equal(ok(`https://proj.supabase.co.evil.example/storage/v1/object/public/landing-images/a.jpg`), false, "호스트 앞부분만 같은 주소");
    assert.equal(ok(`${BASE}../other/a.jpg`), false, "거슬러 올라가는 경로");
    assert.equal(ok(BASE), false, "파일 이름이 없다");
    assert.equal(ok("data:image/png;base64,AAAA"), false);
    assert.equal(ok(""), false);
    assert.equal(landingImageHostAllowed(`${BASE}a.jpg`, { client: null }), false, "저장소가 없으면 아무 주소도 허용하지 않는다");
    assert.equal(landingImageHostAllowed(`${BASE}a.jpg`, { client: fakeStorage({ noUrl: true }) }), false);
  });

  /* ───────── ② 합성 미리보기 전용 주소 ───────── */
  await rule("② 저장소가 없을 때 — 합성 미리보기에서만 작은 PNG 를 data URL 로(길이 한도), 그 밖에는 null", async () => {
    const small = solidPng(16, 16, [100, 110, 120]);
    const preview = await storeLandingImage(small, "image/png", USER, { client: null, synthetic: true });
    assert.ok(preview, "합성 미리보기 — 화면에 보일 주소가 있다");
    assert.match(preview!.url, /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
    assert.ok(preview!.url.length <= AI_PHOTO_PREVIEW_DATA_URL_MAX, `길이 ${preview!.url.length} ≤ ${AI_PHOTO_PREVIEW_DATA_URL_MAX}`);
    assert.equal(preview!.path, "", "지울 파일이 없다");
    assert.equal(AI_PHOTO_PREVIEW_DATA_URL_MAX, 2000, "페이지 기록(aiPhotos.images)의 칸 길이와 같다");
    for (const shape of ["square", "portrait", "landscape"] as const) {
      const made = await fakePngImageEngine.generate({ prompt: "p", title: "", shape });
      assert.ok(made.ok && (await storeLandingImage(made.bytes, made.mime, USER, { client: null, synthetic: true })), `가짜 엔진의 ${shape} 그림은 한도 안`);
    }
    assert.equal(await storeLandingImage(solidPng(64, 64, [1, 2, 3]), "image/png", USER, { client: null, synthetic: true }), null, "한도를 넘는 그림은 싣지 않는다");
    assert.equal(await storeLandingImage(JPEG, "image/jpeg", USER, { client: null, synthetic: true }), null, "PNG 만");
    assert.equal(await storeLandingImage(small, "image/png", USER, { client: null, synthetic: false }), null, "합성 미리보기가 아니면 저장소 없이는 null");
    /* 저장소가 있으면(운영 · 스테이징) 합성 표시가 잘못 켜져 와도 저장소에 올린다 — data URL 을 만들지 않는다 */
    const storage = fakeStorage();
    const stored = await storeLandingImage(small, "image/png", USER, { client: storage, synthetic: true });
    assert.ok(stored!.url.startsWith(BASE) && storage.files.size === 1);
  });

  await rule("② 기본 판정 — 운영 환경(process.env 가 합성 미리보기가 아님)에서는 저장소 없이 null", async () => {
    const keep = { SYNTHETIC_AUTH: process.env.SYNTHETIC_AUTH, PERSISTENCE_MODE: process.env.PERSISTENCE_MODE, APP_ENV: process.env.APP_ENV };
    try {
      delete process.env.SYNTHETIC_AUTH; delete process.env.APP_ENV;
      assert.equal(await storeLandingImage(solidPng(16, 16, [1, 2, 3]), "image/png", USER, { client: null }), null);
    } finally {
      for (const [key, value] of Object.entries(keep)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    }
  });

  await rule("② applyAiPhotos — data URL 은 allowDataUrl 을 켠 호출에서만, 작은 PNG 만 받는다(기본은 https 만)", () => {
    const draft = filledDraft();
    const dataUrl = `data:image/png;base64,${Buffer.from(solidPng(16, 16, [9, 9, 9])).toString("base64")}`;
    const results = [{ id: SLOTS.hero, ok: true, url: dataUrl }];
    assert.equal(applyAiPhotos(draft, results), draft, "기본 — 받지 않는다");
    assert.equal(applyAiPhotos(draft, results, { allowHost: () => true }), draft, "허용 호스트가 무엇이든 받지 않는다");
    assert.equal(applyAiPhotos(draft, results, { allowDataUrl: false }), draft);
    const applied = applyAiPhotos(draft, results, { allowDataUrl: true, allowHost: () => false, now: T0 });
    assert.equal(applied.pageData!.brainwave!.images[SLOTS.hero], dataUrl, "합성 미리보기 — 들어간다(허용 호스트 판정과 따로)");
    landingDraftSchema.parse(applied);
    const long = `data:image/png;base64,${"A".repeat(AI_PHOTO_PREVIEW_DATA_URL_MAX)}`;
    for (const bad of [long, "data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,PGI+", "data:image/png,rawbytes", "data:image/png;base64,AA\nAA", "data:image/jpeg;base64,/9j/4AAQ"]) {
      assert.equal(applyAiPhotos(draft, [{ id: SLOTS.hero, ok: true, url: bad }], { allowDataUrl: true }), draft, bad.slice(0, 40));
    }
  });

  /* ───────── ③ 라우트의 순수 부분 ───────── */
  await rule("③ 처음 만들기 — 대표 2K 1장 + 메뉴 1K 3장 + 로고 1장을 만들어 저장하고 초안에 넣는다", async () => {
    const h = harness();
    const draft = filledDraft();
    const out = await runAiPhotos(input(draft), h.deps);
    const body = out.body as Body;
    assert.equal(out.status, 200);
    assert.equal(h.requests.length, 5);
    assert.equal(body.made, 5); assert.equal(body.failed, 0);
    assert.equal(body.remaining, HOMEPAGE_AI_PHOTOS_DAILY_LIMIT - 1);
    assert.equal(h.saved.length, 1);
    const saved = h.saved[0];
    const images = saved.pageData!.brainwave!.images;
    for (const id of [SLOTS.hero, ...SLOTS.cards.slice(0, 3)]) {
      assert.ok(images[id].startsWith(`${BASE}${USER}/ai-`), `${id} 자리에 우리 저장소 주소`);
      assert.equal(saved.pageData!.aiPhotos!.images[id], images[id]);
    }
    assert.match(images[SLOTS.hero], /\.jpg$/);
    assert.match(saved.logoImageUrl, /\/user-1\/ai-[^/]+\.png$/);
    assert.equal(saved.pageData!.aiPhotos!.model, "gemini-nano-banana-3");
    assert.equal(h.storage.files.size, 5, "올린 파일은 쓰인 것뿐");
    assert.equal(body.site!.updatedAt, "2026-12-17T01:00:05.000Z", "저장한 뒤의 기록을 돌려준다");
    assert.equal(usedAiPhotoCount(saved), 4, "사진 넉 장(로고는 세지 않는다)");
    /* 상호는 구글에 가지 않는다(#925 규칙이 이 길에서도 지켜진다) */
    assert.ok(h.requests.every((request) => !request.prompt.includes(SHOP)));
    assert.ok(h.requests.some((request) => request.prompt.includes(PHOTOS.mood)), "분위기는 planPhotoMood 로");
  });

  await rule("③ 먼저 막는 것 — 초안이 바뀌었으면 409 · 지시문이 없으면 400 · 일이 없으면 200 {site, made:0}(자리 · AI · 저장 0)", async () => {
    const draft = filledDraft();
    const stale = harness();
    const conflict = await runAiPhotos(input(draft, "auto", "2026-12-17T00:59:00.000Z"), stale.deps);
    assert.equal(conflict.status, 409); assert.equal((conflict.body as Body).error!.code, "LANDING_DRAFT_CONFLICT");
    const none = harness();
    const noPlan = await runAiPhotos(input(filledDraft(false)), none.deps);
    assert.equal(noPlan.status, 400); assert.equal((noPlan.body as Body).error!.code, "AI_PHOTOS_PLAN_REQUIRED");
    const unfilled = await runAiPhotos(input(blankDraft()), none.deps);
    assert.equal(unfilled.status, 400, "글 채우기를 하지 않은 초안");
    /* 병원 디자인 — 한 장도 만들지 않는다 */
    const clinic = harness();
    const zero = await runAiPhotos(input(filledDraft(true, "0-2385")), clinic.deps);
    assert.equal(zero.status, 200);
    assert.deepEqual(Object.keys(zero.body as object).sort(), ["made", "site"]);
    assert.equal((zero.body as Body).made, 0);
    for (const h of [stale, none, clinic]) { assert.equal(h.requests.length, 0); assert.equal(h.saved.length, 0); assert.equal(h.lines.length, 0); assert.equal(h.storage.calls.length, 0); }
    /* 자리를 쓰지 않았다 — 같은 저장소로 한도만큼 그대로 잡힌다 */
    const usage = memoryDailyUsageStore();
    const first = harness({ store: usage });
    await runAiPhotos(input(filledDraft(false)), first.deps);
    await runAiPhotos(input(filledDraft(true, "0-2385")), first.deps);
    for (let i = 0; i < HOMEPAGE_AI_PHOTOS_DAILY_LIMIT; i += 1) assert.ok((await first.deps.reserve("landing-ai-photos", OWNER, HOMEPAGE_AI_PHOTOS_DAILY_LIMIT)).ok, `자리 ${i + 1}`);
  });

  await rule("③ mode — auto 는 이미 만든 적이 있으면 다시 만들지 않는다(자리 0) · redo 는 다시 만든다", async () => {
    const usage = memoryDailyUsageStore();
    const h = harness({ store: usage });
    const first = await runAiPhotos(input(filledDraft()), h.deps);
    const made = (first.body as Body).site!.draft;
    const again = await runAiPhotos({ ...input(made), site: (first.body as Body).site!, expectedUpdatedAt: (first.body as Body).site!.updatedAt }, h.deps);
    assert.equal(again.status, 200); assert.equal((again.body as Body).made, 0);
    assert.equal(h.requests.length, 5, "auto 두 번째 — AI 를 부르지 않는다");
    const redo = await runAiPhotos({ ...input(made, "redo"), site: (first.body as Body).site!, expectedUpdatedAt: (first.body as Body).site!.updatedAt }, h.deps);
    assert.equal(redo.status, 200); assert.equal((redo.body as Body).made, 5);
    assert.equal(h.requests.length, 10);
    assert.equal((redo.body as Body).remaining, 0);
    const old = made.pageData!.brainwave!.images[SLOTS.hero];
    assert.notEqual(h.saved[1].pageData!.brainwave!.images[SLOTS.hero], old, "지난 AI 사진 자리는 새 사진으로");
  });

  await rule("③ 사장님이 올린 사진 자리는 만들지 않는다(값을 쓰지 않는다) — 남은 자리만", async () => {
    const draft = filledDraft();
    const mine = "https://proj.supabase.co/storage/v1/object/public/landing-images/user-1/my-photo.jpg";
    const owned: LandingDraft = { ...draft, logoImageUrl: mine, pageData: { ...draft.pageData!, brainwave: { ...draft.pageData!.brainwave!, images: { ...draft.pageData!.brainwave!.images, [SLOTS.hero]: mine } } } };
    const jobs = planPhotoJobs(owned, plan, PHOTOS);
    assert.deepEqual(openPhotoJobs(owned, jobs).map((job) => job.id), SLOTS.cards.slice(0, 3), "대표 사진 · 로고는 빠진다");
    assert.equal(openPhotoJobs(draft, planPhotoJobs(draft, plan, PHOTOS)).length, 5);
    const h = harness();
    const out = await runAiPhotos(input(owned), h.deps);
    assert.equal(h.requests.length, 3);
    assert.ok(h.requests.every((request) => request.size === "1K"), "2K 대표 사진을 부르지 않았다");
    assert.equal((out.body as Body).made, 3);
    assert.equal(h.saved[0].pageData!.brainwave!.images[SLOTS.hero], mine);
    assert.equal(h.saved[0].logoImageUrl, mine);
    /* 모든 자리가 사장님 사진이면 자리도 쓰지 않는다 */
    const all: LandingDraft = { ...owned, pageData: { ...owned.pageData!, brainwave: { ...owned.pageData!.brainwave!, images: { ...owned.pageData!.brainwave!.images, ...Object.fromEntries(SLOTS.cards.map((id) => [id, mine])) } } } };
    const none = harness({ account: 1 });
    const zero = await runAiPhotos(input(all, "redo"), none.deps);
    assert.equal(zero.status, 200); assert.equal((zero.body as Body).made, 0); assert.equal(none.requests.length, 0);
    assert.ok((await none.deps.reserve("landing-ai-photos", OWNER, 1)).ok, "자리를 쓰지 않았다");
  });

  await rule("③ 하루 한도 — 계정 한도를 넘으면 429(AI 0) · 전체 한도를 넘으면 429 이고 계정 자리는 돌려준다 · 못 읽으면 503", async () => {
    const usage = memoryDailyUsageStore();
    const h = harness({ store: usage, account: 1 });
    assert.equal((await runAiPhotos(input(filledDraft()), h.deps)).status, 200);
    const over = await runAiPhotos(input(filledDraft()), h.deps);
    assert.equal(over.status, 429); assert.equal((over.body as Body).error!.code, "AI_PHOTOS_LIMIT");
    assert.equal(h.requests.length, 5, "한도를 넘은 요청은 AI 를 부르지 않는다");
    /* 전체 합계 — 다른 계정이 이미 다 썼다 */
    const shared = memoryDailyUsageStore();
    const full = harness({ store: shared, total: 1 });
    assert.equal((await runAiPhotos({ ...input(filledDraft()), ownerHash: "someone-else", userId: "user-2" }, full.deps)).status, 200);
    const blocked = await runAiPhotos(input(filledDraft()), full.deps);
    assert.equal(blocked.status, 429); assert.equal((blocked.body as Body).error!.code, "AI_PHOTOS_BUSY");
    assert.equal(full.requests.length, 5);
    for (let i = 0; i < HOMEPAGE_AI_PHOTOS_DAILY_LIMIT; i += 1) assert.ok((await full.deps.reserve("landing-ai-photos", OWNER, HOMEPAGE_AI_PHOTOS_DAILY_LIMIT)).ok, "전체 한도로 막힌 요청은 계정 자리를 쓰지 않는다");
    /* 한도 저장소를 못 읽으면 막는다 */
    const broken = harness();
    broken.deps.reserve = async () => ({ ok: false, reason: "unavailable" });
    const down = await runAiPhotos(input(filledDraft()), broken.deps);
    assert.equal(down.status, 503); assert.equal(broken.requests.length, 0);
  });

  await rule("③ AI 를 부른 뒤에는 자리를 돌려주지 않는다 — 전부 실패 · 저장 충돌이어도", async () => {
    const usage = memoryDailyUsageStore();
    const failing = harness({ store: usage, account: 1, engine: async () => ({ ok: false, message: "그림을 만들지 못했어요." }) });
    const out = await runAiPhotos(input(filledDraft()), failing.deps);
    assert.equal(out.status, 200); assert.equal((out.body as Body).made, 0); assert.equal((out.body as Body).failed, 5);
    assert.equal(failing.saved.length, 0, "넣을 것이 없으면 저장하지 않는다");
    assert.equal((out.body as Body).site!.updatedAt, T0, "초안은 그대로");
    assert.equal((await runAiPhotos(input(filledDraft()), failing.deps)).status, 429, "실패한 호출도 한 번으로 센다");
    const usage2 = memoryDailyUsageStore();
    const conflict = harness({ store: usage2, account: 1, conflictOnSave: true });
    assert.equal((await runAiPhotos(input(filledDraft()), conflict.deps)).status, 409);
    assert.equal((await runAiPhotos(input(filledDraft()), conflict.deps)).status, 429, "충돌을 일부러 내도 한도는 줄어든다");
  });

  await rule("③ 부분 실패 — 성공한 것만 저장하고 넣는다(엔진 실패 · 엔진이 던짐 · 올리기 실패)", async () => {
    const storage = fakeStorage({ failUpload: (name) => name.endsWith(".png") });
    const h = harness({
      storage,
      engine: async (request, index) => {
        if (index === 1) return { ok: false, message: "x" };
        if (index === 2) throw new Error("engine exploded with secret-KEY");
        return request.format === "png" ? { ok: true, mime: "image/png", bytes: PNG } : { ok: true, mime: "image/jpeg", bytes: JPEG };
      },
    });
    const out = await runAiPhotos(input(filledDraft()), h.deps);
    const body = out.body as Body;
    assert.equal(out.status, 200);
    assert.equal(body.made, 2, "대표 사진 + 메뉴 한 장");
    assert.equal(body.failed, 3, "엔진 실패 1 · 던짐 1 · 로고 올리기 실패 1");
    assert.equal(h.storage.files.size, 2);
    assert.equal(h.saved[0].logoImageUrl, filledDraft().logoImageUrl, "로고는 그대로");
    assert.ok(!JSON.stringify(out.body).includes("secret-KEY"), "엔진 오류 글은 답에 싣지 않는다");
    assert.equal(usedAiPhotoCount(h.saved[0]), 2);
  });

  await rule(`③ 동시 ${AI_PHOTOS_CONCURRENCY}개 제한 · 전체 예산 ${AI_PHOTOS_BUDGET_MS / 1000}초 — 예산을 넘긴 호출은 실패로 치고 기다리지 않는다`, async () => {
    assert.equal(AI_PHOTOS_CONCURRENCY, 4); assert.equal(AI_PHOTOS_BUDGET_MS, 75_000);
    const h = harness({ engine: async (request) => { await new Promise((resolve) => setTimeout(resolve, 15)); return request.format === "png" ? { ok: true, mime: "image/png", bytes: PNG } : { ok: true, mime: "image/jpeg", bytes: JPEG }; } });
    await runAiPhotos(input(filledDraft()), h.deps);
    assert.equal(h.running.max, 4, "다섯 일을 넷씩");
    /* 예산 — 느린 호출은 끊고 시간 안에 된 것은 저장한다 */
    const image = (request: ImageRequest) => request.format === "png" ? { ok: true as const, mime: "image/png" as const, bytes: PNG } : { ok: true as const, mime: "image/jpeg" as const, bytes: JPEG };
    /* 늦는 호출의 타이머는 시험이 끝난 뒤 프로세스를 붙잡지 않는다(unref). 빠른 호출(5ms)과 예산(300ms) · 늦는 호출(3초) 사이를 넉넉히 벌려 느린 기계에서도 순서가 같다 */
    const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref?.(); });
    const slow = harness({ budgetMs: 300, engine: async (request, index) => { await wait(index === 0 ? 5 : 3000); return image(request); } });
    const started = Date.now();
    const out = await runAiPhotos(input(filledDraft()), slow.deps);
    assert.ok(Date.now() - started < 2000, `늦는 호출(3초)을 기다리지 않고 돌아온다(${Date.now() - started}ms)`);
    assert.equal((out.body as Body).made, 1); assert.equal((out.body as Body).failed, 4);
    assert.equal(slow.saved.length, 1, "시간 안에 된 것은 저장한다");
    assert.deepEqual(slow.lines.map((line) => `${line.model} ${line.ok} ${line.images}`).sort(), ["gemini-nano-banana-3:1K false 4", "gemini-nano-banana-3:2K true 1"], "끊긴 호출은 실패 줄");
    /* 예산이 끝난 뒤에는 새 호출을 시작하지 않는다 */
    const stuck = harness({ budgetMs: 40, engine: async (request) => { await wait(3000); return image(request); } });
    const none = await runAiPhotos(input(filledDraft()), stuck.deps);
    assert.equal(stuck.requests.length, 4, "다섯째 일은 부르지 않았다");
    assert.equal((none.body as Body).made, 0); assert.equal((none.body as Body).failed, 5);
    assert.equal(stuck.saved.length, 0);
    assert.deepEqual(stuck.lines.map((line) => line.images).reduce((a, b) => a + b, 0), 4, "부르지 않은 일은 기록하지 않는다");
    /* 예산이 끝났는지는 끊은 그 순간에 정해진다 — 시계가 덜 간 것으로 읽혀도(타이머가 1ms 일찍 울리는 기계) 새 호출을 시작하지 않는다.
       시계를 멈춰 두면 '남은 시간'은 늘 양수다: 끊긴 뒤 시계만 보고 다섯째 일을 부르면(버려질 그림에 값을 치른다) 여기서 떨어진다 */
    const frozen = harness({ budgetMs: 40, engine: async (request) => { await wait(3000); return image(request); } });
    const realNow = Date.now, at = realNow();
    Date.now = () => at;
    let late: Awaited<ReturnType<typeof runAiPhotos>>;
    try { late = await runAiPhotos(input(filledDraft()), frozen.deps); } finally { Date.now = realNow; }
    assert.equal(frozen.requests.length, 4, "시계가 멈춰 있어도 다섯째 일은 부르지 않았다");
    assert.equal((late.body as Body).made, 0); assert.equal((late.body as Body).failed, 5);
  });

  await rule("③ 저장 충돌 — 방금 올린 파일을 모두 지우고 409 · 저장이 던진 다른 오류도 지우고 그대로 던진다", async () => {
    const h = harness({ conflictOnSave: true });
    const out = await runAiPhotos(input(filledDraft()), h.deps);
    assert.equal(out.status, 409); assert.equal((out.body as Body).error!.code, "LANDING_DRAFT_CONFLICT");
    assert.equal(h.storage.calls.filter((call) => call.startsWith("upload ")).length, 5);
    assert.equal(h.storage.files.size, 0, "올린 다섯 장을 모두 지웠다");
    const broken = harness();
    broken.deps.save = async () => { throw new Error("DB_DOWN"); };
    await assert.rejects(() => runAiPhotos(input(filledDraft()), broken.deps), /DB_DOWN/);
    assert.equal(broken.storage.files.size, 0);
  });

  await rule("③ allowHost — 우리 저장소 주소가 아니면 넣지 않고, 쓰이지 않은 파일은 지운다", async () => {
    const h = harness({ allowHost: () => false });
    const out = await runAiPhotos(input(filledDraft()), h.deps);
    assert.equal(out.status, 200); assert.equal((out.body as Body).made, 0); assert.equal((out.body as Body).failed, 5);
    assert.equal(h.saved.length, 0);
    assert.equal(h.storage.files.size, 0, "넣지 못한 파일은 남기지 않는다");
    /* 저장이 엉뚱한 주소를 돌려줘도 초안에 들어가지 않는다 */
    const evil = harness();
    evil.deps.store = async () => ({ url: "https://evil.example/a.jpg", path: "user-1/ai-x.jpg" });
    const refused = await runAiPhotos(input(filledDraft()), evil.deps);
    assert.equal((refused.body as Body).made, 0); assert.equal(evil.saved.length, 0);
    /* 운영 길(allowDataUrl false)은 data URL 을 받지 않는다 */
    const data = harness();
    data.deps.store = async () => ({ url: `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`, path: "" });
    const none = await runAiPhotos(input(filledDraft()), data.deps);
    assert.equal((none.body as Body).made, 0); assert.equal(data.saved.length, 0);
    data.deps.allowDataUrl = true;
    assert.equal(((await runAiPhotos(input(filledDraft()), data.deps)).body as Body).made, 5, "합성 미리보기 길만 받는다");
  });

  await rule("③ 기록 줄 — kind landing-ai-photos, 크기별 한 줄(model '<모델>:<크기>', 장수), 실패는 ok:false", async () => {
    assert.equal(AI_PHOTOS_USAGE_KIND, "landing-ai-photos");
    const h = harness();
    await runAiPhotos(input(filledDraft()), h.deps);
    assert.deepEqual(h.lines.sort((a, b) => a.model.localeCompare(b.model)), [
      { ok: true, model: imageUsageModel("gemini-nano-banana-3", "1K"), images: 4 },
      { ok: true, model: imageUsageModel("gemini-nano-banana-3", "2K"), images: 1 },
    ]);
    const mixed = harness({ engine: async (request, index) => index === 0 || index === 2 ? { ok: false, message: "x" } : request.format === "png" ? { ok: true, mime: "image/png", bytes: PNG } : { ok: true, mime: "image/jpeg", bytes: JPEG } });
    await runAiPhotos(input(filledDraft()), mixed.deps);
    assert.deepEqual(mixed.lines.sort((a, b) => `${a.model}${a.ok}`.localeCompare(`${b.model}${b.ok}`)), [
      { ok: false, model: "gemini-nano-banana-3:1K", images: 1 },
      { ok: true, model: "gemini-nano-banana-3:1K", images: 3 },
      { ok: false, model: "gemini-nano-banana-3:2K", images: 1 },
    ]);
    /* 올리기에 실패한 그림도 AI 는 만들었다(값이 나갔다) — 성공 줄에 센다 */
    const uploadFails = harness({ storage: fakeStorage({ failUpload: () => true }) });
    await runAiPhotos(input(filledDraft()), uploadFails.deps);
    assert.deepEqual(uploadFails.lines.map((line) => line.ok), [true, true]);
    /* recordLlmUsage 관례 — (kind, provider, ok, { inputTokens 0, outputTokens 장수 }, { model, elapsedMs }) */
    const calls: unknown[][] = [];
    await recordAiPhotoUsage({ ok: false, model: "gemini-nano-banana-3:2K", images: 2, elapsedMs: 1234 }, async (...args: unknown[]) => { calls.push(args); });
    assert.deepEqual(calls, [["landing-ai-photos", "google", false, { inputTokens: 0, outputTokens: 2 }, { model: "gemini-nano-banana-3:2K", elapsedMs: 1234 }]]);
    /* 기록이 던져도 만드는 일은 끝난다 */
    const noisy = harness();
    noisy.deps.record = async () => { throw new Error("log down"); };
    assert.equal((await runAiPhotos(input(filledDraft()), noisy.deps)).status, 200);
  });

  /* ───────── ④ 라우트 배선 ───────── */
  const route = read("app/api/projects/[projectId]/landing/ai-photos/route.ts");
  const fillRoute = read("app/api/projects/[projectId]/landing/ai-fill/route.ts");
  await rule("④ 라우트 순서 — rate limit → 엔진 없음 404 → 신원 → 손님 401 → 편집 권한 → 본문", () => {
    const post = route.slice(route.indexOf("export async function POST"));
    const order = ["enforceRateLimit(\"landing-ai-photos\"", "homepageImageEngine(", "if (!engine) return notOpen();", "requireGuestIdentity()", "if (!homepageAiPhotosOpenTo(identity)) return notOpen();", "status: 401", "checkLandingEditAccess(", "bodySchema.safeParse(", "runAiPhotos("].map((mark) => post.indexOf(mark));
    assert.ok(order.every((at) => at >= 0), `표시가 모두 있다: ${order.join(",")}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order, "순서");
    assert.match(route, /const notOpen = \(\) => NextResponse\.json\([^\n]*\{ status: 404 \}\);/, "엔진이 없으면 없는 길처럼 404");
    assert.match(post, /if \(!identity\.userId\) return NextResponse\.json\([^\n]*\{ status: 401 \}\)/, "로그인 계정만");
    assert.match(route, /mode: z\.enum\(\["auto", "redo"\]\)/);
    assert.match(route, /expectedUpdatedAt: z\.string\(\)\.min\(1\)\.max\(60\)/);
    assert.match(route, /export const runtime = "nodejs"/);
    /* 운영에서는 data URL 길이 절대 열리지 않는다 — 합성 미리보기 판정 한 곳으로만 켠다 */
    assert.match(post, /allowDataUrl: synthetic\b/);
    assert.match(post, /const synthetic = syntheticPreviewEnabled\(\);/);
    assert.match(post, /allowHost: \(url\) => landingImageHostAllowed\(url\)/);
    assert.match(post, /HOMEPAGE_AI_PHOTOS_DAILY_LIMIT/); assert.match(post, /homepageAiPhotosDailyTotal\(\)/);
    assert.match(post, /withUsageContext\(\{ planId, ownerHash: identity\.hash \}/, "기록 줄이 그 사업에 붙는다");
    assert.ok(!/console\.(log|error)\([^)]*(prompt|scene|GEMINI)/.test(route), "지시문 · 열쇠를 기록에 남기지 않는다");
  });

  await rule("④ 엔진이 있는가 한 곳 판정 — 꺼짐(운영 기본)이면 없음 · 합성 미리보기는 스위치 없이 있음", () => {
    assert.equal(homepageAiPhotosAvailable({}, false), false, "운영 기본");
    assert.equal(homepageAiPhotosAvailable({ NODE_ENV: "production" }, false), false);
    assert.equal(homepageAiPhotosAvailable({ GEMINI_API_KEY: "k" }, false), false, "열쇠만 있고 스위치 꺼짐");
    assert.equal(homepageAiPhotosAvailable({ HOMEPAGE_AI_PHOTOS_ENABLED: "1" }, false), false, "스위치만 켜고 열쇠 없음 — 지시문도 부탁하지 않는다");
    assert.equal(homepageAiPhotosAvailable({ HOMEPAGE_AI_PHOTOS_ENABLED: "1", GEMINI_API_KEY: "k" }, false), true);
    assert.equal(homepageAiPhotosAvailable({}, true), true, "합성 미리보기");
    assert.equal(homepageAiPhotosAvailable({ SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "local" }), true, "합성 미리보기 환경은 스스로 알아본다");
    assert.equal(homepageAiPhotosAvailable({ HOMEPAGE_IMAGE_ENGINE: "fake", NODE_ENV: "production" }, false), false, "운영에서 fake 는 무시");
    /* 글 채우기 라우트가 같은 판정을 쓴다 — 프롬프트에 photos 규칙을 넣는 조건과 photosAvailable 이 한 곳에서 나온다 */
    /* 2026-12-18 — 같은 판정 + 이 계정에게 열렸는지(스위치 operators 면 운영자만 · scripts/homepage-pick-three.test.ts ⑦) */
    assert.match(fillRoute, /const photos = homepageAiPhotosFor\(identity\);/);
    assert.match(read("lib/landing/ai-photos-config.ts"), /return homepageAiPhotosAvailable\(env, synthetic\) && homepageAiPhotosOpenTo\(who, env\);/, "엔진 판정은 그대로 한 곳(homepageAiPhotosAvailable)");
    assert.ok(!/homepageAiPhotosEnabled\(/.test(fillRoute), "스위치를 따로 읽지 않는다");
    assert.match(fillRoute, /homepageFillPrompt\(plan, \{ photos \}\)/);
    assert.match(fillRoute, /photosAvailable: photos && Boolean\(identity\.userId\)/, "엔진이 있고 로그인 계정일 때만 true");
  });

  await rule("④ 전체 하루 합계 — HOMEPAGE_AI_PHOTOS_DAILY_TOTAL(기본 150), 이상한 값은 기본", () => {
    assert.equal(HOMEPAGE_AI_PHOTOS_DAILY_TOTAL_DEFAULT, 150);
    assert.equal(homepageAiPhotosDailyTotal({}), 150);
    assert.equal(homepageAiPhotosDailyTotal({ HOMEPAGE_AI_PHOTOS_DAILY_TOTAL: "40" }), 40);
    assert.equal(homepageAiPhotosDailyTotal({ HOMEPAGE_AI_PHOTOS_DAILY_TOTAL: "0" }), 0, "0 은 모두 막기");
    for (const bad of ["", "abc", "-3", "1.5", "99999999"]) assert.equal(homepageAiPhotosDailyTotal({ HOMEPAGE_AI_PHOTOS_DAILY_TOTAL: bad }), 150, `'${bad}'`);
  });

  await rule("④ 동의 표 · 값 받는 종류 · 스위치 표", () => {
    const row = AI_CONSENT_ROUTES.find((item) => item.path === "/api/projects/[projectId]/landing/ai-photos");
    assert.ok(row, "AI 국외 이전 동의 문지기에 등록");
    assert.deepEqual(row!.methods, ["POST"]);
    assert.ok(aiConsentRoute("/api/projects/abc/landing/ai-photos", "POST"));
    assert.equal(aiConsentRoute("/api/projects/abc/landing/ai-photos", "GET"), null, "쓸 수 있는지 읽기는 AI 를 부르지 않는다");
    const paid = { kind: "landing-ai-photos", model: "gemini-nano-banana-3:2K", ok: true, input_tokens: 0, output_tokens: 10, cache_read_tokens: 0, cache_write_tokens: 0, created_at: T0 };
    assert.equal(freeAiCostKrw([paid], 1400), 0, "landing-ai-fill 과 같게 무료 AI 상한에서 뺀다");
    assert.ok(freeAiCostKrw([{ ...paid, kind: "talk" }], 1400) > 0, "(견줌) 다른 종류는 센다");
    const flag = FEATURE_SWITCHES.find((item) => item.env === "HOMEPAGE_AI_PHOTOS_ENABLED");
    assert.equal(flag!.state, "secret");
    assert.ok(flag!.why?.includes("처리방침에 구글을 받는 곳으로 넣은 뒤에 켠다"));
    /* GET — 엔진과 로그인만 보고 답한다(자리 · AI 0) */
    const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
    assert.ok(get.length > 0, "GET 이 POST 앞에 있다");
    assert.ok(!/runAiPhotos|reserveDailyUsage|generate\(/.test(get));
  });

  /* ───────── ⑤ 화면 ───────── */
  const screen = read("app/plan/homepage/HomepageScreen.tsx");
  await rule("⑤ 스위치 꺼짐 — 글 채우기 답에 photosAvailable 이 true 일 때만 두 번째 요청을 보낸다", () => {
    /* 2026-12-17: 구글 전송 동의를 받은 계정(photosConsent agreed)일 때만 저절로 잇는다 — photosAvailable 만으로는 보내지 않는다(scripts/homepage-photo-consent.test.ts ⑤) */
    assert.equal(wantsAiPhotos({ photosAvailable: true, photosConsent: "agreed" }), true);
    assert.equal(wantsAiPhotos({ photosAvailable: true }), false, "동의 상태가 없으면 저절로 보내지 않는다");
    for (const off of [{}, { photosAvailable: false }, { photosAvailable: "true" }, { photosAvailable: 1 }, { photosAvailable: false, photosConsent: "agreed" }, { photosAvailable: "true", photosConsent: "agreed" }, null, undefined]) assert.equal(wantsAiPhotos(off as never), false, JSON.stringify(off));
    /* 화면에서 사진 만들기 주소를 부르는 곳은 한 함수뿐이고, 저절로 부르는 곳은 wantsAiPhotos 뒤에만 있다 */
    assert.equal(screen.match(/\/landing\/ai-photos`/g)?.length, 3, "POST 하나 + 쓸 수 있는지 읽기 둘(안내 줄 · 시안을 고른 뒤 사진 단계 readPhotoReply — 읽기만)");
    assert.equal(screen.match(/\/landing\/ai-photos`, \{ method: "POST"/g)?.length, 1, "사진 만들기(POST)는 여전히 한 곳");
    const auto = screen.match(/if \(wantsAiPhotos\(data\)\) await makeAiPhotos\([^\n]*"auto"[^\n]*\);/);
    assert.ok(auto, "글 채우기가 끝난 뒤 wantsAiPhotos 일 때만 auto");
    assert.equal(screen.match(/makeAiPhotos\(/g)?.length, 2, "부르는 곳은 둘 — 저절로 1 · 사장님이 누른 것 1(다시 만들기 · 동의한 뒤 만들기)");
    /* 쓸 수 있는지 읽기(GET)는 생성 사진이 있는 초안에서만 — 꺼진 운영 기본(생성 사진 0장)에서는 요청이 늘지 않는다 */
    assert.match(screen, /if \(!aiPhotoCount \|\| !projectId \|\| !editable\) return;\s*\n[^\n]*\n?[^\n]*fetch\(`\/api\/projects\/\$\{projectId\}\/landing\/ai-photos`/);
  });

  await rule("⑤ 끊긴 답 — aiPhotos.at 이 바뀌었으면 만든 것으로 본다(aiFillLanded 방식)", () => {
    const before = siteOf(filledDraft());
    assert.equal(aiPhotosMark(before), "");
    assert.equal(aiPhotosMark(null), "");
    assert.equal(aiPhotosLanded("", before), false);
    const made = siteOf(applyAiPhotos(filledDraft(), [{ id: SLOTS.hero, ok: true, url: `${BASE}user-1/ai-1.jpg` }], { now: T0 }));
    assert.equal(aiPhotosMark(made), T0);
    assert.equal(aiPhotosLanded("", made), true);
    assert.equal(aiPhotosLanded(T0, made), false, "요청 전과 같으면 아직");
    assert.match(screen, /aiPhotosLanded\(before, data\.site\)/);
  });

  await rule("⑤ 안내 줄 · 다시 만들기 단추 — 생성 사진이 쓰이고 엔진이 있을 때만, 남은 횟수가 없으면 단추 숨김", () => {
    assert.equal(showAiPhotoRedo({ available: true, remaining: null }), true, "아직 모르면 보인다");
    assert.equal(showAiPhotoRedo({ available: true, remaining: 1 }), true);
    assert.equal(showAiPhotoRedo({ available: true, remaining: 0 }), false);
    assert.equal(showAiPhotoRedo({ available: false, remaining: 2 }), false, "스위치 꺼짐 · 엔진 없음");
    assert.match(screen, /aiPhotosAvailable && aiPhotoCount > 0 && !aiFilling/, "안내 줄 조건");
    assert.match(screen, /tr\("homepage\.aiPhotos\.notice", \{ n: aiPhotoCount \}\)/);
    assert.match(screen, /showAiPhotoRedo\(\{ available: aiPhotosAvailable, remaining: aiPhotosRemaining \}\)/);
    assert.match(screen, /tr\("homepage\.aiPhotos\.redo"\)/);
    assert.match(screen, /tr\("homepage\.aiPhotos\.running"\)/);
    /* 모양은 기존 안내 줄 그대로 */
    assert.match(screen, /className=\{styles\.aiFillNotice\} role="status" data-ai-photos/);
    assert.ok(!/aiPhoto/i.test(read("app/plan/homepage/page.module.css")), "새 스타일을 만들지 않는다");
  });

  await rule("⑤ 공개 확인 — 생성 사진이 남아 있으면 기존 확인 창으로 한 번 묻는다", () => {
    const publish = screen.slice(screen.indexOf("const publish = useCallback"), screen.indexOf("const unpublish = useCallback"));
    assert.match(publish, /usedAiPhotoCount\(draft\)/);
    assert.match(publish, /askConfirm\(\{[^}]*tr\("homepage\.aiPhotos\.publishConfirm", \{ n: [a-zA-Z]+ \}\)/);
    assert.ok(publish.indexOf("homepage.aiPhotos.publishConfirm") < publish.indexOf("persistLandingDraft("), "저장 · 공개 전에 묻는다");
    assert.match(publish, /cancelled: true/);
  });

  await rule("⑤ 문구 — 다섯 언어 표에 모두 있고 한국어는 정한 글 그대로", () => {
    const ko = CATALOGS.ko as Record<string, string>;
    assert.equal(ko["homepage.aiPhotos.running"], "사진을 만들고 있어요");
    assert.equal(ko["homepage.aiPhotos.notice"], "AI가 만든 예시 사진이 {n}장 있어요. 실제와 다르면 내 사진으로 바꿔 주세요.");
    assert.equal(ko["homepage.aiPhotos.redo"], "사진 다시 만들기");
    assert.equal(ko["homepage.aiPhotos.publishConfirm"], "AI가 만든 예시 사진이 {n}장 있어요. 실제 메뉴와 다르면 손님이 오해할 수 있어요.");
    assert.equal(ko["landing.aiPhotos.publicNote"], "일부 이미지는 이해를 돕기 위한 예시예요.");
    const keys = Object.keys(ko).filter((key) => key.startsWith("homepage.aiPhotos.") || key.startsWith("landing.aiPhotos."));
    assert.ok(keys.length >= 5);
    for (const locale of ["en", "ja", "zh", "vi"] as const) {
      const table = CATALOGS[locale] as Record<string, string>;
      for (const key of keys) {
        assert.ok(table[key]?.trim(), `${locale} ${key}`);
        assert.ok(!/[가-힯]/.test(table[key]), `${locale} ${key} 는 한국어가 아니다`);
        assert.equal(table[key].includes("{n}"), ko[key].includes("{n}"), `${locale} ${key} 의 {n}`);
      }
    }
  });

  /* ───────── ⑥ 공개 페이지 ───────── */
  await rule("⑥ 생성 사진이 실제로 쓰인 수 — 자리의 사진이 기록과 같을 때만(사장님이 바꾼 자리 · 숨긴 자리 · 로고는 세지 않는다)", () => {
    const base = filledDraft();
    assert.equal(usedAiPhotoCount(base), 0, "만든 적 없음");
    assert.equal(usedAiPhotoCount(null), 0);
    assert.equal(usedAiPhotoCount({ ...base, pageData: null } as unknown as LandingDraft), 0);
    const url = (n: number) => `${BASE}user-1/ai-${n}.jpg`;
    const made = applyAiPhotos(base, [{ id: SLOTS.hero, ok: true, url: url(1) }, { id: SLOTS.cards[0], ok: true, url: url(2) }, { id: AI_PHOTO_LOGO_ID, ok: true, url: `${BASE}user-1/ai-3.png` }], { now: T0 });
    assert.equal(usedAiPhotoCount(made), 2);
    const bw = made.pageData!.brainwave!;
    const replaced: LandingDraft = { ...made, pageData: { ...made.pageData!, brainwave: { ...bw, images: { ...bw.images, [SLOTS.hero]: `${BASE}user-1/mine.jpg` } } } };
    assert.equal(usedAiPhotoCount(replaced), 1, "사장님이 바꾼 자리");
    const hidden: LandingDraft = { ...made, pageData: { ...made.pageData!, brainwave: { ...bw, hidden: [...bw.hidden, SLOTS.cards[0]] } } };
    assert.equal(usedAiPhotoCount(hidden), 1, "숨긴 자리");
    const allReplaced: LandingDraft = { ...replaced, pageData: { ...replaced.pageData!, brainwave: { ...replaced.pageData!.brainwave!, images: { ...replaced.pageData!.brainwave!.images, [SLOTS.cards[0]]: "" } } } };
    assert.equal(usedAiPhotoCount(allReplaced), 0, "로고만 남으면 0");
    const emptyRecord: LandingDraft = { ...base, pageData: { ...base.pageData!, aiPhotos: { at: T0, images: { [SLOTS.hero]: "" }, logo: "", model: "" } } };
    assert.equal(usedAiPhotoCount(emptyRecord), 0, "빈 기록은 빈 자리와 짝이 아니다");
  });

  await rule("⑥ 공개 페이지 — 생성 사진이 있을 때만 바닥글에 작은 글씨 한 줄(없으면 그 자리에 아무것도 그리지 않는다)", () => {
    const page = read("components/public-landing-client.tsx");
    const footer = page.slice(page.indexOf('<footer className="public-landing-footer">'), page.indexOf("</footer>"));
    assert.match(footer, /\{usedAiPhotoCount\(config\) > 0 \? <small data-ai-photo-note>\{tr\("landing\.aiPhotos\.publicNote"\)\}<\/small> : null\}/);
    assert.equal(page.match(/landing\.aiPhotos\.publicNote/g)?.length, 1);
    assert.ok(footer.indexOf("data-ai-photo-note") < footer.indexOf("<HomepageReport"), "신고 줄 위 — 호스팅 표기 곁");
    /* 공개 페이지 묶음에 사진 만드는 코드가 딸려 가지 않는다 — 판정 모듈은 아무것도 가져오지 않는다(형식만) */
    assert.ok(!/^import (?!type )/m.test(read("lib/landing/ai-photo-notice.ts")), "ai-photo-notice.ts 는 형식만 가져온다");
    assert.ok(!/ai-photos["']/.test(page), "공개 페이지가 ai-photos.ts 를 가져오지 않는다");
    assert.ok(!/public-landing[^{]*\{[^}]*ai-photo/i.test(read("app/globals.css")), "새 스타일 없음");
  });

  /* ───────── ⑦ 사진 올리기 라우트 — 동작 불변 ───────── */
  await rule("⑦ putLandingImage — 올리기 인자 · 실패 갈래가 예전 라우트와 같다", async () => {
    const storage = fakeStorage();
    const file = new File([new Uint8Array(PNG)], "my.png", { type: "image/png" });
    const put = await putLandingImage(storage, "user-1/abc.png", file, "image/png");
    assert.deepEqual(put, { ok: true, url: `${BASE}user-1/abc.png` });
    assert.deepEqual(storage.calls, ["upload landing-images user-1/abc.png", "url landing-images user-1/abc.png"]);
    assert.deepEqual(storage.uploadOptions, [{ contentType: "image/png", upsert: false }]);
    const failing = fakeStorage({ failUpload: () => true });
    assert.deepEqual(await putLandingImage(failing, "user-1/x.png", file, "image/png"), { ok: false, reason: "upload_failed", message: "boom" });
    assert.deepEqual(failing.calls, ["upload landing-images user-1/x.png"], "올리지 못했으면 거기서 끝");
    const noUrl = fakeStorage({ noUrl: true });
    assert.deepEqual(await putLandingImage(noUrl, "user-1/y.png", file, "image/png"), { ok: false, reason: "url_failed" });
    assert.deepEqual(noUrl.calls, ["upload landing-images user-1/y.png", "url landing-images user-1/y.png", "remove landing-images user-1/y.png"], "주소가 없으면 올린 파일을 지운다");
  });

  await rule("⑦ 올리기 라우트 — 검사 · 한도 · 이름 · 답 모양이 그대로다", () => {
    const uploads = read("app/api/uploads/route.ts");
    const post = uploads.slice(uploads.indexOf("export async function POST"), uploads.indexOf("export async function DELETE"));
    const order = ['enforceRateLimit("upload-image"', "getAuthenticatedUser()", "getServerSupabase()", "req.formData()", "ALLOWED[file.type]", "file.size > MAX_BYTES", "reserveUploadSlot(user.id, paidAccount, file.size)", "putLandingImage(supabase, name, file, file.type)", "issueUploadCleanupToken("].map((mark) => post.indexOf(mark));
    assert.ok(order.every((at) => at >= 0), `표시가 모두 있다: ${order.join(",")}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order, "순서");
    assert.match(post, /const name = `\$\{user\.id\}\/\$\{crypto\.randomUUID\(\)\}\.\$\{ext\}`;/, "사장님이 올린 사진 이름에는 ai- 가 붙지 않는다");
    assert.match(uploads, /const MAX_BYTES = 5 \* 1024 \* 1024;/);
    assert.match(uploads, /"image\/png": "png",\s*"image\/jpeg": "jpg",\s*"image\/webp": "webp",/);
    assert.match(post, /\{ error: "upload_failed", message: "사진을 올리지 못했어요\. 잠시 후 다시 시도해 주세요\." \},\s*\{ status: 502 \}/);
    assert.match(post, /\{ error: "url_failed", message: "사진 주소를 만들지 못했어요\." \}, \{ status: 502 \}/);
    assert.match(post, /console\.error\("\[upload\] 실패:", put\.message\);/);
    assert.equal(post.match(/await slot\.release\(\);/g)?.length, 2, "올리기 · 주소 실패 때 자리를 돌려준다");
    assert.match(post, /return NextResponse\.json\(\{ url: put\.url, \.\.\.\(cleanupToken \? \{ cleanupToken \} : \{\}\) \}\);/);
    assert.match(uploads, /storage\.from\(LANDING_IMAGE_BUCKET\)\.getPublicUrl\(path\)/, "지우기 길은 같은 버킷");
    assert.match(uploads, /storage\.from\(LANDING_IMAGE_BUCKET\)\.remove\(\[path\]\)/);
    assert.ok(!/storeLandingImage|ai-\$\{/.test(uploads), "올리기 라우트는 AI 사진 길을 쓰지 않는다");
  });

  finished = true;
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nlanding-ai-photos-route: all rules passed");
}
/* 끝까지 가지 못하고 프로세스가 끝나면(풀리지 않는 약속) 통과로 읽히지 않게 */
let finished = false;
process.on("exit", (code) => { if (!finished && code === 0) { console.log("FAIL 시험이 끝까지 돌지 않았다"); process.exitCode = 1; } });
main();
