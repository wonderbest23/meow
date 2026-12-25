import { modelFor } from "../llm/models";

/*
 * 모델 — 사장님 이름으로 손님에게 나가는 글이라 말투 · 실수 없음이 값보다 앞선다.
 *   2026-12-20 실제 문의 19건 블라인드 대조(누가 쓴 글인지 모르는 판정): Sonnet 14승 · Haiku 3승 · 비김 2, 그대로 보내면 곤란한 초안 4개가 모두 Haiku
 *   ('가게 정보에 없어서' 두 번 · 위생 불만에 '환불은 약속드리기 어려워서' · 완결된 답 끝의 빈 '다시 연락드릴게요'). 값은 보통 초안 하나 약 10~20원(Haiku 약 0.5원).
 *   최악의 값: 출력 상한 900 + 생각 여유 4,096 토큰(lib/llm/complete.ts THINKING_HEADROOM.medium)과 근거 6,000자를 다 쓰면 한 번에 약 100원 —
 *   하루 전체 상한 1,000건이라 최악 하루 약 10만 원. 한 문의에 부르는 횟수는 attemptsPerLead 로 막는다.
 * 다른 회사(OpenAI)로 넘기지 않는다(처리방침의 받는 곳은 Anthropic 하나).
 * config.ts 가 아니라 여기 있는 까닭: 손님 쪽 문의 화면이 config.ts 를 가져다 써서, AI 모델 표가 손님 화면에 실리지 않게 나눈다(규칙 시험 rule-inquiry-reply 9번).
 */
export const CS_REPLY_MODEL = modelFor("csReply");
