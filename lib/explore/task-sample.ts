import { cleanDocSpec } from "../artifacts/document";
import type { DocSpec } from "../artifacts/types";
import { EXPLORE_TASKS, type ExploreTask } from "./tasks";
import { EXPLORE_TASK_DETAILS } from "./task-details";

/*
 * 찾아보기 일감 예시 — 가상의 반찬가게 사장이 우리 대화에 실제로 맡겨 받은 결과(만드는 법: scripts/task-samples/README.md — 유료 API 대신 작업 중인 AI 가 같은 지시문 · 도구로 답한다).
 * 내용은 public/samples/tasks/<일감>.json 한 파일씩(시트를 열 때만 받는다 — 묶음 크기에 들지 않는다). AI 가 쓴 글은 고치지 않고, 웹에서 찾은 실제 업체 이름만 가린다.
 * 지금 되는 일감은 모두 예시가 있다(2026-12-27 사장님 "예시가없는건 ? 니가만들어야하지않니? 실제 유저처럼해서 샘플 전부다"). 없는 것은 아래 표에 까닭을 적은 것뿐이다.
 * 규칙 시험: scripts/rule-task-samples.test.ts
 */
export type TaskSampleTurn = { who: "me" | "ai"; text: string; files?: string[] };
export type TaskSample = { id: string; made: string; model: string; turns: TaskSampleTurn[]; doc?: DocSpec; /** 실제 업체 이름을 가린 예시 — 화면이 제목 옆에 알린다 */ masked?: true };

/** 예시를 두지 않는 일감 — 손님 계정으로 로그인한 사이트 안에서 하는 일이라, 보여 줄 결과물이 손님의 실제 접수 · 장바구니뿐인 것 */
export const TASKS_WITHOUT_SAMPLE: Readonly<Record<string, string>> = {
  "biz-registration": "홈택스에 로그인해 실제 신청서를 채우는 일",
  "reorder": "쇼핑몰에 로그인해 실제 장바구니에 담는 일",
};

/** 이 일감의 예시 파일 주소 — 계획서 · 홈페이지는 그림 예시가 따로 있고(task-details sample), 준비 중인 일에는 없다 */
export function taskSampleUrl(task: Pick<ExploreTask, "id" | "status">): string | null {
  return task.status === "ready" && !EXPLORE_TASK_DETAILS[task.id]?.sample && !TASKS_WITHOUT_SAMPLE[task.id] ? `/samples/tasks/${task.id}.json` : null;
}
export const TASKS_WITH_SAMPLE: ReadonlyArray<ExploreTask> = EXPLORE_TASKS.filter((task) => taskSampleUrl(task));

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
/** 받은 파일 → 예시. 모양이 틀리면 null(시트는 '받는 것' 글로 보인다) */
export function readTaskSample(raw: unknown): TaskSample | null {
  const input = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
  const turns = (Array.isArray(input?.turns) ? input.turns : []).flatMap((item): TaskSampleTurn[] => {
    const turn = (item ?? {}) as Record<string, unknown>, files = Array.isArray(turn.files) ? turn.files.map(text).filter(Boolean) : [];
    return (turn.who === "me" || turn.who === "ai") && (text(turn.text) || files.length) ? [{ who: turn.who, text: text(turn.text), ...(files.length ? { files } : {}) }] : [];
  });
  if (!input || !text(input.id) || turns[0]?.who !== "me" || !turns.some((turn) => turn.who === "ai")) return null;
  const doc = input.doc ? cleanDocSpec(input.doc) : null;
  if (doc && !doc.ok) return null;
  return { id: text(input.id), made: text(input.made), model: text(input.model), turns, ...(doc?.ok ? { doc: doc.spec } : {}), ...(input.masked === true ? { masked: true as const } : {}) };
}
/** 결과만 — 문서가 있으면 문서, 없으면 마지막 답 */
export const sampleAnswer = (sample: TaskSample): string => sample.turns.findLast((turn) => turn.who === "ai")?.text ?? "";
