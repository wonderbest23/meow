/*
 * 운영자 문 목록 — 모두에게 열기(OPEN_ALL_TO_SIGNED_IN, lib/landing/editor-preview.ts — 코드 기본 켜짐)가 무엇을 열고 무엇을 남기는지 한 표(2026-12-06 사장님 "그냥 다 열어, 어차피 손님 없다" ·
 * "운영자 손님을 왜 나누냐고 그냥 오픈하라고").
 *   open  (가) 보이기 · 쓰기 · 하루 한도 문 — 스위치가 켜지면(기본) 로그인한 모든 계정에게 열린다. 그 파일의 판단은 seesOperatorFeatures · gate.sees · agentAccess(…) · openAllToSignedIn( 로 쓴다.
 *   keep  (나) 돈 · 관리 · 보안 · 미리보기 — 스위치와 상관없이 진짜 운영자만. 그 파일의 판단은 isEditorPreviewAccount · agentDeps.isOperator(…) · gate.operator 로 쓴다.
 *         하루 한도를 정하려고 진짜 운영자 값(gate.operator · agentAccess(…, "limit"))을 넘기는 곳도 operator 로 세지만, 값은 계정 한도 표(lib/account-limits.ts)가 스위치를 보고 하나로 정한다.
 * 문을 세는 낱말(규칙 시험 scripts/open-all-signed-in.test.ts 가 lib · app · components 의 모든 .ts/.tsx 에서 센다 — 주석 · import 줄은 빼고):
 *   see       seesOperatorFeatures · seesOperatorFeaturesByEmail · .sees · openAllToSignedIn( · agentAccess( "limit" 이 아닌 것
 *   operator  isEditorPreviewAccount( · agentDeps.isOperator( · gate.operator · checked.operator · agentAccess( … "limit")
 *   wired     deps.isOperator( — 넘겨받은 판단을 쓰는 서비스. 넘겨주는 쪽(wiredBy)이 무엇을 넘기는지 시험이 본다:
 *             넘겨받은 값으로만 여닫는 서비스(see 0) ← seesOperatorFeaturesByEmail · 문 안에서 스위치를 보는 곳(대화 문 · 대행 문) ← 진짜 운영자
 * 표에 없는 파일에 이 낱말이 생기거나 수가 달라지면 시험이 실패한다 — 새 문은 여기에 (가)인지 (나)인지 적고 고친다.
 * 기능마다 따로 둔 스위치 · 열쇠(없으면 운영자에게도 꺼진 기능 — 푸시 · 음성 · 전화 열쇠 등)는 그대로다. 하루 한도는 운영자 값 하나(대화 200 · 맡긴 일 60 — 규칙 시험 scripts/open-to-all.test.ts).
 */
export type FeatureGateRow = {
  file: string;
  see: number;
  operator: number;
  wired?: number;
  /** wired 가 있으면 판단을 넘겨주는 파일 */
  wiredBy?: string[];
  open: string[];
  keep: string[];
};

export const FEATURE_GATES: FeatureGateRow[] = [
  // 판단 자체
  { file: "lib/landing/editor-preview.ts", see: 4, operator: 2, open: ["모두에게 열기 스위치 · seesOperatorFeatures(운영자 또는 스위치, 로그인 전은 늘 아님)"], keep: ["isEditorPreviewAccount — 운영자 목록 그 자체((나) 문이 그대로 부른다)"] },
  { file: "lib/talk/gate.ts", see: 2, operator: 0, wired: 1, wiredBy: ["lib/talk/server.ts"], open: ["대화 문 — sees(운영자 또는 모두에게 열기)이면 대화가 열린다 · gate.sees 를 넘긴다", "talkOpenToEveryone — 같은 스위치로 로그인한 누구나 대화 문을 지나는지(미들웨어가 첫 화면 / · /plan 을 그리기 전에 대화로 보낸다 · 문과 같은 답인지 scripts/first-screen-one-hop.test.ts)"], keep: ["gate.operator 는 진짜 운영자 그대로(2단계 인증 줄 · 지우기가 쓴다 — 한도는 표가 하나로)"] },
  { file: "lib/agent/remote/access.ts", see: 2, operator: 0, wired: 1, wiredBy: ["lib/agent/remote/server.ts"], open: ["대행 · 연결하기 · 본인확인 정보 · 금고형 로그인 · 로그인 저장 · 폰 안 브라우저(기기 안 브라우저) · 예약 실행 문 · 더 큰 하루 상한(remote · operator · schedule · limit)"], keep: [] },
  { file: "lib/account-limits.ts", see: 1, operator: 0, open: ["하루 한도 — 모두에게 열기면 운영자 값 하나(대화 200 · 맡긴 일 60)"], keep: [] },
  // 대화 · 기억 · 결과물
  { file: "lib/talk/memory.ts", see: 1, operator: 0, open: ["기억 문(talkMemoryGate)"], keep: [] },
  { file: "lib/talk/service.ts", see: 1, operator: 1, open: ["사진 · 파일 보내기(talkExtrasOn)"], keep: ["대화 하루 말 수 한도에 넘기는 진짜 운영자 값(값은 표가 하나로 — 모두에게 열기면 운영자 200)"] },
  { file: "app/api/talk/route.ts", see: 2, operator: 2, open: ["놀이 기록 · 내장 도구 · 폰 안 브라우저 · 서류 · 결과물 · 예약 · 연결 설정 카드 · 대화 카드('나중에' 한 줄 포함) · 기억 · 계획서 선택 · 웹 검색 문"], keep: ["입장 제한(ENTRY_GATE) 통과", "웹 검색 하루 상한(손님은 셈 · 운영자만 상한 없음)"] },
  { file: "app/api/talk/history/route.ts", see: 2, operator: 0, open: ["되감기 때 기억도 같이 되감기"], keep: [] },
  { file: "app/api/talk/link-preview/route.ts", see: 1, operator: 0, open: ["링크 미리보기(talkExtrasOn)"], keep: [] },
  { file: "app/api/talk/memories/route.ts", see: 1, operator: 0, open: ["기억 목록"], keep: [] },
  { file: "app/api/talk/memories/[path]/route.ts", see: 1, operator: 0, open: ["기억 한 칸"], keep: [] },
  { file: "app/api/talk/memory-archive/route.ts", see: 1, operator: 0, open: ["기억 보관"], keep: [] },
  { file: "app/api/talk/events/route.ts", see: 1, operator: 0, open: ["실시간 통로(SSE)"], keep: [] },
  { file: "app/api/talk/events/authorization/route.ts", see: 1, operator: 0, open: ["실시간 통로 입장권"], keep: [] },
  { file: "app/api/talk/rooms/route.ts", see: 1, operator: 0, open: ["대화방 알림 끄기 목록"], keep: [] },
  { file: "app/api/talk/rooms/[id]/notifications/route.ts", see: 1, operator: 0, open: ["대화방 알림 끄기"], keep: [] },
  { file: "lib/talk/room-mute.ts", see: 0, operator: 0, wired: 1, wiredBy: ["app/api/talk/rooms/route.ts", "app/api/talk/rooms/[id]/notifications/route.ts"], open: ["대화방 알림 끄기 문(넘겨받은 판단)"], keep: [] },
  { file: "app/plan/talk/page.tsx", see: 4, operator: 0, open: ["대화 화면의 기억 · 사진/파일 · 결과물", "프로필 3칸(☰ 메뉴 줄 · 일하는 동안 알약 — lib/talk/profile-server.ts)"], keep: [] },
  { file: "app/plan/talk/profile/page.tsx", see: 2, operator: 0, open: ["프로필 3칸 화면(한 일 · 예약한 작업 · 기억)", "기억 칸 자료"], keep: [] },
  { file: "app/plan/talk/profile/schedule/[id]/page.tsx", see: 2, operator: 0, open: ["예약 상세 · 실행 기록 목록", "화면 언어"], keep: [] },
  { file: "app/plan/talk/profile/schedule/[id]/run/[runId]/page.tsx", see: 2, operator: 0, open: ["예약 한 회차의 걸음 기록", "화면 언어"], keep: [] },
  { file: "app/plan/talk/profile/memory/[path]/page.tsx", see: 2, operator: 0, open: ["기억 한 칸 화면", "화면 언어"], keep: [] },
  { file: "lib/artifacts/api.ts", see: 1, operator: 0, open: ["결과물(보관함) 길"], keep: [] },
  { file: "app/plan/files/page.tsx", see: 1, operator: 0, open: ["보관함 결과물"], keep: [] },
  { file: "app/plan/miniapp/[id]/page.tsx", see: 1, operator: 0, open: ["미니앱 화면"], keep: [] },
  { file: "lib/talk/calls-server.ts", see: 1, operator: 0, open: ["전화 대행 · 음성 대화(열쇠 · 스위치 없으면 그대로 꺼짐)"], keep: [] },
  { file: "lib/play/api.ts", see: 1, operator: 1, open: ["놀이(오늘 기록) 길"], keep: ["보여 주는 하루 말 수 한도에 넘기는 진짜 운영자 값(값은 표가 하나로)"] },
  { file: "lib/system-actions/route.ts", see: 1, operator: 0, open: ["시스템 동작(내 설정의 시스템 일)"], keep: [] },
  { file: "lib/schedule/api.ts", see: 1, operator: 0, open: ["예약한 일 길"], keep: [] },
  { file: "lib/schedule/server.ts", see: 1, operator: 0, open: ["예약 실행이 도는 계정(5분 실행)"], keep: [] },
  // 둘러보기 · 사람
  { file: "app/plan/explore/page.tsx", see: 1, operator: 0, open: ["둘러보기 참고 보드"], keep: [] },
  { file: "app/plan/people/page.tsx", see: 2, operator: 0, open: ["일 지도 입구(STAFF_MAP_ENABLED — 기본 꺼짐)", "업무 가르치기 입구(STAFF_LEARN_ENABLED — 기본 꺼짐)"], keep: [] }, // 직원 연결 아이디어(PEOPLE_IDEAS_ENABLED)는 운영자 문이 아니다 — 문을 지난 모든 계정(gate.ok · 2026-12-08)
  { file: "app/plan/people/work-map/page.tsx", see: 1, operator: 0, open: ["일 지도 화면(STAFF_MAP_ENABLED — 기본 꺼짐)"], keep: [] },
  { file: "lib/staff-map/server.ts", see: 1, operator: 0, open: ["일 지도 — 판단을 넘긴다"], keep: [] },
  { file: "app/plan/people/learn/page.tsx", see: 1, operator: 0, open: ["업무 가르치기 화면(STAFF_LEARN_ENABLED — 기본 꺼짐)"], keep: [] },
  { file: "app/plan/people/learn/[id]/page.tsx", see: 1, operator: 0, open: ["가르친 업무 초안 화면(STAFF_LEARN_ENABLED — 기본 꺼짐)"], keep: [] },
  { file: "lib/staff-learn/server.ts", see: 1, operator: 0, open: ["보여 주며 가르치기 — 판단을 넘긴다"], keep: [] },
  { file: "lib/staff-learn/config.ts", see: 1, operator: 0, open: ["보여 주며 가르치기 스위치 판단(staffLearnOn — 넘겨받은 sees + STAFF_LEARN_ENABLED)"], keep: [] },
  { file: "lib/staff-learn/service.ts", see: 1, operator: 0, open: ["보여 주며 가르치기 — 마치기 · 목록 · 확정 · 지우기(넘겨받은 판단 · STAFF_LEARN_ENABLED — 기본 꺼짐)"], keep: [] },
  { file: "lib/staff-map/service.ts", see: 0, operator: 0, wired: 1, wiredBy: ["lib/staff-map/server.ts"], open: ["일 지도 길 — 권한 받기 · 훑기(넘겨받은 판단 · 하루 훑기 횟수 · AI 호출 상한은 그대로)"], keep: [] },
  // 내 설정
  { file: "app/plan/my/page.tsx", see: 3, operator: 4, open: ["연결 권한 줄 · 금고 사용 기록 줄 · 화면 언어"], keep: ["대화 사용량 · 맡긴 일 한도 줄에 넘기는 진짜 운영자 값(숫자는 계정 한도 표 lib/account-limits.ts 가 하나로 — 막는 곳과 같은 값)", "'운영자 계정' 표시", "계정 보호(2단계 인증) 줄"] },
  { file: "app/plan/my/account-security/page.tsx", see: 1, operator: 0, open: ["계정 보호 허브(로그인된 기기 보기 · 끊기)"], keep: [] },
  { file: "app/plan/my/activity/page.tsx", see: 1, operator: 0, open: ["금고 사용 기록"], keep: [] },
  { file: "app/plan/my/alerts/page.tsx", see: 2, operator: 0, open: ["예약 알림 설정 · 알림 꺼짐 안내"], keep: [] },
  { file: "app/plan/my/app-prefs/page.tsx", see: 1, operator: 0, open: ["앱 설정"], keep: [] },
  { file: "app/plan/my/character/page.tsx", see: 1, operator: 0, open: ["말투 · 캐릭터"], keep: [] },
  { file: "app/plan/my/lock/page.tsx", see: 1, operator: 0, open: ["앱 잠금"], keep: [] },
  { file: "app/plan/my/privacy/page.tsx", see: 1, operator: 0, open: ["앱 잠금 줄"], keep: [] },
  { file: "app/plan/my/social/page.tsx", see: 1, operator: 0, open: ["소셜 연결"], keep: [] },
  { file: "app/plan/my/vault-info/page.tsx", see: 1, operator: 0, open: ["금고 안내"], keep: [] },
  { file: "app/api/locale/route.ts", see: 1, operator: 0, open: ["화면 언어 고르기"], keep: [] },
  // 연결 · 금고 · 알림 기기
  { file: "lib/agent/remote/service.ts", see: 7, operator: 1, open: ["대행 시작 · 상태 · 연결하기 · 폰 안 브라우저(where:device) · 서버 일의 휴대폰 이어받기(phoneNext — QR 로그인) · 로그인 저장 · 본인확인 정보(agentAccess 문)"], keep: ["하루 시작 상한에 넘기는 limit 문(모두에게 열기면 열림 — 값은 표가 하나로)"] },
  { file: "lib/agent/remote/active-runs.ts", see: 1, operator: 0, open: ["진행 중 목록"], keep: [] },
  { file: "lib/agent/connection-settings-api.ts", see: 1, operator: 0, open: ["연결별 권한 표"], keep: [] },
  { file: "lib/agent/vault-log-api.ts", see: 1, operator: 0, open: ["금고 사용 기록 길"], keep: [] },
  { file: "lib/agent/vault-access.ts", see: 1, operator: 0, open: ["금고 접근"], keep: [] },
  { file: "lib/agent/vault-phone/service.ts", see: 1, operator: 0, open: ["휴대폰 금고"], keep: [] },
  { file: "lib/agent/vault-phone/transfer.ts", see: 1, operator: 0, open: ["휴대폰 금고 옮기기"], keep: [] },
  { file: "lib/agent/remote/server.ts", see: 0, operator: 2, open: [], keep: ["agentDeps.isOperator = 진짜 운영자(한도 · 대화 문이 나눠 쓴다 — 여는 판단은 access.ts)", "연결 권한 표 읽기의 운영자 값(여는 판단은 connection-settings-api.ts 의 agentAccess)"] },
  { file: "lib/agent/vault-access-server.ts", see: 0, operator: 1, open: [], keep: ["금고 접근에 넘기는 운영자 값(여는 판단은 vault-access.ts 의 agentAccess)"] },
  { file: "lib/agent/vault-phone/server.ts", see: 0, operator: 1, open: [], keep: ["휴대폰 금고에 넘기는 운영자 값(여는 판단은 service.ts · transfer.ts 의 agentAccess)"] },
  { file: "lib/connect/server.ts", see: 1, operator: 0, open: ["앱 · 서비스 연결(MCP) — 판단을 넘긴다"], keep: [] },
  { file: "lib/connect/service.ts", see: 0, operator: 0, wired: 1, wiredBy: ["lib/connect/server.ts"], open: ["앱 · 서비스 연결 문(넘겨받은 판단)"], keep: [] },
  { file: "lib/push/app-server.ts", see: 1, operator: 0, open: ["앱 푸시 기기 등록 — 판단을 넘긴다"], keep: [] },
  { file: "lib/push/service.ts", see: 0, operator: 0, wired: 1, wiredBy: ["lib/push/app-server.ts"], open: ["앱 푸시 기기 문(넘겨받은 판단)"], keep: [] },
  { file: "app/api/push/devices/route.ts", see: 2, operator: 0, open: ["웹 푸시 기기 등록(열쇠 없으면 그대로 꺼짐)"], keep: [] },
  // (나) — 돈 · 한도 · 관리 · 미리보기
  { file: "app/api/account/erase-options/route.ts", see: 0, operator: 1, open: [], keep: ["지우는 스위치(ERASE_ROWS) 선택지"] },
  { file: "app/api/entry/route.ts", see: 0, operator: 1, open: [], keep: ["입장 제한(ENTRY_GATE) 통과"] },
  { file: "app/api/uploads/route.ts", see: 0, operator: 1, open: [], keep: ["결제 없이 올리기(paidAccount)"] },
  { file: "app/page.tsx", see: 0, operator: 1, open: [], keep: ["소개 화면 운영자 미리보기(로그인한 채 머묾 — 소개 화면 자체는 INTRO_SITE_OPEN_TO_ALL 이 연다)"] },
  { file: "app/plan/my/protection/page.tsx", see: 0, operator: 1, open: [], keep: ["2단계 인증(설정 · 강제가 한 묶음 — 강제가 운영자에게만 걸린다)"] },
  { file: "app/plan/my/protection/devices/page.tsx", see: 0, operator: 1, open: [], keep: ["2단계 인증 기기"] },
  { file: "app/plan/my/protection/two-factor/page.tsx", see: 0, operator: 1, open: [], keep: ["2단계 인증 설정"] },
  { file: "lib/account-auth.ts", see: 0, operator: 2, open: [], keep: ["2단계 인증 강제"] },
  { file: "lib/account-protection-server.ts", see: 0, operator: 1, open: [], keep: ["2단계 인증 길"] },
  { file: "middleware.ts", see: 0, operator: 1, open: [], keep: ["2단계 인증 강제(미들웨어 갱신)"] },
  { file: "lib/payments/iap-orders.ts", see: 0, operator: 1, open: [], keep: ["시험 구매자"] },
  { file: "lib/plan-builder/access.ts", see: 0, operator: 1, open: [], keep: ["결제 없이 계획서 쓰기"] },
  { file: "lib/project-ai-access.ts", see: 0, operator: 1, open: [], keep: ["결제 없이 AI 채우기"] },
  { file: "lib/open/open-server.ts", see: 0, operator: 1, open: [], keep: ["사람들 사업 — 신고로 가려진 글을 보고 되돌리거나 지우기(누구나 되돌리면 신고가 헛일이 된다)"] },
  { file: "lib/push/notice-routes.ts", see: 0, operator: 1, open: [], keep: ["운영자 공지 보내기"] },
  { file: "lib/landing/ai-photos-config.ts", see: 0, operator: 1, open: [], keep: ["홈페이지 AI 사진 스위치 operators — 구글 그림 API(돈)를 모두에게 켜기 전에 운영자 계정만 실제 결과로 확인(\"1\" 은 모두 · 그 밖은 꺼짐 — 모두에게 열기 스위치와 상관없다)"] },
  { file: "lib/landing/design-look-config.ts", see: 0, operator: 1, open: [], keep: ["홈페이지 AI 시안 스위치(HOMEPAGE_AI_DRAFTS) operators — 구글 그림 API(돈)와 홈페이지 글의 구글 전송을 손님에게 열기 전에 운영자 계정만 실제 결과로 확인(\"1\" 은 로그인한 모두 — 2026-12-18 사장님 \"같이 열어\", 사진 스위치와 함께 · 그 밖은 꺼짐)"] },
  { file: "lib/landing/homepage-ai-limits.ts", see: 0, operator: 1, open: [], keep: ["홈페이지 AI(글 채우기 · 시안 그림 · 사진) 계정 하루 한도 — 운영자 계정만 운영자 값(운영에서 흐름을 끝까지 확인하다 하루 3번에 막힘, 2026-12-18 사장님 \"운영진 계정인데..?\") · 손님은 가격표 값 그대로(따로 둔 한도 풀기 스위치 HOMEPAGE_AI_LIMIT_OPEN 이 켜진 동안에는 로그인한 계정도 운영자 값) · 하루 전체 합계는 운영자도 막는다(돈이 드는 한도라 모두에게 열기 스위치와 상관없다)"] },
];

/** (나) 가운데 운영자 문이 아니라 스위치 하나로만 도는 것 — 이 스위치와 상관없다(보고용) */
export const KEEP_SWITCHES = ["RETENTION_PURGE_ENABLED(지우기)", "ERASE_ROWS(지우는 선택지)", "WEB_APP_ONLY(웹은 앱으로만)", "/admin(따로 둔 관리자 로그인)"] as const;
