import assert from "node:assert/strict";
import { lightCss } from "./lib/light-css";
import { readFileSync } from "node:fs";

/*
 * 비교 카드 — 참고 앱이 쿠팡 일에서 낸 '비교 카드'(표 + 상품 줄)를 실측 값 그대로(명세 16 §2 · 캡처 16-3 을 픽셀로 잰 값, 1dp = 1px).
 * 카드 값은 AI 의 말이 아니라 작업 서버가 준 자료(run.result.compare)에서 코드가 만든다 — 값을 지어낼 길이 없다.
 *   1) 카드 모양 실측 값(CSS)        2) 자료 거르기(길이 · https 주소만 · 줄 수 상한 · 줄바꿈 지움)
 *   3) 기기 저장 왕복(다시 거른다)    4) 결과 차례: 작업 서버 자료 → 카드(코드가 만든다) · 작업 서버 상태를 옮길 때 자료가 빠지지 않는다
 *   5) 화면 연결 · 링크 안전(새 창 · noopener · 그림 referrer 없음)
 */
const read = (path: string) => lightCss(readFileSync(path, "utf8"));
const rule = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `CSS 에 ${selector} 가 없어요`);
  return css.slice(at, css.indexOf("}", at));
};
const has = (block: string, prop: string, value: RegExp, why: string) => {
  const found = block.match(new RegExp(`(?:^|[;{\\s])${prop}:\\s*([^;]+);`));
  assert.ok(found && value.test(found[1].trim()), `${why} — ${prop}: ${found?.[1] ?? "없음"}`);
};
let failed = 0;
const check = async (name: string, body: () => void | Promise<void>) => {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${(error as Error).message.split("\n")[0]}`); }
};

const SAMPLE = {
  emoji: "💧", title: "생수 2L × 12개 최저가 비교", line: "많이 팔린 목록 기준으로 확인한 2L 12개입 최저가 3개예요.",
  columns: ["상품", "가격"],
  rows: [{ name: "가람 생수", value: "5,840원" }, { name: "나래 샘물", value: "5,990원" }, { name: "다솜 생수", value: "6,020원" }],
  items: [
    { name: "가람 생수 (2L × 12개)", sub: "5,840원 · 내일 도착", url: "https://shop.example/p/1", image: "https://img.example/1.jpg" },
    { name: "나래 샘물 (2L × 12개)", sub: "5,990원 · 내일 도착", url: "https://shop.example/p/2", image: "https://img.example/2.jpg" },
    { name: "다솜 생수 (2L × 12개)", sub: "6,020원 · 내일 도착", url: "https://shop.example/p/3", image: "https://img.example/3.jpg" },
  ],
};

async function main() {
await check("1) 카드 모양 — 참고 앱 실측 값(캡처 16-3)", () => {
  const css = read("components/talk-compare-card.module.css");
  const card = rule(css, ".card");
  // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
  has(card, "background", /^var\(--tl-card, #f4f4f4\)$/i, "묶음 = 토스식 표 --tl-card(회색 바탕 위 흰 판)");
  // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
  has(card, "border-radius", /^var\(--tl-card-radius, 20px\)$/, "모서리 = 토스식 표 --tl-card-radius");
  has(card, "padding", /^16px$/, "안쪽 16(글 · 표 · 사진이 카드 끝에서 16)");
  // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
  has(card, "max-width", /^var\(--tl-card-max, calc\(100% - 30px\)\)$/, "폭 = 토스식 표 --tl-card-max(표가 없으면 말풍선 최대 폭)");
  const title = rule(css, ".title");
  has(title, "font-size", /^16px$/, "제목 16"); has(title, "font-weight", /^600$/, "제목 굵게(600)"); has(title, "color", /^#000000$/i, "제목 #000");
  // 'n개 항목' 줄(실측 12 #AAAAAA)은 2026-12-11 사장님 결정으로 그리지 않는다 — 줄을 보면 아는 되풀이 글(data/talk/card-text.json · scripts/rule-card-text-plain.test.ts)
  assert.ok(!/^\.count\s*\{/m.test(css), "'n개 항목' 줄 모양이 없다");
  const line = rule(css, ".line");
  has(line, "font-size", /^15px$/, "설명 15"); has(line, "line-height", /^17px$/, "설명 줄 간격 17(두 줄 사이 17.1)"); has(line, "color", /^#000000$/i, "설명 #000");
  const head = rule(css, ".head");
  has(head, "font-size", /^15px$/, "표 머리 15"); has(head, "color", /^#aaaaaa$/i, "표 머리 #AAAAAA"); has(head, "border-bottom", /^1px solid #dbdbdb$/i, "머리 아래 1 #DBDBDB");
  const row = rule(css, ".row");
  has(row, "min-height", /^22px$/, "표 줄 22(줄 간격 22.1) — 한 줄일 때. 값이 두 줄이면 커진다(scripts/talk-card-readable.test.ts G2)"); has(row, "font-size", /^15px$/, "표 줄 15");
  has(rule(css, ".row .key"), "color", /^#707070$/i, "1등이 아닌 줄의 이름 #707070");
  has(rule(css, ".row .value"), "color", /^#000000$/i, "값(가격) #000");
  has(rule(css, ".row .value"), "text-align", /^right$/, "값은 오른쪽 정렬");
  const best = rule(css, ".row[data-best]");
  has(best, "font-size", /^16px$/, "1등 줄 16"); has(best, "font-weight", /^600$/, "1등 줄만 굵게");
  has(rule(css, ".row[data-best] .key"), "color", /^#000000$/i, "1등 줄 이름 #000");
  const items = rule(css, ".items");
  has(items, "gap", /^10px$/, "상품 줄 사이 10(사진 64 + 10 = 줄 간격 74)");
  const photo = rule(css, ".photo");
  has(photo, "width", /^64px$/, "사진 64"); has(photo, "height", /^64px$/, "사진 64"); has(photo, "border-radius", /^var\(--ui-r\)$/, "사진 모서리 = 새 모양");
  has(rule(css, ".item"), "gap", /^12px$/, "사진 → 글 12");
  const name = rule(css, ".name");
  has(name, "font-size", /^15px$/, "상품 이름 15"); has(name, "font-weight", /^600$/, "상품 이름 굵게(600)");
  has(name, "text-overflow", /^ellipsis$/, "상품 이름은 한 줄(… 자름)");
  const sub = rule(css, ".sub");
  has(sub, "font-size", /^14px$/, "가격 · 배송 14"); has(sub, "color", /^#7a7a7a$/i, "가격 · 배송 #7A7A7A");
  const chevron = rule(css, ".chevron");
  has(chevron, "width", /^16px$/, "› 16"); has(chevron, "color", /^#aaaaaa$/i, "› #AAAAAA");
});

await check("2) 자료 거르기 — 길이 · https 주소만 · 상한 · 줄바꿈", async () => {
  const { cleanCompare, COMPARE_LIMITS } = await import("../lib/talk/compare");
  const clean = cleanCompare(SAMPLE)!;
  assert.ok(clean, "맞는 자료는 카드가 된다");
  assert.equal(clean.rows.length, 3); assert.equal(clean.items.length, 3);
  assert.deepEqual(clean.columns, ["상품", "가격"]);
  assert.equal(cleanCompare({ ...SAMPLE, rows: [], items: [] }), null, "표 줄도 상품 줄도 없으면 카드가 없다");
  assert.equal(cleanCompare({ ...SAMPLE, title: "" }), null, "제목이 없으면 카드가 없다");
  assert.equal(cleanCompare("x"), null); assert.equal(cleanCompare(null), null);
  const bad = cleanCompare({ ...SAMPLE, items: [
    { ...SAMPLE.items[0], url: "javascript:alert(1)" },
    { ...SAMPLE.items[1], url: "http://shop.example/p/2" },
    { ...SAMPLE.items[2], image: "data:image/png;base64,AAAA" },
    { ...SAMPLE.items[0], url: "https://user:pw@shop.example/p/9" },
    { ...SAMPLE.items[0], name: "줄\n바꿈 이름" },
  ] })!;
  assert.equal(bad.items.length, 2, "https 가 아닌 주소 · 사용자 정보가 든 주소는 줄을 버린다");
  assert.equal(bad.items[0].image, undefined, "https 가 아닌 그림은 버리고 줄은 사진 없이 남는다(번호 이모지 칸)");
  assert.equal(bad.items[1].name, "줄 바꿈 이름", "줄바꿈은 띄어쓰기 하나로");
  const many = cleanCompare({ ...SAMPLE, rows: Array.from({ length: 30 }, (_, i) => ({ name: `상품 ${i}`, value: `${i}원` })), items: Array.from({ length: 30 }, () => SAMPLE.items[0]) })!;
  assert.equal(many.rows.length, COMPARE_LIMITS.rows, "표 줄 상한"); assert.equal(many.items.length, COMPARE_LIMITS.items, "상품 줄 상한");
  const long = cleanCompare({ ...SAMPLE, title: "가".repeat(500) })!;
  assert.equal(long.title.length, COMPARE_LIMITS.title, "제목 길이 상한");
  assert.equal(cleanCompare({ ...SAMPLE, emoji: "가나다" })!.emoji, undefined, "이모지 칸에는 이모지 하나만");
  assert.deepEqual(cleanCompare({ ...SAMPLE, columns: ["상품"] })!.columns, ["", ""], "머리가 둘이 아니면 빈 머리");
});

await check("3) 기기 저장 왕복 — 저장소에서 읽을 때 다시 거른다", async () => {
  const { compareCard } = await import("../lib/talk/compare");
  const { cleanTalkCard } = await import("../lib/talk/storage");
  const card = compareCard(SAMPLE, "c1")!;
  assert.equal(card.kind, "compare");
  assert.deepEqual(cleanTalkCard(JSON.parse(JSON.stringify(card))), card, "그대로 돌아온다");
  const planted = JSON.parse(JSON.stringify(card)); planted.compare.items[0].url = "javascript:alert(1)";
  const back = cleanTalkCard(planted);
  assert.ok(back && back.kind === "compare" && back.compare.items.length === 2, "저장소에서 고친 나쁜 주소는 버린다");
});

await check("4) 결과 차례 — 작업 서버 자료로 코드가 카드를 만든다(AI 말이 아니다)", async () => {
  const { workReport } = await import("../lib/talk/report");
  const done = workReport({ status: "done", result: { summary: "가장 싼 건 가람 생수 5,840원이에요.", compare: SAMPLE }, ended: null, goal: "생수 최저가" })!;
  assert.ok(done.card && done.card.kind === "compare" && done.card.compare.items.length === 3, "자료가 있으면 비교 카드");
  assert.ok(!done.state.includes("https://shop.example"), "주소 · 그림 주소는 AI 에게 가는 자료에 넣지 않는다");
  assert.equal(workReport({ status: "done", result: { summary: "끝" }, ended: null, goal: "x" })!.card, undefined, "자료가 없으면 카드 없음");
  assert.equal(workReport({ status: "failed", result: { summary: "x", compare: SAMPLE }, ended: "막힘", goal: "x" })!.card, undefined, "끝내지 못한 일은 카드 없음");
  const service = read("lib/agent/remote/service.ts");
  assert.match(service, /cleanCompare\(state\.result\.compare\)/, "작업 서버 상태를 옮길 때 비교 자료도 거른 뒤 옮긴다");
  const runner = read("lib/agent/run/runner.ts");
  assert.match(runner, /action\.compare/, "두뇌가 낸 비교 자료가 작업 결과에 들어간다");
  const route = read("app/api/talk/route.ts");
  assert.match(route, /if \(report\?\.card\) emit\(\{ type: "card", card: report\.card \}\);/, "결과 차례: 카드가 먼저, 그다음 AI 말(참고 앱 순서)");
});

await check("5) 화면 연결 · 링크 안전", async () => {
  const cards = read("app/plan/talk/TalkCards.tsx");
  assert.match(cards, /card\.kind === "compare"[\s\S]{0,200}<TalkCompareCard compare=\{card\.compare\} \/>/, "대화 카드에 비교 카드");
  const view = read("components/talk-compare-card.tsx");
  assert.match(view, /target="_blank" rel="noopener noreferrer"/, "상품 줄은 새 창 · noopener");
  assert.match(view, /referrerPolicy="no-referrer"/, "상품 그림은 referrer 없이");
  assert.doesNotMatch(view, /\}개 항목|COMPARE_ALL_TEXT\.count/, "'n개 항목' 줄 없음(2026-12-11 사장님)");
  assert.match(view, /data-talk-compare-total=\{compareTotal\(compare\)\}/, "줄 수는 화면 글이 아니라 카드 표식으로만(화면 규칙이 모두 보기를 견준다)");
  const { COMPARE_KEYCAPS } = await import("../lib/talk/compare");
  assert.deepEqual(COMPARE_KEYCAPS.slice(0, 3), ["1️⃣", "2️⃣", "3️⃣"], "상품 이름 앞 번호 이모지");
  assert.match(read("lib/talk/protocol.ts"), /kind: "compare"; id: string; title: string; line: string; compare: TalkCompare/, "카드 종류");
  const talk = read("app/plan/talk/Talk.tsx");
  // 2026-12-06: 말 앞 카드 · 말 뒤 카드 나누기는 lib/talk/result-cards.ts turnCards 한 곳(비교 카드 → 말 — scripts/talk-result-cards.test.ts 3)
  // 2026-12-09 점검 5차 F: 놓을 말풍선이 정해진 가격 비교 카드(compare.after)만 그 말풍선 아래 — 나누기는 그대로 turnCards 한 곳(split = turnCards(cards, bubbles)), 결과 표는 예전처럼 말 앞
  const splitAt = talk.indexOf("const split = turnCards(message.cards ?? [], bubbles)"), first = talk.indexOf("{split.before.map(cardView)}", splitAt), words = talk.indexOf("{bubbles.map(", first), rest = talk.indexOf("{split.after.filter(", words);
  assert.ok(splitAt > 0 && first > splitAt && words > first && rest > words, "같은 AI 차례 안에서 비교 카드가 말보다 먼저, 다른 카드는 말 뒤(참고 앱 순서)");
  assert.ok(talk.indexOf("talkBubbles(message.text, message.parts", splitAt - 400) > 0, "말풍선은 talkBubbles 그대로");
  const { cardBeforeWords, compareCard } = await import("../lib/talk/compare");
  assert.equal(cardBeforeWords(compareCard(SAMPLE, "c")!), true);
  assert.equal(cardBeforeWords({ kind: "browser", id: "b", title: "t", line: "l" }), false);
});

if (failed) { console.log(`\ntalk-compare-card: ${failed}개 실패`); process.exit(1); }
console.log("\ntalk-compare-card: 비교 카드 실측 · 자료 · 연결 규칙 5개 통과");
}
void main();
