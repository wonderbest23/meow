import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 휴대폰 안 브라우저는 다른 앱으로 튀지 않고, 로그인 화면은 대화 흐름 안에서 시작한다 — 2026-12-08 사장님 실기기 확인
 * ("네이버 메일 로그인하고 싶다" → 팝업처럼 네이버 앱이 강제로 떴다). 사례(네이버) 하나가 아니라 모든 사이트에 같은 규칙. 실제 AI · 실제 사이트 0.
 *   1) 웹 주소는 앱 안에서   iOS 는 열 때 늘 '앱 링크 시도 없이 허락'(stayInWeb) — 유니버설 링크로 그 회사 앱을 깨우지 않는다. 그냥 .allow 는 없다.
 *                          Android 는 웹 주소를 WebView 가 그대로 연다(다른 앱에 넘기는 startActivity 는 앱 주소 길에만)
 *   2) 앱 주소는 손님이 골랐을 때만   앱 스킴 · intent · 전화는 '손님 차례 + 손님이 방금 누름'(customerChose)일 때만 연다.
 *                          손님 차례라도 사이트가 페이지를 열자마자 스스로 부른 앱 주소는 열지 않는다 — 판단 표의 모든 칸을 두 플랫폼이 같은 답으로
 *   3) 웹 흐름에 남기       Android 는 손님이 고르지 않은 intent 에 사이트가 적은 https 대신 갈 주소가 있으면 그 웹 화면으로 이어 간다(앱 · 스토어를 열지 않는다)
 *   4) 대화 안에서 시작     손님 차례(로그인 · 본인확인)가 와도 기기 화면을 저절로 띄우지 않는다 — 대화에 붙은 브라우저 카드가 먼저, 손님이 [열기]를 눌러야 연다
 *                          (참고 앱 실측: 대화 안 브라우저 카드 → [브라우저 열기] → 전체 화면)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");
const count = (text: string, pattern: RegExp) => (text.match(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`)) ?? []).length;

const SWIFT = "mobile/plugins/device-browser/ios/Sources/DeviceBrowserPlugin/DeviceBrowserPlugin.swift";
const JAVA = "mobile/plugins/device-browser/android/src/main/java/com/oneulstart/devicebrowser/DeviceBrowserPlugin.java";
const RULE_JAVA = "mobile/plugins/device-browser/android/src/main/java/com/oneulstart/devicebrowser/OtherAppRule.java";
const RULE_TEST = "mobile/plugins/device-browser/android/src/test/java/com/oneulstart/devicebrowser/OtherAppRuleTest.java";

/** 두 플랫폼이 따라야 할 판단 표 — 손님 차례 × 누름 표시 × 마지막 손가락 */
const TOUCH_WINDOW_MS = 1000;
function expected(agentTurn: boolean, paused: boolean, gesture: boolean, sinceTouchMs: number | null): boolean {
  const customerTurn = !agentTurn || paused;
  const justTouched = sinceTouchMs !== null && sinceTouchMs >= 0 && sinceTouchMs <= TOUCH_WINDOW_MS;
  return customerTurn && (gesture || justTouched);
}

async function main() {
  const swift = code(SWIFT), java = code(JAVA), ruleJava = code(RULE_JAVA);

  await rule("1) 웹 주소는 앱 안에서 — iOS 는 열 때 늘 앱 링크 시도 없이(stayInWeb), Android 는 웹 주소를 다른 앱에 넘기지 않는다", () => {
    assert.match(swift, /static let stayInWeb: WKNavigationActionPolicy = WKNavigationActionPolicy\(rawValue: WKNavigationActionPolicy\.allow\.rawValue \+ 2\) \?\? \.allow/, "WebKit 의 앱 링크 시도 없이 허락 값");
    assert.equal(count(swift, /decisionHandler\(\.allow\)/), 0, "그냥 .allow 로 열면 유니버설 링크가 그 회사 앱을 깨운다");
    assert.ok(count(swift, /decisionHandler\(Self\.stayInWeb\)/) >= 1, "웹 주소를 여는 곳은 stayInWeb");
    // Android: 웹 주소는 false(=WebView 가 연다) — startActivity 는 앱 주소 길(openOtherApp) 안에만
    assert.match(java, /if \(!request\.isForMainFrame\(\) \|\| openable\(url\)\) return false;/);
    const opener = java.slice(java.indexOf("private void openOtherApp("), java.indexOf("private void humanTakes("));
    assert.equal(count(java, /startActivity\(/), count(opener, /startActivity\(/), "startActivity 는 openOtherApp 안에만");
  });

  await rule("2) 앱 주소는 손님 차례에 손님이 방금 누른 것만 — 두 플랫폼 모두 한 판단(customerChose)을 지나고, 판단 표 모든 칸이 같은 답", () => {
    assert.equal(count(swift, /UIApplication\.shared\.open\(/), 1, "iOS 에서 다른 앱을 여는 곳은 한 곳");
    assert.match(swift, /if Self\.customerChose\(agentTurn: agentTurn, paused: paused, linkTapped: action\.navigationType == \.linkActivated, lastTouch: lastTouch, now: Date\(\)\) \{\s*UIApplication\.shared\.open\(url\)\s*\}/);
    assert.match(swift, /watch\.onTouch = \{ \[weak self\] in self\?\.lastTouch = Date\(\);/, "손가락이 닿은 때를 적는다");
    assert.match(swift, /static let touchWindow: TimeInterval = 1\.0/);
    assert.match(swift, /let customerTurn = !agentTurn \|\| paused/);
    assert.match(swift, /return customerTurn && \(linkTapped \|\| \(since >= 0 && since <= touchWindow\)\)/);
    assert.match(swift, /guard let lastTouch else \{ return customerTurn && linkTapped \}/);
    assert.ok(!/if !agentTurn \|\| paused \{ UIApplication/.test(swift), "손님 차례만으로 열던 옛 길 없음");

    assert.equal(count(java, /openOtherApp\(view, url, scheme\)/), 1, "Android 에서 다른 앱을 부르는 곳은 한 곳");
    assert.match(java, /if \(OtherAppRule\.customerChose\(agentTurn, paused, request\.hasGesture\(\), lastTouch, System\.currentTimeMillis\(\)\)\) openOtherApp\(view, url, scheme\);\s*else stayOnWeb\(view, url, scheme\);/);
    assert.match(java, /lastTouch = System\.currentTimeMillis\(\);/, "손가락이 닿은 때를 적는다");
    assert.ok(!/if \(!agentTurn \|\| paused\) openOtherApp/.test(java), "손님 차례만으로 열던 옛 길 없음");
    assert.match(ruleJava, new RegExp(`static final long TOUCH_WINDOW_MS = ${TOUCH_WINDOW_MS};`));
    assert.match(ruleJava, /boolean customerTurn = !agentTurn \|\| paused;/);
    assert.match(ruleJava, /boolean justTouched = lastTouchMs > 0 && since >= 0 && since <= TOUCH_WINDOW_MS;/);
    assert.match(ruleJava, /return customerTurn && \(gesture \|\| justTouched\);/);

    // 판단 표 — 칸마다 답이 정해지고, 사이트가 스스로 부른 칸(누름 없음 · 손가락 오래 전/없음)은 어느 차례든 닫힘
    const BOTH = [true, false], SINCE = [null, 0, 200, TOUCH_WINDOW_MS, TOUCH_WINDOW_MS + 1, -5];
    let cells = 0;
    for (const agentTurn of BOTH) for (const paused of BOTH) for (const gesture of BOTH) for (const since of SINCE) {
      cells++;
      const open = expected(agentTurn, paused, gesture, since);
      if (agentTurn && !paused) assert.equal(open, false, "에이전트 차례에는 열지 않는다");
      if (!gesture && (since === null || since > TOUCH_WINDOW_MS || since < 0)) assert.equal(open, false, "사이트가 스스로 부른 앱 주소");
    }
    assert.equal(cells, BOTH.length ** 3 * SINCE.length, "모든 칸을 돌았다");
    // Android 단위 시험이 같은 표의 세 갈래를 돈다(gradle testDebugUnitTest)
    const unit = read(RULE_TEST);
    for (const name of ["agentTurnNeverOpensApps", "siteCalledAppByItselfStaysOnWeb", "customerTapOpensApp"]) assert.ok(unit.includes(`public void ${name}()`), name);
  });

  await rule("3) 손님이 고르지 않은 intent 는 사이트가 적은 https 대신 갈 주소로 웹 흐름에 남는다(앱 · 스토어를 열지 않는다) · 고른 앱이 없어도 스토어로 튀지 않는다", () => {
    const stay = java.slice(java.indexOf("private void stayOnWeb("), java.indexOf("private void openOtherApp("));
    assert.ok(stay.length > 0);
    assert.match(stay, /openFallback\(view, intent\)/);
    assert.ok(!/startActivity|market:/.test(stay), "앱 · 스토어를 열지 않는다");
    const fallback = java.slice(java.indexOf("private boolean openFallback("), java.indexOf("private void stayOnWeb("));
    assert.match(fallback, /getStringExtra\("browser_fallback_url"\)/);
    assert.match(fallback, /!openable\(back\)/, "대신 갈 주소는 https(openable)만");
    assert.match(java, /intent\.setComponent\(null\);\s*intent\.setSelector\(null\);/, "사이트가 이 앱 안의 화면을 부르지 못하게");
    // 손님이 고른 앱이 없을 때도 스토어로 튀지 않는다(손님이 고른 것은 그 앱) — 대신 갈 웹 주소 또는 지금 웹 화면
    assert.ok(!/market:\/\/|play\.google\.com\/store/.test(java), "스토어 열기 없음");
    const opener = java.slice(java.indexOf("private void openOtherApp("), java.indexOf("private void humanTakes("));
    assert.equal((opener.match(/startActivity\(/g) ?? []).length, 1, "다른 앱을 여는 곳은 손님이 고른 그 앱 한 번뿐");
  });

  await rule("4) 손님 차례가 와도 기기 화면을 저절로 띄우지 않는다 — 대화 안 브라우저 카드 → 손님이 [열기]", () => {
    const card = code("components/agent-run-card.tsx");
    assert.match(card, /const \[deviceOpen, setDeviceOpen\] = useState\(false\);/, "처음에는 숨김");
    assert.ok(!/deviceAutoOpened/.test(card), "저절로 올리는 길 없음");
    // setDeviceOpen(true) 는 손님이 누른 곳에서만 — [열기](opened) · [화면 보기] · 상태 한 줄 누름
    const opens = card.match(/setDeviceOpen\(true\)/g) ?? [];
    const BY_CUSTOMER = [/if \(deviceRun && opened\) setDeviceOpen\(true\)/g, /deviceRunNow\.current\) \{ setDeviceOpen\(true\)/g, /deviceRun \? setDeviceOpen\(true\) :/g];
    const allowed = BY_CUSTOMER.reduce((sum, pattern) => sum + (card.match(pattern) ?? []).length, 0);
    assert.equal(opens.length, allowed, `setDeviceOpen(true) 자리가 손님이 누른 곳 말고도 있다(${opens.length} · 손님 ${allowed})`);
    assert.match(card, /useEffect\(\(\) => \{ if \(deviceRun && opened\) setDeviceOpen\(true\); \}, \[deviceRun, opened\]\);/, "[열기]");
    assert.match(card, /open: \(\) => \{ if \(deviceRunNow\.current\) \{ setDeviceOpen\(true\); return; \}/, "상태 한 줄 누름");
    assert.match(card, /onClick=\{\(\) => \(deviceRun \? setDeviceOpen\(true\) : setPeek\(true\)\)\}/, "[화면 보기]");
    assert.match(card, /onClick=\{\(\) => \(deviceRun \? setDeviceOpen\(true\) : setOpen\(true\)\)\}/, "[화면 보기]");
    // 기기 일의 로그인 · 브라우저 손님 차례도 대화 안 브라우저 카드가 그린다(서버 일과 같은 카드)
    assert.match(card, /const browser = inline && Boolean\(onLine\) && request && request\.screen && !approve && \(request\.kind === "login" \|\| request\.kind === "browser"\) \? request : null;/);
    assert.match(card, /if \(browser && !opened\) return <section/);
  });

  console.log(failures.length ? `\n${failures.length} rule(s) failed` : "\nall rules passed");
  if (failures.length) process.exitCode = 1;
}

void main();
