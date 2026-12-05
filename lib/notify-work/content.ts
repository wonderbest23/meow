/*
 * 작업 알림의 '내용 한 벌' — 대신 해 드리는 일의 상태를 알림 내용으로 바꾸는 순수 함수(2026-12-04).
 * 문구는 여기 표(WORK_NOTICE_TEXT) 하나에서만 나온다. 기기(웹 · 앱)와 보내는 길(메일 · 문자 · …)은 받은 글을 그대로 쓰고 스스로 문구를 만들지 않는다.
 * 이 파일은 다른 파일을 가져오지 않는다(브라우저 · 서버 어디서나 같은 결과) — 시험: scripts/notify-work.test.ts
 *
 *   - 같은 작업은 같은 자리(slot) → 알림이 쌓이지 않고 덮어쓴다
 *   - stamp 는 뒤로 가지 않는 번호 → 받는 쪽이 옛 소식을 버린다(rules.ts isNewer)
 *   - 소리는 사람이 필요할 때 · 끝났을 때 · 실패했을 때만
 *   - '내용 숨김'이면 일반 문구만(사이트 이름 · 세부 없음)
 *   - 행동은 [확인하기] 하나 — 알림에서 바로 승인 · 결제 · 제출하지 않는다
 */

/** 사람이 필요한 종류 — 승인 · 입력 · 로그인 · 인증 번호 · 화면 넘겨받기 */
export const WORK_NEEDS = ["approval", "input", "login", "code", "takeover"] as const;
export type WorkNeed = typeof WORK_NEEDS[number];

/** 작업 상태 — detail 은 작업이 남긴 쉬운 말 한 줄(없어도 된다). 메일 · 문자 · 알림톡에는 실리지 않는다 */
export type WorkStatus =
  | { kind: "running"; detail?: string | null; /** 끝난 걸음 수 / 전체 걸음 수 */ done?: number; total?: number }
  | { kind: "needs_human"; need: WorkNeed; detail?: string | null }
  | { kind: "done" | "failed" | "stopped"; detail?: string | null };

/** 상태 변화 한 번 — owner 는 계정 가명(알림은 계정에 묶인다), stamp 는 같은 작업 안에서 늘기만 하는 번호 */
export type WorkEvent = { runId: string; owner: string; stamp: number; status: WorkStatus; siteName?: string | null };

export const NOTICE_KEYS = ["running", "need_approval", "need_input", "need_login", "need_code", "need_takeover", "done", "failed", "stopped"] as const;
export type NoticeKey = typeof NOTICE_KEYS[number];

/** 알림의 단추는 이것 하나 — 누르면 그 작업 화면이 열린다 */
export const NOTICE_ACTION_LABEL = "확인하기";

/*
 * '내용 숨김' 제목 — 참고 앱(명세 04 의 2-3)은 숨김일 때 승인과 입력을 나눠 "승인이 필요해요" · "입력이 필요해요"로 보인다.
 * 로그인 · 인증 번호도 손님이 넣는 일이라 '입력'. 화면 넘겨받기는 참고 앱에 해당 그림이 없어 우리 일반 문구 그대로.
 */
const HIDDEN_LINE = "화면에서 확인해 주세요.";
const HIDDEN_APPROVAL = { hiddenTitle: "승인이 필요해요", hiddenLine: HIDDEN_LINE };
const HIDDEN_INPUT = { hiddenTitle: "입력이 필요해요", hiddenLine: HIDDEN_LINE };
const HIDDEN_NEED = { hiddenTitle: "직접 하실 일이 있어요", hiddenLine: HIDDEN_LINE };
/**
 * 문구 표 — 알림에 나오는 글은 전부 여기서만 나온다.
 * title · line: 평소 / hiddenTitle · hiddenLine: '내용 숨김'을 켠 손님(무슨 일인지 드러나지 않는 일반 문구)
 */
export const WORK_NOTICE_TEXT: Record<NoticeKey, { title: string; line: string; hiddenTitle: string; hiddenLine: string }> = {
  running: { title: "대신 진행하고 있어요", line: "끝나거나 직접 하실 일이 생기면 알려 드릴게요.", hiddenTitle: "대신 진행하고 있어요", hiddenLine: "화면에서 확인해 주세요." },
  need_approval: { title: "계속해도 되는지 확인해 주세요", line: "확인해 주시면 이어서 진행할게요.", ...HIDDEN_APPROVAL },
  need_input: { title: "알려 주실 내용이 있어요", line: "내용을 알려 주시면 이어서 진행할게요.", ...HIDDEN_INPUT },
  need_login: { title: "직접 로그인해 주세요", line: "로그인은 화면에서 직접 해 주셔야 해요. 마치면 이어서 진행할게요.", ...HIDDEN_INPUT },
  need_code: { title: "인증 번호를 넣어 주세요", line: "받으신 인증 번호를 화면에서 직접 넣어 주세요.", ...HIDDEN_INPUT },
  need_takeover: { title: "직접 하실 차례예요", line: "이 부분은 화면에서 직접 해 주셔야 해요. 마치면 이어서 진행할게요.", ...HIDDEN_NEED },
  done: { title: "맡기신 일을 마쳤어요", line: "결과는 화면에서 확인해 주세요.", hiddenTitle: "맡기신 일을 마쳤어요", hiddenLine: "화면에서 확인해 주세요." },
  failed: { title: "일을 끝내지 못했어요", line: "어디까지 했는지 화면에서 확인해 주세요.", hiddenTitle: "일을 끝내지 못했어요", hiddenLine: "화면에서 확인해 주세요." },
  stopped: { title: "일을 멈췄어요", line: "다시 시작하려면 화면에서 눌러 주세요.", hiddenTitle: "일을 멈췄어요", hiddenLine: "화면에서 확인해 주세요." },
};

/** 상태 4가지 색 · 단추(명세 04 ② — needs_human 눈에 띄는 색 + [확인하기] · failed 경고색 · done · running 기본). 화면 카드(components/agent-run-card.tsx STATUS_LABEL)와 같은 상태 한 벌 */
export const NOTICE_TONE: Record<NoticeKey, { tone: "attention" | "warning" | "plain"; action?: "확인하기" }> = {
  running: { tone: "plain" }, need_approval: { tone: "attention", action: "확인하기" }, need_input: { tone: "attention", action: "확인하기" }, need_login: { tone: "attention", action: "확인하기" },
  need_code: { tone: "attention", action: "확인하기" }, need_takeover: { tone: "attention", action: "확인하기" }, done: { tone: "plain" }, failed: { tone: "warning" }, stopped: { tone: "plain" },
};

/** 알림 내용 한 벌 — 어느 길로 보내든 이것 하나를 쓴다 */
export type WorkNotice = {
  key: NoticeKey;
  /** 제목 · 한 줄 — 문구 표에서 온 글 그대로 */
  title: string;
  line: string;
  /** 작업이 남긴 세부 한 줄 · 사이트 이름 — 숨김이면 null. 기기 알림에만 실린다(메일 · 문자 · 알림톡은 표의 글뿐) */
  detail: string | null;
  siteName: string | null;
  progress: { done: number; total: number } | null;
  /** 소리(울림) — 사람이 필요할 때 · 끝났을 때 · 실패했을 때만 true */
  sound: boolean;
  /** 색조(NOTICE_TONE) — attention 일 때만 기기 알림에 [확인하기] 단추가 붙는다 */
  tone: (typeof NOTICE_TONE)[NoticeKey]["tone"];
  /** 자리 꼬리표 — 같은 작업은 같은 값이라 알림이 덮어써진다 */
  slot: string;
  stamp: number;
  /** 누르면 열리는 주소 — 늘 우리 사이트의 그 작업 화면 */
  link: string;
  action: { label: typeof NOTICE_ACTION_LABEL; link: string };
  owner: string;
  hidden: boolean;
};

/* ── 주소 규칙: 알림이 여는 곳은 우리 도메인 아래 경로뿐(rules.ts 가 같은 것을 내보낸다) ── */
export const SITE_ORIGIN = "https://oneulstart.com";
/** 작업이 보이는 대화 화면 */
export const WORK_SCREEN_PATH = "/plan/talk";

/** 우리 사이트 아래 경로면 완성된 주소를, 아니면 null — 바깥 주소 · `//` · `javascript:` · 역슬래시 · 줄바꿈은 모두 거절 */
export function safeDeepLink(input: unknown): string | null {
  if (typeof input !== "string" || !input || input.length > 500) return null;
  let path = input;
  if (path === SITE_ORIGIN) path = "/";
  else if (path.startsWith(`${SITE_ORIGIN}/`)) path = path.slice(SITE_ORIGIN.length);
  // 공백 · 보이지 않는 글자 · 역슬래시는 브라우저마다 다르게 읽혀 바깥으로 새는 길이 된다
  if (!path.startsWith("/") || path.includes("//") || /[\u0000- \u007f\\]/.test(path)) return null;
  try {
    const url = new URL(path, SITE_ORIGIN);
    return url.origin === SITE_ORIGIN && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

const RUN_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** 작업 번호가 우리가 만든 모양이 아니면 주소 · 꼬리표에 그대로 싣지 않는다(짧은 지문으로 바꾼다) */
function fingerprint(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}
export function workSlot(runId: string) { return `work:${RUN_ID.test(runId) ? runId : `x${fingerprint(String(runId))}`}`; }
export function workLink(runId: string) {
  return safeDeepLink(RUN_ID.test(runId) ? `${WORK_SCREEN_PATH}?run=${runId}` : WORK_SCREEN_PATH) ?? `${SITE_ORIGIN}${WORK_SCREEN_PATH}`;
}

/** 상태 → 문구 표의 줄. 모르는 상태 · 종류가 와도 표 안의 줄로 떨어진다(조용한 쪽으로) */
export function noticeKey(status: WorkStatus): NoticeKey {
  if (status.kind === "needs_human") return (WORK_NEEDS as readonly string[]).includes(status.need) ? `need_${status.need}` as NoticeKey : "need_takeover";
  return status.kind === "done" || status.kind === "failed" || status.kind === "stopped" ? status.kind : "running";
}
export const isNeedKey = (key: NoticeKey) => key.startsWith("need_");
/** 울려도 되는 소식인가 — 진행 중 걸음과 손님이 스스로 멈춘 일은 조용히 */
export const soundFor = (key: NoticeKey) => isNeedKey(key) || key === "done" || key === "failed";

/** 손님에게 보일 수 없는 기술 글(영어 오류 · 오류 번호 · 코드 조각)인가 */
const TECHNICAL = /error|exception|undefined|\bnull\b|\bNaN\b|timeout|\bfailed\b|gateway|\bstack\b|\bHTTP\b|https?:|\w\.(ts|tsx|js|mjs)\b|::|[{}<>[\]]|\bE[A-Z]{4,}\b|ERR_|(오류|에러|코드)\s*\d+|(?<![\d,.])[45]\d\d(?![\d,.원개명건%])/i;
/** 세부 한 줄 다듬기 — 한 줄로, 80자까지, 긴 숫자는 가린다. 기술 글이면 통째로 버린다(표의 문구만 남는다) */
function plainLine(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text || TECHNICAL.test(text)) return null;
  const masked = text.replace(/\d[\d-]{4,}\d/g, "···");
  return masked.length > max ? `${masked.slice(0, max - 1)}…` : masked;
}

function progressOf(status: WorkStatus): WorkNotice["progress"] {
  if (status.kind !== "running") return null;
  const total = Math.floor(Number(status.total)), done = Math.floor(Number(status.done));
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(done)) return null;
  return { done: Math.min(Math.max(done, 0), total), total };
}

/** 상태 변화 한 번 → 알림 내용 한 벌. hidden: 손님이 '내용 숨김'을 켰는가 */
export function buildWorkNotice(event: WorkEvent, options: { hidden?: boolean } = {}): WorkNotice {
  const hidden = options.hidden === true;
  const key = noticeKey(event.status);
  const row = WORK_NOTICE_TEXT[key];
  const link = workLink(event.runId);
  return {
    key,
    title: hidden ? row.hiddenTitle : row.title,
    line: hidden ? row.hiddenLine : row.line,
    detail: hidden ? null : plainLine(event.status.detail, 80),
    siteName: hidden ? null : plainLine(event.siteName, 30),
    progress: hidden ? null : progressOf(event.status),
    sound: soundFor(key),
    tone: NOTICE_TONE[key].tone,
    slot: workSlot(event.runId),
    stamp: event.stamp,
    link,
    action: { label: NOTICE_ACTION_LABEL, link },
    owner: event.owner,
    hidden,
  };
}

/** 끝난 소식인가 — 끝 · 실패 · 멈춤 */
export const isEndKey = (key: NoticeKey) => key === "done" || key === "failed" || key === "stopped";
/**
 * 기기 알림의 본문 한 줄 — 참고 앱(명세 04 의 2-2 detail · 실측 5장): 끝난 알림의 본문은 그 일의 한 줄(실패 · 멈춤은 까닭, 끝은 사이트 이름).
 * 끝난 소식에 한 줄이 있으면 그것만, 없으면 표의 한 줄. 그 밖(사람 필요 · 진행)은 표의 한 줄 + 세부. 숨김이면 늘 표의 숨김 한 줄
 */
export function deviceBody(notice: WorkNotice, contentHidden = false): string {
  if (notice.hidden || contentHidden) return notice.line;
  if (isEndKey(notice.key)) return notice.detail ?? notice.siteName ?? notice.line;
  return notice.detail ? `${notice.line} ${notice.detail}` : notice.line;
}

/* ── 작업 서버의 상태(lib/agent/run/types.ts RunState)를 그대로 받는 다리 — 모양만 맞으면 된다(그 파일을 가져오지 않는다) ── */
export type RunLike = {
  id: string;
  status: string;
  steps: ReadonlyArray<{ at: number; text: string; by?: string }>;
  handoff: { reason: string; message: string; since: number } | null;
  result: { summary: string } | null;
  ended: string | null;
  startedAt: number;
  endedAt: number | null;
};
/** 넘김 까닭 → 사람이 필요한 종류. 결제 · 제출 · 확인은 '계속해도 되는지', 보안문자와 모르는 까닭은 '직접 하실 차례' */
const NEED_BY_REASON: Record<string, WorkNeed> = { login: "login", captcha: "takeover", payment: "approval", submit: "approval", confirm: "approval", input: "input", code: "code", approval: "approval", takeover: "takeover" };
const STATUS_RANK: Record<string, number> = { running: 0, needs_human: 1, done: 2, failed: 2, stopped: 2 };

/** 작업 상태에서 뒤로 가지 않는 번호를 만든다 — 마지막으로 무슨 일이 있었던 시각 + 같은 순간이면 상태 차례(진행 < 사람 필요 < 끝) */
export function stampOfRun(run: RunLike): number {
  const last = Math.max(run.startedAt || 0, run.steps.length ? run.steps[run.steps.length - 1].at || 0 : 0, run.handoff?.since ?? 0, run.endedAt ?? 0);
  return last * 4 + (STATUS_RANK[run.status] ?? 0);
}
export function fromRunState(run: RunLike, owner: string, extra: { siteName?: string | null; total?: number } = {}): WorkEvent {
  const lastStep = run.steps.length ? run.steps[run.steps.length - 1].text : null;
  const status: WorkStatus =
    run.status === "needs_human" ? { kind: "needs_human", need: NEED_BY_REASON[run.handoff?.reason ?? ""] ?? "takeover", detail: run.handoff?.message ?? null }
    : run.status === "done" ? { kind: "done", detail: run.result?.summary ?? null }
    : run.status === "failed" || run.status === "stopped" ? { kind: run.status, detail: run.ended }
    : { kind: "running", detail: lastStep, done: run.steps.filter((step) => step.by !== "system").length, total: extra.total };
  return { runId: run.id, owner, stamp: stampOfRun(run), status, siteName: extra.siteName ?? null };
}
