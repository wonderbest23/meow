import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";

/*
 * 실측 값 맞추기 5 — 사업 구경(14 문서 3장 X-14 · X-15 · X-16). 표 lib/talk/measured-values-5.json.
 * 참고 앱에 이 화면은 없다 — 같은 앱의 같은 종류 부품 실측만 쓴다(새 부품을 지어내지 않고, 이미 실측으로 만든 부품을 그대로 가져다 쓴다):
 *   X-14 ~ X-17  사업 구경 — 2026-12-25 나노바나나 3 시안으로 다시 정한 우리 모양(lib/look/editorial.json). 예전에는 둘러보기 칩 · 줄 · 카드 층 실측을 대입했다
 *   대화  AI 말풍선 연달아 — 이웃 쪽 왼쪽 모서리 6 · 바깥 20 · 타자 중 점 셋은 묶음 아님(앞과 12) — 참고 앱 캡처 16-3 등 픽셀(카드 담당에게서 넘어온 값)
 * 실측 대기(그대로 둠): 손님 말풍선 연달아 모서리
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const V = JSON.parse(read("lib/talk/measured-values-5.json"));

function decl(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
}
const px = (value: number) => `${value}px`;
/** 태그 하나(여는 꺾쇠부터 닫는 꺾쇠까지) — data-* 이름표로 찾는다 */
function tag(src: string, marker: string): string {
  const at = src.indexOf(marker);
  assert.ok(at >= 0, `'${marker}' 이 없어요`);
  const open = src.lastIndexOf("<", at);
  return src.slice(open, src.indexOf(">", at) + 1);
}

const SECTION = "app/plan/explore/ShowcaseSection.tsx", DETAIL = "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx", REWARD = "app/plan/explore/showcase/[id]/RewardPanel.tsx";
const CSS = "app/plan/explore/showcase.module.css";

async function main() {
  /*
   * 사업 구경의 모양은 2026-12-25 나노바나나 3 시안으로 다시 정했다(사장님 "AI특유 슬롭 디자인쓰지말고 … 그걸로 다바꿔") — 뜻은 lib/look/editorial.json.
   * 예전 X-14 ~ X-17(칩 · 흰 카드 층 · 얼굴 원 · 8 막대)이 지키던 것은 그대로다: ① 고르기는 한 부품 ② 줄은 틀이 없고 순서가 크기로 읽힌다 ③ 상세는 하위 화면 틀 ④ 채운 단추는 한 모양 ⑤ 층 순서.
   */
  const ED = JSON.parse(read("lib/look/editorial.json")), OWN_ROW = ED.row.line;
  const taps = (css: string, selector: string) => assert.ok(parseFloat(decl(css, selector)["min-height"] ?? decl(css, selector).height) >= parseFloat(ED.tab.tap), `${selector}: 누르는 자리 ${ED.tab.tap} 이상`);

  await rule("X-14 고르기 = [맞추기] 창 안의 줄(업종 · 단계 · 비용 · 순서) — 알약 칩 없음 · 휴대폰 고르기 창 · 누르는 자리 44", () => {
    const src = read(SECTION), bar = read("app/plan/explore/ExploreBar.tsx"), css = read("app/plan/explore/explore.module.css"), field = read("app/plan/explore/startup-info.module.css");
    assert.match(src, /mark: \{ "data-showcase-filter": item\.id \}/, "고르기마다 이름표"); assert.match(bar, /<label key=\{item\.id\} className=\{info\.profileField\} \{\.\.\.item\.mark\}>/, "고르기 = 이름표가 붙은 고르기");
    assert.match(bar, /<select className=\{info\.control\} aria-label=\{item\.label\}/, "휴대폰의 고르기 창을 쓴다(지어낸 펼침 판이 아니다)");
    assert.ok(!/explore\.chip|styles\.chip/.test(src + bar), "알약 칩이 남아 있어요");
    taps(field, ".profileField"); taps(field, ".control"); taps(css, ".tune"); taps(css, ".partRow"); taps(css, ".part");
    const on = decl(css, ".tune[data-on] span"); assert.equal(on["font-weight"], "700"); assert.ok(!on.background, "고른 것은 바탕이 아니라 굵기와 밑줄로");
    assert.equal(decl(field, ".control")["font-size"], ED.input.size, "고르기 글 16 — 아이폰이 화면을 키우지 않게");
  });

  await rule("X-14 사업 줄 = 사진 72 + 글 — 틀 없음 · 가는 줄 · 이름이 가장 크고 회색 글은 우리 회색(4.5 이상) · 첫 사업은 큰 사진", () => {
    const css = read(CSS), src = read(SECTION), size = (selector: string) => parseFloat(decl(css, selector)["font-size"]);
    const card = decl(css, ".card");
    assert.ok(!card.border && !card["border-radius"] && !card.background, "줄에 판을 깔지 않는다"); assert.equal(card["grid-template-columns"], `${ED.photo.thumb} minmax(0, 1fr)`);
    assert.equal(decl(css, ".list > li")["border-bottom"], OWN_ROW, "줄 사이 구분선");
    const name = decl(css, ".name"); assert.equal(name["font-size"], ED.head.row); assert.equal(name["font-weight"], "700"); assert.equal(name.color, "var(--ui-ink)");
    assert.ok(size(".name") > size(".line") && size(".line") >= size(".facts") && size(".facts") > size(".meta"), "순서는 크기로 — 이름 > 한 줄 ≥ 돈 > 흐린 줄");
    for (const selector of [".facts", ".meta"]) assert.equal(decl(css, selector).color, "var(--ui-sub)", selector);
    const photo = decl(css, ".photo"); assert.equal(photo.width, ED.photo.thumb); assert.equal(photo.height, ED.photo.thumb); assert.equal(photo["border-radius"], ED.button.radius);
    const lead = decl(css, ".leadPhoto"); assert.equal(lead["aspect-ratio"], ED.photo.lead); assert.equal(lead["border-radius"], ED.button.radius); assert.equal(decl(css, ".lead .name")["font-size"], ED.head.lead);
    assert.match(tag(src, 'data-showcase-cover=""'), /^<img className=\{lead \? styles\.leadPhoto : styles\.photo\} src=\{showcasePhoto\(business\.id\)\} alt=""/, "목록 그림 = 그 사업의 사진");
    assert.match(src, /HUB_TEXT\.photoNote/, "지어낸 사업의 사진이라고 화면에 적는다");
  });

  await rule("X-15 상세 = 하위 화면(← 원 44 + 가운데 제목 · 탭 줄 없음) — 둘러보기로 돌아간다 · 들어가는 동안도 같은 틀", () => {
    const src = read(DETAIL), loading = read("app/plan/explore/showcase/[id]/loading.tsx"), missing = read("app/plan/explore/showcase/[id]/not-found.tsx");
    assert.match(src, /<SubScreen id="showcase" title=\{SHOWCASE_DETAIL_TITLE\} tone="white" back=\{SHOWCASE_BACK\}>/, "하위 화면 틀(흰 종이 — 층은 가는 줄로 나눈다)");
    assert.match(src, /SHOWCASE_BACK = \{ href: "\/plan\/explore#showcase", label: "찾아보기로 돌아가기" \}/); // 탭 이름은 우리 모양 표(own-look tabs.names)
    assert.ok(!/TalkSideScreen/.test(src), "탭 줄이 남은 옆 화면 틀(TalkSideScreen)이 남아 있어요");
    assert.ok(!/data-showcase-back/.test(src), "글자 '← 둘러보기' 단추가 남아 있어요(← 원이 대신한다)");
    for (const [name, other] of [["들어가는 동안", loading], ["없는 번호", missing]] as const) assert.match(other, /<SubScreen id="showcase"[^>]*tone="white"/, `${name}도 같은 하위 화면 틀 · 같은 바탕`);
    assert.match(read("app/plan/my/SubScreen.tsx"), /back\?: \{ href: string; label: string \}/, "하위 화면 틀이 돌아갈 곳을 받는다");
  });

  await rule("X-15 · X-16 채운 단추 = 검정 네모 48 한 모양(explore .sheetStart) · 못 누를 때 옅은 바탕 · 나머지는 가는 테나 글자 단추", () => {
    const detail = read(DETAIL), css = read(CSS), start = decl(read("app/plan/explore/explore.module.css"), ".sheetStart"), shape = decl(read("app/plan/explore/explore.module.css"), ".sheetStart, .sheetSoon");
    assert.equal(start.background, ED.button.fill); assert.equal(start.color, ED.button.onFill); assert.equal(shape["border-radius"], ED.button.radius); assert.equal(shape.height, px(V.primary.height));
    assert.match(tag(detail, 'data-showcase-dock-start=""'), /^<Link href=\{start\} className=\{explore\.sheetStart\}/, "[이 사업처럼 시작하기](아래 고정)");
    assert.match(tag(read("app/plan/explore/showcase/[id]/OwnerSheet.tsx"), 'data-showcase-owner-close=""'), /^<button type="button" className=\{`\$\{explore\.sheetStart\} \$\{styles\.press\}`\}/, "프로필 시트 [닫기]");
    for (const [src, marker] of [[detail, 'data-showcase-action="collab"'], [detail, 'data-showcase-action="question"']] as const)
      assert.match(tag(src, marker), /^<button type="button" className=\{`\$\{explore\.sheetStart\} \$\{styles\.press\}`\}/, `${marker}: 채운 단추가 아니에요`);
    for (const marker of ['data-showcase-action="pledge"', 'data-showcase-action="pledge-cancel"']) assert.match(tag(detail, marker), /^<button type="button" className=\{styles\.plain\}/, `${marker}: 가는 테 네모 — 채운 단추는 아래 고정 하나`);
    const off = decl(css, ".press:disabled"); assert.equal(off.background, "var(--ui-chip)"); assert.equal(off.color, "var(--ui-sub)");
    assert.equal(decl(css, ".press").border, "0");
    const plain = decl(css, ".take, .plain"); assert.equal(plain.border, ED.button.outline); assert.equal(plain["border-radius"], ED.button.radius); assert.equal(plain.background, "transparent"); taps(css, ".take, .plain");
  });

  await rule("X-15 · X-16 켜고 끄는 것 = 글자 단추 — 저장 · 협업 종류. 눌림은 읽는 사람에게도 · 굵기와 밑줄로 보인다", () => {
    const detail = read(DETAIL), css = read(CSS);
    assert.ok(!/data-showcase-action="(?:cheer|regular)"/.test(detail), "마음에 든 사업은 [관심 저장] 하나로 — 응원 · 단골 단추를 늘어놓지 않는다");
    for (const marker of ['data-showcase-action="save"', "data-showcase-collab="]) {
      const found = tag(detail, marker);
      assert.match(found, /^<button (?:key=\{[^}]+\} )?type="button" className=\{styles\.textButton\}/, `${marker}: 글자 단추가 아니에요 — ${found.slice(0, 80)}`);
      assert.match(found, /aria-pressed=/, `${marker}: 눌림 상태`);
    }
    taps(css, ".textButton");
    const on = decl(css, ".textButton[aria-pressed=true]"); assert.equal(on["font-weight"], "700"); assert.equal(on["text-decoration-color"], ED.tab.decoration); assert.equal(on["text-decoration-thickness"], ED.tab.decorationSize);
  });

  await rule("X-16 모은 돈 막대 = 가는 막대 하나(바탕 · 채움은 사용량 막대와 같은 토큰)", () => {
    const css = read(CSS), bar = decl(css, ".bar");
    assert.ok(parseFloat(bar.height) <= 4, "두꺼운 막대가 아니다"); assert.equal(bar.background, "var(--ui-meter)"); assert.ok(!bar["border-radius"], "둥근 끝 없음"); assert.equal(decl(css, ".bar span").background, "var(--ui-ink)");
  });

  await rule("X-17 상세 층 = 가는 줄로 나눈 구역 · 큰 이름 26 · 값 줄 · 층 순서(사진 → 시작 노트 → 어떤 사업 → 하는 사람 → 모집 → 위험 → 소식 → 더 하기) · 아래 고정 하나", () => {
    const css = read(CSS), detail = read(DETAIL);
    const layer = decl(css, ".layer");
    assert.ok(!layer.background && !layer["border-radius"], "층은 카드가 아니다"); assert.equal(layer["border-bottom"], OWN_ROW);
    assert.equal(decl(css, ".layer h2")["font-size"], ED.head.section); assert.equal(decl(css, ".title h2")["font-size"], ED.head.name); assert.equal(decl(css, ".figure b")["font-size"], ED.head.money);
    const art = decl(css, ".art"); assert.equal(art["aspect-ratio"], ED.photo.lead); assert.equal(art.width, ED.photo.bleed, "사진은 화면 폭 그대로");
    assert.equal(decl(css, ".rows div + div, .noteRows div + div")["border-top"], OWN_ROW);
    assert.equal(decl(css, ".noteRows [data-showcase-note-sum=profit] dd").color, "var(--ui-accent)", "초록은 남는 돈에만");
    assert.equal(decl(css, ".grid2")["grid-template-columns"], "repeat(2, minmax(0, 1fr))", "두 칸 격자");
    assert.ok(!/data-showcase-face|styles\.face/.test(detail + read("app/plan/explore/showcase/[id]/OwnerSheet.tsx")), "지어낸 사람의 얼굴 원 · 첫 글자 그림을 두지 않는다");
    for (const id of ["hero", "note", "about", "owner", "risks", "news", "more"]) assert.ok(detail.includes(`<section className={styles.layer} data-showcase-layer="${id}">`), `층 '${id}'`);
    for (const id of ["numbers", "rewards", "fee"]) assert.match(read(REWARD), new RegExp(`className=\\{styles\\.layer\\} data-showcase-layer="${id}"`), `층 '${id}'`);
    const order = ["hero", "note", "about", "owner", "<RewardPanel", "risks", "news", "more", "data-showcase-dock"].map((id) => detail.indexOf(id.startsWith("<") || id.startsWith("data-") ? id : `data-showcase-layer="${id}"`));
    assert.ok(order.every((at, index) => at > 0 && (index === 0 || at > order[index - 1])), "층 순서 — 돈(시작 노트)이 이야기보다 먼저");
    assert.equal(decl(css, ".dock").position, "sticky"); assert.equal(decl(css, ".dock").bottom, "0");
  });

  await rule("대화 — AI 말풍선 연달아: 이웃 쪽 왼쪽 모서리 6 · 바깥 20 · 타자 중 점 셋은 묶음 아님(앞과 12, 앞 모서리 그대로)", () => {
    const css = read("app/plan/talk/talk.module.css"), talk = read("app/plan/talk/Talk.tsx"), G = V.bubbleGroup;
    assert.equal(decl(css, ".ai")["border-radius"], px(G.outer), "바깥 모서리 20");
    // 한 turn 안(말풍선 여럿 · 말풍선 → 카드)과 turn 사이(2dp 로 붙은 AI 줄) 둘 다
    assert.equal(decl(css, ".turn > .ai:not(:first-child)")["border-top-left-radius"], px(G.joined), "같은 turn 안 위에 이웃이 있는 말풍선");
    assert.equal(decl(css, '.lines > [data-side="ai"]:not(.chips):not([data-typing]) + .turn > .ai:first-child')["border-top-left-radius"], px(G.joined), "앞 줄이 AI 인 첫 말풍선");
    assert.equal(decl(css, ".turn > .ai:not(:last-child)")["border-bottom-left-radius"], px(G.joined), "같은 turn 안 아래에 이웃(말풍선 · 카드)이 있는 말풍선");
    assert.equal(decl(css, '.lines > .turn:has(+ [data-side="ai"]:not(.chips):not([data-typing])) > .ai:last-child')["border-bottom-left-radius"], px(G.joined), "다음 줄이 AI(타자 중 제외)인 마지막 말풍선");
    assert.equal(decl(css, '.lines > [data-side="ai"] + [data-typing]')["margin-top"], px(G.typingGap), "타자 중 점 셋 — 앞 AI 와 12");
    assert.match(talk, /data-typing=\{typing \? "" : undefined\}/, "타자 중만 있는 줄에 이름표(:has 를 겹쳐 쓰지 않게)");
    assert.ok(!/:has\([^)]*:has\(/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), ":has 안에 :has — 브라우저가 규칙 전체를 버려요");
    assert.ok(!/\.me[^{]*border-(top|bottom)-right-radius/.test(css), "손님 쪽 연달아는 실측 대기(캡처 없음) — 지어내지 않는다");
  });

  rule("손님 말풍선 연달아 — 이은 쪽 모서리 6(대입: AI 쪽 16-3 실측)", () => {
  const css = readFileSync(new URL("../app/plan/talk/talk.module.css", import.meta.url), "utf8");
  const joined = `${V.bubbleGroup.joined}px`; // 실측 표 mv5/bubbleGroup.joined
  assert.ok(css.includes(`.lines > .mine + .mine > .me { border-top-right-radius: ${joined}; }`));
  assert.ok(css.includes(`.lines > .mine:has(+ .mine) > .me { border-bottom-right-radius: ${joined}; }`));
});

if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nall measured-values-5 rules passed");
}

void main();
