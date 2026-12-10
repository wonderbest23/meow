import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 손님에게 보이는 출처 문장('<이름> 기준이에요.')의 출처 이름이 영문 글자뿐이면(한글 없음 · 표의 허용 낱말 아님) 손님이 읽지 못한다 —
 *   한글 이름 출처가 함께 있으면 영문 이름은 빼고, 혼자면 무엇인지로 말한다(앞에 꾸밈말이 있으면 '…정리한 기사', 없으면 표의 말 '찾아본 기사'). 한글 이름을 지어내지 않는다.
 *   한글이 붙은 이름('KB국민은행 안내') · 영문 뒤 한글 낱말이 이름의 일부인 것('OECD 통계')은 그대로.
 * 2026-12-11 손님 대화 점검 23차 22: "주말에 볼 만한 영화 추천해 주세요" 답 끝 "2026년 12월 개봉작을 정리한 PPSS와 뉴스버즈 기사 기준이에요." — 'PPSS'가 무엇인지 모른다.
 *   그 문장은 AI 글이지만 출처 문장은 손님 글이 되는 한 곳(lib/talk/customer-words.ts customerText — 출처 문장 합치기 mergeSourceSentences)이 이미 다룬다 → 같은 곳에서 고친다.
 *   지침의 출처 문장 규칙(표 source.rule — SOURCE_SENTENCE_RULE)에도 한 줄.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const words = await import("../lib/talk/customer-words");
  const show = (text: string) => words.customerText(text);
  await rule("1) 영문 이름 + 한글 이름 출처 → 한글 이름만(23차 22 그대로 · 앞뒤 자리 · 쉼표)", () => {
    assert.equal(show("어벤져스: 둠스데이와 듄: 파트 3은 12월 16일 개봉이라 이번 주말에는 아직 못 봐요. 2026년 12월 개봉작을 정리한 PPSS와 뉴스버즈 기사 기준이에요."),
      "어벤져스: 둠스데이와 듄: 파트 3은 12월 16일 개봉이라 이번 주말에는 아직 못 봐요. 2026년 12월 개봉작을 정리한 뉴스버즈 기사 기준이에요.");
    assert.equal(show("PPSS와 뉴스버즈 기사 기준이에요."), "뉴스버즈 기사 기준이에요.");
    assert.equal(show("뉴스버즈와 PPSS 기사 기준이에요."), "뉴스버즈 기사 기준이에요.");
    assert.equal(show("PPSS, 뉴스버즈 기준이에요."), "뉴스버즈 기준이에요.");
    assert.equal(show("국세청과 MovieRank 기준이에요."), "국세청 기준이에요.");
  });
  await rule("2) 영문 이름 혼자 → 무엇인지로(꾸밈말 뒤면 '…한 기사', 없으면 '찾아본 기사') · 한글 이름을 지어내지 않음", () => {
    assert.equal(show("PPSS 기사 기준이에요."), "찾아본 기사 기준이에요.");
    assert.equal(show("PPSS 기준이에요."), "찾아본 기사 기준이에요.");
    assert.equal(show("2026년 12월 개봉작을 정리한 PPSS 기사 기준이에요."), "2026년 12월 개봉작을 정리한 기사 기준이에요.");
    assert.equal(show("PPSS와 IMDb 기준이에요."), "찾아본 기사 기준이에요.");
  });
  await rule("3) 그대로 — 한글이 붙은 이름 · 영문 뒤 이름 낱말 · 허용 낱말 · 출처 문장이 아닌 글", () => {
    for (const keep of [
      "KB국민은행 안내 기준이에요.", "OECD 통계 기준이에요.", "국세청 안내와 국가법령정보센터 기준이에요.", "SNS 공지 기준이에요.",
      "PPSS에서 본 순위예요.", "검색은 Google로 했어요.",
    ]) assert.equal(show(keep), keep, keep);
  });
  await rule("4) 지침 — 출처 문장 규칙(SOURCE_SENTENCE_RULE)에 영문 이름만으로 출처를 말하지 말라는 한 줄", () => {
    assert.match(words.SOURCE_SENTENCE_RULE, /Latin letters/);
    assert.match(read("data/talk/customer-words.json"), /latinAlone/);
  });
  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nrule-source-name-readable: all rules passed");
}
void main();
