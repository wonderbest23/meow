import { readFileSync } from "node:fs";

/*
 * 규칙: 토스식 2차 생김새(2026-12-12 사장님 — 승인 그림 open-check/shots-1212/tag-now-vs-toss.jpg · 전 · 후 사진을 보고 "응 적용하고").
 *   1차(#882)는 작은 표 색만 바꾸고 초록 · 회색 · 파랑을 섞어 "후가 더 별로"였다(#883 되돌림). 그 그림의 핵심을 일반 규칙으로 건다:
 *   값은 lib/look/ours.json toss 한 곳(밝은 vars · 어두운 varsDark). 참고 앱 실측(lib/measured/registry.json)과 일부러 다르다 — 잰 값은 지우지 않는다.
 *   화면 쪽(계산된 값 · 어두운 화면 대비 · 375 · 320)은 scripts/ui-rules.d/toss-look.mjs 가 /dev/talk-cards 에서 잰다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 표 — 대화 바탕은 옅은 회색(카드와 다른 색), 카드는 흰 판 · 테두리 0 · 그림자 없음 · 둥근 모서리(12~20), 가격은 본문(16)보다 크게 · 굵기 700 이상, 말풍선–카드 사이 6 이상, 어두운 화면 값이 색 변수마다 있다
 *   2) 글자 대비 4.5 이상(밝은 화면) — 본문 · 부가 글 · 파랑 표 · 끝남 회색 표 · 말풍선 글
 *   3) 대화 틀이 표를 깐다(TalkFrame [data-look=toss] · 어두운 화면 포함) · 대화 바탕 · AI 말풍선 · 입력칸이 표 변수를 쓴다
 *   4) 우리 카드 틀(승인 · 선택 · 브라우저 · 로그인 · 대화 카드 · 서류 · 가격 비교 · 결과물 · 설정 · 본인확인 · 로그인/인증/결제)은 바탕 · 모서리 · 그림자 · 테두리를 표 변수로
 *   5) 작은 표는 파랑 한 가지(+ 끝남 회색 글) — 표 CSS 의 바탕 · 글자색은 표 변수뿐, 초록 · 살구 · 검정 알약 없음, 서류 줄은 앱 공통 상태 배지(초록 · 살구 색조)를 쓰지 않는다
 *   6) 가격 비교 줄 — 가격은 집중 값 부품(굵게 · 큰 글), 출처 주소는 없애지 않고 후기 수 옆 옅은 줄
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
function ok(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const read = (path: string) => { try { return readFileSync(new URL(`../${path}`, import.meta.url), "utf8"); } catch { return ""; } };
type Group = { vars?: Record<string, string>; varsDark?: Record<string, string> };
const OURS = JSON.parse(read("lib/look/ours.json") || "{}") as Record<string, Group>;
const TOSS = OURS.toss ?? {};
const V = TOSS.vars ?? {};
const D = TOSS.varsDark ?? {};

const hex = (value: string | undefined) => { const m = /^#([0-9a-f]{6})$/i.exec((value ?? "").trim()); return m ? [0, 2, 4].map((at) => parseInt(m[1]!.slice(at, at + 2), 16)) : null; };
const lum = (rgb: number[]) => { const [r, g, b] = rgb.map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
const contrast = (a: string | undefined, b: string | undefined) => { const x = hex(a), y = hex(b); if (!x || !y) return 0; const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p); return (hi! + 0.05) / (lo! + 0.05); };
const px = (value: string | undefined) => Number.parseFloat(value ?? "");
/** 본문 글 크기 = AI 말풍선 글(talk.module.css .ai 의 rem × 16) */
const BODY_TEXT = Number.parseFloat(/\n\.ai \{[^}]*font-size: ([\d.]+)rem/.exec(readFileSync(new URL("../app/plan/talk/talk.module.css", import.meta.url), "utf8"))?.[1] ?? "NaN") * 16;
/** CSS 파일에서 한 선택자의 선언 글(첫 번째) */
const block = (css: string, selector: string) => { const at = ("\n" + css).indexOf(`\n${selector} {`); if (at < 0) return ""; return css.slice(at, css.indexOf("}", at)); };
const decl = (body: string, prop: string) => new RegExp(`(?:^|[;{\\s])${prop}:\\s*([^;]+);`).exec(body)?.[1]?.trim() ?? "";

const COLOR_KEYS = ["--tl-screen", "--tl-card", "--tl-answered", "--tl-bubble", "--tl-composer", "--tl-inset", "--tl-line", "--tl-ink", "--tl-sub", "--tl-chevron", "--tl-tag-bg", "--tl-tag-ink", "--tl-tag-quiet-bg", "--tl-tag-quiet-ink"];

const E = JSON.parse(read("lib/look/editorial.json")), HAIR = /--ui-hair:\s*(#[0-9a-f]{6})/i.exec(read("components/workspace-theme.module.css"))![1]!;
rule("1) 표 — 흰 종이 바탕 · 상자 없는 AI 답 · 가는 테 네모 카드(그림자 없음 · 새 모양 모서리) · 옅은 종이색 손님 말 · 큰 굵은 가격 · 어두운 값", () => {
  ok(Object.keys(V).length, "lib/look/ours.json 에 toss 무리(vars)가 없어요");
  for (const key of COLOR_KEYS) ok(key in V, `toss.vars 에 ${key} 가 없어요`);
  for (const key of ["--tl-screen", "--tl-card", "--tl-bubble", "--tl-composer", "--tl-answered"]) ok(hex(V[key]) && lum(hex(V[key])!) === 1, `${key} 는 흰 종이색(${V[key]})`);
  ok(V["--tl-card-shadow"] === "none", `카드 그림자는 없음(${V["--tl-card-shadow"]})`);
  // 흰 바탕 위 흰 카드는 가는 테로만 구별된다 — 테가 없으면 카드가 사라진다
  ok(V["--tl-card-border"] === `1px solid ${HAIR}` && V["--tl-line"] === HAIR, `카드 테 · 구분선은 새 모양의 가는 선(${V["--tl-card-border"]} · ${V["--tl-line"]})`);
  ok(V["--tl-card-radius"] === E.tokens["--ui-r"] && V["--tl-composer-radius"] === E.tokens["--ui-r"] && V["--tl-send-radius"] === E.tokens["--ui-r-tag"], "카드 · 입력칸 · 보내기 모서리 = 새 모양 표");
  ok(contrast(/#[0-9a-f]{6}/i.exec(V["--tl-composer-border"] ?? "")?.[0], V["--tl-screen"]) >= E.contrast.mark, `입력칸 테는 바탕과 3 이상(${V["--tl-composer-border"]})`);
  // 손님 말 — 바탕과 구별되고(AI 답에는 상자가 없다) 글이 읽힌다
  ok(lum(hex(V["--tl-me"])!) < 0.9 && contrast(V["--tl-me-ink"], V["--tl-me"]) >= 4.5, `손님 말풍선 ${V["--tl-me"]} / ${V["--tl-me-ink"]}`);
  // 색은 하나 — 회색 · 검정 · 흰색이 아닌 값은 짙은 초록뿐(파랑이 돌아오지 않는다)
  for (const [key, value] of Object.entries(V)) for (const [found] of value.matchAll(/#[0-9a-f]{6}/gi)) { const [r, g, b] = hex(found)!; ok(Math.max(r!, g!, b!) - Math.min(r!, g!, b!) <= 4 || found.toLowerCase() === E.tokens["--ui-accent"], `${key}: ${found} — 색은 ${E.tokens["--ui-accent"]} 하나`); }
  ok(V["--tl-sub"] === E.tokens["--ui-sub"] && V["--tl-chevron"] === E.tokens["--ui-faint"] && V["--tl-tag-ink"] === E.tokens["--ui-accent"] && V["--tl-inset"] === E.tokens["--ui-tint"], "부가 글 · 꺾쇠 · 표 글 · 안쪽 바탕 = 새 모양 표");
  ok(px(V["--tl-price-size"]) > BODY_TEXT, `가격 글은 본문(${BODY_TEXT})보다 커야 해요(${V["--tl-price-size"]})`);
  ok(Number(V["--tl-price-weight"]) >= 700, `가격 굵기 700 이상(${V["--tl-price-weight"]})`);
  ok(px(V["--tl-bubble-card-gap"]) >= 6, `답 글과 카드 사이 6 이상(${V["--tl-bubble-card-gap"]})`);
  for (const key of [...COLOR_KEYS, "--tl-me", "--tl-me-ink", "--tl-card-border", "--tl-composer-border"]) ok(key in D, `어두운 화면 값(toss.varsDark)에 ${key} 가 없어요`);
});

rule("2) 글자 대비 4.5 이상(밝은 화면)", () => {
  const pairs: [string, string, string][] = [
    ["본문 / 카드", "--tl-ink", "--tl-card"], ["본문 / 말풍선", "--tl-ink", "--tl-bubble"], ["부가 글 / 카드", "--tl-sub", "--tl-card"],
    ["지금 할 일 표 글 / 표", "--tl-tag-ink", "--tl-tag-bg"], ["끝남 표 글 / 표", "--tl-tag-quiet-ink", "--tl-tag-quiet-bg"], ["본문 / 바탕", "--tl-ink", "--tl-screen"], ["손님 말", "--tl-me-ink", "--tl-me"],
  ];
  for (const [name, fg, bg] of pairs) { const c = contrast(V[fg], V[bg]); ok(c >= 4.5, `${name}: ${V[fg]} / ${V[bg]} 대비 ${c.toFixed(2)} < 4.5`); }
});

rule("3) 대화 틀이 표를 깔고(어두운 화면 포함) 바탕 · AI 말풍선 · 입력칸이 표 변수를 쓴다", () => {
  const frame = read("app/plan/talk/TalkFrame.tsx");
  ok(/oursScopeCss\("toss"/.test(frame) && /data-look="toss"/.test(frame), "TalkFrame 이 toss 표를 [data-look=toss] 에 깔지 않아요");
  ok(/varsDark/.test(read("lib/look/ours.ts")) && /data-app-theme="dark"/.test(read("lib/look/ours.ts")), "어두운 화면 값(varsDark)을 까는 길이 없어요(lib/look/ours.ts)");
  const fcss = read("app/plan/talk/frame.module.css");
  ok(/\.page \{ --talk-bg: var\(--tl-screen,/.test(fcss), "대화 바탕(--talk-bg)이 --tl-screen 을 쓰지 않아요");
  const tcss = read("app/plan/talk/talk.module.css");
  ok(/background: var\(--tl-bubble,/.test(block(tcss, ".ai")), "AI 말풍선 바탕이 --tl-bubble 을 쓰지 않아요");
  ok(/background: var\(--tl-composer,/.test(block(tcss, ".composer")), "입력칸 바탕이 --tl-composer 를 쓰지 않아요");
  ok(/--tl-bubble-card-gap/.test(tcss), "말풍선–카드 사이 규칙(--tl-bubble-card-gap)이 없어요");
});

/** [파일, 선택자, 꼭 표 변수여야 하는 속성들] — 우리 카드 틀 */
const CARDS: [string, string, string[]][] = [
  ["components/agent-approval-card.module.css", ".card", ["background", "border-radius", "box-shadow", "max-width", "border"]],
  ["components/agent-choice-card.module.css", ".card", ["background", "border-radius", "border"]],
  ["components/agent-browser-card.module.css", ".card", ["background", "border-radius", "border"]],
  ["components/agent-vault-login-card.module.css", ".card", ["background", "border-radius", "box-shadow", "border"]],
  ["components/agent-identity-card.module.css", ".card", ["background", "border-radius", "border"]],
  ["app/plan/talk/talk.module.css", ".card", ["background", "border-radius", "border"]],
  ["components/work-checklist-card.module.css", ".card", ["background", "border-radius", "border"]],
  ["components/talk-compare-card.module.css", ".card", ["background", "border-radius", "max-width", "border"]],
  ["app/plan/talk/artifact-card.module.css", ".card", ["background", "border-radius", "border"]],
  ["app/plan/talk/settings-card.module.css", ".card", ["background", "border-radius", "box-shadow", "border"]],
  ["components/talk-rest-cards.module.css", ".card", ["background", "border-radius", "box-shadow", "border"]],
  ["components/talk-rest-cards.module.css", ".con", ["background", "border-radius", "border"]],
  ["components/talk-rest-cards.module.css", ".sug", ["background", "border-radius", "border"]],
];
const WANT: Record<string, string> = { background: "--tl-card", "border-radius": "--tl-card-radius", "box-shadow": "--tl-card-shadow", border: "--tl-card-border", "max-width": "--tl-card-max" };
rule("4) 우리 카드 틀은 모두 바탕 · 모서리 · 그림자 · 테두리를 표 변수로", () => {
  for (const [file, selector, props] of CARDS) {
    const body = block(read(file), selector);
    ok(body, `${file} 에 ${selector} 가 없어요`);
    for (const prop of props) { const value = decl(body, prop); ok(value.startsWith(`var(${WANT[prop]},`), `${file} ${selector} ${prop}: '${value}' — var(${WANT[prop]}, …) 여야 해요`); }
  }
});

const TAGS: [string, string][] = [
  ["components/card-tag.module.css", ".tag"], ["components/card-tag.module.css", ".tag[data-tone=\"done\"]"], ["app/plan/talk/outbound-card.module.css", ".tag"],
  ["components/work-checklist-card.module.css", ".rowTag"], ["components/work-checklist-card.module.css", ".rowTag[data-quiet]"], ["components/work-checklist-card.module.css", ".countTag"],
  ["components/talk-compare-card.module.css", ".badge"],
];
rule("5) 작은 표는 짙은 초록 한 가지(+ 끝남 회색 글) — 초록 · 살구 · 검정 알약 없음", () => {
  for (const [file, selector] of TAGS) {
    const body = block(read(file), selector);
    ok(body, `${file} 에 ${selector} 가 없어요`);
    for (const prop of ["background", "color"]) {
      const value = decl(body, prop);
      ok(/^var\(--tl-(tag-bg|tag-ink|tag-quiet-bg|tag-quiet-ink|sub),/.test(value) || value === "transparent", `${file} ${selector} ${prop}: '${value}' — 표 변수(--tl-tag-*)여야 해요`);
    }
  }
  for (const file of new Set(TAGS.map(([file]) => file))) {
    const css = read(file);
    ok(!/#e8f5ee|#1f7a4d|#fff4e5|#b25e00/i.test(css), `${file}: 초록 · 살구 표 색이 남아 있어요`);
    // 어두운 화면의 표(.tag · .badge)도 표 변수를 먼저 — 검정/흰 알약(--ui-ink 바탕)이 돌아오지 않게
    for (const m of css.matchAll(/data-app-theme="dark"\)\s*(?:\.tag|\.badge)[^{]*\{([^}]*)\}/g)) ok(/background: var\(--tl-tag-(quiet-)?bg,/.test(m[1]!), `${file}: 어두운 화면 표 바탕이 표 변수가 아니에요 — '${m[1]!.trim()}'`);
  }
  const checklist = read("components/work-checklist-card.tsx");
  ok(!/StatusBadge/.test(checklist), "서류 줄이 앱 공통 상태 배지(초록 · 살구 색조)를 써요 — 파랑 표 + 꺾쇠로");
  ok(/data-row-tag/.test(checklist) && /ChevronRight/.test(checklist), "서류 줄 끝 표(data-row-tag) · 꺾쇠가 없어요");
});

rule("6) 가격 비교 줄 — 큰 굵은 가격(집중 값) · 출처는 후기 수 옆 옅은 줄로 남는다", () => {
  const tsx = read("components/talk-compare-card.tsx");
  const plain = tsx.slice(tsx.indexOf("function PlainRow"), tsx.indexOf("export function TalkCompareCard"));
  ok(plain.length > 50, "사진 없는 가격 줄(PlainRow)이 없어요");
  ok(/role: "price"/.test(plain), "가격이 집중 값 부품(role price)으로 그려지지 않아요");
  ok(/data-talk-compare-source/.test(plain) && /data-talk-compare-reviews/.test(plain), "출처 주소 · 후기 수 줄이 없어요(출처는 남긴다)");
  ok(plain.indexOf("data-talk-compare-reviews") < plain.indexOf("data-talk-compare-source") && /styles\.meta/.test(plain), "출처는 후기 수와 같은 묶음(옆/아래)이어야 해요");
  const css = read("components/talk-compare-card.module.css");
  ok(/font-size: var\(--tl-price-size,/.test(block(css, ".price")) && /var\(--tl-price-weight,/.test(block(css, ".items .price [data-key-value]") /* 집중 값 부품(.key[data-key-value=price] 0,2,0)보다 세야 운영 빌드 CSS 순서와 상관없이 이긴다 */), "가격 글 크기 · 굵기가 표 변수를 쓰지 않아요");
  ok(!/background: #0{6}\b/.test(block(css, ".badge")), "픽 표가 검정 알약이에요");
});

/*
 * 7) 누를 수 있는 칩(보기 칩 · 다음 말 칩 · 다시 하기 — talk.module.css .chip)은 AI 말풍선과 한눈에 다르다(2026-12-13 사장님: "선택해야 하는 대화가 나오면 채팅이랑 선택이랑 색이 달라야 하지 않나? 너무 헷갈리는데").
 *    흰 말풍선 아래 흰 알약이 이어져 AI 말과 누르는 보기가 구별되지 않았다. 칩은 표 변수(--tl-chip-*)만 쓰고, 바탕 · 글자색이 말풍선과 다르며 글자 대비 4.5 이상, 어두운 화면도 같다.
 *    화면 쪽(계산된 색 · 밝은/어두운 화면)은 scripts/ui-rules.d/next-say.mjs ⑧.
 */
const CHIP_KEYS = ["--tl-chip-bg", "--tl-chip-ink", "--tl-chip-press-bg", "--tl-chip-press-ink"];
rule("7) 칩은 AI 답 글과 다른 모양 · 다른 색(테 · 글자) · 표 변수 · 대비 4.5 · 어두운 화면 포함", () => {
  for (const key of CHIP_KEYS) { ok(key in V, `toss.vars 에 ${key} 가 없어요`); ok(key in D, `toss.varsDark 에 ${key} 가 없어요`); }
  ok(hex(V["--tl-chip-bg"]) && hex(V["--tl-bubble"]), "칩 · 말풍선 바탕은 #RRGGBB 로 적어요");
  // 답 글(상자 없음)과 누르는 칩이 바로 구별된다 — 칩에만 3:1 이 넘는 테가 있다(예전에는 옅은 바탕색 차이 1.08 이면 됐다)
  ok(contrast(V["--tl-chip-line"], V["--tl-screen"]) >= 3 && contrast(D["--tl-chip-line"], D["--tl-chip-bg"]) >= 3, `칩 테(${V["--tl-chip-line"]} · ${D["--tl-chip-line"]})가 바탕과 구별되지 않아요`);
  ok(/border: 1px solid var\(--tl-chip-line,/.test(block(read("app/plan/talk/talk.module.css"), ".chip")), ".chip 에 테(--tl-chip-line)가 없어요");
  ok(V["--tl-chip-ink"] !== V["--tl-ink"] && contrast(V["--tl-chip-ink"], V["--tl-ink"]) >= 1.5, `칩 글자색(${V["--tl-chip-ink"]})이 말풍선 글자색(${V["--tl-ink"]})과 같아요`);
  ok(contrast(V["--tl-chip-ink"], V["--tl-chip-bg"]) >= 4.5, `칩 글자 대비 ${contrast(V["--tl-chip-ink"], V["--tl-chip-bg"]).toFixed(2)} < 4.5`);
  ok(contrast(V["--tl-chip-press-ink"], V["--tl-chip-press-bg"]) >= 4.5, `누른 칩 글자 대비 ${contrast(V["--tl-chip-press-ink"], V["--tl-chip-press-bg"]).toFixed(2)} < 4.5`);
  ok(D["--tl-chip-ink"] !== D["--tl-ink"], "어두운 화면에서도 칩 글자가 답 글과 달라야 해요");
  // 칩 색은 밝은 · 어두운 화면 모두 불투명 #RRGGBB — 반투명이면 화면 규칙이 잰 대비와 눈에 보이는 대비가 달라진다(2026-12-13 #894 화면 규칙: 어두운 화면 칩 대비 1.52로 잼)
  for (const key of CHIP_KEYS) ok(hex(D[key]), `어두운 화면 ${key} 는 불투명 #RRGGBB 로(${D[key]})`);
  ok(contrast(D["--tl-chip-ink"], D["--tl-chip-bg"]) >= 4.5, `어두운 화면 칩 글자 대비 ${contrast(D["--tl-chip-ink"], D["--tl-chip-bg"]).toFixed(2)} < 4.5`);
  ok(contrast(D["--tl-chip-press-ink"], D["--tl-chip-press-bg"]) >= 4.5, `어두운 화면 누른 칩 글자 대비 ${contrast(D["--tl-chip-press-ink"], D["--tl-chip-press-bg"]).toFixed(2)} < 4.5`);
  // 소개 화면 휴대폰 속 칩은 늘 밝은 칩 — 말풍선용 '어두운 테마에서 회색으로 되돌리기'(phone-screen .gray)를 칩에 붙이지 않는다(화면 scripts/ui-rules.d/intro-phone-fit.mjs)
  const phone = read("components/intro-site/phone-screen.tsx");
  ok(/className=\{talk\.chip\}/.test(phone) && !/talk\.chip\} \$\{styles\.gray\}|\$\{talk\.chip\} \$\{styles\.gray\}/.test(phone), "소개 휴대폰 칩이 회색 되돌리기(.gray)를 달고 있어요");
  // 화면 규칙 '대화 카드 단추'(⑰)도 칩 색을 이 표에서 읽는다
  ok(/"둘러보기 칩": \(b\) => b\.bg === tlRgb\("--tl-chip-bg"\)/.test(read("scripts/ui-rules-talk-card-parts.mjs")), "화면 규칙 ⑰ 이 칩 색을 --tl-chip-bg 에서 읽지 않아요");
  const tcss = read("app/plan/talk/talk.module.css");
  const chip = block(tcss, ".chip"), press = block(tcss, ".chip:active");
  ok(/^var\(--tl-chip-bg,/.test(decl(chip, "background")) && /^var\(--tl-chip-ink,/.test(decl(chip, "color")), `.chip 바탕 · 글자는 --tl-chip-bg · --tl-chip-ink 만(${decl(chip, "background")} · ${decl(chip, "color")})`);
  ok(/^var\(--tl-chip-press-bg,/.test(decl(press, "background")) && /^var\(--tl-chip-press-ink,/.test(decl(press, "color")), "누른 칩은 --tl-chip-press-* 만");
  ok(!/--tl-bubble/.test(chip), ".chip 이 말풍선 색(--tl-bubble)을 쓰면 안 돼요");
  // 어두운 화면 덮개가 칩 색을 다른 값으로 덮지 않는다(표의 varsDark 가 정한다)
  for (const line of tcss.split("\n").filter((text) => /data-app-theme="dark"/.test(text) && /\.chip\b/.test(text))) ok(!/background:|color:/.test(line.replace(/border-color:[^;]+;/g, "")) || /--tl-chip-/.test(line), `어두운 화면 줄이 칩 색을 덮어요: ${line.slice(0, 120)}`);
});

if (failed) { console.log(`\n${failed}개 규칙 실패`); process.exit(1); }
console.log("\n토스식 2차 규칙 모두 통과");
