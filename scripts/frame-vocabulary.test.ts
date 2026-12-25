import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";

/*
 * 틀 안 화면은 틀 부품만 쓴다 — 대화 · 둘러보기 틀(TalkFrame · 하위 화면) 안에 놓이는 화면의 생김새 규칙(크롬 없이 PR 마다).
 * 까닭(2026-12-06): 사업 구경 상세가 틀 안에 있으면서 예전 사이트 부품(AppButton · StatusBadge · 테두리 판 · rem 글자 · --app-* 색)으로 그려져
 *   참고 앱 규칙과 다른 화면이 됐다. 그때 시험은 칩 · 검정 알약 · 막대 몇 개만 쟀고 나머지는 '실측 대기'로 비워 둬서 잡지 못했다.
 * 규칙(아래 FRAME_SCREENS 의 화면마다) — 값은 lib/measured/registry.json 에서 읽는다
 *   1. 색   실측 색 토큰(--ui-*)만. 예전 사이트 색(--app-*)은 초점 테두리(--app-focus-ring) 하나만. 색을 직접 적지 않는다
 *   2. 글자 px 로만, 잰 크기 안에서만
 *   3. 모서리 잰 값(카드 · 타일 · 시트 · 완전 알약 · 원)만
 *   4. 테두리 판 없음 — 선은 머리카락 구분선(위 · 아래 한 줄)만
 *   5. 예전 사이트 부품(AppButton · StatusBadge · app-field)을 들이지 않는다
 * 새 화면을 틀 안에 만들면 FRAME_SCREENS 에 한 줄 더한다. 화면에서 재는 쪽: scripts/ui-rules.d/showcase-frame.mjs
 */
export const FRAME_SCREENS: ReadonlyArray<{ name: string; css: readonly string[]; tsx: readonly string[] }> = [
  { name: "사람 탭 친구 칸 · 친구 요청 화면", css: ["app/plan/people/friends.module.css"], tsx: ["app/plan/people/FriendsSection.tsx", "app/plan/people/add/AddFriend.tsx"] },
  { name: "사업 구경(목록 · 상세)", css: ["app/plan/explore/showcase.module.css"], tsx: ["app/plan/explore/ShowcaseSection.tsx", "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx", "app/plan/explore/showcase/[id]/RewardPanel.tsx", "app/plan/explore/showcase/[id]/OwnerSheet.tsx", "app/plan/explore/showcase/[id]/RewardConfirm.tsx", "app/plan/explore/showcase/[id]/not-found.tsx"] },
  { name: "일 지도(직원 연결 1단계)", css: ["app/plan/people/work-map/work-map.module.css"], tsx: ["app/plan/people/work-map/WorkMap.tsx"] },
  { name: "업무 가르치기(직원 연결 2단계)", css: ["app/plan/people/learn/learn.module.css"], tsx: ["app/plan/people/learn/Learn.tsx", "app/plan/people/learn/[id]/LearnItem.tsx"] },
];

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

// 잰 글자 크기 · 모서리 — 표에서
const FONT = new Set([
  mv("doc10/2-8/shareCircleLabel.fontSize"), mv("mv5/row.faint"), mv("mv5/chip.text"), mv("mv5/primary.text"), mv("mv2/switchRow.title"),
  mv("mv5/row.title"), mv("mv1/sheet.title"), mv("doc10/12-4/name.fontSize"), mv("doc10/2-4/row.emojiSize"),
].map(Number));
// 2026-12-25 새 모양 — 카드 · 단추 · 칩 · 입력칸 모서리는 우리 토큰 하나(lib/look/editorial.json). 숫자로 적은 모서리는 아래 시트 위쪽 하나뿐(예전에는 잰 값 셋을 따로 받았다)
const RADIUS = new Set(["999px", "50%", "inherit", "0"]);
const ED = JSON.parse(read("lib/look/editorial.json"));
for (const token of [ED.card.radius, ED.button.radius, ED.chip.tag, ...ED.sheet.radius.split(" ")]) RADIUS.add(token);
// 큰 글자도 표의 단계(22 · 26 · 32 · 44)만 — 화면마다 새 크기를 짓지 않는다
for (const size of [ED.head.lead, ED.head.name, ED.head.money, ED.head.number]) FONT.add(parseFloat(size));

for (const screen of FRAME_SCREENS) {
  for (const path of screen.css) {
    const css = bare(read(path));
    assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(css), `${path}: 색을 직접 적지 않는다(실측 색 토큰 --ui-*)`);
    const app = [...css.matchAll(/var\((--app-[a-z0-9-]+)/g)].map((m) => m[1]).filter((name) => name !== "--app-focus-ring");
    assert.deepEqual([...new Set(app)], [], `${path}: 예전 사이트 색(--app-*)이 남아 있어요 — 틀 안 화면은 --ui-* 만`);
    for (const m of css.matchAll(/font-size:\s*([^;}]+)/g)) {
      const value = m[1].trim();
      assert.match(value, /^\d+(\.\d+)?px$/, `${path}: 글자 크기는 px 로(${value})`);
      assert.ok(FONT.has(parseFloat(value)), `${path}: 글자 크기 ${value} 는 잰 크기(${[...FONT].sort((a, b) => a - b).join(" · ")})가 아니에요`);
    }
    for (const m of css.matchAll(/border-radius:\s*([^;}]+)/g)) for (const part of m[1].trim().split(/\s+/)) assert.ok(RADIUS.has(part), `${path}: 모서리 ${part} 는 잰 값(${[...RADIUS].join(" · ")})이 아니에요`);
    // 테두리 — 판에는 없다. 되는 것은 표의 둘뿐: 가는 테 단추(누르는 높이 44 이상일 때만) · 하나 고르는 줄의 동그라미(::before 원)
    for (const [, sel, inner] of css.matchAll(/([^{}]+?)\s*\{([^{}]*)\}/g)) for (const m of inner.matchAll(/(?<![a-z-])border(?:-(left|right))?:\s*([^;}]+)/g)) {
      const value = m[2].trim();
      if (/^(0|none)$/.test(value)) continue;
      const height = parseFloat(/(?:^|;|\s)(?:min-)?height:\s*(\d+)px/.exec(inner)?.[1] ?? "0");
      const button = value === ED.button.outline && !m[1] && height >= parseFloat(ED.tab.tap);
      const mark = /::before\s*$/.test(sel) && !m[1] && (value === ED.pick.on ? /\[aria-pressed=true\]::before\s*$/.test(sel) : value === ED.pick.off && /border-radius:\s*50%/.test(inner));
      assert.ok(button || mark, `${path}: 테두리 판이 있어요(${sel.trim()} — border: ${value}) — 선은 구분선(border-top · border-bottom)만`);
    }
    for (const m of css.matchAll(/border-(?:top|bottom):\s*([^;}]+)/g)) assert.ok(m[1].trim() === ED.row.strong || /^(0|1px solid var\(--ui-(hair|card-line)\))$/.test(m[1].trim()), `${path}: 구분선은 1px 머리카락 선(--ui-hair · --ui-card-line)과 표의 검정 줄(row.strong)만(${m[1].trim()})`);
  }
  for (const path of screen.tsx) {
    const src = read(path);
    assert.ok(!/components\/(app-button|status-badge|app-field)"/.test(src), `${path}: 예전 사이트 부품(AppButton · StatusBadge · app-field)을 들였어요 — 틀 부품(칩 · 검정 알약 · 카드 · 줄 · 시트)만`);
  }
}
console.log(`frame-vocabulary: ok (틀 안 화면 ${FRAME_SCREENS.length}곳)`);
