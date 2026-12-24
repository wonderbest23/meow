import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { entry, mv, px } from "../lib/measured/index.mjs";

/*
 * 사람 프로필 · 고치는 시트 · 말해도 되는 범위 단계 화면(app/plan/people/[id])을 사람 탭의 새 모양과 같게 — 사장님 2026-12-17(남은 화면 맞추기).
 * 크기 · 간격은 참고 앱에서 잰 값 그대로(lib/measured/registry.json — scripts/person-profile.test.ts 가 본다). 여기는 색 · 단추 모양만: 값은 lib/look/rest-v2.json(person).
 *   P0 값 표            사람 탭 새 모양(R1 · R2)과 같은 강조색 · 같은 단추 값을 쓴다
 *   P1 프로필           흰 바탕(토큰) · [AI에게 부탁하기] = 그림자 없는 납작한 검정 단추 · 줄 카드 = 가는 선 테두리 · 고정 색 없음
 *   P2 고치는 시트      [저장] = 납작한 검정 단추 · 고른 묶음 = 옅은 기운 + 강조색 글 + 강조색 테 · '완료' = 강조색 글 · 칸은 토큰 바탕
 *   P3 범위 단계        흰 바탕(회색 바탕 위 흰 카드 아님) · 카드 = 가는 선 테두리 · 고른 단계 = 옅은 기운 + 강조색 글 · 라디오 · [이 단계로 고르기] = 검정 채움
 *   P4 점 아이콘        고정 색 없음(화면이 색을 넘기지 않는다)
 *   P5 누르는 자리      단추 · 메뉴 줄 · 칩 · '자세히' 가 누르는 자리 값 이상
 *   P6 어두운 화면      강조 · 채움 값 셋을 덮고, 그 밖의 색은 모두 토큰이라 따로 덮지 않는다
 *   P7 배선 · 글 그대로  누르는 곳 · data-* · 줄 차례가 그대로
 *   P8 실측 표          색 · 단추 모양이 바뀐 줄은 '대입'(잰 값 아님)으로 적혀 있다
 * 실제 화면에서 재는 쪽은 scripts/ui-rules-person-profile.mjs(화면 규칙 ⑱).
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
function decl(css: string, selector: string): Record<string, string> {
  const plain = bare(css).replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of plain.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  }
  if (!hit) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
  return out;
}
const L = JSON.parse(text("lib/look/rest-v2.json")), P = L.person;
const REST = JSON.parse(text("lib/talk/cards-rest-values.json")).person.vars as Record<string, string>;
const DARK = ':global(html[data-app-theme="dark"])';
const FIXED = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\bwhite\b(?!-)/i;
const DIR = "app/plan/people/[id]";
const PROFILE = `${DIR}/profile.module.css`, LEVEL = `${DIR}/level/level.module.css`, DOTS = `${DIR}/dots.module.css`;
const tap = `${L.tap}px`;

/** 납작한 검정 단추 — 검정 채움 · 그 위 글 · 모서리 · 굵게 · 그림자 없음 · 그라데이션 없음 */
function flat(rule: Record<string, string>, what: string) {
  assert.equal(rule.background, L.fill, `${what}: 검정 채움`); assert.equal(rule.color, L.onFill, `${what}: 채움 위 글`);
  assert.equal(rule["border-radius"], L.button.radius, `${what}: 모서리`); assert.equal(rule["font-weight"], P.weight, `${what}: 굵게`);
  assert.ok(!("box-shadow" in rule) || rule["box-shadow"] === L.button.shadow, `${what}: 그림자 없음`);
}
/** 화면 뿌리에 강조 · 채움 값 셋 · 어두운 화면 덮개 */
function tokens(css: string, path: string) {
  const light = decl(css, ".screen"), dark = decl(css, `${DARK} .screen`);
  assert.equal(light["--rest-accent"], L.accentValue, `${path}: 강조색 글 값`); assert.equal(light["--rest-fill"], L.fillValue, `${path}: 채움 값`); assert.equal(light["--rest-on-fill"], L.onFillValue, `${path}: 채움 위 글 값`);
  assert.equal(dark["--rest-accent"], L.accentDark, `${path}: 어두운 화면 강조색 글`); assert.equal(dark["--rest-fill"], L.fillDark, `${path}: 어두운 화면 채움`); assert.equal(dark["--rest-on-fill"], L.onFillDark, `${path}: 어두운 화면 채움 위 글`);
}

rule("P0 값 표 — 사람 탭 새 모양과 같은 강조색 · 같은 단추 값, 크기는 잰 값 그대로라고 적혀 있다", () => {
  assert.match(P._, /크기 · 간격은 참고 앱에서 잰 값 그대로/);
  assert.equal(P.tone, L.people.tone, "사람 탭과 같은 바탕"); assert.equal(P.chip, L.people.chip, "사람 탭과 같은 칩 바탕"); assert.equal(P.weight, L.people.action.weight, "사람 탭 큰 단추와 같은 굵기");
  assert.equal(P.weight, L.flat.weight);
});

rule("P1 프로필 — 흰 바탕 · [AI에게 부탁하기] 는 납작한 검정 단추 · 줄 카드는 가는 선 테두리 · 고정 색 없음", () => {
  const css = text(PROFILE);
  assert.ok(!FIXED.test(bare(css)), `${PROFILE}: 고정 색이 없다`);
  tokens(css, PROFILE);
  const screen = decl(css, ".screen");
  assert.equal(screen.background, L.white); assert.equal(screen.color, P.ink);
  const ask = decl(css, ".ask"); flat(ask, "[AI에게 부탁하기]");
  assert.equal(ask.height, px("doc10/12-4/askButton.height"), "높이는 잰 값 그대로"); assert.equal(ask["font-size"], px("doc10/12-4/askButton.fontSize"));
  assert.equal(decl(css, ".ask:focus-visible").outline, P.focus);
  const card = decl(css, ".card");
  assert.equal(card.border, L.hair, "줄 카드 = 가는 선 테두리"); assert.equal(card.background, L.white); assert.equal(card["border-radius"], JSON.parse(text("lib/look/editorial.json")).card.radius, "모서리 = 새 모양");
  assert.equal(decl(css, ".row + .row::before").background, "var(--ui-hair)", "구분선 = 가는 선 색");
  assert.equal(decl(css, ".row").color, P.ink); assert.equal(decl(css, "a.row:active, button.row:active").background, P.pressed);
  assert.equal(decl(css, "button.row:focus-visible, a.row:focus-visible").outline, P.focus);
  assert.equal(decl(css, ".label").color, P.ink); assert.equal(decl(css, ".value").color, P.value); assert.equal(decl(css, ".chevron").color, P.faint);
  const face = decl(css, ".face");
  assert.equal(face.border, P.face.border); assert.equal(face.background, L.white); assert.equal(face.color, P.face.color);
  assert.equal(decl(css, ".name").color, P.ink); assert.equal(decl(css, ".line").color, P.sub);
  const menu = decl(css, ".menu");
  assert.equal(menu.background, L.white); assert.equal(menu.border, L.hair); assert.equal(menu["box-shadow"], P.menu.shadow);
  assert.equal(decl(css, ".menu button").color, P.menu.color); assert.equal(decl(css, ".menu button[data-danger]").color, P.danger);
  assert.ok(!/background:\s*var\(--ui-ink\)/.test(bare(css)), "글자색(--ui-ink)으로 칠한 채움이 없다 — 채움은 --ui-fill(어두운 화면에서 그 위 글과 함께 바뀐다)");
});

rule("P2 고치는 시트 — [저장] 은 납작한 검정 단추 · 고른 묶음은 옅은 기운 + 강조색 글 + 강조색 테 · '완료' 는 강조색 글", () => {
  const css = text(PROFILE);
  const save = decl(css, ".editSave"); flat(save, "[저장]");
  assert.equal(save.height, "var(--rc-p-save-h)", "높이는 잰 값 그대로"); assert.equal(save["min-width"], "var(--rc-p-save-w)", "너비는 잰 값 그대로");
  assert.equal(decl(css, ".editDanger.editDanger").background, "var(--rc-p-danger)", "차단만 위험 색");
  const chip = decl(css, ".editChip"), on = decl(css, ".editChip[aria-checked=true]");
  assert.equal(chip.background, P.chip); assert.equal(chip.color, P.ink); assert.equal(chip.height, "var(--rc-p-chip-h)");
  assert.equal(on.background, L.tint, "고른 묶음: 옅은 기운"); assert.equal(on.color, L.accent, "고른 묶음: 강조색 글"); assert.equal(on["box-shadow"], L.ring, "고른 묶음: 강조색 테");
  assert.equal(decl(css, ".editChip:focus-visible").outline, P.focus);
  assert.equal(decl(css, ".editDone").color, L.accent, "'완료' = 강조색 글(밝은 화면에서 짙게)");
  const input = decl(css, ".editInput");
  assert.equal(input.background, P.field); assert.equal(input.color, P.ink); assert.equal(input.height, "var(--rc-p-input-h)");
  assert.equal(decl(css, ".editInput:focus-visible")["box-shadow"], L.ring, "칸 초점 = 강조색 테");
  assert.equal(decl(css, ".editNote").background, P.field);
  assert.equal(decl(css, ".editTitle").color, P.ink); assert.equal(decl(css, ".editGroupTitle").color, P.ink);
  assert.equal(decl(css, ".editLine").color, P.sub); assert.equal(decl(css, ".editCancel").color, P.sub);
  // 색은 토큰 — 표의 색 변수 가운데 화면이 쓰는 것은 어느 테마에서나 같은 둘(자리글 · 위험 색)뿐
  const colorVars = [...new Set([...bare(css).matchAll(/var\((--rc-p-[a-z-]+)\)/g)].map((m) => m[1]).filter((name) => /^(#|rgb)/.test(REST[name] ?? "")))].sort();
  assert.deepEqual(colorVars, ["--rc-p-danger", "--rc-p-hint"], "밝은 화면 고정 색 변수를 바탕 · 글자에 쓰지 않는다");
});

rule("P3 범위 단계 — 흰 바탕 · 카드는 가는 선 테두리 · 고른 단계는 옅은 기운 + 강조색 글 · 라디오 · [이 단계로 고르기] 는 검정 채움", () => {
  const css = text(LEVEL), view = text(`${DIR}/level/PersonLevel.tsx`);
  assert.ok(!FIXED.test(bare(css)), `${LEVEL}: 고정 색이 없다`);
  tokens(css, LEVEL);
  assert.equal([...view.matchAll(new RegExp(`data-tone="${P.tone}"`, "g"))].length, [...view.matchAll(/data-tone=/g)].length, "두 틀(들어가는 동안 · 진짜 화면) 모두 흰 바탕");
  assert.ok(!/"gray"/.test(code(view)), "회색 바탕이 남지 않았다");
  assert.equal([...view.matchAll(/className=\{`\$\{my\.sub\} \$\{styles\.screen\}`\}/g)].length, [...view.matchAll(/data-tone=/g)].length, "틀에 이 화면의 강조 · 채움 값");
  const card = decl(css, ".card");
  assert.equal(card.border, L.hair, "카드 = 가는 선 테두리"); assert.equal(card.background, L.white); assert.equal(card["border-radius"], JSON.parse(text("lib/look/editorial.json")).card.radius, "모서리 = 새 모양");
  const row = decl(css, ".row[aria-checked=true]");
  assert.equal(row.background, L.tint, "고른 단계: 옅은 기운"); assert.equal(row["box-shadow"], L.ring, "고른 단계: 강조색 테");
  assert.equal(decl(css, ".row[aria-checked=true] .name").color, L.accent, "고른 단계: 강조색 글");
  assert.equal(decl(css, ".row")["border-radius"], P.rowRadius);
  const radio = decl(css, ".radio"), on = decl(css, ".row[aria-checked=true] .radio");
  assert.equal(radio.border, P.radio); assert.equal(radio.background, L.white); assert.equal(radio.color, L.onFill);
  assert.equal(on.background, L.fill, "고른 라디오 = 검정 채움"); assert.equal(on["border-color"], L.fill);
  assert.equal(decl(css, ".row:focus-visible").outline, P.focus);
  assert.equal(decl(css, ".title").color, P.ink); assert.equal(decl(css, ".name").color, P.ink);
  for (const selector of [".desc", ".sub", ".more", ".exampleLabel"]) assert.equal(decl(css, selector).color, P.sub, selector);
  assert.equal(decl(css, ".sheetDesc").color, P.body); assert.equal(decl(css, ".step:disabled").color, P.faint);
  const box = decl(css, ".examples");
  assert.equal(box.border, L.hair, "예시 상자 = 가는 선 테두리"); assert.equal(box.background, L.white);
  assert.equal(decl(css, ".bubble[data-side=them]").background, P.bubble); assert.equal(decl(css, ".bubble[data-side=mine]").background, L.tint, "내 AI 말풍선 = 옅은 기운");
  assert.equal(decl(css, ".mini").background, P.chip);
  const pick = decl(css, ".pick"); flat(pick, "[이 단계로 고르기]");
  assert.equal(pick.height, px("doc10/12-4/chooseButton.height"), "높이는 잰 값 그대로");
  assert.equal(decl(css, ".pick:focus-visible").outline, P.focus);
  assert.ok(!/background:\s*var\(--ui-ink\)/.test(bare(css)), "글자색(--ui-ink)으로 칠한 채움이 없다 — 채움은 --ui-fill(어두운 화면에서 그 위 글과 함께 바뀐다)");
});

rule("P4 점 아이콘 — 고정 색 없음 · 화면이 색을 넘기지 않는다", () => {
  const css = text(DOTS), part = code(text(`${DIR}/PersonDots.tsx`));
  assert.ok(!FIXED.test(bare(css)), `${DOTS}: 고정 색이 없다`);
  assert.equal(decl(css, ".dots span").background, P.dotOff); assert.equal(decl(css, ".dots span[data-on]").background, P.dotOn);
  for (const path of [`${DIR}/PersonDots.tsx`, `${DIR}/PersonProfile.tsx`, `${DIR}/PersonEdit.tsx`, `${DIR}/level/PersonLevel.tsx`]) assert.ok(!/#[0-9a-f]{3,8}\b/i.test(code(text(path))), `${path}: 화면 코드에 고정 색이 없다`);
  assert.match(part, /"--dots-size": `\$\{size\}px`/, "크기만 놓이는 자리가 정한다");
  assert.match(part, /data-person-dots=\{on\}/);
});

rule("P5 누르는 자리 — 단추 · 메뉴 줄 · 칩 · '자세히' 가 누르는 자리 값 이상", () => {
  const profile = text(PROFILE), level = text(LEVEL);
  for (const id of ["doc10/12-4/askButton.height", "doc10/12-4/chooseButton.height", "doc10/12-4/row.height", "doc10/12-4/headerButton.size"]) assert.ok(Number(mv(id)) >= L.tap, id);
  assert.ok(parseFloat(REST["--rc-p-save-h"]) >= L.tap && parseFloat(REST["--rc-p-input-h"]) >= L.tap, "[저장] · [취소] · 칸");
  assert.equal(decl(profile, ".menu button")["min-height"], tap, "메뉴 줄");
  assert.equal(decl(profile, ".editChip").position, "relative");
  assert.equal(decl(profile, ".editChip::after").inset, `-${P.reach}px 0`, "칩은 보이는 크기(잰 값) 그대로 두고 누르는 자리만 넓힌다");
  assert.ok(parseFloat(REST["--rc-p-chip-h"]) + P.reach * 2 >= L.tap, "칩 누르는 자리");
  assert.equal(decl(level, ".more")["min-height"], tap, "'자세히'"); assert.equal(decl(level, ".more")["min-width"], tap);
  assert.equal(decl(level, ".step").width, tap); assert.equal(decl(level, ".step").height, tap);
});

rule("P6 어두운 화면 — 강조 · 채움 값 셋만 덮는다(그 밖의 색은 모두 토큰)", () => {
  for (const path of [PROFILE, LEVEL]) {
    const dark = [...bare(text(path)).matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)].filter(([, selector]) => selector.includes("data-app-theme"));
    assert.deepEqual(dark.map(([, selector]) => selector.trim()), [`${DARK} .screen`], `${path}: 어두운 화면 덮개는 강조 · 채움 값 하나`);
    assert.ok(!/--ui-ink\b[^;]*;\s*color: var\(--ui-on-ink\)/.test(dark[0][2]), `${path}: 글자색으로 칠한 단추를 다시 만들지 않는다`);
  }
  assert.ok(!bare(text(DOTS)).includes("data-app-theme"), "점 아이콘은 토큰만");
});

rule("P7 배선 · 글 그대로 — 누르는 곳 · data-* · 줄 차례", () => {
  const profile = code(text(`${DIR}/PersonProfile.tsx`)), edit = code(text(`${DIR}/PersonEdit.tsx`)), level = code(text(`${DIR}/level/PersonLevel.tsx`));
  assert.match(profile, /<main className=\{styles\.screen\} data-person-profile=\{person\.id\} data-screen-bg="white">/);
  assert.match(profile, /<Link href=\{personAskHref\(person\.id\)\} className=\{styles\.ask\} data-person-ask="">AI에게 부탁하기<\/Link>/);
  assert.deepEqual([...profile.matchAll(/data-person-row="([a-z]+)"/g)].map((m) => m[1]), ["relation", "level", "group", "note"]);
  assert.deepEqual([...profile.matchAll(/data-person-(rename|block|remove)=""/g)].map((m) => m[1]), ["rename", "block", "remove"]);
  assert.match(profile, /<PersonDots on=\{level\.dots\} size=\{8\} \/>\{level\.name\}/);
  assert.match(edit, /<button type="submit" className=\{what === "block" \? `\$\{styles\.editSave\} \$\{styles\.editDanger\}` : styles\.editSave\} disabled=\{!ok\} data-person-edit-save="">/);
  assert.match(edit, /className=\{styles\.editChip\} role="radio" aria-checked=\{group === item\.id\} onClick=\{\(\) => setGroup\(item\.id\)\} data-person-edit-group=\{item\.id\}/);
  assert.match(edit, /style=\{restVars\("person"\)\}/, "크기 값은 그대로 표에서");
  assert.match(level, /data-person-level=\{person\.id\} data-screen-bg="white">/);
  assert.match(level, /role="radio" aria-checked=\{chosen === level\.level\} tabIndex=\{chosen === level\.level \? 0 : -1\}/);
  assert.match(level, /<button type="button" className=\{styles\.pick\} onClick=\{\(\) => \{ choose\(shown\); setShown\(null\); \}\} data-person-level-pick="">이 단계로 고르기<\/button>/);
  assert.match(level, /<PersonDots on=\{level\.dots\} size=\{10\} \/>/); assert.match(level, /<PersonDots on=\{detail\.dots\} size=\{12\} \/>/);
});

rule("P8 실측 표 — 색 · 단추 모양이 바뀐 줄은 '대입'(잰 값 아님)", () => {
  const changed = [
    "doc10/12-4/askButton.background", "doc10/12-4/card.background", "doc10/12-4/rowDivider.color", "doc10/12-4/personProfileScreen.background", "doc10/12-4/levelRadio.selected",
    "doc10/12-4/exampleBox.background", "doc10/12-4/exampleBubbleOther.background", "doc10/12-4/exampleBubbleMine.background", "doc10/12-4/chooseButton.background", "doc10/12-16/done.color", "doc10/12-16/noteBox.background",
    "cards/person.vars.--rc-p-save-bg", "cards/person.vars.--rc-p-done-color", "cards/person.vars.--rc-p-chip-on-bg", "cards/person.vars.--rc-p-chip-on-fg", "cards/person.vars.--rc-p-chip-off-bg", "cards/person.vars.--rc-p-note-bg",
  ];
  for (const id of changed) {
    const row = entry(id) as { origin?: string; unmeasured?: boolean; source: { note?: string } };
    assert.equal(row.origin, "대입", `${id}: 잰 값이 아니다`); assert.equal(row.unmeasured, true, id);
    assert.match(row.source.note ?? "", /^대입: .*\(사장님 2026-12-17 남은 화면 맞추기\)/, `${id}: 까닭`);
  }
  // 표에 남은 '대입' 값끼리는 같은 색이 같은 값이다(2026-12-25 새 모양부터 화면 색은 lib/look/editorial.json 이 이긴다 — 이 표는 고치지 않는다)
  const same = (ids: string[]) => new Set(ids.map((id) => String(mv(id)).toUpperCase())).size;
  assert.equal(same(["doc10/12-4/askButton.background", "doc10/12-4/chooseButton.background", "doc10/12-4/levelRadio.selected", "cards/person.vars.--rc-p-save-bg", "cards/person.vars.--rc-p-done-color", "cards/person.vars.--rc-p-chip-on-fg"]), 1, "파랑은 하나");
  assert.equal(same(["doc10/12-4/exampleBubbleMine.background", "cards/person.vars.--rc-p-chip-on-bg"]), 1, "옅은 기운은 하나");
  // 크기 · 간격은 잰 값 그대로
  for (const id of ["doc10/12-4/askButton.height", "doc10/12-4/card.radius", "doc10/12-4/row.height", "doc10/12-4/levelCard.radius", "doc10/12-4/chooseButton.height", "cards/person.vars.--rc-p-save-h", "cards/person.vars.--rc-p-chip-h"]) assert.notEqual((entry(id) as { origin?: string }).origin, "대입", `${id}: 크기는 잰 값`);
});

if (failed) { console.log(`\nrule-person-v2: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-person-v2: ok");
