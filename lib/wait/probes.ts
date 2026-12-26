import { checkUrl } from "../agent/run/net-guard";
import { detectSiteBlock } from "../agent/run/site-block";
import { judgePage, LOGIN_PATH, squash } from "../agent/run/page-test";
import type { CheckResult, Wait } from "./machine";

export { judgePage } from "../agent/run/page-test";

/*
 * 화면 확인 — 공개 화면 하나를 읽어 코드가 견준다(AI 를 부르지 않는다 · 브라우저를 열지 않는다). 5분 실행(lib/wait/sweep.ts)만 쓴다.
 *   주소        https 공개 사이트만(만들 때 · 넘겨 보낼 때마다 lib/agent/run/net-guard.ts checkUrl). 넘겨 보내기는 세 번까지 직접 따라가며 다시 본다
 *   막힘        사이트가 막았거나(lib/agent/run/site-block.ts — 403 · 차단 안내 · 사람 확인) · 로그인 화면 · HTTP 오류 · 읽을 수 없는 글 · 연결 실패
 *               → 맞았다고 하지 않고 '막힘'(천천히 다시). 막힘을 뚫지 않는다(위장 · 캡차 풀이 없음)
 *   견주기      나타남 · 사라짐(글이 화면에 있나) · 아래로 · 위로(그 글 근처의 첫 숫자). 숫자를 못 찾으면 '읽을 수 없음'(막힘)
 * 화면 글은 견주는 데만 쓰고 남기지 않는다.
 */
const MAX_HOPS = 3;
const MAX_BYTES = 1_500_000;
const READABLE = /^(text\/html|text\/plain|application\/xhtml\+xml)\b/i;

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", "#39": "'" };
/** HTML → 보이는 글(제목 포함 · 스크립트 · 스타일 · 주석 빼고) */
export function htmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6}|#39);/gi, (whole, name: string) => {
      const key = name.toLowerCase();
      if (ENTITIES[key] !== undefined) return ENTITIES[key];
      const code = key.startsWith("#x") ? parseInt(key.slice(2), 16) : key.startsWith("#") ? Number(key.slice(1)) : NaN;
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/\s+/g, " ")
    .trim();
}




export const titleOf = (html: string) => htmlToText(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1] ?? "");
const blocked = (reason: Extract<CheckResult, { state: "blocked" }>["reason"]): CheckResult => ({ state: "blocked", reason });

/** 몸통을 앞 max 바이트까지만 읽는다(아주 큰 화면을 통째로 받지 않는다) */
export async function boundedText(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.byteLength;
  }
  if (size >= max) await reader.cancel().catch(() => undefined);
  const all = new Uint8Array(Math.min(size, max));
  let at = 0;
  for (const chunk of chunks) { const part = chunk.subarray(0, all.length - at); all.set(part, at); at += part.length; if (at >= all.length) break; }
  return new TextDecoder("utf-8", { fatal: false }).decode(all);
}

export type ProbeDeps = { fetch: typeof fetch; timeoutMs?: number };

/** 화면 확인 함수 하나 — 기다림의 주소를 읽어 조건을 견준다(되풀이 확인 기다림에만) */
export function pageProbe(deps: ProbeDeps): (wait: Wait) => Promise<CheckResult> {
  return async (wait) => {
    if (wait.check.how !== "page") return blocked("unreadable");
    const test = wait.check.test;
    let url = wait.check.url;
    let res: Response | null = null;
    try {
      for (let hop = 0; hop <= MAX_HOPS; hop++) {
        if (!url.startsWith("https://") || !checkUrl(url).ok) return blocked("http");
        const got = await deps.fetch(url, { method: "GET", redirect: "manual", cache: "no-store", headers: { accept: "text/html,text/plain;q=0.9", "accept-language": "ko-KR,ko;q=0.9" }, signal: AbortSignal.timeout(deps.timeoutMs ?? 15_000) });
        if (got.status >= 300 && got.status < 400) {
          const location = got.headers.get("location");
          if (!location || hop === MAX_HOPS) return blocked("http");
          url = new URL(location, url).toString();
          continue;
        }
        res = got;
        break;
      }
    } catch { return blocked("network"); }
    if (!res) return blocked("http");
    const finalUrl = res.url || url;
    if (!finalUrl.startsWith("https://") || !checkUrl(finalUrl).ok) return blocked("http");
    const type = res.headers.get("content-type") ?? "text/html";
    const readable = READABLE.test(type.trim());
    let body = "";
    try { body = readable ? await boundedText(res, MAX_BYTES) : ""; } catch { return blocked("network"); }
    const html = /html/i.test(type);
    const text = html ? htmlToText(body) : squash(body);
    // 사이트가 막았나 — 번호 · 주소 · 앞부분 글로(사람 확인 화면도 막힘으로: 서버는 넘겨받을 손님이 없다)
    if (detectSiteBlock({ url: finalUrl, title: html ? titleOf(body) : "", text, status: res.status })) return blocked("site_blocked");
    if (res.status === 401 || LOGIN_PATH.test(new URL(finalUrl).pathname)) return blocked("login");
    if (res.status >= 400) return blocked("http");
    if (!readable) return blocked("unreadable");
    const verdict = judgePage(text, test);
    return verdict === "unreadable" ? blocked("unreadable") : { state: verdict };
  };
}
