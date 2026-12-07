import { AUTONOMY_LEVELS } from "../prefs/autonomy";

/*
 * AI 를 부르지 않고 끝나는 차례 — 한 표. 단추 · 칩 · 정해진 말 가운데 서버가 판단해서 AI(모델 · 엔진) 없이 끝내는 종류가 모두 여기 있다.
 *   decide  판단하는 함수 이름 — where 파일이 그 함수를 부른다. 대화 API(app/api/talk/route.ts) 자리의 판단은 모두 AI 를 부르기 전에 온다(#709)
 *   reply   line = 정해진 한 줄로 답한다 · none = 말 없이 끝난다(말풍선만 남김)
 *   client  대화 화면에서 그 차례를 여는 단추(설정을 저장하는 단추는 모두 여기 있어야 한다)
 * 2026-12-06 운영 실제 AI 3건 시험 B: 첫 대화 '어디까지 알아서 할까요'에서 [되돌리기 어려운 것만 묻기]를 누르자 그 이름이 손님 말로 AI 에게 가서
 *   AI 를 한 번 부르고 AI 가 인사를 또 했다 → 설정 고르기는 서버가 저장만 하고 한 줄로 답한다(AI 0번 · 하루 말 수 0).
 * 규칙 시험: scripts/no-ai-turns.test.ts
 */
export type NoAiTurn = { kind: string; what: string; decide: string; where: string; reply: "line" | "none"; client?: string };

export const NO_AI_TURNS: ReadonlyArray<NoAiTurn> = [
  { kind: "setting", what: "자율 단계 고르기(첫 대화 선택지) — 저장하고 고른 단계의 설명 한 줄로 답한다", decide: "settingReply", where: "app/api/prefs/autonomy/route.ts", reply: "line", client: "app/plan/talk/TalkFirst.tsx" },
  { kind: "repeat-running", what: "일이 도는 중 같은 부탁을 또 보냄 — 말풍선만 남긴다(#709)", decide: "quietRepeat", where: "app/api/talk/route.ts", reply: "none" },
  { kind: "connect-later", what: "연결 카드 바로 다음의 '나중에 할게' — 정해진 한 줄", decide: "connectDeferReply", where: "app/api/talk/route.ts", reply: "line" },
  { kind: "superseded-report", what: "조건을 바꿔 다시 시작해 거둔 일의 결과 — 말하지 않는다", decide: "supersededReport", where: "app/api/talk/route.ts", reply: "none" },
];

/** 자율 단계를 저장한 뒤의 한 줄 — 내 설정과 같은 표(lib/prefs/autonomy.ts)의 설명. 모르는 값이면 null(저장도 안 된 값) */
export function settingReply(level: unknown): string | null {
  const row = typeof level === "string" ? AUTONOMY_LEVELS.find((item) => item.id === level) : undefined;
  return row ? `알겠어요. ${row.line} 바꾸기는 내 설정에서 할 수 있어요.` : null;
}
