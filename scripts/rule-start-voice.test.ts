import assert from "node:assert/strict";
import { GENERAL_BUSINESS_SPECIAL, TALK_RULES, talkSystemPrompt } from "../lib/talk/prompt";
import { START_VOICE_BANNED, START_VOICE_RULE } from "../lib/talk/start-voice";
import { talkStateHead, type TalkBusiness } from "../lib/talk/business";

/*
 * 규칙: 사업 이야기가 나오는 답은 '자기 발판과 다음 작은 한 걸음이 또렷이 보이게' 쓴다 — 결과를 약속하지 않고, 재촉하지 않고, 치켜세우지 않고,
 *   사실(비용 · 허가 · 기한 · 위험)은 먼저 · 온전히 말하고 뒤에 달래는 말을 붙이지 않는다. 망설임은 설득하지 않고 답한다. 시작할지는 손님이 정한다.
 *   2026-12-22 사장님: "모든 사업이 매력적으로 보이게, 쉽게 할 수 있어 보이게 … 철학적이면서도 시작할 수 있게끔 유도하는 티 나지 않게, 자연스러운 프롬프트".
 * 이 시험이 잠그는 것: 지침 글 — 실림(한 번) · 금한 말 표 한 곳 · 지침에 든 문장들 · 이웃 규칙의 한국어 예문에 재촉 · 치켜세움 말이 없음.
 * 이 시험이 잠그지 못하는 것: 실제 AI 답이 그렇게 나오는지 — 글만으로는 알 수 없다. 실제 AI 점검(scripts/start-voice-real — 돈이 듦 · 사장님 허락 뒤)에서 답을 가려 읽는 대조자가 본다.
 *   2026-12-22 실제 AI 점검 1차(손님 말 12개)에서 걸린 것을 규칙 3 · 5 · 6 으로 잠갔다: 베껴 쓰는 격언 예시 · 짐작 줄을 손님 것처럼 · 걱정에 답 없이 질문 · 약속으로 읽히는 '기대 변화' · 닫을지 묻는데 방법부터.
 *   2026-12-23 실제 AI 재확인(답 24개)을 본 독립 대조가 잡은 것도 규칙 3 에: 짐작 숫자로 계산한 선(본전 그릇 수)을 판단선으로 주지 않음 · 닫을 때의 신고 기한을 빼지 않음 · 도구 뒤에 같은 답 · 물음 · 권유를 되풀이하지 않음.
 *   같은 날 2차 답을 본 독립 대조가 잡은 것도 규칙 3 에: 짐작 숫자로 판정하지 않음 · 두세 문장 제한이 사실을 자르지 않음 · 확인 표시를 지우지 않음 · 생각 한 줄은 세상에 대한 단정이 아님.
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
    "is not that turn: it asks something, so answer it as (4) says before any light question",
    "never invent one",
    "nothing inferred from them",
    "is not theirs: never say they have, use, sell through or built it",
    "A guessed number is never their record and never a verdict",
    "do not conclude from guesses alone that they are above or below break-even, can or cannot hold on, or should go on or stop",
    "say what is weighed against what and ask for the one real number that decides it",
    "A figure worked out from guessed numbers (a break-even count, sales needed per day, months they can last) is a guess too: never offer it as the line to measure their shop against",
    "the deadlines that closing sets (which filing, by when) are such facts: give the date or period itself with that mark",
    "telling them to ask the office does not replace it",
    "State a deadline only as far as you are sure of it: never say it changes with a choice of theirs unless you know that it does",
    "the line another rule asks for after a save still comes, once",
    "What you already said in this turn stays said",
    "do not answer again, restate the facts, or repeat a question or an offer you already made",
    "If nothing they said fits, name nothing",
    "It is one step in one sentence",
    "never say it is done or under way unless a tool result in this turn says so",
    "Hard facts come first and whole",
    "never rounded down, softened or left out to keep the mood, never cut to keep the answer short",
    "never followed by a line that plays them down",
    "is not softening - keep the mark, and never name a source you did not read in this turn",
    "never call anything easy, quick, safe or sure",
    "say what the measure aims at and what to count to see whether it worked",
    "never that customers or sales will come",
    "A doubt is a sensible question, not something to talk them out of",
    "answer the doubt itself first, inside the usual length",
    "what they would lose if it did not work out",
    "Keep that answer to two or three sentences and say it before anything else (the facts (3) requires are outside that count and are never cut for it)",
    "say first what decides that",
    "from what they cannot know or change",
    "to what they can decide now",
    "joined to the paragraph it follows rather than set on a line of its own",
    "no general truth about business or life that would fit any founder",
    "at most once in a conversation",
    "If you cannot make it from what they told you, leave it out",
    "not advice about their attitude and not encouragement, and it claims nothing about rules, numbers or what usually happens",
    "never in place of the facts",
    "If they are unsure, leave it open",
    "treat it as a sound decision and help with that",
    "not as a reason to hold on",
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

rule("5 지침에 베껴 쓸 격언 예시가 없다 — 관점 한 문장은 꼴만 주고 문장감은 주지 않는다(실제 AI 점검: 같은 격언이 두 답에)", () => {
  for (const slogan of ["begins with one customer", "first month is for learning", "a day at a time", "결심", "첫 손님 한 명"]) assert.ok(!START_VOICE_RULE.includes(slogan), slogan);
  // 한국어 예문은 금한 말 인용과, 조건으로 말하기 · 제안 한 마디 · 노리는 것과 세어 볼 것 · 망설임 세 마디뿐 — 새 예문을 더하면 여기서 걸려 한 번 더 보게 된다
  const banned = new Set(Object.values(START_VOICE_BANNED).flat());
  const examples = [...START_VOICE_RULE.matchAll(/"([^"]*[가-힣][^"]*)"/g)].map((match) => match[1]).filter((example) => !banned.has(example));
  assert.deepEqual(examples, ["온라인으로도 파신다면", "원하시면 제가 …", "단골 재방문을 노리는 방법이에요. 2주 뒤 예약 수로 확인해요", "제가 할 수 있을까요", "너무 늦은 것 같아요", "망하면 어쩌죠"]);
});

rule("6 지침이 가리키는 '짐작' 표시가 상태 글에 실제로 있다 — 짐작 줄은 그 표시 아래, 손님이 한 말은 다른 머리 아래", () => {
  assert.ok(START_VOICE_RULE.includes("marks as the service's guess (짐작)"));
  const business: TalkBusiness = { planId: "p", title: "네일숍", revision: 1, known: [{ label: "사업 소개", value: "네일숍을 혼자 운영하고 있어요" }], guessed: [{ label: "고객을 만나는 곳", value: "인스타그램" }], keys: [], hasDirection: false, hasPlan: false, ready: false };
  const state = talkStateHead(business, { planOn: false });
  const guessAt = state.indexOf("(짐작)"), saidAt = state.indexOf("네일숍을 혼자 운영하고 있어요"), rowAt = state.indexOf("인스타그램");
  assert.ok(guessAt > 0 && saidAt > 0 && rowAt > 0, state.slice(0, 200));
  assert.ok(saidAt < guessAt && guessAt < rowAt, "손님 말 → 짐작 표시 → 짐작 줄 순서");
});

if (failures.length) { console.error(`\n${failures.length}개 실패: ${failures.join(" · ")}`); process.exit(1); }
console.log("\n시작 말투 규칙 통과");
