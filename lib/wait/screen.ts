import { blockSpec, kindSpec, WAIT_TABLE } from "../rules/wait-wake";
import type { TalkIdentity } from "../talk/gate";
import { waitEnabled } from "./config";
import type { Wait } from "./machine";
import { cancelWaitById, type ActResult, type WaitDeps } from "./service";
import { clockLine, dayLine } from "./spec";
import { isOpen, type WaitStore } from "./store";

export { WAIT_SCREEN_HREF } from "./config";

/*
 * 기다림 화면(app/plan/talk/waits) — 목록 · 알림 줄 · [그만두기]. AI 를 부르지 않는다 · 맡긴 일 장부를 쓰지 않는다(읽기와 그만두기만).
 *   문        TALK_WAIT_ENABLED 가 꺼져 있으면 없는 화면(404 — 로그인 전에도, 문이 있는지 알리지 않는다). 켜져 있으면 로그인한 모든 계정 · 로그인 전 401
 *   목록 한 줄 무엇을(종류 + 사이트 호스트 · 연결된 메일) · 언제까지 · 몇 번 확인했나(답 기다림은 받은 답 수) · 상태(표의 statuses + 막힌 까닭의 말)
 *            열린 것이 먼저 · 끝난 것은 최근 것부터. 전체 주소 · 견줄 글 · 답한 사람은 내보내지 않는다(호스트만)
 *   알림 줄   최신부터(제목 · 한 줄 · 때). 기기 알림 · 메일 · 앱 안 알림이 여는 곳이 이 화면(WAIT_SCREEN_HREF)
 *   그만두기  번호로 그 손님의 열린 것만 — 대화 도구의 그만두기와 같은 상태 기계 길(service.ts cancelWaitById)
 */
export type WaitScreenGate = { ok: true; identity: TalkIdentity } | { ok: false; status: 404 | 401; code: string; message: string };
export function waitScreenGate(identity: TalkIdentity | null, env: Record<string, string | undefined> = process.env): WaitScreenGate {
  if (!waitEnabled(env)) return { ok: false, status: 404, code: "NOT_FOUND", message: "없는 화면이에요." };
  if (!identity) return { ok: false, status: 401, code: "LOGIN_REQUIRED", message: "로그인해 주세요." };
  return { ok: true, identity };
}

export type WaitRow = { id: string; name: string; what: string; until: string; checks: string; state: string; open: boolean };
export type WaitNoticeLine = { id: string; title: string; line: string; at: string };
export type WaitScreen = { waits: WaitRow[]; notices: WaitNoticeLine[] };

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
function whatOf(wait: Wait): string {
  const label = kindSpec(wait.kind).label;
  const check = wait.check;
  if (check.how === "page" || check.how === "session") return [label, hostOf(check.url)].filter(Boolean).join(" · ");
  if (check.how === "mail") return `${label} · 연결된 메일`;
  return label;
}
function checksOf(wait: Wait): string {
  const check = wait.check;
  if (check.how === "inbox" || check.how === "mail") return `답 ${wait.got.length}/${check.of}곳`;
  if (check.how === "clock") return `${clockLine(check.at)}에`;
  return `${wait.maxChecks}번 가운데 ${wait.checks}번 확인`;
}
function stateOf(wait: Wait): string {
  const word = WAIT_TABLE.statuses[wait.status];
  const why = wait.status === "blocked" ? blockSpec(wait.blockedReason)?.line : null;
  return why ? `${word} — ${why}` : word;
}
export function waitRow(wait: Wait): WaitRow {
  return { id: wait.id, name: wait.name, what: whatOf(wait), until: `${dayLine(wait.deadline)}까지`, checks: checksOf(wait), state: stateOf(wait), open: isOpen(wait) };
}

export async function waitScreen(store: WaitStore, ownerHash: string, _now: Date, limit = 20): Promise<WaitScreen> {
  const [waits, notices] = await Promise.all([store.recent(ownerHash, limit), store.notices(ownerHash, limit)]);
  return {
    waits: waits.map(waitRow),
    notices: notices.map((row) => ({ id: row.id, title: row.title, line: row.line, at: row.createdAt })),
  };
}

/** 화면의 [그만두기] — 그 손님의 열린 것만(남의 것 · 끝난 것 · 없는 번호는 not_found) */
export const stopWaitById = (deps: WaitDeps, ownerHash: string, id: unknown): Promise<ActResult> => cancelWaitById(deps, ownerHash, id);
