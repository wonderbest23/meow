import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ImageEngine } from "../lib/artifacts/image";
import { applyHomepageCopy, cleanPhotoPlan, normalizeHomepageCopy } from "../lib/landing/ai-fill";
import { offersAiPhotos, wantsAiPhotos } from "../lib/landing/ai-fill-auto";
import { homepageAiPhotosAvailable, homepageImageEngine } from "../lib/landing/ai-photos-config";
import { runAiPhotos, type AiPhotosDeps } from "../lib/landing/ai-photos-run";
import { createBusinessTemplate } from "../lib/landing/brainwave/business-content";
import { landingDraftSchema, type LandingDraft, type LandingSiteRecord } from "../lib/landing/domain";
import { landingDraftFromPlan } from "../lib/landing/from-plan";
import { memoryDailyUsageStore, reserveDailyUsage } from "../lib/daily-usage";
import { AI_CONSENT_EXEMPT, AI_CONSENT_ROUTES, AI_CONSENT_VERSION, aiConsentRoute } from "../lib/consent/ai-routes";
import { ACCOUNT_CONSENT_KINDS, consentRows } from "../lib/consent/account-consents";
import {
  HOMEPAGE_PHOTO_CONSENT_VERSION, PHOTO_CONSENT_MESSAGE, PHOTO_CONSENT_REQUIRED_CODE,
  memoryPhotoConsentStore, photoConsentGiven, photoConsentState, readPhotoConsent, setPhotoConsent, type PhotoConsent, type PhotoConsentStore,
} from "../lib/consent/photo-consent";
import { AI_TRANSFER_RECIPIENTS, HOMEPAGE_PHOTO_POLICY_HREF, HOMEPAGE_PHOTO_TRANSFER, PRIVACY_POLICY_HISTORY, createLegalDocument, defaultPlatformLegalSettings } from "../lib/platform-legal/domain";
import { CATALOGS } from "../lib/i18n";

/*
 * 홈페이지 AI 사진 — 구글로 보내기 전 따로 받는 동의(2026-12-17 사장님 결정: 가입 때가 아니라 손님이 홈페이지에서 AI 사진을 처음 만들 때만 묻는다).
 * 실제 AI 0번 · 운영 접속 없음(가짜 엔진 · 메모리 저장).
 *   ① 동의 기록 — 동의(agreed true + 같은 버전)일 때만 '받음'. 기록 없음 · 거절 · 버전 다름 · 읽기 실패는 모두 '안 받음'
 *   ② 만드는 길 — 동의가 없으면 403 PHOTO_CONSENT_REQUIRED, 하루 자리 · 엔진 · 저장 0번. 동의가 있으면 예전 그대로
 *   ③ 라우트 배선 — 로그인 · 편집 권한 뒤, 만들기 앞. 스위치 꺼짐은 예전처럼 404. GET 은 consented 를 함께 준다
 *   ④ 동의 길(/api/consent/homepage-photos) — AI 를 부르지 않는다 · 동의 표의 '막지 않는 길'에 까닭과 함께
 *   ⑤ 화면 — 동의 없이 저절로 사진 만들기를 부르지 않는다 · 띠 하나 · 시트 · 서버가 동의를 달라고 하면 같은 시트
 *   ⑥ 법 문구 — 받는 곳 · 나라 · 보내는 것 · 쓰는 곳 · 보관, 처리방침 한 줄 · 변경 이력. 기존 AI 동의 버전 · 받는 곳 표는 그대로
 *   ⑦ 내 계정 동의 표 — 기록이 없으면 동의 안 함으로, 언제든 끄고 켠다
 */
/* 폴더 이름에 한글이 있어도 읽히게 주소를 길로 바꾼다 */
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").join("\n     ") : String(error)}`); }
}

const USER = "user-1";
const OWNER = "owner-hash-1";
const T0 = "2026-12-17T01:00:00.000Z";
const NOW = new Date(T0);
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
function filledDraft(): LandingDraft {
  const base = landingDraftFromPlan({ planTitle: SHOP, business: {}, answers: {} });
  const blank = { ...base, pageData: { ...base.pageData!, brainwave: createBusinessTemplate(base.pageData!.businessContent!, "0-2226") } };
  const copy = cleanPhotoPlan(normalizeHomepageCopy({ ...RAW_COPY, photos: PHOTOS }, { photos: true })!, SHOP);
  return landingDraftSchema.parse(applyHomepageCopy(blank, copy, { now: "2026-12-17T00:00:00.000Z" }));
}
function siteOf(draft: LandingDraft, updatedAt = T0): LandingSiteRecord {
  return { id: "site-1", projectId: "project-1", slug: draft.slug, status: "draft", draft, publishedVersion: null, versions: [], customDomain: null, createdAt: T0, updatedAt, metrics: { pageViews: 0, ctaClicks: 0, leads: 0, conversionRate: 0 } };
}
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 2, 3, 4, 5]);

/** 만드는 길의 가짜 의존 — 무엇을 몇 번 불렀는지 센다 */
function harness(consented: () => Promise<boolean>) {
  const calls = { reserve: 0, engine: 0, store: 0, save: 0, record: 0, remove: 0 };
  const usage = memoryDailyUsageStore();
  const engine: ImageEngine = { name: "gemini", async generate() { calls.engine += 1; return { ok: true, mime: "image/jpeg", bytes: JPEG }; } };
  let n = 0;
  const deps: AiPhotosDeps = {
    engine, model: "gemini-nano-banana-3",
    consented,
    limits: { account: 3, total: 150 },
    reserve: (kind, owner, limit) => { calls.reserve += 1; return reserveDailyUsage(kind, owner, limit, { store: usage, now: Date.parse(T0) }); },
    store: async () => { calls.store += 1; n += 1; return { url: `https://proj.supabase.co/storage/v1/object/public/landing-images/${USER}/ai-${n}.jpg`, path: `${USER}/ai-${n}.jpg` }; },
    remove: async () => { calls.remove += 1; },
    allowHost: () => true,
    allowDataUrl: false,
    save: async (draft) => { calls.save += 1; return siteOf(draft, "2026-12-17T01:00:05.000Z"); },
    record: async () => { calls.record += 1; },
  };
  return { deps, calls };
}
const input = (mode: "auto" | "redo" = "auto") => ({ userId: USER, ownerHash: OWNER, site: siteOf(filledDraft()), plan, expectedUpdatedAt: T0, mode });
type Body = { made?: number; error?: { code: string; message: string } };
const record = (value: Partial<NonNullable<PhotoConsent>>) => ({ homepage_photo_consent: { agreed: true, version: HOMEPAGE_PHOTO_CONSENT_VERSION, changedAt: T0, ...value } });

async function main() {
  /* ───────── ① 동의 기록 ───────── */
  await rule("① 기록 읽기 — 모양이 맞을 때만 읽는다(agreed 는 참 · 거짓 값, 버전 글, 바꾼 때)", () => {
    assert.match(HOMEPAGE_PHOTO_CONSENT_VERSION, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(PHOTO_CONSENT_REQUIRED_CODE, "PHOTO_CONSENT_REQUIRED");
    assert.deepEqual(readPhotoConsent(record({})), { agreed: true, version: HOMEPAGE_PHOTO_CONSENT_VERSION, changedAt: T0 });
    assert.deepEqual(readPhotoConsent(record({ agreed: false })), { agreed: false, version: HOMEPAGE_PHOTO_CONSENT_VERSION, changedAt: T0 });
    for (const bad of [null, undefined, {}, { homepage_photo_consent: null }, { homepage_photo_consent: { agreed: "true", version: "v", changedAt: T0 } }, { homepage_photo_consent: { agreed: true, changedAt: T0 } }, { homepage_photo_consent: { agreed: true, version: "v", changedAt: "어제" } }, { marketing_consent: { agreed: true, changedAt: T0 } }]) {
      assert.equal(readPhotoConsent(bad), null, JSON.stringify(bad));
    }
  });

  await rule("① 받았는가 — 동의(agreed true)이고 버전이 같을 때만 참", async () => {
    const store = memoryPhotoConsentStore();
    assert.equal(await photoConsentGiven(store, USER), false, "기록 없음");
    assert.equal(await photoConsentState(store, USER), "none");
    assert.equal(await photoConsentGiven(store, null), false, "계정 없음");
    assert.equal(await photoConsentGiven(store, ""), false);
    const row = await setPhotoConsent(store, USER, true, NOW);
    assert.deepEqual(row, { id: "homepage-photos", agreed: true, at: T0 });
    assert.equal(await photoConsentGiven(store, USER), true);
    assert.equal(await photoConsentState(store, USER), "agreed");
    assert.equal(await photoConsentGiven(store, "user-2"), false, "남의 동의는 내 동의가 아니다");
    assert.deepEqual(await store.read(USER), { agreed: true, version: HOMEPAGE_PHOTO_CONSENT_VERSION, changedAt: T0 }, "동의한 문구 버전을 같이 적는다");
  });

  await rule("① 거절 · 철회 기록 — 받지 않음(다시 묻지 않게 '거절'로 읽힌다)", async () => {
    const store = memoryPhotoConsentStore();
    await setPhotoConsent(store, USER, true, NOW);
    const off = await setPhotoConsent(store, USER, false, new Date("2026-12-18T01:00:00.000Z"));
    assert.deepEqual(off, { id: "homepage-photos", agreed: false, at: "2026-12-18T01:00:00.000Z" });
    assert.equal(await photoConsentGiven(store, USER), false);
    assert.equal(await photoConsentState(store, USER), "declined");
  });

  await rule("① 버전이 다르면 받지 않음 — 문구가 바뀌면 다시 묻는다", async () => {
    const old = memoryPhotoConsentStore(new Map([[USER, { agreed: true, version: "2020-01-01", changedAt: T0 }]]));
    assert.equal(await photoConsentGiven(old, USER), false);
    assert.equal(await photoConsentState(old, USER), "none", "옛 문구에 한 동의는 '아직'으로 — 다시 묻는다");
    const oldNo = memoryPhotoConsentStore(new Map([[USER, { agreed: false, version: "2020-01-01", changedAt: T0 }]]));
    assert.equal(await photoConsentState(oldNo, USER), "declined", "거절은 버전이 달라도 거절(저절로 다시 묻지 않는다)");
  });

  await rule("① 읽기 실패 · 저장 실패 — 받지 않음 · 바뀐 척하지 않는다", async () => {
    const broken: PhotoConsentStore = { read: async () => { throw new Error("down"); }, write: async () => { throw new Error("down"); } };
    assert.equal(await photoConsentGiven(broken, USER), false);
    assert.equal(await photoConsentState(broken, USER), "none");
    assert.equal(await setPhotoConsent(broken, USER, true, NOW), null);
    const refuses: PhotoConsentStore = { read: async () => null, write: async () => false };
    assert.equal(await setPhotoConsent(refuses, USER, true, NOW), null);
  });

  /* ───────── ② 만드는 길 ───────── */
  await rule("② 동의 없음 — 403 PHOTO_CONSENT_REQUIRED, 하루 자리 · 엔진 · 저장 · 기록 0번", async () => {
    const store = memoryPhotoConsentStore();
    for (const mode of ["auto", "redo"] as const) {
      const h = harness(() => photoConsentGiven(store, USER));
      const out = await runAiPhotos(input(mode), h.deps);
      assert.equal(out.status, 403, mode);
      assert.deepEqual(out.body, { error: { code: "PHOTO_CONSENT_REQUIRED", message: PHOTO_CONSENT_MESSAGE } });
      assert.deepEqual(h.calls, { reserve: 0, engine: 0, store: 0, save: 0, record: 0, remove: 0 }, `${mode}: 아무것도 부르지 않는다`);
    }
  });

  await rule("② 동의 있음 — 예전 그대로 만든다", async () => {
    const store = memoryPhotoConsentStore();
    await setPhotoConsent(store, USER, true, NOW);
    const h = harness(() => photoConsentGiven(store, USER));
    const out = await runAiPhotos(input(), h.deps);
    assert.equal(out.status, 200);
    assert.equal((out.body as Body).made, 5);
    assert.equal(h.calls.engine, 5); assert.equal(h.calls.reserve, 2); assert.equal(h.calls.save, 1);
  });

  await rule("② 거절을 적어 둔 계정 · 철회한 계정 — 여전히 403(구글로 0번)", async () => {
    const store = memoryPhotoConsentStore();
    await setPhotoConsent(store, USER, false, NOW);
    const declined = harness(() => photoConsentGiven(store, USER));
    assert.equal((await runAiPhotos(input("redo"), declined.deps)).status, 403);
    assert.equal(declined.calls.engine + declined.calls.reserve, 0);
    await setPhotoConsent(store, USER, true, NOW);
    await setPhotoConsent(store, USER, false, NOW);
    const withdrawn = harness(() => photoConsentGiven(store, USER));
    const out = await runAiPhotos(input("redo"), withdrawn.deps);
    assert.equal((out.body as Body).error?.code, "PHOTO_CONSENT_REQUIRED");
    assert.equal(withdrawn.calls.engine + withdrawn.calls.reserve, 0);
  });

  await rule("② 버전 다름 · 동의 확인이 던짐 · 참이 아닌 값 — 403(닫힌 쪽으로)", async () => {
    const old = memoryPhotoConsentStore(new Map([[USER, { agreed: true, version: "2020-01-01", changedAt: T0 }]]));
    const cases: Array<[string, () => Promise<boolean>]> = [
      ["버전 다름", () => photoConsentGiven(old, USER)],
      ["던짐", async () => { throw new Error("down"); }],
      ["참이 아닌 값", async () => "yes" as unknown as boolean],
    ];
    for (const [name, consented] of cases) {
      const h = harness(consented);
      const out = await runAiPhotos(input(), h.deps);
      assert.equal(out.status, 403, name);
      assert.equal(h.calls.engine + h.calls.reserve + h.calls.store, 0, name);
    }
  });

  await rule("② 동의 확인이 가장 먼저 — 초안 충돌 · 지시문 없음보다 앞", async () => {
    const h = harness(async () => false);
    const out = await runAiPhotos({ ...input(), expectedUpdatedAt: "다른 값" }, h.deps);
    assert.equal(out.status, 403);
    const run = read("lib/landing/ai-photos-run.ts");
    const body = run.slice(run.indexOf("export async function runAiPhotos"));
    assert.ok(body.indexOf("deps.consented()") > 0 && body.indexOf("deps.consented()") < body.indexOf("deps.reserve("), "하루 자리보다 앞");
    assert.ok(body.indexOf("deps.consented()") < body.indexOf("deps.engine.generate("), "엔진보다 앞");
  });

  /* ───────── ③ 라우트 배선 ───────── */
  const route = read("app/api/projects/[projectId]/landing/ai-photos/route.ts");
  await rule("③ 라우트 — 로그인 · 편집 권한 뒤에 동의를 확인하는 함수를 만드는 길에 넘긴다(계정 기록에서 읽는다)", () => {
    const post = route.slice(route.indexOf("export async function POST"));
    assert.match(post, /consented: \(\) => photoConsentGiven\(photoConsentStore\(\), userId\)/);
    const order = ["requireGuestIdentity()", "status: 401", "checkLandingEditAccess(", "runAiPhotos(", "consented: () =>"].map((mark) => post.indexOf(mark));
    assert.ok(order.every((at) => at >= 0), order.join(","));
    assert.deepEqual([...order].sort((a, b) => a - b), order, "순서");
    /* 기존 AI 국외 이전 동의 문지기는 그대로 */
    assert.ok(AI_CONSENT_ROUTES.some((item) => item.path === "/api/projects/[projectId]/landing/ai-photos"));
    assert.ok(aiConsentRoute("/api/projects/abc/landing/ai-photos", "POST"));
  });

  await rule("③ 스위치 꺼짐 — 예전처럼 404(없는 길처럼). 동의를 읽기도 전에 끝난다", () => {
    assert.equal(homepageImageEngine({}, false), null, "운영 기본에는 엔진이 없다");
    assert.equal(homepageImageEngine({ NODE_ENV: "production", GEMINI_API_KEY: "k" }, false), null, "열쇠만 있고 스위치 꺼짐");
    assert.equal(homepageAiPhotosAvailable({}, false), false);
    const post = route.slice(route.indexOf("export async function POST"));
    assert.ok(post.indexOf("if (!engine) return notOpen();") > 0 && post.indexOf("if (!engine) return notOpen();") < post.indexOf("photoConsentStore()"), "엔진 없음 404 가 동의 읽기보다 앞");
    assert.match(route, /const notOpen = \(\) => NextResponse\.json\([^\n]*\{ status: 404 \}\);/);
    const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
    assert.ok(get.indexOf("if (!homepageAiPhotosAvailable()) return notOpen();") < get.indexOf("photoConsentGiven("), "GET 도 꺼져 있으면 동의를 읽지 않고 404");
  });

  await rule("③ GET — consented 를 함께 준다(읽기만 · AI · 하루 자리 0)", () => {
    const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
    assert.match(get, /consented/);
    assert.match(get, /photoConsentGiven\(photoConsentStore\(\), user\.id\)/);
    assert.ok(!/runAiPhotos|reserveDailyUsage|generate\(/.test(get));
    assert.match(get, /"Cache-Control": "no-store"/);
  });

  await rule("③ 글 채우기 답 — 사진을 쓸 수 있을 때만 동의 상태를 읽어 함께 준다(꺼진 운영 기본에서는 읽지 않는다)", () => {
    const fill = read("app/api/projects/[projectId]/landing/ai-fill/route.ts");
    assert.match(fill, /photosAvailable: photos && Boolean\(identity\.userId\)/, "예전 칸은 그대로");
    assert.match(fill, /photos && identity\.userId \? await photoConsentState\(photoConsentStore\(\), identity\.userId\) : "none"/);
    assert.match(fill, /photosConsent\b/);
  });

  /* ───────── ④ 동의 길 ───────── */
  const CONSENT_PATH = "/api/consent/homepage-photos";
  await rule("④ 동의 길 — 로그인 · 횟수 제한 · 같은 사이트 · no-store · { agreed } 만 받는다", () => {
    const file = "app/api/consent/homepage-photos/route.ts";
    assert.ok(existsSync(path.join(root, file)), "길이 없다");
    const source = read(file);
    assert.match(source, /export async function GET\(/);
    assert.match(source, /export async function POST\(/);
    assert.match(source, /enforceRateLimit\("homepage-photo-consent"/);
    assert.match(source, /crossSiteBlocked\(request\)/);
    assert.match(source, /z\.object\(\{ agreed: z\.boolean\(\) \}\)\.strict\(\)/);
    assert.match(source, /no-store/);
    assert.equal(source.match(/if \(!user\) return json\(LOGIN, 401\);/g)?.length, 2, "읽기 · 바꾸기 모두 로그인");
    assert.match(source, /setPhotoConsent\(photoConsentStore\(\), user\.id, parsed\.data\.agreed, new Date\(\)\)/);
    /* AI · 그림 엔진 · 만드는 길을 가져오지 않는다 */
    assert.ok(!/lib\/llm|artifacts\/image|ai-photos-run|homepageImageEngine|generate\(/.test(source), "이 길은 AI 를 부르지 않는다");
  });

  await rule("④ 동의 표 — '막지 않는 길'에 까닭과 함께, '막는 길'에는 없다(일반 AI 동의가 없어도 이 동의를 끄고 켤 수 있다)", () => {
    const exempt = AI_CONSENT_EXEMPT.find((item) => item.path === CONSENT_PATH);
    assert.ok(exempt, "AI_CONSENT_EXEMPT 에 없다");
    assert.match(exempt!.why, /AI 를 부르지 않는다/);
    assert.ok(!AI_CONSENT_ROUTES.some((item) => item.path === CONSENT_PATH));
    assert.equal(aiConsentRoute(CONSENT_PATH, "POST"), null);
    assert.equal(aiConsentRoute(CONSENT_PATH, "GET"), null);
  });

  await rule("④ 저장 자리 — 계정 기록 app_metadata.homepage_photo_consent(새 표 없음) · 합성 미리보기 · 로그인 서버 없음은 메모리", () => {
    const server = read("lib/consent/photo-consent-server.ts");
    assert.match(server, /app_metadata: \{ homepage_photo_consent: value \}/);
    assert.match(server, /readPhotoConsent\(data\.user\.app_metadata\)/);
    assert.match(server, /if \(syntheticPreviewEnabled\(\) \|\| !authConfigured\(\)\) return memoryPhotoConsentStore\(memory\);/);
    assert.ok(!/\.from\(/.test(server), "표를 쓰지 않는다");
    /* 순수 모듈은 서버 · 화면 어디서도 그대로 돈다 */
    const pure = read("lib/consent/photo-consent.ts");
    assert.ok(!/^import /m.test(pure), "아무것도 가져오지 않는다");
  });

  /* ───────── ⑤ 화면 ───────── */
  const screen = read("app/plan/homepage/HomepageScreen.tsx");
  await rule("⑤ 저절로 잇기 — 쓸 수 있고(photosAvailable) 동의를 받은 계정(photosConsent agreed)일 때만", () => {
    assert.equal(wantsAiPhotos({ photosAvailable: true, photosConsent: "agreed" }), true);
    for (const off of [{ photosAvailable: true }, { photosAvailable: true, photosConsent: "none" }, { photosAvailable: true, photosConsent: "declined" }, { photosAvailable: true, photosConsent: true }, { photosAvailable: false, photosConsent: "agreed" }, { photosConsent: "agreed" }, {}, null, undefined]) {
      assert.equal(wantsAiPhotos(off as never), false, JSON.stringify(off));
    }
  });

  await rule("⑤ 띠를 보일까 — 쓸 수 있는데 아직 동의하지 않았을 때만. 거절한 계정에는 저절로 다시 묻지 않는다 · 꺼져 있으면 없다", () => {
    assert.equal(offersAiPhotos({ photosAvailable: true, photosConsent: "none" }), true);
    assert.equal(offersAiPhotos({ photosAvailable: true }), true, "상태를 모르면 묻는다(보내지는 않는다)");
    for (const off of [{ photosAvailable: true, photosConsent: "agreed" }, { photosAvailable: true, photosConsent: "declined" }, { photosAvailable: false, photosConsent: "none" }, { photosConsent: "none" }, {}, null, undefined]) {
      assert.equal(offersAiPhotos(off as never), false, JSON.stringify(off));
    }
    /* 한 답에서 '저절로 만들기'와 '묻기'가 같이 참일 수 없다 */
    for (const consent of ["agreed", "declined", "none", undefined]) for (const available of [true, false, undefined]) {
      const data = { photosAvailable: available, photosConsent: consent };
      assert.ok(!(wantsAiPhotos(data as never) && offersAiPhotos(data as never)), JSON.stringify(data));
    }
  });

  await rule("⑤ 화면 — 저절로(auto) 부르는 곳은 wantsAiPhotos 뒤 하나뿐, 사진 만들기 주소를 부르는 함수도 하나뿐", () => {
    assert.equal(screen.match(/\/landing\/ai-photos`/g)?.length, 3, "POST 하나 + 쓸 수 있는지 읽기 둘(안내 줄 · 시안을 고른 뒤 사진 단계 readPhotoReply — 읽기만)");
    assert.equal(screen.match(/\/landing\/ai-photos`, \{ method: "POST"/g)?.length, 1, "사진 만들기(POST)는 여전히 한 곳");
    assert.equal(screen.match(/makeAiPhotos\([^\n]*"auto"/g)?.length, 1, "auto 로 부르는 곳은 하나");
    assert.match(screen, /if \(wantsAiPhotos\(data\)\) await makeAiPhotos\([^\n]*"auto"[^\n]*\);/);
    assert.equal(screen.match(/makeAiPhotos\(/g)?.length, 2, "부르는 곳은 둘 — 저절로 1 · 사장님이 누른 것 1");
    /*
     * 묻는 띠는 서버가 준 사진 상태로만 켠다 — 글 채우기 답, 그리고 여는 답(2026-12-24: 다시 연 화면에도 띠가 남게 · scripts/rule-homepage-photo-offer.test.ts).
     * 둘 다 이미 보내던 요청의 답이다 — 꺼진 운영 기본에서는 켜지지 않고(photosAvailable false), 새 요청도 없다(위의 주소 수 그대로)
     */
    assert.equal(screen.match(/setPhotoOffer\(true\)/g)?.length, 2);
    assert.match(screen, /if \(data\.editable && aiPhotoOffer\(\{ available: data\.photosAvailable === true, consent: data\.photosConsent, [^\n]*\}\) === "consent"\) setPhotoOffer\(true\);/, "여는 답 쪽은 한 곳 판정이 '동의 전'일 때만");
    assert.match(screen, /else if \(offersAiPhotos\(data\)\) setPhotoOffer\(true\);/);
    assert.equal(screen.match(/\/api\/consent\/homepage-photos/g)?.length, 1, "동의 길은 한 함수에서만 부른다");
    const consentCall = screen.slice(screen.indexOf("const answerPhotoConsent"), screen.indexOf("/api/consent/homepage-photos"));
    assert.ok(consentCall.length > 0 && !/useEffect/.test(consentCall), "동의 길은 사장님이 시트에서 누를 때만 부른다(저절로 부르지 않는다)");
  });

  await rule("⑤ 화면 — 띠 하나(기존 안내 띠 모양) · 누르면 시트 · 동의하면 저장한 뒤 만든다 · 괜찮아요는 거절을 적고 띠를 내린다", () => {
    assert.match(screen, /<p className=\{styles\.aiFillNotice\} role="status" data-ai-photos-offer>/);
    assert.match(screen, /photoOffer && aiPhotoCount === 0 && !aiFilling/, "띠 조건");
    assert.match(screen, /tr\("homepage\.photoConsent\.offer"\)/);
    assert.match(screen, /tr\("homepage\.photoConsent\.offerGo"\)/);
    assert.match(screen, /<PhotoConsentSheet /);
    const answer = screen.slice(screen.indexOf("const answerPhotoConsent"), screen.indexOf("const answerPhotoConsent") + 2600);
    assert.match(answer, /JSON\.stringify\(\{ agreed \}\)/);
    assert.ok(answer.indexOf("/api/consent/homepage-photos") < answer.indexOf("redoAiPhotos("), "동의를 저장한 뒤에 만든다");
    assert.match(answer, /if \(!agreed\) \{[^}]*setPhotoOffer\(false\)/, "거절하면 띠를 내린다");
    assert.match(answer, /if \(!response\?\.ok\)/, "저장하지 못했으면 만들지 않는다");
  });

  await rule("⑤ 화면 — 서버가 동의를 달라고 하면(PHOTO_CONSENT_REQUIRED) 오류 대신 같은 시트", () => {
    const make = screen.slice(screen.indexOf("const makeAiPhotos = useCallback"), screen.indexOf("const [slugError"));
    assert.match(make, /if \(data\.error\?\.code === PHOTO_CONSENT_REQUIRED_CODE\) \{ if \(mode === "redo"\) setPhotoSheet\(\{ saving: false, failed: "" \}\); return "consent"; \}/, "사장님이 누른 요청일 때만 시트 — 저절로 이은 요청이면 묻지 않는다");
    const redo = screen.slice(screen.indexOf("const redoAiPhotos = useCallback"), screen.indexOf("const aiPhotoCount"));
    assert.match(redo, /if \(made === "consent"\)/, "동의 시트를 띄웠으면 실패 글을 띄우지 않는다");
  });

  await rule("⑤ 시트 — 대화 상자 · 이름표 · 네 줄(법 문구 자료) · 안내 한 줄 · 처리방침 링크 · 단추 둘", () => {
    const sheet = read("components/homepage-photo-consent/PhotoConsentSheet.tsx");
    assert.match(sheet, /<dialog /);
    assert.match(sheet, /aria-labelledby=\{titleId\}/);
    assert.match(sheet, /showModal\(\)/);
    assert.match(sheet, /HOMEPAGE_PHOTO_TRANSFER/);
    for (const field of ["to", "country", "items", "purpose", "retention"]) assert.match(sheet, new RegExp(`HOMEPAGE_PHOTO_TRANSFER\\.${field}\\b`), field);
    for (const key of ["title", "lead", "keep", "policy", "agree", "decline", "saving", "row.to", "row.items", "row.purpose", "row.retention", "example.menu", "example.shop", "example.logo", "examplesNote", "point", "pointSub", "detail"]) assert.match(sheet, new RegExp(`tr\\("homepage\\.photoConsent\\.${key.replace(".", "\\.")}"[),]`), key);
    assert.match(sheet, /href=\{HOMEPAGE_PHOTO_POLICY_HREF\}/);
    assert.match(sheet, /role="alert"/, "저장 실패 글");
    /* 2026-12-17 사장님: 약관처럼 글만 길다 → 사진 예시 셋을 먼저, 핵심 한 줄, 네 줄은 '자세히 보기' 안(시안 A) */
    const examples = sheet.match(/<ul [^>]*data-photo-consent-examples[\s\S]*?<\/ul>/)?.[0] ?? "";
    assert.ok(examples, "사진 예시 묶음");
    assert.ok(sheet.indexOf("data-photo-consent-examples") < sheet.indexOf("data-photo-consent-point"), "예시가 먼저, 그다음 핵심 한 줄");
    for (const name of ["menu", "shop", "logo"]) assert.ok(existsSync(fileURLToPath(new URL(`../public/home/ai-photo-example-${name}.webp`, import.meta.url))), `예시 그림 ${name}`);
    assert.match(sheet, /HOMEPAGE_PHOTO_TRANSFER\.country/, "핵심 한 줄 옆에서도 받는 나라가 자료에서 온다");
    const details = sheet.match(/<details [^>]*data-photo-consent-details[\s\S]*?<\/details>/)?.[0] ?? "";
    assert.ok(details, "네 줄은 자세히 보기 안");
    assert.match(details, /<summary/);
    assert.match(details, /data-photo-consent-rows/, "네 줄(법 문구 자료)은 접힌 안에 그대로");
    assert.match(details, /href=\{HOMEPAGE_PHOTO_POLICY_HREF\}/, "처리방침 링크도 그 안");
    assert.ok(sheet.indexOf("data-photo-consent-point") < sheet.indexOf("data-photo-consent-details"), "받는 곳 · 보내는 것 한 줄은 접히지 않고 보인다");
    assert.ok(!/[가-힯]/.test(sheet.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")), "화면 글은 문구 표에서(한국어를 직접 적지 않는다)");
  });

  await rule("⑤ 문구 — 다섯 언어 표에 모두 있고 한국어는 정한 글 그대로", () => {
    const ko = CATALOGS.ko as Record<string, string>;
    assert.equal(ko["homepage.photoConsent.offer"], "AI로 가게 사진도 만들 수 있어요");
    assert.equal(ko["homepage.photoConsent.offerGo"], "AI 사진 만들기");
    assert.equal(ko["homepage.photoConsent.keep"], "동의하지 않아도 홈페이지는 그대로 만들 수 있어요. 시안은 그림 없이 실제 화면으로 보여 드리고, 지금 사진은 그대로 남아요.");
    /* 2026-12-18 사장님 — AI 시안 그리기와 동의를 하나로 묶었다(보내는 것에 홈페이지 글 · 전화번호는 빼고) */
    assert.equal(ko["homepage.photoConsent.title"], "AI가 우리 가게 홈페이지 시안과 사진을 그려 드려요");
    assert.equal(ko["homepage.photoConsent.lead"], "가게에 맞는 홈페이지 시안 3개와 사진 · 로고를 새로 만들어요.");
    assert.equal(ko["homepage.photoConsent.point"], "홈페이지 글(가게 이름 · 메뉴와 가격 · 소개 글 · 후기 · 주소 · 영업시간)과 사진 설명 글을 구글({to})에 보내요");
    assert.equal(ko["homepage.photoConsent.pointSub"], "동의하기 전에는 아무것도 보내지 않아요. 전화번호는 보내지 않아요.");
    /* 2026-12-18 사장님 — 시안을 고른 뒤 묻는 말로 바꿨다(scripts/homepage-pick-three.test.ts ⑥). '직접 할게요'도 거절을 적는다 */
    assert.equal(ko["homepage.photoConsent.agree"], "그려 주세요");
    assert.equal(ko["homepage.photoConsent.decline"], "직접 할게요");
    assert.match(read("components/homepage-photo-consent/PhotoConsentSheet.tsx"), /onClick=\{onDecline\}[^\n]*\{tr\("homepage\.photoConsent\.decline"\)\}/, "'직접 할게요' 단추가 거절 길(onDecline)");
    assert.match(ko["homepage.photoConsent.point"], /구글/, "어디로 보내는지 접지 않고 말한다");
    assert.match(ko["homepage.photoConsent.pointSub"], /동의하기 전에는 아무것도 보내지 않아요/);
    assert.match(ko["homepage.photoConsent.examplesNote"], /예시/, "예시 사진이 내 가게 사진이 아님을 밝힌다");
    const keys = Object.keys(ko).filter((key) => key.startsWith("homepage.photoConsent.") || key.startsWith("consents.photo."));
    assert.ok(keys.length >= 14, `문구 ${keys.length}개`);
    for (const locale of ["en", "ja", "zh", "vi"] as const) {
      const table = CATALOGS[locale] as Record<string, string>;
      for (const key of keys) {
        assert.ok(table[key]?.trim(), `${locale} ${key}`);
        assert.ok(!/[가-힯]/.test(table[key]), `${locale} ${key} 는 한국어가 아니다`);
      }
    }
  });

  /* ───────── ⑥ 법 문구 ───────── */
  await rule("⑥ 기존 AI 국외 이전 동의는 그대로 — 버전 · 받는 곳 표를 건드리지 않는다(모두에게 다시 묻지 않는다)", () => {
    assert.equal(AI_CONSENT_VERSION, "2026-12-28");
    assert.deepEqual(AI_TRANSFER_RECIPIENTS.map((row) => row.id), ["anthropic", "openai"]);
    assert.ok(!AI_TRANSFER_RECIPIENTS.some((row) => /google/i.test(row.to)));
    assert.notEqual(HOMEPAGE_PHOTO_CONSENT_VERSION, AI_CONSENT_VERSION, "버전을 따로 센다");
  });

  await rule("⑥ 보내는 곳 자료 — 받는 곳 Google LLC · 미국 · 쓰는 곳, 보내는 것은 코드 사실 그대로, 보관은 날수를 지어내지 않는다", () => {
    assert.equal(HOMEPAGE_PHOTO_TRANSFER.to, "Google LLC");
    assert.equal(HOMEPAGE_PHOTO_TRANSFER.country, "미국");
    assert.equal(HOMEPAGE_PHOTO_TRANSFER.purpose, "홈페이지 시안 그리기 · 사진 · 로고 만들기");
    assert.match(HOMEPAGE_PHOTO_TRANSFER.items, /장면 설명/);
    assert.match(HOMEPAGE_PHOTO_TRANSFER.items, /① 홈페이지 시안을 그릴 때: 홈페이지에 들어갈 글\(가게 이름, 메뉴 이름과 가격, 소개 · 안내 글, 후기, 주소, 영업시간, 자주 묻는 질문\)/, "시안에 보내는 글을 밝힌다");
    assert.match(HOMEPAGE_PHOTO_TRANSFER.items, /전화번호 칸은 빼고 보내며, 글 속에 섞인 번호도 자동으로 지우지만 자동으로 지우는 것이라 일부가 남을 수 있습니다/, "자동 지우기는 완전하지 않다고 밝힌다");
    assert.match(HOMEPAGE_PHOTO_TRANSFER.retention, /시안 그림은 .*지웁니다/, "시안 그림 보관 기준");
    assert.match(HOMEPAGE_PHOTO_TRANSFER.items, /업종/);
    assert.match(HOMEPAGE_PHOTO_TRANSFER.items, /가게 이름/, "가게 이름을 걸러 낸다는 것을 밝힌다");
    assert.doesNotMatch(HOMEPAGE_PHOTO_TRANSFER.items, /가게 이름은 빼고|걸러 내고 보냅니다\.$/, "걸러 내기는 글자 맞추기라 완전하지 않다 — 다 걸러 낸다고 단정하지 않는다(lib/landing/ai-fill.ts sanitizeScene)");
    assert.match(HOMEPAGE_PHOTO_TRANSFER.items, /남을 수 있/, "걸러 내지 못한 것이 남을 수 있다고 밝힌다");
    assert.ok(HOMEPAGE_PHOTO_TRANSFER.retention.trim().length > 10);
    assert.ok(!/\d/.test(HOMEPAGE_PHOTO_TRANSFER.retention), "근거 없는 날수를 적지 않는다");
    assert.match(HOMEPAGE_PHOTO_TRANSFER.retention, /Google/);
    for (const value of Object.values(HOMEPAGE_PHOTO_TRANSFER)) assert.ok(value.trim(), "빈 칸 없음");
  });

  await rule("⑥ 처리방침 — 국외 이전 절에 한 줄(쓸 때만 · 따로 동의한 경우에만) · 변경 이력 2026-12-17", () => {
    const doc = createLegalDocument("privacy", defaultPlatformLegalSettings);
    const overseas = doc.sections.find((section) => section.title.includes("국외 이전"));
    const line = overseas?.items?.find((item) => item.startsWith("Google LLC(홈페이지 AI 시안 · 사진"));
    assert.ok(line, "처리방침 국외 이전 절에 줄이 없다");
    assert.match(line!, /국가: 미국/);
    assert.ok(line!.includes(HOMEPAGE_PHOTO_TRANSFER.items) && line!.includes(HOMEPAGE_PHOTO_TRANSFER.retention), "시트와 같은 자료");
    assert.match(line!, /따로 동의한 경우에만/);
    assert.match(line!, /홈페이지 AI 시안 · 사진 만들기를 쓸 때/);
    assert.match(line!, /철회/);
    /* 맨 위는 2027-01-12 홈페이지 제작(대표 승인 2026-12-28), 그 아래 2027-01-07 인공지능 사업자 줄을 본문에 — 사진 동의의 두 줄은 그 아래 그대로 */
    assert.equal(PRIVACY_POLICY_HISTORY[0].date, "2027-01-12");
    assert.match(PRIVACY_POLICY_HISTORY[0].summary, /홈페이지 제작/);
    assert.equal(PRIVACY_POLICY_HISTORY[1].date, "2027-01-07");
    assert.match(PRIVACY_POLICY_HISTORY[1].summary, /이 방침 본문에도 적음/);
    assert.equal(PRIVACY_POLICY_HISTORY[2].date, "2026-12-18");
    assert.match(PRIVACY_POLICY_HISTORY[2].summary, /시안/);
    assert.equal(PRIVACY_POLICY_HISTORY[3].date, "2026-12-17");
    assert.match(PRIVACY_POLICY_HISTORY[3].summary, /Google LLC/);
    assert.equal(HOMEPAGE_PHOTO_CONSENT_VERSION, "2026-12-18", "문구가 바뀌었으니 버전을 올린다(동의한 계정에 다시 묻는다)");
    assert.match(HOMEPAGE_PHOTO_POLICY_HREF, /^\/plan\/info\?doc=privacy$/);
  });

  /* ───────── ⑦ 내 계정 동의 표 ───────── */
  await rule("⑦ 내 계정 › 동의 — 종류 homepage-photos(선택 · 바꾸는 길 · 멈추는 동작) · 기록이 없으면 동의 안 함 · 줄을 낼지는 서버가 정한다", () => {
    const kind = ACCOUNT_CONSENT_KINDS.find((item) => item.id === "homepage-photos");
    assert.ok(kind, "표에 없다");
    assert.equal(kind!.label, "홈페이지 AI 시안 · 사진 구글 전송 동의");
    assert.equal(kind!.required, false);
    assert.equal(kind!.doc, HOMEPAGE_PHOTO_POLICY_HREF);
    assert.equal(kind!.change, "/api/consent/homepage-photos");
    assert.equal(kind!.stops, "홈페이지 AI 시안 · 사진 만들기");
    const base = { signup: null, ai: { agreed: false, agreedAt: null }, alerts: null, marketing: null };
    assert.ok(!consentRows(base).some((row) => row.id === "homepage-photos"), "넘기지 않으면 줄이 없다(기능이 꺼져 있고 기록도 없는 계정)");
    assert.deepEqual(consentRows({ ...base, homepagePhotos: null }).find((row) => row.id === "homepage-photos"), { id: "homepage-photos", agreed: false, at: null }, "기록 없음 = 동의 안 함");
    assert.deepEqual(consentRows({ ...base, homepagePhotos: { agreed: true, version: HOMEPAGE_PHOTO_CONSENT_VERSION, changedAt: T0 } }).find((row) => row.id === "homepage-photos"), { id: "homepage-photos", agreed: true, at: T0 });
    assert.deepEqual(consentRows({ ...base, homepagePhotos: { agreed: false, version: HOMEPAGE_PHOTO_CONSENT_VERSION, changedAt: T0 } }).find((row) => row.id === "homepage-photos"), { id: "homepage-photos", agreed: false, at: T0 });
    assert.equal(consentRows({ ...base, homepagePhotos: { agreed: true, version: "2020-01-01", changedAt: T0 } }).find((row) => row.id === "homepage-photos")?.agreed, false, "옛 문구에 한 동의는 동의로 보이지 않는다");
    const table = read("components/account-consents/AccountConsents.tsx");
    assert.match(table, /kind\.id === "homepage-photos"/);
    assert.match(table, /fetch\(kind\.change/, "표에 적힌 길로 바꾼다");
    const api = read("app/api/account/consents/route.ts");
    assert.match(api, /homepagePhotos: photo \|\| homepageAiPhotosFor\(user\) \? photo : undefined/, "기록이 있거나 이 계정에게 기능이 켜져 있을 때만 줄을 낸다(스위치 operators 면 운영자만 — scripts/homepage-pick-three.test.ts ⑦)");
  });

  finished = true;
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nhomepage-photo-consent: all rules passed");
}
/* 끝까지 가지 못하고 프로세스가 끝나면(풀리지 않는 약속) 통과로 읽히지 않게 */
let finished = false;
process.on("exit", (code) => { if (!finished && code === 0) { console.log("FAIL 시험이 끝까지 돌지 않았다"); process.exitCode = 1; } });
main();
