import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/*
 * 규칙: 코드가 AI 답에 덧붙이는 문장은 답의 첫 문단(첫마디) 앞에 서지 않는다 — 관련된 사실을 이미 말한 문단 바로 뒤,
 *   그런 문단이 없으면 첫 문단 바로 뒤(한 문단뿐이면 그 뒤). 코드는 답이 이미 준 안내(같은 사이트 이름 · 같은 전화번호)를 다시 넣지 않는다.
 * 2026-12-11 손님 대화 점검 28차 17: "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요"의 답이
 *   코드가 넣은 '아직 열기 전이라면 … 소상공인정책자금 사이트나 전화 1533-0100에서 먼저 물어보세요.'로 시작해(첫마디 '울산에서 카페를 준비 중이시군요' 앞)
 *   말 중간부터 시작했고, 같은 1533-0100 안내가 두 번 나왔다.
 * 구조: 자리는 한 곳(lib/talk/added-sentence.ts addAfterOpening) · 짧은 문장은 표 한 곳(data/facts/policy-funds.json preOpening.say.prefounderShort)
 * 칸(실제 AI 0원): 28차 답 그대로 / 두 문장 다 없음 / 등록 문장만 다른 말로 있음 / 둘 다 있음 / 한 문단뿐 / 안내가 이미 있음 · 없음 / 두 번 넣어도 같음 /
 *   lib 의 코드가 답 앞에 문단을 붙이는 꼴이 없음
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const squash = (text: string) => text.replace(/\s+/g, "");
const count = (text: string, part: string) => squash(text).split(squash(part)).length - 1;
const paragraphs = (text: string) => text.split(/\n[ \t]*\n/).filter((paragraph) => paragraph.trim());

// 28차 17 — AI 가 쓴 답(코드가 넣은 첫 문단을 뺀 것)
const OPENING = "울산에서 카페를 준비 중이시군요. 이미 열고 계신 게 아니라면, 정책자금은 사업자등록을 마친 뒤에 신청할 수 있어요.";
const ROUND28 = [
  OPENING,
  "카페(음식점업)는 대상 업종이에요. 일반경영안정자금은 업력과 상관없이 한도 7천만 원, 연 4.72%예요. 청년고용연계자금은 업력 3년 미만 청년 대표면 한도 7천만 원, 연 4.12%예요. 신용취약소상공인자금은 한도 3천만 원, 연 5.72%예요.",
  "주의할 점: 자금마다 예산이 다 나가면 마감하고 금리는 분기마다 바뀌어요. 지금 공고는 소상공인정책자금 사이트나 전화 1533-0100에서 확인하세요.",
  "울산에서 보증 대출을 알아보려면 울산신용보증재단, 전화 052-289-2300에 물어보세요.",
  "원하시면 신청에 필요한 서류를 정리해 드릴게요.",
].join("\n\n");
const PLAIN = "울산에서 카페를 준비 중이시군요.\n\n일반경영안정자금은 한도 7천만 원, 연 4.72%예요.\n\n원하시면 신청에 필요한 서류를 정리해 드릴게요.";

async function main() {
  const { addAfterOpening } = await import("../lib/talk/added-sentence");
  const funds = await import("../lib/facts/policy-funds");
  const pre = funds.POLICY_FUNDS.preOpening;
  const apply = funds.POLICY_FUNDS.common.apply;
  const both = [pre.say.registration, pre.say.prefounder];
  const tail = funds.preOpeningTail;

  await rule("1) 한 곳 — 덧붙인 문단은 첫 문단 앞에 서지 않는다: 맞는 문단 뒤 · 없으면 첫 문단 뒤 · 한 문단이면 그 뒤 · 빈 글 그대로", () => {
    const text = "첫 문단이에요.\n\n둘째 문단, 사실 A 예요.\n\n셋째 문단이에요.";
    assert.equal(addAfterOpening(text, "덧붙임."), "첫 문단이에요.\n\n덧붙임.\n\n둘째 문단, 사실 A 예요.\n\n셋째 문단이에요.");
    assert.equal(addAfterOpening(text, "덧붙임.", (paragraph) => paragraph.includes("사실 A")), "첫 문단이에요.\n\n둘째 문단, 사실 A 예요.\n\n덧붙임.\n\n셋째 문단이에요.");
    assert.equal(addAfterOpening(text, "덧붙임.", () => false), "첫 문단이에요.\n\n덧붙임.\n\n둘째 문단, 사실 A 예요.\n\n셋째 문단이에요.", "맞는 문단이 없으면 첫 문단 뒤");
    assert.equal(addAfterOpening("한 문단뿐이에요.", "덧붙임."), "한 문단뿐이에요.\n\n덧붙임.");
    assert.equal(addAfterOpening("", "덧붙임."), "");
    assert.equal(addAfterOpening(text, "  "), text);
  });

  await rule("2) 28차 17 답 — 첫마디가 그대로 첫 문단 · 예비창업자 문장은 등록 순서를 말한 문단 바로 뒤 · 1533-0100 안내는 한 번 · 등록 문장은 다시 넣지 않음", () => {
    const fixed = tail(ROUND28, both);
    const rows = paragraphs(fixed);
    assert.equal(rows[0], OPENING, fixed);
    assert.equal(rows[1], pre.say.prefounderShort, fixed);
    assert.equal(count(fixed, apply.phone), 1, "같은 전화 안내는 한 번");
    assert.equal(count(fixed, `${apply.name}나 전화`), 1, "같은 사이트 안내는 한 번");
    assert.equal(count(fixed, "사업자등록"), 1, "등록 문장은 이미 있음");
    assert.deepEqual(rows.slice(2), paragraphs(ROUND28).slice(1), "나머지 문단은 그대로 · 차례 그대로");
    assert.equal(tail(fixed, both), fixed, "두 번 넣어도 같다");
  });

  await rule("3) 두 문장 다 없음 — 둘이 한 문단으로 첫 문단 바로 뒤(앞이 아님) · 안내가 없는 답이면 표의 문장 그대로", () => {
    const fixed = tail(PLAIN, both);
    const rows = paragraphs(fixed);
    assert.equal(rows[0], paragraphs(PLAIN)[0]);
    assert.equal(rows[1], `${pre.say.registration} ${pre.say.prefounder}`, fixed);
    assert.deepEqual(rows.slice(2), paragraphs(PLAIN).slice(1));
    assert.equal(count(fixed, apply.phone), 1);
    assert.equal(tail(fixed, both), fixed, "두 번 넣어도 같다");
  });

  await rule("4) 등록 문장만 다른 말로 있음 — 예비창업자 문장만 그 문단 바로 뒤(첫 문단이 아니어도)", () => {
    const said = `울산에서 카페를 준비 중이시군요.\n\n참고로 정책자금은 사업자등록을 마친 뒤에 신청할 수 있어요.\n\n일반경영안정자금은 한도 7천만 원이에요.`;
    const fixed = tail(said, both);
    assert.deepEqual(paragraphs(fixed), ["울산에서 카페를 준비 중이시군요.", "참고로 정책자금은 사업자등록을 마친 뒤에 신청할 수 있어요.", pre.say.prefounder, "일반경영안정자금은 한도 7천만 원이에요."]);
    assert.equal(tail(fixed, both), fixed);
  });

  await rule("5) 둘 다 있음 · 줄 없음 · 빈 답 — 그대로", () => {
    const saidBoth = `울산에서 카페를 준비 중이시군요. 사업자등록을 마친 다음에 신청하세요.\n\n예비창업자 지원은 공단에 물어보세요.`;
    assert.equal(tail(saidBoth, both), saidBoth);
    assert.equal(tail(PLAIN, []), PLAIN);
    assert.equal(tail("", both), "");
  });

  await rule("6) 한 문단뿐 — 그 뒤에 붙는다 · 안내가 이미 그 문단에 있으면 짧은 문장", () => {
    const one = "울산에서 카페를 준비 중이시군요. 일반경영안정자금은 한도 7천만 원이에요.";
    assert.equal(tail(one, both), `${one}\n\n${pre.say.registration} ${pre.say.prefounder}`);
    const withPointer = "울산에서 카페를 준비 중이시군요. 지금 공고는 소상공인정책자금 사이트나 전화 1533-0100에서 확인하세요.";
    const fixed = tail(withPointer, both);
    assert.equal(fixed, `${withPointer}\n\n${pre.say.registration} ${pre.say.prefounderShort}`);
    assert.equal(count(fixed, apply.phone), 1);
    assert.equal(tail(fixed, both), fixed);
  });

  await rule("7) 짧은 문장 — 표에 있고 안내(사이트 이름 · 전화)가 없으며 같은 뜻 모양(already)에 걸린다 · 금액 · 영문 없음", () => {
    assert.ok(pre.say.prefounderShort.trim(), "data/facts/policy-funds.json preOpening.say.prefounderShort");
    assert.ok(!pre.say.prefounderShort.includes(apply.phone) && !pre.say.prefounderShort.includes(apply.name), pre.say.prefounderShort);
    assert.match(pre.say.prefounderShort, new RegExp(pre.already.prefounder));
    assert.ok(!/[A-Za-z]/.test(pre.say.prefounderShort) && !/\d/.test(pre.say.prefounderShort), pre.say.prefounderShort);
    const code = readFileSync(new URL("../lib/facts/policy-funds.ts", import.meta.url), "utf8") + readFileSync(new URL("../lib/talk/added-sentence.ts", import.meta.url), "utf8");
    for (const sentence of Object.values(pre.say)) assert.ok(!code.includes(sentence), `문장은 코드가 아니라 표에: ${sentence}`);
  });

  await rule("8) lib 의 손님 글 코드 — 덧붙인 문단을 답 앞에 붙이는 꼴(`${…}\\n\\n${text}`)이 없음", () => {
    const roots = ["lib/talk", "lib/facts"];
    const prepend = /`\$\{[^`]*\}\\n\\n\$\{(?:text|final|reply|body|said)\}`/;
    for (const root of roots) {
      for (const name of readdirSync(new URL(`../${root}`, import.meta.url))) {
        if (!name.endsWith(".ts")) continue;
        const source = readFileSync(new URL(`../${root}/${name}`, import.meta.url), "utf8");
        assert.ok(!prepend.test(source), `${root}/${name}`);
      }
    }
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-added-sentence-after-opening: all rules passed");
}
void main();
