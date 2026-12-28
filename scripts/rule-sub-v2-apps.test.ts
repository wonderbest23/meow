import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 앱 · 서비스 연결(/plan/my/apps) 목록 화면의 새 모양 — 사장님 2026-12-16(2차 시안). 값은 우리가 정한 것(lib/look/sub-v2-apps.json).
 *   A1 값 한 곳     화면 CSS 의 .v2 묶음 변수 = 값 파일 · 색은 토큰으로만(손으로 적은 색 없음) · 흰 바탕
 *   A2 검색         머리줄 바로 아래(안내 띠 · 분류 칩보다 먼저) · 떠 있지 않다 · 찾는 법(라벨 · 검색 칸 · 머리줄 + → 검색 칸)은 그대로
 *   A3 띠 · 칩      '잠가서 보관 중이에요' 안내는 옅은 기운 띠 · 고른 분류 칩은 옅은 기운 + 강조색 글
 *   A4 세 칸 타일   분류 묶음은 세 칸 타일(앱 칸 + 아래 이름 가운데) · 칸 전체가 연결 상세로 가는 같은 링크 · 설명 줄은 연결 상세 '할 수 있는 일'에 그대로
 *   A5 상태         연결됨 = 검정 동그라미 체크(읽어 주는 이름 있음) · 연결 전 = + (줄이 보이던 상태 그대로, 새 상태 없음)
 *   A6 찾는 중      찾는 동안은 예전 줄 모양(앱 칸 + 이름 + 설명 + 오른쪽 표시)
 *   A7 그대로       머리줄(← · 제목 · +) · 연결 상세는 값 표 변수 그대로
 *   A8 쓰기 편하게  이름은 줄바꿈(넘치지 않는다) · 칸은 누르는 자리 높이 이상 · 초점 테두리 · 어두운 화면 글 · 바탕
 * 값을 실제 화면에서 재는 일은 scripts/ui-rules-connected-apps.mjs.
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
function decl(css: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of bare(css).matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (!sel.split(",").some((one) => one.trim() === selector)) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  }
  if (!hit) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
  return out;
}
const L = JSON.parse(read("lib/look/sub-v2-apps.json")) as { _: string; vars: Record<string, string>; accentDark: string; page: string; columns: string; tap: number; onFill: string; seen: { tint: number[]; accent: number[] } };
const E = JSON.parse(read("lib/look/editorial.json")) as { tokens: Record<string, string>; button: Record<string, string> };
const CSS = "app/plan/my/apps/apps.module.css", SCREEN = "app/plan/my/apps/AppsScreen.tsx", DETAIL = "app/plan/my/apps/[id]/AppDetail.tsx";
const DARK = ":global(html[data-app-theme=\"dark\"])";

rule("A1 값 한 곳 — .v2 변수 = 값 파일 · 토큰 색만 · 흰 바탕", () => {
  assert.match(L._, /사장님 2026-12-16\(2차 시안\)/); assert.match(L._, /참고 앱을 잰 값이 아니다/);
  // 2026-12-25 새 모양과 같은 값 — 체크 바탕 · 체크 색 · 화면 규칙이 재는 색(seen)
  const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  assert.equal(L.vars["--v2-fill"], E.button.fill); assert.equal(L.onFill, E.button.onFill); assert.deepEqual(L.seen.tint, rgb(E.tokens["--ui-tint"])); assert.deepEqual(L.seen.accent, rgb(E.tokens["--ui-accent"]));
  const css = read(CSS), v2 = decl(css, ".v2");
  for (const [name, value] of Object.entries(L.vars)) assert.equal(v2[name], value, `.v2 ${name}`);
  assert.deepEqual(Object.keys(v2).filter((name) => name.startsWith("--v2-")).sort(), Object.keys(L.vars).sort(), ".v2 에 값 파일에 없는 변수가 없다");
  for (const used of bare(css).matchAll(/var\((--v2-[a-z-]+)\)/g)) assert.ok(used[1] in L.vars, `CSS 가 값 파일에 없는 변수 ${used[1]} 를 쓴다`);
  for (const name of Object.keys(L.vars)) assert.ok(bare(css).includes(`var(${name})`), `${name} 를 쓰는 곳이 없다`);
  assert.equal(v2.background, L.page);
  assert.doesNotMatch(bare(css), /#[0-9a-f]{3,8}\b|rgb\(/i, "손으로 적은 색이 없다");
  assert.equal(decl(css, `${DARK} .v2`)["--v2-accent"], L.accentDark, "어두운 화면의 강조색 글 = --ui-accent(토큰이 밝아진다)");
  assert.match(read(SCREEN), /<main className=\{`\$\{styles\.screen\} \$\{styles\.v2\}`\} style=\{appsLookVars\(\)\} data-my-apps="" data-screen-bg="white">/);
  assert.ok(!read(DETAIL).includes("styles.v2"), "연결 상세는 새 모양 묶음을 달지 않는다");
});

rule("A2 검색 — 머리줄 바로 아래 · 떠 있지 않다 · 찾는 법은 그대로", () => {
  const src = read(SCREEN), at = (mark: string) => { const i = src.indexOf(mark); assert.ok(i > 0, `${mark} 가 없다`); return i; };
  assert.ok(at("</header>") < at("data-apps-search=\"\"") && at("data-apps-search=\"\"") < at("data-apps-secure=\"\"") && at("data-apps-secure=\"\"") < at("data-apps-pills=\"\""), "머리줄 → 검색 → 안내 띠 → 분류 칩");
  assert.match(src, /<label className=\{styles\.search\} htmlFor=\{inputId\} data-apps-search="">/);
  assert.match(src, /<input ref=\{input\} id=\{inputId\} type="search" value=\{query\} onChange=\{\(event\) => setQuery\(event\.target\.value\)\} placeholder="검색" aria-label="연결할 서비스 찾기" enterKeyHint="search" autoComplete="off" \/>/);
  assert.match(src, /onClick=\{\(\) => input\.current\?\.focus\(\)\}[^>]*data-apps-plus/);
  const css = read(CSS), search = decl(css, ".v2 .search");
  assert.equal(search.position, "static"); assert.equal(search["box-shadow"], "none");
  assert.equal(search.margin, "var(--v2-search-top) var(--apps-search-side) 0"); assert.equal(search["border-radius"], "var(--v2-search-radius)"); assert.equal(search.height, "var(--v2-search-height)");
  assert.equal(search.background, "var(--ui-page)");
  assert.ok(!/position:\s*fixed/.test(bare(css).split(".scrim")[0]), "목록 화면에 떠 있는 칸이 없다");
  assert.match(decl(css, ".v2")["padding-bottom"], /^calc\(var\(--v2-end\) \+ env\(safe-area-inset-bottom\)\)$/, "아래에 검색 칸 자리를 비워 두지 않는다");
  assert.match(decl(css, ".search:focus-within").outline, /solid var\(--app-focus-ring\)$/, "검색 칸 초점 테두리");
});

rule("A3 안내 띠는 옅은 종이색 · 분류는 글자 탭 — 고른 칸만 굵은 글 + 초록 밑줄, 상자 없음", () => {
  const css = read(CSS), box = decl(css, ".v2 .box");
  assert.equal(box.background, "var(--v2-tint)"); assert.equal(box["margin-top"], "var(--apps-box-top)");
  assert.equal(decl(css, ".v2 .boxTile").background, "var(--ui-card)"); assert.equal(decl(css, ".v2 .boxTile").color, "var(--v2-accent)");
  const off = decl(css, ".pill"), on = decl(css, ".pill[aria-selected=true]");
  assert.equal(off.background, "none"); assert.equal(off.color, "var(--ui-sub)"); assert.equal(decl(css, ".pill::before").inset, "-8px 0", "누르는 칸 45");
  assert.equal(on.color, "var(--ui-ink)"); assert.equal(on["font-weight"], "700"); assert.equal(on["box-shadow"], "inset 0 -2px 0 var(--ui-accent)"); assert.ok(!on.background, "상자 없음");
  const src = read(SCREEN);
  assert.match(src, /role="tablist" aria-label="분류" data-apps-pills=""/);
  assert.match(src, /role="tab" aria-selected=\{!searching && view === pill\.id\} className=\{styles\.pill\} onClick=\{\(\) => \{ setQuery\(""\); setView\(pill\.id\); \}\} data-apps-pill=\{pill\.id\}/, "칩 동작 그대로");
  assert.match(src, /<b data-apps-secure-title="">잠가서 보관 중이에요<\/b>/);
  assert.match(src, /\{connected\.length > 0 && <Link href="\/plan\/my\/privacy" className=\{styles\.box\} data-apps-secure="">/, "보관 중이라는 안내는 연결한 것이 있을 때만(없는데 보관 중이라고 말하지 않는다)");
});

rule("A4 세 칸 타일 — 앱 칸 + 아래 이름 · 칸 전체가 연결 상세 링크 · 설명은 연결 상세에", () => {
  const css = read(CSS), grid = decl(css, ".grid");
  assert.equal(grid.display, "grid"); assert.equal(grid["grid-template-columns"], L.columns); assert.equal(grid.gap, "var(--v2-grid-gap)");
  assert.equal(grid.padding, "0 var(--apps-row-side)"); assert.equal(decl(css, ".groupHead + .grid")["margin-top"], "var(--v2-grid-top)");
  assert.equal(decl(css, ".tiles + .group")["margin-top"], "var(--v2-group-gap)");
  const cell = decl(css, ".cell");
  assert.equal(cell.display, "flex"); assert.equal(cell["flex-direction"], "column"); assert.equal(cell["align-items"], "center");
  assert.equal(cell.border, "var(--v2-hair)"); assert.equal(cell["border-radius"], "var(--v2-cell-radius)"); assert.equal(cell.padding, "var(--v2-cell-pad)"); assert.equal(cell.position, "relative");
  const name = decl(css, ".cellName");
  assert.equal(name["font-size"], "var(--v2-name-size)"); assert.equal(name["text-align"], "center"); assert.equal(name["margin-top"], "var(--v2-name-top)");
  const tile = decl(css, ".v2 .tile_row");
  assert.equal(tile.background, "var(--v2-tint)"); assert.equal(tile.color, "var(--v2-accent)");
  const src = read(SCREEN), from = src.indexOf("function AppCell"), body = src.slice(from, src.indexOf("\n}", from));
  assert.ok(from > 0, "AppCell 이 없다");
  assert.match(body, /<Link className=\{styles\.cell\} href=\{appHref\(item\.key\)\} data-apps-row=\{item\.key\} data-apps-cell="" data-state=\{item\.state\}>/, "칸 전체가 줄과 같은 곳으로 가는 링크");
  assert.match(body, /<AppTile name=\{item\.name\} kind="row" \/>/, "앱 칸은 줄과 같은 부품");
  assert.match(body, /<b className=\{styles\.cellName\} data-apps-row-name="">\{item\.name\}<\/b>/);
  assert.ok(!/item\.summary|appLine\(/.test(body), "타일 칸에는 설명 줄을 두지 않는다");
  assert.match(read(DETAIL), /<dt>제공 기능<\/dt><dd data-apps-detail-do="">\{appLine\(item, back\?\.asked\)\}<\/dd>/, "설명은 연결 상세에 그대로");
  assert.match(read("lib/connect/apps.ts"), /if \(!said \|\| said === name\) return item\.summary;/);
  assert.equal(src.match(/<div className=\{styles\.grid\} data-apps-grid="">/g)?.length, 2, "분류 묶음 · '연결됨' 보기 둘 다 타일");
  assert.match(src, /\{group\.more && <button type="button" className=\{styles\.all\} onClick=\{\(\) => setView\(group\.id\)\} data-apps-all=\{group\.id\}>전체 보기/, "'전체 보기'는 그대로");
});

rule("A5 상태 — 연결됨은 검정 체크(이름 있음) · 연결 전은 아무 표시도 없다(칸 전체가 누르는 자리)", () => {
  const src = read(SCREEN), from = src.indexOf("function AppCell"), body = src.slice(from, src.indexOf("\n}", from));
  assert.match(body, /item\.state === "connected"/);
  assert.match(body, /<span className=\{styles\.cellDone\} role="img" aria-label=\{DONE\} data-apps-cell-done=""><Check strokeWidth=\{3\} aria-hidden="true" \/><\/span>/);
  assert.ok(!/data-apps-row-plus|cellPlus|rowPlus/.test(src + read(CSS)), "어떤 칸에만 붙은 + 는 뜻을 알 수 없었다(2026-12-29 화면 점검)");
  assert.match(src, /const DONE = "연결됨";/); assert.match(src, /<span data-apps-row-line="">\{item\.state === "connected" \? DONE : appLine\(item\)\}<\/span>/, "줄은 설명 자리에 같은 말");
  const css = read(CSS), done = decl(css, ".cellDone");
  assert.equal(done.position, "absolute"); assert.equal(done.width, "var(--v2-badge)"); assert.equal(done.height, "var(--v2-badge)"); assert.equal(done["border-radius"], "50%");
  assert.equal(done.background, "var(--v2-fill)"); assert.equal(done.color, L.onFill, "체크 = 채움 위 글(어두운 화면에서는 밝은 바탕에 짙은 체크)"); assert.equal(done.top, "var(--v2-badge-inset)"); assert.equal(done.right, "var(--v2-badge-inset)");
  assert.equal(decl(css, ".cellDone svg").width, "var(--v2-badge-icon)");
  assert.ok(!/--v2-fill:/.test(bare(css).split(".v2 {")[1].split("}").slice(1).join("}")), "어두운 화면에서 체크 바탕만 따로 바꾸지 않는다 — 채움과 체크 색은 토큰이 함께 바꾼다(체크가 읽힌다)");
});

rule("A6 찾는 중 — 예전 줄 모양", () => {
  const src = read(SCREEN);
  assert.match(src, /\{searching \? group\.rows\.map\(\(item\) => <AppRow key=\{item\.key\} item=\{item\} \/>\)\s*: <div className=\{styles\.grid\} data-apps-grid="">\{group\.rows\.map\(\(item\) => <AppCell key=\{item\.key\} item=\{item\} \/>\)\}<\/div>\}/);
  assert.match(src, /className=\{searching \? styles\.group : `\$\{styles\.group\} \$\{styles\.tiles\}`\}/);
  const from = src.indexOf("function AppRow"), body = src.slice(from, src.indexOf("\n}", from));
  assert.match(body, /<Link className=\{styles\.row\} href=\{appHref\(item\.key\)\} data-apps-row=\{item\.key\} data-state=\{item\.state\}>/);
  assert.match(body, /<b data-apps-row-name="">\{item\.name\}<\/b><span data-apps-row-line="">\{item\.state === "connected" \? DONE : appLine\(item\)\}<\/span>/);
  assert.match(src, /const found = searchApps\(items, query\);/); assert.match(src, /<button type="button" className=\{styles\.row\} onClick=\{ask\} data-apps-ask="">/);
});

rule("A7 머리줄 · 연결 상세는 그대로", () => {
  const src = read(SCREEN), css = read(CSS);
  assert.match(src, /<header className=\{styles\.head\}>\s*<Link href=\{back\.href\} className=\{styles\.circle\} aria-label=\{back\.label\} data-apps-back="" data-apps-back-to=\{back\.to\}><ArrowLeft className=\{styles\.headIcon\} strokeWidth=\{2\} aria-hidden="true" \/><\/Link>\s*<h1 className=\{styles\.title\} data-apps-title="">\{APPS_TITLE\}<\/h1>/);
  const title = decl(css, ".title"), circle = decl(css, ".circle");
  assert.equal(title["font-size"], "var(--apps-head-titleSize)"); assert.equal(title["font-weight"], "var(--apps-head-titleWeight)"); assert.equal(title["text-align"], "center");
  assert.equal(circle.width, "var(--apps-head-circle)"); assert.equal(circle.border, "1px solid var(--apps-head-ring)");
  assert.equal(decl(css, ".head")["grid-template-columns"], "var(--apps-head-circle) minmax(0, 1fr) var(--apps-head-circle)");
  for (const selector of [".detailTop", ".detailFacts", ".blackPill", ".cut", ".dialog"]) assert.ok(!Object.values(decl(css, selector)).some((value) => value.includes("--v2-")), `${selector} 는 새 모양 값을 쓰지 않는다`);
  assert.equal(decl(css, ".blackPill").background, "var(--apps-pills-on)");
  // 연결 상세 — 앱 이름은 한 번(머리줄은 화면 이름), 상태도 한 번(까닭 줄이 있으면 그 줄 이름으로만)
  const detail = read(DETAIL);
  assert.match(detail, /<h1 className=\{styles\.title\} data-apps-title="">\{APPS_TITLE\}<\/h1>/); assert.match(detail, /<b data-apps-detail-name="">\{item\.name\}<\/b>/);
  assert.match(detail, /data-apps-detail-kind="">\{item\.reason \? category : `\$\{category\} · \$\{STATE_LINE\[item\.state\]\}`\}<\/span>/);
  assert.match(detail, /: item\.state === "ready" && <div><dt>연결하면<\/dt>/, "'연결하면'은 지금 연결할 수 있을 때만");
});

rule("A8 쓰기 편하게 — 이름 줄바꿈 · 누르는 자리 · 초점 · 어두운 화면", () => {
  const css = read(CSS), name = decl(css, ".cellName"), cell = decl(css, ".cell");
  assert.ok(!("white-space" in name), "이름을 한 줄로 묶지 않는다"); assert.equal(name["overflow-wrap"], "anywhere"); assert.equal(name["word-break"], "keep-all"); assert.equal(name["max-width"], "100%");
  assert.equal(cell["min-width"], "0"); assert.equal(cell["min-height"], "var(--v2-cell-min)");
  assert.ok(!("height" in cell), "칸 높이를 묶지 않는다(큰 글씨에서 늘어난다)");
  assert.ok(parseFloat(L.vars["--v2-cell-min"]) >= L.tap, "칸은 누르는 자리 높이 이상");
  assert.match(decl(css, ".cell:focus-visible").outline, /solid var\(--app-focus-ring\)$/, "타일 칸 초점 테두리");
  assert.equal(decl(css, `${DARK} .v2`).color, "var(--ui-ink)");
  for (const selector of [".title", ".groupTitle", ".cellName", ".rowText b", ".boxText b", ".search input"]) assert.equal(decl(css, `${DARK} .v2 ${selector}`).color, "var(--ui-ink)", `어두운 화면 ${selector} 글`);
  const ring = decl(css, `${DARK} .v2 .circle`);
  assert.equal(ring.background, "var(--ui-card)"); assert.equal(ring.color, "var(--ui-ink)"); assert.equal(ring["border-color"], "var(--ui-hair)");
});

if (failed) { console.log(`\nrule-sub-v2-apps: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-sub-v2-apps: ok");
