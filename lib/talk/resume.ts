import { AGENT_RECIPES } from "../agent/recipes";
import type { TalkBusiness } from "./business";
import type { TalkMessage } from "./protocol";

/*
 * 다시 들어왔을 때의 한 줄 — "여기까지 했어요 / 다음은 ○○" + 단추 하나. 지금 사업 상태에서 그때그때 계산한다(AI 0회 · 저장 없음).
 * 단추를 누르면 그 말(say)이 손님 말로 보내진다 — 단추가 하는 일은 입력으로도 할 수 있다.
 * 질문 차례('이어서 정할게요')는 없다 — 사업을 적었으면 다음은 일(계획서 → 대신 해 드리는 일)이다. 말하지 않은 칸은 짐작으로 두고 간다(scripts/talk-no-questionnaire.test.ts).
 */
export type TalkResume = { done: string; next: string; say: string; /** 사업이 마지막으로 바뀐 때(ms) — 대화 GET 이 붙인다(resumeWithTime) */ at?: number };

export function talkResume(business: TalkBusiness | null): TalkResume | null {
  if (!business) return null;
  if (!business.hasPlan) return { done: "사업 내용을 적어 뒀어요", next: "사업계획서 만들기", say: "사업계획서 만들어 줘" };
  // 다음으로 권하는 일: 대신 실행해 드리는 일(화면을 띄우는 방식)이 먼저, 없으면 찾기 · 비교 같은 열린 일 — '찾기'가 설명서 순서상 앞에 있어도 본 줄기(사업자등록)를 먼저 권한다
  const ready = AGENT_RECIPES.filter((recipe) => recipe.status === "ready");
  const task = ready.find((recipe) => recipe.mode === "screen") ?? ready[0];
  return task ? { done: "사업계획서까지 만들었어요", next: task.title, say: `${task.title} 해 줘` } : null;
}

/** 대화 GET 이 한 줄에 사업이 마지막으로 바뀐 때를 붙인다 — 읽을 수 없으면 붙이지 않는다(그때는 6번 판단을 건너뛴다) */
export function resumeWithTime(line: TalkResume | null, updatedAt: string | undefined): TalkResume | null {
  const at = updatedAt ? Date.parse(updatedAt) : NaN;
  return line && Number.isFinite(at) ? { ...line, at } : line;
}

export type ResumeVisit = {
  /** 대화 GET 이 준 한 줄(사업이 없으면 null) */
  line: TalkResume | null;
  /** 지금 보이는 대화(이 기기 + 서버 기록을 합친 것) */
  thread: ReadonlyArray<Pick<TalkMessage, "role" | "text" | "at" | "choices" | "failed" | "cut" | "cards" | "report" | "sendError">>;
  /** 이번 방문에서 손님이 무엇이든 보냈다(말 · 칩 · 첫 대화 선택 · 되돌리기) */
  acted: boolean;
  /** 답을 기다리는 중 · 흘러나오는 중 · 줄 선 말이 있다 */
  busy: boolean;
  /** 도는 서버 일이 있다 */
  working: boolean;
};

/*
 * 이번 방문에 이어 하기 한 줄을 보일지 — 이 한 곳에서만 정한다(scripts/talk-resume-once.test.ts · scripts/ui-rules.d/talk-resume-once.mjs).
 * 2026-12-06 운영: 대화 GET · 서버 기록이 늦게 오면 손님이 그새 보낸 말의 답 뒤에 한 줄이 다시 붙어, 무슨 말을 해도 '다음은 사업자등록'이 남아 있었다.
 *   한 번 들어올 때 한 번 — 손님이 이번 방문에서 무엇이든 보냈으면 그 방문에서는 다시 붙지 않는다(늦게 온 답도 같다)
 *   지금 다른 것이 먼저 — 기다리는 중 · 도는 일 · 마지막 답의 보기 칩 · 끊긴 · 실패한 답이 있으면 붙지 않는다
 *   말이 될 때만 — 지난 대화가 있고, 사업이 마지막으로 바뀐 뒤에 손님이 다른 말을 하지 않았을 때(대화가 다른 일로 넘어갔으면 '다음은 ○○'은 엉뚱하다)
 */
export function resumeForVisit({ line, thread, acted, busy, working }: ResumeVisit): TalkResume | null {
  if (!line || acted || busy || working) return null;
  const shown = thread.filter((message) => !message.report);
  const last = shown.at(-1);
  if (!last || last.role !== "assistant" || last.failed || last.cut || last.choices?.length) return null;
  if (line.at !== undefined && shown.some((message) => message.role === "user" && !message.sendError && message.at > line.at!)) return null;
  return line;
}
