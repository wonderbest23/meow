import { fromRunState, type RunLike } from "../../notify-work/content";
import { siteHostOf } from "../run/end-lines";
import type { DispatchDeps, DispatchResult } from "../../notify-work/dispatch";
import { dispatchWorkNotice } from "../../notify-work/dispatch";
import { isWatching } from "../../notify-work/rules";
import { openNoticeHandle } from "../../notify-work/handle";
import { ownerAlias, runnerKeyMatches } from "./token";

/*
 * 작업 서버 → 오늘창업 서버: "이 작업의 상태가 바뀌었어요"(POST /api/agent/runs/:id/event, 서버끼리 · 머리글 x-agent-key).
 * 손님이 앱을 닫아도 '사람이 필요함 · 끝 · 실패'가 되면 메일이 가게 하는 입구다. 시험: scripts/notify-work-wired.test.ts
 *
 *   열쇠가 틀림 · 기능 꺼짐                     401
 *   작업 번호 모양이 틀림 · 봉인된 표가 그 가명 것이 아님 · 가명이 그 계정 것이 아님   404(남의 작업 — 없는 작업과 똑같이)
 *   본문 모양이 틀림                             400
 *   그 밖                                         200 { ok: true } — 보냈는지 · 왜 안 보냈는지는 돌려주지 않는다
 *
 * 받는 것: { owner, notify(봉인된 표), seenAt(손님 화면이 마지막으로 붙어 있던 시각 · 없으면 null), state(작업 상태 — 글 없이) }.
 * 작업 서버는 화면 글(걸음 글 · 넘김 안내 · 결과 요약)을 보내지 않는다. 와도 여기서 지운다 — 메일에는 어차피 표의 문구만 실린다.
 * 예외 둘(기기 알림 본문 한 줄): 실패 · 멈춤의 끝 문장(알림이 plainLine 으로 거른다) · 사이트 이름(호스트만).
 * 같은 상태가 두 번 와도 번호(stamp)가 같아 한 번만 간다(dispatch 의 advance). 진행 중 상태는 메일로 가지 않는다(channels 의 canProgress).
 */
const RUN_ID = /^[A-Za-z0-9_-]{1,80}$/;
const OWNER = /^[A-Za-z0-9_-]{32}$/;
const STATUSES = ["running", "needs_human", "done", "failed", "stopped"] as const;
const REASON = /^[a-z_]{1,20}$/;

export type RunEventDeps = {
  /** AGENT_RUNNER_KEY — 없으면 기능이 꺼진 것(401) */
  runnerKey: string | null;
  /** 봉인 열쇠의 비밀값(handle.ts noticeHandleSecret) — 없으면 아무 작업도 찾지 못한다(404) */
  handleSecret: string | null;
  /** 이 계정에 보낼 알림 준비물 — 받을 곳은 계정 번호로 찾는다 */
  dispatchDeps(userId: string, seenAt: number | null): DispatchDeps;
  /** 예약 실행 말고도 이벤트가 올 때 미뤄 둔 것을 같이 보내고 싶으면(예약 실행이 없는 환경) */
  afterDispatch?(): Promise<unknown>;
  dispatch?: typeof dispatchWorkNotice;
  /** 작업이 끝났다(done · failed · stopped) — 이어 둔 큰 일의 결과를 채운다(lib/handoff · TALK_HANDOFF_ENABLED 일 때만 준다) */
  onRunEnd?(runId: string, end: { status: "done" | "failed" | "stopped"; summary: string }): Promise<unknown>;
};
export type RunEventReply = { status: number; body: Record<string, unknown> };

const num = (value: unknown, fallback = 0) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback);
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** 작업 상태를 알림에 쓰는 칸만 — 글은 모두 비운다 */
export function cleanEventRun(raw: unknown, runId: string): RunLike | null {
  if (!isObject(raw) || raw.id !== runId) return null;
  const status = STATUSES.find((item) => item === raw.status);
  if (!status) return null;
  const steps = Array.isArray(raw.steps) ? raw.steps.slice(-200).filter(isObject).map((step) => ({ at: num(step.at), text: "", by: step.by === "system" ? "system" : "agent" })) : [];
  const handoff = isObject(raw.handoff) ? { reason: typeof raw.handoff.reason === "string" && REASON.test(raw.handoff.reason) ? raw.handoff.reason : "takeover", message: "", since: num(raw.handoff.since) } : null;
  return {
    id: runId, status, steps, handoff: status === "needs_human" ? handoff ?? { reason: "takeover", message: "", since: 0 } : null,
    result: status === "done" ? { summary: "" } : null,
    // 실패 · 멈춤의 끝 문장(작업이 남긴 쉬운 말 — 명세 04 ② 실패는 손님 말로)만 남긴다. 알림이 기술 글을 거른다(lib/notify-work/content.ts plainLine)
    ended: (status === "failed" || status === "stopped") && typeof raw.ended === "string" ? raw.ended.slice(0, 200) : null, startedAt: num(raw.startedAt), endedAt: raw.endedAt == null ? null : num(raw.endedAt),
  };
}

export async function handleRunEvent(input: { key: string | null; runId: string; body: unknown }, deps: RunEventDeps): Promise<RunEventReply & { result?: DispatchResult }> {
  if (!deps.runnerKey || !runnerKeyMatches(deps.runnerKey, input.key)) return { status: 401, body: { error: "unauthorized" } };
  const NOT_FOUND: RunEventReply = { status: 404, body: { error: "not_found" } };
  if (!RUN_ID.test(input.runId)) return NOT_FOUND;
  const body = isObject(input.body) ? input.body : null;
  if (!body || typeof body.owner !== "string" || !OWNER.test(body.owner)) return { status: 400, body: { error: "bad_request" } };
  const run = cleanEventRun(body.state, input.runId);
  if (!run) return { status: 400, body: { error: "bad_request" } };
  // 남의 작업 — 봉인된 표가 이 가명 것이고, 그 계정의 가명이 정말 이 가명일 때만
  const userId = await openNoticeHandle(deps.handleSecret, body.notify, body.owner);
  if (!userId || (await ownerAlias(deps.runnerKey, userId)) !== body.owner) return NOT_FOUND;
  const seenAt = typeof body.seenAt === "number" && Number.isFinite(body.seenAt) ? body.seenAt : null;
  const result = await (deps.dispatch ?? dispatchWorkNotice)(fromRunState(run, body.owner, { siteName: siteHostOf(isObject(body.state) ? body.state.site : null) }), deps.dispatchDeps(userId, seenAt), { route: body.notify as string });
  if (deps.afterDispatch) await deps.afterDispatch().catch(() => {});
  if (deps.onRunEnd && (run.status === "done" || run.status === "failed" || run.status === "stopped")) {
    const raw = isObject(body.state) && isObject(body.state.result) && typeof body.state.result.summary === "string" ? body.state.result.summary : "";
    await deps.onRunEnd(input.runId, { status: run.status, summary: raw }).catch(() => {});
  }
  return { status: 200, body: { ok: true }, result };
}

/** 이벤트에 실려 온 '손님이 마지막으로 화면에 붙어 있던 시각'으로 지금 보고 있는지 — 기존 규칙(rules.ts isWatching, 1분) 그대로 */
export const watchingFromSeenAt = (seenAt: number | null) => async (_owner: string, _runId: string, now: number) => isWatching(seenAt, now);
