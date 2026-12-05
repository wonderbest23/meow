import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * 규칙: 웹 화면은 앱 부품(OneulPush · OneulVault)을 '앱이 받아 주는 곳'에서만 부른다 — 거절될 호출을 하지 않는다.
 * 까닭(2026-12-05 #602): 앱 부품은 부른 화면이 우리 사이트(https://oneulstart.com · www · 개발 빌드 localhost)가 아니면 not_allowed 로 거절한다
 * (OneulPushPlugin.swift · OneulVaultPlugin.swift · OneulLinks.kt 의 isTrustedCaller). 그런데 웹은 출처를 보지 않고 앱을 열 때마다 불렀다.
 * 거절된 호출은 Capacitor 다리가 console.error 로 남기고, 개발 서버(앱 자동 시험 · 127.0.0.1)에서는 그 오류 알림(Next 개발 표시 포털)이
 * 375 화면의 아래 탭 '둘러보기' 위에 떠 첫 탭을 가로챘다 — 앱 자동 시험 375 의 08 단계가 3번 모두 실패.
 * 그래서: ① 웹의 허용 목록 = 앱(아이폰 · 안드로이드)의 허용 목록(한 곳에서 비교) ② 그 밖의 출처에서는 부품을 한 번도 부르지 않는다
 * ③ OneulPush · OneulVault 를 이름으로 부르는 웹 파일은 문(lib/native-caller.ts)을 거친다.
 */

const read = (path: string) => readFileSync(path, "utf8");

async function main() {
// ① 웹 허용 목록 = 앱 허용 목록
const gate = await import("../lib/native-caller").catch(() => null);
assert.ok(gate, "lib/native-caller.ts(앱 부품을 불러도 되는 출처 문)가 있어야 해요");
const { TRUSTED_CALLER_HOSTS, DEV_CALLER_HOSTS, trustedNativeCaller } = gate;
const swift = read("mobile/ios/App/App/OneulPushPlugin.swift");
const kotlin = read("mobile/android/app/src/main/java/com/oneulstart/app/push/OneulLinks.kt");
const hostsIn = (source: string, fn: string) => {
  const body = source.slice(source.indexOf(fn), source.indexOf(fn) + 700);
  return [...body.matchAll(/host == "([a-z0-9.-]+)"/g)].map((m) => m[1]);
};
for (const [name, source] of [["아이폰", swift], ["안드로이드", kotlin]] as const) {
  const hosts = hostsIn(source, "isTrustedCaller");
  assert.deepEqual([...new Set(hosts)].sort(), [...TRUSTED_CALLER_HOSTS, ...DEV_CALLER_HOSTS].sort(), `${name} 앱의 허용 출처와 웹의 허용 출처가 같아야 해요`);
}
assert.equal(trustedNativeCaller(new URL("https://oneulstart.com/plan/talk")), true);
assert.equal(trustedNativeCaller(new URL("https://www.oneulstart.com/plan")), true);
assert.equal(trustedNativeCaller(new URL("http://localhost:3000/plan")), true, "개발 빌드 앱은 localhost 를 받아 준다");
for (const bad of ["http://127.0.0.1:60481/plan/talk", "http://oneulstart.com/plan", "https://evil.example/plan", "https://oneulstart.com.evil.example/"]) {
  assert.equal(trustedNativeCaller(new URL(bad)), false, `${bad} 에서는 앱 부품을 부르지 않는다`);
}

// ② 앱이 거절할 출처(앱 자동 시험의 127.0.0.1)에서는 부품 호출 0 · 서버 요청 0
type Calls = string[];
function fakeApp(href: string, calls: Calls) {
  const methods = ["registration", "requestPermission", "setAccount", "activityTokens", "reconcile", "clear", "addListener", "state", "grant"];
  const fake = (name: string) => Object.fromEntries(methods.map((m) => [m, async () => { calls.push(`${name}.${m}`); throw new Error("not_allowed"); }]));
  const plugins: Record<string, unknown> = { OneulPush: fake("OneulPush"), OneulVault: fake("OneulVault") };
  const memory = new Map<string, string>();
  Object.assign(globalThis, {
    window: { location: new URL(href), Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: plugins, registerPlugin: (n: string) => plugins[n] } },
    localStorage: { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) },
    fetch: async (url: string) => { calls.push(`fetch ${url}`); return new Response("{}", { status: 404 }); },
  });
}
const push = await import("../lib/native-push");
const untrusted: Calls = [];
fakeApp("http://127.0.0.1:60481/plan/talk", untrusted);
await push.syncAppPush();
await push.enableAppPush(); // #632 에서 askPushAfterWork → 알림 묻기 화면의 [허용하기](enableAppPush)
await push.clearAppPush();
await push.renewPhoneVault();
push.onActivityToken(() => undefined)();
assert.deepEqual(untrusted, [], `앱이 거절할 출처에서 부품 · 서버를 부르면 안 돼요: ${untrusted.join(", ")}`);

const trusted: Calls = [];
fakeApp("https://oneulstart.com/plan/talk", trusted);
await push.syncAppPush();
assert.ok(trusted.includes("OneulPush.registration"), "우리 사이트에서는 그대로 기기 등록을 한다");

// ③ OneulPush · OneulVault 를 이름으로 부르는 웹 파일은 문을 거친다
const files: string[] = [];
const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.(ts|tsx)$/.test(name)) files.push(path); } };
for (const dir of ["app", "components", "lib"]) walk(dir);
for (const file of files) {
  const source = read(file);
  if (!/["'](OneulPush|OneulVault)["']/.test(source)) continue;
  assert.match(source, /trustedNativeCaller\(/, `${file} 이 앱 부품을 이름으로 부르면 trustedNativeCaller 문을 거쳐야 해요`);
}

console.log("native-caller-gate: 앱 부품은 앱이 받아 주는 출처에서만 부른다 — 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
