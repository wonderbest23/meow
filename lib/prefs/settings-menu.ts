/*
 * 내 설정(/plan/my)의 메뉴 표 — 묶음 순서와 줄 하나하나가 어디로 가는지를 한곳에 둔다. 화면(app/plan/my/My.tsx)은 이 표를 그리기만 한다.
 * 묶음 순서: 오늘 사용량 → 어디까지 알아서 할까요 → 연결 → 알림 → 계정 → 도움 → 개인정보 · 보안 → 본인 정보 지우기.
 *   (사용량 · 단계 · 연결 · 개인정보 · 지우기는 화면이 따로 그린다. 여기 표는 '알림 · 계정 · 도움'과 지우기 줄)
 *   알림 묶음 맨 위는 대신 하는 일 알림 스위치 세 개(WORK_ALERT_SWITCHES · app/plan/my/WorkAlerts.tsx — 저장은 lib/prefs/work-notice-prefs.ts)
 * 줄은 세 가지뿐이다.
 *   href     지금 있는 화면으로 간다. 주소는 저장소에 있는 화면이어야 하고, #칸이 있으면 그 칸이 있어야 한다
 *   soon     아직 없는 설정. 눌러도 가만히 있지 않고 '준비 중' + 지금은 어디서 할 수 있는지(now)를 보인다
 *   control  이 자리에서 바로 바꾸는 설정 — 정해진 부품만(MENU_CONTROLS). 지금은 AI 국외 이전 동의(상태 · 철회 · 다시 동의, components/ai-consent/AiConsentRow.tsx)
 * 규칙 시험: scripts/settings-menu.test.ts(주소 · 칸 · 준비 중 문구) · scripts/ui-rules.mjs(375px 에서 줄마다 눌러 본다)
 * 저장할 곳이 없는 설정(맡긴 정보만 지우기)은 soon 으로 두고, 저장 길이 붙으면 href 줄로 바꾼다.
 */
/** 줄 자리에서 바로 바꾸는 설정 부품 — 화면(My.tsx)이 이름으로 부품을 고른다 */
export const MENU_CONTROLS = ["ai-consent"] as const;
export type MenuControl = (typeof MENU_CONTROLS)[number];
export type MenuRow =
  | { id: string; label: string; line: string; href: string }
  | { id: string; label: string; line: string; soon: true; now: string }
  | { id: string; label: string; line: string; control: MenuControl };
export type MenuSection = { id: string; title: string; rows: ReadonlyArray<MenuRow> };

export const MY_MENU_SECTIONS: ReadonlyArray<MenuSection> = [
  { id: "alerts", title: "알림", rows: [
    { id: "stage-alerts", label: "진행 단계 안내 문자", line: "번호 등록 · 받기 켜고 끄기", href: "/plan/settings/preferences#pref-stage-alerts" },
    { id: "support-badge", label: "상담 답변 숫자", line: "읽지 않은 답변 수 보이기", href: "/plan/settings/preferences#pref-alerts" },
  ] },
  { id: "account", title: "계정", rows: [
    { id: "me", label: "계정 · 결제 내역", line: "이메일 · 내 사업 · 결제 내역", href: "/plan/me" },
    { id: "security", label: "로그아웃 · 회원 탈퇴", line: "이 기기에서 나가기 · 계정 지우기", href: "/plan/settings/security" },
    { id: "theme", label: "화면 테마", line: "밝은 화면 · 어두운 화면", href: "/plan/settings/preferences#pref-display" },
  ] },
  { id: "help", title: "도움", rows: [
    { id: "support", label: "문의 · 문제 알리기", line: "자주 묻는 질문 · 문의 남기기", href: "/account/support" },
    { id: "policy", label: "약관 · 개인정보 처리방침", line: "이용약관 · 개인정보 · 환불", href: "/plan/info?doc=terms" },
  ] },
];

/** 대신 하는 일 알림 — 켜고 끄는 단위 셋(운영 표 work_notice_prefs 의 enabled · progress · hidden). 끈 종류는 서버가 아예 보내지 않는다 */
export type WorkAlertSwitch = "enabled" | "progress" | "hidden";
export const WORK_ALERT_SWITCHES: ReadonlyArray<{ id: WorkAlertSwitch; label: string; line: string }> = [
  { id: "enabled", label: "대신 하는 일 알림", line: "직접 하실 일 · 끝남 · 실패를 알려요" },
  { id: "progress", label: "진행 중 알림", line: "일하는 동안의 소식도 받아요" },
  { id: "hidden", label: "알림에 내용 숨기기", line: "무슨 일인지 알림에 적지 않아요" },
];

/** 본인 정보 지우기 묶음의 줄 — 회원 탈퇴와 다르다(계정 · 결제 기록은 남기고 맡긴 정보만 지운다). 지우는 길이 생기기 전까지 준비 중 */
export const ERASE_ROW: MenuRow = { id: "erase", label: "맡긴 정보 한 번에 지우기", line: "계정은 두고 연결 · 맡긴 정보만 지워요", soon: true, now: "지금은 앱 · 서비스 연결에서 하나씩 끊거나, 회원 탈퇴로 모두 지울 수 있어요." };

/** 개인정보 · 보안 묶음의 줄 — AI 국외 이전 동의 철회(2026-12-04, 철회하면 돌던 대행도 멈춘다 · lib/consent/ai-consent-service.ts) */
export const PRIVACY_ROWS: ReadonlyArray<MenuRow> = [
  { id: "ai-consent", label: "AI 국외 이전 동의", line: "동의 상태 · 철회 · 다시 동의", control: "ai-consent" },
];

export const SOON_LABEL = "준비 중";
export const isSoon = (row: MenuRow): row is Extract<MenuRow, { soon: true }> => "soon" in row;
export const isControl = (row: MenuRow): row is Extract<MenuRow, { control: MenuControl }> => "control" in row;
