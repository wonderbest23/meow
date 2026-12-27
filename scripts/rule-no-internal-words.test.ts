import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 손님 글에 내부 말(자료 표 이름)과 '앞 주제는 잠시 두고' 같은 여는 말이 없다.
 *   F  손님이 새 주제를 꺼내면 답은 그 주제로 바로 시작한다 — 앞 주제 이름도, '…얘기는 잠시 두고, …부터 볼게요'도 없다(2026-12-10 점검 6차 1 · 2 · 3 · 4 · 6).
 *   G  '확인된 표'는 오늘창업 안의 이름이다 — AI 에게 주는 사실 표 머리 · 고정 글은 출처 이름으로 말하게 하고('공단 안내 기준이에요'), 새어 나오면 그 문장을 뺀다(6차 17).
 *   거르는 곳은 이미 있는 한 함수(lib/talk/customer-words.ts — 확정 답 engine.ts · 말풍선 stream-events.ts 가 함께 쓴다), 낱말은 data/talk/customer-words.json internal.
 * 칸(실제 AI 0):
 *   1) 점검에서 나온 여는 말 다섯 그대로 — 문장째 빠지고 뒤 문장은 남는다
 *   2) 미루는 마디 뒤에 실제 내용이 이어지면 마디만 빠진다
 *   3) '확인된 표'가 든 문장은 빠지고 나머지는 그대로
 *   4) AI 에게 주는 사실 표 머리 · 규칙 · 서비스 표 고정 글에 '확인된 … 표'가 없고, 출처 이름으로 말하라는 문장이 있다(안전 문장은 그대로)
 *   5) 지침(GENERAL_LATEST)이 새 주제 차례에 앞 주제를 말하지 말라고 한다
 *   6) 확정 답 · 말풍선 두 곳이 같은 함수를 지난다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const words = await import("../lib/talk/customer-words") as Record<string, unknown>;
  const clean = (words.customerText ?? (() => { throw new Error("lib/talk/customer-words.ts customerText 가 없다"); })) as (text: string) => string;

  await rule("1) 점검의 여는 말 다섯 — 문장째 빠지고 뒤 문장은 남는다", () => {
    for (const opener of ["근로계약서 얘기는 잠시 두고, 꽃집 쪽부터 이어갈게요.", "꽃집 얘기는 잠시 두고, 이쪽부터 볼게요.", "중고 명품 가방 얘기는 잠시 두고, 네일숍부터 이어갈게요.", "네일숍 얘기는 잠시 두고, 이쪽부터 볼게요.", "유튜브 편집 얘기는 잠시 두고, 쿠키부터 이어갈게요."]) {
      const out = clean(`${opener} 상표 출원 비용은 보통 한 류에 수십만 원이에요.`);
      assert.equal(out, "상표 출원 비용은 보통 한 류에 수십만 원이에요.", `${opener} → ${out}`);
    }
    assert.equal(clean("꽃집 얘기는 잠시 두고, 이쪽부터 볼게요.\n\n쿠키는 통신판매업 신고가 먼저예요."), "쿠키는 통신판매업 신고가 먼저예요.");
  });

  await rule("2) 미루는 마디 뒤에 실제 내용이 있으면 마디만 빠진다", () => {
    assert.equal(clean("카페 이야기는 잠깐 미뤄 두고, 상표는 한 류에 6만 6천 원부터예요."), "상표는 한 류에 6만 6천 원부터예요.");
    assert.equal(clean("오늘 날씨 이야기를 해 볼게요."), "오늘 날씨 이야기를 해 볼게요.", "미루는 말이 아니면 그대로");
  });

  await rule("3) '확인된 표'가 든 문장은 빠지고 나머지는 그대로", () => {
    const out = clean("울산에서 카페를 준비 중이시군요. 확인된 표 기준으로 맞을 만한 곳을 골랐어요. 금리는 2026년 4분기 기준이에요.\n\n1. 일반경영안정자금: 한도 7천만 원이에요.");
    assert.equal(out, "울산에서 카페를 준비 중이시군요. 금리는 2026년 4분기 기준이에요.\n\n1. 일반경영안정자금: 한도 7천만 원이에요.");
    assert.equal(clean("확인된 정책자금 표에서 골랐어요."), "");
  });

  await rule("4) 사실 표 머리 · 규칙 · 고정 글에 '확인된 … 표' 없음 · 출처 이름으로 말하라는 문장 · 안전 문장 그대로", async () => {
    const policy = await import("../lib/facts/policy-funds");
    const tax = await import("../lib/facts/tax-basics");
    const services = JSON.parse(read("data/providers/services.json")) as unknown;
    const say: string[] = [];
    const walk = (value: unknown, key = "") => { if (typeof value === "string") { if (/say|text|line|intro/i.test(key)) say.push(value); } else if (Array.isArray(value)) value.forEach((item) => walk(item, key)); else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, k); };
    walk(services);
    for (const text of [policy.POLICY_HEAD, policy.POLICY_RULE, tax.FACTS_HEAD, tax.FACTS_RULE, ...say]) assert.doesNotMatch(text, /확인된\s*(?:[가-힣]+\s*)?(?:사실\s*)?표/, text.slice(0, 80));
    for (const head of [policy.POLICY_HEAD, tax.FACTS_HEAD]) assert.match(head, /기준이에요/, `출처 이름으로 말하라는 예: ${head}`);
    for (const rule of [policy.POLICY_RULE, tax.FACTS_RULE]) assert.ok(rule.includes("These rows are checked facts, not a request to start any job."), "안전 문장 그대로");
  });

  await rule("4b) 카드를 띄웠다고 되풀이하는 문장은 뺀다(2026-12-13 운영 점검 '카드를 띄웠어요…' 넷) — 카드 안내가 아닌 문장은 둔다", async () => {
    const { customerText } = await import("../lib/talk/customer-words");
    const cells: Array<[string, string]> = [
      ["카드를 띄웠어요. 아래에서 확인해 주세요.", "아래에서 확인해 주세요."],
      ["신청 카드를 띄워 드렸어요.", ""],
      ["비교 카드를 다시 띄웠어요. 가장 싼 곳은 월 10만 원이에요.", "가장 싼 곳은 월 10만 원이에요."],
      ["계획서 카드를 보여 드렸어요.", ""],
      ["카드 아래 [만들기]를 누르면 시작돼요.", "카드 아래 [만들기]를 누르면 시작돼요."],
      ["알려 주시면 계약서를 만들고, 이어서 서명 링크 카드를 띄워 드릴게요.", "알려 주시면 계약서를 만들고, 이어서 서명 링크 카드를 띄워 드릴게요."],
      ["사업자 카드를 만들면 비용 정리가 쉬워요.", "사업자 카드를 만들면 비용 정리가 쉬워요."],
    ];
    for (const [input, want] of cells) assert.equal(customerText(input), want, input);
  });

  await rule("5) 지침이 새 주제 차례에 앞 주제를 말하지 말라고 한다", async () => {
    const { GENERAL_LATEST } = await import("../lib/talk/prompt");
    assert.match(GENERAL_LATEST, /do not name the earlier topic/, GENERAL_LATEST.slice(-200));
    assert.match(GENERAL_LATEST, /얘기는 잠시 두고/, "점검에서 나온 모양을 예로 든다");
  });

  await rule("6) 확정 답 · 말풍선이 같은 함수", () => {
    assert.match(read("lib/talk/engine.ts"), /customerText\(final(?:\)|, \{ now: context\.now\?\.\(\)(?:, message: input\.message)?(?:, listTitles: false)?(?:, drafts: draftTurn\(input\.state\))? \}\))/); // 2026-12-20: listTitles: false — 엔진은 목록 이름 줄 나누기를 거름 뒤에(lib/talk/sentences.ts)
    assert.match(read("lib/talk/stream-events.ts"), /customerText\(/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-no-internal-words: all rules passed");
}
void main();
