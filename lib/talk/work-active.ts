/*
 * 이 손님의 일이 지금 돌고 있는가 — start_work 가 새 일을 시작하기 전에 묻는다(lib/talk/tools.ts WORK_ONE_AT_A_TIME).
 * 화면이 보낸 '도는 중'이라는 말은 믿지 않고 작업 서버에 물은 값만 쓴다.
 *   claimed  화면이 '아직 도는 중'이라고 보낸 작업 번호 — 작업 서버가 돌고 있다고 하면 running, 끝났다고 하면 ended(화면이 아직 모르는 끝 — 결과가 곧 대화에 온다)
 *   list     그 손님의 진행 중 작업 목록(다른 기기 · 새로 연 화면에서 시작한 일도 잡는다)
 * 물어보지 못했으면(작업 서버가 잠깐 안 됨) 없는 것으로 본다 — 작업 서버가 같은 손님의 두 번째 일을 스스로 막는다(409 owner_active).
 * 규칙 시험: scripts/talk-work-once.test.ts
 */
/** waiting: 손님 손을 기다리는 중(needs_human — 로그인 · 승인 · 선택). 화면이 지켜보지 않는 이 일은 새 부탁을 막지 않는다(lib/talk/work-line.ts reap) */
export type WorkActive = { runId: string; state: "running" | "ended"; waiting?: boolean } | null;
const RUNNING = new Set(["running", "needs_human"]), ENDED = new Set(["done", "failed", "stopped"]);

export async function workActive(deps: { claimed?: string | null; status(runId: string): Promise<string | null>; list(): Promise<Array<{ id: string; status?: string }> | null> }): Promise<WorkActive> {
  if (deps.claimed) {
    const status = await deps.status(deps.claimed).catch(() => null);
    if (status && RUNNING.has(status)) return { runId: deps.claimed, state: "running", ...(status === "needs_human" ? { waiting: true } : {}) };
    if (status && ENDED.has(status)) return { runId: deps.claimed, state: "ended" };
  }
  const first = (await deps.list().catch(() => null))?.[0];
  return first ? { runId: first.id, state: "running", ...(first.status === "needs_human" ? { waiting: true } : {}) } : null;
}

/*
 * 일이 도는 중 그 일을 시작시킨 말을 또 보냈다 — 대화 API 가 AI 를 부르지 않고 빈 차례로 끝낸다(손님 말풍선만 쌓이고 답은 없다 · 결과는 처음 일의 결과 한 번).
 * start_work 문지기(WORK_ONE_AT_A_TIME)는 모델이 도구 없이 "진행 중이에요" 라고 말로 답하면 못 막아서, AI 를 부르기 전에 여기서 판단한다.
 *   그 일을 시작시킨 말  대화 기록에서 끝나지 않은 일 줄(화면이 적는 표시 WORK_RUNNING_MARK — lib/talk/storage.ts) 바로 앞의 손님 말
 *   같은 말             공백 · 문장부호 · 기호 · 대소문자 차이는 무시한다
 *   도는 일             화면이 보낸 번호를 이 손님 이름으로 작업 서버에 다시 묻는다(남의 일 · 없는 번호면 null → AI 가 답한다). 실제로 돌고 있을 때(running)만 조용히 —
 *                       승인 · 선택 기다림(needs_human) · 이미 끝난 일(done · failed · stopped) · 아주 짧은 답류(QUIET_MIN_CHARS 이하)는 AI 로 보낸다(#709 대조)
 * 다른 말(멈춰 달라 · 새 부탁 · 질문) · 결과 차례 · 첨부가 있는 말 · 묻지 못함은 지금처럼 AI 가 답한다. 규칙 시험: scripts/talk-quiet-while-working.test.ts
 */
export const WORK_RUNNING_MARK = "(서버에서 하고 있는 일:";
/** 이 글자 수(공백 · 문장부호 · 기호 뺀) 이하의 말은 조용한 판정에서 뺀다 — '네' · '1번' · '응' 같은 답류는 같은 말이어도 AI 가 답한다 */
export const QUIET_MIN_CHARS = 3;
const squash = (text: string) => text.normalize("NFC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");

/** 기록에서 끝나지 않은 일을 시작시킨 손님 말 — 마지막 끝나지 않은 일 줄 바로 앞의 손님 말. 없으면 null */
export function workAsk(history: ReadonlyArray<{ role: string; text: string }>): string | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i].role !== "assistant" || !history[i].text.includes(WORK_RUNNING_MARK)) continue;
    for (let j = i - 1; j >= 0; j -= 1) if (history[j].role === "user") return history[j].text;
    return null;
  }
  return null;
}

/**
 * 이 말이 도는 일을 시작시킨 그 부탁인가 — 같은 말 · 다른 말의 판단은 여기 한 곳(대화 API 의 AI 전 판단 quietRepeat · start_work 문지기가 같이 쓴다).
 *   같은 말  → 답 없이 끝(#709)   다른 말 → start_work 가 줄 세운다(앞 일의 결과 뒤에 따로 답 — lib/talk/tools.ts WORK_ONE_AT_A_TIME.queued)
 * 공백 · 문장부호 · 기호 · 대소문자 차이는 무시하고, 아주 짧은 답류(QUIET_MIN_CHARS 이하)는 같은 말로 보지 않는다. 규칙 시험: scripts/engine-reply-shape.test.ts ①
 */
export function sameAsk(message: string, history: ReadonlyArray<{ role: string; text: string }>): boolean {
  const said = squash(message), asked = workAsk(history);
  return said.length > QUIET_MIN_CHARS && asked !== null && squash(asked) === said;
}

export async function quietRepeat(turn: { message: string; history: ReadonlyArray<{ role: string; text: string }>; runId?: string; report?: unknown; attachments?: ReadonlyArray<unknown> }, deps: { status(runId: string): Promise<string | null> }): Promise<boolean> {
  if (!turn.runId || turn.report || turn.attachments?.length) return false;
  if (!sameAsk(turn.message, turn.history)) return false;
  // 실제로 돌고 있을 때만 — 승인 · 선택 기다림(needs_human)은 손님 답이 삼켜지면 일이 묶이고, 끝난 일은 결과가 화면에 안 닿았을 수 있다
  return (await deps.status(turn.runId).catch(() => null)) === "running";
}
