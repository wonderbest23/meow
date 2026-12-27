import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { EXPLORE_TASKS, exploreArtUrl, exploreRowLine } from "../lib/explore/tasks";
import { fileArtUrl } from "../lib/files/art";

/*
 * 네 탭(찾아보기 · 사람 · 모음함 · 내 설정)의 새 모양. 값은 lib/look/tabs-look.json, 뜻은 lib/look/editorial.json.
 * 사장님 2026-12-16 "레이아웃이 지금 다 똑같으니까 기능은 살리되 다른 플랫폼처럼 보여야 해 · 채팅 쪽은 손대지 말고" → 흰 바탕 · 카드 대신 선과 여백.
 * 사장님 2026-12-25 "카테고리나 그런 범용 UI 디자인들 AI특유 슬롭 디자인쓰지말고 나노바나나3한테맡겨서 … 그걸로 다바꿔" → 파란 기운 · 그림 네모 · 색 띠 · 2열 카드도 없앤다. 검정 글 · 가는 줄 · 짙은 초록 하나.
 *   T1 내 설정   흰 바탕 · 주 화면의 카드는 틀 없음(둥근 흰 카드 아님) · 계정은 얼굴 원 52 프로필 줄 · 사용량 막대 한 색 · 묶음 사이는 굵은 띠
 *   T2 사람      흰 바탕 · 묶음은 카드가 아니라 선으로 나눈 구역 · 검색칸은 테두리 네모 · 직원 연결 안내는 글과 단추(색 띠 · 그림 없음)
 *   T3 모음함    파일 · 미디어는 밑줄 탭 · 파일은 가는 줄로 나눈 줄(이름 + 종류) · 만들기 시트도 같은 줄
 *   T4 찾아보기  보기 전환은 밑줄 탭 · 분류는 지금 보는 것 하나(나머지는 창 안) · 일감은 그림 + 제목 + 한 줄에 다 보이는 설명(전부는 시트에) · 최근에 본 일 하나만 크게
 *   T7 그림      일감 · 파일 앞에는 같은 선 그림 한 장(나노바나나 3) — 색 네모 · 이모지는 없다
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
  // "한 줄에 다 보이게" — 목록에는 첫 문장만, 그 문장은 가장 좁은 휴대폰(320)에서도 잘리지 않는 길이로. '…는 직접' 같은 뒷말은 시트에. 실제 폭은 scripts/ui-rules.mjs 가 잰다
  const wide = (text: string) => [...text].reduce((sum, letter) => sum + (/[가-힣]/.test(letter) ? 1 : 0.35), 0);
  for (const task of EXPLORE_TASKS) { const row = exploreRowLine(task); assert.ok(task.line.startsWith(row) && wide(row) <= L.explore.lineMax, `${task.id}: 목록 설명 너비 ${wide(row).toFixed(1)}(한글 ${L.explore.lineMax}자까지) — ${row}`); }
  assert.match(page, /data-explore-line="">\{exploreRowLine\(task\)\}/, "목록은 첫 문장만 그린다");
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

rule("T7 그림 — 찾아보기 일감 · 모음함 파일 앞에 같은 선 그림 한 장. 색 네모 · 이모지는 붙이지 않는다", () => {
  // 사장님 2026-12-16 "기본적인 아이콘이나 파일 이미지 형태로 나노바나나3를 통해서 다 만들어서 넣어" · 2026-12-27 "구별하기 편하게 아이콘 … 제목앞에 넣기로하지않았나?" — 12-25 새 디자인 때 색 네모와 함께 그림까지 없앴던 것을 그림만 되돌렸다
  const names = (dir: string) => readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((name) => name.endsWith(".png")).map((name) => name.slice(0, -4)).sort();
  assert.deepEqual(names(L.explore.art.dir), EXPLORE_TASKS.map((task) => task.id).sort(), "일감마다 그림 한 장 — 일감을 더하면 그림도 더한다(남는 그림도 없다)");
  assert.deepEqual(names(L.files.art.dir), [...L.files.art.kinds].sort(), "파일 종류마다 그림 한 장");
  for (const task of EXPLORE_TASKS) assert.equal(exploreArtUrl(task.id), `/${L.explore.art.dir.replace("public/", "")}/${task.id}.png`);
  for (const kind of L.files.art.kinds) assert.equal(fileArtUrl(kind), `/${L.files.art.dir.replace("public/", "")}/${kind}.png`);
  // 구별하려고 넣는 그림 — 일감끼리 같은 그림이 없고, 모두 투명 바탕의 같은 크기, 휴대폰에서 가볍게
  const seen = new Map<string, string>();
  for (const dir of [L.explore.art.dir, L.files.art.dir]) for (const name of names(dir)) {
    const file = readFileSync(new URL(`../${dir}/${name}.png`, import.meta.url)), key = `${dir}:${createHash("sha1").update(file).digest("hex")}`;
    assert.ok(!seen.has(key), `${name}: ${seen.get(key)} 와 같은 그림`); seen.set(key, name);
    assert.ok(file.readUInt32BE(16) === file.readUInt32BE(20) && file.readUInt32BE(16) >= 96, `${name}: 정사각형 96 이상`); assert.ok([4, 6].includes(file[25]!), `${name}: 투명 바탕`); assert.ok(file.length < 16_000, `${name}: ${file.length}바이트`);
  }
  // 그림은 색을 입히는 틀(mask) — 글과 같은 색이라 어두운 화면에서도 그대로 읽힌다. 뒤에 색 네모 · 테 · 그림자를 깔지 않는다
  assert.match(read("components/line-art.tsx"), /WebkitMaskImage: image, maskImage: image/); assert.match(read("components/line-art.tsx"), /aria-hidden="true"/);
  for (const [path, screen, size, use] of [["app/plan/explore/explore.module.css", "app/plan/explore/Explore.tsx", L.explore.art.size, /<LineArt src=\{exploreArtUrl\(task\.id\)\} className=\{styles\.art\} \/>/g], ["app/plan/files/files.module.css", "app/plan/files/Files.tsx", L.files.art.size, /<LineArt src=\{fileArtUrl\(item\.kind\)\} className=\{styles\.art\} \/>/g]] as const) {
    const art = decl(read(path), ".art"); assert.equal(art.width, size); assert.equal(art.height, size); assert.equal(art.background, "currentColor"); assert.equal(art["mask-size"], "contain"); assert.equal(art["-webkit-mask-size"], "contain");
    assert.ok(!art.border && !art["border-radius"] && !art["box-shadow"], `${path}: 그림에 테 · 그림자`);
    // 다른 선택자로 덮어써도 같다 — .art 를 건드리는 다른 규칙은 글 색(color)만 바꾼다(준비 중 줄의 회색)
    for (const [, sel, inner] of read(path).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/\.art(?![\w-])/.test(sel!) && sel!.trim() !== ".art") assert.match(inner!.trim(), /^color:[^;]+;?$/, `${path}: '${sel!.trim()}' 는 글 색만 바꾼다`); assert.ok(read(screen).match(use)?.length, `${screen}: 줄 앞에 그림`);
  }
  // 그 밖의 자리에는 그림 타일을 두지 않는다 — 시트 · 사업 구경(사진) · 창업 정보 · 사람. 이모지는 어디에도 없다
  for (const path of ["app/plan/explore/Explore.tsx", "app/plan/explore/ExploreSheet.tsx", "app/plan/explore/ShowcaseSection.tsx", "app/plan/explore/StartupHub.tsx", "app/plan/explore/StartupInfoSection.tsx", "app/plan/files/Files.tsx", "app/plan/people/People.tsx"]) {
    const src = read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/\p{Extended_Pictographic}/u.test(src), `${path}: 이모지`); assert.ok(!/\.emoji\b|EMOJI|icons\/|backgroundImage|maskImage/.test(src), `${path}: 그림 타일`);
    if (!/Explore\.tsx$|Files\.tsx$/.test(path)) assert.ok(!/LineArt/.test(src), `${path}: 선 그림은 일감 줄 · 파일 줄에만`);
  }
  assert.ok(!existsSync(new URL("../public/icons/explore-chips", import.meta.url)), "public/icons/explore-chips: 쓰지 않는 그림이 남았다");
  assert.match(read("app/plan/explore/ReferenceExplore.tsx"), /data-explore-icon="">\{task\.emoji\}/, "참고 판(운영자)은 실측 그대로");
});

if (failed) { console.log(`\nrule-tabs-new-look: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-tabs-new-look: ok");
