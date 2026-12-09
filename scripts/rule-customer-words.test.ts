import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 손님이 읽는 글에는 기술 말(서버 브라우저 · 접속 · 막아서 · 차단 · 링크 · 스크롤 …)과 손님에게 뜻 없는 화면 조작 줄이 나가지 않는다 — 낱말 표 한 곳(data/talk/customer-words.json).
 * 2026-12-09 손님 대화 점검 3차 17 · 20:
 *   - 휴대폰으로 이어 간 일의 말풍선 "구글이 서버 브라우저 접속을 막아서 … 진행 상황만 한 줄로" — 결과 차례 지침 · 고정 한 줄에 기술 말이 있었다
 *   - 생각함 덩어리 "'닫기' 링크 누르는 중" · "사이트에 접속하는 중" — 작업 걸음 이름이 그대로 보였다
 *   - [취소] 뒤 아무 말 없이 다음 일이 이어져, 손님은 취소가 무엇을 했는지 몰랐다
 *   ① 생각함 걸음 줄: 닫기 · 광고 · 팝업 누르기는 빼고, '링크' · '접속'은 쉬운 말로 — 남은 줄에 기술 말 없음
 *   ② 휴대폰으로 이어 가는 결과 차례: 고정 한 줄(say)에 기술 말 없음 · AI 에게 주는 자료에 '서버 브라우저가 막혀서' · 기술 말 까닭 줄 없음 · 쓰지 말 낱말 목록을 준다
 *   ③ 단계 카드(열기 · 누르기 · 채우기)의 [취소] 뒤 한 줄: 그 곳만 하지 않고 일은 이어 간다(기술 말 없음) · 되돌리기 어려운 단추 카드는 예전 그대로(엔진이 닫았다고 말한다)
 *   ④ 화면이 단계 카드 [취소] 뒤에 그 한 줄을 남긴다(Talk.tsx approved)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const T0 = 1_765_000_000_000;

async function main() {
  const { workThinking } = await import("../lib/talk/thinking");
  const { CUSTOMER_BANNED, hasBanned } = await import("../lib/talk/customer-words");
  const { reportFollowUp } = await import("../lib/talk/continue");
  const approval = await import("../lib/agent/run/approval") as Record<string, unknown> & typeof import("../lib/agent/run/approval");

  await rule("① 생각함 걸음 줄 — 닫기 · 광고 · 팝업 누르기는 빼고, 남은 줄에 기술 말 없음", () => {
    const raw = ["사이트에 접속했어요", "'닫기' 링크를 눌렀어요", "'광고 닫기' 단추를 눌렀어요", "'오늘 하루 보지 않기'을(를) 눌렀어요", "'어린 왕자' 링크를 눌렀어요", "신청 사이트에 접속했어요", "'검색' 칸을 채웠어요"];
    const steps = raw.map((text, i) => ({ n: i + 1, by: "agent", text }));
    const lines = workThinking(undefined, { status: "running", steps }, T0, { startUrl: "https://www.yes24.com/" }).lines.map((line) => line.text);
    for (const line of lines) assert.equal(hasBanned(line), false, `기술 말: ${line}`);
    assert.ok(!lines.some((line) => /닫기|광고|보지 않기/.test(line)), `닫기 · 광고 줄이 빠진다: ${lines.join(" / ")}`);
    assert.ok(lines.includes("'어린 왕자' 누르는 중"), lines.join(" / "));
    assert.ok(lines.includes("신청 사이트 여는 중"), lines.join(" / "));
    assert.ok(lines.includes("'검색' 칸 채우는 중"), "보통 걸음은 남는다");
  });

  await rule("② 휴대폰으로 이어 가는 결과 차례 — 고정 한 줄 · 자료에 기술 말 없음, 쓰지 말 낱말 목록", async () => {
    const run = { id: "run-1", status: "failed" as const, result: null, ended: "구글이 제가 대신 열지 못하게 해 두었어요", goal: "울산 정책자금 찾아 줘", title: "정책자금 찾기",
      blocked: { site: "google.com", kind: "blocked" as const, signal: "HTTP 403" }, steps: [] };
    const out = await reportFollowUp(run, { deviceBrowser: true, startDevice: async () => ({ ok: true as const, runId: "run-dev" }) });
    assert.ok(out?.card, "이어 가는 카드");
    assert.equal(hasBanned(out!.report.say), false, `고정 한 줄: ${out!.report.say}`);
    const state = out!.report.state;
    assert.doesNotMatch(state, /서버 브라우저가 막혀서/);
    assert.doesNotMatch(state, /까닭: .*접속/);
    assert.doesNotMatch(state, /does not let the server browser in/);
    assert.doesNotMatch(state, /status line/, "화면 동작 설명(상태 한 줄)을 손님에게 옮기게 하지 않는다");
    assert.match(state, /Never use these words/);
    for (const word of ["서버 브라우저", "접속", "막아서", "차단"]) assert.ok(CUSTOMER_BANNED.includes(word) && state.includes(word), `쓰지 말 낱말: ${word}`);
    assert.match(state, /휴대폰 안 브라우저로 이어서 시작함/); assert.match(state, /It is NOT finished/);
  });

  await rule("③ 단계 카드 [취소] 뒤 한 줄 — 그 곳만 하지 않고 이어 간다 · 되돌리기 어려운 단추는 예전 그대로", () => {
    const line = approval.declinedStepLine as ((name: string | undefined) => string | null) | undefined;
    assert.equal(typeof line, "function", "declinedStepLine 이 있다");
    for (const verb of ["열기", "누르기", "채우기"]) {
      const text = line!(verb);
      assert.ok(text && /이어서/.test(text) && !hasBanned(text), `${verb}: ${text}`);
      assert.equal(approval.declineCloses(verb), false, "단계 카드는 브라우저를 닫지 않는다(예전 그대로)");
    }
    assert.equal(line!("결제하기"), null, "되돌리기 어려운 단추 카드는 엔진의 '닫았어요' 한 줄이 그대로");
    assert.equal(approval.declineCloses("결제하기"), true);
  });

  await rule("④ 화면이 단계 카드 [취소] 뒤에 그 한 줄을 남긴다", () => {
    const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
    const approved = talk.slice(talk.indexOf("const approved = useCallback"), talk.indexOf("const kept = useCallback"));
    assert.match(approved, /declinedStepLine\(/);
  });

  await rule("⑤ 실패 한 줄 전부(표의 모든 종류) · 막힌 사이트 한 줄에 기술 말 없음", async () => {
    const kinds = await import("../lib/agent/run/fail-kinds");
    for (const kind of kinds.FAIL_KIND_NAMES) {
      const line = kinds.failLine(kind, "정부24가");
      assert.equal(hasBanned(line), false, `${kind}: ${line}`);
    }
    const { closedSiteAnswer } = await import("../lib/talk/blocked");
    const routes = await import("../lib/agent/site-routes");
    let seen = 0;
    for (const route of routes.SITE_ROUTES) for (const host of route.hosts) for (const deviceBrowser of [true, false]) {
      const answer = closedSiteAnswer(`https://${host}/`, { deviceBrowser });
      if (!answer) continue;
      seen += 1;
      assert.equal(hasBanned(answer.say), false, `${route.name}: ${answer.say}`);
    }
    assert.ok(seen > 0, "막힌 사이트가 표에 하나는 있다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-customer-words: all rules passed");
}
void main();
