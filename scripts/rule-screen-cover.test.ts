/*
 * 규칙 시험 — 화면을 덮는 창은 갇히지 않고, 늘 보이는 닫는 길이 있다(소스 쪽. 실제 화면에서 재는 쪽은 scripts/ui-rules.d/homepage-covers.mjs).
 * 2026-12-24 운영 앱(iOS 웹뷰): 홈페이지 화면의 '홈페이지가 완성됐어요!' 창 · [홈페이지 고치기] 창이 떠 있는 동안 작업실 맨 위 줄이 창 위에 보였고,
 * 고치기 창의 도구 줄(… 닫기)은 그 줄 밑에 깔려 안 보였다. 두 창이 작업실 칸(스크롤 상자 .pane — overflow:auto · 따로 쌓이는 층) 안에 그려진 position:fixed 였기 때문이다
 * (iOS 웹킷은 스크롤 상자 안의 fixed 를 그 상자 크기로 자른다 · 크롬은 자르지 않는다). '완성됐어요' 창은 [공개하기] · [고치기]뿐이라 어느 쪽도 안 하고 나갈 길이 없었다.
 *  1) 덮는 창을 그리는 한 곳(components/screen-cover.tsx ScreenCover) — body 에 바로 붙인다(스크롤 상자 · 가두는 조상 밖) · 앱 토큰을 그대로 단다 · 칸이 안 보이면 같이 숨는다
 *  2) 홈페이지 화면의 덮는 창(시안 고르기~완성 · 전체 화면 · 고치기)은 모두 ScreenCover 안에 그린다 — 화면 파일에 role="dialog" 를 ScreenCover 밖에 두지 않는다
 *  3) 덮는 창의 색 토큰(.page 의 --left-*)은 ScreenCover 에도 있다(body 로 옮겨도 색이 같다)
 *  4) 시안 고르기 창은 어느 단계든 닫는 길이 있다 — 만드는 중 · 고르기: ← 뒤로 / 사진 그리는 중 · 완성: 닫기(공개도 고치기도 하지 않고 닫는다) · Esc · 안드로이드 뒤로
 *     여기는 그 길이 소스에 달려 있는지만 본다. Esc · 뒤로를 실제로 눌렀을 때의 동작(맨 위 층 하나만 닫힘 · 숨은 창은 듣지 않음)은 scripts/rule-top-layer-keys.test.ts 가 그려서 잰다
 *     (2026-12-24 독립 대조: 이 칸만으로는 [크게 보기]의 Esc 가 바깥 창까지 닫는 것 · 숨은 창이 뒤로를 삼키는 것을 통과시켰다)
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 주석을 뺀 소스 — 설명 글 속 낱말에 걸리지 않게 */
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/* ── 1) 한 곳 ── */
assert.ok(existsSync(new URL("../components/screen-cover.tsx", import.meta.url)), "덮는 창을 그리는 한 곳: components/screen-cover.tsx");
const cover = code("components/screen-cover.tsx");
assert.match(cover, /createPortal\(/, "body 에 바로 붙인다");
assert.match(cover, /,\s*document\.body,?\s*\)/, "붙이는 곳은 body");
assert.match(cover, /plan-ui/, "앱 화면 표식(사이트 전역 단추 정규화를 받지 않게)");
assert.match(cover, /theme\.tokens/, "앱 색 토큰");
assert.match(cover, /hidden=\{!shown\}/, "칸이 안 보이면 같이 숨는다(다른 페이지 위에 남지 않는다)");
assert.match(cover, /inert=\{!shown\}/, "숨은 동안에는 닿지 않는다");
assert.match(cover, /data-screen-cover/, "화면 규칙이 찾는 표식");

/* ── 2) 홈페이지 화면의 덮는 창은 모두 ScreenCover 안 ── */
const screen = code("app/plan/homepage/HomepageScreen.tsx");
/** ScreenCover 로 감싼 구간을 지운 나머지 */
const outside = screen.replace(/<ScreenCover\b[\s\S]*?<\/ScreenCover>/g, "");
assert.ok((screen.match(/<ScreenCover\b/g)?.length ?? 0) >= 3, "시안 고르기 · 전체 화면 · 고치기 — 셋 다 ScreenCover");
assert.equal(screen.match(/<ScreenCover\b/g)?.length, screen.match(/<\/ScreenCover>/g)?.length, "여닫는 짝이 맞는다");
for (const [mark, what] of [["<HomepagePickThree", "시안 고르기 ~ 완성 창"], ["<HomepageFullscreen", "전체 화면 창"], ["<LandingVisualBuilder", "고치기 창"]] as const) {
  assert.ok(screen.includes(mark), `${what}이 화면에 있다`);
  assert.ok(!outside.includes(mark), `${what}은 ScreenCover 안에만 그린다(작업실 칸 — 스크롤 상자 — 안에 두지 않는다)`);
}
/* 전체 화면 창은 ScreenCover 안에 그리는 부품(app/plan/homepage/HomepageFullscreen.tsx) — 창 훅이 ScreenCover 의 보임 값을 받는다 */
assert.match(code("app/plan/homepage/HomepageFullscreen.tsx"), /className=\{styles\.fullscreen\} role="dialog" aria-modal="true"/, "전체 화면 창의 모양은 그대로(page.module.css .fullscreen)");
assert.match(cover, /<WindowShownContext\.Provider value=\{shown\}>/, "보임 값을 안의 창에 내려 준다(숨은 창은 키 · 뒤로를 듣지 않는다 — 동작은 scripts/rule-top-layer-keys.test.ts)");
assert.ok(!/role="dialog"/.test(outside), '홈페이지 화면 파일의 role="dialog" 는 모두 ScreenCover 안');
assert.match(screen, /shown=\{paneShown\}/, "칸이 보일 때만 보인다(작업실에서 다른 페이지로 가면 같이 숨는다)");
assert.match(screen, /const paneShown = !pane \|\| pane\.active;/, "작업실 밖(혼자 열린 화면)에서는 늘 보인다");
/* 덮는 창 CSS 는 화면 전체 fixed — ScreenCover 안에서만 그 뜻이 엔진마다 같다 */
for (const [file, selector] of [["app/plan/homepage/HomepagePickThree.module.css", ".overlay"], ["app/plan/homepage/page.module.css", ".fullscreen"]] as const) {
  const css = read(file);
  const block = css.slice(css.indexOf(`${selector} {`), css.indexOf("}", css.indexOf(`${selector} {`)));
  assert.match(block, /position:\s*fixed;[\s\S]*inset:\s*0;/, `${file} ${selector} 는 화면 전체를 덮는다`);
}
assert.match(read("app/globals.css"), /\.landing-visual-builder \{ position: fixed; z-index: 1200; inset: 0;/, "고치기 창도 화면 전체를 덮는다");

/* ── 3) 색 토큰 ── */
const pageCss = read("app/plan/homepage/page.module.css");
assert.match(pageCss, /^\.page, \.cover \{[^}]*--left-fill:/m, "덮는 창에도 .page 와 같은 --left-* 값");
assert.match(pageCss, /^:global\(html\[data-app-theme="dark"\]\) \.page, :global\(html\[data-app-theme="dark"\]\) \.cover \{[^}]*--left-fill:/m, "다크에서도 같다");
assert.match(screen, /className=\{styles\.cover\}/, "화면이 그 표식을 단다");

/* ── 4) 시안 고르기 창의 닫는 길 ── */
const pick = code("app/plan/homepage/HomepagePickThree.tsx");
assert.match(pick, /onClose: \(\) => void;/, "닫기 길을 화면에서 받는다");
const stages = pick.slice(pick.indexOf("data-pick-stage={stage}"));
const loading = stages.slice(stages.indexOf('stage === "loading"'), stages.indexOf('(stage === "photos" || done)'));
const doneBlock = stages.slice(stages.indexOf('(stage === "photos" || done)'), stages.indexOf('stage === "pick" && <>'));
const pickBlock = stages.slice(stages.indexOf('stage === "pick" && <>'), stages.indexOf("{fullDraft && ("));
assert.match(loading, /aria-label=\{tr\("homepage\.pick\.back"\)\}[^>]*onClick=\{onBack\}/, "만드는 중: ← 뒤로");
assert.match(pickBlock, /aria-label=\{tr\("homepage\.pick\.back"\)\}[^>]*onClick=\{onBack\}/, "고르기: ← 뒤로");
assert.match(doneBlock, /<button type="button" className=\{styles\.back\} data-cover-close="" aria-label=\{tr\("homepage\.pick\.close"\)\} onClick=\{onClose\}>/, "사진 그리는 중 · 완성: 닫기");
assert.ok(doneBlock.indexOf("data-cover-close") < doneBlock.indexOf("styles.doneScroll"), "닫기는 창 맨 위 줄에(내용을 내려도 보인다)");
assert.match(pick, /useDialogFocus<HTMLDivElement>\(true, \{ initialFocus: [^}]*, onEscape: \(\) => \(stage === "photos" \|\| stage === "done" \? onClose\(\) : onBack\(\)\) \}\)/, "Esc · 안드로이드 뒤로도 같은 길");
const closeAt = screen.indexOf("onClose={");
assert.ok(closeAt > 0, "화면이 닫기 길을 넘긴다");
const closeHandler = screen.slice(closeAt, screen.indexOf("}", closeAt + 10) + 1);
assert.match(closeHandler, /setPickStage\(null\)/, "닫기는 창만 닫는다");
assert.ok(!/publish\(/.test(closeHandler), "닫기는 공개하지 않는다");

console.log("rule-screen-cover: 덮는 창은 body 에 붙여 갇히지 않는다 · 홈페이지 화면의 창 셋 모두 · 색 토큰 그대로 · 시안 고르기 창은 단계마다 닫는 길 — 통과");
