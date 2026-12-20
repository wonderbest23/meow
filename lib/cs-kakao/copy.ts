/*
 * 카카오톡 채널 문의 받기 — 사장님 · 손님이 읽는 말 한 곳. 화면 · 길(route)에는 한국어를 직접 쓰지 않는다(한국어 글자 수 톱니 — app/ · components/).
 * 쉬운 말 · 짧게. 기술 말은 쓰지 않는다(data/talk/customer-words.json) — 다만 사장님이 카카오 화면에서 찾아 눌러야 하는 메뉴 이름(KAKAO_MENU)은
 * 그 화면에 적힌 그대로 둔다(우리 말이 아니라 카카오 화면의 이름이다 — scripts/rule-kakao-channel.test.ts 가 이 표만 빼고 본다).
 * 안내의 28조의8 ② 줄(보내는 글 · 받는 곳 · 나라 · 때와 방법 · 쓰는 곳과 보관)은 톡톡 안내와 같은 표(lib/cs-talktalk/copy.ts TALK_CUSTOMER)에서 읽는다(notice.ts).
 */
import { withEunNeun } from "../josa";

/** 카카오 화면에 적힌 메뉴 이름 그대로(카카오 비즈니스 가이드 · 카카오 디벨로퍼스 — config.ts 의 공식 문서 주소) */
export const KAKAO_MENU = {
  center: "카카오톡 채널 관리자센터",
  bizAuth: "비즈니스 인증",
  developers: "카카오 디벨로퍼스",
  bizApp: "비즈 앱",
  kakaoLogin: "카카오 로그인 활성화",
  channelLink: "카카오톡 채널 연결",
  chatbot: "챗봇 관리자센터",
  deploy: "배포",
  skill: "스킬",
  skillUrl: "URL",
  header: "헤더값 입력",
  fallback: "폴백 블록",
  skillData: "스킬데이터 사용",
  eventSetting: "이벤트 설정",
  wallet: "월렛",
  appKeys: "앱 키",
  restKey: "REST API 키",
  oneToOne: "1:1 채팅",
  kanana: "카나나 상담매니저",
} as const;

/** 손님에게 카카오톡 채널 채팅방으로 가는 말 */
export const KAKAO_CUSTOMER = {
  noticeTitle: "[AI 답 초안 안내]",
  /** {name}: 가게 이름 + 은 · 는(받침에 맞춰 kakaoNoticeHead 가 붙인다) */
  noticeLead: "{name} 답을 빨리 드리려고, 동의해 주시면 카카오톡 메시지 글을 AI에 보내 답 초안을 먼저 써요. 답은 사장님이 확인하고 보내요.",
  noticeNoName: "이 가게",
  /** 고르기 — 동의 단추를 누른 대화만 AI 에 간다. 거부 방법(누르지 않기 · [AI 빼고])과 결과(사장님이 직접 · 답은 똑같이)를 함께 */
  noticeChoose: "만 14세 이상이고 동의하시면 아래 [14세 이상 · AI 동의]를 눌러 주세요. 누르지 않거나 [AI 빼고]를 누르면 AI 없이 사장님이 직접 답해요. 답은 똑같이 드려요.",
  noticeSensitive: "건강처럼 민감한 내용이 있으면 [AI 빼고]를 눌러 주세요.",
  /** 바로가기 단추 글(문서: 바로가기 · 버튼 글 14자) — 누르면 아래 말(…Say)이 손님 말로 나가고, 우리 값은 extra 로 온다 */
  consentButton: "14세 이상 · AI 동의",
  consentSay: "만 14세 이상이에요. AI 답 초안에 동의해요.",
  refuseButton: "AI 빼고",
  refuseSay: "AI 빼고 답해 주세요.",
  received: "메시지 잘 받았어요. 사장님이 확인하고 답해 드릴게요.",
  /** 한 연결에 1분 동안 너무 많이 옴 · 저장 실패 — 적지 못한 것을 '받았어요'라고 하지 않는다 */
  busy: "지금 메시지를 받지 못했어요. 잠시 후 다시 보내 주세요.",
  /** 채널 친구가 아닌 손님 — 사장님 답(Event API)은 채널을 추가한 손님에게만 간다 */
  addChannel: "카카오톡으로 답을 받으시려면 이 채널을 추가해 주세요.",
  consentAck: "고마워요. 궁금한 점을 보내 주시면 사장님이 확인하고 답해 드릴게요. 언제든 'AI 빼고'라고 보내 주시면 AI 없이 답해 드려요.",
  refusedAck: "알겠어요. AI 없이 사장님이 직접 답해 드릴게요.",
  /** 글도 사진도 없는 요청(손님이 채팅방에 들어오기만 함 등) — 받은 말이 없으니 '받았어요'라고 하지 않는다 */
  ask: "궁금한 점을 보내 주시면 사장님이 확인하고 답해 드릴게요.",
  /** 챗봇 관리자센터의 봇 테스트 요청 — 손님 대화를 만들지 않고 이 한 줄 */
  builderTest: "오늘창업과 연결됐어요.",
} as const;

/** 사장님 화면 — 손님 문의 목록 · 카카오 대화 */
export const KAKAO_UI = {
  badge: "카카오",
  who: "카카오 손님",
  noText: "(글 없이 보낸 메시지)",
  photo: "(사진 · 파일)",
  noticeSent: "AI 안내를 보냈어요",
  consentSaid: "손님이 만 14세 이상 · AI 초안에 동의했어요",
  refusedSent: "손님이 'AI 빼고'를 골라 확인 답을 보냈어요",
  youSaid: "보낸 답",
  open: "답할 문의",
  done: "처리 완료",
  markDone: "처리 완료로 표시",
  markOpen: "답할 문의로 되돌리기",
  replyLabel: "카카오 답",
  replyPlaceholder: "손님에게 보낼 답을 써 주세요",
  send: "카카오로 보내기",
  sending: "보내는 중이에요",
  sent: "카카오로 보냈어요.",
  /** 카카오가 접수했고 손님 채팅방에 닿기를 기다림(이벤트 블록이 우리 스킬을 부르면 '보냄') */
  accepted: "카카오에 보냈어요. 손님 채팅방에 닿으면 표시가 사라져요.",
  /** 같은 글이 이미 보냄 · 보내는 중 — 보낸 때와 상관없이 맞는 말('방금'이라 하지 않는다) */
  repeatNotSent: "같은 글을 이미 보냈어요. 다시 보내지 않았어요.",
  cost: "보내기 한 번에 15원(부가세 별도)이 가게 월렛에서 나가요.",
  noConsent: "손님이 AI 초안에 동의하지 않아 AI 초안을 쓰지 않았어요. 직접 답해 주세요.",
  beforeConsent: "동의 전에 온 메시지예요. 직접 답해 주세요.",
  noMessage: "사진 · 파일처럼 글이 아닌 메시지라 AI 초안을 쓰지 않았어요. 직접 답해 주세요.",
  sensitive: "건강처럼 민감한 내용이 있어 AI에 보내지 않았어요. 직접 답해 주세요.",
  stale: "새 메시지가 왔어요. 초안을 다시 쓸게요.",
  keyInvalid: "보내기 키가 맞지 않아요. 홈페이지 편집의 '카카오톡 채널'에서 키를 다시 넣어 주세요.",
  keyMissing: "보내기 키를 아직 넣지 않았어요. 홈페이지 편집의 '카카오톡 채널'에서 넣어 주세요.",
  /** 친구 아님 화면의 사장님 할 일 한 줄 */
  notFriendNext: "손님이 채널을 추가하고 다시 말을 보내면 여기서 보낼 수 있어요.",
  /** 카카오 손님은 연락처를 남기지 않는다 — 다른 길은 손님이 상담 연결을 눌렀을 때의 1:1 채팅뿐 */
  notFriend: "채널을 추가하지 않은 손님이라 카카오로 보낼 수 없어요. 손님이 상담 연결을 누르면 채널 관리자센터 1:1 채팅에서 답해 주세요.",
  wallet: "카카오 월렛 잔액이 없거나 봇에 연결되지 않았어요. 챗봇 관리자센터에서 월렛을 충전 · 연결해 주세요.",
  setup: "카카오 쪽 설정이 맞지 않아요. 홈페이지 편집의 '카카오톡 채널' 단계를 다시 확인해 주세요.",
  sendFailed: "보내지 못했어요. 잠시 후 다시 해 주세요. 계속 안 되면 채널 관리자센터에서 답해 주세요.",
  /** 문서로 확인한 사실만 — 닿았는지 모름 · 2분 안에는 같은 글을 다시 보내지 않는다(server.ts) */
  sendUnknown: "손님에게 닿았는지 확인하지 못했어요. 같은 글을 다시 보내기 전에 잠시 기다려 주세요.",
  tooLong: "답이 너무 길어요. 1,000자 안으로 줄여 주세요.",
  empty: "보낼 글을 써 주세요.",
  loadFailed: "카카오 대화를 불러오지 못했어요.",
  listFailed: "카카오 문의를 불러오지 못했어요. 새로고침해 주세요.",
  loading: "대화를 불러오고 있어요",
  sendBusy: "다른 화면에서 이 대화에 답을 보내는 중이에요. 잠시 뒤 대화를 다시 열어 확인해 주세요.",
  unknownMark: "손님에게 닿았는지 확인하지 못했어요.",
  site: "{name} 홈페이지",
  keyFix: "키 넣으러 가기",
  privacy: "손님 개인정보예요. 상담이 끝나면 외부로 옮기거나 공유하지 마세요.",
  loginAgain: "로그인이 풀렸어요. 다시 로그인해 주세요.",
} as const;

/** 사장님 화면 — 홈페이지 편집 '문의 알림 · 손님 문의'의 카카오 연결 칸(걸음마다 번호 · 복사할 값은 [복사]) */
export const KAKAO_CONNECT = {
  title: "카카오톡 채널 문의 받기",
  line: "카카오톡 채널로 온 손님 말을 '손님 문의'에 모으고, 여기서 바로 답해요.",
  start: "연결 시작",
  intro: "카카오 쪽 준비가 여러 걸음이에요. 한 번만 하면 돼요.",
  step1: "{center}에서 채널 {bizAuth}을 받아 주세요(사업자등록번호 필요 · 3~7영업일).",
  step2: "{developers}에서 앱을 만들어 같은 사업자로 {bizApp}으로 바꾸고, '{kakaoLogin}'을 켠 뒤 추가 기능 '{channelLink}'으로 채널을 이어 주세요.",
  step3: "{chatbot}에서 봇을 만들고 한 번 {deploy}한 뒤 운영 채널을 연결해 주세요.",
  step4: "'{skill}'을 하나 만들어 아래 주소를 '{skillUrl}' 칸에, 아래 이름과 값을 '{header}'에 넣어 주세요.",
  step5: "{fallback}의 봇 응답을 '{skillData}'으로 바꾸고 그 스킬을 골라 주세요.",
  step6: "블록을 하나 더 만들어 '{eventSetting}'에 아래 이벤트 이름을 넣고, 봇 응답을 같은 스킬의 '{skillData}'으로 한 뒤 {deploy}해 주세요.",
  step7: "{wallet}을 만들어 충전(1,000원부터)하고 봇에 연결해 주세요. 답 한 번에 15원(부가세 별도)이에요.",
  step8: "{developers} 앱의 '{appKeys}'에서 '{restKey}'를 복사해 아래에 붙여넣어 주세요.",
  step9: "손님이 사람과 바로 이야기하려면 {center} 채팅 설정에서 '{oneToOne}'을 켜 주세요. '{kanana}'는 챗봇과 같이 쓸 수 없어 꺼 주세요.",
  urlLabel: "받는 주소",
  headerNameLabel: "헤더 이름",
  headerValueLabel: "헤더 값",
  eventLabel: "이벤트 이름",
  copy: "복사",
  copied: "복사했어요.",
  showValue: "값 보기",
  hideValue: "값 가리기",
  keyLabel: "보내기 키",
  keyPlaceholder: "영문 · 숫자로 된 키",
  showKey: "키 보기",
  hideKey: "키 가리기",
  saveKey: "키 저장",
  keySaved: "키를 저장했어요.",
  keyBad: "키 모양이 맞지 않아요. 카카오 디벨로퍼스에서 복사한 그대로 붙여넣어 주세요.",
  waiting: "연결을 기다려요. 손님이 채널 채팅방에 말을 보내면 연결돼요.",
  live: "연결됐어요.",
  liveTag: "연결됨",
  keyNeeded: "보내기 키를 넣으면 여기서 답할 수 있어요.",
  keyInvalid: "보내기 키가 맞지 않아요. 키를 다시 넣어 주세요.",
  aiOff: "AI 답 초안을 켜면 카카오 문의에도 초안을 써 둬요.",
  disconnect: "연결 끊기",
  disconnectConfirm: "끊으면 받은 카카오 문의도 지워져요. 끊을까요?",
  disconnectYes: "끊기",
  disconnected: "연결을 끊었어요.",
  loginFirst: "로그인한 뒤 연결할 수 있어요.",
  unavailable: "지금은 연결할 수 없어요. 잠시 후 다시 해 주세요.",
  failed: "잠시 후 다시 해 주세요.",
} as const;

/** 길(route)이 돌려주는 한 줄 — 코드 → 말 */
export const KAKAO_ROUTE_MESSAGES = {
  KAKAO_OFF: "지금은 쓸 수 없는 기능이에요.",
  INVALID_REQUEST: "요청을 확인해 주세요.",
  PROJECT_NOT_FOUND: "홈페이지를 찾을 수 없어요.",
  THREAD_NOT_FOUND: "대화를 찾을 수 없어요. 새로고침해 주세요.",
  NOT_CONNECTED: "카카오톡 채널이 연결돼 있지 않아요.",
  ACCOUNT_LOGIN_REQUIRED: KAKAO_CONNECT.loginFirst,
  VAULT_UNAVAILABLE: KAKAO_CONNECT.unavailable,
  KEY_FORMAT: KAKAO_CONNECT.keyBad,
  KEY_MISSING: KAKAO_UI.keyMissing,
  KEY_INVALID: KAKAO_UI.keyInvalid,
  NOT_FRIEND: KAKAO_UI.notFriend,
  WALLET: KAKAO_UI.wallet,
  SETUP: KAKAO_UI.setup,
  SEND_FAILED: KAKAO_UI.sendFailed,
  SEND_UNKNOWN: KAKAO_UI.sendUnknown,
  SEND_BUSY: KAKAO_UI.sendBusy,
  TEXT_EMPTY: KAKAO_UI.empty,
  TEXT_TOO_LONG: KAKAO_UI.tooLong,
  KAKAO_FAILED: KAKAO_CONNECT.failed,
} as const;
export type KakaoRouteCode = keyof typeof KAKAO_ROUTE_MESSAGES;

/** {이름} 자리 채우기 */
export function fillKakao(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? values[key] : whole));
}

/** 안내의 머리 두 줄(제목 · 가게 이름 + 은/는) — 손님에게 가는 안내(notice.ts)와 확인 화면 자료(fixture.ts)가 같은 글을 쓴다 */
export function kakaoNoticeHead(businessName: string): string {
  const name = businessName.trim() || KAKAO_CUSTOMER.noticeNoName;
  return [KAKAO_CUSTOMER.noticeTitle, fillKakao(KAKAO_CUSTOMER.noticeLead, { name: withEunNeun(name) })].join("\n");
}
