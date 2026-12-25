import type { StartupInfoShared } from "./service";

/*
 * 받아 둔 공고를 여러 서버가 같이 쓰는 보관함 — Cloudflare 의 캐시(caches.default). 새 설정 · DB 표가 없고, 데이터센터마다 하나다(그곳의 첫 손님만 새로 받는다).
 *   서버(워커 isolate) 하나의 메모리에만 두면 손님마다 다른 서버가 새로 받는다 — 2026-12-25 운영에서 열 때마다 8~9초.
 *   넣는 것은 누구나 보는 나라 공고뿐이다(열쇠 · 손님 것 없음). 개발 · 시험(Node)에는 이 캐시가 없어 null — 메모리만 쓴다.
 */
/** 이보다 묵은 목록은 바로 주지 않고 새것을 기다린다 — 주말을 넘길 만큼. 보관함도 이만큼만 둔다 */
export const STARTUP_INFO_KEEP_MS = 3 * 24 * 60 * 60 * 1000;
/** 공고 한 건의 칸 이름 — 보관함 이름에 들어간다: 칸이 바뀐 새 판은 앞 판이 넣은 목록을 읽지 않는다(규칙 시험: rule-startup-info-fast 사) */
export const STARTUP_INFO_SHAPE = "endDate.field.id.org.region.source.stageYears.stages.startDate.summary.target.title.url";
/** 이 주소로 오는 손님은 없다 — 캐시 안의 이름일 뿐(우리 도메인이어야 저장된다) */
const NAME = `https://oneulstart.com/__shared/startup-info/${STARTUP_INFO_SHAPE}`;

type EdgeCache = { match(name: string): Promise<Response | undefined>; put(name: string, value: Response): Promise<void> };

export function edgeStartupStore(caches: unknown = (globalThis as { caches?: unknown }).caches): StartupInfoShared | null {
  const cache = (caches as { default?: EdgeCache } | undefined)?.default;
  if (!cache) return null;
  return {
    async read() { const hit = await cache.match(NAME); return hit ? await hit.json() : null; },
    async write(value) { await cache.put(NAME, new Response(JSON.stringify(value), { headers: { "content-type": "application/json", "cache-control": `public, max-age=${STARTUP_INFO_KEEP_MS / 1000}` } })); },
  };
}
