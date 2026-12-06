/*
 * 알림 허용 질문('끝나거나 확인이 필요할 때 알려 드릴까요?' — 웹은 선택지 카드, 앱은 전체 화면 PushAskScreen)이 뜨는 때 — 한 표.
 *   입력 넷: 일 상태(없음 · 도는 중 · 끝남) × 키보드(입력칸에 커서) × 답을 기다리는 카드 × 답을 만드는 중 = 24칸
 *   보임은 한 칸뿐 — 일이 끝났고, 키보드가 없고, 기다리는 카드가 없고, 답을 만드는 중이 아닐 때. 나머지는 모두 기다림.
 *   한 번 보이면 화면이 그대로 둔다(Talk.tsx 의 askPush — 키보드가 떠도 사라지지 않는다), 묻는 것은 한 번(TalkPushAsk 의 claimed · 이미 물었으면 안 그림).
 * 2026-12-06 운영 실제 AI 3건 시험 C: 일을 맡기자마자 — 일이 도는 중 · 키보드가 뜬 채로 — 전체 화면 질문이 덮었다(예전: 도는 일 카드 옆에서 바로).
 * 규칙 시험: scripts/push-ask-moment.test.ts
 */
export type PushAskInput = { work: "none" | "running" | "ended"; keyboard: boolean; cardWaiting: boolean; replying: boolean };
export type PushAskAnswer = "show" | "hold";

export const PUSH_ASK_AXES = { work: ["none", "running", "ended"] as const };

/** 위에서부터 처음 맞는 줄이 답이다 */
export const PUSH_ASK_TABLE: ReadonlyArray<{ id: string; answer: PushAskAnswer; why: string; when(input: PushAskInput): boolean }> = [
  { id: "no-work", answer: "hold", why: "맡긴 일이 없으면 알릴 것도 없다", when: (input) => input.work === "none" },
  { id: "running", answer: "hold", why: "일이 도는 동안 화면을 덮으면 진행 · 승인 카드를 가린다", when: (input) => input.work === "running" },
  { id: "keyboard", answer: "hold", why: "손님이 글을 쓰는 중 — 키보드 위로 덮지 않는다", when: (input) => input.keyboard },
  { id: "card-waiting", answer: "hold", why: "답을 기다리는 카드가 있으면 그 답이 먼저", when: (input) => input.cardWaiting },
  { id: "replying", answer: "hold", why: "AI 가 답을 만드는 중 — 답이 끝난 뒤에", when: (input) => input.replying },
  { id: "after-work", answer: "show", why: "일이 끝났고 손이 비었다 — 다음 일부터 알려 드릴지 한 번 묻는다", when: () => true },
];

export function pushAskMoment(input: PushAskInput): { answer: PushAskAnswer; row: string } {
  const row = PUSH_ASK_TABLE.find((item) => item.when(input)) ?? PUSH_ASK_TABLE[0];
  return { answer: row.answer, row: row.id };
}
