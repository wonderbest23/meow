import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { px } from "../lib/measured/index.mjs";

/*
 * 사람 프로필(사람 탭 → 사람 누름) — 크기 · 간격 · 줄 차례는 참고 앱 실측 그대로(저장소 밖 명세 10 §12-4 · 원본 캡처 12-4-b~e 를 픽셀로 잰 값, 1dp = 1px).
 * 색 · 단추 모양은 2026-12-17 사장님(남은 화면 맞추기)부터 사람 탭의 새 모양 — 흰 바탕 · 강조색 하나 · 납작한 검정 단추(2026-12-25 새 모양) · 가는 선(우리 값 lib/look/rest-v2.json person, scripts/rule-person-v2.test.ts).
 *   아래 4) ~ 6) 의 색 값(#…)은 그때까지의 실측 색이다. 지금 시험은 크기를 실측 표(lib/measured/registry.json)에서, 색을 우리 값 표에서 읽는다.
 * 2026-12-04 23시 사장님: "스스로 추측하거나 임의로 하지 말고 그대로 학습해". 2026-12-05 01:10 새 규칙으로 나머지 줄(연락처 그룹 · 당부)과 메뉴(이름 바꾸기 · 차단)도 구현 — 고치는 시트는 구현(대입), lib/talk/cards-rest-values.json person.
 *   1) 사람 줄을 누르면 프로필(/plan/people/<번호>) — 지우기 시트가 아니다. 지우기는 프로필 ⋯ 메뉴 '연락처 삭제'
 *   2) 공개 범위 단계 — 이 기기에만 저장(1~4, 기본 1), 망가진 값은 기본으로 읽는다
 *   3) [AI에게 부탁하기] — 주소에는 사람 번호만(이름은 이 기기에서 찾아 초안으로), 모르는 번호면 초안 없음
 *   4) 프로필 실측 값 — 흰 바탕 · ← · ⋯ 원 44 · 얼굴 원 100(테두리 1 #F2F2F2) · 이름 21 굵게 · 설명 15 #7F7F7F · 검정 알약 48 · 카드 #FAFAFA r24 좌우 20 · 줄 52 · 구분선 1 #E1E1E1(안쪽 20) · 이름 17 #000 · 값 15 #7D7D7D · › #AFAFAF · 점 아이콘 8
 *   5) 공개 범위 단계 화면 — 회색 #F7F7F7 · 흰 카드 r27 좌우 16 · 제목 17 · 설명 14 #7F7F7F · 단계 줄 69 · 라디오 20(고름 #000 + 흰 ✓ / 안 고름 테두리 #B2B2B2) · 점 10(#000 / #CCCCCC) · 이름 17 · 한 줄 14 #7F7F7F · '자세히' 13 #7F7F7F
 *   6) '자세히' 시트 — 아래 시트(공용 시트 값 components/talk-sheet.module.css) · ‹ 점 + 단계 이름 19 굵게 › · 설명 16 #545454 · 예시 라벨 14 #707070 · 예시 상자 #FAFAFA 좌우 20 · 상대 말풍선 #EBEBEB · 내 AI 말풍선 #E6EEF9 · 얼굴 22 · 검정 단추 63 좌우 20
 * 실제 계산된 값은 scripts/ui-rules-person-profile.mjs(화면 규칙 ⑱)가 375 · 412px 에서 잰다.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const css = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");
const block = (sheet: string, selector: string) => { const at = sheet.search(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`)); assert.ok(at >= 0, `CSS 에 ${selector} 규칙이 있다`); const open = sheet.indexOf("{", at), close = sheet.indexOf("}", open); return sheet.slice(open + 1, close); };
const has = (body: string, prop: string, value: RegExp, why: string) => assert.match(body, new RegExp(`(^|;|\\s)${prop}:\\s*${value.source}`, "i"), why);
/** 값 하나가 글자 그대로인가 — 크기는 실측 표(px("…")), 색 · 단추 모양은 우리 값 표(lib/look/rest-v2.json)에서 읽는다 */
const is = (body: string, prop: string, value: string, why: string) => has(body, prop, new RegExp(`${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(;|$)`), `${why} = ${value}`);
const L = JSON.parse(read("lib/look/rest-v2.json")), P = L.person;
const memory = () => { const box = new Map<string, string>(); return { getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => { box.set(key, value); }, box }; };

async function main() {
  await rule("1) 사람 줄을 누르면 프로필 — 지우기는 프로필 ⋯ 메뉴의 '연락처 삭제'", () => {
    assert.ok(existsSync(new URL("../app/plan/people/[id]/page.tsx", import.meta.url)), "프로필 주소 /plan/people/<번호>");
    assert.ok(existsSync(new URL("../app/plan/people/[id]/level/page.tsx", import.meta.url)), "공개 범위 단계 주소 /plan/people/<번호>/level");
    for (const path of ["app/plan/people/[id]/page.tsx", "app/plan/people/[id]/level/page.tsx"]) assert.match(read(path), /talkPageGate\(\)[\s\S]*notFound\(\)/, `${path}: 사람 탭과 같은 문(운영자만 · 스위치)`);
    const people = code(read("app/plan/people/People.tsx"));
    assert.match(people, /<Link key=\{person\.id\} href=\{personHref\(person\.id\)\} className=\{styles\.row\}/, "사람 줄 = 프로필로 가는 링크");
    assert.ok(!/people-remove|data-people-remove|removePerson/.test(people), "목록에 지우기 시트가 없다");
    const profile = code(read("app/plan/people/[id]/PersonProfile.tsx"));
    assert.match(profile, /data-person-menu=""/, "⋯ 메뉴");
    assert.match(profile, /removePerson\(window\.localStorage, person\.id\)[\s\S]*router\.replace\("\/plan\/people"\)/, "'연락처 삭제' → 지우고 사람 탭으로");
    assert.match(profile, /data-person-rename=""[\s\S]*data-person-block=""[\s\S]*data-person-remove=""/, "⋯ 메뉴 셋(실측 12-4-c): 이름 바꾸기 · 차단 · 연락처 삭제 — 고치는 시트는 scripts/talk-cards-rest.test.ts 7");
  });

  await rule("2) 공개 범위 단계 — 이 기기에만 1~4(기본 1), 망가진 값은 기본", async () => {
    const { addPerson, readPeople, personLevel, setPersonLevel, PERSON_LEVELS, PEOPLE_KEY } = await import("../lib/people/store");
    assert.equal(PERSON_LEVELS.length, 4, "단계 넷");
    assert.deepEqual(PERSON_LEVELS.map((level) => level.dots), [1, 2, 3, 4], "채운 점 = 단계");
    const storage = memory();
    const kim = addPerson(storage, { name: "김민지", group: "staff" })!;
    assert.equal(personLevel(kim), 1, "기본 = 1단계(가장 적게)");
    assert.equal(setPersonLevel(storage, kim.id, 3)?.level, 3);
    assert.equal(personLevel(readPeople(storage)[0]), 3, "새로 읽어도 남는다");
    assert.equal(setPersonLevel(storage, kim.id, 7 as never), null, "1~4 밖은 거절");
    assert.equal(setPersonLevel(storage, "p_none", 2), null, "없는 사람은 거절");
    storage.setItem(PEOPLE_KEY, JSON.stringify([{ id: "p1", name: "한빛상회", group: "partner", at: 1, level: "다 말해" }]));
    assert.equal(personLevel(readPeople(storage)[0]), 1, "망가진 단계는 기본으로");
    assert.equal(readPeople(storage).length, 1, "단계가 망가져도 사람은 남는다");
  });

  await rule("3) [AI에게 부탁하기] — 주소에는 번호만, 이름은 이 기기에서 찾아 초안으로", async () => {
    const { personAskHref, TALK_PERSON_PARAM } = await import("../lib/talk/asks");
    const { takeTalkOpen } = await import("../lib/talk/explore-start");
    const { addPerson } = await import("../lib/people/store");
    const storage = memory();
    const kim = addPerson(storage, { name: "김민지", group: "staff" })!;
    const href = personAskHref(kim.id);
    assert.equal(href, `/plan/talk?ask=person&${TALK_PERSON_PARAM}=${encodeURIComponent(kim.id)}`);
    assert.ok(!href.includes(encodeURIComponent("김민지")) && !href.includes("김민지"), "주소에 이름이 없다");
    const win = (search: string) => { let url = `/plan/talk${search}`; return { location: { get search() { return url.includes("?") ? url.slice(url.indexOf("?")) : ""; }, pathname: "/plan/talk", hash: "" }, history: { replaceState: (_a: unknown, _b: string, next: string) => { url = next; } }, get url() { return url; } }; };
    const open = win(href.slice("/plan/talk".length));
    assert.equal(takeTalkOpen(open, undefined, storage).draft, "김민지님 관련해서 부탁할게 ", "초안 = 이름 + 부탁 말머리");
    assert.equal(open.url, "/plan/talk", "주소에서 지운다(새로 고침으로 다시 넣지 않게)");
    assert.equal(takeTalkOpen(win("?ask=person&person=p_none"), undefined, storage).draft, null, "모르는 번호면 초안 없음");
    assert.equal(takeTalkOpen(win("?ask=person"), undefined, storage).draft, null, "번호가 없으면 초안 없음");
  });

  await rule("4) 프로필 — 크기는 실측 값, 색 · 단추 모양은 사람 탭 새 모양(lib/look/rest-v2.json person)", () => {
    const sheet = css("app/plan/people/[id]/profile.module.css");
    is(block(sheet, ".screen"), "background", L.white, "흰 바탕(토큰)");
    const more = block(sheet, ".more");
    is(more, "width", px("doc10/12-4/headerButton.size"), "⋯ 원"); has(more, "right", /0/, "오른쪽 끝");
    const face = block(sheet, ".face");
    is(face, "width", px("doc10/12-4/character.size"), "얼굴 원"); is(face, "height", px("doc10/12-4/character.size"), "얼굴 원"); is(face, "border", P.face.border, "테두리 1(토큰 — 밝은 화면 값은 실측과 같다)");
    assert.ok(P.face.border.startsWith(`${px("doc10/12-4/character.borderWidth")} solid `), "테두리 굵기는 실측");
    const name = block(sheet, ".name");
    is(name, "font-size", px("doc10/12-4/name.fontSize"), "이름"); has(name, "font-weight", /700/, "굵게"); is(name, "color", P.ink, "글자색 토큰");
    const line = block(sheet, ".line");
    is(line, "font-size", px("doc10/12-4/description.fontSize"), "설명"); is(line, "color", P.sub, "설명 색 토큰"); has(line, "text-align", /center/, "가운데");
    const ask = block(sheet, ".ask");
    is(ask, "height", px("doc10/12-4/askButton.height"), "단추 높이"); is(ask, "font-size", px("doc10/12-4/askButton.fontSize"), "단추 글");
    is(ask, "background", L.fill, "납작한 검정 단추(채움 토큰 — 2026-12-25 새 모양)"); is(ask, "color", L.onFill, "채움 위 글"); is(ask, "border-radius", L.button.radius, "단추 모서리");
    const card = block(sheet, ".card");
    is(card, "background", L.white, "카드 = 흰 바탕"); is(card, "border", L.hair, "가는 선 테두리"); is(card, "border-radius", JSON.parse(read("lib/look/editorial.json")).card.radius, "모서리 = 새 모양"); has(card, "margin", /32px 4px 0/, "단추 아래 32 · 좌우 20(화면 16 + 4)");
    const row = block(sheet, ".row");
    is(row, "min-height", px("doc10/12-4/row.height"), "줄"); is(row, "padding", `0 ${px("doc10/12-4/card.side")}`, "안쪽");
    is(block(sheet, ".row + .row::before"), "background", "var(--ui-hair)", "구분선 = 가는 선 색");
    is(block(sheet, ".row + .row::before"), "left", px("doc10/12-4/rowDivider.left"), "구분선 안쪽"); is(block(sheet, ".row + .row::before"), "height", px("doc10/12-4/rowDivider.height"), "구분선 굵기");
    const label = block(sheet, ".label"), value = block(sheet, ".value");
    is(label, "font-size", px("doc10/12-4/rowLabel.fontSize"), "줄 이름"); is(label, "color", P.ink, "글자색 토큰");
    is(value, "font-size", px("doc10/12-4/rowValue.fontSize"), "값"); is(value, "color", P.value, "값 색 토큰");
    is(block(sheet, ".chevron"), "color", P.faint, "› 흐린 색 토큰");
    const dots = css("app/plan/people/[id]/dots.module.css");
    has(block(dots, ".dots"), "width", /var\(--dots-size\)/, "점 아이콘 크기는 부르는 쪽(프로필 8 · 단계 화면 10)");
    const profile = code(read("app/plan/people/[id]/PersonProfile.tsx"));
    assert.match(profile, /<Link href=\{personAskHref\(person\.id\)\} className=\{styles\.ask\}/, "[AI에게 부탁하기] = 대화 초안");
    assert.match(profile, /href=\{`\/plan\/people\/\$\{encodeURIComponent\(person\.id\)\}\/level`\}/, "공개 범위 줄 → 단계 화면");
  });

  await rule("5) 공개 범위 단계 화면 — 크기는 실측 값 · 색은 새 모양 · 고르면 저장", () => {
    const sheet = css("app/plan/people/[id]/level/level.module.css");
    const card = block(sheet, ".card");
    is(card, "background", L.white, "카드 = 흰 바탕"); is(card, "border", L.hair, "가는 선 테두리(흰 바탕 위 — 회색 바탕 위 흰 카드 아님)"); is(card, "border-radius", JSON.parse(read("lib/look/editorial.json")).card.radius, "모서리 = 새 모양");
    is(block(sheet, ".title"), "font-size", px("doc10/12-4/levelTitle.fontSize"), "제목");
    const desc = block(sheet, ".desc");
    is(desc, "font-size", px("doc10/12-4/levelDescription.fontSize"), "설명"); is(desc, "color", P.sub, "설명 색 토큰");
    has(block(sheet, ".row"), "min-height", /69px/, "단계 줄 69(캡처 줄 간격 69.3)");
    const radio = block(sheet, ".radio");
    has(radio, "width", /20px/, "라디오 20"); is(radio, "border", P.radio, "안 고름 테두리 1(토큰 — 밝은 화면 값은 실측과 같다)");
    is(block(sheet, ".row[aria-checked=true] .radio"), "background", L.fill, "고름 = 채운 원(채움 토큰)");
    const name = block(sheet, ".name"), sub = block(sheet, ".sub"), more = block(sheet, ".more");
    is(name, "font-size", px("doc10/12-4/levelName.fontSize"), "이름"); is(sub, "font-size", px("doc10/12-4/levelLine.fontSize"), "한 줄"); is(sub, "color", P.sub, "한 줄 색 토큰");
    is(more, "font-size", px("doc10/12-4/levelDetail.fontSize"), "자세히"); is(more, "color", P.sub, "자세히 색 토큰");
    const level = code(read("app/plan/people/[id]/level/PersonLevel.tsx"));
    assert.match(level, /role="radiogroup"/, "라디오 묶음");
    assert.match(level, /setPersonLevel\(window\.localStorage, person\.id, value\)/, "고르면 이 기기에 저장");
    assert.match(level, new RegExp(`data-tone="${P.tone}" data-person-level=\\{person\\.id\\} data-screen-bg="${P.tone}"`), "화면 바탕 = 흰색(상태 표시줄 자리도)");
  });

  await rule("6) '자세히' 시트 — 크기는 실측 값 · 색은 새 모양 — ‹ › 로 단계 넘기기 · 예시 대화 · [이 단계로 고르기]", () => {
    const sheet = css("app/plan/people/[id]/level/level.module.css");
    is(block(sheet, ".sheetTitle"), "font-size", px("doc10/12-4/sheetTitle.fontSize"), "단계 이름"); has(block(sheet, ".sheetTitle"), "font-weight", /700/, "굵게");
    const desc = block(sheet, ".sheetDesc");
    is(desc, "font-size", px("doc10/12-4/sheetBody.fontSize"), "설명"); is(desc, "color", P.body, "설명 색 토큰");
    const label = block(sheet, ".exampleLabel");
    is(label, "font-size", px("doc10/12-4/exampleLabel.fontSize"), "예시 라벨"); is(label, "color", P.sub, "예시 라벨 색 토큰");
    const box = block(sheet, ".examples");
    is(box, "background", L.white, "예시 상자 = 흰 바탕"); is(box, "border", L.hair, "가는 선 테두리"); has(box, "margin", /0 4px/, "좌우 20(시트 16 + 4)");
    is(block(sheet, ".bubble[data-side=them]"), "background", P.bubble, "상대 말풍선 = 칩 바탕");
    is(block(sheet, ".bubble[data-side=mine]"), "background", L.tint, "내 AI 말풍선 = 옅은 기운");
    has(block(sheet, ".mini"), "width", /22px/, "작은 얼굴 22");
    const pick = block(sheet, ".pick");
    is(pick, "height", px("doc10/12-4/chooseButton.height"), "단추 높이"); is(pick, "background", L.fill, "납작한 검정 단추(채움 토큰)"); is(pick, "border-radius", L.button.radius, "단추 모서리"); has(pick, "margin", /44px 4px 0/, "예시 아래 44 · 좌우 20");
    const level = code(read("app/plan/people/[id]/level/PersonLevel.tsx"));
    assert.match(level, /className=\{sheetStyles\.scrim\}[\s\S]*className=\{sheetStyles\.sheet\}[\s\S]*className=\{sheetStyles\.handle\}/, "공용 아래 시트 값(막 · 위 모서리 · 손잡이 — components/talk-sheet.module.css)");
    assert.match(level, /useDialogFocus<HTMLDivElement>\(shown !== null, \{ onEscape: close \}\)/, "초점은 시트 안 · Esc 로 닫힘");
    assert.match(level, /disabled=\{shown <= 1\}[\s\S]*disabled=\{shown >= 4\}/, "양 끝 단계에서는 ‹ · › 를 못 누른다");
    assert.match(level, /onClick=\{\(\) => \{ choose\(shown\); setShown\(null\); \}\}/, "[이 단계로 고르기] → 저장하고 닫힘");
  });

  if (failures.length) { console.log(`\nperson-profile: ${failures.length}개 실패`); process.exit(1); }
  console.log("\nperson-profile: 사람 프로필 · 공개 범위 실측 규칙 6개 통과");
}

void main();
