import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CATALOGS } from "../lib/i18n";
import { inquiryCategories } from "../lib/support-chat/inquiry";
import { TALK_ASKS, talkAskHref } from "../lib/talk/asks";

/*
 * 하위 화면 2차 시안(사장님 2026-12-16) — 대화 프로필 · 문의 · 문제 알리기 · 손님 문의.
 * 예전 모양 = 한 일 빈 화면은 작은 그림 하나와 빈 자리 · 문의 유형은 고르는 목록(select) · 손님 문의 빈 화면은 아이콘 + 제목 + 단추 하나.
 * 새 모양 = 흰 바탕 · 강조색은 짙은 초록(--ui-accent) 하나 · 채운 단추는 검정(2026-12-25 새 모양 lib/look/editorial.json) · 옅은 기운 칸 · 가는 선 · 선 아이콘. 값은 우리가 정한 것(lib/look/sub-v2-help.json) — 참고 앱을 잰 값이 아니다.
 *   H1 대화 프로필  한 일이 비었을 때: 제목 · 설명 → 맡길 수 있는 일 카드 셋(아이콘 + 이름 + 한 줄, 누르면 대화 초안) → 검정 단추(대화로). 기억 칸 빈 화면 · 대화 화면은 그대로
 *   H2 문의        흰 바탕 · 굵은 물음 한 줄 · 문의 유형은 아이콘 칸(실제 라디오 묶음 — 보내는 값 · 접수 길은 그대로) · 휴대폰 2열
 *   H3 손님 문의    공개한 홈페이지가 없으면 세 걸음 안내(① 홈페이지 만들기 + 단추 ② 공개하기 ③ 손님 문의 받기). 다른 빈 화면은 공통 EmptyState 그대로
 *   H4 글          새 글은 번역 표(다섯 언어)에서 읽고, 손님 글에 시험 · 테스트 · 영어가 없다
 * 기능 · 누르는 곳은 그대로(화면 코드의 data-* 자리는 다른 규칙 시험이 본다). 값을 실제 화면에서 재는 일은 scripts/ui-rules.d/profile-tabs.mjs.
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
/** @media 밖의 규칙 하나 */
function decl(css: string, selector: string, source = bare(css).replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "")): Record<string, string> {
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of source.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  }
  if (!hit) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
  return out;
}
/** 휴대폰 묶음(@media (max-width:…)) 안의 규칙 하나 */
function phoneDecl(css: string, width: string, selector: string): Record<string, string> {
  const blocks = [...bare(css).matchAll(/@media \(max-width:\s*([0-9]+px)\)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)].filter((hit) => hit[1] === width).map((hit) => hit[2]).join("\n");
  return decl(css, selector, blocks);
}
const tight = (value: string | undefined) => (value ?? "").replace(/\s+/g, "");
const same = (actual: string | undefined, expected: string, what: string) => assert.equal(tight(actual), tight(expected), what);
const L = JSON.parse(read("lib/look/sub-v2-help.json"));
const E = JSON.parse(read("lib/look/editorial.json"));
const KEYS = ["profile.done.suggest.title", ...L.profile.asks.flatMap((ask: string) => [`profile.done.suggest.${ask}`, `profile.done.suggest.${ask}.line`]), "support.heading", ...L.inquiries.steps.flatMap((step: string) => [`inquiries.step.${step}`, `inquiries.step.${step}.line`])];

rule("H1 대화 프로필 — 한 일 빈 화면: 맡길 수 있는 일 카드 셋 + 검정 단추, 기억 칸 · 대화 화면은 그대로", () => {
  const page = read("app/plan/talk/profile/ProfileTabs.tsx"), css = read("app/plan/talk/profile/tabs.module.css");
  const asks = [...page.slice(page.indexOf("const PROFILE_ASKS"), page.indexOf("export function ProfileDone")).matchAll(/ask: "([a-z]+)"/g)].map((hit) => hit[1]);
  assert.deepEqual(asks, L.profile.asks, "카드 셋 = 사업계획서 · 서류 · 홈페이지");
  for (const ask of asks) assert.equal(talkAskHref(ask as keyof typeof TALK_ASKS), `/plan/talk?ask=${ask}`, `${ask}: 대화 초안 표에 있는 열쇠`), assert.ok(TALK_ASKS[ask as keyof typeof TALK_ASKS]);
  assert.match(page, /<Link href=\{talkAskHref\(ask\)\} className=\{styles\.askCard\} data-profile-ask=\{ask\}>/, "카드는 누르면 대화 초안(죽은 단추 없음)");
  assert.match(page, /<Link href="\/plan\/talk" className=\{styles\.askButton\} data-profile-done-button="">\{tr\("profile\.done\.empty\.button"\)\}/, "주 단추 = 대화로 부탁하기");
  assert.match(page, /className=\{styles\.askTitle\} data-profile-done-title="">\{tr\("profile\.done\.empty\.title"\)\}/); assert.match(page, /className=\{styles\.askText\} data-profile-done-text="">\{tr\("profile\.done\.empty\.text"\)\}/);
  assert.match(page, /if \(kind === "done"\) return <div className=\{styles\.ask\} data-profile-done="">/, "새 모양은 한 일 칸만");
  assert.match(page, /return <div className=\{styles\.done\} data-profile-done="">\s*<svg className=\{styles\.doneArt\}/, "기억 칸 빈 화면은 실측 모양 그대로");
  assert.ok(!/맡긴 일 0|진행 중/.test(page.replace(/\/\*[\s\S]*?\*\//g, "")), "셀 수 없는 수(맡긴 일 · 진행 중)를 지어 넣지 않는다");
  const root = decl(css, ".ask");
  same(root["--help-accent"], L.accentValue, "강조색 글 · 아이콘"); same(root["--help-fill"], L.fillValue, "단추 바탕"); assert.equal(L.fillValue, E.button.fill, "단추 바탕 = 새 모양 채움");
  same(decl(css, ':global(html[data-app-theme="dark"]) .ask')["--help-accent"], L.accentDark, "어두운 화면 아이콘은 밝은 강조색(토큰이 바꾼다)");
  assert.ok(!/data-app-theme="dark"[^{]*\{[^}]*--help-fill:/.test(css), "어두운 화면에서 단추 바탕만 따로 바꾸지 않는다 — 채움과 그 위 글은 토큰이 함께 바꾼다");
  const card = decl(css, ".askCard");
  assert.equal(card.border, L.hair); assert.equal(card["border-radius"], L.profile.cardRadius); assert.equal(card["min-height"], L.profile.cardMin); assert.equal(card.background, "var(--ui-card)");
  assert.ok(parseFloat(card["min-height"]) >= parseFloat(L.tap), "카드는 누르는 자리 44 이상");
  const icon = decl(css, ".askIcon");
  assert.equal(icon.width, L.profile.icon); assert.equal(icon.height, L.profile.icon); assert.equal(icon["border-radius"], L.profile.iconRadius); same(icon.background, L.tint, "아이콘 칸 = 옅은 기운"); assert.equal(icon.color, L.accent);
  const button = decl(css, ".askButton");
  assert.equal(button["min-height"], L.profile.button); assert.equal(button.height, undefined, "큰 글씨에서 잘리지 않게 고정 높이 없음"); assert.equal(button["border-radius"], L.profile.buttonRadius); assert.equal(button.background, L.fill); assert.equal(button.color, L.onFill, "채움 위 글"); assert.equal(L.onFill, E.button.onFill, "채움 위 글 = 새 모양(어두운 화면에서는 짙은 글)"); assert.equal(L.profile.buttonRadius, E.button.radius); assert.equal(button.width, "100%");
  assert.match(css, /\.askCard:focus-visible, \.askButton:focus-visible \{ outline:/, "키보드 초점 테두리");
  assert.ok(css.includes(L.mark), "프로필 칸 CSS 에 2차 시안 표시");
  assert.ok(!read("app/plan/talk/talk.module.css").includes(L.mark), "대화 화면 CSS 는 건드리지 않는다");
});

rule("H2 문의 · 문제 알리기 — 흰 바탕 · 굵은 물음 · 문의 유형은 칩 한 줄(라디오 묶음), 접수 길은 그대로", () => {
  const page = read("app/account/support/SupportCenter.tsx"), css = read("app/account/support/support.module.css");
  assert.match(page, new RegExp(`<SubScreen id="support" title=\\{SUPPORT_TITLE\\} tone="${L.support.tone}">`), "흰 바탕");
  assert.match(page, /<h2 className=\{styles\.heading\} data-support-heading="">\{tr\("support\.heading"\)\}<\/h2>\s*<p>궁금한 점을 남기면 이 화면에서 답을 드려요\.<\/p>/, "굵은 물음 + 있던 안내 한 줄");
  assert.match(page, /<SettingsRow stack title="문의 유형" titleId="support-category-label">\s*<div className=\{styles\.types\} role="radiogroup" aria-labelledby="support-category-label"/, "라디오 묶음 · 이름은 행 제목");
  assert.match(page, /\{inquiryCategories\.map\(category => \{ const Icon = SUPPORT_TYPE_ICON\[category\.value\];/, "있는 유형을 모두 칸으로");
  assert.match(page, /<input type="radio" name="support-category" value=\{category\.value\} checked=\{draft\.category === category\.value\} disabled=\{busy\} onChange=\{event => edit\(\{ category: inquiryCategory\(event\.target\.value\) \}\)\} \/>/, "고른 값은 예전과 같은 길(edit · inquiryCategory)");
  const icons = page.match(/const SUPPORT_TYPE_ICON: Record<InquiryCategory, LucideIcon> = \{([^}]*)\}/)?.[1] ?? "";
  assert.deepEqual([...icons.matchAll(/([a-z]+):/g)].map((hit) => hit[1]).sort(), inquiryCategories.map((item) => item.value).sort(), "유형마다 아이콘 하나");
  assert.ok(!/<Select\b|<select\b/.test(page), "고르는 목록(select)은 없다");
  assert.match(page, /<SettingsCard as="form" onSubmit=\{submit\} aria-busy=\{busy\}>/); assert.match(page, /type="submit" disabled=\{busy \|\| !draft\.subject\.trim\(\) \|\| !draft\.message\.trim\(\)\}/, "접수 단추 · 막는 조건 그대로");
  assert.match(page, /inquirySchema\.safeParse\(draft\)/); assert.match(page, /<SettingsHelpLink href="\/plan\/info">이용 안내<\/SettingsHelpLink>/); assert.match(page, /\{ value: "write", label: "문의하기" \}, \{ value: "history", label: "문의 내역", count: inquiryCount \}/);
  same(decl(css, ".page")["--help-accent"], L.accentValue, "강조색 아이콘");
  same(decl(css, ':global(html[data-app-theme="dark"]) .page')["--help-accent"], L.accentDark, "어두운 화면은 밝은 강조색(토큰이 바꾼다)");
  assert.equal(decl(css, ".heading")["font-size"], L.support.heading); assert.equal(decl(css, ".heading")["font-weight"], "700");
  // 2026-12-20 마지막 다듬기: 큰 칸(76 · 2열) → 옆으로 밀리는 칩 한 줄(44). 값은 같은 표 L.support 에서 — 같은 세기로 다시 적었다
  const tile = decl(css, ".typeTile");
  assert.equal(tile["min-height"], L.support.tile); assert.equal(tile["border-radius"], L.support.tileRadius); assert.equal(L.support.tileRadius, E.chip.radius, "칩 모서리 = 새 모양"); assert.equal(tile.background, L.support.chip, "고르지 않은 칩 = 칩 바탕"); assert.equal(tile.flex, "none", "칩은 줄어들지 않는다");
  assert.ok(parseFloat(tile["min-height"]) >= parseFloat(L.tap), "칩은 누르는 자리 44 이상");
  const radio = decl(css, ".typeTile input[type=radio]");
  assert.equal(radio.opacity, "0"); assert.equal(radio.inset, "0"); assert.ok(!("display" in radio) && !("visibility" in radio), "라디오는 숨기지 않고 투명하게 — 키보드 · 읽기 프로그램이 닿는다");
  const checked = decl(css, ".typeTile:has(:checked)");
  same(checked.background, L.tint, "고른 칩 = 옅은 기운"); assert.equal(checked.color, L.accent, "고른 칩 = 강조색 글"); same(checked["box-shadow"], `inset 0 0 0 1px ${L.accent}`, "고른 칩 = 강조색 테");
  assert.match(decl(css, ".typeTile:has(:focus-visible)").outline, /var\(--app-focus-ring\)/, "키보드 초점 테두리");
  const types = decl(css, ".types");
  assert.equal(types.display, L.support.row.display); assert.equal(types["flex-wrap"], L.support.row.wrap, "한 줄"); assert.equal(types["overflow-x"], L.support.row.overflow, "옆으로 밀린다");
  assert.throws(() => phoneDecl(css, L.support.phone, ".types"), /규칙이 없어요/, "휴대폰에서 다시 격자로 바꾸지 않는다");
  assert.ok(css.includes(L.mark));
});

rule("H3 손님 문의 — 공개한 홈페이지가 없으면 세 걸음 안내, 다른 빈 화면은 그대로", () => {
  const page = read("app/plan/inquiries/page.tsx"), css = read("app/plan/inquiries/page.module.css");
  const steps = [...(page.match(/const GUIDE_STEPS = \[(.*)\] as const;/)?.[1] ?? "").matchAll(/id: "([a-z]+)"/g)].map((hit) => hit[1]);
  assert.deepEqual(steps, L.inquiries.steps, "① 만들기 ② 공개하기 ③ 문의 받기");
  assert.match(page, /const noSite = items\?\.length === 0 && published === 0;/, "문의도 없고 공개한 홈페이지도 없을 때만");
  assert.match(page, /shown\.length === 0 \? \(noSite \? <div className=\{styles\.guide\} data-inquiries-guide="">\s*<p className=\{styles\.guideTitle\} data-inquiries-guide-title="">\{emptyTitle\}<\/p>\s*<ol className=\{styles\.steps\}>/, "제목은 그대로 · 걸음은 차례 목록");
  assert.match(page, /\{id === "make" && <span className=\{styles\.stepAction\}><AppButton variant="primary" href=\{recentPlanId \? homepageHref\(recentPlanId\) : "\/plan\/chat\?new=1"\}>홈페이지 만들기</, "첫 걸음에 있던 검정 단추(같은 주소)");
  assert.equal(decl(read("app/plan/inquiries/page.module.css"), ".stepAction > *")["white-space"], "nowrap", "걸음 단추는 한 줄 — 좁은 화면에서도 두 줄로 꺾이지 않는다(2026-12-16 사장님)");
  assert.equal(page.match(/<AppButton variant="primary" href=\{recentPlanId \? homepageHref\(recentPlanId\)/g)?.length, 1, "홈페이지 만들기 단추는 하나");
  assert.match(page, /<\/div> : <EmptyState icon=\{Inbox\} heading="p" title=\{emptyTitle\}/, "다른 빈 화면은 공통 EmptyState");
  assert.match(page, /<BusinessAppChrome title="손님 문의" active="inquiries"/); assert.match(read("app/plan/inquiries/use-inquiries.ts"), /export function useInquiries/);
  same(decl(css, ".guide")["--help-accent"], L.accentValue, "강조색 아이콘"); same(decl(css, ':global(html[data-app-theme="dark"]) .guide')["--help-accent"], L.accentDark, "어두운 화면은 밝은 강조색(토큰이 바꾼다)");
  assert.equal(decl(css, ".guideTitle")["font-size"], L.inquiries.title);
  const icon = decl(css, ".stepIcon");
  assert.equal(icon.width, L.inquiries.icon); assert.equal(icon.height, L.inquiries.icon); assert.equal(icon["border-radius"], L.inquiries.iconRadius); same(icon.background, L.tint, "아이콘 칸 = 옅은 기운"); assert.equal(icon.color, L.accent);
  assert.equal(decl(css, ".step:not(:last-child)::before").background, "var(--ui-hair)", "걸음 사이는 가는 선");
  assert.equal(phoneDecl(css, L.inquiries.phone, ".wrap[data-empty] .list:has(.guide)")["align-content"], "start", "휴대폰은 위에서부터");
  assert.ok(css.includes(L.mark));
});

rule("H4 글 — 새 글은 번역 표 다섯 언어에 있고, 손님 글에 시험 · 테스트 · 영어 · 지킬 수 없는 약속(몇 분 만에)이 없다", () => {
  for (const [locale, table] of Object.entries(CATALOGS)) for (const key of KEYS) assert.ok(((table as Record<string, string>)[key] ?? "").trim().length > 0, `${locale}: ${key}`);
  for (const key of KEYS) {
    const text = (CATALOGS.ko as Record<string, string>)[key];
    assert.ok(!/시험|테스트|[A-Za-z]|[0-9]+\s*분/.test(text), `${key}: ${text}`);
    assert.ok(!/[가-힣]/.test((CATALOGS.en as Record<string, string>)[key]), `${key}: 영어 표에 한국어`);
  }
  for (const file of ["app/plan/talk/profile/ProfileTabs.tsx"]) assert.deepEqual([...read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").matchAll(/"([^"\n]*[가-힣][^"\n]*)"/g)].map((hit) => hit[1]), [], `${file}: 화면 글은 번역 표에서`);
});

if (failed) { console.log(`\nrule-sub-v2-help: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-sub-v2-help: ok");
