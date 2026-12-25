import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { SHOWCASE_BUSINESSES, showcasePhoto } from "../lib/explore/showcase-data";
import { appsLookVars } from "../lib/connect/apps";

/*
 * 새 모양의 뜻(lib/look/editorial.json) — 2026-12-25 사장님 "카테고리나 그런 범용 UI 디자인들 AI특유 슬롭 디자인쓰지말고 나노바나나3한테맡겨서 … 그걸로 다바꿔".
 * 화면마다 값을 맞추는 시험은 따로 있다(rule-tabs-new-look · measured-values-5 · people-ideas …). 이 시험은 어느 화면에나 걸리는 일반 규칙만 본다.
 *   가 토큰 = 표       화면이 쓰는 색 · 모서리 토큰의 값이 표와 같다(밝은 · 어두운 화면)
 *   나 읽힌다          글 토큰은 바탕과 대비 4.5 이상, 그림 토큰은 3 이상 — 값을 계산해서 본다
 *   다 되돌아가지 않는다 새 모양으로 바꾼 화면의 CSS 에 알약 · 파랑 · 번짐 · 그림자 · 왼쪽 줄무늬 · 형광펜 · 이모지 표지가 없다. 모서리는 표의 몇 가지뿐
 *   라 초록은 아낀다    고른 표시 · 급한 날 · 남는 돈 · 맞아요 · 마지막 막대에만. 채운 단추는 초록이 아니라 검정
 *   마 누를 수 있다     누르는 것은 높이 44 이상이거나 누르는 자리를 넓혀 둔다
 *   사 모서리 하나      손님이 쓰는 모든 화면(app/plan · 계정 · 서명 · 공통 부품)의 둥근 모서리는 토큰 하나. 8px 넘는 숫자는 원 · 말풍선 · 스위치 · 막대에만
 *   아 파랑 없음        손님 화면의 CSS 에 예전 파랑 · 옅은 파랑이 하나도 없다(손님 홈페이지 틀 · 운영자 화면 · 옛 소개 화면만 따로)
 *   바 사진            예시 사업마다 사진 한 장(지어낸 사업에만) · 남는 사진 없음 · 휴대폰에서 가볍게
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const T = JSON.parse(read("lib/look/editorial.json"));
const failures: string[] = [];
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }

const theme = bare(read("components/workspace-theme.module.css"));
/** 토큰 → 값. 어두운 화면은 data-app-theme="dark" 가 붙은 규칙에서 */
function tokens(dark: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, sel, inner] of theme.matchAll(/([^{}]+?)\s*\{([^{}]*)\}/g)) if (/data-app-theme="?dark/.test(sel!) === dark) for (const [, name, value] of inner!.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[name!] ??= value!.trim();
  return out;
}
const LIGHT = tokens(false), DARK = tokens(true);
const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
/** var(--x) 를 끝까지 풀어 #rrggbb 로 */
function color(name: string, set: Record<string, string>): string {
  let value = set[name] ?? LIGHT[name] ?? "";
  for (let hop = 0; hop < 6 && value.startsWith("var("); hop++) { const next = /var\((--[a-z0-9-]+)/.exec(value)![1]!; value = set[next] ?? LIGHT[next] ?? ""; }
  assert.match(value, /^#[0-9a-f]{6}$/i, `${name} 의 색을 찾지 못했다(${value})`);
  return value;
}

rule("가 토큰 = 표 — 밝은 · 어두운 화면", () => {
  for (const [name, value] of Object.entries(T.tokens)) if (name.startsWith("--")) assert.equal(LIGHT[name], value, `밝은 화면 ${name}`);
  for (const [name, value] of Object.entries(T.dark)) if (name.startsWith("--")) assert.equal(DARK[name], value, `어두운 화면 ${name}`);
});

rule("나 글은 바탕과 4.5 이상 · 그림(›)과 테는 3 이상 — 어두운 화면의 강조색도", () => {
  for (const on of T.contrast.on as string[]) {
    for (const name of ["--ui-ink", "--ui-sub", "--ui-accent", "--ui-value"]) assert.ok(contrast(color(name, LIGHT), on) >= T.contrast.text, `${name} 이 ${on} 위에서 ${contrast(color(name, LIGHT), on).toFixed(2)}`);
    assert.ok(contrast(color("--ui-faint", LIGHT), on) >= T.contrast.mark, `--ui-faint 가 ${on} 위에서 ${contrast(color("--ui-faint", LIGHT), on).toFixed(2)}`);
  }
  assert.ok(contrast(color("--ui-fill", LIGHT), color("--ui-on-fill", LIGHT)) >= T.contrast.text, "채운 단추의 글");
  assert.ok(contrast(color("--ui-chip", LIGHT), color("--ui-sub", LIGHT)) >= T.contrast.text, "못 누르는 단추의 글");
  const app = bare(read("app/globals.css")), darkApp: Record<string, string> = { ...DARK };
  for (const [, sel, inner] of app.matchAll(/([^{}]+?)\s*\{([^{}]*)\}/g)) if (/data-app-theme="?dark/.test(sel!)) for (const [, name, value] of inner!.matchAll(/(--app-[a-z0-9-]+)\s*:\s*([^;]+);/g)) darkApp[name!] ??= value!.trim();
  for (const name of ["--ui-ink", "--ui-sub", "--ui-accent"]) assert.ok(contrast(color(name, darkApp), color("--ui-card", darkApp)) >= T.contrast.text, `어두운 화면 ${name}: ${contrast(color(name, darkApp), color("--ui-card", darkApp)).toFixed(2)}`);
  assert.ok(contrast(color("--ui-fill", darkApp), color("--ui-on-fill", darkApp)) >= T.contrast.text, "어두운 화면 채운 단추의 글");
  // 흐린 회색(--ui-faint)은 그림 · 밑줄 · 테에만 — 글이 있는 규칙(font-size)에 쓰지 않는다
  for (const path of T.screens.files as string[]) for (const [, sel, inner] of bare(read(path)).matchAll(/([^{}]+?)\s*\{([^{}]*)\}/g))
    if (/(?<![a-z-])color:\s*var\(--ui-faint\)/.test(inner!)) assert.ok(!/font-size/.test(inner!) || /data-explore-list|\.tools/.test(sel!), `${path} ${sel!.trim()}: 흐린 회색 글`);
});

rule("다 새 모양 화면에 옛 모양이 돌아오지 않는다", () => {
  const RADIUS = new Set([T.button.radius, T.chip.tag, "50%", "0", ...(T.corner.small as string[]), ...String(T.sheet.radius).split(" ")]);
  assert.ok((T.screens.files as string[]).length >= 7);
  for (const path of T.screens.files as string[]) {
    const css = bare(read(path));
    assert.ok(!/#(?:4797ef|5693f0|3067a3|2b6cb0|eef6fe|e8f1fd)\b|--ui-blue|\bblue\b/i.test(css), `${path}: 파랑`);
    assert.ok(!/gradient\(|backdrop-filter|(?<![-.a-z])filter:/.test(css), `${path}: 번짐 · 유리`);
    assert.ok(!/--app-marker|mark\b\s*\{/.test(css), `${path}: 형광펜`);
    assert.ok(!/border-(?:left|right|inline(?:-start|-end)?):/.test(css), `${path}: 옆 줄무늬`);
    for (const [, value] of css.matchAll(/box-shadow:\s*([^;}]+)/g)) assert.ok(value!.trim() === "none" || value!.trim() === T.tab.underline || value!.trim() === String(T.tab.underline).replace("--ui-accent", "--ui-ink"), `${path}: 그림자 ${value!.trim()}(되는 것은 고른 탭의 밑줄뿐)`);
    for (const [, value] of css.matchAll(/border-radius:\s*([^;}]+)/g)) for (const part of value!.trim().split(/\s+/)) assert.ok(RADIUS.has(part), `${path}: 모서리 ${part}`);
    // 화면 폭을 채우는 색 띠 · 카드 바탕 — 옅은 바탕(--ui-tint · --ui-soft · --ui-page)은 글자 원 · 시트 바닥처럼 작은 것에만
    for (const [, sel, inner] of css.matchAll(/([^{}]+?)\s*\{([^{}]*)\}/g)) if (/background:\s*var\(--ui-(?:tint|soft|page)\)/.test(inner!)) assert.ok(/border-radius:\s*50%/.test(inner!) || /\.face\b/.test(sel!), `${path} ${sel!.trim()}: 색 바탕 판`);
  }
  for (const path of ["Explore.tsx", "ExploreBar.tsx", "OpenList.tsx", "ExploreSheet.tsx", "FitSheet.tsx", "ShowcaseSection.tsx", "StartupHub.tsx", "StartupInfoSection.tsx", "StartupMatchProfile.tsx", "showcase/[id]/ShowcaseDetail.tsx", "showcase/[id]/RewardPanel.tsx", "showcase/[id]/RewardConfirm.tsx", "showcase/[id]/OwnerSheet.tsx"].map((name) => `app/plan/explore/${name}`)) {
    const src = read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/<mark\b|StatusBadge|AppButton|\.emoji\b/.test(src) && !/\p{Extended_Pictographic}/u.test(src), `${path}: 형광펜 · 색 배지 · 옛 단추 · 이모지`);
  }
});

rule("라 초록은 뜻이 있는 곳에만 — 채운 단추 · 넓은 바탕에 쓰지 않는다", () => {
  // 고른 것(aria-pressed · aria-selected · data-on) · 급한 날(.day) · 남는 돈(profit) · 맞아요(verdict=fit) · 마지막 막대 · 사람 얼굴 원 · 만들기 글자 단추
  const MEANT = /aria-pressed|aria-selected|data-on|\.day\b|=profit|data-verdict=fit|\.bars li:last-child|\.face\b|\.create\b/;
  let used = 0;
  for (const path of (T.screens.files as string[])) for (const [, sel, inner] of bare(read(path)).matchAll(/([^{}]+?)\s*\{([^{}]*)\}/g)) {
    const body = inner!.replace(/--[a-z-]+\s*:\s*[^;]+;?/g, ""); // 토큰을 넘겨주는 줄은 빼고
    if (!/var\(--(?:ui|tab|rest)-accent\)/.test(body)) continue;
    used++; assert.match(sel!, MEANT, `${path} ${sel!.trim()}: 까닭 없는 초록`);
    if (/background(?:-color)?:\s*var\(--(?:ui|tab|rest)-accent\)/.test(body)) assert.match(sel!, /\.bars li:last-child/, `${path} ${sel!.trim()}: 초록 바탕`);
  }
  assert.ok(used >= 8, "초록을 쓰는 곳을 실제로 훑었다");
  assert.notEqual(T.tokens["--ui-fill"], T.tokens["--ui-accent"]);
});

rule("마 누르는 것은 높이 44 이상 — 작게 보이면 누르는 자리를 넓혀 둔다", () => {
  let seen = 0;
  for (const path of (T.screens.files as string[])) {
    const css = bare(read(path)), rules = [...css.matchAll(/([^{}]+?)\s*\{([^{}]*)\}/g)].map(([, sel, inner]) => ({ sel: sel!.trim(), inner: inner! }));
    const size = (inner: string) => Math.max(0, ...[...inner.matchAll(/(?:^|[;\s])(?:min-)?height:\s*(\d+)px/g)].map((m) => Number(m[1])));
    for (const { sel, inner } of rules) {
      if (!/cursor:\s*pointer/.test(inner)) continue;
      seen++;
      const wide = rules.some((other) => other.sel === `${sel}::before` && /inset:\s*-/.test(other.inner)), cover = /position:\s*absolute;\s*inset:\s*0/.test(inner);
      // 여러 줄 글이 든 줄(제목 + 설명)은 안쪽 여백과 글 높이로 44 를 넘는다 — 위아래 여백이 있는 큰 글 단추만
      const block = /display:\s*grid/.test(inner) && /padding:\s*(?:0 0 (?:1[6-9]|[2-9]\d)px|1[0-9]px)/.test(inner);
      // 여럿을 함께 적은 규칙이면 하나하나 모두 제 높이가 있어야 한다
      const later = sel.split(",").map((one) => one.trim()).every((mine) => rules.some((other) => other.sel !== sel && other.sel.split(",").some((one) => one.trim().endsWith(mine)) && size(other.inner) >= parseFloat(T.tab.tap)));
      assert.ok(size(inner) >= parseFloat(T.tab.tap) || wide || cover || block || later, `${path} ${sel}: 누르는 자리 ${size(inner)}`);
    }
  }
  assert.ok(seen >= 15, `누르는 규칙을 ${seen}개만 찾음`);
});

rule("사-2 표에서 CSS 변수로 가는 모서리도 같은 값(앱 연결 화면)", () => {
  // 모서리 변수는 새 모양의 것만 — 실측 표의 옛 모서리(--rc-…-radius 같은 것)를 다시 쓰지 않는다
  const OK = /^--(ui-r|ui-r-tag|tl-(?:card|send|composer)-radius|apps-(?:dialog-radius|row-iconRadius|box-tileRadius|box-radius)|v2-(?:search|cell)-radius)$/;
  const OTHER = /homepage-kit|brainwave|components\/(home-|landing|intro-site|site-|storefront|public-)|(^|\/)dev\//;
  const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".css") ? [`${dir}/${entry.name}`] : []);
  const old = [...walk("app/plan"), ...walk("app/account"), ...walk("app/sign"), ...walk("components")].filter((path) => !OTHER.test(path)).flatMap((path) => [...bare(read(path)).matchAll(/border-radius:\s*var\((--[\w-]+)/g)].filter(([, name]) => !OK.test(name!)).map(([, name]) => `${path} ${name}`));
  assert.deepEqual(old, []);
  const corners = Object.entries(appsLookVars()).filter(([key]) => /adius$/.test(key));
  assert.ok(corners.length >= 4, `모서리 변수 ${corners.length}개`);
  for (const [key, value] of corners) assert.equal(value, "var(--ui-r)", key);
});

rule("아 파랑 · 보랏빛 없음 — 손님 화면 어디에도 예전 파랑 · 옅은 파랑 · 보랏빛 회색이 없다", () => {
  const BLUE = /#(?:1b64da|1957c2|3182f6|3272db|2563eb|3b82f6|e8f3ff|eef6ff|eef4fe|dbe7fb|e3edfc|244e84)\b/i;
  // 남의 디자인 · 손님에게 안 보이는 화면: 손님 홈페이지 틀과 공개 화면(landing- · public- · brainwave · launch) · 운영자(admin) · 옛 소개 화면(home-)
  const OTHER_FILE = /brainwave|components\/(home-|landing|storefront|public-)|app\/admin|\/print|(^|\/)dev\//, OTHER_RULE = /\.(landing|public|admin|simple-home|home|brainwave|bw-site|lp|site|storefront|customer|launch)[-\w]*/;
  const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".css") ? [`${dir}/${entry.name}`] : []);
  const files = [...walk("app"), ...walk("components")].filter((path) => !OTHER_FILE.test(path));
  assert.ok(files.includes("app/globals.css") && files.length > 100, `CSS ${files.length}개`);
  const bad: string[] = [];
  // 보랏빛 회색(#dfdef1 · #f6f5ff 같은 것) — 색상각 235~290 에 기운이 있으면(8 이상) 무채색이 아니다
  // 센 파랑 · 옅은 하늘색 — 색상각 195~235 에 기운이 세거나(70 이상) 거의 흰데 파란 기운이 있는 것(11 이상). 남의 상표색(BRAND)만 뺀다
  const BRAND = /toss-symbol|naver|kakao|google|instagram|cloud-\d/;
  const tinted = (hex: string) => {
    const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number], max = Math.max(r, g, b), span = max - Math.min(r, g, b);
    if (span < 8) return false;
    const low = max - span;
    const angle = 60 * (max === r ? ((g - b) / span + 6) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4);
    return (angle >= 235 && angle <= 290) || (angle >= 195 && angle < 235 && (span >= 70 || (low > 205 && span >= 11)));
  };
  assert.ok(["f6f5ff", "7c3aed", "2d5bff", "eef4ff", "4797ef"].every(tinted) && !["f5f5f3", "333d4b", "14532d", "111111"].some(tinted), "파랑 · 보랏빛 가름");
  const purple: string[] = [];
  for (const path of files) for (const [, sel, inner] of bare(read(path)).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (OTHER_RULE.test(sel!)) continue;
    if (BLUE.test(inner!)) bad.push(`${path} ${sel!.trim().slice(0, 50)}`);
    for (const [, hex] of inner!.matchAll(/#([0-9a-f]{6})\b/gi)) if (tinted(hex!) && !BRAND.test(sel!)) purple.push(`${path} ${sel!.trim().slice(0, 50)} #${hex}`);
  }
  assert.deepEqual(bad.slice(0, 5), [], `파란 곳 ${bad.length}`);
  assert.deepEqual(purple.slice(0, 5), [], `파랑 · 보랏빛 ${purple.length}`);
});

rule("사 모서리는 한 값 — 손님 화면 어디에도 12 · 16 · 20 · 999 로 따로 둥글린 상자가 없다", () => {
  const root = /:root\s*\{([^}]*)\}/.exec(bare(read("app/globals.css")))![1]!;
  for (const name of ["--ui-r", "--ui-r-tag"]) assert.match(root, new RegExp(`${name}:\\s*${T.tokens[name]};`), `:root ${name} = 표`);
  // 남의 디자인(손님 홈페이지 틀 · 업종별 견본 · 첫 소개 화면)은 그 틀의 모양이 따로 있다
  const OTHER = /brainwave|components\/(home-|landing|intro-site|site-|storefront|public-)|\/print|(^|\/)dev\//;
  const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".css") ? [`${dir}/${entry.name}`] : []);
  const files = [...walk("app/plan"), ...walk("app/account"), ...walk("app/sign"), ...walk("components"), "app/not-found.module.css"].filter((path) => !OTHER.test(path));
  assert.ok(files.length > 100, `CSS ${files.length}개`);
  // 둥근 것이 뜻인 자리 — 말풍선 · 스위치 · 막대 · 얼굴 · 손잡이
  const ROUND = /(^|[\s,.>])(me|ai|user|partial|mine|bubble|say)\b|switch|toggle|track|thumb\b|knob|meter|[^a-z]bar\b|progress|handle|dot\b|::-webkit|slider|fill\b|avatar|face\b|range|checkbox|radio|spinner|skeleton|ring\b/i;
  const bad: string[] = [];
  for (const path of files) for (const [, raw, inner] of bare(read(path)).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = raw!.trim().split("\n").pop()!.trim(), size = (prop: string) => Number(new RegExp(`(?:^|[;{\\s])(?:min-)?${prop}:\\s*(\\d+(?:\\.\\d+)?)px`).exec(inner!)?.[1] ?? NaN), h = size("height"), w = size("width");
    for (const [, found] of inner!.matchAll(/border-radius:\s*([^;}]+)/g)) {
      const value = found!.trim(), top = Math.max(0, ...[...value.matchAll(/(\d+(?:\.\d+)?)px/g)].map((hit) => Number(hit[1])));
      if (/var\(|calc\(/.test(value) || top < 8 || value === T.sheet.radius) continue;
      const corners = value.split(/\s+/).length > 1, circle = h === w && top >= h / 2, thin = h <= 12;
      if (!ROUND.test(sel) && !corners && !circle && !thin) bad.push(`${path} ${sel}: ${value}`);
    }
  }
  assert.ok(!bad.length, `따로 둥글린 상자 ${bad.length}곳 — ${bad.slice(0, 5).join(" · ")}`);
});

rule("바 예시 사업마다 사진 한 장 — 남는 사진 없음 · 휴대폰에서 가볍게 · 실제 회사에는 쓰지 않는다", () => {
  const dir = new URL(`../${T.photo.dir}/`, import.meta.url), names = readdirSync(dir).sort();
  assert.deepEqual(names, SHOWCASE_BUSINESSES.map((item) => `${item.id}.webp`).sort(), "사업 ↔ 사진 하나씩");
  for (const item of SHOWCASE_BUSINESSES) { assert.equal(showcasePhoto(item.id), `/${T.photo.dir.replace("public/", "")}/${item.id}.webp`); assert.ok(existsSync(new URL(`${item.id}.webp`, dir)) && statSync(new URL(`${item.id}.webp`, dir)).size <= 80_000, `${item.id}: 80KB 안쪽`); }
  assert.ok(!/showcasePhoto/.test(read("app/plan/explore/StartupHub.tsx")), "실제 회사 이야기에 AI 사진을 붙이지 않는다");
});

if (failures.length) { console.log(`\nrule-editorial-look: ${failures.length}개 실패`); process.exit(1); }
console.log("\nrule-editorial-look: ok");
