import { mergeTalkDelta, type ServerTalk } from "./history-sync";
import type { TalkMessage } from "./protocol";
import { epochChanged, lastSeqOf, liveAction } from "./seq-sync";

/*
 * 실시간 통로(lib/talk/live-events-client.ts)가 넘긴 방 사건을 대화 화면에 — 참고 앱 앱 코드 사실(명세 02 §3-3 `B/eq2.java:627-656` · 21 S2).
 *   새 말의 앞 번호(prev_seq)가 내 마지막 번호와 이어지면 실어 온 말을 바로 붙인다(받으러 가지 않는다)
 *   비었으면(또는 번호만 왔으면) 내 마지막 번호 뒤만 받는다(GET /api/talk/history?afterSeq=) — 받은 쪽의 기록 번호 체계(logEpoch)가 바뀌었거나
 *   한 쪽보다 많으면 처음부터 다시 합친다(syncServer). 이미 가진 번호는 버린다.
 *   대화가 지워짐 · 답 준비 끝(번호는 그대로)은 처음부터. 내 번호를 아직 모르면(대화 번호 꺼짐 — TALK_SEQ_ENABLED) 처음부터 — 지금과 같다.
 * 무엇으로 받을지는 lib/talk/seq-sync.ts liveAction 한 곳. 규칙 시험: scripts/talk-bubble-delivery.test.ts 4)
 */
export type LiveApplyDeps = {
  /** 지금 대화(내 마지막 번호를 셀 때) */
  current: () => readonly TalkMessage[];
  /** 대화를 바꾼다 — 받는 사이 새로 생긴 말도 그대로 두게 바꾸는 함수로 */
  apply: (change: (current: TalkMessage[]) => TalkMessage[]) => void;
  /** 처음부터 다시 합치기(syncServer) */
  full: () => void;
  fetchAfter: (afterSeq: number) => Promise<ServerTalk>;
  knownEpoch: () => number | undefined;
  /** 받은 데까지 읽음 */
  read: (seq: number) => void;
};
export type LiveApplied = "ignore" | "have" | "append" | "fetch" | "full";

export async function applyLive(data: unknown, deps: LiveApplyDeps): Promise<LiveApplied> {
  const action = liveAction(lastSeqOf(deps.current()), data);
  if (action.act === "ignore" || action.act === "have") return action.act;
  if (action.act === "full") { deps.full(); return "full"; }
  if (action.act === "append") { const message = action.message; deps.apply((current) => mergeTalkDelta(current, [message])); return "append"; }
  const page = await deps.fetchAfter(action.afterSeq);
  if (!page.enabled) return "ignore";
  if (epochChanged(deps.knownEpoch(), page.logEpoch) || page.hasMore) { deps.full(); return "full"; }
  deps.apply((current) => mergeTalkDelta(current, page.messages));
  if (page.lastSeq) deps.read(page.lastSeq);
  return "fetch";
}
