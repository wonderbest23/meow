/*
 * 진행 중인 서버 작업 번호 — 이 기기(localStorage)에 사업별로 하나. 화면을 새로 열어도 같은 작업에 다시 붙으려고 둔다(서버 저장 모양은 그대로).
 * 작업 번호만으로는 아무것도 볼 수 없다: 화면을 보려면 로그인한 그 손님이 서버에서 입장권을 새로 받아야 한다.
 * 저장소에서 읽은 것은 믿지 않는다 — 모양이 틀리거나 하루가 지난 기록은 버린다.
 */
export type SavedAgentTurn = { id: string; said: string; text: string; at: number; after: string | null; action: { label: string; href: string } | null; remote: { planId: string; recipeId: string; title: string } };
export type SavedAgentRun = { runId: string; recipeId: string; at: number; turn?: SavedAgentTurn };

export const agentRunKey = (planId: string) => `oneulstart.agent.run.${planId}`;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max;

function cleanTurn(raw: unknown, planId: string, recipeId: string): SavedAgentTurn | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const turn = raw as Record<string, unknown>, action = turn.action as Record<string, unknown> | null | undefined, remote = turn.remote as Record<string, unknown> | undefined;
  if (!text(turn.id, 80) || !text(turn.said, 200) || !text(turn.text, 400) || typeof turn.at !== "number" || !(turn.after === null || text(turn.after, 200))) return undefined;
  if (!remote || remote.planId !== planId || remote.recipeId !== recipeId || !text(remote.title, 80)) return undefined;
  const link = action && text(action.label, 40) && text(action.href, 400) && action.href.startsWith("/plan/agent") ? { label: action.label, href: action.href } : null;
  return { id: turn.id, said: turn.said, text: turn.text, at: turn.at, after: turn.after, action: link, remote: { planId, recipeId, title: remote.title } };
}

export function cleanSavedRun(raw: unknown, planId: string, now = Date.now()): SavedAgentRun | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const run = raw as Record<string, unknown>;
  if (typeof run.runId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(run.runId) || !text(run.recipeId, 60) || typeof run.at !== "number") return null;
  if (!(now - run.at < MAX_AGE_MS) || run.at > now + 60_000) return null;
  const turn = cleanTurn(run.turn, planId, run.recipeId);
  return { runId: run.runId, recipeId: run.recipeId, at: run.at, ...(turn ? { turn } : {}) };
}

export function readSavedRun(planId: string): SavedAgentRun | null {
  if (typeof window === "undefined") return null;
  try { return cleanSavedRun(JSON.parse(window.localStorage.getItem(agentRunKey(planId)) ?? "null"), planId); } catch { return null; }
}
export function writeSavedRun(planId: string, run: SavedAgentRun) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(agentRunKey(planId), JSON.stringify(run)); } catch { /* 저장소가 막혀 있으면 이번 화면에서만 이어진다 */ }
}
/** 끝난 작업 · 찾지 못한 작업은 지운다 — 다른 작업 번호가 이미 들어 있으면 건드리지 않는다 */
export function clearSavedRun(planId: string, runId: string) {
  if (typeof window === "undefined") return;
  try { if (readSavedRun(planId)?.runId === runId) window.localStorage.removeItem(agentRunKey(planId)); } catch { /* 없음 */ }
}

/** 넘겨받기 화면의 트랙패드 모드 — 켜고 끈 것을 이 기기에 기억한다(참고 앱도 기기에 둔다). 글 · 화면은 담지 않는다 */
export const TRACKPAD_KEY = "oneulstart.agent.trackpad";
export function readTrackpadMode(): boolean {
  if (typeof window === "undefined") return false;
  try { return window.localStorage.getItem(TRACKPAD_KEY) === "1"; } catch { return false; }
}
export function writeTrackpadMode(on: boolean) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(TRACKPAD_KEY, on ? "1" : "0"); } catch { /* 저장소가 막혀 있으면 이번 화면에서만 */ }
}
