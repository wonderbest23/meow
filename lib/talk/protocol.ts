/*
 * 자율 채팅 화면 ↔ 서버가 주고받는 모양(둘 다 이 파일만 본다). 서버는 상태를 두지 않는다 — 대화 기록은 손님 기기에 사업별로 둔다(lib/talk/storage.ts).
 *   화면 → 서버   POST /api/talk { planId?, message, history: [{ role, text }], shown?: [바로 앞 차례의 보기 칩] }
 *   서버 → 화면   한 줄에 JSON 하나(NDJSON): text(글 조각) · card(카드) · choices(보기 칩) · plan(사업이 생겼거나 이름이 바뀜) · done(끝) · error
 * 카드는 도구 결과로만 생긴다(AI 가 말로 단추를 지어내지 않는다). 카드마다 제목 · 한 줄 · 단추 하나.
 */
export type TalkRow = { label: string; value: string; guess?: boolean };
export type TalkCard =
  /** 작업 카드 — 대신 해 드리는 일의 값 요약. startable 이면 [시작하기](채팅 안에서 서버 브라우저가 펼쳐진다), 아니면 [넣을 내용 보기] */
  | { kind: "task"; id: string; planId: string; recipeId: string; title: string; line: string; rows: TalkRow[]; startable: boolean; href: string; /** 본인확인이 있는 일 — [시작하기]를 누르면 전용 입력 카드가 이름 · 생년월일 · 휴대폰 번호를 한 번 받는다(이미 맡겼으면 건너뛴다). 값은 이 카드 · 대화에 없다 */ identity?: { app: string }; /** 서버 작업이 끝난 뒤의 결과 — 화면이 적어 둔다(새로 열어도 완료 카드로 남는다) */ outcome?: TalkTaskOutcome }
  /** 확인 카드 — 비용이 큰 일은 손님이 단추를 눌러야 시작한다 */
  | { kind: "confirm-plan"; id: string; planId: string; title: string; line: string; revision: number }
  /** 결과물 카드 — [열기]를 누르면 아래에서 시트가 올라온다(입력창은 남는다) */
  | { kind: "result"; id: string; planId: string; what: TalkResultKind; title: string; line: string; href: string };
export type TalkResultKind = "plan" | "direction" | "tasks";
export type TalkTaskOutcome = { status: "done" | "failed" | "stopped"; line: string; label?: string; value?: string };

export type TalkEvent =
  | { type: "text"; text: string }
  | { type: "card"; card: TalkCard }
  | { type: "choices"; options: string[] }
  | { type: "plan"; planId: string; title: string }
  | { type: "done"; reason: TalkEndReason; steps: number }
  | { type: "error"; code: string; message: string };
/** end: 다 말함 · asked: 질문으로 끝남 · steps: 걸음 상한 · failed: AI 호출 실패 */
export type TalkEndReason = "end" | "asked" | "steps" | "failed";

export type TalkHistoryTurn = { role: "user" | "assistant"; text: string };
/** shown: 바로 앞 AI 차례에 화면에 보인 보기 칩(같은 보기를 잇달아 내지 않으려고 함께 보낸다) */
export type TalkRequest = { planId?: string; message: string; history: TalkHistoryTurn[]; shown?: string[] };

/** 손님 기기에 남기는 말 하나 */
export type TalkMessage = { id: string; role: "user" | "assistant"; text: string; at: number; cards?: TalkCard[]; choices?: string[]; failed?: boolean };

export const TALK_MESSAGES = {
  closed: "아직 준비 중이에요.",
  login: "로그인이 필요해요.",
  dailyLimit: "오늘은 여기까지예요. 내일 다시 이어서 이야기해요.",
  planCap: "이 사업에서 쓸 수 있는 AI 대화 한도에 닿았어요. 오늘은 여기까지예요.",
  busy: "말이 너무 빨리 이어졌어요. 잠시 뒤에 다시 보내 주세요.",
  failed: "지금은 답하지 못했어요. 잠시 뒤에 다시 보내 주세요.",
  steps: "여기까지 하고 잠깐 멈출게요. 이어서 할 일을 말씀해 주세요.",
} as const;
