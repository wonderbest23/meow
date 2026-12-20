/*
 * 홈페이지 문의 AI 답 초안 — 설정 한 곳(2026-12-20 사장님 "응 전부 니추천대로할게": 홈페이지 문의 → 네이버 톡톡 → 카카오 채널 → 인스타 순서의 첫째).
 *
 * 하는 일: 손님이 홈페이지에 남긴 문의를 사장님이 '손님 문의'에서 열면, 그 홈페이지에 공개된 내용만 근거로 AI 가 답 초안을 써 둔다.
 *   보내기는 사장님 휴대폰의 문자 · 메일 앱이 한다(사장님이 누른다) — 우리 서버가 손님에게 글을 보내지 않는다.
 * 하지 않는 일: 사장님이 열지 않은 문의를 미리 AI 에 보내기(예약 · 자동 실행 없음) · 이름 · 연락처 칸을 AI 에 보내기 · 공개 전 초안(편집 중 글)을 근거로 쓰기.
 *
 * 스위치 CS_REPLY_ENABLED — 우리 처리방침 · 약관에 재위탁 줄을 넣는 PR(사장님 "병합해") 전까지 운영에서 꺼 둔다. 꺼지면 화면 · 길이 모두 없던 것과 같다.
 * 규칙 시험: scripts/rule-inquiry-reply.test.ts · 화면 scripts/ui-rules.d/inquiry-reply.mjs
 */
type Env = Record<string, string | undefined>;

export function csReplyEnabled(env: Env = process.env): boolean {
  return env.CS_REPLY_ENABLED === "1";
}

/*
 * 모델 — 사장님 이름으로 손님에게 나가는 글이라 말투 · 실수 없음이 값보다 앞선다.
 *   2026-12-20 실제 문의 19건 블라인드 대조(누가 쓴 글인지 모르는 판정): Sonnet 14승 · Haiku 3승 · 비김 2, 그대로 보내면 곤란한 초안 4개가 모두 Haiku
 *   ('가게 정보에 없어서' 두 번 · 위생 불만에 '환불은 약속드리기 어려워서' · 완결된 답 끝의 빈 '다시 연락드릴게요'). 값은 보통 초안 하나 약 10~20원(Haiku 약 0.5원).
 *   최악의 값: 출력 상한 900 + 생각 여유 4,096 토큰(lib/llm/complete.ts THINKING_HEADROOM.medium)과 근거 6,000자를 다 쓰면 한 번에 약 100원 —
 *   하루 전체 상한 1,000건이라 최악 하루 약 10만 원. 한 문의에 부르는 횟수는 attemptsPerLead 로 막는다.
 * 다른 회사(OpenAI)로 넘기지 않는다(처리방침의 받는 곳은 Anthropic 하나).
 */
export const CS_REPLY_MODEL = "claude-sonnet-5-5";

/*
 * 손님 쪽 근거 — 'notice': 처리방침 공개 + 문의 양식의 거부 칸(개인정보 보호법 28조의8 ① 3호 가목 · 계약 체결 전 요청 처리를 위한 위탁).
 * 전문가가 동의가 필요하다고 보면 'consent' 로 바꾼다 — 양식이 '동의(선택)' 칸으로 바뀌고 고르지 않으면 보내지 않는다.
 * 바꾸면 그 전 '알림' 기록 · 이미 열려 있던 알림 화면의 제출은 AI 로 가지 않는다(판 글자가 방식을 담는다 — 아래 replyAllowed).
 */
export type ReplyBasis = "notice" | "consent";
export const CS_REPLY_BASIS: ReplyBasis = "notice";

/*
 * 손님에게 보인 안내 문구 판 — 판 글자 하나에 방식(알림 · 동의) 하나. 손님 화면은 받은 판 글자를 그대로 돌려보내고, 서버는 판에서 방식을 읽는다.
 * 문구를 바꾸면 그 방식의 새 판을 앞에 더한다 — 예전 판을 본 문의도 계속 초안을 쓸 수 있다.
 */
export const CS_REPLY_NOTICES: ReadonlyArray<{ version: string; basis: ReplyBasis }> = [
  { version: "2026-12-20", basis: "notice" },
  { version: "2026-12-20.consent", basis: "consent" },
];
export const noticeVersionFor = (basis: ReplyBasis): string => CS_REPLY_NOTICES.find((item) => item.basis === basis)!.version;
export const noticeBasisOf = (version: string): ReplyBasis | null => CS_REPLY_NOTICES.find((item) => item.version === version)?.basis ?? null;
/** 지금 방식의 판(공개 화면이 싣는 것) */
export const CS_REPLY_NOTICE_VERSION = noticeVersionFor(CS_REPLY_BASIS);
export const CS_REPLY_NOTICE_VERSIONS: readonly string[] = CS_REPLY_NOTICES.map((item) => item.version);
/** 사장님이 켤 때 본 안내 판(재위탁 동의 기록) */
export const CS_REPLY_OWNER_CONSENT_VERSION = "2026-12-20";

/**
 * 이 문의를 AI 에 보내도 되나 — 손님이 그때 본 안내의 방식(판에서 읽음)과 고른 것, 그리고 지금 방식으로.
 *   기록이 스스로 맞아야 한다(판의 방식 = 적힌 고름) · 거부는 늘 안 됨 · 지금이 동의 방식이면 동의 안내에서 '동의'를 고른 기록만.
 */
export function replyAllowed(row: { noticeVersion: string; aiChoice: string }, basis: ReplyBasis = CS_REPLY_BASIS): boolean {
  const seen = noticeBasisOf(row.noticeVersion);
  if (!seen || row.aiChoice !== seen) return false;
  return basis === "notice" || seen === "consent";
}

export const CS_REPLY_LIMITS = {
  /** 한 홈페이지가 하루에 쓰는 초안(다시 쓰기 포함) */
  sitePerDay: 30,
  /** 모든 홈페이지를 합친 하루 초안 */
  allPerDay: 1000,
  /** 한 문의를 다시 쓰는 횟수 */
  regenPerLead: 3,
  /** 한 문의에 AI 를 부르는 모든 횟수 — 첫 초안 1 + 다시 쓰기 3 + 쓰다 끊긴 것(탭 닫힘 · 저장 실패) 여유 2. 다 쓰면 '실패'로 두고 더 부르지 않는다 */
  attemptsPerLead: 6,
  /** 한 홈페이지가 하루에 다시 쓰는 횟수 */
  regenSitePerDay: 20,
  /** 근거(홈페이지 내용) 글자 수 */
  factsChars: 6000,
  /** AI 에 보내는 문의 글자 수 */
  messageChars: 2000,
  /** 초안 글자 수 */
  draftChars: 600,
  /** '확인할 것' 줄 수 · 글자 수 */
  unknownItems: 3,
  unknownChars: 40,
  /** 초안을 쓰는 동안 다른 요청이 같은 문의를 또 쓰지 않게 잡아 두는 시간 */
  leaseMs: 90_000,
  timeoutMs: 20_000,
  maxOutputTokens: 900,
} as const;

/** AI 사용 기록의 종류 이름(lib/llm/cost.ts USAGE_KIND_LABELS) */
export const CS_REPLY_USAGE_KIND = "inquiry-reply";
