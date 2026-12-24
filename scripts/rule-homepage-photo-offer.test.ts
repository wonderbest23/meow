/*
 * 규칙 시험 — AI 사진이 한 장도 없는 계획서 홈페이지는, 만들 수 있는 동안 언제 다시 열어도 사진을 만들 길이 있다.
 * (2026-12-24 운영 앱: 예시 사업 홈페이지를 처음 만들 때 사진 하루 한도가 차서 AI 사진이 한 장도 안 들어갔다. 동의도 했고 다음 날 남은 횟수도 있는데
 *  '사진 다시 만들기' 단추는 AI 사진이 이미 쓰일 때만 떠서 — 업종과 안 맞는 기본 사진(네일숍 대표 사진이 카페 실내)을 AI 사진으로 바꿀 길이 영영 없었다.
 *  글 채우기의 같은 문제는 scripts/rule-homepage-refill-offer.test.ts 가 잠근다. 이 시험은 사진 쪽이다.)
 *  1) 판정은 순수 함수 한 곳(lib/landing/ai-photo-notice.ts aiPhotoOffer) — 엔진 있음 · 동의함 · 남은 횟수 있음 · AI 사진 0장 · 만들 자리 있음이면 "make"
 *     동의 전이면 "consent"(지금의 동의 권유 띠) · 거절한 계정 · 스위치 꺼짐 · 남은 횟수 0 · 만들 자리 없음 · 이미 AI 사진이 쓰임이면 줄 없음
 *  2) 만들 일은 서버 한 함수(photoJobsToMake)로 센다 — 만드는 길(runAiPhotos)과 화면에 알려 주는 수가 같다. 'AI 사진 0장' 초안에서도 [사진 만들기]는 실제로 만든다
 *  3) 화면은 새 요청 없이 안다 — 여는 답(POST /api/plan/landing)과 글 채우기 답이 photosAvailable · photosConsent · photoJobs 를 싣는다(꺼진 운영 기본에서는 계정 기록을 읽지 않는다)
 *  4) 화면: 줄을 그릴지는 그 한 곳 판정만 · 단추는 지금의 만드는 길(redoAiPhotos) · 한도에 걸리면 한도라고 말한다
 *  5) 문구: 쉬운 말 한 줄 · 다섯 말 모두
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ImageEngine } from "../lib/artifacts/image";
import { applyHomepageCopy, cleanPhotoPlan, normalizeHomepageCopy } from "../lib/landing/ai-fill";
import { AI_PHOTOS_LIMIT_CODE, aiPhotoOffer, usedAiPhotoCount } from "../lib/landing/ai-photo-notice";
import { photoJobsToMake } from "../lib/landing/ai-photos";
import { runAiPhotos, type AiPhotosDeps } from "../lib/landing/ai-photos-run";
import { createBusinessTemplate } from "../lib/landing/brainwave/business-content";
import { landingDraftSchema, type LandingDraft, type LandingSiteRecord } from "../lib/landing/domain";
import { landingDraftFromPlan } from "../lib/landing/from-plan";
import { PHOTO_SLOTS } from "../lib/landing/photo-library";
import { memoryDailyUsageStore, reserveDailyUsage } from "../lib/daily-usage";
import { CATALOGS } from "../lib/i18n";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/* ── 1) 판정 한 곳 ── */
const base = { available: true, consent: "agreed", remaining: null as number | null, used: 0, jobs: 4, dismissed: false };
assert.equal(aiPhotoOffer(base), "make", "엔진 있음 · 동의함 · 남은 횟수 모름 · AI 사진 0장 · 만들 자리 있음 → 사진 만들기");
assert.equal(aiPhotoOffer({ ...base, remaining: 2 }), "make", "남은 횟수가 있으면 보인다");
assert.equal(aiPhotoOffer({ ...base, remaining: 0 }), null, "오늘 남은 횟수가 없으면 안 뜬다");
assert.equal(aiPhotoOffer({ ...base, available: false }), null, "스위치 꺼짐 · 엔진 없음 · 이 계정에 안 열림");
assert.equal(aiPhotoOffer({ ...base, consent: "declined" }), null, "거절한 계정에는 다시 권하지 않는다");
assert.equal(aiPhotoOffer({ ...base, consent: "none" }), "consent", "동의 전이면 동의 권유 띠(누르면 동의 시트 — 보내지 않는다)");
assert.equal(aiPhotoOffer({ ...base, consent: undefined }), "consent", "동의 상태를 모르면 만들지 않고 묻는다");
assert.equal(aiPhotoOffer({ ...base, consent: "none", remaining: 0 }), "consent", "동의 권유는 남은 횟수와 따로다(예전 띠 그대로)");
assert.equal(aiPhotoOffer({ ...base, used: 1 }), null, "AI 사진이 이미 쓰이면 '사진 다시 만들기' 줄이 맡는다");
assert.equal(aiPhotoOffer({ ...base, jobs: 0 }), null, "만들 자리가 없으면(글을 채운 적 없음 · 사장님 사진뿐 · 사진을 안 만드는 업종) 안 뜬다 — 눌러도 못 만드는 단추를 두지 않는다");
assert.equal(aiPhotoOffer({ ...base, consent: "none", jobs: 0 }), null, "만들 자리가 없으면 동의도 권하지 않는다");
assert.equal(aiPhotoOffer({ ...base, dismissed: true }), null, "닫으면 이번에는 안 보인다");
assert.equal(aiPhotoOffer({ ...base, consent: "none", dismissed: true }), "consent", "닫기는 [사진 만들기] 줄에만 있다");

/* ── 2) 만들 일은 서버 한 함수 · 'AI 사진 0장' 초안에서도 만든다 ── */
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
const BASE = "https://proj.supabase.co/storage/v1/object/public/landing-images/";
function blankDraft(): LandingDraft {
  const seed = landingDraftFromPlan({ planTitle: SHOP, business: {}, answers: {} });
  return { ...seed, pageData: { ...seed.pageData!, brainwave: createBusinessTemplate(seed.pageData!.businessContent!, PAGE) } };
}
function filledDraft(withPhotos = true): LandingDraft {
  const copy = withPhotos ? cleanPhotoPlan(normalizeHomepageCopy({ ...RAW_COPY, photos: PHOTOS }, { photos: true })!, SHOP) : normalizeHomepageCopy(RAW_COPY)!;
  return landingDraftSchema.parse(applyHomepageCopy(blankDraft(), copy, { now: "2026-12-24T00:00:00.000Z" }));
}
const T0 = "2026-12-24T01:00:00.000Z";
const siteOf = (draft: LandingDraft, updatedAt = T0): LandingSiteRecord => ({ id: "site-1", projectId: "project-1", slug: draft.slug, status: "draft", draft, publishedVersion: null, versions: [], customDomain: null, createdAt: T0, updatedAt, metrics: { pageViews: 0, ctaClicks: 0, leads: 0, conversionRate: 0 } });

const never = filledDraft();
assert.equal(usedAiPhotoCount(never), 0, "글은 채웠지만 AI 사진은 한 장도 없다(처음 만들 때 한도 · 실패)");
assert.equal(never.pageData?.aiPhotos, undefined, "사진 만들기 기록도 없다");
const toMake = photoJobsToMake(never, plan);
assert.ok(toMake.length >= 4, `만들 자리가 있다(대표 사진 · 카드 · 로고) — ${toMake.length}`);
assert.equal(photoJobsToMake(blankDraft(), plan).length, 0, "글을 채운 적 없는 초안은 만들 일이 없다(지시문 없음)");
assert.equal(photoJobsToMake(filledDraft(false), plan).length, 0, "사진 지시문 없이 채운 초안(스위치가 꺼져 있던 때)도 만들 일이 없다");

async function main() {
const usage = memoryDailyUsageStore();
const savedDrafts: LandingDraft[] = [];
let calls = 0;
const engine: ImageEngine = { name: "gemini", async generate(request) { calls += 1; return { ok: true, mime: request.format === "png" ? "image/png" : "image/jpeg", bytes: Uint8Array.from([1, 2, 3, 4]) }; } };
const deps: AiPhotosDeps = {
  engine, model: "test-model",
  consented: async () => true,
  limits: { account: 3, total: 100 },
  reserve: (kind, owner, limit) => reserveDailyUsage(kind, owner, limit, { store: usage, now: Date.parse(T0) }),
  store: async (_bytes, mime) => { const name = `user-1/ai-${calls}-${Math.random().toString(36).slice(2, 8)}.${mime === "image/png" ? "png" : "jpg"}`; return { url: `${BASE}${name}`, path: name }; },
  remove: async () => undefined,
  allowHost: (url) => url.startsWith(BASE),
  allowDataUrl: false,
  save: async (draft) => { savedDrafts.push(draft); return siteOf(draft, "2026-12-24T01:00:05.000Z"); },
  record: async () => undefined,
};
const reply = await runAiPhotos({ userId: "user-1", ownerHash: "owner-1", site: siteOf(never), plan, expectedUpdatedAt: T0, mode: "redo" }, deps);
assert.equal(reply.status, 200, "'AI 사진 0장' 초안에서 사장님이 누른 만들기(redo)는 만든다");
assert.equal(reply.body.made, toMake.length, "화면에 알려 준 수(photoJobsToMake)만큼 만든다 — 판정과 만드는 길이 같은 함수");
assert.equal(calls, toMake.length, "그 수만큼만 그림 AI 를 부른다");
assert.ok(usedAiPhotoCount(savedDrafts[0]) >= 3, "만든 사진이 초안에 들어간다");
assert.equal(aiPhotoOffer({ ...base, used: usedAiPhotoCount(savedDrafts[0]), jobs: toMake.length }), null, "만든 뒤에는 줄이 사라지고 '사진 다시 만들기' 줄이 맡는다");
/* 사장님이 사진 자리를 모두 자기 사진으로 바꿨으면 만들 일이 없다 → 줄도 없다 */
const own = never;
const ownImages = Object.fromEntries([SLOTS.hero, ...SLOTS.cards].map((id, index) => [id, `https://example.com/own-${index}.jpg`]));
const allOwn: LandingDraft = { ...own, logoImageUrl: "https://example.com/own-logo.png", pageData: { ...own.pageData!, brainwave: { ...own.pageData!.brainwave!, images: { ...own.pageData!.brainwave!.images, ...ownImages } } } };
assert.equal(photoJobsToMake(allOwn, plan).length, 0, "사장님 사진뿐이면 만들 일 0");
const run = read("lib/landing/ai-photos-run.ts");
assert.match(run, /input\.mode === "auto" && draft\.pageData\?\.aiPhotos \? \[\] : photoJobsToMake\(draft, plan\)/, "만드는 길이 그 한 함수로 만들 일을 정한다");

/* ── 3) 화면은 새 요청 없이 안다 ── */
const status = read("lib/landing/ai-photos-status.ts");
assert.match(status, /homepageAiPhotosFor\(/, "쓸 수 있는가는 한 곳 판정(엔진 · 이 계정에 열림)");
assert.match(status, /photoJobsToMake\(/, "만들 자리 수는 만드는 길과 같은 함수");
assert.match(status, /if \(!available\) return \{ photosAvailable: false, photosConsent: "none", photoJobs: 0 \};/, "꺼진 운영 기본 · 로그인 전에는 계정 기록을 읽지 않는다");
const open = read("app/api/plan/landing/route.ts");
assert.equal(open.match(/NextResponse\.json\(\{ site[^\n]*\.\.\.entitlement/g)?.length, open.match(/NextResponse\.json\(\{ site[^\n]*\.\.\.entitlement[^\n]*\.\.\.\(await photosFor\(/g)?.length, "여는 답은 어느 갈래든 사진 상태를 싣는다");
assert.ok((open.match(/\.\.\.\(await photosFor\(/g)?.length ?? 0) >= 1);
assert.match(open, /aiPhotosStatusFor\(/);
const fill = read("app/api/projects/[projectId]/landing/ai-fill/route.ts");
assert.match(fill, /photoJobs: photos && identity\.userId \? photoJobsToMake\(saved\.draft, plan\)\.length : 0/, "글 채우기 답도 만들 자리 수를 싣는다(채운 그 자리에서 사진이 실패해도 줄이 남게)");

/* ── 4) 화면 ── */
const screen = read("app/plan/homepage/HomepageScreen.tsx");
assert.match(screen, /aiPhotoOffer\(\{ available: aiPhotosAvailable, consent: aiPhotosConsent, remaining: aiPhotosRemaining, used: aiPhotoCount, jobs: aiPhotoJobs, dismissed: photoMakeDismissed \}\)/, "줄을 그릴지는 한 곳 판정만");
assert.match(screen, /data-ai-photos-make/, "[사진 만들기] 줄");
assert.match(screen, /tr\("homepage\.aiPhotos\.offer"\)/);
assert.match(screen, /tr\("homepage\.aiPhotos\.make"\)/);
const line = screen.slice(screen.indexOf("data-ai-photos-make"), screen.indexOf("data-ai-photos-make") + 1200);
assert.match(line, /redoAiPhotos\(projectId, latest\.updatedAt, true\)/, "단추는 지금의 만드는 길 — 처음 만드는 것이라 알림 글은 '사진을 만들었어요'");
assert.match(line, /saveDraft\(draft\)/, "저장 안 한 수정은 먼저 저장하고 만든다(서버는 저장된 초안으로 만든다)");
assert.match(screen, /setAiPhotosAvailable\(data\.photosAvailable === true\)/, "여는 답의 사진 상태를 화면 상태로");
assert.ok((screen.match(/notePhotoStatus\(data\)/g)?.length ?? 0) >= 2, "여는 답 · 글 채우기 답 둘 다 같은 길로 받는다");
assert.equal(screen.match(/\/landing\/ai-photos`/g)?.length, 3, "사진 만들기 주소를 부르는 곳은 늘지 않는다(POST 1 · 읽기 2) — 꺼진 운영 기본에서 요청이 늘지 않는다");
assert.match(screen, /if \(made === "limit"\) \{ setMessage\(tr\("homepage\.aiPhotos\.limit"\), true\); return; \}/, "하루 한도에 걸리면 한도라고 말한다('만들지 못했어요'로 뭉뚱그리지 않는다)");
assert.match(screen, new RegExp(`data\\.error\\?\\.code === AI_PHOTOS_LIMIT_CODE`), "서버의 한도 거절 코드를 읽는다");
assert.match(run, new RegExp(`fail\\(429, "${AI_PHOTOS_LIMIT_CODE}"`), "서버의 한도 거절 코드와 같은 값");
/* 전체 합계 한도(모든 손님 하루 합계 — AI_PHOTOS_BUSY)도 한도다 — '만들지 못했어요'가 아니라 오늘은 더 못 만든다고 말한다(2026-12-24 독립 대조) */
const notice = await import("../lib/landing/ai-photo-notice") as Record<string, unknown>;
const refusal = notice.aiPhotosRefusal as ((code: unknown) => string | null) | undefined;
assert.equal(typeof refusal, "function", "한도 거절 판정 한 곳: lib/landing/ai-photo-notice.ts aiPhotosRefusal");
assert.equal(refusal!(AI_PHOTOS_LIMIT_CODE), "limit", "계정 하루 한도");
assert.equal(refusal!(notice.AI_PHOTOS_BUSY_CODE), "busy", "전체 합계 한도");
for (const other of ["AI_PHOTOS_UNAVAILABLE", "PHOTO_CONSENT_REQUIRED", "CONFLICT", "", undefined, null]) assert.equal(refusal!(other), null, `${String(other)} 는 한도가 아니다`);
assert.match(run, new RegExp(`fail\\(429, "${String(notice.AI_PHOTOS_BUSY_CODE)}"`), "서버의 합계 한도 거절 코드와 같은 값");
assert.match(screen, /if \(data\.error\?\.code === AI_PHOTOS_BUSY_CODE\) \{ setAiPhotosRemaining\(0\); return "busy"; \}/, "서버의 합계 한도 거절 코드를 읽는다 · 오늘은 단추를 내린다");
assert.match(screen, /if \(made === "busy"\) \{ setMessage\(tr\("homepage\.aiPhotos\.busy"\), true\); return; \}/, "합계 한도에 걸려도 한도라고 말한다");
/* 동의 전 계정은 지금의 동의 권유 띠 그대로 — 다시 열어도 띠가 남는다 */
assert.match(screen, /photoOffer && aiPhotoCount === 0 && !aiFilling/, "(앞선 규칙) 동의 권유 띠 조건 그대로");
assert.match(screen, /=== "consent"\) setPhotoOffer\(true\)/, "다시 연 화면도 한 곳 판정이 '동의 전'이면 같은 띠를 켠다");

/* ── 5) 문구 ── */
const ko = CATALOGS.ko as Record<string, string>;
assert.equal(ko["homepage.aiPhotos.make"], "사진 만들기");
assert.ok(ko["homepage.aiPhotos.offer"].includes("[사진 만들기]"), "한 줄이 단추 이름을 가리킨다");
assert.ok(!/\n/.test(ko["homepage.aiPhotos.offer"]) && ko["homepage.aiPhotos.offer"].length <= 60, "한 줄");
assert.ok(/횟수|한도/.test(ko["homepage.aiPhotos.limit"]) && ko["homepage.aiPhotos.limit"].includes("내일"), "한도 줄은 까닭과 언제 되는지");
assert.ok(ko["homepage.aiPhotos.busy"]?.includes("오늘") && ko["homepage.aiPhotos.busy"].includes("내일"), "합계 한도 줄도 까닭(오늘은 더 못 만든다)과 언제 되는지");
assert.ok(!/못했어요/.test(ko["homepage.aiPhotos.busy"] ?? "못했어요"), "'만들지 못했어요'로 뭉뚱그리지 않는다");
assert.notEqual(ko["homepage.aiPhotos.busy"], ko["homepage.aiPhotos.limit"], "손님이 다 쓴 것이 아니므로 '횟수를 다 썼어요'라고 하지 않는다");
assert.ok(!/다 썼/.test(ko["homepage.aiPhotos.busy"] ?? "다 썼"), "손님 탓으로 말하지 않는다");
for (const key of ["homepage.aiPhotos.offer", "homepage.aiPhotos.make", "homepage.aiPhotos.limit", "homepage.aiPhotos.busy"]) {
  assert.ok(!/API|서버|엔진|토큰|모델|요청|오류 코드|null|undefined/i.test(ko[key]), `${key}: 기술 말 없음`);
  for (const locale of ["en", "ja", "zh", "vi"] as const) {
    const text = (CATALOGS[locale] as Record<string, string>)[key];
    assert.ok(text?.trim(), `${locale} ${key}`);
    assert.ok(!/[가-힯]/.test(text), `${locale} ${key} 는 한국어가 아니다`);
  }
}

console.log("rule-homepage-photo-offer: AI 사진 0장 홈페이지는 다시 열어도 사진을 만들 길이 있다 · 판정 한 곳 · 만들 일은 서버와 같은 함수 · 한도는 한도라고 말한다 — 통과");
}
main().catch((error) => { console.error(error); process.exit(1); });
