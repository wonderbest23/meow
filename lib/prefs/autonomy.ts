/*
 * 어디까지 알아서 할까요 — 자율 채팅 · 실행형 에이전트가 손님에게 묻지 않고 해도 되는 범위. 순수 모듈(next · react · 환경값을 쓰지 않는다 — 작업 서버 러너도 그대로 가져다 쓴다).
 *   ask_all           다 물어보기              찾아보기 · 칸 채우기 · 저장 전에도 묻는다(대화 안에서 글을 쓰는 것만 그냥 한다)
 *   ask_irreversible  되돌리기 어려운 것만 묻기  찾아보기 · 초안 · 칸 채우기 · 저장은 알아서. 남에게 나가는 것(메시지 · 예약 · 전화)은 묻는다   ← 기본
 *   max_auto          최대한 알아서            메시지 · 예약 · 전화까지 알아서
 * 어느 단계에서도 결제 · 송금 · 최종 제출 · 삭제(그리고 본인 인증)는 묻는다 — mustAsk 가 단계와 상관없이 true 를 돌려준다.
 * 단계 값이 틀렸거나 모르는 행동이면 묻는 쪽으로 간다(닫힌 쪽이 기본).
 * 서버 브라우저에서 쓰는 곳: lib/agent/run/guard.ts — actionKindOf · buttonKind 가 한 걸음을 이 표의 행동으로 나누고 checkAction 이 mustAsk 로 승인 카드를 띄울지 정한다.
 *   단계가 바꾸는 것은 '되돌릴 수 있는 · 어려운 일반 행동(찾아보기 · 칸 채우기 · 보내기 · 예약) 앞에서 묻느냐'뿐이다.
 *   단계와 상관없이 늘 그대로인 선: 결제 · 송금 · 최종 제출은 승인해도 누르지 않고 화면을 넘긴다 · 비밀번호 · 카드 · 인증번호 칸은 AI 가 넣지 않는다 ·
 *   주소 규칙(net-guard.ts) · 정부 사이트는 승인해도 누르지 않는다(site-policy.ts).
 *   시작 길: 대화 도구 start_work → lib/agent/remote/service.ts(서버가 쿠키에서 읽는다) → 작업 서버 POST /runs { autonomy } → AgentRun. 규칙 시험: scripts/agent-autonomy.test.ts
 * 저장: AutonomyStore(읽기 · 쓰기). 계정 설정을 두는 DB 표가 아직 없어 지금 구현은 계정에 묶인 쿠키(lib/prefs/autonomy-server.ts) · 시험은 메모리.
 * 규칙 시험: scripts/prefs-autonomy.test.ts
 */
export type AutonomyLevel = "ask_all" | "ask_irreversible" | "max_auto";
export type ActionKind = "draft" | "look" | "fill" | "save" | "send" | "book" | "call" | "auth" | "pay" | "transfer" | "submit_final" | "delete";

export const AUTONOMY_DEFAULT: AutonomyLevel = "ask_irreversible";

/**
 * 화면에 보이는 세 단계 — 이름 + 한 줄(무엇을 묻고 무엇을 알아서 하는지) + 슬라이더 칸 아래 짧은 이름(short).
 * 표의 순서가 곧 슬라이더 칸 순서다(왼쪽 0 = 다 물어보기 → 오른쪽 2 = 최대한 알아서) — autonomyAt · autonomyIndex.
 */
export const AUTONOMY_LEVELS: ReadonlyArray<{ id: AutonomyLevel; label: string; short: string; line: string }> = [
  { id: "ask_all", label: "다 물어보기", short: "다 물어보기", line: "사이트를 열거나 칸을 채우기 전에도 먼저 물어요." },
  { id: "ask_irreversible", label: "되돌리기 어려운 것만 묻기", short: "어려운 것만 묻기", line: "찾아보기와 초안은 알아서 하고, 남에게 보내는 것은 물어요." },
  { id: "max_auto", label: "최대한 알아서", short: "최대한 알아서", line: "메시지 보내기 · 예약 · 전화까지 알아서 해요." },
];
/** 슬라이더 칸 번호 → 저장 값(운영 표 account_prefs.autonomy 의 세 값). 숫자가 아니면 기본 단계, 칸 밖이면 가까운 끝 칸 */
export function autonomyAt(index: number): AutonomyLevel {
  if (!Number.isFinite(index)) return AUTONOMY_DEFAULT;
  return AUTONOMY_LEVELS[Math.min(AUTONOMY_LEVELS.length - 1, Math.max(0, Math.round(index)))].id;
}
/** 저장 값 → 슬라이더 칸 번호. 모르는 값이면 기본 단계(ask_irreversible)의 칸 */
export function autonomyIndex(level: unknown): number {
  const at = AUTONOMY_LEVELS.findIndex((item) => item.id === level);
  return at >= 0 ? at : AUTONOMY_LEVELS.findIndex((item) => item.id === AUTONOMY_DEFAULT);
}
/** 세 단계 아래에 늘 보이는 한 줄 */
export const ALWAYS_ASK_LINE = "어느 단계에서도 결제 · 송금 · 최종 제출 · 삭제는 먼저 물어요.";

const RANK: Record<AutonomyLevel, number> = { ask_all: 0, ask_irreversible: 1, max_auto: 2 };

/**
 * 행동 종류 표 — auto 는 '이 단계부터 묻지 않고 한다'(null 이면 어느 단계에서도 묻는다).
 * 행동을 더할 때: 되돌릴 수 없거나 돈 · 남의 것이 걸리면 null 로 둔다.
 */
export const ACTION_KINDS: Record<ActionKind, { label: string; auto: AutonomyLevel | null }> = {
  draft: { label: "대화 안에서 글 · 표 쓰기", auto: "ask_all" },
  look: { label: "사이트 열어 찾아보기 · 읽기", auto: "ask_irreversible" },
  fill: { label: "신청서 칸 채우기(보내기 전)", auto: "ask_irreversible" },
  save: { label: "내 사업 정보 · 초안 저장", auto: "ask_irreversible" },
  send: { label: "남에게 메시지 · 메일 보내기", auto: "max_auto" },
  book: { label: "예약 잡기(돈이 들지 않는 것)", auto: "max_auto" },
  call: { label: "전화 걸기", auto: "max_auto" },
  auth: { label: "로그인 · 본인 인증", auto: null },
  pay: { label: "결제", auto: null },
  transfer: { label: "송금 · 이체", auto: null },
  submit_final: { label: "기관 · 업체에 최종 제출", auto: null },
  delete: { label: "삭제 · 해지 · 탈퇴", auto: null },
};
/** 어느 단계에서도 묻는 일 */
export const ALWAYS_ASK = (Object.keys(ACTION_KINDS) as ActionKind[]).filter((kind) => ACTION_KINDS[kind].auto === null);

export const isAutonomyLevel = (value: unknown): value is AutonomyLevel => typeof value === "string" && Object.hasOwn(RANK, value);
/**
 * 밖에서 온 단계 값(쿠키 · 작업 서버로 온 몸통) → 세 단계 가운데 하나. 없거나 이상하면 기본 단계(ask_irreversible).
 * 기본 단계는 이 기능이 생기기 전 서버 브라우저의 동작과 같다 — 예전 사이트(값을 안 보냄) · 예전 작업 서버(값을 모름)와 섞여도 동작이 바뀌지 않는다.
 * (mustAsk 에 이상한 값이 직접 들어가면 '다 물어보기'로 가지만, 시작 길은 늘 이 함수를 먼저 지난다)
 */
export const normalizeAutonomy = (value: unknown): AutonomyLevel => (isAutonomyLevel(value) ? value : AUTONOMY_DEFAULT);

/** 이 행동을 하기 전에 손님에게 물어야 하는가 — 순수 함수. 단계가 틀렸으면 '다 물어보기'로, 모르는 행동이면 묻는다 */
export function mustAsk(level: AutonomyLevel, actionKind: ActionKind): boolean {
  const kind = typeof actionKind === "string" && Object.hasOwn(ACTION_KINDS, actionKind) ? ACTION_KINDS[actionKind] : null;
  if (!kind || kind.auto === null) return true;
  return RANK[isAutonomyLevel(level) ? level : "ask_all"] < RANK[kind.auto];
}

// ── 저장 ──
/**
 * 계정 단위 읽기 · 쓰기. owner 는 계정을 가리키는 가명(계정 번호 원문 · 이메일이 아니다)
 * choice: 손님이 실제로 고른 값 — 한 번도 고르지 않았으면 null(read 는 그때 기본 단계를 준다). 자율 채팅이 첫 대화에서 물을지 정하는 데만 쓴다
 */
export interface AutonomyStore {
  read(owner: string): Promise<AutonomyLevel>;
  write(owner: string, level: AutonomyLevel): Promise<void>;
  choice?(owner: string): Promise<AutonomyLevel | null>;
}

/** 시험 · 미리보기용 — 서버 메모리 */
export class MemoryAutonomyStore implements AutonomyStore {
  private readonly rows = new Map<string, AutonomyLevel>();
  async read(owner: string) { return this.rows.get(owner) ?? AUTONOMY_DEFAULT; }
  async write(owner: string, level: AutonomyLevel) { this.rows.set(owner, level); }
  async choice(owner: string) { return this.rows.get(owner) ?? null; }
}

export const AUTONOMY_COOKIE = "oneul_autonomy";
const tag = (owner: string) => owner.replace(/[^a-f0-9]/gi, "").slice(0, 16).toLowerCase();
/** 쿠키 값 — "<단계>.<계정 꼬리표 16자>". 같은 기기에서 계정을 바꾸면 앞 계정의 값이 읽히지 않는다 */
export const autonomyCookieValue = (level: AutonomyLevel, owner: string) => `${level}.${tag(owner)}`;
/** 쿠키에 이 계정이 고른 값이 있으면 그 값 — 없거나 남의 값 · 이상한 값이면 null */
export function readAutonomyCookieChoice(raw: string | undefined | null, owner: string): AutonomyLevel | null {
  if (!raw || raw.length > 64) return null;
  const parts = raw.split(".");
  if (parts.length !== 2 || !isAutonomyLevel(parts[0]) || tag(owner).length !== 16 || parts[1] !== tag(owner)) return null;
  return parts[0];
}
export function readAutonomyCookie(raw: string | undefined | null, owner: string): AutonomyLevel {
  return readAutonomyCookieChoice(raw, owner) ?? AUTONOMY_DEFAULT;
}

export type AutonomyReply = { status: 200; body: { level: AutonomyLevel } } | { status: 400 | 401 | 503; body: { error: { code: string; message: string } } };
/** 저장 규칙 한 곳 — /api/prefs/autonomy 가 부른다. 로그인한 본인 것만 · 세 단계 가운데 하나만 · 저장이 안 되면 됐다고 말하지 않는다 */
export async function saveAutonomy(store: AutonomyStore, owner: string | null, level: unknown): Promise<AutonomyReply> {
  if (!owner) return { status: 401, body: { error: { code: "ACCOUNT_LOGIN_REQUIRED", message: "로그인이 필요해요." } } };
  if (!isAutonomyLevel(level)) return { status: 400, body: { error: { code: "PREFS_BAD_LEVEL", message: "고를 수 없는 단계예요." } } };
  try { await store.write(owner, level); } catch { return { status: 503, body: { error: { code: "PREFS_NOT_SAVED", message: "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." } } }; }
  return { status: 200, body: { level } };
}
