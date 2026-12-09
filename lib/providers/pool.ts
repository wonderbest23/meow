import type { TurnBlock } from "../llm/tool-turn";
import { detectPii } from "../talk/pii";

/*
 * 이번 차례에 실제로 검색해서 나온 주소 — 비교 카드는 여기 있는 주소의 줄만 받는다(AI 가 업체 · 출처를 지어내지 못하게).
 *   채우는 곳  ① 서버 웹 검색(Anthropic web_search)의 결과 블록 · 인용(lib/talk/web-sources.ts webSearchTurn 이 AI 걸음마다 넣는다)
 *             ② 내장 웹 검색 도구(업체가 붙은 곳 — 합성 미리보기)를 find_priced_providers 가 직접 부른 결과
 *   한 차례(손님 말 하나)만 산다 — 다음 말에는 새 바구니. 주소는 https 만, 아이디 · 비밀번호 칸 · 개인 식별 정보 모양이 든 주소는 넣지 않는다
 *   같은 주소는 한 번(조각 # 은 떼고, 끝의 / 는 같은 주소로 본다)
 * 규칙 시험: scripts/rule-price-compare-searched.test.ts
 */
export type SearchHit = { title: string; url: string; snippet: string };
export type SearchPool = {
  add(hit: { title?: unknown; url?: unknown; snippet?: unknown }): void;
  /** AI 걸음의 답 블록에서 검색 결과 · 인용 주소를 모은다 */
  collect(blocks: readonly TurnBlock[]): void;
  /** 이 주소가 이번 차례 검색에 나왔으면 그 결과(나온 그대로의 주소) — 조각 · 끝 / 차이와, 쿼리를 뗀 같은 경로까지 같은 주소로 본다 */
  find(url: unknown): SearchHit | null;
  list(): SearchHit[];
};
export const POOL_MAX = 60;
const TEXT_MAX = 200, URL_MAX = 500;
const flat = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** 주소를 견줄 열쇠 — https 공개 주소가 아니면 null */
export function poolKey(raw: unknown): { full: string; path: string; href: string } | null {
  if (typeof raw !== "string" || !raw.trim() || raw.length > URL_MAX) return null;
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (detectPii(decodeSafe(url.pathname + url.search))) return null;
  url.hash = "";
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "") || "/";
  return { full: `${host}${path}${url.search}`, path: `${host}${path}`, href: url.href };
}
function decodeSafe(value: string) { try { return decodeURIComponent(value); } catch { return value; } }

/** 블록 안 어디에 있든 url 이 있는 검색 결과 모양을 찾는다(서버 검색 결과 · 동적 거르기 결과 · 인용) — 깊이 상한 */
function walk(value: unknown, out: Array<Record<string, unknown>>, depth: number) {
  if (depth > 5 || !value || typeof value !== "object" || out.length >= POOL_MAX * 2) return;
  if (Array.isArray(value)) { for (const item of value) walk(item, out, depth + 1); return; }
  const record = value as Record<string, unknown>;
  const type = typeof record.type === "string" ? record.type : "";
  if (typeof record.url === "string" && (type === "web_search_result" || type === "web_search_result_location" || type === "")) out.push(record);
  for (const key of ["content", "citations", "results"]) if (key in record) walk(record[key], out, depth + 1);
}

export function searchPool(): SearchPool {
  const hits: SearchHit[] = [];
  const keys = new Map<string, number>(), paths = new Map<string, number>();
  const pool: SearchPool = {
    add(hit) {
      const key = poolKey(hit.url);
      if (!key || hits.length >= POOL_MAX) return;
      const at = keys.get(key.full);
      if (at !== undefined) {
        // 같은 주소가 다시 나오면 비어 있던 제목 · 요약만 채운다
        const old = hits[at];
        hits[at] = { ...old, title: old.title || flat(hit.title, TEXT_MAX), snippet: old.snippet || flat(hit.snippet, TEXT_MAX) };
        return;
      }
      keys.set(key.full, hits.length);
      if (!paths.has(key.path)) paths.set(key.path, hits.length);
      hits.push({ title: flat(hit.title, TEXT_MAX), url: key.href, snippet: flat(hit.snippet, TEXT_MAX) });
    },
    collect(blocks) {
      for (const block of blocks) {
        if (!block || typeof block !== "object") continue;
        const type = String(block.type ?? "");
        // 검색 결과 블록(서버 도구) · 글 블록의 인용만 — 도구 입력 · 생각 블록은 보지 않는다
        if (!(/web_search/.test(type) && /result/.test(type)) && type !== "text") continue;
        const found: Array<Record<string, unknown>> = [];
        walk(type === "text" ? block.citations : block.content, found, 0);
        for (const item of found) pool.add({ title: item.title, url: item.url, snippet: item.snippet ?? item.cited_text });
      }
    },
    find(url) {
      const key = poolKey(url);
      if (!key) return null;
      const at = keys.get(key.full) ?? (key.full === key.path ? paths.get(key.path) : undefined);
      return at === undefined ? null : hits[at];
    },
    list: () => hits.slice(),
  };
  return pool;
}
