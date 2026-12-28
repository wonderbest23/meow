/*
 * 친구(계정끼리) · 사람별 공개 범위 · 한 사람 막기 — 스위치와 글(화면 · 서버가 함께 읽는다, 서버 것을 가져오지 않는다).
 * 스위치 PEOPLE_FRIENDS_ENABLED 가 "1" 이면 로그인한 모든 계정에게 보인다(운영자만으로 짓지 않는다 — 2026-12-06 사장님 · 기본 꺼짐: 표 적용 전).
 * 합성 미리보기에서는 시험 쿠키 syn_friends=1 로도 켠다(두 계정 흐름을 미리보기에서 눌러 보게).
 * '남의 AI 와 대화'는 이번에 자리(자료 꼴 · 문)만 — 스위치 PEOPLE_AGENT_CHAT_ENABLED 는 어디에도 켜지 않는다(lib/people/peer-agent.ts).
 * 규칙 시험: scripts/people-friends.test.ts · 화면 규칙 scripts/ui-rules.d/people-friends.mjs
 */
type Env = Record<string, string | undefined>;

export const PEOPLE_FRIENDS_ENV = "PEOPLE_FRIENDS_ENABLED";
export const PEOPLE_FRIENDS_PREVIEW_COOKIE = "syn_friends";
export const PEOPLE_AGENT_CHAT_ENV = "PEOPLE_AGENT_CHAT_ENABLED";
export const ADD_FRIEND_HREF = "/plan/people/add";

export const FRIEND_LIMITS = {
  /** 한 계정이 가질 수 있는 줄(친구 · 보낸 요청 · 받은 요청 · 막은 사람 모두) */
  linksMax: 300,
  /** 하루에 보내는 친구 요청 */
  requestsPerDay: 20,
  /** 초대 링크가 살아 있는 시간 */
  inviteTtlMs: 7 * 24 * 60 * 60 * 1000,
  /** 친구에게 보일 이름 */
  nameMax: 40,
  /** 이 사람에게 내 AI 가 말하지 말 것(한 마디) */
  briefMax: 300,
} as const;

export const peopleFriendsEnabled = (env: Env = process.env) => env[PEOPLE_FRIENDS_ENV] === "1";
/** 켜져 있는가 — 스위치 "1" 또는 합성 미리보기의 시험 쿠키(쿠키는 서버가 합성 미리보기에서만 읽는다) */
export const peopleFriendsOn = (input: { env?: Env; previewCookie?: boolean } = {}) =>
  peopleFriendsEnabled(input.env ?? process.env) || input.previewCookie === true;
export const peopleAgentChatEnabled = (env: Env = process.env) => env[PEOPLE_AGENT_CHAT_ENV] === "1";

/** 줄의 상태 — 내 쪽에서 본 것 */
export const LINK_STATES = ["sent", "received", "friends", "blocked"] as const;
export type LinkState = (typeof LINK_STATES)[number];

/** 화면이 받는 줄 — 상대 계정 식별값은 없다(이 계정에서만 뜻이 있는 번호 link) */
export type FriendView = { link: string; name: string; state: LinkState; level: 1 | 2 | 3 | 4; /** 이 친구에게 내 AI 가 말하지 말 것 — 친구 줄에만, 나만 본다 */ brief: string; at: string };

export const FRIENDS_TEXT = {
  section: "친구",
  invite: "친구 초대 링크",
  inviteTitle: "친구 초대",
  inviteLine: "링크를 받은 사람이 요청을 보내고, 내가 수락하면 친구가 돼요.",
  inviteName: "친구에게 보일 내 이름",
  inviteMake: "링크 만들기",
  inviteCopy: "링크 복사",
  inviteCopied: "복사했어요",
  inviteExpires: "7일 동안 쓸 수 있어요.",
  received: "받은 요청",
  sent: "보낸 요청",
  waiting: "수락을 기다려요",
  accept: "수락",
  decline: "거절",
  cancel: "요청 취소",
  /** 빈 상태 = 짧은 사실 한 줄 — '초대 링크를 보내 보세요'는 머리줄 [친구 초대 링크] 단추가 말한다(2026-12-11 사장님 '쓸데없는 문구는 없어졌으면' · scripts/rule-card-text-plain.test.ts 16) */
  empty: "아직 친구가 없어요.",
  blockedList: "차단한 사람",
  unblock: "차단 해제",
  level: "말해도 되는 범위",
  levelLine: "이 친구에게 내 AI가 나에 대해 어디까지 말할지 정해요.",
  brief: "이 친구에게 비공개할 내용",
  briefHint: "예: 가게 매출 이야기는 하지 마",
  briefSave: "저장",
  briefSaved: "저장했어요",
  remove: "친구 삭제",
  block: "이 사람 차단",
  blockLine: "차단하면 친구가 삭제되고, 이 사람은 나에게 요청을 보낼 수 없어요.",
  blockConfirm: "차단",
  back: "돌아가기",
  addTitle: "친구 요청",
  addLine: (name: string) => `${name}님이 보낸 초대 링크예요.`,
  addName: "상대에게 보일 내 이름",
  addSend: "친구 요청 보내기",
  addSent: "요청을 보냈어요. 상대가 수락하면 친구가 돼요.",
  addFriends: "이미 친구예요.",
  addBack: "사람으로",
} as const;

export const FRIENDS_ERROR: Record<string, string> = {
  FRIEND_INVITE_INVALID: "링크가 맞지 않아요. 새 링크를 받아 주세요.",
  FRIEND_INVITE_EXPIRED: "링크가 지났어요. 새 링크를 받아 주세요.",
  FRIEND_SELF: "내 링크예요. 친구에게 보내 주세요.",
  FRIEND_UNAVAILABLE: "이 사람에게는 요청을 보낼 수 없어요.",
  FRIEND_DAILY_LIMIT: "오늘은 요청을 더 보낼 수 없어요.",
  FRIEND_TOO_MANY: "사람이 너무 많아요. 정리한 뒤 다시 해 주세요.",
  FRIEND_NOT_FOUND: "이미 바뀐 줄이에요. 다시 열어 주세요.",
  FRIEND_NAME: "이름을 1~40자로 적어 주세요.",
  FRIEND_BRIEF: "300자까지 적어 주세요.",
  FRIEND_NOT_READY: "친구 기능을 준비 중이에요.",
};
export const friendsError = (code: string | null | undefined) => (code && FRIENDS_ERROR[code]) || "잠시 뒤 다시 해 주세요.";
