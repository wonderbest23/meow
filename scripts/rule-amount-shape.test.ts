import assert from "node:assert/strict";
import Module from "node:module";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 진짜 금액 · 비율은 앞말 · 뒷말이 무엇이든 금액으로 읽고(굵게 · 형광펜), 조항 번호(제7조 · 제3항 · 제2호)만 금액이 아니다 — 금액을 읽는 모든 길이 같은 꼴(lib/client/amount-highlight.ts).
 *   2026-12-20 PR #961 독립 대조: '제7조' 를 막으려고 수 앞 '제'를 다 막아 '결제 9,900원' · '소득공제 500만 원'이 굵게 안 보였고,
 *   '원' 뒤를 받을 말 표로 거르니 '1,000원마다' · '10만 원당' · '5만 원할인' 처럼 표 밖 뒷말이 붙은 금액도 놓쳤다.
 * 칸(실제 AI 0): 앞말 16 × 앞말 붙임(띄움 · 붙임) × 금액 꼴 6 × 뒷말 18 × 읽는 길 4(계획서 형광펜 amountRanges · 말풍선 굵게 keyRanges · 말풍선 부품 boundText · 창업 정보 형광펜 keyParts)
 *   + 조항 꼴 5 × 뒤 글 5 × 읽는 길 4 — 조항 번호 자리는 아무 길도 금액으로 읽지 않는다.
 *   기대값은 표에서 만든다(옛 식의 사본을 두지 않는다): 칸마다 찾은 금액 조각 = 넣은 금액 그대로 하나.
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const WJ = "⁠";
const textOf = (html: string) => html.replace(/<wbr\/?>/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").split(WJ).join("").replace(/ /g, " ");

const FRONTS = ["결제", "공제", "소득공제", "세액공제", "경제", "규제", "과제", "예제", "제", "월", "총", "약", "최대", "한도", "보증금", ""];
const AMOUNTS = ["9,900원", "500만 원", "100만원", "3%", "3조 원", "7천만 원"];
const TAILS = ["", "이에요", "까지", "마다", "당", "넘게", "전후", "수준", "규모", "포함", "별도", "추가", "할인", "환불", "한도", "을", "이", "으로"];
const CLAUSES = ["제7조", "제 7조", "제 7 조", "제3항", "제2호"];
const AFTER_CLAUSE = ["", " 원상복구 조항이에요.", " 원을 지켜요.", "에 따라 정해요.", " 원칙을 봐요."];

async function main() {
  (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
  const { amountRanges } = await import("../lib/client/amount-highlight");
  const { keyRanges } = await import("../lib/talk/key-values");
  const { boundText } = await import("../components/bound-text");
  const { keyParts } = await import("../lib/startup-info/highlight");
  const slices = (text: string, ranges: [number, number][]) => ranges.map(([start, end]) => text.slice(start, end));
  const readers: [string, (text: string) => string[]][] = [
    ["계획서 형광펜 amountRanges", (text) => slices(text, amountRanges(text))],
    ["말풍선 굵게 keyRanges", (text) => slices(text, keyRanges(text))],
    ["말풍선 부품 boundText", (text) => [...renderToStaticMarkup(createElement("p", null, boundText(text, "bubble") as ReactNode)).matchAll(/<b [^>]*data-key-value="[^"]+"[^>]*>([\s\S]*?)<\/b>/g)].map((match) => textOf(match[1]!))],
    // 창업 정보 형광펜은 금액 앞뒤의 '최대 · 총 · 약 · 월'과 '이내 · 한도 …'까지 한 조각으로 칠한다(그 파일의 BEFORE · AFTER) — 금액 꼴만 견준다
    ["창업 정보 형광펜 keyParts", (text) => keyParts(text).filter((part) => part.key).map((part) => part.text.replace(/^(?:(?:최대|최고|총|약|연간?|월)\s?)/, "").replace(/\s?(?:이내|이하|이상|내외|미만|안팎|한도)$/, ""))],
  ];

  await rule("1) 앞말 × 금액 꼴 × 뒷말 × 읽는 길 — 진짜 금액은 모두 금액 하나로 읽는다(결제 · 공제 · 제 · 원마다 · 원당 · 원할인 …)", () => {
    let cells = 0;
    for (const front of FRONTS) for (const join of [" ", ""]) for (const amount of AMOUNTS) for (const tail of TAILS) {
      if (!front && join === "") continue;
      // '제 3조 원'은 조항 꼴(제 N조) 그 글자다 — 그 칸은 2)가 조항으로 본다
      if (front === "제" && /^\d+조/.test(amount)) continue;
      for (const text of [`${front}${join}${amount}${tail}`, `이번 달은 ${front}${join}${amount}${tail} 남아요.`]) {
        for (const [name, read] of readers) assert.deepEqual(read(text), [amount], `${name}: '${text}' → ${JSON.stringify(read(text))}`);
        cells++;
      }
    }
    assert.ok(cells >= 3000, `칸 ${cells}`);
  });

  await rule("2) 조항 꼴(제7조 · 제 7조 · 제 7 조 · 제3항 · 제2호) × 뒤 글 × 읽는 길 — 조항 번호는 금액이 아니다 · 뒤의 진짜 금액은 그대로", () => {
    for (const clause of CLAUSES) for (const after of AFTER_CLAUSE) for (const lead of ["", "계약서 ", "(", "· "]) {
      const text = `${lead}${clause}${after}`;
      for (const [name, read] of readers) assert.deepEqual(read(text), [], `${name}: '${text}' → ${JSON.stringify(read(text))}`);
      const withAmount = `${text} 보증금은 2억 원이에요.`;
      for (const [name, read] of readers) assert.deepEqual(read(withAmount), ["2억 원"], `${name}: '${withAmount}' → ${JSON.stringify(read(withAmount))}`);
    }
  });

  await rule("3) 붙여 쓴 금액 여럿(쉼표 · 마침표 · 빗금 · 물결로만 이음) × 읽는 길 — 하나하나 금액으로 읽는다 · 숫자 가운데서는 시작하지 않는다", () => {
    // 2026-12-20 PR #961 독립 대조 3차: 숫자 가운데서 시작하지 않게 둔 앞 조건이 쉼표 · 마침표 바로 뒤 모든 금액을 막아 '1,000원,2,000원,3,000원'의 둘째부터 굵게 안 보였다(main 은 셋 다)
    let cells = 0;
    for (const first of AMOUNTS) for (const second of AMOUNTS) for (const join of [",", ".", "/", "~", ", ", "·"]) {
      const text = `${first}${join}${second}`;
      for (const [name, read] of readers) assert.deepEqual(read(text), [first, second], `${name}: '${text}' → ${JSON.stringify(read(text))}`);
      cells++;
    }
    for (const text of ["1,000원,2,000원,3,000원", "월 3만 원,5만 원,7만 원"]) assert.equal(amountRanges(text).length, 3, text);
    // 숫자 가운데(1,000 · 7.5)에서 새 금액을 시작하지 않는다 — 한 금액은 한 조각
    for (const text of ["1,000원", "12,500,000원", "7.5조 원", "3.5%", "제12조 5천억 원"]) for (const [name, read] of readers) assert.ok(read(text).length <= 1 && !read(text).some((piece) => /^[\d]/.test(piece) && text.includes(`${text[text.indexOf(piece) - 1] ?? ""}${piece}`) && /[\d,.]/.test(text[text.indexOf(piece) - 1] ?? "") && /\d/.test(text[text.indexOf(piece) - 2] ?? "")), `${name}: '${text}' → ${JSON.stringify(read(text))}`);
    assert.ok(cells >= 200, `칸 ${cells}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-amount-shape: all rules passed");
}
void main();
