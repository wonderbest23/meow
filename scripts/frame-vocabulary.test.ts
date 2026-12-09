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
  { name: "사업 구경(목록 · 상세)", css: ["app/plan/explore/showcase.module.css"], tsx: ["app/plan/explore/ShowcaseSection.tsx", "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx", "app/plan/explore/showcase/[id]/InvestPanel.tsx", "app/plan/explore/showcase/[id]/OwnerSheet.tsx", "app/plan/explore/showcase/[id]/InvestConfirm.tsx", "app/plan/explore/showcase/[id]/not-found.tsx"] },
  { name: "일 지도(직원 연결 1단계)", css: ["app/plan/people/work-map/work-map.module.css"], tsx: ["app/plan/people/work-map/WorkMap.tsx"] },
  { name: "보상형 펀딩(모집 · 참여 확인 · 내 참여 · 모집 만들기 · 현황)", css: ["app/plan/funding/funding.module.css"], tsx: ["app/plan/funding/[id]/CampaignScreen.tsx", "app/plan/funding/mine/MyPledges.tsx", "app/plan/funding/new/CampaignForm.tsx", "app/plan/funding/manage/page.tsx"] },
  { name: "업무 가르치기(직원 연결 2단계)", css: ["app/plan/people/learn/learn.module.css"], tsx: ["app/plan/people/learn/Learn.tsx", "app/plan/people/learn/[id]/LearnItem.tsx"] },
];

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

// 잰 글자 크기 · 모서리 — 표에서
const FONT = new Set([
  mv("doc10/2-8/shareCircleLabel.fontSize"), mv("mv5/row.faint"), mv("mv5/chip.text"), mv("mv5/primary.text"), mv("mv2/switchRow.title"),
  mv("mv5/row.title"), mv("mv1/sheet.title"), mv("doc10/12-4/name.fontSize"), mv("doc10/2-4/row.emojiSize"),
].map(Number));
const RADIUS = new Set([mv("doc10/2-7/card.radius"), mv("tokens/radius.radiusTile"), mv("mv1/sheet.radius")].map((value) => `${value}px`).concat(["999px", "50%", "inherit", "0"]));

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
    for (const m of css.matchAll(/(?<![a-z-])border(?:-(left|right))?:\s*([^;}]+)/g)) assert.match(m[2].trim(), /^(0|none)$/, `${path}: 테두리 판이 있어요(border: ${m[2].trim()}) — 선은 구분선(border-top · border-bottom)만`);
    for (const m of css.matchAll(/border-(?:top|bottom):\s*([^;}]+)/g)) assert.match(m[1].trim(), /^(0|1px solid var\(--ui-(hair|card-line)\))$/, `${path}: 구분선은 1px 머리카락 선(--ui-hair · --ui-card-line)만(${m[1].trim()})`);
  }
  for (const path of screen.tsx) {
    const src = read(path);
    assert.ok(!/components\/(app-button|status-badge|app-field)"/.test(src), `${path}: 예전 사이트 부품(AppButton · StatusBadge · app-field)을 들였어요 — 틀 부품(칩 · 검정 알약 · 카드 · 줄 · 시트)만`);
  }
}
console.log(`frame-vocabulary: ok (틀 안 화면 ${FRAME_SCREENS.length}곳)`);
