import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 — 다시 들어왔을 때의 이어 하기 한 줄("여기까지 했어요 … 다음은 ○○")은 한 번 들어올 때 한 번, 말이 될 때만(2026-12-06 운영:
 * "뭔 내용만 해도 사업자등록 버튼이 고정되어 있으니 헷갈려"). 재현: 대화 GET · 서버 기록이 늦게 오면 손님이 이미 보낸 말의 답 뒤에 한 줄이 다시 붙었다.
 *   1) 들어와서 지난 대화가 끝난 AI 답으로 끝나 있으면 한 번 보인다
 *   2) 이번 방문에서 손님이 무엇이든 보냈으면(말 · 칩 · 첫 대화 선택 · 되돌리기) 그 방문에서는 다시 붙지 않는다 — 서버 답이 늦게 와도
 *   3) 답을 기다리는 중 · 흘러나오는 중 · 줄 선 말 · 도는 일이 있으면 붙지 않는다
 *   4) 마지막 AI 답에 보기 칩이 있거나 끊긴 · 실패한 답이면 붙지 않는다(그쪽이 먼저)
 *   5) 대화 기록이 비었으면(이 기기 · 서버 둘 다) 붙지 않는다
 *   6) 사업이 마지막으로 바뀐 뒤에 손님이 다른 말을 했으면(대화가 다른 일로 넘어갔으면) 붙지 않는다 · 사업이 없으면 없다
 *   7) 화면은 한 줄을 이 판단 하나로만 그린다(따로 켜고 끄는 곳이 없다) · 대화 GET 은 사업이 바뀐 때를 함께 준다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const resumeModule = await import("../lib/talk/resume") as typeof import("../lib/talk/resume") & { resumeForVisit?: (visit: unknown) => unknown };
  const { talkResume } = resumeModule;
  const resumeForVisit = resumeModule.resumeForVisit as ((visit: Record<string, unknown>) => { done: string; next: string; say: string } | null) | undefined;
  const { planOptionalResume } = await import("../lib/talk/plan-optional");
  const T0 = Date.parse("2026-12-06T09:00:00Z");
  const line = { done: "사업 내용을 적어 뒀어요", next: "사업자등록", say: "사업자등록 해 줘", at: T0 + 2_000 };
  const said = (text: string, at: number) => ({ id: `u${at}`, role: "user" as const, text, at });
  const answer = (text: string, at: number, extra: Record<string, unknown> = {}) => ({ id: `a${at}`, role: "assistant" as const, text, at, ...extra });
  // 사업 문장 → 사업 저장(line.at) → AI 답 — 그 뒤 손님 말 없음
  const thread = [said("동네에서 작은 책방을 해 보려고 해요", T0), answer("좋아요. 적어 뒀어요.", T0 + 3_000)];
  const visit = (over: Record<string, unknown> = {}) => ({ line, thread, acted: false, busy: false, working: false, ...over });
  const decide = (over: Record<string, unknown> = {}) => { assert.ok(resumeForVisit, "lib/talk/resume.ts 에 resumeForVisit(이번 방문에 한 줄을 보일지 한 곳에서 정하는 함수)이 있다"); return resumeForVisit(visit(over)); };

  await rule("1) 들어와서 지난 대화가 끝난 AI 답으로 끝나 있으면 한 번 보인다", () => {
    assert.deepEqual(decide(), line);
  });

  await rule("2) 이번 방문에서 손님이 무엇이든 보냈으면 다시 붙지 않는다 — 서버 답이 늦게 와 답 뒤에 붙던 재현 장면", () => {
    assert.equal(decide({ acted: true }), null, "보낸 뒤");
    // 늦게 온 대화 GET: 그 사이 손님 말과 답이 이미 끝나 있다(busy · 줄 없음) — 그래도 이번 방문에 보냈으니 없다
    const late = [...thread, said("오늘 저녁 메뉴 추천해 줘", T0 + 60_000), answer("김치찌개 어때요?", T0 + 62_000)];
    assert.equal(decide({ thread: late, acted: true }), null, "늦게 온 서버 답");
  });

  await rule("3) 답을 기다리는 중 · 흘러나오는 중 · 도는 일이 있으면 붙지 않는다", () => {
    assert.equal(decide({ busy: true }), null, "기다리는 중");
    assert.equal(decide({ working: true }), null, "도는 일");
    assert.equal(decide({ thread: [...thread, said("하나 더", T0 + 4_000)] }), null, "마지막이 손님 말(답이 아직)");
  });

  await rule("4) 마지막 AI 답에 보기 칩이 있거나 끊긴 · 실패한 답이면 붙지 않는다", () => {
    assert.equal(decide({ thread: [thread[0], answer("어느 지점으로 할까요?", T0 + 3_000, { choices: ["강남점", "홍대점"] })] }), null, "칩");
    assert.equal(decide({ thread: [thread[0], answer("지금은…", T0 + 3_000, { cut: true })] }), null, "끊김");
    assert.equal(decide({ thread: [thread[0], answer("지금은 답하지 못했어요.", T0 + 3_000, { failed: true })] }), null, "실패");
  });

  await rule("5) 대화 기록이 비었으면 붙지 않는다 · 숨은 결과 차례는 대화로 치지 않는다", () => {
    assert.equal(decide({ thread: [] }), null, "빈 대화");
    assert.deepEqual(decide({ thread: [...thread, { id: "r1", role: "user", text: "", at: T0 + 90_000, report: { runId: "run-1" } }, answer("맡기신 일을 끝냈어요.", T0 + 91_000)] }), line, "결과 차례(손님이 한 말이 아니다)는 '다른 말'이 아니다");
  });

  await rule("6) 사업이 바뀐 뒤에 손님이 다른 말을 했으면 붙지 않는다 · 사업이 없으면 없다", () => {
    const moved = [...thread, said("오늘 저녁 메뉴 추천해 줘", T0 + 60_000), answer("김치찌개 어때요?", T0 + 62_000)];
    assert.equal(decide({ thread: moved }), null, "사업 뒤 다른 일");
    assert.deepEqual(decide({ thread: moved, line: { ...line, at: T0 + 70_000 } }), { ...line, at: T0 + 70_000 }, "그 뒤 사업이 다시 바뀌었으면(계획서 · 저장) 다시 말이 된다");
    assert.equal(decide({ line: null }), null, "한 줄이 없으면 없다");
    assert.equal(talkResume(null), null, "사업이 없으면 한 줄도 없다");
    assert.equal(planOptionalResume(null), null, "계획서 옵션 모드도 사업이 없으면 없다");
  });

  await rule("7) 화면은 한 줄을 이 판단 하나로만 그린다 · 대화 GET 은 사업이 바뀐 때를 함께 준다", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /resumeForVisit\(\{/, "Talk.tsx 가 resumeForVisit 로 정한다");
    assert.doesNotMatch(talk, /setResume\(/, "한 줄을 따로 켜고 끄는 곳(setResume)이 없다 — 서버 답이 늦게 와도 다시 붙지 않게");
    for (const [name, at] of [["send", "const send = useCallback("], ["picked", "const picked = useCallback("], ["rewind", "const rewind = useCallback("]] as const) {
      const start = talk.indexOf(at), body = talk.slice(start, talk.indexOf("}, [", start));
      assert.ok(start > 0 && /setActed\(true\)/.test(body), `${name} 은 이번 방문에 손님이 움직였다고 적는다(setActed(true))`);
    }
    const route = read("app/api/talk/route.ts");
    assert.match(route, /resumeWithTime\(/, "대화 GET 이 한 줄에 사업이 바뀐 때(at)를 붙인다");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk resume once: 이어 하기 한 줄은 들어올 때 한 번, 말이 될 때만");
}
void main();
