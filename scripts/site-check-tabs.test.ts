import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { artifactFileName } from "../lib/artifacts/archive-actions";
import { artifactMediaItems } from "../lib/artifacts/sheet";
import type { ArtifactSummary } from "../lib/artifacts/types";

/*
 * 탭 화면(둘러보기 · 사람 · 보관함) 사이트 점검(2026-12-07 B 묶음)에서 나온 일반 규칙 — 사례 하나가 아니라 같은 종류 전부를 본다.
 *   a) currentColor 로 색을 받는 아이콘 SVG 안에 흰색 · 검정 같은 글자 그대로 색을 쓰지 않는다(B-73: 어두운 탭 줄에 흰 속줄)
 *   b) 어두운 테마 칸 고르기(segment)의 고른 칸은 바탕보다 밝고 눈에 띄게 다르다(B-74)
 *   c) 아래 고정 막대(sticky bottom)가 있는 화면은 펼친 칸을 막대 위로 올린다(B-20: [질문 남기기]가 막대 밑)
 *   d) 지우기 · 끊기 · 삭제 단추는 지우는 함수를 바로 부르지 않는다 — 한 번 묻고(…-confirm / …-yes 단추) 지운다(B-39)
 *   e) 사람 검색에 맞는 사람이 없으면 한 줄로 말한다(B-31) · f) 검색칸 안쪽 입력에 초점 테두리가 겹치지 않는다(B-69)
 *   g) 보관함 '열기'는 문서 · 그림을 앱 안에서 보인다 · 받는 파일 이름은 제목 · SVG 는 늘 내려받기(B-57) · 만든 그림은 미디어 칸에(B-64)
 *   h) 옆 화면 뒤로 가기 · ← 는 보던 자리로(B-23 · B-24)
 *   i) 큰 글씨(200%)에서 칸 높이를 박지 않는다(B-76 · 77 · 79 · 80 — 화면 규칙 scripts/ui-rules.d/tabs-big-text.mjs 가 375px 로 잰다)
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
function walk(dir: string, keep: (path: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const path = `${dir}/${name}`;
    if (statSync(join(root, path)).isDirectory()) walk(path, keep, out);
    else if (keep(path)) out.push(path);
  }
  return out;
}

rule("a) currentColor 아이콘 SVG 안에 글자 그대로 색(#hex · white · black)이 없다", () => {
  const files = [...walk("app/plan", (p) => p.endsWith(".tsx")), ...walk("components", (p) => /\/talk-[^/]+\.tsx$/.test(p))];
  const bad: string[] = [];
  for (const path of files) {
    const source = strip(read(path));
    for (const svg of source.match(/<svg\b[\s\S]*?<\/svg>/g) ?? []) {
      if (!svg.includes("currentColor")) continue;
      const hit = svg.match(/\b(?:fill|stroke)\s*[=:]\s*(?:\{[^}]*?)?["']?(#[0-9a-f]{3,8}|white|black)\b/i);
      if (hit) bad.push(`${path}: ${hit[0]}`);
    }
  }
  assert.deepEqual(bad, [], "아이콘 속 색은 currentColor 또는 테마 토큰(var(--app-surface …))으로");
  const nav = strip(read("app/plan/talk/TalkNav.tsx"));
  assert.match(nav, /const TAB_INNER = \{ fill: "var\(--app-surface, #ffffff\)", stroke: "var\(--app-surface, #ffffff\)" \}/, "탭 아이콘 속줄은 테마 바탕 토큰");
});

/* 색 계산 — #hex · rgb(r g b / a) · var(--x) 를 테마 파일 값으로 */
function themeVars(dark: boolean): Record<string, string> {
  const css = read("components/workspace-theme.module.css");
  const vars: Record<string, string> = {};
  const blocks = css.split("}").map((block) => block.split("{")) as [string, string][];
  for (const [selector, body] of blocks) {
    if (body === undefined) continue;
    const isDark = selector.includes('data-app-theme="dark"');
    if (isDark !== dark && !(dark && !selector.includes("data-app-theme"))) continue;
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[name] = value.trim();
  }
  return vars;
}
type RGBA = [number, number, number, number];
function color(value: string, vars: Record<string, string>, depth = 0): RGBA {
  const v = value.trim();
  const ref = v.match(/^var\((--[\w-]+)(?:,\s*([^)]+))?\)$/);
  if (ref) { assert.ok(depth < 8, `var 고리: ${v}`); const next = vars[ref[1]] ?? ref[2]; assert.ok(next, `값 없는 토큰 ${ref[1]}`); return color(next, vars, depth + 1); }
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1) as RGBA;
  const rgb = v.match(/^rgb\((\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+))?\)$/);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
  throw new Error(`읽을 수 없는 색 ${v}`);
}
const over = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as RGBA;
const lum = (c: RGBA) => { const [r, g, b] = c.slice(0, 3).map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: RGBA, b: RGBA) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

rule("b) 어두운 테마 칸 고르기의 고른 칸은 바탕보다 밝고 1.5 배 넘게 다르다", () => {
  const css = strip(read("app/plan/files/files.module.css"));
  const track = css.match(/data-app-theme="dark"\]\)\s*:is\(\.segment[^{]*\{\s*background:\s*([^;]+);/)?.[1];
  const picked = css.match(/data-app-theme="dark"\]\)\s*\.segment button\[aria-selected="true"\]\s*\{\s*background:\s*([^;]+);/)?.[1];
  assert.ok(track && picked, "보관함 칸 고르기의 어두운 바탕 · 고른 칸 값이 없어요");
  const vars = themeVars(true);
  const base = color(track!, vars);
  const on = over(color(picked!, vars), base);
  assert.ok(lum(on) > lum(base), `고른 칸(${picked})이 바탕(${track})보다 어두워요`);
  assert.ok(contrast(on, base) >= 1.5, `고른 칸과 바탕의 차이가 ${contrast(on, base).toFixed(2)} 배 — 1.5 배 넘게`);
});

rule("c) 아래 고정 막대가 있는 화면은 펼친 칸을 막대 위로 올린다", () => {
  const css = walk("app/plan", (p) => p.endsWith(".module.css"));
  const docked = css.filter((path) => /position:\s*sticky;\s*bottom:\s*0/.test(strip(read(path))));
  /* 아래 고정 막대가 있는 css 와 그 막대 밑으로 칸이 펼쳐지는 화면 — 새 막대가 생기면 여기 더한다 */
  const SCREENS: Record<string, string> = { "app/plan/explore/showcase.module.css": "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx" };
  const NOT_OPENING: Record<string, string> = {
    "app/plan/document/DocumentWorkspace.module.css": "계획서 결제 단추(.stickyPay)는 본문 끝 자식 — 그 아래로 펼쳐지는 칸이 없다",
  };
  const unknown = docked.filter((path) => !(path in SCREENS) && !(path in NOT_OPENING));
  assert.deepEqual(unknown, [], "아래 고정 막대가 새로 생겼어요 — 펼친 칸을 막대 위로 올리는지 보고 이 표에 더한다");
  for (const [path, screen] of Object.entries(SCREENS)) {
    assert.match(strip(read(path)), /scroll-margin-bottom:\s*var\(--dock-room\)/, `${path}: 펼친 칸에 막대 높이만큼 scroll-margin-bottom`);
    assert.match(strip(read(screen)), /\[data-showcase-panel="\$\{panel\}"\]`\)\?\.scrollIntoView\(\{ block: "nearest" \}\)/, `${screen}: 칸을 펼치면 막대 위로 보이게`);
  }
});

rule("d) 지우기 · 끊기 · 삭제 단추는 바로 지우지 않고 한 번 묻는다", () => {
  const files = [...walk("app/plan/people", (p) => p.endsWith(".tsx")), ...walk("app/plan/files", (p) => p.endsWith(".tsx")), ...walk("app/plan/explore", (p) => p.endsWith(".tsx"))];
  /* 지우는 함수(이 기기 · 서버) */
  const DESTROY = /\b(removePerson|clearWorkMap|remove\(\)|act\([^)]*"remove"\)|deleteArtifact|removeArtifact|fetch\([^)]*method:\s*"DELETE")/;
  const bad: string[] = [];
  for (const path of files) {
    const source = strip(read(path));
    /* 단추 하나 = '<button' 부터 '</button>' 까지(속성 안 '=>' 때문에 '>' 로 자르지 않는다) */
    for (const button of source.split("<button").slice(1).map((chunk) => chunk.split("</button>")[0])) {
      const intent = button.match(/data-[\w-]*(remove|clear|delete)[\w-]*=/);
      if (!intent) continue;
      if (/data-[\w-]*-(confirm|yes)=/.test(button)) continue;
      if (DESTROY.test(button)) bad.push(`${path}: ${intent[0]}`);
    }
  }
  assert.deepEqual(bad, [], "지우는 단추가 묻지 않고 바로 지워요 — 묻는 칸의 …-confirm / …-yes 단추에서 지운다");
  const friends = strip(read("app/plan/people/FriendsSection.tsx"));
  assert.match(friends, /onClick=\{\(\) => setRemoving\(true\)\} data-friend-remove=""/, "친구 끊기는 묻는 칸을 연다");
  assert.match(friends, /act\(opened\.link, "remove"\)\) closeFriend\(\); \}\} data-friend-remove-confirm=""/, "끊기는 묻는 칸의 [끊기]에서만");
  const map = strip(read("app/plan/people/work-map/WorkMap.tsx"));
  assert.match(map, /onClick=\{\(\) => setPhase\(\{ kind: "asking" \}\)\} data-work-map-clear=""/, "일 지도 [지우기]는 묻는 칸을 연다");
  assert.equal((map.match(/clearWorkMap\(/g) ?? []).length, 1, "일 지도를 지우는 곳은 묻는 칸의 [지우기] 하나");
  assert.match(map, /onClick=\{\(\) => \{ clearWorkMap\(window\.localStorage\);.*\}\} data-work-map-clear-yes=""/, "지우기는 묻는 칸에서만");
});

rule("e · f) 사람 검색 — 맞는 사람이 없으면 한 줄 · 입력칸 초점 테두리 하나", () => {
  const people = strip(read("app/plan/people/People.tsx"));
  assert.match(people, /query\.trim\(\) && !shown\.length \? <p className=\{styles\.noMatch\} role="status" data-people-no-match="">/, "검색 결과 없음 한 줄(role=status)");
  const css = strip(read("app/plan/people/people.module.css"));
  assert.match(css, /\.search input:focus-visible \{ outline: none; \}/, "안쪽 입력칸은 사이트 공통 초점 테두리를 끈다(둥근 칸의 :focus-within 하나만)");
  assert.match(css, /\.search:focus-within/, "둥근 칸 초점 표시는 그대로 있다");
});

const summary = (kind: ArtifactSummary["kind"], id: string, title: string) => ({ id, kind, title, updatedAt: "2026-12-07T00:00:00.000Z", createdAt: "2026-12-07T00:00:00.000Z", version: 1 } as unknown as ArtifactSummary);

rule("g) 보관함 — 앱 안에서 열기 · 제목 파일 이름 · SVG 는 내려받기 · 그림은 미디어 칸에", () => {
  assert.equal(artifactFileName("가게 로고 시안", "png", "image"), "가게 로고 시안.png");
  assert.equal(artifactFileName("a/b:c*?\"<>|d", "svg", "image"), "a b c d.svg");
  assert.equal(artifactFileName("  ", "png", "image"), "image.png");
  assert.equal(artifactFileName(null, "png", "capture"), "capture.png");
  assert.equal(artifactFileName("..‮hidden", "png", "image"), "hidden.png");
  assert.equal(artifactFileName("가".repeat(200), "png", "image"), `${"가".repeat(80)}.png`);
  const media = artifactMediaItems([summary("image", "i1", "그림"), summary("capture", "c1", "캡처"), summary("document", "d1", "문서")]);
  assert.deepEqual(media.map((item) => item.summary.id).sort(), ["c1", "i1"], "만든 그림 · 캡처는 미디어 칸에, 문서는 아니다");
  const route = strip(read("app/api/artifacts/[id]/file/route.ts"));
  assert.match(route, /const inline = content\.mime !== "image\/svg\+xml" &&/, "SVG 는 늘 내려받기(우리 주소에서 스크립트가 돌지 않게)");
  assert.equal((route.match(/await titled\(/g) ?? []).length, 2, "그림 · 캡처 파일 이름은 제목");
  const files = strip(read("app/plan/files/Files.tsx"));
  assert.match(files, /if \(summary\.kind === "document"\) \{ setDoc\(summary\); return true; \}/, "문서는 문서 보기 시트로");
  assert.match(files, /setViewing\(at\); return true;/, "그림은 그림 보기(<img>)로");
  assert.match(files, /<DocViewer card=\{\{ artifactId: doc\.id, version: doc\.version \}\}/, "문서 보기 시트");
  assert.match(files, /onOpen=\{openInApp\}/, "⋯ 메뉴 '열기'도 같은 길");
  assert.match(strip(read("app/plan/files/FileMenu.tsx")), /else if \(!onOpen\?\.\(summary\)\) window\.location\.assign\(links\.open\)/, "앱 안에서 못 여는 것만 파일 길로");
});

rule("h) 옆 화면 뒤로 가기 · ← 는 보던 자리로", () => {
  const side = strip(read("components/talk-side-screen.tsx"));
  assert.match(side, /\{!loading && <SideScrollKeeper screen=\{current\} \/>\}/, "진짜 화면에만 자리 지킴이");
  const keeper = strip(read("components/side-scroll-keeper.tsx"));
  assert.match(keeper, /addEventListener\("popstate"/, "뒤로 가기를 안다");
  assert.match(keeper, /places\.set\(key, box\.scrollTop\)/, "굴릴 때 자리를 적는다");
  assert.doesNotMatch(keeper, /localStorage|sessionStorage/, "자리는 저장 칸에 남기지 않는다(새로 열면 맨 위)");
  for (const name of ["wheel", "touchstart", "keydown", "pointerdown"]) assert.ok(keeper.includes(`"${name}"`), `손님이 먼저 손대면(${name}) 그만둔다`);
  const section = strip(read("app/plan/explore/ShowcaseSection.tsx"));
  for (const field of ["chip", "stage", "cost", "sort"]) assert.match(section, new RegExp(`useState<[^>]+>\\(kept\\.${field}\\)`), `사업 구경 ${field} 는 돌아와도 그대로`);
});

rule("i) 큰 글씨(200%)에서 칸 높이를 박지 않는다", () => {
  const explore = strip(read("app/plan/explore/explore.module.css"));
  assert.match(explore, /\.icon \{ min-width: 40px; width: max-content; height: auto; min-height: 40px;/, "둘러보기 그림 칸은 글자만큼 커진다");
  assert.match(explore, /\.start \{ min-width: max-content; min-height: 1\.8em;/, "[시작] 알약은 글자만큼");
  assert.match(explore, /\.sheetStart, \.sheetSoon \{ min-height: 48px; height: auto;/, "시트 알약은 두 줄이 되면 늘어난다");
  const people = strip(read("app/plan/people/people.module.css"));
  assert.match(people, /\.search \{ height: auto; min-height: 46px; \}/, "검색칸은 글자만큼");
  assert.match(people, /\.list \{[^}]*grid-template-columns: minmax\(0, 1fr\)/, "묶음이 칸 폭을 넘지 않는다");
  const profile = strip(read("app/plan/people/[id]/profile.module.css"));
  assert.match(profile, /\.label \{[^}]*white-space: normal;/, "프로필 이름 칸은 줄을 바꾼다");
  assert.match(profile, /\.value \{[^}]*min-width: 0;[^}]*flex-wrap: wrap;/, "프로필 값 칸은 줄을 바꾼다");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\nsite-check-tabs: all rules passed");
