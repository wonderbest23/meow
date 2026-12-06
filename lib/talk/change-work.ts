import { STATUS_WORDS } from "../agent/status-words";
import type { StopOutcome } from "./stop";
import type { TalkTool, TalkToolContext } from "./tools";
import { admitWork } from "./work-line";

/*
 * 도는 중 조건 바꾸기 — 서버 일이 도는 중에 손님이 그 부탁의 조건을 바꾸면 앞 일을 조용히 거두고, 바뀐 조건으로 하나만 다시 시작한다.
 * 근거: 참고 앱 행동 측정(2026-12-06, 저장소 밖 — 상황 5 · 규칙 12). 잰 값은 lib/measured/registry.json 의 act/5-change/*:
 *   입력창은 도는 중에도 열려 있고, 조건을 바꾸면 한 줄 알림 뒤 바뀐 조건으로 답이 한 번만 온다. 앞 일의 답 · '멈췄어요' 알림은 없다.
 *
 * 도는 일이 있을 때 들어온 말은 셋 중 하나 — 무엇인지는 모델이 가른다(손님 말을 낱말 목록으로 가르지 않는다):
 *   같은 말      AI 를 부르지 않는다(lib/talk/work-active.ts quietRepeat — #709)
 *   멈춤         stop_work(lib/talk/stop.ts) — 멈춘 것 · 닫은 것을 완료형으로
 *   조건 바꿈     change_work(이 파일) — 거둔 일은 '멈췄어요'라고 말하지 않는다. 손님에게 보이는 것은 다시 한다는 한 줄뿐
 * 코드가 지키는 것:
 *   줄을 건너뛰지 않는다       시작은 start_work 와 같은 관문(lib/talk/work-line.ts admitWork) — 다른 일이 돌거나 이 차례에 막 시작한 일이 있으면 줄에 선다
 *   한 계정에 도는 일은 하나   앞 일을 멈춘 뒤에만 시작한다(멈추지 못했으면 시작하지 않는다). 방금 거둔 일이 작업 서버 자리를 아직 비우는 중이면
 *                            그 일에 다시 붙지 않고 기다렸다 다시 부른다(lib/agent/remote/service.ts startAgentRun 의 replacing). 다른 일이 돌고 있으면 시작하지 않는다(start_work 의 WORK_ONE_AT_A_TIME)
 *   거둔 일의 뒤늦은 결과       그 일 카드에 'stopped' 소식(WITHDRAWN_LINE — 화면에는 그리지 않고 지난 대화 기록에만)을 새 카드보다 먼저 보내 화면이 결과 차례를 세우지 않는다.
 *                            그래도 결과 차례가 오면 새 일이 도는 동안 대화 API 가 AI 없이 끝낸다(supersededReport)
 *   하루 횟수                 지금 정책 그대로 — 시작한 일은 센다(거둔 일 1 + 새 일 1). 자리를 기다리며 다시 부른 것은 세지 않고, 끝내 시작하지 못하면 센 것을 돌려준다
 *   시작하는 길               start_work 와 같은 함수(본인확인 입력 카드 · 막힌 사이트 · 주소 규칙 · 제목 규칙이 그대로)
 * 규칙 시험: scripts/talk-mid-change.test.ts
 */

/** 거둔 일 카드에 적히는 결과 한 줄 — 화면에는 그리지 않는다(끝난 일 카드는 아무것도 그리지 않는다). 다음 차례 AI 가 보는 지난 대화에만 남는다 */
export const WITHDRAWN_LINE = "손님이 조건을 바꿔서 이 일은 거두고 바뀐 조건으로 다시 시작했어요.";

/** 도는 일이 있을 때 상태 블록에 붙는 한 줄 — 세 갈래 중 조건 바꿈(같은 말 · 멈춤은 lib/talk/stop.ts runningWorkState) */
export const CHANGE_WORK_STATE = "If the founder's latest message changes a condition of that same request (a different place, item, date, number or site - keep everything else they asked), call change_work with the whole request rewritten with the new condition: not start_work, not stop_work, and never say the earlier work stopped. A separate extra request is not a change.";

/** 다시 시작한 결과 · 그 밖에 차례를 끝내는 결과(start_work 와 같은 뜻) */
const ENDS = new Set(["restarted", "waiting_for_identity_form", "already_running", "result_coming", "queued"]);

/**
 * 결과 차례가 거둔 일의 것인가 — 같은 손님의 다른 일이 지금 돌고 있으면 앞 일의 결과는 말하지 않는다(한 번에 한 가지라 다른 일이 돈다는 것은 조건을 바꿔 다시 시작했다는 뜻).
 * active: 작업 서버에 물은 이 손님의 진행 중 목록(묻지 못했으면 null → 보통 결과 차례)
 */
export function supersededReport(reportRunId: string, active: ReadonlyArray<{ id: string }> | null): boolean {
  return Boolean(active?.some((run) => run.id !== reportRunId));
}

/** start: 같은 표의 start_work(시작하는 길을 하나로 — 표가 다 만들어진 뒤에 찾는다) */
export function changeWorkTool(start: () => TalkTool | undefined): TalkTool {
  return {
    name: "change_work", status: "ready", activity: STATUS_WORDS.command,
    ends: (result) => ENDS.has(String((result as { status?: unknown } | null)?.status ?? "")),
    when: "work is running in the server browser (the state block says so) and the founder's latest message changes a condition of that same request (another place, item, date, number or site) - not a repeat of it, not a request to stop, not a separate extra request",
    description: "Withdraw the running work quietly and start the same request again right away with the changed condition - one job, one answer. Pass `goal`: the founder's whole request rewritten with the new condition (keep everything else they asked), `plan`: ONE short Korean line telling them you are looking again right away with the new condition (no mention of stopping or cancelling), `title` and `emoji` as for start_work, and `start_url` / `hint_recipe` only when you know them. Write nothing else yourself. Never say the earlier work stopped or was cancelled, and never tell its result: only the new result is told, once, when it ends.",
    input_schema: { type: "object", properties: {
      goal: { type: "string", description: "The founder's whole request with the new condition applied (one or two sentences)." },
      plan: { type: "string", description: "One short Korean line: you are doing it again right away with the new condition. No mention of stopping." },
      title: { type: "string", description: "Name of the job: a short Korean noun phrase (2-20 characters), as for start_work." },
      emoji: { type: "string", description: "One emoji for the job." },
      start_url: { type: "string", description: "Optional. Public https address to open first, only when you are sure of it." },
      hint_recipe: { type: "string", description: "Optional. Id of a listed task, when the request is one of them." },
    }, required: ["goal", "plan", "title"] },
    // 도는 일이 있을 때만(멈추는 길이 있는 차례 — 대화 API 가 그 일이 이 손님 것이고 돌고 있을 때만 넘긴다)
    available: (context) => Boolean(context.work?.stop),
    async run(context, input, callId) {
      const work = context.work, startWork = start();
      if (!work?.stop || !startWork?.run) return { status: "not_changed", started: false, error: "no work is running right now - nothing was changed. If they asked for something, use start_work" };
      // 줄을 건너뛰지 않는다 — 같은 관문(lib/talk/work-line.ts). 바꿀 일은 도는 그 일이라 앞에 선 일로 세지 않고, 이 차례에 막 시작한 일이 있으면
      // 그 일을 거두지 않고 start_work 로 넘겨 줄에 세운다(같은 말인지는 start_work 가 같은 관문으로 가른다 — 여기서 손님 말을 견주지 않는다)
      const gate = admitWork({ busy: null, watching: context.watching ?? null, startedThisTurn: context.turn?.startedThisTurn ?? null, sameAsk: false });
      if (gate !== "start") return startWork.run(context, input, callId);
      // 거둘 일 — 작업 서버에 물은 번호(화면이 보낸 말을 믿지 않는다)
      const before = await work.active?.().catch(() => null) ?? null;
      const stopped = await work.stop().catch((): StopOutcome => ({ ok: false, why: "failed" }));
      // 멈추지 못했다(작업 서버가 답하지 않는다) — 새 일을 시작하지 않는다: 한 계정에 도는 일은 하나
      if (!stopped.ok && stopped.why === "failed") return { status: "not_changed", started: false, error: "could not change it right now - nothing new was started and the earlier work is still going. Say in one short line that you could not switch it yet; do not say it stopped" };
      // 이미 끝난 일(결과가 곧 오는 중)이어도 그 결과는 말하지 않고 바뀐 조건으로 한다
      const old = stopped.ok ? stopped.runId : before?.runId ?? null;
      if (old) context.emit({ type: "stopped", runId: old, line: WITHDRAWN_LINE });
      const restart: TalkToolContext = { ...context, work: {
        ...work,
        // 방금 거둔 일은 '도는 일'로 세지 않는다 — 다른 일이 돌고 있으면 그대로 막힌다(start_work)
        active: async () => { const now = await work.active?.().catch(() => null) ?? null; return now && now.runId !== old ? now : null; },
        // 방금 거둔 일이 작업 서버 자리를 비우는 중이면 그 일에 다시 붙지 않는다(lib/agent/remote/service.ts)
        start: (spec) => work.start(old ? { ...spec, replacing: old } : spec),
      } };
      const out = await startWork.run(restart, input, callId) as Record<string, unknown> | null;
      if (out?.status !== "started") return out;
      return { ...out, status: "restarted", note: "The earlier work was withdrawn quietly and the same request is running again with the new condition; one status line shows the progress. It is NOT finished. Never say the earlier work stopped, and do not tell its result - only the new result is told, once, when it ends. Your turn ends here." };
    },
  };
}
