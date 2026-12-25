import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { PHONE_FRAME_BOOT_SCRIPT, PHONE_FRAME_MIN_WIDTH, PHONE_FRAME_NAME, PHONE_FRAME_WIDTH } from "../lib/client/phone-frame";

/*
 * 휴대폰 틀의 규칙(2026-12-04 사장님: "PC버전 다 없애고 … 모바일로 그냥 가자") — 손님에게 실제로 나가는 스크립트(PHONE_FRAME_BOOT_SCRIPT)를
 * 가짜 창에서 돌려 보고, 소스를 읽어 본다(크롬 없이 PR 마다 돈다). 진짜 크롬으로 보는 쪽은 scripts/ui-rules.mjs 의 '휴대폰 틀' 장면.
 *  a) 넓은 화면(PC)에서 손님 화면은 맨 위 문서가 틀만 그리고 그 안에 같은 주소를 폭 430px iframe 으로 띄운다 — 맨 위 문서의 앱은 띄우지 않는다
 *  b) 휴대폰 폭 · 휴대폰 기기 · 우리 앱에서는 틀도 iframe 도 없다
 *  c) /admin · /api · 손님의 공개 홈페이지(/launch · 내 도메인)는 틀이 없다. 남의 iframe 안(어드민 홈 편집기)에서도 틀을 그리지 않는다
 *  d) 다른 출처가 우리 화면을 iframe 에 넣는 것은 계속 막는다(같은 출처만 허용하는 헤더)
 *  e) 틀 안에서 바깥으로 나가는 이동(카카오 로그인 · 결제창 · 바깥 링크)은 맨 위 창에서 일어난다. 주소에 '틀 안' 표시를 넣지 않는다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

type Listener = (event?: unknown) => void;
type FakeElement = { tag: string; attrs: Record<string, string>; children: FakeElement[]; listeners: Record<string, Listener[]>; parentNode: FakeElement | null; appendChild(child: FakeElement): FakeElement; [key: string]: unknown };
function element(tag: string): FakeElement {
  const el: FakeElement = {
    tag, attrs: {}, children: [], listeners: {}, parentNode: null,
    setAttribute(name: string, value: string) { el.attrs[name] = String(value); },
    getAttribute(name: string) { return name in el.attrs ? el.attrs[name] : null; },
    hasAttribute(name: string) { return name in el.attrs; },
    removeAttribute(name: string) { delete el.attrs[name]; },
    appendChild(child: FakeElement) { el.children.push(child); child.parentNode = el; return child; },
    removeChild(child: FakeElement) { el.children = el.children.filter(item => item !== child); child.parentNode = null; return child; },
    addEventListener(name: string, fn: Listener) { (el.listeners[name] ??= []).push(fn); },
    closest() { return null; },
  };
  return el;
}
type Fake = ReturnType<typeof fakeWindow>;
/** 가짜 창 — 스크립트가 쓰는 것만 흉내 낸다 */
function fakeWindow(options: { url: string; width: number; ua?: string; name?: string; parent?: Fake; capacitor?: boolean; shellMarked?: boolean; stored?: Record<string, string> }) {
  const url = new URL(options.url);
  const root = element("html"), head = element("head");
  root.appendChild(head);
  if (options.shellMarked) root.attrs["data-phone-shell"] = "1";
  const written: string[] = [], replaced: string[] = [], states: string[] = [];
  const listeners: Record<string, Listener[]> = {};
  const document = {
    documentElement: root, head, body: null as FakeElement | null, title: "화면 제목", listeners: {} as Record<string, Listener[]>,
    write(html: string) { written.push(html); if (!document.body) { document.body = element("body"); root.appendChild(document.body); } },
    createElement: element,
    getElementById: () => null,
    addEventListener(name: string, fn: Listener) { (document.listeners[name] ??= []).push(fn); },
  };
  const location = {
    get pathname() { return url.pathname; }, get search() { return url.search; }, get hash() { return url.hash; }, get hostname() { return url.hostname; }, get origin() { return url.origin; }, get href() { return url.href; },
    replace(next: string) { replaced.push(next); }, assign(next: string) { replaced.push(next); }, reload() { replaced.push("reload"); },
  };
  const set = (kind: string) => (_state: unknown, _title: string, next?: string) => { if (next) { const to = new URL(next, url.href); url.pathname = to.pathname; url.search = to.search; url.hash = to.hash; } states.push(`${kind}:${next ?? ""}`); };
  const history = { state: null, pushState: set("push"), replaceState: set("replace") };
  const win: Record<string, unknown> = {
    name: options.name ?? "", location, history, document, innerWidth: options.width, screen: { width: options.width },
    navigator: { userAgent: options.ua ?? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" },
    addEventListener(name: string, fn: Listener) { (listeners[name] ??= []).push(fn); },
    setTimeout: (fn: () => void) => { fn(); return 0; }, clearTimeout: () => undefined,
    MutationObserver: class { observe() { /* 가짜 창에서는 지켜보지 않는다 */ } },
    URL, RegExp,
    sessionStorage: { getItem: (key: string) => options.stored?.[key] ?? null, setItem: (key: string, value: string) => { (options.stored ??= {})[key] = value; } },
  };
  if (options.capacitor) win.Capacitor = {};
  win.parent = options.parent ? options.parent.win : win;
  win.top = options.parent ? options.parent.win.top : win;
  return { win, document, root, head, written, replaced, states, listeners, url };
}
function boot(fake: Fake) {
  runInNewContext(PHONE_FRAME_BOOT_SCRIPT, { window: fake.win, document: fake.document, setTimeout: fake.win.setTimeout, clearTimeout: fake.win.clearTimeout, MutationObserver: fake.win.MutationObserver, URL, RegExp });
  const frames = (fake.document.body?.children ?? []).flatMap(box => box.children).filter(el => el.tag === "iframe");
  return { mode: fake.win.__oneulPhoneFrame as string | undefined, frames };
}
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const APP = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) OneulstartApp";

// ── a) 넓은 화면의 손님 화면 — 틀 + 같은 주소의 430px iframe, 맨 위 앱은 띄우지 않는다 ──
for (const path of ["/", "/account?next=%2Fplan", "/plan", "/plan/studio?planId=p1&tab=plan#top", "/plan/talk?new=1", "/plan/pay?planId=p1", "/terms", "/privacy", "/refund", "/business-info", "/ai-notice", "/payment/transfer"]) {
  const fake = fakeWindow({ url: `https://oneulstart.com${path}`, width: 1440 });
  const { mode, frames } = boot(fake);
  assert.equal(mode, "shell", `${path}: 넓은 화면에서는 틀을 그린다`);
  assert.equal(frames.length, 1, `${path}: iframe 하나`);
  assert.equal(frames[0].name, PHONE_FRAME_NAME, `${path}: iframe 의 창 이름`);
  assert.equal(frames[0].src, path, `${path}: 안쪽은 같은 주소(경로 · 쿼리 · 해시)`);
  assert.ok(!/__frame|[?&]frame=/.test(String(frames[0].src)), `${path}: 주소에 '틀 안' 표시를 넣지 않는다`);
  assert.equal(fake.root.attrs["data-phone-shell"], "1", `${path}: 맨 위 문서에 틀 표식`);
  // 맨 위 문서의 나머지(본문 · 앱을 띄우는 스크립트)는 글자로 흘려 버린다 — 같은 화면이 두 번 돌지 않는다
  assert.ok(fake.written.length === 1 && /^<plaintext\b/.test(fake.written[0]), `${path}: 맨 위 문서의 앱은 띄우지 않는다(<plaintext>)`);
  assert.ok(/clipboard-write/.test(frames[0].attrs.allow) && /clipboard-read/.test(frames[0].attrs.allow) && /microphone/.test(frames[0].attrs.allow), `${path}: 클립보드 · 마이크를 틀 안에 넘긴다`);
  assert.ok(!("sandbox" in frames[0].attrs), `${path}: sandbox 로 막지 않는다(내려받기 · 새 창 · 맨 위 이동)`);
}
{
  /*
   * PC 에서 손님 화면의 폭은 휴대폰 폭 하나 — 첫 화면도 예외가 없다(2026-12-25 사장님: "PC모드에서 웹환경에서 … 폭을 실제 모바일처럼 개선").
   * 예전에는 소개 화면이 이 탭에 '첫 화면 넓게' 표시를 남기고 맨 위 창을 다시 불러와 PC 첫 화면만 1440px 로 넓었다(그리고 첫 로딩이 두 번 보였다).
   */
  const kept = fakeWindow({ url: "https://oneulstart.com/", width: 1440, stored: { "oneul-wide-home": "1" } });
  assert.equal(boot(kept).mode, "shell", "이 탭에 예전 '첫 화면 넓게' 표시가 남아 있어도 첫 화면은 휴대폰 틀");
  assert.ok(!/sessionStorage|localStorage/.test(PHONE_FRAME_BOOT_SCRIPT), "틀을 그릴지는 저장해 둔 표시로 바꾸지 않는다 — 화면마다 다른 폭이 생긴다");
  const files = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap((name) => { const path = `${dir}/${name}`; return statSync(new URL(`../${path}`, import.meta.url)).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []; });
  for (const file of [...files("app"), ...files("components"), ...files("lib")]) {
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/\btop!?\.location\.reload\(/.test(source), `${file}: 화면이 맨 위 창을 다시 불러와 틀을 벗는다 — 첫 로딩이 두 번 보인다`);
  }
}
for (const host of ["www.oneulstart.com", "localhost", "127.0.0.1", "today-startup-staging.example.workers.dev"]) {
  assert.equal(boot(fakeWindow({ url: `http://${host}/plan`, width: 1280 })).mode, "shell", `${host}: 우리 주소`);
}
assert.equal(boot(fakeWindow({ url: "https://oneulstart.com/", width: PHONE_FRAME_MIN_WIDTH })).mode, "shell", "경계 폭부터 틀");
assert.ok(PHONE_FRAME_WIDTH <= 430, "틀 안 폭은 휴대폰 폭(430px 이하)");
assert.ok(new RegExp(`#phone-shell iframe\\{[^}]*width:${PHONE_FRAME_WIDTH}px`).test(PHONE_FRAME_BOOT_SCRIPT), "iframe 폭이 틀 안 폭이다");
assert.ok(/overflow:hidden/.test(PHONE_FRAME_BOOT_SCRIPT), "틀 문서는 스크롤이 없다(가로 넘침 없음)");
assert.ok(/var\(--paper,#[0-9a-f]+\)/.test(PHONE_FRAME_BOOT_SCRIPT) && /var\(--line,#[0-9a-f]+\)/.test(PHONE_FRAME_BOOT_SCRIPT), "틀 색은 기존 변수(--paper · --line)를 쓴다");
assert.ok(/data-app-theme=dark/.test(PHONE_FRAME_BOOT_SCRIPT) && /prefers-color-scheme:dark/.test(PHONE_FRAME_BOOT_SCRIPT), "다크 모드 색이 있다");
{
  // 바깥 주소의 해시만 바뀌면(같은 문서 안 이동 — 주소창에 #showcase 를 붙이거나 같은 화면의 #링크) 브라우저는 다시 불러오지 않는다.
  // 틀 문서가 그 해시를 안쪽에 넘겨야 안쪽 화면이 바뀐다(2026-12-10 — 1440px 에서 /plan/explore → /plan/explore#showcase 가 그대로 '맡길 일' 이었다).
  const shell = fakeWindow({ url: "https://oneulstart.com/plan/explore", width: 1440 });
  const { frames } = boot(shell);
  const innerUrl = new URL("https://oneulstart.com/plan/explore");
  const replaced: string[] = [];
  frames[0].contentWindow = { location: {
    get pathname() { return innerUrl.pathname; }, get search() { return innerUrl.search; },
    get hash() { return innerUrl.hash; }, set hash(next: string) { innerUrl.hash = next; },
    replace(next: string) { replaced.push(next); },
  } };
  assert.ok(shell.listeners.hashchange?.length, "틀 문서가 바깥 해시 바뀜을 듣는다");
  shell.url.hash = "#showcase";
  shell.listeners.hashchange.forEach(fn => fn());
  assert.equal(innerUrl.hash, "#showcase", "바깥 해시가 바뀌면 안쪽 해시도 같은 값이 된다(같은 경로면 다시 불러오지 않고 해시만)");
  assert.deepEqual(replaced, [], "같은 경로 · 쿼리면 안쪽을 다시 불러오지 않는다");
  shell.listeners.hashchange.forEach(fn => fn());
  assert.equal(innerUrl.hash, "#showcase", "이미 같으면 그대로");
  // 안쪽이 다른 화면에 있을 때(바깥 주소가 아직 따라오기 전) — 바깥 주소 그대로 안쪽을 연다
  innerUrl.pathname = "/plan/talk"; innerUrl.hash = "";
  shell.url.hash = "#mine";
  shell.listeners.hashchange.forEach(fn => fn());
  assert.deepEqual(replaced, ["/plan/explore#mine"], "경로가 다르면 바깥 주소 그대로 안쪽을 연다");
}

// ── b) 휴대폰 폭 · 휴대폰 기기 · 우리 앱 — 틀도 iframe 도 없고 문서에 손대지 않는다 ──
for (const [name, options] of [
  ["PC 브라우저의 좁은 창(375px)", { width: 375 }], ["경계 바로 아래", { width: PHONE_FRAME_MIN_WIDTH - 1 }],
  ["아이폰(375px)", { width: 375, ua: IPHONE }], ["아이폰을 가로로(844px)", { width: 844, ua: IPHONE }], ["안드로이드 폰을 가로로", { width: 915, ua: ANDROID }],
  ["우리 앱(아이패드 폭)", { width: 1024, ua: APP }], ["우리 앱(Capacitor 다리)", { width: 1024, capacitor: true }],
] as Array<[string, { width: number; ua?: string; capacitor?: boolean }]>) {
  const fake = fakeWindow({ url: "https://oneulstart.com/plan", ...options });
  const { mode, frames } = boot(fake);
  assert.equal(mode, "off", `${name}: 틀 없음`);
  assert.equal(frames.length, 0, `${name}: iframe 없음`);
  assert.equal(fake.written.length, 0, `${name}: 문서를 건드리지 않는다`);
  assert.ok(!("data-phone-shell" in fake.root.attrs) && !("data-phone-frame" in fake.root.attrs) && fake.head.children.length === 0, `${name}: 틀 표식 · 덧붙인 스타일 없음`);
}
{
  // 좁은 창으로 열었다가 넓히면 다시 불러와 틀을 씌운다(PC 배치가 보이지 않게). 휴대폰은 돌려도 다시 부르지 않는다
  const narrow = fakeWindow({ url: "https://oneulstart.com/plan", width: 500 });
  boot(narrow);
  narrow.win.innerWidth = 1200;
  narrow.listeners.resize?.forEach(fn => fn());
  assert.deepEqual(narrow.replaced, ["reload"], "좁은 창을 넓히면 다시 불러온다");
  const phone = fakeWindow({ url: "https://oneulstart.com/plan", width: 390, ua: IPHONE });
  boot(phone);
  assert.ok(!phone.listeners.resize, "휴대폰은 폭이 바뀌어도 다시 부르지 않는다");
}

// ── c) 관리자 · API · 손님의 공개 홈페이지 · 남의 iframe 안 — 틀 없음 ──
for (const path of ["/admin", "/admin/homepage", "/admin/payments?x=1", "/api/health/persistence", "/launch/my-shop", "/dev/chat-ui", "/customer-site"]) {
  const fake = fakeWindow({ url: `https://oneulstart.com${path}`, width: 1440 });
  const { mode, frames } = boot(fake);
  assert.equal(mode, "off", `${path}: 틀 없음`);
  assert.ok(frames.length === 0 && fake.written.length === 0, `${path}: iframe 없음 · 문서 그대로`);
}
for (const path of ["/dev/talk-cards", "/dev/talk-cards?lock=1"]) assert.equal(boot(fakeWindow({ url: `https://oneulstart.com${path}`, width: 1440 })).mode, "shell", `${path}: 손님 대화 카드 · 잠긴 앱 화면의 확인 화면은 손님 화면처럼 틀 안에 뜬다`);
assert.equal(boot(fakeWindow({ url: "https://oneulstart.com/dev/talk-cards-old", width: 1440 })).mode, "off", "이름이 talk-cards 로 시작만 하는 다른 개발용 화면은 틀 없음");
assert.equal(boot(fakeWindow({ url: "https://oneulstart.com/administrator-guide", width: 1440 })).mode, "shell", "/admin 으로 시작만 하는 다른 주소는 손님 화면이다");
assert.equal(boot(fakeWindow({ url: "https://my-shop.co.kr/", width: 1440 })).mode, "off", "손님의 내 도메인 홈페이지에는 틀을 그리지 않는다");
{
  // 어드민 홈 편집기(/admin/homepage)가 홈을 iframe 으로 띄운다 — 그 안에서 또 틀을 그리지 않는다
  const admin = fakeWindow({ url: "https://oneulstart.com/admin/homepage", width: 1440 });
  const home = fakeWindow({ url: "https://oneulstart.com/?copyEdit=1", width: 1100, parent: admin });
  const { mode, frames } = boot(home);
  assert.equal(mode, "off", "남의 iframe 안에서는 틀을 그리지 않는다");
  assert.ok(frames.length === 0 && home.written.length === 0 && admin.states.length === 0, "남의 iframe 안: 문서도 바깥 주소도 그대로");
}

// ── 틀 안 화면 — 다시 틀을 그리지 않고(무한 중첩 금지), 바깥 주소창을 맞춘다 ──
{
  const shell = fakeWindow({ url: "https://oneulstart.com/", width: 1440, shellMarked: true });
  const inner = fakeWindow({ url: "https://oneulstart.com/", width: 428, name: PHONE_FRAME_NAME, parent: shell });
  const { mode, frames } = boot(inner);
  assert.equal(mode, "inner", "틀 안 화면");
  assert.ok(frames.length === 0 && inner.written.length === 0, "틀 안에서는 틀을 다시 그리지 않는다");
  // 휴대폰처럼 스크롤 막대가 자리를 차지하지 않는다(PC 스크롤 막대만큼 배치가 밀리지 않게)
  assert.equal(inner.root.attrs["data-phone-frame"], "1", "틀 안 표식");
  assert.ok(inner.head.children.some(el => el.tag === "style" && /scrollbar-width:none!important/.test(String(el.textContent)) && /::-webkit-scrollbar\{display:none!important\}/.test(String(el.textContent))), "틀 안에서는 스크롤 막대가 자리를 차지하지 않는다");
  // 안에서 화면이 바뀌면(앱 라우터의 pushState · replaceState) 바깥 주소가 같은 경로 · 쿼리 · 해시가 된다
  (inner.win.history as { pushState: (s: unknown, t: string, u: string) => void }).pushState(null, "", "/account?next=%2Fplan%2Fstudio%3Fnew%3D1");
  assert.equal(shell.url.pathname + shell.url.search, "/account?next=%2Fplan%2Fstudio%3Fnew%3D1", "pushState 뒤 바깥 주소가 따라온다");
  assert.ok(shell.states.every(line => line.startsWith("replace:")), "바깥은 기록을 늘리지 않고 주소만 맞춘다(뒤로 가기는 브라우저가 안쪽 기록으로 한다)");
  (inner.win.history as { replaceState: (s: unknown, t: string, u: string) => void }).replaceState(null, "", "/plan/studio?planId=p9#sec");
  assert.equal(shell.url.pathname + shell.url.search + shell.url.hash, "/plan/studio?planId=p9#sec", "replaceState · 해시도 따라온다");
  assert.ok(!/__frame|[?&]frame=/.test(shell.url.href), "바깥 주소에 '틀 안' 표시가 없다");
  // 뒤로 가기(popstate) · 뒤로 가기 저장소에서 되살아남(pageshow)
  inner.url.pathname = "/plan"; inner.url.search = ""; inner.url.hash = "";
  inner.listeners.popstate?.forEach(fn => fn());
  assert.equal(shell.url.pathname + shell.url.search + shell.url.hash, "/plan", "뒤로 가기 뒤에도 바깥 주소가 맞는다");
  assert.ok(inner.listeners.pageshow?.length && inner.listeners.hashchange?.length, "pageshow · hashchange 에서도 맞춘다");
  assert.equal(shell.document.title, "화면 제목", "탭 제목도 안쪽을 따른다");
  // 테마(로그인 뒤 다크)도 바깥 틀에 알린다
  inner.root.attrs["data-app-theme"] = "dark";
  inner.listeners.load?.forEach(fn => fn());
  assert.equal(shell.root.attrs["data-app-theme"], "dark", "다크 모드를 바깥 틀에 알린다");
}
{
  // 늘 밝은 화면(약관 문서 · 계좌이체 안내 · 계정 삭제 안내 — 테마 표식을 붙이지 않는다)은 바깥 틀에 '밝은 화면'이라고 알린다.
  // 알리지 않으면 바깥 바탕이 기기의 어두운 모드를 따라가 앱 화면(기본 라이트)과 달랐다(사장님 2026-12-17 남은 화면 맞추기 — 값 lib/look/leftover-look.json).
  const LOOK = JSON.parse(read("lib/look/leftover-look.json")) as { shell: { light: string[]; untouched: string[] } };
  for (const path of LOOK.shell.light) {
    const top = fakeWindow({ url: `https://oneulstart.com${path}`, width: 1440 });
    assert.equal(boot(top).mode, "shell", `${path}: 틀을 그린다`);
    assert.equal(top.root.attrs["data-app-theme"], "light", `${path}: 틀 문서가 뜨자마자 밝은 바깥 바탕`);
    const shell = fakeWindow({ url: `https://oneulstart.com${path}`, width: 1440, shellMarked: true });
    const inner = fakeWindow({ url: `https://oneulstart.com${path}`, width: 428, name: PHONE_FRAME_NAME, parent: shell });
    inner.root.attrs["data-app-theme"] = "dark"; // 앱 화면에서 넘어와 표식이 남아 있어도 이 화면은 흰 화면이다
    boot(inner);
    assert.equal(shell.root.attrs["data-app-theme"], "light", `${path}: 안쪽 화면이 바깥 틀에 밝은 화면이라고 알린다`);
    // 다른 화면으로 넘어가면 그 화면의 값으로 돌아간다(표식이 없는 첫 화면이면 표식을 걷는다)
    delete inner.root.attrs["data-app-theme"];
    (inner.win.history as { pushState: (s: unknown, t: string, u: string) => void }).pushState(null, "", "/");
    assert.ok(!("data-app-theme" in shell.root.attrs), `${path} → /: 첫 화면은 예전 그대로(표식 없음)`);
  }
  for (const path of LOOK.shell.untouched) {
    const top = fakeWindow({ url: `https://oneulstart.com${path}`, width: 1440 });
    boot(top);
    assert.ok(!("data-app-theme" in top.root.attrs), `${path}: 틀 문서는 테마를 정하지 않는다(예전 그대로)`);
    const shell = fakeWindow({ url: `https://oneulstart.com${path}`, width: 1440, shellMarked: true });
    boot(fakeWindow({ url: `https://oneulstart.com${path}`, width: 428, name: PHONE_FRAME_NAME, parent: shell }));
    assert.ok(!("data-app-theme" in shell.root.attrs), `${path}: 표식이 없는 화면은 바깥 틀도 그대로`);
  }
}
{
  // 새로 불러온 안쪽 문서(전체 이동)는 뜨자마자 바깥 주소를 맞춘다
  const shell = fakeWindow({ url: "https://oneulstart.com/", width: 1440, shellMarked: true });
  boot(fakeWindow({ url: "https://oneulstart.com/plan/pay/result?orderId=o1", width: 428, name: PHONE_FRAME_NAME, parent: shell }));
  assert.equal(shell.url.pathname + shell.url.search, "/plan/pay/result?orderId=o1", "안쪽이 새 문서로 바뀌어도 바깥 주소가 맞는다");
}
{
  // 틀 안에서 관리자 · 공개 홈페이지로 가면 틀을 깨고 맨 위에서 연다
  for (const path of ["/admin", "/launch/my-shop"]) {
    const shell = fakeWindow({ url: "https://oneulstart.com/plan", width: 1440, shellMarked: true });
    const inner = fakeWindow({ url: `https://oneulstart.com${path}`, width: 428, name: PHONE_FRAME_NAME, parent: shell });
    assert.equal(boot(inner).mode, "off", `${path}: 틀 안에 두지 않는다`);
    assert.deepEqual(shell.replaced, [`https://oneulstart.com${path}`], `${path}: 맨 위 창에서 연다`);
  }
}

// ── e) 틀 안의 링크 · 폼 — 바깥으로 나가는 것은 맨 위 창에서 ──
{
  const shell = fakeWindow({ url: "https://oneulstart.com/plan", width: 1440, shellMarked: true });
  const inner = fakeWindow({ url: "https://oneulstart.com/plan", width: 428, name: PHONE_FRAME_NAME, parent: shell });
  boot(inner);
  const click = (href: string, attrs: Record<string, string> = {}) => { const a = element("a"); a.attrs = { href, ...attrs }; inner.document.listeners.click.forEach(fn => fn({ target: { closest: () => a } })); return a.attrs.target ?? null; };
  assert.equal(click("https://www.hometax.go.kr/"), "_top", "바깥 사이트 링크는 맨 위 창에서");
  assert.equal(click("https://kauth.kakao.com/oauth/authorize?x=1"), "_top", "카카오 로그인 주소");
  assert.equal(click("/api/auth/kakao?next=%2Fplan"), "_top", "바깥 로그인으로 넘기는 우리 주소");
  assert.equal(click("/admin"), "_top", "관리자");
  assert.equal(click("/launch/my-shop"), "_top", "공개 홈페이지");
  assert.equal(click("/plan/studio?planId=p1"), null, "우리 손님 화면은 틀 안에서");
  assert.equal(click("/terms"), null, "약관은 틀 안에서");
  assert.equal(click("https://example.com/", { target: "_blank" }), "_blank", "새 창 링크는 그대로");
  assert.equal(click("https://example.com/file.pdf", { download: "" }), null, "내려받기 링크는 그대로");
  assert.equal(click("tel:01012345678"), null, "전화 · 메일 링크는 그대로");
  const submit = (action: string) => { const form = element("form"); form.attrs = { action }; inner.document.listeners.submit.forEach(fn => fn({ target: form })); return form.attrs.target ?? null; };
  assert.equal(submit("https://pay.example.com/start"), "_top", "바깥으로 보내는 폼은 맨 위 창에서");
  assert.equal(submit("/api/plan/chat"), null, "우리 폼은 그대로");
}

// ── e) 코드 — 바깥 로그인 · 결제창은 맨 위 창(phoneFrameHost · leavePhoneFrame)을 쓴다 ──
const sources: Array<[string, string]> = [];
(function walk(dir: string) {
  for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) {
    const path = `${dir}/${name}`;
    if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) walk(path);
    else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) sources.push([path, read(path)]);
  }
})("app");
for (const dir of ["components", "lib"]) (function walk(dir: string) {
  for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) {
    const path = `${dir}/${name}`;
    if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) walk(path);
    else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) sources.push([path, read(path)]);
  }
})(dir);
{
  const layout = read("app/layout.tsx");
  assert.ok(/<head>\s*<script dangerouslySetInnerHTML=\{\{ __html: PHONE_FRAME_BOOT_SCRIPT \}\} \/>/.test(layout), "맨 위 레이아웃이 <head> 맨 앞에서 틀 스크립트를 돌린다(모든 손님 화면)");
  // 바깥 로그인(카카오)으로 넘기는 이동 — 화면 코드 어디서든 leavePhoneFrame 으로만
  for (const [path, source] of sources) {
    if (path.startsWith("app/api/") || path === "lib/client/phone-frame.ts") continue;
    for (const line of source.split("\n")) {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
      if (/location\.(assign|replace)\(\s*[`"']\/api\/auth\/|location\.href\s*=\s*[`"']\/api\/auth\//.test(line)) assert.fail(`${path}: 바깥 로그인으로 넘기는 이동은 leavePhoneFrame 을 쓴다 — ${line.trim().slice(0, 100)}`);
      if (/location\.(assign|replace)\(\s*[`"']https?:\/\/|location\.href\s*=\s*[`"']https?:\/\//.test(line)) assert.fail(`${path}: 바깥 주소로 가는 이동은 leavePhoneFrame 을 쓴다 — ${line.trim().slice(0, 100)}`);
      // 결제창(나이스페이)은 맨 위 창의 것을 부른다 — 틀 안(430px)에 결제창이 갇히지 않게
      if (/window\.AUTHNICE/.test(line)) assert.fail(`${path}: 결제창은 phoneFrameHost().AUTHNICE 로 부른다 — ${line.trim().slice(0, 100)}`);
      // 화면에서 직접 부르는 Supabase 바깥 로그인은 브라우저를 스스로 옮긴다(틀 안에서 열린다) — 서버 길(/api/auth/…)만 쓴다
      if (/signInWithOAuth\(/.test(line)) assert.fail(`${path}: 화면에서 signInWithOAuth 를 직접 부르지 않는다(서버 길 + leavePhoneFrame)`);
    }
  }
  const auth = read("components/account-auth-form.tsx");
  assert.ok(/leavePhoneFrame\(`\/api\/auth\/kakao/.test(auth), "카카오 로그인은 맨 위 창에서 이동한다");
  const kakaoRoute = read("app/api/auth/kakao/route.ts");
  assert.ok(/skipBrowserRedirect: true/.test(kakaoRoute), "서버의 카카오 길은 주소만 만들고 브라우저를 옮기지 않는다");
  const sdk = read("lib/payments/nicepay-sdk.ts"), checkout = read("app/plan/pay/PlanCheckout.tsx");
  assert.ok(/phoneFrameHost\(\)/.test(sdk) && !/\bdocument\.(scripts|head|createElement)/.test(sdk), "결제 SDK 는 맨 위 창의 문서에 싣는다");
  assert.ok(/phoneFrameHost\(\)\.AUTHNICE/.test(checkout) || /host\.AUTHNICE\.requestPay/.test(checkout), "결제창은 맨 위 창에서 연다");
  assert.ok(/returnUrl: `\$\{window\.location\.origin\}\/api\/payments\/plan\/return`/.test(checkout), "결제 뒤 돌아오는 주소는 그대로다(결제 로직은 바꾸지 않는다)");
}

// ── d) 다른 출처의 iframe 삽입은 계속 막는다 — 같은 출처만 ──
{
  const middleware = read("middleware.ts");
  assert.ok(/response\.headers\.set\("X-Frame-Options", "SAMEORIGIN"\)/.test(middleware), "X-Frame-Options: SAMEORIGIN");
  assert.ok(/response\.headers\.set\("Content-Security-Policy", "frame-ancestors 'self'"\)/.test(middleware), "CSP frame-ancestors 'self' 만");
  assert.equal(middleware.split(`"frame-ancestors`).length, 2, "frame-ancestors 는 한 곳에서만 정한다");
  assert.ok(!/frame-ancestors[^"\n]*(\*|https?:)/.test(middleware.replace(/\/\*[\s\S]*?\*\//g, "")), "다른 출처를 허용하지 않는다");
  // 미들웨어가 돌려주는 모든 답에 보안 헤더가 붙는다
  const body = middleware.slice(middleware.indexOf("export async function middleware"), middleware.indexOf("export const config"));
  const returns = body.split("\n").filter(line => /\breturn\b/.test(line) && !/^\s*\/\//.test(line));
  for (const line of returns) assert.ok(/return withSecurityHeaders\(/.test(line), `미들웨어의 모든 답에 보안 헤더 — ${line.trim().slice(0, 80)}`);
  assert.ok(/matcher: \["\/\(\(\?!_next\/static\|_next\/image\|favicon\.ico\|fonts\/\|icon\.svg\|robots\.txt\|sitemap\.xml\)\.\*\)"\]/.test(middleware), "미들웨어는 모든 화면 · API 에 돈다");
  // 다른 설정 파일이 헤더를 풀지 않는다
  for (const path of ["next.config.ts", "public/_headers", "wrangler.jsonc", "open-next.config.ts", "cloudflare-worker.ts"]) {
    assert.ok(!/frame-ancestors|X-Frame-Options|ALLOWALL/i.test(read(path)), `${path}: 프레임 헤더를 따로 정하지 않는다(미들웨어 한 곳)`);
  }
}

console.log("phone-frame: 틀 판별 · 주소 맞추기 · 맨 위 이동 · 프레임 헤더 규칙 통과");
