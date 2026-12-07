import { AGENT_RECIPES } from "../agent/recipes";
import { checkUrl } from "../agent/run/net-guard";
import type { TalkCard } from "./protocol";

/*
 * 맡긴 일 결과의 링크 카드 — 참고 앱 실측(2026-12-06, 저장소 밖 측정 폴더 01 · 02 · 07 · 08 · act 1):
 *   일이 끝나면 표 카드 → 링크 카드(사이트 그림 + 쪽 제목 + 주소 한 줄) → 맺음 글. 표가 없으면 답 글 → 링크 카드. 링크 카드를 누르면 앱 밖 브라우저로 그 사이트 첫 화면이 열렸다.
 * 주소는 "결과로 내보이는 하나"뿐이다 — 방문한 주소(목록 · 마지막 쪽)는 어디에도 남기지 않는 규칙(scripts/talk-result-cards.test.ts 1)을 그대로 지킨다:
 *   어디서   그 일이 열린 사이트 — 작업 설명서의 사이트(작업 서버가 돌려준 recipeId → 우리 표) 또는 일 카드의 시작 주소(start_work 가 공개 https 로 거른 것).
 *            작업 서버는 주소를 적지 않는다. 화면이 보낸 시작 주소는 아래 규칙을 다시 지난다
 *   무엇만   사이트 첫 화면 주소(https://호스트/) 하나 — 경로 · 쿼리 · 해시 · 아이디@ · 포트는 모두 버린다. 그래서 주소에 인증 값이 실릴 자리가 없다
 *   누가     코드가 놓는다. AI 에게는 주소를 주지 않고(결과 차례 자료 · 도구에 없음), AI 는 링크 카드를 부르지도 쓰지도 않는다
 *   언제     끝난 일(done)의 결과 차례에만. 막힘 · 멈춤 · 다른 길 차례에는 없다
 * 쪽 제목 · 그림은 화면이 링크 미리보기(/api/talk/link-preview — 같은 주소 규칙 · AI 없음)로 읽는다. 못 읽으면 카드를 그리지 않는다(대화 글 링크 미리보기와 같은 규칙).
 * 규칙 시험: scripts/talk-result-link.test.ts
 */
export type TalkLinkCard = Extract<TalkCard, { kind: "link" }>;

/** 주소 → 그 사이트 첫 화면 주소(https://호스트/). 공개 https 사이트가 아니면 null */
export function siteFront(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw || raw.length > 500) return null;
  let parsed: URL;
  try { parsed = new URL(raw.trim()); } catch { return null; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null;
  const front = `https://${parsed.hostname.toLowerCase().replace(/\.$/, "")}/`;
  return checkUrl(front).ok ? front : null;
}

/** 일 카드에서 결과 사이트 — 시작 주소가 있으면 그것, 없으면 작업 설명서의 사이트. 첫 화면 주소만 */
export function workSite(card: { startUrl?: string; recipeId?: string }): string | null {
  return siteFront(card.startUrl) ?? siteFront(AGENT_RECIPES.find((recipe) => recipe.id === card.recipeId)?.site?.url);
}

/**
 * 결과 차례의 링크 카드 — 작업 서버가 알려 준 작업 설명서(recipeId)의 사이트가 먼저(우리 표), 없으면 화면이 보낸 일 카드의 시작 주소.
 * 둘 다 첫 화면 주소로 줄인다. 카드 글(title · line)은 호스트 — 화면은 미리보기의 쪽 제목을 보인다
 */
export function resultLinkCard(input: { recipeId?: string | null; site?: unknown; runId: string }): TalkLinkCard | null {
  const url = siteFront(AGENT_RECIPES.find((recipe) => recipe.id === input.recipeId)?.site?.url) ?? siteFront(input.site);
  if (!url || !/^[A-Za-z0-9_-]{1,80}$/.test(input.runId)) return null;
  const host = new URL(url).hostname;
  return { kind: "link", id: `link-${input.runId}`, title: host, line: host, url };
}

/** 저장소 · 서버 기록에서 되읽기 — 주소는 첫 화면 주소로 다시 줄인다(저장된 경로 · 쿼리를 믿지 않는다) */
export function cleanLinkCard(card: Record<string, unknown>): TalkLinkCard | null {
  const url = siteFront(card.url);
  if (!url || typeof card.id !== "string" || !/^link-[A-Za-z0-9_-]{1,80}$/.test(card.id)) return null;
  const host = new URL(url).hostname;
  return { kind: "link", id: card.id, title: host, line: host, url };
}
