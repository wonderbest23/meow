import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkHistoryTurn } from "../lib/talk/protocol";

/*
 * 규칙 — 일이 도는 중 그 일을 시작시킨 말을 또 보내면 서버는 AI 를 부르지 않고 빈 차례로 끝낸다(2026-12-06 운영, #704 뒤:
 *   같은 부탁을 또 보내자 새 일은 안 시작했지만 AI 가 "지금 진행 중이에요 … 결과가 나오면 알려 드릴게요" 라고 답했다.
 *   참고 앱 실측: 손님 말풍선만 쌓이고 답은 없다 — 진행은 머리줄 한 줄과 점 셋, 결과는 처음 일의 결과 한 번).
 *   #704 는 start_work 도구 안의 문지기라 모델이 도구 없이 말로 답하면 못 막았다 — 그래서 AI 를 부르기 전에 서버가 판단한다.
 *   실제 AI 0 · 작업 서버 0(가짜 조회).
 *   1) 끝나지 않은 일 + 그 일을 시작시킨 말과 같은 말(공백 · 문장부호 차이 무시) + 작업 서버가 그 일이 이 손님 것이고 실제로 돌고(running) 있다 → 조용한 차례
 *      승인 · 선택 기다림(needs_human) · 이미 끝난 일 · 시작시킨 말이 아주 짧은 답류(QUIET_MIN_CHARS 이하)는 AI 로 보낸다(#709 대조)
 *   2) 다른 말('그만해 줘' · 새 부탁 · 질문), 더 앞의 같은 말('네'), 그 일을 시작시키지 않은 말 → AI 가 답한다
 *   3) 작업 서버가 모르는 일(남의 일 · 없는 번호) · 조회 실패 · 화면이 일 번호를 안 보냄 · 결과 차례 · 첨부 → AI 가 답한다
 *   4) '그 일을 시작시킨 말'은 대화 기록에서 끝나지 않은 일 줄(화면이 적는 같은 표시 — lib/talk/storage.ts) 바로 앞의 손님 말이다
 *   5) 대화 API 는 AI 를 부르기 전에 묻고, 조용한 차례는 글 · 카드 없이 done 하나 · 하루 횟수는 되돌리지 않는다(말 번호당 한 번 센다) · 화면은 빈 답을 말풍선으로 남기지 않는다
 *   6) 도는 일이 있다는 상태 줄에 '중간 보고 말풍선을 만들지 않는다'가 있다(AI 가 불리는 다른 말 차례에도)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const ASK = "예스24에서 요즘 제일 잘 팔리는 책 1위가 뭔지 알려 줘";

async function main() {
  const work = await import("../lib/talk/work-active");
  const { talkHistory } = await import("../lib/talk/storage");
  const quietRepeat = (work as Record<string, unknown>).quietRepeat as undefined | ((turn: Record<string, unknown>, deps: { status(runId: string): Promise<string | null> }) => Promise<boolean>);
  const workAsk = (work as Record<string, unknown>).workAsk as undefined | ((history: TalkHistoryTurn[]) => string | null);
  // 화면이 실제로 만드는 기록 — 손님 말 → '맡을게요' + 일 카드(끝나지 않음)
  const history = talkHistory([
    { id: "u0", role: "user", text: "네", at: 1 },
    { id: "a0", role: "assistant", text: "안녕하세요. 무엇을 도와 드릴까요?", at: 2 },
    { id: "u1", role: "user", text: ASK, at: 3 },
    { id: "a1", role: "assistant", text: "네, 맡을게요. 예스24 베스트셀러 1위만 확인하고 멈출게요. 먼저 예스24 베스트셀러를 열어 볼게요.", at: 4, cards: [{ kind: "work", id: "c1", title: "예스24 베스트셀러 1위 확인", line: "예스24를 여는 중", goal: ASK, runId: "run-mine", at: 4 }] },
  ] as never);
  const running = (map: Record<string, string>) => ({ status: async (runId: string) => map[runId] ?? null });
  const turn = (message: string, over: Record<string, unknown> = {}) => ({ message, history, runId: "run-mine", ...over });

  await rule("1) 도는 일을 시작시킨 말과 같은 말(공백 · 문장부호 차이 무시) → 조용한 차례", async () => {
    assert.equal(typeof quietRepeat, "function", "lib/talk/work-active.ts 에 quietRepeat 가 있다");
    for (const again of [ASK, `  ${ASK}  `, "예스24에서 요즘 제일 잘 팔리는 책 1위가 뭔지 알려 줘!", "예스24에서, 요즘 제일 잘 팔리는 책 1위가 뭔지 알려줘?"]) {
      assert.equal(await quietRepeat!(turn(again), running({ "run-mine": "running" })), true, `조용히: ${again}`);
    }
  });

  await rule("1-1) 승인 · 선택 기다림(needs_human)이면 AI 로 보낸다 — 손님 답이 삼켜져 일이 승인에 묶이지 않게", async () => {
    assert.equal(typeof quietRepeat, "function");
    assert.equal(await quietRepeat!(turn(ASK), running({ "run-mine": "needs_human" })), false, "승인 · 선택 기다림은 조용히 끝내지 않는다");
  });

  await rule("1-2) 이미 끝난 일(done · failed · stopped)이면 AI 로 보낸다 — 결과가 화면에 안 닿았을 때 다시 부탁하면 답이 있다", async () => {
    assert.equal(typeof quietRepeat, "function");
    for (const end of ["done", "failed", "stopped"]) assert.equal(await quietRepeat!(turn(ASK), running({ "run-mine": end })), false, `끝난 일(${end})은 조용히 끝내지 않는다`);
  });

  await rule("1-3) 시작시킨 말이 아주 짧으면(답류 '네' · '1번' · '응') 조용한 판정에서 뺀다 — 기준 글자 수는 상수 한 곳", async () => {
    assert.equal(typeof quietRepeat, "function");
    const min = (work as Record<string, unknown>).QUIET_MIN_CHARS;
    assert.equal(typeof min, "number", "lib/talk/work-active.ts 에 QUIET_MIN_CHARS 가 있다");
    for (const short of ["네", "1번", "응!", "해 줘"]) {
      const shortHistory = talkHistory([
        { id: "u1", role: "user", text: short, at: 1 },
        { id: "a1", role: "assistant", text: "네, 맡을게요.", at: 2, cards: [{ kind: "work", id: "c1", title: "확인", line: "여는 중", goal: ASK, runId: "run-mine", at: 2 }] },
      ] as never);
      assert.equal(await quietRepeat!({ message: short, history: shortHistory, runId: "run-mine" }, running({ "run-mine": "running" })), false, `짧은 말 '${short}'은 AI 가 답한다`);
    }
    assert.ok(ASK.replace(/[\s\p{P}\p{S}]/gu, "").length > (min as number), "보통 부탁은 기준보다 길다");
  });

  await rule("2) 다른 말 · 더 앞의 같은 말 · 시작시키지 않은 말은 AI 가 답한다", async () => {
    assert.equal(typeof quietRepeat, "function");
    for (const other of ["그만해 줘", "교보문고 1위도 알려 줘", "얼마나 걸려?", "네", "안녕하세요. 무엇을 도와 드릴까요?", "", "  !? "]) {
      assert.equal(await quietRepeat!(turn(other), running({ "run-mine": "running" })), false, `답한다: '${other}'`);
    }
  });

  await rule("3) 남의 일 · 모르는 번호 · 조회 실패 · 번호 없음 · 결과 차례 · 첨부 → AI 가 답한다", async () => {
    assert.equal(typeof quietRepeat, "function");
    assert.equal(await quietRepeat!(turn(ASK), running({})), false, "작업 서버가 이 손님 것으로 모르는 일(남의 일 · 없는 번호)");
    assert.equal(await quietRepeat!(turn(ASK), { status: async () => { throw new Error("작업 서버가 잠깐 안 됨"); } }), false, "묻지 못하면 AI 가 답한다(start_work 문지기가 새 일은 막는다)");
    assert.equal(await quietRepeat!(turn(ASK, { runId: undefined }), running({ "run-mine": "running" })), false, "화면이 끝나지 않은 일 번호를 안 보냄");
    assert.equal(await quietRepeat!(turn(ASK, { report: { runId: "run-mine" } }), running({ "run-mine": "running" })), false, "결과 차례");
    assert.equal(await quietRepeat!(turn(ASK, { attachments: [{ kind: "image", name: "a.png" }] }), running({ "run-mine": "running" })), false, "사진 · 파일을 붙인 말");
    let asked = 0;
    await quietRepeat!(turn("그만해 줘"), { status: async () => { asked += 1; return "running"; } });
    assert.equal(asked, 0, "다른 말이면 작업 서버에 묻지도 않는다(보통 차례가 느려지지 않는다)");
  });

  await rule("4) '그 일을 시작시킨 말' = 기록의 끝나지 않은 일 줄 바로 앞 손님 말 · 화면과 같은 표시 한 곳", async () => {
    assert.equal(typeof workAsk, "function", "lib/talk/work-active.ts 에 workAsk 가 있다");
    assert.equal(workAsk!(history), ASK);
    const finished = talkHistory([{ id: "u1", role: "user", text: ASK, at: 1 }, { id: "a1", role: "assistant", text: "네, 맡을게요.", at: 2, cards: [{ kind: "work", id: "c1", title: "확인", line: "", goal: ASK, runId: "run-mine", at: 2, outcome: { status: "done", line: "1위는 ○○예요" } }] }] as never);
    assert.equal(workAsk!(finished), null, "끝난 일은 없음");
    assert.equal(workAsk!([]), null);
    assert.match(read("lib/talk/storage.ts"), /WORK_RUNNING_MARK/, "화면이 기록에 적는 표시와 서버가 찾는 표시가 같은 상수");
  });

  await rule("5) 대화 API — AI 를 부르기 전에 묻고, 조용한 차례는 done 하나 · 하루 횟수를 되돌리지 않는다 · 빈 답은 말풍선이 아니다", () => {
    const route = read("app/api/talk/route.ts");
    const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function GET"));
    const ask = post.indexOf("await quietRepeat(turn,"), model = post.indexOf("talkModelCall("), engine = post.indexOf("await runTalkTurn(");
    assert.ok(ask > 0 && ask < model && ask < engine, "AI 를 부르기 전에 판단한다");
    assert.match(post, /status: async \(runId\) => \(await pendingAgentRequest\(identity, runId, agentDeps\)\)\?\.status \?\? null/, "작업 서버에 이 손님 이름으로 묻는다(남의 일은 null)");
    assert.match(post, /if \(quiet\) \{[^}]*emit\(\{ type: "done", reason: "end", steps: 0 \}\)/, "글 · 카드 없이 done 하나");
    assert.ok(!/quiet[^\n]*refundTalkTurn|refundTalkTurn[^\n]*quiet/.test(post), "조용한 차례는 하루 횟수를 되돌리지 않는다(같은 말 번호로 여러 번 보내도 한도가 늘지 않는다)");
    const early = post.slice(post.indexOf("const quiet = "), post.indexOf("if (quiet) {"));
    assert.ok(early.length > 0 && !early.includes("refundTalkTurn"), "판단부터 빈 차례 끝까지 되돌리기가 없다");
    const quietEnd = post.slice(post.indexOf("if (quiet) {"), post.indexOf("\n", post.indexOf("if (quiet) {")));
    assert.ok(!quietEnd.includes("refundTalkTurn"), "빈 차례를 닫는 줄에도 되돌리기가 없다");
    assert.match(read("app/plan/talk/Talk.tsx"), /current\.filter\(\(message\) => message\.id !== reply\.id \|\| message\.text\.trim\(\) \|\| message\.cards\?\.length\)/, "빈 답은 화면이 말풍선으로 남기지 않는다");
  });

  await rule("6) 도는 일 상태 줄 — 중간 보고 말풍선을 만들지 않는다", async () => {
    const { runningWorkState } = await import("../lib/talk/stop");
    const line = runningWorkState(true);
    assert.match(line, /never write a progress report/i, line);
    assert.ok(line.includes("The founder can stop it in words: call stop_work when they ask to stop or cancel it."), "멈추기 문장 글자 그대로");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk quiet while working: 도는 일을 또 부탁하면 답 없이 말풍선만 쌓인다");
}
void main();
