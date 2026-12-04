import { exploreSentence } from "../explore/tasks";

/*
 * 둘러보기(/plan/explore)의 [시작] → 자율 채팅(/plan/talk?task=<번호>). 주소에는 일감 번호만 있고 보낼 문장은 일감 표(lib/explore/tasks.ts)에서 찾는다.
 * 한 번만 보낸다: 문장을 꺼내기 전에 주소에서 task 를 먼저 지운다(history.replaceState — 기록 줄을 바꾼다). 그래서 새로 고침 · 뒤로 가기 · 앞으로 가기로
 * 같은 주소에 다시 와도 task 가 없어 두 번 보내지 않는다. 표에 없는 번호 · 준비 중인 일은 주소에서 지우기만 하고 보내지 않는다.
 * 규칙 시험: scripts/talk-explore-start.test.ts
 */
export const EXPLORE_TASK_PARAM = "task";

export type ExploreStartWindow = {
  location: { pathname: string; search: string; hash: string };
  history: { replaceState(data: unknown, unused: string, url: string): void };
};

/** 주소의 task 를 꺼내 지우고, 보낼 문장을 돌려준다. task 가 없으면 아무것도 바꾸지 않고 null */
export function takeExploreStart(win: ExploreStartWindow): string | null {
  const params = new URLSearchParams(win.location.search);
  if (!params.has(EXPLORE_TASK_PARAM)) return null;
  const taskId = params.get(EXPLORE_TASK_PARAM);
  params.delete(EXPLORE_TASK_PARAM);
  const query = params.toString();
  win.history.replaceState(null, "", `${win.location.pathname}${query ? `?${query}` : ""}${win.location.hash}`);
  return exploreSentence(taskId);
}
