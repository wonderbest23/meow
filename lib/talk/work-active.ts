/*
 * 이 손님의 일이 지금 돌고 있는가 — start_work 가 새 일을 시작하기 전에 묻는다(lib/talk/tools.ts WORK_ONE_AT_A_TIME).
 * 화면이 보낸 '도는 중'이라는 말은 믿지 않고 작업 서버에 물은 값만 쓴다.
 *   claimed  화면이 '아직 도는 중'이라고 보낸 작업 번호 — 작업 서버가 돌고 있다고 하면 running, 끝났다고 하면 ended(화면이 아직 모르는 끝 — 결과가 곧 대화에 온다)
 *   list     그 손님의 진행 중 작업 목록(다른 기기 · 새로 연 화면에서 시작한 일도 잡는다)
 * 물어보지 못했으면(작업 서버가 잠깐 안 됨) 없는 것으로 본다 — 작업 서버가 같은 손님의 두 번째 일을 스스로 막는다(409 owner_active).
 * 규칙 시험: scripts/talk-work-once.test.ts
 */
export type WorkActive = { runId: string; state: "running" | "ended" } | null;
const RUNNING = new Set(["running", "needs_human"]), ENDED = new Set(["done", "failed", "stopped"]);

export async function workActive(deps: { claimed?: string | null; status(runId: string): Promise<string | null>; list(): Promise<Array<{ id: string }> | null> }): Promise<WorkActive> {
  if (deps.claimed) {
    const status = await deps.status(deps.claimed).catch(() => null);
    if (status && RUNNING.has(status)) return { runId: deps.claimed, state: "running" };
    if (status && ENDED.has(status)) return { runId: deps.claimed, state: "ended" };
  }
  const first = (await deps.list().catch(() => null))?.[0];
  return first ? { runId: first.id, state: "running" } : null;
}
