import assert from "node:assert/strict";
import { checkAction, type GuardContext } from "../lib/agent/run/guard";
import { isPublicSearchPage } from "../lib/agent/run/search-pages";
import { connectionForSite } from "../lib/agent/connections";
import type { AgentAction, Observation } from "../lib/agent/run/types";

/*
 * 규칙: 공개 검색 엔진의 첫 화면 · 결과 화면(apex · www · 휴대폰 m.)은 여는 걸음을 손님에게 묻지 않는다 — 검색 엔진을 여는 것은 그 연결(로그인 · 계정)을 쓰는 일이 아니다.
 * 2026-12-09 손님 대화 점검 3차 17 · 20: 휴대폰 안 브라우저로 이어 간 일이 https://google.com 을 열려다 '구글' 연결의 '먼저 묻기'에 걸려
 *   "google.com를 열어 볼까요?" 승인 카드가 떴다. 허용 목록은 www.google.com/search 만 있었다(첫 화면 · apex · 휴대폰 결과 주소는 목록 밖).
 *   ① 검색 엔진 첫 화면 · 결과 화면 열기는 묻지 않는다(ask_irreversible · max_auto)
 *   ② 손님 단계 '다 물어보기'는 그대로 묻고 · 그 연결에서 꺼 둔 찾아보기는 그대로 막는다
 *   ③ 같은 회사의 계정 화면(메일 · 캘린더 · 로그인 · 블로그 · 지도)은 예전처럼 묻는다 · http · 포트 · 아이디 칸 · 비슷한 이름은 목록 밖
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const blank: Observation = { url: "https://start.example.com/", title: "", text: "", elements: [], focused: null } as Observation;
const ctx = (extra: Partial<GuardContext> = {}): GuardContext => ({ observation: blank, allow: ["start.example.com"], allowedTexts: [], typing: "free", autonomy: "ask_irreversible", connectionModes: {}, ...extra });
const go = (url: string): AgentAction => ({ kind: "navigate", url }) as AgentAction;

const HOMES = ["https://google.com", "https://google.com/", "https://www.google.com/", "https://google.com/search?q=x", "https://www.google.com/search?q=x",
  "https://naver.com/", "https://www.naver.com/", "https://m.naver.com/", "https://search.naver.com/", "https://m.search.naver.com/search.naver?query=x",
  "https://daum.net/", "https://www.daum.net/", "https://m.search.daum.net/search?q=x", "https://bing.com/", "https://www.bing.com/"];
const ACCOUNT = ["https://accounts.google.com/", "https://mail.google.com/mail/", "https://calendar.google.com/", "https://www.google.com/maps", "https://nid.naver.com/nidlogin.login", "https://blog.naver.com/x", "https://mail.naver.com/"];
const ODD = ["http://google.com/", "https://google.com:8443/", "https://user@google.com/", "https://google.com.evil.example/", "https://www.google.com/search/extra"];

rule("① 검색 엔진 첫 화면 · 결과 화면 열기는 묻지 않는다", () => {
  for (const url of HOMES) {
    assert.ok(isPublicSearchPage(url), `목록 안: ${url}`);
    for (const autonomy of ["ask_irreversible", "max_auto"]) assert.equal(checkAction(go(url), ctx({ autonomy })).verdict, "allow", `${url} (${autonomy})`);
  }
});

rule("② 다 물어보기는 묻고 · 꺼 둔 찾아보기는 막는다", () => {
  for (const url of HOMES) {
    assert.equal(checkAction(go(url), ctx({ autonomy: "ask_all" })).verdict, "ask", `다 물어보기: ${url}`);
    const connection = connectionForSite(url);
    if (connection) assert.equal(checkAction(go(url), ctx({ connectionModes: { [connection.id]: { look: "off" } } })).verdict, "block", `꺼 둠: ${url}`);
  }
});

rule("③ 계정 화면은 '먼저 묻기'로 정해 둔 연결이면 예전처럼 묻고 · 이상한 주소는 목록 밖", () => {
  for (const url of ACCOUNT) {
    assert.ok(!isPublicSearchPage(url), `목록 밖: ${url}`);
    const connection = connectionForSite(url);
    if (!connection) continue;
    // 빈칸은 2026-12-19 사장님 결정부터 고른 단계대로 — 연결의 '먼저 묻기'는 손님이 정해 둔 칸에서만 나온다
    assert.equal(checkAction(go(url), ctx({ connectionModes: { [connection.id]: { look: "ask" } } })).verdict, "ask", `묻는다: ${url}`);
    assert.equal(checkAction(go(url), ctx({ autonomy: "ask_all" })).verdict, "ask", `다 물어보기는 묻는다: ${url}`);
  }
  for (const url of ODD) assert.ok(!isPublicSearchPage(url), `목록 밖: ${url}`);
});

if (failed) { console.log(`\n${failed} rule(s) failed`); process.exitCode = 1; }
else console.log("\nrule-search-home-no-ask: all rules passed");
