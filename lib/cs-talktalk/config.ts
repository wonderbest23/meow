/*
 * 네이버 톡톡 문의 받기 — 설정 한 곳(2026-12-20 사장님 "응 전부 니추천대로할게": 홈페이지 문의 → 네이버 톡톡 → 카카오 채널 → 인스타 순서의 둘째).
 *
 * 하는 일: 사장님 톡톡 계정의 '챗봇 API'에 우리 주소를 넣으면, 손님이 톡톡으로 보낸 말이 '손님 문의'에 같이 모인다.
 *   사장님이 열면 홈페이지 AI 답 초안(lib/cs-reply)과 같은 엔진이 초안을 쓰고, 사장님이 [톡톡으로 보내기]를 누르면 톡톡 '보내기 API'로 나간다.
 *   AI 는 사장님 홈페이지의 AI 답 초안이 켜져 있을 때만 쓴다(같은 동의 · 같은 하루 한도).
 * 하지 않는 일: 손님 말에 AI 가 혼자 답하기(자동 답 없음 — 안내 한 번과 거절 확인 한 줄뿐) · 상담사가 잡은 대화(standby)에 끼기 · echo 에 다시 보내기.
 *
 * 스위치 CS_TALKTALK_ENABLED — 처리방침 · 약관 줄과 함께 켜는 PR(사장님 "병합해") 전까지 운영에서 꺼 둔다. 꺼지면 받는 길 · 화면 모두 없던 것과 같다(404). 보관 정리만은 스위치와 상관없이 기한대로 돈다(retention.ts).
 * 공식 문서: https://github.com/navertalk/chatbot-api (이벤트 · 보내기 API) · handover_v1.md(standby · echo 의 sourceId)
 * 규칙 시험: scripts/rule-talktalk.test.ts · 화면 scripts/ui-rules.d/talktalk.mjs
 */
import { syntheticPreviewEnabled } from "../synthetic-preview";

type Env = Record<string, string | undefined>;

export function csTalktalkEnabled(env: Env = process.env): boolean {
  return env.CS_TALKTALK_ENABLED === "1";
}

/** 톡톡 보내기 API(문서 그대로) */
export const TALKTALK_SEND_URL = "https://gw.talk.naver.com/chatbot/v1/event";

/*
 * 합성 미리보기만(lib/synthetic-preview.ts — 가짜 로그인 + 메모리 DB + prelaunch) — 보내기를 이 컴퓨터의 가짜 톡톡으로 돌린다.
 * 127.0.0.1 · localhost 의 http 주소만 받는다(다른 곳으로 키를 보내지 않게). 운영은 이 값을 보지 않는다.
 */
export function talktalkSendUrl(env: Env = process.env): string {
  const override = (env.CS_TALKTALK_SEND_URL ?? "").trim();
  if (!override || !syntheticPreviewEnabled(env)) return TALKTALK_SEND_URL;
  try {
    const url = new URL(override);
    return url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost") ? url.toString() : TALKTALK_SEND_URL;
  } catch { return TALKTALK_SEND_URL; }
}

export const TALKTALK_LIMITS = {
  /** 받는 글 몸집(바이트) — 톡톡 글 상한 10,000자 + 여유 */
  bodyBytes: 64_000,
  /** 손님 한 마디를 적어 두는 글자 수 */
  messageChars: 1000,
  /** 사장님이 보내는 글 글자 수(톡톡 상한 10,000) */
  sendChars: 2000,
  /** 한 연결이 1분에 받는 이벤트(넘으면 적지 않고 200 — 톡톡에 실패를 쌓지 않는다) */
  eventsPerMinute: 300,
  /** 한 대화에 적어 두는 말 수(오래된 것부터 지운다) */
  messagesPerThread: 200,
  /** 보내기 API 기다림 */
  sendTimeoutMs: 8_000,
  /** 우리가 보낸 말의 echo 를 알아보는 시간 */
  echoMatchMs: 10 * 60_000,
  /** 연결의 '마지막으로 받은 때'를 고쳐 쓰는 간격 */
  touchEveryMs: 60_000,
  /**
   * 한 대화의 보내기 자리(겹친 보내기 막기)를 잡아 두는 시간 — 보내기 API 기다림보다 길게.
   * 이보다 오래 '보내는 중'으로 남은 답(보낸 뒤 서버가 끊김)은 화면에 '갔는지 모름'으로 보인다.
   */
  sendLeaseMs: 30_000,
  /** 손님 말이 하나도 없는 대화(대화창만 열었다 닫음)를 두는 날 */
  silentThreadDays: 30,
  /** 홀로 쓴 거절('아니요' · '동의 안 합니다')을 보는 글 길이 — 이보다 긴 글은 다른 일을 말하는 글이다 */
  refusalAloneChars: 25,
  /** 홀로 쓴 거절을 안내의 대답으로 보는 시간 — 안내 뒤 첫 손님 말이거나 안내에서 이 시간 안 */
  refusalAloneWindowMs: 5 * 60_000,
} as const;

/**
 * 안내 아래 [AI 빼고] 빠른 답 단추의 code(문서 README '퀵 버튼' · ButtonData TEXT 의 code — 사용자가 누르면 send 이벤트 textContent.code 로 돌아온다,
 * 채팅에는 보이지 않는다). 이 값으로 온 말은 글과 상관없이 거절이다(lib/cs-talktalk/events.ts).
 */
export const TALKTALK_REFUSE_CODE = "oneulstart.ai-refuse.v1";

