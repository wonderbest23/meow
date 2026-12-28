import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * 빌드된 스타일은 적은 그대로 이긴다 — 2026-12-29 화면 점검 '운영': 고른 탭만 희고 안 고른 탭 셋이 회색으로 칠해져 거꾸로 보였다.
 * 까닭: .browserslistrc 에 아주 옛 브라우저(오페라 미니 · 카이OS · 아이폰 iOS 11 …)가 섞여 있어 최적화기가 `:is(button, a)` 를 `:-webkit-any(button, a)` 로 한 벌 더 냈다.
 * 그 옛 이름은 태그가 아니라 클래스만큼 세서, 뒤에 적은 `.tabs button { background: transparent }` 를 앞의 옛 규칙이 이겼다. `:is(` 를 쓴 자리가 모두 그럴 수 있었다.
 *   가 맞춰 줄 브라우저는 모두 `:is` 를 안다      그래야 옛 이름이 안 나온다. 정말 안 나왔는지는 빌드할 때마다 scripts/preview/build.sh 가 결과물에서 본다
 *   나 우리 앱이 도는 가장 옛 아이폰은 들어 있다    -webkit-text-size-adjust 가 지워져 글자가 제멋대로 커졌다
 */
const ROOT = process.cwd();
/* eslint-disable @typescript-eslint/no-require-imports */
const browserslist = require(join(ROOT, "node_modules/next/dist/compiled/browserslist")) as (query: undefined, options: { path: string }) => string[];
const { feature, features } = require("caniuse-lite") as { feature: (raw: unknown) => { stats: Record<string, Record<string, string>> }; features: Record<string, unknown> };
const list = browserslist(undefined, { path: ROOT }), knows = feature(features["css-matches-pseudo"]).stats;

const old = list.filter(one => { const [name, version] = one.split(" ") as [string, string]; return !/^y(?!.*\bx\b)/.test(knows[name]?.[version] ?? "n"); });
assert.equal(list.length >= 8, true, `맞춰 줄 브라우저 ${list.length}개`);
assert.deepEqual(old, [], "이 브라우저 때문에 :is 가 옛 이름으로 한 벌 더 나온다 — .browserslistrc 에서 뺀다");
console.log("ok   가 맞춰 줄 브라우저는 모두 :is 를 안다");

const floor = Number(/IPHONEOS_DEPLOYMENT_TARGET = (\d+)/.exec(readFileSync("mobile/ios/App/App.xcodeproj/project.pbxproj", "utf8"))?.[1]);
assert.equal(floor > 0 && list.some(one => one.startsWith(`ios_saf ${floor}`)), true, `앱이 도는 가장 옛 아이폰(iOS ${floor})이 표에 없다`);
assert.match(readFileSync("scripts/preview/build.sh", "utf8"), /:-\(webkit\|moz\)-any\\\(/, "빌드 결과물에서도 본다");
console.log("ok   나 우리 앱이 도는 가장 옛 아이폰은 들어 있다\nrule-css-as-written: 통과");
