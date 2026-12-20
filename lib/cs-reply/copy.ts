/*
 * 홈페이지 문의 AI 답 초안 — 사장님 · 손님이 읽는 말 한 곳. 화면 · 길(route)에는 한국어를 직접 쓰지 않는다(한국어 글자 수 톱니 — app/ · components/).
 * 쉬운 말 · 짧게. 기술 말(서버 · 링크 · API …)은 쓰지 않는다 — scripts/rule-inquiry-reply.test.ts 가 data/talk/customer-words.json 의 낱말로 본다.
 */

/** 사장님 확인이 필요한 까닭 — 코드가 정한 이름만 화면에 보인다(AI 가 쓴 까닭 글은 보이지 않는다: 손님 글로 AI 를 꾀어 사장님 화면에 말을 넣는 길을 막는다) */
export const REPLY_REASONS = {
  price: "가격이 홈페이지에 없어요",
  schedule: "날짜 · 시간을 정해야 해요",
  booking: "예약을 잡아야 해요",
  refund: "환불 · 취소 문의예요",
  complaint: "불편을 말한 문의예요",
  custom: "따로 정할 일이에요",
  not_in_facts: "홈페이지에 없는 내용을 물었어요",
  numbers: "홈페이지에 없는 숫자가 있어요",
  promise: "약속하는 말이 있어요",
  promo: "손님이 묻지 않은 홍보 말이 있어요",
  followup: "다시 연락드린다고 적었어요",
  wording: "AI가 쓴 티가 나는 말이 있어요",
} as const;
export type ReplyReason = keyof typeof REPLY_REASONS;
/** AI 가 고를 수 있는 까닭(나머지는 코드 검사가 붙인다 — lib/cs-reply/gate.ts) */
export const MODEL_REASONS = ["price", "schedule", "booking", "refund", "complaint", "custom", "not_in_facts"] as const satisfies readonly ReplyReason[];
export const GATE_REASONS = ["numbers", "promise", "promo", "followup", "wording"] as const satisfies readonly ReplyReason[];

/** 사장님 화면 — 손님 문의 상세 · 홈페이지 편집기 '문의 알림 · 손님 문의' */
export const REPLY_UI = {
  tag: "AI 초안",
  writing: "AI가 답 초안을 쓰고 있어요",
  check: "보내기 전에 확인해 주세요",
  unknownTitle: "확인할 것",
  editHint: "보내기 전에 고쳐도 돼요.",
  sendSms: "문자로 보내기",
  sendMail: "메일로 보내기",
  regenerate: "다시 쓰기",
  /** 고친 글이 있을 때 [다시 쓰기]를 누르면 — 같은 자리에 한 줄 확인 */
  regenConfirm: "고친 글이 새 초안으로 바뀌어요.",
  regenAnyway: "그래도 다시 쓰기",
  failed: "답 초안을 쓰지 못했어요.",
  retryFailed: "새 초안을 쓰지 못했어요. 지금 초안은 그대로예요.",
  limit: "오늘 쓸 수 있는 AI 답 초안을 다 썼어요. 내일 다시 쓸 수 있어요.",
  refused: "손님이 AI 초안을 원하지 않았어요. 직접 답해 주세요.",
  sensitive: "건강처럼 민감한 내용이 있어 AI에 보내지 않았어요. 직접 답해 주세요.",
  noMessage: "문의 글이 없어 초안을 쓰지 않았어요.",
  notPublished: "홈페이지를 공개한 뒤부터 쓸 수 있어요.",
  offLine: "다음 문의부터 AI가 답 초안을 써 둘 수 있어요.",
  turnOn: "켜기",
  switchTitle: "AI 답 초안 받기",
  switchLine: "새 문의를 열면 홈페이지 내용으로 AI가 답 초안을 써 둬요. 보내기 전에 고칠 수 있어요.",
  ownerNotice: "켜면 새 문의의 글(이름 · 연락처 칸은 빼고, 글 속 번호 · 메일은 가려서 — 일부 남을 수 있어요)과 홈페이지에 공개한 내용을 AI 회사 Anthropic(미국)에 보내 답 초안을 써요. 홈페이지 개인정보처리방침에 이 내용이 저절로 붙고, 손님은 문의할 때 거절할 수 있어요.",
  switchOn: "AI 답 초안을 켰어요. 다음 문의부터 써 둬요.",
  switchOff: "AI 답 초안을 껐어요.",
  loginFirst: "로그인한 뒤 켤 수 있어요.",
  loadFailed: "AI 답 초안을 불러오지 못했어요.",
  tryLater: "잠시 후 다시 해 주세요.",
} as const;

/** 손님(홈페이지 방문자)이 문의 양식에서 보는 말 — 자동 가리기 · 민감 판별은 놓칠 수 있어, 민감한 글은 손님의 선택이 먼저다 */
const OPT_OUT = "AI 초안 쓰지 않기";
export const VISITOR_NOTICE = {
  line: `답을 빨리 드리려고 문의 글을 AI(Anthropic, 미국)에 보내 답 초안을 먼저 써요. 이름 · 연락처 칸은 보내지 않고 글 속 번호 · 메일은 가려요(일부 남을 수 있어요). 건강처럼 민감한 내용이 있으면 '${OPT_OUT}'를 골라 주세요. 답은 사장님이 확인하고 보내요.`,
  /** 동의 근거(lib/cs-reply/config.ts CS_REPLY_BASIS = "consent")일 때 */
  lineConsent: "동의하시면 답을 빨리 드리려고 문의 글을 AI(Anthropic, 미국)에 보내 답 초안을 먼저 써요. 이름 · 연락처 칸은 보내지 않고 글 속 번호 · 메일은 가려요(일부 남을 수 있어요). 건강처럼 민감한 내용이 있으면 동의하지 마세요. 답은 사장님이 확인하고 보내요.",
  optOut: OPT_OUT,
  optIn: "AI 답 초안 쓰기에 동의(선택)",
  refusedNote: "고르면 AI에 보내지 않아요. 문의 접수와 답은 똑같아요.",
  optInNote: "동의하지 않아도 문의 접수와 답은 똑같아요.",
} as const;

/** 길(route)이 돌려주는 한 줄 — 코드 → 말 */
export const REPLY_ROUTE_MESSAGES = {
  CS_REPLY_OFF: "지금은 쓸 수 없는 기능이에요.",
  INVALID_REQUEST: "요청을 확인해 주세요.",
  PROJECT_NOT_FOUND: "홈페이지를 찾을 수 없어요.",
  LEAD_NOT_FOUND: "문의를 찾을 수 없어요. 새로고침해 주세요.",
  ACCOUNT_LOGIN_REQUIRED: "로그인한 뒤 켤 수 있어요.",
  REPLY_FAILED: "잠시 후 다시 해 주세요.",
} as const;
export type ReplyRouteCode = keyof typeof REPLY_ROUTE_MESSAGES;
