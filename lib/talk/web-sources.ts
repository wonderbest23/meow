import type { ToolDefinition, TurnBlock } from "../llm/tool-turn";
import type { TalkModel } from "./engine";
import { detectPii } from "./pii";
import { searchPool, type SearchPool } from "../providers/pool";

/*
 * 사실 질문은 웹 검색 먼저 — 서버 웹 검색 도구가 붙은 차례(TALK_WEB_SEARCH_ENABLED=1 + 운영자 · lib/talk/web-search-server.ts)에만 켜지는 두 가지.
 * 도구가 없는 차례(기본)에는 아무것도 바꾸지 않는다 — 도구 정의 · 지침 · 답 글자 그대로(모델을 감싸지 않는다).
 *   판단   손님 말을 코드가 읽지 않는다(낱말 목록 없음). 판단은 AI 몫이고, 코드는 도구와 상한만 준다:
 *          지침 한 줄(lib/talk/prompt.ts TALK_WEB_SEARCH_RULE) + AI 에게 가는 start_work 설명 한 문장(WORK_NOT_FOR_READS — 읽기만 하면 되는 물음은 웹 검색, 특정 사이트에서 해야 하는 일만 start_work)
 *   출처   AI 가 인용한 주소(text 블록 citations 의 web_search_result_location — lib/llm/tool-turn.ts 가 받은 그대로 쌓는다)만, 코드가 답 끝에 '출처' 줄로 놓는다. AI 는 주소를 쓰지 않는다(지침)
 *          주소 거름(safeSourceUrl): https 만 · 아이디 · 비밀번호 · 포트 칸이 있으면 버림 · 쿼리(?)와 조각(#)은 늘 뗀다 ·
 *          경로가 평범하지 않으면(개인 식별 번호 모양 · 숫자 7자리 넘게 이어짐 · @ = ; 같은 글자 · 토큰처럼 긴 조각) 사이트 주소만 남긴다
 *          검색 결과는 공개 색인의 페이지다. 서버 브라우저가 손님 세션으로 연 주소(인증 값이 섞일 수 있어 #710 에서 뺀 것)는 여전히 어디로도 가지 않는다 — 이 줄은 그 주소를 읽지 않는다
 *          음성 대화에서는 붙이지 않는다(주소를 소리로 읽지 않게)
 *   상한   검색 수 상한 · 값 계량은 그대로 web-search-server.ts(걸음당 TALK_WEB_SEARCH_MAX_USES · 손님 하루 상한 · 사용량 기록 llm_usage 값 줄 · 비용 상한)
 * 규칙 시험: scripts/talk-web-search-first.test.ts
 */
/** 견주는 답은 값마다 찾은 곳이 다르다 — 2026-12-27: 셋까지만 실어 네 번째 값의 출처가 빠졌다 */
export const WEB_SOURCES_MAX = 6;
export const WEB_SOURCES_HEAD = "출처:";
/** AI 에게 가는 start_work 설명에 덧붙는 말 — 웹 검색이 붙은 차례에만(도구 표 · 지침의 표 줄은 그대로 — 판단 줄은 지침 끝 TALK_WEB_SEARCH_RULE). 판단은 AI 몫(코드가 손님 말을 가르지 않는다) */
export const WORK_NOT_FOR_READS = "web_search is in this turn: a question that only needs reading (a fact, a fee, opening hours, a rule, news, a recommendation) is answered with web_search, not with this tool - do not open a site for it. Call this for a job that must be done on a particular site: log in, fill in, apply, book, buy, or read that site's own live listing (its search results, stock, seats, timetable), or when the search did not answer it.";

const PLAIN_SEGMENT = /^[\p{L}\p{N}._~-]{1,80}$/u;
const LONG_DIGITS = /\d{7,}/;
const TOKEN_LIKE = /^(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}$/;
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;

/** 출처 주소 하나 — 보여도 되는 모양(https://사이트/평범한 경로)으로, 아니면 null. 늘 원래 주소의 앞부분(사이트 + 경로)이다 */
export function safeSourceUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 2000) return null;
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (!HOST.test(host)) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  let decoded: string[] | null;
  try { decoded = segments.map((segment) => decodeURIComponent(segment)); } catch { decoded = null; }
  const plain = decoded !== null && segments.length <= 8
    && decoded.every((segment) => PLAIN_SEGMENT.test(segment) && !LONG_DIGITS.test(segment.replace(/[-._~]/g, "")) && !TOKEN_LIKE.test(segment))
    && !detectPii(decoded.join(" "));
  return `https://${host}${plain && segments.length ? `/${segments.join("/")}` : ""}`;
}

const flat = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** 같은 출처 줄인가 — 주소가 같으면 같다. 사이트 주소만 남은 줄은 이름까지 같아야 같다 */
const sameSource = (a: { title: string; url: string }, b: { title: string; url: string }) => a.url === b.url && (new URL(a.url).pathname !== "/" || a.title === b.title);

/** 이 답에서 AI 가 인용한 출처 — 인용 순서대로, 같은 주소는 한 번, 거름을 지난 것만 */
export function citedSources(blocks: readonly TurnBlock[]): Array<{ title: string; url: string }> {
  const out: Array<{ title: string; url: string }> = [];
  for (const block of blocks) {
    if (block?.type !== "text" || !Array.isArray(block.citations)) continue;
    for (const citation of block.citations as Array<Record<string, unknown> | null>) {
      if (citation?.type !== "web_search_result_location") continue;
      const url = safeSourceUrl(citation.url);
      if (!url) continue;
      const said = flat(citation.title, 60), title = said && !detectPii(said) && !/https?:/i.test(said) ? said : new URL(url).hostname;
      // 상품 번호가 길어 사이트 주소만 남은 줄은 주소가 같아도 다른 쪽이다 — 이름으로 가른다(한 쇼핑몰의 상품 넷 가운데 하나만 실렸다)
      if (out.some((item) => sameSource(item, { title, url }))) continue;
      out.push({ title, url });
    }
  }
  return out;
}

/** 답 끝 '출처' 줄 — 없으면 빈 글 */
export function sourcesLine(sources: ReadonlyArray<{ title: string; url: string }>): string {
  const picked = sources.slice(0, WEB_SOURCES_MAX);
  return picked.length ? [WEB_SOURCES_HEAD, ...picked.map((item) => `- ${item.title} ${item.url}`)].join("\n") : "";
}

/** AI 에게 가는 도구 정의 — start_work 설명 끝에 '읽기만 하면 되는 물음은 웹 검색' 한 문장(웹 검색이 붙은 차례에만 부른다). 다른 도구는 그대로 */
export function searchFirstDefinitions(definitions: readonly ToolDefinition[]): ToolDefinition[] {
  return definitions.map((definition) => (definition.name === "start_work" && !definition.description.includes(WORK_NOT_FOR_READS) ? { ...definition, description: `${definition.description} ${WORK_NOT_FOR_READS}` } : definition));
}

/**
 * 한 차례의 웹 검색 자리 — /api/talk 과 시험이 같은 문을 쓴다. 웹 검색이 붙지 않은 차례에는 아무것도 하지 않는다(wrap 은 받은 모델 그대로 · ensure 없음).
 *   wrap    AI 걸음마다 start_work 설명에 한 문장을 덧붙여 보내고(searchFirstDefinitions), 답에서 인용 출처를 모은다(citedSources)
 *   ensure  차례 끝에 '출처' 줄(엔진의 덧붙이기) — 음성 대화에는 없다
 *   pool    이번 차례 검색 결과 바구니(lib/providers/pool.ts — 주지 않으면 이 자리가 하나 만든다) — 걸음마다 검색 결과 · 인용 주소를 넣는다. 가격 비교 카드는 여기 있는 주소의 줄만 받는다
 */
export function webSearchTurn(input: { serverTools: ReadonlyArray<unknown>; voice?: boolean; pool?: SearchPool }): { wrap(model: TalkModel): TalkModel; ensure?: (said: string, cards: number) => string; pool?: SearchPool } {
  if (!input.serverTools.length) return { wrap: (model) => model };
  const pool = input.pool ?? searchPool();
  const seen: Array<{ title: string; url: string }> = [];
  return {
    pool,
    wrap: (model) => async (request) => {
      const result = await model({ ...request, tools: searchFirstDefinitions(request.tools) });
      if (result.ok) pool.collect(result.content);
      if (result.ok) for (const source of citedSources(result.content)) if (!seen.some((item) => sameSource(item, source))) seen.push(source);
      return result;
    },
    ...(input.voice ? {} : { ensure: (said: string) => { const line = sourcesLine(seen); return line && !said.includes(line) ? line : ""; } }),
  };
}
