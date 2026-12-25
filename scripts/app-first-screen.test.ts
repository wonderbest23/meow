import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUTH_ACCESS_COOKIE, AUTH_REFRESH_COOKIE } from "../lib/identity-tokens";
import { APP_HOME_SESSION_COOKIES, signedInByCookies } from "../lib/talk/app-home";
import { APP_FIRST_PATHS, appSignedOutHome, TALK_ENTRY_CLOSED, TALK_HOME, talkEntryOf, talkHomeRedirect, type TalkEntry } from "../lib/talk/entry";
import { talkGate, type TalkIdentity } from "../lib/talk/gate";
import { INTRO_TEXTS, TALK_ABOUT, TALK_EXAMPLES, TALK_EXAMPLES_HEAD, TALK_GREETING, TALK_START_LABEL } from "../lib/talk/intro";

/*
 * 앱의 로그인 전 첫 화면 — 2026-12-06 사장님이 시뮬레이터 앱을 열고 "웹이랑 다른 과거형 디자인"이라고 지적했다.
 * 앱(OneulstartApp)은 운영 주소를 그대로 여는데, 로그인 전 / 는 옛 Home("생각이 사업이 되는 순간"), /plan 은 옛 PlanList("오늘은 어떤 사업을 시작해볼까요?")를 그렸다.
 * 규칙(lib/rules/reference-rules.json identity-app-signed-out-talk-home): 앱 안 · 로그인 전 첫 화면(/ · /plan)은 새 대화 틀의 로그인 안내(인사 · 무엇을 하는 앱인지 한 줄 · 단추 · 예시 질문 셋)다.
 *   1) 규칙 한 함수(appSignedOutHome) — 앱 안 · 로그인 전 · 대화 켜짐 · 첫 화면 주소일 때만 /plan/talk. 웹 · 로그인 · 대화 꺼짐 · 다른 주소는 그대로
 *   2) 미들웨어가 그리기 전에 같은 함수로 307(/ · /plan) — 쿠키만 본다(로그인 확인 · 갱신을 하지 않는다). 낡은 쿠키는 화면이 같은 함수로
 *   3) 로그인 전 대화 화면 = 인사 한 줄(첫 대화의 첫 말과 같은 말) + 무엇을 하는 앱인지 한 줄 + 단추 하나 + 예시 질문 셋(글) — 2026-12-21 플레이 거부 뒤(아래 3)
 *   4) 로그인한 뒤 — 대화를 쓸 수 있는 계정은 누구나(운영자 · 손님에게 열면 손님) /plan → /plan/talk, 못 쓰는 계정이 /plan/talk 에 오면 /plan
 *   5) 고리 없음 — 앱 · 웹 × 로그인 × 계정 × 스위치 모든 경우에 / 에서 시작해 몇 걸음 안에 멈추고, 멈춘 화면이 맞다
 * 화면에서 실제로 여는 확인: scripts/ui-rules.d/app-first-screen.mjs(375px · 사용자 에이전트에 OneulstartApp · 큰 글씨)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 주석을 지운 코드 */
const uncomment = (source: string) => source.replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
/** 옛 사업 첫 화면의 문구 — 로그인 전 앱 첫 화면에 나오면 안 된다 */
const OLD_BUSINESS_LINES = ["생각이 사업이 되는 순간", "오늘은 어떤 사업을 시작해볼까요?", "쿠키 공방"];

const OPERATOR: TalkIdentity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
const CUSTOMER: TalkIdentity = { userId: "user-c", email: "someone@example.com", ownerHash: "hash-c" };
const isOperator = (email: string | null) => email === "op@example.com";

async function main() {
  await rule("1) 앱 안 · 로그인 전 첫 화면(/ · /plan)은 새 대화의 로그인 안내로 — 웹 · 로그인 · 대화 꺼짐 · 다른 주소는 그대로", () => {
    assert.deepEqual([...APP_FIRST_PATHS], ["/", "/plan"], "옛 사업 첫 화면을 그리던 두 주소");
    const on = { inApp: true, signedIn: false, talkOn: true };
    for (const pathname of ["/", "/plan", "/plan/"]) assert.equal(appSignedOutHome({ ...on, pathname }), TALK_HOME, `${pathname} → 새 대화의 로그인 안내`);
    assert.equal(TALK_HOME, "/plan/talk");
    assert.equal(appSignedOutHome({ ...on, inApp: false, pathname: "/" }), null, "웹 브라우저는 그대로(새 소개 화면)");
    assert.equal(appSignedOutHome({ ...on, inApp: false, pathname: "/plan" }), TALK_HOME, "웹 브라우저 /plan 도 새 대화의 로그인 안내로(옛 사업 첫 화면이 아니다)");
    assert.equal(appSignedOutHome({ ...on, signedIn: true, pathname: "/" }), null, "로그인했으면 보내지 않는다(로그인 뒤 길은 따로)");
    assert.equal(appSignedOutHome({ ...on, signedIn: true, pathname: "/plan" }), null);
    assert.equal(appSignedOutHome({ ...on, talkOn: false, pathname: "/plan" }), null, "대화가 꺼져 있으면(비상 끄기) 없는 화면으로 보내지 않는다");
    for (const pathname of ["/plan/talk", "/plan/talk/profile", "/plan/studio", "/plan/explore", "/account", "/plans", "/planx"]) assert.equal(appSignedOutHome({ ...on, pathname }), null, `${pathname} 는 보내지 않는다(로그인 전 /plan/talk 는 어디로도 보내지 않아 고리가 없다)`);
  });

  await rule("2) 그리기 전에 같은 규칙 — 미들웨어가 / · /plan 을 쿠키만 보고 307 · 낡은 쿠키는 화면이 같은 규칙으로", () => {
    const jar = (values: Record<string, string>) => ({ get: (name: string) => (name in values ? { value: values[name] } : undefined) });
    assert.deepEqual([...APP_HOME_SESSION_COOKIES], [AUTH_ACCESS_COOKIE, AUTH_REFRESH_COOKIE], "로그인 쿠키 이름이 lib/identity-tokens.ts 와 같다(미들웨어는 그 파일을 못 불러온다)");
    assert.equal(signedInByCookies(jar({}), false), false, "쿠키가 없으면 로그인 전");
    assert.equal(signedInByCookies(jar({ [AUTH_REFRESH_COOKIE]: "r" }), false), true, "갱신 쿠키만 있어도 로그인(확인 · 갱신은 화면이 한다)");
    assert.equal(signedInByCookies(jar({ [AUTH_ACCESS_COOKIE]: "a" }), false), true, "액세스 쿠키만 있어도 로그인");
    assert.equal(signedInByCookies(jar({ [AUTH_REFRESH_COOKIE]: "" }), false), false, "빈 쿠키는 로그인이 아니다");
    assert.equal(signedInByCookies(jar({ syn_uid: "syn-1" }), false), false, "운영에서는 합성 계정 쿠키를 보지 않는다");
    assert.equal(signedInByCookies(jar({ [AUTH_REFRESH_COOKIE]: "r" }), true), false, "합성 미리보기는 합성 계정 쿠키 하나로(lib/account-auth.ts 와 같은 판단)");
    assert.equal(signedInByCookies(jar({ syn_uid: "syn-901" }), true), true);
    assert.equal(signedInByCookies(jar({ syn_uid: "../x" }), true), false, "이상한 합성 이름은 로그인이 아니다");
    const pure = uncomment(read("lib/talk/app-home.ts"));
    assert.ok(!/identity-tokens|next\/headers|getAuthenticatedUser|refreshSession|node:/.test(pure), "미들웨어가 부르는 판단 — node 전용 · 로그인 확인 · 갱신을 가져오지 않는다");
    const middleware = uncomment(read("middleware.ts"));
    const at = middleware.indexOf("const appHome = appSignedOutHome({ inApp: isAppRequest(request.headers.get(\"user-agent\")), signedIn: signedInByCookies(request.cookies), talkOn: talkEnabled(), pathname });");
    assert.ok(at > 0, "미들웨어가 규칙 함수를 사용자 에이전트 · 쿠키 · 대화 스위치 · 주소로 부른다");
    assert.match(middleware.slice(at), /^[^\n]*\n\s*if \(appHome\) return withSecurityHeaders\(NextResponse\.redirect\(new URL\(appHome, request\.url\)\)\);/, "보낼 곳이 있으면 그리기 전에 307");
    assert.ok(at < middleware.indexOf('if (pathname === "/" && !webStaysHome'), "로그인한 사람의 / → /plan 보다 먼저(로그인 전에는 그 줄이 돌지 않는다)");
    assert.ok(!/appSignedOutHome|redirect\(/.test(uncomment(read("app/page.tsx"))), "첫 화면 파일은 따로 보내지 않는다(보내기는 미들웨어 한 곳)");
    const plan = uncomment(read("app/plan/page.tsx"));
    assert.match(plan, /const \{ inApp, talkOn \} = await appHomeHints\(\);\s*return <PlanHome inApp=\{inApp\} talkOn=\{talkOn\} \/>;/, "/plan 은 화면 안전망에 쓸 두 값만 넘긴다");
    assert.match(uncomment(read("lib/talk/app-home-server.ts")), /return \{ inApp, talkOn: talkEnabled\(\) \};/, "대화 스위치는 앱 · 웹 같이 넘긴다(웹의 /plan 도 로그인 전이면 보낸다)");
    const client = uncomment(read("app/plan/PlanHome.tsx"));
    const stale = client.slice(client.indexOf("if (!account.authenticated)"), client.indexOf("if (!entry) return;"));
    assert.match(stale, /appSignedOutHome\(\{ inApp, talkOn, signedIn: false, pathname \}\)/, "낡은 쿠키(미들웨어는 로그인, 확인은 로그인 전) — 화면이 같은 규칙으로 보낸다");
    assert.match(stale, /return;\s*\}\s*$/, "로그인 전이면 대화 첫 화면 보내기(talkHomeRedirect)로 가지 않는다");
    assert.ok(!/sessionStorage/.test(client), "한 번 보냈다는 표시를 두지 않는다 — /plan 은 열 때마다 같은 규칙");
    assert.match(client, /const \[stay, setStay\] = useState\(false\);[\s\S]*return stay \? <PlanList \/> : <PlanLoading fullPage \/>;/, "어디로 갈지 알기 전에는 옛 사업 첫 화면을 그리지 않는다(불러오는 모양만 — 빈 화면도 아니다)");
  });

  /*
   * 3) 2026-12-21 바꿈 — 구글 플레이가 첫 정식 출시를 거부했다(메타데이터 정책: '스크린샷이 비었거나 앱 기능을 못 보여 준다').
   *    증거로 붙은 그림은 심사원이 안드로이드에서 연 이 화면(인사 한 줄 + [시작하기]뿐)이었다. 스토어 사진의 답 · 비교 카드와 처음 여는 앱이 달라 보였다.
   *    사장님 "고쳐서 다시 내" → 규칙: 앱의 로그인 전 첫 화면은 무엇을 하는 앱인지 한 줄(TALK_ABOUT)과 예시 질문 셋(TALK_EXAMPLES)을 보여 준다.
   *    예시 질문은 처음엔 글이었다(누르면 아무 일도 없는 단추 모양은 두지 않는다). 2026-12-25 바꿈 — 누르면 로그인 뒤 그 질문이 입력창에 담기는 링크다(scripts/rule-guest-first-use.test.ts G3). 옆 화면들의 로그인 안내(SIDE_LOGIN_LINE)는 그대로 한 줄 + 단추.
   */
  await rule("3) 로그인 전 대화 화면 = 인사 한 줄 + 무엇을 하는 앱인지 한 줄 + 단추 하나 + 예시 질문 셋(그 질문으로 이어지는 링크)", () => {
    assert.equal(TALK_GREETING, "안녕하세요, 오늘창업이에요");
    assert.ok(INTRO_TEXTS[0].startsWith(`${TALK_GREETING}.`), "첫 대화의 첫 말과 같은 인사");
    assert.equal(TALK_START_LABEL, "시작하기");
    assert.ok(!/사업|계획서|창업에/.test(TALK_GREETING.replace("오늘창업", "")), "인사에 사업 전용 말이 없다");
    assert.ok(TALK_ABOUT.length >= 15 && TALK_ABOUT.length <= 50, `무엇을 하는 앱인지 한 줄(15~50자): ${TALK_ABOUT}`);
    assert.ok(/물어보|맡기/.test(TALK_ABOUT) && /비교|신청/.test(TALK_ABOUT), "한 줄에 '묻는다'와 앱이 해 주는 일(비교 · 신청)이 함께 있다");
    assert.ok(!/[.!]$/.test(TALK_ABOUT), "한 줄 끝에 마침표를 찍지 않는다(제목 · 단추와 같은 결)");
    assert.equal(TALK_EXAMPLES.length, 3, "예시 질문 셋");
    assert.equal(new Set(TALK_EXAMPLES).size, 3, "예시 질문이 서로 다르다");
    for (const line of TALK_EXAMPLES) assert.ok(line.length >= 8 && line.length <= 24, `예시 질문은 한 줄 길이(8~24자 — 375px 에서 한 줄): ${line}`);
    assert.ok(TALK_EXAMPLES_HEAD.length > 0 && TALK_EXAMPLES_HEAD.length <= 12, "예시 머리 한 마디");
    const screenRule = read("scripts/ui-rules.d/app-first-screen.mjs");
    assert.ok(screenRule.includes(`const ABOUT = ${JSON.stringify(TALK_ABOUT)};`), "화면 시험(.mjs)의 한 줄이 lib/talk/intro.ts 와 같다");
    assert.ok(screenRule.includes(`const EXAMPLES = ${JSON.stringify([...TALK_EXAMPLES]).replace(/","/g, "\", \"")};`), "화면 시험(.mjs)의 예시 질문이 lib/talk/intro.ts 와 같다");
    const login = uncomment(read("app/plan/talk/TalkLogin.tsx"));
    assert.match(login, /<TalkFrame title="대화" state="login">\s*<TalkLoginGate line=\{TALK_GREETING\} about=\{line \? `로그인하면 ‘\$\{line\}’부터 이어 가요` : TALK_ABOUT\} label=\{TALK_START_LABEL\} examples=\{line \? undefined : EXAMPLES\} next=\{talkLoginNext\(params\)\} \/>\s*<\/TalkFrame>/, "새 대화 틀 + 로그인 안내 부품 하나(인사 · 한 줄 · 단추 · 예시 — 들고 온 일이 있으면 그 일)");
    assert.match(login, /const EXAMPLES = \{ head: TALK_EXAMPLES_HEAD, lines: TALK_EXAMPLES\.map\(/, "예시는 lib\/talk\/intro.ts 그대로");
    const gate = uncomment(read("components/talk-side-screen.tsx"));
    const part = gate.slice(gate.indexOf("export function TalkLoginGate("), gate.indexOf("export function TalkSideLogin"));
    assert.equal((part.match(/<h1>/g) ?? []).length, 1, "제목 한 줄");
    assert.equal((part.match(/<Link /g) ?? []).length, 2, "단추 하나 + 예시 질문 줄(링크)");
    assert.equal((part.match(/className=\{styles\.gateButton\}/g) ?? []).length, 1, "단추 모양은 하나");
    assert.ok(!/<button|onClick|<a /.test(part), "예시 질문은 화면 이동(링크)뿐 — 누름 처리를 따로 두지 않는다");
    assert.match(part, /\{about \? <p [^>]*data-talk-login-about="">\{about\}<\/p> : null\}/, "한 줄은 about 이 있을 때만(옆 화면 로그인 안내에는 없다)");
    const side = uncomment(gate.slice(gate.indexOf("export function TalkSideLogin")));
    assert.ok(!/about=|examples=/.test(side), "옆 화면 로그인 안내는 그대로 한 줄 + 단추");
    for (const line of OLD_BUSINESS_LINES) assert.ok(!login.includes(line) && !part.includes(line), `옛 사업 첫 화면 문구 '${line}' 가 없다`);
  });

  await rule("4) 로그인한 뒤 — 대화를 쓸 수 있는 계정은 누구나 /plan → /plan/talk · 못 쓰는 계정은 /plan/talk → /plan", () => {
    const ON = { TALK_ENABLED: "1" }, OPEN = { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1" };
    const firstScreen = (entry: TalkEntry) => talkHomeRedirect({ entry, pathname: "/plan", search: "" });
    assert.equal(firstScreen(talkEntryOf(talkGate(OPERATOR, { env: ON, isOperator }))), TALK_HOME, "운영자 → 대화");
    assert.equal(firstScreen(talkEntryOf(talkGate(CUSTOMER, { env: OPEN, isOperator }))), TALK_HOME, "손님에게 열면(TALK_OPEN_TO_ALL=1) 손님도 → 대화");
    assert.equal(firstScreen(talkEntryOf(talkGate(CUSTOMER, { env: ON, isOperator }))), TALK_HOME, "기본(모두에게 열기 — 2026-12-06 \"그냥 오픈\")에서는 손님도 → 대화");
    assert.equal(firstScreen(talkEntryOf(talkGate(CUSTOMER, { env: { ...ON, OPEN_ALL_TO_SIGNED_IN: "0" }, isOperator }))), null, "모두에게 열기를 닫고(값 0) 손님에게 열지 않았으면 손님은 /plan 그대로");
    assert.deepEqual(talkEntryOf(talkGate(OPERATOR, { env: {}, isOperator })), TALK_ENTRY_CLOSED, "대화가 꺼져 있으면 아무도 보내지 않는다");
    const page = uncomment(read("app/plan/talk/page.tsx"));
    assert.match(page, /if \(!gate\.ok\) \{ if \(gate\.why === "login"\) return <TalkLogin asked=\{searchParams\} \/>; if \(gate\.why === "not_operator"\) redirect\("\/plan"\); notFound\(\); \}/, "로그인 전 = 로그인 안내 · 못 쓰는 계정 = /plan · 꺼짐 = 없는 화면");
  });

  await rule("5) 고리 없음 — 앱 · 웹 × 로그인 × 계정 × 스위치 모든 경우에 / 에서 몇 걸음 안에 멈추고 멈춘 화면이 맞다", () => {
    // openToAll — 손님에게 열린 세상(기본: 모두에게 열기 켜짐) · false 는 모두에게 열기를 닫은(값 0) 세상
    type World = { inApp: boolean; signedIn: boolean; operator: boolean; talkOn: boolean; openToAll: boolean };
    /** 한 걸음 — 미들웨어(로그인 쿠키면 / → /plan) · 서버(appSignedOutHome) · 화면(TalkHome) · 대화 화면의 문을 차례로. 멈추면 화면 이름 */
    const step = (world: World, path: string): { go: string } | { screen: string } => {
      if (path === "/") {
        if (world.signedIn) return { go: "/plan" };
        const to = appSignedOutHome({ ...world, pathname: "/" });
        return to ? { go: to } : { screen: "옛 Home(웹 · 소개 화면)" };
      }
      if (path === "/plan") {
        const to = appSignedOutHome({ ...world, pathname: "/plan" });
        if (to) return { go: to };
        if (!world.signedIn) return { screen: "PlanList(로그인 전 · 대화 꺼짐)" };
        const env = { ...(world.talkOn ? { TALK_ENABLED: "1" } : {}), ...(world.openToAll ? { TALK_OPEN_TO_ALL: "1" } : { OPEN_ALL_TO_SIGNED_IN: "0" }) };
        const entry = talkEntryOf(talkGate(world.operator ? OPERATOR : CUSTOMER, { env, isOperator }));
        const target = talkHomeRedirect({ entry, pathname: "/plan", search: "" });
        if (target) return { go: target };
        return { screen: "PlanList" };
      }
      if (path === TALK_HOME) {
        const env = { ...(world.talkOn ? { TALK_ENABLED: "1" } : {}), ...(world.openToAll ? { TALK_OPEN_TO_ALL: "1" } : { OPEN_ALL_TO_SIGNED_IN: "0" }) };
        const gate = talkGate(world.signedIn ? (world.operator ? OPERATOR : CUSTOMER) : null, { env, isOperator });
        if (gate.ok) return { screen: "Talk" };
        if (gate.why === "login") return { screen: "TalkLogin" };
        if (gate.why === "not_operator") return { go: "/plan" };
        return { screen: "404" };
      }
      throw new Error(`모르는 주소 ${path}`);
    };
    const bools = [false, true];
    let cases = 0;
    for (const inApp of bools) for (const signedIn of bools) for (const operator of bools) for (const talkOn of bools) for (const openToAll of bools) for (const start of ["/", "/plan"]) {
      const world: World = { inApp, signedIn, operator, talkOn, openToAll };
      const label = JSON.stringify({ inApp, signedIn, operator, talkOn, openToAll, start });
      const seen: string[] = [];
      let path = start, screen = "";
      for (let i = 0; i < 6 && !screen; i++) {
        assert.ok(!seen.includes(path), `${label}: ${seen.join(" → ")} → ${path} 고리`);
        seen.push(path);
        const next = step(world, path);
        if ("screen" in next) screen = next.screen; else path = next.go;
      }
      assert.ok(screen, `${label}: 여섯 걸음 안에 멈추지 않는다(${seen.join(" → ")})`);
      cases++;
      if (inApp && !signedIn && talkOn) assert.equal(screen, "TalkLogin", `${label}: 앱 · 로그인 전 · 대화 켜짐 → 새 대화의 로그인 안내`);
      if (inApp && !signedIn) assert.ok(!(talkOn && /PlanList|Home/.test(screen)), `${label}: 앱 · 로그인 전에 옛 사업 첫 화면이 나왔다(${screen})`);
      if (!inApp && !signedIn && start === "/") assert.equal(screen, "옛 Home(웹 · 소개 화면)", `${label}: 웹 · 로그인 전 / → 소개 화면 그대로`);
      if (!inApp && !signedIn && start === "/plan" && talkOn) assert.equal(screen, "TalkLogin", `${label}: 웹 · 로그인 전 /plan → 새 대화의 로그인 안내(옛 사업 첫 화면이 아니다)`);
      if (talkOn && (!signedIn || operator || openToAll)) assert.ok(!/PlanList/.test(screen), `${label}: 대화가 켜져 있고 쓸 수 있는데 옛 사업 첫 화면이 나왔다(${screen})`);
      if (signedIn && talkOn && (operator || openToAll)) assert.equal(screen, "Talk", `${label}: 대화를 쓸 수 있는 계정 → 대화(몇 번을 열어도)`);
      if (signedIn && talkOn && !operator && !openToAll) assert.equal(screen, "PlanList", `${label}: 대화를 못 쓰는 계정 → 내 사업 첫 화면(없는 화면이 아니다)`);
      if (signedIn && !talkOn) assert.equal(screen, "PlanList", `${label}: 대화가 꺼져 있으면 → 내 사업 첫 화면`);
    }
    assert.equal(cases, 64);
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\napp-first-screen: 앱 로그인 전 첫 화면 = 새 대화의 로그인 안내 · 서버가 그리기 전에 · 인사 · 한 줄 · 단추 · 예시 질문 셋 · 로그인 뒤 대화 · 고리 없음 — 통과");
}

void main().catch((error) => { console.error(error); process.exit(1); });
