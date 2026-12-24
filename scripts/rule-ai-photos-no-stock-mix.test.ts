// 규칙: AI 사진이 쓰이는 홈페이지에는, 화면에 보이는 사진 칸마다 AI 사진(또는 사장님 사진)이 있거나 그 칸이 보이지 않는다 —
// 사업 내용을 모르는 고정 사진(업종 사진 모음 · 업종 대표 사진)이 AI 사진과 섞여 보이지 않는다.
//
// 운영에서 본 것(2026-12-24, 예시 사업 홈페이지): 소형견 전문 애견미용실 메뉴 세 칸 가운데 둘째 칸만 고양이 사진 ·
// 분식집 메뉴는 AI 사진인데 '사진' 구역 세 칸은 고깃집 반찬상 · 비빔밥 고정 사진.
// 까닭: AI 사진 일은 대표 + 카드 몇 장뿐이고(못 만든 카드 · 띠 · 마무리 · 첫 화면 사진을 복사해 둔 자리는 일이 없다) 그 자리에 고정 사진이 남았다.
//
// 보이는 사진은 저장 값으로 짐작하지 않고, 손님이 보는 공개 화면(components/brainwave-business-*.tsx)을 그려 <img> 주소로 센다.
//   ① 디자인마다 AI 카드 사진 자리 = 화면에 그려지는 카드 사진 칸(템플릿 원본의 카드 구역) 가운데 지시문 줄 수만큼
//   ② AI 사진이 들어간 페이지 — 모두 성공 · 카드 하나 실패 · 대표 실패 · 지시문 한 줄이 걸러짐: 고정 사진이 한 장도 안 보인다
//   ③ AI 사진을 한 장도 못 만든 페이지(실패 · 로고만 · 의료 · 지시문 없음)는 예전 그대로 고정 사진
//   ④ 사장님이 올린 사진 · 편집기에서 다시 고른 고정 사진은 숨기지도 덮지도 않는다 — 편집기의 실제 길(pickEditorPhoto → editorPageData)로 고른다
//   ⑤ 예전 규칙으로 저장된 초안 — 읽을 때 그대로 읽히고, '사진 다시 만들기'로 한 장이라도 만들면 새 규칙대로(한 장도 못 만들면 아무것도 바뀌지 않는다)
//   ⑥ 글 다시 채우기 · 시안 고르기(디자인 바꾸기)를 지나도 규칙이 지켜진다
// 사장님이 편집기에서 고른 추천(고정) 사진은 어느 길을 지나도 보인다(독립 대조 2026-12-24 가 찾은 넷 — 다섯 디자인에서 값으로):
//   ⑦ 첫 AI 사진 전에 띠 · 마무리 자리에 고른 추천 사진 — AI 사진이 모두 성공해도 보인다
//   ⑧ AI 사진을 추천 사진으로 바꾼 자리 — 다시 만들기(성공 · 그 카드만 실패 · 전부 실패) · 글 다시 채우기 뒤에도 보인다
//   ⑨ 기록이 없는 예전 초안 — 그 자리에 저절로 깔리는 값과 다른 고정 사진은 사장님 것
//   ⑩ 만든 사진이 0장이면 초안이 바뀌지 않고 서버가 저장하지 않는다(화면이 쥔 updatedAt 이 어긋나지 않는다)
//   ⑪ 카톡 공유 그림 — 대표 사진만 실패해도 숨긴 고정 사진이 아니라 보이는 AI 사진
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AI_PHOTO_LOGO_ID, aiCardSlots, applyAiPhotos, openPhotoJobs, planPhotoJobs, type PhotoJob, type PhotoResult } from "../lib/landing/ai-photos";
import { runAiPhotos, type AiPhotosDeps } from "../lib/landing/ai-photos-run";
import { editorOverridesOf, editorPageData, mergeEditorAsyncPatch, pickEditorPhoto } from "../lib/landing/editor-async";
import { shareImage } from "../lib/landing/share-card";
import { applyHomepageCopy, cleanPhotoPlan, homepageFillPrompt, normalizeHomepageCopy, normalizePhotoPlan } from "../lib/landing/ai-fill";
import { businessTemplateManifest, createBusinessTemplate } from "../lib/landing/brainwave/business-content";
import { isSectorHeroImage, landingDraftSchema, type LandingDraft, type LandingSiteRecord } from "../lib/landing/domain";
import { landingDraftFromPlan } from "../lib/landing/from-plan";
import { PHOTO_SLOTS, applyPhotoSet, photoSetContaining, photoSetFor } from "../lib/landing/photo-library";
import { draftForOption } from "../lib/landing/pick-three";

// CSS 모듈은 클래스 이름만 필요하다(scripts/brainwave-business-render.test.tsx 와 같은 방식)
const require = createRequire(import.meta.url);
require.extensions[".css"] = (module) => { module.exports = { default: new Proxy({}, { get: (_, key) => String(key) }) }; };
const { BrainwaveBusinessMobile } = require("../components/brainwave-business-mobile") as typeof import("../components/brainwave-business-mobile");

const AI_PAGES = ["0-2226", "1-2226", "0-290", "0-1102", "0-421"];
const SHOP = "봄날 애견미용";
const plan = { title: SHOP, answers: {} as Record<string, Record<string, unknown>> };
const PHOTOS = {
  hero: "수건 위에 나란히 놓인 강아지 빗과 가위",
  menu: ["욕조 옆에 놓인 강아지 샴푸와 수건", "미용 테이블 위의 작은 발톱깎이", "빗질을 마친 강아지 털 뭉치와 빗"],
  cards: ["선반에 놓인 강아지 수건 묶음", "미용 테이블 위의 드라이기", "강아지 간식이 담긴 유리병", "창가에 놓인 강아지 방석"],
  mood: "밝은 낮 빛이 드는 깨끗한 분위기",
  logo: { symbol: "둥근 발바닥 모양 도형", color: "하늘색" },
};
const RAW_COPY = {
  tagline: "작은 강아지만 맡는 동네 미용실", cardsTitle: "이렇게 돌봐요", cardsIntro: "한 번에 한 마리만 맡아요.",
  cards: [
    { title: "한 마리씩", body: "다른 강아지와 마주치지 않아요." }, { title: "순한 샴푸", body: "피부에 순한 것만 써요." }, { title: "사진 보내기", body: "끝나면 사진을 보내 드려요." },
    { title: "예약제", body: "기다리지 않아요." }, { title: "작은 강아지 전문", body: "작은 몸에 맞는 도구를 써요." }, { title: "픽업", body: "가까운 곳은 데리러 가요." },
  ],
  process: { title: "이용 순서", steps: ["① 예약 — 전화로 날짜를 잡아요", "② 상담 — 털 상태를 봐요", "③ 미용 — 끝나면 연락드려요"] },
  closing: "편하게 문의해 주세요", closingSub: "예약은 전화로 받아요.", cta: "예약 문의하기",
  facts: [{ value: "한 마리", label: "한 번에 맡는 수" }, { value: "예약제", label: "기다림 없음" }],
  menu: { title: "메뉴·가격", intro: "몸무게에 따라 달라요.", items: [{ name: "목욕", price: "30,000원" }, { name: "부분 미용", price: "문의" }, { name: "전체 미용", price: "55,000원" }] },
  faq: [{ question: "예약은 어떻게 하나요?", answer: "전화로 받아요." }],
};
const FILL = { businessType: "애견 미용업", description: "소형견 전문 애견미용실", industry: "반려동물" };
const NOW = "2026-12-24T00:00:00.000Z";

const bare = (url: string) => url.split("?")[0];
/** 이 시험의 고정 사진 판정 — 고치는 코드(lib/landing/photo-mix.ts)를 부르지 않고 사진 모음 · 업종 대표 사진에서 바로 본다 */
const stock = (url: string) => Boolean(photoSetContaining([url])) || isSectorHeroImage(url);
const AI = (id: string, round = 1) => `https://files.example.com/ai/r${round}/${encodeURIComponent(id)}.jpg`;
const isAi = (url: string) => url.startsWith("https://files.example.com/ai/");
const OWNER = "https://cdn.example.com/owner/my-shop.jpg";

/** 글 채우기를 마친 초안(고정 사진 한 벌이 깔린다) — 화면의 실제 길과 같은 함수로 만든다 */
function filled(page: string, photos: typeof PHOTOS | null = PHOTOS, title = SHOP): LandingDraft {
  const base = landingDraftFromPlan({ planTitle: title, business: { industry: FILL.industry, description: FILL.description }, answers: {} });
  const start: LandingDraft = { ...base, pageData: { ...base.pageData!, brainwave: createBusinessTemplate(base.pageData!.businessContent!, page) } };
  const copy = photos ? cleanPhotoPlan(normalizeHomepageCopy({ ...RAW_COPY, photos }, { photos: true })!, title) : normalizeHomepageCopy(RAW_COPY)!;
  return landingDraftSchema.parse(applyHomepageCopy(start, copy, { ...FILL, now: NOW }));
}
const photosOf = (draft: LandingDraft) => (draft.pageData!.aiFill!.copy as { photos?: typeof PHOTOS }).photos;
const jobsFor = (draft: LandingDraft) => openPhotoJobs(draft, planPhotoJobs(draft, plan, photosOf(draft)));
const results = (jobs: PhotoJob[], ok: (job: PhotoJob, index: number) => boolean = () => true, round = 1): PhotoResult[] =>
  jobs.map((job, index) => (ok(job, index) ? { id: job.id, ok: true, url: job.id === AI_PHOTO_LOGO_ID ? AI("logo", round) : AI(job.id, round) } : { id: job.id, ok: false }));

/** 손님이 보는 공개 화면 */
function publicHtml(draft: LandingDraft): string {
  const bw = draft.pageData!.brainwave!;
  return renderToStaticMarkup(createElement(BrainwaveBusinessMobile, {
    pageId: bw.page, overrides: bw, hidden: new Set(bw.hidden), sectionOrder: businessTemplateManifest[bw.page].sections.map((section) => section.id), desktop: false,
  }));
}
/** 공개 화면에 그려진 사진 주소 */
const shown = (draft: LandingDraft): string[] => [...publicHtml(draft).matchAll(/<img[^>]*?\ssrc="([^"]+)"/g)].map((match) => match[1].replace(/&amp;/g, "&"));
/** 사진을 숨긴 칸이 빈 상자로 남지 않는다 — 안이 빈 틀(꾸밈 요소는 aria-hidden 같은 속성이 있어 걸리지 않는다) */
const emptyPhotoBoxes = (draft: LandingDraft): string[] => [...publicHtml(draft).matchAll(/<(div|figure)(?: class="[^"]*")?><\/\1>/g)].map((match) => match[0]);
const stockShown = (draft: LandingDraft) => shown(draft).filter(stock);
const aiShown = (draft: LandingDraft) => shown(draft).filter(isAi);
const noMix = (draft: LandingDraft, label: string) => {
  const leftover = stockShown(draft);
  assert.deepEqual(leftover, [], `${label}: AI 사진 옆에 고정 사진이 보인다 — ${leftover.map(bare).join(", ")}`);
};


/** 편집기에서 사진을 고르고 저장한 초안 — 편집기가 쓰는 그 함수들로(열 때 editorOverridesOf · 고를 때 pickEditorPhoto · 저장할 때 editorPageData). 숨김을 손으로 풀지 않는다 */
function editorPick(draft: LandingDraft, picks: Record<string, string>): LandingDraft {
  const data = draft.pageData!;
  const bw = data.brainwave!;
  let over = editorOverridesOf(data);
  for (const [id, url] of Object.entries(picks)) over = pickEditorPhoto(over, id, url);
  return landingDraftSchema.parse({ ...draft, pageData: editorPageData(data, { page: bw.page, contentMode: bw.contentMode, businessContent: data.businessContent, sourceSnapshot: data.sourceSnapshot }, over) });
}
/** 편집기 '추천 사진' 목록(components/brainwave-editor.tsx suggestedPhotos 와 같은 모음) */
const SET = photoSetFor(`${FILL.businessType} ${SHOP}`)!;
const SUGGESTED = [...new Set([SET.hero, ...SET.cards, SET.band, SET.closing])];
/** 그 자리에 저절로 깔리는 추천 사진 */
const autoLaid = (page: string, id: string): string | undefined => applyPhotoSet({}, page, SET)[id];
/** 그 자리에 저절로 깔리는 것과 다른 추천 사진 */
const otherThan = (url: string | undefined, skip: string[] = []) => SUGGESTED.find((item) => bare(item) !== bare(url ?? "") && !skip.map(bare).includes(bare(item)))!;
/** 사장님이 고른 사진이 그 자리에 그대로 보인다 — 값(주소) · 숨김 · 공개 화면의 <img> 셋 다 */
function keeps(draft: LandingDraft, picks: Record<string, string>, label: string) {
  const bw = draft.pageData!.brainwave!;
  const drawn = shown(draft).map(bare);
  for (const [id, url] of Object.entries(picks)) {
    assert.equal(bw.images[id], url, `${label} ${id}: 사장님이 고른 사진을 덮었다`);
    assert.ok(!bw.hidden.includes(id), `${label} ${id}: 사장님이 고른 사진을 숨겼다`);
    assert.ok(drawn.includes(bare(url)), `${label} ${id}: 사장님이 고른 사진이 공개 화면에 없다`);
  }
  /* 그 밖의 고정 사진은 여전히 안 보인다(AI 사진이 보이는 페이지일 때) */
  if (aiShown(draft).length) {
    const mine = new Set(Object.values(picks).map(bare));
    const leftover = stockShown(draft).map(bare).filter((url) => !mine.has(url));
    assert.deepEqual(leftover, [], `${label}: 사장님이 고르지 않은 고정 사진이 보인다`);
  }
  landingDraftSchema.parse(draft);
}
const COPY2 = () => cleanPhotoPlan(normalizeHomepageCopy({ ...RAW_COPY, tagline: "새로 쓴 한 줄 소개", photos: PHOTOS }, { photos: true })!, SHOP);
/**
 * 사장님이 고른 뒤에 지날 수 있는 길 — 글 다시 채우기 · 사진 다시 만들기(성공 · 부분 실패 · 고른 자리만 실패 · 전부 실패) · 색만 다른 시안 · 이어서 두 길.
 * 사진 결과는 거르지 않은 일 목록 전부로 넘긴다(사장님 자리에 결과가 와도 넣지 않아야 한다).
 */
function journeys(start: LandingDraft, picks: Record<string, string>): Array<[string, LandingDraft]> {
  const page = start.pageData!.brainwave!.page;
  const all = (draft: LandingDraft) => {
    const jobs = planPhotoJobs(draft, plan, photosOf(draft));
    const ids = new Set(jobs.map((job) => job.id));
    return [...jobs, ...Object.keys(picks).filter((id) => !ids.has(id)).map((id): PhotoJob => ({ id, kind: "card", scene: "사장님 자리" }))];
  };
  const refill = applyHomepageCopy(start, COPY2(), { ...FILL, now: NOW });
  return [
    ["사진 다시 만들기 성공", applyAiPhotos(start, results(all(start), () => true, 2), { now: NOW })],
    ["사진 다시 만들기 부분 실패", applyAiPhotos(start, results(all(start), (_job, index) => index % 2 === 0, 2), { now: NOW })],
    ["고른 자리만 실패", applyAiPhotos(start, results(all(start), (job) => !(job.id in picks), 2), { now: NOW })],
    ["사진 다시 만들기 전부 실패", applyAiPhotos(start, results(all(start), () => false), { now: NOW })],
    ["글 다시 채우기", refill],
    ["글 다시 채우기 → 사진 다시 만들기", applyAiPhotos(refill, results(all(refill), () => true, 3), { now: NOW })],
    ["글 다시 채우기 → 전부 실패", applyAiPhotos(refill, results(all(refill), () => false), { now: NOW })],
    ["색만 다른 시안", draftForOption(start, { page, theme: undefined })],
  ];
}
/** 디자인을 바꾼 뒤 — 같은 역할 자리로 옮겨 온 사장님 사진은 숨기지 않는다(자리가 없는 디자인은 main 과 같이 사라진다) · 그 뒤 다시 만들어도 그대로 */
function afterDesignSwitch(start: LandingDraft, picks: Record<string, string>, label: string) {
  const page = start.pageData!.brainwave!.page;
  const from = PHOTO_SLOTS[page];
  const role = (id: string): ["hero" | "band" | "closing"] | ["cards", number] | null =>
    id === from.hero ? ["hero"] : id === from.band ? ["band"] : id === from.closing ? ["closing"] : from.cards.includes(id) ? ["cards", from.cards.indexOf(id)] : null;
  let moved = 0;
  for (const next of AI_PAGES.filter((id) => id !== page)) {
    const switched = draftForOption(start, { page: next, theme: undefined });
    landingDraftSchema.parse(switched);
    const to = PHOTO_SLOTS[next];
    const carried: Record<string, string> = {};
    for (const [id, url] of Object.entries(picks)) {
      const at = role(id);
      const target = !at ? undefined : at[0] === "cards" ? to.cards[at[1]] : to[at[0]];
      if (target && switched.pageData!.brainwave!.images[target] === url) carried[target] = url;
    }
    moved += Object.keys(carried).length;
    keeps(switched, carried, `${label} → ${next} 시안`);
    if (!Object.keys(carried).length) continue;
    const jobs = planPhotoJobs(switched, plan, photosOf(switched));
    keeps(applyAiPhotos(switched, [...results(jobs, () => true, 4), ...Object.keys(carried).map((id) => ({ id, ok: true, url: AI(id, 4) }))], { now: NOW }), carried, `${label} → ${next} 시안 → 사진 다시 만들기`);
    keeps(applyHomepageCopy(switched, COPY2(), { ...FILL, now: NOW }), carried, `${label} → ${next} 시안 → 글 다시 채우기`);
  }
  return moved;
}
/** 예전 규칙으로 저장된 초안 — 대표 + 카드 첫째 · 셋째만 AI 사진(둘째는 실패), 나머지는 고정 사진이 보이고 숨김 기록이 없다 */
function legacyMixed(page: string): LandingDraft {
  const base = filled(page);
  const slots = PHOTO_SLOTS[page];
  const oldAi = [slots.hero, ...aiCardSlots(page).filter((_, index) => index !== 1)];
  const bw = base.pageData!.brainwave!;
  const images = { ...bw.images, ...Object.fromEntries(oldAi.map((id) => [id, AI(id, 0)])) };
  return landingDraftSchema.parse({
    ...base, heroImageUrl: AI(slots.hero, 0),
    pageData: { ...base.pageData!, brainwave: { ...bw, images, hidden: bw.hidden.filter((id) => !oldAi.includes(id)) }, aiPhotos: { at: "2026-12-20T00:00:00.000Z", images: Object.fromEntries(oldAi.map((id) => [id, AI(id, 0)])), logo: "", model: "gemini-nano-banana-3" } },
  });
}

let passed = 0;
function rule(name: string, run: () => void) {
  try { run(); passed += 1; } catch (error) { console.error(`FAIL ${name}`); throw error; }
}

/* 시험의 바탕이 맞는가 — 고정 사진이 실제로 깔리고 화면에 보인다(이것이 없으면 아래 시험이 빈 페이지로 통과한다) */
rule("바탕 — 글만 채운 페이지에는 업종 고정 사진이 보인다", () => {
  assert.equal(photoSetFor(`${FILL.businessType} ${SHOP}`)?.key, "pet");
  for (const page of AI_PAGES) {
    const draft = filled(page);
    assert.ok(stockShown(draft).length >= 2, `${page}: 고정 사진이 보인다(${stockShown(draft).length}장)`);
    assert.equal(draft.pageData!.aiPhotos, undefined);
  }
});

rule("① AI 카드 사진 자리 = 화면에 그려지는 카드 사진 칸 가운데 지시문 줄 수만큼(디자인마다)", () => {
  /* 지시문 줄 수의 상한은 저장 모양(normalizePhotoPlan)에서 읽는다 */
  const many = Array.from({ length: 12 }, (_, index) => `장면 ${index}`);
  const caps = normalizePhotoPlan({ menu: many, cards: many });
  const cap = { menu: caps.menu.length, card: caps.cards.length };
  assert.ok(cap.menu >= 1 && cap.card >= 1);
  /* 채우기 AI 에게 부탁하는 카드 지시문 수가 그 상한과 같다(사진 지시문이 그 수만큼 나온다) */
  const asked = /photos\.cards 는 cards 의 앞 (\d+)장/.exec(homepageFillPrompt(plan, { photos: true }).system);
  assert.equal(Number(asked?.[1]), cap.card, "채우기 프롬프트의 카드 지시문 수");
  assert.ok(homepageFillPrompt(plan, { photos: true }).system.includes("photos.menu 는 menu.items 와 같은 순서·같은 개수"), "메뉴 지시문은 메뉴 수만큼");
  for (const page of AI_PAGES) {
    const jobs = planPhotoJobs(filled(page), plan, PHOTOS);
    const cards = jobs.filter((job) => job.kind === "menu" || job.kind === "card");
    assert.deepEqual(cards.map((job) => job.id), aiCardSlots(page), `${page}: 카드 사진 일은 aiCardSlots 자리에`);
    if (page === "0-421") {
      /* 갤러리형만 뺀다 — 카드 자리가 '작업 사례'라 AI 가 만들면 지어낸 사례가 된다(대표 사진 · 로고만) */
      assert.deepEqual(jobs.map((job) => job.kind), ["hero", "logo"], "갤러리형: 작업 사례는 만들지 않는다");
      continue;
    }
    const section = businessTemplateManifest[page].sections.find((item) => item.images.includes(PHOTO_SLOTS[page].cards[0]));
    assert.ok(section, `${page}: 카드 구역`);
    const drawn = section.images.filter((id) => id !== PHOTO_SLOTS[page].hero);
    const lines = cards[0].kind === "menu" ? cap.menu : cap.card;
    assert.deepEqual(aiCardSlots(page), drawn.slice(0, Math.min(drawn.length, lines)), `${page}: 그려지는 카드 사진 칸 ${drawn.length} · 지시문 ${lines}줄`);
    /* 그 자리들이 실제로 그려진다 — 모두 성공하면 사진 일 수만큼 AI 사진이 보인다 */
    const draft = filled(page);
    const made = jobsFor(draft);
    const out = applyAiPhotos(draft, results(made), { now: NOW });
    assert.equal(aiShown(out).length, made.filter((job) => job.id !== AI_PHOTO_LOGO_ID).length, `${page}: 만든 사진이 모두 보인다`);
  }
  assert.deepEqual(aiCardSlots("0-2385"), [], "병원 디자인은 만들지 않는다");
  /* 그리는 화면은 사진을 한 곳(kitPieces 의 photo — 숨긴 자리는 빈 값)으로만 읽는다 — 숨기면 정말 안 보인다 */
  for (const file of ["local", "local2", "consult", "shop", "gallery"]) {
    const source = readFileSync(join(process.cwd(), "components", `brainwave-business-${file}.tsx`), "utf8");
    assert.ok(!/overrides\.images/.test(source), `brainwave-business-${file}.tsx 는 사진을 kitPieces 로만 읽는다`);
  }
});

rule("② AI 사진이 들어간 페이지에는 고정 사진이 보이지 않는다(모두 성공 · 카드 하나 실패 · 대표 실패 · 지시문 한 줄 걸러짐)", () => {
  for (const page of AI_PAGES) {
    const draft = filled(page);
    const jobs = jobsFor(draft);
    const cardIds = aiCardSlots(page);
    const cases: Array<[string, LandingDraft]> = [
      ["모두 성공", applyAiPhotos(draft, results(jobs), { now: NOW })],
      ["대표만 성공", applyAiPhotos(draft, results(jobs, (job) => job.kind === "hero"), { now: NOW })],
    ];
    if (cardIds.length) {
      cases.push(["둘째 카드 실패", applyAiPhotos(draft, results(jobs, (job) => job.id !== cardIds[1]), { now: NOW })]);
      cases.push(["대표 실패", applyAiPhotos(draft, results(jobs, (job) => job.kind !== "hero"), { now: NOW })]);
      /* 둘째 줄이 금지어(얼굴)로 걸러져 일이 만들어지지 않는다 */
      const dirty = { ...PHOTOS, menu: [PHOTOS.menu[0], "웃는 사람 얼굴", PHOTOS.menu[2]], cards: [PHOTOS.cards[0], "웃는 사람 얼굴", PHOTOS.cards[2], PHOTOS.cards[3]] };
      const sparse = filled(page, dirty);
      const sparseJobs = jobsFor(sparse);
      assert.ok(!sparseJobs.some((job) => job.id === cardIds[1]), `${page}: 걸러진 줄은 일이 없다`);
      cases.push(["지시문 한 줄 걸러짐", applyAiPhotos(sparse, results(sparseJobs), { now: NOW })]);
    }
    for (const [label, out] of cases) {
      assert.ok(aiShown(out).length >= 1, `${page} ${label}: AI 사진이 보인다`);
      noMix(out, `${page} ${label}`);
      assert.deepEqual(emptyPhotoBoxes(out), [], `${page} ${label}: 사진을 숨긴 칸이 빈 상자로 남았다`);
      landingDraftSchema.parse(out);
      /* 숨긴 자리의 주소는 지우지 않는다(다시 만들면 그 자리부터 채운다) · 숨긴 자리는 기록에 남는다 */
      const bw = out.pageData!.brainwave!;
      for (const id of out.pageData!.aiPhotos!.stockHidden ?? []) { assert.ok(bw.hidden.includes(id)); assert.ok(stock(bw.images[id])); }
    }
  }
});

rule("③ AI 사진을 한 장도 못 만든 페이지는 예전 그대로 고정 사진(실패 · 로고만 · 의료 · 지시문 없음)", () => {
  for (const page of AI_PAGES) {
    const draft = filled(page);
    const before = stockShown(draft);
    const jobs = jobsFor(draft);
    assert.equal(applyAiPhotos(draft, results(jobs, () => false), { now: NOW }), draft, `${page}: 모두 실패 — 받은 초안 그대로`);
    assert.equal(applyAiPhotos(draft, [], { now: NOW }), draft);
    const logoOnly = applyAiPhotos(draft, results(jobs, (job) => job.id === AI_PHOTO_LOGO_ID), { now: NOW });
    assert.equal(logoOnly.logoImageUrl, AI("logo"));
    assert.deepEqual(logoOnly.pageData!.brainwave, draft.pageData!.brainwave, `${page}: 로고만 — 사진 · 숨김이 그대로`);
    assert.equal(logoOnly.pageData!.aiPhotos!.stockHidden, undefined);
    assert.deepEqual(stockShown(logoOnly), before, `${page}: 로고만 — 고정 사진이 그대로 보인다`);
    /* 지시문이 없는 글(스위치 꺼짐 · 동의 전) — 일이 없고 고정 사진 그대로 */
    const plain = filled(page, null);
    assert.deepEqual(planPhotoJobs(plain, plan, photosOf(plain)), []);
    assert.deepEqual(stockShown(plain), before);
    /* 글을 다시 채워도 그대로 */
    const again = applyHomepageCopy(draft, normalizeHomepageCopy(RAW_COPY)!, { ...FILL, now: NOW });
    assert.deepEqual(again.pageData!.brainwave!.hidden, draft.pageData!.brainwave!.hidden);
    assert.deepEqual(stockShown(again), before);
  }
  /* 의료 업종 — 어느 디자인이든 일이 없다 */
  const clinic = filled("0-2226", PHOTOS, "튼튼 동물병원");
  assert.deepEqual(planPhotoJobs(clinic, { title: "튼튼 동물병원", answers: {} }, PHOTOS), []);
  assert.ok(stockShown(clinic).length >= 2, "의료 업종은 고정 사진 그대로");
});

rule("④ 사장님이 올린 사진 · 다시 고른 고정 사진은 숨기지도 덮지도 않는다", () => {
  for (const page of AI_PAGES) {
    const slots = PHOTO_SLOTS[page];
    const base = filled(page);
    /* 사장님이 띠 · 마무리 · 첫 카드 자리(있는 것만)에 자기 사진을 올렸다 — 주소는 자리마다 다르게 */
    const mineIds = [slots.band, slots.closing, slots.cards[0]].filter((id): id is string => Boolean(id));
    const mine = Object.fromEntries(mineIds.map((id, index) => [id, `${OWNER}?n=${index}`]));
    const bw = base.pageData!.brainwave!;
    const owned: LandingDraft = { ...base, pageData: { ...base.pageData!, brainwave: { ...bw, images: { ...bw.images, ...mine }, hidden: bw.hidden.filter((id) => !(id in mine)) } } };
    const jobs = jobsFor(owned);
    assert.ok(!jobs.some((job) => job.id in mine), `${page}: 사장님 사진 자리는 만들지 않는다`);
    /* 사장님 자리에 결과가 와도(거르지 않고 넘겨도) 넣지 않는다 */
    const out = applyAiPhotos(owned, [...results(jobs), ...mineIds.map((id) => ({ id, ok: true, url: AI(id) }))], { now: NOW });
    for (const [id, url] of Object.entries(mine)) {
      assert.equal(out.pageData!.brainwave!.images[id], url, `${page} ${id}: 사장님 사진 그대로`);
      assert.ok(!out.pageData!.brainwave!.hidden.includes(id), `${page} ${id}: 숨기지 않는다`);
    }
    noMix(out, `${page} 사장님 사진과 함께`);

    /* 규칙이 숨긴 자리에 사장님이 편집기에서 추천 사진을 골랐다 — 편집기의 그 길이 숨김을 풀고(손으로 풀지 않는다), 다시 만들어도 그대로 */
    const made = applyAiPhotos(base, results(jobsFor(base), (job) => job.kind === "hero" || job.id === AI_PHOTO_LOGO_ID), { now: NOW });
    const hiddenStock = made.pageData!.aiPhotos!.stockHidden ?? [];
    assert.ok(hiddenStock.length >= 1, `${page}: 숨긴 고정 사진 자리가 있다`);
    const pick = hiddenStock.find((id) => aiCardSlots(page).includes(id)) ?? hiddenStock[0];
    assert.ok(made.pageData!.brainwave!.hidden.includes(pick), `${page}: 고르기 전에는 숨겨져 있다`);
    /* 그 자리에 깔려 있던 바로 그 사진을 고른 경우 · 다른 추천 사진을 고른 경우 */
    for (const chosen of [made.pageData!.brainwave!.images[pick], otherThan(made.pageData!.brainwave!.images[pick])]) {
      const picked = editorPick(made, { [pick]: chosen });
      keeps(picked, { [pick]: chosen }, `${page} 숨긴 자리에 추천 사진 고르기`);
      assert.ok(!jobsFor(picked).some((job) => job.id === pick), `${page}: 사장님이 고른 고정 사진 자리는 다시 만들지 않는다`);
      for (const [label, out] of journeys(picked, { [pick]: chosen })) keeps(out, { [pick]: chosen }, `${page} 숨긴 자리에 고른 사진 · ${label}`);
    }
    /* 숨긴 것 되살리기(편집기의 '숨긴 것' 판) — 규칙이 숨긴 자리를 사장님이 다시 열면 그대로 둔다 */
    const madeBw = made.pageData!.brainwave!;
    const revived: LandingDraft = { ...made, pageData: { ...made.pageData!, brainwave: { ...madeBw, hidden: madeBw.hidden.filter((id) => id !== pick) } } };
    const redo = applyAiPhotos(revived, [...results(jobsFor(revived), () => true, 2), { id: pick, ok: true, url: AI(pick, 2) }], { now: NOW });
    keeps(redo, { [pick]: madeBw.images[pick] }, `${page} 되살린 자리`);
  }
  /* 편집기는 사진을 고르는 길이 하나다 — 추천 사진(usePhoto) · 올린 사진(mergeEditorAsyncPatch · 충돌에서 새 사진 쓰기) 모두 placeEditorPhoto 를 지나 숨김이 풀린다 */
  const editor = readFileSync(join(process.cwd(), "components", "brainwave-editor.tsx"), "utf8");
  assert.ok(editor.includes("commit(pickEditorPhoto(overRef.current, id, url))"), "usePhoto 는 pickEditorPhoto 를 지난다");
  assert.ok(!/images: \{ \.\.\.overRef\.current\.images, \[id\]: url \}/.test(editor), "편집기가 사진 값을 직접 바꾸지 않는다");
  assert.equal(editor.split("persistence.save(").length, editor.split("persistence.save(editorPageData(").length, "편집기의 모든 저장은 editorPageData 를 지난다");
  assert.ok(editor.includes("useState<Over>(editorOverridesOf(data))"), "편집기는 editorOverridesOf 로 연다");
  const hiddenBefore = { texts: {}, images: { a: "old.jpg" }, links: {}, sizes: {}, hidden: ["a", "b"], order: [] };
  const uploaded = mergeEditorAsyncPatch(hiddenBefore, 1, { session: 1, kind: "images", before: { a: "old.jpg" }, changes: { a: OWNER } });
  assert.deepEqual(uploaded.state.hidden, ["b"], "올린 사진 자리는 연다");
  assert.equal(uploaded.state.images.a, OWNER);
  assert.deepEqual(pickEditorPhoto(hiddenBefore, "a", SUGGESTED[0]).hidden, ["b"], "고른 사진 자리는 연다");
});

rule("⑤ 예전 규칙으로 저장된 초안 — 그대로 읽히고, '사진 다시 만들기'를 지나면 새 규칙대로", () => {
  for (const page of AI_PAGES) {
    const slots = PHOTO_SLOTS[page];
    const legacy = legacyMixed(page);
    /* 누르지 않은 기존 페이지 — 읽기만 해서는 아무것도 바뀌지 않는다(예전에 보이던 그대로) */
    assert.ok(stockShown(legacy).length >= 1, `${page}: 예전 초안에는 고정 사진이 섞여 보였다`);
    assert.equal(legacy.pageData!.aiPhotos!.stockHidden, undefined);
    /* 다시 만들기 — 지난 AI 사진 자리 · 고정 사진 자리가 모두 일에 들어가고, 끝나면 고정 사진이 안 보인다 */
    const jobs = jobsFor(legacy);
    for (const id of [slots.hero, ...aiCardSlots(page)]) assert.ok(jobs.some((job) => job.id === id), `${page} ${id}: 다시 만들 자리`);
    const redo = applyAiPhotos(legacy, results(jobs, () => true, 2), { now: NOW });
    noMix(redo, `${page} 다시 만들기`);
    assert.equal(aiShown(redo).length, jobs.filter((job) => job.id !== AI_PHOTO_LOGO_ID).length);
    /* 다시 만들기가 모두 실패하면 아무것도 바뀌지 않는다(받은 초안 그대로 — 서버가 저장하지 않는다 ⑩). 지난 AI 사진은 남는다 */
    const failed = applyAiPhotos(legacy, results(jobs, () => false), { now: NOW });
    assert.equal(failed, legacy, `${page}: 한 장도 못 만들면 받은 초안 그대로`);
    assert.ok(aiShown(failed).length >= 1);
    /* 한 장만 성공해도 고정 사진은 숨는다 */
    const one = applyAiPhotos(legacy, results(jobs, (job) => job.kind === "hero", 2), { now: NOW });
    noMix(one, `${page} 다시 만들기 대표만 성공`);
    /* 그 뒤 또 다시 만들면 숨겼던 카드 자리도 채우고 연다 */
    const again = applyAiPhotos(one, results(jobsFor(one), () => true, 3), { now: NOW });
    for (const id of aiCardSlots(page)) { assert.ok(isAi(again.pageData!.brainwave!.images[id]), `${page} ${id}`); assert.ok(!again.pageData!.brainwave!.hidden.includes(id)); }
    noMix(again, `${page} 숨긴 뒤 다시 만들기`);
    const third = applyAiPhotos(failed, results(jobsFor(failed), () => true, 3), { now: NOW });
    for (const id of aiCardSlots(page)) { assert.ok(isAi(third.pageData!.brainwave!.images[id]), `${page} ${id}`); assert.ok(!third.pageData!.brainwave!.hidden.includes(id)); }
    noMix(third, `${page} 세 번째`);
  }
});

rule("⑥ 글 다시 채우기 · 시안 고르기(디자인 바꾸기)를 지나도 고정 사진이 섞여 보이지 않는다", () => {
  for (const page of AI_PAGES) {
    const draft = filled(page);
    const made = applyAiPhotos(draft, results(jobsFor(draft), (job) => job.kind === "hero" || job.id === aiCardSlots(page)[0]), { now: NOW });
    const refill = applyHomepageCopy(made, cleanPhotoPlan(normalizeHomepageCopy({ ...RAW_COPY, tagline: "새로 쓴 한 줄 소개", photos: PHOTOS }, { photos: true })!, SHOP), { ...FILL, now: NOW });
    assert.ok(aiShown(refill).length >= 1);
    noMix(refill, `${page} 글 다시 채우기`);
    for (const next of AI_PAGES.filter((id) => id !== page)) {
      const switched = draftForOption(made, { page: next, theme: undefined });
      if (aiShown(switched).length) noMix(switched, `${page} → ${next} 시안`);
      landingDraftSchema.parse(switched);
    }
  }
  /* AI 사진이 없는 초안의 시안은 예전 그대로(고정 사진이 보인다) */
  const plain = draftForOption(filled("0-2226"), { page: "1-2226", theme: undefined });
  assert.ok(stockShown(plain).length >= 2);
});

rule("⑦ 첫 AI 사진 전에 편집기에서 고른 추천 사진 — AI 사진이 모두 성공해도, 그 뒤 어느 길을 지나도 보인다", () => {
  let slotsSeen = 0, moved = 0;
  for (const page of AI_PAGES) {
    const slots = PHOTO_SLOTS[page];
    const base = filled(page);
    const ids = [slots.band, slots.closing].filter((id): id is string => Boolean(id));
    slotsSeen += ids.length;
    /* 지금 깔린 것과 같은 추천 사진을 고른 경우(기록으로만 가를 수 있다) · 다른 추천 사진을 고른 경우 */
    const same = Object.fromEntries(ids.map((id) => [id, base.pageData!.brainwave!.images[id]]));
    const other = Object.fromEntries(ids.map((id, index) => [id, otherThan(autoLaid(page, id), index ? [otherThan(autoLaid(page, ids[0]))] : [])]));
    for (const [kind, picks] of [["같은 사진", same], ["다른 사진", other]] as const) {
      for (const [id, url] of Object.entries(picks)) assert.ok(stock(url), `${page} ${id}: 추천 사진은 고정 사진이다`);
      const owned = editorPick(base, picks);
      keeps(owned, picks, `${page} ${kind} 고른 직후`);
      assert.ok(!jobsFor(owned).some((job) => job.id in picks), `${page} ${kind}: 사장님이 고른 자리는 만들지 않는다`);
      const first = applyAiPhotos(owned, results(jobsFor(owned)), { now: NOW });
      assert.ok(aiShown(first).length >= 1, `${page}: AI 사진이 보인다`);
      keeps(first, picks, `${page} ${kind} 첫 AI 사진 모두 성공`);
      keeps(applyAiPhotos(owned, results(jobsFor(owned), (job) => job.kind === "hero"), { now: NOW }), picks, `${page} ${kind} 첫 AI 사진 대표만 성공`);
      for (const [label, out] of journeys(first, picks)) keeps(out, picks, `${page} ${kind} · ${label}`);
      moved += afterDesignSwitch(first, picks, `${page} ${kind}`);
    }
  }
  assert.equal(slotsSeen, 9, "다섯 디자인의 띠 · 마무리 자리 9곳");
  assert.ok(moved >= 9, `디자인을 바꿔 옮겨 간 자리도 보았다(${moved})`);
});

rule("⑧ AI 사진을 추천 사진으로 바꾼 자리 — 다시 만들기(성공 · 그 자리만 실패 · 전부 실패) · 글 다시 채우기 뒤에도 보인다", () => {
  for (const page of AI_PAGES) {
    const base = filled(page);
    const all = applyAiPhotos(base, results(jobsFor(base)), { now: NOW });
    noMix(all, `${page} 모두 성공`);
    /* 첫 카드 자리(카드 사진을 만들지 않는 갤러리형은 대표 자리) */
    const id = aiCardSlots(page)[0] ?? PHOTO_SLOTS[page].hero;
    assert.ok(isAi(all.pageData!.brainwave!.images[id]), `${page} ${id}: AI 사진 자리`);
    /* 그 자리에 저절로 깔리던 바로 그 추천 사진(기록으로만 가를 수 있다) · 다른 추천 사진 */
    for (const url of [autoLaid(page, id)!, otherThan(autoLaid(page, id))]) {
      const picks = { [id]: url };
      const swapped = editorPick(all, picks);
      keeps(swapped, picks, `${page} AI 사진을 추천 사진으로`);
      for (const [label, out] of journeys(swapped, picks)) keeps(out, picks, `${page} AI 사진을 추천 사진으로 · ${label}`);
      afterDesignSwitch(swapped, picks, `${page} AI 사진을 추천 사진으로`);
    }
  }
});

rule("⑨ 기록이 없는 예전 초안 — 그 자리에 저절로 깔리는 값과 다른 고정 사진은 사장님 것 · 사장님 사진 기록은 한도 안에서만 저장된다", () => {
  for (const page of AI_PAGES) {
    const slots = PHOTO_SLOTS[page];
    const base = filled(page);
    const bw = base.pageData!.brainwave!;
    const ids = [slots.band, slots.closing].filter((id): id is string => Boolean(id));
    const picks = Object.fromEntries(ids.map((id) => [id, otherThan(autoLaid(page, id))]));
    /* 기록(ownerPhotos) 없이 값만 바뀌어 있다 — 이 규칙 전에 편집기에서 고르고 저장한 초안 */
    const old = landingDraftSchema.parse({ ...base, pageData: { ...base.pageData!, brainwave: { ...bw, images: { ...bw.images, ...picks } } } });
    assert.equal(old.pageData!.ownerPhotos, undefined);
    const first = applyAiPhotos(old, [...results(jobsFor(old)), ...ids.map((id) => ({ id, ok: true, url: AI(id) }))], { now: NOW });
    keeps(first, picks, `${page} 기록 없는 초안 · 첫 AI 사진`);
    for (const [label, out] of journeys(first, picks)) keeps(out, picks, `${page} 기록 없는 초안 · ${label}`);
    /* 저절로 깔린 값 그대로인 자리는 사장님 것이 아니다(②와 같은 값) */
    noMix(applyAiPhotos(base, results(jobsFor(base)), { now: NOW }), `${page} 저절로 깔린 값`);
  }
  /* 기록은 편집기에서 고른 자리 가운데 지금도 그 사진인 것만 — 되돌리거나 다른 사진을 올리면 빠진다 */
  const base = filled("0-2226");
  const slots = PHOTO_SLOTS["0-2226"];
  const picked = editorPick(base, { [slots.band!]: SUGGESTED[0], [slots.closing!]: SUGGESTED[1] });
  assert.deepEqual(picked.pageData!.ownerPhotos, { [slots.band!]: SUGGESTED[0], [slots.closing!]: SUGGESTED[1] });
  const data = picked.pageData!;
  const reopened = editorOverridesOf(data);
  const replaced = { ...reopened, images: { ...reopened.images, [slots.band!]: OWNER } };
  const at = { page: "0-2226", contentMode: data.brainwave!.contentMode, businessContent: data.businessContent, sourceSnapshot: data.sourceSnapshot };
  assert.deepEqual(editorPageData(data, at, replaced).ownerPhotos, { [slots.closing!]: SUGGESTED[1] }, "다른 사진으로 바뀐 자리는 기록에서 빠진다");
  assert.equal(editorPageData(base.pageData!, at, editorOverridesOf(base.pageData!)).ownerPhotos, undefined, "고른 적이 없으면 칸이 없다");
  /* 저장 모양 — 자리 수 · 주소 길이 한도 */
  const withRecord = (ownerPhotos: Record<string, string>) => ({ ...base, pageData: { ...base.pageData!, ownerPhotos } });
  assert.ok(landingDraftSchema.safeParse(withRecord({ a: SUGGESTED[0] })).success);
  assert.ok(!landingDraftSchema.safeParse(withRecord(Object.fromEntries(Array.from({ length: 201 }, (_, index) => [`s${index}`, SUGGESTED[0]])))).success, "자리 수 한도");
  assert.ok(!landingDraftSchema.safeParse(withRecord({ a: `https://x.example/${"a".repeat(2000)}` })).success, "주소 길이 한도");
  assert.ok(!landingDraftSchema.safeParse(withRecord({ ["k".repeat(81)]: SUGGESTED[0] })).success, "자리 이름 길이 한도");
});

rule("⑪ 카톡 공유 그림 — AI 사진이 보이는 페이지에서는 숨긴 고정 사진(대표 사진 칸)이 아니라 보이는 사진", () => {
  for (const page of AI_PAGES) {
    const draft = filled(page);
    assert.ok(stock(draft.heroImageUrl), `${page}: 글 채우기가 대표 사진 칸에 고정 사진을 넣었다`);
    assert.ok(stock(shareImage(draft)!), `${page}: AI 사진이 없으면 예전 그대로 고정 사진`);
    const jobs = jobsFor(draft);
    assert.ok(isAi(shareImage(applyAiPhotos(draft, results(jobs), { now: NOW }))!), `${page}: 모두 성공 — AI 대표 사진`);
    if (!aiCardSlots(page).length) continue;
    const heroFailed = applyAiPhotos(draft, results(jobs, (job) => job.kind !== "hero"), { now: NOW });
    assert.ok(stock(heroFailed.heroImageUrl), `${page}: 대표 사진 칸에는 고정 사진이 남아 있다`);
    assert.ok(isAi(shareImage(heroFailed)!), `${page}: 대표만 실패 — 공유 그림은 보이는 AI 사진(${bare(shareImage(heroFailed)!)})`);
    /* 사장님이 대표 자리에 고른 추천 사진은 공유 그림으로 쓴다(보이는 사진이다) */
    const hero = PHOTO_SLOTS[page].hero;
    const mine = editorPick(heroFailed, { [hero]: SUGGESTED[1] });
    assert.equal(bare(shareImage(mine)!), bare(SUGGESTED[1]), `${page}: 사장님이 고른 대표 사진`);
  }
});

/* ⑩ 만드는 길(lib/landing/ai-photos-run.ts)을 가짜 엔진 · 가짜 저장으로 돈다 — 실제 AI · 저장소를 부르지 않는다 */
const T0 = "2026-12-24T01:00:00.000Z", T1 = "2026-12-24T01:00:05.000Z";
async function run(draft: LandingDraft, ok: (shape: string, index: number) => boolean) {
  const site: LandingSiteRecord = { id: "site-1", projectId: "project-1", slug: draft.slug, status: "draft", draft, publishedVersion: null, versions: [], customDomain: null, createdAt: T0, updatedAt: T0, metrics: { pageViews: 0, ctaClicks: 0, leads: 0, conversionRate: 0 } };
  const saved: LandingDraft[] = [];
  const removed: string[] = [];
  let called = 0, stored = 0;
  const deps: AiPhotosDeps = {
    engine: { name: "fake", generate: async (request) => (ok(request.shape, called++) ? { ok: true, mime: "image/jpeg", bytes: new Uint8Array([1]) } : { ok: false, message: "실패" }) },
    model: "gemini-nano-banana-3", consented: async () => true, limits: { account: 9, total: 99 },
    reserve: async () => ({ ok: true, used: 1, release: async () => undefined }),
    store: async () => { stored += 1; return { url: `https://files.example.com/ai/run/${stored}.jpg`, path: `run/${stored}.jpg` }; },
    remove: async (paths) => { removed.push(...paths.filter(Boolean)); },
    allowHost: () => true, allowDataUrl: false,
    save: async (next) => { saved.push(next); return { ...site, draft: next, updatedAt: T1 }; },
    record: async () => undefined, concurrency: 1,
  };
  const reply = await runAiPhotos({ userId: "user-1", ownerHash: "owner-1", site, plan, expectedUpdatedAt: T0, mode: "redo" }, deps);
  return { reply, body: reply.body as { site?: LandingSiteRecord; made?: number; failed?: number }, saved, site, called: () => called, removed };
}
async function main() {
  try {
    for (const page of AI_PAGES) {
      const all = applyAiPhotos(filled(page), results(jobsFor(filled(page))), { now: NOW });
      const swapId = aiCardSlots(page)[0] ?? PHOTO_SLOTS[page].hero;
      const starts: Array<[string, LandingDraft]> = [
        ["글만 채운 초안", filled(page)],
        ["예전 규칙으로 저장된 초안(AI 사진 옆에 고정 사진이 보인다)", legacyMixed(page)],
        ["AI 사진이 모두 들어간 초안", all],
        ["AI 사진을 추천 사진으로 바꾼 초안", editorPick(all, { [swapId]: autoLaid(page, swapId)! })],
      ];
      for (const [label, draft] of starts) {
        /* 전부 실패 — 만든 사진 0장: 저장하지 않고, 받은 사이트(같은 updatedAt)를 그대로 돌려준다 */
        const none = await run(draft, () => false);
        assert.ok(none.called() >= 1, `${page} ${label}: AI 를 불렀다`);
        assert.equal(none.reply.status, 200);
        assert.equal(none.body.made, 0, `${page} ${label}: 만든 사진 0장`);
        assert.ok((none.body.failed ?? 0) >= 1);
        assert.equal(none.saved.length, 0, `${page} ${label}: 만든 사진이 0장인데 초안을 저장했다`);
        assert.equal(none.body.site, none.site, `${page} ${label}: 받은 사이트 그대로`);
        assert.equal(none.body.site!.updatedAt, T0);
        /* 한 장이라도 만들면 저장 한 번 — 그 초안에는 고정 사진이 섞여 보이지 않는다(사장님이 고른 것만) */
        const some = await run(draft, (_shape, index) => index === 0);
        assert.equal(some.body.made, 1, `${page} ${label}: 한 장 성공`);
        assert.equal(some.saved.length, 1);
        assert.equal(some.body.site!.updatedAt, T1);
        assert.equal(some.body.site!.draft, some.saved[0]);
        const mine = new Set(Object.values(some.saved[0].pageData!.ownerPhotos ?? {}).map(bare));
        assert.deepEqual(stockShown(some.saved[0]).map(bare).filter((url) => !mine.has(url)), [], `${page} ${label}: 한 장 성공 뒤 고정 사진이 보인다`);
      }
    }
    passed += 1;
  } catch (error) { console.error("FAIL ⑩ 만든 사진이 0장이면 초안이 바뀌지 않고 서버가 저장하지 않는다"); throw error; }
  console.log(`rule-ai-photos-no-stock-mix: ok ${passed}`);
}
void main().catch((error) => { console.error(error); process.exit(1); });
