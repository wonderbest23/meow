/*
 * 손님이 겪는 실패를 사장님께 알린다(2026-12-01 사장님: 오픈 전에 오류 알림 — "손님이 겪는 실패를 내가 바로 알아야 해").
 *
 * 구조(DB 바꾸지 않음):
 *  - 기록: AI 호출 실패는 이미 llm_usage 에 ok=false 로 남는다. AI 밖에서 끝난 실패(작업 시간 초과 · 작업 중단 · 계획서 작성 서버 오류)는
 *    recordServiceFailure 가 같은 표에 provider "service" 로 한 줄 남긴다(토큰 0 — 비용 집계에는 영향 없음).
 *  - 보내기: 5분 예약 실행(sweepLeadNotifications)이 runFailureAlertsNow 를 부른다. 상태를 따로 저장하지 않고 '시간 창'으로 겹침을 막는다 —
 *    실패 한 줄은 정확히 한 창에만 든다.
 *      · 급한 것(크레딧 소진 · 키 오류 — 모든 손님이 막힌다): 5분 창마다 보되, 바로 앞 창에도 있었으면 이미 알린 것이니 건너뛴다(장애 시작에 한 통).
 *      · 그 밖: 매시 정각 첫 실행에서 지난 1시간을 묶어 한 통(하루 최대 24통). 실패가 적으면(AI 재시도로 넘어간 1~2건) 보내지 않는다.
 *  - 받는 곳: 운영 알림 메일(notifyOperator → RESEND · OWNER_NOTIFY_EMAIL). 메일이 꺼져 있으면 아무 일도 없다.
 *    Claude 가 멈춘 것(크레딧 · 열쇠)과 크레딧 만료 전 안내는 사장님 문자로도 간다(ai-status-sms.ts).
 * 절대 던지지 않는다 — 예약 실행의 다른 일(문의 알림 · 결제 확인)을 막지 않게.
 */
import { recordLlmUsage } from "../llm/usage";
import { USAGE_KIND_LABELS } from "../llm/cost";
import { claudeStops, creditExpiry, sendAiStatusSms } from "./ai-status-sms";

export type FailureRow = { kind: string; provider: string; failure_code: string | null; created_at: string };

const FIVE_MINUTES = 5 * 60_000;
const HOUR = 60 * 60_000;
/** 지금 모든 손님이 막히는 실패 — 바로 알린다 */
const URGENT_CODES = new Set(["quota_exhausted", "authentication"]);
/** 한 시간에 이만큼 이상이면 알린다(AI 재시도·대체 제공업체로 넘어간 한두 건은 손님이 모른다) */
const HOURLY_MIN_FAILURES = 3;

const SERVICE_LABELS: Record<string, string> = {
  "service-intake-expired": "대화 작업 시간 초과(사업 방향 정리 · 답 정리 등)",
  "service-intake-job": "대화 작업 실패(사업 방향 정리 · 대화 답 등)",
  "service-plan": "계획서 작성 서버 오류",
};
const CODE_LABELS: Record<string, string> = {
  quota_exhausted: "AI 크레딧 소진", authentication: "AI 열쇠(키) 오류", budget_unsettled: "AI 비용 장부를 못 적음", rate_limited: "AI 요청이 몰림", timeout: "AI 응답 시간 초과",
  unavailable: "AI 제공업체 장애", invalid_json: "AI 답 형식 오류", invalid_request: "AI 요청 형식 오류", output_limit: "AI 답 길이 초과", refusal: "AI 거절",
};

/** AI 밖에서 끝난 실패 한 줄 — 알림 집계용. 던지지 않고 기다리지도 않아도 된다(void 로 부른다) */
export async function recordServiceFailure(where: "intake-expired" | "intake-job" | "plan", code: string): Promise<void> {
  try { await recordLlmUsage(`service-${where}`, "service", false, undefined, { model: "service", elapsedMs: 0, failureCode: code.replace(/[^a-zA-Z0-9_:-]/g, "_").slice(0, 80) || "unknown" }); }
  catch { /* 알림 집계일 뿐 */ }
}

function label(row: Pick<FailureRow, "kind">) { return SERVICE_LABELS[row.kind] ?? USAGE_KIND_LABELS[row.kind] ?? row.kind; }
function codeLabel(code: string | null) { return code ? CODE_LABELS[code] ?? code : "사유 없음"; }

/** 이번 실행이 볼 시간 창 — 5분 단위로 내린 지금 기준. 매시 0~4분 실행이면 지난 1시간 묶음도 본다 */
export function failureAlertWindows(now: number) {
  const end = Math.floor(now / FIVE_MINUTES) * FIVE_MINUTES;
  const hourly = new Date(end).getUTCMinutes() === 0;
  return { end, urgent: { from: end - FIVE_MINUTES, to: end }, previous: { from: end - 2 * FIVE_MINUTES, to: end - FIVE_MINUTES }, hour: hourly ? { from: end - HOUR, to: end } : null };
}

/**
 * 보낼 알림(제목 · 본문 줄) — 없으면 빈 배열. rows 는 지난 1시간 10분 안의 실패 줄(ok=false).
 */
export function failureAlertMessages(rows: FailureRow[], now: number): Array<{ subject: string; lines: string[] }> {
  const { urgent, previous, hour } = failureAlertWindows(now);
  const inside = (row: FailureRow, window: { from: number; to: number }) => { const at = Date.parse(row.created_at); return at >= window.from && at < window.to; };
  const messages: Array<{ subject: string; lines: string[] }> = [];
  const urgentNow = rows.filter(row => URGENT_CODES.has(row.failure_code ?? "") && inside(row, urgent));
  const urgentBefore = rows.some(row => URGENT_CODES.has(row.failure_code ?? "") && inside(row, previous));
  if (urgentNow.length && !urgentBefore) {
    const codes = [...new Set(urgentNow.map(row => codeLabel(row.failure_code)))];
    messages.push({ subject: `급함: ${codes.join(" · ")} — 손님 AI 작업이 막혔어요`, lines: [
      `최근 5분 동안 ${urgentNow.length}건이 ${codes.join(" · ")}(으)로 실패했어요. 지금 들어오는 손님은 사업 방향 정리 · 계획서 작성을 못 해요.`,
      "확인할 곳: AI 제공업체 결제(크레딧) · API 열쇠, Cloudflare 비밀값 ANTHROPIC_API_KEY.",
      "AI 사용 현황: https://oneulstart.com/admin/ai-cost",
    ] });
  }
  if (hour) {
    const inHour = rows.filter(row => inside(row, hour));
    const service = inHour.filter(row => row.provider === "service");
    if (inHour.length >= HOURLY_MIN_FAILURES || service.length) {
      const groups = new Map<string, number>();
      for (const row of inHour) { const key = `${label(row)} — ${codeLabel(row.failure_code)}`; groups.set(key, (groups.get(key) ?? 0) + 1); }
      const lines = [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([key, count]) => `· ${key}: ${count}건`);
      messages.push({ subject: `지난 1시간 실패 ${inHour.length}건${service.length ? ` (손님 작업 멈춤 ${service.length}건)` : ""}`, lines: [
        "지난 1시간 동안 손님 작업에서 생긴 실패를 묶었어요.",
        ...lines,
        "",
        "작업 상태: https://oneulstart.com/admin/generation",
        "AI 사용 현황: https://oneulstart.com/admin/ai-cost",
      ] });
    }
  }
  return messages;
}

/** 5분 예약 실행에서 — 실패 줄을 읽어 보낼 알림을 보낸다 */
export async function runFailureAlertsNow(): Promise<({ failureAlerts: number } | { failureAlerts: "skipped"; reason: string }) & { sms?: string[] }> {
  // 만료 전 안내는 DB 와 상관없이 — 날짜만 본다
  const expiry = creditExpiry(process.env.AI_CREDIT_EXPIRES_ON, Date.now());
  const early = expiry ? await sendAiStatusSms([expiry]) : [];
  const withSms = <T extends object>(result: T, more: string[] = []) => ({ ...result, ...(early.length + more.length ? { sms: [...early, ...more] } : {}) });
  const { getServerSupabase } = await import("../persistence");
  const supabase = getServerSupabase();
  if (!supabase) return withSms({ failureAlerts: "skipped" as const, reason: "no_db" });
  const now = Date.now();
  const { end } = failureAlertWindows(now);
  const { data, error } = await supabase.from("llm_usage").select("kind,provider,failure_code,created_at").eq("ok", false)
    .gte("created_at", new Date(end - HOUR - FIVE_MINUTES * 2).toISOString()).lt("created_at", new Date(end).toISOString()).limit(2000);
  if (error) return withSms({ failureAlerts: "skipped" as const, reason: "query_failed" });
  const sms = await sendAiStatusSms(claudeStops((data ?? []) as FailureRow[], { from: end - HOUR, to: end }));
  const messages = failureAlertMessages((data ?? []) as FailureRow[], now);
  if (!messages.length) return withSms({ failureAlerts: 0 }, sms);
  const { notifyOperator } = await import("../ops-alerts");
  for (const message of messages) await notifyOperator(message.subject, message.lines);
  return withSms({ failureAlerts: messages.length }, sms);
}
