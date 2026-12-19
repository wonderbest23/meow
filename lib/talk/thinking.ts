import { STATUS_WORDS } from "../agent/status-words";
import { customerStepLine } from "./customer-words";
import { maskPii } from "./pii";
import type { TalkCard, TalkEvent, TalkMessage } from "./protocol";
import { isSilentAnswer } from "./no-reply";
import { settledBubbles } from "./stream-events";

/*
 * 대화 안 '생각하는 중' 덩어리 — 2026-12-06 사장님 결정: "[참고 앱]은 상단에 진행중이 뜨잖아. 우리는 채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼"
 * 참고 앱과 일부러 다른 우리 것이다(참고 앱은 머리줄 이름 밑 회색 한 줄). 머리줄에는 진행 글이 없다 — 이름 알약만(app/plan/talk/TalkFrame.tsx).
 *   보내면    대화 맨 아래에 덩어리가 생긴다. 첫 줄 '부탁 읽는 중'(결과 차례는 '결과 정리하는 중')
 *   도는 동안 단계가 한 줄씩 쌓인다 — AI 차례의 도구(표 THINKING_TOOL_WORDS) · 맡긴 일의 걸음(작업 서버 steps → '…하는 중'). 지금 도는 줄은 반짝, 끝난 줄은 가라앉은 색
 *   확인할 때  승인 · 선택 카드가 뜨면 '확인을 기다리는 중'에서 멈추고(반짝 없음) 카드는 그 아래 따로 온다
 *   끝나면    한 줄로 접힌다 — 'N초 동안 생각함' · '멈춤 · N초' · '끝내지 못함 · N초'. 누르면 다시 펼쳐진다(접힌 것이 기본)
 *   답        말풍선 · 표 카드는 덩어리 아래에 온다
 *   다시 열어도 남는다 — AI 답의 덩어리는 그 말(message.thinking — 서버 기록 talk_messages.meta.thinking · 이 기기 기록),
 *              맡긴 일의 걸음은 그 일 카드(card.thinking — 서버 기록 talk_messages.cards · 이 기기 기록). 운영 DB 표는 바꾸지 않는다(있는 칸에 넣는다)
 *   한 덩어리  맡긴 일은 '일을 맡긴 AI 차례 + 일의 걸음 + 결과 차례'를 한 덩어리로 묶어 일 카드 자리에 그린다(thinkingPlan)
 * 단계 글에는 로그인 값 · 토큰이 든 주소 · 맡긴 비밀 값 · 내부 오류 원문을 넣지 않는다 — 모든 줄은 thinkingLine 을 거친다(주소는 사이트 이름만).
 * 생김새 값은 우리 것 표 lib/look/ours.json(참고 앱 실측 표와 따로 — 나중에 생김새만 한 번에 바꾼다).
 * 규칙 시험: scripts/talk-thinking.test.ts · 화면 규칙 scripts/ui-rules.d/thinking-in-chat.mjs
 */
export type TalkThinkingLine = { text: string; at: number };
export type TalkThinkingEnd = "done" | "stopped" | "failed";
export type TalkThinking = {
  startedAt: number;
  endedAt?: number;
  end?: TalkThinkingEnd;
  /** 손님 확인을 기다리는 중(승인 · 선택 · 로그인 카드) */
  wait?: true;
  /** 맡긴 일 — 이미 읽은 걸음 번호(작업 서버 steps 의 n). 같은 걸음을 두 번 적지 않는다 */
  seen?: number;
  lines: TalkThinkingLine[];
};

/** 줄 수 · 한 줄 글자 수 · 서버 기록에 넣는 크기(meta 칸은 DB 가 2048바이트까지 — 다른 값과 함께) */
export const THINKING_LIMITS = { lines: 40, chars: 40, metaBytes: 1400, cardBytes: 4000 } as const;

/** 덩어리 문구 — 우리 것(참고 앱 실측 다섯 가지와 따로) */
export const THINKING_WORDS = {
  live: "생각하는 중",
  ask: "부탁 읽는 중",
  report: "결과 정리하는 중",
  wait: "확인을 기다리는 중",
  write: "답 쓰는 중",
  resume: "이어서 하는 중",
  search: "웹 검색하는 중",
  browse: "웹 둘러보는 중",
  retry: "다시 해 보는 중",
  work: "할 일 처리하는 중",
  call: "전화하는 중",
  site: "사이트 여는 중",
  stopped: "멈춤",
  failed: "끝내지 못함",
} as const;
export const thinkingDoneWord = (time: string) => `${time} 동안 생각함`;

/** AI 차례의 도구 → 한 줄(도구 영문 이름 · AI 가 지은 말은 쓰지 않는다). 표에 없는 도구는 THINKING_WORDS.work */
export const THINKING_TOOL_WORDS: Readonly<Record<string, string>> = {
  start_work: "일 맡기는 중",
  stop_work: "맡긴 일 멈추는 중",
  change_work: "맡긴 일 조건 바꾸는 중",
  need_connection: "연결할 곳 확인하는 중",
  answer_request: "확인한 답 전하는 중",
  make_document: "문서 만드는 중",
  make_image: "그림 만드는 중",
  make_miniapp: "미니앱 만드는 중",
  list_artifacts: "모음함 찾아보는 중",
  draft_schedule: "일정 초안 만드는 중",
  place_call: "전화 준비하는 중",
  contact_counterpart: "연락 방법 찾는 중",
  send_text: "문자 준비하는 중",
  request_signature: "서명 요청 준비하는 중",
  apply_request: "신청서 준비하는 중",
  save_facts: "사업 정보 적는 중",
  get_business: "사업 정보 보는 중",
  make_plan: "계획서 준비하는 중",
  make_homepage: "홈페이지 준비하는 중",
  list_tasks: "할 수 있는 일 찾는 중",
  offer_choices: "고를 것 정리하는 중",
  show_card: "보여 줄 것 꺼내는 중",
  show_table: "결과 표 만드는 중",
  show_request_card: "확인할 것 꺼내는 중",
  open_settings: "설정 찾는 중",
  forget_identity: "본인 정보 지우는 중",
  document_checklist: "필요한 서류 찾는 중",
  check_business_number: "사업자 확인하는 중",
  find_support_programs: "받을 수 있는 지원사업 찾는 중",
  web_search: "웹 검색하는 중",
  find_priced_providers: "가격 공개한 곳 찾는 중",
  show_price_compare: "찾은 가격 정리하는 중",
  weather: "날씨 보는 중",
  directions: "길 찾는 중",
  find_parking: "주차장 찾는 중",
  karrot_search: "동네 매물 찾는 중",
  x_search: "글 찾아보는 중",
  memory_archive_now: "기억 정리하는 중",
  edit_episode: "기억 고치는 중",
  delete_episode: "기억 지우는 중",
  wait_for: "기다릴 일 걸어 두는 중",
  stop_wait: "기다리던 일 그만두는 중",
  wait_reply: "받은 답 세는 중",
};

/* ───────── 한 줄 거르기 ───────── */
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s'"<>()[\]{}]+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const QUERY_RE = /[?&#][^\s=&#]{1,40}=[^\s&#]*/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){1,2}/g;
/** 글자 · 숫자가 섞인 긴 조각(토큰 · 열쇠 · 세션 값) — 16자 넘게 */
const TOKEN_RE = /[A-Za-z0-9_-]*\d[A-Za-z0-9_-]*/g;
/** 내부 오류 원문 모양 — 이런 줄은 통째로 버린다 */
const ERROR_RE = /\b(?:error|exception|errno|stack|trace|undefined|null|NaN|ECONN[A-Z]*|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|ERR_[A-Z_]+|[A-Z][a-z]+Error|timeout|failed|denied|forbidden|unauthori[sz]ed)\b|\b(?:status|HTTP|code)\s*:?\s*[45]\d{2}\b|\bat\s+\S+\s*\(/i;
const HANGUL_RE = /[가-힣]/;

const hostOf = (raw: string) => {
  try { return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, ""); } catch { return ""; }
};

/**
 * 덩어리에 넣는 모든 글은 여기를 거친다 — 주소는 사이트 이름(호스트)만, 쿼리 값 · 이메일 · 토큰 · 비밀 값 모양은 지우고,
 * 내부 오류 원문 · 한글이 없는 줄 · 개인 식별 번호가 섞인 줄은 버린다(null). 40자까지
 */
export function thinkingLine(raw: unknown): string | null {
  let text = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!text || ERROR_RE.test(text)) return null;
  text = text.replace(EMAIL_RE, " ").replace(URL_RE, (hit) => ` ${hostOf(hit)} `).replace(QUERY_RE, " ").replace(JWT_RE, " ")
    .replace(TOKEN_RE, (hit) => (hit.length >= 16 || /^[0-9a-f]{12,}$/i.test(hit) ? " " : hit));
  // 비밀번호 · 주민번호 · 카드 번호 모양이 남아 있으면 그 줄은 쓰지 않는다(가린 글도 남기지 않는다)
  if (maskPii(text) !== text) return null;
  text = text.replace(/''|""/g, " ").replace(/\s+/g, " ").replace(/\s+([.,·])/g, "$1").trim();
  if (!text || !HANGUL_RE.test(text)) return null;
  return text.length > THINKING_LIMITS.chars ? `${text.slice(0, THINKING_LIMITS.chars - 1).trim()}…` : text;
}

/* ───────── 작업 서버 걸음(지난 일 말투) → 지금 하는 말투 ───────── */
const VERBS: Array<[RegExp, string]> = [
  [/눌렀어요$/, "누르는 중"], [/열었어요$/, "여는 중"], [/골랐어요$/, "고르는 중"], [/채웠어요$/, "채우는 중"], [/내렸어요$/, "내려 보는 중"],
  [/살펴봤어요$/, "살펴보는 중"], [/둘러봤어요$/, "둘러보는 중"], [/넣었어요$/, "넣는 중"], [/보냈어요$/, "보내는 중"], [/불러왔어요$/, "불러오는 중"],
  [/읽었어요$/, "읽는 중"], [/찾았어요$/, "찾는 중"], [/모았어요$/, "모으는 중"], [/옮겼어요$/, "옮기는 중"], [/닫았어요$/, "닫는 중"],
  [/적었어요$/, "적는 중"], [/썼어요$/, "쓰는 중"], [/들어갔어요$/, "들어가는 중"], [/돌아갔어요$/, "돌아가는 중"], [/돌아왔어요$/, "돌아오는 중"],
  [/봤어요$/, "보는 중"], [/했어요$/, "하는 중"], [/는 중이에요$/, "는 중"], [/중이에요$/, "중"],
];
/** 동사 앞의 목적격 조사(을(를) · 을 · 를)는 뺀다 — "'검색'을(를) 눌렀어요" → "'검색' 누르는 중". 기다리다는 '…기를 기다리는 중' 그대로 */
export function stepWord(raw: string): string | null {
  const clean = thinkingLine(raw);
  if (!clean) return null;
  if (/기다렸어요$/.test(clean)) return clean.replace(/기다렸어요$/, "기다리는 중");
  for (const [pattern, word] of VERBS) {
    const at = clean.search(pattern);
    if (at < 0) continue;
    // 앞 글자에 붙은 말(접속했어요 · 알아봤어요)은 붙인 채로 — 조사도 그대로 둔다
    if (at > 0 && HANGUL_RE.test(clean[at - 1])) return thinkingLine(`${clean.slice(0, at)}${word}`);
    const head = clean.slice(0, at).replace(/\s*(?:을\(를\)|를\(을\)|을|를)\s*$/, "").trim();
    return thinkingLine(head ? `${head} ${word}` : word);
  }
  return clean;
}

/** AI 차례의 활동 소식 → 한 줄(없으면 null — '생각 중…'은 머리 글 '생각하는 중'이 대신한다) */
export function activityWord(event: Extract<TalkEvent, { type: "activity" }>): string | null {
  if (event.typing) return null;
  if (event.state === "retrying") return THINKING_WORDS.retry;
  if (event.state !== "tool") return null;
  const tool = typeof event.tool === "string" ? THINKING_TOOL_WORDS[event.tool] : undefined;
  if (tool) return tool;
  if (event.label === STATUS_WORDS.search) return THINKING_WORDS.search;
  if (event.label === STATUS_WORDS.browse) return THINKING_WORDS.browse;
  return THINKING_WORDS.work;
}

/** 머리줄로 올라오던 한 줄(일 카드 · 전화 카드 · 줄 서기)을 덩어리 말로 */
export function liftedWord(text: string): string {
  if (text === STATUS_WORDS.search) return THINKING_WORDS.search;
  if (text === STATUS_WORDS.browse) return THINKING_WORDS.browse;
  if (text === STATUS_WORDS.thinking || text === STATUS_WORDS.typing) return THINKING_WORDS.live;
  if (text === STATUS_WORDS.command) return THINKING_WORDS.work;
  return thinkingLine(text) ?? THINKING_WORDS.work;
}

/* ───────── 덩어리 만들기 · 바꾸기(바뀐 것이 없으면 같은 것을 돌려준다) ───────── */
/** 끝 · 기다림 표시를 뗀 사본 */
function without(thinking: TalkThinking, ...keys: Array<"endedAt" | "end" | "wait">): TalkThinking {
  const copy = { ...thinking };
  for (const key of keys) delete copy[key];
  return copy;
}
function capped(thinking: TalkThinking): TalkThinking {
  return thinking.lines.length > THINKING_LIMITS.lines ? { ...thinking, lines: thinking.lines.slice(-THINKING_LIMITS.lines) } : thinking;
}
/**
 * 같은 글의 줄은 하나 — 처음 나온 차례 그대로(2026-12-10 점검 6차: '웹 검색하는 중 / 생각하는 중 / 웹 검색하는 중 …'이 겹쳐 펼쳐졌다).
 * 화면(thinkingSee · thinkingPlan) · 서버 기록(history.ts → thinkingSee) · 저장(cleanThinking)이 모두 이 함수를 지난다. 규칙 시험: scripts/rule-thinking-unique-lines.test.ts
 */
export function uniqueLines<L extends { text: string }>(lines: readonly L[]): L[] {
  const seen = new Set<string>();
  return lines.filter((line) => (seen.has(line.text) ? false : (seen.add(line.text), true)));
}
function withLine(thinking: TalkThinking, text: string | null, at: number): TalkThinking {
  if (!text || thinking.lines.some((line) => line.text === text)) return thinking;
  return capped({ ...thinking, lines: [...thinking.lines, { text, at }] });
}

/** 보낸 직후 — AI 답 자리에 덩어리 하나(첫 줄까지) */
export function thinkingStart(at: number, kind: "ask" | "report" = "ask"): TalkThinking {
  return { startedAt: at, lines: [{ text: kind === "report" ? THINKING_WORDS.report : THINKING_WORDS.ask, at }] };
}

/**
 * AI 차례의 흐름 소식 하나 — 도구는 한 줄 더하고(끝났던 덩어리면 다시 연다), 손님 눈에 답이 처음 보이면 멈춘다.
 * 'N초 동안 생각함'의 N 은 보낸 때부터 답이 처음 보인 때까지 하나(2026-12-09 점검 5차: 글 첫 조각 · 입력 중 소식에 멈춰 '2초'인데 답은 7초 뒤에 보였다).
 *   보인 때 = 카드 · 확정 답(assistant) · 다 쓴 말풍선이 생긴 글 조각(opts.shown — 부르는 쪽이 lib/talk/stream-events.ts settledBubbles 로 정한다). 입력 중 소식(typing)에는 멈추지 않는다
 * 규칙 시험: scripts/rule-thinking-time-fixed.test.ts
 */
export function thinkingSee(thinking: TalkThinking | undefined, event: TalkEvent, now: number, opts: { shown?: boolean } = {}): TalkThinking | undefined {
  if (!thinking) return thinking;
  if (event.type === "activity") {
    if (event.typing) return thinking;
    const word = activityWord(event);
    if (!word) return thinking;
    return withLine(thinking.endedAt ? without(thinking, "endedAt", "end") : thinking, word, now);
  }
  if ((event.type === "text" && event.text.trim() && opts.shown) || event.type === "card" || event.type === "assistant") return thinking.endedAt ? thinking : { ...thinking, endedAt: now, end: "done" };
  return thinking;
}
/** 이 글 조각이 붙은 뒤 다 쓴 말풍선이 하나라도 있나 — 화면 · 서버 기록이 같은 함수로 '답이 보인 때'를 정한다 */
export const answerShown = (textAfter: string) => settledBubbles(textAfter).length > 0;

/** 차례 끝 — 끝나지 않았으면 끝낸다(실패면 '끝내지 못함') */
export function thinkingDone(thinking: TalkThinking | undefined, now: number, failed = false): TalkThinking | undefined {
  if (!thinking) return thinking;
  if (failed) return thinking.end === "failed" ? thinking : { ...thinking, endedAt: thinking.endedAt ?? now, end: "failed" };
  return thinking.endedAt ? thinking : { ...thinking, endedAt: now, end: "done" };
}

/** 대화 목록에서 그 말 하나만 바꾼다 — 바뀐 것이 없으면 같은 목록(화면이 다시 그리지 않는다) */
export function thinkingInto(messages: TalkMessage[], id: string, change: (message: TalkMessage) => TalkMessage): TalkMessage[] {
  const index = messages.findIndex((message) => message.id === id);
  if (index < 0) return messages;
  const next = change(messages[index]);
  return next === messages[index] ? messages : [...messages.slice(0, index), next, ...messages.slice(index + 1)];
}

/** 화면의 말 하나에 — Talk.tsx 가 흐름 소식마다 부른다 */
export function thinkingOn(message: TalkMessage, event: TalkEvent, now: number): TalkMessage {
  const next = thinkingSee(message.thinking, event, now, { shown: event.type === "text" && answerShown(`${message.text}${event.text}`) });
  return next === message.thinking ? message : { ...message, thinking: next };
}
export function thinkingEnd(message: TalkMessage, now: number): TalkMessage {
  const next = thinkingDone(message.thinking, now, Boolean(message.failed));
  return next === message.thinking ? message : { ...message, thinking: next };
}

export type ThinkingRun = { status?: string; steps?: ReadonlyArray<{ n: number; by: string; text: string }> };
const ENDED = new Set(["done", "failed", "stopped"]);
/**
 * 맡긴 일의 상태(작업 서버 steps · status)를 일 카드 덩어리에 — 새 걸음만 한 줄씩(손님 · 시스템 걸음은 넣지 않는다: 손님 답은 대화에 이미 남고,
 * 시스템 걸음에는 멈춘 까닭 · 결제 확인 번호가 들 수 있다). 확인을 기다리면 '확인을 기다리는 중', 다시 돌면 '이어서 하는 중'
 */
export function workThinking(prev: TalkThinking | undefined, run: ThinkingRun, now: number, opts: { startUrl?: string } = {}): TalkThinking {
  let next: TalkThinking = prev ?? { startedAt: now, lines: [] };
  if (next.endedAt) return next;
  const status = String(run.status ?? "");
  if (next.wait && status && status !== "needs_human") next = withLine(without(next, "wait"), status === "running" ? THINKING_WORDS.resume : null, now);
  const seen = next.seen ?? 0;
  const fresh = (run.steps ?? []).filter((step) => Number.isFinite(Number(step.n)) && Number(step.n) > seen).sort((a, b) => Number(a.n) - Number(b.n));
  for (const step of fresh) {
    next = { ...next, seen: Math.max(next.seen ?? 0, Number(step.n)) };
    if (step.by !== "agent") continue;
    const host = opts.startUrl ? hostOf(opts.startUrl) : "";
    const first = !next.lines.length && /^사이트에 접속했어요$/.test(String(step.text).trim());
    // 걸음 이름의 기술 말 · 뜻 없는 줄(닫기 · 광고 누르기)은 손님 글 표로 거른다(lib/talk/customer-words.ts)
    next = withLine(next, first ? thinkingLine(host ? `${host} 여는 중` : THINKING_WORDS.site) : customerStepLine(stepWord(String(step.text))), now);
  }
  if (status === "needs_human" && !next.wait) next = withLine({ ...next, wait: true }, THINKING_WORDS.wait, now);
  if (ENDED.has(status)) next = { ...without(next, "wait"), endedAt: now, end: status as TalkThinkingEnd };
  return next === prev ? prev : next;
}

/** 일 카드에 적을 것 — run(작업 서버 상태)이 있으면 덩어리로 바꿔 넣는다. 바뀐 것이 하나도 없으면 null(적지 · 올리지 않는다) */
export function workPatchOf<P extends { run?: ThinkingRun; at?: number; runId?: string; outcome?: unknown }>(card: TalkCard | undefined, patch: P, now: number): (Omit<P, "run"> & { thinking?: TalkThinking }) | null {
  const { run, ...given } = patch;
  // 이미 끝난 일 카드(같은 일)에 또 온 끝 소식은 자리(at) · 결과를 바꾸지 않는다 — 지킴이 · 실시간 통로가 두 번 알려도 카드가 맨 아래로 내려오지 않게(scripts/rule-finished-job-stays.test.ts)
  const settled = card?.kind === "work" && Boolean(card.outcome) && (!given.runId || given.runId === card.runId);
  const rest = settled ? (Object.fromEntries(Object.entries(given).filter(([key]) => key !== "at" && key !== "outcome")) as typeof given) : given;
  const before = card?.kind === "work" ? card.thinking : undefined;
  const thinking = run && card?.kind === "work" && !card.outcome ? workThinking(before, run, now, { startUrl: card.startUrl }) : before;
  const changed = thinking !== before;
  if (!changed && !Object.keys(rest).length) return null;
  return { ...rest, ...(changed && thinking ? { thinking } : {}) };
}

/** 일 카드의 자리를 정할 시각 — 새 걸음이 오면 대화 맨 아래로 내려온다(덩어리가 늘 맨 아래에서 자란다) */
export const workPlaceAt = (card: TalkCard) => (card.kind === "work" ? Math.max(card.at ?? 0, card.thinking?.lines.at(-1)?.at ?? 0) : 0);

/* ───────── 저장 · 서버 기록용 거르기 ───────── */
/** 저장된 덩어리를 믿지 않는다 — 모양 · 줄 글(다시 거름) · 크기를 다시 본다. 크기를 넘으면 오래된 줄부터 뺀다 */
export function cleanThinking(raw: unknown, maxBytes: number = THINKING_LIMITS.cardBytes): TalkThinking | null {
  const value = (raw ?? {}) as Record<string, unknown>;
  const startedAt = Number(value.startedAt);
  if (!Number.isFinite(startedAt) || startedAt <= 0 || !Array.isArray(value.lines)) return null;
  const all = value.lines.flatMap((item): TalkThinkingLine[] => {
    const line = (item ?? {}) as Record<string, unknown>, text = thinkingLine(line.text), at = Number(line.at);
    return text && Number.isFinite(at) && at > 0 ? [{ text, at }] : [];
  });
  const lines = uniqueLines(all).slice(-THINKING_LIMITS.lines);
  const endedAt = Number(value.endedAt), end = value.end === "done" || value.end === "stopped" || value.end === "failed" ? value.end : undefined, seen = Number(value.seen);
  let clean: TalkThinking = { startedAt, ...(Number.isFinite(endedAt) && endedAt > 0 ? { endedAt } : {}), ...(end ? { end } : {}), ...(value.wait === true ? { wait: true as const } : {}), ...(Number.isSafeInteger(seen) && seen > 0 ? { seen } : {}), lines };
  const size = (item: TalkThinking) => new TextEncoder().encode(JSON.stringify(item)).length;
  while (clean.lines.length && size(clean) > maxBytes) clean = { ...clean, lines: clean.lines.slice(1) };
  return size(clean) <= maxBytes ? clean : null;
}

/* ───────── 그릴 자리 ───────── */
export type ThinkingState = "live" | "waiting" | "done" | "stopped" | "failed";
export type ThinkingView = { key: string; state: ThinkingState; lines: TalkThinkingLine[]; startedAt: number; endedAt?: number };
export type ThinkingPlan = {
  /** AI 말 위에 그리는 덩어리(말 번호 → 덩어리) */
  top: Map<string, ThinkingView>;
  /** 일 카드 바로 앞에 그리는 덩어리(카드 번호 → 덩어리) — 일을 맡긴 차례 · 일의 걸음 · 결과 차례를 한 덩어리로 */
  work: Map<string, ThinkingView>;
  /** 일 카드 덩어리가 없는데 위로 올라온 한 줄이 있을 때(전화 카드 · 줄 서기) — 대화 맨 아래 */
  extra: ThinkingView | null;
};
export const thinkingEnded = (state: ThinkingState) => state === "done" || state === "stopped" || state === "failed";
const lastAt = (lines: readonly TalkThinkingLine[], fallback: number) => lines.at(-1)?.at ?? fallback;
const endOf = (thinking: TalkThinking): ThinkingState => (thinking.end === "failed" ? "failed" : thinking.end === "stopped" ? "stopped" : "done");

/** 그릴 때만 붙는 '답 쓰는 중' 줄(기록에는 적지 않는다) */
const withWriting = (lines: readonly TalkThinkingLine[], at: number): TalkThinkingLine[] => (lines.at(-1)?.text === THINKING_WORDS.write ? [...lines] : [...lines, { text: THINKING_WORDS.write, at }].slice(-THINKING_LIMITS.lines));

/**
 * 대화 전체에서 덩어리를 어디에 그릴지 정한다 — 그리는 쪽(Talk.tsx)은 이 표대로만 놓는다.
 * streaming: 지금 흘러나오는 AI 답 번호 · busy: 아직 답을 기다리는 손님 말 번호(줄 선 말 · 보내는 중) · line: 위로 올라온 한 줄 · calling: 전화 중
 * 끝난 AI 차례는 손님을 기다리는 카드가 떠 있어도 끝 상태 한 줄로 접힌다 — 기다림은 카드가 보여 준다(2026-12-07 운영 · 규칙 시험 scripts/rule-thinking-ends-with-turn.test.ts) · writing: 답을 쓰기 시작했지만 아직 다 쓴 말풍선이 없는 AI 답(lib/talk/stream-events.ts talkWriting)
 */
export function thinkingPlan(messages: readonly TalkMessage[], opts: { streaming?: string | null; busy?: ReadonlySet<string>; line?: string | null; calling?: boolean; writing?: string | null; now?: number } = {}): ThinkingPlan {
  const now = opts.now ?? Date.now();
  const top = new Map<string, ThinkingView>(), work = new Map<string, ThinkingView>(), merged = new Set<string>();
  const byId = new Map(messages.map((message) => [message.id, message]));
  // 어느 일의 결과 차례(답) — 그 차례의 줄은 그 일의 덩어리에만 그린다. 결과 차례 안에서 이어 간 카드(휴대폰 길)가 같은 줄을 또 그리지 않게(scripts/rule-finished-job-stays.test.ts)
  const answers = new Set(messages.flatMap((message) => (message.role === "user" && message.report?.runId ? [`${message.id}-a`] : [])));
  for (const holder of messages) for (const card of holder.cards ?? []) {
    if (card.kind !== "work" || !card.runId) continue;
    const turn = holder.role === "assistant" && !answers.has(holder.id) ? holder.thinking : undefined;
    const notice = messages.find((message) => message.role === "user" && message.report?.runId === card.runId);
    const answer = notice ? byId.get(`${notice.id}-a`) : undefined;
    merged.add(holder.id); if (answer) merged.add(answer.id);
    const lines = uniqueLines([...(turn?.lines ?? []), ...(card.thinking?.lines ?? []), ...(answer?.thinking?.lines ?? [])]).slice(-THINKING_LIMITS.lines);
    const startedAt = turn?.startedAt ?? card.thinking?.startedAt ?? answer?.thinking?.startedAt ?? card.at ?? holder.at;
    let state: ThinkingState;
    if (card.outcome?.status === "stopped") state = "stopped";
    else if (card.outcome?.status === "failed") state = "failed";
    else if (!card.outcome) state = card.thinking?.wait ? "waiting" : "live";
    else if (answer ? !answer.thinking?.endedAt && (opts.streaming === answer.id) : Boolean(notice && opts.busy?.has(notice.id))) state = "live";
    else if (answer && opts.writing === answer.id) state = "live";
    else state = "done";
    const endedAt = thinkingEnded(state) ? (state === "done" ? answer?.thinking?.endedAt : undefined) ?? card.thinking?.endedAt ?? card.at ?? lastAt(lines, startedAt) : undefined;
    work.set(card.id, { key: `work-${card.id}`, state, lines: answer && opts.writing === answer.id ? withWriting(lines, answer.thinking?.endedAt ?? lastAt(lines, startedAt)) : lines, startedAt, ...(endedAt ? { endedAt } : {}) });
  }
  for (const message of messages) {
    if (message.role !== "assistant" || !message.thinking || merged.has(message.id)) continue;
    // 할 말 없는 답(빈 글 · '(답장 없음)' — 예전 기록 포함)은 'N초 동안 생각함' 줄도 그리지 않는다. 흐르는 중에는 그린다(lib/talk/no-reply.ts)
    if (opts.streaming !== message.id && isSilentAnswer(message)) continue;
    const thinking = message.thinking;
    let state: ThinkingState = thinking.endedAt ? endOf(thinking) : opts.streaming === message.id ? "live" : message.failed ? "failed" : "done";
    let lines = uniqueLines(thinking.lines);
    // 예전에 적힌 '확인을 기다리는 중' 끝줄은 끝난 차례에서 빼고 그린다(진행형으로 남지 않게)
    if (thinkingEnded(state) && lines.at(-1)?.text === THINKING_WORDS.wait) lines = lines.slice(0, -1);
    // 답을 쓰기 시작했지만 아직 다 쓴 말풍선이 없으면 '답 쓰는 중'으로 돈다 — 말풍선은 한꺼번에 오니 그사이 빈 곳이 없게(그릴 때만 · 요약 시간은 쓰기 시작한 때까지)
    if ((state === "done" || state === "live") && opts.writing === message.id) { state = "live"; lines = withWriting(lines, thinking.endedAt ?? lastAt(lines, thinking.startedAt)); }
    const endedAt = thinkingEnded(state) ? thinking.endedAt ?? lastAt(thinking.lines, thinking.startedAt) : undefined;
    top.set(message.id, { key: `top-${message.id}`, state, lines, startedAt: thinking.startedAt, ...(endedAt ? { endedAt } : {}) });
  }
  const running = [...work.values()].some((view) => !thinkingEnded(view.state));
  const extra = opts.line && !running ? { key: "extra", state: "live" as const, lines: [{ text: opts.calling ? THINKING_WORDS.call : liftedWord(opts.line), at: now }], startedAt: now } : null;
  return { top, work, extra };
}

/**
 * 펼침 — 도는 중(기다림 포함)에 처음 그리면 펼침, 끝난 덩어리를 처음 그리면(다시 열었을 때) 접힘, 끝나는 순간 접힘.
 * 그 밖에는 손님이 누른 대로(끝난 뒤 펼친 것 · 도는 중 접은 것은 그대로). was: 앞서 그린 상태(처음이면 null)
 */
export function thinkingOpenNext(open: boolean, was: ThinkingState | null, now: ThinkingState): boolean {
  if (was === null) return !thinkingEnded(now);
  if (!thinkingEnded(was) && thinkingEnded(now)) return false;
  if (thinkingEnded(was) && !thinkingEnded(now)) return true;
  return open;
}

/** 걸린 시간 — '42초' · '1분 12초'(1초 밑은 1초) */
export function thinkingTime(ms: number): string {
  const seconds = Math.max(1, Math.round((Number.isFinite(ms) ? ms : 0) / 1000));
  if (seconds < 60) return `${seconds}초`;
  const minutes = Math.floor(seconds / 60), rest = seconds % 60;
  return rest ? `${minutes}분 ${rest}초` : `${minutes}분`;
}

/** 덩어리 머리 글 — 도는 중 '생각하는 중', 끝나면 'N초 동안 생각함' · '멈춤 · N초' · '끝내지 못함 · N초' */
export function thinkingHead(view: Pick<ThinkingView, "state" | "startedAt" | "endedAt">): string {
  if (!thinkingEnded(view.state)) return THINKING_WORDS.live;
  const time = thinkingTime((view.endedAt ?? view.startedAt) - view.startedAt);
  if (view.state === "stopped") return `${THINKING_WORDS.stopped} · ${time}`;
  if (view.state === "failed") return `${THINKING_WORDS.failed} · ${time}`;
  return thinkingDoneWord(time);
}
