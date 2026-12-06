import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { middleware } from "../middleware";
import { AUTH_REFRESH_COOKIE } from "../lib/identity-tokens";
import { APP_FIRST_PATHS, signedInFirstScreen, TALK_HOME } from "../lib/talk/entry";
import { talkGate, talkOpenToEveryone, type TalkIdentity } from "../lib/talk/gate";

/*
 * 첫 화면은 한 걸음에 — 2026-12-06 22:44 배포 직후 앱을 새로 띄우면 로고 뒤 약 20초 동안 빈 회색 화면이 보였다.
 * 잰 값: 로그인 없이 curl /plan/talk 는 식은 서버에서 7~11.5초 · 데워진 뒤 0.3~0.8초(콜드 스타트), / 는 0.3~0.8초.
 * 로그인한 앱의 길은 / → 307 /plan → 빈 /plan 화면(PlanHome 이 null) → 화면이 로그인 확인 · /api/talk/status 를 차례로 묻고 → /plan/talk 로 다시 옮겼다.
 * 걸음마다 식은 서버를 한 번씩 밟아 수 초씩 들고, 그동안 앱은 덮개가 걷힌 뒤(12초 상한) 아무것도 그려지지 않은 웹뷰(회색)를 보였다.
 * 일반 규칙:
 *   1) 쿠키와 스위치만으로 갈 곳을 알 수 있으면, 서버(미들웨어)가 그리기 전에 한 번의 307 로 최종 화면에 보낸다 — 화면이 묻고 다시 옮기는 걸음이 없다
 *   2) 스위치만 보는 판단(talkOpenToEveryone)은 대화의 문(talkGate)과 모든 스위치 조합에서 같다(어긋나면 고리 · 없는 화면)
 *   3) 화면이 갈 곳을 정하는 동안 빈 화면(null)을 그리지 않는다 — 불러오는 모양
 *   4) 대화 화면의 서버 길은 그리기 전에 바깥 호출 하나(로그인 확인 문)만 기다리고, 들어가는 동안 그릴 틀(loading)이 있다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const uncomment = (source: string) => source.replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");

const APP_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 OneulstartApp";
const WEB_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const SWITCHES = ["TALK_ENABLED", "TALK_OPEN_TO_ALL", "OPEN_ALL_TO_SIGNED_IN", "WEB_APP_ONLY", "SYNTHETIC_AUTH"] as const;
type Env = Partial<Record<(typeof SWITCHES)[number], string>>;
const CUSTOMER: TalkIdentity = { userId: "user-c", email: "someone@example.com", ownerHash: "hash-c" };

async function withEnv<T>(env: Env, body: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(SWITCHES.map((name) => [name, process.env[name]]));
  for (const name of SWITCHES) { if (env[name] === undefined) delete process.env[name]; else process.env[name] = env[name]; }
  try { return await body(); }
  finally { for (const name of SWITCHES) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; } }
}

/** 미들웨어만 따라간다(화면은 그리지 않는다) — 307 을 몇 번 거쳐 어느 주소에서 그리기 시작하는가 */
async function serverWalk(start: string, opts: { ua: string; signedIn: boolean }): Promise<{ path: string; hops: number; trail: string[] }> {
  let url = new URL(start, "https://oneulstart.com");
  const trail = [url.pathname + url.search];
  for (let hops = 0; hops < 5; hops++) {
    const headers = new Headers({ "user-agent": opts.ua, host: "oneulstart.com" });
    if (opts.signedIn) headers.set("cookie", `${AUTH_REFRESH_COOKIE}=r`);
    const response = await middleware(new NextRequest(url, { headers }));
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (!location) return { path: url.pathname + url.search, hops, trail };
    url = new URL(location, url);
    trail.push(url.pathname + url.search);
  }
  throw new Error(`${start}: 다섯 번 넘게 보낸다(${trail.join(" → ")})`);
}

const ENVS: Env[] = [];
for (const talk of [undefined, "1"]) for (const openTalk of [undefined, "1"]) for (const openAll of [undefined, "0"]) ENVS.push({ TALK_ENABLED: talk, TALK_OPEN_TO_ALL: openTalk, OPEN_ALL_TO_SIGNED_IN: openAll });

async function main() {
  await rule("2) 스위치만 보는 판단 = 대화의 문 — 모든 스위치 조합에서 로그인한 손님이 문을 지나는지와 같다", () => {
    for (const env of ENVS) {
      const gate = talkGate(CUSTOMER, { env, isOperator: () => false });
      assert.equal(talkOpenToEveryone(env), gate.ok, `${JSON.stringify(env)}: 스위치 판단(${talkOpenToEveryone(env)}) ≠ 문(${gate.ok})`);
    }
    assert.equal(signedInFirstScreen({ signedIn: true, openToEveryone: true, pathname: "/plan", search: "?view=all" }), null, "주소 뒤 ?… 는 그대로(내 사업 전체 보기)");
    assert.equal(signedInFirstScreen({ signedIn: true, openToEveryone: true, pathname: "/plan/", search: "" }), TALK_HOME);
    assert.equal(signedInFirstScreen({ signedIn: false, openToEveryone: true, pathname: "/plan", search: "" }), null, "로그인 전은 다른 규칙(appSignedOutHome)");
    for (const pathname of ["/plan/talk", "/plan/explore", "/account", "/planx"]) assert.equal(signedInFirstScreen({ signedIn: true, openToEveryone: true, pathname, search: "" }), null, `${pathname} 는 보내지 않는다(대화 화면은 어디로도 보내지 않아 고리가 없다)`);
  });

  await rule("1) 갈 곳을 쿠키 · 스위치로 알면 서버가 한 번의 307 로 최종 화면에 — 앱 · 웹 × 로그인 × 스위치 × 첫 주소 모든 칸", async () => {
    let cells = 0;
    for (const env of ENVS) for (const ua of [APP_UA, WEB_UA]) for (const signedIn of [false, true]) for (const start of APP_FIRST_PATHS) {
      const label = `${JSON.stringify(env)} ${ua === APP_UA ? "앱" : "웹"} ${signedIn ? "로그인" : "로그인 전"} ${start}`;
      const walk = await withEnv(env, () => serverWalk(start, { ua, signedIn }));
      cells++;
      const open = talkOpenToEveryone(env);
      const talkOn = env.TALK_ENABLED === "1";
      // 화면이 다시 옮겨야 하는 곳(/plan 맨주소)에서 그리기 시작하면 안 되는 칸: 로그인 · 모두에게 열림 / 로그인 전 · 대화 켜짐(웹의 / 소개 화면은 그대로)
      if (signedIn && open) {
        assert.equal(walk.path, TALK_HOME, `${label}: 대화로 가야 하는데 ${walk.trail.join(" → ")} 에서 그리기 시작한다`);
        assert.equal(walk.hops, 1, `${label}: 한 걸음이어야 하는데 ${walk.hops} 걸음(${walk.trail.join(" → ")})`);
      }
      if (!signedIn && talkOn && !(ua === WEB_UA && start === "/")) {
        assert.equal(walk.path, TALK_HOME, `${label}: 로그인 전 · 대화 켜짐 → 로그인 안내(${walk.trail.join(" → ")})`);
        assert.equal(walk.hops, 1, `${label}: ${walk.trail.join(" → ")}`);
      }
      if (!signedIn && ua === WEB_UA && start === "/") assert.equal(walk.path, "/", `${label}: 웹 · 로그인 전 / 는 소개 화면 그대로`);
      if (signedIn && !open) assert.ok(walk.path !== TALK_HOME, `${label}: 대화를 못 쓸 수도 있는 계정을 서버가 대화로 보내면 /plan 과 고리가 생긴다(${walk.trail.join(" → ")})`);
      assert.ok(walk.hops <= 2, `${label}: 서버가 두 번 넘게 보낸다(${walk.trail.join(" → ")})`);
    }
    assert.equal(cells, ENVS.length * 2 * 2 * APP_FIRST_PATHS.length);
  });

  await rule("3) 화면이 갈 곳을 정하는 동안 빈 화면(null)을 그리지 않는다 — /plan 첫 화면은 불러오는 모양", () => {
    const home = uncomment(read("app/plan/PlanHome.tsx"));
    assert.ok(!/return[^;\n]*:\s*null\s*;/.test(home) && !/return null;/.test(home), "PlanHome 이 정하는 동안 null 을 그린다(앱에서 회색 빈 화면)");
    assert.match(home, /: <PlanLoading fullPage \/>;/, "정하는 동안 불러오는 모양(PlanLoading)");
  });

  await rule("4) 대화 화면의 서버 길 — 그리기 전에 기다리는 바깥 호출은 문 하나, 들어가는 동안 그릴 틀이 있다", () => {
    const page = uncomment(read("app/plan/talk/page.tsx"));
    const body = page.slice(page.indexOf("export default async function TalkPage"));
    const awaits = body.match(/\bawait\b/g) ?? [];
    assert.equal(awaits.length, 1, `그리기 전에 await 가 ${awaits.length}개 — 문(talkPageGate) 하나만 기다리고 나머지는 after() 나 화면 쪽으로`);
    assert.match(body, /const gate = await talkPageGate\(\);/);
    assert.ok(!/talkIdentity\(\)/.test(body), "문이 확인한 계정(gate.identity)을 쓴다 — 로그인 확인을 두 번 하지 않는다");
    const loading = uncomment(read("app/plan/talk/loading.tsx"));
    assert.match(loading, /<TalkFrame [^>]*state="loading"/, "들어가는 동안 대화 틀(머리줄 · 아래 탭 줄)을 먼저 그린다");
    assert.ok(!/\bawait\b|async /.test(uncomment(read("app/plan/layout.tsx"))), "/plan 바깥 틀(layout)은 아무것도 기다리지 않는다 — 기다리면 loading 틀도 늦게 나간다");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nfirst-screen-one-hop: 첫 화면 한 걸음 · 스위치 판단 = 문 · 빈 화면 없음 · 대화 서버 길 기다림 하나 — 통과");
}

void main().catch((error) => { console.error(error); process.exit(1); });
