import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { browseOpen, talkGate } from "../lib/talk/gate";
import { TALK_ASKS, TALK_EXAMPLE_ASKS, talkAskHref, talkAskSentence } from "../lib/talk/asks";
import { TALK_EXAMPLES } from "../lib/talk/intro";
import { askedLine, talkLoginNext } from "../lib/talk/login-next";
import { EXPLORE_TASKS, exploreStartHref } from "../lib/explore/tasks";
import { SHOWCASE_BUSINESSES, showcaseStartHref } from "../lib/explore/showcase-data";
import { safeNextPath } from "../lib/http/safe-next";

/*
 * 규칙: 처음 온 사람이 막다른 길에 서지 않는다(2026-12-25 사장님 "첫로딩부터 가입, 및 사용환경에서 … 쉽게 사용가능한지").
 *   G1 둘러보기는 로그인 없이 — 찾아보기 세 보기 · 사업 상세 · 창업 정보 목록은 보기만 하는 화면이라 로그인을 묻지 않는다. 꺼져 있거나 닫힌 계정은 예전처럼 없는 화면
 *   G2 고른 일을 잃지 않는다 — 일감 · 사업 · 예시 질문을 누른 뒤 로그인하면 그 일로 돌아온다(주소에는 표에 있는 열쇠만, 아무 글이나 실리지 않는다)
 *   G3 로그인 앞 화면의 예시 질문은 누를 수 있고, 누르면 그 질문이 로그인 뒤 입력창에 담긴다
 *   G4 로그인 화면은 한 번 누르면 되는 길(카카오 · 구글 · 애플)이 먼저, 이메일은 그 아래
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const failures: string[] = [];
const rule = (name: string, body: () => void) => { try { body(); console.log(`  ✓ ${name}`); } catch (error) { failures.push(name); console.error(`  ✗ ${name}\n${error instanceof Error ? error.message : error}`); } };

const isOperator = (email: string | null) => email === "op@example.com";
const guest = { userId: "g", email: "g@example.com", ownerHash: "g" };

rule("G1 둘러보기 문 — 로그인 전은 열리고, 꺼짐 · 닫힌 계정은 그대로 닫힌다", () => {
  assert.equal(browseOpen(talkGate(null, { env: { TALK_ENABLED: "1" }, isOperator })), true, "로그인 전");
  assert.equal(browseOpen(talkGate(guest, { env: { TALK_ENABLED: "1" }, isOperator })), true, "로그인한 손님");
  assert.equal(browseOpen(talkGate(null, { env: {}, isOperator })), false, "대화가 꺼져 있으면 보기도 없다");
  assert.equal(browseOpen(talkGate(guest, { env: { TALK_ENABLED: "1", OPEN_ALL_TO_SIGNED_IN: "0" }, isOperator })), false, "열리지 않은 계정");
  for (const path of ["app/plan/explore/page.tsx", "app/plan/explore/showcase/[id]/page.tsx", "app/api/explore/startup-info/route.ts"]) {
    const code = strip(read(path));
    assert.match(code, /if \(!browseOpen\(gate\)\)/, `${path}: 보기 문을 쓴다`);
    assert.ok(!/TalkSideLogin/.test(code), `${path}: 로그인 벽을 그리지 않는다`);
  }
  // 저장 · 보내기처럼 계정이 있어야 하는 화면은 그대로 로그인을 묻는다
  for (const path of ["app/plan/people/page.tsx", "app/plan/files/page.tsx", "app/plan/my/page.tsx"]) assert.match(strip(read(path)), /TalkSideLogin/, `${path}: 내 것을 다루는 화면은 로그인 안내 그대로`);
});

rule("G2 고른 일이 로그인 뒤에도 남는다 — 표에 있는 열쇠만", () => {
  const ready = EXPLORE_TASKS.map((task) => exploreStartHref(task)).filter(Boolean) as string[];
  const shown = SHOWCASE_BUSINESSES.map((item) => showcaseStartHref(item.id)).filter(Boolean) as string[];
  const asks = (Object.keys(TALK_ASKS) as (keyof typeof TALK_ASKS)[]).map((key) => talkAskHref(key));
  assert.ok(ready.length > 20 && shown.length > 20 && asks.length > 5);
  for (const href of [...ready, ...shown, ...asks]) {
    const params = Object.fromEntries(new URL(href, "https://oneulstart.com").searchParams);
    assert.equal(talkLoginNext(params), href, `${href}: 로그인 뒤 같은 주소로`);
    assert.equal(safeNextPath(talkLoginNext(params)), href, `${href}: 로그인 화면이 받아 주는 주소`);
    assert.ok(askedLine(params), `${href}: 로그인 앞 화면이 무엇을 이어 갈지 보여 준다`);
  }
  assert.equal(talkLoginNext({}), "/plan/talk");
  assert.equal(talkLoginNext({ task: "<script>", foo: "bar", say: "돈 보내 줘" }), "/plan/talk", "모르는 열쇠 · 이상한 값은 버린다");
  assert.equal(talkLoginNext({ task: ["a", "b"] }), "/plan/talk", "겹친 값은 버린다");
  assert.equal(askedLine({ task: "없는일" }), null); assert.equal(askedLine({ ask: "toString" }), null); assert.equal(askedLine({}), null);
  const login = strip(read("app/plan/talk/TalkLogin.tsx"));
  assert.match(login, /talkLoginNext\(params\)/); assert.match(login, /askedLine\(params\)/);
});

rule("G3 예시 질문은 눌러서 시작한다 — 누른 질문이 그대로 초안이 된다", () => {
  assert.equal(TALK_EXAMPLE_ASKS.length, TALK_EXAMPLES.length);
  TALK_EXAMPLE_ASKS.forEach((key, index) => assert.equal(talkAskSentence(key), TALK_EXAMPLES[index], `${key} = 화면에 보이는 질문`));
  const gate = strip(read("components/talk-side-screen.tsx"));
  assert.match(gate, /examples\.lines\.map\(\(example\) => <li key=\{example\.text\}><Link href=\{loginHref\(example\.next\)\}/, "예시 = 그 질문으로 돌아오는 로그인 링크");
  const css = read("components/talk-side-screen.module.css");
  assert.match(css, /\.gateExamples li a \{[^}]*min-height: 44px/, "누르는 자리 44");
});

rule("G4 로그인 화면 — SNS 단추가 이메일 칸보다 먼저, 사이에 '또는'", () => {
  const form = read("components/account-auth-form.tsx");
  const sns = form.indexOf("className={styles.sns}"), or = form.indexOf("className={styles.or}"), email = form.indexOf("className={styles.group}"), submit = form.indexOf("className={styles.primary}");
  assert.ok(sns > 0 && or > sns && email > or && submit > email, `순서 SNS(${sns}) → 또는(${or}) → 이메일(${email}) → 로그인(${submit})`);
});

if (failures.length) { console.error(`\nrule-guest-first-use: ${failures.length}건 실패`); process.exit(1); }
console.log("rule-guest-first-use: 처음 온 사람이 막다른 길에 서지 않는다 — 통과");
