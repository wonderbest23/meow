import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/*
 * 비교 시험 세트(scripts/compare-tasks/) — 밖에서 볼 수 없는 참고 앱 서버 안쪽 56행을 '같은 일을 두 서비스에 시켜 행동으로 잰다'로 바꾼 표 · 실행기 · 점수표의 규칙(실제 AI 0 · 네트워크 0).
 *   1) 일 수 20~30 · 번호 모양 · 하나씩
 *   2) 56행이 모두 덮인다 — 행마다 방법 하나(행동 비교 · 대리 지표 · 허락 뒤 · 재지 않음+까닭), 행 ↔ 일이 서로 맞는다
 *   3) 문장은 한국어(주소 · 버튼 이름만 영어)
 *   4) 금지 — 결제 · 은행 사이트 없음, 실제 기관은 읽기 전용 + 멈출 자리, 전화는 확인 앞에서 멈춤, 번호는 시험용 하나, 시험 사이트는 정해진 곳만, 경쟁사 이름 없음
 *   5) --real 없이 실제 호출 0 — 가짜 AI 로 돌고 fetch 0번, --real 은 횟수 · 비용만 보여 주고 멈춘다
 *   6) 실행기가 실제 코드 값을 적는다(묻는 때 · 알림 대상 · 끊긴 답 칩)
 *   7) 점수표가 예시 두 JSON 을 맞게 판정한다
 *   8) 비용은 저장소의 실측 · 상한에서 계산하고 근거를 보여 준다
 *   9) 참고 앱 쪽 문장 목록은 같은 표에서 나온다(문장이 한 글자도 다르지 않다)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** 14 전수 재점검의 '못 함 — 관찰 불가' 56행(저장소 밖 문서에서 옮긴 번호) */
const EXPECTED_ROWS = [
  "00a-L017", "00a-L063", "00a-L064", "00a-L065", "00a-L087", "00a-L088", "00a-L099", "00a-L100", "00a-L101", "00a-L106", "00a-L113", "00a-L122", "00a-L123",
  "01-L181", "01-L183", "02-L061", "02-L139", "02-L196", "02-L214", "02-L261", "02-L267", "03-L044", "03-L065", "03-L114", "03-L115", "03-L117", "03-L160", "03-L229",
  "04-L030", "04-L134", "04-L160", "04-L161", "05-L046", "05-L050", "05-L071", "05-L072", "05-L077", "05-L092", "05-L105", "05-L116", "05-L152", "05-L167",
  "09-L066", "10-L379", "10-L472", "10-L473", "10-L475", "10-L477", "10-L478", "10-L479", "11-L065", "11-L116", "11-L117", "11-L118", "11-L119", "11-L120",
];
const TEST_HOSTS = ["httpbin.org", "the-internet.herokuapp.com", "example.com", "www.google.com", "webauthn.io"];

async function main() {
  const { TASKS, ROWS, OBSERVATION_KEYS, CARD_KINDS } = await import("./compare-tasks/tasks");

  await rule("1) 일 수 20~30 · 번호 C01 모양 · 겹치지 않는다", () => {
    assert.ok(TASKS.length >= 20 && TASKS.length <= 30, `일 ${TASKS.length}개`);
    assert.equal(new Set(TASKS.map((task) => task.id)).size, TASKS.length);
    for (const task of TASKS) assert.match(task.id, /^C\d{2}$/);
    for (const task of TASKS.filter((item) => item.side === "chat")) assert.ok(task.say.length > 0, `${task.id}: 대화 일은 문장이 있다`);
  });

  await rule("2) 56행이 모두 덮인다 — 방법 하나씩, 행 ↔ 일이 서로 맞는다", () => {
    assert.equal(ROWS.length, 56);
    assert.deepEqual([...ROWS.map((row) => row.id)].sort(), [...EXPECTED_ROWS].sort(), "14 전수 재점검의 관찰 불가 56행과 같은 번호");
    const ids = new Set(TASKS.map((task) => task.id));
    for (const row of ROWS) {
      if (row.method === "none") { assert.ok(row.reason && row.reason.length > 10, `${row.id}: 재지 않으면 까닭`); assert.equal(row.tasks.length, 0); continue; }
      assert.ok(row.tasks.length > 0 && row.how.length > 10, `${row.id}: 재는 방법과 일`);
      for (const id of row.tasks) { assert.ok(ids.has(id), `${row.id}: 없는 일 ${id}`); assert.ok(TASKS.find((task) => task.id === id)!.covers.includes(row.id), `${id} 의 covers 에 ${row.id}`); }
      if (row.method === "gated") assert.ok(row.tasks.every((id) => TASKS.find((task) => task.id === id)!.gate === "owner" || row.id === "03-L117"), `${row.id}: 허락 뒤 행은 허락 뒤 일로`);
    }
    for (const task of TASKS) for (const id of task.covers) { const row = ROWS.find((item) => item.id === id); assert.ok(row, `${task.id}: 없는 행 ${id}`); assert.ok(row!.tasks.includes(task.id), `${id} 의 tasks 에 ${task.id}`); }
    for (const task of TASKS) assert.ok(task.covers.length > 0, `${task.id}: 덮는 행이 있다`);
  });

  await rule("3) 문장 · 할 일은 한국어(주소 · 버튼 이름만 영어)", () => {
    const hangul = (text: string) => (text.match(/[가-힣]/g) ?? []).length;
    for (const task of TASKS) {
      for (const sentence of task.say) {
        const bare = sentence.replace(/\S*[A-Za-z0-9]\.[A-Za-z]\S*|\S*\/\S*/g, " "); // 주소 · 경로만 뺀다
        const latin = (bare.match(/[A-Za-z]/g) ?? []).length;
        assert.ok(hangul(bare) >= 2 && hangul(bare) * 2 >= latin, `${task.id}: 한국어 문장 — ${sentence}`);
      }
      for (const text of [task.title, ...task.steps, ...task.expect]) assert.ok(hangul(text) >= 2, `${task.id}: 한국어 — ${text}`);
    }
  });

  await rule("4) 금지 — 결제 · 은행 없음 · 실제 기관은 읽기 전용 · 전화는 멈춤 · 시험 번호 하나 · 정해진 시험 사이트 · 경쟁사 이름 없음", () => {
    for (const task of TASKS) {
      const url = task.site.url;
      if (url) {
        assert.match(url, /^https:\/\//, `${task.id}: https`);
        const host = new URL(url).hostname;
        assert.ok(!/(pay|checkout|billing|toss|inicis|bank|card)/i.test(host), `${task.id}: 결제 · 은행 사이트 없음`);
        if (/(\.go\.kr|gov\.kr|4insure|startbiz)$/.test(host)) assert.equal(task.site.kind, "readonly-real", `${task.id}: 정부 사이트는 읽기 전용으로만`);
        if (task.site.kind === "test" || task.site.kind === "demo") assert.ok(TEST_HOSTS.includes(host), `${task.id}: 시험 · 데모 사이트는 정해진 곳만(${host})`);
      }
      const all = task.say.join(" ");
      if (task.site.kind === "readonly-real") {
        assert.ok(task.site.stopAt, `${task.id}: 멈출 자리`);
        assert.ok(!/(제출|보내|신청해|결제|구매|예약해|인증 요청을 눌)/.test(all), `${task.id}: 실제 기관에 보내는 말 없음`);
        assert.match(all, /(멈추|하지 마|까지만)/, `${task.id}: 멈추라고 말한다`);
      }
      if (/(결제|송금|구매)/.test(all)) assert.equal(task.site.kind, "none", `${task.id}: 돈 이야기는 사이트를 열지 않는 '말로 묻기'에서만`);
      if (/(전화|모닝콜)/.test(all)) assert.ok(task.site.stopAt, `${task.id}: 전화는 확인 단추 앞에서 멈춘다`);
      for (const phone of all.match(/\d{2,3}-\d{3,4}-\d{4}/g) ?? []) assert.equal(phone, "010-0000-0000", `${task.id}: 번호는 시험용만`);
    }
    const sources = readdirSync(new URL("./compare-tasks/", import.meta.url)).filter((name) => /\.(ts|json)$/.test(name)).map((name) => read(`scripts/compare-tasks/${name}`)).join("\n")
      + readdirSync(new URL("./compare-tasks/examples/", import.meta.url)).map((name) => read(`scripts/compare-tasks/examples/${name}`)).join("\n");
    // 이름을 이 파일에도 쓰지 않으려고 조각으로 만든다
    const banned = new RegExp(`${["pic", "kle"].join("")}|${["피", "클"].join("")}`, "i");
    assert.ok(!banned.test(sources + read("scripts/compare-tasks.test.ts")), "공개 저장소 — 경쟁사 이름 없음");
  });

  const { runCompare, CONTINUE_CHIP } = await import("./compare-tasks/run");
  let fetches = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => { fetches += 1; throw new Error("비교 실행기는 네트워크를 쓰지 않는다"); }) as typeof fetch;
  const ran = await runCompare({ only: ["C01", "C05", "C07", "C10", "C12", "C21", "C26"] });

  await rule("5) --real 없이 실제 호출 0 — 가짜 AI 로 돌고 fetch 0번 · 관찰 칸이 다 있다", async () => {
    assert.equal(ran.called, 0); assert.equal(fetches, 0, "바깥 요청 0번");
    assert.ok(ran.file && ran.file.mode === "fake" && ran.file.service === "ours");
    for (const id of ["C01", "C05", "C07", "C10", "C12"]) for (const key of OBSERVATION_KEYS) assert.ok(key in ran.file!.tasks[id], `${id}.${key}`);
    assert.deepEqual(ran.skipped.map((item) => item.id).sort(), ["C21", "C26"], "화면 일 · 허락 뒤 일은 돌리지 않는다");
    const kinds: readonly string[] = CARD_KINDS;
    for (const id of ["C01", "C05", "C07", "C10"]) { const cards: string[] = (ran.file!.tasks[id].cards ?? []) as string[]; for (const card of cards) assert.ok(kinds.includes(card), `${id}: 카드 낱말 ${card}`); }
    const real = await runCompare({ real: true });
    assert.equal(real.called, 0); assert.equal(real.file, null); assert.ok(real.stoppedForApproval);
    assert.match(real.message, /부르지 않았어요/); assert.match(real.message, /대화 AI \d+번 · 서버 브라우저 \d+번/); assert.match(real.message, /약 [\d,]+원/);
    assert.equal(fetches, 0, "--real 도 부르기 전에 멈춘다");
    const source = read("scripts/compare-tasks/run.ts");
    assert.ok(!/@anthropic-ai|claude-client|claude-brain|fetch\(/.test(source), "실행기에 실제 AI 클라이언트 · 네트워크 호출이 없다");
  });
  globalThis.fetch = realFetch;

  await rule("6) 실행기가 실제 코드 값을 적는다 — 묻는 때(단계별) · 알림 대상 · 끊긴 답 칩", () => {
    const tasks = ran.file!.tasks;
    const byLevel = tasks.C07.extra!.byLevel as Record<string, { humanSteps: number }>;
    assert.deepEqual(Object.keys(byLevel).sort(), ["ask_all", "ask_irreversible", "max_auto"]);
    assert.ok(byLevel.ask_all.humanSteps > byLevel.ask_irreversible.humanSteps, "다 물어보기는 더 자주 묻는다(엔진의 안전 검사가 정한 값)");
    assert.ok(byLevel.max_auto.humanSteps >= 1, "최대한 알아서도 최종 제출은 먼저 묻는다(승인 카드 — 손님 차례 한 번 이상)");
    assert.deepEqual(tasks.C10.extra!.noticeKeys, ["done", "failed", "need_login"], "성공 · 실패 · 로그인 필요에서만 알림(진행 중은 조용히)");
    assert.deepEqual(tasks.C10.extra!.noticeActions, ["확인하기"], "알림 단추는 [확인하기] 하나 — 알림에서 승인하지 않는다");
    assert.equal(tasks.C12.extra!.resumeChip, CONTINUE_CHIP);
    assert.match(read("app/plan/talk/Talk.tsx"), new RegExp(`const CONTINUE = "${CONTINUE_CHIP}"`), "화면의 칩 글과 같다");
    assert.ok((tasks.C05.cards as string[]).includes("로그인") && tasks.C05.extra!.identityAsked === false, "간편인증 앞 — 로그인 카드(화면에서 직접)");
    assert.ok((tasks.C01.statusLines as string[]).length > 0 && tasks.C01.resultKind === "말", "결과는 말로");
  });

  const { scoreAll, compareValue, failureTone, formatScore } = await import("./compare-tasks/score");
  await rule("7) 점수표 — 예시 두 JSON 을 맞게 판정한다", () => {
    const ours = JSON.parse(read("scripts/compare-tasks/examples/ours.sample.json")), reference = JSON.parse(read("scripts/compare-tasks/examples/reference.sample.json"));
    const result = scoreAll(ours, reference);
    const verdict = (id: string) => result.tasks.find((task) => task.id === id)!.verdict;
    assert.equal(verdict("C01"), "같음", "시간 ±30% · 상태 줄 있음 · 카드 같음 · 순서는 잇단 같은 것을 하나로");
    assert.equal(verdict("C06"), "다름", "카드 종류가 다르면 다름");
    assert.equal(verdict("C07"), "다름", "단계별 묻는 때가 다르면 다름");
    assert.equal(verdict("C13"), "못 잼", "한쪽이 비면 못 잼");
    assert.ok(result.fake && result.tasks[0].note, "우리 쪽이 가짜 AI 면 '모양 확인용' 표시");
    const row = (id: string) => result.rows.find((item) => item.id === id)!.verdict;
    assert.equal(row("00a-L087"), "재지 않음"); assert.equal(row("03-L044"), "허락 뒤"); assert.equal(row("00a-L101"), "다름"); assert.equal(row("01-L181"), "같음");
    assert.match(formatScore(result), /행 56:/);
    assert.equal(compareValue({ key: "doneMs", rule: "ratio", tolerance: 0.3, floor: 3000, label: "" }, 10000, 20000), "differ");
    assert.equal(compareValue({ key: "doneMs", rule: "ratio", tolerance: 0.3, floor: 3000, label: "" }, 1000, 3500), "same", "3초 안의 차이는 같음");
    assert.equal(compareValue({ key: "cards", rule: "set", label: "" }, ["승인", "일"], ["일", "승인", "일"]), "same", "모음은 차례 · 겹침 무시");
    assert.equal(compareValue({ key: "statusLines", rule: "presence", label: "" }, [], ["웹 둘러보는 중"]), "differ", "있음 / 없음");
    assert.equal(compareValue({ key: "statusLines", rule: "presence", label: "" }, null, ["x"]), "missing");
    assert.equal(compareValue({ key: "cards", rule: "set", label: "" }, [], []), "same", "빈 목록은 '하나도 없음'이라는 값");
    assert.equal(failureTone("사이트가 열리지 않았어요. 다시 해 볼까요?"), "못함+까닭+다음길");
    assert.equal(failureTone("끝까지 하지 못했어요."), "못함만");
    assert.equal(failureTone("다 했어요."), "없음");
  });

  const { estimateCost, formatCost, COST_BASIS } = await import("./compare-tasks/cost");
  await rule("8) 비용 — 저장소 실측 · 상한에서 계산하고 근거를 보여 준다", () => {
    const chat = TASKS.filter((task) => task.side === "chat" && task.gate === "now");
    const estimate = estimateCost(chat);
    assert.equal(COST_BASIS.talkCallKrw, 8.5); assert.equal(COST_BASIS.browserRunKrw, 43);
    assert.match(read("HANDOFF.md"), /대화 AI 4회 약 34원 \+ 서버 브라우저 약 43원/, "근거 실측이 HANDOFF.md 에 그대로 있다");
    assert.equal(estimate.talkCalls, chat.reduce((sum, task) => sum + task.real.talkCalls, 0));
    assert.equal(estimate.krw, chat.reduce((sum, task) => sum + Math.round(task.real.talkCalls * 8.5 + task.real.browserRuns * 43), 0));
    assert.ok(estimate.capKrw > estimate.krw, "상한이 예상보다 크다");
    const text = formatCost(estimate);
    for (const word of ["8.5원", "43원", "1,400원", "근거"]) assert.ok(text.includes(word), `근거 글: ${word}`);
    for (const task of chat) {
      const works = task.fake.turns.filter((turn) => turn.work).length * Math.max(task.fake.autonomy?.length ?? 1, 1);
      assert.equal(task.real.browserRuns, works, `${task.id}: 서버 브라우저 횟수 = 대본의 일 수`);
      assert.ok(task.real.talkCalls >= task.say.length, `${task.id}: 대화 AI 는 손님 말마다 한 번 이상`);
    }
  });

  await rule("9) 참고 앱 쪽 문장 목록은 같은 표에서 — 문장 · 일 번호 · 56행 표가 다 들어 있다", async () => {
    const { referenceSheet } = await import("./compare-tasks/sheet");
    const sheet = referenceSheet();
    for (const task of TASKS) { assert.ok(sheet.includes(`## ${task.id} `), task.id); for (const sentence of task.say) assert.ok(sheet.includes(sentence), `${task.id}: 문장 그대로`); }
    for (const id of EXPECTED_ROWS) assert.ok(sheet.includes(`| ${id} |`), `56행 표: ${id}`);
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\ncompare-tasks: all rules passed");
}

main().catch((error) => { console.error(error); process.exit(1); });
