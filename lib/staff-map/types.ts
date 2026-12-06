/*
 * 직원 연결 1단계의 자료 모양 — 두 겹.
 *   ① 읽은 것(Source*)   훑는 동안 서버 메모리에만 있다. 저장 · 응답 · 기록에 가지 않는다(원문 · 주소 · 이름이 들어 있다)
 *   ② 일 지도(WorkMap)   남는 것은 이것뿐 — 요약 · 개수 · 종류만. 원문 · 메일 주소 · 전화번호 · 사람 이름 · 파일 이름이 없다(lib/staff-map/scrub.ts 의 workMapViolations 가 지킨다)
 */

/* ── ① 읽은 것(메모리 전용) ── */
export type FileKind = "doc" | "sheet" | "slide" | "pdf" | "image" | "other";
export type SourceFile = {
  id: string;
  name: string;
  kind: FileKind;
  /** 읽어서 글로 바꿀 수 있는가(구글 문서 · 시트 · 슬라이드 · 글 파일) — 대표 자료로 고를 수 있는 것 */
  readable: boolean;
  modifiedAt: string;
  folderId: string | null;
  /** 마지막으로 고친 사람의 메일 주소(같은 회사인지 세는 데만 — 저장하지 않는다). 나면 null */
  modifier: string | null;
  /** 마지막으로 고친 사람의 이름(지도 글에서 지우는 데만) */
  modifierName: string | null;
};
export type Address = { address: string; name: string };
export type SourceMail = {
  id: string;
  threadId: string;
  at: string;
  subject: string;
  from: Address;
  to: Address[];
  /** 보낸 편지함 */
  sent: boolean;
  labels: string[];
  /** 자동 발송 표시 머리글 */
  listUnsubscribe: boolean;
  precedence: string | null;
  autoSubmitted: string | null;
  hasAttachment: boolean;
};
export type CategoryCounts = { promotions: number; social: number; updates: number; forums: number };
export type MailListing = { mails: SourceMail[]; categories: CategoryCounts | null; sentTotal: number | null };

/**
 * 읽기 전용 연결 — 이 다섯 가지뿐이다(쓰기 · 보내기 · 지우기 길이 없다). 구현: 구글(google-read.ts) · 시험 자료(fixtures.ts)
 * 대표 자료 읽기(readFile · readMail)는 앞부분 maxChars 만 돌려준다 — AI 에게 보낸 뒤 버린다.
 */
export interface WorkSource {
  readonly kind: "google" | "fixture";
  me(): Promise<{ address: string | null }>;
  listFiles(sinceIso: string, max: number): Promise<SourceFile[]>;
  listMail(sinceIso: string, limits: { sentMax: number; inboxMax: number }): Promise<MailListing>;
  readFile(id: string, maxChars: number): Promise<string | null>;
  readMail(id: string, maxChars: number): Promise<string | null>;
}
export const WORK_SOURCE_METHODS = ["me", "listFiles", "listMail", "readFile", "readMail"] as const;

/* ── ② 일 지도(남는 것) ── */
export type CadenceKind = "daily" | "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly" | "irregular";
export type Cadence = {
  kind: CadenceKind;
  /** 가운데 간격(일) — 가끔이면 null */
  everyDays: number | null;
  /** 0 = 일요일 … 6 = 토요일. 요일이 한쪽으로 몰렸을 때만 */
  weekday: number | null;
  /** 매달 · 석 달마다 일 때 그 날(1~31) — 날이 몰렸을 때만 */
  dayOfMonth: number | null;
};
export type EvidenceKind = "doc" | "sheet" | "slide" | "pdf" | "file" | "mail_sent" | "mail_received";
export const EVIDENCE_KINDS: readonly EvidenceKind[] = ["doc", "sheet", "slide", "pdf", "file", "mail_sent", "mail_received"];
/** 관련된 사람 — 이름 · 주소가 아니라 종류별 수(같은 회사 사람 · 바깥 회사(도메인 수) · 개인 메일 쓰는 사람) */
export type PeopleKind = "inside" | "company" | "person";
export const PEOPLE_KINDS: readonly PeopleKind[] = ["inside", "company", "person"];
/** 주로 상대하는 쪽 — AI 가 고른다(정해진 보기만) */
export const COUNTERPARTS = ["거래처", "손님", "세무·회계", "직원", "관공서", "협력사", "없음"] as const;
export type Counterpart = typeof COUNTERPARTS[number];
/** 대신 할 수 있는 정도 — draft 가 먼저(AI 가 모르면 고르는 값) */
export const DELEGATE_LEVELS = ["draft", "assist", "full", "human"] as const;
export type DelegateLevel = typeof DELEGATE_LEVELS[number];

export type WorkItem = {
  id: string;
  /** 업무 이름(AI · 가린 뒤 24자) — AI 가 못 지으면 코드가 종류로 짓는다 */
  name: string;
  /** 누가 지었나 */
  namedBy: "ai" | "code";
  cadence: Cadence;
  /** 근거가 된 파일 · 메일 종류와 개수(코드가 셈) */
  evidence: Array<{ kind: EvidenceKind; count: number }>;
  total: number;
  /** 마지막으로 한 날 · 다음에 할 날(한국 날짜 YYYY-MM-DD, 코드가 셈) */
  lastOn: string;
  nextOn: string | null;
  /** 쓰는 서식(AI · 가린 뒤 40자) — 원문 문장이 아니라 무엇으로 만드는지 */
  template: string | null;
  people: Array<{ kind: PeopleKind; count: number }>;
  counterpart: Counterpart;
  /** 대신 할 수 있는 정도(AI 판단 + 코드 상한: 돈 · 최종 제출이 들어가면 draft 까지) */
  delegate: { level: DelegateLevel; why: string };
};
export type SignalKind = "billing" | "credit" | "unread";
export const SIGNAL_KINDS: readonly SignalKind[] = ["billing", "credit", "unread"];
/** 알림 메일에서 찾은 되풀이 신호 — 정기 결제일 · 크레딧 소진 경고 · '읽지 않은 메시지' 알림(응대할 일이 다른 곳에 있다는 표시) */
export type WorkSignal = { kind: SignalKind; service: string; count: number; cadence: Cadence; lastOn: string; nextOn: string | null };
export type GapKind = "mail_sent_low" | "auto_heavy" | "unread_elsewhere" | "drive_low" | "no_mail" | "no_drive";
export const GAP_KINDS: readonly GapKind[] = ["mail_sent_low", "auto_heavy", "unread_elsewhere", "drive_low", "no_mail", "no_drive"];
/** 지도를 더 채우려면 어디를 연결하면 되는지 — 코드가 센 값에서 나온다(service 는 알림이 가리키는 서비스 · 없으면 null) */
export type GapHint = { kind: GapKind; count: number | null; service: string | null };

export type WorkMap = {
  version: 1;
  scannedAt: string;
  windowDays: number;
  /** 어디를 훑었나 */
  source: "google" | "fixture";
  coverage: {
    files: number;
    mailSent: number;
    mailHuman: number;
    mailAuto: number;
    /** 메일함 분류별(구글 탭) 대략 수 — 모르면 null */
    categories: { promotions: number; social: number; updates: number; forums: number } | null;
    /** 상한에 걸려 다 읽지 못했나 */
    truncated: boolean;
  };
  items: WorkItem[];
  signals: WorkSignal[];
  gaps: GapHint[];
  ai: { calls: number; cap: number; failed: number; dropped: number };
};
