import { PUBLIC_SAMPLE } from "../lib/plan-builder/sample-id";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { INTRO_SITE_ENV, INTRO_SITE_OPEN_ENV, INTRO_SITE_PREVIEW_COOKIE, introLayerOpacity, introSiteChoice } from "../lib/landing/intro-site";

/*
 * 새 소개 화면(참고 앱 소개 사이트 실측판) — PR 마다 크롬 없이 지키는 것. 실제 화면에서 계산된 값으로 다시 재는 것은 scripts/ui-rules-intro-site.mjs(화면 규칙 intro-site(scripts/ui-rules.d)).
 *   1) 스위치: 기본 꺼짐. INTRO_SITE_ENABLED=1 + 운영자만, INTRO_SITE_OPEN_TO_ALL=1 이면 모두(그때도 ENABLED 가 있어야). 미리보기 쿠키는 합성 미리보기에서만 듣는다.
 *      꺼져 있으면 첫 화면은 지금 그대로(같은 부품 · 같은 법정 바닥글 · 로그인하면 /plan) — 로그인도 읽지 않는다.
 *   2) 뒤판 색 층의 진하기 = clamp((0.70 × 화면 높이 − 구간 윗변) / (0.45 × 화면 높이), 0, 1) — 실측 표의 값과 같은 식
 *   3) CSS 의 크기 · 글자 · 색 · 움직임 값이 실측 표(lib/landing/intro-site-measured.json)와 같다(휴대폰 기본 · 701px 부터 넓은 화면)
 *   4) 링크는 있는 화면 · 있는 파일 · 같은 쪽 구간으로만. 참고 앱의 그림 · 영상 · 이름은 없다(우리 화면 캡처 · 우리 영상만)
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const has = (path: string) => existsSync(new URL(`../${path}`, import.meta.url));
const M = JSON.parse(read("lib/landing/intro-site-measured.json"));
const css = read("components/intro-site/intro-site.module.css");
const tsx = read("components/intro-site/intro-site.tsx");
const page = read("app/page.tsx");
const home = read("app/home-page.tsx");
const sections = read("components/home-prompt-sections.tsx");

/** CSS 한 규칙의 선언 — 선택자가 글자 그대로 같은 것. wide 면 @media (min-width: 701px) 안 */
function decl(selector: string, wide = false): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let body = bare;
  if (wide) {
    // 넓은 화면 블록이 여럿이면(앱 받기 부품은 파일 끝에 따로) 모두 이어 읽는다
    body = "";
    for (let at = bare.indexOf("@media (min-width: 701px)"); at >= 0; at = bare.indexOf("@media (min-width: 701px)", at + 1)) {
      let depth = 0, start = bare.indexOf("{", at), end = start;
      for (let i = start; i < bare.length; i += 1) { if (bare[i] === "{") depth += 1; if (bare[i] === "}") { depth -= 1; if (!depth) { end = i; break; } } }
      body += bare.slice(start + 1, end);
    }
    assert.ok(body, "넓은 화면 @media (min-width: 701px) 가 없다");
  } else {
    body = bare.replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "").replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  }
  for (const [, sel, inner] of body.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map(part => part.trim()).filter(Boolean).map(part => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  throw new Error(`'${selector}'${wide ? "(넓은 화면)" : ""} 규칙이 없다`);
}
const px = (value: number | string) => typeof value === "number" ? `${value}px` : value;
/** 선언 값 비교 — 띄어쓰기 · 0 앞 점(.13 = 0.13)은 같은 값으로 본다 */
const norm = (value: string) => value.replace(/\s+/g, " ").replace(/(^|[^\d])\.(\d)/g, "$10.$2").replace(/,\s*/g, ", ").trim();
function expect(selector: string, prop: string, want: number | string, wide = false) {
  const got = decl(selector, wide)[prop];
  assert.ok(got !== undefined, `${selector}${wide ? "(넓은)" : ""} 에 ${prop} 가 없다`);
  assert.equal(norm(got), norm(px(want)), `${selector}${wide ? "(넓은)" : ""} ${prop} = ${got}, 실측 ${px(want)}`);
}

rule("스위치 — 기본 꺼짐 · 운영자만 · 모두에게는 두 값이 다 있어야 · 미리보기 쿠키", () => {
  assert.deepEqual(introSiteChoice({ env: {}, operator: true, preview: false }), { on: false, keepSignedIn: false }, "환경값이 없으면 운영자에게도 꺼짐");
  assert.deepEqual(introSiteChoice({ env: { [INTRO_SITE_ENV]: "1" }, operator: false, preview: false }), { on: false, keepSignedIn: false }, "켜도 손님에게는 꺼짐");
  assert.deepEqual(introSiteChoice({ env: { [INTRO_SITE_ENV]: "1" }, operator: true, preview: false }), { on: true, keepSignedIn: true }, "운영자는 로그인해 있어도 새 소개 화면");
  assert.deepEqual(introSiteChoice({ env: { [INTRO_SITE_ENV]: " 1 ", [INTRO_SITE_OPEN_ENV]: "1" }, operator: false, preview: false }), { on: true, keepSignedIn: false }, "모두에게 열면 손님도 — 로그인한 손님은 지금처럼 /plan");
  assert.deepEqual(introSiteChoice({ env: { [INTRO_SITE_OPEN_ENV]: "1" }, operator: false, preview: false }), { on: false, keepSignedIn: false }, "OPEN_TO_ALL 만으로는 켜지지 않는다");
  assert.deepEqual(introSiteChoice({ env: { [INTRO_SITE_ENV]: "true" }, operator: true, preview: false }), { on: false, keepSignedIn: false }, "\"1\" 만 켠다");
  assert.deepEqual(introSiteChoice({ env: {}, operator: false, preview: true }), { on: true, keepSignedIn: true }, "미리보기 쿠키");
  assert.deepEqual(introSiteChoice({ env: { WEB_APP_ONLY: "1" }, operator: false, preview: false }), { on: true, keepSignedIn: true }, "웹은 앱으로만 — 웹의 첫 화면은 누구에게나 앱 내려받기, 로그인해 있어도 /plan 으로 넘기지 않는다");
  assert.deepEqual(introSiteChoice({ env: { WEB_APP_ONLY: "1", [INTRO_SITE_ENV]: "1" }, operator: true, preview: true, inApp: true }), { on: false, keepSignedIn: false }, "앱 안은 언제나 지금 첫 화면");
  assert.equal(INTRO_SITE_PREVIEW_COOKIE, "syn_intro");
  // 2026-12-05 사장님 "첫 화면 켜" — 운영 설정에 두 값이 함께 "1" 로 켜져 있어야 한다(하나만 켜면 운영자만 보이거나 아무도 못 본다).
  for (const name of [INTRO_SITE_ENV, INTRO_SITE_OPEN_ENV]) assert.match(read("wrangler.jsonc"), new RegExp(`"${name}": "1"`), `운영 설정(wrangler.jsonc)에 ${name}=1 (사장님 결정 2026-12-05)`);
});

rule("휴대폰 속 화면 — 논리 크기 · 안전 영역 · 시계는 실측 표(짐작 줄, intro/intro.phone.screen.*)에서 읽는다 · CSS 에 숫자로 따로 적지 않는다", () => {
  const screen = read("components/intro-site/phone-screen.tsx"), screenCss = read("components/intro-site/phone-screen.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const S = M.intro.phone.screen;
  assert.match(screen, /import INTRO_MEASURED from "\.\.\/\.\.\/lib\/landing\/intro-site-measured\.json";/, "실측 표 사본에서 읽는다");
  assert.match(screen, /PHONE_SCREEN = \{ width: S\.width, height: S\.height, top: S\.safeTop, bottom: S\.safeBottom \}/);
  assert.match(screen, /"--screen-w": S\.width, "--screen-h": S\.height, "--safe-top": S\.safeTop, "--safe-bottom": S\.safeBottom, "--clock-size": S\.clock\.fontSize, "--clock-weight": S\.clock\.fontWeight/);
  assert.match(screen, /viewBox=\{`0 0 \$\{S\.width\} \$\{S\.safeTop\}`\}/); assert.match(screen, /<text x=\{S\.clock\.x\} y=\{S\.clock\.y\}/);
  for (const n of [S.width, S.height, S.safeTop, S.safeBottom, S.clock.fontSize, S.clock.fontWeight]) assert.ok(!new RegExp(`(^|[^\\d.])${n}(px)?\\b`).test(screenCss), `phone-screen.module.css 에 ${n} 을 숫자로 적었다 — 변수로 받는다`);
  const outer = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const n of [S.width, S.height]) assert.ok(!new RegExp(`(^|[^\\d.])${n}\\b`).test(outer.slice(outer.indexOf(".phone {"), outer.indexOf(".screen[data-on]"))), `intro-site.module.css .phone · .screen 에 ${n} 을 숫자로 적었다 — --screen-w/h 로 받는다`);
});

rule("스위치 연결 — 꺼져 있으면 로그인을 읽지 않고, 미리보기 쿠키는 합성 미리보기에서만 본다", () => {
  const fn = page.slice(page.indexOf("async function introSite"), page.indexOf("export default async function Page"));
  assert.match(fn, /syntheticPreviewEnabled\(\) && \(await cookies\(\)\)\.get\(INTRO_SITE_PREVIEW_COOKIE\)/, "쿠키는 합성 미리보기일 때만 읽는다");
  const off = fn.indexOf("if (!preview && !introSiteEnabled() && !webAppOnlyEnabled()) return off"), auth = fn.indexOf("getAuthenticatedUser");
  assert.ok(off > 0 && auth > off, "스위치가 꺼졌으면 로그인을 읽기 전에 돌아간다");
  assert.match(page, /<HomePage business=\{business\} intro=\{intro\} sells=\{sells\} \/>/);
  assert.match(home, /intro = INTRO_OFF/, "HomePage 의 기본값은 꺼짐");
  assert.match(home, /if \(intro\.on\) return \(\s*<main className=\{homeLanding\.page\}>\s*<IntroSite /, "켜졌을 때만 새 소개 화면");
  assert.equal(home.match(/\{legalFooter\}/g)?.length, 2, "법정 바닥글은 두 화면 모두 같은 것");
  assert.match(home, /if \(signedIn !== true \|\| intro\.keepSignedIn \|\|/, "운영자 미리보기만 /plan 으로 넘기지 않는다");
  // 꺼졌을 때의 첫 화면 부품은 그대로
  for (const part of ["<HomePromptHero", "<HomePromptSections", "<HomeClosing", "<HomeCopyChrome"]) assert.ok(home.includes(part), `지금 첫 화면의 ${part} 가 남아 있다`);
  assert.match(sections, /skin \? <div className=\{skin\.phone\} data-intro-phone="" role="img" aria-label=\{phoneLabel\}>\{phoneScreens\}<\/div> : <IphoneMockup className=\{styles\.phone\}>\{screens\}<\/IphoneMockup>/, "옷이 없으면 지금 아이폰 틀 그대로 · 새 소개 화면은 진짜 화면(PhoneScreen)");
});

rule("뒤판 색 층 — 화면 높이 70% 에서 드러나기 시작해 25% 에서 다 덮는다(실측 식)", () => {
  assert.equal(M.backdrop.fadeFrom, 0.7);
  assert.equal(M.backdrop.fadeSpan, 0.45);
  for (const vh of [812, 900]) {
    assert.equal(introLayerOpacity(vh, vh), 0, "구간이 아직 화면 아래");
    assert.equal(introLayerOpacity(0.7 * vh, vh), 0);
    assert.ok(Math.abs(introLayerOpacity(0.475 * vh, vh) - 0.5) < 1e-9, "가운데에서 반");
    assert.ok(introLayerOpacity(0.25 * vh, vh) > 1 - 1e-9, "화면 높이 25% 에서 다 덮는다");
    assert.equal(introLayerOpacity(-vh, vh), 1, "지나간 뒤에도 덮인 채");
  }
  assert.equal(introLayerOpacity(100, 0), 0, "화면 높이를 모르면 0");
  assert.match(tsx, /introLayerOpacity\(section\.getBoundingClientRect\(\)\.top, vh\)/, "스크롤마다 구간 윗변으로 계산한다");
});

rule("머리줄 — 고정 · 최소 높이 68/77 · 알약 최소 40/48 · 흐림 14.6 · 투명 → 흰 .78 → 검정 .62 · 숨김 −77 · 처음 0.8초 · ☰ → ✕ · 메뉴 판", () => {
  const T = M.topbar;
  expect(".topbar", "position", "fixed");
  // 높이는 최소값 — 큰 글자(200%)면 알약이 두 줄로 늘고 머리줄도 따라 늘어난다(화면 규칙 BIG_TEXT)
  expect(".topbar", "min-height", T.height.m);
  expect(".topbar", "min-height", T.height.w, true);
  expect(".topbarColumn", "padding", T.padding.m);
  expect(".topbar", "backdrop-filter", `blur(${T.blur})`);
  expect(".topbar", "transition", T.transition);
  expect(".topbar", "animation", `intro-blur-in ${T.blurIn} backwards`);
  expect('.topbar[data-tone="light"]', "background-color", T.bgLight);
  expect('.topbar[data-tone="dark"]', "background-color", T.bgDark);
  expect('.topbar[data-tone="menu"]', "background-color", T.menuOpenBg);
  expect(".topbar[data-hidden]", "transform", "translateY(-77px)");
  expect(".logo img", "height", T.logoHeight.m);
  expect(".logo img", "height", T.logoHeight.w, true);
  expect(".topbarColumn", "width", `min(${T.column.w}px, 100% - 48px)`, true);
  expect(".topbarNav", "gap", T.nav.gap, true);
  expect(".topbarNav", "margin-right", T.nav.endGap, true);
  expect(".topbarLink", "font-size", T.nav.fontSize, true);
  expect(".topbarLink", "font-weight", String(T.nav.fontWeight), true);
  expect(".topbarLink", "letter-spacing", T.nav.letterSpacing, true);
  for (const [size, wide] of [[T.pill.m, false], [T.pill.w, true]] as const) {
    expect(".topbarPill", "min-height", size.height, wide);
    expect(".topbarPill", "font-size", size.fontSize, wide);
    expect(".topbarPill", "padding", `0 ${size.padX}px`, wide);
    expect(".topbarPill", "letter-spacing", size.letterSpacing, wide);
  }
  expect(".topbarPill", "border-radius", T.pill.radius);
  expect(".topbarPill", "font-weight", String(T.pill.fontWeight));
  expect(".topbarPill", "margin", T.pill.margin.w, true);
  expect(".menuButton", "width", T.menuButton);
  expect(".menuIcon", "width", T.menuIcon.width);
  expect(".menuIcon", "height", T.menuIcon.height);
  expect(".menuIcon > span", "height", T.menuIcon.line);
  expect(".menuIcon > span", "transition", T.menuIcon.transition);
  expect(".menuIcon > span:last-child", "top", T.menuIcon.lineGap);
  expect('.menuButton[aria-expanded="true"] .menuIcon > span', "top", T.menuIcon.openTop);
  expect('.menuButton[aria-expanded="true"] .menuIcon > span:first-child', "transform", "rotate(45deg)");
  expect('.menuButton[aria-expanded="true"] .menuIcon > span:last-child', "transform", "rotate(-45deg)");
  expect(".menuPanel", "padding", T.menuPanel.padding);
  expect(".menuPanel", "box-shadow", T.menuPanel.shadow);
  expect(".menuPanel", "transform", T.menuPanel.closed);
  expect(".menuPanel", "transition", T.menuPanel.transition);
  expect(".menuLink", "height", T.menuPanel.link.height);
  expect(".menuLink", "font-size", T.menuPanel.link.fontSize);
  expect(".menuLink", "line-height", T.menuPanel.link.lineHeight);
  expect(".menuLink", "letter-spacing", T.menuPanel.link.letterSpacing);
  expect(".menuLink + .menuLink", "border-top", T.menuPanel.line);
  assert.match(tsx, /data-tone=\{menuOpen \? "menu" : tone\}/);
  assert.match(tsx, /if \(y < 200 \|\| menuRef\.current \|\| y < lastY - 4\) setHidden\(false\)/, "맨 위 · 메뉴가 열림 · 올림이면 보인다");
});

rule("첫 화면 — 판 12/23 · 아래 40/81 · 높이 화면−16/32 · 글 30%/34.9% · 제목 36/56 590 · 부제 18/24 · 화살표 29 아래 16/24 · 단추 없음", () => {
  const H = M.hero;
  expect(".heroFrame", "left", H.inset.m); expect(".heroFrame", "right", H.inset.m);
  expect(".heroFrame", "left", H.inset.w, true);
  expect(".heroFrame", "border-radius", `0 0 ${H.round.m}px ${H.round.m}px`);
  expect(".heroFrame", "border-radius", `0 0 ${H.round.w}px ${H.round.w}px`, true);
  expect(".heroFrame", "height", `calc(100% - ${H.shorter.m}px)`);
  expect(".heroFrame", "height", `calc(100% - ${H.shorter.w}px)`, true);
  expect(".heroText", "top", H.textTop.m); expect(".heroText", "top", H.textTop.w, true);
  expect(".heroText", "width", H.textWidth.m); expect(".heroText", "width", H.textWidth.w, true);
  expect(".heroTitle", "font-size", H.title.fontSize.m); expect(".heroTitle", "font-size", H.title.fontSize.w, true);
  expect(".heroTitle", "font-weight", String(H.title.fontWeight));
  expect(".heroTitle", "line-height", String(H.title.lineHeight));
  expect(".heroTitle", "letter-spacing", H.title.letterSpacing);
  expect(".heroSubtitle", "font-size", H.subtitle.fontSize.m); expect(".heroSubtitle", "font-size", H.subtitle.fontSize.w, true);
  expect(".heroSubtitle", "line-height", String(H.subtitle.lineHeight));
  expect(".heroSubtitle", "margin-top", H.subtitle.gap.m); expect(".heroSubtitle", "margin-top", H.subtitle.gap.w, true);
  expect(".heroChevron", "width", H.chevron.size);
  expect(".heroChevron", "bottom", H.chevron.bottom.m); expect(".heroChevron", "bottom", H.chevron.bottom.w, true);
  const hero = tsx.slice(tsx.indexOf("<section className={styles.hero}"), tsx.indexOf("<div className={styles.flow}>"));
  assert.doesNotMatch(hero, /<form|<textarea|<button/, "첫 화면에는 단추 · 입력칸이 없다(실측: 화살표만)");
  assert.match(hero, /<br \/>/, "제목은 2줄");
  assert.match(hero, /NASA\/JPL-Caltech/, "우리 영상의 출처 줄은 남긴다");
});

rule("흰 판 · 바닥 — 아래 32/60 · 그림자 4겹 · 바닥 #fafafa · 흰 판 뒤 sticky · 높이는 내용(위 · 아래 여백 88/176) · 흰 판이 40/54 덮음 · 제목 28/44 · 알약 최소 44/48 · 로고 · © · 링크 줄은 그리지 않음(법정 바닥글 하나)", () => {
  expect(".white", "border-radius", `0 0 ${M.white.round.m}px ${M.white.round.m}px`);
  expect(".white", "border-radius", `0 0 ${M.white.round.w}px ${M.white.round.w}px`, true);
  expect(".white", "box-shadow", M.white.shadow);
  const B = M.bottom;
  expect(".bottom", "background", B.bg);
  // 실측 구조(100vh 고정 뒤판 + 고정 높이 바닥 + 고정 드러남 칸)는 큰 글자(200%)에서 알약이 법정 바닥글을 덮었다 — 흰 판 뒤에 붙는 sticky 구간 하나로, 높이는 내용이 정한다
  expect(".bottom", "position", "sticky"); expect(".bottom", "bottom", "0");
  assert.ok(!decl(".bottom").height && !decl(".bottom", true).height, "마지막 시작 구간에 고정 높이가 없다(큰 글자면 늘어난다)");
  assert.ok(!css.includes(".revealSpace") && !css.includes(".bottomPin"), "고정 높이 드러남 칸 · 100vh 뒤판이 남아 있다");
  // 위 · 아래 여백 = 실측 위 여백(아래는 같게 — 대입) · 흰 판이 덮는 길이 = 실측 footerHeight − reveal(드러나는 길이 = 높이 − 그만큼)
  expect(".bottom", "padding", `${B.title.top.m}px 0`); expect(".bottom", "padding", `${B.title.top.w}px 0`, true);
  expect(".bottom", "margin-top", `-${B.footerHeight.m - B.reveal.m}px`); expect(".bottom", "margin-top", `-${B.footerHeight.w - B.reveal.w}px`, true);
  expect(".bottomTitle", "font-size", B.title.fontSize.m); expect(".bottomTitle", "font-size", B.title.fontSize.w, true);
  expect(".bottomPill", "min-height", B.pill.m.height); expect(".bottomPill", "min-height", B.pill.w.height, true);
  expect(".bottomPill", "margin-top", B.pill.m.top); expect(".bottomPill", "margin-top", B.pill.w.top, true);
  expect(".bottomPill", "padding", `0 ${B.pill.m.padX}px`); expect(".bottomPill", "padding", `0 ${B.pill.w.padX}px`, true);
  // 참고 앱 바닥의 로고 · © · SNS · 링크 2열(B.row)은 바로 아래 법정 바닥글이 맡는다 — 두 벌이 되지 않게 여기서는 그리지 않는다(아래 '바닥글 하나' 규칙)
  for (const gone of ["bottomRow", "bottomLinks", "copyright", "brandMark", "socialLink"]) assert.ok(!tsx.includes(`styles.${gone}`), `소개 화면 바닥에 ${gone} 가 남아 있다(법정 바닥글과 두 벌)`);
});

rule("소개 — 여백 96/88 · 143/132 · 머리말 16/18 · 제목 28/44 · 단추 #f7f7f7 48/53 · 흰 휴대폰 판 · 알약 띠 실측", () => {
  const I = M.intro;
  expect(".intro", "padding", I.padding.m); expect(".intro", "padding", I.padding.w, true);
  expect(".introEyebrow", "font-size", I.eyebrow.fontSize.m); expect(".introEyebrow", "font-size", I.eyebrow.fontSize.w, true);
  expect(".introTitle", "font-size", I.title.fontSize.m); expect(".introTitle", "font-size", I.title.fontSize.w, true);
  expect(".introTitle", "margin-top", I.title.gap.m); expect(".introTitle", "margin-top", I.title.gap.w, true);
  expect(".introTitle", "padding", `0 ${I.title.padX.m}px`);
  const S = I.store;
  expect(".storeButton", "background", S.bg);
  for (const [size, wide] of [[S.m, false], [S.w, true]] as const) {
    expect(".storeButton", "height", size.height, wide);
    expect(".storeButton", "border-radius", size.radius, wide);
    expect(".storeButton", "font-size", size.fontSize, wide);
    expect(".storeButton", "padding", `0 ${size.padX}px`, wide);
    expect(".storeRow", "gap", size.gap, wide);
    expect(".storeRow", "margin", `${size.top}px 0 ${S.bottom}px`, wide);
  }
  expect(".storeButton", "gap", S.iconGap);
  expect(".storeButton", "letter-spacing", S.letterSpacing);
  expect(".storeIcon", "width", S.iconBox);
  expect(".storeIcon svg", "width", S.icon.m); expect(".storeIcon svg", "width", S.icon.w, true);
  expect(".phoneStage", "padding", `${I.stage.padY.m}px 0`);
  expect(".phone", "border", I.phone.border);
  expect(".phone", "box-shadow", I.phone.shadow);
  expect(".phone", "border-radius", I.phone.radius.m); expect(".phone", "border-radius", I.phone.radius.w, true);
  expect(".phone", "width", I.phone.width.m); expect(".phone", "width", I.phone.width.w, true);
  expect(".phone", "height", I.phone.height.m); expect(".phone", "height", I.phone.height.w, true);
  // 잰 값(opacity) 뒤의 scale 은 누름 규칙이 붙인 것 — 이 클래스는 다른 부품에 통째로 넘겨져(skin) 누르는 것에 붙는지 소스로는 가릴 수 없다(모르면 누르는 것으로 본다 · scripts/rule-press-feel.test.ts 11)
  expect(".screen", "transition", `opacity ${I.pills.swap}, scale var(--press-out) var(--press-ease)`);
  // 판 안쪽 화면 상자(--phone-inner-w/h)는 실측 판 크기 − 테두리 × 2 에서 나온 값이어야 한다(손으로 적은 208 · 456 · 280 · 612 가 실측과 어긋나지 않게)
  const border = parseFloat(I.phone.border);
  for (const wide of [false, true]) {
    const k = wide ? "w" : "m", box = decl(".phone", wide);
    assert.equal(Number(box["--phone-inner-w"]), I.phone.width[k] - border * 2, `.phone${wide ? "(넓은)" : ""} --phone-inner-w ${box["--phone-inner-w"]} ≠ 실측 너비 ${I.phone.width[k]} − 테두리 ${border} × 2`);
    assert.equal(Number(box["--phone-inner-h"]), I.phone.height[k] - border * 2, `.phone${wide ? "(넓은)" : ""} --phone-inner-h ${box["--phone-inner-h"]} ≠ 실측 높이 ${I.phone.height[k]} − 테두리 ${border} × 2`);
  }
  const P = I.pills;
  expect(".pillViewport", "margin-top", P.viewportTop.m);
  expect(".pillViewport", "margin", `${P.viewportTop.w}px auto 0`, true);
  expect(".pillViewport", "width", P.viewportWidth.w, true);
  expect(".pillViewport", "padding", P.viewportPad);
  expect(".pillViewport", "mask-image", P.mask);
  expect(".pillTrack", "filter", P.filter);
  expect(".pillTrack", "gap", P.gap.m); expect(".pillTrack", "gap", P.gap.w, true);
  expect(".pill", "padding", P.pad.m); expect(".pill", "padding", P.pad.w, true);
  expect(".pill", "font-size", P.fontSize.m); expect(".pill", "font-size", P.fontSize.w, true);
  expect(".pill", "font-weight", String(P.fontWeight));
  expect(".pill", "border-radius", P.radius);
  assert.match(sections, /export const GLIDE_MS = 560;/, "띠 밀기 0.56초(같은 움직임을 쓴다)");
  assert.match(sections, /const GLIDE = bezier\(\.32, \.72, 0, 1\);/);
});

rule("결과물 — 뒤판 흐림 25 · 가림 .6 · #1a1a1c · 글 18/24 · 제목 24/32 · 카드 357.4 × 450.7 / 500.4 × 631 · 넓은 화면은 카드 옆에 글(사이 55 · 위 156) · 출처 줄 위 0", () => {
  const R = M.research, D = M.backdrop;
  expect(".backdrop", "position", "sticky");
  expect(".backdrop", "margin-bottom", "-100vh");
  expect(".backdropResearch", "background", D.researchBg);
  expect(".backdropMedia", "filter", `blur(${D.blur})`);
  expect(".backdropMedia", "top", D.videoInset);
  expect(".backdropDim", "background", D.dim);
  expect(".backdropPrice", "background", "#000");
  expect(".research", "padding", `${R.textTop.m}px 0 72px`);
  expect(".research", "padding", `${R.padTop.w}px 0 88px`, true);
  expect(".researchEyebrow", "font-size", R.eyebrow.fontSize.m); expect(".researchEyebrow", "font-size", R.eyebrow.fontSize.w, true);
  expect(".researchTitle", "font-size", R.title.fontSize.m); expect(".researchTitle", "font-size", R.title.fontSize.w, true);
  expect(".researchTitle", "margin-top", R.gaps.title.m); expect(".researchTitle", "margin-top", R.gaps.title.w, true);
  expect(".researchMore", "font-size", R.more.fontSize.m); expect(".researchMore", "font-size", R.more.fontSize.w, true);
  expect(".researchMore", "margin-top", R.gaps.more.m); expect(".researchMore", "margin-top", R.gaps.more.w, true);
  expect(".researchMore", "gap", R.gaps.moreIcon);
  expect(".researchCredit", "font-size", R.credit.fontSize.m); expect(".researchCredit", "font-size", R.credit.fontSize.w, true);
  // 출처 줄 위: 실측 R.gaps.credit.m(−16)은 카드 상자 아래 끝에 걸쳐 흰 카드 위 흰 글자가 된다 — 0 으로(대입)
  assert.ok(R.gaps.credit.m < 0); expect(".researchCredit", "margin-top", "0");
  expect(".researchBox", "height", R.box.m[1]); expect(".researchBox", "height", R.box.w[1], true);
  expect(".researchBox", "margin-top", R.box.shift.m);
  expect(".researchBox", "width", R.box.w[0], true);
  expect(".researchCard", "width", R.card.m[0] + 0.4); expect(".researchCard", "width", R.card.w[0] + 0.4, true);
  expect(".researchText", "padding", `${R.textTop.w}px 0 0`, true);
  expect(".researchInner", "column-gap", R.box.textGap.w, true);
  assert.match(tsx, /data-intro-tone="dark"/, "어두운 구간에서는 머리줄이 검정 .62");
});

rule("요금과 질문(검정) — 위 96/159 동안 검정으로 · 그림 56/72 · 제목 28/44 · 이끄는 글 · 법적 링크 알약 줄 없음(바닥글에만) · 타일 #1d1d1f r28/32 · 타일 이름 투명도 .5(대비) · 질문 17/20 · 답 · 처음엔 다 접힘", () => {
  const S = M.security;
  expect(".price", "padding", S.padding.m); expect(".price", "padding", S.padding.w, true);
  expect(".price", "background", `linear-gradient(rgba(0, 0, 0, 0) 0, #000 ${S.fade.m}px)`);
  expect(".price", "background", `linear-gradient(rgba(0, 0, 0, 0) 0, #000 ${S.fade.w}px)`, true);
  expect(".priceIcon", "width", S.shield.m); expect(".priceIcon", "width", S.shield.w, true);
  expect(".priceIcon svg", "width", S.icon.m[0]); expect(".priceIcon svg", "height", S.icon.m[1]);
  expect(".priceIcon svg", "width", S.icon.w[0], true); expect(".priceIcon svg", "height", S.icon.w[1], true);
  expect(".priceTitle", "margin-top", S.gaps.title.m); expect(".priceTitle", "margin-top", S.gaps.title.w, true);
  expect(".priceTitle", "font-size", S.title.fontSize.m); expect(".priceTitle", "font-size", S.title.fontSize.w, true);
  expect(".priceLead", "font-size", S.lead.fontSize.m); expect(".priceLead", "font-size", S.lead.fontSize.w, true);
  expect(".priceLead", "font-weight", String(S.lead.fontWeight));
  expect(".priceLead", "margin-top", S.gaps.lead.m); expect(".priceLead", "margin-top", S.gaps.lead.w, true);
  // 참고 앱의 알약 링크 셋(S.pill) 자리 — 우리 것은 이용약관 · 환불 · 개인정보라 바닥글과 겹쳐 뺐다(2026-12-05 사장님). 법적 링크는 바닥글에만
  assert.ok(!tsx.includes("styles.priceLinks") && !tsx.includes("styles.pricePill"), "요금 구간에 법적 링크 알약 줄이 남아 있다");
  const T = S.tile;
  expect(".tile", "background", T.bg);
  expect(".tile", "border-radius", T.m.radius); expect(".tile", "border-radius", T.w.radius, true);
  expect(".tile", "padding", T.m.pad); expect(".tile", "padding", T.w.pad, true);
  expect(".tile", "gap", T.inner);
  expect(".tiles", "gap", T.gap.m); expect(".tiles", "gap", T.gap.w, true);
  expect(".tiles", "margin", `${S.gaps.tiles.m}px 24px 0`); expect(".tiles", "margin", `${S.gaps.tiles.w}px auto 0`, true);
  expect(".tileVisual", "height", T.m.visual); expect(".tileVisual", "height", T.w.visual, true);
  expect(".tileVisual", "border-radius", T.visualRadius);
  expect(".tileVisual img", "width", T.image); expect(".tileVisual img", "top", T.imageTop);
  expect(".tileLabel", "font-size", T.label.fontSize); // 투명도: 실측 T.label.opacity(.3)는 #1d1d1f 위 흰 글자 2.7:1 — 대비 4.5 이상이 되는 가장 옅은 .5 로(대입, 화면 규칙 LEGIBLE 이 계산된 값으로 다시 잰다)
  assert.ok(Number(decl(".tileLabel").opacity) > T.label.opacity, "타일 이름 투명도는 실측보다 진하게(대비 4.5)"); expect(".tileLabel", "opacity", ".5");
  expect(".tileTitle", "font-size", T.title.fontSize);
  expect(".tileArrow", "width", T.arrow.box); expect(".tileArrow", "opacity", String(T.arrow.opacity).replace(/^0/, ""));
  const F = S.faq;
  expect(".faq", "margin", `${S.gaps.faq.m}px 24px 0`); expect(".faq", "margin", `${S.gaps.faq.w}px auto 0`, true);
  expect(".faqHeader", "margin-bottom", F.headerGap.m); expect(".faqHeader", "margin-bottom", F.headerGap.w, true);
  expect(".faqTitle", "font-size", F.title.fontSize.m); expect(".faqTitle", "font-size", F.title.fontSize.w, true);
  expect(".faqItem", "border-top", F.line);
  expect(".question", "font-size", F.question.fontSize.m); expect(".question", "font-size", F.question.fontSize.w, true);
  expect(".question", "padding", `${F.question.padY.m}px 0`); expect(".question", "padding", `${F.question.padY.w}px 0`, true);
  expect(".questionChevron", "color", "rgb(142, 142, 147)");
  expect(".questionChevron", "transition", `transform ${F.turn}`);
  expect(".panel", "transition", `grid-template-rows ${F.open}`);
  expect(".panel", "grid-template-rows", "0fr");
  expect(".answer", "font-size", F.answer.fontSize.m); expect(".answer", "font-size", F.answer.fontSize.w, true);
  expect(".answer", "color", F.answer.color);
  expect(".answer", "max-width", F.answerWidth.w, true);
  expect(".answerLinks", "padding", F.link.pad.m); expect(".answerLinks", "padding", F.link.pad.w, true);
  expect(".answerLinks", "gap", F.link.gap.m); expect(".answerLinks", "gap", F.link.gap.w, true);
  assert.match(tsx, /const \[open, setOpen\] = useState\(false\);/, "질문은 처음에 접혀 있다");
});

rule("링크 · 그림 — 있는 화면 · 있는 파일 · 같은 쪽 구간만, 참고 앱 그림 · 영상 · 이름 없음", () => {
  const ids = new Set([...tsx.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  for (const [, href] of tsx.matchAll(/href[:=]\s*"([^"]+)"/g)) {
    if (href.startsWith("#")) { assert.ok(ids.has(href.slice(1)), `${href} 구간이 없다`); continue; }
    const path = href.split(/[?#]/)[0];
    const ok = path === "/" || has(`app${path}/page.tsx`) || has(`public${path}`);
    assert.ok(ok, `${href} 가 열리지 않는다(앱 경로 · public 파일 없음)`);
  }
  for (const [, src] of tsx.matchAll(/src="([^"]+)"/g)) assert.ok(has(`public${src}`), `${src} 그림이 없다`);
  assert.doesNotMatch(tsx + css, /https?:\/\/(?!apps\.apple\.com|www\.w3\.org\/2000\/svg)/, "바깥 그림 · 영상 주소 없음(SVG 이름표 xmlns 는 주소가 아니다)");
  assert.match(css, /--research-mask: url\("data:image\/svg\+xml,(?=[^"]*rx='74')(?=[^"]*stdDeviation='24\.35')(?=[^"]*width='375' height='481\.375')/, "결과물 가리개 = 실측 마스크 값(r74 · 흐림 24.35)");
  assert.ok((tsx + read("components/home-prompt-sections.tsx")).includes("/home-media/talk/"), "우리 그림(/home-media/talk/)");
  for (const [, kind] of tsx.matchAll(/\{\.\.\.PUBLIC_SAMPLE\.image\.(\w+)\}/g)) { const { src } = PUBLIC_SAMPLE.image[kind as keyof typeof PUBLIC_SAMPLE.image]; assert.ok(src.startsWith("/home-media/showcase/") && has(`public${src}`), `우리 예시 그림(${src})`); }
  assert.equal((tsx.match(/\{\.\.\.PUBLIC_SAMPLE\.image\.\w+\}/g) ?? []).length, 4, "예시 그림 넷(흐린 뒤판 · 결과물 카드 · 요금 타일 둘)");
  assert.match(tsx, /APP_STORE_URL/, "앱 받기는 우리 App Store 주소");
});

/*
 * 2026-12-25 바꿈 — 예전 규칙(2026-12-05 "앱 내려받기 전용")은 시작 단추가 모두 앱 받기였다. PC · 안드로이드 손님은 시작할 곳이 없었다(안드로이드는 App Store 로 갔다).
 * 사장님 "첫로딩부터 가입, 및 사용환경 … 쉽게 사용가능한지" → 시작 단추는 누른 기기에서 실제로 시작되는 곳 하나(lib/landing/app-download.ts startDoor — 앱이 있는 기기는 앱, 없는 기기는 웹 대화).
 * 어느 기기가 어디로 가는지는 scripts/web-app-only.test.ts 가 표로 본다. 여기서는 단추가 그 판단 하나만 쓰는지, 앱 받기 단추(가게 · QR)가 그대로인지를 본다.
 */
rule("시작 단추는 기기에 맞는 문 하나(startDoor) — 앱 받기 단추는 그대로, Play 는 주소가 있을 때만, PC 는 QR 카드", () => {
  for (const banned of ["newChatHref", "newChatEntryHref", "NEW_CHAT"]) assert.ok(!tsx.includes(banned), `옛 웹 대화 길 ${banned} 가 남아 있다`);
  assert.equal(tsx.match(/<StartButton door=\{door\} stores=\{stores\}/g)?.length, 3, "시작 단추 셋: 머리줄 · 소개 · 바닥 — 모두 같은 판단(startDoor)");
  assert.match(tsx, /const door = startDoor\(device, play, webOpen\);/, "판단은 한 곳에서");
  assert.equal(tsx.match(/data-start-web=/g)?.length, 1, "웹 대화로 가는 단추는 StartButton 하나에서만 그린다");
  assert.ok(!/href="\/plan/.test(tsx), "주소를 직접 적은 웹 시작 링크는 없다(startDoor 가 정한다)");
  assert.equal(tsx.match(/<GetApp stores=\{stores\} store="(?:apple|play)"/g)?.length, 2, "가게 단추 둘: App Store · Play");
  assert.match(tsx, /\{device !== "android" && <GetApp stores=\{stores\} store="apple"/, "안드로이드에는 App Store 단추가 없다(받을 수 없다)");
  assert.match(tsx, /\{play && <GetApp stores=\{stores\} store="play"/, "Play 단추는 등록 주소가 있을 때만");
  assert.match(tsx, /if \(onPhone\(stores\.device\)\) \{[\s\S]*?target="_blank"/, "휴대폰은 가게 링크(새 창)");
  assert.match(tsx, /<QrCard id=\{id\} play=\{stores\.play\} \/>/, "PC 는 QR 카드");
  expect(".heroTitle", "color", "#fff");
  expect(".heroText::before", "background", "rgba(4, 4, 8, .58)"); expect(".heroText::before", "inset", "-56px"); expect(".heroText::before", "filter", "blur(24px)");
  assert.match(read("components/support-chat-launcher.tsx"), /querySelector\("\.public-landing, \[data-intro-site\]"\)/, "새 소개 화면에서는 떠 있는 상담 단추를 숨긴다");
  expect(".qrPanel", "width", "358px"); expect(".qrPanel", "padding", "38px 30px 41px"); expect(".qrPanel", "border-radius", "35px");
  expect(".qrPanel", "box-shadow", "0 1px 24px rgba(0, 0, 0, .12)"); expect(".qr", "width", "223px"); expect(".qrCaption", "font-size", "14px");
  expect(".langMenu", "width", "168px"); expect(".langMenu", "border-radius", "18px"); expect(".langItem", "height", "40px");
  assert.ok(has("public/home/app-download-qr.png"), "QR 그림(https://oneulstart.com/download — 우리가 CoreImage 로 만든 것)");
});

rule("글자가 보인다 — 어두운 구간 제목은 흰색(전역 제목 색이 물려 오지 않게) · 글자색은 CSS 만으로(스크립트 · 스크롤로 바꾸지 않는다)", () => {
  // 2026-12-05 사장님: "홈페이지에 글씨 검정색이라 안보여" — 앱 전역 :where(h1, h2, h3, h4) { color: #121214 } 가 검정 바탕 위 h2 에 붙었다
  expect(".site :where(h1, h2, h3, h4)", "color", "inherit");
  // 어두운 구간 글자색 값 자체는 실측 표에 없다(못 잰 칸) — 계산된 색 · 대비는 화면 규칙 LEGIBLE(scripts/ui-rules-intro-site.mjs)이 잰다
  assert.ok(!/\.style\.color|style=\{\{[^}]*\bcolor\s*:/.test(tsx), "글자색을 스크립트 · 인라인 스타일로 바꾸지 않는다(스크립트가 없어도 · 움직임 줄이기에서도 같은 색)");
  for (const [frames] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g)) assert.ok(!/(^|[\s;{])color\s*:/.test(frames), `글자색이 바뀌는 움직임(등장 효과)이 있다 — 실측: 구간 제목 스크롤 등장 없음 (${frames.slice(0, 40)})`);
});

rule("요금 타일 그림은 지금 앱 화면 — 옛 캡처(머리줄 가운데 '오늘창업' 알약 · ✎ 가 있던 talk/*.webp)를 쓰지 않는다 · 다시 찍는 스크립트가 있다", () => {
  const price = tsx.slice(tsx.indexOf('id="price"'), tsx.indexOf('id="faq"'));
  assert.ok(!price.includes("/home-media/talk/"), "요금 타일이 옛 대화 캡처(/home-media/talk/)를 쓴다");
  assert.ok(price.includes("/home-media/intro/price-tile-chat.webp") && has("public/home-media/intro/price-tile-chat.webp"), "요금 첫 타일 = public/home-media/intro/price-tile-chat.webp");
  assert.ok(read("scripts/preview/shoot-sample-media.mts").includes("price-tile-chat.webp"), "그림을 다시 찍는 스크립트(scripts/preview/shoot-sample-media.mts)");
});

rule("바닥글 하나 · 법적 링크는 바닥글에만 한 번씩 — 2026-12-05 사장님: \"아래약관하고 다있는데 위에또 왜존재하는거야?\"", () => {
  assert.ok(!/<footer\b/.test(tsx), "소개 화면 안에 <footer> 가 있다 — 바닥글은 아래 법정 바닥글 하나");
  for (const path of ["/terms", "/privacy", "/refund"]) {
    assert.ok(!tsx.includes(`"${path}"`), `소개 화면 본문에 법적 링크 ${path} 가 있다(바닥글에만)`);
    const legal = home.slice(home.indexOf("const legalFooter"), home.indexOf("</footer>", home.indexOf("const legalFooter")));
    assert.equal(legal.split(`href="${path}"`).length - 1, 1, `법정 바닥글의 ${path} 는 한 번`);
  }
});

if (failures.length) {
  console.log(`\n${failures.length}개 규칙 위반: ${failures.join(", ")}`);
  process.exitCode = 1;
} else console.log("\nintro-site-measured: 모든 규칙 통과");
