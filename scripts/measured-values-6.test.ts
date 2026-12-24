import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 실측 값 맞추기 6 — 14 문서 '실측 없이 정한 값'(Y-) 중 앱 코드(참고 앱 디자인 토큰, lib/talk/app-code-tokens.json) · 캡처 픽셀로 정한 값.
 *   Y-35 · Y-36  둘러보기 칩 · [시작] 글 굵기 500 = typeCapsuleLabel · typeButtonLabel(medium)
 *   Y-34         아래 시트 들어오는 움직임 = sheet-present(아래 360 · 0.48초 cubic-bezier(.22,1,.36,1)) · 막 = dim-fade(0.25초)
 *   Y-03         끊김 띠 → 입력창 10(캡처 12-5-b 26px)
 *   Y-04         길게 누르기 · 첨부 상자 그림자 = shadowMenuPanel(0 2 12 #000 12%)
 *   Y-16 · Y-18 · Y-17  서버 브라우저 카드 타일 모서리 16 = radiusTile · 줄 사이 10 = gapList · 타일 → 글 11(캡처 12-14-a)
 *   Y-21 · Y-22 · Y-61  흐림 .5 = textSecondary(#000 50%)
 *   Y-07 · Y-23 · Y-25 · Y-27  번호 칸 모서리 7 · 칸 → 글 11(캡처 12-14-a) · ✓ 20(캡처 12-1-e)
 *   Y-52         보관함 날짜 라벨 14 · 500(캡처 12-1-d + typeDateLabel) · 회색은 새 모양 --ui-sub(흰 바탕에서 읽힌다)
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
const T = JSON.parse(read("lib/talk/app-code-tokens.json"));
const theme = read("components/workspace-theme.module.css");
function decl(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) if (sel.trim() === selector)
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
}
const WEIGHT: Record<string, string> = { regular: "400", medium: "500", semibold: "600", bold: "700" };
const shadow = (name: string) => { const [s] = T.shadow[name]; const [hex, alpha] = s.color.split("/")[0].split("@"); assert.equal(hex, "#000000"); return `${s.x} ${s.y}px ${s.radius}px rgb(0 0 0 / .${String(alpha).split(".")[1]})`; };

rule("Y-35 · Y-36 둘러보기 칩 · [시작] 글 굵기 = 앱 글꼴 표(medium 500)", () => {
  const css = read("app/plan/explore/explore.module.css");
  assert.equal(decl(css, ".chip")["font-weight"], WEIGHT[T.typography.typeCapsuleLabel.weight]);
  assert.equal(decl(css, ".start")["font-weight"], WEIGHT[T.typography.typeButtonLabel.weight]);
  assert.equal(decl(read("app/plan/talk/talk.module.css"), ".chip")["font-weight"], WEIGHT[T.typography.typeCapsuleLabel.weight], "대화 보기 칩도 같은 칩");
});

rule("Y-34 아래 시트 움직임 = sheet-present · 막 = dim-fade", () => {
  const enter = T.motion["sheet-present"].curves.enter, curve = `${enter.duration}s cubic-bezier(${enter.c1x}, ${enter.c1y}, ${enter.c2x}, ${enter.c2y})`.replace("0.", ".").replace("(0.", "(.").replace(", 0.", ", .");
  const sheet = read("components/talk-sheet.module.css"), explore = read("app/plan/explore/explore.module.css");
  assert.equal(curve, ".48s cubic-bezier(.22, 1, .36, 1)");
  assert.match(decl(sheet, ".sheet").animation, new RegExp(`talk-sheet-up ${curve.replace(/[().]/g, "\\$&")}`));
  assert.match(sheet, new RegExp(`@keyframes talk-sheet-up \\{ from \\{ transform: translateY\\(${T.motion["sheet-present"].scalars.enter_offset}px\\); \\} \\}`));
  assert.match(decl(sheet, ".scrim").animation, new RegExp(`talk-sheet-fade \\.${String(T.motion["dim-fade"].curves.enter.duration).split(".")[1]}s ease-out`));
  assert.match(decl(explore, ".sheet[open]").animation, /explore-sheet-in \.48s cubic-bezier\(\.22, 1, \.36, 1\)/);
  assert.match(explore, /@keyframes explore-sheet-in \{ from \{ transform: translateY\(360px\); \} \}/);
});

rule("Y-03 · Y-04 · Y-06 끊김 띠 → 입력창 10 · 길게 누르기 그림자 = shadowMenu · 첨부 판 = shadowMenuPanel · 안쪽 12 10 · 줄 사이 2", () => {
  const css = read("app/plan/talk/talk.module.css");
  assert.equal(decl(css, ".band").margin, "0 0 10px");
  const want = shadow("shadowMenuPanel");
  assert.equal(want, "0 2px 12px rgb(0 0 0 / .12)");
  assert.equal(decl(css, ".attach")["box-shadow"], want); assert.equal(decl(css, ".attach").padding, "12px 10px"); assert.equal(decl(css, ".attach").gap, "2px");
  assert.equal(shadow("shadowMenu"), "0 2px 6px rgb(0 0 0 / .25)"); assert.equal(decl(css, ".menu")["box-shadow"], shadow("shadowMenu"));
});

rule("Y-16 · Y-17 · Y-18 · Y-21 · Y-61 서버 브라우저 카드 — 타일 r16 · 타일 → 글 11 · 줄 사이 10 · 흐림 .5", () => {
  const css = read("components/agent-browser-card.module.css");
  assert.equal(decl(css, ".tile")["border-radius"], E.card.radius, "타일 모서리 = 새 모양");
  assert.equal(decl(css, ".card").gap, `${T.spacing.gapList}px`);
  assert.equal(decl(css, ".head").gap, "11px");
  assert.equal(decl(css, ".card[data-expired] .thumb").opacity, ".5");
  assert.equal(decl(css, ".card .reopen:disabled").opacity, ".5 !important");
  assert.equal(T.color.textSecondary.split("/")[0], "#000000@0.5");
});

rule("Y-07 · Y-22 · Y-23 · Y-25 · Y-27 선택지 카드 — 번호 칸 r7 · 칸 → 글 11 · 흐림 .5 · ✓ 20", () => {
  const css = read("components/agent-choice-card.module.css"), tsx = read("components/agent-choice-card.tsx");
  assert.equal(decl(css, ".no")["border-radius"], "7px");
  assert.equal(decl(css, ".card .rows button").gap, "11px");
  assert.equal(decl(css, ".card[data-answered] .rows button:not([data-chosen])").opacity, ".5 !important");
  assert.match(tsx, /<Check className=\{styles\.check\} size=\{20\}/);
});

rule("Y-52 보관함 날짜 라벨 14 · 500 · 회색 --ui-sub", () => {
  const day = decl(read("app/plan/files/files.module.css"), ".day");
  assert.equal(day["font-size"], `${T.typography.typeDateLabel.size}px`); assert.equal(day["font-weight"], WEIGHT[T.typography.typeDateLabel.weight]); assert.equal(day.color, "var(--ui-sub)"); assert.ok(theme.includes(`--ui-sub: ${E.tokens["--ui-sub"]};`), "토큰 --ui-sub");
});

rule("Y-40 내 설정 카드 제목 굵기 = typeRowTitle(500)", () => {
  const css = read("app/plan/my/my.module.css"), w = WEIGHT[T.typography.typeRowTitle.weight];
  assert.equal(decl(css, ".usageHead h2")["font-weight"], w); assert.equal(decl(css, ".accountText b")["font-weight"], w); assert.equal(decl(css, ".conn .connHead b")["font-weight"], w);
});

rule("Y-45 · Y-48 사람 탭 — 회색 = --ui-sub · 묶음 고르기 = 둘러보기 칩(32 · 15 · 500)", () => {
  const css = read("app/plan/people/people.module.css");
  assert.equal(decl(css, ".count, .emptyText.emptyText, .sheetNote.sheetNote").color, "var(--ui-sub)");
  const pick = decl(css, ".picks.picks button");
  assert.equal(pick.height, "32px"); assert.equal(pick["font-size"], "15px"); assert.equal(pick["font-weight"], "500"); assert.equal(pick["border-radius"], E.chip.radius);
});

if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
console.log("\nall measured-values-6 rules passed");
