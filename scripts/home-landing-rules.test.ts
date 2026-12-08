import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { studioHref } from "../lib/plan-builder/studio";
import { TALK_HOME } from "../lib/talk/entry";
import { homeStartHref } from "../lib/talk/home-start";

/*
 * 첫 화면(2026-12-04 참고 사이트 구조로 다시 짬) — 다시 짜도 지켜야 하는 것을 PR 마다 지킨다.
 * 1) 배경은 그대로: 첫 화면 바탕(.page) · 우주 판(바탕 #06060a · 블랙홀 영상 · 가림막 그라데이션)의 값이 바뀌지 않는다.
 *    판(.sheet)은 바탕을 새로 적지 않고 물려받는다(background: inherit). 아래 구간은 구간 바탕을 칠하지 않는다.
 * 2) 법정 표기: 바닥글에 사업자 정보 항목 · 통신판매업 · 약관 링크 · 저작권 줄이 모두 있고, 처음부터 펼쳐져 있다(전자상거래법 제10조).
 * 3) 첫 화면 단추 · 링크는 있는 화면으로만 간다(앱 경로 파일 · public 파일 · 같은 쪽 구간 아이디가 실제로 있다).
 * 4) 움직임 값은 실측 범위 안(알약 9~10.5초), 움직임 줄이기면 멈춘다.
 * 375 · 1440 넘침과 실제 화면의 바닥글 글자는 scripts/ui-rules.mjs(크롬)가 본다.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const has = (path: string) => existsSync(new URL(`../${path}`, import.meta.url));
const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");
/** 선택자 하나의 규칙 본문(첫 번째, @media 밖) */
const ruleBody = (css: string, selector: string) => {
  const source = uncomment(css);
  const at = source.search(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
  assert.ok(at >= 0, `'${selector}' 규칙이 없다`);
  const open = source.indexOf("{", at);
  return source.slice(open + 1, source.indexOf("}", open)).replace(/\s+/g, " ").trim();
};

const landingCss = read("components/home-landing.module.css");
const heroCss = read("components/home-prompt-hero.module.css");
const heroTsx = read("components/home-prompt-hero.tsx");
const sectionsCss = read("components/home-prompt-sections.module.css");
const sectionsTsx = read("components/home-prompt-sections.tsx");
const homePage = read("app/home-page.tsx");
/* 화면 부품은 CSS 모듈을 불러와 node 에서 바로 import 할 수 없다 — 상수는 글자로 읽는다 */
const constant = (source: string, name: string) => {
  const match = source.match(new RegExp(`export const ${name} = ([^;]+);`));
  assert.ok(match, `${name} 상수가 없다`);
  return match[1].trim();
};
const TASK_MS = Number(constant(sectionsTsx, "TASK_MS"));
const ANSWER_MS = Number(constant(sectionsTsx, "ANSWER_MS"));
const APP_STORE_URL = JSON.parse(constant(sectionsTsx, "APP_STORE_URL")) as string;
const SPACE_VIDEO = Object.fromEntries([...constant(heroTsx, "SPACE_VIDEO").matchAll(/(\w+): "([^"]+)"/g)].map(match => [match[1], match[2]]));

// 1) 배경 — 값 그대로(2026-11-20 우주 시안 · 2026-10-23 밝은 바탕)
{
  const page = ruleBody(landingCss, ".page");
  for (const value of [
    "--landing-bg: #f5f7fa;",
    "background-color: var(--landing-bg);",
    "background-image: radial-gradient(ellipse 52% 46% at 18% 10%, rgba(49, 130, 246, .13), transparent 72%), radial-gradient(ellipse 44% 40% at 86% 20%, rgba(44, 201, 180, .10), transparent 72%), radial-gradient(ellipse 70% 38% at 50% 0%, rgba(120, 186, 255, .16), transparent 74%), linear-gradient(180deg, #fafbfe 0, #f8fafd 40%, var(--landing-bg) 92%);",
    "background-repeat: no-repeat;",
    "background-size: 100% 1200px;",
  ]) assert.ok(page.includes(value), `첫 화면 바탕 값이 바뀌었다: ${value}`);
  assert.match(uncomment(landingCss), /:global\(html\):has\(\.page\), :global\(body\):has\(\.page\) \{ background: #f5f7fa; \}/, "끝까지 당겼을 때 보이는 바탕 색");
  const sheet = ruleBody(landingCss, ".sheet");
  assert.match(sheet, /(^|; )background: inherit;/, "판은 .page 바탕을 그대로 물려받는다");
  assert.doesNotMatch(sheet.replace("background: inherit;", ""), /background/, "판에 바탕 값을 새로 적지 않는다");
  assert.doesNotMatch(sheet, /overflow/, "판에 overflow 를 걸면 머리말 sticky 가 풀린다");
  assert.doesNotMatch(ruleBody(landingCss, ".reveal"), /background/, "판 뒤 구간도 바탕을 칠하지 않는다(.page 바탕이 보인다)");

  const lead = ruleBody(heroCss, ".lead");
  assert.match(lead, /background: #06060a;/, "우주 판 바탕 색");
  assert.equal(ruleBody(heroCss, ".space"), "position: absolute; z-index: -2; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 46%; pointer-events: none;", "블랙홀 영상 자리");
  assert.equal(ruleBody(heroCss, ".spaceVeil"), "position: absolute; z-index: -1; inset: 0; pointer-events: none; background: linear-gradient(180deg, rgba(4, 4, 8, .62) 0%, rgba(4, 4, 8, .18) 30%, rgba(4, 4, 8, 0) 44%, rgba(4, 4, 8, .2) 60%, rgba(4, 4, 8, .7) 100%);", "가림막 그라데이션");
  assert.deepEqual(SPACE_VIDEO, { wide: "/home/blackhole-1080.mp4", narrow: "/home/blackhole-720.mp4", poster: "/home/blackhole-poster.jpg" }, "블랙홀 영상 파일");
  for (const file of Object.values(SPACE_VIDEO)) assert.ok(has(`public${file}`), `영상 파일이 없다: ${file}`);
  assert.match(heroTsx, /<video key=\{spaceVideo\} className=\{styles\.space\}[^>]*poster=\{SPACE_VIDEO\.poster\} autoPlay muted loop playsInline/, "영상은 소리 없이 반복");
  assert.match(heroTsx, /<div className=\{styles\.spaceVeil\} aria-hidden="true" \/>/);
  assert.match(heroTsx, /data-home-space=""/, "머리말 서리 계산이 우주 판을 찾는다");

  // 아래 구간은 구간 바탕을 칠하지 않는다(참고 사이트의 검정 구간 · 흐린 영상 바탕을 옮기지 않음)
  for (const selector of [".sections", ".intro", ".results", ".trust", ".faq", ".closing"]) {
    assert.doesNotMatch(ruleBody(sectionsCss, selector), /background|url\(/, `${selector} 가 바탕을 칠한다 — 첫 화면 바탕을 그대로 둔다`);
  }
}

// 2) 바닥글 법정 표기 — 디자인이 바뀌어도 지우지 않는다
{
  const footer = homePage.slice(homePage.indexOf('<footer className="home-footer">'), homePage.indexOf("</footer>"));
  assert.ok(footer.length > 100, "바닥글이 없다");
  for (const label of ["상호", "대표", "사업자등록번호", "통신판매업", "주소", "사이트", "호스팅"]) assert.ok(footer.includes(`<dt>${label}</dt>`), `바닥글 항목이 없다: ${label}`);
  for (const label of ["전화", "이메일"]) assert.ok(footer.includes(`<dt>${label}</dt>`), `바닥글 연락처 항목이 없다: ${label}`);
  assert.match(footer, /ftcUrl \? <> · <a href=\{ftcUrl\}/, "사업자정보 확인(공정위) 링크");
  assert.match(footer, /mailOrderSalesNumber/, "통신판매업 신고번호");
  for (const href of ["/business-info", "/privacy", "/ai-notice", "/terms", "/refund"]) assert.ok(footer.includes(`<a href="${href}">`), `바닥글 안내 링크가 없다: ${href}`);
  assert.match(footer, /<details className="home-footer-details" open>/, "사업자 정보는 처음부터 펼쳐 둔다");
  assert.match(footer, /home-footer-empty">사업자 정보를 불러오지 못했어요\. <a href="\/business-info">/, "읽지 못하면 사업자 정보 화면으로");
  assert.match(footer, /AI로 만든 브랜드 이미지와 가상 사업 예시이며 실제 고객이나 실적이 아니에요/);
  assert.match(footer, /BRAINWAVE_CREDIT\.url/, "디자인 출처");
  assert.match(footer, /© 2026 오늘창업/);
  // 순서: 판(머리말 · 첫 화면 · 구간) → 판 뒤 마지막 단추 → 바닥글
  // 바닥글은 const legalFooter 로 한 번 만들어(새 소개 화면도 같은 것을 쓴다 — components/intro-site) 지금 첫 화면에서는 판 뒤 마지막 단추 다음에 둔다
  const sheetAt = homePage.indexOf("className={homeLanding.sheet}"), revealAt = homePage.indexOf("className={homeLanding.reveal}"), footerAt = homePage.indexOf("{legalFooter}", revealAt);
  assert.ok(homePage.includes('const legalFooter = (') && homePage.includes('<footer className="home-footer">'), "바닥글 부품이 있다");
  assert.ok(sheetAt > 0 && sheetAt < revealAt && revealAt < footerAt, "판 → 마지막 단추 → 바닥글 순서");
  assert.match(homePage, /<HomeClosing \/>/);
  assert.match(homePage, /<HomePromptHero title=\{sc\("promptHome\.title"\)\} subtitle=\{scBr\("promptHome\.subtitle"\)\} hidden=\{siteCopy\.hidden\} signedIn=\{signedIn\} \/>/, "어드민 홈 문구 편집이 첫 화면 제목 · 부제에 그대로 걸린다");
  assert.match(read("app/page.tsx"), /<HomePage business=\{business\}(?: intro=\{intro\})? \/>/, "바닥글 사업자 정보는 서버가 읽어 첫 HTML 에 그린다");
}

// 3) 첫 화면 단추 · 링크는 있는 곳으로만
{
  const routeExists = (href: string) => {
    const path = href.split(/[?#]/)[0].replace(/\/$/, "");
    if (!path) return true;
    if (has(`public${path}`)) return true;
    return ["page.tsx", "page.ts", "route.ts"].some(file => has(`app${path}/${file}`));
  };
  const hrefs = new Set<string>();
  for (const match of sectionsTsx.matchAll(/href="([^"]+)"/g)) hrefs.add(match[1]);
  for (const match of sectionsTsx.matchAll(/const (?:SAMPLE_PLAN|SAMPLE_HOMEPAGE) = "([^"]+)"/g)) hrefs.add(match[1]);
  hrefs.add(studioHref("sample_coffee", "operations"));
  hrefs.add(TALK_HOME);
  hrefs.add(homeStartHref(null, "", 0));
  // 새 대화 갈래 셋(?entry=)은 2026-12-08부터 같은 대화 탭 주소 하나(첫 마디만 다르다 — lib/talk/home-start.ts) — 개수 대신 찾은 링크 전부를 맞춘다
  assert.deepEqual([...hrefs].sort(), ["/plan/document?planId=sample_coffee", "/plan/homepage?planId=sample_coffee", "/plan/studio?planId=sample_coffee&tab=operations", TALK_HOME, "/privacy", "/refund", "/samples/sample_coffee.pdf", "/terms"].sort(), `링크를 다 찾지 못했다: ${[...hrefs].join(", ")}`);
  for (const href of hrefs) {
    if (href.startsWith("#")) continue;
    assert.ok(href.startsWith("/"), `밖으로 가는 링크는 App Store 하나뿐이어야 한다: ${href}`);
    assert.ok(routeExists(href), `없는 화면으로 간다: ${href}`);
  }
  assert.match(sectionsTsx, /const SAMPLE_OPERATIONS = studioHref\("sample_coffee", "operations"\);/);
  assert.match(sectionsTsx, /const NEW_CHAT = TALK_HOME;/);
  assert.match(heroTsx, /router\.push\(homeStartHref\(tabStorage\(\), idea, Date\.now\(\)\)\);/, "입력 카드는 대화 탭으로(쓴 말은 첫 마디)");
  assert.match(heroTsx, /HOME_ENTRY_SAY\.exploring/, "'아직 없어요'는 사업 추천 부탁 첫 마디로");
  assert.equal(APP_STORE_URL, "https://apps.apple.com/kr/app/id6822605650", "App Store 주소(오늘창업 iOS 앱)");
  assert.match(sectionsTsx, /\{inApp === false && <a className=\{styles\.store\} href=\{APP_STORE_URL\}/, "App Store 단추는 우리 앱 안에서는 숨긴다");
  // 머리말 구간 링크 · 화살표가 가리키는 구간이 실제로 있다
  const ids = new Set([...sectionsTsx.matchAll(/ id="([\w-]+)"/g)].map(match => match[1]));
  const header = read("components/site-header.tsx");
  const homeSections = header.match(/const HOME_SECTIONS[^\n]+/)?.[0] ?? "";
  const anchors = [...homeSections.matchAll(/\["#([\w-]+)"/g)].map(match => match[1]);
  assert.equal(anchors.length, 3, "머리말 구간 링크 셋");
  for (const id of [...anchors, "intro", "faq"]) assert.ok(ids.has(id), `#${id} 구간이 없다`);
  assert.match(heroTsx, /href="#intro"/, "아래 화살표는 소개 구간으로");
  // 휴대폰 화면 그림 · 결과물 그림이 실제로 있다
  for (const key of [...sectionsTsx.matchAll(/\{ key: "([\w-]+)", label:/g)].map(match => match[1])) {
    for (const kind of ["ask", "answer"]) assert.ok(has(`public/home-media/talk/${key}-${kind}.webp`), `휴대폰 화면 그림이 없다: ${key}-${kind}`);
  }
  for (const match of sectionsTsx.matchAll(/src="(\/home-media\/[^"]+)"/g)) assert.ok(has(`public${match[1]}`), `그림이 없다: ${match[1]}`);
}

// 4) 움직임 — 실측 범위 · 움직임 줄이기
{
  assert.ok(TASK_MS >= 9000 && TASK_MS <= 10500, "알약은 9~10.5초마다 넘어간다(실측)");
  assert.ok(ANSWER_MS > 0 && ANSWER_MS < TASK_MS / 3, "답은 장면 앞쪽에서 뜬다");
  // 알약 띠 — 손가락으로 밀어 볼 수 있는 가로 줄(화면 밖 알약도 닿는다), 자동 밀기는 실측 곡선 · 시간, 움직임 줄이기면 바로 옮긴다
  assert.match(ruleBody(sectionsCss, ".pillViewport"), /overflow-x: auto;/, "알약 띠는 밀어 볼 수 있어야 한다(잘라 숨기지 않는다)");
  assert.equal(Number(constant(sectionsTsx, "GLIDE_MS")), 560, "띠 밀기 0.56초(실측)");
  assert.match(sectionsTsx, /const GLIDE = bezier\(\.32, \.72, 0, 1\);/, "띠 밀기 곡선(실측)");
  assert.match(sectionsTsx, /if \(reduced\) \{ box\.scrollLeft = target; settle\(\); return; \}/, "움직임 줄이기면 띠를 움직임 없이 옮긴다");
  assert.match(uncomment(heroCss), /\.title, \.subtitle \{ animation: hero-rise \.9s cubic-bezier\(\.22, 1, \.36, 1\) both; \}/, "제목 떠오르기 0.9초(실측)");
  assert.match(uncomment(heroCss), /@keyframes chevron-bob \{ 0%, 100% \{ transform: none; \} 50% \{ transform: translateY\(4px\); \} \}/, "화살표 4px 끄덕임(실측)");
  const reducedHero = uncomment(heroCss).slice(uncomment(heroCss).indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reducedHero, /\.title, \.subtitle, \.chevron \{ animation: none; \}/, "움직임 줄이기면 첫 화면 움직임 없음");
  const reducedSections = uncomment(sectionsCss).slice(uncomment(sectionsCss).indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reducedSections, /\.resultsMedia img \{ animation: none; \}/, "움직임 줄이기면 결과물 훑기 멈춤");
  assert.match(sectionsTsx, /const playing = visible && !reduced;/, "알약은 보일 때만 · 움직임 줄이기면 넘기지 않는다");
  assert.match(uncomment(landingCss), /@media \(prefers-reduced-motion: reduce\) \{\s*\.headerShell \{ transition: none; \}/, "머리말 숨기기도 움직임 없이");
  // 참고 사이트 이름은 저장소에 쓰지 않는다(공개 저장소 — '참고 사이트')
  for (const source of [landingCss, heroCss, heroTsx, sectionsCss, sectionsTsx, homePage, read("components/site-header.tsx")]) assert.doesNotMatch(source, new RegExp(["pic", "kle|피", "클"].join(""), "i"), "참고 사이트 이름을 쓰지 않는다");
}

console.log(JSON.stringify({ passed: "home-landing-rules" }));
