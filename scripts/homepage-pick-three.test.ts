import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyHomepageCopy, cleanPhotoPlan, homepageCopyOf, normalizeHomepageCopy } from "../lib/landing/ai-fill";
import { HOMEPAGE_AI_PHOTOS_OPERATORS, homepageAiPhotosAudience, homepageAiPhotosFor, homepageAiPhotosOpenTo } from "../lib/landing/ai-photos-config";
import { BUSINESS_DESIGNED_PAGES } from "../lib/landing/brainwave/business-content";
import { landingDraftSchema, type LandingDraft, type LandingSiteRecord } from "../lib/landing/domain";
import { landingDraftFromPlan, resolvePlanLandingContent, type PlanLandingSource } from "../lib/landing/from-plan";
import { clearPickPending, landingPageDataSchema } from "../lib/landing/page-data";
import { photoSetContaining } from "../lib/landing/photo-library";
import {
  HOMEPAGE_PICK_MEDICAL, chooseHomepageDraft, draftForOption, homepageDraftOptions, homepageDraftOptionsFrom, homepagePickNameKeys,
  needsHomepagePick, photoStepAfterPick, todaysHomepageDesign, type HomepageDraftOption,
} from "../lib/landing/pick-three";
import { CATALOGS } from "../lib/i18n";
import { FEATURE_SWITCHES } from "../ops/feature-switches";

/*
 * 홈페이지 시안 셋 고르기(2026-12-18 사장님 결정 — "사용자가 복잡하게 느껴지면 안 돼").
 * 처음 홈페이지를 만들면 디자인 하나를 몰래 주지 않고, 진짜 홈페이지 시안 셋을 보여 주고 한 번 눌러 고르게 한다.
 * 실제 AI 0번 · 운영 접속 없음.
 *   ① 시안 셋 — 정확히 셋 · 서로 다름 · 첫째 = 오늘 주던 그 디자인(나빠지는 것이 없다) · 병원은 병원 디자인만(색만 다르게) · 병원이 아니면 병원 디자인 없음 · 같은 입력이면 같은 답
 *   ② 셋 모두 같은 AI 글 · 같은 사진 — 고르면 디자인과 색만 바뀐다
 *   ③ 고르기 — 기존 저장 길(saveDraft → persistLandingDraft · expectedUpdatedAt)로 디자인 · 색 · 고른 때를 저장한다
 *   ④ 언제 보이나 — 이 흐름에서 막 만든 홈페이지만(pickPending). 표시가 없는 옛 초안 · 공개한 것 · 예시 홈페이지는 아니다
 *   ⑤ 사진 단계 — 동의를 받은 계정만 저절로 만든다 · 아직이면 시트 · 꺼져 있거나 거절한 계정은 건너뛴다
 *   ⑥ 동의 시트 — 단추 글 '직접 할게요'(거절을 적는다) · '그려 주세요' · 앱의 남색 주 단추 / 옅은 보조 단추
 *   ⑦ 스위치 "operators" — 운영자 계정에게만 열린다(그 밖의 계정은 꺼짐과 똑같이 404 · 없음)
 *   ⑧ 화면 글은 문구 표에서만 · 다섯 언어 모두
 *   ⑨ 화면 모양 — 375px · 44px 누르는 자리 · 키보드 · 낭독기 · 움직임 줄이기 · 어두운 화면 · 진짜 홈페이지 렌더러를 줄여서
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").join("\n     ") : String(error)}`); }
}
const ko = CATALOGS.ko as Record<string, string>;
const T0 = "2026-12-18T01:00:00.000Z";

/* 업종 여섯 — 사장님이 보고 싶다고 한 것(반찬가게 · 카페 · 필라테스 · 치과 · 인테리어 · 온라인 쇼핑몰)과 몇 가지 더 */
const BUSINESSES: Array<{ name: string; industry: string; offer: string; customer: string }> = [
  { name: "골목반찬", industry: "반찬가게", offer: "매일 아침 만드는 반찬 한 팩", customer: "퇴근길 맞벌이 부부" },
  { name: "모퉁이커피", industry: "카페", offer: "직접 볶은 원두로 내린 아메리카노", customer: "동네 직장인" },
  { name: "바른몸 필라테스", industry: "필라테스", offer: "1:1 기구 필라테스 수업", customer: "허리가 아픈 30대 직장인" },
  { name: "하얀치과", industry: "치과", offer: "충치 치료와 스케일링", customer: "동네 가족" },
  { name: "온집 인테리어", industry: "인테리어", offer: "작은 집 부분 리모델링", customer: "오래된 아파트에 사는 가족" },
  { name: "소담상점", industry: "온라인 쇼핑몰", offer: "손으로 빚은 그릇과 컵", customer: "집밥을 좋아하는 사람" },
  { name: "동네빵집", industry: "빵집", offer: "아침마다 굽는 소금빵", customer: "출근길 직장인" },
  { name: "봄날헤어", industry: "미용실", offer: "커트와 염색", customer: "동네 주민" },
  { name: "바른세무", industry: "세무사", offer: "개인사업자 장부와 세금 신고", customer: "작은 가게 사장님" },
  { name: "또박또박 영어", industry: "영어 과외", offer: "초등 영어 1:1 수업", customer: "초등학생 학부모" },
];
const sourceOf = (biz: (typeof BUSINESSES)[number]): PlanLandingSource => ({
  planTitle: biz.name, business: { industry: biz.industry, name: biz.name },
  answers: { "market/products": { main_offer: biz.offer }, "market/segments": { first_target: biz.customer } },
});
const key = (option: { page: string; theme?: string }) => `${option.page}/${option.theme ?? "base"}`;

const RAW_COPY = {
  tagline: "퇴근길에 들러 가는 오늘 저녁 반찬", cardsTitle: "이렇게 만들어요", cardsIntro: "매일 아침 새로 무쳐요.",
  cards: [{ title: "오늘 무친 나물", body: "아침에 무쳐 저녁까지 팔아요." }, { title: "엄마 손 장조림", body: "간장에 오래 졸였어요." }, { title: "한 팩씩 골라 담기", body: "먹을 만큼만 골라 가요." }],
  process: { title: "이용 순서", steps: ["① 고르기 — 진열대에서 골라요", "② 받기 — 봉투에 담아 드려요"] },
  closing: "오늘 저녁 반찬, 여기서 골라 가세요", closingSub: "퇴근길에 편하게 들러 주세요.", cta: "문의하기",
  menu: { title: "오늘의 반찬", intro: "", items: [{ name: "시금치나물", price: "3,000원" }, { name: "장조림", price: "6,000원" }, { name: "멸치볶음", price: "4,000원" }] },
};
function filledDraft(index = 0): LandingDraft {
  const base = landingDraftFromPlan(sourceOf(BUSINESSES[index]));
  const copy = cleanPhotoPlan(normalizeHomepageCopy(RAW_COPY, { photos: false })!, BUSINESSES[index].name);
  return landingDraftSchema.parse(applyHomepageCopy(base, copy, { now: T0, industry: BUSINESSES[index].industry }));
}
function siteOf(draft: LandingDraft, patch: Partial<LandingSiteRecord> = {}): LandingSiteRecord {
  return { id: "site-1", projectId: "project-1", slug: draft.slug, status: "draft", draft, publishedVersion: null, versions: [], customDomain: null, createdAt: T0, updatedAt: T0, metrics: { pageViews: 0, ctaClicks: 0, leads: 0, conversionRate: 0 }, ...patch };
}

async function main() {
  /* ───────── ① 시안 셋 ───────── */
  await rule("① 시안은 정확히 셋 · 서로 다르다 · 모두 디자인을 옮겨 둔 템플릿 · 같은 입력이면 같은 답", () => {
    for (const biz of BUSINESSES) {
      const { sectorText } = resolvePlanLandingContent(sourceOf(biz));
      const templateId = landingDraftFromPlan(sourceOf(biz)).templateId;
      const options = homepageDraftOptions(sectorText, templateId);
      assert.equal(options.length, 3, biz.industry);
      assert.equal(new Set(options.map(key)).size, 3, `${biz.industry}: 셋이 서로 다르다 ${options.map(key).join(" · ")}`);
      for (const option of options) assert.ok(BUSINESS_DESIGNED_PAGES.has(option.page), `${biz.industry}: ${option.page} 는 디자인을 옮겨 둔 템플릿`);
      assert.deepEqual(homepageDraftOptions(sectorText, templateId), options, `${biz.industry}: 같은 입력이면 같은 답`);
      /* 이름도 셋이 서로 다르다 — 손님이 '어느 것'인지 말로 구별한다 */
      const names = options.map((option) => { const keys = homepagePickNameKeys(option); return `${ko[keys.mood]} ${ko[keys.design]}`; });
      assert.equal(new Set(names).size, 3, `${biz.industry}: ${names.join(" · ")}`);
    }
  });

  await rule("① 첫째 시안 = 오늘 주던 디자인 · 색 그대로(landingDraftFromPlan 이 만드는 것) — 나빠지는 것이 없다", () => {
    for (const biz of BUSINESSES) {
      const draft = landingDraftFromPlan(sourceOf(biz));
      const { sectorText } = resolvePlanLandingContent(sourceOf(biz));
      const [first] = homepageDraftOptions(sectorText, draft.templateId);
      assert.equal(first.page, draft.pageData!.brainwave!.page, `${biz.industry}: 디자인`);
      assert.equal(first.theme, draft.pageData!.theme, `${biz.industry}: 색`);
      assert.deepEqual({ page: first.page, theme: first.theme }, { page: todaysHomepageDesign(sectorText, draft.templateId).page, theme: todaysHomepageDesign(sectorText, draft.templateId).theme });
      /* 막 만든 초안의 디자인 · 색으로 셋을 만들어도 같다(화면은 계획서를 다시 읽지 않고 초안에서 만든다) */
      assert.deepEqual(homepageDraftOptionsFrom({ page: draft.pageData!.brainwave!.page, theme: draft.pageData!.theme }), homepageDraftOptions(sectorText, draft.templateId), biz.industry);
    }
  });

  await rule("① 병원은 셋 모두 병원 디자인(색만 다르게) · 병원이 아닌 사업에는 병원 디자인이 나오지 않는다", () => {
    for (const biz of BUSINESSES) {
      const { sectorText } = resolvePlanLandingContent(sourceOf(biz));
      const options = homepageDraftOptions(sectorText, landingDraftFromPlan(sourceOf(biz)).templateId);
      if (biz.industry === "치과") {
        assert.ok(options.every((option) => option.page === HOMEPAGE_PICK_MEDICAL), "치과는 셋 모두 병원 디자인");
        assert.equal(new Set(options.map((option) => option.theme ?? "base")).size, 3, "색이 셋 다르다");
      } else assert.ok(options.every((option) => option.page !== HOMEPAGE_PICK_MEDICAL), `${biz.industry}: 병원 디자인 없음`);
    }
    /* 어떤 첫 디자인 · 색에서 시작해도 병원이 아니면 병원 디자인이 끼지 않는다 */
    for (const page of BUSINESS_DESIGNED_PAGES) for (const theme of [undefined, "warm", "modern", "fresh", "luxe", "vivid"] as const) {
      const options = homepageDraftOptionsFrom({ page, theme });
      assert.equal(options.length, 3); assert.equal(new Set(options.map(key)).size, 3, `${page}/${theme}`);
      assert.deepEqual({ page: options[0].page, theme: options[0].theme }, { page, theme }, "첫째는 시작한 그대로");
      if (page === HOMEPAGE_PICK_MEDICAL) assert.ok(options.every((option) => option.page === HOMEPAGE_PICK_MEDICAL));
      else assert.ok(options.every((option) => option.page !== HOMEPAGE_PICK_MEDICAL), `${page}/${theme}`);
    }
  });

  await rule("① 여섯 업종의 실제 셋(보고용으로 찍는다)", () => {
    for (const biz of BUSINESSES.slice(0, 6)) {
      const { sectorText } = resolvePlanLandingContent(sourceOf(biz));
      const options = homepageDraftOptions(sectorText, landingDraftFromPlan(sourceOf(biz)).templateId);
      console.log(`     ${biz.industry}: ${options.map((option) => { const keys = homepagePickNameKeys(option); return `${ko[keys.mood]} ${ko[keys.design]}(${key(option)})`; }).join(" · ")}`);
    }
  });

  /* ───────── ② 같은 글 · 같은 사진 ───────── */
  await rule("② 셋 모두 같은 AI 글 · 같은 사진 — 디자인 · 색만 다르다", () => {
    for (const index of [0, 2, 3, 4, 5]) {
      const draft = filledDraft(index);
      const bw = draft.pageData!.brainwave!;
      const set = photoSetContaining(Object.values(bw.images));
      for (const option of homepageDraftOptionsFrom({ page: bw.page, theme: draft.pageData!.theme })) {
        const preview = draftForOption(draft, option);
        assert.equal(preview.pageData!.brainwave!.page, option.page);
        assert.equal(preview.pageData!.theme, option.theme);
        const copy = homepageCopyOf(preview.pageData)!;
        assert.ok(copy, `${option.page}: AI 글이 남아 있다`);
        assert.equal(copy.tagline, RAW_COPY.tagline, `${option.page}: 한 줄 소개`);
        assert.equal(copy.closing, RAW_COPY.closing, `${option.page}: 마무리`);
        assert.equal(copy.cards[0]?.title, RAW_COPY.cards[0].title, `${option.page}: 카드`);
        /* 화면에 실제로 보이는 글 — 한 줄 소개가 새 디자인의 글 자리에 들어가 있다 */
        assert.ok(Object.values(preview.pageData!.brainwave!.texts).includes(RAW_COPY.tagline), `${option.page}: 한 줄 소개가 화면 글에`);
        assert.equal(photoSetContaining(Object.values(preview.pageData!.brainwave!.images))?.key ?? null, set?.key ?? null, `${option.page}: 같은 사진 모음`);
        assert.equal(preview.businessName, draft.businessName);
        assert.equal(preview.pageData!.businessContent?.businessName, draft.pageData!.businessContent?.businessName);
        landingDraftSchema.parse(preview);
      }
    }
  });

  /* ───────── ③ 고르기 ───────── */
  await rule("③ 고르기 — 디자인 · 색 · 고른 때(pickedAt)를 적고 '고르기 전' 표시를 지운다 · 저장 모양(스키마)이 그대로 지킨다", () => {
    const draft = filledDraft(0);
    const options = homepageDraftOptionsFrom({ page: draft.pageData!.brainwave!.page, theme: draft.pageData!.theme });
    for (const option of options) {
      const chosen = landingDraftSchema.parse(chooseHomepageDraft(draft, option, T0));
      assert.equal(chosen.pageData!.pickedAt, T0);
      assert.equal(chosen.pageData!.pickPending, undefined);
      assert.equal(chosen.pageData!.brainwave!.page, option.page);
      assert.equal(chosen.pageData!.theme, option.theme);
      /* 미리보기 카드와 고른 뒤 모습이 같다 — 카드가 보여 준 그대로 저장된다 */
      assert.deepEqual(chosen.pageData!.brainwave, draftForOption(draft, option).pageData!.brainwave);
    }
    /* 첫째(오늘 디자인)를 고르면 글 · 사진 · 숨김이 한 글자도 바뀌지 않는다 */
    const same = chooseHomepageDraft(draft, options[0], T0);
    assert.deepEqual(same.pageData!.brainwave, draft.pageData!.brainwave);
    assert.equal(same.pageData!.theme, draft.pageData!.theme);
    /* 스키마가 새 칸을 버리지 않는다(서버 저장 · 다시 불러오기) */
    const parsed = landingPageDataSchema.parse({ ...draft.pageData, pickedAt: T0 });
    assert.equal(parsed.pickedAt, T0);
    assert.equal(landingPageDataSchema.parse({ ...draft.pageData, pickPending: true }).pickPending, true);
    assert.throws(() => landingPageDataSchema.parse({ ...draft.pageData, pickedAt: "x".repeat(41) }), "고른 때는 짧은 글");
  });

  await rule("③ 화면 — 고르면 기존 저장 길(saveDraft · expectedUpdatedAt)로 저장 · 실패하면 고르는 화면에 남아 다시 누른다", () => {
    const screen = read("app/plan/homepage/HomepageScreen.tsx");
    const choose = screen.slice(screen.indexOf("const choosePick = "), screen.indexOf("const choosePick = ") + 1800);
    assert.ok(choose.length > 100, "고르기 함수(choosePick)");
    assert.match(choose, /chooseHomepageDraft\(/);
    assert.match(choose, /await saveDraft\(/, "기존 저장 길 — persistLandingDraft 에 siteRef.current.updatedAt(expectedUpdatedAt)을 넘기는 그 함수");
    assert.ok(choose.indexOf("await saveDraft(") < choose.indexOf("setPickStage("), "저장한 뒤에 다음 단계로");
    assert.match(choose, /catch[\s\S]*setPickError\(/, "실패하면 고르는 화면에 이유");
    assert.match(screen, /persistLandingDraft\(projectId, next, siteRef\.current\?\.updatedAt \?\? null/, "saveDraft 는 낙관적 잠금(expectedUpdatedAt)을 그대로 쓴다");
    /* 새 저장소를 만들지 않는다 — 디자인 바꾸기와 같은 변환(switchHomepageDesign) */
    assert.match(read("lib/landing/pick-three.ts"), /switchHomepageDesign\(/);
  });

  /* ───────── ④ 언제 보이나 ───────── */
  await rule("④ 막 만든 홈페이지에만 — 표시(pickPending)가 있고 아직 고르지 않았고 공개 전", () => {
    const fresh = landingDraftFromPlan(sourceOf(BUSINESSES[0]));
    assert.equal(fresh.pageData!.pickPending, true, "계획서로 막 만든 초안에는 '고르기 전' 표시");
    assert.equal(needsHomepagePick(siteOf(fresh)), true);
    const filled = filledDraft(0);
    assert.equal(needsHomepagePick(siteOf(filled)), true, "AI 글을 채운 뒤에도 고르기 전이면 보인다");
    const chosen = chooseHomepageDraft(filled, homepageDraftOptionsFrom({ page: filled.pageData!.brainwave!.page, theme: filled.pageData!.theme })[1], T0);
    assert.equal(needsHomepagePick(siteOf(chosen)), false, "고른 뒤에는 다시 안 보인다");
    /* 옛 초안 — 표시가 없으면 이미 고른 것으로 본다(손댄 초안 · 공개한 초안을 고르는 화면으로 끌고 가지 않는다) */
    const { pickPending: _drop, ...oldData } = filled.pageData!;
    void _drop;
    assert.equal(needsHomepagePick(siteOf({ ...filled, pageData: oldData })), false, "표시 없는 옛 초안");
    assert.equal(needsHomepagePick(siteOf(filled, { status: "published" })), false, "공개한 것");
    assert.equal(needsHomepagePick(siteOf(filled, { status: "unpublished" })), false, "공개했다 멈춘 것");
    assert.equal(needsHomepagePick(siteOf(filled, { publishedVersion: 1 })), false, "공개한 적이 있는 것");
    assert.equal(needsHomepagePick(siteOf(filled, { versions: [{} as never] })), false, "버전이 있는 것");
    assert.equal(needsHomepagePick(siteOf({ ...filled, pageData: { ...filled.pageData!, brainwave: undefined } })), false, "킷 페이지가 아닌 옛 블록 페이지");
    assert.equal(needsHomepagePick(null), false);
  });

  await rule("④ 화면 — 고칠 수 있는 내 홈페이지에서만(예시 · 로그인 전은 아니다) · AI 글 채우기 답이 온 뒤에 · 기다리는 동안 한 줄", () => {
    const screen = read("app/plan/homepage/HomepageScreen.tsx");
    assert.match(screen, /const pick = Boolean\(data\.editable\) && needsHomepagePick\(data\.site\);/, "고칠 수 있는 사람 + 막 만든 초안");
    /* 예시 홈페이지는 서버를 거치지 않고 위에서 먼저 돌아간다 — 고르는 단계를 켜는 줄보다 앞 */
    assert.ok(screen.indexOf("if (isSamplePlan(plan.id)) {") < screen.indexOf("const pick = Boolean(data.editable)"), "예시 홈페이지는 고르는 단계가 없다");
    assert.match(screen, /<HomepagePickThree\b/);
    assert.match(screen, /const pickOpen = pickStage !== null && phase === "ready" && !!draft && editable && !sample;/, "그리는 조건");
    assert.match(screen, /\{pickOpen && draft && pickStage && \(/);
    /* 글 채우기(AI)가 끝난 뒤에 고르는 화면 — 실패해도 셋은 보인다(템플릿 글 + 다시 채우기 안내) */
    /* 2026-12-18 AI 시안 — 글을 채운 뒤 시안 셋을 한 번 그리고(drawPickDrafts · 스위치가 닫혀 있으면 404 로 끝) 그다음 고르는 화면 */
    assert.match(screen, /const toPick = \(\) => \{[^\n]*setPickStage\(\(stage\) => \(stage === "loading" \? "pick" : stage\)\)/);
    assert.match(screen, /filling\.then\(\(\) => drawPickDrafts\(data\.projectId\)\)\.finally\(toPick\)/);
    const picker = read("app/plan/homepage/HomepagePickThree.tsx");
    assert.match(picker, /tr\(drafting \? "homepage\.pick\.drafting" : "homepage\.pick\.loading"\)/);
    assert.match(picker, /tr\("homepage\.pick\.fillFailed"\)/, "글 채우기가 실패하면 한 줄");
    assert.equal(ko["homepage.pick.loading"], "홈페이지 시안을 만들고 있어요");
  });

  /* ───────── ④-2 손댄 초안은 다시 고르게 하지 않는다(검토 B1) ───────── */
  await rule("④ 손댄 초안 — 채운 뒤(또는 만든 뒤) 저장한 적이 있으면 표시가 남아 있어도 고르는 화면을 보이지 않는다", () => {
    const filled = filledDraft(0);
    const at = filled.pageData!.aiFill!.at;
    assert.equal(needsHomepagePick(siteOf(filled, { updatedAt: at })), true, "채운 그대로");
    assert.equal(needsHomepagePick(siteOf(filled, { updatedAt: "2026-12-18T01:05:00.000Z" })), false, "채운 뒤 5분 뒤에 저장(사장님이 고침) — 다시 열어도 고르는 화면 없음");
    const fresh = landingDraftFromPlan(sourceOf(BUSINESSES[0]));
    assert.equal(needsHomepagePick(siteOf(fresh)), true, "만든 그대로(채우기 전)");
    assert.equal(needsHomepagePick(siteOf(fresh, { updatedAt: "2026-12-18T01:00:30.000Z" })), false, "채우기 전에 고쳐 저장");
  });

  await rule("④ 어떤 저장이든 '고르기 전' 표시를 지운다 — 저장소 한 곳(saveLandingDraft). 남기는 것은 만들기 · 글 채우기 둘뿐", async () => {
    const data = filledDraft(0).pageData!;
    assert.equal(data.pickPending, true);
    assert.equal(clearPickPending(filledDraft(0)).pageData!.pickPending, undefined);
    assert.deepEqual({ ...clearPickPending(filledDraft(0)).pageData, pickPending: true }, data, "다른 것은 그대로");
    /* 실제 저장소(메모리) — 표시를 남기라는 말이 없으면 지운다 */
    const { createProject } = await import("../lib/project-repository");
    const { saveLandingDraft } = await import("../lib/landing/repository");
    const project = await createProject({ opportunity: { title: "pick-three" }, founderProfile: {}, paymentStatus: "paid", packagePrice: 0 }, "owner-pick");
    const created = await saveLandingDraft(project.id, "owner-pick", filledDraft(0), { expectedUpdatedAt: null, keepPickPending: true });
    assert.equal(created.draft.pageData?.pickPending, true, "만들기는 남긴다");
    const edited = filledDraft(0);
    edited.pageData!.brainwave!.texts = { ...edited.pageData!.brainwave!.texts, hand: "사장님이 고친 글" };
    const saved = await saveLandingDraft(project.id, "owner-pick", edited, { expectedUpdatedAt: created.updatedAt });
    assert.equal(saved.draft.pageData?.pickPending, undefined, "편집기 · 고르기 · AI 수정 · 사진 · 자동 공개 — 어떤 저장이든 지운다");
    assert.equal(needsHomepagePick(saved), false, "그 뒤로는 고르는 화면이 다시 뜨지 않는다");
    const noCondition = await saveLandingDraft(project.id, "owner-pick", filledDraft(0));
    assert.equal(noCondition.draft.pageData?.pickPending, undefined, "조건 없는 저장(자동 공개 · 초안 꾸러미)도 지운다");
    /* 표시를 남기는 곳은 셋뿐 */
    const repo = read("lib/landing/repository.ts");
    assert.match(repo, /condition\?\.keepPickPending \? parsed : clearPickPending\(parsed\)/);
    const keepers = ["app/api/plan/landing/route.ts", "app/api/projects/[projectId]/landing/ai-fill/route.ts", "app/api/projects/[projectId]/landing/ai-drafts/route.ts"];
    for (const file of keepers) assert.match(read(file), /keepPickPending: true/, file);
    for (const file of ["app/api/projects/[projectId]/landing/route.ts", "app/api/projects/[projectId]/landing/ai-photos/route.ts", "lib/landing/auto-publish.ts", "lib/draft-package/runner.ts"]) assert.doesNotMatch(read(file), /keepPickPending/, `${file}: 표시를 남기지 않는다`);
  });

  await rule("④ 충돌 · 로그인으로 고르는 화면을 나가면 고르는 상태를 모두 비운다", () => {
    const screen = read("app/plan/homepage/HomepageScreen.tsx");
    const choose = screen.slice(screen.indexOf("const choosePick = "), screen.indexOf("const choosePick = ") + 1800);
    assert.match(choose, /LANDING_DRAFT_CONFLICT"\)\) \{ leavePick\(\); \}/);
    const leave = screen.slice(screen.indexOf("const leavePick = "), screen.indexOf("const leavePick = ") + 400);
    assert.match(leave, /pickingRef\.current = false;/); assert.match(leave, /photoReply\.current = null;/); assert.match(leave, /setPickStage\(null\);/);
  });

  /* ───────── ⑤ 사진 단계 ───────── */
  await rule("⑤ 사진 단계 — 동의를 받은 계정만 저절로(make) · 아직이면 시트(ask) · 꺼짐 · 거절 · 모름은 건너뛴다(skip)", () => {
    assert.equal(photoStepAfterPick({ photosAvailable: true, photosConsent: "agreed" }), "make");
    assert.equal(photoStepAfterPick({ photosAvailable: true, photosConsent: "none" }), "ask");
    assert.equal(photoStepAfterPick({ photosAvailable: true }), "ask");
    for (const off of [{ photosAvailable: true, photosConsent: "declined" }, { photosAvailable: false, photosConsent: "agreed" }, { photosAvailable: false, photosConsent: "none" }, {}, null, undefined]) {
      assert.equal(photoStepAfterPick(off as never), "skip", JSON.stringify(off));
    }
  });

  await rule("⑤ 화면 — 고르기 전에는 사진을 만들지 않는다 · 고른 뒤에도 동의 없이 사진 만들기를 부르지 않는다", () => {
    const screen = read("app/plan/homepage/HomepageScreen.tsx");
    /* 글 채우기 답 — 고르는 중이면 사진 단계를 미뤄 두기만 한다(바로 만들지 않는다) */
    assert.match(screen, /if \(pickingRef\.current\) photoReply\.current = \{ photosAvailable: data\.photosAvailable, photosConsent: data\.photosConsent \};\s*\n(?:\s*\/\*[^\n]*\*\/\n)?\s*else if \(wantsAiPhotos\(data\)\) await makeAiPhotos\(/);
    const after = screen.slice(screen.indexOf("const afterPick = "), screen.indexOf("const afterPick = ") + 1500);
    assert.ok(after.length > 100, "고른 뒤 사진 단계(afterPick)");
    assert.match(after, /photoStepAfterPick\(/);
    assert.match(after, /step === "make"[^\n]*redoAiPhotos\(/, "동의를 받은 계정만 만든다");
    assert.match(after, /step === "ask"[^\n]*setPhotoSheet\(\{ saving: false, failed: "" \}\)/, "아직이면 시트 — 보내지 않는다");
    assert.ok(!/makeAiPhotos\(|\/landing\/ai-photos`, \{ method: "POST"/.test(after), "고른 뒤 사진 만들기 주소를 바로 부르지 않는다");
    /* 사진 만들기를 부르는 곳은 예전 그대로 둘(저절로 1 · 사장님이 누른 것 1) */
    assert.equal(screen.match(/makeAiPhotos\(/g)?.length, 2);
    assert.equal(screen.match(/makeAiPhotos\([^\n]*"auto"/g)?.length, 1);
    /* 다시 들어와 글 채우기 답이 없을 때 — 읽기만(GET)으로 쓸 수 있는지 · 동의 상태를 묻는다 */
    const readStep = screen.slice(screen.indexOf("const readPhotoReply = "), screen.indexOf("const readPhotoReply = ") + 700);
    assert.match(readStep, /fetch\(`\/api\/projects\/\$\{targetProjectId\}\/landing\/ai-photos`, \{ cache: "no-store" \}\)/);
    assert.ok(!/method:/.test(readStep), "읽기만");
    const route = read("app/api/projects/[projectId]/landing/ai-photos/route.ts");
    const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
    assert.match(get, /const consent = user \? await photoConsentState\(photoConsentStore\(\), user\.id\) : "none";[\s\S]*\{ available: Boolean\(user\), consented, consent \}/, "거절한 계정에 다시 묻지 않도록 동의 상태를 함께 준다");
    /* 시트의 답 — 거절 · 동의 · 닫기 모두 완성 화면으로 이어진다 */
    const answer = screen.slice(screen.indexOf("const answerPhotoConsent"), screen.indexOf("const answerPhotoConsent") + 2600);
    assert.match(answer, /if \(!agreed\) \{[^}]*finishPhotos\(\)/);
    assert.match(answer, /redoAiPhotos\([^\n]*\)\.then\(finishPhotos\)/);
  });

  /* ───────── ⑥ 동의 시트 ───────── */
  await rule("⑥ 동의 시트 — '직접 할게요'(거절을 적는다) · '그려 주세요' · 검정 주 단추 / 가는 테 보조 단추(알약 · 빨간 글 아님)", () => {
    assert.equal(ko["homepage.photoConsent.agree"], "그려 주세요");
    assert.equal(ko["homepage.photoConsent.decline"], "직접 할게요");
    const sheet = read("components/homepage-photo-consent/PhotoConsentSheet.tsx");
    assert.match(sheet, /onClick=\{onDecline\}[^\n]*data-photo-consent-decline/, "거절 단추는 그대로 거절을 적는 길(onDecline → POST { agreed: false })");
    assert.ok(!/styles\.(no|yes)\b/.test(sheet), "AI 동의 시트의 검정 · 빨간 글 단추를 쓰지 않는다");
    assert.match(sheet, /className=\{own\.primary\}/); assert.match(sheet, /className=\{own\.secondary\}/);
    const css = code(read("components/homepage-photo-consent/photo-consent.module.css"));
    const block = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] ?? "";
    const look = JSON.parse(read("lib/look/editorial.json")).button as Record<string, string>; // 2026-12-25 새 모양
    for (const part of [`background: ${look.fill};`, `color: ${look.onFill};`, `border-radius: ${look.radius};`, "min-height: 48px;"]) assert.ok(block(".primary").includes(part), `주 단추에 ${part}`);
    for (const part of [`border: ${look.outline};`, `border-radius: ${look.radius};`, "min-height: 48px;"]) assert.ok(block(".secondary").includes(part), `보조 단추에 ${part}`);
    assert.ok(sheet.includes("className={`${theme.tokens} ${styles.sheet}`}"), "시트가 토큰을 입는다 — 화면 틀 밖(body)이라 안 입으면 단추 색 · 모서리가 빈다");
    assert.ok(!/#db1a1d|999px/.test(block(".secondary") + block(".primary")), "빨간 글 · 알약 모양이 아니다");
    assert.match(css, /:global\(html\[data-app-theme="dark"\]\) \.primary \{ background: var\(--ui-fill\); color: var\(--ui-on-fill\); \}/); assert.match(css, /:global\(html\[data-app-theme="dark"\]\) \.secondary/);
    const screen = read("app/plan/homepage/HomepageScreen.tsx");
    assert.match(screen, /body: JSON\.stringify\(\{ agreed \}\)/, "직접 할게요 = 거절을 적는다(사진은 그대로 · 나중에 직접 바꾼다)");
  });

  /* ───────── ⑦ 스위치 operators ───────── */
  await rule("⑦ 스위치 — \"1\" 모두 · \"operators\" 운영자 계정만 · 그 밖은 꺼짐", () => {
    const saved = process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS;
    process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS = "boss@example.com";
    try {
      const key = { GEMINI_API_KEY: "k" };
      assert.equal(HOMEPAGE_AI_PHOTOS_OPERATORS, "operators");
      assert.equal(homepageAiPhotosAudience({ HOMEPAGE_AI_PHOTOS_ENABLED: "1" }), "everyone");
      assert.equal(homepageAiPhotosAudience({ HOMEPAGE_AI_PHOTOS_ENABLED: "operators" }), "operators");
      for (const value of [undefined, "", "0", "true", "operator", "OPERATORS", "yes"]) assert.equal(homepageAiPhotosAudience({ HOMEPAGE_AI_PHOTOS_ENABLED: value }), "off", String(value));
      const ops = { ...key, HOMEPAGE_AI_PHOTOS_ENABLED: "operators" };
      assert.equal(homepageAiPhotosFor({ email: "boss@example.com" }, ops, false), true, "운영자 계정 — 열림");
      assert.equal(homepageAiPhotosFor({ email: " Boss@Example.com " }, ops, false), true, "대소문자 · 빈칸은 같은 계정");
      for (const who of [{ email: "guest@example.com" }, { email: null }, {}, null, undefined]) {
        assert.equal(homepageAiPhotosFor(who, ops, false), false, `운영자가 아닌 계정 — 꺼짐과 같다 ${JSON.stringify(who)}`);
        assert.equal(homepageAiPhotosOpenTo(who, ops), false);
      }
      const all = { ...key, HOMEPAGE_AI_PHOTOS_ENABLED: "1" };
      assert.equal(homepageAiPhotosFor({ email: "guest@example.com" }, all, false), true, "\"1\" 은 예전처럼 모두");
      assert.equal(homepageAiPhotosFor(null, all, false), true, "\"1\" 은 계정을 보지 않는다(로그인은 길마다 따로 본다)");
      for (const value of ["0", "true", "", "operator"]) assert.equal(homepageAiPhotosFor({ email: "boss@example.com" }, { ...key, HOMEPAGE_AI_PHOTOS_ENABLED: value }, false), false, `${value}: 운영자도 꺼짐`);
      assert.equal(homepageAiPhotosFor({ email: "boss@example.com" }, { HOMEPAGE_AI_PHOTOS_ENABLED: "operators" }, false), false, "열쇠가 없으면 운영자도 없음");
    } finally {
      if (saved === undefined) delete process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS; else process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS = saved;
    }
    const config = read("lib/landing/ai-photos-config.ts");
    assert.match(config, /import \{ isEditorPreviewAccount \} from "\.\/editor-preview";/, "운영자 판정은 editor-preview 하나");
    assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(code(config)), "이메일을 코드에 적지 않는다");
  });

  await rule("⑦ 서버가 막는다 — 글 채우기의 photosAvailable · 사진 만들기 POST · GET · 내 계정 동의 줄이 모두 계정을 본다", () => {
    const route = read("app/api/projects/[projectId]/landing/ai-photos/route.ts");
    const post = route.slice(route.indexOf("export async function POST"));
    const order = ["homepageImageEngine(", "if (!engine) return notOpen();", "requireGuestIdentity()", "if (!homepageAiPhotosOpenTo(identity)) return notOpen();", "status: 401", "checkLandingEditAccess("].map((mark) => post.indexOf(mark));
    assert.ok(order.every((at) => at >= 0), `POST 표시: ${order.join(",")}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order, "POST — 운영자가 아닌 계정은 로그인 여부와 상관없이 꺼짐과 같은 404");
    const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
    const getOrder = ["if (!homepageAiPhotosAvailable()) return notOpen();", "getAuthenticatedUser()", "if (!homepageAiPhotosOpenTo(user)) return notOpen();", "photoConsentGiven("].map((mark) => get.indexOf(mark));
    assert.ok(getOrder.every((at) => at >= 0), `GET 표시: ${getOrder.join(",")}`);
    assert.deepEqual([...getOrder].sort((a, b) => a - b), getOrder, "GET — 동의를 읽기 전에 404");
    const fill = read("app/api/projects/[projectId]/landing/ai-fill/route.ts");
    assert.match(fill, /const photos = homepageAiPhotosFor\(identity\);/, "글 채우기 — 사진 지시문 · photosAvailable(동의 권하기)이 계정을 본다");
    const consents = read("app/api/account/consents/route.ts");
    assert.match(consents, /homepagePhotos: photo \|\| homepageAiPhotosFor\(user\) \? photo : undefined/, "내 계정 동의 줄도 운영자만(기록이 있으면 그대로)");
    const row = FEATURE_SWITCHES.find((item) => item.env === "HOMEPAGE_AI_PHOTOS_ENABLED");
    assert.ok(row && /operators/.test(row.what) && /운영자/.test(row.what), "스위치 표에 operators 설명");
  });

  /* ───────── ⑧ 문구 ───────── */
  const NEW_KEYS = Object.keys(ko).filter((item) => item.startsWith("homepage.pick."));
  await rule("⑧ 문구 — 고르기 · 완성 화면의 글은 다섯 언어 표에 모두 있다 · 한국어는 정한 글", () => {
    assert.ok(NEW_KEYS.length >= 25, `문구 ${NEW_KEYS.length}개`);
    assert.equal(ko["homepage.pick.title"], "홈페이지 시안 3개를 만들었어요");
    assert.ok(!("homepage.pick.sub" in ko), "'이걸로 할게요' 단추가 이미 말하는 '골라 주세요' 줄은 두지 않는다(2026-12-29 화면 점검)");
    assert.equal(ko["homepage.pick.choose"], "이걸로 할게요");
    assert.equal(ko["homepage.pick.done.title"], "홈페이지가 완성됐어요!");
    assert.equal(ko["homepage.pick.done.sub"], "공개하면 손님들이 볼 수 있어요");
    assert.doesNotMatch(ko["homepage.pick.done.sub"], /볼 수 있게 됐|들어올 수 있어요|공개됐/, "아직 공개 전 — 지금 볼 수 있다고 하지 않는다");
    assert.equal(ko["homepage.pick.done.publish"], "공개하기");
    assert.equal(ko["homepage.pick.done.edit"], "수정");
    for (const option of homepageDraftOptionsFrom({ page: "0-2226", theme: "warm" }).concat(homepageDraftOptionsFrom({ page: "0-2385", theme: "fresh" }), homepageDraftOptionsFrom({ page: "0-421", theme: "modern" }), homepageDraftOptionsFrom({ page: "0-1102", theme: undefined }))) {
      const keys = homepagePickNameKeys(option as HomepageDraftOption);
      assert.ok(ko[keys.mood] && ko[keys.design], `${key(option)}: 이름 열쇠`);
    }
    assert.equal(`${ko["homepage.pick.mood.warm"]} ${ko["homepage.pick.design.local"]}`, "따뜻한 동네 가게");
    assert.equal(`${ko["homepage.pick.mood.base"]} ${ko["homepage.pick.design.shop"]}`, "깔끔한 온라인 상점");
    for (const locale of ["en", "ja", "zh", "vi"] as const) {
      const table = CATALOGS[locale] as Record<string, string>;
      for (const item of [...NEW_KEYS, "homepage.photoConsent.agree", "homepage.photoConsent.decline"]) {
        assert.ok(table[item]?.trim(), `${locale} ${item}`);
        assert.ok(!/[가-힯]/.test(table[item]), `${locale} ${item} 는 한국어가 아니다`);
      }
    }
  });

  await rule("⑧ 화면 글은 문구 표에서만 — 새 화면 파일에 한국어를 직접 적지 않는다", () => {
    const picker = read("app/plan/homepage/HomepagePickThree.tsx");
    assert.ok(!/[가-힯]/.test(code(picker)), "HomepagePickThree.tsx 에 한국어 글");
    for (const item of NEW_KEYS.filter((name) => !/\.(mood|design|look)\./.test(name))) assert.ok(picker.includes(`"${item}"`) || read("app/plan/homepage/HomepageScreen.tsx").includes(`"${item}"`), `${item}: 쓰지 않는 열쇠`);
    assert.ok(!/[가-힯]/.test(code(read("lib/landing/pick-three.ts"))), "시안 이름도 문구 표 열쇠로(lib 에 한국어 이름을 짓지 않는다)");
  });

  /* ───────── ⑨ 화면 모양 ───────── */
  await rule("⑨ 고르는 화면 — 진짜 렌더러를 줄여서 · 넘기기(scroll-snap) · 카드는 이름 있는 단추 · 1 / 3 은 조용히 읽힘 · 화살표 키", () => {
    const picker = read("app/plan/homepage/HomepagePickThree.tsx");
    assert.match(picker, /<LandingBlocksRenderer data=/, "진짜 홈페이지 렌더러(캡처 그림이 아니다)");
    assert.match(picker, /transform: `scale\(\$\{scale\}\)`/, "고정 폭으로 그린 뒤 줄인다");
    assert.match(picker, /role="button"[^>]*aria-label=\{tr\("homepage\.pick\.open", \{ name \}\)\}|aria-label=\{tr\("homepage\.pick\.open", \{ name \}\)\}[^>]*role="button"/, "카드는 이름 있는 단추");
    assert.match(picker, /<span className=\{styles\.srOnly\} aria-live="polite" aria-atomic="true">\{tr\("homepage\.pick\.counter"/, "1 / 3 이 조용히 읽힌다 — 보이는 위치 표시는 점 하나");
    assert.match(picker, /ArrowRight/); assert.match(picker, /ArrowLeft/);
    assert.match(picker, /aria-roledescription=\{tr\("homepage\.pick\.carousel"\)\}/);
    assert.match(picker, /<AppButton[^>]*variant="primary"[^>]*size="large"/, "아래 고정 큰 주 단추");
    assert.match(picker, /prefers-reduced-motion: reduce/, "넘길 때 움직임 줄이기");
    assert.match(picker, /useDialogFocus/, "크게 보기 창 — 초점 · Esc · 닫기");
    assert.match(picker, /inert aria-hidden="true"/, "미리보기 속 단추 · 입력은 진짜가 아니다");
    const css = code(read("app/plan/homepage/HomepagePickThree.module.css"));
    assert.match(css, /scroll-snap-type: x mandatory/);
    assert.match(css, /scroll-snap-align: center/);
    assert.match(css, /flex: 0 0 88%/, "지금 카드가 화면 폭의 88%");
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /:global\(html\[data-app-theme="dark"\]\)/, "어두운 화면 덮개");
    assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(css), "고정 색 없이 화면 토큰으로");
    assert.ok(!/100vw/.test(css), "가로 넘침 없음(100vw 를 쓰지 않는다)");
    for (const selector of [".dot", ".back", ".close", ".editLink"]) {
      const body = css.match(new RegExp(`\\n${selector.replace(".", "\\.")} \\{([^}]*)\\}`))?.[1] ?? "";
      assert.match(body, /min-(?:height|width): 44px|(?:^|;)\s*(?:height|width): 44px/, `${selector}: 누르는 자리 44px`);
    }
  });

  await rule("⑨ 카드는 홈페이지 전체(위에서 아래까지)를 한눈에 — 페이지 높이를 재서 카드 높이 · 폭에 맞게 줄인다 · 카드 안 스크롤 없음 · '크게 보기' 표시", () => {
    /* 2026-12-18 사장님: "너무 작아 — 홈페이지 전체 배치가 보여야 한다". 첫 화면만 보이던 카드를 전체가 보이게 */
    const picker = read("app/plan/homepage/HomepagePickThree.tsx");
    assert.match(picker, /Math\.min\(boxHeight \/ pageHeight, boxWidth \/ RENDER_WIDTH\)/, "scale = min(카드 높이 / 페이지 높이, 카드 폭 / 그린 폭)");
    assert.match(picker, /new ResizeObserver\(measure\)/, "크기가 바뀌거나 사진이 늦게 들어와 페이지 높이가 바뀌면 다시 잰다");
    assert.match(picker, /observer\.observe\(page\)/, "안쪽 페이지도 지켜본다");
    assert.match(picker, /<ScaledHomepage draft=\{item\} fit \/>/, "고르는 카드는 전체 맞춤");
    /* 전체만 두면 손톱 폭(약 59px)이라 알아볼 수 없었다 — 전체 옆에 첫 화면을 카드 폭만큼 크게(2026-12-29 화면 점검) */
    assert.match(picker, /<div className=\{styles\.whole\}><ScaledHomepage draft=\{item\} fit \/><\/div><div className=\{styles\.first\}><ScaledHomepage draft=\{item\} \/><\/div>/, "왼쪽 전체 · 오른쪽 첫 화면");
    assert.match(picker, /tr\("homepage\.pick\.zoom"\)/, "'크게 보기' 표시");
    assert.match(picker, /onClick=\{\(\) => setOpen\(i\)\}/, "누르면 크게(읽을 수 있는) 미리보기는 그대로");
    const css = code(read("app/plan/homepage/HomepagePickThree.module.css"));
    const card = css.match(/\n\.card \{([^}]*)\}/)?.[1] ?? "";
    assert.ok(card && !/overflow(?:-[xy])?: (?:auto|scroll)/.test(card), "카드 안 스크롤 없음");
    assert.match(card, /overflow: hidden/);
    const fit = css.match(/\n\.fit \{([^}]*)\}/)?.[1] ?? "";
    assert.ok(fit && !/overflow(?:-[xy])?: (?:auto|scroll)/.test(fit), "맞춤 상자도 스크롤 없음");
    assert.match(css, /\n\.pair \{[^}]*grid-template-columns: 64px minmax\(0, 1fr\)/, "첫 화면이 카드의 남은 폭을 다 쓴다");
    assert.ok(!/\.(?:card|fit|sizer|pair|whole|first)[^{]*\{[^}]*overflow(?:-[xy])?: (?:auto|scroll)/.test(css), "카드 쪽 어디에도 안쪽 스크롤 없음");
    assert.match(css, /\n\.zoom \{/, "'크게 보기' 칩");
    assert.equal(ko["homepage.pick.zoom"], "크게 보기");
    for (const locale of ["en", "ja", "zh", "vi"] as const) assert.ok((CATALOGS[locale] as Record<string, string>)["homepage.pick.zoom"]?.trim(), `${locale} homepage.pick.zoom`);
  });

  await rule("⑨ 완성 화면 — 초록 확인 · 공개하기(기존 공개) · 고치기(기존 화면) · 지금 손님이 볼 수 있다고 하지 않는다", () => {
    const picker = read("app/plan/homepage/HomepagePickThree.tsx");
    assert.match(picker, /tr\("homepage\.pick\.done\.title"\)/); assert.match(picker, /tr\("homepage\.pick\.done\.sub"\)/);
    assert.match(picker, /onClick=\{onPublish\}[^>]*>\{tr\("homepage\.pick\.done\.publish"\)\}|tr\("homepage\.pick\.done\.publish"\)/);
    assert.match(picker, /onClick=\{onEdit\}/);
    const screen = read("app/plan/homepage/HomepageScreen.tsx");
    assert.match(screen, /onPublish=\{\(\) => \{ setPickStage\(null\); void publish\(\); \}\}/, "공개하기 = 기존 공개(확인창 · 저장 · 공개 그대로)");
    assert.match(screen, /onEdit=\{\(\) => setPickStage\(null\)\}/, "고치기 = 기존 홈페이지 화면 그대로");
    const css = code(read("app/plan/homepage/HomepagePickThree.module.css"));
    assert.match(css, /\.check \{[^}]*var\(--app-success/, "초록 확인 — 화면 토큰");
  });

  await rule("⑨ 완성 화면 미리보기는 눌러서 크게 — 이름 있는 단추 · 고른 홈페이지를 진짜 렌더러로 끝까지 내려 본다 · 닫기(2026-12-18 사장님 '스크롤도 안 되고 확대도 안 되고')", () => {
    const picker = read("app/plan/homepage/HomepagePickThree.tsx");
    assert.match(picker, /className=\{styles\.donePreview\}[^>]*role="button"[^>]*aria-label=\{tr\("homepage\.pick\.done\.open"\)\}[^>]*onClick=\{\(\) => setOpen\(DONE_FULL\)\}/, "미리보기 = 크게 보기 단추");
    assert.match(picker, /open === DONE_FULL \? draft/, "크게 보기는 고른 홈페이지");
    assert.match(picker, /<LandingBlocksRenderer data=\{fullDraft\.pageData/, "진짜 렌더러 — 끝까지 내려 본다");
    for (const locale of ["ko", "en", "ja", "zh", "vi"]) assert.match(read(`lib/i18n/messages/${locale}.ts`), /"homepage\.pick\.done\.open":/, `${locale} 문구`);
  });

  await rule("⑨ 새 CSS 는 어두운 화면 규칙 범위 안(app/plan 아래)", () => {
    const dark = read("scripts/rule-dark-theme-colors.test.ts");
    assert.match(dark, /walk\(join\(root, "app\/plan"\)\)/);
  });

  await rule("⑨ 덮는 화면은 창(dialog) — 이름은 제목 · 처음 초점은 제목 · 아래 편집 화면은 inert(Tab · 낭독기가 닿지 않는다)", () => {
    const picker = read("app/plan/homepage/HomepagePickThree.tsx");
    assert.equal(picker.match(/role="dialog" aria-modal="true" aria-labelledby=\{headingId\}/g)?.length, 1, "덮는 화면 하나(기다림 · 고르기 · 사진 · 완성이 같은 창)");
    /* 2026-12-24: 처음 초점은 그대로 제목 · 여기에 Esc(안드로이드 뒤로)로 나가는 길이 더해졌다 — 떠 있는 창에는 늘 닫는 길(scripts/rule-screen-cover.test.ts) */
    assert.match(picker, /useDialogFocus<HTMLDivElement>\(true, \{ initialFocus: \(\) => document\.getElementById\(headingId\), onEscape: \(\) => \(stage === "photos" \|\| stage === "done" \? onClose\(\) : onBack\(\)\) \}\)/);
    assert.equal(picker.match(/id=\{headingId\} tabIndex=\{-1\}/g)?.length, 4, "단계마다 제목 — 기다림 · 고르기 · 사진 · 완성");
    assert.match(picker, /useEffect\(\(\) => \{ document\.getElementById\(headingId\)\?\.focus\(\{ preventScroll: true \}\); \}, \[stage, headingId\]\)/, "단계가 바뀌면 새 제목으로 초점");
    const screen = read("app/plan/homepage/HomepageScreen.tsx");
    assert.match(screen, /const pickOpen = pickStage !== null && phase === "ready" && !!draft && editable && !sample;/);
    assert.match(screen, /<div className=\{studioPro \? styles\.proCard : styles\.frameScroll\} inert=\{pickOpen\}/, "아래 편집 화면을 닫는다");
    assert.match(read("lib/landing/pick-three.ts"), /sourceSnapshot/, "디자인을 바꾸면 sourceSnapshot 의 칸 이름은 옛 디자인 것이라는 메모");
  });

  await rule("⑩ 신뢰성 시험 목록에 올라 있다", () => {
    assert.match(read("scripts/reliability-tests.mts"), /suites\.push\("homepage-pick-three"\)/);
  });

  finished = true;
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nhomepage-pick-three: all rules passed");
}
let finished = false;
process.on("exit", (code) => { if (!finished && code === 0) { console.log("FAIL 시험이 끝까지 돌지 않았다"); process.exitCode = 1; } });
main();
