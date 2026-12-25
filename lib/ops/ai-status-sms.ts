/*
 * Claude 가 멈추거나 곧 멈출 때 사장님 휴대폰으로 문자(2026-12-25 사장님: "api 클로드 잘작동하지? 유효기간만료되면 … 문자오게해라").
 *   멈춤    크레딧이 떨어짐 · 열쇠 오류 — 손님 부탁이 실제로 그 까닭으로 실패한 5분 안에. 하루에 까닭마다 한 통(멈춘 채 다음 날이 되면 다시 한 통)
 *   만료 전 무료 크레딧이 끝나는 날(AI_CREDIT_EXPIRES_ON, 한국 날짜) 7일 전 · 1일 전 · 당일 아침 9시대에 한 통씩
 * 받는 번호는 코드에 없다 — 결제 · 환불 알림과 같은 운영 비밀값(operatorRelayConfig). 문구는 중계가 고정 틀로 만든다(ops/owner-sms/relay.py ai-status).
 * 겹침: 같은 일은 같은 eventId → 중계가 한 번만 보낸다. 그래서 지난 1시간을 5분마다 다시 봐도 한 통이고, 예약 실행이 한 번 빠지거나 중계에 못 닿아도 다음 번에 나간다.
 *       문자 회사(알리고)가 받지 않은 것은 다시 보내지 않는다(두 통이 될 수 있다) — 그때도 메일은 간다.
 * 사장님이 만료일을 새로 받으면 wrangler.jsonc 의 날짜만 바꾼다. 날짜가 지나도 '멈춤' 문자는 날짜와 상관없이 온다.
 * 던지지 않는다 — 예약 실행의 다른 일을 막지 않게. 메일 알림(failure-alerts.ts)은 그대로 함께 간다.
 */
import { operatorRelayConfig, sendRelayV4, stableEventId, type CustomerSmsConfig, type CustomerSmsResult, type RelayV4Input } from "../notify/customer-sms";

const DAY = 24 * 60 * 60_000, KST = 9 * 60 * 60_000;
export const EXPIRY_NOTICE_DAYS = [7, 1, 0] as const;
export const EXPIRY_NOTICE_HOUR = 9;
export type AiStatus = { kind: "credit" | "key"; day: string } | { kind: "expiring"; days: (typeof EXPIRY_NOTICE_DAYS)[number]; month: number; day: number; on: string };
type Row = { provider: string; failure_code: string | null; created_at: string };

const kstDay = (now: number) => new Date(now + KST).toISOString().slice(0, 10);

/** 실패 줄 → 지금 Claude 가 멈춘 까닭과 그 한국 날짜. 다른 AI(그림 등)의 실패는 메일만 */
export function claudeStops(rows: readonly Row[], window: { from: number; to: number }): AiStatus[] {
  const found = new Map<string, AiStatus>();
  for (const row of rows) {
    const at = Date.parse(row.created_at), kind = row.failure_code === "quota_exhausted" ? "credit" as const : row.failure_code === "authentication" ? "key" as const : null;
    if (!kind || row.provider !== "anthropic" || !(at >= window.from && at < window.to)) continue;
    const day = kstDay(at); found.set(`${kind}:${day}`, { kind, day }); // 날은 실패한 때로 — 자정을 넘겨 다시 봐도 어제 일로 또 보내지 않는다
  }
  return [...found.values()];
}

/** 만료 전 문자를 보낼 때인가 — 한국 시간 9시대, 7일 전 · 1일 전 · 당일. 날짜가 없거나 이상하면 null */
export function creditExpiry(expiresOn: string | undefined, now: number): AiStatus | null {
  const on = expiresOn?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on)) || new Date(Date.parse(on)).toISOString().slice(0, 10) !== on) return null;
  if (new Date(now + KST).getUTCHours() !== EXPIRY_NOTICE_HOUR) return null;
  const left = Math.round((Date.parse(on) - Date.parse(kstDay(now))) / DAY), days = EXPIRY_NOTICE_DAYS.find((value) => value === left);
  return days === undefined ? null : { kind: "expiring", days, month: Number(on.slice(5, 7)), day: Number(on.slice(8, 10)), on };
}

/** 문자 한 통의 모양 — 번호 대신 확인값만 간다(sendRelayV4) */
export async function aiStatusInput(status: AiStatus, ownerPhone: string): Promise<RelayV4Input> {
  const seed = status.kind === "expiring" ? `expiring:${status.on}:${status.days}` : `${status.kind}:${status.day}`;
  return { eventId: await stableEventId(`ai-status:${seed}`), eventType: "ai-status", ownerPhone, params: status.kind === "expiring" ? { kind: "expiring", days: status.days, month: status.month, day: status.day } : { kind: status.kind } };
}

export type AiStatusDeps = { operator: (CustomerSmsConfig & { ownerPhone: string }) | null; send: (config: CustomerSmsConfig, input: RelayV4Input) => Promise<CustomerSmsResult> };

/** 보낸 결과 — "credit:accepted" 처럼 짧게(예약 실행 로그에 남는다). 번호 · 문구는 남기지 않는다 */
export async function sendAiStatusSms(statuses: readonly AiStatus[], deps: AiStatusDeps = { operator: operatorRelayConfig(), send: (config, input) => sendRelayV4(config, input) }): Promise<string[]> {
  const out: string[] = [];
  for (const status of statuses) {
    if (!deps.operator) { out.push(`${status.kind}:off`); continue; }
    try { const sent = await deps.send(deps.operator, await aiStatusInput(status, deps.operator.ownerPhone)); out.push(`${status.kind}:${sent.status}${sent.duplicate ? ":dup" : ""}${sent.status === "accepted" ? "" : `:${sent.code}`}`); }
    catch { out.push(`${status.kind}:error`); }
  }
  return out;
}
