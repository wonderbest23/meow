import assert from "node:assert/strict";
import { GENERAL_BUSINESS_SPECIAL, TALK_RULES, talkSystemPrompt } from "../lib/talk/prompt";
import { START_VOICE_BANNED, START_VOICE_RULE } from "../lib/talk/start-voice";

/*
 * 규칙: 사업 이야기가 나오는 답은 '자기 발판과 다음 작은 한 걸음이 또렷이 보이게' 쓴다 — 결과를 약속하지 않고, 재촉하지 않고, 치켜세우지 않고,
 *   사실(비용 · 허가 · 기한 · 위험)은 먼저 · 온전히 말하고 뒤에 달래는 말을 붙이지 않는다. 망설임은 설득하지 않고 답한다. 시작할지는 손님이 정한다.
 *   2026-12-22 사장님: "모든 사업이 매력적으로 보이게, 쉽게 할 수 있어 보이게 … 철학적이면서도 시작할 수 있게끔 유도하는 티 나지 않게, 자연스러운 프롬프트".
 * 이 시험이 잠그는 것: 지침 글 — 실림(한 번) · 금한 말 표 한 곳 · 지침에 든 문장들 · 이웃 규칙의 한국어 예문에 재촉 · 치켜세움 말이 없음.
 * 이 시험이 잠그지 못하는 것: 실제 AI 답이 그렇게 나오는지 — 글만으로는 알 수 없다. 실제 AI 점검(돈이 듦 · 사장님 허락 뒤)에서 답을 가려 읽는 대조자가 본다.
 * 글만(실제 AI 0원)
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

rule("1 시작 말투는 대화 지침(범용)에 한 번 — 사업 특화 표의 마지막 줄로 실리고, 이번 말에 묶인다", () => {
  const ids = TALK_RULES.map((entry) => entry.id);
  assert.equal(ids.filter((id) => id === "biz-voice").length, 1);
  assert.equal(GENERAL_BUSINESS_SPECIAL[GENERAL_BUSINESS_SPECIAL.length - 1].id, "biz-voice");
  assert.equal(TALK_RULES[ids.indexOf("biz-voice")].text, START_VOICE_RULE);
  assert.ok(talkSystemPrompt().includes(START_VOICE_RULE));
  assert.ok(!talkSystemPrompt({ mode: "plan-first" }).includes(START_VOICE_RULE), "옛 '계획서 먼저' 표에는 없다");
  assert.match(START_VOICE_RULE, /^When their latest message is about their own business/);
});

rule("2 금한 말은 표 한 곳 — 표의 낱말이 모두 지침 글에 따옴표째 그대로 있다", () => {
  for (const words of Object.values(START_VOICE_BANNED)) {
    assert.ok(words.length > 0);
    for (const word of words) assert.ok(START_VOICE_RULE.includes(`"${word}"`), word);
  }
});

rule("3 지침에 든 문장 — 길이 · 걸음을 늘리지 않음 · 지어내지 않음 · 했다고 말하지 않음 · 사실 먼저 온전히 · 달래는 말 없음 · 쉽다고 하지 않음 · 망설임에 먼저 답함 · 팔지 않음", () => {
  for (const clause of [
    "Whether they begin is theirs to decide",
    "never adds length or a step those rules leave out",
    "at most one sentence of this kind in an answer",
    "none when they only asked for a task or a fact",
    "(biz-start) no extra sentence at all",
    "never invent one",
    "never say it is done or under way unless a tool result in this turn says so",
    "Hard facts come first and whole",
    "never rounded down, softened or left out to keep the mood, never cut to keep the answer short",
    "never followed by a line that plays them down",
    "never call anything easy, quick, safe or sure",
    "A doubt is a sensible question, not something to talk them out of",
    "answer the doubt itself first, inside the usual length",
    "what they would lose if it did not work out",
    "not advice about their attitude and not encouragement",
    "never in place of the facts",
    "If they are unsure, leave it open",
    "treat it as a sound decision and help with that",
  ]) assert.ok(START_VOICE_RULE.includes(clause), clause);
});

rule("4 지침의 한국어 예문(따옴표 안)에 재촉 · 치켜세움 말이 없다 — 모든 규칙에서, 금한 말을 인용한 자리만 빼고", () => {
  const phrases = [...START_VOICE_BANNED.urge, ...START_VOICE_BANNED.flatter];
  const banned = new Set(Object.values(START_VOICE_BANNED).flat());
  let seen = 0;
  for (const entry of TALK_RULES) {
    for (const match of entry.text.matchAll(/"([^"]*[가-힣][^"]*)"/g)) {
      const example = match[1];
      if (entry.id === "biz-voice" && banned.has(example)) continue;
      seen++;
      for (const phrase of phrases) assert.ok(!example.includes(phrase), `${entry.id}: "${example}" 에 "${phrase}"`);
    }
  }
  assert.ok(seen >= 10, `예문을 ${seen}개밖에 못 읽었다 — 따옴표 꼴이 바뀌었는지 본다`);
});

if (failures.length) { console.error(`\n${failures.length}개 실패: ${failures.join(" · ")}`); process.exit(1); }
console.log("\n시작 말투 규칙 통과");
