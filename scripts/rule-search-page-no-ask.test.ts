import assert from "node:assert/strict";
import { checkAction, type GuardContext } from "../lib/agent/run/guard";
import { isPublicSearchPage, PUBLIC_SEARCH_PAGES } from "../lib/agent/run/search-pages";
import { AGENT_CONNECTIONS, connectionForSite } from "../lib/agent/connections";
import { siteName } from "../lib/agent/run/net-guard";
import type { AgentAction, Observation } from "../lib/agent/run/types";

/*
 * 공개 검색 결과 페이지는 읽으려고 열 때 묻지 않는다 — 2026-12-09 손님 대화 점검 15: 수원 간판 견적을 찾으려고 search.naver.com 을 열려다
 * '네이버' 연결의 권한 칸(표에 없으면 먼저 묻기)에 걸려 손님에게 "search.naver.com를 열어 볼까요?" 승인 카드가 떴고, 손님이 취소하자 답 없이 끝났다.
 *   1) 이름 붙인 허용 목록(search-pages.ts)의 페이지를 '여는' 걸음은 연결의 '먼저 묻기'에 걸리지 않는다
 *   2) 그 밖의 모든 연결 사이트(연결 표 전체 · 같은 사이트의 다른 경로 · 비슷한 이름 · http · 아이디 칸 · 포트)는 예전과 똑같이 묻는다(같은 승인 카드 · 같은 글)
 *   3) 손님이 고른 단계('다 물어보기')는 그대로 묻고, 그 연결에서 꺼 둔 '찾아보기'는 그대로 막는다 · 연결 권한 표가 없으면 예전 그대로
 *   4) 검색 결과 페이지 안에서 누르는 걸음은 지금처럼 연결의 칸을 지난다(여는 걸음만 좁게)
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const blank: Observation = { url: "https://start.example.com/", title: "", text: "", elements: [], focused: null } as Observation;
const ctx = (extra: Partial<GuardContext> = {}): GuardContext => ({ observation: blank, allow: ["start.example.com"], allowedTexts: [], typing: "free", autonomy: "ask_irreversible", connectionModes: {}, ...extra });
const go = (url: string): AgentAction => ({ kind: "navigate", url }) as AgentAction;
/** 손님이 모든 연결의 읽기를 '먼저 묻기'로 정해 둔 표 — 빈칸은 2026-12-19 사장님 결정부터 고른 단계대로라, 연결의 '먼저 묻기'는 정해 둔 칸에서만 나온다 */
const ASKS = Object.fromEntries(AGENT_CONNECTIONS.map((connection) => [connection.id, { look: "ask" as const }]));
const SEARCH_URLS = PUBLIC_SEARCH_PAGES.map((page) => `https://${page.host}${page.path}?query=${encodeURIComponent("수원 간판 견적")}`);

rule("1) 허용 목록의 공개 검색 결과 페이지를 여는 걸음은 연결의 '먼저 묻기'에 걸리지 않는다", () => {
  assert.ok(connectionForSite(SEARCH_URLS[0]), "네이버 검색은 네이버 연결 사이트다(그래서 예전에 물었다)");
  for (const url of SEARCH_URLS) for (const autonomy of ["ask_irreversible", "max_auto"]) {
    assert.ok(isPublicSearchPage(url), url);
    assert.equal(checkAction(go(url), ctx({ autonomy })).verdict, "allow", `${url} (${autonomy})`);
    assert.equal(checkAction(go(url), ctx({ autonomy, connectionModes: ASKS })).verdict, "allow", `${url} (${autonomy} · 먼저 묻기로 정해 둔 연결)`);
  }
});

rule("2) 그 밖의 모든 연결 사이트는 '먼저 묻기'로 정해 두었으면 예전과 똑같이 묻는다", () => {
  const others = new Set<string>();
  for (const connection of AGENT_CONNECTIONS) {
    others.add(connection.loginUrl);
    for (const site of [connection.site, ...connection.allow]) { others.add(`https://${site}/`); others.add(`https://www.${site}/search`); others.add(`https://m.${site}/search.naver?query=x`); }
  }
  for (const url of ["https://search.naver.com/", "https://search.naver.com/search.naver/extra", "https://m.search.naver.com/search.naver?query=x", "https://map.naver.com/search", "https://search.naver.com.evil.example/search.naver", "https://search.naver.com:8443/search.naver?query=x", "https://user@search.naver.com/search.naver?query=x", "https://blog.naver.com/search.naver"]) others.add(url);
  let checked = 0;
  for (const url of others) {
    if (isPublicSearchPage(url) || !connectionForSite(url)) continue;
    for (const autonomy of ["ask_irreversible", "max_auto"]) {
      const verdict = checkAction(go(url), ctx({ autonomy, connectionModes: ASKS }));
      // 포트 · 아이디 칸 주소는 주소 규칙(net-guard)에서 먼저 막힌다 — 예전 그대로
      assert.equal(verdict.verdict, url.includes(":8443") || url.includes("user@") ? "block" : "ask", `${url} (${autonomy})`);
      if (verdict.verdict === "ask") {
        assert.equal(verdict.ask.message, `${siteName(url) || "새 사이트"}를 열어 볼까요?`, "같은 글");
        assert.equal(verdict.ask.autonomy?.kind, "look");
      }
      checked += 1;
    }
  }
  assert.ok(checked >= AGENT_CONNECTIONS.length * 2, `연결 표 전체를 봤다(${checked})`);
  assert.ok(!isPublicSearchPage("http://search.naver.com/search.naver?query=x"), "http 는 목록 밖");
});

rule("3) 손님 단계 '다 물어보기'는 그대로 묻고 · 꺼 둔 찾아보기는 그대로 막고 · 표가 없으면 예전 그대로", () => {
  for (const url of SEARCH_URLS) {
    const connection = connectionForSite(url);
    assert.equal(checkAction(go(url), ctx({ autonomy: "ask_all" })).verdict, "ask", `다 물어보기: ${url}`);
    if (connection) assert.equal(checkAction(go(url), ctx({ connectionModes: { [connection.id]: { look: "off" } } })).verdict, "block", `꺼 둠: ${url}`);
    assert.equal(checkAction(go(url), ctx({ connectionModes: null })).verdict, "allow", `표 없음: ${url}`);
  }
});

rule("4) 검색 결과 페이지 안에서 누르는 걸음은 지금처럼 연결의 칸을 지난다", () => {
  const onSearch: Observation = { url: SEARCH_URLS[0], title: "", text: "", elements: [{ label: "블로그 글 보기", kind: "link", rect: { x: 0, y: 0, w: 100, h: 40 } }], focused: null } as Observation;
  const click = { kind: "click", x: 10, y: 10 } as AgentAction;
  assert.equal(checkAction(click, ctx({ observation: onSearch, allow: ["naver.com"], connectionModes: ASKS })).verdict, "ask", "먼저 묻기로 정해 둔 연결에서 누르기는 묻는다(예전 그대로)");
  assert.equal(checkAction(click, ctx({ observation: onSearch, allow: ["naver.com"], autonomy: "ask_all" })).verdict, "ask", "빈칸이면 고른 단계대로 — 다 물어보기는 묻는다");
  assert.equal(checkAction(click, ctx({ observation: onSearch, allow: ["naver.com"] })).verdict, "allow", "빈칸이면 고른 단계대로 — 기본 단계는 읽는 걸음을 묻지 않는다");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; }
else console.log("\nall search-page rules passed");
