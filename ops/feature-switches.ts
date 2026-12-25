/*
 * 기능 스위치 한 표(운영 설정 wrangler.jsonc 의 짝 — 앱 코드가 아니라 설정 표라 ops/ 에 둔다: 앱 코드 안의 스위치 이름 읽기 규칙과 섞이지 않게) — 코드가 읽는 모든 '…_ENABLED · …_OPEN · …_OPEN_TO_ALL' 스위치가 켜졌는지, 꺼졌으면 왜인지(2026-12-08 사장님
 * "왜 운영자계정에만 열려있는게 있는거야? 지금 전부 사용자한테 다 풀어" · "막고있던 모든기능을 다 열어").
 *   on        운영 설정(wrangler.jsonc vars)에 켜 둔다 — 로그인한 모든 계정에게(문은 모두에게 열기 lib/landing/editor-preview.ts · 표 lib/access/feature-gates.ts)
 *   secret-on 운영에서 워커 비밀값으로 켠다(vars 에 같은 이름을 두면 배포가 실패) — 코드만 보고는 확인 못 함
 *   secret    켜려면 운영 비밀값이 더 필요하다(이름만 · 값은 어디에도 없다) — 비밀값이 들어오면 on 으로 옮긴다
 *   contract  바깥 계약 · 업체 · 심사가 먼저(전화 회선 · 업체 열쇠 · 구글 제한 범위 심사)
 *   worker    작업 서버 쪽 짝 설정 · 다른 작업자가 지금 고치는 로그인 흐름(금고 · 기기 브라우저)과 겹친다 — 그 일이 끝나면 다시 본다
 *   keep      손님 기능이 아니다 — 관리 · 결제 · 보안 강제 · 지우기 · 입장 제한 · 옛 기능 · 개발(그대로 둔다)
 *   owner     사장님이 일부러 끈 것 / 내용 바꾸기라 사장님이 고를 일
 *   skeleton  자리만 있고 아직 하는 일이 없다(켜도 바뀌는 것이 없음 — 붙일 업체 · 화면이 먼저)
 * 규칙 시험 scripts/feature-switches-open.test.ts — 코드에 새 스위치가 생기면 이 표에 없을 때 실패, on 인데 운영 설정이 꺼져 있으면 실패,
 * 운영 설정이 켰는데 표가 on 이 아니면 실패, on 인 스위치가 요구하는 DB 표(lib/schema-readiness.ts)는 마이그레이션 파일이 있어야 한다.
 */
export type SwitchState = "on" | "secret-on" | "secret" | "contract" | "worker" | "keep" | "owner" | "skeleton";
export type SwitchRow = { env: string; state: SwitchState; what: string; why?: string; secrets?: string[] };

export const FEATURE_SWITCHES: SwitchRow[] = [
  // 이미 켜져 있던 것
  { env: "TALK_ENABLED", state: "secret-on", what: "AI 비서 대화" },
  { env: "TALK_OPEN_TO_ALL", state: "on", what: "대화 — 로그인한 모든 계정" },
  { env: "TALK_HISTORY_ENABLED", state: "on", what: "서버 대화 기록" },
  { env: "TALK_CARDS_REST_ENABLED", state: "on", what: "대화 카드 나머지 · 연결 카드" },
  { env: "TALK_ARTIFACTS_ENABLED", state: "on", what: "결과물(보관함)" },
  { env: "TALK_MEMORY_ENABLED", state: "on", what: "대화 기억" },
  { env: "TALK_SCHEDULE_ENABLED", state: "on", what: "예약한 일" },
  { env: "TALK_SUGGEST_ENABLED", state: "on", what: "먼저 하는 제안" },
  { env: "TALK_WEB_SEARCH_ENABLED", state: "on", what: "웹 검색" },
  { env: "TALK_WEB_SEARCH_OPEN_TO_ALL", state: "on", what: "웹 검색 — 모든 계정" },
  { env: "TALK_EXTRAS_OPEN", state: "on", what: "사진 · 파일 보내기" },
  { env: "TALK_DAILY_LIMIT_ENABLED", state: "on", what: "대화 하루 한도" },
  { env: "AGENT_OPEN_TO_ALL", state: "on", what: "대신 하기(서버 브라우저) — 모든 계정" },
  { env: "AGENT_SCHEDULE_OPEN_TO_ALL", state: "on", what: "예약 실행의 서버 브라우저 — 모든 계정" },
  { env: "OPEN_ALL_TO_SIGNED_IN", state: "on", what: "운영자에게만 보이던 문을 모든 계정에게" },
  { env: "HOMEPAGE_AI_LIMIT_OPEN", state: "on", what: "홈페이지 AI(글 채우기 · 시안 · 사진) 계정 하루 한도를 로그인한 계정에게도 운영자 값으로(2026-12-24 사장님 \"한도풀어\" — 예시 사업 홈페이지를 다 만들면 끈다 · 켜 둔 동안 손님 계정도 같은 값 · 하루 전체 합계(글 150 · 시안 60 · 사진 150)에서 멈춘다)" },
  { env: "DEVICE_BROWSER_ENABLED", state: "on", what: "폰 안 브라우저" },
  { env: "PEOPLE_IDEAS_ENABLED", state: "on", what: "직원 연결 아이디어 시안" },
  { env: "INTRO_SITE_ENABLED", state: "on", what: "앱 소개 첫 화면" },
  { env: "INTRO_SITE_OPEN_TO_ALL", state: "on", what: "앱 소개 첫 화면 — 모두" },
  { env: "PLAN_ACCOUNT_LINKING_ENABLED", state: "on", what: "로그인 때 손님 사업 옮기기" },
  { env: "PAYMENTS_ENABLED", state: "on", what: "결제" },
  { env: "CUSTOMER_SMS_ENABLED", state: "on", what: "사장님 문자 알림" },
  // 2026-12-08 새로 켬 — DB 표는 운영에 이미 있음(supabase migration list 로 확인), 새 비밀값 없음
  { env: "TALK_EVENTS_ENABLED", state: "on", what: "실시간 통로(다른 기기 · 끊긴 답 바로 받기)" },
  { env: "TALK_SEQ_ENABLED", state: "on", what: "같은 말 두 번 막기 · 이어 받기 · 되감기 번호" },
  { env: "TALK_HANDOFF_ENABLED", state: "on", what: "이름 붙은 큰 일(계획 · 진행 기록 · 결과)" },
  { env: "TALK_ROOM_MUTE_ENABLED", state: "on", what: "사업(대화)별 알림 끄기" },
  { env: "TALK_WAIT_ENABLED", state: "on", what: "기다렸다 깨어나 잇기(조건 지켜보기 · 정한 시각)" },
  { env: "AGENT_CONNECTION_SETTINGS_ENABLED", state: "on", what: "연결별 권한 · 공유(알아서 · 묻기 · 끄기)" },
  { env: "APP_PREFS_ENABLED", state: "on", what: "앱 설정(탭 순서 · 안내 · 대화방 · 문제 신고)" },
  { env: "CHARACTER_ENABLED", state: "on", what: "AI 캐릭터(이름 · 모양 · 색)" },
  { env: "PLAY_STATS_ENABLED", state: "on", what: "놀이 기록(레벨 · XP · 젤리)" },
  { env: "PEOPLE_FRIENDS_ENABLED", state: "on", what: "친구(사람 탭) · 사람별 공개 범위 · 막기" },
  { env: "OPEN_BUSINESSES_ENABLED", state: "owner", what: "사업 구경 › 사람들(사업 올리기 · 가져와서 고치기 · 고칠 점)", why: "새 표 셋(20261225120000_open_businesses.sql)을 운영 DB 에 적용한 뒤 켠다 — 사장님 OK 먼저. 켤 때 이용약관 · 개인정보 안내에 공개 글 한 줄이 필요하다" },
  { env: "I18N_ENABLED", state: "on", what: "화면 언어 고르기(5개 언어)" },
  { env: "APP_LOCK_ENABLED", state: "on", what: "앱 잠금(기기 잠금으로 열기 — 서버에 가는 것 없음)" },
  { env: "MCP_CONNECT_ENABLED", state: "on", what: "앱 · 서비스 연결(MCP) — 연결 열쇠 비밀값(CONNECT_VAULT_KEY)이 없으면 코드가 그대로 꺼 둔다" },
  { env: "INTEGRATIONS_CONNECT_ENABLED", state: "on", what: "문자 · 알림톡 · 전자서명 열쇠 연결(나 › 앱 · 서비스 연결) — 연결 열쇠(CONNECT_VAULT_KEY)가 없으면 코드가 그대로 꺼 둔다" },
  { env: "INTEGRATIONS_SEND_ENABLED", state: "owner", what: "대화에서 문자 · 알림톡 · 서명 요청 보내기(send_text · request_signature)", why: "개인정보 처리방침의 문자 한 줄은 넣었다(2026-12-09, 사장님 OK). 실제 업체 열쇠로 한 번 보내 본 다음 켠다(알리고는 중계 서버 v5 배포 · customerKeyEnabled 뒤)" },
  { env: "APPLY_REQUEST_ENABLED", state: "on", what: "신청 — 대화에서 사무실 계약 신청 · 세무사 상담 신청 카드 → 앱 안 신청서 → 운영자에게 문자 · 메일 · 관리자 신청 목록(/admin/apply — lib/apply) — 2026-12-09 사장님 \"응 흐름켜\"(처리방침 줄 · 운영 표 적용 뒤 켬)" },
  { env: "SIGN_LINK_ENABLED", state: "on", what: "자체 서명 링크(업체 · 열쇠 없이 대화에서 서명 요청 → /sign/<토큰> 공개 화면 → 서명본을 모음함에 — lib/sign-link) — 2026-12-09 사장님 OK(처리방침 줄 · 운영 표 적용 뒤 켬)" },
  { env: "STAFF_LEARN_ENABLED", state: "on", what: "업무 가르치기(보여 주며 가르치기 — AI 0번)" },
  // 비밀값이 더 필요
  { env: "PUSH_ENABLED", state: "secret", what: "앱 알림(아이폰 · 안드로이드)", secrets: ["APNS_AUTH_KEY", "APNS_KEY_ID", "APNS_TEAM_ID", "FCM_SERVICE_ACCOUNT"] },
  { env: "HOMEPAGE_AI_PHOTOS_ENABLED", state: "secret", what: "홈페이지 사진 · 로고를 그림 AI(구글 Gemini 그림 모델)로 만들기 — 글 채우기 뒤에 사진을 만들어 넣는다(만드는 길 app/api/projects/[projectId]/landing/ai-photos · 화면 app/plan/homepage). '1' 은 모두에게 · 'operators' 는 운영자 계정(lib/landing/editor-preview.ts isEditorPreviewAccount)에게만 켠다(운영자가 아닌 계정에게는 꺼진 것과 같다 — 길은 404, 동의도 묻지 않는다) · 그 밖의 값은 꺼짐. 꺼져 있으면 손님에게 달라지는 것이 없다", why: "처리방침에 구글을 받는 곳으로 넣은 뒤에 켠다(AI 국외 이전 받는 곳 표 · 동의 문구는 사장님 결정 — lib/platform-legal/domain.ts)", secrets: ["GEMINI_API_KEY"] },
  { env: "WEB_PUSH_ENABLED", state: "secret", what: "웹 알림", secrets: ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"] },
  { env: "PUSH_ROOM_FIELDS_ENABLED", state: "secret", what: "알림의 대화방 칸(앱 알림이 켜져야 의미)", secrets: ["APNS_AUTH_KEY", "FCM_SERVICE_ACCOUNT"] },
  { env: "ACCOUNT_SECURITY_ENABLED", state: "secret", what: "계정 보호(전화 확인 · 인증 앱 · 나라)", secrets: ["ACCOUNT_SECURITY_KEY", "ACCOUNT_SMS_PROVIDER", "ACCOUNT_SMS_API_KEY", "ACCOUNT_SMS_SENDER"] },
  { env: "VAULT_INFO_ENABLED", state: "secret", what: "금고의 주소 · 전화 · 카드 이름표", secrets: ["PROFILE_VAULT_KEY"] },
  { env: "TALK_VOICE_ENABLED", state: "secret", what: "음성 대화 · 받아쓰기", secrets: ["음성 업체 세 자리(전송 · 받아쓰기 · 말소리)의 열쇠"] },
  { env: "BUSINESS_CHECK_ENABLED", state: "secret", what: "사업자 확인(국세청 사업자등록 진위 · 상태 조회 — 대화 도구 check_business_number)", secrets: ["DATA_GO_KR_SERVICE_KEY(공공데이터포털 '국세청 사업자등록정보 진위확인 및 상태조회' 활용 신청 — 자동 승인 · 무료)"] },
  { env: "STARTUP_INFO_ENABLED", state: "secret", what: "찾아보기의 세 번째 보기 '창업 정보' — 정부 창업 지원사업 공고 목록(K-Startup · 기업마당 공개 API를 서버가 받아 6시간 메모리에 둔다 — lib/startup-info · 길 app/api/explore/startup-info). 꺼져 있으면 탭이 없고 찾아보기가 예전과 같다", why: "공공 API 열쇠가 들어오고, 실제 응답으로 칸 이름 · 링크를 한 번 확인한 뒤에 켠다(지금은 공식 문서 기준 — 실제 응답 미확인)", secrets: ["DATA_GO_KR_SERVICE_KEY(공공데이터포털 '창업진흥원_K-Startup 조회서비스' 활용 신청 — 사업자 확인과 같은 열쇠 이름)", "BIZINFO_API_KEY(기업마당 bizinfo.go.kr 정책정보 개방 API 인증키) — 둘 중 하나만 있어도 켜지고, 있는 출처만 부른다"] },
  { env: "TALK_VOICE_CALL_ENABLED", state: "secret", what: "음성 대화 화면(음성 스위치와 짝)", secrets: ["음성 업체 열쇠"] },
  // 바깥 계약 · 심사
  { env: "TALK_PHONE_ENABLED", state: "contract", what: "AI 전화 걸기", why: "02 번호 SIP 회선 계약 · 통화 녹취 고지 먼저" },
  { env: "INSTAGRAM_PUBLISH_ENABLED", state: "contract", what: "인스타그램에 대신 올리기(내 채널 — 연결 · 바로 올리기 · 예약)", why: "Meta 개발자 앱(Instagram 앱 ID · 시크릿) + 손님 계정은 Meta 앱 심사 + 처리방침의 국외 이전(Meta) 줄 먼저", secrets: ["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET"] },
  { env: "STAFF_MAP_ENABLED", state: "contract", what: "일 지도(구글 드라이브 · 메일 읽기)", why: "구글 OAuth 클라이언트 비밀값 + 제한 범위 앱 확인 · 보안 평가" },
  { env: "TALK_BUILTIN_TOOLS_ENABLED", state: "contract", what: "날씨 · 길찾기 · X 검색 · 주차장 도구", why: "업체 가입 · 열쇠가 아직 없음(켜도 도구가 비어 있다)" },
  // 작업 서버 짝 · 다른 작업자가 고치는 로그인 흐름
  { env: "AGENT_VAULT_LOGIN_ENABLED", state: "secret", what: "금고형 로그인(대화 안 아이디 · 비밀번호 카드 — 연결하기 · 맡긴 일)", secrets: ["AGENT_VAULT_TRANSIT_PUBLIC_KEY(사이트 — 공개키)", "AGENT_VAULT_TRANSIT_KEY(작업 서버 — 개인키)", "작업 서버 .env 의 AGENT_VAULT_LOGIN_ENABLED=1"], why: "상자 열쇠 한 쌍(scripts/agent-vault-transit-keygen.mts)이 사이트 · 작업 서버에 있어야 카드 값이 열린다 — 없이 켜면 카드의 [로그인]이 '지금은 저장할 수 없어요'로 막힌다" },
  { env: "AGENT_VAULT_ACCESS_ENABLED", state: "worker", what: "서버 금고 접근 허락", why: "켜면 손님이 허락(1~30일)을 켜기 전까지 작업 서버가 금고를 못 연다 — 대화 안 로그인 카드에는 필요 없고, 허락 화면 · 작업 서버 짝을 함께 열 때 켠다" },
  { env: "AGENT_VAULT_LOG_ENABLED", state: "worker", what: "금고 사용 기록", why: "작업 서버도 같이 켜야 하고(켠 쪽만 기록) 로그인 흐름 작업과 겹침" },
  { env: "PHONE_VAULT_ENABLED", state: "worker", what: "휴대폰 금고 열쇠", why: "앱 쪽 부품 · 로그인 흐름 작업과 겹침" },
  { env: "AGENT_QUEUE_ENABLED", state: "worker", what: "작업 서버 바쁠 때 줄 서기", why: "작업 서버가 세우기 상태(establishment)를 돌려주는 판이어야 함" },
  { env: "CS_REPLY_ENABLED", state: "owner", what: "손님 문의 AI 답 초안(문의를 열면 홈페이지 내용으로 답 초안 · 보내기는 사장님 휴대폰 문자 · 메일 — lib/cs-reply)", why: "오늘창업 처리방침 · 약관에 AI 답 초안의 재위탁 · 국외 이전 줄을 넣는 PR(사장님 \"병합해\")과 함께 켠다 — 손님 홈페이지 처리방침 줄과 문의 양식 안내는 이 PR 에 이미 있다" },
  { env: "CS_TALKTALK_ENABLED", state: "owner", what: "네이버 톡톡 문의 받기(톡톡 손님 말을 손님 문의에 모으고 여기서 답 · AI 답 초안은 CS_REPLY_ENABLED 와 홈페이지별 켬을 따름 — lib/cs-talktalk)", why: "CS_REPLY_ENABLED 와 같은 처리방침 · 약관 PR(사장님 \"병합해\")과 운영 DB 표(20261220060000_cs_talktalk.sql)를 갖춘 뒤 켠다 — 톡톡 손님에게 가는 AI 안내 글이 그 처리방침 줄을 가리킨다" },
  { env: "CS_KAKAO_ENABLED", state: "owner", what: "카카오톡 채널 문의 받기(채널 챗봇 스킬로 손님 말을 손님 문의에 모으고 여기서 답 — 보내기는 카카오 Event API 1건 15원 · AI 답 초안은 손님이 [14세 이상 · AI 동의]를 누른 대화만 — lib/cs-kakao)", why: "CS_REPLY_ENABLED 와 같은 처리방침 · 약관 PR(사장님 \"병합해\")과 운영 DB 표(20261220090000_cs_kakao.sql)를 갖춘 뒤 켠다 — 카카오 손님에게 가는 AI 안내 글이 그 처리방침 줄을 가리킨다" },
  { env: "INSTAGRAM_BROWSER_POST_ENABLED", state: "on", what: "인스타그램에 대신 올리기 · 예약 — 브라우저 제어 길(내 채널 · 손님은 로그인만)", why: "2026-12-19 켬 — 작업 서버 새 판 · 작업 서버 설정 AGENT_POST_FILE_HOSTS · DB 표 instagram_browser_posts 를 갖춘 뒤. 실제 계정으로 올려 보는 시험은 운영에서만 할 수 있어 켜고 바로 한다(사장님 2026-12-19: \"병합하고 실제 계정으로 올려봐\") — 시험이 안 되면 이 줄과 wrangler.jsonc 의 값을 같이 되돌린다" },
  { env: "AGENT_REQUEST_CARD_ENABLED", state: "worker", what: "승인 카드 자료 넓히기", why: "작업 서버와 짝 · 로그인 카드 작업과 겹침" },
  // 손님 기능이 아님
  { env: "ACCOUNT_PROTECTION_ENABLED", state: "keep", what: "2단계 인증(설정 + 운영자 강제)", why: "켜면 운영자 계정에 2단계 인증이 강제된다 — 보안 강제라 사장님이 따로" },
  { env: "ENTRY_GATE_ENABLED", state: "keep", what: "입장 제한(초대 코드)", why: "켜면 오히려 막는다" },
  { env: "ERASE_ROWS_ENABLED", state: "keep", what: "지우기 선택지", why: "되돌릴 수 없는 지우기" },
  { env: "RETENTION_PURGE_ENABLED", state: "keep", what: "오래된 기록 청소", why: "되돌릴 수 없는 지우기 · 처리방침 보유 기간과 같이 바꿈" },
  { env: "TALK_MORNING_BRIEF_ENABLED", state: "owner", what: "아침 챙김(매일 아침 8시 — 확인을 기다리는 예약 · 세금 마감 · 처리 전 문의 · 못 끝낸 예약 · 공개 전 홈페이지를 대화에 한 번 남기고 알림 · AI 를 부르지 않는다 — lib/brief)", why: "새 기능 — 켜면 로그인한 모든 계정에 아침마다 알림 · 메일이 간다. 사장님 계정으로 먼저 받아 보고 켤지 정한다(2026-12-22)" },
  { env: "PLAN_QUARANTINE_ENABLED", state: "keep", what: "옛 사업 격리", why: "운영 DB 에 표가 없음 · 손님 기능 아님" },
  { env: "OPERATING_AI_ENABLED", state: "keep", what: "옛 계획서 운영 분석 AI", why: "계획서(유료) 쪽 돈 드는 AI · 스테이징 안전 검사 대상" },
  { env: "PROPOSAL_AI_ENABLED", state: "keep", what: "옛 PPT 제안서 AI", why: "제안서 화면 자체가 닫혀 있음(lib/launch-scope.ts) · 돈 드는 AI" },
  // 사장님이 고를 일
  { env: "SOCIAL_ENABLED", state: "owner", what: "친구 · 프로필(내 설정 — 남에게 보이는 프로필 · 전화번호로 찾기 · 연락처 맞추기 · 낯선 사람과 AI 대화)", why: "사람 탭 친구(PEOPLE_FRIENDS)와 겹치는 두 번째 친구 체계이고 남에게 보이는 프로필 · 전화번호 찾기가 묶여 있다 — 하나로 고를 일" },
  { env: "EXPLORE_REFERENCE_BOARD", state: "owner", what: "둘러보기를 참고 앱 판으로 바꾸기", why: "기능이 아니라 둘러보기 내용 바꾸기(지금 판 ↔ 참고 판)" },
  // 자리만
  { env: "PEOPLE_AGENT_CHAT_ENABLED", state: "skeleton", what: "남의 AI 와 대화", why: "자리(자료 꼴 · 문)만 — 대화 길이 아직 없음" },
];

/** 코드에 따옴표로 있지만 스위치가 아닌 이름(오류 번호) */
export const NOT_SWITCHES = ["AGENT_NOT_OPEN", "TALK_NOT_OPEN", "NOT_ENABLED"] as const;

/*
 * 운영자만 남기는 문의 까닭 — lib/access/feature-gates.ts 에서 operator 가 0 이 아닌 파일은 모두 여기 있어야 한다(관리 · 결제 · 보안 · 한도 · 입장 · 미리보기).
 * 손님 기능의 문이 operator 로 새로 생기면 이 목록에 없어 시험이 실패한다.
 */
export type KeepWhy = "관리" | "결제" | "보안" | "한도" | "입장" | "미리보기";
export const OPERATOR_ONLY: Record<string, KeepWhy> = {
  "lib/landing/editor-preview.ts": "관리",
  "lib/open/open-server.ts": "관리",
  "lib/talk/service.ts": "한도",
  "app/api/talk/route.ts": "한도",
  "lib/play/api.ts": "한도",
  "app/plan/my/page.tsx": "한도",
  "lib/agent/remote/service.ts": "한도",
  "lib/agent/remote/server.ts": "한도",
  "lib/agent/vault-access-server.ts": "한도",
  "lib/agent/vault-phone/server.ts": "한도",
  "app/api/account/erase-options/route.ts": "보안",
  "app/api/entry/route.ts": "입장",
  "app/api/uploads/route.ts": "결제",
  "app/page.tsx": "미리보기",
  "app/plan/my/protection/page.tsx": "보안",
  "app/plan/my/protection/devices/page.tsx": "보안",
  "app/plan/my/protection/two-factor/page.tsx": "보안",
  "lib/account-auth.ts": "보안",
  "lib/account-protection-server.ts": "보안",
  "middleware.ts": "보안",
  "lib/payments/iap-orders.ts": "결제",
  "lib/plan-builder/access.ts": "결제",
  "lib/project-ai-access.ts": "결제",
  "lib/push/notice-routes.ts": "관리",
  // HOMEPAGE_AI_PHOTOS_ENABLED="operators" — 구글 그림 API(돈)를 손님 모두에게 켜기 전에 운영자 계정만 실제 결과로 확인한다(2026-12-18 사장님)
  "lib/landing/ai-photos-config.ts": "미리보기",
  "lib/landing/design-look-config.ts": "미리보기",
  "lib/landing/homepage-ai-limits.ts": "한도",
};
