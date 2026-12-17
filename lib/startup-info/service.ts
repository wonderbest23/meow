import { startupInfoMode, type StartupInfoMode } from "./config";
import { STARTUP_SOURCES, kstToday, mergeNotices, parseBizinfo, parseKStartup, type StartupNotice, type StartupSource } from "./domain";
import { fakeStartupNotices } from "./fake";

/*
 * 창업 정보 공고 받아 오기 — 공공 API 둘을 서버에서 불러 우리 모양으로 고친 뒤 프로세스 메모리에 잠깐 둔다(DB 표 · 예약 작업 없음).
 *   K-Startup  GET apis.data.go.kr/B552735/kisedKstartupService02/getAnnouncementInformation02 ?serviceKey&page&perPage&returnType=json&cond[rcrt_prgs_yn::EQ]=Y
 *   기업마당    GET www.bizinfo.go.kr/uss/rss/bizinfoApi.do ?crtfcKey&dataType=json&searchLclasId=06(창업)&pageUnit&pageIndex
 * 캐시: 출처마다 마지막 성공본을 6시간 쓴다. 새로 받기에 실패하면 지난 성공본을 그대로 쓰고(받은 때도 그때), 5분 쉬었다가 다시 받는다.
 *       한 번 받는 데 출처마다 많아야 5쪽 → 6시간에 10번 안쪽(하루 한도 10,000 에 한참 못 미친다). 워커 isolate 마다 따로 받는다.
 * 열쇠는 주소 쿼리로만 간다 — 그래서 오류 글(주소가 섞인다) · 원 응답 · 주소는 결과 · 기록 어디에도 넣지 않는다. 기록은 출처 이름과 까닭 낱말만.
 * 규칙 시험: scripts/startup-info.test.ts
 */
export const KSTARTUP_URL = "https://apis.data.go.kr/B552735/kisedKstartupService02/getAnnouncementInformation02";
export const BIZINFO_URL = "https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do";
export const STARTUP_INFO_TTL_MS = 6 * 60 * 60 * 1000;
export const STARTUP_INFO_RETRY_MS = 5 * 60 * 1000;
export const STARTUP_INFO_MAX_PAGES = 5;
export const STARTUP_INFO_PAGE_SIZE = 100;
const TIMEOUT_MS = 8_000;

export type StartupInfoResult = { ok: true; notices: StartupNotice[]; fetchedAt: string; sources: StartupSource[]; sample: boolean } | { ok: false };
export type StartupInfoService = { load(): Promise<StartupInfoResult> };
type Why = "network" | "status" | "shape";
type Deps = { mode: StartupInfoMode; fetch?: typeof fetch; now?: () => number; ttlMs?: number; retryMs?: number; maxPages?: number; timeoutMs?: number };

class SourceError extends Error { constructor(readonly why: Why) { super(why); } }

export function createStartupInfoService(deps: Deps): StartupInfoService {
  const now = deps.now ?? Date.now, ttlMs = deps.ttlMs ?? STARTUP_INFO_TTL_MS, retryMs = deps.retryMs ?? STARTUP_INFO_RETRY_MS, maxPages = deps.maxPages ?? STARTUP_INFO_MAX_PAGES;
  const fetchImpl: typeof fetch = deps.fetch ?? ((...args) => fetch(...args));
  const good = new Map<StartupSource, { notices: StartupNotice[]; at: number }>();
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

  async function fetchBizinfo(key: string): Promise<StartupNotice[]> {
    const out: StartupNotice[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const address = new URL(BIZINFO_URL);
      address.search = new URLSearchParams({ crtfcKey: key, dataType: "json", searchLclasId: "06", pageUnit: String(STARTUP_INFO_PAGE_SIZE), pageIndex: String(page) }).toString();
      const rows = parseBizinfo(await getJson(address));
      if (!rows) throw new SourceError("shape");
      out.push(...rows);
      if (rows.length < STARTUP_INFO_PAGE_SIZE) break;
    }
    return out;
  }

  /** 오래된 출처만 새로 받는다 — 성공하면 그 출처의 성공본을 바꾸고, 실패하면 지난 성공본을 건드리지 않는다 */
  async function refresh(keys: { kstartup?: string; bizinfo?: string }, sources: readonly StartupSource[]): Promise<void> {
    const at = now();
    let failed = false;
    await Promise.all(sources.map(async (source) => {
      const key = keys[source];
      if (!key) return;
      try { good.set(source, { notices: source === "kstartup" ? await fetchKStartup(key) : await fetchBizinfo(key), at }); }
      catch (caught) {
        failed = true;
        const why: Why = caught instanceof SourceError ? caught.why : "shape";
        console.warn(`startup-info: ${source} ${why}`);
      }
    }));
    nextTryAt = at + (failed ? retryMs : ttlMs);
  }

  return {
    async load() {
      const mode = deps.mode;
      if (mode.kind === "off") return { ok: false };
      if (mode.kind === "fake") { const at = new Date(now()); return { ok: true, notices: fakeStartupNotices(at), fetchedAt: at.toISOString(), sources: [...STARTUP_SOURCES], sample: true }; }
      const wanted = STARTUP_SOURCES.filter((source) => mode.keys[source]);
      const stale = wanted.filter((source) => { const hit = good.get(source); return !hit || now() - hit.at >= ttlMs; });
      if (stale.length && now() >= nextTryAt) {
        running ??= refresh(mode.keys, stale).finally(() => { running = null; });
        await running;
      } else if (running) await running;
      const have = wanted.filter((source) => good.has(source));
      if (!have.length) return { ok: false };
      return {
        ok: true, sample: false, sources: have,
        notices: mergeNotices(have.map((source) => good.get(source)!.notices), kstToday(new Date(now()))),
        // 섞인 것 가운데 가장 오래된 때 — 실패해서 지난 성공본을 쓰면 그때가 그대로 보인다
        fetchedAt: new Date(Math.min(...have.map((source) => good.get(source)!.at))).toISOString(),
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
