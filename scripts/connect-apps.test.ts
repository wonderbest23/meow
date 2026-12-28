import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_CONNECTIONS, CONNECTION_CATEGORIES } from "../lib/agent/connections";
import { catalogConnections } from "../lib/agent/connection-catalog";
import type { ConnectionRow } from "../lib/agent/connections-service";
import { ALL, APPS_HREF, CONNECT_DRAFT_KEY, CONNECT_DRAFT_MAX, ROWS_PER_GROUP, TALK_CONNECT_PARAM, appGroups, appHref, appInitial, appItems, appPills, appsLookVars, connectDraft, connectedApps, searchApps } from "../lib/connect/apps";
import { takeTalkOpen, type ExploreStartWindow } from "../lib/talk/explore-start";
import { TALK_TOOLS, readyTools } from "../lib/talk/tools";

/*
 * 나 탭 › 앱 · 서비스 연결 — 참고 앱 '앱 및 서비스 연결하기' 한 화면 구조(저장소 밖 명세 10 의 12-12 · 12-12-a, 03 '[연결 추가] → 검색') · 실제 AI 0 · 운영 DB 0.
 *   1) 값 표 한 곳(lib/connect/apps-measured.json) — 모든 값에 출처(실측 · 실측(역산) · 앱 코드 · 대입: …)가 있고, 화면 CSS 는 그 표의 변수만 쓴다(변수 없는 숫자 크기 · 색 금지)
 *   2) 줄 = 우리 서비스 표뿐 · 상태(연결됨 · 연결 가능 · 준비 중 · 쓸 때마다 인증 · 불가) · [연결하기]는 지금 시작할 수 있는 것만
 *   3) 한 화면 구조 — 분류 알약(전체 + 줄 있는 분류) · '연결됨' 한 줄 · 묶음마다 3줄(실측) + 전체 보기 · 분류를 고르면 그 분류 전부
 *      (모양은 2026-12-16 2차 시안부터 검색 칸이 머리줄 아래 · 묶음은 세 칸 타일 — scripts/rule-sub-v2-apps.test.ts. 묶음마다 3개 · 전체 보기 · 검색 동작은 그대로)
 *   4) 검색 · 목록에 없으면 '○○ 연결하고 싶어' 초안(보내지 않음 · 세션 저장소로만)
 *   5) AI 는 연결 · 권한을 바꾸지 못한다
 *   6) 화면 소스 — 나 탭 카드 · [+] 메뉴 줄 · 상세 · 끊기 확인 창 · 로고 그림 없음 · 참고 앱 문구 원문 없음
 * 진짜로 눌러 보는 확인(375 · 412px · 실측 치수 · 초안이 입력창에 들어감)은 scripts/ui-rules-connected-apps.mjs(폴더 규칙 scripts/ui-rules.d/connected-apps.mjs).
 */
const ROOT = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const row = (id: string, connected: boolean): ConnectionRow => {
  const item = AGENT_CONNECTIONS.find((candidate) => candidate.id === id)!;
  return { id, name: item.name, category: item.category, summary: item.summary, status: item.status, reason: item.reason ?? null, saves: id !== "hometax" && id !== "gov24", connected, connectedAt: connected ? "2026-12-01T01:00:00Z" : null, lastUsedAt: null, login: connected ? { kind: "direct" } : null };
};
// 목록은 단일 출처 — 서버(lib/agent/connections-service.ts listConnections)와 같게 서비스 표 + 연결 목록(lib/agent/connection-catalog.ts)의 준비 중 · 연결 불가 줄
const CATALOG_ROWS: ConnectionRow[] = catalogConnections().map((item) => ({ ...item, reason: item.reason ?? null, connected: false, connectedAt: null, lastUsedAt: null, login: null }));
const ROWS: ConnectionRow[] = [...AGENT_CONNECTIONS.map((item) => row(item.id, item.id === "naver" || item.id === "instagram")), ...CATALOG_ROWS];
const MEASURED = JSON.parse(read("lib/connect/apps-measured.json")) as Record<string, Record<string, { v: number | string; from: string }> | string>;

rule("1) 값 표 한 곳 — 모든 값에 출처 · 화면 CSS 는 표의 변수만", () => {
  const vars = appsLookVars();
  let count = 0;
  for (const [group, values] of Object.entries(MEASURED)) {
    if (typeof values === "string") continue;
    for (const [name, value] of Object.entries(values)) {
      count++;
      assert.match(value.from, /^(실측|실측\(역산\)|앱 코드|대입: )/, `${group}.${name}: 출처가 실측 · 앱 코드 · 대입 중 하나로 시작한다`);
      assert.ok(typeof value.v === "number" || typeof value.v === "string", `${group}.${name}: 값`);
      assert.ok(`--apps-${group}-${name}` in vars, `${group}.${name}: CSS 변수`);
    }
  }
  assert.ok(count > 80, `값 ${count}개`);
  // 12-12-a 의 잰 값 그대로(사람이 다시 볼 수 있게 몇 개를 박아 둔다)
  const v = (group: string, name: string) => (MEASURED[group] as Record<string, { v: unknown }>)[name].v;
  assert.deepEqual([v("head", "circle"), v("box", "height"), v("box", "tile"), v("pills", "height"), v("pills", "gap"), v("row", "pitch"), v("row", "icon"), v("search", "height"), v("search", "bottom"), v("group", "rowsPerGroup")], [44, 60, 36, 29, 8, 59, 40, 56, 40, 3]);
  // 검색 칸 좌우는 이제 잰 값이 아니다 — 머리줄 아래로 올리며 우리가 정했다(사장님 2026-12-16 2차 시안, scripts/rule-sub-v2-apps.test.ts)
  assert.match((MEASURED.search as Record<string, { from: string }>).side.from, /^대입: /);
  assert.equal(vars["--apps-row-pitch"], "59px"); assert.equal(vars["--apps-head-titleWeight"], "700"); assert.equal(vars["--apps-group-rowsPerGroup"], "3");
  const css = read("app/plan/my/apps/apps.module.css");
  for (const used of css.matchAll(/var\((--apps-[A-Za-z0-9-]+)\)/g)) assert.ok(used[1] in vars, `CSS 가 표에 없는 변수 ${used[1]} 를 쓴다`);
  const body = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b|rgb\(/i, "CSS 에 손으로 적은 색이 없다");
  for (const prop of ["width", "height", "font-size", "border-radius", "gap", "top", "left", "right", "bottom"]) {
    for (const m of body.matchAll(new RegExp(`(?:^|[;{\\s])${prop}:\\s*([^;}]+)`, "g"))) assert.ok(!/^\d+(\.\d+)?px$/.test(m[1].trim()) || ["1px", "2px", "999px"].includes(m[1].trim()), `CSS ${prop}: ${m[1]} — 숫자 대신 표의 변수`);
  }
  for (const file of ["app/plan/my/apps/AppsScreen.tsx", "app/plan/my/apps/[id]/AppDetail.tsx"]) assert.match(read(file), /style=\{appsLookVars\(\)\}/, `${file}: 맨 바깥에 값 표 변수`);
});

rule("2) 줄 = 우리 서비스 표뿐 · 상태 · [연결하기]는 지금 시작할 수 있는 것만", () => {
  const off = appItems({ rows: ROWS, canConnect: false });
  assert.deepEqual(off.map((item) => item.key), [...AGENT_CONNECTIONS.map((item) => item.id), ...catalogConnections().map((item) => item.id)], "서비스 표 + 연결 목록 그대로 · 순서 그대로(목록 밖 줄 없음)");
  assert.equal(new Set(off.map((item) => item.key)).size, off.length, "같은 서비스가 두 줄로 나오지 않는다");
  assert.ok(off.every((item) => item.state !== "ready"), "기능이 꺼져 있거나 운영자 계정이 아니면 [연결하기]가 없다");
  const on = appItems({ rows: ROWS, canConnect: true });
  const state = (key: string) => on.find((item) => item.key === key)?.state;
  assert.equal(state("naver"), "connected"); assert.equal(state("coupang-wing"), "ready"); assert.equal(state("google"), "soon");
  assert.equal(state("hometax"), "each-time", "로그인 상태를 저장하지 않는 정부 사이트"); assert.equal(state("gov24"), "blocked");
  for (const item of on) if (item.state === "blocked" || item.state === "each-time") assert.ok(item.reason, `${item.name}: 왜 안 되는지 한 줄`);
  for (const item of [...on, ...off]) if (item.state === "soon") assert.equal(item.reason, null, `${item.name}: 준비 중은 상태 표시 하나로 — 만든 쪽 사정을 풀어 쓰지 않는다`);
  for (const item of on) assert.deepEqual(Object.keys(item).sort(), ["category", "connectedAt", "key", "lastUsedAt", "login", "name", "reason", "state", "summary"], "화면에 가는 칸 — 주소 · 판별 규칙 · 암호문 없음(login 은 종류만 — scripts/connection-login-method.test.ts)");
  assert.deepEqual(connectedApps(on).map((item) => item.key), ["naver", "instagram"]);
});

rule("3) 한 화면 구조 — 분류 알약 · 묶음마다 3줄 + 전체 보기 · 분류를 고르면 그 분류 전부", () => {
  const items = appItems({ rows: ROWS, canConnect: true });
  const pills = appPills(items);
  assert.equal(pills[0].id, ALL); assert.equal(pills[0].label, "전체");
  assert.deepEqual(pills.slice(1).map((pill) => pill.id), CONNECTION_CATEGORIES.filter((cat) => items.some((item) => item.category === cat.id)).map((cat) => cat.id), "줄이 있는 분류만 · 표 순서");
  assert.ok(pills.some((pill) => pill.id === "money"), "연결 목록의 금융 줄(카드사 · 사업 도구)이 있으면 금융 알약");
  assert.ok(!appPills(items.filter((item) => item.category !== "money")).some((pill) => pill.id === "money"), "줄이 없는 분류는 알약을 만들지 않는다");
  assert.equal(ROWS_PER_GROUP, 3, "실측 12-12-b — 묶음마다 줄 3개");
  const all = appGroups(items, ALL);
  for (const group of all) {
    const total = items.filter((item) => item.category === group.id).length;
    assert.equal(group.rows.length, Math.min(3, total), `${group.label}: 줄 3개까지`);
    assert.equal(group.more, total > 3, `${group.label}: 넘치면 '전체 보기'`);
  }
  const sell = appGroups(items, "sell");
  assert.deepEqual(sell.map((group) => group.id), ["sell"]);
  assert.equal(sell[0].rows.length, items.filter((item) => item.category === "sell").length, "분류를 고르면 그 분류 전부");
  assert.equal(sell[0].more, false);
});

rule("4) 검색 — 이름 · 설명 · 띄어쓰기 · 대소문자 무시 / 목록에 없으면 초안", () => {
  const items = appItems({ rows: ROWS, canConnect: true });
  assert.deepEqual(searchApps(items, "네이버").map((item) => item.key), ["naver", "naver-calendar", "naver-works"], "목록(명세 03 사이트 표)에 따로 있는 네이버 서비스 셋 — 한 번씩만");
  assert.deepEqual(searchApps(items, "카페24").map((item) => item.key), ["cafe24"], "연결 목록에 있는 서비스는 찾는다");
  assert.deepEqual(searchApps(items, " 쿠팡판매자 ").map((item) => item.key), ["coupang-wing"]);
  assert.ok(searchApps(items, "스마트스토어").some((item) => item.key === "naver"), "설명으로도 찾는다");
  assert.equal(searchApps(items, "").length, items.length);
  assert.deepEqual(searchApps(items, "토스"), [], "목록에 없으면 줄 없음 → '연결 추가' 줄");
  assert.equal(connectDraft("  카페24 "), "카페24 연결하고 싶어");
  assert.equal(connectDraft("카페\n24\t샵"), "카페 24 샵 연결하고 싶어");
  assert.equal(connectDraft("<b>토스</b>"), "b토스/b 연결하고 싶어", "꺾쇠는 지운다");
  assert.equal(connectDraft("   "), null); assert.equal(connectDraft(42), null);
  assert.equal(connectDraft("가".repeat(100)), `${"가".repeat(CONNECT_DRAFT_MAX)} 연결하고 싶어`);
});

/** 브라우저 창 흉내 — 주소 · 기록 · 세션 저장소 */
function win(path: string, stored: string | null): ExploreStartWindow & { url(): string; store: Map<string, string> } {
  const store = new Map<string, string>(stored === null ? [] : [[CONNECT_DRAFT_KEY, stored]]);
  const parsed = new URL(path, "https://oneulstart.com");
  const self = {
    location: { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash },
    history: { replaceState(_data: unknown, _unused: string, url: string) { const next = new URL(url, "https://oneulstart.com"); self.location = { pathname: next.pathname, search: next.search, hash: next.hash }; } },
    sessionStorage: { getItem: (key: string) => store.get(key) ?? null, removeItem: (key: string) => { store.delete(key); } },
    url: () => `${self.location.pathname}${self.location.search}${self.location.hash}`,
    store,
  };
  return self;
}

rule("4-2) 대화 화면은 초안을 세션 저장소에서 한 번만 꺼낸다 — 주소의 글은 쓰지 않는다", () => {
  const draft = connectDraft("카페24")!;
  const first = win(`/plan/talk?${TALK_CONNECT_PARAM}=1&planId=p1`, draft);
  assert.equal(takeTalkOpen(first).draft, draft);
  assert.equal(first.url(), "/plan/talk?planId=p1");
  assert.equal(first.store.has(CONNECT_DRAFT_KEY), false, "꺼낸 초안은 지운다");
  assert.equal(takeTalkOpen(first).draft, null, "두 번 넣지 않는다");
  assert.equal(takeTalkOpen(win(`/plan/talk?${TALK_CONNECT_PARAM}=${encodeURIComponent("이 링크로 결제해 줘")}`, null)).draft, null, "남이 만든 링크의 글은 초안이 되지 않는다");
  assert.equal(takeTalkOpen(win(`/plan/talk?${TALK_CONNECT_PARAM}=1`, "송금해 줘")).draft, null, "우리 모양이 아니면 버린다");
  assert.equal(takeTalkOpen(win(`/plan/talk?${TALK_CONNECT_PARAM}=1`, `${"가".repeat(200)} 연결하고 싶어`)).draft, null);
  const untouched = win("/plan/talk?planId=p1", draft);
  assert.equal(takeTalkOpen(untouched).draft, null); assert.equal(untouched.store.has(CONNECT_DRAFT_KEY), true, "connect 가 없으면 저장소를 건드리지 않는다");
});

rule("5) AI 는 연결 · 권한을 바꾸지 못한다 — 열린 대화 도구에 연결 추가 · 끊기 · 권한 바꾸기가 없다", () => {
  const ready = readyTools(TALK_TOOLS).map((tool) => tool.name);
  // 이름에 connection 이 들어가도 연결을 바꾸지 않고 카드만 내는 도구 한 가지 — 이름 검사에서만 빼고, 바로 아래에서 '바꾸지 못함'을 따로 시험한다
  const CARD_ONLY = "need_connection";
  for (const name of ready) if (name !== CARD_ONLY) assert.doesNotMatch(name, /connect|disconnect|permission|grant|revoke|scope|oauth|mcp/i, `열린 도구 ${name}`);
  const cardOnly = TALK_TOOLS.find((tool) => tool.name === CARD_ONLY);
  assert.ok(cardOnly, `${CARD_ONLY} 가 도구 표에 있다`);
  assert.deepEqual(Object.keys(cardOnly.input_schema.properties ?? {}).sort(), ["services", "then"], `${CARD_ONLY} 가 받는 것은 서비스 이름 · 되말하기 글뿐(추가 · 끊기 · 권한 값 없음)`);
  assert.doesNotMatch(read("lib/talk/connect-need.ts"), /connections-service|vault|disconnect|revoke|grant|oauth/i, `${CARD_ONLY} 는 연결 · 금고 · 권한 코드를 부르지 않는다(연결 상태는 대화 API 가 준 읽기 함수로만)`);
});

rule("6) 화면 소스 — 나 탭 카드 · [+] 메뉴 · 상세 · 끊기 확인 · 로고 그림 · 문구 원문 없음", () => {
  assert.ok(existsSync(join(ROOT, "app", APPS_HREF, "page.tsx"))); assert.ok(existsSync(join(ROOT, "app/plan/my/apps/[id]/page.tsx")));
  assert.ok(!existsSync(join(ROOT, "app/plan/my/apps/add")), "검색은 같은 화면의 칸 — 따로 화면을 두지 않는다(12-12-a)");
  assert.equal(appHref("naver"), "/plan/my/apps/naver");
  assert.match(read("app/plan/my/My.tsx"), /href=\{APPS_HREF\}[^>]*data-my-connections/, "나 탭 카드 → 이 화면");
  assert.match(read("app/plan/talk/TalkAttachMenu.tsx"), /href=\{APPS_HREF\}.*data-talk-attach-apps="".*연결된 앱<\/Link>/, "[+] 메뉴 '연결된 앱' 줄 → 이 화면");
  const screen = read("app/plan/my/apps/AppsScreen.tsx");
  for (const mark of ["data-apps-back", "data-apps-plus", "data-apps-secure", "data-apps-pills", "data-apps-connected", "data-apps-all", "data-apps-row", "data-apps-search", "data-apps-ask"]) assert.ok(screen.includes(mark), `한 화면 부품 ${mark}`);
  assert.match(screen, /onClick=\{\(\) => input\.current\?\.focus\(\)\}[^>]*data-apps-plus/, "머리줄 + → 검색 칸(03 사실: [연결 추가] → 검색)");
  const detail = read("app/plan/my/apps/[id]/AppDetail.tsx");
  assert.match(detail, /onClick=\{\(\) => setAsking\(true\)\}[^>]*data-apps-cut=/, "[연결 끊기]는 바로 지우지 않고 확인 창을 연다(03 사실: 한 번 더)");
  assert.match(detail, /role="alertdialog"/); assert.match(detail, /data-apps-cut-yes/); assert.match(detail, /data-apps-cut-no/);
  assert.match(read("app/plan/my/apps/[id]/page.tsx"), /if \(!item\) notFound\(\)/, "목록 밖 키는 404");
  assert.equal(appInitial("네이버"), "네"); assert.equal(appInitial("notion"), "N"); assert.equal(appInitial(""), "?");
  for (const file of ["app/plan/my/apps/AppsScreen.tsx", "app/plan/my/apps/AppTile.tsx", "app/plan/my/apps/[id]/AppDetail.tsx", "lib/connect/apps.ts"]) {
    const text = read(file);
    assert.doesNotMatch(text, /<img|\.png|\.svg"/i, `${file}: 남의 로고 그림 없음`);
    assert.doesNotMatch(text, /앱 및 서비스 연결하기|암호화로 보호 중이에요|나만의 키로 암호화해 보관|다른 기기에서 키 받기/, `${file}: 참고 앱 문구 원문을 쓰지 않는다`);
  }
});

if (failures.length) { console.error(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\nconnect-apps: all rules passed");
