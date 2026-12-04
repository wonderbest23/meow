import { checkUrl, privateAddress } from "../agent/run/net-guard";

/*
 * 링크 미리보기 — 말풍선 안에 웹 주소가 있으면 그 말풍선 다음, 같은 쪽에 미리보기 카드(제목 · 도메인 · 대표 그림)가 붙는다(손님 말 · AI 말 둘 다, 누르면 열림).
 * 근거: 참고 앱 실측 10 §3-6(그림 없음 288×66) · §12-6 덤(그림 있음 288×229) · 앱 코드 사실 ChatLinkPreview(title, host, hasImage)(명세 01 §3-2).
 * 서버가 그 주소를 대신 읽어 제목 · 그림 주소만 돌려준다(/api/talk/link-preview — AI 를 부르지 않는다). 서버가 남의 주소를 여는 일이라 막는 것이 먼저다:
 *   주소      https 공개 사이트만(lib/agent/run/net-guard.ts checkUrl — 사설 · 내부 · 메타데이터 숫자 주소 · localhost · 점 없는 이름 · 아이디:비밀번호@ · 443 아닌 포트 · 오늘창업 자신)
 *   이름 풀기  숫자 주소가 아니면 이름이 실제로 어디로 풀리는지(A · AAAA)를 먼저 묻는다 — 하나라도 사설 · 내부 주소면 열지 않는다(DNS 로 내부를 가리키는 이름 막기). 못 풀면 열지 않는다
 *   넘겨주기  리다이렉트는 따라가지 않고 다음 주소를 받아 위 두 가지를 다시 본 뒤에 연다(3번까지)
 *   읽기      4초 · 256KB 까지 · HTML 만 · 쿠키 · 인증 없이. 대표 그림 주소도 같은 주소 규칙(글자)을 지나야 싣는다 — 그림은 서버가 열지 않는다(화면이 바로 불러온다)
 * 규칙 시험: scripts/talk-extras.test.ts
 */
export const LINK_PREVIEW = { timeoutMs: 4000, maxBytes: 262_144, redirects: 3, title: 120 } as const;
export type LinkPreview = { url: string; title: string; host: string; image?: string };
export type ResolveHost = (host: string) => Promise<string[]>;
export type LinkPreviewDeps = { fetch: typeof fetch; resolve: ResolveHost };

const TRAIL = /[.,!?;:'"’”)\]}>」』】〉》…]+$/u;
/** 말 안의 첫 웹 주소 — https 만, 끝에 붙은 문장부호 · 닫는 괄호는 뗀다 */
export function firstLink(text: string): string | null {
  const match = text.match(/https:\/\/[^\s<>"'`{}|\\^　-〿！-｠가-힣]+/i);
  if (!match) return null;
  const url = match[0].replace(TRAIL, "");
  try { return new URL(url).protocol === "https:" ? url : null; } catch { return null; }
}

/** 이 주소를 서버가 열어도 되는가 — 글자 규칙 + 이름이 풀리는 곳 */
export async function guardLink(url: string, resolve: ResolveHost): Promise<{ ok: true } | { ok: false; why: string }> {
  if (url === "about:blank") return { ok: false, why: "주소가 아니에요" };
  const verdict = checkUrl(url);
  if (!verdict.ok) return verdict;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  // 숫자 주소는 글자 규칙이 이미 보았다
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) return { ok: true };
  const addresses = await resolve(host).catch(() => [] as string[]);
  if (!addresses.length) return { ok: false, why: "주소를 찾지 못했어요" };
  if (addresses.some(privateAddress)) return { ok: false, why: "내부 주소는 열지 않아요" };
  return { ok: true };
}

const decodeEntities = (text: string) => text
  .replace(/&#x([0-9a-f]{1,6});/gi, (_, hex: string) => { const code = parseInt(hex, 16); return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ""; })
  .replace(/&#(\d{1,7});/g, (_, dec: string) => { const code = Number(dec); return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ""; })
  .replace(/&quot;/g, "\"").replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const tidy = (text: string) => decodeEntities(text).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, LINK_PREVIEW.title);

/** HTML 에서 제목 · 대표 그림 — og 먼저, 없으면 <title> */
export function readPreview(html: string, base: string): { title: string; image?: string } | null {
  const head = html.slice(0, LINK_PREVIEW.maxBytes);
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((tag) => tag[0]);
  const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i"))?.slice(2).find((value) => value !== undefined) ?? "";
  const meta = (key: string) => { const tag = metas.find((item) => attr(item, "property").toLowerCase() === key || attr(item, "name").toLowerCase() === key); return tag ? attr(tag, "content") : ""; };
  const title = tidy(meta("og:title") || meta("twitter:title") || (head.match(/<title\b[^>]*>([\s\S]{0,600}?)<\/title>/i)?.[1] ?? ""));
  if (!title) return null;
  const rawImage = decodeEntities(meta("og:image") || meta("og:image:url") || meta("twitter:image")).trim();
  let image: string | undefined;
  try { const absolute = rawImage ? new URL(rawImage, base).toString() : ""; if (absolute && checkUrl(absolute).ok) image = absolute.slice(0, 1000); } catch { image = undefined; }
  return { title, ...(image ? { image } : {}) };
}

function charsetOf(contentType: string, bytes: Uint8Array): string {
  const header = contentType.match(/charset\s*=\s*"?([\w-]+)/i)?.[1];
  if (header) return header.toLowerCase();
  let sniff = "";
  try { sniff = new TextDecoder("latin1").decode(bytes.subarray(0, 2048)); } catch { sniff = new TextDecoder("utf-8").decode(bytes.subarray(0, 2048)); }
  return (sniff.match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i)?.[1] ?? "utf-8").toLowerCase();
}
function decode(bytes: Uint8Array, charset: string): string {
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder("utf-8").decode(bytes); }
}

async function readCapped(res: Response): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader(), chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); length += value.byteLength;
    if (length >= LINK_PREVIEW.maxBytes) { void reader.cancel().catch(() => undefined); break; }
  }
  const out = new Uint8Array(Math.min(length, LINK_PREVIEW.maxBytes));
  let at = 0;
  for (const chunk of chunks) { const part = chunk.subarray(0, out.length - at); out.set(part, at); at += part.length; if (at >= out.length) break; }
  return out;
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);
/** 주소 하나의 미리보기 — 막히거나 못 읽으면 null(화면은 카드를 그리지 않는다) */
export async function fetchLinkPreview(url: string, deps: LinkPreviewDeps): Promise<LinkPreview | null> {
  let current = url;
  for (let hop = 0; hop <= LINK_PREVIEW.redirects; hop++) {
    const guard = await guardLink(current, deps.resolve);
    if (!guard.ok) return null;
    let res: Response;
    try {
      res = await deps.fetch(current, { method: "GET", redirect: "manual", credentials: "omit", headers: { accept: "text/html,application/xhtml+xml", "user-agent": "OneulstartLinkPreview/1.0" }, signal: AbortSignal.timeout(LINK_PREVIEW.timeoutMs) });
    } catch { return null; }
    if (REDIRECT.has(res.status)) {
      const next = res.headers.get("location");
      void res.body?.cancel().catch(() => undefined);
      if (!next) return null;
      try { current = new URL(next, current).toString(); } catch { return null; }
      continue;
    }
    if (!res.ok || !/text\/html|application\/xhtml\+xml/i.test(res.headers.get("content-type") ?? "")) { void res.body?.cancel().catch(() => undefined); return null; }
    const bytes = await readCapped(res).catch(() => null);
    if (!bytes) return null;
    const read = readPreview(decode(bytes, charsetOf(res.headers.get("content-type") ?? "", bytes)), current);
    if (!read) return null;
    return { url: current, title: read.title, host: new URL(current).hostname.replace(/^www\./, ""), ...(read.image ? { image: read.image } : {}) };
  }
  return null;
}

/** 이름 풀기 — 공개 DNS(DNS over HTTPS) 에 A · AAAA 를 묻는다(작업 서버 · Workers 어디서나 같은 길) */
export function dohResolve(fetcher: typeof fetch = fetch): ResolveHost {
  return async (host) => {
    const ask = async (type: "A" | "AAAA") => {
      const res = await fetcher(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(3000) });
      if (!res.ok) return [];
      const body = await res.json() as { Answer?: { type?: number; data?: unknown }[] };
      return (body.Answer ?? []).filter((answer) => answer.type === (type === "A" ? 1 : 28) && typeof answer.data === "string").map((answer) => String(answer.data));
    };
    const [v4, v6] = await Promise.all([ask("A").catch(() => []), ask("AAAA").catch(() => [])]);
    return [...v4, ...v6];
  };
}
