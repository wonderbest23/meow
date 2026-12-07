import { plainText } from "./bubbles";
import { TALK_ENTRY_LABEL, TALK_HOME } from "./entry";

/*
 * 대화 찾기(☰ 서랍의 돋보기 → /plan/talk/search) — 순수 모듈(서버 · 화면 · 시험이 같이 쓴다). 참고 앱 실측(2026-12-06 화면 003 ~ 005, 값은 lib/measured/registry.json 'talk-search/*').
 *   찾는 곳   서버 대화 기록(lib/talk/history.ts TalkHistory.search) — 로그인한 계정(ownerHash)의 말만 · 기준 시각(HIDE_BEFORE) 전 말 · 숨은 결과 차례(report)는 빼고.
 *             서버 기록이 꺼져 있으면(TALK_HISTORY_ENABLED) 찾지 않는다.
 *   맞추기    찾는 말 한 덩어리를 글 안에서 그대로(큰 · 작은 글자 가리지 않음) — 화면에 보이는 글(굵게 표시를 지운 글) 기준.
 *   한 줄     맞은 곳이 멀면 그 앞 TALK_SEARCH.lead 글자만 두고 앞에 '… '(실측 004 — 한 줄에서 본 값) · 맞은 글자만 파랑.
 *   아랫줄    말풍선 아이콘 · 대화 이름(사업 이름, 사업 전 대화는 '대화') · 오른쪽 날짜(같은 해면 'M월 D일').
 *   누르면    그 대화를 열고 그 말까지 내려가 잠깐 강조한다(주소 ?msg= — app/plan/talk/use-talk-extras.ts useTalkJump). 사업 전 대화는 ?thread=new 로 연다(마지막 사업 대신).
 * 글은 우리 말로 쓴다(참고 앱 문구를 옮기지 않는다). 규칙 시험: scripts/talk-search.test.ts · scripts/ui-rules.d/talk-search.mjs
 */
export const TALK_SEARCH = {
  path: `${TALK_HOME}/search`,
  /** POST { q } — 찾는 말은 주소에 싣지 않는다 */
  api: "/api/talk/search",
  /** 대화 화면 주소에 붙여 그 말까지 내려가게 하는 이름 */
  jumpParam: "msg",
  /** 사업 전 대화를 열라는 표시(마지막으로 이야기한 사업 대신) */
  threadParam: "thread",
  threadNew: "new",
  /** 찾는 말 길이 상한 */
  maxQuery: 60,
  /** 보여 주는 줄 수 상한(실측 못 함 — 추정, talk-search/limit) */
  limit: 30,
  /** 맞은 곳 앞에 남기는 글자 수(talk-search/row.lead — 추정) */
  lead: 12,
  /** 한 줄로 보이는 글 길이(뒤는 화면이 … 로 자른다) */
  snippet: 120,
  /** 쓰는 동안 찾기 — 마지막 글자 뒤 기다림(talk-search/debounce — 추정) */
  debounceMs: 250,
  /** 누른 말을 강조하는 시간(talk-search/jump.highlight — 대입) */
  highlightMs: 1400,
} as const;

/** 화면 글 — 우리 말(참고 앱 문구를 옮기지 않는다) */
export const TALK_SEARCH_TEXT = {
  open: "대화 찾기",
  placeholder: "찾을 말 입력",
  field: "찾을 말",
  clear: "지우기",
  close: "찾기 닫기",
  list: "찾은 말",
  idle: "지난 대화에서 찾아요",
  loading: "찾는 중이에요",
  empty: "찾는 말이 없어요",
  failed: "지금은 찾지 못했어요",
} as const;
/** 사업 전 대화의 이름 */
export const TALK_SEARCH_PLACE_NEW = TALK_ENTRY_LABEL;

export type TalkSearchHit = { id: string; planId: string | null; place: string; role: "user" | "assistant"; text: string; hit: [number, number]; at: string };
export type TalkSearchView = "idle" | "loading" | "list" | "empty" | "failed";

/** POST /api/talk/search 의 답을 읽는다 — 모양이 틀린 줄은 버린다. 서버 기록이 꺼져 있거나 모양이 틀리면 null */
export function readSearchHits(raw: unknown): TalkSearchHit[] | null {
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
  if (!body || body.enabled !== true || !Array.isArray(body.results)) return null;
  return body.results.flatMap((item) => {
    const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const hit = Array.isArray(row.hit) && row.hit.length === 2 && row.hit.every((n) => Number.isInteger(n)) ? row.hit as [number, number] : null;
    const ok = typeof row.id === "string" && MESSAGE_ID.test(row.id) && (row.planId === null || typeof row.planId === "string") && typeof row.place === "string" && (row.role === "user" || row.role === "assistant")
      && typeof row.text === "string" && typeof row.at === "string" && hit && hit[0] >= 0 && hit[0] < hit[1] && hit[1] <= row.text.length;
    return ok ? [{ id: row.id as string, planId: row.planId as string | null, place: row.place as string, role: row.role as "user" | "assistant", text: row.text as string, hit: hit!, at: row.at as string }] : [];
  });
}

const CONTROL = /[\u0000-\u001f\u007f]/g;
/** 찾는 말 — 앞뒤 공백 · 줄바꿈 · 제어 글자를 지우고 상한까지. 비면 "" */
export function cleanSearchQuery(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, TALK_SEARCH.maxQuery).trim() : "";
}

/** 화면에 보이는 글 한 줄 — 굵게 · 링크 표시를 지우고 줄바꿈을 띄어쓰기로 */
export const searchableText = (text: string) => plainText(text).replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

/** 글 안에서 찾는 말의 자리(큰 · 작은 글자 가리지 않음). 없으면 -1 */
function findAt(flat: string, query: string): number {
  const lowFlat = flat.toLowerCase(), lowQuery = query.toLowerCase();
  // 소문자로 바꾸며 길이가 달라지는 글자(드문 경우)가 있으면 그대로 찾는다 — 자리가 어긋나지 않게
  return lowFlat.length === flat.length && lowQuery.length === query.length ? lowFlat.indexOf(lowQuery) : flat.indexOf(query);
}

/** 결과 한 줄 — 맞은 곳이 멀면 앞을 잘라 '… '를 붙이고, 맞은 글자 자리(hit)를 준다. 맞지 않으면 null */
export function searchSnippet(text: string, query: string, lead: number = TALK_SEARCH.lead): { text: string; hit: [number, number] } | null {
  const clean = cleanSearchQuery(query);
  if (!clean) return null;
  const flat = searchableText(text), at = findAt(flat, clean);
  if (at < 0) return null;
  const start = at > lead ? at - lead : 0, prefix = start > 0 ? "… " : "";
  const shown = prefix + flat.slice(start, start + Math.max(TALK_SEARCH.snippet, lead + clean.length));
  const from = prefix.length + at - start;
  return { text: shown, hit: [from, from + clean.length] };
}

const SEOUL = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric" });
const partsOf = (time: number) => Object.fromEntries(SEOUL.formatToParts(new Date(time)).filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)])) as { year: number; month: number; day: number };
/** 날짜 — 서울 시각으로 같은 해면 'M월 D일', 다른 해면 'YYYY년 M월 D일'(talk-search/row.dateFormat) */
export function searchDateLabel(at: string | number, now: number = Date.now()): string {
  const time = typeof at === "number" ? at : Date.parse(at);
  if (!Number.isFinite(time)) return "";
  const day = partsOf(time), today = partsOf(now);
  return `${day.year !== today.year ? `${day.year}년 ` : ""}${day.month}월 ${day.day}일`;
}

const MESSAGE_ID = /^[A-Za-z0-9_-]{1,100}$/;
/** 결과를 누르면 갈 주소 — 그 대화(사업 · 사업 전) + 그 말 */
export function talkJumpHref(planId: string | null, messageId: string): string {
  const params = new URLSearchParams(planId ? { planId } : { [TALK_SEARCH.threadParam]: TALK_SEARCH.threadNew });
  if (MESSAGE_ID.test(messageId)) params.set(TALK_SEARCH.jumpParam, messageId);
  return `${TALK_HOME}?${params.toString()}`;
}
/** 대화 화면 주소에서 내려갈 말 번호(모양이 틀리면 null) */
export function readTalkJump(search: string): string | null {
  const value = new URLSearchParams(search).get(TALK_SEARCH.jumpParam);
  return value && MESSAGE_ID.test(value) ? value : null;
}
/** 사업 전 대화를 열라는 주소인가(마지막 사업 대신) */
export const opensNewThread = (params: { get(name: string): string | null }) => params.get(TALK_SEARCH.threadParam) === TALK_SEARCH.threadNew;

/** 찾기 화면이 보일 모양 — 쓴 말이 없으면 쓰기 전, 앞 결과가 있으면 새 결과가 올 때까지 그대로 둔다 */
export function talkSearchView(state: { query: string; pending: boolean; failed: boolean; results: readonly unknown[] | null }): TalkSearchView {
  if (!cleanSearchQuery(state.query)) return "idle";
  if (state.failed) return "failed";
  if (state.results?.length) return "list";
  if (state.pending || state.results === null) return "loading";
  return "empty";
}
