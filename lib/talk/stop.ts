import { STATUS_WORDS } from "../agent/status-words";
import type { TalkTool } from "./tools";

/*
 * 말로 멈추기 — 서버 일이 도는 중에 손님이 "멈춰" · "그만" · "취소해" 라고 하면 그 일을 멈추고, 멈춘 사실을 답한다.
 * 근거: 참고 앱 명세 01 §3-3 멈춤 답(LOG — ① 알았다 ② 무엇을 멈췄고 무엇을 닫았는지(완료형) ③ 나중에 무슨 일이 생겨도 하지 않을 것) · 규칙 01 ②-17
 *       (【지침】 멈춰 달라는 말에는 멈춘 것 · 닫은 것 · 하지 않을 것을 완료형으로 / 【엔진】 멈춤 도구가 결과를 주지 않았으면 '멈췄어요'라고 쓰지 않는다) · 05 §7 넘겨받기 취소.
 *       참고 앱 실측 10 §3-10: 일하는 중에도 입력창은 늘 열려 있고 멈춤 단추는 없다 — 그래서 단추를 더하지 않는다(멈춤은 말로).
 *   도구      stop_work — 이 차례에 돌고 있는 일이 있을 때만 AI 에게 준다(context.work.stop). 멈추는 길은 작업 카드 [멈추기]와 같은 함수(lib/agent/remote/service.ts stopAgentRun —
 *             남의 작업은 못 멈춘다). 작업 서버는 멈출 때 기다리던 승인 요청을 닫고 서버 브라우저를 닫는다(lib/agent/run/runner.ts finish).
 *   답        ① 은 AI 가 도구 앞에 한 줄로(지침 'stop'). ② · ③ 의 완료형 문장은 AI 가 짓지 않는다 — 도구 결과가 '멈췄다'일 때만 코드가 이 파일의 문장으로 붙인다(engine 의 turn.tail).
 *             멈추지 못했으면(이미 끝났다 · 작업 서버가 답하지 않는다) 완료형 문장이 나가지 않고, AI 에게 '멈췄다고 말하지 말라'는 결과가 간다.
 *   화면      'stopped' 소식으로 그 일 카드에 '멈춤' 결과를 바로 적는다 — 결과 차례(lib/talk/report.ts)가 같은 멈춤을 한 번 더 말하지 않게.
 * 규칙 시험: scripts/talk-extras.test.ts
 */
/** 일이 돈 곳 — 작업 서버의 일 상태(RunState.where)에서만 읽는다. 모르면 없다(그때는 장소를 말하지 않는다) */
export type WorkPlace = "server" | "device";
/** 작업 서버의 일 상태 where → 돈 곳. device 면 휴대폰 안 브라우저, 상태를 읽었는데 where 가 없으면 서버 브라우저(lib/agent/run/types.ts RunState.where) */
export const workPlace = (state: { where?: "device" } | null | undefined): WorkPlace | undefined => (state ? (state.where === "device" ? "device" : "server") : undefined);
const PLACE_WORDS: Record<WorkPlace, string> = { server: "서버에서 ", device: "휴대폰에서 " };

export type StopOutcome = { ok: true; runId: string; closedRequest: boolean; /** 그 일이 실제로 돈 곳 — 모르면 없다 */ where?: WorkPlace } | { ok: false; why: "not_running" | "failed" };

/**
 * ② 무엇을 멈췄는지 · ③ 앞으로 하지 않을 것 — 완료형 한 문장, 도구 결과가 '멈췄다'일 때만.
 * 그 일이 실제로 돈 곳(서버 · 휴대폰)과 실제로 한 일(멈춤 · 기다리던 요청 닫기)만 말한다 — 돈 곳을 모르면 장소를 말하지 않는다.
 *   2026-12-07 운영 iOS: 휴대폰 안 브라우저로 돈 일을 멈췄는데 '서버에서 열어 둔 화면을 닫았어요'라고 답했다. 규칙 시험: scripts/rule-stop-says-where.test.ts
 */
export function stopLines(outcome: Extract<StopOutcome, { ok: true }>): string[] {
  const place = outcome.where ? PLACE_WORDS[outcome.where] : "";
  return [`${place}하던 일${outcome.closedRequest ? "과 기다리던 승인 요청을" : "을"} 멈췄고, 이제 더 진행하지 않아요.`];
}
/** 그 일 카드에 적힐 결과 한 줄 */
export const STOPPED_LINE = "말씀하신 대로 멈췄어요.";

/** 상태 블록 한 줄 — 돌고 있는 일이 있을 때만 */
export const runningWorkState = (running: boolean, where?: WorkPlace) => (running ? `[돌고 있는 일] ${where === "device" ? "손님 휴대폰 안 브라우저에서" : where === "server" ? "서버 브라우저에서" : ""}${where ? " " : ""}하고 있는 일이 있어요. ` + "The founder can stop it in words: call stop_work when they ask to stop or cancel it. Never write a progress report about it (no \"진행 중이에요\" or \"결과가 나오면 알려 드릴게요\" message): its status line shows the progress and its result is told once when it ends. If the founder only repeats the request that started it, call start_work with it as usual: the app sees it is the same request and closes the turn without a reply. A separate new request that needs a website still goes to start_work: it is kept and taken up by itself right after the running job's result is told, so do not mention waiting." : "");

export const stopWorkTool: TalkTool = {
  name: "stop_work", status: "ready", activity: STATUS_WORDS.command,
  // 멈췄으면 차례가 끝난다 — 멈춘 뒤 덧말 · 새 질문 걸음이 없다
  ends: (result) => (result as { stopped?: unknown } | null)?.stopped === true,
  when: "work is running (the state block says so) and the founder asks you to stop, cancel or not go on with it (\"멈춰\", \"그만\", \"취소해\", \"하지 마\")",
  description: "Stop the work that is running now - the same as the stop button. Any waiting approval request is closed too. Before calling, write only one short line that you will stop (no past tense). The service itself adds what was stopped and closed and that it will not go on - do not write those yourself. If it returns stopped: false, nothing was stopped: never say it stopped.",
  input_schema: { type: "object", properties: {} },
  available: (context) => Boolean(context.work?.stop),
  async run(context) {
    const stop = context.work?.stop;
    if (!stop) return { stopped: false, error: "no work is running right now - nothing was stopped. Do not say you stopped anything" };
    const outcome = await stop().catch((): StopOutcome => ({ ok: false, why: "failed" }));
    if (!outcome.ok) return { stopped: false, error: outcome.why === "not_running" ? "that work has already ended - nothing was stopped. Do not say you stopped it; say it had already ended" : "could not stop it right now - nothing was stopped. Do not say it stopped; say it could not be stopped yet and ask them to press the card's stop button" };
    context.emit({ type: "stopped", runId: outcome.runId, line: STOPPED_LINE });
    context.turn?.say.push("알겠어요.");
    context.turn?.tail?.push(...stopLines(outcome));
    return { stopped: true, note: "The work is stopped. The service has told the founder what was stopped and closed. Your turn ends here." };
  },
};
