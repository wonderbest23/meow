import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";

/*
 * 실측 값 맞추기 5 — 사업 구경(14 문서 3장 X-14 · X-15 · X-16). 표 lib/talk/measured-values-5.json.
 * 참고 앱에 이 화면은 없다 — 같은 앱의 같은 종류 부품 실측만 쓴다(새 부품을 지어내지 않고, 이미 실측으로 만든 부품을 그대로 가져다 쓴다):
 *   X-14  업종 칩 = 둘러보기 칩(explore .chip) · 사업 줄 = 둘러보기 목록 줄(틀 없음 · 구분선 #E5E5E5 · 제목 18 굵게 · 설명 14 #7F7F7F · 흐린 줄 14 #B2B2B2)
 *   X-15  상세 = 하위 화면(R-LAYOUT-3: ← 원 44 + 가운데 제목 · 아래 탭 줄 없음) · [이 사업처럼 시작하기] = 검정 알약 48 · 응원 · 저장 · 단골 = 칩
 *   X-16  모의 투자 금액 · 협업 종류 = 칩 · [모의 투자하기] · [제안 남기기] · [질문 남기기] = 검정 알약 48(못 누를 때 '준비 중' 알약) · 모은 돈 막대 = 사용량 막대(8 · #EEE / #000)
 *   대화  AI 말풍선 연달아 — 이웃 쪽 왼쪽 모서리 6 · 바깥 20 · 타자 중 점 셋은 묶음 아님(앞과 12) — 참고 앱 캡처 16-3 등 픽셀(카드 담당에게서 넘어온 값)
 *   X-17  (2026-12-06) 상세 = 회색 하위 화면 위 흰 카드 층(모서리 20 · 카드 사이 12 · 안쪽 16 — 나 탭 카드) · 얼굴 원 = 사람 탭 얼굴 40 · 사업 이름 21 굵게 ·
 *         값 줄(왼쪽 17 · 오른쪽 15 · 줄 53) · 아래 고정 검정 알약 하나. 예전 '실측 대기' 부품(고르기 상자 · 배지 · 펼침 단추 · 테두리 판 · 경고 띠)은 없앴다 —
 *         틀 안 화면은 틀 부품만(scripts/frame-vocabulary.test.ts).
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

const SECTION = "app/plan/explore/ShowcaseSection.tsx", DETAIL = "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx", INVEST = "app/plan/explore/showcase/[id]/InvestPanel.tsx";
const CSS = "app/plan/explore/showcase.module.css";

async function main() {
  await rule("X-14 업종 칩 = 둘러보기 칩(explore .chip) · 칩 사이 8", () => {
    const src = read(SECTION);
    assert.match(src, /import explore from "\.\/explore\.module\.css"/, "둘러보기 칩 부품을 그대로 가져온다");
    const chip = tag(src, "data-showcase-chip=");
    assert.match(chip, /^<button (?:key=\{[^}]+\} )?type="button" className=\{explore\.chip\}/, `칩이 둘러보기 칩이 아니에요: ${chip.slice(0, 90)}`);
    assert.match(chip, /aria-pressed=/);
    assert.equal(decl(read(CSS), ".chips").gap, px(V.chip.gap));
  });

  await rule("X-14 사업 줄 = 둘러보기 목록 줄 — 틀 없음 · 위아래 16 · 구분선 #E5E5E5 · 제목 18/700/21 · 설명 14 #7F7F7F · 흐린 줄 14 #B2B2B2", () => {
    const css = read(CSS), R = V.row;
    const card = decl(css, ".card");
    assert.equal(card.border, "0", "테두리 판이 남아 있어요"); assert.ok(!card["border-radius"], "둥근 판 모서리가 남아 있어요"); assert.equal(card.padding, `${px(R.padY)} 0`);
    assert.equal(decl(css, ".list li + li")["border-top"], "1px solid var(--ui-hair)", `줄 사이 구분선 ${R.line}(--ui-hair)`);
    const name = decl(css, ".name"); assert.equal(name["font-size"], px(R.title)); assert.equal(name["font-weight"], String(R.titleWeight)); assert.equal(name["line-height"], px(R.titleLine)); assert.equal(name.color, "var(--ui-ink)");
    const line = decl(css, ".line"); assert.equal(line["font-size"], px(R.sub)); assert.equal(line.color, "var(--ui-sub)"); assert.equal(line.margin, `${px(R.gap)} 0 0`);
    for (const selector of [".card .meta", ".facts"]) { const faint = decl(css, selector); assert.equal(faint["font-size"], px(R.faint), selector); assert.equal(faint.color, "var(--ui-faint)", selector); }
  });

  await rule("X-15 상세 = 하위 화면(← 원 44 + 가운데 제목 · 탭 줄 없음) — 둘러보기로 돌아간다 · 들어가는 동안도 같은 틀", () => {
    const src = read(DETAIL), loading = read("app/plan/explore/showcase/[id]/loading.tsx");
    assert.match(src, /<SubScreen id="showcase" title=\{SHOWCASE_DETAIL_TITLE\} tone="gray" back=\{SHOWCASE_BACK\}>/, "하위 화면 틀(회색 바탕 — 카드 층이 놓인다)");
    assert.match(src, /SHOWCASE_BACK = \{ href: "\/plan\/explore#showcase", label: "찾아보기로 돌아가기" \}/); // 탭 이름은 우리 모양 표(own-look tabs.names)
    assert.ok(!/TalkSideScreen/.test(src), "탭 줄이 남은 옆 화면 틀(TalkSideScreen)이 남아 있어요");
    assert.ok(!/data-showcase-back/.test(src), "글자 '← 둘러보기' 단추가 남아 있어요(← 원이 대신한다)");
    assert.match(loading, /<SubScreen id="showcase"/, "들어가는 동안도 하위 화면 틀");
    assert.match(read("app/plan/my/SubScreen.tsx"), /back\?: \{ href: string; label: string \}/, "하위 화면 틀이 돌아갈 곳을 받는다");
  });

  await rule("X-15 · X-16 주 단추 = 검정 알약 48(explore .sheetStart) · 못 누를 때 '준비 중' 알약 값", () => {
    const detail = read(DETAIL), invest = read(INVEST), css = read(CSS);
    assert.match(tag(detail, 'data-showcase-dock-start=""'), /^<Link href=\{start\} className=\{explore\.sheetStart\} data-showcase-action="start"/, "[이 사업처럼 시작하기](아래 고정)");
    assert.match(tag(read("app/plan/explore/showcase/[id]/OwnerSheet.tsx"), 'data-showcase-owner-close=""'), /^<button type="button" className=\{`\$\{explore\.sheetStart\} \$\{styles\.press\}`\}/, "프로필 시트 [닫기]");
    for (const [src, marker] of [[detail, 'data-showcase-action="invest"'], [detail, 'data-showcase-action="invest-cancel"'], [detail, 'data-showcase-action="collab"'], [detail, 'data-showcase-action="question"']] as const)
      assert.match(tag(src, marker), /^<button type="button" className=\{`\$\{explore\.sheetStart\} \$\{styles\.press\}`\}/, `${marker}: 검정 알약 48 이 아니에요`);
    const off = decl(css, ".press:disabled"); assert.equal(off.background, "var(--ui-chip)"); assert.equal(off.color, "var(--ui-sub)");
    assert.equal(decl(css, ".press").border, "0");
  });

  await rule("X-15 · X-16 누름 칩 = 둘러보기 칩 — 응원 · 저장 · 단골 · 협업 종류 · 모의 투자 금액", () => {
    const detail = read(DETAIL), invest = read(INVEST);
    for (const [src, marker] of [[detail, 'data-showcase-action="cheer"'], [detail, 'data-showcase-action="save"'], [detail, 'data-showcase-action="regular"'], [detail, "data-showcase-collab="], [invest, "data-showcase-amount={value}"]] as const) {
      const found = tag(src, marker);
      assert.match(found, /^<button (?:key=\{[^}]+\} )?type="button" className=\{explore\.chip\}/, `${marker}: 칩이 아니에요 — ${found.slice(0, 80)}`);
      assert.match(found, /aria-pressed=/, `${marker}: 눌림 상태`);
    }
    assert.equal(decl(read(CSS), ".pickRow").gap, px(V.chip.gap));
  });

  await rule("X-16 모은 돈 막대 = 사용량 막대(8 · 바탕 #EEE · 채움 #000 · 둥근 끝)", () => {
    const css = read(CSS), M = V.meter;
    const bar = decl(css, ".bar"); assert.equal(bar.height, px(M.height)); assert.equal(bar.background, "var(--ui-meter)"); assert.equal(bar["border-radius"], "999px");
    assert.equal(decl(css, ".bar span").background, "var(--ui-ink)");
  });

  await rule("X-17 상세 층 = 흰 카드(모서리 20 · 사이 12 · 안쪽 16) · 얼굴 원 40 · 이름 21 굵게 · 값 줄 17 / 15 · 줄 53 · 아래 고정 알약 하나", () => {
    const css = read(CSS), detail = read(DETAIL), section = read(SECTION);
    const layer = decl(css, ".layer");
    assert.equal(layer["border-radius"], px(mv("doc10/2-7/card.radius"))); assert.equal(layer.padding, px(mv("doc10/2-7/card.side"))); assert.equal(layer.background, "var(--ui-card)");
    assert.equal(decl(css, ".detail").gap, px(mv("doc10/2-7/card.gap")));
    const face = decl(css, ".face");
    assert.equal(face.width, px(mv("talk/people.face"))); assert.equal(face.height, px(mv("talk/people.face"))); assert.equal(face["border-radius"], "50%"); assert.equal(face.background, "var(--ui-chip)"); assert.equal(face["font-size"], px(mv("talk/people.nameText")));
    const name = decl(css, ".title h1"); assert.equal(name["font-size"], px(mv("doc10/12-4/name.fontSize"))); assert.equal(name["font-weight"], "700");
    assert.equal(decl(css, ".rows div")["min-height"], px(mv("doc10/2-7/row.height")));
    assert.equal(decl(css, ".rows dt")["font-size"], px(mv("mv2/switchRow.title"))); const value = decl(css, ".rows dd"); assert.equal(value["font-size"], px(mv("mv2/valueRow.value"))); assert.equal(value.color, "var(--ui-value)");
    assert.equal(decl(css, ".grid2")["grid-template-columns"], "repeat(2, minmax(0, 1fr))", "두 칸 격자");
    assert.equal(decl(css, ".card")["grid-template-columns"], `${px(mv("doc10/2-4/row.emojiSize"))} minmax(0, 1fr)`, "목록 줄 = 왼쪽 원 40 + 글"); assert.equal(Number(mv("doc10/2-4/row.emojiSize")) + parseFloat(decl(css, ".card")["column-gap"]), Number(mv("doc10/2-4/row.textLeft")) - Number(mv("doc10/2-4/divider.side")), "원 → 글 = 글 시작 71 − 좌우 16");
    assert.match(tag(detail, 'data-showcase-face=""'), /^<span className=\{styles\.face\}/, "얼굴 원(상세의 하는 사람)");
    // 목록 줄 왼쪽은 사업 대표 그림 표지(2026-12-08 — 하는 사람 첫 글자 대신 무슨 사업인지): 같은 40 칸 · 타일 모서리 16(잰 값)
    assert.match(tag(section, 'data-showcase-cover=""'), /^<span className=\{styles\.cover\}/, "대표 그림 표지");
    const cover = decl(css, ".cover"); assert.equal(cover.width, px(mv("doc10/2-4/row.emojiSize"))); assert.equal(cover.height, px(mv("doc10/2-4/row.emojiSize"))); assert.equal(cover["border-radius"], px(mv("tokens/radius.radiusTile")));
    for (const id of ["hero", "owner", "about", "note", "risks", "news", "backers", "more"]) assert.match(detail, new RegExp(`className=\\{[^}]*styles\\.layer[^}]*\\} data-showcase-layer="${id}"`), `층 '${id}' 이 카드`);
    for (const id of ["numbers", "returns", "fee"]) assert.match(read(INVEST), new RegExp(`className=\\{styles\\.layer\\} data-showcase-layer="${id}"`), `층 '${id}' 이 카드`);
    const order = ["hero", "owner", "about", "note", "<InvestPanel", "risks", "news", "backers", "more", "data-showcase-dock"].map((id) => detail.indexOf(id.startsWith("<") || id.startsWith("data-") ? id : `data-showcase-layer="${id}"`));
    assert.ok(order.every((at, index) => at > 0 && (index === 0 || at > order[index - 1])), "층 순서: 맨 위 → 하는 사람 → 어떤 사업 → 시작 노트 → 숫자 · 수익 · 수수료 → 위험 → 소식 → 참여한 사람들 → 더 하기 → 아래 고정");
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
