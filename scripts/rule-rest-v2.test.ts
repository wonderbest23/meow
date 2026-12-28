import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ko } from "../lib/i18n/messages/ko";
import { en } from "../lib/i18n/messages/en";
import { ja } from "../lib/i18n/messages/ja";
import { zh } from "../lib/i18n/messages/zh";
import { vi } from "../lib/i18n/messages/vi";

/*
 * 남은 화면 맞추기(사장님 2026-12-17) — 2차 시안 · 탭 화면과 어긋나 있던 화면을 같은 색 체계로. 값은 우리가 정한 값(lib/look/rest-v2.json), 참고 앱 실측이 아니다.
 *   색 · 모서리 · 채운 단추는 2026-12-25 새 모양(lib/look/editorial.json) — R0 이 두 표가 같은 값인지 본다.
 *   R1 사람 탭 아이디어   갈래 = 글자 탭(굵게 + 밑줄) · 시트 안 고른 칩 = 검정 · [해 보기] = 가는 테 네모 · 큰 단추 = 납작한 검정 단추 · 아이디어 = 가는 선으로 나눈 줄(상자 없음) · 고정 색 없음
 *   R2 사람 탭 나머지     사람 추가 시트([추가] · 묶음 고르기) · 친구 칸(강한 단추 · 고른 단계) · 친구 요청 화면 · 업무 가르치기 · 일 지도 — 채운 단추는 채움 토큰(--ui-fill) 하나 · 흰 바탕 · 선으로 나눈 구역(틀 안 화면이라 테두리 판 없음)
 *   R3 사업 작업실        번짐(그라데이션) 판을 쓰지 않는다 · 흰 바탕 · 휴대폰 머리 제목 = 하위 화면 머리줄 값 · 주 단추 납작한 검정(대화 칸 배선은 그대로)
 *   R4 제안서 편집        안내 띠 = 옅은 기운 줄 · 흰 바탕(편집 기능 · 문구 그대로)
 *   R5 2단계 코드         흰 바탕(토큰) · 머리 제목 = 하위 화면 머리줄 값 · 제목 굵게 · [인증] = 공통 단추 주 종류 · 고정 색 없음
 *   R6 손님 홈페이지 없음  흰 바탕 · [오늘창업 홈으로] = 공통 단추 주 종류 · 같은 글 · 같은 주소
 *   R7 초대 코드          흰 바탕 · 한 줄 = 머리줄 값 · [들어가기] = 공통 단추 주 종류
 *   R8 공통 단추          큰 단추의 모서리 · 높이 = 이 표
 *   R9 틀 밖 주 단추      그림자 없는 납작한 검정 · 어두운 화면에서는 채움이 밝아지고 글은 짙어진다
 * 실제 화면에서 재는 쪽은 scripts/ui-rules.d/people-ideas.mjs · people-friends.mjs · staff-learn.mjs · staff-map.mjs.
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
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
const L = JSON.parse(text("lib/look/rest-v2.json"));
const SUB = JSON.parse(text("lib/look/sub-v2-my.json")), TABS = JSON.parse(text("lib/look/tabs-look.json"));
/** 2026-12-25 새 모양 — 색 · 모서리 · 채운 단추는 이 표가 정본 */
const E = JSON.parse(text("lib/look/editorial.json"));
const DARK = ':global(html[data-app-theme="dark"])';
const FIXED = /#[0-9a-f]{3,8}\b|rgba?\(|\bwhite\b(?!-)/i;
/** 납작한 채운 단추 — 검정 채움 · 그 위 글 · 모서리 · 그림자 없음 · 그라데이션 없음 */
function flat(rule: Record<string, string>, what: string, radius: string = L.button.radius) {
  assert.equal(rule.background, L.fill, `${what}: 검정 채움`); assert.equal(rule.color, L.onFill, `${what}: 채움 위 글`);
  assert.equal(rule["border-radius"], radius, `${what}: 모서리`);
  assert.ok(!("box-shadow" in rule) || rule["box-shadow"] === L.button.shadow, `${what}: 그림자 없음`);
}
/** 고른 것 = 옅은 기운 + 강조색 글 + 강조색 테 */
function picked(rule: Record<string, string>, what: string) {
  assert.equal(rule.background, L.tint, `${what}: 옅은 기운`); assert.equal(rule.color, L.accent, `${what}: 강조색 글`); assert.equal(rule["box-shadow"], L.ring, `${what}: 강조색 테`);
}
/** 화면 뿌리에 강조 · 채움 · 채움 위 글 값 셋 · 어두운 화면 덮개 */
function tokens(css: string, selector: string, path: string) {
  const light = decl(css, selector), dark = decl(css, `${DARK} ${selector.includes(",") ? `:is(${selector})` : selector}`);
  assert.equal(light["--rest-accent"], L.accentValue, `${path}: 강조색 글 값`); assert.equal(light["--rest-fill"], L.fillValue, `${path}: 채움 값`); assert.equal(light["--rest-on-fill"], L.onFillValue, `${path}: 채움 위 글 값`);
  assert.equal(dark["--rest-accent"], L.accentDark, `${path}: 어두운 화면 강조색 글`); assert.equal(dark["--rest-fill"], L.fillDark, `${path}: 어두운 화면 채움`); assert.equal(dark["--rest-on-fill"], L.onFillDark, `${path}: 어두운 화면 채움 위 글`);
}

rule("R0 값 표 — 우리가 정한 값이라고 적혀 있고 2차 시안 · 탭 화면과 같은 색 체계", () => {
  assert.match(L._, /사장님 2026-12-17\(남은 화면 맞추기\)이 정한 우리 값이다\. 참고 앱을 잰 값이 아니다/);
  assert.equal(L.tint, SUB.tint); assert.equal(L.tint, TABS.tint); assert.equal(L.accentValue, SUB.accentValue); assert.equal(L.fillValue, TABS.fillValue); assert.equal(L.hair, SUB.hair); assert.equal(L.tap, SUB.tap);
  // 2026-12-25 새 모양 — 채움 · 채움 위 글 · 모서리는 새 모양 표와 같다(두 테마 모두 채움이 바뀌면 그 위 글도 같이 바뀌는 토큰)
  for (const key of ["fillValue", "fillDark"]) assert.equal(L[key], E.button.fill, `${key} = 새 모양 채움`);
  for (const key of ["onFill", "onFillValue", "onFillDark"]) assert.equal(L[key], E.button.onFill, `${key} = 새 모양 채움 위 글`);
  for (const [key, value] of [["fill", E.button.fill], ["fillDark", E.button.fill], ["onFill", E.button.onFill], ["onFillDark", E.button.onFill]] as const) assert.equal(L.flat[key], value, `flat.${key} = 새 모양`);
  assert.equal(L.button.radius, E.button.radius); assert.equal(L.button.shadow, E.button.shadow); assert.equal(L.people.frame.radius, E.button.radius); assert.equal(L.hair, E.row.line);
  const my = text("app/plan/my/my.module.css"), sub = decl(my, ".sub"), head = decl(my, ".subHead"), title = decl(my, ".subTitle");
  assert.ok(sub.padding.startsWith(`${L.head.top} `), "머리줄 위 = 하위 화면 틀"); assert.equal(head["min-height"], L.head.minHeight);
  assert.equal(title["font-size"], L.head.title); assert.equal(title["font-weight"], L.head.weight); assert.equal(title["line-height"], L.head.lineHeight); assert.equal(title["text-align"], "center");
});

rule("R1 사람 탭 아이디어 — 갈래 글자 탭 · 고른 칩 검정 · [해 보기](가는 테 네모) · 큰 단추 검정 · 아이디어는 선으로 나눈 줄 · 고정 색 없음", () => {
  const path = "app/plan/people/people-ideas.module.css", css = text(path), P = L.people;
  assert.ok(!FIXED.test(bare(css)), `${path}: 고정 색이 없다`);
  tokens(css, ".wrap, .first", path);
  assert.equal(decl(css, ".chip").background, P.chip);
  // 시트 안 고른 칩 = 검정 채움(테 · 그림자 없음). 목록 위 갈래는 글자 탭 — 고른 것은 굵게 + 강조색 밑줄(E.tab), 누르는 자리 44
  const on = decl(css, '.chip[aria-pressed="true"]');
  assert.equal(on.background, P.chipOn.background, "고른 칩: 검정"); assert.equal(on.color, P.chipOn.color, "고른 칩: 흰 글"); assert.equal(on["box-shadow"], P.chipOn.shadow, "고른 칩: 테 없음");
  assert.equal(decl(css, ".chip")["border-radius"], E.chip.radius, "칩 모서리");
  const tab = decl(css, ".wrap > .chips > .chip"), tabOn = decl(css, '.wrap > .chips > .chip[aria-pressed="true"]');
  assert.equal(tab.background, P.tab.background); assert.equal(tab.color, P.tab.off); assert.equal(tab["min-height"], E.tab.tap); assert.ok(parseFloat(E.tab.tap) >= L.tap, "갈래: 누르는 자리");
  assert.equal(tabOn.background, P.tab.background, "고른 갈래: 바탕 없음"); assert.equal(tabOn["box-shadow"], "none", "고른 갈래: 테 없음"); assert.equal(tabOn.color, P.tab.on); assert.equal(tabOn["font-weight"], P.tab.weight, "고른 갈래: 굵게");
  assert.equal(tabOn["text-decoration"], "underline", "고른 갈래: 밑줄"); assert.equal(tabOn["text-decoration-color"], E.tab.decoration); assert.equal(tabOn["text-decoration-thickness"], E.tab.decorationSize);
  assert.equal(decl(css, ".soft").background, "transparent");
  assert.ok(!/\.soft\[aria-pressed/.test(bare(css)), "옅은 칩도 고르면 다른 칩과 같다(따로 덮지 않는다)");
  // [해 보기]는 채운 단추가 아니라 조용한 단추(2026-12-20) — 2026-12-25 새 모양부터 가는 테 네모 + 검정 글(테 E.button.outline · 나머지 P.open)
  const open = decl(css, ".open");
  assert.equal(open.background, P.open.background, "[해 보기]: 바탕 없음"); assert.equal(open.color, P.open.color, "[해 보기]: 검정 글"); assert.equal(open.border, E.button.outline, "[해 보기]: 가는 테"); assert.equal(open["border-radius"], L.button.radius, "[해 보기]: 모서리");
  assert.ok(!("box-shadow" in open), "[해 보기]: 그림자 없음"); assert.notEqual(open.background, on.background, "[해 보기]: 고른 칩과 구별"); assert.notEqual(open.background, L.fill, "[해 보기]: 채운 단추가 아니다");
  assert.equal(open["min-height"], P.open.minHeight); assert.ok(parseFloat(P.open.minHeight) >= L.tap, "[해 보기]: 누르는 자리"); assert.equal(open["font-size"], P.open.size); assert.equal(open["font-weight"], P.open.weight);
  const action = decl(css, ".action"); flat(action, "큰 단추");
  assert.equal(action["min-height"], L.button.large); assert.equal(action["font-size"], P.action.size); assert.equal(action["font-weight"], P.action.weight);
  const second = decl(css, ".second");
  assert.equal(second.background, P.second); assert.equal(second.border, E.button.outline, "둘째 단추: 가는 테"); assert.equal(second.color, P.open.color); assert.equal(second["border-radius"], L.button.radius); assert.equal(second["min-height"], L.button.large);
  const idea = decl(css, ".idea");
  assert.equal(idea["border-bottom"], E.row.line, "아이디어: 아래 가는 선"); assert.equal(idea.background, P.card.background); for (const box of ["border", "border-radius", "box-shadow"]) assert.ok(!(box in idea), `아이디어는 상자가 아니다(${box} 없음)`);
  const row = decl(css, ".row"); assert.equal(row.background, P.row); assert.equal(row["border-bottom"], E.row.line, "시트 줄: 아래 가는 선"); assert.equal(row["border-radius"], "0");
  const message = decl(css, ".message"); assert.equal(message["border-block"], E.row.line, "보내는 글: 위아래 가는 선"); assert.ok(!("background" in message) && !("border-radius" in message), "보내는 글은 상자가 아니다");
  assert.equal(decl(css, ".dock").background, L.white);
  for (const selector of [".open:focus-visible", ".action:focus-visible", ".chip:focus-visible"]) assert.match(decl(css, selector).outline, /var\(--app-focus-ring\)/, selector);
  assert.ok(parseFloat(L.button.large) >= L.tap && parseFloat(L.button.small) + 1 >= L.tap, "누르는 자리");
  // 배선 · 표시는 그대로
  const view = text("app/plan/people/PeopleIdeas.tsx");
  assert.match(view, /<button type="button" className=\{styles\.open\} onClick=\{\(\) => onOpen\(idea\)\} data-people-idea-open=\{idea\.id\}>\{IDEAS_TEXT\.open\}<\/button>/);
  assert.match(view, /<Link href=\{href\} className=\{styles\.action\} data-people-idea-action="">\{ideaActionLabel\(idea\)\}<\/Link>/);
  assert.equal(text("app/plan/people/PeopleHead.tsx").match(/tone: "(\w+)"/)?.[1], P.tone, "사람 탭 바탕 = 다른 탭과 같은 흰 바탕");
});

rule("R2 사람 탭 나머지 — 사람 추가 시트 · 친구 칸 · 친구 요청 · 업무 가르치기 · 일 지도의 채운 단추는 채움 토큰 하나 · 회색 바탕 위 흰 카드가 없다", () => {
  const people = text("app/plan/people/people.module.css"), friends = text("app/plan/people/friends.module.css"), P = L.people;
  tokens(people, ".form, .submit", "people.module.css");
  const submit = decl(people, ".submit"); flat(submit, "[추가]"); assert.equal(submit["min-height"], L.button.large);
  // 고른 묶음 = 고른 칩과 같은 검정(2026-12-25 새 모양) — 두 테마 모두 토큰
  for (const where of ["", ':global(html[data-app-theme="dark"]) ']) { const pick = decl(people, `${where}.picks.picks button[aria-pressed="true"]`); assert.equal(pick.background, P.chipOn.background, "고른 묶음: 검정"); assert.equal(pick.color, P.chipOn.color, "고른 묶음: 그 위 글"); assert.equal(pick["box-shadow"] ?? "none", P.chipOn.shadow, "고른 묶음: 테 없음"); }
  for (const [, selector, inner] of bare(people).matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) if (/\.submit|aria-pressed/.test(selector)) assert.ok(!FIXED.test(inner) && (/aria-pressed="true"/.test(selector) || !/background:\s*var\(--ui-ink\)/.test(inner)), `채움 토큰(--ui-fill)이 아닌 글자색 채움 · 고정 색이 남았다(고른 묶음만 위에서 값으로 못 박은 검정): ${selector.trim()}`);
  const add = decl(people, ".screen[data-friend-add] .card");
  assert.equal(add.background, TABS.flat.background, "친구 요청 화면: 흰 바탕 위 흰 카드가 아니다"); assert.equal(add["border-radius"], TABS.flat.radius); assert.equal(add["border-top"], "0");
  tokens(friends, ".pill, .level, .addCard", "friends.module.css");
  const strong = decl(friends, ".pill[data-strong]"); assert.equal(strong.background, L.fill); assert.equal(strong.color, L.onFill);
  picked(decl(friends, '.level[aria-checked="true"]'), "고른 단계");
  assert.ok(!/background:\s*var\(--ui-ink\)/.test(bare(friends)), "friends.module.css: 글자색(--ui-ink)으로 칠한 채움이 없다 — 채움은 --ui-fill(어두운 화면에서 글과 함께 바뀐다)");
  assert.ok(!FIXED.test(bare(friends)), "friends.module.css: 고정 색이 없다");
  for (const path of ["app/plan/people/add/AddFriend.tsx", "app/plan/people/add/loading.tsx"]) assert.match(text(path), new RegExp(`current="people" tone="${P.tone}" side=\\{16\\}`), `${path}: 흰 바탕`);
  assert.match(text("app/plan/people/add/AddFriend.tsx"), /<button type="submit" className=\{styles\.submit\} disabled=\{busy \|\| !name\.trim\(\)\} data-friend-add-send="">\{FRIENDS_TEXT\.addSend\}<\/button>/);

  for (const [path, files] of [
    ["app/plan/people/learn/learn.module.css", ["app/plan/people/learn/Learn.tsx", "app/plan/people/learn/loading.tsx", "app/plan/people/learn/[id]/LearnItem.tsx", "app/plan/people/learn/[id]/loading.tsx"]],
    ["app/plan/people/work-map/work-map.module.css", ["app/plan/people/work-map/WorkMap.tsx", "app/plan/people/work-map/loading.tsx"]],
  ] as const) {
    const css = text(path);
    assert.ok(!FIXED.test(bare(css)), `${path}: 고정 색이 없다`);
    tokens(css, ".screen", path);
    const layer = decl(css, ".layer");
    assert.equal(layer["border-top"], L.hair, `${path}: 구역은 위 가는 선으로 나눈다`); assert.ok(!("border" in layer), `${path}: 테두리 판 없음`); assert.equal(layer["border-radius"], TABS.flat.radius); assert.equal(layer.background, TABS.flat.background); assert.equal(layer.padding, P.frame.layerPadding);
    flat(decl(css, ".screen .press"), `${path} 주 단추`, P.frame.radius);
    const off = decl(css, ".screen .press:disabled"); assert.equal(off.background, P.chip, "못 누를 때는 칩 바탕"); assert.equal(off.color, "var(--ui-sub)");
    for (const file of files) { const source = text(file); assert.ok(source.includes(`tone="${P.tone}"`), `${file}: 흰 바탕`); assert.ok(!source.includes('tone="gray"'), `${file}: 회색 바탕이 남았다`); }
  }
  for (const file of ["app/plan/people/learn/Learn.tsx", "app/plan/people/learn/[id]/LearnItem.tsx", "app/plan/people/work-map/WorkMap.tsx"])
    assert.ok(text(file).includes("className={`${explore.sheetStart} ${styles.press}`}"), `${file}: 주 단추는 같은 부품 + 이 화면의 채움 덮개`);
});

rule("R3 사업 작업실 — 번짐 판 없음 · 흰 바탕 · 휴대폰 머리 제목 = 하위 화면 머리줄 값 · 주 단추 납작한 검정", () => {
  const css = text("app/plan/studio/Studio.module.css"), view = text("app/plan/studio/Studio.tsx");
  assert.ok(!/gradient\(/.test(bare(css)), "작업실 CSS 에 번짐(그라데이션)이 없다");
  assert.match(view, /showRail=\{false\} bare=\{wide && !focus\} rail=\{wide && focus \? focusRail : undefined\}/, "번짐 판(hero)을 켜지 않는다");
  assert.ok(!/<BusinessAppChrome[^>]*\shero[\s>]/.test(view) && !/<BusinessAppChrome[^>]*\shero[\s>]/.test(text("app/plan/studio/loading.tsx")), "틀에 hero 를 넘기지 않는다");
  tokens(css, ".page", "Studio.module.css");
  const head = decl(css, ".mHead");
  assert.equal(head.background, L.white); assert.equal(head["min-height"], L.head.minHeight); assert.ok(head.padding.startsWith(`calc(${L.head.top} + env(safe-area-inset-top))`), "머리줄 위 = 하위 화면 틀");
  const name = decl(css, ".namePill");
  assert.equal(name["font-size"], L.studio.title); assert.equal(parseFloat(L.studio.title) * 16, parseFloat(L.head.title), "rem 으로 적은 같은 크기"); assert.equal(name["font-weight"], L.head.weight); assert.equal(name["line-height"], L.head.lineHeight);
  assert.equal(name.background, "transparent", "제목은 알약 판이 아니라 글"); assert.ok(!("box-shadow" in name), "제목에 테 · 그림자 없음"); assert.equal(name["min-height"], L.head.minHeight);
  assert.equal(decl(css, ".mHead > div")["justify-content"], "center", "제목은 가운데");
  assert.equal(decl(css, ".studio[data-focus], .studio[data-focus] .chatCol, .mHead[data-focus]").background, L.white, "한 칸 대화도 흰 바탕");
  const primary = decl(css, ".primary44"); flat(primary, "미리보기 머리 주 단추");
  assert.equal(primary["min-height"], L.head.minHeight); assert.equal(primary["font-weight"], L.studio.primaryWeight);
  assert.ok(!/--app-cta/.test(bare(css)), "그라데이션 단추 값(--app-cta)을 쓰지 않는다");
  // 휴대폰 바탕(대화 칸 · 미리보기 칸)
  assert.match(bare(css), /@media \(max-width:1023px\) \{[^@]*\.chatCol \{ background:var\(--ui-card\); \}/, "휴대폰 대화 칸 바탕 = 흰색");
  // 대화 칸 배선 · 머리 표시는 그대로
  assert.match(view, /topBar=\{menu => \(wide \? pcBar\(menu\) : mobileHead\)\}/);
  assert.match(view, /<button type="button" className=\{headPrimary\} onClick=\{\(\) => sendStudioCommand\(primary\.command\)\}>\{panePrimary\[rightTab\]\?\.label \?\? primary\.label\}<\/button>/);
  // 2026-12-28 — 칸이 이름과 채움을 정한다(다시 공개 · 새 버전 공개). 모양은 여전히 .primary44, 칸에 다른 채운 단추가 있을 때만 테만
  assert.match(view, /const headPrimary = panePrimary\[rightTab\]\?\.quiet \? `\$\{styles\.primary44\} \$\{styles\.quiet44\}` : styles\.primary44;/);
  assert.equal(decl(css, ".quiet44, .quiet44:hover:not(:disabled)").background, "var(--app-surface)");
  assert.match(view, /label=\{<><h1 className=\{styles\.bizTitle\}>\{businessTitle\}<\/h1><ChevronDown aria-hidden="true" \/><\/>\}/);
});

rule("R4 제안서 편집 — 안내 띠는 옅은 기운 줄 · 흰 바탕", () => {
  const css = text("app/plan/proposal/proposal.module.css"), view = text("app/plan/proposal/page.tsx");
  tokens(css, ".page", "proposal.module.css");
  assert.equal(decl(css, ".page").background, L.white);
  const notice = decl(css, ".notice");
  assert.equal(notice.background, L.tint); assert.equal(notice["border-bottom"], L.hair); assert.equal(notice.color, "var(--ui-ink)"); assert.equal(notice["font-size"], L.proposal.noticeSize);
  assert.equal(decl(css, ".notice a").color, L.accent);
  for (const [, selector, inner] of bare(css).matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) if (/\.notice/.test(selector)) assert.ok(!/--app-warning/.test(inner), `안내 띠에 분홍(경고) 값이 남았다: ${selector.trim()}`);
  // 머리줄은 틀(BusinessAppChrome)이 그린다 — 이 화면 CSS 가 틀의 머리줄을 다시 쓰지 않는다
  assert.ok(!/\.header\b|\.heading\b/.test(bare(css)), "쓰지 않는 예전 자체 머리줄 규칙이 없다(머리줄은 틀 값 하나)");
  assert.match(view, /<main className=\{frame\.page\}><BusinessAppChrome title=\{view\?\.title \?\? "사업 소개서"\}/);
  // 이름은 하나(사업 소개서) · 업종은 저장된 값 · 계획서가 없으면 계획서 만들기 하나 · 상태 확인 단추 없음(만드는 중에는 화면이 알아서 다시 읽는다, 2026-12-28)
  assert.ok(!/제안서|<Select value=\{(?:sector|purpose)\}|제작 상태 다시 확인/.test(view));
  assert.match(view, /\{!view\.planReady && !view\.generation \? <EmptyState icon=\{FileText\} heading="p" title="사업계획서가 먼저 필요해요" actions=\{<AppButton variant="primary" href=\{`\/plan\/chat\?planId=\$\{encodeURIComponent\(planId\)\}&start=1`\}>사업계획서 만들기/);
  assert.match(view, /<dt>업종<\/dt><dd>\{view\.industry\}<\/dd>/); assert.match(text("lib/plan-builder/proposal-editor-service.ts"), /industry: documentIndustryLabel\(plan\)/);
  assert.match(view, /if \(!view\?\.generation \|\| !\["queued", "running"\]\.includes\(view\.generation\.status\)\) return;\s*const timer = setInterval/);
  assert.match(view, /\{message && !\(access && !view\) && <div className=\{styles\.notice\} role="alert"><span>\{message\}<\/span>/);
});

rule("R5 2단계 코드 — 흰 바탕(토큰) · 머리 제목 = 하위 화면 머리줄 값 · 제목 굵게 · [인증] = 공통 단추 주 종류", () => {
  const view = text("app/account/second-factor/SecondFactor.tsx"), css = text("app/account/second-factor/second-factor.module.css"), S = L.secondFactor;
  assert.ok(!FIXED.test(bare(css)), "second-factor.module.css: 고정 색이 없다");
  assert.ok(!/style=\{\{/.test(view) && !/#[0-9a-f]{3,8}\b/i.test(view.replace(/\/\*[\s\S]*?\*\//g, "")), "화면에 직접 적은 모양 · 고정 색이 없다");
  const page = decl(css, ".page");
  assert.equal(page.background, L.white); assert.match(page.composes, /tokens from "\.\.\/\.\.\/\.\.\/components\/workspace-theme\.module\.css"/, "토큰은 화면이 직접 든다(앱 틀 밖)");
  assert.ok(page.padding.startsWith(`${L.head.top} `), "머리줄 위");
  assert.equal(decl(css, ".head")["min-height"], L.head.minHeight);
  const headTitle = decl(css, ".headTitle");
  assert.equal(headTitle["font-size"], L.head.title); assert.equal(headTitle["font-weight"], L.head.weight); assert.equal(headTitle["line-height"], L.head.lineHeight);
  const title = decl(css, ".title");
  assert.equal(title["font-size"], S.title); assert.equal(title["font-weight"], S.titleWeight);
  const cta = decl(css, ".cta");
  assert.equal(cta.width, S.buttonWidth); for (const key of ["background", "color", "height", "border-radius", "font-size"]) assert.ok(!(key in cta), `단추 자리만 정한다(${key} 는 공통 단추)`);
  const boxes = text("components/six-code-input.tsx").match(/Array\.from\(\{ length: (\d+) \}/)?.[1];
  assert.ok(boxes, "코드 칸 수");
  assert.match(view, new RegExp(`<AppButton variant="primary" size="${S.button}" className=\\{styles\\.cta\\} onClick=\\{\\(\\) => void submit\\(\\)\\} disabled=\\{busy \\|\\| code\\.length !== ${boxes}\\}>인증</AppButton>`), "칸을 다 채워야 누를 수 있다");
  assert.match(decl(css, ".back:focus-visible").outline, /var\(--app-focus-ring\)/);
  // 배선 · 글은 그대로
  assert.match(view, /fetch\("\/api\/account\/factor-proof", \{ method: "POST"/); assert.match(view, /data-second-factor=""/); assert.match(view, /<Link href="\/account" aria-label="로그인으로 돌아가기"/);
  assert.match(view, /\{"인증 앱의 6자리 코드를\\n입력해주세요"\}/); assert.match(view, /<Link href="\/account\/support" className=\{styles\.textLink\}>인증 앱을 잃었어요<\/Link>/); assert.match(view, />2단계 인증</);
});

rule("R6 손님 홈페이지 없음(/customer-site) — 흰 바탕 · [오늘창업 홈으로] = 공통 단추 주 종류 · 같은 글 · 같은 주소", () => {
  const view = text("app/customer-site/not-found.tsx"), css = text("app/customer-site/not-found.module.css");
  assert.ok(!FIXED.test(bare(css)), "not-found.module.css: 고정 색이 없다");
  const page = decl(css, ".page");
  assert.equal(page.background, L.white); assert.match(page.composes, /tokens from "\.\.\/\.\.\/components\/workspace-theme\.module\.css"/);
  const title = decl(css, ".title"); assert.equal(title["font-weight"], L.head.weight);
  assert.match(view, /<AppButton variant="primary" as="a" href=\{HOMEPAGE_MISSING_EXIT\}>\{t\("ko", "site\.missing\.home"\)\}<ChevronRight size=\{18\} aria-hidden="true" \/><\/AppButton>/);
  assert.match(view, /const HOMEPAGE_MISSING_EXIT = "https:\/\/oneulstart\.com\/";/);
  assert.match(view, /<h1 id="launch-not-found-title" className=\{styles\.title\}>\{t\("ko", "site\.missing\.title"\)\}<\/h1>/);
  // 글은 /launch 의 같은 안내와 같은 글 — (2026-12-17 남은 화면 맞추기 2) /launch 가 이 컴포넌트를 그대로 내보내 글 · 모양 · 주소가 하나다
  const launch = text("app/launch/[slug]/not-found.tsx");
  assert.match(launch, /^export \{ default \} from "\.\.\/\.\.\/customer-site\/not-found";$/m, "/launch 안내와 같은 컴포넌트");
  for (const key of ["site.missing.title", "site.missing.line", "site.missing.home"] as const) {
    assert.ok(view.includes(`t("ko", "${key}")`) && ko[key]?.trim(), `${key}: /launch 안내와 같은 글`);
    for (const [name, catalog] of [["en", en], ["ja", ja], ["zh", zh], ["vi", vi]] as const) assert.ok(catalog[key]?.trim(), `${name}: ${key}`);
  }
  assert.match(text("app/customer-site/page.tsx"), /if \(!published\) notFound\(\);/);
});

rule("R7 초대 코드(/plan/entry) — 흰 바탕 · 한 줄 = 머리줄 값 · [들어가기] = 공통 단추 주 종류", () => {
  const css = text("app/plan/entry/entry.module.css"), view = text("app/plan/entry/EntryCode.tsx");
  assert.ok(!FIXED.test(bare(css)), "entry.module.css: 고정 색이 없다");
  assert.equal(decl(css, ".page").background, L.white);
  const line = decl(css, ".line");
  assert.equal(line["font-size"], L.head.title); assert.equal(line["font-weight"], L.head.weight); assert.equal(line["line-height"], L.head.lineHeight); assert.equal(line["text-align"], "center");
  const input = decl(css, ".input");
  assert.equal(input.border, L.hair); assert.equal(input["border-radius"], L.button.radius); assert.equal(input.background, L.white); assert.equal(input.height, L.button.large);
  assert.equal(decl(css, ".form")["max-width"], L.entry.width);
  assert.match(view, /<AppButton type="submit" variant="primary" size="large" loading=\{busy\} disabled=\{!code\.trim\(\)\}>들어가기<\/AppButton>/);
  assert.match(view, /fetch\("\/api\/entry", \{ method: "POST"/); assert.match(view, /window\.location\.assign\("\/plan\/talk"\)/);
});

rule("R8 공통 단추 — 이 화면들이 쓰는 주 종류 · 큰 크기가 있다", () => {
  const button = text("components/app-button.tsx");
  assert.match(button, /export type AppButtonVariant = "primary"/); assert.match(button, /"large"/);
  // 모서리는 크기와 상관없이 하나(2026-12-25 새 모양) — 큰 단추가 따로 정하면 그 값이, 아니면 바탕 규칙의 값이 화면에 나온다
  const css = text("components/app-button.module.css"), base = decl(css, ".button[data-variant]"), large = decl(css, ".button[data-variant][data-size=large]");
  assert.equal(large["border-radius"] ?? base["border-radius"], L.button.radius, "큰 단추 모서리 = 이 표의 단추 모서리");
  assert.equal(large.height, L.button.large);
});

rule("R9 틀 밖 주 단추 — 작업실 · 2단계 코드 · 손님 홈페이지 없음 · 초대 코드의 주 단추도 그림자 없는 납작한 검정", () => {
  for (const path of ["app/plan/studio/Studio.module.css", "app/account/second-factor/second-factor.module.css", "app/customer-site/not-found.module.css", "app/plan/entry/entry.module.css"]) {
    const flat = decl(text(path), ".page :global([data-variant=primary][data-size])");
    assert.equal(flat["box-shadow"], "none", `${path}: 그림자 없음`); assert.equal(flat.background, L.flat.fill, `${path}: 납작한 검정`); assert.equal(flat.color, L.flat.onFill, `${path}: 채움 위 글`); assert.equal(flat["border-radius"], L.button.radius, `${path}: 모서리`); assert.equal(flat["font-weight"], L.flat.weight, `${path}: 굵게`);
    assert.equal(decl(text(path), DARK + " .page :global([data-variant=primary][data-size])").background, L.flat.fillDark, `${path}: 어두운 화면`);
    assert.equal(decl(text(path), DARK + " .page :global([data-variant=primary][data-size])").color, L.flat.onFillDark, `${path}: 어두운 화면에서 채움 위 글은 짙게(대비)`);
  }
});

if (failed) { console.log(`\nrule-rest-v2: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-rest-v2: ok");
