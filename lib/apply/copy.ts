import type { ApplyKind } from "./fields";

/*
 * 신청의 서버 쪽 글 한 곳 — API 실패 줄 · 운영자 문자 · 운영자 메일 · 대화 한 줄. 화면(카드 · 시트 · 관리자 화면)의 글은 i18n 열쇠 apply.* 에 있다.
 * 지킬 것(규칙 시험 scripts/apply-request.test.ts 가 이 파일 · i18n apply.* · 도구 설명을 읽는다):
 *   세무사법 제2조의2 — 세무대리를 소개 · 알선하고 대가를 받거나 요구하지 않는다. 소개 대가 · 할인 · 협력 업체 같은 말을 쓰지 않는다(APPLY_BANNED_WORDS)
 *   사무실 쪽도 광고 · 순위 말 없이(lib/agent/offices.ts 규칙 그대로)
 *   문자 · 메일 · 기록에는 이름 · 전화번호 · 이메일을 넣지 않는다 — 종류와 신청 번호만. 자세한 것은 관리자 화면(/admin/apply)에서 본다
 */
export const APPLY_KIND_LABEL: Record<ApplyKind, string> = { office: "사무실", tax: "세무사" };
export const APPLY_TITLE: Record<ApplyKind, string> = { office: "사무실 계약 신청", tax: "세무사 상담 신청" };

/** 운영자 문자 — 이름 · 전화 없이 종류만(lib/notify/owner-sms.ts 의 같은 보내기 길) */
export const APPLY_SMS_TEXT: Record<ApplyKind, string> = { office: "[오늘창업] 새 신청 1건(사무실)", tax: "[오늘창업] 새 신청 1건(세무사)" };
export const APPLY_ADMIN_PATH = "/admin/apply";
/** 운영자 메일 — 제목 · 줄. 이름 · 연락처는 싣지 않는다 */
export const applyMail = (kind: ApplyKind, id: string) => ({
  subject: `새 신청 1건(${APPLY_KIND_LABEL[kind]})`,
  lines: [`종류: ${APPLY_TITLE[kind]}`, `신청 번호: ${id}`, "", `처리하기: https://oneulstart.com${APPLY_ADMIN_PATH}`],
});

export const APPLY_FAILURE_LINES = {
  bad_request: "신청 내용을 다시 확인해 주세요.",
  fields: "빨간 칸을 확인해 주세요.",
  consent: "동의 두 개에 모두 표시해 주세요.",
  daily_limit: "오늘 낼 수 있는 신청을 다 냈어요. 내일 다시 낼 수 있어요.",
  save_failed: "신청을 저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.",
  not_found: "신청을 찾지 못했어요.",
  conflict: "그새 다른 상태로 바뀌었어요. 새로고침해 주세요.",
  bad_move: "그 상태로는 옮길 수 없어요.",
  admin_login: "관리자 로그인이 필요해요.",
} as const;
export type ApplyFailure = keyof typeof APPLY_FAILURE_LINES;

/** 대화 도구가 카드를 낸 뒤 AI 말이 없을 때 보이는 한 줄 */
export const APPLY_SAY: Record<ApplyKind, string> = {
  office: "사무실 계약 신청서를 준비했어요. 카드에서 내용을 확인하고 신청해 주세요.",
  tax: "세무사 상담 신청서를 준비했어요. 카드에서 내용을 확인하고 신청해 주세요.",
};
/**
 * 가격 비교 뒤에 붙는 신청 카드의 한 줄 — 손님은 비교만 부탁했을 수 있다(2026-12-09 점검 4차 7 · 8 · 10 · 11 · 12: '신청이나 문의는 보내지 않을게요' · '정해지면 띄워 드릴게요' 뒤에 바로 신청 카드).
 * 카드는 원하면 쓰는 것이고, 손님이 직접 보내기 전에는 아무 데도 가지 않는다 — 비교 차례의 첫 줄(lib/providers/tools.ts PRICE_SAY.intro)과 어긋나지 않는다. 규칙 시험: scripts/rule-price-turn-lines.test.ts
 */
export const APPLY_AFTER_COMPARE: Record<ApplyKind, string> = {
  office: "마음에 드는 곳이 있으면 아래 사무실 계약 신청서로 이어서 신청하실 수 있어요. 직접 보내기 전에는 아무 데도 가지 않아요.",
  tax: "상담을 받아 보고 싶으시면 아래 세무사 상담 신청서로 이어서 신청하실 수 있어요. 직접 보내기 전에는 아무 데도 가지 않아요.",
};
export const APPLY_CARD_LINE: Record<ApplyKind, string> = {
  office: "대화에서 들은 내용을 채워 뒀어요. 확인만 해 주세요.",
  tax: "대화에서 들은 내용을 채워 뒀어요. 확인만 해 주세요.",
};

/** 화면 · 글 어디에도 쓰지 않는 말 — 세무사법 제2조의2(소개 · 알선 대가) · 광고 표현. 규칙 시험이 apply 글 전부에서 찾는다 */
export const APPLY_BANNED_WORDS = /소개비|소개료|수수료|알선료|중개료|커미션|리베이트|제휴|할인|추천|1위|일등|최고|최저가|강추|인기/;
