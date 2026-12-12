import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 가격 비교 카드의 줄(사진 없는 줄)은 가격 · 이름을 자르지 않는다 — 길면 줄을 바꾸고, 출처 사이트는 가격 아래 제 줄. [모두 보기]에서도 같고, 사진이 없는 줄은 빈 회색 그림 칸이 아니라 글 목록.
 * 2026-12-09 손님 대화 점검 5차 10 · 11 · 12: "1년 240,000원(월 20,000원꼴) · 월 결제 …" 처럼 가격 글이 카드 안 · 모두 보기에서 … 로 잘렸고, 모두 보기 격자는 빈 회색 그림 칸이었다.
 * 사진 있는 상품 줄(맡긴 일의 상품 비교 — 참고 앱 실측: 이름 · 값 한 줄 …)은 그대로 둔다. 칸(실제 AI 0):
 *   1) 카드 자료 — 가격 비교 줄의 sub 는 가격 글 그대로(출처는 source 로 따로) · 가격 글이 줄 상한 안에서 잘리지 않는다
 *   2) 카드 화면 — 가격과 출처가 서로 다른 줄(요소) · 사진 없는 줄의 이름 · 가격은 한 줄 묶기 · … 자르기가 풀려 있다 · 사진 있는 줄은 실측대로
 *   3) 모두 보기 — 사진이 하나도 없으면 격자 대신 글 목록(빈 그림 칸 없음) · 목록의 이름 · 가격은 자르지 않는다 · 사진 있는 상품은 격자 그대로
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const css = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");
/** 그 선택자가 든 규칙 몸(여러 선택자 묶음 포함) */
const blockWith = (source: string, selector: string) => {
  for (const hit of source.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (hit[1]!.split(",").map((part) => part.trim()).includes(selector)) return hit[2]!;
  return null;
};
const prop = (body: string | null, name: string) => body?.match(new RegExp(`(?:^|[;{\\s])${name}:\\s*([^;]+);`))?.[1]?.trim() ?? null;
const cuts = (body: string | null) => prop(body, "white-space") === "nowrap" || prop(body, "text-overflow") === "ellipsis";

async function main() {
  const tools = await import("../lib/providers/tools");
  const { matchService } = await import("../lib/providers/services");
  const { COMPARE_LIMITS } = await import("../lib/talk/compare");
  const office = matchService("비상주 사무실");
  const PRICE = "1년 240,000원(월 20,000원꼴) · 월 결제 25,000원";
  const card = tools.priceCompareCard(office, "비상주 · 소호 사무실", "서울 전체", [
    { name: "코워크시티 서울 강남구청 직영점", price: PRICE, url: "https://www.coworkcity.co.kr/offices/1" },
    { name: "작심스페이스 신설동역점 아주 긴 이름의 지점", price: "1년 250,000원(월 20,833원꼴)", url: "https://zaksimspace.co.kr/locations/2" },
  ], "c")!;

  await rule("1) 카드 자료 — sub 는 가격 글 그대로, 출처는 source 로 따로", () => {
    const item = card.compare.items[0] as { sub: string; source?: string };
    assert.equal(item.sub, PRICE, `가격 글이 바뀌거나 잘렸다: ${item.sub}`);
    assert.equal(item.source, "coworkcity.co.kr", "출처 사이트는 source");
    assert.ok(PRICE.length <= COMPARE_LIMITS.sub, "가격 글이 줄 상한 안");
  });

  await rule("2) 카드 화면 — 가격 · 출처는 다른 요소, 사진 없는 줄의 이름 · 가격은 자르지 않는다 · 사진 있는 줄은 실측대로", () => {
    (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
    const { TalkCompareCard } = Module.createRequire(import.meta.url)("../components/talk-compare-card") as typeof import("../components/talk-compare-card");
    // 줄바꿈 묶음 글자(U+2060 · U+00A0 — lib/talk/line-breaks.ts, 2026-12-10 점검 8차)는 보이지 않는 글자라 빼고 본다
    // 괄호 둘레 줄이 안 바뀌는 묶음(<span data-nobreak> — components/bound-text.tsx, 2026-12-10 점검 9차)도 같은 요소 안의 글이라 벗기고 본다
    // 넓은 낱말을 나눈 줄바꿈 자리(<wbr/> — 2026-12-10 점검 11차 '240,000원' | '(월 20,000원꼴)')도 보이지 않는 표식이라 뺀다
    // 묶음 뒤 사이 빈칸(<span data-gap> — 2026-12-10 점검 13차, 빈칸으로 시작하는 줄 막기)도 같은 요소 안의 글이라 벗기고 본다
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 사진 없는 줄은 같은 가격 요소 안에서 앞 금액만 크게, 나머지 글은 작은 글(<small>) — 글자는 그대로라 그 표식도 벗기고 본다
    const html = renderToStaticMarkup(createElement(TalkCompareCard, { compare: card.compare })).replace(/<\/?small>/g, "").replace(/<wbr\/>/g, "").replace(/<b [^>]*data-key-value="[^"]*"[^>]*>([^<]*)<\/b>/g, "$1").replace(/<span data-gap="" style="white-space:normal">([^<]*)<\/span>/g, "$1").replace(/<span data-nobreak="" style="white-space:nowrap">([^<]*)<\/span>/g, "$1").replace(/\u2060/g, "").replace(/\u00a0/g, " ");
    assert.match(html, /data-talk-compare-price="">1년 240,000원\(월 20,000원꼴\) · 월 결제 25,000원</, "가격 글 한 요소에 그대로");
    assert.match(html, /data-talk-compare-source="">coworkcity\.co\.kr</, "출처는 제 요소");
    const sheet = css("components/talk-compare-card.module.css");
    for (const selector of [".item:not([data-photo]) .name", ".item:not([data-photo]) .sub"]) {
      const body = blockWith(sheet, selector);
      assert.ok(body, `${selector} 규칙`);
      assert.equal(prop(body, "white-space"), "normal", `${selector} 줄 바꿈`);
      assert.notEqual(prop(body, "text-overflow"), "ellipsis", `${selector} … 없음`);
    }
    assert.ok(cuts(blockWith(sheet, ".name")), "사진 있는 상품 줄의 이름은 실측대로 한 줄 …(바꾸지 않는다)");
  });

  await rule("3) 모두 보기 — 사진이 없으면 글 목록(빈 그림 칸 없음) · 자르지 않음 · 사진 있는 상품은 격자", () => {
    const source = read("components/talk-compare-all.tsx").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    const list = source.indexOf("!compare.items.some((item) => item.image) && <ol className={styles.list}"), grid = source.indexOf("compare.items.some((item) => item.image) && <ol className={styles.grid}");
    assert.ok(list > 0, "사진 없는 상품은 글 목록");
    assert.ok(grid > 0, "사진 있는 상품만 격자");
    const listPart = source.slice(list, grid);
    assert.doesNotMatch(listPart, /styles\.photo|data-empty/, "글 목록에 그림 칸 없음");
    assert.match(listPart, /data-talk-compare-price/, "목록에 가격");
    const sheet = css("components/talk-compare-all.module.css");
    for (const selector of [".listName", ".listSub"]) assert.ok(blockWith(sheet, selector) && !cuts(blockWith(sheet, selector)), `${selector} 은 자르지 않는다`);
  });

  // 2026-12-10 손님 대화 점검 6차 7 · 10 · 12: 모두 보기 머리의 긴 제목('대구 수성구 세무 기장료 …')이 … 로 잘렸다 — 제목은 줄을 바꾼다
  await rule("4) 모두 보기 머리 제목 · 카드 제목은 자르지 않는다(줄 바꿈)", () => {
    const all = css("components/talk-compare-all.module.css");
    const title = blockWith(all, ".title");
    assert.ok(title, ".title 규칙");
    assert.ok(!cuts(title), `모두 보기 제목이 잘린다: ${title}`);
    assert.notEqual(prop(title, "overflow"), "hidden", "모두 보기 제목 overflow hidden 없음");
    const heading = blockWith(all, ".heading");
    assert.ok(!heading || !cuts(heading), ".heading 도 자르지 않는다");
    const card = css("components/talk-compare-card.module.css");
    for (const selector of [".title", ".head .title"]) { const body = blockWith(card, selector); if (body) assert.ok(!cuts(body), `카드 ${selector} 가 잘린다: ${body}`); }
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-rows-readable: all rules passed");
}
void main();
