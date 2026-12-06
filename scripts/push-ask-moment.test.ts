import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 — 알림 허용 질문('끝나거나 확인이 필요할 때 알려 드릴까요?')이 뜨는 때는 한 표(lib/push/ask-moment.ts PUSH_ASK_TABLE)가 정한다
 *   (2026-12-06 운영 실제 AI 3건 시험 C: 일을 맡기자마자 — 일이 도는 중 · 키보드가 뜬 채로 — 전체 화면 알림 질문이 덮었다).
 *   1) 표가 모든 칸(일 상태 3 × 키보드 2 × 카드 답 기다림 2 × 답 만드는 중 2 = 24칸)에 답한다 — '보임'은 일이 끝났고 · 키보드가 없고 · 기다리는 카드가 없고 · 답을 만드는 중이 아닐 때뿐
 *   2) 대화 화면 — 질문은 표가 '보임'이라고 할 때만, 끝난 일 카드 아래에서. 도는 일 카드 옆(!card.outcome)에는 없다. 한 번 보이면 키보드가 떠도 사라지지 않는다(한 번만 묻는다)
 *   3) 키보드 — 입력칸에 커서가 있는 동안(focusin · focusout)을 키보드가 떠 있는 것으로 본다
 * 실제 AI 0.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

type Input = { work: "none" | "running" | "ended"; keyboard: boolean; cardWaiting: boolean; replying: boolean };
type Mod = { PUSH_ASK_TABLE?: ReadonlyArray<{ id: string; answer: "show" | "hold"; why: string }>; PUSH_ASK_AXES?: { work: readonly Input["work"][] }; pushAskMoment?: (input: Input) => { answer: "show" | "hold"; row: string } };

async function main() {
  const mod = await import("../lib/push/ask-moment").catch(() => null) as Mod | null;

  await rule("1) 모든 칸에 답 — '보임'은 일이 끝났고 키보드 · 기다리는 카드 · 답 만드는 중이 모두 없을 때뿐", () => {
    assert.equal(typeof mod?.pushAskMoment, "function", "pushAskMoment");
    assert.ok(mod?.PUSH_ASK_TABLE?.length, "표");
    const works = mod!.PUSH_ASK_AXES?.work ?? [];
    assert.deepEqual([...works].sort(), ["ended", "none", "running"], "일 상태 세 가지");
    let cells = 0, shown = 0;
    for (const work of works) for (const keyboard of [false, true]) for (const cardWaiting of [false, true]) for (const replying of [false, true]) {
      const got = mod!.pushAskMoment!({ work, keyboard, cardWaiting, replying });
      cells++;
      assert.ok(mod!.PUSH_ASK_TABLE!.some((row) => row.id === got.row), `${JSON.stringify({ work, keyboard, cardWaiting, replying })}: 표의 줄`);
      const expect = work === "ended" && !keyboard && !cardWaiting && !replying ? "show" : "hold";
      assert.equal(got.answer, expect, JSON.stringify({ work, keyboard, cardWaiting, replying }));
      if (got.answer === "show") shown++;
    }
    assert.equal(cells, 24, "24칸"); assert.equal(shown, 1, "보이는 칸은 하나");
    for (const row of mod!.PUSH_ASK_TABLE!) assert.ok(row.why.trim(), `${row.id}: 까닭 한 줄`);
  });

  await rule("2) 대화 화면 — 표가 '보임'일 때만, 끝난 일 카드 아래 · 도는 일 옆에는 없음 · 한 번 보이면 그대로", () => {
    const cards = read("app/plan/talk/TalkCards.tsx"), talk = read("app/plan/talk/Talk.tsx");
    const uses = cards.match(/<TalkPushAsk \/>/g) ?? [];
    assert.equal(uses.length, 1, "질문은 한 자리");
    const line = cards.split("\n").find((text) => text.includes("<TalkPushAsk />")) ?? "";
    assert.match(line, /pushAsk && card\.outcome/, "표가 보임이라고 한 끝난 일 카드 아래");
    assert.ok(!/!card\.outcome \? <><TalkPushAsk/.test(line) && !/!card\.outcome[^?]*\?[^:]*<TalkPushAsk/.test(line), "도는 일 카드 옆에는 없다");
    assert.match(talk, /pushAskMoment\(\{ work: /, "대화 화면이 표에 묻는다");
    assert.match(talk, /keyboard: keyboardUp/, "키보드는 입력 커서로");
    assert.match(talk, /pushAsk=\{askPush\}/, "표의 답을 카드에 넘긴다");
    assert.match(talk, /if \(moment\.answer === "show"\) setAskPush\(true\)/, "한 번 보이면 키보드가 떠도 사라지지 않는다");
  });

  await rule("3) 키보드 — 입력칸에 커서가 있는 동안", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /const keyboardUp = useTyping\(\)/, "입력 커서 상태");
    const hook = read("app/plan/talk/use-typing.ts");
    assert.match(hook, /addEventListener\("focusin"/); assert.match(hook, /addEventListener\("focusout"/);
    assert.match(hook, /TEXTAREA|INPUT|isContentEditable/, "글 입력 요소만");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\npush-ask-moment: 알림 질문은 일이 끝난 뒤 · 키보드 · 기다리는 카드 · 답 만드는 중이 없을 때 한 번(한 표)");
}
void main();
