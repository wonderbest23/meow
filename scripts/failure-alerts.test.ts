import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { failureAlertMessages, failureAlertWindows, type FailureRow } from "../lib/ops/failure-alerts";

/*
 * 손님 작업 실패 알림(2026-12-01) — 급한 것은 바로 한 통, 그 밖은 매시 정각 묶음, 평소 한두 건은 조용히.
 * 잘못 울리면 무시하게 되고, 그러면 진짜 사고를 놓친다.
 */
const at = (iso: string) => Date.parse(iso);
const row = (kind: string, code: string | null, created: string, provider = "anthropic"): FailureRow => ({ kind, provider, failure_code: code, created_at: created });

// 창: 5분 단위로 내린다. 매시 0~4분 실행이면 1시간 묶음도 본다
{
  const w = failureAlertWindows(at("2026-12-01T03:07:12Z"));
  assert.equal(new Date(w.end).toISOString(), "2026-12-01T03:05:00.000Z");
  assert.equal(w.hour, null, "정각이 아니면 1시간 묶음은 없다");
  const h = failureAlertWindows(at("2026-12-01T04:00:30Z"));
  assert.ok(h.hour && new Date(h.hour.from).toISOString() === "2026-12-01T03:00:00.000Z");
}

// 크레딧 소진 — 바로 한 통. 바로 앞 창에도 있었으면(이미 알림) 다시 보내지 않는다
{
  const now = at("2026-12-01T03:12:00Z"); // 창 03:05~03:10
  const first = failureAlertMessages([row("intake-design", "quota_exhausted", "2026-12-01T03:06:00Z")], now);
  assert.equal(first.length, 1);
  assert.match(first[0].subject, /급함: AI 크레딧 소진/);
  const again = failureAlertMessages([row("intake-design", "quota_exhausted", "2026-12-01T03:06:00Z"), row("intake-chat", "quota_exhausted", "2026-12-01T03:01:00Z")], now);
  assert.equal(again.length, 0, "장애가 이어지는 동안 5분마다 울리지 않는다");
}

// 평소 — 정각이 아니면 급하지 않은 실패로는 울리지 않는다
assert.deepEqual(failureAlertMessages([row("intake-chat", "timeout", "2026-12-01T03:06:00Z")], at("2026-12-01T03:12:00Z")), []);

// 매시 정각 — AI 재시도로 넘어간 1~2건은 조용히, 3건 이상이면 묶어서 한 통
{
  const now = at("2026-12-01T04:01:00Z"); // 1시간 창 03:00~04:00
  assert.deepEqual(failureAlertMessages([row("intake-chat", "timeout", "2026-12-01T03:20:00Z"), row("generate", "rate_limited", "2026-12-01T03:40:00Z")], now), []);
  const many = failureAlertMessages([
    row("intake-chat", "timeout", "2026-12-01T03:20:00Z"), row("intake-chat", "timeout", "2026-12-01T03:21:00Z"), row("generate", "rate_limited", "2026-12-01T03:40:00Z"),
    row("intake-chat", "timeout", "2026-12-01T02:50:00Z"), // 지난 시간 — 이미 지난 묶음에 들었다
  ], now);
  assert.equal(many.length, 1);
  assert.match(many[0].subject, /지난 1시간 실패 3건/);
  assert.ok(many[0].lines.some(line => line.includes("AI 응답 시간 초과: 2건")), many[0].lines.join("\n"));
}

// 손님 작업이 멈춘 것(시간 초과 · 서버 오류)은 한 건이라도 정각 묶음에 넣는다
{
  const one = failureAlertMessages([row("service-intake-expired", "design", "2026-12-01T03:30:00Z", "service")], at("2026-12-01T04:02:00Z"));
  assert.equal(one.length, 1);
  assert.match(one[0].subject, /손님 작업 멈춤 1건/);
  assert.ok(one[0].lines.some(line => line.includes("대화 작업 시간 초과")));
}
{
  // 예약 실행이 실패 알림 결과를 따로 한 줄 남긴다 — 결과 로그는 200자에서 잘려 보낸 통수가 안 보였다(2026-12-01)
  const service = readFileSync(join(__dirname, "../lib/plan-builder/section-service.ts"), "utf8");
  assert.match(service, /const failures = await step\("failure_alerts", runFailureAlertsNow\);\n[^\n]*\n\s*console\.info\("\[failure-alerts\]", JSON\.stringify\(failures\)\);/);
}
console.log("failure-alerts ok");
