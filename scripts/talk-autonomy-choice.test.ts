import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUTONOMY_LEVELS } from "../lib/prefs/autonomy";
import { AUTONOMY_QUESTION, AUTONOMY_STATE_MARK, autonomyAskedBefore, autonomyOptions, autonomyPicked, autonomyState, shownAutonomyOptions } from "../lib/talk/autonomy-choice";
import { TALK_RULES, talkSystemPrompt } from "../lib/talk/prompt";
import type { TalkEvent } from "../lib/talk/protocol";
import { TALK_TOOLS, toolDefinitions, type TalkToolContext } from "../lib/talk/tools";
import type { BusinessStore } from "../lib/talk/business";

/*
 * 첫 대화에서 '어디까지 알아서 할까요'를 선택지로 먼저 묻는다(참고 앱 실측 — 명세 10 의 2-7-2 · 3-12 · 9장 R-FIRST-1). 규칙:
 *   (a) 보기 글은 표(AUTONOMY_LEVELS)에서만 나온다 — AI 는 도구 ask_autonomy 를 부를 뿐 보기 글 · 단계를 넘기지 못한다(입력 칸이 없다)
 *   (b) 단계는 손님의 선택으로만 바뀐다 — 바로 앞에 단계 보기가 보였고 손님 말이 그 보기 글과 글자 그대로 같을 때만 서버가 저장한다.
 *       비슷한 말 · 다른 보기 뒤의 같은 글 · AI 의 도구 입력으로는 바뀌지 않는다
 *   (c) 상태 덩어리의 한 줄이 '물을지'를 정한다 — 고른 적 없음 → 한 번 묻기 · 이번 대화에서 이미 물음 → 다시 묻지 않기 · 고름 → 묻지 않기 · 방금 고름 → 확인 한 줄
 *   (d) 카드 · 일 시작과 겹치지 않는다(카드를 낸 차례 · 바로 앞과 같은 보기는 내지 않는다)
 * 카드 생김새는 지금 보기 칩(choices 사건) — 참고 앱 선택지 카드 모양은 다른 가지가 맡는다.
 * 실제 AI 를 부르지 않는다(도구 · 순수 함수 · 소스만 본다).
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const labels = AUTONOMY_LEVELS.map((level) => level.label);

// 도구 실행은 비동기 — 시험 묶음은 CJS 로도 돌아서 맨 위 await 대신 함수 하나로 감싼다
async function main() {
// ── (a) 보기 글은 표에서만 ──
{
  assert.deepEqual(autonomyOptions(), labels, "보기 = 세 단계 이름(표 순서)");
  for (const option of autonomyOptions()) assert.ok(option.length <= 40, `보기 글이 칩 한도(40자) 안 — ${option}`);
  assert.equal(AUTONOMY_QUESTION, "어디까지 알아서 할까요?");
  const tool = TALK_TOOLS.find((item) => item.name === "ask_autonomy");
  assert.ok(tool && tool.status === "ready" && tool.ends === true, "ask_autonomy — 열린 도구, 부르면 차례가 끝난다(보기 칩)");
  assert.deepEqual(tool!.input_schema, { type: "object", properties: {} }, "AI 가 넘길 칸이 없다(보기 글 · 단계를 AI 가 정하지 못한다)");
  const names = toolDefinitions().map((item) => item.name);
  assert.equal(names[names.indexOf("offer_choices") + 1], "ask_autonomy", "보기 칩 도구 바로 뒤");
  const events: TalkEvent[] = [];
  const context: TalkToolContext = { ownerHash: "a".repeat(64), planId: null, said: [], store: {} as BusinessStore, remoteAvailable: false, now: () => new Date(), emit: (event) => events.push(event), turn: { say: [], question: "", cards: 0 } };
  // AI 가 엉뚱한 입력을 넣어도 보기는 표의 세 이름 그대로
  const shown = await tool!.run!(context, { options: ["알아서 다 해", "결제까지 해"], level: "max_auto" }, "a1") as { shown: number };
  assert.equal(shown.shown, 3);
  assert.deepEqual(events, [{ type: "choices", options: labels }], "보기 칩 = 세 단계 이름");
  assert.equal(context.turn!.question, AUTONOMY_QUESTION, "질문 줄은 정해진 문장");
  // (d) 카드를 낸 차례 · 바로 앞과 같은 보기는 내지 않는다
  const quiet: TalkEvent[] = [];
  assert.equal((await tool!.run!({ ...context, emit: (event) => quiet.push(event), turn: { say: [], question: "", cards: 1 } }, {}, "a2") as { shown: number }).shown, 0, "카드를 낸 차례에는 겹쳐 내지 않는다");
  assert.equal((await tool!.run!({ ...context, emit: (event) => quiet.push(event), lastChoices: [...labels].reverse() }, {}, "a3") as { shown: number }).shown, 0, "바로 앞 차례와 같은 보기는 또 내지 않는다");
  assert.equal(quiet.length, 0);
  // 도구는 저장하지 않는다 — 저장은 손님 말을 받은 서버(route)만
  const body = read("lib/talk/tools.ts");
  const own = body.slice(body.indexOf('name: "ask_autonomy"'), body.indexOf("  {\n", body.indexOf('name: "ask_autonomy"')));
  assert.ok(own.length > 100 && !/saveAutonomy|autonomyStore|\.write\(|fetch\(/.test(own), "ask_autonomy 는 단계를 저장하지 않는다(AI 가 단계를 바꾸지 못한다)");
}

// ── (b) 손님의 선택으로만 ──
{
  const shown = autonomyOptions();
  labels.forEach((label, index) => assert.equal(autonomyPicked(label, shown), AUTONOMY_LEVELS[index].id, `'${label}'을 누르면 ${AUTONOMY_LEVELS[index].id}`));
  assert.equal(autonomyPicked(`  ${labels[2]} `, shown), "max_auto", "앞뒤 빈칸은 같은 말");
  assert.equal(autonomyPicked(labels[2], undefined), null, "보기가 보이지 않았으면 저장하지 않는다");
  assert.equal(autonomyPicked(labels[2], ["100만원 미만", labels[2]]), null, "다른 보기 묶음 뒤의 같은 글은 단계 선택이 아니다");
  assert.equal(autonomyPicked(labels[2], shown.slice(0, 2)), null, "단계 보기가 다 보였을 때만");
  for (const loose of ["최대한 알아서 해줘", "다 알아서 해", "max_auto", "3", "결제까지 알아서"]) assert.equal(autonomyPicked(loose, shown), null, `비슷한 말(${loose})로는 바뀌지 않는다 — 말로 바꾸려면 AI 가 다시 보기를 띄운다`);
  assert.ok(shownAutonomyOptions([...shown].reverse()) && !shownAutonomyOptions([]) && !shownAutonomyOptions(null), "보기 순서는 상관없다 · 빈 보기는 아니다");
  // 서버 — 손님 말 + 보인 보기로만 저장하고, 결과 차례(작업 끝 알림)에는 저장하지 않는다
  const route = read("app/api/talk/route.ts");
  assert.match(route, /let picked = turn\.report \? null : autonomyPicked\(turn\.message, turn\.shown\);/, "저장할 값은 손님 말과 보인 보기에서만 나온다");
  assert.match(route, /saveAutonomy\(prefs, identity\.ownerHash, picked\)/, "저장 규칙은 한 곳(saveAutonomy — 내 설정 슬라이더와 같은 표)");
  assert.equal((route.match(/saveAutonomy\(/g) ?? []).length, 1, "대화 길에서 단계를 저장하는 곳은 하나뿐");
  assert.match(route, /!== 200\) picked = null/, "저장이 안 되면 '골랐다'고 AI 에게 말하지 않는다");
  assert.match(route, /const startDeps = \{ \.\.\.agentDeps, readAutonomy: async \(\) => autonomy \};/, "방금 고른 단계가 이번 차례의 일 시작에도 쓰인다");
  assert.ok(route.indexOf("autonomyPicked(") < route.indexOf("const startDeps"), "일을 시작하기 전에 고른 값을 저장한다");
}

// ── (c) 상태 한 줄 ──
{
  const fresh = autonomyState({ level: "ask_irreversible", chosen: false, picked: null, askedBefore: false });
  assert.ok(fresh.startsWith(AUTONOMY_STATE_MARK) && /ask_autonomy/.test(fresh) && /아직 고르지 않았어요/.test(fresh), `고른 적 없음 → 묻기 — ${fresh}`);
  assert.match(fresh, /unless this turn starts web work or shows a card/, "일을 시작하거나 카드를 내는 차례에는 미룬다");
  const again = autonomyState({ level: "ask_irreversible", chosen: false, picked: null, askedBefore: true });
  assert.match(again, /do not ask again/, "이번 대화에서 이미 물었으면 다시 묻지 않는다");
  const chosen = autonomyState({ level: "max_auto", chosen: true, picked: null, askedBefore: false });
  assert.ok(chosen.includes(`"${labels[2]}"`) && /Do not ask it unless/.test(chosen), `고름 → 묻지 않기 — ${chosen}`);
  const picked = autonomyState({ level: "ask_all", chosen: true, picked: "ask_all", askedBefore: true });
  assert.ok(picked.includes(`"${labels[0]}"`) && /골라 저장했어요/.test(picked) && /Do not ask it again/.test(picked), `방금 고름 → 확인 한 줄 — ${picked}`);
  assert.ok(autonomyAskedBefore([{ role: "assistant", text: "안녕하세요.\n\n어디까지 알아서 할까요?" }]), "AI 가 이미 물은 대화");
  assert.ok(!autonomyAskedBefore([{ role: "user", text: "어디까지 알아서 해 줄 수 있어?" }]), "손님 말은 '물었다'가 아니다");
  const route = read("app/api/talk/route.ts");
  assert.match(route, /\$\{report \? "" : `\\n\$\{autonomyLine\}`\}/, "상태 덩어리에 한 줄(결과 차례에는 빼고)");
  // 프롬프트 — 규칙 표에 있고, AI 가 단계를 바꾸지 못한다고 적혀 있다
  const rule = TALK_RULES.find((item) => item.id === "autonomy");
  assert.ok(rule && talkSystemPrompt().includes(rule.text), "규칙 'autonomy' 가 시스템 프롬프트에 있다");
  assert.match(rule!.text, /ask_autonomy/);
  assert.match(rule!.text, /you never change it, never pick for them/, "AI 는 단계를 바꾸거나 대신 고르지 않는다");
  assert.match(rule!.text, /never a turn that starts web work or shows a card/, "일 시작 · 카드와 겹치지 않는다");
  for (const path of ["lib/talk/autonomy-choice.ts", "lib/talk/tools.ts", "lib/talk/prompt.ts"]) assert.ok(!/\uD53C\uD074|p[i]ckle/i.test(read(path)), `${path}: 경쟁 제품 이름이 없다`);
}

}

main().then(() => console.log(`talk-autonomy-choice: ok (보기 ${labels.length}개 · 손님 말로만 저장 · 상태 4가지)`), (error) => { console.error(error); process.exit(1); });
