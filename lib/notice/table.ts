import { STATUS_WORDS } from "../agent/status-words";

/*
 * 알림 자료 표 — 손님에게 보이는 알림 글은 모두 여기 한 곳에서 나온다(2026-12-05 사장님: "알아서 확장되는 형태로 … 매번 시나리오가 달라질 테니").
 * 시나리오(일 종류)마다 알림을 새로 그리지 않는다. 틀은 세 개뿐이고(참고 앱 실측):
 *   progress  진행 카드 — 일 제목 + 지금 하는 걸음 한 줄 + 흐른 시간 + "그동안 다른 얘기 하셔도 돼요". 대화 안과 앱 밖(알림 창)에 같은 내용
 *   line      한 줄 알림 — 한 문장짜리(다른 기기에서 읽음 · 일 끝남 · 손님 손이 필요함)
 *   dialog    가운데 창 — 제목 + 설명 + 단추 둘(예: 새 버전 안내 [나중에][지금 업데이트])
 * 새 시나리오 = NOTICE_TABLE 에 한 줄. 일 종류를 모르는 범용 일도 {title}(일 제목)만 있으면 돈다 — 표에 없는 열쇠는 기본 줄(NOTICE_DEFAULT_KEY)로 그린다.
 *
 * 쓰는 곳
 *   그리기       components/notice-frame.tsx(세 틀) — renderNotice() 의 결과만 그린다
 *   대화 안 작업 카드  components/agent-run-card.tsx — 상태 알약 · 카드 한 줄을 runStatusBadge() · WORK_CARD_TEXT 에서 읽는다(생김새 그대로)
 *   앱 밖 알림     lib/notify-work/content.ts 의 WORK_NOTICE_TEXT(메일 · 웹 푸시 · 앱 알림 글)가 이 표의 push 칸에서 만들어진다
 *   앱 밖 연결 자리  lib/notice/outside.ts(스위치 기본 꺼짐 — 웹은 아무것도 안 함, 앱은 기기 부품 다리로 넘길 자리)
 * 이 파일은 순수 표다(브라우저 · 서버 어디서나 같은 결과). 규칙 시험: scripts/notice-table.test.ts(매 PR 신뢰성 시험)
 */

export const NOTICE_FRAMES = ["progress", "line", "dialog"] as const;
export type NoticeFrame = (typeof NOTICE_FRAMES)[number];

/** 글 안의 채울 칸 — {title} 일 제목 · {step} 지금 하는 걸음 · {elapsed} 흐른 시간 · {site} 사이트 이름. 이 밖의 칸은 표에 쓰지 않는다 */
export const NOTICE_SLOTS = ["title", "step", "elapsed", "site"] as const;
export type NoticeSlot = (typeof NOTICE_SLOTS)[number];
export type NoticeVars = Partial<Record<NoticeSlot, string | null | undefined>>;

/** 단추가 하는 일 — open(그 일 화면 열기) · later(나중에, 닫기만) · update(새 버전 받기) · close(닫기) */
export const NOTICE_ACTS = ["open", "later", "update", "close"] as const;
export type NoticeAct = (typeof NOTICE_ACTS)[number];
export type NoticeButton = { label: string; act: NoticeAct };

/** 색조 — 대화 카드 알약 색과 같은 넷(plain 기본 · attention 손님 차례 · warning 실패 · success 끝남) */
export type NoticeTone = "plain" | "attention" | "warning" | "success";

/** 앱 밖(메일 · 푸시) 글 — title · body 가 없으면 줄의 제목 · 본문 그대로. hidden* 는 손님이 '내용 숨김'을 켰을 때(무슨 일인지 드러나지 않는 일반 글) */
export type NoticePush = { title?: string; body?: string; hiddenTitle: string; hiddenBody: string };

export type NoticeRow = {
  frame: NoticeFrame;
  title: string;
  body: string;
  /** progress 틀의 흐른 시간 줄 */
  meta?: string;
  /** progress 틀 맨 아래 작은 줄 */
  note?: string;
  /** 대화 카드의 상태 알약 */
  badge?: string;
  tone: NoticeTone;
  buttons: readonly NoticeButton[];
  /** 손님 손이 필요한 줄 — 반드시 단추가 있다 */
  needsHand: boolean;
  /** 앱 밖(알림 창)으로도 보낼까 */
  outside: boolean;
  push?: NoticePush;
};

/* 공통 글 — 같은 글을 줄마다 다시 적지 않는다 */
const OPEN: NoticeButton = { label: "확인하기", act: "open" };
const SEE_SCREEN = "화면에서 확인해 주세요.";
const MEANWHILE = "그동안 다른 얘기 하셔도 돼요";
const HAND_BADGE = "직접 하실 차례";
/* '내용 숨김' 제목 — 참고 앱 실측(승인과 입력을 나눈다). 로그인 · 인증 번호도 손님이 넣는 일이라 '입력'. 화면 넘겨받기는 우리 일반 글 */
const HIDDEN_APPROVAL = { hiddenTitle: "승인이 필요해요", hiddenBody: SEE_SCREEN };
const HIDDEN_INPUT = { hiddenTitle: "입력이 필요해요", hiddenBody: SEE_SCREEN };
const HIDDEN_NEED = { hiddenTitle: "직접 하실 일이 있어요", hiddenBody: SEE_SCREEN };
const handRow = (title: string, body: string, hidden: { hiddenTitle: string; hiddenBody: string }): NoticeRow =>
  ({ frame: "line", title, body, badge: HAND_BADGE, tone: "attention", buttons: [OPEN], needsHand: true, outside: true, push: hidden });

/** 기본 줄 — 표에 없는 열쇠 · 모르는 일 종류가 오면 이 줄로 그린다 */
export const NOTICE_DEFAULT_KEY = "notice";

/**
 * 표 — 한 줄이 시나리오 하나. 일 상태 줄(started ~ stopped)은 일 종류를 모른다: 무슨 일인지는 {title} 칸이 말한다.
 * running · need_* · done · failed · stopped 의 열쇠는 작업 알림(lib/notify-work/content.ts NOTICE_KEYS)과 같다 — 그쪽 글이 이 줄에서 나온다.
 */
export const NOTICE_TABLE = {
  /* ── 일 상태 ── */
  started: { frame: "progress", title: "{title}", body: "맡기신 일을 시작했어요", meta: "{elapsed}", note: MEANWHILE, badge: "진행 중", tone: "plain", buttons: [], needsHand: false, outside: false },
  running: {
    frame: "progress", title: "{title}", body: "{step}", meta: "{elapsed}", note: MEANWHILE, badge: "진행 중", tone: "plain", buttons: [], needsHand: false, outside: true,
    push: { title: "대신 진행하고 있어요", body: "끝나거나 직접 하실 일이 생기면 알려 드릴게요.", hiddenTitle: "대신 진행하고 있어요", hiddenBody: SEE_SCREEN },
  },
  need_approval: handRow("계속해도 되는지 확인해 주세요", "확인해 주시면 이어서 진행할게요.", HIDDEN_APPROVAL),
  need_input: handRow("알려 주실 내용이 있어요", "내용을 알려 주시면 이어서 진행할게요.", HIDDEN_INPUT),
  need_login: handRow("직접 로그인해 주세요", "로그인은 화면에서 직접 해 주셔야 해요. 마치면 이어서 진행할게요.", HIDDEN_INPUT),
  need_code: handRow("인증 번호를 넣어 주세요", "받으신 인증 번호를 화면에서 직접 넣어 주세요.", HIDDEN_INPUT),
  need_takeover: handRow("직접 하실 차례예요", "이 부분은 화면에서 직접 해 주셔야 해요. 마치면 이어서 진행할게요.", HIDDEN_NEED),
  done: { frame: "line", title: "맡기신 일을 마쳤어요", body: "결과는 화면에서 확인해 주세요.", badge: "완료", tone: "success", buttons: [], needsHand: false, outside: true, push: { hiddenTitle: "맡기신 일을 마쳤어요", hiddenBody: SEE_SCREEN } },
  failed: { frame: "line", title: "일을 끝내지 못했어요", body: "어디까지 했는지 화면에서 확인해 주세요.", badge: "멈춤", tone: "warning", buttons: [], needsHand: false, outside: true, push: { hiddenTitle: "일을 끝내지 못했어요", hiddenBody: SEE_SCREEN } },
  stopped: { frame: "line", title: "일을 멈췄어요", body: "다시 시작하려면 화면에서 눌러 주세요.", badge: "멈춤", tone: "plain", buttons: [], needsHand: false, outside: true, push: { hiddenTitle: "일을 멈췄어요", hiddenBody: SEE_SCREEN } },
  /* ── 일과 상관없는 한 줄 · 가운데 창 ── */
  read_elsewhere: { frame: "line", title: "다른 기기에서 읽었어요", body: "{title}", tone: "plain", buttons: [], needsHand: false, outside: false },
  app_update: { frame: "dialog", title: "새 버전이 나왔어요", body: "지금 업데이트하면 새 기능을 쓸 수 있어요.", tone: "attention", buttons: [{ label: "나중에", act: "later" }, { label: "지금 업데이트", act: "update" }], needsHand: true, outside: false },
  /* ── 기본 줄 ── */
  [NOTICE_DEFAULT_KEY]: { frame: "line", title: "{title}", body: SEE_SCREEN, tone: "plain", buttons: [OPEN], needsHand: false, outside: false },
} as const satisfies Record<string, NoticeRow>;
export type NoticeKey = keyof typeof NOTICE_TABLE;
export const NOTICE_TABLE_KEYS = Object.keys(NOTICE_TABLE) as NoticeKey[];

/** 칸이 비었을 때 넣는 글 — 빈 칸 · 안 채워진 {칸}이 화면에 나가지 않는다 */
export const NOTICE_SLOT_DEFAULTS: Record<NoticeSlot, string> = { title: "맡기신 일", step: STATUS_WORDS.thinking, elapsed: "방금 시작", site: "사이트" };

/** 흐른 시간 글 — {n} 자리에 숫자. 10초 안은 '방금 시작' */
export const ELAPSED_WORDS = { justNow: NOTICE_SLOT_DEFAULTS.elapsed, seconds: "{n}초째", minutes: "{n}분째", hours: "{n}시간째", hoursMinutes: "{h}시간 {m}분째" } as const;

/**
 * 대화 안 작업 카드(components/agent-run-card.tsx)만 쓰는 글 — 상태 알약 · 카드 한 줄 중 상태 줄에 없는 것.
 * 화면 코드에 적지 않고 여기서 읽는다(생김새 · 글은 예전 그대로).
 */
export const WORK_CARD_TEXT = {
  runningLine: "서버에서 진행하고 있어요",
  waitingLine: "직접 하실 차례예요",
  approveBadge: "승인 기다리는 중",
  answerBadge: "답 기다리는 중",
  lostBadge: "다시 연결 중",
  loadingBadge: "불러오는 중",
  lostLine: "작업 서버에 다시 연결하고 있어요",
  loadingLine: "작업을 불러오고 있어요",
  goneLine: "작업을 찾지 못했어요",
} as const;

/** 작업 상태(RunState.status) → 표의 줄. 손님 차례는 넘겨받기 줄, 모르는 상태는 진행 줄(조용한 쪽) */
const RUN_STATUS_ROW: Record<string, NoticeKey> = { running: "running", needs_human: "need_takeover", done: "done", failed: "failed", stopped: "stopped" };
export function runStatusRow(status: string): NoticeKey { return RUN_STATUS_ROW[status] ?? "running"; }
/** 대화 카드의 상태 알약 — 표의 badge */
export function runStatusBadge(status: string): string {
  const row: NoticeRow = NOTICE_TABLE[runStatusRow(status)];
  return row.badge ?? NOTICE_TABLE.running.badge;
}

/** 끝난 일의 한 줄 — 표의 끝 줄(done · failed · stopped) 제목. 끝난 일의 카드 부제(components/agent-browser-card.tsx) */
export function runEndLine(status: string): string {
  const key = runStatusRow(status);
  return (key === "done" || key === "failed" || key === "stopped" ? NOTICE_TABLE[key] : NOTICE_TABLE.failed).title;
}

/** 표에 있는 열쇠인가 */
export function isNoticeKey(key: unknown): key is NoticeKey { return typeof key === "string" && Object.prototype.hasOwnProperty.call(NOTICE_TABLE, key); }

/** 흐른 시간 → 글. 숫자가 아니거나 음수면 '방금 시작' */
export function elapsedText(ms: unknown): string {
  const seconds = typeof ms === "number" && Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
  if (seconds < 10) return ELAPSED_WORDS.justNow;
  if (seconds < 60) return ELAPSED_WORDS.seconds.replace("{n}", String(seconds));
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return ELAPSED_WORDS.minutes.replace("{n}", String(minutes));
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return rest ? ELAPSED_WORDS.hoursMinutes.replace("{h}", String(hours)).replace("{m}", String(rest)) : ELAPSED_WORDS.hours.replace("{n}", String(hours));
}

/** 칸 값 다듬기 — 한 줄로, 60자까지. 비면 null(기본 글이 들어간다) */
function slotValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

/** 글의 {칸}을 채운다 — 아는 칸은 값(없으면 기본 글), 모르는 {칸}은 지운다(화면에 중괄호가 나가지 않게) */
export function fillNotice(template: string, vars: NoticeVars = {}): string {
  return template
    .replace(/\{(\w+)\}/g, (_, slot: string) => ((NOTICE_SLOTS as readonly string[]).includes(slot) ? slotValue(vars[slot as NoticeSlot]) ?? NOTICE_SLOT_DEFAULTS[slot as NoticeSlot] : ""))
    .replace(/\s+/g, " ")
    .trim();
}

/** 그릴 알림 한 벌 — 틀 부품(components/notice-frame.tsx)과 앱 밖 길(lib/notice/outside.ts)이 이것만 받는다 */
export type RenderedNotice = {
  key: NoticeKey;
  frame: NoticeFrame;
  title: string;
  body: string;
  meta: string | null;
  note: string | null;
  badge: string | null;
  tone: NoticeTone;
  buttons: readonly NoticeButton[];
  needsHand: boolean;
  outside: boolean;
  hidden: boolean;
};

/**
 * 열쇠 + 칸 값 → 그릴 알림. 표에 없는 열쇠면 기본 줄. hidden(손님이 '내용 숨김'을 켬)이면 칸 값을 쓰지 않고(일 제목 · 걸음 · 사이트가 드러나지 않게)
 * 앱 밖 숨김 글이 있는 줄은 그 글로 바꾼다.
 */
export function renderNotice(key: unknown, vars: NoticeVars = {}, options: { hidden?: boolean } = {}): RenderedNotice {
  const resolved: NoticeKey = isNoticeKey(key) ? key : NOTICE_DEFAULT_KEY;
  const row: NoticeRow = NOTICE_TABLE[resolved];
  const hidden = options.hidden === true;
  const use = hidden ? {} : vars;
  const title = hidden && row.push ? row.push.hiddenTitle : row.title;
  const body = hidden && row.push ? row.push.hiddenBody : row.body;
  return {
    key: resolved,
    frame: row.frame,
    title: fillNotice(title, use),
    body: fillNotice(body, use),
    meta: row.meta ? fillNotice(row.meta, use) : null,
    note: row.note ? fillNotice(row.note, use) : null,
    badge: row.badge ?? null,
    tone: row.tone,
    buttons: row.buttons,
    needsHand: row.needsHand,
    outside: row.outside,
    hidden,
  };
}

/** 앱 밖 글 한 벌(작업 알림 문구 표의 모양) — push 칸이 있는 줄만. title · body 가 없으면 줄의 글 그대로 */
export function pushText(key: NoticeKey): { title: string; line: string; hiddenTitle: string; hiddenLine: string } | null {
  const row: NoticeRow = NOTICE_TABLE[key];
  if (!row.push) return null;
  return { title: row.push.title ?? row.title, line: row.push.body ?? row.body, hiddenTitle: row.push.hiddenTitle, hiddenLine: row.push.hiddenBody };
}
