import { artifactsEnabled } from "../artifacts/config";

/*
 * 운영 개선(매출 기록 → 달마다 비교 → 할 일 제안) 스위치 — 2026-12-05 사장님 승인, 새 기능은 운영자만 + 스위치(기본 꺼짐).
 *   TALK_SALES_ENABLED   "1" 일 때만. 운영 wrangler.jsonc 에는 없다(켜지 않았다)
 *   장부는 결과물(미니앱)로 저장되므로 결과물 스위치(TALK_ARTIFACTS_ENABLED)도 켜져 있어야 한다 — 꺼져 있으면 장부를 열 길(/api/artifacts/*)이 없다
 * 꺼져 있으면 매출 도구를 AI 에게 주지 않는다 — 지침 · 도구 표가 글자까지 지금 그대로(app/api/talk/route.ts)
 * 규칙 시험: scripts/sales-ledger.test.ts
 */
type Env = Record<string, string | undefined>;

export const TALK_SALES_ENABLED_ENV = "TALK_SALES_ENABLED";

export const salesOpen = (operator: boolean, env: Env = process.env) => operator && env[TALK_SALES_ENABLED_ENV]?.trim() === "1" && artifactsEnabled(env);
