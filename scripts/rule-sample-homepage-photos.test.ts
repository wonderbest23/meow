import assert from "node:assert/strict";
import { isPlaceholderPhoto } from "../lib/landing/domain";
import { photoSetFor, PHOTO_SLOTS } from "../lib/landing/photo-library";
import { sampleHomepageDraft } from "../lib/landing/sample-homepage";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { sampleLaunchAnswers } from "../lib/plan-builder/sample-launch";

/*
 * 규칙: 예시 홈페이지에는 그 예시 업종의 사진만 보인다.
 *
 * 화면 점검(2026-12-17)에서 새벽커피 · 퇴근필라 예시에 공유 오피스와 노트북 든 남자가,
 * 무인꽃집 예시에 의자 · 탁자 · 스탠드가 나왔다 — 예시가 사진을 비워 둬서 킷 견본 사진이 그대로 보였다.
 * 화면(app/plan/homepage/HomepageScreen.tsx)이 쓰는 것과 같은 함수로 페이지 데이터를 만들어,
 * 그려지는 사진 자리마다 (가) 킷 견본 · 템플릿 기본 사진이 아니고 (나) 그 업종 사진 한 벌의 것인지 본다.
 */

const EXPECTED: Record<string, [string, string]> = { sample_banchan_easy: ["banchan", "반찬가게"] };
const base = (url: string) => url.split("?")[0];

assert.deepEqual(SAMPLE_DOCS.map((doc) => doc.id).sort(), Object.keys(EXPECTED).sort(), "예시가 늘거나 줄면 이 시험에 업종을 적는다");

for (const doc of SAMPLE_DOCS) {
  const [key, word] = EXPECTED[doc.id];
  const photos = photoSetFor(word);
  assert.equal(photos?.key, key);
  const own = new Set([photos!.hero, ...photos!.cards, photos!.band, photos!.closing].map(base));
  const draft = sampleHomepageDraft({ planId: doc.id, planTitle: doc.title, industry: doc.industry, answers: sampleLaunchAnswers(doc.id, doc.answers) });
  const bw = draft.pageData?.brainwave;
  assert.ok(bw, `${doc.id}: 킷 페이지 데이터가 있다`);
  const hidden = new Set(bw.hidden);

  // 그려지는 사진: 자리 → 주소
  const shown = new Map<string, string>();
  // 실제 홈페이지와 같은 화면(business)은 저장된 사진만 그린다 — 킷 화면에 글만 바꿔 그리면 덮지 않은 자리에 킷 견본 사진이 나온다
  assert.equal(bw.contentMode, "business", `${doc.id}: 실제 사장님 홈페이지와 같은 길로 만든다`);
  for (const [id, url] of Object.entries(bw.images)) if (url && !hidden.has(id)) shown.set(id, url);
  if (draft.heroImageUrl) shown.set("heroImageUrl", draft.heroImageUrl);

  assert.ok(shown.size >= 6, `${doc.id}: 사진이 보인다(${shown.size}자리)`);
  for (const [id, url] of shown) {
    assert.ok(!isPlaceholderPhoto(url), `${doc.id} ${id}: 킷 견본 사진이 남았다 — ${url}`);
    assert.ok(own.has(base(url)), `${doc.id} ${id}: ${key} 업종 사진이 아니다 — ${url}`);
  }

  // 실제 홈페이지와 같은 자리에는 같은 사진 — 첫 화면 · 카드 셋 · 띠 · 마무리
  const slots = PHOTO_SLOTS[bw.page];
  assert.ok(slots, `${doc.id}: ${bw.page} 사진 자리`);
  assert.equal(bw.images[slots.hero], photos!.hero, `${doc.id}: 첫 화면 사진`);
  slots.cards.slice(0, 3).forEach((id, index) => assert.equal(bw.images[id], photos!.cards[index], `${doc.id}: 카드 사진 ${index + 1}`));
}

// 로그인한 사람의 사업 설명이 예시 사진을 바꾸지 않는다 — 화면은 예시 자신의 업종만 넘긴다
{
  const doc = SAMPLE_DOCS[0]!;
  const draft = sampleHomepageDraft({ planId: doc.id, planTitle: doc.title, industry: doc.industry, answers: doc.answers }), bw = draft.pageData!.brainwave!;
  assert.equal(bw.images[PHOTO_SLOTS[bw.page].hero], photoSetFor("반찬가게")!.hero);
}

console.log("rule-sample-homepage-photos: ok");
