import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyHomepageCopy, cleanPhotoPlan, normalizeHomepageCopy } from "../lib/landing/ai-fill";
import type { ImageEngine, ImageRequest } from "../lib/artifacts/image";
import { fakePngImageEngine } from "../lib/landing/ai-photos-config";
import { HOMEPAGE_AI_DRAFTS_ENV, homepageAiDraftsOpenTo } from "../lib/landing/design-look-config";
import { LOOK_DIRECTIONS, LOOK_PAGE, LOOK_PALETTES, LOOK_SECTIONS, activeLook, landingLook, lookAttributes, makeDesignLook, makeDesignLooks, type DesignLook } from "../lib/landing/design-look";
import { AI_DRAFTS_PROMPT_MAX, droppedMockupPaths, mockupContent, mockupPrompt, runAiDrafts, type AiDraftsDeps } from "../lib/landing/design-mockup";
import { landingDraftSchema, type LandingDraft, type LandingSiteRecord } from "../lib/landing/domain";
import { landingDraftFromPlan, type PlanLandingSource } from "../lib/landing/from-plan";
import { landingPageDataSchema } from "../lib/landing/page-data";
import { landingImagePathOf } from "../lib/landing/image-store";
import { chooseHomepageDraft, draftForOption, draftsStepBeforePick, homepageLookOptions, homepagePickNameKeys, needsHomepagePick } from "../lib/landing/pick-three";
import { AI_CONSENT_ROUTES, aiConsentRoute } from "../lib/consent/ai-routes";
import { CATALOGS } from "../lib/i18n";

/*
 * 홈페이지 AI 시안(2026-12-18 사장님 — "매번 시안이 달라야 해 · 프롬프트를 촘촘하게 · 바나나가 시안을 그리고 우리 API 가 거기에 맞춘다").
 * 실제 AI 0번 · 운영 접속 없음(가짜 엔진 · 가짜 저장소만).
 *   ① 색 묶음은 모두 글자 대비를 지킨다(흰 글씨가 앉는 강조색 포함)
 *   ② 설계도 셋 — 사진 중심 · 글 중심 · 색 과감 하나씩, 부를 때마다 다르다 · 첫 화면은 맨 위 · 오시는 길 · 마무리는 맨 아래 · 열 구역 모두
 *   ③ 고르면 — 동네 가게 2 위에 설계도 · 구역 순서. 예전 시안이면 설계도를 뗀다 · 분위기를 고르면 설계도를 뗀다 · 디자인을 바꾸면 쉰다
 *   ④ 지시문 — 설계도 순서대로 · 정확한 색 · 한글 글 그대로 · 전화번호 없음 · 4000자(엔진 한도) 안
 *   ⑤ 만들기 — 엔진이 없거나 동의가 없으면 그리지 않는다(설계도만) · 이미 그렸으면 다시 그리지 않는다 · 하루 한도 · 충돌이면 올린 그림을 지운다
 *   ⑥ 스위치 — 기본 꺼짐 · operators 는 운영자만 · "1" 은 합성 미리보기에서만 · AI 동의 문지기 표에 있다
 *   ⑦ 모양 CSS 는 [data-look-*] 표시 아래에만(예전 페이지는 한 줄도 바뀌지 않는다)
 *   ⑧ 고르는 화면 — 시안 그림이 있으면 그 그림, 없으면 실제 페이지 · 문구는 다섯 언어
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").join("\n     ") : String(error)}`); }
}
const T0 = "2026-12-18T01:00:00.000Z";
const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };

/* WCAG 상대 휘도 · 대비 */
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

const SOURCE: PlanLandingSource = { planTitle: "골목반찬", business: { industry: "반찬가게", name: "골목반찬" }, answers: { "market/products": { main_offer: "매일 아침 만드는 반찬 한 팩" }, "market/segments": { first_target: "퇴근길 맞벌이 부부" } } };
const RAW_COPY = {
  tagline: "퇴근길에 들러 가는 오늘 저녁 반찬", cardsTitle: "이렇게 만들어요", cardsIntro: "매일 아침 새로 무쳐요.",
  cards: [{ title: "오늘 무친 나물", body: "아침에 무쳐 저녁까지 팔아요." }, { title: "엄마 손 장조림", body: "간장에 오래 졸였어요." }, { title: "한 팩씩 골라 담기", body: "먹을 만큼만 골라 가요." }],
  process: { title: "이용 순서", steps: ["① 고르기 — 진열대에서 골라요", "② 받기 — 봉투에 담아 드려요"] },
  closing: "오늘 저녁 반찬, 여기서 골라 가세요", closingSub: "퇴근길에 편하게 들러 주세요.", cta: "문의하기",
  menu: { title: "오늘의 반찬", intro: "", items: [{ name: "시금치나물", price: "3,000원" }, { name: "장조림", price: "6,000원" }, { name: "멸치볶음", price: "4,000원" }] },
};
function filledDraft(): LandingDraft {
  const base = landingDraftFromPlan(SOURCE);
  const copy = cleanPhotoPlan(normalizeHomepageCopy(RAW_COPY, { photos: false })!, "골목반찬");
  const draft = landingDraftSchema.parse(applyHomepageCopy(base, copy, { now: T0, industry: "반찬가게" }));
  return { ...draft, pageData: { ...draft.pageData!, pickPending: true } };
}
function siteOf(draft: LandingDraft, patch: Partial<LandingSiteRecord> = {}): LandingSiteRecord {
  return { id: "site-1", projectId: "project-1", slug: draft.slug, status: "draft", draft, publishedVersion: null, versions: [], customDomain: null, createdAt: T0, updatedAt: T0, metrics: { pageViews: 0, ctaClicks: 0, leads: 0, conversionRate: 0 }, ...patch };
}

type Calls = { generate: ImageRequest[]; reserve: string[]; stored: number; removed: string[]; saved: LandingDraft[] };
function deps(patch: Partial<AiDraftsDeps> = {}, calls: Calls = { generate: [], reserve: [], stored: 0, removed: [], saved: [] }): { deps: AiDraftsDeps; calls: Calls } {
  const engine: ImageEngine = { name: "fake-png", generate: async (request) => { calls.generate.push(request); return fakePngImageEngine.generate(request); } };
  return {
    calls,
    deps: {
      engine, model: "fake-png",
      consented: async () => true,
      limits: { account: 3, total: 60 },
      reserve: async (kind) => { calls.reserve.push(kind); return { ok: true, used: 1, release: async () => undefined }; },
      store: async () => { calls.stored += 1; return { url: `https://store.example/landing-images/u/draft-${calls.stored}.jpg`, path: `u/draft-${calls.stored}.jpg` }; },
      remove: async (paths) => { calls.removed.push(...paths); },
      allowHost: (url) => url.startsWith("https://store.example/"),
      allowDataUrl: false,
      save: async (draft) => { calls.saved.push(draft); return siteOf(draft, { updatedAt: "2026-12-18T01:00:40.000Z" }); },
      record: async () => undefined,
      random: seeded(7), now: () => "2026-12-18T01:00:39.000Z",
      ...patch,
    },
  };
}
const input = (site: LandingSiteRecord) => ({ userId: "user-1", ownerHash: "owner-1", site, expectedUpdatedAt: site.updatedAt, industry: "a small neighborhood side-dish shop" });

async function main() {
  await rule("① 색 묶음 — 글자↔바탕 7 · 글자↔옅은 띠 4.5 · 흰 글씨↔강조색 4.5 · 강조색↔바탕 3 이상", () => {
    for (const direction of LOOK_DIRECTIONS) {
      assert.ok(LOOK_PALETTES[direction].length >= 4, `${direction}: 고를 색이 넉넉하다`);
      for (const c of LOOK_PALETTES[direction]) {
        assert.ok(contrast(c.ink, c.paper) >= 7, `${direction} ${c.ink}/${c.paper} ${contrast(c.ink, c.paper).toFixed(2)}`);
        assert.ok(contrast(c.ink, c.soft) >= 4.5, `${direction} ${c.ink}/${c.soft}`);
        assert.ok(contrast("#ffffff", c.accent) >= 4.5, `${direction} 흰 글씨/${c.accent} ${contrast("#ffffff", c.accent).toFixed(2)}`);
        assert.ok(contrast(c.accent, c.paper) >= 3, `${direction} ${c.accent}/${c.paper}`);
      }
    }
  });

  await rule("② 설계도 셋 — 방향 셋이 하나씩 · 부를 때마다 다르다 · 첫 화면 맨 위 · 오시는 길 · 마무리 맨 아래 · 열 구역 모두", () => {
    const all = Object.values(LOOK_SECTIONS);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed += 1) {
      const looks = makeDesignLooks(seeded(seed));
      assert.deepEqual(looks.map((look) => look.direction), ["photo", "text", "bold"]);
      for (const look of looks) {
        assert.equal(look.order[0], LOOK_SECTIONS.hero);
        assert.deepEqual(look.order.slice(-2), [LOOK_SECTIONS.visit, LOOK_SECTIONS.closing]);
        assert.deepEqual([...look.order].sort(), [...all].sort(), "열 구역이 모두 한 번씩");
      }
      seen.add(JSON.stringify(looks.map(({ id: _id, ...rest }) => rest)));
    }
    assert.ok(seen.size >= 30, `40번 불러 서로 다른 셋이 ${seen.size}개 — 매번 달라야 한다`);
    /* 실제 무작위(Math.random) 두 번도 다르다 */
    assert.notDeepEqual(makeDesignLooks().map((look) => look.id), makeDesignLooks().map((look) => look.id));
  });

  await rule("③ 고르면 — 동네 가게 2 + 설계도 + 구역 순서 · 같은 글 · 예전 시안은 설계도를 뗀다 · 분위기 · 디자인을 바꾸면 쉰다", () => {
    const draft = filledDraft();
    const look = makeDesignLook("bold", seeded(3));
    const chosen = chooseHomepageDraft(draft, { page: LOOK_PAGE, theme: undefined, look }, T0);
    const data = landingPageDataSchema.parse(chosen.pageData);
    assert.equal(data.brainwave?.page, LOOK_PAGE);
    assert.deepEqual(data.look, look, "설계도가 저장된다(스키마를 지난다)");
    assert.deepEqual(data.brainwave?.order, look.order, "구역 순서 = 설계도");
    assert.equal(data.theme, undefined);
    assert.ok(Object.values(data.brainwave!.texts).includes("시금치나물"), "같은 AI 글");
    assert.equal(activeLook(data)?.id, look.id);
    assert.equal(landingLook(data).attributes["data-look-hero"], look.hero);
    assert.equal((landingLook(data).style as Record<string, string>)["--t-accent"], look.colors.accent);
    /* 예전 시안을 고르면 설계도가 남지 않는다 */
    const plain = draftForOption(chosen, { page: "0-290", theme: "warm" });
    assert.equal(plain.pageData?.look, undefined);
    /* 디자인이 다르면(설계도가 남아 있어도) 쉰다 — 예전 분위기 그대로 */
    assert.equal(activeLook({ ...data, brainwave: { ...data.brainwave!, page: "0-290" } }), null);
    assert.deepEqual(landingLook({ theme: "warm", brainwave: { page: "0-290" } }).attributes, {});
    /* 분위기(색) 고르기는 없다 — 색은 고른 디자인을 따라온다(2026-12-28 사장님 "색상은 왜 선택하며"). 그래서 설계도와 어긋난 색이 생기지 않는다 */
    const panel = read("components/homepage-kit-panel.tsx");
    assert.doesNotMatch(panel, /withTheme|HOMEPAGE_THEMES|theme\.id|delete next\.look/);
    /* 그려 두기 저장(lookDrafts.at)은 사장님 손이 아니다 — 고르는 화면이 그대로 보인다 */
    const drawn = { ...draft, pageData: { ...draft.pageData!, lookDrafts: { at: "2026-12-18T01:00:39.000Z", items: makeDesignLooks(seeded(5)).map((item) => ({ look: item, image: "" })) } } };
    assert.ok(needsHomepagePick(siteOf(drawn, { updatedAt: "2026-12-18T01:00:40.000Z" })));
    assert.equal(homepageLookOptions(drawn).length, 3);
    assert.equal(homepageLookOptions(draft).length, 0, "그려 둔 것이 없으면 예전 셋");
  });

  await rule("④ 지시문 — 설계도 순서 · 정확한 색 · 한글 글 그대로 · 전화번호 없음 · 4000자 안", () => {
    const moved = draftForOption(filledDraft(), { page: LOOK_PAGE, theme: undefined });
    const withPhone = { ...moved, pageData: { ...moved.pageData!, brainwave: { ...moved.pageData!.brainwave!, texts: { ...moved.pageData!.brainwave!.texts, "1:115": "010-1234-5678", "1:112": "서울 마포구 연남동 12" } } } };
    for (let seed = 1; seed <= 12; seed += 1) {
      for (const look of makeDesignLooks(seeded(seed))) {
        const prompt = mockupPrompt(look, mockupContent(withPhone, "a small neighborhood side-dish shop"));
        assert.ok(prompt.length <= AI_DRAFTS_PROMPT_MAX, `${prompt.length}자`);
        assert.ok(!prompt.includes("010-1234-5678") && !prompt.includes("1234"), "전화번호를 그림 AI 로 보내지 않는다");
        for (const color of [look.colors.accent, look.colors.paper, look.colors.ink]) assert.ok(prompt.includes(color), color);
        for (const text of ["시금치나물", "3,000원", "서울 마포구 연남동 12"]) assert.ok(prompt.includes(text), text);
        /* 구역 줄이 설계도 순서대로 */
        const menuAt = prompt.indexOf("시금치나물"), visitAt = prompt.indexOf("서울 마포구 연남동 12");
        assert.ok(menuAt < visitAt, "메뉴는 오시는 길보다 위");
        assert.match(prompt, /9:16/);
      }
    }
    /* 아주 긴 글이어도 한도 안 */
    const long = { ...withPhone, pageData: { ...withPhone.pageData!, brainwave: { ...withPhone.pageData!.brainwave!, texts: Object.fromEntries(Object.keys(withPhone.pageData!.brainwave!.texts).map((id) => [id, "가".repeat(900)])) } } };
    for (const look of makeDesignLooks(seeded(9))) assert.ok(mockupPrompt(look, mockupContent(long, "x")).length <= AI_DRAFTS_PROMPT_MAX);
  });

  await rule("⑤ 만들기 — 동의 · 엔진이 있으면 그림 셋(9:16) · 없으면 설계도만(구글 0) · 이미 그렸으면 0 · 충돌 · 한도", async () => {
    const site = siteOf(filledDraft());
    /* 그림 셋 */
    let run = deps();
    let reply = await runAiDrafts(input(site), run.deps);
    assert.equal(reply.status, 200);
    assert.equal(run.calls.generate.length, 3);
    for (const request of run.calls.generate) { assert.equal(request.aspect, "9:16"); assert.equal(request.shape, "portrait"); }
    assert.deepEqual(run.calls.reserve, ["landing-ai-drafts", "landing-ai-drafts-all"]);
    const saved = run.calls.saved[0];
    assert.equal(saved.pageData?.lookDrafts?.items.length, 3);
    assert.ok(saved.pageData!.lookDrafts!.items.every((item) => item.image.startsWith("https://store.example/")));
    assert.ok(landingPageDataSchema.safeParse(saved.pageData).success, "저장 모양이 스키마를 지난다");
    assert.equal(saved.pageData?.pickPending, true, "고르기 전 표시는 남는다");
    /* 동의 없음 · 엔진 없음 — 그리지 않고 하루 자리도 쓰지 않는다. 설계도 셋은 적는다 */
    for (const patch of [{ consented: async () => false }, { consented: async () => { throw new Error("x"); } }, { engine: null }] as Array<Partial<AiDraftsDeps>>) {
      run = deps(patch);
      reply = await runAiDrafts(input(site), run.deps);
      assert.equal(reply.status, 200);
      assert.equal(run.calls.generate.length, 0, "구글 호출 0");
      assert.equal(run.calls.reserve.length, 0, "하루 자리 0");
      assert.deepEqual(run.calls.saved[0].pageData?.lookDrafts?.items.map((item) => item.image), ["", "", ""]);
    }
    /* 하루 한도 — 그림 없이 설계도만 */
    run = deps({ reserve: async (kind) => { run.calls.reserve.push(kind); return { ok: false, reason: "limit" }; } });
    await runAiDrafts(input(site), run.deps);
    assert.equal(run.calls.generate.length, 0);
    assert.equal(run.calls.saved.length, 1);
    /* 이미 그렸으면 다시 그리지 않는다 */
    run = deps();
    reply = await runAiDrafts(input(siteOf(saved)), run.deps);
    assert.equal(run.calls.generate.length + run.calls.saved.length, 0);
    /* 화면이 본 초안과 다르면 409 · 아무것도 하지 않는다 */
    run = deps();
    reply = await runAiDrafts({ ...input(site), expectedUpdatedAt: "2026-12-18T00:59:00.000Z" }, run.deps);
    assert.equal(reply.status, 409);
    assert.equal(run.calls.generate.length, 0);
    /* 저장 충돌이면 올린 그림을 지운다 */
    run = deps({ save: async () => { throw new Error("LANDING_DRAFT_CONFLICT"); } });
    reply = await runAiDrafts(input(site), run.deps);
    assert.equal(reply.status, 409);
    assert.equal(run.calls.removed.length, 3);
    /* 우리 저장소가 아닌 주소는 넣지 않는다 */
    run = deps({ allowHost: () => false });
    await runAiDrafts(input(site), run.deps);
    assert.deepEqual(run.calls.saved[0].pageData?.lookDrafts?.items.map((item) => item.image), ["", "", ""]);
    assert.equal(run.calls.removed.length, 3);
  });

  await rule("⑥ 스위치 — 기본 꺼짐 · operators 는 운영자만 · \"1\" 은 모두(2026-12-18 사장님 '같이 열어' — 사진 스위치 \"1\" 과 같은 뜻) · 길은 AI 동의 문지기 표에", () => {
    const operator = { email: "rena35200@gmail.com" }, guest = { email: "guest@example.com" };
    assert.equal(homepageAiDraftsOpenTo(operator, {}), false);
    assert.equal(homepageAiDraftsOpenTo(operator, { [HOMEPAGE_AI_DRAFTS_ENV]: "operators" }), true);
    assert.equal(homepageAiDraftsOpenTo(guest, { [HOMEPAGE_AI_DRAFTS_ENV]: "operators" }), false);
    assert.equal(homepageAiDraftsOpenTo(null, { [HOMEPAGE_AI_DRAFTS_ENV]: "operators" }), false);
    assert.equal(homepageAiDraftsOpenTo(guest, { [HOMEPAGE_AI_DRAFTS_ENV]: "1", NODE_ENV: "production" }), true, "운영에서도 '1'은 모두");
    assert.equal(homepageAiDraftsOpenTo(null, { [HOMEPAGE_AI_DRAFTS_ENV]: "1", NODE_ENV: "production" }), false, "로그인 전에는 닫힘");
    assert.equal(homepageAiDraftsOpenTo(guest, { [HOMEPAGE_AI_DRAFTS_ENV]: "yes", NODE_ENV: "production" }), false, "그 밖의 값은 꺼짐");
    assert.equal(homepageAiDraftsOpenTo(guest, { [HOMEPAGE_AI_DRAFTS_ENV]: "1", SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "prelaunch" }), true);
    assert.ok(AI_CONSENT_ROUTES.some((item) => item.path === "/api/projects/[projectId]/landing/ai-drafts"));
    assert.ok(aiConsentRoute("/api/projects/abc/landing/ai-drafts", "POST"));
    const route = read("app/api/projects/[projectId]/landing/ai-drafts/route.ts");
    assert.ok(route.indexOf("homepageAiDraftsOpenTo(identity)") < route.indexOf("checkLandingEditAccess("), "스위치가 닫히면 아무것도 읽기 전에 404");
    assert.match(route, /consented: \(\) => photoConsentGiven\(photoConsentStore\(\), userId\)/, "구글 전송 동의를 계정 기록에서 읽는다");
    assert.match(route, /keepPickPending: true/);
  });

  await rule("⑦ 모양 CSS 는 [data-look-*] 표시 아래에만 — 예전 페이지는 바뀌지 않는다", () => {
    const css = read("components/brainwave-business-local2.module.css");
    const start = css.indexOf("/*\n * AI 시안 설계도");
    assert.ok(start > 0);
    const rules = css.slice(start).replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((line) => line.trim()).filter(Boolean);
    assert.ok(rules.length > 20);
    /* 맨 [data-look] 은 쓰지 않는다 — 앱의 다른 칸(TalkFrame data-look="toss" · 내 정보 "summary")에도 붙어 있다(검토) */
    for (const line of rules) assert.match(line, /^:global\(\[data-look-[a-z]+(="[a-z]+")?\]\) /, line);
    /* 표시 이름 = 설계도가 거는 이름 */
    const attrs = Object.keys(lookAttributes(makeDesignLook("photo", seeded(1))));
    for (const name of ["data-look-dir", "data-look-font", "data-look-hero", "data-look-menu", "data-look-reviews", "data-look-closing"]) assert.ok(attrs.includes(name), name);
    /* 세 곳(공개 페이지 · 편집 화면 · 카드 렌더러)이 같은 함수로 건다 */
    for (const file of ["components/public-landing-client.tsx", "components/brainwave-editor.tsx", "components/landing-blocks.tsx"]) assert.match(read(file), /landingLook\(/, file);
  });

  await rule("⑧ 고르는 화면 — 시안 그림이 있으면 그 그림(잘라 내지 않음) · 없으면 실제 페이지 · 이름 · 문구 다섯 언어", () => {
    const picker = read("app/plan/homepage/HomepagePickThree.tsx");
    assert.match(picker, /options\[i\]\.image \? <img className=\{styles\.mockup\} src=\{options\[i\]\.image\} alt="" data-pick-mockup="" \/> : <div className=\{styles\.pair\}><div className=\{styles\.whole\}><ScaledHomepage draft=\{item\} fit \/>/);
    assert.match(read("app/plan/homepage/HomepagePickThree.module.css"), /\.mockup \{[^}]*object-fit: contain;/);
    assert.match(picker, /const optionKey = \(option: HomepageDraftOption\) => option\.look\?\.id \?\?/, "셋이 같은 디자인이라 열쇠는 설계도 id");
    const names = makeDesignLooks(seeded(2)).map((look) => { const keys = homepagePickNameKeys({ page: LOOK_PAGE, theme: undefined, look }); return `${CATALOGS.ko[keys.mood as keyof typeof CATALOGS.ko]} ${CATALOGS.ko[keys.design as keyof typeof CATALOGS.ko]}`; });
    assert.deepEqual(names, ["사진 중심 시안", "글 중심 시안", "색상 강조 시안"]);
    for (const locale of ["ko", "en", "ja", "zh", "vi"] as const) {
      const table = CATALOGS[locale] as Record<string, string>;
      for (const key of ["homepage.pick.look.photo", "homepage.pick.look.text", "homepage.pick.look.bold", "homepage.pick.look.design", "homepage.pick.drafting", "homepage.pick.mockupNote"]) assert.ok(table[key]?.trim(), `${locale} ${key}`);
    }
    const screen = read("app/plan/homepage/HomepageScreen.tsx");
    assert.match(screen, /if \(!latest \|\| latest\.draft\.pageData\?\.lookDrafts\?\.items\.length/, "그려 둔 초안이면 다시 부르지 않는다");
    /* 검토에서 고친 것 — 글 채우기가 안 된 초안엔 그리지 않는다 · 스위치가 닫힌 계정은 부르지도 않는다 · 답이 없으면 시간 안에 끊고 고르는 화면으로 */
    assert.match(screen, /if \(!aiDraftsRef\.current \|\| !latest\.draft\.pageData\?\.aiFill\) return;/);
    assert.match(screen, /fetchWithTimeout\(`\/api\/projects\/\$\{targetProjectId\}\/landing\/ai-drafts`[^\n]*\}, AI_DRAFTS_WAIT_MS\)/);
    assert.match(screen, /aiDraftsRef\.current = data\.aiDrafts === true;/);
    const landingRoute = read("app/api/plan/landing/route.ts");
    assert.equal(landingRoute.match(/aiDrafts: homepageAiDraftsOpenTo\(identity\)/g)?.length, 1, "만들기 · 불러오기 답에 스위치 열림을 싣는다(한 곳에서)");
    assert.match(landingRoute, /const entitlement = \{ editable: editableFor\(identity\), planPaid: access\.paid, aiDrafts: homepageAiDraftsOpenTo\(identity\) \};/);
    /* 고르면 시안 그림 주소는 초안에서 뺀다 — 공개 페이지 자료에 딸려 가지 않게 */
    const looks = makeDesignLooks(seeded(3));
    const filled = filledDraft();
    const drawn = { ...filled, pageData: { ...filled.pageData!, lookDrafts: { at: "2026-12-18T00:00:00.000Z", items: looks.map((look) => ({ look, image: "https://x.example/a.jpg" })) } } } as LandingDraft;
    const chosen = chooseHomepageDraft(drawn, homepageLookOptions(drawn)[0], "2026-12-18T00:01:00.000Z");
    assert.equal(chosen.pageData?.lookDrafts, undefined);
    assert.equal(chosen.pageData?.look?.id, looks[0].id);
  });

  await rule("⑩ 동의는 그리기 전에 — 쓸 수 있는데 아직이면 시트로 묻고, 답한 뒤에 그린다(거절이면 그림 없이 설계도만)", () => {
    assert.equal(draftsStepBeforePick({ photosAvailable: true, photosConsent: "none" }), "ask");
    assert.equal(draftsStepBeforePick({ photosAvailable: true }), "ask");
    assert.equal(draftsStepBeforePick({ photosAvailable: true, photosConsent: "agreed" }), "draw");
    assert.equal(draftsStepBeforePick({ photosAvailable: true, photosConsent: "declined" }), "draw", "거절한 계정에는 다시 묻지 않는다(서버가 그림 없이 설계도만)");
    assert.equal(draftsStepBeforePick({ photosAvailable: false }), "draw", "그림 엔진이 없으면 묻지 않는다");
    assert.equal(draftsStepBeforePick(null), "draw");
    const screen = read("app/plan/homepage/HomepageScreen.tsx");
    assert.match(screen, /draftsStepBeforePick\(photoReply\.current\) === "ask"/);
    assert.match(screen, /setPhotoSheet\(\{ saving: false, failed: "", when: "drafts" \}\)/, "그리기 전 시트는 따로 표시한다");
    assert.match(screen, /if \(photoSheet\.when === "drafts"\) \{/, "그리기 전 시트의 답은 사진 만들기로 바로 잇지 않고 그리기로 돌아간다");
    assert.match(screen, /photoReply\.current = \{ \.\.\.photoReply\.current, photosConsent: agreed \? "agreed" : "declined" \}/, "고른 뒤 다시 묻지 않는다");
    assert.match(screen, /void readPhotoReply\(data\.projectId\)\.then\(\(\) => drawPickDrafts\(data\.projectId\)\)\.finally\(toPick\)/, "동의 상태를 읽은 뒤에 그린다");
  });

  await rule("⑪ 시안 그림 지우기 — 고르면(초안에서 빠지면) · 홈페이지를 지우면 저장소에서 지운다 · 우리 저장소 주소만", () => {
    const looks = makeDesignLooks(seeded(4));
    const base = filledDraft();
    const pathOf = (url: string) => url.startsWith("https://s.example/b/") ? url.slice("https://s.example/b/".length) : null;
    const before = { ...base, pageData: { ...base.pageData!, lookDrafts: { at: "2026-12-18T00:00:00.000Z", items: [
      { look: looks[0], image: "https://s.example/b/u/ai-1.jpg" }, { look: looks[1], image: "https://evil.example/x.jpg" }, { look: looks[2], image: "" }] } } } as LandingDraft;
    assert.deepEqual(droppedMockupPaths(before, chooseHomepageDraft(before, homepageLookOptions(before)[0], "2026-12-18T00:01:00.000Z"), pathOf), ["u/ai-1.jpg"], "고르면 지운다 · 남의 주소 · 빈 칸은 건드리지 않는다");
    assert.deepEqual(droppedMockupPaths(before, before, pathOf), [], "그대로면 지우지 않는다");
    assert.deepEqual(droppedMockupPaths(before, null, pathOf), ["u/ai-1.jpg"], "홈페이지를 지우면 지운다");
    assert.deepEqual(droppedMockupPaths(base, null, pathOf), []);
    const put = read("app/api/projects/[projectId]/landing/route.ts");
    assert.ok(put.indexOf("getLandingForProject(projectId, identity.hash)") < put.indexOf("saveLandingDraft(projectId"), "저장 전에 예전 초안을 읽는다");
    assert.match(put, /Date\.now\(\) - pickedAt < 60_000/, "시안을 막 고른 저장에서만 더 읽는다");
    assert.match(put, /removeLandingImages\(droppedMockupPaths\(previous\?\.draft, site\.draft, \(url\) => landingImagePathOf\(url, identity\.userId\)\)\)/, "저장이 된 뒤에 · 내 폴더 것만 지운다");
    const del = read("app/api/projects/[projectId]/route.ts");
    assert.match(del, /removeLandingImages\(droppedMockupPaths\(landing\?\.draft, null, \(url\) => landingImagePathOf\(url, identity\.userId\)\)\)/);
    assert.ok(del.indexOf("deleteProject(projectId") < del.indexOf("removeLandingImages("), "프로젝트를 지운 뒤에 지운다");
    assert.match(read("lib/account-delete.ts"), /await removeOwnAiImages\(supabase, userId\)/, "탈퇴하면 내 폴더의 AI 그림도 지운다");
    /* 내 폴더의 AI 그림만 — 남의 폴더 · 손으로 올린 사진 · 남의 주소 · 주인 없음은 null */
    const BASE = "https://proj.supabase.co/storage/v1/object/public/landing-images/";
    const client = { storage: { from: () => ({ getPublicUrl: (name: string) => ({ data: { publicUrl: BASE + name } }) }) } } as unknown as Parameters<typeof landingImagePathOf>[2] extends infer D ? D extends { client?: infer C } ? C : never : never;
    const own = (url: string, owner: string | null) => landingImagePathOf(url, owner, { client });
    assert.equal(own(`${BASE}user1/ai-abc.jpg`, "user1"), "user1/ai-abc.jpg");
    assert.equal(own(`${BASE}user2/ai-abc.jpg`, "user1"), null, "남의 폴더");
    assert.equal(own(`${BASE}user1/photo.jpg`, "user1"), null, "손으로 올린 사진");
    assert.equal(own(`${BASE}user1/x/ai-abc.jpg`, "user1"), null);
    assert.equal(own("https://evil.example/landing-images/user1/ai-abc.jpg", "user1"), null);
    assert.equal(own(`${BASE}user1/ai-abc.jpg`, null), null);
    assert.equal(landingImagePathOf(`${BASE}user1/ai-abc.jpg`, "user1", { client: null }), null, "저장소가 없으면 아무것도");
  });

  await rule("⑫ 지시문 — 글 속 전화번호 꼴은 지우고 보낸다(주소 · 영업시간 칸에 섞여도)", () => {
    const content = mockupContent(filledDraft(), "bakery");
    const withPhone = { ...content, texts: { ...content.texts, "1:112": "서울 마포구 연남로 1 (문의 010-1234-5678)", "1:114": "매일 9시~21시 · 02 345 6789 · 대표 1588-1234 · +82 10-2222-3333", "1:13": "한 팩 22,000원 · 2026.12.18 문 열어요" } };
    const prompt = mockupPrompt(makeDesignLook("photo", seeded(5)), withPhone);
    assert.doesNotMatch(prompt, /010-1234-5678|345 6789|1588-1234|2222-3333|\+82/);
    assert.match(prompt, /22,000원/, "가격은 그대로");
    assert.match(prompt, /2026\.12\.18/, "날짜는 그대로");
    assert.match(prompt, /연남로/);
  });

  await rule("⑨ 신뢰성 시험 목록에 올라 있다", () => {
    assert.match(read("scripts/reliability-tests.mts"), /suites\.push\("homepage-ai-looks"\)/);
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("homepage-ai-looks: all rules passed");
}

void main();
