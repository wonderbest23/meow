/*
 * 네이버 톡톡 문의 받기 — 사장님 · 손님이 읽는 말 한 곳. 화면 · 길(route)에는 한국어를 직접 쓰지 않는다(한국어 글자 수 톱니 — app/ · components/).
 * 쉬운 말 · 짧게. 기술 말은 쓰지 않는다(data/talk/customer-words.json) — 다만 사장님이 톡톡 파트너센터에서 찾아 눌러야 하는 메뉴 이름(PARTNER_MENU)은
 * 그 화면에 적힌 그대로 둔다(우리 말이 아니라 네이버 화면의 이름이다 — scripts/rule-talktalk.test.ts 가 이 표만 빼고 본다).
 */
import { withEunNeun } from "../josa";

/** 톡톡 파트너센터 화면에 적힌 메뉴 이름 그대로(https://github.com/navertalk/chatbot-api) */
export const PARTNER_MENU = {
  center: "톡톡 파트너센터",
  devTools: "개발자도구 > API 설정",
  eventUrl: "Event 받을 URL",
  events: "Event 선택",
  sendKey: "보내기 API",
  create: "생성",
} as const;

/**
 * 손님(톡톡 사용자)이 AI 를 빼 달라는 말 — 낱말 표만 여기, 읽는 법(문법)은 lib/cs-talktalk/events.ts isRefusal.
 * 거절은 글 읽기보다 단추가 먼저다: 안내에 [AI 빼고] 빠른 답 단추(config.ts TALKTALK_REFUSE_CODE)를 달고, 그 단추로 온 말은 글과 상관없이 거절이다.
 * 글로 쓴 거절은 이 표 하나로 만든 문법이다:
 *   ① [AI 말(ai)] + [조사 · 짧은 말 0~5개(particles · fillers)] + [거절 술어(predicates)]  — 'AI에 보내지 마세요' · 'GPT 빼고' · '봇 말고 사람'
 *   ② 안내를 보낸 대화에서만: 첫 마디가 홀로 쓴 거절(alone)                                   — '동의하지 않습니다' · '거부할게요'
 *   ③ 사람을 찾는 말: [사람 말(people)] + [조사] + ['직접'] + [술어(peopleAsk)]               — '사람이 답해 주세요' · '상담사 연결'
 *      · [insteadOf] + [insteadPeople]                                                        — '기계 말고 사람이요'
 *   ④ [AI 앞 말(before)] + [AI 말]                                                          — 'no AI'
 *   거절이 아닌 꼴(events.ts 가 술어 뒤를 본다): 물음 · 조건('…나요?' · '…까요' · '…면' · '…도' — 다만 '…면 해요 · 좋겠어요', '…도 돼요'는 바람이라 거절) ·
 *   두 번 부정('싫지 않' · '빼지 마' · '거부 안 해요') ·
 *   '없이' 뒤 기간(notAfterWithout — '답변 없이 3일째') · '안' 뒤 '내'('사용 안내' — 술어 표에 '안' 홀로는 없다).
 *   영문(ai · gpt · chatgpt)은 앞뒤가 영문자가 아닐 때만(Thai · Chai · Dubai 는 아니다), 한 글자 한국어 말(봇)은 앞이 한글이 아닐 때만(로봇 아님).
 *   낱말 속 빈칸은 띄어 써도 붙여 써도 된다.
 * 안내가 손님에게 알려 준 거절 말(TALK_CUSTOMER.noticeRefuse 의 '…')과 안내가 쓴 동사(noticeLead 의 'AI에 보내')는
 * 규칙 시험이 그 글에서 읽어 반드시 잡히는지 본다(scripts/rule-talktalk.test.ts 10 · 18).
 */
export const REFUSAL_WORDS = {
  /** AI 를 가리키는 말(영문 ai · a.i 는 events.ts 가 따로 본다 — 영문 낱말은 소문자로) */
  ai: ["에이아이", "인공지능", "챗봇", "봇", "챗gpt", "챗지피티", "지피티", "chatgpt", "gpt", "자동 답변", "자동 답장", "자동응답", "자동 응답", "자동 상담",
    "클로드", "claude", "제미나이", "gemini"],
  /** AI 말 앞에 와서 거절이 되는 말('no AI' · '노 AI') */
  before: ["no", "노"],
  /** AI 말 바로 뒤에 붙는 조사 */
  particles: [
    "에게는", "한테는", "에게", "한테", "께서", "에는", "에서", "으로는", "로는", "으로", "이랑", "하고", "쪽은", "쪽",
    "께", "에", "랑", "은", "는", "을", "를", "이", "가", "로", "도", "만", "의", "와", "과",
  ],
  /** AI 말과 거절 술어 사이에 와도 되는 짧은 말(뒤에 조사가 붙어도 된다) */
  fillers: [
    "좀", "답변", "답장", "답", "응대", "상담", "사용", "이용", "초안", "그냥", "제발", "꼭", "절대", "제", "저는", "전",
    "글", "메시지", "메세지", "문의", "내용", "대화", "말", "정보", "전송", "동의", "받기", "받는 거", "쓰기", "쓰는 거",
  ],
  /** 거절 술어 — 빈칸은 띄어 써도 붙여 써도 된다. '안' 홀로는 두지 않는다('사용 안내') */
  predicates: [
    "빼", "뺴", "뺄", "뺀", "뺍", "말고", "말구", "말아", "없이", "제외", "거부", "거절", "사절", "싫", "노노", "됐어", "필요 없",
    "쓰지 마", "쓰지 말", "사용하지 마", "사용하지 말", "하지 마", "하지 말", "보내지 마", "보내지 말", "넘기지 마", "넘기지 말",
    "전달하지 마", "전달하지 말", "전송하지 마", "전송하지 말", "맡기지 마", "맡기지 말",
    "안 쓰", "안 써", "안 씀", "안 쓸", "안 사용", "안 했으면", "안 하셨으면", "안 해", "안 하", "안 함", "안 할",
    "안 돼", "안 되", "안 됨", "안 보내", "안 넘기", "못 하", "못 해",
    "안 해 주셨으면", "안 써 주셨으면", "안 썼으면", "삭제", "꺼 주", "끄고", "끄세", "no", "x",
    "원하지 않", "원치 않", "원하지 안", "원치 안", "동의하지 않", "동의 못", "하지 않",
  ],
  /** '없이' 뒤에 오면 거절이 아니다(기간 — 'AI 답변 없이 3일째예요'). 숫자는 events.ts 가 따로 본다 */
  notAfterWithout: ["며칠", "몇", "하루", "이틀", "사흘", "나흘", "일주", "한 달", "오래", "계속", "벌써"],
  /** 안내를 보낸 대화에서 첫 마디로 홀로 쓴 거절('동의하지 않습니다' · '거부할게요') */
  alone: ["동의하지 않", "동의 안 해", "동의 안 하", "동의 안 함", "동의 안 할", "동의 못", "동의 안 됨", "거부", "거절", "사절", "원하지 않", "원치 않", "싫"],
  /** 홀로 쓴 거절 앞에 와도 되는 말 */
  aloneLead: ["아니요", "아뇨", "아니오", "저는", "전", "저", "음", "네"],
  /** 사람을 찾는 말 — AI 대신 사람이 답해 달라는 뜻 */
  people: ["진짜 사람", "실제 사람", "사람", "상담사", "상담원", "직원", "사장님", "주인"],
  peopleAsk: ["답해", "답변해", "답장해", "대답해", "응대해", "상담", "연결", "대화하", "대화할", "얘기하", "이야기하", "봐 주", "봐주"],
  /** '○○ 말고 사람' — 무엇이든 그 대신 사람을 찾는 말('기계 말고 사람이요') */
  insteadOf: ["말고", "말구", "빼고", "대신"],
  /** 위 꼴에서 찾는 사람(사장님 · 직원은 '커피 말고 사장님 추천'처럼 다른 뜻이 많아 넣지 않는다) */
  insteadPeople: ["진짜 사람", "실제 사람", "사람"],
} as const;

/** 손님에게 톡톡으로 가는 말 */
export const TALK_CUSTOMER = {
  noticeTitle: "[AI 답 초안 안내]",
  /** {name}: 가게 이름 + 은 · 는(받침에 맞춰 talkNoticeHead 가 붙인다 — '은(는)'처럼 둘 다 적지 않는다) */
  noticeLead: "{name} 답을 빨리 드리려고 톡톡 메시지 글을 AI에 보내 답 초안을 먼저 써요. 답은 사장님이 확인하고 보내요.",
  /** 가게 이름이 비었을 때 */
  noticeNoName: "이 가게",
  noticeItems: "1. 보내는 글: 메시지 글(글 속 번호 · 메일은 가려요. 일부 남을 수 있어요)",
  /** {to} {country} {contact} */
  noticeTo: "2. 받는 곳 · 나라: {to} · {country} ({contact})",
  noticeWhen: "3. 보내는 때 · 방법: 사장님이 메시지를 열 때, 암호화된 통신으로",
  /**
   * {days}: 받는 곳이 잘못 쓰임을 막으려 두는 기록의 날 수 — 플랫폼 처리방침(defaultPlatformLegalSettings.overseasRetention)의 '최대 N일'에서 읽는다(notice.ts).
   * 처리방침 문장을 그대로 붙이지 않는다(이미지 생성 얘기는 톡톡 손님과 상관없다) — 같은 약속을 해요체로 짧게.
   */
  noticePurpose: "4. 쓰는 곳 · 보관: 답 초안 쓰기에만 써요. 글은 저장하지 않게 보내고, 잘못 쓰임을 막는 기록만 최대 {days}일 둬요(법이 정하면 더 길 수 있어요)",
  /** 민감한 글은 손님의 선택이 먼저다 — 자동 판별(lib/cs-reply/sensitive.ts)은 놓칠 수 있어 뒤를 받칠 뿐(홈페이지 안내 VISITOR_NOTICE 와 같은 약속) */
  noticeRefuse: "건강처럼 민감한 내용이 있거나 원하지 않으시면 아래 [AI 빼고]를 누르거나 'AI 빼고'라고 보내 주세요. 답은 똑같이 드려요.",
  /** 안내 아래 빠른 답 단추 글(톡톡 퀵 버튼 title — 10자까지). 누르면 이 글과 TALKTALK_REFUSE_CODE 가 함께 온다 */
  refuseButton: "AI 빼고",
  refusedAck: "알겠어요. AI 없이 사장님이 직접 답해 드릴게요.",
} as const;

/** 사장님 화면 — 손님 문의 목록 · 톡톡 대화 */
export const TALK_UI = {
  badge: "톡톡",
  who: "톡톡 손님",
  noText: "(글 없이 보낸 메시지)",
  photo: "(사진)",
  sticker: "(스티커)",
  card: "(카드 메시지)",
  noticeSent: "AI 안내를 보냈어요",
  partnerSaid: "파트너센터에서 보낸 답",
  youSaid: "보낸 답",
  open: "답할 문의",
  done: "처리 완료",
  markDone: "처리 완료로 표시",
  markOpen: "답할 문의로 되돌리기",
  replyLabel: "톡톡 답",
  replyPlaceholder: "손님에게 보낼 답을 써 주세요",
  send: "톡톡으로 보내기",
  sending: "보내는 중이에요",
  sent: "톡톡으로 보냈어요.",
  minor: "만 14세 미만 손님이라 AI 초안을 쓰지 않아요. 직접 답해 주세요.",
  beforeNotice: "AI 안내를 보기 전에 온 메시지예요. 직접 답해 주세요.",
  noMessage: "사진 · 스티커처럼 글이 아닌 메시지라 AI 초안을 쓰지 않았어요. 직접 답해 주세요.",
  sensitive: "건강처럼 민감한 내용이 있어 AI에 보내지 않았어요. 직접 답해 주세요.",
  stale: "새 메시지가 왔어요. 초안을 다시 쓸게요.",
  keyInvalid: "보내기 키가 맞지 않아요. 홈페이지 편집의 '네이버 톡톡'에서 키를 다시 넣어 주세요.",
  keyMissing: "보내기 키를 아직 넣지 않았어요. 홈페이지 편집의 '네이버 톡톡'에서 넣어 주세요.",
  sendFailed: "보내지 못했어요. 잠시 후 다시 해 주세요. 계속 안 되면 톡톡 파트너센터에서 답해 주세요.",
  sendUnknown: "보냈는지 확인하지 못했어요. 다시 보내기 전에 톡톡 파트너센터 대화창에서 확인해 주세요.",
  tooLong: "답이 너무 길어요. 2,000자 안으로 줄여 주세요.",
  empty: "보낼 글을 써 주세요.",
  loadFailed: "톡톡 대화를 불러오지 못했어요.",
  listFailed: "톡톡 문의를 불러오지 못했어요. 새로고침해 주세요.",
  loading: "대화를 불러오고 있어요",
  refusedSent: "손님이 'AI 빼고'를 보내 확인 답을 보냈어요",
  standby: "파트너센터에서 상담 중인 대화라 AI 초안을 쓰지 않았어요. 직접 답해 주세요.",
  /** 손님이 [안심번호로 상담요청하기]를 누름 — {number} {until} */
  vphone: "안심번호로 전화 상담을 요청했어요: {number} ({until}까지)",
  vphoneOnly: "(안심번호 전화 상담 요청)",
  sendBusy: "다른 화면에서 이 대화에 답을 보내는 중이에요. 잠시 뒤 대화를 다시 열어 확인해 주세요.",
  /** 보낸 답 아래 — 갔는지 모름(시간 넘음 · 보낸 뒤 끊김) */
  unknownMark: "갔는지 확인하지 못했어요. 톡톡 파트너센터 대화창에서 확인해 주세요.",
  /** {name}: 가게 이름 */
  site: "{name} 홈페이지",
  keyFix: "키 넣으러 가기",
  loginAgain: "로그인이 풀렸어요. 다시 로그인해 주세요.",
  privacy: "손님 개인정보예요. 상담이 끝나면 외부로 옮기거나 공유하지 마세요.",
} as const;

/** 사장님 화면 — 홈페이지 편집 '문의 알림 · 손님 문의'의 톡톡 연결 칸 */
export const TALK_CONNECT = {
  title: "네이버 톡톡 문의 받기",
  line: "톡톡으로 온 손님 말을 '손님 문의'에 모으고, 여기서 바로 답해요.",
  start: "연결 시작",
  step1: "아래 주소를 복사해 {center} > {devTools}의 '{eventUrl}' 칸에 붙여넣어 주세요.",
  copy: "주소 복사",
  copied: "복사했어요.",
  step2: "'{events}'에서 send · open · echo 를 켜 주세요.",
  step3: "'{sendKey}'에서 [{create}]을 눌러 나온 키를 아래에 붙여넣어 주세요.",
  keyLabel: "보내기 키",
  keyPlaceholder: "ct_로 시작하는 키",
  saveKey: "키 저장",
  keySaved: "키를 저장했어요.",
  keyBad: "키 모양이 맞지 않아요. 파트너센터에서 복사한 그대로 붙여넣어 주세요.",
  step4: "톡톡 쇼핑챗봇 · AI FAQ · 챗봇 빌더를 쓰고 있다면 꺼 주세요(한 계정에 챗봇 하나만 돼요).",
  waiting: "연결을 기다려요. 톡톡에서 손님이 대화창을 열면 연결돼요.",
  live: "연결됐어요.",
  liveTag: "연결됨",
  keyNeeded: "보내기 키를 넣으면 여기서 답할 수 있어요.",
  keyInvalid: "보내기 키가 맞지 않아요. 키를 다시 넣어 주세요.",
  aiOff: "AI 답 초안을 켜면 톡톡 문의에도 초안을 써 둬요.",
  disconnect: "연결 끊기",
  disconnectConfirm: "끊으면 받은 톡톡 문의도 지워져요. 끊을까요?",
  disconnectYes: "끊기",
  disconnected: "연결을 끊었어요.",
  loginFirst: "로그인한 뒤 연결할 수 있어요.",
  unavailable: "지금은 연결할 수 없어요. 잠시 후 다시 해 주세요.",
  failed: "잠시 후 다시 해 주세요.",
} as const;

/** 길(route)이 돌려주는 한 줄 — 코드 → 말 */
export const TALK_ROUTE_MESSAGES = {
  TALKTALK_OFF: "지금은 쓸 수 없는 기능이에요.",
  INVALID_REQUEST: "요청을 확인해 주세요.",
  PROJECT_NOT_FOUND: "홈페이지를 찾을 수 없어요.",
  THREAD_NOT_FOUND: "대화를 찾을 수 없어요. 새로고침해 주세요.",
  NOT_CONNECTED: "네이버 톡톡이 연결돼 있지 않아요.",
  ACCOUNT_LOGIN_REQUIRED: TALK_CONNECT.loginFirst,
  VAULT_UNAVAILABLE: TALK_CONNECT.unavailable,
  KEY_FORMAT: TALK_CONNECT.keyBad,
  KEY_MISSING: TALK_UI.keyMissing,
  KEY_INVALID: TALK_UI.keyInvalid,
  SEND_FAILED: TALK_UI.sendFailed,
  SEND_UNKNOWN: TALK_UI.sendUnknown,
  SEND_BUSY: TALK_UI.sendBusy,
  TEXT_EMPTY: TALK_UI.empty,
  TEXT_TOO_LONG: TALK_UI.tooLong,
  TALKTALK_FAILED: TALK_CONNECT.failed,
} as const;
export type TalkRouteCode = keyof typeof TALK_ROUTE_MESSAGES;

/** {이름} 자리 채우기 */
export function fillTalk(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? values[key] : whole));
}

/** 안내의 머리 두 줄(제목 · 가게 이름 + 은/는) — 손님에게 가는 안내(notice.ts)와 확인 화면 자료(fixture.ts)가 같은 글을 쓴다 */
export function talkNoticeHead(businessName: string): string {
  const name = businessName.trim() || TALK_CUSTOMER.noticeNoName;
  return [TALK_CUSTOMER.noticeTitle, fillTalk(TALK_CUSTOMER.noticeLead, { name: withEunNeun(name) })].join("\n");
}
