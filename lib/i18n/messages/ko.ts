/*
 * 한국어 문구 — 정본(열쇠 목록도 이 파일이 정한다). 다른 네 언어는 이 열쇠를 빠짐없이 가져야 타입 검사가 통과한다.
 * 값은 지금 화면 글자와 같아야 한다 — 스위치가 꺼져 있을 때 화면이 한 글자도 바뀌지 않게(규칙 시험이 표와 맞춰 본다).
 * {이름} 은 t() 가 채우는 자리.
 */
export const ko = {
  // 아래 탭 줄 — 대화 틀 5칸(참고 앱 순서) · 기존 화면 2칸(홈 · 내 사업)
  "tabs.nav": "아래 메뉴",
  "tabs.home": "홈",
  "tabs.plans": "내 사업",
  "tabs.talk": "대화",
  "tabs.explore": "둘러보기",
  "tabs.people": "사람",
  "tabs.files": "보관함",
  "tabs.my": "내 설정",

  // 내 설정 화면
  "my.title": "내 설정",
  "my.usage.title": "오늘 사용량",
  "my.usage.percent": "{n}% 사용",
  "my.usage.joined": "{headline}. {detail}",
  "my.usage.work": "맡긴 일은 하루 {n}번까지 시작할 수 있어요.",
  "my.usage.work.operator": "운영자 계정이라 맡긴 일은 하루 {n}번까지 시작할 수 있어요.",
  "my.connections.title": "앱 · 서비스 연결",
  "my.connections.count": "{n}개",
  "my.connections.none": "아직 연결한 서비스가 없어요",
  "my.connections.unknown": "연결한 서비스를 보고 끊을 수 있어요",
  "my.group.privacy": "개인정보 · 보안",
  "my.group.app": "앱 사용",
  "my.group.support": "고객 지원",
  "my.note.privacy-facts.title": "맡긴 정보는 이렇게 다뤄요",
  "my.note.privacy-facts.line": "비밀번호는 받지 않고, 연결한 로그인은 잠가서 둬요.",
  "my.row.payments": "결제 내역",
  "my.row.autonomy": "어디까지 알아서 할까요",
  "my.row.app-lock": "앱 잠금",
  "my.row.ai-consent": "AI 국외 이전 동의",
  "my.row.security": "로그아웃 · 회원 탈퇴",
  "my.row.erase-talk": "대화 기록 지우기",
  "my.row.erase-offers": "지난 제안 지우기",
  "my.row.erase": "맡긴 정보 한 번에 지우기",
  "my.row.erase.now": "지금은 앱 · 서비스 연결에서 하나씩 끊거나, 회원 탈퇴로 모두 지울 수 있어요.",
  "my.row.alerts": "알림",
  "my.row.theme": "화면 테마",
  "my.row.widget": "위젯",
  "my.row.support": "문의 · 문제 알리기",
  "my.row.policy": "약관 · 개인정보 처리방침",
  "my.row.connection-settings": "연결 권한 · 공유",
  "my.row.vault-activity": "금고 사용 기록",
  "my.row.protection": "계정 보호",
  "my.soon": "준비 중",
  "my.soon.line": "준비 중이에요. {now}",
  "my.account.fallback": "내 계정",
  "my.account.line": "내 계정",
  "my.consent.agreed": "동의함",
  "my.consent.not": "동의 안 함",
  "my.locale.label": "언어",
  "my.locale.auto": "자동 (기기 언어)",
  "my.locale.failed": "언어를 바꾸지 못했어요. 잠시 후 다시 해 주세요.",

  // 오늘 사용량 카드의 두 줄(하루 한도) — 한국어 화면은 lib/prefs/usage-period.ts 의 usageSummary 를 그대로 쓴다
  "usage.zero.headline": "지금은 쓸 수 없어요",
  "usage.zero.detail": "하루 한도가 0으로 맞춰져 있어요.",
  "usage.unknown.headline": "하루 {limit}마디까지 쓸 수 있어요",
  "usage.unknown.detail": "오늘 쓴 양은 아직 여기서 볼 수 없어요.",
  "usage.detail": "하루 {limit}마디 가운데 {used}마디",
  "usage.refill": " · {when}에 다시 채워져요",
  "usage.tomorrow": "내일 {time}",
  "usage.exhausted.at": "오늘 쓸 수 있는 대화를 다 썼어요. {when}에 다시 채워져요.",
  "usage.exhausted.next": "오늘 쓸 수 있는 대화를 다 썼어요. 내일 다시 채워져요.",
} as const;

export type MessageKey = keyof typeof ko;
export type Catalog = Record<MessageKey, string>;
