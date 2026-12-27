import { robotsAllows } from "../providers/seed";
import { PLACE_ZONES_ID, kstDay, watchItems, type WatchItem } from "./benefits";
import { aheadUrl, dailyHides, dailyKind, urlsFor, verdict, type Verdict } from "./watch";

/*
 * 공식 글 다시 읽기 — 실행. 혜택 표(data/facts/benefits.json · place-zones.json)의 줄마다 적어 둔 주소를 다시 읽어 판정한다(판정 규칙: lib/facts/watch.ts).
 * 2026-12-22 사장님: "정부정책 같은 것도 실시간으로 받아와서 … 최신화된 정보를 매번 업데이트해서"
 *   쓰는 곳 둘:
 *     날마다   scripts/facts-watch.mts(.github/workflows/facts-watch.yml) — 모든 줄 + 앞으로 시행될 판(법령정보센터 efYd)까지 읽고, 바뀐 줄이 있으면 빨갛게 알린다
 *     운영 서버 readyHeld(대화 차례 머리 — app/api/talk/route.ts) — 6시간에 한 번 다시 읽어, 공식 글에서 구절이 없어진 줄을 숨긴다(heldBenefits).
 *              손님 답은 기다리지 않는다: 같은 지점의 서버들이 나눠 쓰는 판정(Workers Cache API)을 잠깐만 기다려 받고, 다시 읽기는 응답 뒤에 돈다.
 *              못 읽으면 숨기지 않는다(읽지 못한 것과 바뀐 것은 다르다) · 처음 읽기 전에는 표를 그대로 보인다(그 사이의 그물은 날마다 확인 · 줄마다 끝나는 날)
 *   값을 새로 지어내지 않는다 — 코드는 '적어 둔 값이 지금도 공식 글과 같은가'만 본다. 숨겨진 줄은 사람이 그 조문을 다시 읽어 표를 고쳐야 다시 보인다.
 *   읽기 예절 — 표에 적힌 공식 주소만 · robots.txt 가 막으면 열지 않는다(lib/providers/seed.ts robotsAllows) · 다른 사이트로 넘기면 읽지 않는다 · 한 번에 FRESH.parallel 장
 * 규칙 시험: scripts/rule-benefit-attach.test.ts 11~13
 */
export const FACTS_AGENT = "OneulstartFactsReader/1.0 (+https://oneulstart.com)";
const ROBOTS_NAME = "OneulstartFactsReader";
export const FRESH = { ttlMs: 6 * 60 * 60 * 1000, retryMs: 30 * 60 * 1000, stuckMs: 2 * 60 * 1000, timeoutMs: 12_000, maxBytes: 4_000_000, parallel: 4, /** 운영 서버가 한 번 다시 읽는 데 쓰는 시간(응답 뒤 30초 안에 끝나게) */ budgetMs: 22_000, /** 나눠 쓰는 판정을 기다리는 시간 */ sharedWaitMs: 250 } as const;
export type ReadPage = (url: string) => Promise<string | null>;

/** 공식 페이지 하나 읽기 — 다른 사이트로 넘기면 읽지 않고, 못 읽으면 null */
export const officialReader = (agent: string = FACTS_AGENT, fetcher: (url: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init), timeoutMs: number = FRESH.timeoutMs): ReadPage => async (url) => {
  try {
    const res = await fetcher(url, { method: "GET", redirect: "follow", credentials: "omit", headers: { "user-agent": agent, accept: "text/html,text/plain" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok || (res.url && new URL(res.url).hostname !== new URL(url).hostname)) return null;
    const body = await res.text();
    return body.length > FRESH.maxBytes ? body.slice(0, FRESH.maxBytes) : body;
  } catch { return null; }
};

export type Checked = { item: WatchItem; urls: string[]; verdict: Verdict; /** 앞으로 시행될 판에서 없어지는 구절(지금 글에는 있다) — 곧 바뀐다는 알림 */ ahead: string[]; /** 앞으로 시행될 판에 먼저 나온 기다리던 구절(지금 글에는 없다 — 공포는 됐고 시행 전) */ early: string[]; /** 앞으로 시행될 판에 먼저 보인 새 개정 표시(지금 글에는 없다 — 조문이 개정 공포됨) */ amendedAhead: string[]; /** 앞으로 시행될 판을 읽으려 했는데 못 읽었다(지금 글은 읽혔다) — 공포됐지만 시행 전인 개정을 이번에는 확인하지 못했다. 날마다 확인은 이 줄을 '못 읽음'(빨강)으로 본다 · 줄은 숨기지 않는다 */ aheadUnread: boolean; /** robots.txt 가 막아 열지 않은 주소 */ blocked: string[] };
/**
 * 표의 모든 다시 읽기 줄을 한 번씩 견준다.
 *   ahead     그날 시행되는 판도 함께 읽어(법령정보센터 조문 주소만) 곧 없어질 구절과, 먼저 나온 기다리던 구절 · 새 개정 표시를 찾는다
 *   deadline  이때를 넘기면 남은 주소는 읽지 않는다(못 읽음 — 판정을 바꾸지 않는다)
 */
export async function checkFacts(today: string, read: ReadPage, opts: { ahead?: string; deadline?: number; clock?: () => number; standards?: boolean } = {}): Promise<Checked[]> {
  const clock = opts.clock ?? Date.now;
  const plan = watchItems(today, { standards: opts.standards }).map((item) => {
    const urls = urlsFor(item.watch, today, item.from);
    // 미리보기 주소로 읽는 판(아직 시행 전)과 날짜를 고정한 주소는 앞날 판을 따로 읽지 않는다
    const later = opts.ahead && urls === item.watch.urls ? urls.map((url) => aheadUrl(url, opts.ahead!) ?? url) : null;
    return { item, urls, later: later && later.some((url, at) => url !== urls[at]) ? later : null };
  });
  const wanted = [...new Set(plan.flatMap((entry) => [...entry.urls, ...(entry.later ?? [])]))];
  const late = () => opts.deadline !== undefined && clock() > opts.deadline;
  // robots.txt — 사이트마다 한 번. 못 읽으면 막지 않은 것으로 본다(가격 페이지 읽기와 같은 규칙)
  const origins = [...new Set(wanted.map((url) => new URL(url).origin))];
  const robots = new Map<string, string | null>();
  await Promise.all(origins.map(async (origin) => robots.set(origin, late() ? null : await read(`${origin}/robots.txt`))));
  const allowed = (url: string) => { const at = new URL(url), text = robots.get(at.origin); return text === null || text === undefined || robotsAllows(text, `${at.pathname}${at.search}`, ROBOTS_NAME); };
  const pages = new Map<string, string | null>();
  const open = wanted.filter(allowed);
  for (let at = 0; at < open.length; at += FRESH.parallel) {
    const batch = open.slice(at, at + FRESH.parallel);
    const texts = late() ? batch.map(() => null) : await Promise.all(batch.map((url) => read(url)));
    batch.forEach((url, index) => pages.set(url, texts[index] ?? null));
  }
  return plan.map(({ item, urls, later }) => {
    const now = verdict(urls.map((url) => pages.get(url) ?? null), item.watch);
    const future = later && now.state !== "unread" ? verdict(later.map((url) => pages.get(url) ?? null), item.watch) : null;
    const read = future && future.state !== "unread" ? future : null;
    const ahead = read ? read.missing.filter((phrase) => !now.missing.includes(phrase)) : [];
    const early = read ? read.arrived.filter((phrase) => !now.arrived.includes(phrase)) : [];
    const amendedAhead = read ? read.amended.filter((day) => !now.amended.includes(day)) : [];
    return { item, urls, verdict: now, ahead, early, amendedAhead, aheadUnread: Boolean(future) && future!.state === "unread", blocked: urls.filter((url) => !allowed(url)) };
  });
}

/** 숨길 줄 — 공식 글에서 구절이 없어진 줄(기다리는 글은 알림만). 이번에 못 읽은 줄은 앞 판정을 그대로 둔다 */
export function heldFrom(checked: readonly Checked[], before: ReadonlySet<string> = new Set()): Set<string> {
  const held = new Set<string>(), unread = new Set<string>();
  for (const { item, verdict: result } of checked) {
    // 기다리는 글 · 바탕 글의 판은 줄을 숨기지 않는다(날마다 확인이 빨강으로 알린다 — lib/facts/watch.ts dailyKind)
    if (item.waiting || item.recheck) continue;
    const kind = dailyKind(item, result);
    if (dailyHides(kind)) held.add(item.id);
    else if (kind === "unread") unread.add(item.id);
  }
  for (const id of before) if (!held.has(id) && unread.has(id)) held.add(id);
  return held;
}

/* ───────── 운영 서버 ───────── */
/** 운영에서만 — 미리보기 · 시험 · 개발 서버는 바깥 페이지를 읽지 않는다(FACTS_REFRESH=0 으로 끌 수 있다) */
export const factsLive = (env: Record<string, string | undefined> = process.env) => env.NODE_ENV === "production" && env.PERSISTENCE_MODE?.trim() !== "demo-memory" && env.SYNTHETIC_AUTH?.trim() !== "1" && env.FACTS_REFRESH?.trim() !== "0";

/** 한 번 읽은 판정 — until 까지 믿는다(읽었으면 6시간 · 하나도 못 읽었으면 30분 뒤 다시) */
export type FactsVerdict = { at: number; until: number; held: string[]; total: number; unread: number };
export type HeldStore = { get(): Promise<string | null>; put(value: string, ttlSeconds: number): Promise<void> };
const SHARED_KEY = "https://facts-verdict.oneulstart.internal/v1";
/** Workers 의 Cache API — 같은 지점의 서버들이 판정을 나눠 쓴다(새로 뜬 서버가 처음부터 다시 읽지 않게). 없는 곳(개발 · 시험)에서는 null */
export function cacheStore(): HeldStore | null {
  const cache = (globalThis as { caches?: { default?: { match(key: string): Promise<Response | undefined>; put(key: string, value: Response): Promise<void> } } }).caches?.default;
  if (!cache) return null;
  return {
    get: async () => (await cache.match(SHARED_KEY))?.text() ?? null,
    put: async (value, ttl) => { await cache.put(SHARED_KEY, new Response(value, { headers: { "content-type": "application/json", "cache-control": `public, max-age=${ttl}` } })); },
  };
}
function parseVerdict(text: string | null): FactsVerdict | null {
  try {
    const value = JSON.parse(text ?? "null") as Partial<FactsVerdict> | null;
    if (!value || typeof value.at !== "number" || typeof value.until !== "number" || !Array.isArray(value.held) || !value.held.every((id) => typeof id === "string" && /^[a-z0-9-]{3,60}$/.test(id))) return null;
    return { at: value.at, until: value.until, held: value.held, total: Number(value.total) || 0, unread: Number(value.unread) || 0 };
  } catch { return null; }
}

let known: FactsVerdict | null = null;
let heldSet: ReadonlySet<string> = new Set();
let running: { at: number; work: Promise<FactsVerdict | null> } | null = null;
const adopt = (next: FactsVerdict) => { known = next; heldSet = new Set(next.held); return next; };
/** 지금 숨겨진 줄(표의 id · 구역 표는 PLACE_ZONES_ID) — 다시 읽기 전에는 빈 묶음 */
export const heldBenefits = (): ReadonlySet<string> => heldSet;
/** 이 서버가 아는 마지막 판정 */
export const factsVerdict = (): FactsVerdict | null => known;

/**
 * 판정이 낡았으면 새로 — 먼저 나눠 쓰는 판정(store)을 보고, 없거나 낡았으면 공식 글을 다시 읽는다. 아직 믿을 만하면 null, 도는 중이면 그 약속.
 * 하나도 못 읽었으면 판정(숨긴 줄)은 그대로 두고 30분 뒤 다시 해 본다.
 */
export function refreshHeld(now: Date, deps: { read?: ReadPage; store?: HeldStore | null; clock?: () => number } = {}): Promise<FactsVerdict | null> | null {
  const at = now.getTime();
  if (known && at < known.until) return null;
  if (running && at - running.at < FRESH.stuckMs) return running.work;
  const store = deps.store === undefined ? cacheStore() : deps.store;
  const clock = deps.clock ?? Date.now;
  const work: Promise<FactsVerdict | null> = (async () => {
    const shared = store ? parseVerdict(await store.get().catch(() => null)) : null;
    if (shared && at < shared.until) return adopt(shared);
    const read = deps.read ?? officialReader(FACTS_AGENT, undefined, 6_000);
    const checked = await checkFacts(kstDay(now), read, { deadline: clock() + FRESH.budgetMs, clock });
    const unread = checked.filter((entry) => entry.verdict.state === "unread").length;
    const none = checked.length > 0 && unread === checked.length;
    const before = known?.held ?? shared?.held ?? [];
    const next: FactsVerdict = { at, until: at + (none ? FRESH.retryMs : FRESH.ttlMs), held: none ? [...before] : [...heldFrom(checked, new Set(before))].sort(), total: checked.length, unread };
    adopt(next);
    if (store) await store.put(JSON.stringify(next), Math.max(60, Math.floor((next.until - at) / 1000))).catch(() => undefined);
    return next;
  })().catch(() => null).finally(() => { if (running?.work === work) running = null; });
  running = { at, work };
  return work;
}
/**
 * 대화 차례 머리 — 판정이 낡았으면 다시 읽기를 걸고(keep: 응답 뒤에도 돌게 맡기는 곳), 나눠 쓰는 판정이 곧바로 오면 이 차례부터 쓰도록 잠깐만 기다린다.
 * 운영이 아니면 아무것도 하지 않는다.
 */
export async function readyHeld(now: Date, keep: (work: Promise<unknown>) => unknown, deps: Parameters<typeof refreshHeld>[1] & { live?: boolean; waitMs?: number } = {}): Promise<void> {
  if (!(deps.live ?? factsLive())) return;
  const work = refreshHeld(now, deps);
  if (!work) return;
  keep(work);
  await Promise.race([work, new Promise((done) => setTimeout(done, deps.waitMs ?? FRESH.sharedWaitMs))]);
}
/** 시험용 — 판정을 처음으로 */
export function resetFresh() { known = null; heldSet = new Set(); running = null; }
export { PLACE_ZONES_ID };
