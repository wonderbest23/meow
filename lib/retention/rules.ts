/*
 * ── 보관 기간 표 — 기간이 지난 줄을 정해진 때 실제로 지운다 ─────────────────────────────
 * 개인정보처리방침의 '보유 기간'을 이 한 표에서 지킨다. 줄마다 표 · 시각 칸 · 날 수 · 근거.
 * 청소는 lib/retention/purge.ts 가 5분 예약 실행(sweepLeadNotifications) 안에서 하루 한 번(KST 4시) 돈다 — 스위치 RETENTION_PURGE_ENABLED.
 * 읽을 때 지우기(금고 liveVaultRows · 대화 기록 확률 정리)는 그대로 두고, 이 청소가 '아무도 읽지 않은 줄'까지 정해진 날에 지운다.
 *
 * 날 수를 정한 순서(agent-rules ★):
 *   구현(앱 코드) — 우리 코드에 이미 있는 기간(금고 30일 · 대화 기록 180일)
 *   구현(대입)   — 참고 앱 처리방침 보유 기간 표의 실측 값(사용 기록 365일 · 진단 · 서버 로그 90일 · 백그라운드 작업 30일)을 같은 종류 기록에
 *
 * optional: 아직 main 에 없는 표(열린 PR 의 마이그레이션) — 표가 없으면 건너뛰고, PR 이 병합되면 그날부터 지운다.
 * 규칙 시험: scripts/retention-purge.test.ts — 기간 지난 줄이 남지 않음 · 새 줄은 남음 · 탈퇴 때 모두 지움 · 날 수 = 코드 상수
 */

export const RETENTION_PURGE_ENV = "RETENTION_PURGE_ENABLED";

export const RETENTION_DAYS = {
  /** 맡긴 로그인 상태 — lib/agent/connections.ts CONNECTION_KEEP_DAYS · 사이트별 keepDays(모두 30) */
  vault: 30,
  /** 서버 대화 기록 — lib/talk/history.ts TALK_HISTORY_LIMITS.keepDays */
  talkHistory: 180,
  /** 사용 기록(기억 · 예약 실행 · 활동 · 제안 · 연결 사용 기록 · 금고 사용 기록) — 대입: 참고 앱 '대화 · 사용 기록 365일' */
  usage: 365,
  /** 보낸 알림 기록 — 대입: 참고 앱 '진단 · 서버 로그 90일' */
  notices: 90,
  /** 꺼진 알림 기기 · 끝난 진행 표시 — 대입: 참고 앱 '백그라운드 작업 · 자리 비움 30일' */
  inactive: 30,
  /** 이용 한도 칸(전화 분 · 대화 횟수) — 하루 칸이 끝난 뒤 하루 */
  counters: 1,
} as const;

export interface RetentionRule {
  id: string;
  /** 처리방침 기능 이름(사람이 읽는 말) */
  feature: string;
  table: string;
  /** 이 시각이 기준보다 오래되면 지운다 */
  column: string;
  days: number;
  /** 줄마다 날 수가 다르면 그 칸(예: 연결 허락 기간 grant_days) — days 는 그 칸이 없을 때의 상한 */
  daysColumn?: string;
  /** 이 칸이 비어 있는 줄만(is null) */
  whereNull?: string;
  /** 이 칸이 차 있는 줄만(not null) */
  whereNotNull?: string;
  /** 표가 아직 main 에 없음(열린 PR) — 없으면 건너뜀 */
  optional?: true;
  /** 지우기 전에 바깥 서비스 토큰 철회를 먼저 시도한다(탈퇴 길과 같은 길 — lib/connect/service.ts revokeConnection). 철회는 시도만, 실패해도 지운다 */
  revokeFirst?: "connection";
  /** 탈퇴 때 지우지 않는 까닭(사람과 이어지지 않는 가명 기록) — 없으면 탈퇴 길이 이 표를 지워야 한다 */
  keptOnAccountDelete?: string;
  basis: string;
}

export const RETENTION_RULES: readonly RetentionRule[] = [
  { id: "vault-used", feature: "대행에 맡긴 로그인 상태 · 본인확인 정보", table: "agent_sealed_items", column: "last_used_at", whereNotNull: "last_used_at", days: RETENTION_DAYS.vault, basis: "구현(앱 코드): 마지막으로 쓴 때부터 30일 — vaultRowExpired" },
  { id: "vault-unused", feature: "대행에 맡긴 로그인 상태 · 본인확인 정보", table: "agent_sealed_items", column: "created_at", whereNull: "last_used_at", days: RETENTION_DAYS.vault, basis: "구현(앱 코드): 쓴 적이 없으면 맡긴 때부터 30일 — vaultRowExpired" },
  { id: "talk-history", feature: "서버 대화 기록", table: "talk_threads", column: "updated_at", days: RETENTION_DAYS.talkHistory, basis: "구현(앱 코드): 마지막 말로부터 180일 — 말(talk_messages)은 외래키 cascade 로 함께" },
  { id: "memory", feature: "기억", table: "talk_memories", column: "updated_at", days: RETENTION_DAYS.usage, basis: "구현(대입): 마지막으로 고친 때부터 365일 — 참고 앱 '대화 · 사용 기록 365일'" },
  { id: "schedule-runs", feature: "예약 작업", table: "playbook_runs", column: "started_at", days: RETENTION_DAYS.usage, basis: "구현(대입): 실행 기록 365일 — 참고 앱 '사용 기록 365일'(활동 기록은 cascade)" },
  { id: "activity", feature: "예약 작업", table: "talk_activity", column: "created_at", days: RETENTION_DAYS.usage, basis: "구현(대입): 앱 안 알림 기록 365일 — 참고 앱 '사용 기록 365일'" },
  { id: "offers", feature: "먼저 하는 제안", table: "talk_offers", column: "created_at", days: RETENTION_DAYS.usage, basis: "구현(대입): 제안 기록 365일 — 참고 앱 '사용 기록 365일'" },
  { id: "notice-sends", feature: "작업 알림 메일", table: "work_notice_sends", column: "at", days: RETENTION_DAYS.notices, basis: "구현(대입): 보낸 알림 기록 90일 — 참고 앱 '진단 · 서버 로그 90일'" },
  { id: "notice-slots", feature: "작업 알림 메일", table: "work_notice_slots", column: "updated_at", days: RETENTION_DAYS.notices, basis: "구현(대입): 알림 자리 기록 90일 — 참고 앱 '진단 · 서버 로그 90일'" },
  { id: "push-disabled", feature: "웹 알림 · 앱 알림", table: "push_devices", column: "disabled_at", whereNotNull: "disabled_at", days: RETENTION_DAYS.inactive, basis: "구현(대입): 꺼진(로그아웃 · 무효) 알림 주소는 30일 — 참고 앱 '백그라운드 작업 30일'" },
  { id: "push-stale", feature: "웹 알림 · 앱 알림", table: "push_devices", column: "last_seen_at", days: RETENTION_DAYS.usage, basis: "구현(대입): 365일 접속하지 않은 기기의 알림 주소 — 참고 앱 '사용 기록 365일'" },
  { id: "counters", feature: "전화 대행 · 이용 한도", table: "rate_limits", column: "expires_at", days: RETENTION_DAYS.counters, basis: "구현(앱 코드): 하루 칸(expires_at)이 끝난 뒤 하루 — 통화 분 · 대화 횟수 칸" },
  { id: "ai-usage", feature: "AI 사용량 기록", table: "llm_usage", column: "created_at", days: RETENTION_DAYS.usage, keptOnAccountDelete: "내용 없이 토큰 수 · 모델 · 걸린 시간과 가명 식별값만 — 비용 정산 기록", basis: "구현(대입): 365일 — 참고 앱 '사용 기록 365일'" },
  { id: "connection-expired", feature: "연결된 앱", table: "connections", column: "renewed_at", daysColumn: "grant_days", days: RETENTION_DAYS.vault, revokeFirst: "connection", basis: "구현(앱 코드): 이용자가 정한 허락 기간(grant_days 1~30일)이 지난 연결 — 지우기 전에 토큰 철회를 시도(탈퇴와 같은 revokeConnection), 토큰(connection_secrets)은 cascade" },
  { id: "connection-events", feature: "연결된 앱", table: "connection_events", column: "at", days: RETENTION_DAYS.usage, basis: "구현(대입): 연결 사용 기록 365일 — 참고 앱 '사용 기록 365일'" },
  { id: "vault-log", feature: "대행에 맡긴 로그인 상태 · 본인확인 정보", table: "agent_vault_log", column: "at", days: RETENTION_DAYS.usage, basis: "구현(대입): 금고 사용 기록 365일 — 참고 앱 '쓰기 전 기록 365일'" },
  { id: "progress-displays", feature: "앱 알림", table: "push_progress_displays", column: "updated_at", days: RETENTION_DAYS.inactive, basis: "구현(대입): 잠금 화면 진행 표시 기록 30일 — 참고 앱 '백그라운드 작업 30일'" },
  { id: "waits-ended", feature: "기다렸다 깨어나 잇기", table: "talk_waits", column: "ended_at", whereNotNull: "ended_at", days: RETENTION_DAYS.inactive, basis: "구현(대입): 끝난(깨어남 · 기한 지남 · 확인 다 씀 · 그만둠) 기다림은 끝난 때부터 30일 — 참고 앱 '백그라운드 작업 30일', 열린 기다림은 지우지 않음 · 알림 줄(talk_wait_notices)은 외래키 cascade 로 함께" },
];

/** 하루 한 번 — KST 4시 0~4분(5분 예약 실행이 한 번 걸리는 창) */
export function retentionPurgeDue(now: Date): boolean {
  const kst = new Date(now.getTime() + 9 * 3_600_000);
  return kst.getUTCHours() === 4 && kst.getUTCMinutes() < 5;
}
