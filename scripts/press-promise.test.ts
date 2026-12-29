import assert from "node:assert/strict";

/*
 * 규칙 — 손님에게 하는 '누가 누르나' 약속은 되돌리기 어려운 상태 변경 표(lib/agent/run/guard.ts IRREVERSIBLE_TABLE)에서 만든다
 *   (2026-12-06 운영 실제 AI 3건 시험 K: AI 가 "제출은 승인을 받은 뒤에만 할게요"라고 말했는데, 실제로는 최종 제출 단추('Submit order')를
 *   손님이 직접 누르게 넘겼다 — 표의 tier hand. 말과 동작이 달랐다. 지침의 "Never submit, pay … without their approval" 이 그 말을 낳았다).
 *   (2026-12-06 뒤: 사장님 결정 D4 로 최종 제출은 표에서 press 가 됐다 — 승인한 값 그대로일 때 AI 가 누른다. 그래서 '제출은 승인 뒤에' 는 이제 맞는 약속이고 '제출은 직접 눌러 주세요' 가 틀린 약속이다.)
 *   표(누가 누르는지)는 바꾸지 않는다. 바뀌는 것은 약속 문장뿐 — 표에서 만든 한 문장(lib/agent/press-promise.ts)만 쓴다.
 *   1) 만든 문장이 표를 따른다 — hand 줄은 '손님이 직접 누름(승인해도 AI 는 안 누름)', press 줄은 '승인 뒤 AI 가 누름', 손님이 누르는 사이트 표(site-policy)까지.
 *      표에 줄을 더하면 이름이 없을 때 떨어진다(이름 표 = 표의 종류)
 *   2) 대화 지침(범용 · 옛 사업 전용) · start_work 설명 · 첫 대화 안내가 그 문장을 쓴다
 *   3) 그 밖에 표와 다른 약속이 없다 — 지침 · 도구 설명 · 도구 결과 문구 · 첫 대화 · 자율 단계 문구 어디에도
 *      (hand 낱말 + 승인 · 여쭤 · 물어 = 'AI 가 승인 뒤 한다'는 약속, press 낱말 + '손님이 직접 누름' = 반대 약속)
 *   4) 검사기가 실제로 잡는다 — 운영에서 나온 말 · 예전 지침 문장
 * 실제 AI 0.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

type Mod = { PRESS_NAMES?: Record<string, { ko: string; en: string }>; pressPromiseRule?: () => string; pressPromiseKo?: () => string; promiseConflicts?: (text: string) => string[] };

async function main() {
  const mod = await import("../lib/agent/press-promise").catch(() => null) as Mod | null;
  const { IRREVERSIBLE_TABLE } = await import("../lib/agent/run/guard");
  const { SITE_POLICIES } = await import("../lib/agent/run/site-policy");
  const { talkSystemPrompt, TALK_RULES, TALK_PLAN_FIRST_RULES, serverBrowserState } = await import("../lib/talk/prompt");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { INTRO_TEXTS, INTRO_QUESTION } = await import("../lib/talk/intro");
  const { AUTONOMY_LEVELS, ALWAYS_ASK_LINE } = await import("../lib/prefs/autonomy");
  const { runningWorkState } = await import("../lib/talk/stop");
  const hand = IRREVERSIBLE_TABLE.filter((row) => row.tier === "hand"), press = IRREVERSIBLE_TABLE.filter((row) => row.tier === "press");

  await rule("1) 만든 문장이 표를 따른다 — hand 는 손님이 직접, press 는 승인 뒤 AI 가 · 손님이 누르는 사이트까지 · 이름 표 = 표의 종류", () => {
    assert.equal(typeof mod?.pressPromiseRule, "function", "pressPromiseRule");
    assert.deepEqual(Object.keys(mod!.PRESS_NAMES ?? {}).sort(), IRREVERSIBLE_TABLE.map((row) => row.kind).sort(), "표의 종류마다 이름(줄을 더하면 이름도)");
    const en = mod!.pressPromiseRule!(), ko = mod!.pressPromiseKo!();
    const [founderPart, aiPart] = en.split(/You press these only after/);
    assert.ok(founderPart && aiPart, "두 묶음 — 손님이 누름 · 승인 뒤 AI 가 누름");
    for (const row of hand) { assert.ok(founderPart.includes(mod!.PRESS_NAMES![row.kind].en), `${row.kind}: 손님이 누르는 묶음`); assert.ok(!aiPart.includes(`${mod!.PRESS_NAMES![row.kind].en} (`), `${row.kind}: AI 묶음에 없음`); }
    for (const row of press) { assert.ok(aiPart.includes(mod!.PRESS_NAMES![row.kind].en), `${row.kind}: 승인 뒤 AI 가 누르는 묶음`); assert.ok(!founderPart.includes(`${mod!.PRESS_NAMES![row.kind].en} (`), `${row.kind}: 손님 묶음에 없음`); }
    assert.match(founderPart, /never press them, not even after approval/, "hand 는 승인해도 AI 가 누르지 않는다");
    for (const site of SITE_POLICIES.filter((item) => !item.policy.pressAfterApproval)) assert.ok(en.includes(site.suffix), `${site.suffix}: 모두 손님이 누르는 사이트`);
    // 손님에게 보이는 한 줄은 어느 자율 단계에서도 참인 것만 — hand 줄은 늘 직접, press 줄은 단계마다 달라('자동 처리'는 보내기 · 예약을 묻지 않고 누른다) 여기서 '여쭤본다'고 하지 않는다
    assert.match(ko, /은 직접 눌러 주세요\.$/, `손님에게 보이는 한 줄 (${ko})`);
    for (const row of hand) assert.ok(ko.includes(mod!.PRESS_NAMES![row.kind].ko), `${row.kind}: 직접 누르는 쪽`);
    for (const row of press) assert.ok(!ko.includes(mod!.PRESS_NAMES![row.kind].ko), `${row.kind}: 단계마다 다른 것은 약속하지 않는다`);
    assert.doesNotMatch(ko, /여쭤|물어|승인/, "단계마다 다른 '먼저 묻기'를 약속하지 않는다");
  });

  await rule("2) 대화 지침 · start_work 설명 · 첫 대화 안내가 그 문장을 쓴다", () => {
    const en = mod?.pressPromiseRule?.() ?? "<없음>", ko = mod?.pressPromiseKo?.() ?? "<없음>";
    assert.ok(talkSystemPrompt().includes(en), "범용 지침");
    assert.ok(talkSystemPrompt({ mode: "plan-first" }).includes(en), "옛 사업 전용 지침");
    assert.ok(TALK_RULES.find((item) => item.id === "work")!.text.includes(en) && TALK_PLAN_FIRST_RULES.find((item) => item.id === "work")!.text.includes(en), "일 맡기기 줄");
    assert.ok(TALK_TOOLS.find((tool) => tool.name === "start_work")!.description.includes(en), "start_work 설명");
    assert.ok(INTRO_TEXTS.some((text) => text.includes(ko)), "첫 대화 안내");
  });

  await rule("3) 그 밖에 표와 다른 약속이 없다 — 지침 · 도구 · 도구 결과 문구 · 첫 대화 · 자율 단계 문구", async () => {
    assert.equal(typeof mod?.promiseConflicts, "function", "promiseConflicts");
    const listServices = TALK_TOOLS.find((tool) => tool.name === "list_services");
    const said: string[] = [];
    const served = listServices?.run ? JSON.stringify(await listServices.run({ turn: { say: said } } as never, {}, "call-1")) : "";
    const texts: Array<[string, string]> = [
      ["범용 지침", talkSystemPrompt()], ["옛 사업 전용 지침", talkSystemPrompt({ mode: "plan-first" })],
      ...TALK_TOOLS.flatMap((tool) => [[`${tool.name}.when`, tool.when], [`${tool.name}.description`, tool.description ?? ""]] as Array<[string, string]>),
      ["list_services 결과", served], ["list_services 말", said.join("\n")],
      ...INTRO_TEXTS.map((text, index) => [`첫 대화 ${index + 1}`, text] as [string, string]), ["첫 대화 질문", INTRO_QUESTION],
      ...AUTONOMY_LEVELS.map((level) => [`자율 ${level.id}`, `${level.label}. ${level.line}`] as [string, string]), ["자율 늘 묻는 줄", ALWAYS_ASK_LINE],
      ["도는 일 상태", runningWorkState(true)], ["서버 브라우저 상태", `${serverBrowserState(true)}\n${serverBrowserState(false)}`],
    ];
    for (const [where, text] of texts) assert.deepEqual(mod!.promiseConflicts!(text), [], `${where}: 표와 다른 약속`);
  });

  await rule("4) 검사기가 실제로 잡는다 — 운영에서 나온 말 · 예전 지침 문장", () => {
    const caught = (text: string) => mod?.promiseConflicts?.(text).length ?? 0;
    for (const bad of [
      "네, 맡을게요. 주문 양식에 이름을 채울게요. 결제는 승인을 받은 뒤에만 할게요.",
      "제출은 직접 눌러 주세요.",
      "결제 · 제출 · 보내기는 꼭 먼저 여쭤볼게요.",
      "Never submit, pay, send, delete or agree to anything without their approval.",
      "Reading and looking around need no permission; anything hard to undo (submit, pay, send, delete, agree) is asked by an approval card when the moment comes, and payment and final submission are always the founder's to press.",
      "Anything a browser can do on public websites (look up, compare, fill in forms - submit, pay, send and delete only with their approval), web research, documents.",
      "보내기는 손님이 직접 누르세요.",
    ]) assert.ok(caught(bad) > 0, `잡아야 함: ${bad}`);
    for (const good of ["신청서를 채우고 제출 앞에서 멈출게요.", "결제는 안 했어요.", "보내기 전에 여쭤볼게요.", "결제는 직접 눌러 주세요.", "제출은 승인을 받은 뒤에만 할게요.", mod?.pressPromiseKo?.() ?? ""]) assert.equal(caught(good), 0, `괜찮은 말: ${good}`);
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\npress-promise: 누가 누르나 약속은 표(IRREVERSIBLE_TABLE)에서 만든 문장뿐 — 지침 · 도구 · 첫 대화에 다른 약속 없음");
}
void main();
