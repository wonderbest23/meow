import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { mv, px } from "../lib/measured/index.mjs";

/*
 * 화면 여백 맞춤(사장님 2026-12-16 "여백 규칙도 제대로 설정되어 있는지 전수조사해" → 어긋난 곳을 새 모양 기준으로 맞추고 빠진 화면에 검사를 건다).
 * 전수조사(휴대폰 폭 390 · 화면 50여 개를 실제로 잼)에서 나온 것:
 *   G1 네 탭의 큰 제목은 같은 높이에서 시작한다 — 사람 탭만 제목이 44 높이 줄 가운데에 놓여 8 낮았다(줄 안의 '+ 사람 추가' 단추는 2026-12 에 머리줄로 옮겨 가고 줄 높이만 남았다)
 *   G2 내 설정 하위 화면 제목은 모두 19 굵게(700) — 앱 · 서비스 연결만 500 이었다
 *   (카드 안쪽 왼 여백 12 · 16 · 20 · 22 는 맞추지 않는다 — 알림 22 · 단계 12 · 내 계정 20(account/row.inset)이 모두 참고 앱 실측 값이다)
 *   G4 SubScreen 틀을 쓰는 하위 화면은 모두 화면 여백 검사(scripts/ui-rules.d/screen-gaps.mjs — 실제 화면에서 뒤로 단추 16 · 12, 제목 19 굵게, 단추 아래 21, 좌우 16)에 들어 있다.
 *      새 하위 화면을 만들고 검사 목록에 안 넣으면 이 시험이 잡는다(전에는 알림 · 단계 · 개인정보 안내 셋만 재고 있었다)
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
function decl(css: string, selector: string): string { const hit = [...bare(css).matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)].find(([, sel]) => sel.trim() === selector); assert.ok(hit, `${selector} 규칙이 없어요`); return hit[2]; }

rule("G1 네 탭 큰 제목이 같은 높이 — 제목 줄(.titleRow)이 높이를 더하지 않는다", () => {
  const css = read("components/talk-side-screen.module.css");
  assert.doesNotMatch(decl(css, ".titleRow"), /min-height/, ".titleRow 에 min-height 가 남아 있으면 사람 탭 제목만 내려가요");
  assert.match(decl(css, ".titlePage"), new RegExp(`font-size: ${px("talk/pageTitle.size")}; font-weight: ${mv("talk/pageTitle.weight")}`));
});

rule("G2 앱 · 서비스 연결 제목 = 하위 화면 제목(크기 · 굵기 같다)", () => {
  const sub = decl(read("app/plan/my/my.module.css"), ".subTitle");
  assert.match(sub, new RegExp(`font-size: ${px("apps/head.titleSize")}; font-weight: ${mv("apps/head.titleWeight")}`), "하위 화면 제목(.subTitle)과 앱 연결 제목 값(apps/head.titleSize · titleWeight)이 달라요");
  assert.equal(mv("apps/head.titleWeight"), mv("talk/pageTitle.weight"), "앱 연결 제목 굵기 = 굵게");
});

rule("G4 SubScreen 을 쓰는 하위 화면은 모두 화면 여백 검사 목록에 있다", () => {
  assert.ok(existsSync(new URL("./ui-rules.d/screen-gaps.mjs", import.meta.url)), "scripts/ui-rules.d/screen-gaps.mjs 가 없어요");
  const src = read("scripts/ui-rules.d/screen-gaps.mjs");
  // 목록 = SUBS · TABS 배열에 적힌 길만(주석 속 글자는 세지 않는다)
  const arrays = [...src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").matchAll(/const (?:SUBS|TABS) = \[([\s\S]*?)\];/g)].map((m) => m[1]).join(" ");
  const listed = new Set([...arrays.matchAll(/"(\/(?:plan|account)\/[^"\s]*)"/g)].map((m) => m[1]));
  // SubScreen 을 쓰는 파일은 page.tsx 만이 아니다(화면 부품 Security.tsx · SupportCenter.tsx 등) — 길 폴더 안의 모든 .tsx 를 본다. 길 = page.tsx 가 있는 그 폴더
  const pages: string[] = [];
  const walk = (dir: string) => { const names = readdirSync(new URL(`../${dir}/`, import.meta.url)); const isRoute = names.includes("page.tsx");
    for (const name of names) { const path = `${dir}/${name}`; if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) walk(path); else if (isRoute && name.endsWith(".tsx") && name !== "loading.tsx" && /<SubScreen\b/.test(read(path))) pages.push(dir.replace(/^app/, "")); } };
  walk("app/plan"); walk("app/account");
  const routes = [...new Set(pages)];
  assert.ok(routes.length >= 25, `SubScreen 화면이 ${routes.length}개뿐이에요 — 찾는 법이 깨졌어요`);
  const missing = routes.filter((route) => !listed.has(route.replace(/\[[^\]]+\]/g, "naver")) && !listed.has(route));
  assert.deepEqual(missing, [], `여백 검사 목록에 없는 하위 화면: ${missing.join(", ")}`);
  for (const id of ["talk/pageTitle.size", "talk/pageTitle.weight", "talk/pageTitle.left", "apps/head.titleSize", "apps/head.titleWeight", "mv5/subScreen.back"]) assert.ok(src.includes(`"${id}"`), `검사가 실측 표 값 ${id} 을 읽지 않아요`);
  assert.match(src, /BACK_TOP = \d+, BELOW = \d+/, "← 단추 위 · 단추 아래 간격 기준이 없어요");
  for (const tab of ["/plan/explore", "/plan/people", "/plan/files", "/plan/my"]) assert.ok(listed.has(tab), `네 탭 ${tab} 이 검사 목록에 없어요`);
});

rule("G5 옛 틀(BusinessAppChrome) 휴대폰 머리줄 = 하위 화면 머리줄 자리 · 제목(위 12 · 제목 크기 · 굵기 같다)", () => {
  // 계정 설정 · 기기 및 앱 · 대신 준비 · 앱 연결 · 손님 문의 · 홈페이지 — 위 16 · 제목 16 보통이라 내 설정 하위 화면과 다른 앱처럼 보였다(2026-12-16 전수조사)
  const css = bare(read("app/plan/AppChrome.module.css")), sub = decl(read("app/plan/my/my.module.css"), ".subTitle");
  const phone = css.slice(css.indexOf("@media", css.indexOf(".settingsBar { display:none; }")));
  // 위 · 좌우 값은 하위 화면 틀(.sub 의 padding 첫 두 값)에서 읽는다 — 두 머리줄이 같은 값을 쓴다
  const pad = /padding: (\S+) (\S+) /.exec(decl(read("app/plan/my/my.module.css"), ".sub")); assert.ok(pad, ".sub padding 을 못 읽었어요");
  assert.ok(phone.includes(`padding:calc(${pad[1]} + env(safe-area-inset-top)) ${pad[2]} 0;`), `휴대폰 머리줄 위 · 좌우가 하위 화면(${pad[1]} · ${pad[2]})과 달라요`);
  const title = decl(css, ".settingsTitle"), size = /font-size: ([^;]+);/.exec(sub)?.[1], weight = /font-weight: ([^;]+);/.exec(sub)?.[1];
  assert.ok(size && weight); assert.match(title, new RegExp(`font-size:${size}; font-weight:${weight};`), `옛 틀 제목이 하위 화면 제목(${size} · ${weight})과 달라요`);
  assert.match(title, /text-align:center/);
  assert.match(read("scripts/ui-rules.d/screen-gaps.mjs"), /const OLD = \[/, "화면 검사에 옛 틀 화면 목록(OLD)이 없어요");
});

setTimeout(() => { if (failed) { console.log(`\n${failed}개 실패`); process.exit(1); } console.log("\nrule-screen-gaps: 모두 통과"); }, 0);
