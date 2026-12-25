import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * DB 준비 상태 — 운영 DB에 마이그레이션이 다 들어갔는지 마이그레이션 파일마다 확인한다.
 *
 * 예전 점검(/api/health/persistence)은 처음 만든 테이블 19개만 봤다. 그래서 상담 저장(0024)이
 * 운영 DB에 없어 상담 기록이 남지 않고 손님 하루 3번 제한도 걸리지 않는 동안 '준비됨'이라고 답했다.
 * 코드가 DB 오류를 기본값으로 바꾸는 곳이 많아 화면만 봐서는 알 수 없다 — 여기서 한곳에 모아 본다.
 *
 * 새 마이그레이션을 추가하면 아래 목록에도 넣어야 한다(scripts/schema-readiness.test.ts 가 빠뜨림을 잡는다).
 * 확인은 읽기 전용이다: Supabase REST 의 스키마 목록(OpenAPI) 한 번, 안 되면 테이블마다 0줄 읽기.
 * 함수(RPC)는 부르지 않는다 — 부르면 기록이 생기는 함수가 있다.
 */

export type MigrationCheck = {
  /** supabase/migrations 의 파일 이름 */
  file: string;
  /** 이 파일이 없으면 멈추거나 조용히 빠지는 기능 */
  feature: string;
  tables?: string[];
  columns?: Array<[table: string, column: string]>;
  functions?: string[];
  /** 읽기만으로는 확인할 수 없는 변경(데이터·기본값·함수 본문·트리거만 바꾸는 파일) */
  manual?: string;
  /** 이 설정이 켜져 있을 때만 필요하다 */
  onlyWhen?: { env: string; label: string };
};

export const MIGRATION_CHECKS: MigrationCheck[] = [
  { file: "0001_service_core.sql", feature: "사업·홈페이지를 잇는 기본 프로젝트 저장", tables: ["projects", "project_stages", "stage_artifacts", "generation_jobs", "revision_requests"] },
  { file: "0002_automated_review_only.sql", feature: "검수 상태 값 정리", manual: "기존 기록의 값과 제약만 바꾸는 파일이에요" },
  { file: "0003_business_setup_and_financials.sql", feature: "창업 준비·재무 기록", columns: [["projects", "business_setup"], ["projects", "business_assessment"]] },
  { file: "0004_market_location_business_plan.sql", feature: "상권·사업계획 기록", columns: [["projects", "market_workspace"], ["projects", "market_analysis"], ["projects", "business_plan"]] },
  { file: "0005_landing_publish_and_leads.sql", feature: "홈페이지 저장·공개와 손님 문의", tables: ["landing_sites", "landing_versions", "landing_leads", "landing_events"] },
  { file: "0006_operations_package.sql", feature: "운영 준비 기록", columns: [["projects", "operations_workspace"], ["projects", "operations_assessment"], ["projects", "operations_package"]] },
  { file: "0007_execution_data_loop.sql", feature: "실행 기록", columns: [["projects", "execution_workspace"], ["projects", "execution_analysis"]] },
  { file: "0008_quality_assurance.sql", feature: "법령 근거 검수", tables: ["legal_source_snapshots"], columns: [["projects", "quality_audit"]] },
  { file: "0009_payment_transaction_layer.sql", feature: "결제 주문", tables: ["payment_orders", "payment_events"], functions: ["complete_payment_order"] },
  { file: "0010_service_ops_foundation.sql", feature: "작업 기록(감사 로그)", tables: ["service_audit_logs"] },
  { file: "0011_grant_program_layer.sql", feature: "지원사업 기록", columns: [["projects", "grant_workspace"], ["projects", "grant_analysis"], ["projects", "grant_package"]] },
  { file: "0012_beginner_launch_missions.sql", feature: "창업 미션 기록", columns: [["projects", "launch_mission_workspace"]] },
  { file: "0013_support_chat.sql", feature: "1:1 상담", tables: ["support_conversations", "support_messages"] },
  { file: "0014_platform_legal_settings.sql", feature: "운영 설정·약관 동의 기록", tables: ["platform_legal_settings", "account_consents"] },
  { file: "0015_opportunity_preferences.sql", feature: "관심 분야 저장(로그인 연결)", tables: ["opportunity_preferences"] },
  { file: "0016_manual_bank_transfer.sql", feature: "계좌 입금 주문·현금영수증", columns: ["owner_id", "customer_email", "depositor_name", "customer_phone", "cash_receipt_type", "cash_receipt_identifier", "cash_receipt_status", "cash_receipt_issued_at", "deposit_reported_at", "admin_note"].map(column => ["payment_orders", column] as [string, string]) },
  { file: "0017_beta_package_price.sql", feature: "베타 가격 기본값", manual: "기본값과 함수 본문만 바꾸는 파일이에요" },
  { file: "0018_rate_limits.sql", feature: "서버끼리 함께 세는 사용량 제한(없으면 서버마다 따로 세서 제한이 느슨해지고, 운영자 문자 제한 확인이 막혀요)", tables: ["rate_limits"], functions: ["bump_rate_limit", "purge_expired_rate_limits"] },
  { file: "0019_plan_states.sql", feature: "사업 저장(전체)", tables: ["plan_states"] },
  { file: "0020_llm_usage.sql", feature: "AI 사용량·비용 기록", tables: ["llm_usage"] },
  { file: "0021_refund_requests.sql", feature: "환불 요청(없으면 관리자 환불 목록이 비어 보여요)", tables: ["refund_requests"] },
  { file: "0022_plan_regenerations.sql", feature: "문서 다시 만들기 횟수", tables: ["plan_regenerations", "plan_regen_packs"] },
  { file: "0023_llm_usage_tokens.sql", feature: "홈페이지 AI 글 채우기·AI 수정 토큰", columns: [["llm_usage", "plan_id"], ["llm_usage", "owner_hash"], ["llm_usage", "input_tokens"], ["llm_usage", "output_tokens"]] },
  { file: "0024_consult_sessions.sql", feature: "무료 창업 상담 기록과 하루 이용 횟수 제한(없으면 기록이 남지 않고 제한도 걸리지 않아요)", tables: ["consult_sessions"] },
  { file: "0025_site_copy.sql", feature: "홈 문구 관리", tables: ["site_copy"] },
  { file: "0026_funnel_events.sql", feature: "방문·전환 통계", tables: ["funnel_events"] },
  { file: "0027_plan_account_linking.sql", feature: "로그인 계정으로 사업 옮기기·결과물 함께 수정하기", tables: ["plan_owner_claims"], functions: ["commit_plan_state", "claim_plan_state"] },
  { file: "0028_account_link_retry.sql", feature: "계정 옮기기 다시 시도", columns: [["plan_owner_claims", "legacy_completed_at"]] },
  { file: "0029_generation_observability.sql", feature: "관리자 AI 비용·생성 작업 화면", columns: [["llm_usage", "model"], ["llm_usage", "elapsed_ms"], ["llm_usage", "failure_code"]], functions: ["admin_generation_jobs"] },
  { file: "0030_homepage_lifecycle.sql", feature: "홈페이지 만들기·공개·되돌리기와 공개 주소", columns: [["landing_sites", "published_slug"], ["landing_versions", "source_updated_at"]], functions: ["ensure_plan_project", "publish_landing_snapshot", "rollback_landing_snapshot"] },
  { file: "0031_nicepay_reconciliation.sql", feature: "카드 결제 확정(없으면 카드 결제가 '대기'로 남아요)", functions: ["claim_nicepay_plan_order", "settle_nicepay_plan_order"] },
  { file: "0032_artifact_updates.sql", feature: "결과물 함께 수정하기", tables: ["plan_artifact_updates"], functions: ["commit_artifact_update"] },
  { file: "0034_landing_lead_notifications.sql", feature: "새 문의 알림(문자·메일) — 없으면 손님 문의는 저장돼도 사장님께 알림이 가지 않아요", tables: ["landing_lead_notifications"], functions: ["claim_landing_lead_notification"] },
  { file: "0035_artifact_resume_limits.sql", feature: "결과물 수정 이어하기 횟수 제한", manual: "트리거만 추가하는 파일이에요" },
  { file: "0036_intake_account_claim.sql", feature: "AI 작업 중 계정 옮기기 보호", manual: "기존 함수 본문만 바꾸는 파일이에요(다시 실행해도 안전)" },
  { file: "0037_llm_usage_cache_tokens.sql", feature: "AI 캐시 토큰 기록", columns: [["llm_usage", "cache_read_tokens"], ["llm_usage", "cache_write_tokens"]] },
  { file: "0038_landing_weekly_reports.sql", feature: "주간 리포트 메일", tables: ["landing_weekly_reports"], columns: [["landing_sites", "weekly_report_opt_out"]] },
  { file: "0039_landing_alert_phone.sql", feature: "문의 알림 받을 휴대폰 번호", columns: [["landing_sites", "alert_phone"], ["landing_sites", "alert_phone_agreed_at"]] },
  { file: "0040_payment_notice_and_tax_reminders.sql", feature: "결제 완료 알림·세금 신고 알림 문자", tables: ["tax_reminder_sends"], columns: [["payment_orders", "paid_notified_at"]] },
  { file: "20260920100702_ai_service_cost_ledger.sql", feature: "AI 비용 한도 장부", functions: ["ai_budget_reserve", "ai_budget_transition", "ai_budget_lookup"], onlyWhen: { env: "AI_SERVICE_BUDGET_ID", label: "AI 비용 한도 장부를 켠 경우" } },
  { file: "20260922113638_plan_legacy_quarantine.sql", feature: "옛 사업 격리", tables: ["plan_states_accessible", "projects_accessible"], functions: ["plan_quarantine_status"], onlyWhen: { env: "PLAN_QUARANTINE_ENABLED", label: "옛 사업 격리를 켠 경우" } },
  { file: "20261006090000_landing_lead_handled.sql", feature: "문의 '처리 완료' 표시(없으면 버튼이 보이지 않아요)", columns: [["landing_leads", "handled_at"]] },
  { file: "20261006090100_service_requests.sql", feature: "다음 단계 서비스 신청(없으면 관리자 신청 목록이 비어 보여요)", tables: ["service_requests"] },
  { file: "20261006120000_business_checks.sql", feature: "사업자등록 확인 결과 저장", tables: ["business_checks"] },
  { file: "20261115120000_account_alert_contacts.sql", feature: "진행 단계 안내 번호 · 수신 동의(없으면 알림 설정에서 번호를 등록하지 못해요)", tables: ["account_alert_contacts"] },
  { file: "20261115130000_journey_notifications.sql", feature: "진행 단계 안내 발송 기록(없으면 단계 안내 문자가 나가지 않아요)", tables: ["journey_notifications"] },
  { file: "20261117103100_nicepay_bundle_overlap.sql", feature: "묶음(계획서+홈페이지) 중복 카드 결제 막기(없으면 묶음 결제창을 두 탭에 열면 둘 다 승인돼요)", manual: "claim_nicepay_plan_order 함수 본문만 바꾸는 파일이에요 — SQL 편집기에서 함수 본문에 'bundle' 겹침 검사가 있는지 확인" },
  { file: "20261203120000_agent_sealed_items.sql", feature: "실행형 에이전트의 봉인된 금고(저장한 사이트 로그인)", tables: ["agent_sealed_items"], onlyWhen: { env: "AGENT_VAULT_KEY", label: "실행형 에이전트 금고를 켠 경우" } },
  { file: "20261204120000_agent_work_tables.sql", feature: "실행형 에이전트 계정별 저장(자율 단계 · 서류 카드 판 · 작업 알림)", tables: ["account_prefs", "work_boards", "work_notice_slots", "work_notice_sends", "work_notice_deferred", "work_notice_prefs"] },
  { file: "20261204155659_social.sql", feature: "사람끼리 · 가입 · 프로필(친구 · 요청 · 차단 · 초대)", tables: ["social_profiles", "social_edges"], onlyWhen: { env: "SOCIAL_ENABLED", label: "친구 · 프로필을 켠 경우" } },
  { file: "20261205014107_projects_client_write_lockdown.sql", feature: "손님 쪽에서 projects 직접 고치기 막기(결제 상태 바꾸기 차단)", manual: "정책 · 권한만 바꾸는 파일이에요" },
  { file: "20261206140000_push_devices.sql", feature: "웹 푸시(브라우저 알림) 받을 기기", tables: ["push_devices"], onlyWhen: { env: "WEB_PUSH_ENABLED", label: "웹 푸시를 켠 경우" } },
  { file: "20261204155140_app_prefs_docs.sql", feature: "앱 설정(언어 · 탭 순서 · 안내 · 대화방 · 문제 신고)", tables: ["app_prefs_docs"], onlyWhen: { env: "APP_PREFS_ENABLED", label: "앱 설정 동작을 켠 경우" } },
  { file: "20261207140000_push_dismissed.sql", feature: "웹 푸시 지운 알림 기억", tables: ["push_dismissed"], onlyWhen: { env: "WEB_PUSH_ENABLED", label: "웹 푸시를 켠 경우" } },
  { file: "20261206130000_schedules_offers.sql", feature: "자율 채팅 예약 작업 · 앱 안 알림 · 먼저 하는 제안(절차 · 예약 · 실행 기록 · 알림 · 제안 · 알림 설정)", tables: ["people", "playbooks", "schedules", "playbook_runs", "talk_activity", "talk_offers", "talk_notice_settings"], onlyWhen: { env: "TALK_SCHEDULE_ENABLED", label: "자율 채팅 예약 작업을 켠 경우" } },
  { file: "20261207120000_agent_vault_log.sql", feature: "금고 사용 기록(값을 쓰기 전에 한 줄 — 없으면 기록을 켠 작업 서버가 금고를 쓰지 않아요)", tables: ["agent_vault_log"], functions: ["agent_vault_log_forget"], onlyWhen: { env: "AGENT_VAULT_LOG_ENABLED", label: "금고 사용 기록을 켠 경우" } },
  { file: "20261207160000_talk_room_prefs.sql", feature: "사업(대화)별 알림 끄기", tables: ["talk_room_prefs"], onlyWhen: { env: "TALK_ROOM_MUTE_ENABLED", label: "사업별 알림 끄기를 켠 경우" } },
  { file: "20261209100000_people_links.sql", feature: "친구(계정끼리) · 사람별 공개 범위 · 한 사람 막기", tables: ["people_links"], onlyWhen: { env: "PEOPLE_FRIENDS_ENABLED", label: "친구 기능을 켠 경우" } },
  { file: "20261225120000_open_businesses.sql", feature: "사람들이 올린 사업 · 고칠 점(사업 구경 › 사람들)", tables: ["open_businesses", "open_suggestions", "open_closed"], columns: [["open_suggestions", "held"]], onlyWhen: { env: "OPEN_BUSINESSES_ENABLED", label: "사람들 사업을 켠 경우" } },
  { file: "20261212120000_apply_requests.sql", feature: "신청 — 사무실 계약 신청 · 세무사 상담 신청(이름 · 휴대폰 · 칸 값 · 동의 시각 · 처리 상태 · 운영자 메모)", tables: ["apply_requests"], onlyWhen: { env: "APPLY_REQUEST_ENABLED", label: "신청을 켠 경우" } },
  { file: "20261211110000_sign_requests.sql", feature: "자체 서명 링크 — 서명 요청(토큰 해시 · 문서 지문 · 서명 그림) · 열람 · 서명 기록", tables: ["sign_requests", "sign_events"], onlyWhen: { env: "SIGN_LINK_ENABLED", label: "서명 링크를 켠 경우" } },
  { file: "20261210100000_content_reports.sql", feature: "신고 목록(다른 계정 · 공개 홈페이지 신고) — 없으면 신고는 운영 알림 메일 · 서버 기록으로만 받아요", tables: ["content_reports"], onlyWhen: { env: "CONTENT_REPORTS_TABLE", label: "신고 표를 켠 경우" } },
  { file: "20261207180000_talk_handoffs.sql", feature: "이름 붙은 큰 일(계획 · 진행 기록 · 결과 · 결과 확인 배지)", tables: ["talk_handoffs"], onlyWhen: { env: "TALK_HANDOFF_ENABLED", label: "큰 일을 켠 경우" } },
  { file: "20261207181000_entry_gate.sql", feature: "입장 제한(초대 코드 · 혼잡 문)", tables: ["entry_invite_codes", "entry_passes", "entry_active"], functions: ["entry_use_invite"], onlyWhen: { env: "ENTRY_GATE_ENABLED", label: "입장 제한을 켠 경우" } },
  { file: "20261208100000_daily_usage_counters.sql", feature: "무료 기능 하루 상한(홈페이지 AI 채우기 하루 3번 · 무료 계정 사진 장수 · 바이트) — 없으면 AI 채우기와 사진 올리기가 막혀요", tables: ["daily_usage_counters"], functions: ["bump_daily_usage", "release_daily_usage"] },
  { file: "20261207182000_play_stats.sql", feature: "놀이 요소 · 통화 통계(energy · 젤리 · 레벨 · XP)", tables: ["play_stats"], onlyWhen: { env: "PLAY_STATS_ENABLED", label: "놀이 요소를 켠 경우" } },
  { file: "20261205130000_talk_history.sql", feature: "자율 채팅 대화 기록(서버 저장 — 다른 기기 · 끊긴 답 이어 받기 · 읽은 위치)", tables: ["talk_threads", "talk_messages"], onlyWhen: { env: "TALK_HISTORY_ENABLED", label: "자율 채팅 대화 기록을 켠 경우" } },
  { file: "20261204155037_character_docs.sql", feature: "AI 캐릭터 · 놀이(이름 · 몸 · 색 · 레벨)", tables: ["character_docs"], onlyWhen: { env: "CHARACTER_ENABLED", label: "AI 캐릭터를 켠 경우" } },
  { file: "20261207170000_connection_prefs_login_sessions.sql", feature: "연결별 권한 · 공유(알아서 · 묻기 · 끄기 · 말하지 않음)와 로그인된 기기", tables: ["agent_connection_prefs", "account_login_sessions"], onlyWhen: { env: "AGENT_CONNECTION_SETTINGS_ENABLED", label: "연결 권한 · 공유 또는 계정 보호를 켠 경우" } },
  { file: "20261206120000_talk_memories.sql", feature: "자율 채팅 기억(에피소드 — 보기 · 고치기 · 지우기 · 지금 정리)", tables: ["talk_memories"], onlyWhen: { env: "TALK_MEMORY_ENABLED", label: "자율 채팅 기억을 켠 경우" } },
  { file: "20261204155139_account_security.sql", feature: "계정 보호(전화 확인 · 인증 앱 · 로그인된 기기 · 나라)", tables: ["account_security_docs"], functions: ["account_login_sessions", "account_revoke_session", "account_revoke_other_sessions"], onlyWhen: { env: "ACCOUNT_SECURITY_ENABLED", label: "계정 보호를 켠 경우" } },
  { file: "20261206150000_talk_artifacts.sql", feature: "보관함 결과물(문서 · 그림 · 미니앱 — 판 · 미니앱 저장 칸)", tables: ["talk_artifacts", "talk_artifact_versions"], onlyWhen: { env: "TALK_ARTIFACTS_ENABLED", label: "결과물 만들기(문서 · 그림 · 미니앱)를 켠 경우" } },
  { file: "20261206160000_talk_artifacts_chat_files.sql", feature: "보관함에 대화의 서류 묶음 · 화면 캡처", columns: [["talk_artifacts", "chat_key"], ["talk_artifacts", "in_tab"]], onlyWhen: { env: "TALK_ARTIFACTS_ENABLED", label: "결과물 만들기(문서 · 그림 · 미니앱)를 켠 경우" } },
  { file: "20261207153000_agent_vault_items.sql", feature: "금고형 로그인의 새 종류(사이트 2단계 키 · 앱 비밀번호 · API 키 · 주소 · 전화)", tables: ["agent_vault_items"], onlyWhen: { env: "AGENT_VAULT_LOGIN_ENABLED", label: "금고형 로그인 저장을 켠 경우" } },
  { file: "20261218142209_instagram_publish.sql", feature: "인스타그램에 대신 올리기 — 연결(봉인한 열쇠) · 올릴 글(바로 · 예약)", tables: ["instagram_accounts", "instagram_posts"], onlyWhen: { env: "INSTAGRAM_PUBLISH_ENABLED", label: "인스타그램에 대신 올리기를 켠 경우" } },
  { file: "20261220034829_cs_reply.sql", feature: "손님 문의 AI 답 초안 — 홈페이지별 켬(사장님 동의 기록) · 문의별 안내 판 · 초안", tables: ["cs_reply_sites", "inquiry_replies"], onlyWhen: { env: "CS_REPLY_ENABLED", label: "손님 문의 AI 답 초안을 켠 경우" } },
  { file: "20261220060000_cs_talktalk.sql", feature: "네이버 톡톡 문의 받기 — 홈페이지별 연결(받는 주소 열쇠 해시 · 봉인한 보내기 키) · 손님별 대화 · 말", tables: ["talktalk_connections", "talktalk_threads", "talktalk_messages"], columns: [["talktalk_threads", "last_standby"], ["talktalk_threads", "send_lock_until"], ["talktalk_messages", "state"], ["talktalk_messages", "send_id"], ["talktalk_messages", "echoed"], ["talktalk_messages", "sensitive"]], functions: ["talktalk_purge_old_messages"], onlyWhen: { env: "CS_TALKTALK_ENABLED", label: "네이버 톡톡 문의 받기를 켠 경우" } },
  { file: "20261220090000_cs_kakao.sql", feature: "카카오톡 채널 문의 받기 — 홈페이지별 연결(받는 주소 열쇠 · 헤더 값 해시 · 봉인한 보내기 키 · 봇 번호) · 손님별 대화(친구 · 고르기) · 말", tables: ["kakao_connections", "kakao_threads", "kakao_messages"], columns: [["kakao_threads", "notice_version"], ["kakao_threads", "choice_at"], ["kakao_messages", "task_id"]], functions: ["kakao_purge_old_messages"], onlyWhen: { env: "CS_KAKAO_ENABLED", label: "카카오톡 채널 문의 받기를 켠 경우" } },
  { file: "20261218144736_instagram_browser_posts.sql", feature: "인스타그램에 대신 올리기(브라우저 제어) — 올릴 글(바로 · 예약)", tables: ["instagram_browser_posts"], onlyWhen: { env: "INSTAGRAM_BROWSER_POST_ENABLED", label: "인스타그램에 대신 올리기(브라우저 제어)를 켰을 때" } },
  { file: "20261204150230_connections.sql", feature: "앱 연결(MCP) — 연결 · 봉인한 연결 열쇠 · 사용 기록", tables: ["connections", "connection_secrets", "connection_events"], onlyWhen: { env: "MCP_CONNECT_ENABLED", label: "앱 연결(MCP)을 켠 경우" } },
  { file: "20261204154923_vault_info_docs.sql", feature: "금고의 주소 · 전화번호 · 카드 이름표(봉인된 줄)", tables: ["vault_info_docs"], onlyWhen: { env: "VAULT_INFO_ENABLED", label: "금고 주소 · 전화를 켠 경우" } },
  { file: "20261206140100_app_push_columns.sql", feature: "앱 알림(아이폰 · 안드로이드) — 기기 칸(push_devices 에 더함) · 진행 표시", tables: ["push_progress_displays"], columns: [["push_devices", "start_token"], ["push_devices", "task_progress"], ["push_devices", "account_tag"]], onlyWhen: { env: "PUSH_ENABLED", label: "앱 알림을 켠 경우" } },
  { file: "20261206140200_vault_device_keys.sql", feature: "휴대폰 금고 열쇠 — 계정 공개키 · 허락 기간", tables: ["agent_vault_account_keys", "agent_vault_delegation"], onlyWhen: { env: "PHONE_VAULT_ENABLED", label: "휴대폰 금고 열쇠를 켠 경우" } },
  { file: "20261207130000_vault_server_access.sql", feature: "서버 금고 접근 허락(기간 · 끄기 · 오늘창업을 열면 갱신 — 없으면 허락을 켠 금고 API 가 서버 금고 줄을 내주지 않아요)", columns: [["agent_vault_delegation", "owner_alias"], ["agent_vault_delegation", "server_renewed_at"], ["agent_vault_delegation", "server_not_after"]], onlyWhen: { env: "AGENT_VAULT_ACCESS_ENABLED", label: "서버 금고 접근 허락을 켠 경우" } },
  { file: "20261207150000_vault_transfers.sql", feature: "휴대폰 금고 — 새 휴대폰으로 열쇠 옮기기(6자리 숫자 확인, 10분)", tables: ["agent_vault_transfers"], onlyWhen: { env: "PHONE_VAULT_ENABLED", label: "휴대폰 금고 열쇠를 켠 경우" } },
  { file: "20261205000224_talk_daily_usage.sql", feature: "대화 하루 한도(새벽 4시에 다시 참 · 사용량 %)", tables: ["talk_daily_usage"], functions: ["bump_talk_daily_usage", "refund_talk_daily_usage"], onlyWhen: { env: "TALK_DAILY_LIMIT_ENABLED", label: "대화 하루 한도를 켠 경우" } },
  { file: "20261207171000_talk_seq.sql", feature: "자율 채팅 대화 번호 · 되감기 기록 번호(epoch)", columns: [["talk_threads", "log_epoch"], ["talk_threads", "rewind_floor_seq"]], onlyWhen: { env: "TALK_SEQ_ENABLED", label: "대화 번호 · 이어 받기를 켠 경우" } },
  { file: "20261014120000_iap_payment_methods.sql", feature: "앱 인앱결제(애플·구글) 결제 기록(없으면 앱 결제가 반영되지 않아요)", manual: "payment_orders 결제 수단 제약에 APPLE_IAP·GOOGLE_IAP 가 있는지 SQL 편집기에서 확인" },
  { file: "20261206023911_talk_waits.sql", feature: "기다렸다 깨어나 잇기(조건 지켜보기 · 정한 시각 · 다른 사람 답 — 기다림 · 알림)", tables: ["talk_waits", "talk_wait_notices"], onlyWhen: { env: "TALK_WAIT_ENABLED", label: "기다렸다 깨어나 잇기를 켠 경우" } },
];

/** 코드가 쓰지만 마이그레이션이 만들지 않는 것 — 손으로 만들어야 한다 */
export const IMAGE_BUCKET = "landing-images";

export type ObjectState = "ok" | "missing" | "unknown";
export type MigrationStatus = "ok" | "missing" | "partial" | "unknown" | "manual" | "optional";
export type MigrationReport = { file: string; feature: string; status: MigrationStatus; missing: string[]; unknown: string[]; note?: string };
export type ReadinessReport = {
  checkedAt: string;
  source: "openapi" | "probe" | "none";
  migrations: MigrationReport[];
  bucket: { name: string; status: "ok" | "missing" | "private" | "unknown" };
  summary: Record<MigrationStatus, number>;
  ready: boolean;
};

type Lookup = { table(name: string): ObjectState; column(table: string, column: string): ObjectState; fn(name: string): ObjectState };

function objectsOf(check: MigrationCheck, lookup: Lookup): Array<{ label: string; state: ObjectState }> {
  return [
    ...(check.tables ?? []).map(name => ({ label: `테이블 ${name}`, state: lookup.table(name) })),
    ...(check.columns ?? []).map(([table, column]) => ({ label: `칸 ${table}.${column}`, state: lookup.column(table, column) })),
    ...(check.functions ?? []).map(name => ({ label: `함수 ${name}`, state: lookup.fn(name) })),
  ];
}

/** 확인 결과를 마이그레이션 파일마다 묶는다 — 모르는 것은 '없음'이나 '있음'으로 바꾸지 않는다 */
export function evaluateMigrations(lookup: Lookup, env: Record<string, string | undefined> = {}): MigrationReport[] {
  return MIGRATION_CHECKS.map(check => {
    const base = { file: check.file, feature: check.feature };
    if (check.manual) return { ...base, status: "manual" as const, missing: [], unknown: [], note: check.manual };
    const objects = objectsOf(check, lookup);
    const missing = objects.filter(item => item.state === "missing").map(item => item.label);
    const unknown = objects.filter(item => item.state === "unknown").map(item => item.label);
    const present = objects.length - missing.length - unknown.length;
    const enabled = !check.onlyWhen || Boolean(env[check.onlyWhen.env]?.trim() && env[check.onlyWhen.env] !== "0");
    const status: MigrationStatus = missing.length
      ? (!enabled ? "optional" : present > 0 ? "partial" : "missing")
      : unknown.length ? "unknown" : "ok";
    return { ...base, status, missing, unknown, ...(status === "optional" ? { note: `${check.onlyWhen!.label}에만 필요해요 — 지금은 꺼져 있어요` } : {}) };
  });
}

type OpenApi = { paths?: Record<string, unknown>; definitions?: Record<string, { properties?: Record<string, unknown> }> };

/** Supabase REST 의 스키마 목록(OpenAPI)으로 판단한다 — 목록에 없으면 '없음' */
export function lookupFromOpenApi(spec: OpenApi): Lookup {
  const paths = spec.paths ?? {}, definitions = spec.definitions ?? {};
  return {
    table: name => (paths[`/${name}`] ? "ok" : "missing"),
    column: (table, column) => (definitions[table]?.properties?.[column] ? "ok" : "missing"),
    fn: name => (paths[`/rpc/${name}`] ? "ok" : "missing"),
  };
}

type DbError = { code?: string; message?: string } | null;
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);
const MISSING_COLUMN = new Set(["42703", "PGRST204"]);

/** 0줄 읽기로 판단한다(스키마 목록을 못 받을 때) — 함수는 부르지 않고 '확인 못 함'으로 둔다 */
export async function lookupByProbing(db: SupabaseClient): Promise<Lookup> {
  const tables = new Map<string, ObjectState>(), columns = new Map<string, ObjectState>();
  const wanted = new Map<string, Set<string>>();
  for (const check of MIGRATION_CHECKS) {
    for (const table of check.tables ?? []) if (!wanted.has(table)) wanted.set(table, new Set());
    for (const [table, column] of check.columns ?? []) (wanted.get(table) ?? wanted.set(table, new Set()).get(table)!).add(column);
  }
  const read = async (table: string, select: string): Promise<DbError> => {
    try { const { error } = await db.from(table).select(select).limit(0); return error as DbError; }
    catch (error) { return { message: error instanceof Error ? error.message : "probe failed" }; }
  };
  await Promise.all([...wanted].map(async ([table, wantedColumns]) => {
    const tableError = await read(table, "*");
    const tableState: ObjectState = !tableError ? "ok" : MISSING_TABLE.has(tableError.code ?? "") ? "missing" : "unknown";
    tables.set(table, tableState);
    await Promise.all([...wantedColumns].map(async column => {
      if (tableState !== "ok") { columns.set(`${table}.${column}`, tableState); return; }
      const error = await read(table, column);
      columns.set(`${table}.${column}`, !error ? "ok" : MISSING_COLUMN.has(error.code ?? "") ? "missing" : "unknown");
    }));
  }));
  return {
    table: name => tables.get(name) ?? "unknown",
    column: (table, column) => columns.get(`${table}.${column}`) ?? "unknown",
    fn: () => "unknown",
  };
}

function summarize(migrations: MigrationReport[]): Record<MigrationStatus, number> {
  const summary: Record<MigrationStatus, number> = { ok: 0, missing: 0, partial: 0, unknown: 0, manual: 0, optional: 0 };
  for (const item of migrations) summary[item.status] += 1;
  return summary;
}

async function fetchOpenApi(url: string, key: string): Promise<OpenApi | null> {
  try {
    const response = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/openapi+json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const spec = await response.json() as OpenApi;
    return spec && typeof spec.paths === "object" ? spec : null;
  } catch { return null; }
}

async function bucketStatus(db: SupabaseClient): Promise<ReadinessReport["bucket"]["status"]> {
  try {
    const { data, error } = await db.storage.getBucket(IMAGE_BUCKET);
    if (error) return /not.?found/i.test(error.message) ? "missing" : "unknown";
    return data?.public ? "ok" : "private";
  } catch { return "unknown"; }
}

export async function checkSchemaReadiness(db: SupabaseClient | null, env: Record<string, string | undefined> = process.env): Promise<ReadinessReport> {
  const checkedAt = new Date().toISOString();
  if (!db) {
    const unknownLookup: Lookup = { table: () => "unknown", column: () => "unknown", fn: () => "unknown" };
    const migrations = evaluateMigrations(unknownLookup, env);
    return { checkedAt, source: "none", migrations, bucket: { name: IMAGE_BUCKET, status: "unknown" }, summary: summarize(migrations), ready: false };
  }
  const url = env.SUPABASE_URL?.trim(), key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const spec = url && key ? await fetchOpenApi(url, key) : null;
  const lookup = spec ? lookupFromOpenApi(spec) : await lookupByProbing(db);
  const migrations = evaluateMigrations(lookup, env);
  const bucket = { name: IMAGE_BUCKET, status: await bucketStatus(db) };
  const summary = summarize(migrations);
  return { checkedAt, source: spec ? "openapi" : "probe", migrations, bucket, summary, ready: summary.missing === 0 && summary.partial === 0 && summary.unknown === 0 && bucket.status === "ok" };
}

/** 표·칸·함수가 없다는 오류인지 — 이것만 '마이그레이션 필요'로 보고, 그 밖의 오류(연결·권한·제약)는 실패로 다룬다 */
export function isMissingSchemaError(error: { code?: string | null } | null | undefined): boolean {
  return ["PGRST205", "42P01", "42703", "PGRST204", "PGRST202", "42883"].includes(error?.code ?? "");
}

/** 예약 작업이 돌려줄 사유 — 오류 코드도 함께 남겨 로그에서 원인을 바로 본다 */
export function schemaFailureReason(error: { code?: string | null } | null | undefined): string {
  return `${isMissingSchemaError(error) ? "migration_required" : "query_failed"}:${error?.code ?? "unknown"}`;
}
