import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { EXPLORE_CHIPS, EXPLORE_TASKS, exploreChipIconUrl, exploreIconUrl } from "../lib/explore/tasks";
import { fileArtUrl } from "../lib/files/art";

/*
 * 네 탭(찾아보기 · 사람 · 모음함 · 내 설정)의 새 모양(사장님 2026-12-16: "레이아웃이 지금 다 똑같으니까 기능은 살리되 다른 플랫폼처럼 보여야 해 · 채팅 쪽은 손대지 말고").
 * 예전 모양 = 네 화면 모두 '큰 제목 + 둥근 흰 카드 반복'(참고 앱 실측). 새 모양 = 흰 바탕 · 카드 대신 선과 여백 · 강조색은 파랑(--ui-blue) 하나 · 화면마다 다른 배열.
 *   T1 내 설정   흰 바탕 · 주 화면의 카드는 틀 없음(둥근 흰 카드 아님) · 계정은 얼굴 원 52 프로필 줄 · 사용량 막대는 파랑 · 묶음 사이는 굵은 띠
 *   T2 사람      흰 바탕 · 묶음은 카드가 아니라 선으로 나눈 구역 · 검색칸은 테두리 네모(r12) · 직원 연결은 파란 띠 안내(왼쪽 글 + 오른쪽 그림) · 얼굴 원은 파란 기운
 *   T3 모음함    파일 · 미디어는 밑줄 탭(고른 칸 아래 파란 줄) · 파일은 2열 타일(큰 그림 칸 + 아래 이름) · '+ 만들기'는 파랑
 *   T4 찾아보기  보기 전환은 밑줄 탭 · 칩은 테두리, 고른 칩은 파란 기운 · 일감은 2열 카드에 제목만(설명은 시트에), 첫 일감은 두 칸짜리 대표 카드(설명 한 줄)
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
const L = JSON.parse(read("lib/look/tabs-look.json"));
const TINT: string = L.tint, UNDER: string = L.underline;

rule("T1 내 설정 — 흰 바탕 · 틀 없는 구역 · 프로필 줄 · 파란 막대", () => {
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

rule("T2 사람 — 선으로 나눈 구역 · 테두리 검색칸 · 파란 띠 안내", () => {
  const css = read("app/plan/people/people.module.css");
  assert.match(read("app/plan/people/PeopleHead.tsx"), /current: "people", tone: "white"/);
  const card = decl(css, ".card");
  assert.equal(card["border-radius"], L.flat.radius); assert.equal(card.background, L.flat.background); assert.equal(card["border-top"], L.hair);
  const search = decl(css, ".search");
  assert.equal(search["border-radius"], L.people.searchRadius); assert.equal(search.border, L.hair); assert.equal(search.background, "transparent");
  const empty = decl(css, ".empty");
  assert.equal(empty.background, TINT); assert.equal(empty["border-radius"], L.people.bandRadius); assert.equal(empty.display, "grid");
  assert.equal(decl(css, ".emptyButton").background, L.fill);
  const face = decl(css, ".face");
  assert.equal(face.background, TINT); assert.equal(face.color, L.accent);
});

rule("T3 모음함 — 밑줄 탭 · 2열 타일 · 파란 만들기", () => {
  const css = read("app/plan/files/files.module.css");
  assert.equal(decl(css, ".segment")["border-bottom"], L.hair);
  const on = decl(css, ".segment button[aria-selected=\"true\"]");
  assert.equal(on["box-shadow"], UNDER); assert.equal(on.background, "transparent");
  assert.equal(decl(css, ".groups section")["grid-template-columns"], L.files.columns);
  const tile = decl(css, ".itemTile");
  assert.equal(tile["aspect-ratio"], L.files.tileRatio); assert.equal(tile.background, TINT);
  assert.equal(decl(css, ".create").color, L.accent);
});

rule("T4 찾아보기 — 밑줄 탭 · 테두리 칩 · 2열 제목 카드와 대표 카드", () => {
  const css = read("app/plan/explore/explore.module.css");
  assert.equal(decl(css, ".views button[aria-selected=true]")["box-shadow"], UNDER);
  const chip = decl(css, ".screen:not([data-explore-board]) .chip[aria-pressed=true]");
  assert.equal(chip.background, TINT); assert.equal(chip.color, L.accent);
  // 일감 = 2열 카드에 제목만, 첫 일감은 대표 카드(사장님이 바나나3 시안에서 고른 '안 A' · "아래 설명이 너무 많으면 안 돼 — 제목만 보이게 하든지 한 줄에 다 보이게")
  assert.equal(decl(css, ".list")["grid-template-columns"], L.explore.columns);
  const icon = decl(css, ".icon");
  assert.equal(icon.width, L.explore.icon); assert.equal(icon.background, TINT);
  assert.equal(decl(css, ".line").display, "none", "일감 카드에 설명 글을 늘어놓지 않는다");
  const lead = decl(css, ".group:first-child .row:first-child");
  assert.equal(lead["grid-column"], L.explore.lead); assert.equal(lead.background, TINT);
  const leadLine = decl(css, ".group:first-child .row:first-child .line");
  assert.equal(leadLine["white-space"], "nowrap"); assert.equal(leadLine["text-overflow"], "ellipsis");
  assert.match(read("app/plan/explore/ExploreSheet.tsx"), /task\.line/, "설명은 누르면 열리는 시트에 그대로");
});

rule("T5 채팅 · 하위 화면 · 참고 판은 그대로, 단추는 어두운 화면에서도 읽힌다", () => {
  for (const path of ["app/plan/talk/talk.module.css"]) assert.ok(!read(path).includes("새 모양(2026-12-16)"), `${path} 는 건드리지 않는다`);
  for (const path of ["app/plan/my/my.module.css", "app/plan/people/people.module.css", "app/plan/files/files.module.css", "app/plan/explore/explore.module.css"]) assert.ok(read(path).includes("새 모양(2026-12-16)"), `${path} 새 모양 표시`);
  // 내 설정 새 모양은 .screen 안에서만 — 하위 화면(.sub)은 예전 모양
  const my = read("app/plan/my/my.module.css"); const from = my.indexOf("새 모양(2026-12-16)"); const block = my.slice(my.indexOf("*/", from) + 2, my.indexOf("/*", my.indexOf("*/", from) + 2));
  for (const [, sel] of block.matchAll(/(?:^|\})\s*([^{}]+?)\s*\{/g)) for (const one of sel.split(",")) assert.ok(/\.screen\b/.test(one), `내 설정 새 모양 규칙은 .screen 안: ${one.trim()}`);
  // 참고 판(시트가 없다)에서는 설명 줄이 보인다
  const explore = read("app/plan/explore/explore.module.css");
  assert.equal(decl(explore, ".list[data-explore-list] .line").display, "block", "참고 판은 설명을 줄에 둔다");
  assert.match(read("app/plan/explore/ReferenceExplore.tsx"), /className=\{styles\.list\} data-explore-list/);
  // 흰 글자 단추 바탕은 밝은 · 어두운 화면 모두 짙은 파랑 — 어두운 화면에서 밝은 파랑(--ui-blue)으로 바꾸지 않는다
  for (const [path, button] of [["app/plan/people/people.module.css", ".emptyButton"], ["app/plan/files/files.module.css", ".emptyCreate"]] as const) {
    const css = read(path); assert.equal(decl(css, button).background, L.fill); assert.equal(decl(css, ".screen")["--tab-fill"], L.fillValue);
    assert.ok(!/data-app-theme="dark"[^{]*\{[^}]*--tab-fill:/.test(css), `${path}: 어두운 화면에서 단추 바탕을 밝게 바꾸지 않는다`);
    for (const [, sel, inner] of css.matchAll(/(:global\(html\[data-app-theme="dark"\]\)[^{]*)\{([^}]*)\}/g)) if (sel.includes(button)) assert.ok(/var\(--tab-fill\)/.test(inner) || !/background/.test(inner), `${path}: 어두운 화면 ${button} 바탕`);
  }
});

rule("T6 앱(WebKit)에서 본 흠 — 표가 잘리지 않고 · 그림 없는 안내 띠의 글이 좁은 칸에 눌리지 않고 · 친구 구역이 다른 구역과 같은 왼끝", () => {
  // 2026-12-16 배포 뒤 시뮬레이터 앱: 찾아보기 카드의 표가 '문…'로 잘렸다 — 줄 수를 자르는 상자(-webkit-box · line-clamp) 안의 블록 표를 WebKit 이 말줄임했다. 카드 제목은 자르지 않는 보통 블록
  const explore = read("app/plan/explore/explore.module.css");
  const title = decl(explore, ".groups .title");
  assert.equal(title.display, "block"); assert.equal(title.overflow, "visible"); assert.equal(title["-webkit-line-clamp"], "unset");
  const tag = decl(explore, ".title :global([data-card-tag])");
  assert.equal(tag.display, "block"); assert.equal(tag.width, "fit-content");
  // 사람: 그림 없는 안내 띠(업무 가르치기 · 업무 지도)는 한 칸 — 글이 그림 칸(좁은 둘째 칸)으로 밀리지 않는다
  const people = read("app/plan/people/people.module.css");
  assert.equal(decl(people, ".empty:not(:has(.emptyArt))")["grid-template-columns"], "minmax(0, 1fr)");
  assert.equal(decl(people, ".emptyText")["grid-column"], "1");
  assert.equal(decl(people, ".empty + .empty")["margin-top"], L.people.bandGap);
  // 친구 구역 머리 · 안내 글도 다른 구역처럼 왼끝에서 시작(시트는 빼고)
  assert.equal(decl(people, ".screen[data-people] .card[data-friends] > :not(dialog)")["padding-inline"], "0");
});

rule("T7 그림 — 찾아보기 일감 · 모음함 파일 종류마다 같은 선 그림 한 장(이모지 · 제각각 아이콘 대신), 색은 화면의 파랑 하나", () => {
  // 사장님 2026-12-16: "기본적인 아이콘이나 파일 이미지 형태로 나노바나나3를 통해서 다 만들어서 넣어"
  const names = (dir: string) => readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((name) => name.endsWith(".png")).map((name) => name.slice(0, -4)).sort();
  assert.deepEqual(names(L.explore.art.dir), EXPLORE_TASKS.map((task) => task.id).sort(), "일감마다 그림 한 장 — 일감을 더하면 그림도 더한다(남는 그림도 없다)");
  assert.deepEqual(names(L.files.art.dir), [...L.files.art.kinds].sort(), "파일 종류마다 그림 한 장");
  for (const task of EXPLORE_TASKS) assert.equal(exploreIconUrl(task.id), `/${L.explore.art.dir.replace("public/", "")}/${task.id}.png`);
  for (const kind of L.files.art.kinds) assert.equal(fileArtUrl(kind), `/${L.files.art.dir.replace("public/", "")}/${kind}.png`);
  // 그림은 색을 입히는 틀(mask) — 밝은 · 어두운 화면 모두 화면의 파랑(--tab-accent)을 따른다. 그림 파일에 색을 굽지 않는다
  const explore = read("app/plan/explore/explore.module.css"), files = read("app/plan/files/files.module.css");
  for (const [css, selector, size] of [[explore, ".art", L.explore.art.size], [files, ".tileArt", L.files.art.size]] as const) {
    const art = decl(css, selector);
    assert.equal(art.width, size); assert.equal(art.height, size); assert.match(art.background, /var\(--tab-accent/);
    assert.equal(art["mask-size"], "contain"); assert.equal(art["-webkit-mask-size"], "contain");
  }
  assert.equal(decl(explore, ".group:first-child .row:first-child .art").width, L.explore.art.lead);
  assert.equal(decl(explore, ".sheetIcon .art").width, L.explore.art.sheet);
  assert.equal(decl(explore, ".sheetAltIcon .art").width, L.explore.art.alt);
  // 본 화면 · 시트 · 모음함이 그림을 쓴다. 참고 판(운영자)은 예전 이모지 그대로
  const page = read("app/plan/explore/Explore.tsx"), sheet = read("app/plan/explore/ExploreSheet.tsx"), filesPage = read("app/plan/files/Files.tsx");
  assert.match(page, /data-explore-icon=""><ExploreArt id=\{task\.id\} \/>/); assert.ok(!page.includes("EXPLORE_TASK_EMOJI"));
  assert.equal(sheet.match(/<ExploreArt id=/g)?.length, 2); assert.ok(!sheet.includes("EXPLORE_TASK_EMOJI"));
  assert.equal(filesPage.match(/className=\{styles\.itemTile\}><FileArt kind=\{item\.kind\} \/>/g)?.length, 2);
  assert.match(read("app/plan/explore/ReferenceExplore.tsx"), /data-explore-icon="">\{task\.emoji\}/);
});

rule("T8 칩 그림 — 분류 칩 앞의 이모지 대신 같은 선 그림에 색을 입힌 그림 한 장씩", () => {
  // 사장님 2026-12-16(칩 줄 사진): "여기 쪽도 이번에 만든 아이콘에 색감만 입히는 형태로"
  const names = readdirSync(new URL(`../${L.explore.chipArt.dir}/`, import.meta.url)).filter((name) => name.endsWith(".png")).map((name) => name.slice(0, -4)).sort();
  assert.deepEqual(names, EXPLORE_CHIPS.map((chip) => chip.id).sort(), "칩마다 그림 한 장 — 칩을 더하면 그림도 더한다(남는 그림도 없다)");
  for (const chip of EXPLORE_CHIPS) assert.equal(exploreChipIconUrl(chip.id), `/${L.explore.chipArt.dir.replace("public/", "")}/${chip.id}.png`);
  const art = decl(read("app/plan/explore/explore.module.css"), ".chipArt");
  assert.equal(art.width, L.explore.chipArt.size); assert.equal(art.height, L.explore.chipArt.size); assert.equal(art["background-size"], "contain"); assert.equal(art.flex, "none");
  const page = read("app/plan/explore/Explore.tsx");
  assert.match(page, /className=\{styles\.chipArt\} aria-hidden="true" style=\{\{ backgroundImage: `url\(\$\{exploreChipIconUrl\(item\.id\)\}\)` \}\}/); assert.ok(!page.includes("item.emoji"), "본 화면 칩은 이모지를 쓰지 않는다");
  assert.match(read("app/plan/explore/ReferenceExplore.tsx"), /className=\{styles\.chipEmoji\} aria-hidden="true">\{item\.emoji\}/, "참고 판 칩은 예전 이모지 그대로");
});

if (failed) { console.log(`\nrule-tabs-new-look: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-tabs-new-look: ok");
