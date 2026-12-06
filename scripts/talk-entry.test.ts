import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentRemoteStatus, startAgentRun, type AgentDeps, type AgentIdentity } from "../lib/agent/remote/service";
import { AI_CONSENT_EXEMPT, aiConsentRoute } from "../lib/consent/ai-routes";
import { readTalkUsage } from "../lib/prefs/usage-server";
import { TALK_DEFAULTS, talkCustomerDailyTurnLimit, talkDailyTurnLimit, talkOpenToAll } from "../lib/talk/config";
import { accountLimit } from "../lib/account-limits";
// 이 계정의 하루 말 수는 계정 한도 표 한 곳(lib/account-limits.ts) — 예전 talkTurnLimitFor 와 같은 값을 그 표에서 본다
// 이 파일은 모두에게 열기를 닫았을 때(값 0 — 비상 끄기)의 손님 스위치(TALK_OPEN_TO_ALL) · 손님 몫 한도를 본다.
// 기본(켜짐)에서 로그인한 계정 모두가 같은 문 · 같은 한도인 것은 scripts/open-to-all.test.ts(2026-12-06 사장님 "운영자 손님을 왜 나누냐고 그냥 오픈하라고")
process.env.OPEN_ALL_TO_SIGNED_IN = "0";
const talkTurnLimitFor = (operator: boolean, env?: Record<string, string>) => accountLimit("talk-turns", operator, env ? { OPEN_ALL_TO_SIGNED_IN: "0", ...env } : undefined);
import { onTalkScreen, readTalkEntry, TALK_ENTRY_CLOSED, TALK_ENTRY_LABEL, TALK_HOME, TALK_HOME_SENT_KEY, TALK_STATUS_PATH, talkEntryOf, talkHomeRedirect } from "../lib/talk/entry";
import { talkGate, type TalkIdentity } from "../lib/talk/gate";
import { admitTalkTurn, type TalkAdmissionDeps } from "../lib/talk/service";

/*
 * 대화 입구(2026-12-04 사장님: "대화 기능도 API는 다 추가해 놓고 왜 없냐") — 실제 AI 0원 · 크롬 없이. 375px 에서 실제로 누르는 확인은 scripts/ui-rules.mjs 의 '대화 입구' 장면.
 * 1) 손님에게 열기 스위치(TALK_OPEN_TO_ALL): 꺼짐(기본)이면 손님 403 · 켜짐이면 대화는 통과(operator: false). 대화 자체가 꺼져 있으면 누구나 404
 * 2) 하루 말 수: 손님은 TALK_CUSTOMER_DAILY_TURNS(기본 30) · 운영자는 TALK_DAILY_TURN_LIMIT(기본 200, 운영 150) 그대로. 내 설정의 한도도 같은 값
 * 3) 켜도 서버 브라우저 대행(start_work · /api/agent/*)과 서류 준비는 운영자만 — 대행의 문(lib/agent/remote/service.ts)은 스위치를 모른다
 * 4) 상태 길(GET /api/talk/status): { open, home } 두 값뿐 · 언제나 200 · 이메일 없음 · AI 없음. home(첫 화면을 대화로)은 대화를 쓸 수 있는 계정 모두(2026-12-06 범용 대화 앱)
 * 5) 첫 화면: 대화를 쓸 수 있는 계정(운영자 · 손님에게 열면 손님)이 이 탭에서 /plan 을 처음 열면 /plan/talk · 못 쓰는 손님 · 로그인 전 · 모르는 동안 · /plan?view=all · 두 번째부터는 그대로
 *    (앱 안 · 로그인 전 첫 화면은 scripts/app-first-screen.test.ts)
 * 6) 메뉴: 왼쪽 메뉴 · 서랍(RailMenu) 첫 줄 · 접은 왼쪽 줄 첫 칸 · 휴대폰 프로필 시트 첫 줄에 '대화' — 기존 줄과 같은 모양(같은 클래스), open 이 아니면 그리지 않는다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 주석을 지운 코드 — 한 줄 주석(줄 전체)을 먼저 지운다(그 안의 '/api/agent/*' 같은 글이 블록 주석의 시작으로 읽히지 않게) */
const uncomment = (source: string) => source.replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");

const OPERATOR: TalkIdentity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
const CUSTOMER: TalkIdentity = { userId: "user-c", email: "someone@example.com", ownerHash: "hash-c" };
const isOperator = (email: string | null) => email === "op@example.com";
const ON = { TALK_ENABLED: "1", OPEN_ALL_TO_SIGNED_IN: "0" }, OPEN = { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1", OPEN_ALL_TO_SIGNED_IN: "0" };

(async () => {
  // ── 1) 손님에게 열기 스위치 ──
  {
    assert.equal(talkOpenToAll({}), false, "기본은 꺼짐");
    for (const value of ["0", "true", "yes", "", " "]) assert.equal(talkOpenToAll({ TALK_OPEN_TO_ALL: value }), false, `"1" 만 켠다(${JSON.stringify(value)})`);
    assert.equal(talkOpenToAll({ TALK_OPEN_TO_ALL: " 1 " }), true);
    const closed = talkGate(CUSTOMER, { env: ON, isOperator });
    assert.ok(!closed.ok && closed.status === 403 && closed.why === "not_operator", "꺼짐이면 손님 403");
    const operator = talkGate(OPERATOR, { env: ON, isOperator });
    assert.ok(operator.ok && operator.operator === true, "운영자는 스위치와 상관없이 통과(operator: true)");
    const opened = talkGate(CUSTOMER, { env: OPEN, isOperator });
    assert.ok(opened.ok && opened.operator === false && opened.identity.userId === CUSTOMER.userId, "켜짐이면 손님도 대화 통과(operator: false)");
    assert.ok(talkGate(OPERATOR, { env: OPEN, isOperator }).ok, "켜도 운영자는 그대로 통과");
    const login = talkGate(null, { env: OPEN, isOperator });
    assert.ok(!login.ok && login.status === 401, "켜도 로그인은 필요하다");
    for (const who of [OPERATOR, CUSTOMER, null]) {
      const off = talkGate(who, { env: { TALK_OPEN_TO_ALL: "1" }, isOperator });
      assert.ok(!off.ok && off.status === 404, "대화 자체가 꺼져 있으면(TALK_ENABLED 없음) 스위치를 켜도 누구에게나 404");
    }
  }

  // ── 2) 하루 말 수 — 손님 30 · 운영자 그대로 ──
  {
    assert.equal(TALK_DEFAULTS.customerDailyTurns, 30);
    assert.equal(talkTurnLimitFor(false, {}), 30, "닫았을 때 손님 기본 30");
    assert.equal(accountLimit("talk-turns", false, {}), 200, "기본(모두에게 열기)에서는 운영자가 아닌 계정도 운영자 값 200");
    assert.equal(talkTurnLimitFor(true, {}), talkDailyTurnLimit({}), "운영자는 지금 값(TALK_DAILY_TURN_LIMIT)");
    assert.equal(talkTurnLimitFor(true, {}), 200, "운영자 기본 200(지금과 같다)");
    assert.equal(talkTurnLimitFor(true, { TALK_DAILY_TURN_LIMIT: "150" }), 150, "운영의 150 그대로");
    assert.equal(talkTurnLimitFor(false, { TALK_DAILY_TURN_LIMIT: "150" }), 30, "운영자 한도를 바꿔도 손님 한도는 따로");
    assert.equal(talkTurnLimitFor(false, { TALK_CUSTOMER_DAILY_TURNS: "12" }), 12);
    assert.equal(talkTurnLimitFor(true, { TALK_CUSTOMER_DAILY_TURNS: "12" }), 200, "손님 한도를 바꿔도 운영자 한도는 그대로");
    for (const bad of ["많이", "-3", "1.5", ""]) assert.equal(talkCustomerDailyTurnLimit({ TALK_CUSTOMER_DAILY_TURNS: bad }), 30, `이상한 값은 기본 30(${bad})`);
    assert.equal(talkCustomerDailyTurnLimit({ TALK_CUSTOMER_DAILY_TURNS: "0" }), 0, "0 이면 손님은 못 보낸다");

    const admission = (env: Record<string, string>) => {
      const seen: number[] = [];
      const deps: TalkAdmissionDeps = { env, isOperator, modelReady: () => true, planCapReached: async () => false, countDailyTurn: async (_userId, limit) => { seen.push(limit); return true; } };
      return { deps, seen };
    };
    const body = { message: "동네 반찬가게 하고 싶어요", history: [] };
    {
      const { deps, seen } = admission(OPEN);
      assert.ok((await admitTalkTurn(CUSTOMER, body, deps)).ok, "켜짐이면 손님 말이 들어간다");
      assert.deepEqual(seen, [30], "손님의 말은 손님 한도 30 으로 센다");
    }
    {
      const { deps, seen } = admission({ ...OPEN, TALK_DAILY_TURN_LIMIT: "150" });
      assert.ok((await admitTalkTurn(OPERATOR, body, deps)).ok);
      assert.deepEqual(seen, [150], "운영자의 말은 운영자 한도(TALK_DAILY_TURN_LIMIT)로 센다");
    }
    {
      const { deps, seen } = admission(ON);
      const refused = await admitTalkTurn(CUSTOMER, body, deps);
      assert.ok(!refused.ok && refused.status === 403, "꺼짐이면 손님 403");
      assert.deepEqual(seen, [], "거절한 손님 말은 세지 않는다");
    }
    {
      const { deps, seen } = admission({ ...OPEN, TALK_CUSTOMER_DAILY_TURNS: "0" });
      const refused = await admitTalkTurn(CUSTOMER, body, deps);
      assert.ok(!refused.ok && refused.status === 429 && refused.code === "TALK_DAILY_LIMIT", "손님 한도 0 이면 손님은 429");
      assert.deepEqual(seen, [], "센 것 없이 막는다");
      assert.ok((await admitTalkTurn(OPERATOR, body, deps)).ok, "손님 한도 0 이어도 운영자는 그대로");
    }
    // 내 설정의 '오늘 사용량' 한도도 같은 값
    const reader = async () => 3;
    assert.equal((await readTalkUsage("user-c", { reader, operator: false })).limit, talkTurnLimitFor(false), "손님의 내 설정 한도 = 손님 한도");
    assert.equal((await readTalkUsage("user-op", { reader, operator: true })).limit, talkTurnLimitFor(true), "운영자의 내 설정 한도 = 운영자 한도");
    assert.equal((await readTalkUsage("user-x", { reader })).limit, talkTurnLimitFor(false), "모르면 작은 쪽(손님 한도)");
    assert.match(read("app/plan/my/page.tsx"), /readTalkUsage\(identity\.userId, \{ operator: gate\.operator \}\)/, "내 설정은 문이 알려 준 운영자 여부로 한도를 읽는다");
  }

  // ── 3) 켜도 서버 브라우저 대행 · 서류 준비는 운영자만 ──
  {
    const KEY = "k".repeat(40);
    const env = { ...OPEN, AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY };
    let called = 0;
    const deps: AgentDeps = {
      env, fetch: (async () => { called += 1; return new Response(JSON.stringify({ runId: "run-1" }), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch,
      isOperator, loadPlan: async () => null, countDailyStart: async () => true,
    };
    const customer: AgentIdentity = { ...CUSTOMER }, operator: AgentIdentity = { ...OPERATOR };
    assert.ok(talkGate(customer, { env, isOperator }).ok, "(전제) 스위치를 켜서 손님도 대화는 통과");
    assert.deepEqual(agentRemoteStatus(customer, deps), { remote: false, why: "not_operator" }, "손님에게 서버 브라우저는 여전히 닫힘 → 대화에 start_work 가 오지 않는다");
    assert.deepEqual(agentRemoteStatus(operator, deps), { remote: true, why: "ok" });
    const refused = await startAgentRun(customer, { goal: "네이버에서 가게 이름 찾아 줘", startUrl: "https://www.naver.com" }, deps);
    assert.equal(refused.status, 403, "손님이 대행 길을 직접 불러도 403");
    assert.equal(called, 0, "작업 서버를 부르지 않는다");
    // 대행 · 서류의 문은 스위치를 모른다(스위치가 그 문을 넘지 않게)
    for (const path of ["lib/agent/remote/service.ts", "lib/agent/remote/server.ts", "lib/talk/documents.ts"]) assert.ok(!/TALK_OPEN_TO_ALL|talkOpenToAll/.test(read(path)), `${path} 는 손님 열기 스위치를 읽지 않는다`);
    const route = uncomment(read("app/api/talk/route.ts"));
    assert.match(route, /const remote = talkRemoteAvailable\(identity\);/, "대화의 서버 브라우저 = 대행과 같은 판단(agentRemoteStatus — 운영자)");
    assert.match(route, /\.\.\.\(remote \? \{ work: \{/, "start_work 의 실행 길(work)은 그 판단이 참일 때만 붙는다");
    assert.match(route, /documents: talkDocuments\(\{ operator: sees,/, "서류 준비도 운영자(또는 모두에게 열기)만");
    assert.match(read("lib/talk/server.ts"), /export const talkRemoteAvailable = \(identity: TalkIdentity\) => agentRemoteStatus\(identity, agentDeps\)\.remote;/);
  }

  // ── 4) 상태 길 — 두 값뿐 ──
  {
    assert.deepEqual(talkEntryOf(talkGate(OPERATOR, { env: ON, isOperator })), { open: true, home: true }, "운영자: 메뉴 '대화' + 첫 화면 대화");
    assert.deepEqual(talkEntryOf(talkGate(CUSTOMER, { env: ON, isOperator })), { open: false, home: false }, "손님(스위치 꺼짐): 아무것도 안 보인다");
    assert.deepEqual(talkEntryOf(talkGate(CUSTOMER, { env: OPEN, isOperator })), { open: true, home: true }, "손님(스위치 켜짐): 메뉴 '대화' + 첫 화면 대화(2026-12-06 범용 대화 앱)");
    assert.deepEqual(talkEntryOf(talkGate(null, { env: ON, isOperator })), TALK_ENTRY_CLOSED, "로그인 전: 닫힘");
    assert.deepEqual(talkEntryOf(talkGate(OPERATOR, { env: {}, isOperator })), TALK_ENTRY_CLOSED, "대화가 꺼져 있으면 운영자에게도 닫힘(빈 화면으로 보내지 않는다)");
    assert.deepEqual(readTalkEntry({ open: true, home: true, email: "op@example.com", why: "ok" }), { open: true, home: true }, "모르는 칸은 버린다");
    assert.deepEqual(Object.keys(readTalkEntry({ open: true, extra: 1 })).sort(), ["home", "open"]);
    assert.deepEqual(readTalkEntry({ open: "true", home: 1 }), TALK_ENTRY_CLOSED, "정확히 true 만 true");
    assert.deepEqual(readTalkEntry({ home: true }), TALK_ENTRY_CLOSED, "open 이 아니면 home 도 아니다");
    for (const junk of [null, undefined, "open", [true], 1]) assert.deepEqual(readTalkEntry(junk), TALK_ENTRY_CLOSED);
    assert.equal(TALK_STATUS_PATH, "/api/talk/status");
    const statusRoute = read("app/api/talk/status/route.ts"), code = uncomment(statusRoute);
    assert.match(code, /export async function GET\(\)/, "GET 하나");
    assert.match(code, /talkEntryOf\(talkGate\(await agentIdentity\(\), \{ isOperator: agentDeps\.isOperator \}\)\)/, "자율 채팅의 문 그대로 · 운영자 판별은 대행과 같은 곳(HOMEPAGE_EDITOR_PREVIEW_EMAILS)");
    assert.match(code, /NextResponse\.json\(\{ open: entry\.open, home: entry\.home \}, \{ headers: \{ "Cache-Control": "private, no-store, max-age=0" \} \}\)/, "답은 두 값뿐 · 저장하지 않는다");
    assert.ok(!/status:\s*\d|email|EDITOR_PREVIEW|why/.test(code), "언제나 200 · 이메일 · 목록 · 까닭을 싣지 않는다");
    assert.ok(!/lib\/talk\/server|lib\/llm|engine|tools/.test(code), "AI 쪽을 가져오지 않는다");
    assert.equal(aiConsentRoute("/api/talk/status", "GET"), null, "AI 동의 문에 걸리지 않는 읽기 길");
    assert.ok(AI_CONSENT_EXEMPT.some((item) => item.path === "/api/talk/status"), "AI 동의 표에 '막지 않는 길'로 까닭을 적었다");
    const hook = uncomment(read("app/plan/use-talk-entry.ts"));
    assert.deepEqual([...hook.matchAll(/fetch\(([^,)]+)/g)].map((hit) => hit[1].trim()), ["TALK_STATUS_PATH"], "화면이 묻는 곳은 상태 길 하나");
    assert.ok(hook.indexOf('if (key === "") { setEntry(TALK_ENTRY_CLOSED); return; }') > 0 && hook.indexOf('if (key === "")') < hook.indexOf("loadTalkEntry(key)", hook.indexOf("useEffect")), "로그인 전에는 묻지 않고 닫힘");
    assert.match(hook, /if \(asked\?\.key === key\) return asked\.promise;/, "같은 계정이면 한 번만 묻는다(메뉴가 여러 곳이어도 요청 하나)");
  }

  // ── 5) 첫 화면 ──
  {
    const op = { open: true, home: true }, customerOpen = talkEntryOf(talkGate(CUSTOMER, { env: OPEN, isOperator }));
    assert.equal(talkHomeRedirect({ entry: op, pathname: "/plan", search: "", sent: false }), TALK_HOME, "운영자 /plan → /plan/talk");
    assert.equal(talkHomeRedirect({ entry: op, pathname: "/plan/", search: "", sent: false }), TALK_HOME);
    assert.equal(talkHomeRedirect({ entry: op, pathname: "/plan", search: "?", sent: false }), TALK_HOME);
    assert.equal(talkHomeRedirect({ entry: op, pathname: "/plan", search: "", sent: true }), null, "이 탭에서 한 번 보낸 뒤에는 /plan 그대로(대화 화면의 왼쪽 단추 · '새 대화'가 되돌아오지 않게)");
    assert.equal(talkHomeRedirect({ entry: op, pathname: "/plan", search: "?view=all", sent: false }), null, "내 사업(/plan?view=all)은 그대로");
    for (const path of ["/plan/talk", "/plan/document", "/plan/explore", "/", "/plan/studio"]) assert.equal(talkHomeRedirect({ entry: op, pathname: path, search: "", sent: false }), null, `${path} 는 보내지 않는다`);
    assert.equal(talkHomeRedirect({ entry: TALK_ENTRY_CLOSED, pathname: "/plan", search: "", sent: false }), null, "손님 /plan 은 그대로");
    assert.equal(talkHomeRedirect({ entry: customerOpen, pathname: "/plan", search: "", sent: false }), TALK_HOME, "손님에게 열면(TALK_OPEN_TO_ALL=1) 손님도 /plan → /plan/talk");
    assert.equal(talkHomeRedirect({ entry: customerOpen, pathname: "/plan", search: "", sent: true }), null, "손님도 한 번 보낸 뒤에는 그대로(고리 막기)");
    assert.equal(talkHomeRedirect({ entry: null, pathname: "/plan", search: "", sent: false }), null, "모르는 동안은 보내지 않는다");
    const page = uncomment(read("app/plan/PlanHome.tsx"));
    assert.match(page, /return <><TalkHome inApp=\{inApp\} talkOn=\{talkOn\} \/><PlanList \/><\/>;/, "첫 화면(PlanList)은 그대로 그리고, 보내는 조각은 아무것도 그리지 않는다");
    assert.match(page, /function TalkHome\([^)]*\)[\s\S]*return null;\s*\}/, "보내는 조각은 그리는 것이 없다");
    assert.ok(page.indexOf(`sessionStorage.setItem(TALK_HOME_SENT_KEY, "1")`) > 0 && page.indexOf(`sessionStorage.setItem(TALK_HOME_SENT_KEY, "1")`) < page.indexOf("router.replace(target)"), "보내기 전에 '보냈다'를 적는다(고리 막기) · 뒤로 가기에 /plan 이 남지 않게 replace");
    assert.match(page, /let sent = true;/, "저장소를 못 읽으면 보내지 않는다(고리가 생기지 않게)");
    assert.equal(TALK_HOME_SENT_KEY, "oneulstart:talk-home-sent");
  }

  // ── 6) 메뉴 — 같은 모양, open 일 때만 ──
  {
    assert.equal(TALK_ENTRY_LABEL, "대화");
    assert.ok(onTalkScreen("/plan/talk") && onTalkScreen("/plan/talk?new=1") && !onTalkScreen("/plan/talks") && !onTalkScreen("/plan"));
    const rail = uncomment(read("app/plan/RailMenu.tsx"));
    const nav = rail.slice(rail.indexOf("<div className={menu.nav}>"), rail.indexOf("</div>", rail.indexOf("<div className={menu.nav}>")));
    const firstChild = nav.replace("<div className={menu.nav}>", "").trim();
    assert.ok(firstChild.startsWith("{talk?.open && <Link href={TALK_HOME} className={menu.item} "), "왼쪽 메뉴 · 서랍: 메뉴 칸의 첫 줄이 '대화'(새 대화와 같은 menu.item) · open 일 때만");
    assert.ok(nav.indexOf("TALK_ENTRY_LABEL") < nav.indexOf("새 대화"), "'대화'가 '새 대화'보다 위");
    assert.match(nav, /<MessageCircle aria-hidden="true" \/><span>\{TALK_ENTRY_LABEL\}<\/span>/, "같은 칸 짜임(아이콘 + 글)");
    assert.match(rail, /const talk = useTalkEntry\(account\);/);
    assert.match(rail, /if \(onTalkScreen\(pathname\)\) return "talk";/, "대화 화면에서는 '대화' 줄이 켜진다");
    const chrome = uncomment(read("app/plan/BusinessAppChrome.tsx"));
    const narrow = chrome.slice(chrome.indexOf("{narrowRail && <aside"), chrome.indexOf("</aside>", chrome.indexOf("{narrowRail && <aside")));
    const tools = [...narrow.matchAll(/aria-label=(\{TALK_ENTRY_LABEL\}|"[^"]+")/g)].map((hit) => hit[1]);
    assert.deepEqual(tools.slice(0, 4), ['"작업 메뉴"', '"메뉴 펴기"', "{TALK_ENTRY_LABEL}", '"새 대화"'], "접은 왼쪽 줄: 펴기 단추 다음 첫 칸이 '대화'");
    assert.match(narrow, /\{talk\?\.open && <Link className=\{chrome\.railTool\} href=\{TALK_HOME\}/, "접은 줄도 옆 칸과 같은 railTool · open 일 때만");
    const profile = uncomment(read("app/plan/ProfileMenu.tsx"));
    const rows = profile.slice(profile.indexOf('<nav aria-label="프로필 메뉴 목록">'));
    const signedRows = rows.slice(rows.indexOf("{!signedIn && <div className={styles.hr} />}"));
    assert.ok(/^\{!signedIn && <div className=\{styles\.hr\} \/>\}\s*\{signedIn && anchor === "sheet" && talk\?\.open && row\(TALK_HOME, <MessageCircle aria-hidden="true" \/>, TALK_ENTRY_LABEL, null, true\)\}/.test(signedRows), "휴대폰 프로필 시트: 로그인한 계정의 첫 줄이 '대화'(같은 row) · open 일 때만 · PC 창(왼쪽 메뉴에 이미 있음)에는 없음");
    // 그리는 곳마다 open 확인이 붙어 있다 — 손님(open 아님)에게는 아무것도 바뀌지 않는다
    for (const [name, source] of [["RailMenu", rail], ["BusinessAppChrome", chrome], ["ProfileMenu", profile]] as const) {
      const uses = [...source.matchAll(/TALK_HOME/g)].map((hit) => hit.index ?? 0).filter((index) => !source.slice(Math.max(0, index - 80), index).includes("import"));
      assert.ok(uses.length >= 1, `${name}: '대화' 입구가 있다`);
      for (const index of uses) assert.ok(/talk\?\.open && /.test(source.slice(Math.max(0, index - 120), index)), `${name}: '대화' 입구가 open 확인 없이 그려진다`);
      assert.ok(!/styles\.talk|menu\.talk|chrome\.talk/.test(source), `${name}: 새 모양(클래스)을 만들지 않았다`);
    }
    // 대화 화면(참고 앱 실측 2-1 틀 · 2-3 서랍)에서는 아래 탭 줄 · ☰ 서랍의 '대화' 칸이 켜진다. 대화 틀에는 기존 메뉴(BusinessAppChrome · 왼쪽 메뉴 · 프로필 시트)가 없어서
    // '대화' 입구는 한 화면에 한 벌 — 대화 틀 안에서는 탭 줄 · 서랍, 기존 화면에서는 위 메뉴 첫 줄. 이름 · 주소는 둘 다 lib/talk/entry.ts 한 곳에서
    const talkFrame = uncomment(read("app/plan/talk/TalkFrame.tsx")), talkNav = uncomment(read("app/plan/talk/TalkNav.tsx"));
    assert.match(talkFrame, /<TalkTabBar current=\{current\} \/>/, "대화 틀에 아래 탭 줄");
    assert.match(talkFrame, /"\/plan\/talk": "talk"/, "대화 화면에서는 '대화' 칸이 켜진다");
    assert.ok(!/BusinessAppChrome|RailMenu|ProfileMenu/.test(talkFrame + talkNav), "대화 틀에는 기존 메뉴가 없다('대화' 입구가 두 벌 생기지 않게)");
    assert.match(talkNav, /\{ id: "talk", label: TALK_ENTRY_LABEL, href: TALK_HOME \}/, "탭 줄 · 서랍의 '대화'도 같은 이름 · 주소");
  }

  console.log("talk-entry: 손님 열기 스위치 · 손님 한도 30 · 대행은 운영자만 · 상태 길 두 값 · 첫 화면 · 메뉴 첫 줄 통과");
})().catch((error) => { console.error(error); process.exit(1); });
