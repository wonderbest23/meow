import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { EXPLORE_ALL_VIEWS } from "../lib/explore/tasks";
import { SHOWCASE_PURPOSES } from "../lib/explore/showcase-data";
import { OPEN_TEXT } from "../lib/open/open-config";
import { HUB_TABS, HUB_TEXT, hubTabs } from "../lib/startup-hub/text";

/*
 * 찾아보기는 고를 것이 적다 — 2026-12-25 사장님(사업 구경 캡처): "이거 너무복잡해보이지않니? 쉬운것도아니고 선택을 너무많이해야하는것같은데 바나나3 한테 조언받을수없나?"
 * 그때 첫 화면에서 고를 것이 사업 구경 · 창업 정보 모두 11개였다. 나노바나나 3 조언: 큰 탭 한 줄 + 한 줄(둘)만, 나머지는 한 번 누르면.
 *   ① 첫 화면의 몫 = 탭 수 + 2(지금 보는 것 · 맞추기) = lib/look/editorial.json explore.choices
 *   ② 고르는 상자 · 눌림 단추를 화면에 바로 늘어놓지 않는다 — 고르기는 모두 ExploreBar 의 창 안에(새 고르기를 더해도 여기로만)
 *   ③ 칸마다 무엇이 있는지 한 줄 · 이름은 짧게 · 겹치지 않게
 *   ④ 고르는 순간 바뀐다(저장 단추 없음) · 고른 말이 단추에 보인다 · 지우기가 있다 · 창은 막 · Esc 로 닫힌다
 * 화면으로 세는 규칙: scripts/ui-rules.d/explore-few-choices.mjs
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const DIR = "app/plan/explore/", ED = JSON.parse(read("lib/look/editorial.json"));

// ①
assert.equal(EXPLORE_ALL_VIEWS.length + 2, ED.explore.choices, "탭 + 지금 보는 것 + 맞추기"); assert.ok(ED.explore.choices <= 5, "첫 화면에서 고를 것은 다섯까지");
const bar = strip(read(`${DIR}ExploreBar.tsx`)), line = bar.slice(bar.indexOf('data-explore-bar=""'), bar.indexOf('{open === "parts" ?'));
assert.equal((line.match(/<button\b/g) ?? []).length, 2, "한 줄에는 단추 둘뿐"); assert.ok(!/<select|<input|\.map\(/.test(line), "한 줄에 고르기를 더 늘어놓지 않는다");

// ② 화면 파일을 폴더에서 읽는다 — 새 파일이 생겨도 같은 규칙. 예외는 까닭과 함께 이름으로만
const INSIDE: Record<string, string> = {
  "ExploreBar.tsx": "고르기가 모이는 창 그 자체", "StartupMatchProfile.tsx": "내 조건 창(FitSheet) 안의 칸", "ReferenceExplore.tsx": "운영자만 보는 참고 판",
};
const CONTENT: Record<string, RegExp> = {
  "StartupHub.tsx": /data-hub-region/, // 투자 › 지역별 투자사 표 — 목록이 아니라 글 가운데의 표를 바꾸는 상자 하나
  "Explore.tsx": /data-explore-view-tab/, // 큰 탭 한 줄 — 세 보기
  "StartupInfoSection.tsx": /data-startup-verdict-chip/, // 내 조건을 넣은 뒤에만 나오는 결과 요약(맞아요 · 확인 · 아니에요)
};
const files = readdirSync(new URL(`../${DIR}`, import.meta.url)).filter((name) => name.endsWith(".tsx") && !(name in INSIDE));
assert.ok(files.length >= 6, `화면 파일을 실제로 훑었다(${files.length})`);
for (const name of files) {
  const tags = strip(read(`${DIR}${name}`)).match(/<(?:select|input|textarea)\b[^\n]*|<button\b(?:(?!<button)[^\n])*?(?:aria-pressed|aria-selected|role="tab")[^\n]*/g) ?? [];
  for (const tag of tags) assert.ok(CONTENT[name]?.test(tag), `${name}: 첫 화면에 고를 것이 하나 더 생겼어요 — [맞추기] 창(ExploreBar picks)으로 옮기세요: ${tag.slice(0, 90)}`);
  assert.ok(tags.length <= 1, `${name}: ${tags.length}`);
}
for (const name of ["Explore.tsx", "ShowcaseSection.tsx", "OpenList.tsx", "StartupHub.tsx", "StartupInfoSection.tsx"]) assert.match(strip(read(`${DIR}${name}`)), /<ExploreBar /, `${name}: 세 보기가 같은 한 줄`);
for (const name of ["ShowcaseSection.tsx", "StartupHub.tsx"]) assert.match(strip(read(`${DIR}${name}`)), /<ExploreOthers parts=\{bar\.parts\}/, `${name}: 목록 끝에 다른 칸`);

// ③
const rows = [...SHOWCASE_PURPOSES, ...HUB_TABS, { label: OPEN_TEXT.tab, line: OPEN_TEXT.tabLine }];
for (const row of rows) { assert.ok(row.label.length <= 9, `${row.label}: 이름은 짧게`); assert.ok(row.line.length >= 6 && row.line.length <= 24 && !/[.!?]$/.test(row.line), `${row.label}: 한 줄 설명 — ${row.line}`); }
assert.equal(new Set(rows.map((row) => row.label)).size, rows.length); assert.equal(new Set(rows.map((row) => row.line)).size, rows.length);
assert.deepEqual(hubTabs(false).map((item) => item.id), ["cases", "invest", "learn"], "지원사업이 꺼져 있으면 창에도 없다");

// ④
assert.match(bar, /onChange=\{\(event\) => item\.set\(event\.target\.value\)\}/, "고르는 순간 바뀐다"); assert.ok(!/저장|적용/.test(bar + HUB_TEXT.tune + HUB_TEXT.see(3)), "저장 · 적용 단추가 없다");
assert.match(bar, /\{said \|\| TEXT\.tune\}/, "고른 말이 단추에 보인다"); for (const name of files) assert.ok(!/<ExploreBar \{\.\.\.bar\}[^\n]*\bfit=/.test(strip(read(`${DIR}${name}`))), `${name}: 내 조건은 칸이 바꾸지 않고 그대로 넘긴다 — 단추와 창이 같은 말`); assert.match(bar, /data-explore-tune-clear=""/); assert.match(bar, /onClick=\{onReset\}/);
assert.match(bar, /onCancel=\{\(event\) => \{ event\.preventDefault\(\); onClose\(\); \}\}/); assert.match(bar, /if \(event\.target === event\.currentTarget\) onClose\(\)/); assert.match(bar, /showModal\(\)/);
assert.equal(HUB_TEXT.see(1234), "1,234개 보기"); assert.equal(HUB_TEXT.see(0), "0개 보기", "맞는 것이 없다는 것도 누르기 전에 안다");
console.log("explore-easy: 통과");
