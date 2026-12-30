import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import * as price from "../lib/payments/domain";

/*
 * 가지런한 화면(lib/look/tidy.json) — 2026-12-28 사장님 "니가준 디자인들 되게 허접한것도많고, AI로 만든것처럼 간격도 너무개판인데 이거 규칙좀세울수없나?".
 * 새 모양 시험(rule-editorial-look)은 색 · 모서리만 봐서, 간격 · 상자 · 글이 제각각인 화면이 그대로 지나갔다.
 *   가 간격 · 글자 · 모서리는 표의 값만      규칙을 지키는 화면의 CSS
 *   나 색은 토큰만 · 그림자 · 옆 줄무늬 없음
 *   다 가운데 맞춤은 안내 · 결과 화면에만
 *   라 다른 화면은 나빠지지 않는다            파일마다 표 밖 값의 수를 적어 두고(scripts/tidy-baseline.json), 늘면 막는다. 새 CSS 는 0 부터
 *   마 내부 번호는 화면에 없다                주문번호 · 사업 번호를 글로 그리지 않는다(운영자 결제 화면 셋만 이름을 적어 둔다)
 *   바 이름은 하나                          '대신 만들기' 같은 다른 이름이 남아 있지 않다
 *   사 같은 일을 하는 단추는 하나            홈페이지 화면에 색 고르기 · 디자인 고르기 · 대화로 고치기가 따로 없다
 * 그린 화면(상자 안 상자 · 줄 맞춤 · 채운 단추 수 · 글의 양)은 scripts/ui-rules.d/tidy-screens.mjs 가 잰다.
 */
const at = (path: string) => new URL(`../${path}`, import.meta.url);
const read = (path: string) => readFileSync(at(path), "utf8");
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const T = JSON.parse(read("lib/look/tidy.json"));
const failures: string[] = [];
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.slice(0, 1200) : String(error)}`); } }
const walk = (dir: string, end: string): string[] => existsSync(at(dir)) ? readdirSync(at(dir)).flatMap(name => { const path = `${dir}/${name}`; return statSync(at(path)).isDirectory() ? walk(path, end) : path.endsWith(end) ? [path] : []; }) : [];

type Decl = { selector: string; prop: string; value: string };
/** CSS → 선언 하나씩. @media · @keyframes 안쪽도 같은 선언으로 본다(움직임의 중간 값은 뺀다) */
function decls(css: string): Decl[] {
  return [...bare(css).replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "").matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
    [...body!.matchAll(/(?:^|;)\s*([a-z-]+)\s*:\s*([^;]+)/g)].map(([, prop, value]) => ({ selector: selector!.trim(), prop: prop!, value: value!.trim() })));
}
const sizes = (value: string) => [...value.replace(/env\([^)]*\)|var\([^)]*\)/g, " ").matchAll(/(?<![\w.#-])(-?\d*\.?\d+)(px|rem)\b/g)].map(([, number, unit]) => Math.round(Number(number) * (unit === "rem" ? 16 : 1) * 100) / 100);
const SPACE = /^(?:margin|padding)(?:-(?:top|right|bottom|left|inline|block|inline-start|inline-end|block-start|block-end))?$|^(?:row-|column-)?gap$/;
const space = new Set<number>(T.space.scale), text = new Set<number>(T.text.scale), corner = new Set<number>(T.corner.px);
/** 다른 화면까지 볼 때는 새 모양 표의 큰 글자(17 · 26 · 44)도 받아 준다 */
const wideText = new Set<number>([...text, 17, 26, 44]);
const offSpace = (d: Decl) => SPACE.test(d.prop) && sizes(d.value).some(size => !space.has(size));
const offText = (d: Decl, allowed: Set<number>) => d.prop === "font-size" && sizes(d.value).some(size => !allowed.has(size));
const offCorner = (d: Decl) => d.prop === "border-radius" && sizes(d.value).some(size => !corner.has(size));
/** 둥근 끝을 쓰는 이름 붙은 자리(표의 corner.pill) — 그 파일 · 그 선택자 · 999px 하나만 */
const pill = Object.entries(T.corner.pill as Record<string, string>).filter(([path]) => path !== "_");
const named = (path: string, d: Decl) => d.prop === "border-radius" && /^999px(?: !important)?$/.test(d.value) && pill.some(([file, selector]) => file === path && selector === d.selector);
const show = (list: Array<Decl & { path: string }>) => list.map(d => `${d.path} ${d.selector} { ${d.prop}: ${d.value} }`).join("\n     ");
const strict = (T.files.list as string[]).flatMap(path => decls(read(path)).map(d => ({ ...d, path })));

rule("가 간격 · 글자 · 모서리는 표의 값만", () => {
  assert.equal(strict.length > 40, true, "잴 CSS 가 없다");
  assert.equal(show(strict.filter(offSpace)), "", "표에 없는 간격");
  assert.equal(show(strict.filter(d => offText(d, text))), "", "표에 없는 글자 크기");
  assert.equal(show(strict.filter(offCorner)), "", "표에 없는 모서리");
  const weights = new Set<number>(T.text.weights);
  assert.equal(show(strict.filter(d => d.prop === "font-weight" && /^\d+$/.test(d.value) && !weights.has(Number(d.value)))), "", "표에 없는 굵기");
});

rule("나 색은 토큰만 · 그림자 · 옆 줄무늬 없음", () => {
  /* 가림막(mask)의 색은 보이는 색이 아니라 투명도다 */
  assert.equal(show(strict.filter(d => !/^(?:-webkit-)?mask/.test(d.prop) && /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|gradient\(/i.test(d.value))), "", "고정 색");
  assert.equal(show(strict.filter(d => d.prop === "box-shadow" && d.value !== "none")), "", "그림자");
  assert.equal(show(strict.filter(d => /^border-(?:left|right)$/.test(d.prop) && !/^(?:0|none)/.test(d.value))), "", "한쪽 줄무늬");
});

rule("다 가운데 맞춤은 안내 · 결과 화면에만", () => {
  const off = strict.filter(d => d.prop === "text-align" && d.value === "center" && !((T.files.centered[d.path] ?? []) as string[]).some(name => d.selector.split(",").every(part => part.trim().startsWith(name))));
  assert.equal(show(off), "", "가운데 맞춤");
});

rule("라 다른 화면은 나빠지지 않는다 — 표 밖 값의 수가 늘지 않는다", () => {
  const base = JSON.parse(read("scripts/tidy-baseline.json")) as { files: Record<string, number> };
  const files = [...walk("app", ".css"), ...walk("components", ".css")].filter(path => !(T.files.list as string[]).includes(path));
  const count = (path: string) => decls(read(path)).filter(d => offSpace(d) || offText(d, wideText) || (offCorner(d) && !named(path, d))).length;
  const worse = files.flatMap(path => { const now = count(path), was = base.files[path] ?? 0; return now > was ? [`${path}: ${was} → ${now}`] : []; });
  assert.deepEqual(worse, [], "표 밖 간격 · 글자 · 모서리가 늘었다(lib/look/tidy.json 의 값을 쓴다)");
  for (const [path, selector] of pill) assert.equal(decls(read(path)).filter(d => named(path, d)).length, 1, `${path} ${selector}: 표에 적은 둥근 끝을 이제 쓰지 않는다 — 표에서 뺀다`);
  assert.ok(!named("components/app-button.module.css", { selector: pill[0]![1], prop: "border-radius", value: "999px" }) && !named(pill[0]![0], { selector: ".other", prop: "border-radius", value: "999px" }), "이름 붙은 자리 밖의 둥근 끝도 봐준다");
  for (const path of T.files.list as string[]) assert.equal(path in base.files, false, `${path}: 다 지키는 화면은 봐주는 수가 없다`);
});

rule("마 내부 번호는 화면에 없다", () => {
  const ID = "(?:orderId|order_id|requestId|projectId|project_id|planId|plan_id|userId|user_id|eventId|jobId)";
  /* 글 자리에 그리는 것만 — >…{x.orderId}…< · 글 틀 안의 `주문 번호 ${x.orderId}`. 속성 · 열쇠 · 주소는 아니다 */
  const drawn = new RegExp(`(?:>|\\})[^<>{}=]*(?<![$(]|[,:]\\s?)\\{\\s*[\\w.?!]*\\b${ID}\\s*\\}|(?:번호|ID|아이디)\\s*:?\\s*\\$\\{[^}]*\\b${ID}\\s*\\}`);
  const off = [...walk("app", ".tsx"), ...walk("components", ".tsx")].filter(path => !path.startsWith("app/dev/") && !(T.ids.operator as string[]).includes(path)).flatMap(path =>
    bare(read(path)).split("\n").flatMap((line, index) => drawn.test(line) ? [`${path}:${index + 1} ${drawn.exec(line)![0].trim().slice(0, 90)}`] : []));
  assert.deepEqual(off, [], "내부 번호를 글로 그린다");
});

rule("바 이름은 하나 — 홈페이지 제작 · 홈페이지 관리", () => {
  assert.equal(price.HOMEPAGE_MAKE_PRODUCT_NAME, T.name.make); assert.equal(price.HOMEPAGE_CARE_PRODUCT_NAME, T.name.care);
  /* 'SNS 게시물을 대신 만들고' 는 다른 일(대행 목록)의 설명이다 */
  const other = new Set(["lib/services/catalog.ts", "lib/explore/showcase-data.ts"]);
  const off = [...["app", "components", "lib"].flatMap(dir => [...walk(dir, ".tsx"), ...walk(dir, ".ts")])].filter(path => !other.has(path)).flatMap(path =>
    read(path).split("\n").flatMap((line, index) => /대신\s?만들(?:기|어 드려요|어 드립)|한 달 관리/.test(line) ? [`${path}:${index + 1}`] : []));
  assert.deepEqual(off, [], "예전 이름이 남았다");
  /* 제목 아래에 붙는 설명을 받는 자리가 없다 */
  assert.doesNotMatch(read("app/admin/makes/page.tsx"), /subtitle=/, "처리함 제목 아래 설명");
});

rule("사 같은 일을 하는 단추는 하나 — 홈페이지 화면", () => {
  const panel = bare(read("components/homepage-kit-panel.tsx")).replace(/\/\/.*$/gm, ""), screen = bare(read("app/plan/homepage/HomepageScreen.tsx"));
  assert.equal(panel.split("홈페이지 수정</button>").length - 1, 1, "고치는 단추가 하나가 아니다");
  for (const [where, source] of [["패널", panel], ["화면", screen]] as const) assert.doesNotMatch(source, /대화로 수정|디자인 변경|디자인·색|HOMEPAGE_THEMES|themeChip/, `${where}: 같은 일을 하는 길이 또 있다`);
  /* 맨 위 칸이 공개를 맡는 동안 머리줄은 공개 단추를 그리지 않는다 */
  assert.equal(screen.split('publishHeld ? null : <AppButton').length - 1, 3, "머리줄 공개 단추 세 자리");
  assert.match(screen, /useStudioPrimary\(\{ hide: publishHeld, quiet: workAsking === "answer", label: /, "휴대폰 머리도 같은 규칙 — 칸이 공개를 맡을 때만 비우고, 답을 받는 중이면 채우지 않고 남긴다");
  assert.match(screen, /onPublish=\{publishHeld \? undefined : async/, "칸이 공개를 맡는 동안 편집기도 공개 단추를 두지 않는다");
  assert.match(screen, /label: !editable \|\| sample \? undefined : site\?\.status === "unpublished" \? "다시 공개" : hasUnpublishedEdits\(site, draft \?\? undefined\) \? "새 버전 공개" : undefined/, "공개를 멈췄거나 공개한 뒤 고쳤으면 휴대폰 머리에 공개할 단추가 있다");
  /* 위쪽 단추 이름이 이미 말하는 상태를 글로 또 적지 않는다 */
  for (const word of T.state.never as string[]) assert.equal(panel.includes(word), false, `패널: ‘${word}’ — 단추가 이미 말한다`);
  /* 단추를 꺼 두지 않는다 — 일하는 중(보내는 중 · 저장 중)일 때만. 빠진 것이 있으면 눌렀을 때 말한다 */
  for (const [, when] of read("components/homepage-work-card.tsx").matchAll(/disabled=\{([^}]*)\}/g)) assert.match(when, /^(?:busy|sending)$/, `꺼 둔 단추: ${when}`);
  assert.match(screen, /const publishHeld = workAsking === "publish" \|\| workAsking === "wait";/, "공개를 못 하거나 칸에 단추가 있을 때만 숨긴다");
  /* 알림이 공개하는 단추를 대며 누르라고 하지 않는다 — 그 단추는 화면마다 있기도 없기도 하다. "공개한 뒤"라고만 말한다 */
  for (const path of ["app/plan/homepage/HomepageScreen.tsx", "components/homepage-kit-panel.tsx", "components/brainwave-editor.tsx"]) assert.doesNotMatch(bare(read(path)), /[[‘'“](?:새 버전 공개|다시 공개|이대로 공개하기|공개하기)(?:하기)?[\]’'”]\s*(?:[를을]|후)/, `${path}: 없을 수도 있는 단추를 누르라고 한다`);
  const same = new Set((T.actions.same as string[][]).flat());
  for (const word of ["홈페이지 수정", "공개하기", "이대로 공개하기"]) assert.equal(same.has(word), true, `그린 화면 시험이 ${word}를 센다`);
});

if (failures.length) { console.error(`rule-tidy-screens: ${failures.length}개 실패 — ${failures.join(" · ")}`); process.exit(1); }
console.log("rule-tidy-screens: ok");
