/*
 * 신고(다른 계정 · 다른 사람이 만든 내용) — 까닭 · 글 · 한도. 화면과 서버가 함께 읽는다(서버 것을 가져오지 않는다).
 * 스토어 심사(사용자끼리 내용을 주고받는 앱 = 신고 + 차단)를 위해 2026-12-08 더함. 신고하면 그 상대 · 내용은 신고한 사람에게 바로 안 보인다(막기와 같은 효과).
 * 어느 화면에 신고 · 막기가 있어야 하는지는 표 한 곳: lib/reports/surfaces.ts. 규칙 시험: scripts/user-content-report.test.ts
 */
export const REPORT_REASONS = [
  { id: "spam", label: "스팸 · 광고" },
  { id: "abuse", label: "욕설 · 괴롭힘" },
  { id: "sexual", label: "음란하거나 불쾌한 내용" },
  { id: "fraud", label: "사기 · 사칭" },
  { id: "other", label: "기타" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["id"];
export const isReportReason = (value: unknown): value is ReportReason => REPORT_REASONS.some((row) => row.id === value);
export const reportReasonLabel = (id: string) => REPORT_REASONS.find((row) => row.id === id)?.label ?? id;

/** 신고 대상의 종류 — friend 친구 · 받은 요청 줄 · invite 친구 초대 링크를 보낸 사람 · homepage 다른 사람이 공개한 홈페이지
 *  · business 사람들이 올린 사업 · suggestion 그 사업에 적힌 고칠 점(lib/open) */
export const REPORT_TARGETS = ["friend", "invite", "homepage", "business", "suggestion"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];
export const isReportTarget = (value: unknown): value is ReportTarget => (REPORT_TARGETS as readonly unknown[]).includes(value);

export const REPORT_LIMITS = {
  /** 선택 메모 */
  memoMax: 500,
  /** 한 사람(계정 · 로그인 전이면 접속 주소)이 하루에 보내는 신고 */
  perDay: 20,
} as const;

/** 표 content_reports 를 쓰는가 — 운영에 표를 적용한 뒤 "1". 꺼져 있거나 표가 없으면 신고는 운영 알림 메일 · 서버 기록으로 받는다 */
export const CONTENT_REPORTS_ENV = "CONTENT_REPORTS_TABLE";
export const contentReportsTableOn = (env: Record<string, string | undefined> = process.env) => env[CONTENT_REPORTS_ENV] === "1";

/** 다른 사람의 공개 홈페이지를 신고하거나 숨긴 기록 — 이 브라우저에만(로그인 전 손님도 쓴다) */
export const HIDDEN_HOMEPAGES_KEY = "oneul-hidden-homepages";
export const HIDDEN_HOMEPAGES_MAX = 200;

export const REPORT_TEXT = {
  open: "신고",
  title: "신고",
  reasonGroup: "신고 사유",
  memo: "더 알릴 내용(선택)",
  send: "신고하기",
  blockOnly: "신고 없이 차단",
  hideOnly: "신고 없이 숨기기",
  back: "돌아가기",
  /** 신고 · 막기 결과 한 줄 */
  personLine: "신고하면 이 사람을 차단해요. 운영팀이 확인해요.",
  homepageLine: "신고하면 이 기기에서 이 홈페이지가 숨겨져요. 운영팀이 확인해요.",
  done: "신고했어요. 운영팀이 확인할게요.",
  hidden: "숨긴 홈페이지예요",
  hiddenShow: "그래도 보기",
  homepageOpen: "이 홈페이지 신고",
  openLine: "신고하면 이 기기에서 숨겨져요. 운영팀이 확인해요.",
} as const;

export const REPORT_ERROR: Record<string, string> = {
  REPORT_REASON: "사유를 하나 선택해 주세요.",
  REPORT_MEMO: "500자까지 적어 주세요.",
  REPORT_TARGET: "신고할 내용을 찾지 못했어요. 다시 열어 주세요.",
  REPORT_DAILY_LIMIT: "오늘은 신고를 더 보낼 수 없어요.",
  UNAUTHORIZED: "로그인해 주세요.",
};
export const reportError = (code: string | null | undefined) => (code && REPORT_ERROR[code]) || "잠시 뒤 다시 해 주세요.";

/** 운영자 신고함(/admin/reports) · 운영자 길(/api/admin/reports) 글 — 운영자 화면은 한국어만(번역 표에 넣지 않는다) */
export const ADMIN_REPORTS_TEXT = {
  nav: "신고",
  subtitle: "다른 계정 · 공개 홈페이지 신고",
  loginLine: "손님이 보낸 신고를 보고 처리해요.",
  refresh: "새로고침",
  count: (open: number, total: number) => `새 신고 ${open}건 · 전체 ${total}건`,
  listTitle: "신고 목록 (최신순)",
  colTarget: "대상", colReason: "사유", colMemo: "메모", colStatus: "상태", colAction: "처리",
  targets: { friend: "친구 · 요청", invite: "초대 링크", homepage: "공개 홈페이지", business: "사람들 사업", suggestion: "개선 제안" } as Record<ReportTarget, string>,
  account: "로그인 계정", visitor: "로그인 전 방문자",
  open: "새 신고", handled: "처리 완료",
  markHandled: "처리 완료 표시", markOpen: "새 신고로 되돌리기",
  empty: "아직 들어온 신고가 없어요",
  loadFailed: "불러오지 못했어요", updateFailed: "바꾸지 못했어요",
  needLogin: "관리자 로그인이 필요해요.",
  badRequest: "바꿀 상태를 확인해 주세요.",
  notFound: "신고를 찾지 못했어요.",
  listError: "신고를 불러오지 못했어요. 잠시 후 새로고침해 주세요.",
  offNote: "신고 표가 꺼져 있어요 — 신고는 운영 알림 메일로 받아요.",
  missingNote: "신고 표가 아직 없어요 — 마이그레이션을 적용하기 전까지 신고는 메일로 받아요.",
} as const;
