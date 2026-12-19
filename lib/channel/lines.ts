/*
 * 번호로 받는 응대(전화 · 문자)의 틀 — 손님이 가게로 건 전화를 AI 가 받고, 가게로 온 문자에 답한다(거는 전화 TALK_PHONE_ENABLED 와 다른 일).
 * 아직 회선이 없다(스위치 · 서버 길 없음). 이 파일은 조사(2026-12-19)에서 확인한 사실로 가게별 설정 칸과 지켜야 할 것을 먼저 정해 둔다 —
 * 회선을 계약하면 이 칸대로 붙인다. 화면(app/plan/my/channel/Inbox.tsx)은 '준비 중'이라고만 말한다. 규칙 시험: scripts/rule-channel-places.test.ts
 *
 * 조사에서 확인한 길:
 *   전화 — 가게가 쓰던 유선 · 인터넷전화 번호에 착신전환을 걸어 우리 쪽 070 번호로 넘긴다(국내 AI 전화 받기 제품들의 공통 방식).
 *          휴대폰 착신전환은 통신사 약관이 사업용을 막는다고 전해져(비공식) 권하지 않는다. 넘어간 통화료는 가게가 낸다.
 *   문자 — 알리고는 보내기만 된다(받는 API 없음). 쓰던 번호 그대로 받는 길로 확인된 것은 KT 유선번호의 양방향 문자뿐.
 *          010 으로 온 문자를 서버가 받는 통신사 상품은 찾지 못했다 → 그 밖의 가게는 '전화 요약 뒤 안내 문자 보내기'부터.
 */
export const LINES_CHECKED_ON = "2026-12-19";

/** 번호를 어떻게 잇나 */
export const LINE_ROUTES = [
  { id: "forward", label: "쓰던 번호에 착신전환" },
  { id: "new", label: "새 번호 받기" },
  { id: "carrier", label: "통신사 부가 서비스" },
] as const;
export type LineRoute = (typeof LINE_ROUTES)[number]["id"];
/** 언제 넘기나 — 가게가 받을 수 있을 때는 가게가 먼저 받는 것이 기본(noanswer) */
export const FORWARD_WHEN = [
  { id: "noanswer", label: "안 받을 때만" },
  { id: "busy", label: "통화 중일 때만" },
  { id: "always", label: "늘" },
] as const;
export type ForwardWhen = (typeof FORWARD_WHEN)[number]["id"];
export const LINE_TYPES = [
  { id: "landline", label: "일반전화", forwardOk: true },
  { id: "voip", label: "인터넷전화(070)", forwardOk: true },
  // 휴대폰 착신전환은 약관이 사업용을 막는다고 전해진다(비공식) — 가게 대표번호로 쓰지 않는다
  { id: "mobile", label: "휴대폰", forwardOk: false },
] as const;
export type LineType = (typeof LINE_TYPES)[number]["id"];

/** 가게 하나의 번호 설정 — 회선을 붙일 때 저장할 칸 */
export type LineSetup = {
  route: LineRoute; when: ForwardWhen; lineType: LineType;
  /** 첫 인사에서 AI 라고 밝히는 문구의 판(인공지능기본법 31조 — 2026-01-22 시행) */
  aiNotice: number;
  /** 통화를 녹음하면 그 안내 문구의 판. 0 이면 녹음하지 않는다 */
  recordNotice: number;
  /** 통화 요약 · 녹음을 두는 날수(개인정보 보호법 21조 — 목적을 이루면 지운다) */
  keepDays: number;
};
export const LINE_KEEP_DAYS_MAX = 90;
export const DEFAULT_LINE_SETUP: LineSetup = { route: "forward", when: "noanswer", lineType: "landline", aiNotice: 1, recordNotice: 0, keepDays: 30 };
const routeIds = new Set<string>(LINE_ROUTES.map((item) => item.id)), whenIds = new Set<string>(FORWARD_WHEN.map((item) => item.id)), typeIds = new Set<string>(LINE_TYPES.map((item) => item.id));
/** 저장본을 칸대로 — AI 라고 밝히지 않는 설정은 없다(aiNotice 는 늘 1 이상) */
export function cleanLineSetup(value: unknown): LineSetup {
  const row = (value ?? {}) as Partial<LineSetup>, base = DEFAULT_LINE_SETUP;
  const whole = (raw: unknown, min: number, max: number, fallback: number) => (typeof raw === "number" && Number.isFinite(raw) ? Math.min(max, Math.max(min, Math.round(raw))) : fallback);
  return {
    route: typeof row.route === "string" && routeIds.has(row.route) ? row.route as LineRoute : base.route,
    when: typeof row.when === "string" && whenIds.has(row.when) ? row.when as ForwardWhen : base.when,
    lineType: typeof row.lineType === "string" && typeIds.has(row.lineType) ? row.lineType as LineType : base.lineType,
    aiNotice: whole(row.aiNotice, 1, 999, base.aiNotice), recordNotice: whole(row.recordNotice, 0, 999, base.recordNotice), keepDays: whole(row.keepDays, 1, LINE_KEEP_DAYS_MAX, base.keepDays),
  };
}
/** 이 설정으로 착신전환을 걸 수 있나 — 휴대폰 번호는 안 된다 */
export const canForward = (setup: LineSetup) => setup.route !== "forward" || (LINE_TYPES.find((item) => item.id === setup.lineType)?.forwardOk ?? false);

/**
 * 사장님 없이 스스로 답할 때 하지 않는 것 — 전화 · 문자만이 아니라 모든 자동 응대(1:1 문의 포함)에 건다.
 * basis: law = 법 조문에서 읽음 · practice = 같은 일을 하는 제품들의 공통 관행(법이 아니다)
 */
export const AUTO_REPLY_NEVER = [
  { id: "unknown-fact", line: "가게 자료에 없는 가격 · 재고 · 시간을 말하지 않는다", basis: "practice" },
  { id: "confirm-booking", line: "예약을 확정하지 않는다 — 원하는 날과 시간만 받아 사장님께 넘긴다", basis: "practice" },
  { id: "ad-in-reply", line: "답에 홍보를 붙이지 않는다 — 붙이면 광고 문자가 되어 수신 동의 · 밤 9시~아침 8시 금지가 걸린다", basis: "law" },
  { id: "hide-ai", line: "사람인 척하지 않는다 — 첫 인사에서 AI 라고 밝힌다", basis: "law" },
  { id: "silent-record", line: "안내 없이 녹음하지 않고, 정한 날수가 지나면 지운다", basis: "law" },
  { id: "unregistered-number", line: "등록하지 않은 번호로 보내지 않는다", basis: "law" },
  { id: "promise-money", line: "환불 · 보상을 약속하지 않는다", basis: "practice" },
  { id: "keep-urgent", line: "급한 일 · 항의는 붙잡지 않고 사장님께 바로 넘긴다", basis: "practice" },
] as const;
