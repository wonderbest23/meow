/*
 * 일 줄 관문 — 손님이 맡긴 사이트 일을 지금 시작할지 · 줄 세울지 · 조용히 넘길지를 정하는 곳은 여기 하나다.
 * start_work 와 change_work 가 이 함수만 거친다(직접 분기 금지 — 규칙 시험 scripts/talk-work-line.test.ts ⑧).
 * 작업 서버는 손님당 한 번에 일 하나만 돌린다(409 owner_active). 그래서:
 *   start  돌고 있는 일도, 이 차례에 막 시작한 일도 없다
 *   queue  다른 일이 돌고 있거나(화면이 지켜보든 아니든) 이 차례에 이미 하나를 시작했다 — 버리지 않고 줄에 세운다.
 *          화면이 앞 일의 결과 뒤에 그 일의 목표 문장(goal)만 숨은 차례로 다시 보낸다(lib/talk/queued-asks.ts)
 *   quiet  도는 일을 시작시킨 그 말을 또 보냈다 — 새 일도 답도 없다(#709). 결과는 처음 일의 결과 한 번
 *   reap   앞 일이 손님 손을 기다리기만 하는데(로그인 · 승인 · 선택 — needs_human) 이 화면이 그 일을 지켜보지 않는다(아무도 그 손을 주지 않는다) +
 *          다른 부탁이다 → 그 일을 거두고(같은 멈춤 함수 — 남의 일은 못 멈춘다) 새 일을 시작한다. 거둔 사실은 한 줄로 보인다(REAPED_SAY).
 *          거두지 못하면 새 일을 시작하지 않고 줄 + 보이는 한 줄(QUEUED_WAITING_SAY). 2026-12-07 운영: 닫은 로그인 화면의 일 뒤에 새 부탁이 말없이 묶였다
 * '버림'은 없다. 화면이 지켜보지 않는 일(다른 기기에서 시작 등) 뒤에 선 부탁은 짧은 한 줄('앞 일이 끝나면 이어서 할게요')을 남긴다(queueLine).
 * 그 한 줄은 AI 가 먼저 말했어도 늘 보인다(엔진의 차례 끝 줄 turn.tail — 말없는 차례에만 나가는 turn.say 가 아니다). 규칙 시험: scripts/rule-queued-ask-visible.test.ts
 */
export type WorkAdmit = "start" | "queue" | "quiet" | "reap";
export const WORK_ADMITS: readonly WorkAdmit[] = ["start", "queue", "quiet", "reap"];

export type WorkGate = {
  /** 작업 서버에 물은 이 손님의 도는 일(없으면 null) */
  busy: { runId: string; state: "running" | "ended"; /** 손님 손을 기다리는 중(needs_human) */ waiting?: boolean } | null;
  /** 화면이 지켜보는 끝나지 않은 일 번호 — 결과는 바꾸지 않고, 줄에 섰다는 한 줄을 남길지만 가른다(queueLine) */
  watching?: string | null;
  /** 이 차례에 막 시작한 일 번호 — 한 말에 일 여러 개면 둘째부터 이 일 뒤에 줄 선다 */
  startedThisTurn?: string | null;
  /** 이 말이 도는 일을 시작시킨 그 말인가(lib/talk/work-active.ts sameAsk) */
  sameAsk: boolean;
};

export function admitWork(gate: WorkGate): WorkAdmit {
  const ahead = gate.startedThisTurn || gate.busy?.runId;
  if (!ahead) return "start";
  if (gate.sameAsk) return "quiet";
  return !gate.startedThisTurn && gate.busy?.state === "running" && gate.busy.waiting === true && gate.busy.runId !== gate.watching ? "reap" : "queue";
}

/** 줄에 선 부탁이 기다리는 앞 일 — 이 차례에 막 시작한 일이 먼저, 아니면 도는 일 */
export function aheadRun(gate: WorkGate): string | null {
  return gate.startedThisTurn || gate.busy?.runId || null;
}

/**
 * 줄 섰다는 한 줄을 남기는가 — ① 화면이 그 앞 일을 지켜보지 않는다(다른 기기에서 시작 등): 결과 차례가 이 화면에 오지 않는다
 * ② 앞 일이 손님 손을 기다린다(needs_human): 지켜보는 일이어도 한 줄 — 그 카드가 화면에 안 보이면 손님은 답 없는 대화만 본다
 *    (2026-12-09 손님 대화 점검 2차 13→15: 승인 카드가 안 뜬 채 기다리는 일 뒤에 말없이 줄 서 무응답). 이 차례에 막 시작한 일 뒤는 그 카드가 이번 답에 있다
 * 규칙 시험: scripts/talk-work-line.test.ts 1 · scripts/rule-blocked-turn-visible.test.ts
 */
export function queueLine(gate: WorkGate): boolean {
  const ahead = aheadRun(gate);
  return Boolean(ahead) && !gate.startedThisTurn && (ahead !== gate.watching || gate.busy?.waiting === true);
}

/** 줄 항목에 담는 목표 문장 길이(안팎) · 한 차례에 줄 세울 수 있는 수 */
export const QUEUED_GOAL_CHARS = 120;
export const QUEUED_PER_TURN = 3;

/** 줄에 세울 목표 문장 — 공백을 한 칸으로, 120자 안팎에서 자른다 */
export function queuedGoal(goal: string): string {
  const flat = goal.replace(/\s+/g, " ").trim();
  return flat.length <= QUEUED_GOAL_CHARS ? flat : flat.slice(0, QUEUED_GOAL_CHARS).trimEnd();
}

/** 앞 일 뒤에 이어서 한다는 짧은 한 줄(화면이 지켜보지 않는 일 뒤에 섰을 때만) */
export const QUEUED_SAY = "앞 일이 끝나면 이어서 할게요.";
/** 손님 손을 기다리는 앞 일을 거두지 못해 그 뒤에 섰을 때 — 사실과 손님이 할 한 가지 */
export const QUEUED_WAITING_SAY = "앞에서 맡기신 일이 손님 확인을 기다리고 있어서, 이 일은 그 일이 끝난 뒤에 할게요. 잠시 뒤 다시 말씀해 주셔도 돼요.";
/** 손님 손을 기다리기만 하던 앞 일(닫은 로그인 화면 등)을 거두고 새 일을 시작했을 때 */
export const REAPED_SAY = "앞에서 확인을 기다리던 일은 닫고, 이 일부터 할게요.";
/** 한 말에서 줄 세울 수 있는 수를 넘은 부탁 — 말없이 버리지 않고 이 한 줄 */
export const QUEUED_FULL_SAY = "한 번에 맡기신 일이 많아서, 나머지는 앞 일이 끝난 뒤 다시 말씀해 주세요.";
