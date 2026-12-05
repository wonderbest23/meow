import type { DelegationState } from "./vault-phone/rules";

/*
 * 서버 금고 접근 허락 — 연결 화면 줄 · 설정 시트의 글(화면 components/vault-access-line.tsx, 작업표 03-L159). 시험: scripts/vault-access-line.test.ts
 * 상태값: 참고 앱 코드 사실(명세 03 3-4 '화면 상태값' SP:1303-1319) — active(모든 노드 보유) · partial · none · off + 가장 이른 만료 시각.
 *   서버(app/api/agent/vault-access → lib/agent/vault-access.ts accessView)가 state · notAfter(가장 이른 만료)를 준다. 작업 서버가 하나라 partial 은 서버가 아직 내지 않지만 글은 둔다.
 * 글: 구현(대입) — 휴대폰 금고 줄 글(lib/agent/vault-phone/sheet-text.ts vaultLine: '… 켜짐 · M월 D일까지')과 같은 꼴. 기간 안내는 참고 앱 도움말(명세 03 3-4 privacy/keep-access)의
 *   뜻을 오늘창업 이름으로. 허락 기간 1 · 3 · 7 · 14 · 30일은 휴대폰 금고 시트와 같은 칩(VAULT_DAYS).
 */
export type AccessStatus = { state: DelegationState; days: number; notAfter: string | null };

const until = (iso: string | null) => { if (!iso) return ""; const at = new Date(iso); return Number.isNaN(at.getTime()) ? "" : `${at.getMonth() + 1}월 ${at.getDate()}일까지`; };

export const ACCESS_TEXT = {
  title: "서버 금고 접근",
  daysLabel: "허락 기간",
  keepNote: "오늘창업을 열 때마다 기간이 다시 시작돼요.",
  off: "접근 끄기",
  offConfirm: "작업 서버가 서버 금고의 카드 · 연결 정보를 더는 열지 않아요. 다시 켜기 전까지 그 정보가 필요한 일은 멈춰요.",
  on: "다시 켜기",
  failed: "바꾸지 못했어요. 다시 눌러 주세요.",
} as const;

/** 맨 위 줄 글 — 상태 넷. 켜짐 · 일부는 가장 이른 만료를 붙인다 */
export function accessLine(status: AccessStatus): string {
  const end = until(status.notAfter);
  if (status.state === "off") return "서버 금고 접근 꺼짐";
  if (status.state === "none") return "서버 금고 접근 만료";
  const head = status.state === "partial" ? "서버 금고 접근 일부만 켜짐" : "서버 금고 접근 켜짐";
  return end ? `${head} · ${end}` : head;
}

/** GET /api/agent/vault-access 몸통 → 상태. 모양이 틀리면 null(줄을 그리지 않는다) */
export function readAccessStatus(body: unknown): AccessStatus | null {
  const value = body as { state?: unknown; days?: unknown; notAfter?: unknown } | null;
  if (!value || !["active", "partial", "none", "off"].includes(value.state as string)) return null;
  const days = typeof value.days === "number" && Number.isInteger(value.days) ? value.days : 30;
  return { state: value.state as DelegationState, days, notAfter: typeof value.notAfter === "string" ? value.notAfter : null };
}
