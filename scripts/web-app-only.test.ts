import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  APP_STORE_URL, DOWNLOAD_PATH, PLAY_STORE_ENV, WEB_APP_ONLY_BLOCKED, WEB_APP_ONLY_ENV, WEB_APP_ONLY_OPEN,
  deviceOf, playStoreUrl, startDoor, storeFor, webAppOnlyBlocks,
} from "../lib/landing/app-download";

/*
 * '웹은 앱으로만'(WEB_APP_ONLY) · 앱 내려받기 — PR 마다 지키는 것.
 *   1) 기본 꺼짐: 환경값이 없으면 어떤 주소도 막지 않는다. 배포 설정(wrangler.jsonc)에 켜 두지 않는다.
 *   2) 열어 두는 길은 켜져 있어도 절대 막히지 않는다 — 결제 결과 · 환불 · 약관 · 개인정보 · 계정 삭제 · 산 계획서 · 관리자 · API · 앱 안.
 *   3) 모든 화면(app/**\/page.tsx)은 막는 표나 여는 표 어느 한쪽에 들어 있다 — 새 화면이 생기면 고르기 전에는 통과하지 않는다.
 *   4) 미들웨어가 이 판단을 쓰고, 막힌 요청 · 로그인한 사람의 첫 화면이 /plan ↔ / 로 맴돌지 않는다.
 *   5) 가게 주소: App Store 는 고정 주소, Play 는 play.google.com 주소가 환경값에 있을 때만 · 기기별 가게.
 *   6) 시작 단추는 누른 기기에서 실제로 시작되는 곳으로 간다 — 앱을 설치할 수 있는 기기는 그 기기 가게, 앱이 없는 기기(PC · Play 등록 전 안드로이드)는 웹 대화.
 *      안드로이드 손님을 App Store 로 보내지 않는다. 웹이 닫혀 있으면(WEB_APP_ONLY) 어느 기기든 가게로.
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ON = { [WEB_APP_ONLY_ENV]: "1" };
const WEB = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const APP = `${IPHONE} OneulstartApp`;
const blocks = (pathname: string, extra: { search?: string; userAgent?: string; admin?: boolean; env?: Record<string, string> } = {}) =>
  webAppOnlyBlocks({ pathname, userAgent: WEB, env: ON, ...extra });

/* app/**\/page.tsx → 주소 꼴(/plan/agent/[id]) */
function pages(dir = "app", base = ""): string[] {
  const root = new URL(`../${dir}`, import.meta.url).pathname;
  const out: string[] = [];
  for (const name of readdirSync(root)) {
    const full = join(root, name);
    if (statSync(full).isDirectory()) { if (!name.startsWith("_") && !name.startsWith("(")) out.push(...pages(`${dir}/${name}`, `${base}/${name}`)); }
    else if (name === "page.tsx") out.push(base || "/");
  }
  return out;
}
const sample = (route: string) => route.replace(/\[[^\]]+\]/g, "x1");

rule("1) 기본 꺼짐 — 환경값이 없으면 막는 표의 주소도 막지 않는다", () => {
  for (const row of WEB_APP_ONLY_BLOCKED) assert.equal(webAppOnlyBlocks({ pathname: sample(row.path), userAgent: WEB, env: {} }), false, row.path);
  assert.equal(webAppOnlyBlocks({ pathname: "/plan/studio", userAgent: WEB, env: { [WEB_APP_ONLY_ENV]: "0" } }), false);
  assert.ok(!read("wrangler.jsonc").includes(WEB_APP_ONLY_ENV), "wrangler.jsonc 에 WEB_APP_ONLY 를 켜 두지 않는다(사장님이 미리보기 뒤 켠다)");
});

rule("2) 켜져 있으면 막는 표의 주소는 웹 브라우저에서 첫 화면으로", () => {
  for (const row of WEB_APP_ONLY_BLOCKED) assert.equal(blocks(sample(row.path)), true, row.path);
  for (const path of ["/plan/agent/abc", "/plan/agent/connections", "/plan/my/apps", "/plan/my/alerts", "/plan/studio/", "/plan/chat?tab=x"]) assert.equal(blocks(path.split("?")[0]), true, path);
});

rule("2) 열어 두는 길은 켜져 있어도 막히지 않는다(하위 주소 포함)", () => {
  for (const row of WEB_APP_ONLY_OPEN) assert.equal(blocks(sample(row.path)), false, row.path);
  for (const path of ["/plan/pay/result", "/api/plan/refund", "/api/auth/delete", "/api/payments/nicepay/return", "/admin/refunds", "/plan/settings/security", "/plan/my/privacy", "/plan/document", "/launch/abc", "/download", "/home/app-download-qr.png", "/samples/sample_coffee.pdf"]) {
    assert.equal(blocks(path), false, path);
  }
});

rule("2) 앱 안 · 관리자 로그인 · 예시 보기 · 메일에서 돌아온 로그인 주소는 막지 않는다", () => {
  for (const row of WEB_APP_ONLY_BLOCKED) {
    assert.equal(blocks(sample(row.path), { userAgent: APP }), false, `앱 안 ${row.path}`);
    assert.equal(blocks(sample(row.path), { admin: true }), false, `관리자 ${row.path}`);
  }
  assert.equal(blocks("/plan/homepage", { search: "?planId=sample_coffee" }), false);
  assert.equal(blocks("/plan/studio", { search: "?planId=sample_coffee&tab=operations" }), false);
  assert.equal(blocks("/plan/homepage", { search: "?planId=abc" }), true);
  assert.equal(blocks("/account", { search: "?mode=reset&token=x" }), false);
  assert.equal(blocks("/account"), true);
});

rule("3) 모든 화면이 막는 표 · 여는 표 어느 한쪽에 있다", () => {
  const listed = [...WEB_APP_ONLY_BLOCKED, ...WEB_APP_ONLY_OPEN].map(row => row.path);
  const covered = (route: string) => listed.some(path => path === "/" ? route === "/" : route === path || route.startsWith(`${path}/`));
  const missing = pages().filter(route => !covered(route));
  assert.deepEqual(missing, [], `표에 없는 화면: ${missing.join(", ")} — lib/landing/app-download.ts 에서 막을지 열지 고른다`);
});

rule("4) 미들웨어 — 막힌 요청은 첫 화면으로, 로그인한 사람의 첫 화면 → /plan 은 스위치가 켜지면 웹에서 멈춘다", () => {
  const mw = read("middleware.ts");
  assert.match(mw, /import \{[^}]*webAppOnlyBlocks[^}]*\} from "\.\/lib\/landing\/app-download"/);
  const gate = mw.indexOf("webAppOnlyBlocks({");
  const signedIn = mw.indexOf('request.cookies.has("venture_refresh")');
  assert.ok(gate > 0 && signedIn > 0 && gate < signedIn, "막는 판단이 '로그인한 사람은 /plan' 보다 앞에 있어야 한다");
  assert.match(mw.slice(signedIn - 300, signedIn), /webStaysHome = webAppOnlyEnabled\(\)[\s\S]*!webStaysHome/, "스위치가 켜져 있으면 웹의 '/ → /plan' 을 건너뛰어야 맴돌지 않는다");
  assert.match(mw.slice(gate - 600, gate + 400), /NextResponse\.redirect\(new URL\("\/", request\.url\)\)/);
  // 한 번에 첫 화면으로(예전 주소 → 작업실 → 첫 화면 두 번 돌지 않게), 산 계획서(/plan/document?planId=…)는 작업실(막힘)로 보내지 않고 그대로 연다
  assert.ok(gate < mw.indexOf("if (STUDIO_REDIRECT && "), "막는 판단이 작업실 보내기보다 앞에 있어야 한다");
  assert.match(mw, /if \(STUDIO_REDIRECT && !pathname\.startsWith\("\/api\/"\) && !webKeepsDocument\)/, "웹은 앱으로만이면 웹의 산 계획서 보기를 작업실로 보내지 않는다");
  assert.match(mw, /const webKeepsDocument = webAppOnlyEnabled\(\) && pathname === "\/plan\/document" && !isAppRequest\(/);
  assert.match(mw, /classic\.searchParams\.set\("classic", "1"\)/, "화면 쪽 StudioRedirect 도 건너뛰게 ?classic=1");
  const page = read("app/page.tsx");
  assert.match(page, /webAppOnlyEnabled\(\)/, "스위치가 켜지면 첫 화면은 앱 내려받기 화면");
  assert.match(page, /isAppRequest\(/, "앱 안 첫 화면은 그대로(앱이 내려받기 화면을 보면 안 된다)");
});

rule("5) 가게 주소 — App Store 고정, Play 는 환경값(play.google.com)만, 기기별 가게", () => {
  assert.equal(APP_STORE_URL, "https://apps.apple.com/kr/app/id6822605650");
  assert.equal(playStoreUrl({}), null);
  assert.equal(playStoreUrl({ [PLAY_STORE_ENV]: "https://example.com/x" }), null);
  const play = "https://play.google.com/store/apps/details?id=com.oneulstart.app";
  assert.equal(playStoreUrl({ [PLAY_STORE_ENV]: play }), play);
  assert.equal(deviceOf(IPHONE), "ios"); assert.equal(deviceOf(ANDROID), "android"); assert.equal(deviceOf(WEB), "desktop");
  assert.equal(storeFor("ios", play), APP_STORE_URL);
  assert.equal(storeFor("android", play), play);
  assert.equal(storeFor("android", null), APP_STORE_URL);
  const route = read("app/download/route.ts");
  assert.match(route, /deviceOf\(/); assert.match(route, /storeFor\(/);
  assert.equal(DOWNLOAD_PATH, "/download");
});

rule("6) 시작 단추 — 누른 기기에서 실제로 시작되는 곳으로(앱이 없는 기기는 웹 대화)", () => {
  const play = "https://play.google.com/store/apps/details?id=com.oneulstart.app";
  assert.deepEqual(startDoor("desktop", null, true), { kind: "web", href: "/plan/talk", label: "시작하기" }, "PC 는 휴대폰을 꺼내지 않고 바로 시작한다");
  assert.deepEqual(startDoor("desktop", play, true).kind, "web");
  assert.deepEqual(startDoor("android", null, true), { kind: "web", href: "/plan/talk", label: "시작하기" }, "안드로이드 앱이 스토어에 없으면 웹에서 시작한다");
  assert.deepEqual(startDoor("android", play, true), { kind: "store", href: play, label: "앱 다운로드" });
  assert.deepEqual(startDoor("ios", null, true), { kind: "store", href: APP_STORE_URL, label: "앱 다운로드" });
  for (const device of ["ios", "android", "desktop"] as const) for (const store of [null, play]) for (const open of [true, false]) {
    const door = startDoor(device, store, open);
    if (!open) assert.equal(door.kind, "store", `${device}: 웹이 닫혀 있으면 가게로`);
    if (door.kind === "web") assert.equal(webAppOnlyBlocks({ pathname: door.href, userAgent: WEB, env: {} }), false, "막힌 화면으로 보내지 않는다");
    if (open && device === "android") assert.notEqual(door.href, APP_STORE_URL, "안드로이드 손님을 App Store 로 보내지 않는다");
  }
  const site = read("components/intro-site/intro-site.tsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  assert.match(site, /startDoor\(device, play, webOpen\)/, "소개 화면이 이 판단 하나를 쓴다");
  assert.equal(site.match(/<StartButton /g)?.length, 4, "시작 단추 넷(머리줄 · 첫 화면 · 소개 · 마지막)이 같은 부품이다");
  assert.ok(!/href=\{storeHref\}/.test(site), "'무료로 시작' 자리가 가게 주소를 따로 고르지 않는다");
  assert.match(read("app/page.tsx"), /webOpen: !webAppOnlyEnabled\(\)/, "웹이 열려 있는지 서버가 넘긴다");
});

if (failures.length) { console.log(`\n${failures.length}개 규칙 위반`); process.exitCode = 1; }
else console.log("\n웹은 앱으로만 · 앱 내려받기 규칙 모두 통과");
