// 규칙: 처음 만들 때 깔리는 업종 고정 사진(사진 모음)은 사장님 사진이 아니다 — AI 사진이 그 자리를 바꿀 수 있어야 한다.
// 미리보기에서 사진 만들기가 로고 1장만 만들고 대표 · 메뉴 사진을 건너뛰던 것을 잡는다(2026-12-17).
import assert from "node:assert/strict";
import { applyAiPhotos, openPhotoJobs, type PhotoJob } from "../lib/landing/ai-photos";
import { applyPhotoSet, photoSetFor, PHOTO_SLOTS } from "../lib/landing/photo-library";
import type { LandingDraft } from "../lib/landing/domain";
import { landingDraftFromPlan } from "../lib/landing/from-plan";
import { createBusinessTemplate } from "../lib/landing/brainwave/business-content";

const page = "0-2226";
const slots = PHOTO_SLOTS[page];
const stock = photoSetFor("반찬가게");
assert.ok(stock, "반찬가게 사진 모음이 있다");
const base = landingDraftFromPlan({ planTitle: "시험 가게", business: {}, answers: {} });
const draftWith = (images: Record<string, string>): LandingDraft => ({
  ...base, logoImageUrl: "", heroImageUrl: images[slots.hero] ?? "",
  pageData: { ...base.pageData!, brainwave: { ...createBusinessTemplate(base.pageData!.businessContent!, page), images } },
});
const jobs = [slots.hero, ...slots.cards].map((id) => ({ id })) as unknown as PhotoJob[];

// ① 고정 사진만 깔린 초안: 모든 자리가 열려 있다
const fresh = draftWith(applyPhotoSet({}, page, stock!));
assert.equal(openPhotoJobs(fresh, jobs).length, jobs.length, "고정 사진 자리는 만들 일에서 빠지지 않는다");
const made = "https://files.example.com/ai/hero.jpg";
const applied = applyAiPhotos(fresh, [{ id: slots.hero, ok: true, url: made }]);
assert.equal(applied.pageData!.brainwave!.images[slots.hero], made, "고정 사진 자리에 AI 사진이 들어간다");
assert.equal(applied.heroImageUrl, made, "대표 사진 주소도 따라 바뀐다");

// ② 사장님이 올린 사진은 그대로
const OWNER = "https://cdn.example.com/owner.jpg";
const owned = draftWith({ ...applyPhotoSet({}, page, stock!), [slots.cards[0]]: OWNER });
assert.equal(openPhotoJobs(owned, jobs).some((job) => job.id === slots.cards[0]), false, "사장님 사진 자리는 만들지 않는다");
assert.equal(applyAiPhotos(owned, [{ id: slots.cards[0], ok: true, url: made }]).pageData!.brainwave!.images[slots.cards[0]], OWNER);


// ③ 사진 모음이 없고 업종 대표 사진 한 장(SECTOR_HERO_IMAGES)만 깔리는 업종 — 그 대표 자리도 열려 있다
const sector = landingDraftFromPlan({ planTitle: "체험 공방 시험", business: { industry: "체험" }, answers: {} });
const sectorPage = sector.pageData!.brainwave!.page;
const sectorHero = PHOTO_SLOTS[sectorPage].hero;
const before = sector.pageData!.brainwave!.images[sectorHero] ?? sector.heroImageUrl;
assert.ok(before, "업종 대표 사진이 깔린다");
const sectorApplied = applyAiPhotos(sector, [{ id: sectorHero, ok: true, url: made }]);
assert.equal(sectorApplied.pageData!.brainwave!.images[sectorHero], made, "업종 대표 고정 사진 자리에도 AI 사진이 들어간다");
console.log("ok3");
