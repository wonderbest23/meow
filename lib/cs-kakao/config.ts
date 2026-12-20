/*
 * 카카오톡 채널 문의 받기 — 설정 한 곳(2026-12-20 사장님 "응 전부 니추천대로할게": 홈페이지 문의 → 네이버 톡톡 → 카카오 채널 → 인스타 순서의 셋째).
 *
 * 하는 일: 가게의 카카오톡 채널에 붙인 챗봇(챗봇 관리자센터)의 폴백 · 웰컴 블록에 우리 '스킬' 주소를 걸면, 손님이 채널 채팅방에 보낸 말이 '손님 문의'에 모인다.
 *   사장님이 열면 홈페이지 AI 답 초안(lib/cs-reply)과 같은 엔진이 초안을 쓰고, 사장님이 [카카오로 보내기]를 누르면 카카오 Event API 로 나간다.
 * 하지 않는 일: 받는 길에서 AI 부르기(카카오는 같은 요청에 5초 안에 답을 기다린다 — 정해 둔 한 줄만 답한다) · 손님 말에 혼자 답하기.
 *
 * AI 로 가는 길은 '고르기'가 먼저다 — 카카오 스킬 요청에는 나이가 없다(공식 문서 SkillPayload 의 userRequest.user 에 나이 칸이 없다).
 *   그래서 첫 안내의 바로가기 단추 [14세 이상 · AI 동의]를 손님이 누른 대화만 AI 에 간다. 고르지 않은 대화 · [AI 빼고]를 누르거나 글로 거절한 대화 ·
 *   안내 전 말 · 동의 전 말은 AI 에 가지 않는다. 상담 연결(1:1 채팅) 뒤의 말은 카카오가 우리에게 보내지 않는다.
 *   단추 값은 손님 글과 헷갈리지 않는 고정 값(KAKAO_CONSENT_CODE · KAKAO_REFUSE_CODE)을 바로가기의 extra 로 넘긴다 — 손님이 같은 글을 쳐도 그 값은 오지 않는다.
 *
 * 스위치 CS_KAKAO_ENABLED — 처리방침 · 약관 줄과 함께 켜는 PR(사장님 "병합해") 전까지 운영에서 꺼 둔다. 꺼지면 받는 길 · 화면 모두 없던 것과 같다(404).
 *   보관 정리만은 스위치와 상관없이 기한대로 돈다(retention.ts).
 * 공식 문서: https://kakaobusiness.gitbook.io/main/tool/chatbot/skill_guide/answer_json_format(요청 · 응답 모양) ·
 *   …/skill_guide/make_skill(5초 고정 · 헤더값) · …/main_notions/event-api(나중에 보내기 · 1건 15원 · 친구에게만)
 * 규칙 시험: scripts/rule-kakao-channel.test.ts · 화면 scripts/ui-rules.d/kakao.mjs
 */
import { syntheticPreviewEnabled } from "../synthetic-preview";

type Env = Record<string, string | undefined>;

export function csKakaoEnabled(env: Env = process.env): boolean {
  return env.CS_KAKAO_ENABLED === "1";
}

/** Event API(문서 그대로) — {botId} 자리에 봇 번호 */
export const KAKAO_EVENT_ORIGIN = "https://bot-api.kakao.com";

/*
 * 합성 미리보기만(lib/synthetic-preview.ts) — 보내기를 이 컴퓨터의 가짜 카카오로 돌린다.
 * 127.0.0.1 · localhost 의 http 주소만 받는다(다른 곳으로 키를 보내지 않게). 운영은 이 값을 보지 않는다.
 */
export function kakaoEventOrigin(env: Env = process.env): string {
  const override = (env.CS_KAKAO_EVENT_ORIGIN ?? "").trim();
  if (!override || !syntheticPreviewEnabled(env)) return KAKAO_EVENT_ORIGIN;
  try {
    const url = new URL(override);
    return url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost") ? url.origin : KAKAO_EVENT_ORIGIN;
  } catch { return KAKAO_EVENT_ORIGIN; }
}

export const KAKAO_LIMITS = {
  /** 받는 글 몸집(바이트) — 스킬 요청은 작다(발화 + 사용자 · 블록 정보) */
  bodyBytes: 64_000,
  /** 손님 한 마디를 적어 두는 글자 수 */
  messageChars: 1000,
  /** 사장님이 보내는 글 글자 수 — 우리 스킬이 돌려주는 simpleText 상한(문서: 1,000자) */
  sendChars: 1000,
  /** 한 연결이 1분에 받는 요청(넘으면 적지 않고 접수 한 줄만) */
  eventsPerMinute: 300,
  /** 한 대화에 적어 두는 말 수(오래된 것부터 지운다) */
  messagesPerThread: 200,
  /** Event API 기다림 */
  sendTimeoutMs: 8_000,
  /** 한 대화의 보내기 자리(겹친 보내기 막기) — Event API 기다림보다 길게 */
  sendLeaseMs: 30_000,
  /**
   * 카카오가 접수(SUCCESS)한 답을 이벤트 블록이 우리 스킬로 그리러 오기를 기다리는 시간 — 이보다 오래 '보내는 중'으로 남은 답은 화면에 '갔는지 모름'.
   * 이 시간 안의 '보내는 중'인 같은 글은 다시 누르면 카카오를 다시 부르지 않는다(돈이 두 번 나가지 않게 — 자리 기한보다 길게 잡는다).
   */
  confirmMs: 2 * 60_000,
  /** 이벤트 블록이 우리 스킬을 다시 부를 때 보낸 답을 내주는 시간(이보다 오래된 답은 내주지 않는다) */
  replyServeMs: 30 * 60_000,
  /** 연결의 '마지막으로 받은 때'를 고쳐 쓰는 간격 */
  touchEveryMs: 60_000,
  /** 손님 말이 하나도 없는 대화를 두는 날 */
  silentThreadDays: 30,
} as const;

/**
 * 바로가기(quickReplies) 단추가 extra 로 넘기는 값 — 문서 'Button · ListItem 의 extra: block · message 로 블록을 부를 때 스킬 서버에 더 주는 정보'
 * (스킬에는 action.clientExtra 로 온다). 손님이 같은 글을 직접 쳐도 이 값은 오지 않는다.
 */
export const KAKAO_EXTRA_KEY = "oneulstart";
export const KAKAO_CONSENT_CODE = "oneulstart.ai-consent.v1";
export const KAKAO_REFUSE_CODE = "oneulstart.ai-refuse.v1";

/** Event API 로 보낸 답을 다시 받는 params 이름 — 이벤트 블록이 우리 스킬을 부를 때 userRequest.params 로 돌아온다(문서) */
export const KAKAO_REPLY_PARAM = "oneulstart_reply";
/** 사장님이 챗봇 관리자센터에서 만드는 이벤트 블록의 이벤트 이름 — 고정(사장님이 그대로 복사해 넣는다) */
export const KAKAO_EVENT_NAME = "oneulstart_reply";
/** 스킬 '헤더값 입력'의 이름 — 값은 가게마다 다른 비밀(카카오는 서명을 붙이지 않는다 — 주소 열쇠와 둘 다 본다) */
export const KAKAO_HEADER_NAME = "x-oneulstart-key";

/** 손님에게 보낸 안내 문구 판 — 안내를 잡을 때 대화에 남긴다(kakao_threads.notice_version · 어느 안내를 보고 골랐는지). 문구를 바꾸면 판을 바꾼다 */
export const KAKAO_NOTICE_VERSION = "2026-12-20";
/**
 * '동의' 바로 앞에 오면 우리 AI 동의가 아닌 다른 동의를 가리키는 이름씨 — 닫힌 표(events.ts consentWithdrawn).
 * 출처: 2026-12-20 대조(#966 2차 a3) — 손님이 가게에 묻는 보통 말 '보호자 동의 없이 안 되나요' · '촬영 동의 취소하고 싶어요' · '문자 수신 동의 철회 어떻게 하나요'.
 * 개인정보 · 정보 · 국외 · 이전 · AI 는 우리 안내에 쓰는 말이라 넣지 않는다(그 말 뒤의 '동의'는 우리 동의다).
 */
export const KAKAO_OTHER_CONSENT_WORDS: readonly string[] = [
  "촬영", "수신", "보호자", "부모", "부모님", "법정대리인", "마케팅", "광고", "위치", "수술", "시술", "진료", "녹음", "녹화", "초상권", "사진", "위임", "문자",
];
/** 관리자센터 봇 테스트 요청의 표시(userRequest.params.surface) — 손님 대화를 만들지 않는다 */
export const KAKAO_BUILDER_TEST_SURFACE = "BuilderBotTest";
