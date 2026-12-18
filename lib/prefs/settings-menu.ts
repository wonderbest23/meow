/*
 * 내 설정(/plan/my)의 메뉴 표 — 순서 · 묶음 · 줄 하나하나가 어디로 가는지를 한곳에 둔다. 화면(app/plan/my/My.tsx)은 이 표를 그리기만 한다.
 * 순서 · 묶음은 참고 앱 실측(저장소 밖 명세 10 의 2-7 · 원본 캡처)을 따른다:
 *   사용량 카드 → 연결 카드 → [개인정보 · 보안] 안내 카드 + 줄 카드 → [앱 사용] 줄 카드 → [고객 지원] 줄 카드 → 계정 카드
 *   우리 모양(2026-12-08 — lib/look/own-look.json my.*): 계정 카드를 맨 위로 · 묶음 이름 '앱 설정' · '도움받기'. 나머지 순서 · 줄은 실측 그대로.
 *   참고 앱에만 있는 줄(결제 수단 · 공개 범위 · 계정 보호 · 차단 · 위젯 · 언어 · 의견 · 앱 버전)은 만들지 않는다.
 *   앱에서만 보이는 줄(app: true)은 기기 부품이 있는 새 앱에서만 그린다 — 앱 잠금(참고 앱 '계정 보호 › 앱 잠금', 실측 12-3) · 위젯(실측 2-7). 웹 · 옛 앱에는 없다(AppOnlyRow).
 *   우리에게만 있는 줄(AI 국외 이전 동의 · 맡긴 정보 한 번에 지우기 · 로그아웃 · 회원 탈퇴)은 가장 가까운 묶음에 그대로 둔다.
 *   '얼마나 맡기실래요'(옛 이름 '어디까지 알아서 할까요')는 참고 앱 '권한' 자리 — 줄을 누르면 하위 화면(3칸 슬라이더)으로 간다. '알림'도 하위 화면(따로 떨어진 알약 줄).
 * 줄은 네 가지뿐이다(줄 모양: 아이콘 + 이름 + ›, 설명 없음 — 실측).
 *   href     지금 있는 화면으로 간다. 주소는 저장소에 있는 화면이어야 하고, #칸이 있으면 그 칸이 있어야 한다
 *   soon     아직 없는 설정. 눌러도 가만히 있지 않고 '준비 중' + 지금은 어디서 할 수 있는지(now)를 보인다
 *   control  상태를 줄 오른쪽 회색 값으로 보이고, 누르면 그 설정의 하위 화면(CONTROL_SCREENS)에서 스위치로 바꾸는 설정 — 정해진 부품만(MENU_CONTROLS).
 *            참고 앱 '계정 보호 → 앱 잠금'(실측 12-3: 줄 = 이름 + 회색 값 + › → 하위 화면 스위치 줄)과 같은 구조. 지금은 AI 국외 이전 동의(components/ai-consent/AiConsentSetting.tsx)
 *   action   이 자리에서 바로 하는 일(하위 화면 없음) — 정해진 부품만(MENU_ACTIONS). 기록 지우기 2줄(app/plan/my/EraseRow.tsx — 줄을 누르면 확인 창이 한 번 묻는다)
 * 규칙 시험: scripts/settings-menu.test.ts(순서 · 묶음 · 주소 · 칸 · 준비 중 문구) · scripts/ui-rules.mjs(375 · 412px 에서 줄마다 눌러 보고 실측 치수를 잰다)
 */
import { CHANNEL_HREF, CHANNEL_TITLE } from "../channel/posts";

/** 줄 자리에서 바로 바꾸는 설정 부품 — 화면(My.tsx)이 이름으로 부품을 고른다 */
export const MENU_CONTROLS = ["ai-consent"] as const;
export type MenuControl = (typeof MENU_CONTROLS)[number];
/** 줄 자리에서 바로 하는 일 부품 — 확인 창 한 번 뒤 실행(app/plan/my/EraseRow.tsx). 스위치 · 기능이 꺼져 있으면 줄이 없다(lib/prefs/erase-rows.ts) */
export const MENU_ACTIONS = ["erase-talk", "erase-offers"] as const;
export type MenuAction = (typeof MENU_ACTIONS)[number];
/** 줄 아이콘 — 화면이 이름으로 선 아이콘을 고른다(app/plan/my/MenuIcon.tsx) */
export const MENU_ICONS = ["card", "sliders", "consent", "lock", "trash", "bell", "palette", "help", "doc", "shield", "user", "plug", "widget", "megaphone"] as const;
export type MenuIcon = (typeof MENU_ICONS)[number];
export type MenuRow =
  | { id: string; label: string; icon: MenuIcon; href: string; app?: true }
  | { id: string; label: string; icon: MenuIcon; soon: true; now: string }
  | { id: string; label: string; icon: MenuIcon; control: MenuControl }
  | { id: string; label: string; icon: MenuIcon; action: MenuAction };
/** 묶음 맨 위의 안내 카드 — 아이콘 + 굵은 제목 + 회색 설명 + ›(실측: 개인정보 · 보안 묶음) */
export type MenuNote = { id: string; title: string; line: string; icon: MenuIcon; href: string };
export type MenuGroup = { id: "privacy" | "app" | "support"; title: string; note?: MenuNote; rows: ReadonlyArray<MenuRow> };

/** 화면 위에서 아래로 — 카드 · 묶음의 순서(실측 2-7, 계정 카드만 맨 위로 — 우리 모양) */
export const MY_LAYOUT = ["account", "usage", "connections", "privacy", "app", "support"] as const;

/** 하위 화면 — 왼쪽 ← 원 단추 + 가운데 제목, 아래 탭 없음(실측 2-1 · 2-7-2 · 2-7-3) */
export const MY_SUB_SCREENS = {
  autonomy: { href: "/plan/my/autonomy", title: "얼마나 맡기실래요" },
  alerts: { href: "/plan/my/alerts", title: "알림" },
  privacy: { href: "/plan/my/privacy", title: "개인정보 · 보안 안내" },
  aiConsent: { href: "/plan/my/ai-consent", title: "AI 국외 이전 동의" },
  appLock: { href: "/plan/my/app-lock", title: "앱 잠금" },
  widget: { href: "/plan/my/widget", title: "위젯" },
} as const;
/**
 * 내 설정 줄이 여는 '예전 주소' 화면 둘의 제목 — 지금은 이 화면들도 내 설정 하위 화면 틀(app/plan/my/SubScreen: ← 내 설정 · 아래 탭 줄 없음)이다.
 * (2026-12-07 점검 C-27: 화면 테마 · 약관 화면이 예전 틀이라 옛 2칸 막대가 뜨고 ← 가 /plan/settings · /plan 으로 갔다)
 */
export const POLICY_SCREEN_TITLE = "약관 · 개인정보 처리방침";
export const PREFERENCES_SCREEN_TITLE = "화면 · 알림 설정";
/** 로그인 · 연결 카드 안의 안심 안내 줄이 여는 곳 — 이 화면(아래 안내 카드 '맡긴 정보는 이렇게 다뤄요'와 같은 곳). 앱 안에서 연다(새 창 금지 — 시험 scripts/card-safety-link.test.ts) */
export const SAFETY_NOTE_HREF: string = MY_SUB_SCREENS.privacy.href;
/** 바꾸는 설정 줄 → 그 하위 화면(스위치 줄) */
export const CONTROL_SCREENS: Record<MenuControl, string> = { "ai-consent": MY_SUB_SCREENS.aiConsent.href };

/** 본인 정보 지우기 줄 — 회원 탈퇴와 다르다(계정 · 결제 기록은 남기고 맡긴 정보만 지운다). 지우는 길이 생기기 전까지 준비 중 */
export const ERASE_ROW: MenuRow = { id: "erase", label: "맡긴 정보 한 번에 지우기", icon: "trash", soon: true, now: "지금은 앱 · 서비스 연결에서 하나씩 끊거나, 회원 탈퇴로 모두 지울 수 있어요." };

export const MY_MENU_GROUPS: ReadonlyArray<MenuGroup> = [
  { id: "privacy", title: "개인정보 · 보안",
    note: { id: "privacy-facts", title: "맡긴 정보는 이렇게 다뤄요", line: "로그인 정보는 암호화해서 다루고, 연결한 로그인은 잠가서 둬요.", icon: "shield", href: MY_SUB_SCREENS.privacy.href },
    rows: [
      // 결제 내역(우리에게만 있는 줄)은 참고 앱 '결제 수단' 자리 — 기존 내 계정 화면의 결제 내역 칸
      { id: "payments", label: "결제 내역", icon: "card", href: "/plan/me#me-payments" },
      { id: "autonomy", label: MY_SUB_SCREENS.autonomy.title, icon: "sliders", href: MY_SUB_SCREENS.autonomy.href },
      // 참고 앱 자리: 권한 다음 '계정 보호'(그 안의 앱 잠금). 우리에게 2단계 인증 · 기기 목록이 없어 앱 잠금 줄 하나로 바로 간다
      { id: "app-lock", label: MY_SUB_SCREENS.appLock.title, icon: "lock", href: MY_SUB_SCREENS.appLock.href, app: true },
      { id: "ai-consent", label: "AI 국외 이전 동의", icon: "consent", control: "ai-consent" },
      { id: "security", label: "로그아웃 · 회원 탈퇴", icon: "lock", href: "/plan/settings/security" },
      // 기록 지우기 — 회원 탈퇴와 따로(참고 앱 앱 코드 reset_account_data ≠ delete_account). 스위치 · 기능이 꺼져 있으면 줄이 없다(lib/prefs/erase-rows.ts)
      { id: "erase-talk", label: "대화 기록 지우기", icon: "trash", action: "erase-talk" },
      { id: "erase-offers", label: "지난 제안 지우기", icon: "trash", action: "erase-offers" },
      ERASE_ROW,
    ] },
  { id: "app", title: "앱 설정", rows: [
    { id: "alerts", label: "알림", icon: "bell", href: MY_SUB_SCREENS.alerts.href },
    { id: "theme", label: "화면 테마", icon: "palette", href: "/plan/settings/preferences#pref-display" },
    // 참고 앱 자리: 앱 사용 › 화면 · 디자인 다음 '위젯'(실측 2-7) — 홈 화면 위젯 미리 보기 + [홈 화면에 추가]. 앱에서만
    { id: "widget", label: MY_SUB_SCREENS.widget.title, icon: "widget", href: MY_SUB_SCREENS.widget.href, app: true },
    // 우리에게만 있는 줄 — 가게 인스타그램 글 만들기(사진 고치기 · 글 · 올릴 날). 이 기기에만 저장(lib/channel/posts.ts · 규칙 시험 scripts/rule-my-channel.test.ts)
    { id: "channel", label: CHANNEL_TITLE, icon: "megaphone", href: CHANNEL_HREF },
  ] },
  { id: "support", title: "도움받기", rows: [
    { id: "support", label: "문의 · 문제 알리기", icon: "help", href: "/account/support" },
    { id: "policy", label: POLICY_SCREEN_TITLE, icon: "doc", href: "/plan/info?doc=terms" },
  ] },
];

/** 맨 위 계정 카드(참고 앱은 맨 아래) — 얼굴 아이콘 + 이메일(없으면 '내 계정') + 회색 한 줄 + ›(실측 2-7) */
export const ACCOUNT_CARD: { id: string; fallback: string; line: string; icon: MenuIcon; href: string } = { id: "me", fallback: "내 계정", line: "내 계정", icon: "user", href: "/plan/me" };

/** 대신 하는 일 알림 — 켜고 끄는 단위 셋(운영 표 work_notice_prefs 의 enabled · progress · hidden). 끈 종류는 서버가 아예 보내지 않는다. 설명(line)은 알약 아래 가운데 회색 한 줄 */
export type WorkAlertSwitch = "enabled" | "progress" | "hidden";
/**
 * 같은 값(운영 표 work_notice_prefs.hidden)의 이름은 하나 — 알림 화면 · 앱 잠금 화면 모두 이 글을 쓴다. 이름은 참고 앱 실측(12-3-b · lib/measured/registry.json app-lock 줄)
 * (2026-12-07 점검 C-23: 알림 화면 '알림에 내용 숨기기' · 앱 잠금 화면 '알림에서 내용 가리기'로 달랐다 — 규칙 시험 scripts/site-check-doors.test.ts)
 */
export const HIDE_CONTENT_LABEL = "알림에서 내용 가리기";
export const WORK_ALERT_SWITCHES: ReadonlyArray<{ id: WorkAlertSwitch; label: string; line: string }> = [
  { id: "enabled", label: "대신 하는 일 알림", line: "직접 하실 일 · 끝남 · 실패를 알려요" },
  { id: "progress", label: "진행 중 알림", line: "일하는 동안의 소식도 받아요" },
  { id: "hidden", label: HIDE_CONTENT_LABEL, line: "무슨 일인지 알림에 적지 않아요" },
];
/** 알림 하위 화면의 둘째 묶음 — 이미 있는 설정 화면으로 가는 알약 줄(우리에게만 있는 것) */
export const ALERT_LINKS: ReadonlyArray<{ id: string; label: string; line: string; href: string }> = [
  { id: "stage-alerts", label: "진행 단계 안내 문자", line: "번호 등록 · 받기 켜고 끄기", href: "/plan/settings/preferences#pref-stage-alerts" },
  { id: "support-badge", label: "상담 답변 숫자", line: "읽지 않은 답변 수 보이기", href: "/plan/settings/preferences#pref-alerts" },
];

export const SOON_LABEL = "준비 중";
export const isSoon = (row: MenuRow): row is Extract<MenuRow, { soon: true }> => "soon" in row;
export const isControl = (row: MenuRow): row is Extract<MenuRow, { control: MenuControl }> => "control" in row;
export const isAction = (row: MenuRow): row is Extract<MenuRow, { action: MenuAction }> => "action" in row;

/** 앱 잠금 화면의 스위치 둘(실측 12-3-b) — ① 앱 잠금 켜기(제목 + 설명) ② 알림에서 내용 가리기(제목만, 작업 알림의 '내용 숨김'과 같은 값) */
export const APP_LOCK_SWITCHES = [
  { id: "lock", label: "앱 잠금 켜기", line: "앱을 열 때 휴대폰 잠금으로 확인해요" },
  { id: "hidden", label: HIDE_CONTENT_LABEL },
] as const;
export const APP_LOCK_TOAST = "휴대폰 화면 잠금을 먼저 설정해 주세요";
