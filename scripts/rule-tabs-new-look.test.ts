import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

/*
 * 네 탭(찾아보기 · 사람 · 모음함 · 내 설정)의 새 모양. 값은 lib/look/tabs-look.json, 뜻은 lib/look/editorial.json.
 * 사장님 2026-12-16 "레이아웃이 지금 다 똑같으니까 기능은 살리되 다른 플랫폼처럼 보여야 해 · 채팅 쪽은 손대지 말고" → 흰 바탕 · 카드 대신 선과 여백.
 * 사장님 2026-12-25 "카테고리나 그런 범용 UI 디자인들 AI특유 슬롭 디자인쓰지말고 나노바나나3한테맡겨서 … 그걸로 다바꿔" → 파란 기운 · 그림 네모 · 색 띠 · 2열 카드도 없앤다. 검정 글 · 가는 줄 · 짙은 초록 하나.
 *   T1 내 설정   흰 바탕 · 주 화면의 카드는 틀 없음(둥근 흰 카드 아님) · 계정은 얼굴 원 52 프로필 줄 · 사용량 막대 한 색 · 묶음 사이는 굵은 띠
 *   T2 사람      흰 바탕 · 묶음은 카드가 아니라 선으로 나눈 구역 · 검색칸은 테두리 네모 · 직원 연결 안내는 글과 단추(색 띠 · 그림 없음)
 *   T3 모음함    파일 · 미디어는 밑줄 탭 · 파일은 가는 줄로 나눈 줄(이름 + 종류) · 만들기 시트도 같은 줄
 *   T4 찾아보기  보기 전환은 밑줄 탭 · 분류는 지금 보는 것 하나(나머지는 창 안) · 일감은 한 줄(제목 + 한 줄 설명, 넘치면 … — 전부는 시트에) · 최근에 본 일 하나만 크게
 *   T5 채팅은 그대로 — 이 파일들만 바뀐다(대화 화면 CSS 에 새 모양 표시가 없다)
 * 기능 · 글 · 누르는 곳은 그대로(화면 코드의 data-* 자리는 다른 규칙 시험이 본다). 값을 실제 화면에서 재는 일은 scripts/ui-rules.mjs.
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function decl(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  }
  if (!hit) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
  return out;
}
const L = JSON.parse(read("lib/look/tabs-look.json")); const E = JSON.parse(read("lib/look/editorial.json"));
const TINT: string = L.tint, UNDER: string = L.underline;

rule("T1 내 설정 — 흰 바탕 · 틀 없는 구역 · 프로필 줄 · 한 색 막대", () => {
  const css = read("app/plan/my/my.module.css");
  assert.equal(decl(css, ":global([data-side-screen]):has(.screen)").background, "var(--ui-card)");
  assert.match(read("app/plan/my/MyHead.tsx"), /MY_FRAME = \{ current: "my", tone: "white", side: 16 \}/);
  const flat = decl(css, ".screen .card");
  assert.equal(flat["border-radius"], L.flat.radius); assert.equal(flat.background, L.flat.background);
  const face = decl(css, ".screen .accountIcon");
  assert.equal(face.width, L.my.face); assert.equal(face["border-radius"], "50%"); assert.equal(face.background, TINT); assert.equal(face.color, L.accent);
  assert.equal(decl(css, ".screen .meter i").background, L.bar);
  assert.equal(decl(css, ".screen .group")["border-top"], L.my.band);
});

rule("T2 사람 — 선으로 나눈 구역 · 테두리 검색칸 · 색 띠 없는 안내", () => {
  const css = read("app/plan/people/people.module.css"), view = read("app/plan/people/People.tsx");
  assert.match(read("app/plan/people/PeopleHead.tsx"), /current: "people", tone: "white"/);
  const card = decl(css, ".card");
  assert.equal(card["border-radius"], L.flat.radius); assert.equal(card.background, L.flat.background); assert.equal(card["border-top"], L.hair);
  const search = decl(css, ".search");
  assert.equal(search["border-radius"], L.people.searchRadius); assert.equal(search.border, L.hair); assert.equal(search.background, "transparent");
  const empty = decl(css, ".empty");
  assert.ok(!empty.background && !empty["border-radius"], "안내에 색 띠를 깔지 않는다"); assert.equal(empty.display, "grid"); assert.equal(empty.padding, L.people.emptyPadding);
  assert.ok(!/emptyArt|<img|<svg/.test(view), "안내에 그림이 없다");
  assert.equal(decl(css, ".emptyButton").background, L.fill);
  const face = decl(css, ".face");
  assert.equal(face.background, TINT); assert.equal(face.color, L.accent);
});

rule("T3 모음함 — 밑줄 탭 · 가는 줄 목록 · 같은 줄의 만들기 시트", () => {
  const css = read("app/plan/files/files.module.css"), view = read("app/plan/files/Files.tsx");
  assert.equal(decl(css, ".segment")["border-bottom"], L.hair);
  const on = decl(css, ".segment button[aria-selected=\"true\"]");
  assert.equal(on["box-shadow"], UNDER); assert.equal(on.background, "transparent");
  for (const [selector, height] of [[".item", L.files.item], [".kind", L.files.kind]] as const) {
    const row = decl(css, selector);
    assert.equal(row["min-height"], height); assert.equal(row["border-bottom"], L.hair, `${selector}: 가는 줄`); assert.ok(!row.background && !row["border-radius"], `${selector}: 판이 아니라 줄`);
  }
  assert.ok(!/itemTile|FileArt|tileArt/.test(view + css), "그림 칸이 남지 않았다"); assert.ok(!/repeat\(2/.test(css), "파일은 한 줄에 하나(이름이 잘리지 않게)");
  assert.equal(decl(css, ".create").color, L.accent);
});

rule("T4 찾아보기 — 밑줄 탭 · 지금 보는 것 하나 · 한 줄 목록 · 최근에 본 일 하나만 크게", () => {
  const css = read("app/plan/explore/explore.module.css"), page = read("app/plan/explore/Explore.tsx");
  assert.equal(decl(css, ".views button[aria-selected=true]")["box-shadow"], UNDER);
  // 분류는 늘어놓지 않는다(2026-12-25) — 지금 보는 것 하나 + 맞추기. 둘 다 색 바탕 없이 누르는 자리 44, 고른 분류는 창 안에서
  const part = decl(css, ".part"), box = decl(css, ".part::before"), tune = decl(css, ".tune"), bar = E.explore.bar;
  for (const one of [part, tune]) { assert.equal(one.background, "transparent"); assert.equal(one.border, "0"); assert.equal(one.height, L.tabs.button); assert.equal(one.height, bar.tap); assert.equal(one["font-size"], bar.text); }
  assert.equal(part["font-weight"], "700"); assert.equal(box.border, L.hair); assert.ok(!box.background, "지금 보는 것에 색 바탕을 깔지 않는다"); assert.equal(decl(css, ".tune[data-on] span")["text-decoration-color"], "var(--ui-accent)");
  assert.ok(!/className=\{styles\.chips?\b/.test(page), "첫 화면에 분류를 늘어놓지 않는다"); assert.equal(page.match(/<ExploreBar\b/g)?.length, 1);
  const row = decl(css, ".row"); assert.equal(row["grid-template-columns"], L.explore.columns); assert.equal(row["border-bottom"], L.hair); assert.ok(!row.background && !row["border-radius"], "일감은 카드가 아니라 줄");
  assert.equal(decl(css, ".title")["font-size"], L.explore.title); assert.equal(decl(css, ".title")["font-weight"], L.explore.titleWeight);
  // 사장님 2026-12-16: "아래 설명이 너무 많으면 안 돼 — 제목만 보이게 하든지 한 줄에 다 보이게" — 설명은 한 줄(넘치면 …), 전부는 누르면 열리는 시트에
  const line = decl(css, ".line"); assert.equal(line["white-space"], "nowrap"); assert.equal(line["text-overflow"], "ellipsis"); assert.equal(line["font-size"], L.explore.line);
  assert.match(read("app/plan/explore/ExploreSheet.tsx"), /task\.line/, "설명은 누르면 열리는 시트에 그대로");
  assert.equal(decl(css, ".recent strong")["font-size"], L.explore.recent); assert.equal(page.match(/className=\{styles\.recent\}/g)?.length, 1, "크게 보이는 것은 하나");
});

rule("T5 채팅 · 하위 화면 · 참고 판은 그대로, 단추는 어두운 화면에서도 읽힌다", () => {
  for (const path of ["app/plan/talk/talk.module.css"]) assert.ok(!read(path).includes("새 모양(2026-12-16)"), `${path} 는 건드리지 않는다`);
  for (const path of ["app/plan/my/my.module.css", "app/plan/people/people.module.css", "app/plan/files/files.module.css"]) assert.ok(read(path).includes("새 모양(2026-12-16)"), `${path} 새 모양 표시`);
  assert.ok(read("app/plan/explore/explore.module.css").includes("2026-12-25 새 모양"), "찾아보기 새 모양 표시");
  // 내 설정 새 모양은 .screen 안에서만 — 하위 화면(.sub)은 예전 모양
  const my = read("app/plan/my/my.module.css"); const from = my.indexOf("새 모양(2026-12-16)"); const block = my.slice(my.indexOf("*/", from) + 2, my.indexOf("/*", my.indexOf("*/", from) + 2));
  for (const [, sel] of block.matchAll(/(?:^|\})\s*([^{}]+?)\s*\{/g)) for (const one of sel.split(",")) assert.ok(/\.screen\b/.test(one), `내 설정 새 모양 규칙은 .screen 안: ${one.trim()}`);
  // 참고 판(시트가 없다)에서는 설명 줄이 보인다
  const explore = read("app/plan/explore/explore.module.css");
  assert.equal(decl(explore, ".list[data-explore-list] .line")["white-space"], "normal", "참고 판은 설명을 자르지 않고 줄에 둔다(시트가 없다)"); assert.equal(decl(explore, ".list[data-explore-list] .line").overflow, "visible");
  assert.match(read("app/plan/explore/ReferenceExplore.tsx"), /className=\{styles\.list\} data-explore-list/);
  // 채운 단추는 바탕과 글이 짝으로 뒤집힌다(--ui-fill · --ui-on-fill) — 어두운 화면에서 한쪽만 바꾸지 않는다
  for (const [path, button] of [["app/plan/people/people.module.css", ".emptyButton"], ["app/plan/files/files.module.css", ".emptyCreate"]] as const) {
    const css = read(path); assert.equal(decl(css, button).background, L.fill); assert.equal(decl(css, ".screen")["--tab-fill"], L.fillValue);
    assert.ok(!/data-app-theme="dark"[^{]*\{[^}]*--tab-fill:/.test(css), `${path}: 어두운 화면에서 단추 바탕을 밝게 바꾸지 않는다`);
    for (const [, sel, inner] of css.matchAll(/(:global\(html\[data-app-theme="dark"\]\)[^{]*)\{([^}]*)\}/g)) if (sel.includes(button)) assert.ok(/var\(--tab-fill\)/.test(inner) || !/background/.test(inner), `${path}: 어두운 화면 ${button} 바탕`);
  }
});

rule("T6 앱(WebKit)에서 본 흠 — 제목이 잘리지 않고 · 안내 글이 좁은 칸에 눌리지 않고 · 친구 구역이 다른 구역과 같은 왼끝", () => {
  // 2026-12-16 배포 뒤 시뮬레이터 앱: 찾아보기 카드의 표가 '문…'로 잘렸다 — 줄 수를 자르는 상자(-webkit-box · line-clamp)를 WebKit 이 말줄임했다. 일감 제목은 자르지 않는 보통 글
  const title = decl(read("app/plan/explore/explore.module.css"), ".title");
  assert.ok(!title.overflow && !title["-webkit-line-clamp"] && !title["white-space"], "제목은 줄바꿈하고 자르지 않는다"); assert.equal(title["overflow-wrap"], "anywhere");
  assert.equal(decl(read("app/plan/explore/explore.module.css"), ".soon")["white-space"], "nowrap", "'준비 중'은 줄바꿈하지 않는다");
  // 사람: 안내는 한 칸 — 글이 그림 칸(좁은 둘째 칸)으로 밀리지 않는다 · 안내끼리는 가는 줄로 나눈다
  const people = read("app/plan/people/people.module.css");
  assert.ok(!decl(people, ".empty")["grid-template-columns"], "안내는 한 칸");
  assert.equal(decl(people, ".empty + .empty")["padding-top"], L.people.emptyGap); assert.equal(decl(people, ".empty + .empty")["border-top"], L.hair);
  // 친구 구역 머리 · 안내 글도 다른 구역처럼 왼끝에서 시작(시트는 빼고)
  assert.equal(decl(people, ".screen[data-people] .card[data-friends] > :not(dialog)")["padding-inline"], "0");
});

rule("T7 그림 네모 없음 — 일감 · 분류 · 파일 앞에 아이콘 타일이나 이모지를 붙이지 않는다(그림 파일도 남기지 않는다)", () => {
  for (const path of ["app/plan/explore/Explore.tsx", "app/plan/explore/ExploreSheet.tsx", "app/plan/explore/ShowcaseSection.tsx", "app/plan/explore/StartupHub.tsx", "app/plan/explore/StartupInfoSection.tsx", "app/plan/files/Files.tsx", "app/plan/people/People.tsx"]) {
    const src = read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/\p{Extended_Pictographic}/u.test(src), `${path}: 이모지`); assert.ok(!/\.emoji\b|EMOJI|icons\/|backgroundImage|maskImage/.test(src), `${path}: 그림 타일`);
  }
  for (const dir of ["explore", "explore-chips", "files"]) assert.ok(!existsSync(new URL(`../public/icons/${dir}`, import.meta.url)), `public/icons/${dir}: 쓰지 않는 그림이 남았다`);
  assert.match(read("app/plan/explore/ReferenceExplore.tsx"), /data-explore-icon="">\{task\.emoji\}/, "참고 판(운영자)은 실측 그대로");
});

if (failed) { console.log(`\nrule-tabs-new-look: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-tabs-new-look: ok");
