/*
 * AI 국외 이전 동의 — 어느 길이 AI 를 부르는가(한 표). 서버 문지기(middleware.ts → lib/consent/ai-consent-gate.ts)와
 * 화면의 요청 붙잡기(lib/consent/ai-consent-client.ts)가 같은 표를 본다. 아무것도 가져오지 않는다(엣지 · 브라우저 · 시험에서 그대로 돈다).
 *
 * 새 API 길이 AI(lib/llm · 작업 흐름 · 서버 브라우저 작업)에 닿으면 여기 '막는 길'에 넣거나 '막지 않는 길'에 까닭을 적는다.
 * 안 적으면 규칙 시험(scripts/ai-transfer-consent.test.ts)이 가져오기 그래프를 따라가 찾아내고 PR 을 막는다.
 */

/** 동의 문구 버전 — 카드 문구(lib/platform-legal/domain.ts 의 aiTransferNotice)를 바꾸면 올린다. 올리면 모두에게 다시 묻는다 */
/* 2026-12-28: 요약 칸 이름만 앱에서 쓰는 말로(이전받는 자 · 이전 항목 · 이용 목적 · 보유 기간) — 받는 곳 · 항목 · 기간은 그대로다. 동의 글이 달라졌으므로 모두에게 한 번 다시 묻는다 */
/* 2026-12-07: 항목에 사진 · 파일 · 웹 검색어 · 휴대폰 안 브라우저 화면 글, 목적에 웹 검색 · 예약한 일 · 기억 정리를 더했다 — 모두에게 다시 묻는다 */
export const AI_CONSENT_VERSION = "2026-12-28";
export const AI_CONSENT_COOKIE = "oneul_ai_consent";
export const AI_CONSENT_REQUIRED_CODE = "AI_CONSENT_REQUIRED";
export const AI_CONSENT_DECLINED_CODE = "AI_CONSENT_DECLINED";
/** 동의가 없어 보내지 않았다는 답인가 — 화면은 이때 쓴 말을 입력창으로 돌려놓는다(쓴 말 보존) */
export const consentRefused = (code: unknown) => code === AI_CONSENT_REQUIRED_CODE || code === AI_CONSENT_DECLINED_CODE;
export const AI_CONSENT_MESSAGES = {
  required: "AI 사용에 동의해야 이 기능을 쓸 수 있어요. 동의하기 전에는 아무것도 AI에 보내지 않아요.",
  declined: "AI에 동의하지 않아 이 기능은 쉬어요. 직접 쓰고 고치는 것은 그대로 할 수 있고, 동의는 내 설정에서 언제든 할 수 있어요.",
} as const;

/**
 * 동의를 화면에 들어올 때 받는 화면(2026-12-06 사장님: "채팅 중에 뜨니까 이상해 — 애초에 가입할 때 동의하게 해").
 * 로그인한 계정이 이 화면에 들어왔는데 동의 기록이 없으면 그때 한 번 묻는다(가입 양식에서 동의했으면 묻지 않는다).
 * 이 화면에서는 말을 보낸 뒤에 동의 창이 끼어들지 않는다 — 화면 쪽 붙잡기(lib/consent/ai-consent-client.ts)의 enter · leave.
 *   /plan(가입 · 로그인 직후 첫 화면) · 대화 화면 셋. 뒤에 다른 주소가 붙는 /plan/* 은 맨 앞 줄에 걸리지 않는다
 */
export const AI_CONSENT_ENTRY_SCREENS = ["/plan", "/plan/talk", "/plan/studio", "/plan/chat"] as const;
export function aiConsentEntryScreen(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return AI_CONSENT_ENTRY_SCREENS.some((screen) => screen === "/plan" ? path === screen : path === screen || path.startsWith(`${screen}/`));
}

type Method = "POST" | "PUT" | "PATCH" | "DELETE" | "GET";
export type AiRoute = { path: string; methods: readonly Method[]; what: string; /** 같은 길의 다른 메서드 중 AI 를 안 부르는 것(GET 은 적지 않아도 읽기로 본다) */ plain?: Partial<Record<Method, string>> };
export type AiExempt = { path: string; why: string };

/** 막는 길 — 동의 기록이 없으면 서버가 AI 를 부르지 않고 403 AI_CONSENT_REQUIRED 로 답한다 */
export const AI_CONSENT_ROUTES: readonly AiRoute[] = [
  { path: "/api/talk", methods: ["POST"], what: "자율 채팅 한 마디" },
  { path: "/api/talk/memory-archive", methods: ["POST"], what: "자율 채팅 기억 정리(대화 한 덩어리 → 기억 하나)" },
  { path: "/api/talk/call", methods: ["POST"], what: "전화 대행(업체의 AI 가 상대와 통화)" },
  { path: "/api/talk/voice", methods: ["POST"], what: "음성 대화 시작 · 끝(말은 /api/talk 로)" },
  { path: "/api/talk/offers", methods: ["POST"], what: "먼저 하는 제안 만들기(하루 한 번 AI)", plain: { DELETE: "지난 제안 기록 지우기 — AI 없음" } },
  { path: "/api/plan/chat", methods: ["POST"], what: "사업 기획 대화" },
  { path: "/api/plan/chat/comment", methods: ["POST"], what: "대화 보조(첫 설명 의견)" },
  { path: "/api/plan/chat/read", methods: ["POST"], what: "첫 문장 읽기" },
  { path: "/api/plan/chat/reply-suggestion", methods: ["POST"], what: "답변 추천" },
  { path: "/api/plan/chat/suggestions", methods: ["POST"], what: "보기 추천" },
  { path: "/api/plan/chat/understand", methods: ["POST"], what: "말 알아듣기" },
  { path: "/api/plan/questions/next", methods: ["POST"], what: "다음 질문" },
  { path: "/api/plan/suggest", methods: ["POST"], what: "제안" },
  { path: "/api/plan/analyze", methods: ["POST"], what: "분석" },
  { path: "/api/plan/review", methods: ["POST"], what: "검토" },
  { path: "/api/plan/generate", methods: ["POST"], what: "계획서 작성" },
  { path: "/api/plan/queue", methods: ["POST"], what: "계획서 항목 작성 대기열(작업 흐름)" },
  { path: "/api/plan/deck", methods: ["POST"], what: "발표 자료" },
  { path: "/api/plan/proposal", methods: ["POST"], what: "제안서" },
  { path: "/api/plan/operations", methods: ["POST"], what: "운영 자료" },
  { path: "/api/plan/operations/analysis", methods: ["POST"], what: "운영 분석" },
  { path: "/api/plan/marketing-kit", methods: ["POST"], what: "마케팅 자료" },
  { path: "/api/plan/market-research", methods: ["POST"], what: "시장 조사" },
  { path: "/api/plan/artifact-updates", methods: ["POST"], what: "결과물 갱신" },
  { path: "/api/consult", methods: ["POST"], what: "상담", plain: { DELETE: "상담 기록 지우기 — AI 없음" } },
  { path: "/api/support/assistant", methods: ["POST"], what: "고객센터 AI 도우미" },
  { path: "/api/delivery/deck", methods: ["POST"], what: "발표 자료 만들기" },
  { path: "/api/presentations/assist", methods: ["POST"], what: "발표 자료 다듬기" },
  { path: "/api/opportunities/discover", methods: ["POST"], what: "사업 기회 찾기" },
  { path: "/api/opportunities/direct-plan", methods: ["POST"], what: "바로 계획" },
  { path: "/api/brand/logo", methods: ["POST"], what: "로고 그림 만들기" },
  { path: "/api/people/work-map/scan", methods: ["POST"], what: "일 지도 훑기(직원 연결 1단계 — 묶음마다 대표 자료 앞부분을 가린 뒤 AI 가 분류)" },
  { path: "/api/agent/runs", methods: ["POST"], what: "서버 브라우저 대행 시작" },
  { path: "/api/agent/runs/[id]/answer", methods: ["POST"], what: "대행 중 승인 요청에 답하기" },
  { path: "/api/instagram/posts", methods: ["POST"], what: "인스타그램에 대신 올리기 · 예약(브라우저 제어 길 — 서버 브라우저 대행 시작)" },
  { path: "/api/channel/adapt", methods: ["POST"], what: "내 채널 글을 곳마다 맞춰 쓰기" },
  { path: "/api/projects/[projectId]/business-plan", methods: ["POST"], what: "사업계획서" },
  { path: "/api/projects/[projectId]/documents/assist", methods: ["POST"], what: "문서 도우미" },
  { path: "/api/projects/[projectId]/draft-package", methods: ["POST"], what: "초안 묶음" },
  { path: "/api/projects/[projectId]/grants", methods: ["PUT"], what: "지원사업 문서 다듬기" },
  { path: "/api/projects/[projectId]/operations", methods: ["PUT"], what: "운영 문서 다듬기" },
  { path: "/api/projects/[projectId]/landing/ai-edit", methods: ["POST"], what: "홈페이지 AI 고치기" },
  { path: "/api/projects/[projectId]/landing/ai-fill", methods: ["POST"], what: "홈페이지 AI 채우기" },
  { path: "/api/projects/[projectId]/landing/ai-photos", methods: ["POST"], what: "홈페이지 사진 · 로고 AI 만들기(그림 AI — HOMEPAGE_AI_PHOTOS_ENABLED, 기본 꺼짐)" },
  { path: "/api/projects/[projectId]/landing/ai-drafts", methods: ["POST"], what: "홈페이지 AI 시안 셋(설계도 + 그림 AI 시안 그림 — HOMEPAGE_AI_DRAFTS, 기본 꺼짐)" },
  { path: "/api/projects/[projectId]/landing/replies", methods: ["POST", "PUT"], what: "손님 문의 AI 답 초안 쓰기 · 켜기(CS_REPLY_ENABLED, 기본 꺼짐)", plain: { DELETE: "AI 답 초안 끄기 — AI 를 부르지 않는다", PATCH: "보낸 방법만 적고 처리 완료로 표시 — AI 를 부르지 않는다" } },
  { path: "/api/projects/[projectId]/talktalk/threads/[threadId]", methods: ["POST"], what: "네이버 톡톡 문의 AI 답 초안 쓰기(CS_TALKTALK_ENABLED, 기본 꺼짐)", plain: { PUT: "사장님이 누른 글을 톡톡으로 보내기 — AI 를 부르지 않는다", PATCH: "처리 완료 표시 — AI 를 부르지 않는다" } },
  { path: "/api/projects/[projectId]/kakao/threads/[threadId]", methods: ["POST"], what: "카카오톡 채널 문의 AI 답 초안 쓰기(CS_KAKAO_ENABLED, 기본 꺼짐 — 손님이 AI 에 동의한 대화만)", plain: { PUT: "사장님이 누른 글을 카카오로 보내기 — AI 를 부르지 않는다", PATCH: "처리 완료 표시 — AI 를 부르지 않는다" } },
  { path: "/api/projects/[projectId]/market/research", methods: ["POST"], what: "시장 조사" },
  { path: "/api/projects/[projectId]/refinements/review", methods: ["POST"], what: "다듬기 검토" },
  { path: "/api/projects/[projectId]/stages/[stageIndex]/generate", methods: ["POST"], what: "단계 작성" },
  { path: "/api/projects/[projectId]/stages/[stageIndex]/jobs", methods: ["POST"], what: "단계 작성 작업" },
  { path: "/api/projects/[projectId]/stages/[stageIndex]/revise", methods: ["POST"], what: "단계 고치기" },
];

/** 막지 않는 길 — AI 모듈을 가져오기는 하지만 손님 요청으로 AI 를 부르지 않거나, 손님 입구가 아닌 길 */
export const AI_CONSENT_EXEMPT: readonly AiExempt[] = [
  { path: "/api/admin/*", why: "운영자 도구 — 손님 화면이 아니고 관리자 세션으로만 열린다" },
  { path: "/api/dev/*", why: "합성 미리보기 전용 — 운영에서는 404" },
  { path: "/api/internal/plan-section", why: "서버끼리 부르는 길 — 손님 입구(/api/plan/queue · generate)에서 이미 막는다" },
  { path: "/api/plan/generation", why: "작성 상태 읽기만(GET)" },
  { path: "/api/plan/landing/source", why: "최신 사업 정보 미리 보기(GET) — AI 를 부르지 않는다" },
  { path: "/api/agent/connections", why: "연결 목록 · 끊기 — AI 없음(같은 파일의 다른 함수가 대행을 시작할 뿐)" },
  { path: "/api/agent/connections/[id]", why: "연결 끊기 — AI 없음" },
  { path: "/api/agent/connections/[id]/permissions", why: "연결 권한(읽기 · 쓰기와 지우기 × 바로 하기 · 먼저 묻기 · 하지 않기) 읽기 · 저장 — 손님 화면만, AI 를 부르지 않는다(AI 도구가 아니다)" },
  { path: "/api/agent/sharing/connections/[source]", why: "연결 공유 단계 저장 — 손님 화면만, AI 를 부르지 않는다" },
  { path: "/api/agent/connection-settings", why: "연결 권한 · 공유 목록 읽기(GET) — AI 를 부르지 않는다" },
  { path: "/api/account/authenticator", why: "계정 2단계 인증 등록 · 확인 · 끄기(로그인 서버) — AI 를 부르지 않는다" },
  { path: "/api/account/factor-proof", why: "로그인 2단계 코드 확인 — AI 를 부르지 않는다" },
  { path: "/api/account/login-sessions", why: "로그인된 기기 목록 · 하나 끊기 — AI 를 부르지 않는다" },
  { path: "/api/account/login-sessions/revoke-others", why: "다른 기기 모두 로그아웃 — AI 를 부르지 않는다" },
  { path: "/api/agent/access-log", why: "금고 사용 기록 읽기(GET · 본인 것) — AI 를 부르지 않는다" },
  { path: "/api/agent/vault/log", why: "작업 서버 → 금고 사용 기록 한 줄(서버끼리, x-agent-key) — 손님 브라우저 요청이 아니고 AI 를 부르지 않는다" },
  { path: "/api/talk/rooms", why: "대화 목록의 알림 꺼짐(muted) 읽기(GET) — AI 를 부르지 않는다" },
  { path: "/api/talk/rooms/[id]/notifications", why: "사업(대화)별 알림 끄기 · 켜기 저장 — AI 를 부르지 않는다" },
  { path: "/api/agent/vault-access", why: "서버 금고 접근 허락(기간 · 끄기 · 켜기 — 본인 것) — AI 를 부르지 않는다" },
  { path: "/api/agent/identity", why: "본인확인 정보 금고 — AI 에 보내지 않는다" },
  { path: "/api/agent/vault-login", why: "금고형 로그인 저장 — 손님 브라우저가 잠근 상자를 작업 서버 금고로 넘길 뿐, AI 에 보내지 않는다" },
  { path: "/api/connect/mcp", why: "앱 연결(MCP) 목록 · 연결 시작(OAuth) — AI 를 부르지 않는다(도구 목록만 받아 고정본으로 저장)" },
  { path: "/api/connect/mcp/[id]", why: "앱 연결(MCP) 끊기 — 철회 · 삭제만, AI 없음" },
  { path: "/api/connect/callback", why: "OAuth 가 돌아오는 길 — 코드를 열쇠로 바꿔 봉인할 뿐 AI 없음" },
  { path: "/api/integrations", why: "문자 · 전자서명 업체 열쇠 연결 · 끊기 · 상태 — 업체의 돈 안 드는 확인 조회만, AI 를 부르지 않는다" },
  { path: "/api/talk/outbound", why: "승인 카드의 [보내기] 뒤 문자 · 서명 요청을 손님 업체 계정으로 보내기 · 서명 상태 읽기 — 서명한 표만 받고 AI 를 부르지 않는다" },
  { path: "/api/sign", why: "자체 서명 링크의 받은 사람 화면(로그인 없음) — 문서 보기 · 서명 · 거절 · 서명본 받기. 저장소와 PDF 그리기만, AI 를 부르지 않는다(lib/sign-link)" },
  { path: "/api/people/work-map/google", why: "일 지도 구글 허락 화면으로 보내기(OAuth 시작) — AI 없음(AI 는 훑기 길에서만)" },
  { path: "/api/people/work-map/google/callback", why: "일 지도 구글 허락이 돌아오는 길 — 코드를 열쇠로 바꿔 봉인 쿠키로 줄 뿐 AI 없음(AI 는 훑기 길에서만)" },
  { path: "/api/people/learn", why: "보여 주며 가르치기 목록 · 마치기 — 작업 서버가 적어 둔 기록을 코드가 초안으로 바꿀 뿐 AI 없음(원격 화면 시작은 맡긴 일 길에서 막는다)" },
  { path: "/api/people/learn/[id]", why: "가르친 초안 하나 읽기 · 지우기 — 저장된 것을 읽고 지울 뿐 AI 없음" },
  { path: "/api/people/learn/[id]/confirm", why: "가르친 초안 [이대로 쓰기] — 사람이 눌러 확정 표시만 남길 뿐 AI 없음" },
  { path: "/api/agent/session/establishment", why: "세션 세우기 상태 읽기(줄 서 있는 동안) — AI 를 부르지 않는다" },
  { path: "/api/push/devices", why: "앱 알림 기기 등록 — 기기 번호 · 토큰만 저장, AI 없음" },
  { path: "/api/push/devices/[deviceId]", why: "로그아웃 때 앱 알림 기기 등록 지우기 — AI 없음" },
  { path: "/api/push/displays", why: "앱 진행 표시 맞추기 · 갱신 토큰 등록 — AI 없음" },
  { path: "/api/agent/phone-vault", why: "휴대폰 금고 공개키 등록 · 봉인된 허락 넘기기 — AI 에 보내지 않는다" },
  { path: "/api/agent/status", why: "서버 브라우저 준비 상태 읽기" },
  { path: "/api/character", why: "AI 캐릭터 꾸미기 · 놀이 — AI 를 부르지 않는다" },
  { path: "/api/agent/runs/[id]", why: "대행 상태 읽기(GET)" },
  { path: "/api/agent/runs/[id]/stop", why: "대행 멈추기 — AI 없음" },
  { path: "/api/instagram/posts/[id]", why: "인스타그램 글 하나 읽기 · 예약 취소(저장소 · 사진 보관소만) — AI 없음" },
  { path: "/api/agent/runs/[id]/token", why: "화면 보기 열쇠 — AI 없음" },
  { path: "/api/agent/runs/[id]/event", why: "작업 서버 → 사이트 상태 알림(서버끼리, x-agent-key) — 손님 브라우저 요청이 아니라 동의 쿠키가 없고 AI 를 부르지 않는다. 막으면 작업 알림 메일이 끊긴다. 철회한 계정의 작업은 철회할 때 멈춘다" },
  { path: "/api/consent/ai", why: "동의 · 철회 자체 — AI 를 부르지 않는다(철회 때 대행 작업을 멈추려고 같은 파일의 stopAgentRun 을 가져올 뿐)" },
  { path: "/api/plan/landing", why: "계획서 홈페이지 열기(없으면 초안 만들기 — AI 없이) — 사진 만들기 줄을 낼지 정하려고 '쓸 엔진이 있는가' 판정(lib/landing/ai-photos-config.ts)과 계정의 사진 동의 기록 · 만들 자리 수만 읽는다(lib/landing/ai-photos-status.ts). AI 를 부르지 않는다(사진 만들기는 …/landing/ai-photos 가 동의를 확인한 뒤에)" },
  { path: "/api/account/consents", why: "내 계정 동의 표 읽기 · 광고 수신 바꾸기 — 홈페이지 AI 사진 줄을 낼지 정하려고 '쓸 엔진이 있는가' 판정(lib/landing/ai-photos-config.ts)만 가져온다. AI 를 부르지 않는다" },
  { path: "/api/consent/homepage-photos", why: "홈페이지 AI 사진 구글 전송 동의 읽기 · 동의 · 거절(철회) — 계정 기록만 읽고 쓴다. AI 를 부르지 않는다(사진 만들기는 …/landing/ai-photos 가 이 기록을 확인한 뒤에)" },
  { path: "/api/talk/events", why: "실시간 통로(SSE) — 이미 적힌 대화 기록의 번호 · 상태만 읽어 보낸다. AI 를 부르지 않는다" },
  { path: "/api/talk/events/authorization", why: "실시간 통로 연장 — 남은 초만 돌려준다. AI 없음" },
  { path: "/api/talk/handoffs", why: "이름 붙은 큰 일 목록 · 결과 배지 읽기(GET) — AI 를 부르지 않는다" },
  { path: "/api/entry", why: "입장 제한 — 들어갈 수 있는지 · 초대 코드 넣기(AI 를 부르지 않는다)" },
  { path: "/api/play/status", why: "놀이 요소 숫자 읽기 — AI 없음" },
  { path: "/api/play/attendance", why: "출석 보상 셈 — AI 없음" },
  { path: "/api/play/call", why: "통화 통계 셈(초만) — AI 없음" },
  { path: "/api/account/erase-options", why: "내 설정 '지우기' 줄을 보일지 읽기 — AI 를 부르지 않는다(lib/prefs/erase-rows.ts)" },
  { path: "/api/talk/history", why: "대화 기록 받기 · 기기에만 있던 말 올리기(서버 저장소 — AI 를 부르지 않는다). AI 로 가는 말은 /api/talk 에서 동의를 먼저 거친다" },
  { path: "/api/talk/documents", why: "서류 묶음(zip) 내려받기(GET) — AI 를 부르지 않는다" },
  { path: "/api/talk/calls", why: "음성 단추 · 전화 대행을 보일지 읽기(GET · 세 값) — AI 를 부르지 않는다" },
  { path: "/api/talk/status", why: "대화 입구를 보일지 읽기(GET · 두 값) — AI 를 부르지 않는다" },
  { path: "/api/talk/memories", why: "기억 목록 · 날짜별 개수 읽기(GET — 서버 저장소, AI 를 부르지 않는다). 기억을 만드는 AI 는 /api/talk 안에서 동의를 먼저 거친다" },
  { path: "/api/talk/memories/[path]", why: "기억 하나 보기 · 고치기 · 지우기(손님이 직접 — 서버 저장소, AI 를 부르지 않는다)" },
  { path: "/api/talk/actions", why: "예약 확정 · 멈춤 · 지우기 · 제안 받기 · 거절(저장소만 — AI 를 부르지 않는다). 예약 실행의 AI 는 5분 예약 실행(서버끼리)이 확정한 예약만 부른다" },
  { path: "/api/app-prefs", why: "앱 설정(언어 · 탭 · 안내 · 대화방 · 신고 · 복사 · 공유) — AI 를 부르지 않는다" },
  { path: "/api/app-prefs/share-card", why: "공유 그림 카드 만들기(GET) — AI 를 부르지 않는다" },
  { path: "/api/talk/screen-data", why: "예약 목록 · 실행 기록 · 알림 설정 · 오늘 제안 읽기(GET) — AI 를 부르지 않는다(제안 만들기는 POST /api/talk/offers)" },
  { path: "/api/talk/offers/impressions", why: "제안이 보였다고 세기 — AI 를 부르지 않는다" },
  { path: "/api/talk/notification-settings", why: "알림 설정('에이전트가 스스로 한 일') 저장 — AI 를 부르지 않는다" },
  { path: "/api/talk/waits", why: "기다리는 일 목록 · 알림 줄 읽기(GET) · 그만두기 하나(POST — 저장소만). AI 를 부르지 않는다(확인은 5분 실행이 화면 · 메일을 읽어 코드가 견준다 — AI 없음)" },
  { path: "/api/push/devices", why: "알림 받을 기기(웹 푸시) 등록 · 지우기 — AI 를 부르지 않는다" },
  { path: "/api/account-security", why: "계정 보호(전화 확인 · 인증 앱 · 기기 · 나라 · 초기화) — AI 를 부르지 않는다" },
  { path: "/api/account-security/phone-sign-in", why: "전화번호 로그인(로그인 전) — AI 를 부르지 않는다" },
  { path: "/api/artifacts", why: "보관함 결과물 목록 읽기(GET) — AI 를 부르지 않는다. 결과물을 만드는 AI 는 /api/talk 에서 동의를 먼저 거친다" },
  { path: "/api/artifacts/[id]", why: "결과물 한 개 · 판 읽기(GET) · 이름 바꾸기 · 탭에서 빼기(PATCH) · 지우기(DELETE) — AI 를 부르지 않는다" },
  { path: "/api/artifacts/[id]/file", why: "문서 파일 · 그림 받기(GET) — 저장된 내용으로 파일만 그린다, AI 를 부르지 않는다" },
  { path: "/api/social", why: "친구 · 프로필 · 초대 — AI 를 부르지 않는다" },
  { path: "/api/artifacts/[id]/state", why: "미니앱 저장 칸 읽기 · 쓰기 — AI 를 부르지 않는다" },
  { path: "/api/artifacts/captures", why: "화면 캡처를 보관함에 넣기(POST) — 그림만 저장한다, AI 를 부르지 않는다" },
  { path: "/api/talk/search", why: "대화 찾기(POST) — 로그인한 계정의 서버 대화 기록에서 글자를 찾는다(저장소만). AI 를 부르지 않는다" },
  { path: "/api/talk/notices", why: "다른 화면 결과 알림(GET) — 서버가 적은 예약한 일 결과 줄이 왔는지 읽는다(저장소만). AI 를 부르지 않는다" },
  { path: "/api/talk/link-preview", why: "링크 미리보기(GET) — 말 안 주소 하나의 제목 · 대표 그림 주소만 읽는다(사설 · 내부 주소 막기). AI 를 부르지 않는다" },
  { path: "/api/vault-info", why: "금고 주소 · 전화번호 · 카드 이름표 넣기 · 지우기 — AI 를 부르지 않는다" },
  { path: "/api/push/web-read", why: "(웹) 작업 화면을 열었다 · 내용 숨김 — 다른 기기 알림 닫기, AI 를 부르지 않는다" },
  { path: "/api/push/dismiss", why: "밀어 지운 알림 기억(48시간) — AI 를 부르지 않는다" },
  { path: "/api/push/announce", why: "운영자 공지 · 광고 알림(운영자만) — AI 를 부르지 않는다" },
  { path: "/api/agent/runs/active", why: "진행 중 작업 목록(알림 맞추기) — AI 를 부르지 않는다" },
];

const patternCache = new Map<string, RegExp>();
export function routePattern(path: string): RegExp {
  let re = patternCache.get(path);
  if (!re) {
    const body = path.split("/").map((part) => part === "*" ? ".+" : /^\[.+\]$/.test(part) ? "[^/]+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("/");
    re = new RegExp(`^${body}/?$`);
    patternCache.set(path, re);
  }
  return re;
}

/** 이 요청이 AI 를 부르는 길인가 — 맞으면 그 줄을 돌려준다 */
export function aiConsentRoute(pathname: string, method: string): AiRoute | null {
  const verb = method.toUpperCase();
  for (const route of AI_CONSENT_ROUTES) if ((route.methods as readonly string[]).includes(verb) && routePattern(route.path).test(pathname)) return route;
  return null;
}
