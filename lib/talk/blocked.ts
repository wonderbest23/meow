import { siteName } from "../agent/run/net-guard";
import { afterServerBlocked, routeFacts, routeFor, routeSay, serverBrowserClosed, type RouteKind } from "../agent/site-routes";

/*
 * 대화 엔진의 '막힘' 규칙 — 서버 브라우저를 막는 사이트에서 다음 길로 넘어간다. 길과 순서는 사이트별 표 하나(lib/agent/site-routes.ts)에서만 나온다.
 *   시작 전   표에 '서버 브라우저 닫힘'으로 적힌 사이트(작업 서버에서 막힌 것을 본 곳)는 일을 시작하지 않고 다음 길을 알려 준다 — 헛걸음(작업 서버 · AI 비용) 없음
 *   도는 중   엔진이 막힘을 알아채면(lib/agent/run/site-block.ts) 그 일은 blocked 로 끝나고, 결과 차례(lib/talk/report.ts)가 같은 표로 다음 길을 싣는다
 * 다음 길이 손님 폰 안 브라우저면 그 가지(feat/device-browser)가 이어받고, 아니면 손님이 그 단계만 직접(공식 앱 · 사이트) → 단계 안내.
 * 규칙 시험: scripts/blocked-site-fallback.test.ts
 */
export type ClosedSiteAnswer = { status: "site_blocks_server_browser"; started: false; site: string; next: RouteKind; facts: string[]; say: string; note: string };

export function closedSiteAnswer(url: string, context: { deviceBrowser?: boolean; turn?: { say: string[] } }): ClosedSiteAnswer | null {
  if (!url || !serverBrowserClosed(url)) return null;
  const { route, next } = afterServerBlocked(url, { deviceBrowser: context.deviceBrowser === true });
  const say = `${withTopic(route.name)} 제가 대신 열지 못하게 해 둔 곳이에요. ${routeSay(route, next)}`;
  context.turn?.say.push(say);
  return {
    status: "site_blocks_server_browser", started: false, site: route.name, next, facts: routeFacts(route, next), say,
    note: next === "device_browser"
      ? "Nothing was started: this site does not let the server browser in (seen on our work server). Tell the founder the next way from `facts` in plain words - one thing for them to do - and do not call start_work again for this site."
      : `Nothing was started on ${route.name}: it does not let the server browser in (seen on our work server). Do not end here: first try to get what the founder asked another way in this turn - a web search if you have one, or start_work on a different site that has the same information (${route.name} is refused). If that works, answer and end with one short line in brackets that ${route.name} was blocked and what you used instead. Only if it is something only ${route.name} can do, tell them the next way from \`facts\` in plain words - one thing for them to do. Never try to get around the block.`,
  };
}

/** 막힌 사이트 줄의 주소 끝 전부(표에 없으면 그 주소 끝 하나) — 이 차례에 다시 열지 않을 곳 */
export function closedSites(url: string): string[] {
  const route = routeFor(url);
  const own = siteName(url);
  return [...new Set([...(route?.hosts ?? []), ...(own ? [own] : [])])];
}

/** 이름 뒤에 '은/는' — 받침에 맞춘다(한글이 아니면 '는') */
function withTopic(name: string): string {
  const word = name.trim(), code = word.charCodeAt(word.length - 1);
  const final = code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : false;
  return `${word}${final ? "은" : "는"}`;
}
