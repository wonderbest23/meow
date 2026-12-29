import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { own } from "../lib/look/own-look.mjs";

/*
 * 아래 탭 줄 5칸 · 사람 탭 · 보관함 탭 — 참고 앱 실측 그대로(2026-12-04 21시 사장님: "… 구조 하단바도 그렇고 다 가져와"). 크롬 없이 PR 마다.
 * 실측 표: lib/talk/measured.json(tabBar · people · files · createSheet · pageTitle). 실제 화면에서 계산된 값은 scripts/ui-rules.mjs 규칙 ⑫ · ⑬(375 · 412px).
 *   2-1  탭 줄 5칸(대화 · 찾아보기 · 사람 · 모음함 · 내 설정) · 72 칸 — 칸 순서 = 실측 순서. 이름 글자 · 칸 이름은 우리 모양(lib/look/own-look.json tabs.* — scripts/own-look.test.ts)
 *   2-5  사람: 회색 #F7F7F7 · 큰 제목 22 + 오른쪽 파란 글 #4797EF · 검색 알약 46 #EDEDED · 흰 카드 r21 사이 12 · 묶음 머리 48(접기) · 사람 줄 56(얼굴 40 + 이름 16) · 빈 상태 카드(그림 78 + 굵은 제목 + 회색 설명 + 검정 알약 43)
 *        우리 내용: 묶음은 '직원' · '거래처' 둘 · 사람은 이 기기에만 저장(운영 DB 없음) · 빈 상태 [직원 연결] = 대화에 초안만
 *   2-6  보관함: 흰 · 큰 제목 · 나눔 단추 2칸(파일 · 미디어 — #F3F3F3 42 · 고른 칸 흰 34 · 안쪽 4) · 빈 상태 가운데(회색 아이콘 54 · 제목 17 #000 · 설명 14 #B2B2B2)
 *        제목 줄 '+ 만들기'(우리 모양 own-look files.createButton — 참고 앱의 + 원 44 대신) → 만들기 시트(막 30% 검정 · 줄 88 사이 8 #FAFAFA · 아이콘 타일 48 흰 · 제목 16 · 설명 14 두 줄)
 *        우리 내용: 파일 = 이 계정의 사업계획서 · 홈페이지 · 시작 준비(있는 것만, 날짜 묶음, 누르면 그 화면) · 만들기 3줄 = 사업계획서 · 홈페이지 · 서류(대화 초안)
 *        서류 판은 운영 표 work_boards 에 있지만(lib/talk/server.ts talkWorkStore) 목록 API 는 아직 없다 · 올린 파일 내용은 서버 메모리뿐 — 목록은 따로 더한다
 *   초안 주소는 표의 열쇠만(?ask=) — 주소의 글을 초안으로 쓰지 않는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const M = JSON.parse(read("lib/talk/measured.json"));
/** 네 탭의 새 모양 값(2026-12-16 사장님 "기능은 살리되 다른 플랫폼처럼" — lib/look/tabs-look.json · scripts/rule-tabs-new-look.test.ts). 일부러 바꾼 값은 이 표와, 그대로 둔 값은 실측 표와 견준다 */
const L = JSON.parse(read("lib/look/tabs-look.json"));
function decl(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
}
const px = (value: number) => `${value}px`;
const hex = (value: string) => value.toLowerCase();
const fakeWindow = (search: string) => { let url = `/plan/talk${search}`; return { win: { location: { pathname: "/plan/talk", search, hash: "" }, history: { replaceState: (_d: unknown, _u: string, next: string) => { url = next; } } }, url: () => url }; };

(async () => {
  await rule("2-1 탭 줄 5칸 — 실측 순서 · 칸 이름은 우리 모양 표 · 칸 72 · 틀이 다섯 화면을 안다", async () => {
    const nav = read("app/plan/talk/TalkNav.tsx"), frame = read("app/plan/talk/TalkFrame.tsx");
    const { MY_LABEL } = await import("../lib/talk/entry");
    const tabs = [...nav.matchAll(/\{ id: "(\w+)", label: (?:"([^"]+)"|(TALK_ENTRY_LABEL|MY_LABEL)), href: (?:"([^"]+)"|TALK_HOME)/g)].map((hit) => [hit[1], hit[2] ?? (hit[3] === "MY_LABEL" ? MY_LABEL : "대화"), hit[4] ?? "/plan/talk"]);
    assert.deepEqual(tabs.map(([id]) => id), M.tabBar.cells, "칸 순서 = 실측");
    // 칸 이름은 우리 모양 표(own-look tabs.names — 참고 앱 탭에는 글자가 없다)
    const names: string[] = own("tabs.names");
    assert.deepEqual(tabs, [["talk", names[0], "/plan/talk"], ["explore", names[1], "/plan/explore"], ["people", names[2], "/plan/people"], ["files", names[3], "/plan/files"], ["my", names[4], "/plan/my"]]);
    // 다섯째 칸(참고 앱의 '나')은 내 설정 화면 — 칸 이름 · 서랍 줄 · 화면 제목이 한 이름(두 벌 금지)
    assert.match(nav, /\{ id: "my", label: MY_LABEL, href: "\/plan\/my" \}/, "탭은 이름 표(MY_LABEL)를 쓴다");
    assert.match(read("app/plan/my/MyHead.tsx"), /export const MY_TITLE = MY_LABEL;/, "내 설정 화면 제목도 같은 이름 표(진짜 화면 · 들어가는 동안이 같이 쓰는 MyHead.tsx)");
    for (const [id, , href] of tabs) assert.match(frame, new RegExp(`"${href}": "${id}"`), `틀이 ${href} 를 ${id} 칸으로 켠다`);
    assert.equal(M.tabBar.cell * M.tabBar.cells.length + M.tabBar.sideAt411 * 2, 410, "72 × 5 + 좌우 25 = 411 폭");
    assert.ok(!/<img|\.png|\.webp/.test(nav), "탭 아이콘은 직접 그린 선 아이콘(참고 앱 그림 파일을 쓰지 않는다)");
  });

  await rule("초안 주소 ?ask= — 표의 열쇠만 초안으로(직원 연결 · 사업계획서 · 홈페이지 · 서류) · 표에 없는 열쇠 · 주소의 글은 지우기만", async () => {
    const { takeTalkOpen } = await import("../lib/talk/explore-start");
    const { TALK_ASKS, talkAskHref } = await import("../lib/talk/asks");
    assert.equal(TALK_ASKS.staff, "직원 업무를 이어받고 싶어");
    for (const key of ["staff", "plan", "homepage", "documents"] as const) {
      const href = talkAskHref(key);
      assert.equal(href, `/plan/talk?ask=${key}`);
      const page = fakeWindow(`?ask=${key}`);
      assert.deepEqual(takeTalkOpen(page.win), { draft: TALK_ASKS[key], runId: null });
      assert.equal(page.url(), "/plan/talk", "ask 를 주소에서 지운다(새로 고침해도 다시 넣지 않게)");
    }
    for (const bad of ["%EC%95%84%EB%AC%B4", "toString", "__proto__", ""]) {
      const page = fakeWindow(`?planId=p1&ask=${bad}`);
      assert.deepEqual(takeTalkOpen(page.win), { draft: null, runId: null }, `"${bad}" — 초안 없음`);
      assert.equal(page.url(), "/plan/talk?planId=p1");
    }
  });

  await rule("2-5 사람 — 이 기기에만 저장 · 묶음은 직원 · 거래처 둘 · 이름 1~40자 · 망가진 저장본은 빈 목록", async () => {
    const { PEOPLE_GROUPS, addPerson, readPeople, removePerson, searchPeople, PEOPLE_KEY } = await import("../lib/people/store");
    assert.deepEqual(PEOPLE_GROUPS.map((group) => [group.id, group.label]), [["staff", "직원"], ["partner", "거래처"]]);
    const box = new Map<string, string>();
    const storage = { getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => { box.set(key, value); }, removeItem: (key: string) => { box.delete(key); } };
    assert.deepEqual(readPeople(storage), []);
    const kim = addPerson(storage, { name: "  김민지 ", group: "staff" }, 1000);
    assert.ok(kim && kim.name === "김민지" && kim.group === "staff");
    assert.equal(addPerson(storage, { name: "   ", group: "staff" }, 1001), null, "빈 이름은 안 된다");
    assert.equal(addPerson(storage, { name: "가".repeat(41), group: "staff" }, 1002), null, "41자는 안 된다");
    assert.equal(addPerson(storage, { name: "박사장", group: "boss" as never }, 1003), null, "없는 묶음은 안 된다");
    addPerson(storage, { name: "한빛상회", group: "partner" }, 1004);
    assert.deepEqual(readPeople(storage).map((person) => person.name), ["김민지", "한빛상회"]);
    assert.deepEqual(searchPeople(readPeople(storage), "한빛").map((person) => person.name), ["한빛상회"]);
    assert.deepEqual(searchPeople(readPeople(storage), "거래").map((person) => person.name), ["한빛상회"], "묶음 이름으로도 찾는다");
    removePerson(storage, kim!.id);
    assert.deepEqual(readPeople(storage).map((person) => person.name), ["한빛상회"]);
    box.set(PEOPLE_KEY, "{망가짐"); assert.deepEqual(readPeople(storage), []);
    box.set(PEOPLE_KEY, JSON.stringify([{ id: 1, name: null }, { id: "x", name: "정상", group: "staff", at: 1 }])); assert.deepEqual(readPeople(storage).map((person) => person.name), ["정상"]);
    assert.ok(!/supabase|fetch\(/.test(read("lib/people/store.ts")), "운영 DB · 서버에 올리지 않는다");
  });

  await rule("2-5 사람 화면 값 — 새 모양(흰 바탕 · 선으로 나눈 구역 · 테두리 검색칸 · 그림 없는 안내) + 그대로 둔 실측(제목 22 · 사람 추가 원 · 검색 46 · 묶음 머리 48 · 사람 줄 56 · 얼굴 40)", () => {
    const css = read("app/plan/people/people.module.css"), view = read("app/plan/people/People.tsx");
    const P = M.people;
    // 틀 바탕(위 흐림 · 앱 상태 표시줄 · 홈 막대 자리도) — 회색 tone 의 값이 실측과 같은지는 scripts/screen-backdrop.test.ts
    // 틀 값은 진짜 화면과 들어가는 동안이 같이 쓰는 한 곳(PeopleHead.tsx PEOPLE_FRAME — scripts/tab-switch-skeleton.test.ts)
    assert.match(view, /<TalkSideScreen \{\.\.\.PEOPLE_FRAME\}/, "사람 화면 틀은 PEOPLE_FRAME 값");
    assert.match(read("app/plan/people/PeopleHead.tsx"), new RegExp(`PEOPLE_FRAME = \\{[^}]*tone: "${L.people.tone}"`), "틀 바탕(위 흐림도) — 새 모양은 흰 바탕(참고 앱은 회색)");
    // 제목 모양은 진짜 화면 · 들어가는 동안이 같이 쓰는 틀의 CSS(TalkSideTitle look="page" — scripts/tab-switch-skeleton.test.ts)
    assert.match(read("app/plan/people/PeopleHead.tsx"), /<TalkSideTitle look="page" row>/, "사람 제목 = 틀의 제목 부품(page · 줄 44)");
    const title = decl(read("components/talk-side-screen.module.css"), ".titlePage"); assert.equal(title["font-size"], px(M.pageTitle.size)); assert.equal(title["font-weight"], String(M.pageTitle.weight));
    // 사람 추가 = 머리줄 오른쪽 원(2-1 · 12-2). 참고 앱 제목 줄 파란 글(P.action)은 '새 묶음' — 우리에게 없는 기능이라 두지 않는다(scripts/measured-values-4.test.ts)
    assert.match(view, /action=\{\{ label: "사람 추가"/, "머리줄 사람 추가 원");
    const search = decl(css, ".search"); assert.equal(search.height, px(P.search)); assert.equal(search.background, L.flat.background); assert.equal(search.border, L.hair); assert.equal(search["border-radius"], L.people.searchRadius);
    const card = decl(css, ".card"); assert.equal(card.background, L.flat.background); assert.equal(card["border-radius"], L.flat.radius); assert.equal(card.padding, L.people.cardPadding); assert.equal(card["border-top"], L.hair);
    assert.equal(decl(css, ".list").gap, L.people.listGap);
    const head = decl(css, ".groupHead"); assert.equal(head["min-height"], px(P.groupRow)); assert.equal(head["font-size"], px(P.groupText));
    assert.equal(decl(css, ".fold").width, px(P.fold));
    const row = decl(css, ".row"); assert.equal(row["min-height"], px(P.row));
    const face = decl(css, ".face"); assert.equal(face.width, px(P.face)); assert.equal(face.height, px(P.face)); assert.equal(face["border-radius"], "50%");
    assert.equal(decl(css, ".name")["font-size"], px(P.nameText));
    assert.ok(!/emptyArt|<svg|<img/.test(view) && !css.includes(".emptyArt"), "안내는 글과 단추만(그림 · 색 띠 없음 — 2026-12-25)"); assert.equal(decl(css, ".empty").padding, L.people.emptyPadding);
    assert.equal(decl(css, ".emptyTitle")["font-size"], px(P.emptyTitle));
    assert.equal(decl(css, ".emptyText")["font-size"], px(P.emptyText));
    const button = decl(css, ".emptyButton"); assert.equal(button["min-height"], px(P.emptyButton)); assert.equal(button.background, L.fill);
    assert.match(view, /href=\{talkAskHref\("staff"\)\}/, "안내의 단추 = [직원 연결] → 대화 초안");
    assert.match(view, /직원 연결/);
    assert.match(view, /PEOPLE_GROUPS\.map/, "묶음 카드는 직원 · 거래처 표에서");
    assert.match(view, /aria-expanded=\{!closed\}/, "묶음은 접을 수 있다");
  });

  await rule("2-6 모음함 화면 값 — 새 모양(밑줄 탭 · 가는 줄 목록 · 만들기 시트 줄 72) + 그대로 둔 실측(빈 상태 · 만들기 단추 · 글 크기)", () => {
    const css = read("app/plan/files/files.module.css"), view = read("app/plan/files/Files.tsx");
    const F = M.files, S = M.createSheet;
    assert.match(read("app/plan/files/FilesHead.tsx"), /<TalkSideTitle look="page">/, "모음함 제목 = 틀의 제목 부품(page)");
    const title = decl(read("components/talk-side-screen.module.css"), ".titlePage"); assert.equal(title["font-size"], px(M.pageTitle.size));
    const seg = decl(css, ".segment"); assert.equal(seg.height, L.tabs.height); assert.equal(seg.background, L.flat.background); assert.equal(seg["border-bottom"], L.hair);
    const on = decl(css, '.segment button[aria-selected="true"]'); assert.equal(on.background, L.flat.background); assert.equal(on["box-shadow"], L.underline);
    assert.equal(decl(css, ".segment button").height, L.tabs.button);
    assert.equal(decl(css, ".emptyIcon").width, px(F.emptyIcon));
    const et = decl(css, ".emptyTitle"); assert.equal(et["font-size"], px(F.emptyTitle)); assert.equal(hex(et.color), hex(F.emptyTitleColor));
    const ex = decl(css, ".emptyText"); assert.equal(ex["font-size"], px(F.emptyText)); assert.equal(ex.color, "var(--ui-sub)", "설명 회색 — 잰 옅은 회색은 흰 바탕에서 읽히지 않아(2.1) 우리 회색(4.5 이상)으로");
    // 만들기 단추 — 참고 앱의 떠 있는 + 원(F.plus) 대신 제목 줄 글자 단추(우리 모양 표 own-look files.createButton). 제목 줄과 같은 높이라 제목이 움직이지 않는다
    assert.match(view, new RegExp(`CREATE_LABEL = "${own("files.createButton")}"`), "만들기 단추 글 = 우리 모양 표");
    assert.equal(decl(css, ".create").height, decl(read("components/talk-side-screen.module.css"), ".titlePage")["line-height"], "만들기 단추 높이 = 제목 줄 높이");
    assert.match(view, /onClick=\{\(\) => setSheet\(true\)\} data-files-create=""/, "만들기 단추 → 만들기 시트");
    // 만들기 단추는 한 화면에 하나 — 빈 파일 칸에서는 가운데 단추만(2026-12-29 화면 점검: 같은 단추가 위 · 가운데 둘)
    assert.match(view, /const headCreate = loaded !== null && !\(tab === "files" && !groups\.length\);/); assert.match(view, /\{headCreate && <button [^>]*className=\{styles\.create\}/, "제목 줄 단추는 가운데 단추가 없을 때만");
    assert.match(view, /empty\("아직 만든 파일이 없어요", FileText, true\)/, "빈 파일 칸의 만들기는 가운데 하나");
    // 시트 줄의 설명은 명사 예시만 — 문장으로 풀어 쓰지 않는다
    for (const [, text] of [...view.matchAll(/\{ ask: "\w+", title: "[^"]+", text: "([^"]*)"/g), ...read("lib/artifacts/sheet.ts").matchAll(/\{ key: "\w+", title: "[^"]+", text: "([^"]*)"/g)]) assert.doesNotMatch(text!, /(?:요|다)$/, `시트 줄 설명이 문장이다: ${text}`);
    assert.equal(decl(read("components/talk-sheet.module.css"), ".scrim").background, "rgb(0 0 0 / 0.3)", "막 #B2B2B2 = 흰 위 30% 검정(시트는 사람 · 보관함이 같이 쓴다)");
    // 만들기 시트 줄 — 잰 회색 판(88 · #FAFAFA · 흰 원 타일 48) 대신 가는 줄로 나눈 줄(2026-12-25)
    const row = decl(css, ".kind"); assert.equal(row["min-height"], L.files.kind); assert.equal(row["border-bottom"], L.hair); assert.ok(!row.background && !row["border-radius"], "줄에 판을 깔지 않는다");
    const tile = decl(css, ".kindTile"); assert.equal(tile.width, L.files.kindIcon); assert.ok(!tile.background && !tile["border-radius"], "그림 뒤에 네모 · 원을 깔지 않는다");
    assert.equal(decl(css, ".kindTitle")["font-size"], px(S.title)); assert.equal(decl(css, ".kindText")["font-size"], px(S.text));
    assert.match(view, /FILE_KINDS\.map/);
    const { FILE_KINDS } = { FILE_KINDS: [...view.matchAll(/\{ ask: "(\w+)", title: "([^"]+)"/g)].map((hit) => [hit[1], hit[2]]) };
    assert.deepEqual(FILE_KINDS, [["plan", "사업계획서"], ["homepage", "홈페이지"], ["documents", "서류"]], "만들기 3줄 = 사업계획서 · 홈페이지 · 서류");
    assert.match(view, /href=\{talkAskHref\(kind\.ask\)\}/, "누르면 대화 초안");
    assert.match(view, /role="tablist"/); assert.match(view, /파일/); assert.match(view, /미디어/);
  });

  await rule("2-6 보관함 파일 — 있는 것만 · 날짜 묶음(오늘 · 어제 · M월 D일) · 새 것이 위 · 누르면 그 결과 화면", async () => {
    const { fileItems, fileGroups } = await import("../lib/files/items");
    const now = new Date("2026-12-04T12:00:00+09:00").getTime();
    const plans = [
      { id: "p1", title: "달빛반찬", updatedAt: "2026-12-04T09:00:00+09:00", sections: { "a/b": { markdown: "본문" } } },
      { id: "p2", title: "새 사업", updatedAt: "2026-12-03T09:00:00+09:00", sections: {} },
      { id: "p3", title: "골목카페", updatedAt: "2026-11-20T09:00:00+09:00", sections: { "a/b": { markdown: "본문" } } },
    ];
    const items = fileItems(plans, { p1: "published", p2: "none", p3: "draft" });
    assert.deepEqual(items.map((item) => [item.kind, item.href]), [
      ["plan", "/plan/document?planId=p1"], ["homepage", "/plan/homepage?planId=p1"], ["prep", "/plan/agent?planId=p1"],
      ["plan", "/plan/document?planId=p3"], ["homepage", "/plan/homepage?planId=p3"], ["prep", "/plan/agent?planId=p3"],
    ], "계획서가 없는 사업 · 홈페이지가 없는 사업은 빼고, 사업마다 계획서 → 홈페이지 → 시작 준비(실행판은 계획서에서 나온다)");
    assert.deepEqual(items.slice(0, 3).map((item) => item.title), ["달빛반찬 사업계획서", "달빛반찬 홈페이지", "달빛반찬 시작 준비"]);
    const groups = fileGroups(items, now);
    assert.deepEqual(groups.map((group) => [group.label, group.items.length]), [["오늘", 3], ["11월 20일", 3]]);
    assert.deepEqual(fileGroups(fileItems([{ ...plans[0], updatedAt: "2026-12-03T23:00:00+09:00" }], {}), now).map((group) => group.label), ["어제"]);
    assert.deepEqual(fileItems([], {}), []);
    const { siteState, siteMedia } = await import("../lib/files/items");
    assert.deepEqual([siteState(null), siteState({ status: "draft" }), siteState({ status: "published" })], ["none", "draft", "published"]);
    const site = { status: "draft", versions: [{ config: { heroImageUrl: "https://img.example/a.jpg", images: { card1: "https://img.example/b.jpg", card2: "https://img.example/a.jpg", bad: "javascript:alert(1)", sample: "/brainwave/x.jpg", none: "" } } }] };
    assert.deepEqual(siteMedia("p1", "달빛반찬", site, (url) => url.startsWith("/brainwave/")).map((item) => [item.src, item.href]), [["https://img.example/a.jpg", "/plan/homepage?planId=p1"], ["https://img.example/b.jpg", "/plan/homepage?planId=p1"]], "미디어 = 홈페이지 사진(예시 · 이상한 주소 · 같은 사진 빼고)");
    assert.deepEqual(siteMedia("p1", "x", null, () => false), []);
  });

  await rule("탭 줄 화면은 모두 대화 틀 화면 — 주소 표 한 곳(lib/talk/entry.ts TALK_FRAME_PATHS) · 기존 머리줄(PlanShell)을 씌우지 않고 휴대폰 상담 단추를 숨긴다", async () => {
    const { TALK_FRAME_PATHS, onTalkFrame } = await import("../lib/talk/entry");
    const { supportChatPhoneHide } = await import("../components/support-chat-visibility");
    const nav = read("app/plan/talk/TalkNav.tsx"), shell = read("app/plan/PlanShell.tsx");
    const hrefs = [...nav.matchAll(/\{ id: "\w+", label: (?:"[^"]+"|TALK_ENTRY_LABEL|MY_LABEL), href: (?:"([^"]+)"|TALK_HOME)/g)].map((hit) => hit[1] ?? "/plan/talk");
    assert.deepEqual([...TALK_FRAME_PATHS], hrefs, "탭 칸 주소 = 대화 틀 주소 표");
    for (const path of [...TALK_FRAME_PATHS, "/plan/explore/showcase/x"]) {
      assert.equal(onTalkFrame(path), true, path);
      assert.equal(supportChatPhoneHide(path), "", `${path}: 휴대폰 상담 단추가 + 원 · 탭 줄과 겹치지 않게`);
    }
    for (const path of ["/plan", "/plan/document", "/plan/peoplex", "/plan/me"]) assert.equal(onTalkFrame(path), false, path);
    assert.match(shell, /onTalkFrame\(pathname\)/, "PlanShell 은 표로 거른다(화면마다 주소를 늘어놓지 않는다)");
    assert.ok(!/startsWith\("\/plan\/explore"\)|=== "\/plan\/my"/.test(shell), "PlanShell 에 탭 주소를 따로 적지 않는다");
  });

  await rule("서랍 — 우리에게만 있는 화면(결제 내역)은 서랍의 '내 사업' 묶음 안으로", () => {
    const nav = read("app/plan/talk/TalkNav.tsx");
    assert.match(nav, /href="\/plan\/me#me-payments"/, "결제 내역");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("five-tabs-measured: 탭 줄 5칸 · 초안 주소 표 · 사람(이 기기 저장 · 화면 값) · 모음함(나눔 · 빈 상태 · 만들기 · 만들기 시트 · 파일 날짜 묶음) · 서랍 통과");
})().catch((error) => { console.error(error); process.exit(1); });
