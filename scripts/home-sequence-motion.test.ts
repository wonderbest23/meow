import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { openingHandoff, websiteSceneFrame } from "../lib/home-sequence-motion";
// @ts-expect-error 형 없는 스크립트
import { drawnBy } from "./eye/look.mjs";

assert.deepEqual(openingHandoff(900, 900, false), { inset: 0, radius: 28, phoneY: -200 });
assert.deepEqual(openingHandoff(64, 900, false), { inset: 6, radius: 52, phoneY: -0 });
assert.equal(openingHandoff(400, 692, true).phoneY, 0, "Mobile phone cannot rise into its preceding copy");
assert.deepEqual(openingHandoff(64, 900, false, true), { inset: 0, radius: 28, phoneY: 0 });
for (let y = 120; y <= 900; y += 10) {
  const frame = openingHandoff(y, 900, false);
  assert.ok(frame.inset >= 0 && frame.inset <= 6);
  assert.ok(frame.phoneY >= -200 && frame.phoneY <= 0);
}

assert.equal(websiteSceneFrame(0).reveal, 0);
assert.equal(websiteSceneFrame(.3).reveal, 1);
assert.equal(websiteSceneFrame(.3).record > 0, true);
assert.equal(websiteSceneFrame(.35).record, 0);
assert.equal(websiteSceneFrame(.5).inspector, 1);
assert.equal(websiteSceneFrame(.5).edited, false);
assert.equal(websiteSceneFrame(.65).edited, true);
assert.equal(websiteSceneFrame(.65).highlight, 1);
assert.equal(websiteSceneFrame(.9).inspector, 0);
assert.equal(websiteSceneFrame(.9).saved, 1);
assert.equal(websiteSceneFrame(.9).step, 2);
assert.deepEqual(websiteSceneFrame(-2), websiteSceneFrame(0));
assert.deepEqual(websiteSceneFrame(Number.NaN), websiteSceneFrame(0));
assert.deepEqual(websiteSceneFrame(2), websiteSceneFrame(1));
assert.deepEqual(websiteSceneFrame(0, true), websiteSceneFrame(1));
const positions = [.1, .24, .4, .5, .62, .8, .95];
const forward = positions.map(progress => websiteSceneFrame(progress));
assert.deepEqual(positions.toReversed().map(progress => websiteSceneFrame(progress)).toReversed(), forward, "Reverse scroll must reproduce every stage");
for (let progress = 0; progress <= 1; progress += .001) {
  const frame = websiteSceneFrame(progress);
  for (const key of ["reveal", "record", "inspector", "highlight", "saved"] as const) {
    assert.ok(frame[key] >= 0 && frame[key] <= 1);
    assert.ok(Math.abs(frame[key] - websiteSceneFrame(progress + .001)[key]) < .06, `${key} must change continuously`);
  }
}

const read = (path: string) => readFileSync(path, "utf8");
const demo = read("components/home-website-demo.tsx");
assert.match(demo, /<BrainwavePage pageId="0-2226"/);
assert.match(demo, /KO_0_2226/);
assert.match(demo, /aria-hidden="true" inert/);
assert.match(demo, /manual = null/);
assert.match(demo, /prefers-reduced-motion/);
assert.doesNotMatch(demo, /setInterval|setTimeout|fetch\(|\/api\//, "Demo must not autoplay or issue generation/account requests");
const opening = read("components/home-opening.tsx");
assert.match(opening, /<HomeCinematicHero/);
assert.match(opening, /<HomePhoneStory/);
assert.doesNotMatch(read("components/home-service-overview.tsx"), /<HomeScrollStory/);
// 2026-10-23 첫 화면은 입력 카드(HomePromptHero)와 안내 구간(HomePromptSections)으로 바뀌었다 — 예전 오프닝은 시험 화면(/dev)에만 남는다
assert.match(read("app/home-page.tsx"), /<HomePromptHero/);
assert.match(read("app/home-page.tsx"), /<HomePromptSections/);
assert.doesNotMatch(read("app/home-page.tsx"), /<HomeOpening|<HomeServiceOverview/);
assert.match(read("components/home-website-demo.module.css"), /background: transparent !important/);
assert.match(read("components/home-brand-closing.tsx"), /onClick=\{onStart\}/);
// AI 로 만든 그림을 첫 화면에 걸면 푸터 한 줄로 밝힌다(본문 잡글은 소유자 요청으로 뺐다). 지금 첫 화면에 걸린 것은 NASA 영상 · 예시를 찍은 그림 · 실제 사진이라
// 'AI로 만든 이미지'라는 줄은 사실이 아니었다(화면 점검 2026-12-29) — 예시라는 것은 늘 밝힌다
const shownAtHome = [...(drawnBy("/") as Set<string>)].filter((path) => /\.(?:tsx?|css)$/.test(path)).map(read).join("\n");
assert.equal(/oneulstart-(?:first-day|team|founders)/.test(shownAtHome), /AI로 만든/.test(read("app/home-page.tsx")), "AI 로 만든 그림이 걸렸을 때만, 그리고 그때는 꼭 밝힌다");
assert.match(read("app/home-page.tsx"), /사진과 화면은 예시이며 실제 고객이나 실적이 아니에요/);
assert.match(read("app/home-page.tsx"), /BRAINWAVE_CREDIT\.url/, "The CC BY credit for the homepage demo kit stays on the page");
assert.ok(statSync("public/home-media/oneulstart-first-day.webp").size < 300_000);
console.log("Homepage sequence: bounded reversible motion, readable holds, static fallback, isolated real-template preview and brand image passed");
