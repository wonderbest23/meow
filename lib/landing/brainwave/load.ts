import type { BrainwavePageData } from "../../../components/brainwave-page";
import { readPublicJson } from "../../public-data";
import { brainwavePage } from "./catalog";

/*
 * 서버에서 킷 페이지 트리를 읽는다 — 공개 페이지는 첫 HTML 에 글이 다 들어
 * 있어야 한다(검색·미리보기 카드). 클라이언트 쪽 loadBrainwavePage 와 같은 파일(public/data/brainwave/<id>.json).
 * 27개 1.6MB라 서버 묶음에 넣지 않는다(2026-11-30, lib/public-data.ts) — 묶음에는 세 벌이 들어가 4.6MB였다.
 */
/* 예전 import() 처럼 한 번 읽은 페이지는 서버가 살아 있는 동안 다시 읽지 않는다(실패한 것은 남기지 않는다) */
const cache = new Map<string, Promise<BrainwavePageData>>();
export async function loadBrainwavePageServer(id: string): Promise<BrainwavePageData | null> {
  if (!brainwavePage(id)) return null;
  let page = cache.get(id);
  if (!page) {
    page = readPublicJson<BrainwavePageData>(`/data/brainwave/${id}.json`);
    cache.set(id, page);
    page.catch(() => cache.delete(id));
  }
  try {
    return await page;
  } catch {
    return null;
  }
}
