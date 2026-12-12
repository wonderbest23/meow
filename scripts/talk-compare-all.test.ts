import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";

/*
 * 표 카드 [모두 보기] — 참고 앱 실측(2026-12-06, 저장소 밖 측정 폴더 02 · 08-long. 값은 lib/measured/registry.json compare-all/*):
 *   카드에는 상품 셋 + 맨 아래 흰 알약 [모두 보기] → 앱 안 새 화면(같은 표를 큰 글씨로 + 상품 두 칸 격자). ‹ 로 대화로.
 * 일반 규칙(실제 AI 0):
 *   1) 카드의 상품 줄 수 = 실측(셋) — 자료는 그대로(새 화면이 전부 보인다), 카드만 줄인다
 *   2) [모두 보기]는 상품이 있을 때만 · 누르면 새 화면 · 알약 모양 = 실측(높이 · 위 간격 · 둥근 끝 · 흰 바탕)
 *   3) 새 화면은 덮는 층 규칙을 따른다 — 뒤로 표(useDialogFocus → lib/client/back-stack.ts) · Esc · ‹ 모두 닫기 하나로, 몸(body)에 붙임 · 상태 표시줄 색
 *   4) 새 화면 모양 = 실측(좌우 · 표 줄 · 두 칸 격자 · 그림 높이 · 칸 사이) — 숫자는 표에서 읽는다
 *   5) 새 화면도 카드와 같은 자료만(이미 거른 cleanCompare) · 상품 링크 안전(새 창 · noopener · 그림 referrer 없음)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const block = (css: string, selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `CSS 에 ${selector} 가 없어요`);
  return css.slice(at, css.indexOf("}", at));
};
const prop = (css: string, selector: string, name: string) => block(css, selector).match(new RegExp(`[;{\\s]${name}:\\s*([^;]+);`))?.[1].trim() ?? "";
const pxOf = (value: string) => Number(value.match(/^(-?\d+(?:\.\d+)?)px$/)?.[1] ?? NaN);

async function main() {
  const { COMPARE_CARD_ITEMS, COMPARE_ALL_TEXT, compareHasAll, cleanCompare, COMPARE_LIMITS } = await import("../lib/talk/compare");
  const card = read("components/talk-compare-card.tsx"), cardCss = read("components/talk-compare-card.module.css");
  const all = read("components/talk-compare-all.tsx"), allCss = read("components/talk-compare-all.module.css");

  await rule("1) 카드의 상품 줄 수 = 실측(셋) — 자료는 그대로 두고 카드에서만 줄인다", () => {
    assert.equal(COMPARE_CARD_ITEMS, mv("compare-all/card.items"), "카드 상품 줄 수 = 실측");
    assert.ok(COMPARE_LIMITS.items > COMPARE_CARD_ITEMS, "자료 상한이 카드 줄 수보다 커야 [모두 보기]에 더 보인다");
    assert.match(card, /compare\.items\.slice\(0, COMPARE_CARD_ITEMS\)\.map\(/, "카드는 앞에서 COMPARE_CARD_ITEMS 개만 그린다");
    assert.equal((card.match(/compare\.items\.map\(/g) ?? []).length, 0, "카드가 상품 전부를 그리는 다른 길이 없다");
    assert.match(all, /compare\.items\.map\(/, "새 화면은 상품 전부");
  });

  await rule("2) [모두 보기]는 상품이 있을 때만 · 누르면 새 화면 · 알약 = 실측", () => {
    const base = { title: "비교", columns: ["상품", "가격"], rows: [{ name: "가", value: "1원" }] };
    const item = (n: number) => ({ name: `상품 ${n}`, sub: `${n}원`, url: `https://shop.example/p/${n}` });
    assert.equal(compareHasAll(cleanCompare({ ...base, items: [] })!), false, "상품 없음 → 알약 없음");
    assert.equal(compareHasAll(cleanCompare({ ...base, items: [item(1)] })!), true, "상품 하나여도 → 알약(새 화면은 큰 표 · 큰 그림)");
    assert.equal(compareHasAll(cleanCompare({ ...base, items: [1, 2, 3, 4, 5].map(item) })!), true);
    assert.match(card, /\{compareHasAll\(compare\) && <button type="button" className=\{styles\.all\} onClick=\{\(\) => setAll\(true\)\} data-talk-compare-all-open="">\{COMPARE_ALL_TEXT\.open\}<\/button>\}/, "알약은 compareHasAll 일 때만 · 누르면 열림");
    assert.match(card, /\{all && <TalkCompareAll compare=\{compare\} onClose=\{\(\) => setAll\(false\)\} \/>\}/, "새 화면에 카드와 같은 자료 · 닫기 = 다시 카드");
    assert.ok(card.indexOf("data-talk-compare-all-open") > card.indexOf("data-talk-compare-items"), "알약은 카드 맨 아래(상품 줄 뒤)");
    assert.equal(COMPARE_ALL_TEXT.open, "모두 보기");
    assert.equal(pxOf(prop(cardCss, ".all", "height")), mv("compare-all/pill.height"), "알약 높이 = 실측");
    assert.match(prop(cardCss, ".all", "margin"), new RegExp(`^${mv("compare-all/pill.gap")}px 0 0$`), "마지막 상품 줄 아래 = 실측");
    assert.equal(pxOf(prop(cardCss, ".all", "border-radius")), mv("compare-all/pill.radius"), "양끝 둥근 = 실측");
    assert.equal(prop(cardCss, ".all", "width"), "100%", "카드 안쪽 폭 가득");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 흰 카드 위 옅은 회색 알약(lib/look/ours.json toss --tl-inset) — 표가 없을 때 실측 흰 바탕
    assert.equal(prop(cardCss, ".all", "background").toUpperCase(), `VAR(--TL-INSET, ${mv("compare-all/pill.background")})`, "토스식 표 --tl-inset(표가 없으면 실측 흰 바탕)");
    assert.equal(prop(cardCss, ".all", "color").toUpperCase(), mv("compare-all/pill.color"));
  });

  await rule("3) 새 화면은 덮는 층 규칙 — 뒤로 표 · Esc · ‹ 가 모두 닫기 하나 · 몸에 붙임 · 상태 표시줄 색", () => {
    assert.match(all, /const ref = useDialogFocus<HTMLDivElement>\(true, \{ onEscape: onClose \}\);/, "useDialogFocus(뒤로 표에 오른다) · Esc = onClose");
    assert.match(read("components/use-dialog-focus.ts"), /useBackLayer\(open && Boolean\(options\.onEscape\)/, "useDialogFocus 가 Esc 닫기를 뒤로 표에 올린다(lib/client/back-stack.ts)");
    assert.match(all, /<div ref=\{ref\} className=\{styles\.all\} role="dialog" aria-modal="true"/, "모달 창(초점 가둠)");
    assert.match(all, /onClick=\{onClose\} data-talk-compare-all-back=""/, "‹ = 같은 닫기");
    assert.match(all, /aria-label=\{COMPARE_ALL_TEXT\.back\}/, "‹ 에 이름");
    assert.match(all, /createPortal\(<div className=\{`\$\{theme\.tokens\} plan-ui`\}>[\s\S]*document\.body\)/, "몸(body)에 바로 — 대화 줄 상자에 갇히지 않게");
    assert.match(all, /data-screen-bg="white"[\s\S]*<ScreenBackdrop \/>/, "상태 표시줄 · 홈 막대 자리 = 흰 바탕");
    assert.match(prop(allCss, ".all", "position"), /^fixed$/); assert.match(prop(allCss, ".all", "inset"), /^0$/, "화면 전체");
    assert.match(prop(allCss, ".all", "overflow-y"), /^auto$/, "길면 화면 안에서 밀어 본다");
    assert.match(prop(allCss, ".all", "padding"), /env\(safe-area-inset-top\)[\s\S]*env\(safe-area-inset-bottom\)/, "위아래 안전 영역");
    assert.equal(pxOf(prop(allCss, ".back", "width")), mv("compare-all/back.size")); assert.equal(pxOf(prop(allCss, ".back", "height")), mv("compare-all/back.size"));
  });

  await rule("4) 새 화면 모양 = 실측(좌우 · 표 줄 · 두 칸 격자 · 그림 높이 · 칸 사이)", () => {
    assert.match(prop(allCss, ".body", "padding"), new RegExp(`^0 ${mv("compare-all/page.side")}px$`), "좌우 = 실측");
    assert.equal(pxOf(prop(allCss, ".head2, .row", "min-height")), mv("compare-all/table.row"), "표 줄 높이 = 실측");
    assert.doesNotMatch(block(allCss, ".head2, .row"), /[;{\s]border(-top|-bottom)?:/, "표 줄 선 없음(실측)");
    assert.equal(prop(allCss, ".grid", "grid-template-columns"), `repeat(${mv("compare-all/grid.columns")}, minmax(0, 1fr))`, "두 칸(실측)");
    assert.equal(pxOf(prop(allCss, ".grid", "column-gap")), mv("compare-all/grid.columnGap"), "칸 사이 = 실측");
    assert.equal(pxOf(prop(allCss, ".grid", "row-gap")), mv("compare-all/grid.rowGap"), "줄 사이 = 실측");
    assert.equal(pxOf(prop(allCss, ".photo", "height")), mv("compare-all/grid.image"), "그림 높이 = 실측");
    assert.match(prop(allCss, ".photo", "object-fit"), /^cover$/);
    assert.equal(pxOf(prop(allCss, ".title", "font-size")), mv("compare-all/title.font"), "제목 글(추정 — 표의 unmeasured 줄)");
    assert.match(prop(allCss, ".name", "text-overflow"), /^ellipsis$/, "긴 이름은 한 줄 …");
  });

  await rule("5) 같은 자료만 · 상품 링크 안전(새 창 · noopener · 그림 referrer 없음)", () => {
    assert.match(all, /\{ compare, onClose \}: \{ compare: TalkCompare; onClose\(\): void \}/, "받는 것은 카드와 같은 TalkCompare(이미 거른 것)");
    assert.doesNotMatch(all, /fetch\(|dangerouslySetInnerHTML/, "새 화면이 따로 읽거나 글을 HTML 로 넣지 않는다");
    for (const anchor of all.match(/<a [^>]*>/g) ?? []) assert.match(anchor, /target="_blank" rel="noopener noreferrer"/, `새 창 · noopener — ${anchor.slice(0, 60)}`);
    for (const img of all.match(/<img [^>]*\/>/g) ?? []) assert.match(img, /referrerPolicy="no-referrer"/, "그림 referrer 없음");
    assert.match(all, /COMPARE_KEYCAPS\[index\]/, "번호 이모지(카드와 같은 차례)");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("talk-compare-all: 표 카드 [모두 보기] 규칙 통과");
}
void main();
