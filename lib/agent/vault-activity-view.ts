/*
 * 금고 사용 기록 화면이 받는 모양 — 열린 PR #614 의 GET /api/agent/access-log(lib/agent/vault-log-api.ts VaultActivity)와 같은 칸만 적는다.
 * 화면 가지를 #614 위에 쌓지 않으려고 모양만 여기 둔다(#614 가 먼저 병합되면 자료가 찬다 — 그 전엔 길이 404 라 화면은 '아직 기록이 없어요').
 * 스위치 이름도 #614 와 같다: AGENT_VAULT_LOG_ENABLED="1" + 운영자.
 */
export const VAULT_ACTIVITY_ENV = "AGENT_VAULT_LOG_ENABLED";
export const vaultActivityEnabled = (env: Record<string, string | undefined> = process.env) => env[VAULT_ACTIVITY_ENV] === "1";

export type VaultActivityRequest = { method: string | null; target: string; targetShort: string; at: string; time: string };
export type VaultActivityGroup = { at: string; time: string; day: string; dayOffset: 0 | 1 | 2; kind: string; action: string; actionLabel: string; provider: string; providerName: string; context: string | null; field: string | null; count: number; requests: VaultActivityRequest[] };
export type VaultActivityView = {
  summary: { reads: number; sends: number; changes: number; providers: Array<{ id: string; name: string; services: string[] }>; providersText: string };
  days: Array<{ day: string; offset: 0 | 1 | 2; groups: VaultActivityGroup[] }>;
  hasMore: boolean; next: number | null; note: string;
};

/** 날짜 묶음 이름 — 오늘 · 어제 · 'M월 D일' */
export function dayLabel(day: string, offset: 0 | 1 | 2): string {
  if (offset === 0) return "오늘";
  if (offset === 1) return "어제";
  const [, month, date] = day.split("-");
  return `${Number(month)}월 ${Number(date)}일`;
}
/** 줄 글 — '네이버 읽기 6회'(같은 날 · 서비스 · 행동 · 맥락은 한 줄, R16). 한 번이면 횟수를 붙이지 않는다 */
export function groupLine(group: Pick<VaultActivityGroup, "providerName" | "actionLabel" | "count">): string {
  return `${group.providerName} ${group.actionLabel}${group.count > 1 ? ` ${group.count}회` : ""}`;
}
/** 다음 쪽을 이어 붙인다 — 이어진 같은 날은 한 묶음 */
export function appendDays(prev: VaultActivityView["days"], next: VaultActivityView["days"]): VaultActivityView["days"] {
  if (!prev.length) return next;
  if (!next.length) return prev;
  const last = prev[prev.length - 1]!, first = next[0]!;
  if (last.day !== first.day) return [...prev, ...next];
  return [...prev.slice(0, -1), { ...last, groups: [...last.groups, ...first.groups] }, ...next.slice(1)];
}
