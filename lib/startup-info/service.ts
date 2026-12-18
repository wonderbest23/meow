import { startupInfoMode, type StartupInfoMode } from "./config";
import { STARTUP_NOTICE_MAX, STARTUP_SOURCES, kstToday, mergeNotices, parseBizinfo, parseKStartup, type StartupNotice, type StartupSource } from "./domain";
import { fakeStartupNotices } from "./fake";

/*
 * 창업 정보 공고 받아 오기 — 공공 API 둘을 서버에서 불러 우리 모양으로 고친 뒤 프로세스 메모리에 잠깐 둔다(DB 표 · 예약 작업 없음).
 *   K-Startup  GET apis.data.go.kr/B552735/kisedKstartupService02/getAnnouncementInformation02 ?serviceKey&page&perPage&returnType=json&cond[rcrt_prgs_yn::EQ]=Y
 *   기업마당    GET www.bizinfo.go.kr/uss/rss/bizinfoApi.do ?crtfcKey&dataType=json&searchLclasId=<분야>&pageUnit&pageIndex
 *              분야 여덟(금융 01 · 기술 02 · 인력 03 · 수출 04 · 내수 05 · 창업 06 · 경영 07 · 기타 09)을 하나씩 — 처음엔 창업 06 만 받았다(2026-12-18 넓힘).
 *              분야 값을 빼고 한 번에 받지 않는 까닭: 분야 하나가 쪽 상한을 다 차지해 다른 분야가 잘릴 수 있고, 지금 운영에서 확인된 부름은 분야를 넣은 모양뿐이다.
 * 캐시: 받는 단위(K-Startup · 기업마당 분야 여덟)마다 마지막 성공본을 6시간 쓴다. 새로 받기에 실패한 단위는 지난 성공본을 그대로 쓰고(받은 때도 그때), 5분 쉬었다가 다시 받는다
 *       — 분야 하나가 실패해도 기업마당 전체를 잃지 않는다.
 *       한 번 받는 데 바깥 호출은 많아야 K-Startup 5쪽 + 기업마당 8분야 × 2쪽 = 21번(워커 한 번 부름의 하위 요청 한도 50 아래) · 동시에는 기업마당 4분야씩.
 *       6시간에 한 번이라 하루 한도에 한참 못 미친다. 워커 isolate 마다 따로 받는다.
 * 내보내는 공고는 STARTUP_NOTICE_MAX 건까지(합친 목록 = 마감 가까운 순의 앞) — 응답 크기(domain.ts).
 * 열쇠는 주소 쿼리로만 간다 — 그래서 오류 글(주소가 섞인다) · 원 응답 · 주소는 결과 · 기록 어디에도 넣지 않는다. 기록은 출처 이름과 까닭 낱말만.
 * 규칙 시험: scripts/startup-info.test.ts
 */
export const KSTARTUP_URL = "https://apis.data.go.kr/B552735/kisedKstartupService02/getAnnouncementInformation02";
export const BIZINFO_URL = "https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do";
export const STARTUP_INFO_TTL_MS = 6 * 60 * 60 * 1000;
export const STARTUP_INFO_RETRY_MS = 5 * 60 * 1000;
export const STARTUP_INFO_MAX_PAGES = 5;
export const STARTUP_INFO_PAGE_SIZE = 100;
/** 기업마당 대분류 — 금융 · 기술 · 인력 · 수출 · 내수 · 창업 · 경영 · 기타 */
export const BIZINFO_CATEGORIES = ["01", "02", "03", "04", "05", "06", "07", "09"] as const;
/** 기업마당 분야마다 쪽 상한 */
export const BIZINFO_MAX_PAGES = 2;
/** 한 번 새로 받는 데 바깥 호출 상한(규칙 시험: rule-startup-match 3) */
export const STARTUP_INFO_MAX_SUBREQUESTS = STARTUP_INFO_MAX_PAGES + BIZINFO_CATEGORIES.length * BIZINFO_MAX_PAGES;
const BIZINFO_PARALLEL = 4;
const TIMEOUT_MS = 8_000;

export type StartupInfoResult = { ok: true; notices: StartupNotice[]; fetchedAt: string; sources: StartupSource[]; sample: boolean } | { ok: false };
export type StartupInfoService = { load(): Promise<StartupInfoResult> };
type Why = "network" | "status" | "shape";
type Deps = { mode: StartupInfoMode; fetch?: typeof fetch; now?: () => number; ttlMs?: number; retryMs?: number; maxPages?: number; timeoutMs?: number };

class SourceError extends Error { constructor(readonly why: Why) { super(why); } }

/** 받는 단위 — K-Startup 하나 · 기업마당 분야마다 하나 */
type Unit = "kstartup" | `bizinfo:${(typeof BIZINFO_CATEGORIES)[number]}`;
const sourceOf = (unit: Unit): StartupSource => (unit === "kstartup" ? "kstartup" : "bizinfo");
const unitsOf = (keys: { kstartup?: string; bizinfo?: string }): Unit[] => [
  ...(keys.kstartup ? ["kstartup" as const] : []),
  ...(keys.bizinfo ? BIZINFO_CATEGORIES.map((category) => `bizinfo:${category}` as const) : []),
];

export function createStartupInfoService(deps: Deps): StartupInfoService {
  const now = deps.now ?? Date.now, ttlMs = deps.ttlMs ?? STARTUP_INFO_TTL_MS, retryMs = deps.retryMs ?? STARTUP_INFO_RETRY_MS, maxPages = deps.maxPages ?? STARTUP_INFO_MAX_PAGES;
  const fetchImpl: typeof fetch = deps.fetch ?? ((...args) => fetch(...args));
  const good = new Map<Unit, { notices: StartupNotice[]; at: number }>();
  let nextTryAt = 0;
  let running: Promise<void> | null = null;

  async function getJson(address: URL): Promise<unknown> {
    let response: Response;
    try { response = await fetchImpl(address.href, { method: "GET", headers: { accept: "application/json" }, signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS) }); }
    catch { throw new SourceError("network"); }
    if (!response.ok) throw new SourceError("status");
    try { return await response.json(); } catch { throw new SourceError("shape"); }
  }

  async function fetchKStartup(key: string): Promise<StartupNotice[]> {
    const out: StartupNotice[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const address = new URL(KSTARTUP_URL);
      address.search = new URLSearchParams({ serviceKey: key, page: String(page), perPage: String(STARTUP_INFO_PAGE_SIZE), returnType: "json", "cond[rcrt_prgs_yn::EQ]": "Y" }).toString();
      const body = await getJson(address);
      const rows = parseKStartup(body);
      if (!rows) throw new SourceError("shape");
      out.push(...rows);
      const root = body as { totalCount?: unknown; matchCount?: unknown; data?: unknown };
      const total = [root.matchCount, root.totalCount].map(Number).find((value) => Number.isFinite(value) && value >= 0);
      const got = Array.isArray(root.data) ? root.data.length : rows.length;
      if (got < STARTUP_INFO_PAGE_SIZE || (total !== undefined && page * STARTUP_INFO_PAGE_SIZE >= total)) break;
    }
    return out;
  }

  async function fetchBizinfo(key: string, category: string): Promise<StartupNotice[]> {
    const out: StartupNotice[] = [];
    for (let page = 1; page <= BIZINFO_MAX_PAGES; page++) {
      const address = new URL(BIZINFO_URL);
      address.search = new URLSearchParams({ crtfcKey: key, dataType: "json", searchLclasId: category, pageUnit: String(STARTUP_INFO_PAGE_SIZE), pageIndex: String(page) }).toString();
      const rows = parseBizinfo(await getJson(address));
      if (!rows) throw new SourceError("shape");
      out.push(...rows);
      if (rows.length < STARTUP_INFO_PAGE_SIZE) break;
    }
    return out;
  }

  /** 오래된 단위만 새로 받는다 — 성공하면 그 단위의 성공본을 바꾸고, 실패하면 지난 성공본을 건드리지 않는다. 기업마당 분야는 몇 개씩 나눠 동시에 */
  async function refresh(keys: { kstartup?: string; bizinfo?: string }, units: readonly Unit[]): Promise<void> {
    const at = now();
    let failed = false;
    const one = async (unit: Unit) => {
      const source = sourceOf(unit), key = keys[source];
      if (!key) return;
      try { good.set(unit, { notices: unit === "kstartup" ? await fetchKStartup(key) : await fetchBizinfo(key, unit.slice("bizinfo:".length)), at }); }
      catch (caught) {
        failed = true;
        const why: Why = caught instanceof SourceError ? caught.why : "shape";
        console.warn(`startup-info: ${source} ${why}`);
      }
    };
    const bizinfo = units.filter((unit) => unit !== "kstartup");
    await Promise.all([
      units.includes("kstartup") ? one("kstartup") : Promise.resolve(),
      (async () => { for (let i = 0; i < bizinfo.length; i += BIZINFO_PARALLEL) await Promise.all(bizinfo.slice(i, i + BIZINFO_PARALLEL).map(one)); })(),
    ]);
    nextTryAt = at + (failed ? retryMs : ttlMs);
  }

  return {
    async load() {
      const mode = deps.mode;
      if (mode.kind === "off") return { ok: false };
      if (mode.kind === "fake") { const at = new Date(now()); return { ok: true, notices: fakeStartupNotices(at), fetchedAt: at.toISOString(), sources: [...STARTUP_SOURCES], sample: true }; }
      const wanted = unitsOf(mode.keys);
      const stale = wanted.filter((unit) => { const hit = good.get(unit); return !hit || now() - hit.at >= ttlMs; });
      if (stale.length && now() >= nextTryAt) {
        running ??= refresh(mode.keys, stale).finally(() => { running = null; });
        await running;
      } else if (running) await running;
      const have = wanted.filter((unit) => good.has(unit));
      if (!have.length) return { ok: false };
      return {
        ok: true, sample: false, sources: STARTUP_SOURCES.filter((source) => have.some((unit) => sourceOf(unit) === source)),
        notices: mergeNotices(have.map((unit) => good.get(unit)!.notices), kstToday(new Date(now()))).slice(0, STARTUP_NOTICE_MAX),
        // 섞인 것 가운데 가장 오래된 때 — 실패해서 지난 성공본을 쓰면 그때가 그대로 보인다
        fetchedAt: new Date(Math.min(...have.map((unit) => good.get(unit)!.at))).toISOString(),
      };
    },
  };
}

/** 서버 길의 답 — 꺼짐(null)이면 available:false 하나 · 받지 못했으면 503 · 그 밖에는 정해 둔 칸만(원 응답 · 열쇠 · 오류 글 없음) */
export function startupInfoBody(result: StartupInfoResult | null): { status: number; body: Record<string, unknown> } {
  if (!result) return { status: 200, body: { available: false } };
  if (!result.ok) return { status: 503, body: { available: true, error: "unavailable" } };
  return { status: 200, body: { available: true, notices: result.notices, fetchedAt: result.fetchedAt, sources: result.sources, sample: result.sample } };
}

/** 이 프로세스의 하나뿐인 캐시 — 설정(스위치 · 열쇠)이 바뀌면 새로 만든다 */
let shared: { signature: string; service: StartupInfoService } | null = null;
export async function startupInfoSnapshot(env: Record<string, string | undefined> = process.env): Promise<StartupInfoResult | null> {
  const mode = startupInfoMode(env);
  if (mode.kind === "off") return null;
  const signature = JSON.stringify(mode);
  if (shared?.signature !== signature) shared = { signature, service: createStartupInfoService({ mode }) };
  return shared.service.load();
}
