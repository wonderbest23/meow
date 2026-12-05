import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/*
 * 기기 안 브라우저의 '믿을 수 있는 누르기 관문'(docs/device-press-gate.md) — PR 마다 지키는 규칙.
 * 까닭(2026-12-05 #674 독립 대조): 페이지 자바스크립트로만 만든 그물은 페이지가 끌 수 있었다(d1 진짜 fetch 담아 두기 · d2 새 틀 fetch · d3 '그물 있음' 글 먼저 쓰기 …).
 * 그래서 기기에서 엔진이 [제출]을 누르려면 페이지가 손댈 수 없는 앱(자바) 쪽이 권한을 가져야 한다.
 *   1) 판정은 앱 코드(PressGatePolicy.java — 안드로이드 화면 · 페이지와 무관한 순수 자바)가 한다. 이 파일은 javac 로 직접 돌려 표를 본다.
 *      기본은 꺼짐 · 손님 차례는 그대로 · 엔진 차례에는 본문 있는 요청(POST 등)을 몸통을 보지 않고 막고, 승인한 제출 하나만 앱이 직접 그 바이트로 보낸다(한 번).
 *   2) 기기 부품이 그 판정을 실제 요청 길에 건다(shouldInterceptRequest · 서비스 일꾼) — 페이지 쪽 표시(data-oneul-net 같은 것)는 읽지 않는다.
 *   3) 위장하지 않는다(브라우저 이름 바꾸기 · webdriver 숨기기 · 보안문자 풀기 · 프록시 없음).
 *   4) 문서가 있고, 에뮬레이터 공격 표(scripts/device-press-gate-emulator.mts)의 줄이 문서 표와 같다. 참고 앱 이름은 적지 않는다.
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 6).join("\n     ") : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => (existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), "utf8") : "");
const DIR = "mobile/plugins/device-browser/android/src/main/java/com/oneulstart/devicebrowser";
const POLICY = `${DIR}/PressGatePolicy.java`, GATE = `${DIR}/PressGate.java`, PLUGIN = `${DIR}/DeviceBrowserPlugin.java`;
const DOC = "docs/device-press-gate.md", EMU = "scripts/device-press-gate-emulator.mts";

function findJava(): { javac: string; java: string } | null {
  const homes = [process.env.JAVA_HOME, "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home", "/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home", "/usr/lib/jvm/default-java"].filter(Boolean) as string[];
  for (const home of homes) if (existsSync(join(home, "bin/javac"))) return { javac: join(home, "bin/javac"), java: join(home, "bin/java") };
  const which = spawnSync("sh", ["-c", "command -v javac"], { encoding: "utf8" });
  const javac = which.stdout.trim();
  if (javac && spawnSync(javac, ["-version"]).status === 0) return { javac, java: javac.replace(/javac$/, "java") };
  return null;
}

rule("판정 코드는 순수 자바다(안드로이드 · 페이지 쪽 의존 없음)", () => {
  const src = read(POLICY);
  assert.ok(src, `${POLICY} 가 없어요`);
  assert.doesNotMatch(src, /^import\s+android\./m, "PressGatePolicy 는 android.* 를 쓰지 않는다 — javac 로 표를 돌릴 수 있어야 한다");
  assert.doesNotMatch(src, /evaluateJavascript|data-oneul|addJavascriptInterface/, "판정이 페이지 쪽 값을 읽으면 안 된다");
});

/* 판정 표 — javac 로 PressGatePolicy.java 를 그대로 컴파일해 돌린다 */
const CHECK = String.raw`
import com.oneulstart.devicebrowser.PressGatePolicy;
import com.oneulstart.devicebrowser.PressGatePolicy.Spec;
import com.oneulstart.devicebrowser.PressGatePolicy.Verdict;
import java.nio.charset.Charset;
import java.util.*;

public class GateCheck {
  static int bad = 0;
  static void eq(String name, Object want, Object got) {
    boolean ok = Objects.equals(want, got);
    System.out.println((ok ? "  " : "x ") + name + " -> " + got + (ok ? "" : " (want " + want + ")"));
    if (!ok) bad++;
  }
  static final String PAGE = "https://apply.example.kr/form", SITE = "https://apply.example.kr", OTHER = "https://ads.other.net";
  static Spec form(String charset) {
    List<String[]> entries = new ArrayList<>();
    entries.add(new String[] { "who", "김손님" }); entries.add(new String[] { "tel", "010-1234-5678" }); entries.add(new String[] { "_csrf", "a b~*" });
    return new Spec("POST", SITE + "/submit", "application/x-www-form-urlencoded", charset, entries);
  }
  static PressGatePolicy armed(boolean withValues) {
    PressGatePolicy p = new PressGatePolicy();
    p.configure(true, withValues ? Arrays.asList("김손님", "010-1234-5678") : Collections.emptyList(), false);
    p.agentTurn(true);
    return p;
  }
  public static void main(String[] args) throws Exception {
    long t = 1_000_000L;
    // 기본은 꺼짐 — 아무것도 바꾸지 않는다
    PressGatePolicy off = new PressGatePolicy();
    eq("off: main-frame POST goes", Verdict.GO, off.decide("POST", SITE + "/submit", true, PAGE, t));
    PressGatePolicy human = armed(true); human.agentTurn(false);
    eq("human turn: POST goes", Verdict.GO, human.decide("POST", SITE + "/submit", true, PAGE, t));
    PressGatePolicy p = armed(true);
    eq("agent: plain GET goes", Verdict.GO, p.decide("GET", SITE + "/list?page=2", false, PAGE, t));
    eq("agent: main-frame POST denied", Verdict.DENY, p.decide("POST", SITE + "/submit", true, PAGE, t));
    eq("agent: same-site fetch POST after values denied (body unseen)", Verdict.DENY, p.decide("POST", SITE + "/api", false, PAGE, t));
    eq("agent: PUT denied", Verdict.DENY, p.decide("PUT", SITE + "/api", false, PAGE, t));
    eq("agent: cross-site POST denied", Verdict.DENY, p.decide("POST", OTHER + "/collect", false, PAGE, t));
    eq("agent: GET with raw value denied", Verdict.DENY, p.decide("GET", OTHER + "/p.gif?who=김손님", false, PAGE, t));
    eq("agent: GET with utf-8 escaped value denied", Verdict.DENY, p.decide("GET", OTHER + "/p.gif?w=%EA%B9%80%EC%86%90%EB%8B%98", false, PAGE, t));
    eq("agent: GET with lowercase escapes denied", Verdict.DENY, p.decide("GET", OTHER + "/p.gif?w=%ea%b9%80%ec%86%90%eb%8b%98", false, PAGE, t));
    eq("agent: GET with euc-kr escaped value denied", Verdict.DENY, p.decide("GET", OTHER + "/p.gif?w=%B1%E8%BC%D5%B4%D4", false, PAGE, t));
    eq("agent: GET with digits-only phone denied", Verdict.DENY, p.decide("GET", OTHER + "/p.gif?t=01012345678", false, PAGE, t));
    eq("agent: GET with dotted phone denied", Verdict.DENY, p.decide("GET", OTHER + "/p.gif?t=010.1234.5678", false, PAGE, t));
    String b64 = Base64.getEncoder().withoutPadding().encodeToString("김손님".getBytes("UTF-8"));
    eq("agent: GET with base64 value denied", Verdict.DENY, p.decide("GET", OTHER + "/p.gif?b=" + b64, false, PAGE, t));
    eq("agent: GET with url-safe base64 value denied", Verdict.DENY, p.decide("GET", OTHER + "/p.gif?b=" + b64.replace('+', '-').replace('/', '_'), false, PAGE, t));
    eq("agent: GET path with value denied", Verdict.DENY, p.decide("GET", OTHER + "/u/010-1234-5678/x.png", false, PAGE, t));
    PressGatePolicy clean = armed(false);
    eq("agent, no values yet: same-site fetch POST goes (list loading)", Verdict.GO, clean.decide("POST", SITE + "/api/list", false, PAGE, t));
    eq("agent, no values yet: sub-domain POST goes", Verdict.GO, clean.decide("POST", "https://api.example.kr/list", false, "https://www.example.kr/", t));
    eq("agent, no values yet: main-frame POST still denied", Verdict.DENY, clean.decide("POST", SITE + "/submit", true, PAGE, t));
    eq("agent, no values yet: cross-site POST denied", Verdict.DENY, clean.decide("POST", OTHER + "/collect", false, PAGE, t));
    eq("agent: OPTIONS preflight goes", Verdict.GO, clean.decide("OPTIONS", SITE + "/api", false, PAGE, t));

    // 승인한 제출 하나 — 앱이 승인한 바이트로 한 번만
    PressGatePolicy a = armed(true);
    eq("spec ok", null, a.refuse(form("UTF-8"), PAGE));
    a.approve(form("UTF-8"), PAGE, t);
    eq("approved: sub-frame POST to action denied", Verdict.DENY, a.decide("POST", SITE + "/submit", false, PAGE, t + 10));
    eq("approved: other path denied", Verdict.DENY, a.decide("POST", SITE + "/withdraw", true, PAGE, t + 10));
    eq("approved: main-frame POST to action is replayed", Verdict.REPLAY, a.decide("POST", SITE + "/submit", true, PAGE, t + 20));
    eq("approved: second POST denied (once)", Verdict.DENY, a.decide("POST", SITE + "/submit", true, PAGE, t + 30));
    PressGatePolicy late = armed(true); late.approve(form("UTF-8"), PAGE, t);
    eq("approved: expires", Verdict.DENY, late.decide("POST", SITE + "/submit", true, PAGE, t + PressGatePolicy.APPROVAL_MS + 1));
    PressGatePolicy turned = armed(true); turned.approve(form("UTF-8"), PAGE, t); turned.agentTurn(false); turned.agentTurn(true);
    eq("approved: a turn change drops the approval", Verdict.DENY, turned.decide("POST", SITE + "/submit", true, PAGE, t + 10));
    eq("body utf-8 exact", "who=%EA%B9%80%EC%86%90%EB%8B%98&tel=010-1234-5678&_csrf=a+b%7E*", new String(PressGatePolicy.body(form("UTF-8")), "US-ASCII"));
    eq("body euc-kr exact", "who=%B1%E8%BC%D5%B4%D4&tel=010-1234-5678&_csrf=a+b%7E*", new String(PressGatePolicy.body(form("EUC-KR")), "US-ASCII"));
    a.delivered(PressGatePolicy.site(SITE + "/submit"), t + 30);
    eq("right after delivery: same-site POST still denied (unload beacon)", Verdict.DENY, a.decide("POST", SITE + "/beacon", false, PAGE, t + 40));
    long later = t + 30 + PressGatePolicy.SETTLE_MS;
    eq("after delivery settles: same-site fetch POST goes", Verdict.GO, a.decide("POST", SITE + "/api/result", false, PAGE, later));
    eq("after delivery: cross-site POST still denied", Verdict.DENY, a.decide("POST", OTHER + "/collect", false, PAGE, later));
    eq("after delivery: main-frame POST still denied", Verdict.DENY, a.decide("POST", SITE + "/submit", true, PAGE, later));

    // GET 신청서 — 그 주소 한 번
    PressGatePolicy g = armed(true);
    Spec get = new Spec("GET", SITE + "/search?old=1", "", "UTF-8", Arrays.<String[]>asList(new String[] { "who", "김손님" }));
    eq("get spec ok", null, g.refuse(get, PAGE));
    String url = g.approve(get, PAGE, t);
    eq("get url replaces action query", SITE + "/search?who=%EA%B9%80%EC%86%90%EB%8B%98", url);
    eq("approved GET goes once", Verdict.GO, g.decide("GET", url, true, PAGE, t + 5));
    eq("approved GET second time denied (value)", Verdict.DENY, g.decide("GET", url, true, PAGE, t + 6));

    // 앱이 대신 보내지 않는 것 — 손님이 누른다
    PressGatePolicy r = armed(true);
    eq("refuse: cross-site action", "cross_site", r.refuse(new Spec("POST", OTHER + "/submit", "application/x-www-form-urlencoded", "UTF-8", new ArrayList<>()), PAGE));
    eq("refuse: multipart", "enctype", r.refuse(new Spec("POST", SITE + "/submit", "multipart/form-data", "UTF-8", new ArrayList<>()), PAGE));
    eq("refuse: http when not local debug", "scheme", r.refuse(new Spec("POST", "http://apply.example.kr/submit", "", "UTF-8", new ArrayList<>()), "http://apply.example.kr/form"));
    eq("refuse: unknown charset", "charset", r.refuse(new Spec("POST", SITE + "/submit", "", "x-nope", new ArrayList<>()), PAGE));
    eq("refuse: value not encodable in page charset", "charset", r.refuse(new Spec("POST", SITE + "/submit", "", "EUC-KR", Arrays.<String[]>asList(new String[] { "e", "😀" })), PAGE));
    eq("refuse: method", "method", r.refuse(new Spec("DELETE", SITE + "/submit", "", "UTF-8", new ArrayList<>()), PAGE));
    PressGatePolicy offPress = new PressGatePolicy();
    eq("refuse: gate off", "off", offPress.refuse(form("UTF-8"), PAGE));
    PressGatePolicy humanPress = armed(true); humanPress.agentTurn(false);
    eq("refuse: customer turn", "turn", humanPress.refuse(form("UTF-8"), PAGE));
    if (bad > 0) { System.out.println(bad + " row(s) wrong"); System.exit(1); }
    System.out.println("gate table ok");
  }
}
`;

rule("판정 표(javac 로 PressGatePolicy.java 를 그대로 돌림) — 기본 꺼짐 · 몸통 안 보고 막기 · 승인한 바이트 한 번", () => {
  assert.ok(read(POLICY), `${POLICY} 가 없어요`);
  const jdk = findJava();
  assert.ok(jdk, "javac 를 찾지 못했어요(JAVA_HOME 또는 PATH) — PR 검사의 ubuntu 에는 있다");
  const work = mkdtempSync(join(tmpdir(), "press-gate-"));
  writeFileSync(join(work, "GateCheck.java"), CHECK);
  const compiled = spawnSync(jdk.javac, ["-encoding", "UTF-8", "-d", work, join(ROOT, POLICY), join(work, "GateCheck.java")], { encoding: "utf8" });
  assert.equal(compiled.status, 0, `컴파일 실패\n${compiled.stderr}`);
  const ran = spawnSync(jdk.java, ["-Dfile.encoding=UTF-8", "-cp", work, "GateCheck"], { encoding: "utf8" });
  const wrong = ran.stdout.split("\n").filter((line) => line.startsWith("x "));
  assert.equal(ran.status, 0, `판정 표가 기대와 달라요:\n${wrong.join("\n") || ran.stderr}`);
});

rule("기기 부품이 판정을 실제 요청 길에 건다(창 · 서비스 일꾼) · 기본 꺼짐", () => {
  const plugin = read(PLUGIN), gate = read(GATE);
  assert.ok(gate, `${GATE} 가 없어요`);
  assert.match(plugin, /shouldInterceptRequest[\s\S]{0,200}gate\.intercept\(/, "창의 요청 가로채기가 gate.intercept 로 가야 한다");
  assert.match(gate, /ServiceWorkerController/, "서비스 일꾼 요청도 같은 판정을 거친다");
  assert.match(plugin, /@PluginMethod\s+public void gate\(/, "켜기는 앱(웹)이 부르는 gate 메서드 하나");
  assert.match(plugin, /@PluginMethod\s+public void pressApproved\(/, "승인한 제출은 pressApproved 하나로");
  assert.match(read(POLICY), /private boolean on = false;/, "판정은 기본 꺼짐");
  assert.match(gate, /postUrl\(/, "승인한 제출은 앱이 직접 연다(postUrl) — 페이지 단추를 누르지 않는다");
});

rule("위장하지 않는다 — 브라우저 이름 · webdriver · 보안문자 · 프록시", () => {
  const all = [read(PLUGIN), read(GATE), read(POLICY)].join("\n");
  assert.doesNotMatch(all, /setUserAgentString|navigator\.webdriver|webdriver|ProxyController|setProxyOverride|captcha|recaptcha/i);
});

rule("문서 — 위협 모델 · 공격 표 · 플랫폼별 설계 · 손님만 · 믿을 수 없는 것, 참고 앱 이름 없음", () => {
  const doc = read(DOC);
  assert.ok(doc, `${DOC} 가 없어요`);
  for (const head of ["위협 모델", "공격 표", "안드로이드", "iOS", "손님이 누르는 것", "믿을 수 없는 것"]) assert.match(doc, new RegExp(`^##.*${head}`, "m"), `문서에 '${head}' 절이 없어요`);
  assert.doesNotMatch(doc, /pickle|피클/i);
});

rule("에뮬레이터 공격 표의 줄이 문서 표와 같다", () => {
  const emu = read(EMU);
  assert.ok(emu, `${EMU} 가 없어요`);
  const rows = [...emu.matchAll(/^\s*row\("([a-z0-9-]+)"/gm)].map((m) => m[1]);
  assert.ok(rows.length >= 20, `에뮬레이터 표 줄이 너무 적어요(${rows.length})`);
  const doc = read(DOC);
  const documented = new Set([...doc.matchAll(/^\|\s*`([a-z0-9-]+)`\s*\|/gm)].map((m) => m[1]));
  const missing = rows.filter((id) => !documented.has(id)), extra = [...documented].filter((id) => !rows.includes(id));
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] }, "문서 표와 에뮬레이터 표가 다르다");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("device-press-gate: 판정은 앱 코드 · 기본 꺼짐 · 승인한 바이트 한 번 · 문서와 표가 같다");
