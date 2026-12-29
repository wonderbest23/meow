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
//   ④ 사장님이 올린 사진 · 편집기에서 다시 고른 고정 사진 · '숨긴 것'에서 되살린 고정 사진은 숨기지도 덮지도 않는다 — 편집기의 실제 길(pickEditorPhoto · reviveEditorHidden → editorPageData)로
//   ⑤ 예전 규칙으로 저장된 초안 — 읽을 때 그대로 읽히고, '사진 다시 만들기'로 한 장이라도 만들면 새 규칙대로(한 장도 못 만들면 아무것도 바뀌지 않는다)
//   ⑥ 글 다시 채우기 · 시안 고르기(디자인 바꾸기)를 지나도 규칙이 지켜진다
// 사장님이 편집기에서 고른 추천(고정) 사진은 어느 길을 지나도 보인다(독립 대조 2026-12-24 가 찾은 넷 — 다섯 디자인에서 값으로):
//   ⑦ 첫 AI 사진 전에 띠 · 마무리 자리에 고른 추천 사진 — AI 사진이 모두 성공해도 보인다
//   ⑧ AI 사진을 추천 사진으로 바꾼 자리 — 다시 만들기(성공 · 그 카드만 실패 · 전부 실패) · 글 다시 채우기 뒤에도 보인다
//   ⑨ 사장님 것 판정은 기록(pageData.ownerPhotos: 자리 → 지금 주소) 하나 — 기록이 없으면 어떤 고정 사진이든 사장님 것이 아니다(짐작하지 않는다)
//   ⑩ 만든 사진이 0장이면 초안이 바뀌지 않고 서버가 저장하지 않는다(화면이 쥔 updatedAt 이 어긋나지 않는다)
//   ⑪ 카톡 공유 그림 — 대표 사진만 실패해도 숨긴 고정 사진이 아니라 보이는 AI 사진
// 짐작을 없앤 뒤의 규칙(두 번째 독립 대조 2026-12-24 가 찾은 넷 — 사진 모음의 전 업종 × 다섯 디자인에서):
//   ⑫ 손 안 댄 초안의 사진 일 = planPhotoJobs 전부 · AI 사진이 한 장이라도 들어가면 공개 화면에 고정 사진 0장(업종 칸으로만 알아보는 가게 — 상호에 업종 낱말 없음)
//   ⑬ 디자인을 바꾸는 길 셋(패널 · 편집기 안 · 시안 고르기) → 사진 만들기: 사진 일이 빠지지 않고 고정 사진이 섞여 보이지 않는다
//   ⑭ 대표만 실패 → 다른 디자인 → 돌아오기 → 사진 다시 만들기: 저절로 깔린 대표 · 띠 · 마무리는 사장님 것이 아니다(낡은 숨김 기록에 속지 않는다)
//   ⑮ '숨긴 것'에서 되살린 사진은 편집기 안 디자인 바꾸기 · 사진 다시 만들기를 지나도 보인다(숨김 기록이 빠져도 틀리지 않는다)
//   ⑯ 편집기의 변경 지문 — 추천 사진을 고른 자리에 내 사진을 올려도 저장본을 다시 연 것과 같다(낡은 고른 사진 기록이 남지 않는다)
// 세 번째 독립 대조(2026-12-24)가 찾은 둘:
//   ⑰ 사장님이 숨긴 사진(AI 사진 · 올린 사진 · 고정 사진)은 디자인을 바꾸는 세 길 × 모든 디자인 쌍을 지나도 공개 화면에 다시 나오지 않는다
//   ⑱ 사장님이 고른 추천 사진은 여섯 장 가운데 무엇이든(업종 대표 사진 포함) 덮이지 않는다 — 대표 아닌 모든 자리 × (AI 없음 · 대표만 실패 · 모두 성공) × (글 다시 채우기 · 사진 다시 만들기 · 디자인 바꾸는 세 길)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AI_PHOTO_LOGO_ID, aiCardSlots, applyAiPhotos, openPhotoJobs, planPhotoJobs, type PhotoJob, type PhotoResult } from "../lib/landing/ai-photos";
import { runAiPhotos, type AiPhotosDeps } from "../lib/landing/ai-photos-run";
import { editorOverridesOf, editorPageData, mergeEditorAsyncPatch, pickEditorPhoto, placeEditorPhoto, reviveEditorHidden, switchEditorDesign, type EditorOverrides } from "../lib/landing/editor-async";
import { landingDraftFingerprint } from "../lib/landing/save-contract";
import { shareImage } from "../lib/landing/share-card";
import { applyHomepageCopy, cleanPhotoPlan, homepageFillPrompt, normalizeHomepageCopy, normalizePhotoPlan, switchHomepageDesign } from "../lib/landing/ai-fill";
import { businessTemplateManifest, createBusinessTemplate } from "../lib/landing/brainwave/business-content";
import { isSectorHeroImage, landingDraftSchema, type LandingDraft, type LandingSiteRecord } from "../lib/landing/domain";
import { landingDraftFromPlan } from "../lib/landing/from-plan";
import { PHOTO_SET_KEYS, PHOTO_SLOTS, applyPhotoSet, photoSetContaining, photoSetFor } from "../lib/landing/photo-library";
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
function filled(page: string, photos: typeof PHOTOS | null = PHOTOS, title = SHOP, fill: typeof FILL = FILL): LandingDraft {
  const base = landingDraftFromPlan({ planTitle: title, business: { industry: fill.industry, description: fill.description }, answers: {} });
  const start: LandingDraft = { ...base, pageData: { ...base.pageData!, brainwave: createBusinessTemplate(base.pageData!.businessContent!, page) } };
  const copy = photos ? cleanPhotoPlan(normalizeHomepageCopy({ ...RAW_COPY, photos }, { photos: true })!, title) : normalizeHomepageCopy(RAW_COPY)!;
  return landingDraftSchema.parse(applyHomepageCopy(start, copy, { ...fill, now: NOW }));
}
const photosOf = (draft: LandingDraft) => (draft.pageData!.aiFill!.copy as { photos?: typeof PHOTOS }).photos;
/** 사진 일 전부(거르기 전) — 계획서 제목은 그 가게 이름 */
const planned = (draft: LandingDraft) => planPhotoJobs(draft, { title: draft.businessName, answers: {} }, photosOf(draft));
const jobsFor = (draft: LandingDraft) => openPhotoJobs(draft, planned(draft));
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


/** 만든 사진이 자리마다 들어가 보인다 — 값 · 숨김 · 공개 화면의 <img> */
function shows(draft: LandingDraft, jobs: PhotoJob[], round: number, label: string) {
  const bw = draft.pageData!.brainwave!;
  const drawn = shown(draft);
  for (const job of jobs.filter((item) => item.id !== AI_PHOTO_LOGO_ID)) {
    assert.equal(bw.images[job.id], AI(job.id, round), `${label} ${job.id}: 만든 사진이 들어가지 않았다`);
    assert.ok(!bw.hidden.includes(job.id), `${label} ${job.id}: 만든 사진 자리가 숨겨져 있다`);
    assert.ok(drawn.includes(AI(job.id, round)), `${label} ${job.id}: 만든 사진이 공개 화면에 없다`);
  }
}

/** 편집기에서 사진을 고르고 저장한 초안 — 편집기가 쓰는 그 함수들로(열 때 editorOverridesOf · 고를 때 pickEditorPhoto · 저장할 때 editorPageData). 숨김을 손으로 풀지 않는다 */
function editorPick(draft: LandingDraft, picks: Record<string, string>): LandingDraft {
  const data = draft.pageData!;
  const bw = data.brainwave!;
  let over = editorOverridesOf(data);
  for (const [id, url] of Object.entries(picks)) over = pickEditorPhoto(over, id, url);
  return landingDraftSchema.parse({ ...draft, pageData: editorPageData(data, { page: bw.page, contentMode: bw.contentMode, businessContent: data.businessContent, sourceSnapshot: data.sourceSnapshot }, over) });
}
const editorAt = (draft: LandingDraft) => { const data = draft.pageData!; const bw = data.brainwave!; return { page: bw.page, contentMode: bw.contentMode, businessContent: data.businessContent, sourceSnapshot: data.sourceSnapshot }; };
/** 편집기에서 무언가를 하고 저장한 초안 — 열 때 editorOverridesOf · 저장할 때 editorPageData(편집기와 같은 함수) */
function editorSave(draft: LandingDraft, act: (over: EditorOverrides) => EditorOverrides, at = editorAt(draft)): LandingDraft {
  return landingDraftSchema.parse({ ...draft, pageData: editorPageData(draft.pageData!, at, act(editorOverridesOf(draft.pageData!))) });
}
/** 편집기 '숨긴 것' 판에서 되살리고 저장 — 편집기의 그 함수(reviveEditorHidden: 하나씩 · 모두) */
const editorRevive = (draft: LandingDraft, ids: string[]) => editorSave(draft, (over) => reviveEditorHidden(over, ids));
/*
 * 디자인을 바꾸는 길 셋 — 화면이 부르는 그 함수로.
 *   디자인 바꾸기 함수(lib/landing/ai-fill.ts)              switchHomepageDesign — 업종 · 업종 코드를 넘기지 않는다. 시안 고르기가 부른다(패널의 디자인 고르기는 2026-12-28 없앴다 — 디자인은 편집기 안에서만)
 *   편집기 안(components/brainwave-editor.tsx changePage)   switchEditorDesign → 저장(editorPageData)
 *   시안 고르기(app/plan/homepage/HomepagePickThree.tsx)    draftForOption
 */
const panelSwitch = (draft: LandingDraft, page: string): LandingDraft => {
  const businessContent = { businessName: draft.businessName.trim() || "내 사업", offer: draft.offerTitle, description: draft.offerDescription, customer: draft.pageData?.businessContent?.customer ?? "", price: draft.priceLabel, cta: draft.ctaLabel, image: draft.heroImageUrl };
  return landingDraftSchema.parse(switchHomepageDesign({ ...draft, pageData: { ...draft.pageData!, businessContent } }, page, () => createBusinessTemplate(businessContent, page)));
};
const editorSwitch = (draft: LandingDraft, page: string): LandingDraft => {
  const at = editorAt(draft);
  const source = at.businessContent!;
  return editorSave(draft, (over) => switchEditorDesign(draft.pageData!, at, over, page, source), { ...at, page, contentMode: "business", businessContent: source, sourceSnapshot: undefined });
};
const optionSwitch = (draft: LandingDraft, page: string): LandingDraft => landingDraftSchema.parse(draftForOption(draft, { page, theme: undefined }));
const SWITCHES: Array<[string, (draft: LandingDraft, page: string) => LandingDraft]> = [["함수", panelSwitch], ["편집기 안", editorSwitch], ["시안 고르기", optionSwitch]];

/*
 * 사진 모음의 전 업종 — 업종 칸(업종 코드 이름)으로만 알아보는 가게. 상호 · 상품 · 설명에는 업종 낱말이 없다(운영에서 흔하다: "루나" · "달빛상회").
 * 청소 모음은 대표 사진이 수리 모음의 마무리 사진과 같은 사진이다(모음 전체에서 겹치는 유일한 사진) — 세탁 · 이사 · 정리수납도 같은 모음이라 따로 넣는다.
 */
const PLAIN_SHOP = "루나";
const PLAIN_FILL = (type: string) => ({ businessType: type, description: "정성껏 준비해 드려요", industry: type });
const SECTOR_SHOPS: Array<[key: string, type: string]> = [
  ["bakery", "제과점업"], ["cafe", "커피 전문점"], ["food", "한식 일반 음식점업"], ["banchan", "조리 반찬류 소매업"], ["flower", "꽃 소매업"], ["pet", "애견 미용업"], ["medical", "치과 의원"],
  ["beauty", "두발 미용업"], ["fitness", "필라테스 시설 운영업"], ["education", "보습 학원"], ["interior", "인테리어 디자인업"], ["repair", "배관 설비 공사업"],
  ["cleaning", "건물 청소업"], ["cleaning", "세탁업"], ["cleaning", "포장 이사업"], ["cleaning", "정리수납 서비스업"],
  ["auto", "자동차 정비업"], ["photo", "사진 촬영업"], ["stay", "펜션 숙박업"], ["office", "세무 대리업"],
];
/** 의료 업종은 사진을 만들지 않는다 — 상호로 알아본다(planPhotoJobs 의 넓은 판정) */
const sectorDraft = (key: string, type: string, page: string) => filled(page, PHOTOS, key === "medical" ? "루나치과의원" : PLAIN_SHOP, PLAIN_FILL(type));
const MAKING_SHOPS = SECTOR_SHOPS.filter(([key]) => key !== "medical");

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
    const jobs = planned(draft);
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
    const jobs = planned(switched);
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
    const back1 = { [pick]: madeBw.images[pick] };
    const revived = editorRevive(made, [pick]);
    keeps(revived, back1, `${page} 되살린 직후`);
    assert.ok(!jobsFor(revived).some((job) => job.id === pick), `${page}: 되살린 자리는 다시 만들지 않는다`);
    const redo = applyAiPhotos(revived, [...results(jobsFor(revived), () => true, 2), { id: pick, ok: true, url: AI(pick, 2) }], { now: NOW });
    keeps(redo, back1, `${page} 되살린 자리`);
    for (const [label, out] of journeys(revived, back1)) keeps(out, back1, `${page} 되살린 자리 · ${label}`);
    /* 모두 되살리기 — 규칙이 숨긴 자리를 전부 연다: 전부 사장님 것이 되어 다시 만들어도 그대로 */
    const allIds = hiddenStock.filter((id) => madeBw.hidden.includes(id));
    const everything = Object.fromEntries(allIds.map((id) => [id, madeBw.images[id]]));
    const revivedAll = editorRevive(made, allIds);
    const redoAll = applyAiPhotos(revivedAll, [...results(planned(revivedAll), () => true, 2), ...allIds.map((id) => ({ id, ok: true, url: AI(id, 2) }))], { now: NOW });
    for (const [label, out] of [["모두 되살린 직후", revivedAll], ["모두 되살린 뒤 다시 만들기", redoAll]] as const) {
      assert.deepEqual(out.pageData!.ownerPhotos, everything, `${page} ${label}: 되살린 자리를 모두 사장님 것으로 적는다`);
      for (const [id, url] of Object.entries(everything)) {
        assert.equal(out.pageData!.brainwave!.images[id], url, `${page} ${label} ${id}: 덮었다`);
        assert.ok(!out.pageData!.brainwave!.hidden.includes(id), `${page} ${label} ${id}: 다시 숨겼다`);
      }
      /* 사진 자리 표의 자리(카드 · 띠 · 마무리)는 화면에 그려진다 — 되살린 사진이 보인다(표 밖의 자리는 템플릿이 첫 화면 사진을 복사해 둔 곳이라 그려지지 않는 것도 있다) */
      const drawn = shown(out).map(bare);
      for (const id of [...slots.cards, slots.band, slots.closing]) if (id && id in everything) assert.ok(drawn.includes(bare(everything[id])), `${page} ${label} ${id}: 되살린 사진이 공개 화면에 없다`);
    }
    /* 손으로 숨김만 푼 초안(기록 없음)은 사장님 것으로 짐작하지 않는다 — 다시 만들면 규칙대로 */
    const bareOpen: LandingDraft = { ...made, pageData: { ...made.pageData!, brainwave: { ...madeBw, hidden: madeBw.hidden.filter((id) => id !== pick) } } };
    assert.deepEqual(jobsFor(bareOpen), planned(bareOpen), `${page}: 기록 없이 보이는 고정 사진 자리는 만들 자리다`);
    noMix(applyAiPhotos(bareOpen, results(jobsFor(bareOpen), () => true, 2), { now: NOW }), `${page} 기록 없이 숨김만 풀린 초안`);
  }
  /* 편집기는 사진을 고르는 길이 하나다 — 추천 사진(usePhoto) · 올린 사진(mergeEditorAsyncPatch · 충돌에서 새 사진 쓰기) 모두 placeEditorPhoto 를 지나 숨김이 풀린다 */
  const editor = readFileSync(join(process.cwd(), "components", "brainwave-editor.tsx"), "utf8");
  assert.ok(editor.includes("commit(pickEditorPhoto(overRef.current, id, url))"), "usePhoto 는 pickEditorPhoto 를 지난다");
  assert.ok(!/images: \{ \.\.\.overRef\.current\.images, \[id\]: url \}/.test(editor), "편집기가 사진 값을 직접 바꾸지 않는다");
  assert.equal(editor.split("persistence.save(").length, editor.split("persistence.save(editorPageData(").length, "편집기의 모든 저장은 editorPageData 를 지난다");
  assert.ok(editor.includes("useState<Over>(editorOverridesOf(data))"), "편집기는 editorOverridesOf 로 연다");
  /* 숨김을 푸는 길(하나씩 · 모두)과 디자인 바꾸기는 lib 의 한 함수를 지난다 — 편집기가 숨김 목록을 직접 걸러 풀지 않는다 */
  assert.ok(editor.includes("commit(reviveEditorHidden(over, [id]))"), "되살리기는 reviveEditorHidden 을 지난다");
  assert.ok(editor.includes("commit(reviveEditorHidden(over, userHidden))"), "모두 되살리기는 reviveEditorHidden 을 지난다");
  assert.ok(!/hidden: over\.hidden\.filter/.test(editor), "편집기가 숨김을 직접 풀지 않는다");
  assert.ok(editor.includes("switchEditorDesign(data, "), "편집기 안 디자인 바꾸기는 switchEditorDesign 을 지난다");
  assert.ok(!editor.includes("carryCopyToDesign"), "편집기가 글만 옮기는 옛 길을 직접 부르지 않는다");
  const panel = readFileSync(join(process.cwd(), "components", "homepage-kit-panel.tsx"), "utf8");
  assert.ok(!/switchHomepageDesign|createBusinessTemplate|withTheme/.test(panel), "패널은 디자인 · 색을 직접 바꾸지 않는다(편집기 한 곳)");
  assert.ok(readFileSync(join(process.cwd(), "lib", "landing", "pick-three.ts"), "utf8").includes("switchHomepageDesign(base, option.page, () => createBusinessTemplate(businessContent, option.page))"), "시안 고르기는 switchHomepageDesign 을 지난다");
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

rule("⑨ 사장님 것 판정은 기록 하나 — 기록이 없으면 저절로 깔리는 값과 다른 고정 사진이어도 사장님 것이 아니다 · 기록은 한도 안에서만 저장된다", () => {
  for (const page of AI_PAGES) {
    const slots = PHOTO_SLOTS[page];
    const base = filled(page);
    const bw = base.pageData!.brainwave!;
    const ids = [slots.band, slots.closing].filter((id): id is string => Boolean(id));
    const picks = Object.fromEntries(ids.map((id) => [id, otherThan(autoLaid(page, id))]));
    /* 기록(ownerPhotos) 없이 값만 다르다 — 짐작하지 않는다: 사진 일은 전부, AI 사진이 들어가면 고정 사진 0장 */
    const unrecorded = landingDraftSchema.parse({ ...base, pageData: { ...base.pageData!, brainwave: { ...bw, images: { ...bw.images, ...picks, [slots.cards[0]]: otherThan(autoLaid(page, slots.cards[0])) } } } });
    assert.equal(unrecorded.pageData!.ownerPhotos, undefined);
    assert.deepEqual(jobsFor(unrecorded), planned(unrecorded), `${page}: 기록 없는 초안의 사진 일은 전부`);
    noMix(applyAiPhotos(unrecorded, results(jobsFor(unrecorded)), { now: NOW }), `${page} 기록 없는 초안`);
    /* 같은 값에 기록이 있으면 사장님 것(편집기에서 골랐다) */
    const recorded = editorPick(base, picks);
    keeps(applyAiPhotos(recorded, [...results(planned(recorded)), ...ids.map((id) => ({ id, ok: true, url: AI(id) }))], { now: NOW }), picks, `${page} 기록 있는 초안`);
    /* 기록의 주소가 지금 주소와 다르면(낡은 기록) 사장님 것이 아니다 */
    const stale = landingDraftSchema.parse({ ...base, pageData: { ...base.pageData!, ownerPhotos: Object.fromEntries(ids.map((id) => [id, OWNER])) } });
    noMix(applyAiPhotos(stale, results(jobsFor(stale)), { now: NOW }), `${page} 낡은 기록`);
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

rule("⑫ 사진 모음의 전 업종 × 다섯 디자인 — 손 안 댄 초안의 사진 일은 planPhotoJobs 전부 · AI 사진이 한 장이라도 들어가면 고정 사진 0장", () => {
  assert.deepEqual([...new Set(SECTOR_SHOPS.map(([key]) => key))].sort(), [...PHOTO_SET_KEYS].sort(), "사진 모음의 모든 업종을 본다");
  let seen = 0;
  for (const [key, type] of SECTOR_SHOPS) {
    /* 업종 칸으로만 알아본다 — 상호 · 상품 · 설명으로는 못 알아본다 */
    assert.equal(photoSetFor(type)?.key, key, `${type} → ${key}`);
    for (const page of AI_PAGES) {
      const label = `${key}(${type}) ${page}`;
      const draft = sectorDraft(key, type, page);
      const content = draft.pageData!.businessContent!;
      if (key !== "medical") assert.equal(photoSetFor(`${content.businessName} ${content.offer} ${content.description} ${draft.offerTitle} ${draft.offerDescription}`), null, `${label}: 상호 · 상품 · 설명에는 업종 낱말이 없다`);
      /* 그 업종의 사진 한 벌이 깔렸고, 깔린 사진으로 그 모음을 되찾는다(겹치는 사진 한 장에 다른 업종으로 읽히지 않는다) */
      const bw = draft.pageData!.brainwave!;
      assert.equal(photoSetContaining(Object.values(bw.images))?.key, key, `${label}: 깔린 사진의 모음`);
      assert.ok(stockShown(draft).length >= 2, `${label}: 고정 사진이 보인다`);
      const all = planned(draft);
      if (key === "medical") { assert.deepEqual(all, [], `${label}: 의료 업종은 만들지 않는다`); seen += 1; continue; }
      /* 손 안 댄 초안 — 사진 일은 대표 + 카드 자리 + 로고 전부 */
      assert.deepEqual(all.map((job) => job.id), [PHOTO_SLOTS[page].hero, ...aiCardSlots(page), AI_PHOTO_LOGO_ID], `${label}: 사진 일 계획`);
      assert.deepEqual(jobsFor(draft), all, `${label}: 손 안 댄 초안인데 사진 일이 빠졌다`);
      const cases: Array<[string, (job: PhotoJob, index: number) => boolean]> = [["모두 성공", () => true], ["대표만 성공", (job) => job.kind === "hero"], ["한 장 걸러 실패", (_job, index) => index % 2 === 0]];
      if (aiCardSlots(page).length) cases.push(["대표 실패", (job) => job.kind !== "hero"]);
      for (const [name, ok] of cases) {
        const out = applyAiPhotos(draft, results(all, ok), { now: NOW });
        assert.equal(aiShown(out).length, all.filter((job, index) => job.id !== AI_PHOTO_LOGO_ID && ok(job, index)).length, `${label} ${name}: 만든 사진이 모두 보인다`);
        noMix(out, `${label} ${name}`);
        landingDraftSchema.parse(out);
        /* 그 뒤 다시 만들기 — 사진 일은 여전히 전부(숨긴 고정 사진 자리부터 채운다) */
        assert.deepEqual(jobsFor(out), planned(out), `${label} ${name}: 다시 만들 때 사진 일이 빠졌다`);
      }
      seen += 1;
    }
  }
  assert.equal(seen, SECTOR_SHOPS.length * AI_PAGES.length);
  /* 독립 대조가 main 과 나란히 돌려 찾은 가게 그대로(상호에 업종 낱말이 있는 청소 · 세탁 · 정리수납) — 사장님 조작 0번에 대표 사진 일이 빠졌다 */
  for (const [name, type, page] of [["반짝클린 입주 청소", "건물 청소업", "0-290"], ["하얀세탁소", "세탁업", "0-2226"], ["정리의집", "정리수납 서비스업", "0-290"]] as const) {
    const draft = filled(page, PHOTOS, name, PLAIN_FILL(type));
    assert.equal(photoSetContaining(Object.values(draft.pageData!.brainwave!.images))?.key, "cleaning", `${name}: 청소 모음`);
    assert.deepEqual(jobsFor(draft).map((job) => job.id), [PHOTO_SLOTS[page].hero, ...aiCardSlots(page), AI_PHOTO_LOGO_ID], `${name} ${page}: 대표 + 카드 + 로고`);
    const out = applyAiPhotos(draft, results(jobsFor(draft)), { now: NOW });
    shows(out, planned(draft), 1, `${name} ${page}`);
    noMix(out, `${name} ${page}`);
  }
  /* 사진 모음마다 제 사진으로 제 모음을 되찾는다 */
  for (const [key, type] of SECTOR_SHOPS) {
    const set = photoSetFor(type)!;
    assert.equal(photoSetContaining([set.hero, ...set.cards, set.band, set.closing])?.key, key, `${key}: 한 벌 전체`);
    for (const page of AI_PAGES) assert.equal(photoSetContaining(Object.values(applyPhotoSet({}, page, set)))?.key, key, `${key} ${page}: 깔린 한 벌`);
  }
});

rule("⑬ 디자인을 바꾸는 길 셋(패널 · 편집기 안 · 시안 고르기) → 사진 만들기 — 전 업종 × 다섯 디자인에서 사진 일이 빠지지 않고 고정 사진이 섞이지 않는다", () => {
  let seen = 0;
  for (const [key, type] of MAKING_SHOPS) {
    for (const page of AI_PAGES) {
      const start = sectorDraft(key, type, page);
      const next = AI_PAGES[(AI_PAGES.indexOf(page) + 1 + (seen % (AI_PAGES.length - 1))) % AI_PAGES.length];
      assert.notEqual(next, page);
      for (const [way, change] of SWITCHES) {
        const label = `${key}(${type}) ${page} → ${next} ${way}`;
        /* 사진을 만들기 전에 디자인을 바꾼다 → 사진 만들기: 사진 일 전부 · 모두 들어가고 · 고정 사진 0장 */
        const switched = change(start, next);
        assert.equal(switched.pageData!.brainwave!.page, next);
        const all = planned(switched);
        assert.deepEqual(all.map((job) => job.id), [PHOTO_SLOTS[next].hero, ...aiCardSlots(next), AI_PHOTO_LOGO_ID], `${label}: 사진 일 계획`);
        assert.deepEqual(jobsFor(switched), all, `${label}: 디자인을 바꾼 뒤 사진 일이 빠졌다`);
        const made = applyAiPhotos(switched, results(all), { now: NOW });
        shows(made, all, 1, `${label} → 사진 만들기`);
        noMix(made, `${label} → 사진 만들기`);
        /* 사진을 만든 뒤(대표만 성공) 디자인을 바꾼다 → 다시 만들기 */
        const first = applyAiPhotos(start, results(planned(start), (job) => job.kind === "hero" || job.id === AI_PHOTO_LOGO_ID), { now: NOW });
        const moved = change(first, next);
        if (aiShown(moved).length) noMix(moved, `${label}(AI 대표 사진을 들고)`);
        assert.deepEqual(jobsFor(moved), planned(moved), `${label}(AI 대표 사진을 들고): 사진 일이 빠졌다`);
        const redo = applyAiPhotos(moved, results(jobsFor(moved), () => true, 2), { now: NOW });
        shows(redo, planned(moved), 2, `${label}(AI 대표 사진을 들고) → 다시 만들기`);
        noMix(redo, `${label}(AI 대표 사진을 들고) → 다시 만들기`);
        seen += 1;
      }
    }
  }
  assert.equal(seen, MAKING_SHOPS.length * AI_PAGES.length * SWITCHES.length);
});

rule("⑭ 대표만 실패 → 다른 디자인 → 돌아오기 → 사진 다시 만들기 — 저절로 깔린 대표 · 띠 · 마무리는 사장님 것이 아니다(세 길 모두)", () => {
  for (const [key, type] of [["beauty", "두발 미용업"], ["cleaning", "건물 청소업"], ["pet", "애견 미용업"]] as const) {
    for (const page of AI_PAGES.filter((id) => aiCardSlots(id).length)) {
      const start = sectorDraft(key, type, page);
      /* 대표만 실패 — 대표 자리의 고정 사진은 숨는다 */
      const first = applyAiPhotos(start, results(planned(start), (job) => job.kind !== "hero"), { now: NOW });
      assert.ok(first.pageData!.aiPhotos!.stockHidden!.includes(PHOTO_SLOTS[page].hero), `${page}: 대표 자리를 숨겼다`);
      for (const away of AI_PAGES.filter((id) => id !== page)) {
        for (const [way, change] of SWITCHES) {
          const label = `${key} ${page} → ${away} → ${page} ${way}`;
          const there = change(first, away);
          if (aiShown(there).length) noMix(there, `${label} 가는 길`);
          const back = change(there, page);
          if (aiShown(back).length) noMix(back, `${label} 돌아온 뒤`);
          assert.equal(back.pageData!.ownerPhotos, undefined, `${label}: 사장님이 고른 적이 없다`);
          /* 숨김 기록은 지금 디자인의 숨겨진 고정 사진 자리만 */
          const bw = back.pageData!.brainwave!;
          for (const id of back.pageData!.aiPhotos?.stockHidden ?? []) assert.ok(id in bw.images && bw.hidden.includes(id) && stock(bw.images[id]), `${label}: 숨김 기록 ${id}`);
          assert.deepEqual(jobsFor(back), planned(back), `${label}: 다시 만들 때 사진 일이 빠졌다(대표 포함)`);
          const redo = applyAiPhotos(back, results(jobsFor(back), () => true, 2), { now: NOW });
          assert.ok(isAi(redo.pageData!.brainwave!.images[PHOTO_SLOTS[page].hero]) && !redo.pageData!.brainwave!.hidden.includes(PHOTO_SLOTS[page].hero), `${label}: 대표 사진을 만들어 연다`);
          shows(redo, planned(back), 2, `${label} → 다시 만들기`);
          noMix(redo, `${label} → 다시 만들기`);
        }
      }
    }
  }
});

rule("⑮ '숨긴 것'에서 되살린 사진 — 편집기 안 디자인 바꾸기 · 사진 다시 만들기를 지나도 보인다(숨김 기록이 낡거나 빠져도)", () => {
  let moved = 0;
  for (const page of AI_PAGES) {
    const slots = PHOTO_SLOTS[page];
    const base = filled(page);
    const made = applyAiPhotos(base, results(jobsFor(base), (job) => job.kind === "hero" || job.id === AI_PHOTO_LOGO_ID), { now: NOW });
    const id = [slots.band, slots.closing].find((item): item is string => Boolean(item && made.pageData!.brainwave!.hidden.includes(item)))!;
    assert.ok(id, `${page}: 숨긴 띠 · 마무리 자리`);
    const mine = { [id]: made.pageData!.brainwave!.images[id] };
    const revived = editorRevive(made, [id]);
    assert.deepEqual(revived.pageData!.ownerPhotos, mine, `${page}: 되살린 자리를 사장님 것으로 적는다`);
    keeps(revived, mine, `${page} 되살린 직후`);
    /* 숨김 기록이 빠지거나 낡아도(옛 자리 이름 · 지금 보이는 자리) 판정은 같다 */
    const { stockHidden: _dropped, ...record } = revived.pageData!.aiPhotos!;
    void _dropped;
    for (const [name, aiPhotos] of [["숨김 기록 빠짐", record], ["숨김 기록 낡음", { ...record, stockHidden: [id, "0:0/없는 자리"] }]] as const) {
      const odd = landingDraftSchema.parse({ ...revived, pageData: { ...revived.pageData!, aiPhotos } });
      keeps(applyAiPhotos(odd, [...results(planned(odd), () => true, 2), { id, ok: true, url: AI(id, 2) }], { now: NOW }), mine, `${page} ${name} · 다시 만들기`);
    }
    /* 디자인을 바꾸는 세 길 — 같은 역할 자리가 있으면 거기서도 사장님 것 · 다시 만들어도 그대로 */
    const role = id === slots.band ? "band" : "closing";
    for (const next of AI_PAGES.filter((item) => item !== page)) {
      const target = PHOTO_SLOTS[next][role];
      for (const [way, change] of SWITCHES) {
        const label = `${page} 되살린 ${role} → ${next} ${way}`;
        const switched = change(revived, next);
        const carried: Record<string, string> = target ? { [target]: mine[id] } : {};
        assert.deepEqual(switched.pageData!.ownerPhotos, target ? carried : undefined, `${label}: 사장님 사진 기록은 새 자리 이름으로(옮길 자리가 없으면 없다)`);
        keeps(switched, carried, label);
        const redo = applyAiPhotos(switched, [...results(planned(switched), () => true, 3), ...Object.keys(carried).map((item) => ({ id: item, ok: true, url: AI(item, 3) }))], { now: NOW });
        keeps(redo, carried, `${label} → 다시 만들기`);
        if (target) moved += 1;
        /* 돌아와도 사장님 것 */
        if (target) keeps(applyAiPhotos(change(switched, page), results(planned(change(switched, page)), () => true, 4), { now: NOW }), mine, `${label} → 돌아와서 다시 만들기`);
      }
    }
  }
  assert.ok(moved >= 20, `옮겨 간 자리를 보았다(${moved})`);
});

rule("⑯ 편집기의 변경 지문 — 사진 자리에 무엇을 해도 저장본을 다시 연 것과 같다(낡은 고른 사진 기록이 남지 않는다)", () => {
  for (const page of AI_PAGES) {
    const slots = PHOTO_SLOTS[page];
    const base = filled(page);
    const at = editorAt(base);
    const id = slots.band ?? slots.closing ?? slots.hero;
    const opened = editorOverridesOf(base.pageData!);
    const picked = pickEditorPhoto(opened, id, otherThan(autoLaid(page, id)));
    const sequences: Array<[string, EditorOverrides]> = [
      ["추천 사진 고르기", picked],
      ["추천 사진 → 내 사진 올리기", mergeEditorAsyncPatch(picked, 1, { session: 1, kind: "images", before: { [id]: picked.images[id] }, changes: { [id]: OWNER } }).state],
      ["추천 사진 → 충돌에서 새 사진 쓰기", placeEditorPhoto(picked, id, OWNER)],
      ["추천 사진 → 다른 추천 사진", pickEditorPhoto(picked, id, SUGGESTED[0])],
      ["추천 사진 둘 → 하나만 내 사진으로", placeEditorPhoto(pickEditorPhoto(picked, slots.hero, SUGGESTED[1]), slots.hero, OWNER)],
    ];
    for (const [name, over] of sequences) {
      const saved = editorPageData(base.pageData!, at, over);
      landingDraftSchema.parse({ ...base, pageData: saved });
      assert.equal(landingDraftFingerprint({ page, ...over }), landingDraftFingerprint({ page, ...editorOverridesOf(saved) }), `${page} ${name}: 편집기 안의 모습이 저장본과 다르다`);
      for (const [slot, url] of Object.entries(over.picked ?? {})) assert.equal(over.images[slot], url, `${page} ${name}: 고른 사진 기록 ${slot} 이 지금 사진과 다르다`);
    }
    /* 내 사진을 올린 자리는 추천 사진 기록이 없다 */
    assert.equal(sequences[1][1].picked?.[id], undefined, `${page}: 올린 자리에 낡은 고른 사진 기록`);
    assert.equal(editorPageData(base.pageData!, at, sequences[1][1]).ownerPhotos, undefined);
    /* 저장된 기록이 낡았어도(지금 사진과 다른 주소) 편집기는 그것을 들고 열지 않는다 */
    assert.equal(editorOverridesOf({ ...base.pageData!, ownerPhotos: { [id]: OWNER } }).picked, undefined, `${page}: 낡은 기록을 들고 열었다`);
  }
});

/** 편집기에서 사진 칸을 숨기고 저장 — 편집기의 숨기기(components/brainwave-editor.tsx: hidden 에 그 자리를 더한다)와 같은 값 */
const editorHide = (draft: LandingDraft, id: string) => editorSave(draft, (over) => ({ ...over, hidden: [...over.hidden, id] }));
/** 같은 역할의 새 자리(첫 화면 · 카드 차례대로 · 띠 · 마무리) — 없으면 undefined */
function sameRole(page: string, id: string, next: string): string | undefined {
  const from = PHOTO_SLOTS[page], to = PHOTO_SLOTS[next];
  return id === from.hero ? to.hero : id === from.band ? to.band : id === from.closing ? to.closing : from.cards.includes(id) ? to.cards[from.cards.indexOf(id)] : undefined;
}

rule("⑰ 사장님이 숨긴 사진 — 디자인을 바꾸는 세 길 × 모든 디자인 쌍을 지나도 공개 화면에 다시 나오지 않는다(AI 사진 · 올린 사진 · 고정 사진)", () => {
  let seen = 0;
  const kinds = new Set<string>();
  const stillDrawn: string[] = [];
  for (const page of AI_PAGES) {
    const slots = PHOTO_SLOTS[page];
    const base = sectorDraft("beauty", "두발 미용업", page);
    const made = applyAiPhotos(base, results(planned(base)), { now: NOW });
    const upload = (draft: LandingDraft, id: string, n: number): LandingDraft => {
      const bw = draft.pageData!.brainwave!;
      return landingDraftSchema.parse({ ...draft, pageData: { ...draft.pageData!, brainwave: { ...bw, images: { ...bw.images, [id]: `${OWNER}?hide=${n}` }, hidden: bw.hidden.filter((item) => item !== id) } } });
    };
    /* [무엇을 숨겼나, 숨기기 전 초안(그 사진이 보인다), 숨긴 자리] */
    const cases: Array<[string, LandingDraft, string]> = [];
    const second = slots.cards[1];
    /* AI 사진 — 둘째 카드(독립 대조가 재현한 자리). 카드 사진을 만들지 않는 디자인(갤러리형)은 AI 카드가 없다 */
    if (aiCardSlots(page).includes(second)) cases.push(["AI 사진", made, second]);
    /* 대표 자리 — 새 템플릿이 첫 화면 사진을 복사해 두는 자리로도 다시 나오지 않는다 */
    cases.push(["AI 사진(대표)", made, slots.hero]);
    cases.push(["올린 사진(대표 · AI 사진과 함께)", upload(made, slots.hero, 8), slots.hero]);
    cases.push(["올린 사진(대표 · AI 사진 없이)", upload(base, slots.hero, 9), slots.hero]);
    cases.push(["고정 사진(대표 · AI 사진 없이)", base, slots.hero]);
    /* 올린 사진 — 카드 · 띠 · 마무리(AI 사진이 있는 페이지 · 없는 페이지) */
    [second, slots.band, slots.closing].filter((id): id is string => Boolean(id)).forEach((id, n) => {
      cases.push(["올린 사진(AI 사진과 함께)", upload(made, id, n), id]);
      cases.push(["올린 사진(AI 사진 없이)", upload(base, id, n), id]);
    });
    /* 고정 사진 — AI 사진이 없는 페이지에 깔린 것 · AI 사진이 보이는 페이지에서 사장님이 고른 추천 사진 */
    cases.push(["고정 사진(AI 사진 없이)", base, second]);
    cases.push(["고정 사진(사장님이 고른 추천 사진)", editorPick(made, { [second]: base.pageData!.brainwave!.images[second] }), second]);
    for (const [kind, before, id] of cases) {
      const url = before.pageData!.brainwave!.images[id];
      assert.ok(shown(before).includes(url), `${page} ${kind} ${id}: 숨기기 전에는 보인다`);
      const slotIds = [slots.hero, ...slots.cards, slots.band, slots.closing].filter((item): item is string => Boolean(item));
      assert.equal(slotIds.filter((item) => before.pageData!.brainwave!.images[item] === url).length, 1, `${page} ${kind} ${id}: 그 사진은 사진 자리 한 곳에만 있다`);
      const hiddenDraft = editorHide(before, id);
      /* 깔린 대표 고정 사진은 템플릿이 다른 자리에도 복사해 둔 디자인이 있다 — 그 디자인에서는 대표 자리만 숨겨도 사진이 남아 '숨긴 사진'이 아니다(이 PR 이 바꾸지 않는 main 의 모습) */
      if (kind.startsWith("고정 사진(대표") && shown(hiddenDraft).includes(url)) { stillDrawn.push(page); continue; }
      assert.ok(!shown(hiddenDraft).includes(url), `${page} ${kind} ${id}: 숨기면 안 보인다`);
      for (const next of AI_PAGES.filter((item) => item !== page)) {
        const target = sameRole(page, id, next);
        for (const [way, change] of SWITCHES) {
          const label = `${page} ${kind} ${id} 숨김 → ${next} ${way}`;
          const switched = change(hiddenDraft, next);
          assert.equal(switched.pageData!.brainwave!.page, next);
          assert.ok(!shown(switched).includes(url), `${label}: 사장님이 숨긴 사진이 공개 화면에 다시 보인다`);
          if (target) {
            assert.equal(switched.pageData!.brainwave!.images[target], url, `${label}: 사진은 같은 역할 자리로 옮겨 온다(지우지 않는다)`);
            assert.ok(switched.pageData!.brainwave!.hidden.includes(target), `${label}: 옮겨 온 자리 ${target} 도 숨겨져 있다`);
            /* 돌아와도 숨겨져 있다 */
            const back = change(switched, page);
            assert.ok(!shown(back).includes(url), `${label} → 돌아오기: 숨긴 사진이 다시 보인다`);
            assert.ok(back.pageData!.brainwave!.hidden.includes(id), `${label} → 돌아오기: ${id} 가 숨겨져 있다`);
          }
          landingDraftSchema.parse(switched);
          seen += 1;
          kinds.add(kind.split("(")[0]);
        }
      }
    }
  }
  assert.deepEqual([...kinds].sort(), ["AI 사진", "고정 사진", "올린 사진"]);
  assert.ok(stillDrawn.length < AI_PAGES.length, `깔린 대표 고정 사진을 숨기는 칸도 보았다(남는 디자인: ${stillDrawn.join(", ")})`);
  assert.ok(seen >= AI_PAGES.length * (AI_PAGES.length - 1) * SWITCHES.length * 3, `세 길 × 모든 디자인 쌍 × 세 가지 숨김(${seen})`);
  /* 숨기지 않은 사진은 그대로 보인다 — 숨김을 옮기는 것이 보이던 자리를 닫지 않는다 */
  for (const page of AI_PAGES) {
    const base = sectorDraft("beauty", "두발 미용업", page);
    const made = applyAiPhotos(base, results(planned(base)), { now: NOW });
    for (const next of AI_PAGES.filter((item) => item !== page)) for (const [way, change] of SWITCHES) {
      const switched = change(made, next);
      for (const [id, url] of Object.entries(made.pageData!.aiPhotos!.images)) {
        const target = sameRole(page, id, next);
        if (target) assert.ok(shown(switched).includes(url) && !switched.pageData!.brainwave!.hidden.includes(target), `${page} → ${next} ${way}: 보이던 AI 사진 ${id} 는 새 자리에서도 보인다`);
      }
    }
  }
});

rule("⑱ 사장님이 고른 추천 사진은 여섯 장 가운데 무엇이든 덮이지 않는다 — 대표 아닌 모든 자리 × (AI 없음 · 대표만 실패 · 모두 성공) × (글 다시 채우기 · 사진 다시 만들기 · 디자인 바꾸는 세 길)", () => {
  assert.equal(SUGGESTED.length, 6, "추천 목록 여섯 장");
  assert.equal(bare(SUGGESTED[0]), bare(SET.hero), "첫 장은 업종 대표 사진");
  let seen = 0, moved = 0;
  for (const page of AI_PAGES) {
    const slots = PHOTO_SLOTS[page];
    const plain = filled(page);
    const bases: Array<[string, LandingDraft]> = [
      ["AI 없음", plain],
      ["대표만 실패", applyAiPhotos(plain, results(planned(plain), (job) => job.kind !== "hero"), { now: NOW })],
      ["모두 성공", applyAiPhotos(plain, results(planned(plain)), { now: NOW })],
    ];
    const ids = [...slots.cards, slots.band, slots.closing].filter((id): id is string => Boolean(id));
    for (const [state, base] of bases) for (const id of ids) for (const url of SUGGESTED) {
      const picks = { [id]: url };
      const label = `${page} ${state} ${id} ← ${bare(url).split("photo-")[1]}`;
      const owned = editorPick(base, picks);
      keeps(owned, picks, `${label} 고른 직후`);
      keeps(applyHomepageCopy(owned, COPY2(), { ...FILL, now: NOW }), picks, `${label} · 글 다시 채우기`);
      keeps(applyAiPhotos(owned, [...results(planned(owned), () => true, 2), { id, ok: true, url: AI(id, 2) }], { now: NOW }), picks, `${label} · 사진 다시 만들기`);
      for (const next of AI_PAGES.filter((item) => item !== page)) {
        const target = sameRole(page, id, next);
        for (const [way, change] of SWITCHES) {
          const switched = change(owned, next);
          landingDraftSchema.parse(switched);
          /* 같은 역할 자리가 없는 디자인은 main 과 같이 사진이 사라진다 */
          if (target) { keeps(switched, { [target]: url }, `${label} → ${next} ${way}`); moved += 1; }
        }
      }
      seen += 1;
    }
  }
  assert.equal(seen, 25 * 6 * 3, "다섯 디자인의 대표 아닌 자리 25곳 × 여섯 장 × 세 상태");
  assert.ok(moved >= seen * 6, `디자인을 바꿔 옮겨 간 자리도 보았다(${moved})`);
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
