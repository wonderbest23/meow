import { AI_CONSENT_DECLINED_CODE, AI_CONSENT_MESSAGES, AI_CONSENT_REQUIRED_CODE } from "../consent/ai-routes";
import type { Cadence, DelegateLevel, EvidenceKind, GapHint, GapKind, PeopleKind, SignalKind, WorkItem } from "./types";

/*
 * 일 지도 화면 글 — 한 곳. 화면(app/plan/people/work-map/WorkMap.tsx)과 코드가 짓는 이름(scan.ts)이 여기서 읽는다.
 */
export const WORK_MAP_TEXT = {
  title: "업무 지도",
  back: "사람으로 돌아가기",
  entryTitle: "업무 지도 만들기",
  entryLine: "구글 드라이브와 메일을 한 번 훑어 되풀이하는 일을 찾아요.",
  entryButton: "업무 지도",
  connectTitle: "드라이브 · 메일을 한 번 훑어요",
  connectRows: [
    { label: "수집 항목", value: "최근 90일 파일 이름 · 종류 · 날짜, 메일 제목 · 상대" },
    { label: "AI 분석 항목", value: "묶음마다 대표 자료 2개의 앞부분(주소 · 전화는 가린 뒤)" },
    { label: "저장 항목", value: "일 이름 · 횟수 · 주기만, 이 기기에" },
    { label: "요청하지 않는 권한", value: "쓰기 · 보내기 · 삭제" },
  ],
  connectNote: "훑고 나면 구글 접근 권한을 바로 돌려줘요.",
  google: "구글 연결",
  googleSoon: "구글 연결 준비 중",
  previewLabel: "시험 자료로 보기",
  previewOffice: "사무실",
  previewAlerts: "알림 9할 메일함",
  scanning: "훑는 중이에요…",
  summary: (days: number) => `최근 ${days}일에서 찾은 되풀이 일`,
  coverage: (files: number, sent: number, human: number, auto: number) => `파일 ${files} · 보낸 메일 ${sent} · 사람이 쓴 메일 ${human} · 알림 메일 ${auto}`,
  truncated: "자료가 많아 앞부분만 훑었어요.",
  aiNote: (calls: number, cap: number) => `AI ${calls}번 사용(상한 ${cap}번)`,
  aiOff: "AI 없이 코드로만 묶었어요.",
  next: "다음",
  last: "마지막",
  template: "서식",
  people: "관련",
  signals: "알림에서 찾은 신호",
  signalsLine: "알림은 업무 지도에 넣지 않고 신호로만 써요.",
  gaps: "더 채우려면",
  /** 빈 상태 = 제목 + 사실 줄(훑은 수) — 설명 줄('이 계정에는 되풀이 자료가 적어요. 아래를 더 연결하면 채워져요.')은 제목 · 아래 '더 채우려면'이 말한다(scripts/rule-card-text-plain.test.ts 16) */
  emptyTitle: "되풀이 일이 아직 적게 보여요",
  rescan: "다시 훑기",
  clear: "삭제",
  cleared: "이 기기에서 지웠어요.",
  failed: "훑지 못했어요. 잠시 뒤 다시 해 주세요.",
} as const;

/** 서버가 준 오류 코드 → 화면 한 줄(코드만 주소에 싣고 글은 여기서 고른다) */
export const WORK_MAP_ERROR: Record<string, string> = {
  STAFF_GOOGLE_NOT_READY: "구글 연결이 아직 준비 중이에요.",
  STAFF_DENIED: "구글에서 허락하지 않았어요.",
  STAFF_SCOPE: "읽기 권한만 받아요. 다시 연결해 주세요.",
  STAFF_STATE: "연결 시간이 지났어요. 다시 해 주세요.",
  STAFF_TOKEN: "구글 연결을 마치지 못했어요. 다시 해 주세요.",
  STAFF_NO_GRANT: "구글을 먼저 연결해 주세요.",
  STAFF_DAILY_LIMIT: "오늘은 더 훑을 수 없어요. 내일 다시 해 주세요.",
  // AI 국외 이전 동의(lib/consent) — 동의 전에는 훑기 요청이 나가지 않는다
  [AI_CONSENT_DECLINED_CODE]: AI_CONSENT_MESSAGES.declined,
  [AI_CONSENT_REQUIRED_CODE]: AI_CONSENT_MESSAGES.required,
};
export const workMapError = (code: string | null | undefined) => (code && WORK_MAP_ERROR[code]) || WORK_MAP_TEXT.failed;

const WEEKDAYS = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];
export function cadenceLabel(cadence: Cadence): string {
  switch (cadence.kind) {
    case "daily": return "매일";
    case "weekly": return cadence.weekday === null ? "매주" : `매주 ${WEEKDAYS[cadence.weekday]}`;
    case "biweekly": return cadence.weekday === null ? "2주마다" : `2주마다 ${WEEKDAYS[cadence.weekday]}`;
    case "monthly": return cadence.dayOfMonth === null ? "매달" : `매달 ${cadence.dayOfMonth}일 무렵`;
    case "quarterly": return cadence.dayOfMonth === null ? "석 달마다" : `석 달마다 ${cadence.dayOfMonth}일 무렵`;
    case "yearly": return "해마다";
    default: return cadence.everyDays ? `대략 ${cadence.everyDays}일마다` : "가끔";
  }
}
/** 코드가 짓는 이름에 붙는 짧은 주기 */
const cadenceShort = (cadence: Cadence) => ({ daily: "매일", weekly: "매주", biweekly: "2주마다", monthly: "매달", quarterly: "석 달마다", yearly: "해마다", irregular: "가끔" })[cadence.kind];

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = { doc: "문서", sheet: "시트", slide: "슬라이드", pdf: "PDF", file: "파일", mail_sent: "보낸 메일", mail_received: "받은 메일" };
export const PEOPLE_LABEL: Record<PeopleKind, (n: number) => string> = {
  inside: (n) => `같은 회사 ${n}명`,
  company: (n) => `바깥 회사 ${n}곳`,
  person: (n) => `개인 ${n}명`,
};
export const LEVEL_LABEL: Record<DelegateLevel, string> = {
  full: "AI가 끝까지",
  draft: "AI 초안 · 확인은 사장님",
  assist: "AI는 자료만 모음",
  human: "사람이 해야 해요",
};
export const SIGNAL_LABEL: Record<SignalKind, string> = { billing: "정기 결제", credit: "크레딧 · 한도 경고", unread: "읽지 않은 메시지 알림" };

export const evidenceLine = (item: Pick<WorkItem, "evidence">) => item.evidence.map((row) => `${EVIDENCE_LABEL[row.kind]} ${row.count}`).join(" · ");
export const peopleLine = (item: Pick<WorkItem, "people">) => item.people.map((row) => PEOPLE_LABEL[row.kind](row.count)).join(" · ");

/** AI 가 이름을 못 지었을 때 — 주기 + 가장 많은 자료 종류(파일 이름 · 사람 이름을 쓰지 않는다) */
export function codeName(cadence: Cadence, evidence: ReadonlyArray<{ kind: EvidenceKind; count: number }>): string {
  const top = evidence[0]?.kind ?? "file";
  return `${cadenceShort(cadence)} ${EVIDENCE_LABEL[top]} 일`;
}
export const CODE_WHY = { mail: "밖으로 보내는 일이라 보내기 전 확인", plain: "자료 정리라 AI가 초안을 만들 수 있음" } as const;

/** 빈 곳 안내 — 어디를 더 연결하면 지도가 채워지는지 */
export const GAP_TEXT: Record<GapKind, (gap: GapHint) => { title: string; line: string }> = {
  unread_elsewhere: (gap) => ({ title: `${gap.service ?? "다른 서비스"}에 읽지 않은 메시지가 쌓여요`, line: "손님 응대가 그곳에서 일어나요. 그 서비스를 연결하면 응대 일을 지도에 올릴 수 있어요." }),
  mail_sent_low: (gap) => ({ title: `90일 동안 보낸 메일이 ${gap.count ?? 0}통이에요`, line: "업무 대화가 메일 밖(카카오톡 · 문자 · 쇼핑몰 창)에 있어요. 그곳을 연결하면 채워져요." }),
  drive_low: (gap) => ({ title: `드라이브에 최근 파일이 ${gap.count ?? 0}개뿐이에요`, line: "견적서 · 발주서 · 장부를 컴퓨터에 둔다면 그 폴더를 드라이브에 올리거나 연결해 주세요." }),
  auto_heavy: (gap) => ({ title: `받은 메일의 ${gap.count ?? 0}%가 자동 알림이에요`, line: "알림은 결제일 · 경고 신호로만 써요." }),
  no_mail: () => ({ title: "메일을 읽지 못했어요", line: "구글 연결 때 메일 읽기를 허락하면 보낸 메일로 일을 찾을 수 있어요." }),
  no_drive: () => ({ title: "드라이브를 읽지 못했어요", line: "구글 연결 때 드라이브 읽기를 허락하면 문서 · 시트로 일을 찾을 수 있어요." }),
};

const KST_WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
/** 2026-12-08 → 12월 8일(화) */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${m}월 ${d}일(${KST_WEEKDAY[weekday]})`;
}
