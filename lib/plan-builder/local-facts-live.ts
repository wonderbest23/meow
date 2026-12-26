import { checkUrl } from "../agent/run/net-guard";
import { boundedText, htmlToText, titleOf } from "../wait/probes";
import type { LocalFact } from "./local-facts";

/*
 * 찾은 가게와 자리가 지금도 있는지 — 표에 오를 주소를 한 번씩 열어 본다(AI 를 부르지 않는다, 0원).
 * 검색이 준 글은 옛 글일 수 있다: '폐점'이라고 적힌 가게를 비교표에 올렸고, 광고가 끝난 매물의 월세로 한도를 잡았다(2026-12-26 심사).
 * 빼는 것은 셋뿐이다 — 가게 이름 바로 옆에 폐점 · 폐업, 매물 화면이 끝났다고 말함, 화면이 사라짐(404 · 410). 막혔거나 느려서 못 본 것은 그대로 둔다.
 * https 공개 주소만 연다(넘겨 보낼 때마다 다시 본다). 읽은 글은 견주는 데만 쓰고 남기지 않는다.
 */
const TIMEOUT_MS = 6_000, MAX_HOPS = 3, MAX_BYTES = 1_500_000;
const CLOSED = "(?:폐점|폐업)(?![가-힣]|\\s?(?:소상공인|사업자|신고|지원|정리|절차))";
/** 매물 화면 제목 · 본문이 끝난 자리라고 말하는 꼴 — '거래완료 매물 보기' 같은 고르기 단추는 아니다 */
const ENDED_TITLE = /(?:광고|거래|계약|임대)(?:가|이)?\s?(?:종료|완료)/;
const ENDED_BODY = /(?:광고|거래|계약|게시)(?:가|이)?\s?(?:종료|완료)(?:되었습니다|됐습니다|된\s(?:상가\s)?매물입니다)|더 이상 볼 수 없는 매물/;

const spaced = (word: string) => [...word.replace(/\s+/g, "")].map(char => char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s?");
export function closedOnPage(fact: Pick<LocalFact, "kind" | "name">, html: string): boolean {
  if (fact.kind !== "competitor" && fact.kind !== "site") return false;
  const title = titleOf(html), body = htmlToText(html.replace(/<title\b[\s\S]*?<\/title\s*>/i, " "));
  if (fact.kind === "site") return ENDED_TITLE.test(title) || ENDED_BODY.test(body);
  // '호두커피(망원동)'은 괄호를 떼고, '호두커피 망원점'은 앞 낱말(세 글자부터)로도 찾는다 — 대조(local-facts.ts nameSupported)와 같은 규칙
  const whole = fact.name.replace(/[([（][^)\]）]*[)\]）]/g, " ").replace(/\s+/g, " ").trim(), first = whole.split(" ")[0], names = [whole, ...(first !== whole && first.length >= 3 ? [first] : [])].filter(name => name.replace(/\s+/g, "").length >= 2);
  return names.map(name => new RegExp(`${spaced(name)}[\\s()\\[\\]·:|-]{0,4}${CLOSED}|\\[\\s?${CLOSED}\\s?\\]\\s?${spaced(name)}`, "i")).some(pattern => pattern.test(title) || pattern.test(body));
}

export type LiveDeps = { fetch?: typeof fetch; timeoutMs?: number };
type Page = { gone: true } | { gone: false; html: string };
/** 화면 하나 — 못 열면 null(막힘 · 끊김 · 느림 · 안쪽 주소) */
async function openPage(first: string, deps: LiveDeps): Promise<Page | null> {
  const get = deps.fetch ?? globalThis.fetch, stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async (): Promise<Page | null> => {
    let url = first;
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      if (!checkUrl(url).ok) return null;
      const res = await get(url, { method: "GET", redirect: "manual", credentials: "omit", headers: { accept: "text/html;q=1,text/plain;q=0.8", "accept-language": "ko-KR,ko;q=0.9" }, signal: stop.signal });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (next) { url = new URL(next, url).toString(); continue; }
      if (res.status === 404 || res.status === 410) return { gone: true };
      return res.ok && /html|text\/plain/i.test(res.headers.get("content-type") ?? "") ? { gone: false, html: await boundedText(res, MAX_BYTES) } : null;
    }
    return null;
  };
  try {
    return await Promise.race([read(), new Promise<null>(resolve => { timer = setTimeout(() => { stop.abort(); resolve(null); }, deps.timeoutMs ?? TIMEOUT_MS); })]);
  } catch { return null; } finally { clearTimeout(timer); }
}

/** 지금도 있는 것만 — 차례는 그대로 */
export async function stillOpen(facts: LocalFact[], deps: LiveDeps = {}): Promise<LocalFact[]> {
  const pages = new Map(await Promise.all([...new Set(facts.map(fact => fact.url))].map(async url => [url, await openPage(url, deps)] as const)));
  return facts.filter(fact => { const page = pages.get(fact.url); return !page || (!page.gone && !closedOnPage(fact, page.html)); });
}
