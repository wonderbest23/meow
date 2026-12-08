import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { connectRecap } from "../lib/talk/connect-need";
import { spellDates } from "../lib/talk/spell-date";

/*
 * 규칙: 오늘 · 내일 · 모레 · 글피는 낱말이 거기서 끝나거나(뒤가 한글이 아님), 조사 · 때 말이 붙을 때만 날짜다.
 *   조사 = 까지 · 부터 · 에는 · 에 · 은 · 는 · 도 · 만 · 이 · 가 · 의 · 쯤 · 중(그 뒤가 한글이 아닐 때), 때 말 = 밤 · 저녁 · 아침 · 낮 · 오전 · 오후 · 새벽.
 *   그 밖에 한글이 이어지면 이름이다('오늘의집' · '오늘창업' · '내일배움카드' · '오늘회') — 그대로 둔다.
 * 2026-12-08 운영: 연결 카드 되말하기에서 '오늘의집'이 '12월 8일(화)의집'으로 바뀌었다. 예전에는 '오늘창업'만 따로 빼 두었다(이름 하나 땜질).
 * 칸(실제 AI 0):
 *   ① 이름은 그대로 — 낱말 안의 오늘 · 내일 · 모레 · 글피
 *   ② 날짜는 풀린다 — 홀로 · 조사 · 때 말
 *   ③ 한 문장에 둘이 섞여도 각자 — 되말하기(카드 바로 뒤 말풍선)까지
 *   ④ 구조 — 이름 하나하나 빼는 예외가 없다
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 2026-12-08(화) 한국 시간 오전 */
const NOW = new Date("2026-12-07T23:10:00Z");
const day = (text: string) => spellDates(text, NOW).text;

const NAMES = ["오늘의집", "오늘의집에서", "오늘창업", "오늘창업에서", "내일배움카드", "오늘회", "내일로 패스", "모레상회", "글피네 가게", "오늘의집 주문 내역"];
const DATES: Array<[string, string]> = [
  ["오늘", "12월 8일(화)"],
  ["내일 할 일", "12월 9일(수) 할 일"],
  ["모레까지", "12월 10일(목)까지"],
  ["글피쯤", "12월 11일(금)쯤"],
  ["내일부터 해 줘", "12월 9일(수)부터 해 줘"],
  ["오늘은 쉬어요", "12월 8일(화)은 쉬어요"],
  ["내일에는", "12월 9일(수)에는"],
  ["오늘 중", "12월 8일(화) 중"],
  ["오늘중", "12월 8일(화)중"],
  ["오늘밤에", "12월 8일(화)밤에"],
  ["내일 오후 3시", "12월 9일(수) 오후 3시"],
  ["내일아침", "12월 9일(수)아침"],
  ["모레도, 글피도", "12월 10일(목)도, 12월 11일(금)도"],
  ["오늘의 일정", "12월 8일(화)의 일정"],
  ["(내일)", "(12월 9일(수))"],
];

rule("① 이름은 그대로 — 낱말 안의 오늘 · 내일 · 모레 · 글피는 날짜가 아니다", () => {
  assert.ok(NAMES.length >= 5);
  for (const name of NAMES) {
    const out = spellDates(name, NOW);
    assert.equal(out.text, name, `${name} → ${out.text}`);
    assert.deepEqual(out.dates, [], name);
  }
});

rule("② 날짜는 풀린다 — 홀로 · 조사(까지 · 부터 · 에 · 은 · 는 · 도 · 의 · 쯤 · 중 …) · 때 말(밤 · 아침 · 오후 …)", () => {
  assert.ok(DATES.length >= 5);
  for (const [said, want] of DATES) assert.equal(day(said), want, said);
});

rule("③ 한 문장에 이름과 날짜가 섞여도 각자 — 연결 카드 되말하기까지", () => {
  assert.equal(day("오늘의집에서 내일 온 주문"), "오늘의집에서 12월 9일(수) 온 주문");
  assert.equal(day("오늘창업에서 오늘 할 일"), "오늘창업에서 12월 8일(화) 할 일");
  assert.equal(day("내일배움카드 신청은 모레까지"), "내일배움카드 신청은 12월 10일(목)까지");
  assert.equal(connectRecap({ apps: ["네이버"], then: "오늘의집 주문 내역을 바로 알려 드릴게요", now: NOW }), "위 카드에서 네이버를 연결해 주시면 오늘의집 주문 내역을 바로 알려 드릴게요.");
  assert.equal(spellDates("오늘의집 내일 배송", NOW, { bold: true }).text, "오늘의집 **12월 9일(수)** 배송", "굵게도 날짜에만");
});

rule("④ 구조 — 이름 하나하나 빼는 예외가 없다(낱말 끝 규칙 하나)", () => {
  const source = readFileSync(new URL("../lib/talk/spell-date.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const name of ["창업", "의집", "배움", "회"]) assert.ok(!source.includes(`(?!${name}`), `'${name}' 전용 예외가 없다`);
  assert.ok(!/\(\?!창업\)/.test(source));
});

if (failed) { console.error(`\n${failed}개 실패`); process.exit(1); }
console.log("\nrule-relative-date-word: 오늘 · 내일 · 모레 · 글피는 낱말이 끝나거나 조사 · 때 말이 붙을 때만 날짜");
