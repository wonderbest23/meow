import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CONNECT_NEED_TOOLS } from "../lib/talk/connect-need";
import { REST_CARD_TOOLS, restCardsOn } from "../lib/talk/cards-rest";
import { recoverTalkTurn, talkFinishOnServerEnabled, TALK_FINISH_ENV } from "../lib/talk/finish-turn";
import { MemoryTalkHistoryStore, TalkHistory, talkHistoryEnabled, talkTurnRecorder } from "../lib/talk/history";
import type { ServerTalk } from "../lib/talk/history-sync";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";

/*
 * 운영에서 켠 대화 스위치 두 개(2026-12-07) — 코드는 다 있는데 운영 설정값이 없어 꺼져 있던 것을 켠다.
 *   TALK_FINISH_ON_DISCONNECT  손님이 앱을 닫거나 연결이 끊겨도 서버가 AI 차례를 끝까지 하고 대화 기록에 저장한다(lib/talk/finish-turn.ts) — 짝: 서버 기록 TALK_HISTORY_ENABLED
 *   TALK_CARDS_REST_ENABLED    대화 카드 나머지(로그인 · 인증 코드 · 결제 카드 등록 · 연결 · 제안 카드)와 연결 카드 도구를 AI 에게 준다(lib/talk/cards-rest.ts · connect-need.ts)
 * 규칙
 *   a) 두 값이 wrangler.jsonc vars 에 켜져 있다 — 이름을 직접 적지 않고 코드의 판단 함수로 읽는다
 *   b) 짝 — 끝까지 모드는 서버 기록이 켜져야 돈다(route: talkFinishOnServerEnabled() && Boolean(recorder))
 *   c) 새 DB 표 없음 — 두 값은 표 점검 목록(lib/schema-readiness.ts)의 어떤 조건도 아니고, 끝까지 모드가 쓰는 표는 대화 기록 표(이미 점검 목록) 하나
 *   d) 켜졌을 때 — 손님 연결이 끊긴 뒤에도 서버가 끝까지 적은 답을, 다시 붙은 화면이 그대로 받는다
 *   e) 켜졌을 때 — 대화 카드 · 연결 카드 도구가 AI 에게 보이고 카드를 낸다(문은 그대로 sees — 로그인 전에는 안 보임)
 *   f) 배포 직후 데우기 — 운영 배포 워크플로 끝에 /plan/talk · / 를 부르는 단계(실패해도 배포는 성공, 한 번 30초 제한)
 * 실제 AI 0원 · 운영 접속 없음.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").join("\n     ") : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
/** wrangler.jsonc vars — 줄 주석만 지우고 읽는다(open-to-all-pairs 와 같은 읽기) */
const vars = (JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "")) as { vars: Record<string, string> }).vars;

(async () => {
  await rule("a) 운영 설정 — 끝까지 모드 · 대화 카드 스위치가 wrangler.jsonc vars 에 켜져 있다", () => {
    assert.equal(talkFinishOnServerEnabled(vars), true, `${TALK_FINISH_ENV} 가 "1" 이 아니다`);
    assert.equal(restCardsOn(true, vars), true, "TALK_CARDS_REST_ENABLED 가 \"1\" 이 아니다");
    assert.equal(restCardsOn(false, vars), false, "문(sees)은 그대로 — 로그인 전 · 문 밖 계정에는 안 보인다");
  });

  await rule("b) 짝 — 끝까지 모드는 서버 기록(TALK_HISTORY_ENABLED)이 켜져야 돈다", () => {
    assert.equal(talkHistoryEnabled(vars), true, "서버 기록이 꺼져 있으면 끝까지 모드를 켜도 아무 일도 하지 않는다");
    assert.match(read("app/api/talk/route.ts"), /const finishOnServer = talkFinishOnServerEnabled\(\) && Boolean\(recorder\)/, "route 가 짝을 본다");
  });

  await rule("c) 새 DB 표 없음 — 두 스위치는 표 점검 조건이 아니고, 끝까지 모드가 쓰는 대화 기록 표는 이미 점검 목록에 있다", () => {
    const gated = MIGRATION_CHECKS.filter((check) => check.onlyWhen && [TALK_FINISH_ENV, "TALK_CARDS_REST_ENABLED"].includes(check.onlyWhen.env));
    assert.deepEqual(gated.map((check) => check.file), [], "이 스위치가 새 표를 요구한다 — 마이그레이션을 먼저 적용하고 켠다");
    const history = MIGRATION_CHECKS.find((check) => check.onlyWhen?.env === "TALK_HISTORY_ENABLED");
    assert.ok(history?.tables?.includes("talk_messages"), "대화 기록 표(talk_messages)가 점검 목록에 있다");
  });

  await rule("d) 켜졌을 때 — 손님 연결이 끊겨도 서버가 끝까지 적은 답을 다시 붙은 화면이 받는다", async () => {
    let now = Date.parse("2026-12-07T00:00:00Z");
    const history = new TalkHistory(new MemoryTalkHistoryStore(() => now), { now: () => now });
    const recorder = talkTurnRecorder(history, "owner", { clientMsgId: "m1", message: "내일 일정 정리해 줘" }, "내일 일정 정리해 줘", () => now);
    assert.ok(recorder && talkFinishOnServerEnabled(vars), "운영 설정 그대로 — 서버 기록 + 끝까지 모드");
    await recorder.begin();
    recorder.see({ type: "text", text: "정리해 볼게요." });
    // 여기서 손님 앱이 끊겼다 — 서버는 멈추지 않고 나머지 답을 적고 닫는다(화면은 받는 쪽만 다시 붙는다)
    const serverRest = async () => { recorder.see({ type: "text", text: "\n\n내일은 10시 회의 하나예요." }); await recorder.finish(false); };
    let finished = false;
    const page = async (): Promise<ServerTalk> => { const got = await history.read("owner", null); return got ? { enabled: true, ...got } : { enabled: false }; };
    const got = await recoverTalkTurn({
      answerId: "m1-a", saidId: "m1",
      read: page,
      sleep: async (ms) => { now += ms; if (!finished && ms >= 2000) { finished = true; await serverRest(); } },
      now: () => now,
    });
    assert.ok(got, "끝난 답을 받는다(포기하지 않음)");
    assert.equal(got.answer.text, "정리해 볼게요.\n\n내일은 10시 회의 하나예요.", "끊긴 뒤에 서버가 만든 글까지 다");
    assert.notEqual(got.answer.cut, true, "끊김으로 적지 않는다([이어서 해 줘] 칩 없음)");
    assert.deepEqual((await history.read("owner", null))?.sending, [], "서버 기록에 만드는 중이 남지 않는다");
  });

  await rule("e) 켜졌을 때 — 대화 카드 · 연결 카드 도구가 AI 에게 보이고 카드를 낸다", async () => {
    const cards: TalkEvent[] = [];
    const on = { restCards: restCardsOn(true, vars), planId: null, emit: (event: TalkEvent) => cards.push(event) } as unknown as TalkToolContext;
    const off = { ...on, restCards: restCardsOn(false, vars) } as TalkToolContext;
    for (const tool of [...REST_CARD_TOOLS, ...CONNECT_NEED_TOOLS]) {
      assert.equal(tool.available?.(on), true, `${tool.name} 가 켠 계정에게 보인다`);
      assert.equal(tool.available?.(off), false, `${tool.name} 는 문 밖 계정에게 안 보인다`);
    }
    const shown = await REST_CARD_TOOLS[0].run!(on, { kind: "suggestions", head: "이어서 해 볼까요?", items: [{ emoji: "📅", label: "내일 일정 보기" }, { emoji: "✉️", label: "메일 정리하기" }] }, "c1");
    assert.deepEqual(shown, { shown: "suggestions", note: "Shown." });
    assert.equal(cards.length, 1, "카드 한 장");
    const payment = await REST_CARD_TOOLS[0].run!(on, { kind: "payment_card" }, "c2");
    assert.ok((payment as { error?: string }).error, "사업이 없으면 결제 카드는 내지 않는다(결제 화면 길은 그대로)");
  });

  await rule("f) 배포 직후 데우기 — 배포 단계 뒤 /plan/talk · / 를 부르고, 실패해도 배포를 실패로 만들지 않는다", () => {
    const flow = read(".github/workflows/deploy.yml");
    const deployAt = flow.indexOf("run: npm run deploy"), warmAt = flow.indexOf("- name: Warm up");
    assert.ok(deployAt > 0 && warmAt > deployAt, "데우기는 배포 단계 뒤");
    const warm = flow.slice(warmAt);
    for (const path of ["https://oneulstart.com/plan/talk", "https://oneulstart.com/"]) assert.ok(warm.includes(path), `${path} 를 부른다`);
    const curls = warm.split("\n").filter((line) => /\bcurl\b/.test(line));
    assert.ok(curls.length > 0 && curls.every((line) => /-m 30\b/.test(line) && /\|\| true\s*$/.test(line)), "curl 마다 30초 제한 · 실패해도 계속(|| true)");
  });

  // 2026-12-28: 코드 내려받기가 5초 대신 6분 걸린 날 20분 제한에 끊겨, 병합은 됐는데 사이트에는 올라가지 않았다. 배포는 같은 시험을 다 돌고 올리기까지 한다
  await rule("g) 배포 시간 제한 — 같은 시험을 도는 PR 검사의 제한보다 짧지 않다", () => {
    const limitOf = (path: string, job: string) => { const flow = read(path), at = flow.search(new RegExp(`^  ${job}:$`, "m")); assert.ok(at > 0, `${path} ${job}`); return Number(flow.slice(at).match(/timeout-minutes:\s*(\d+)/)?.[1]); };
    assert.ok(read(".github/workflows/deploy.yml").includes("scripts/reliability-tests.mts"), "배포 앞에 전체 시험을 돈다");
    const deploy = limitOf(".github/workflows/deploy.yml", "deploy"), checks = limitOf(".github/workflows/pr-checks.yml", "checks");
    assert.ok(deploy >= checks, `배포 ${deploy}분 · PR 검사 ${checks}분`);
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
})();
