import hubsRaw from "../../data/providers/sources/findsemusa-hubs.json";
import { checkUrl } from "../agent/run/net-guard";
import { placeLabel, placeOf, placeWithin, type Place } from "./place";
import type { PriceSource, PricedService } from "./services";

/*
 * 가격을 공개한 페이지를 코드가 직접 읽는다 — 서비스 표(data/providers/services.json)의 sources 줄마다 읽는 법(reader)이 하나.
 * 2026-12-09 손님 대화 점검 2차: 웹 검색 한 번에 업체 하나 · 모음 페이지 · 다른 구 업체만 나왔다. 가격을 공개한 곳을 AI 가 고르지 않고 코드가 줄로 만든다.
 *   읽기     https · 표에 적힌 주소만(손님 말로 주소를 만들지 않는다) · robots.txt 가 막으면 열지 않는다 · 6초 · 1.5MB · 한 번 찾을 때 페이지 SEED_PAGES_MAX 장까지 · 6시간 기억
 *   줄       이름 · 가격 글(페이지 그대로) · 단위 · 지역 글 · 그 업체의 상세 페이지 주소. 읽은 페이지(모음 · 목록) 주소는 줄이 되지 못한다
 *   지역     줄의 지역 글을 코드가 행정구역으로 맞춘다(lib/providers/place.ts) — 목표 시군구 안의 줄만, 없으면 시도 전체로 넓히고 제목에 '대구 전체'라고 쓴다
 *   못 읽음   표에 읽는 곳이 없는 서비스 · 읽은 곳이 모두 막힘 · 줄 없음은 rows [] — 부르는 쪽(find_priced_providers)이 웹 검색 길로 간다
 * 규칙 시험: scripts/rule-price-seed-sources.test.ts
 */
export const SEED_PAGES_MAX = 3;
export const SEED_LIMITS = { timeoutMs: 6000, maxBytes: 1_500_000, cacheMs: 6 * 60 * 60 * 1000, rows: 5 } as const;
export const SEED_AGENT = "OneulstartPriceReader/1.0 (+https://oneulstart.com)";
export type SeedRow = { name: string; price: string; unit: string; region: string; url: string; place: Place | null };
export type SeedResult = { rows: SeedRow[]; scope: "unit" | "sido" | "none"; label: string; hosts: string[]; read: string[]; skipped: Array<{ url: string; why: string }> };
export type SeedFetch = (url: string, init: RequestInit) => Promise<Response>;

type Hub = { path: string; sido: string; name: string; sigungu?: string; area?: string };
const HUBS = (hubsRaw as { pages: Hub[] }).pages;

/* ───────── 읽는 법 — HTML → 줄(순수 함수) ───────── */
const decode = (text: string) => text.replace(/<!-- -->/g, "").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const absolute = (href: string, base: string) => { try { const url = new URL(decode(href), base); return url.protocol === "https:" ? url.href : ""; } catch { return ""; } };
const won = (text: string) => /^\d{1,3}(,\d{3})+원$|^\d+원$/.test(text);

/** 찾아줘세무사 지역 허브 — 세무사 카드(이름 · 사무소 · 동 · 기장료(월) · 상세 주소) */
export function readFindsemusaHub(html: string, pageUrl: string, hint: Place | null): SeedRow[] {
  const out: SeedRow[] = [];
  for (const match of html.matchAll(/<li class="pc-card">([\s\S]*?)<\/li>/g)) {
    const card = match[1];
    const href = card.match(/class="pc-card__who"[^>]*href="([^"]+)"|href="([^"]+)"[^>]*class="pc-card__who"/);
    const who = decode(card.match(/<strong>([^<]+)<\/strong>/)?.[1] ?? ""), office = decode(card.match(/<em>([^<]*)<\/em>/)?.[1] ?? "");
    const dong = decode(card.match(/class="pc-card__dong">([^<]*)</)?.[1] ?? ""), fee = decode(card.match(/class="fee">([^<]*)</)?.[1] ?? "");
    const url = absolute(href?.[1] ?? href?.[2] ?? "", pageUrl);
    if (!who || !won(fee) || !url) continue;
    out.push({ name: office && office !== who ? `${office}(${who})` : who, price: `월 ${fee}`, unit: "월 기장료", region: dong, url, place: placeOf(dong, hint) });
  }
  return out;
}

/** 코워크시티 비상주 지점 목록 — 카드(이름 · 주소 · 1년 값) + 지점 상세 주소는 페이지의 ItemList(JSON-LD) */
export function readCoworkcityOffices(html: string, pageUrl: string): SeedRow[] {
  const urls = new Map<string, string>();
  for (const block of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const data = JSON.parse(block[1]) as { "@graph"?: unknown[] } & Record<string, unknown>;
      for (const node of [data, ...(Array.isArray(data["@graph"]) ? data["@graph"] : [])] as Array<Record<string, unknown>>) {
        if (node?.["@type"] !== "ItemList" || !Array.isArray(node.itemListElement)) continue;
        for (const item of node.itemListElement as Array<{ name?: unknown; url?: unknown }>) if (typeof item.name === "string" && typeof item.url === "string") urls.set(decode(item.name), absolute(item.url, pageUrl));
      }
    } catch { /* 읽지 못한 자료 블록은 건너뛴다 */ }
  }
  const out: SeedRow[] = [];
  const clean = html.replace(/<!-- -->/g, "");
  for (const match of clean.matchAll(/<h3[^>]*>([^<]+)<\/h3>\s*<p[^>]*>([^<]+)<\/p>([\s\S]{0,1200}?)<span[^>]*>([\d,]+)원<\/span>/g)) {
    const name = decode(match[1]), address = decode(match[2]), price = `${match[4]}원`, url = urls.get(name) ?? "";
    if (!name || !url || !won(price)) continue;
    out.push({ name: `코워크시티 ${name}`, price: `1년 ${price}`, unit: "1년 이용료", region: address, url, place: placeOf(address) });
  }
  return out;
}

/** 작심스페이스 전국 지점 — 줄마다 이름 · 주소 · '12개월 ○원' · 지점 상세 주소 */
export function readZaksimspaceLocations(html: string, pageUrl: string): SeedRow[] {
  const out: SeedRow[] = [];
  const clean = html.replace(/<!-- -->/g, "");
  for (const match of clean.matchAll(/<li>([\s\S]*?)<\/li>/g)) {
    const item = match[1];
    const name = decode(item.match(/<p class="text-\[15px\][^"]*">([^<]+)/)?.[1] ?? "");
    const address = decode(item.match(/<p class="text-\[12px\][^"]*line-clamp-1">([^<]+)<\/p>/)?.[1] ?? "");
    const total = item.match(/(\d+)개월\s*([\d,]+원)/);
    const href = item.match(/href="(\/locations\/[^"]+)"/)?.[1] ?? "";
    const url = href ? absolute(href, pageUrl) : "";
    if (!name || !address || !total || !url || total[1] !== "12") continue;
    out.push({ name: `작심스페이스 ${name}`, price: `1년 ${total[2]}`, unit: "1년 이용료", region: address, url, place: placeOf(address) });
  }
  return out;
}

const READERS: Record<string, (html: string, pageUrl: string, hint: Place | null) => SeedRow[]> = {
  "findsemusa-hub": readFindsemusaHub,
  "coworkcity-offices": (html, url) => readCoworkcityOffices(html, url),
  "zaksimspace-locations": (html, url) => readZaksimspaceLocations(html, url),
};
export const SEED_READERS: readonly string[] = Object.keys(READERS);

/* ───────── 어느 페이지를 읽을지 — 지역 → 주소(표에서만) ───────── */
/** 지역 허브 고르기 — 목표 시군구의 허브(동네 허브보다 시군구 허브 먼저), 없으면 시도 허브. 둘 다 있으면 둘 다(넓힐 때 쓴다) */
export function hubPages(target: Place | null): Array<{ page: string; place: Place }> {
  if (!target) return [];
  const exact = target.unit ? HUBS.filter((hub) => hub.sido === target.sido && hub.sigungu && !hub.area && (hub.sigungu === target.unit || target.unit!.startsWith(`${hub.sigungu} `) || hub.sigungu.startsWith(`${target.unit} `))) : [];
  const area = target.unit && !exact.length ? HUBS.filter((hub) => hub.sido === target.sido && hub.sigungu === target.unit && hub.area) : [];
  const city = HUBS.filter((hub) => hub.sido === target.sido && !hub.sigungu && !hub.area);
  const pick = [...exact.slice(0, 1), ...area.slice(0, 1), ...city.slice(0, 1)];
  return pick.map((hub) => ({ page: hub.path, place: hub.sigungu ? { sido: hub.sido, unit: hub.sigungu } : { sido: hub.sido } }));
}
export function sourcePages(source: PriceSource, target: Place | null): Array<{ url: string; hint: Place | null }> {
  if (!source.url.includes("{page}")) return [{ url: source.url, hint: null }];
  if (source.pages === "findsemusa-hubs") return hubPages(target).map((hub) => ({ url: source.url.replace("{page}", hub.page), hint: hub.place }));
  return [];
}

/* ───────── robots.txt ───────── */
/** robots.txt 가 이 경로를 막는가 — 우리 이름(OneulstartPriceReader) 무리가 있으면 그것, 없으면 * 무리. 가장 긴 규칙이 이긴다(같으면 Allow) */
export function robotsAllows(robots: string, path: string, agent = "OneulstartPriceReader"): boolean {
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; pattern: string }> }> = [];
  let current: (typeof groups)[number] | null = null, lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase(), value = line.slice(colon + 1).trim();
    if (key === "user-agent") { if (!current || !lastWasAgent) { current = { agents: [], rules: [] }; groups.push(current); } current.agents.push(value.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (!current || (key !== "allow" && key !== "disallow")) continue;
    if (key === "disallow" && !value) continue;
    current.rules.push({ allow: key === "allow", pattern: value });
  }
  const mine = groups.filter((group) => group.agents.some((name) => name !== "*" && agent.toLowerCase().includes(name)));
  const chosen = mine.length ? mine : groups.filter((group) => group.agents.includes("*"));
  let best: { allow: boolean; length: number } | null = null;
  for (const rule of chosen.flatMap((group) => group.rules)) {
    const anchored = rule.pattern.endsWith("$");
    const source = rule.pattern.replace(/\$$/, "").split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    if (!new RegExp(`^${source}${anchored ? "$" : ""}`).test(path)) continue;
    const length = rule.pattern.length;
    if (!best || length > best.length || (length === best.length && rule.allow)) best = { allow: rule.allow, length };
  }
  return best ? best.allow : true;
}

/* ───────── 읽어 오기 — 표의 주소만 · 기억 ───────── */
type Memo = { at: number; text: string | null };
const memo = new Map<string, Memo>();
async function readText(url: string, fetcher: SeedFetch, now: number, maxBytes: number): Promise<string | null> {
  const hit = memo.get(url);
  if (hit && now - hit.at < SEED_LIMITS.cacheMs) return hit.text;
  let text: string | null = null;
  try {
    const res = await fetcher(url, { method: "GET", redirect: "follow", credentials: "omit", headers: { "user-agent": SEED_AGENT, accept: "text/html,text/plain" }, signal: AbortSignal.timeout(SEED_LIMITS.timeoutMs) });
    // 넘겨준 곳이 다른 사이트면 읽지 않는다
    if (res.ok && (!res.url || new URL(res.url).hostname === new URL(url).hostname)) {
      const body = await res.text();
      text = body.length > maxBytes ? body.slice(0, maxBytes) : body;
    }
  } catch { text = null; }
  if (memo.size > 200) memo.clear();
  memo.set(url, { at: now, text });
  return text;
}
export const clearSeedMemo = () => memo.clear();

/**
 * 한 서비스 · 한 지역의 줄 — 표의 읽는 곳을 차례로(페이지 SEED_PAGES_MAX 장까지) 읽고, 목표 시군구 안의 줄 → 없으면 시도 전체로 넓힌다.
 * regionWords: 손님이 말한 지역 글 · said: 손님 말(지역 글이 시도뿐이면 말에서 동 · 동네 이름을 더 찾는다)
 */
export async function seedRows(service: PricedService, regionWords: string, said: readonly string[], deps: { fetch: SeedFetch; now?: () => number }): Promise<SeedResult> {
  const target = targetPlace(regionWords, said);
  const empty: SeedResult = { rows: [], scope: "none", label: target ? placeLabel(target) : "", hosts: [], read: [], skipped: [] };
  if (!service.sources.length || (service.regional && !target)) return empty;
  const now = deps.now?.() ?? Date.now();
  const all: Array<SeedRow & { from: string }> = [];
  let pages = 0;
  for (const source of service.sources) {
    const read = READERS[source.reader];
    if (!read) continue;
    for (const page of sourcePages(source, target)) {
      if (pages >= SEED_PAGES_MAX) break;
      if (!checkUrl(page.url).ok) { empty.skipped.push({ url: page.url, why: "address" }); continue; }
      const origin = new URL(page.url).origin, path = new URL(page.url).pathname;
      const robots = await readText(`${origin}/robots.txt`, deps.fetch, now, 200_000);
      if (robots !== null && !robotsAllows(robots, path)) { empty.skipped.push({ url: page.url, why: "robots" }); continue; }
      pages += 1;
      const html = await readText(page.url, deps.fetch, now, SEED_LIMITS.maxBytes);
      if (!html) { empty.skipped.push({ url: page.url, why: "unread" }); continue; }
      empty.read.push(page.url);
      // 같은 업체는 한 번(같은 상세 주소 · 같은 이름 + 가격 — 시군구 허브와 시도 허브에 함께 나온다)
      for (const row of read(html, page.url, page.hint)) if (row.url !== page.url && !all.some((seen) => seen.url === row.url || (seen.name === row.name && seen.price === row.price))) all.push({ ...row, from: new URL(page.url).hostname.replace(/^www\./, "") });
    }
  }
  if (!target) return { ...empty, rows: all.slice(0, SEED_LIMITS.rows), scope: "none" };
  const inUnit = all.filter((row) => placeWithin(row.place, target, "unit"));
  const inSido = all.filter((row) => placeWithin(row.place, target, "sido"));
  const chosen = target.unit && inUnit.length ? inUnit : inSido;
  const scope = !chosen.length ? "none" : target.unit && inUnit.length ? "unit" : "sido";
  // 가격 낮은 순, 같은 값이면 출처를 번갈아(한 사이트가 카드를 다 차지하지 않게)
  const sorted = [...chosen].sort((a, b) => wonValue(a.price) - wonValue(b.price));
  const seenHost = new Map<string, number>();
  const ranked = sorted.map((row, index) => { const nth = seenHost.get(row.from) ?? 0; seenHost.set(row.from, nth + 1); return { row, key: wonValue(row.price) * 1000 + nth, index }; })
    .sort((a, b) => a.key - b.key || a.index - b.index).map((item) => item.row);
  const rows = ranked.slice(0, SEED_LIMITS.rows);
  return { ...empty, rows: rows.map(({ from: _from, ...row }) => row), scope, label: scope === "sido" ? `${target.sido} 전체` : placeOf(regionWords)?.unit ? regionWords.trim() : placeLabel(target), hosts: [...new Set(rows.map((row) => row.from))] };
}
const wonValue = (price: string) => Number(price.match(/([\d,]+)원/)?.[1].replace(/,/g, "") ?? Number.MAX_SAFE_INTEGER);

/** 손님이 말한 곳 — 지역 글이 시군구까지 있으면 그대로, 시도뿐이면 손님 말(최근부터)에서 동 · 동네 이름을 더 찾는다 */
export function targetPlace(regionWords: string, said: readonly string[]): Place | null {
  const given = regionWords.trim() ? placeOf(regionWords) : null;
  if (given?.unit) return given;
  for (let i = said.length - 1; i >= 0; i--) {
    const found = typeof said[i] === "string" ? placeOf(said[i]) : null;
    if (found?.unit && (!given || found.sido === given.sido)) return found;
  }
  return given;
}
