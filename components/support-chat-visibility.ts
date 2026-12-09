import { onTalkFrame } from "../lib/talk/entry";

/*
 * 상담 단추를 띄우지 않는 화면 — 바로 그리는 단추(support-chat-launcher)와 나중에 받는 상담 창(support-chat-widget)이 같이 쓴다.
 *
 * 사장님이 공개한 홈페이지(/launch/…, 내 도메인)에는 오늘창업 상담 버튼을 띄우지 않는다.
 * 그 손님들에게 우리 '고객센터' 단추가 보이고, 폰에서는 홈페이지의 전화·카톡 버튼을 가렸다.
 * 내 도메인은 주소로 알 수 없어서 공개 홈페이지 본문(.public-landing)이 있는지로 본다(onPublicSite).
 *
 * 결제 화면은 동의 목록의 › 를 덮었고 아래 결제 줄과 겹쳤다 · 고객센터 화면에서는 같은 기능이 두 번이다(메뉴의 '고객센터'로 갈 수 있다)
 * · 사업 작업실은 대화 입력칸 · 마무리 단추와 겹쳤다(390px, 점검 2026-10-23) — 대화 화면(/plan/chat)과 같이 띄우지 않는다
 */
/*
 * 챗봇(떠 있는 '고객센터' 단추 + AI 상담 창)을 화면에 띄울지 — 2026-12-06 사장님: 화면에서 뺀다, 나중에 고객센터 쪽으로 되살린다.
 * 꺼져 있으면 어느 화면에서도 단추 · 창이 뜨지 않고 안 읽은 답 숫자도 묻지 않는다. 고객센터는 프로필 메뉴 → 양식 화면(/account/support).
 * 단추 · 창 · 서버 길 코드는 그대로 둔다. 규칙 시험: scripts/support-chatbot-off.test.ts
 */
export const SUPPORT_CHATBOT_ON: boolean = false;

export function supportChatHidden(pathname: string, onPublicSite: boolean) {
  if (!SUPPORT_CHATBOT_ON) return true;
  return pathname.startsWith("/admin") || pathname === "/plan/chat" || pathname === "/plan/studio" || pathname === "/plan/talk" || pathname === "/plan/proposal" || pathname === "/plan/pay" || pathname === "/account" || pathname === "/account/support" || pathname.startsWith("/launch") || pathname.startsWith("/customer-site") || pathname.startsWith("/sign/") || onPublicSite;
}

/* 폰에서 아래 탭 막대와 겹치는 화면은 단추를 숨긴다(CSS 의 [data-phone-hide]) — 준비 화면(/plan/agent)은 아래 고정 '사이트 열기' 단추와 겹친다 · 대화 틀 화면(아래 탭 줄 다섯 칸과 그 하위 화면 — lib/talk/entry.ts)은 탭 줄 · 보관함 + 원 · 줄 오른쪽 [시작] · › · 스위치와 겹친다 */
export function supportChatPhoneHide(pathname: string) {
  return pathname.startsWith("/plan/workspace") || pathname.startsWith("/plan/inquiries") || pathname.startsWith("/plan/agent") || onTalkFrame(pathname) ? "" : undefined;
}

/* 상담 단추의 '안 읽은 답' 숫자를 보일지(설정 탭) — 기기에 저장한다 */
export const SUPPORT_BADGE_KEY = "oneul:support-badge";
