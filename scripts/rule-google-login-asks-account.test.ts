/*
 * 규칙: 앱에서 구글로 로그인할 때는 늘 계정을 고를 수 있다.
 * 구글 로그인 도구는 마지막 계정을 기억해 묻지 않고 다시 들어가므로, 로그인 창을 열기 전에 그 기억을 지워야 한다
 * (2026-12-07: 로그아웃한 뒤 다른 계정으로 들어가려 해도 앞 계정으로 로그인됨).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nativeIdToken } from "../lib/native-app";

const calls: string[] = [];
(globalThis as unknown as { window: unknown }).window = {
  Capacitor: {
    Plugins: {
      SocialLogin: {
        initialize: async () => { calls.push("initialize"); },
        logout: async ({ provider }: { provider: string }) => { calls.push(`logout:${provider}`); throw new Error("기억이 없어도 로그인은 이어 간다"); },
        login: async ({ provider }: { provider: string }) => { calls.push(`login:${provider}`); return { result: { idToken: "t" } }; },
      },
    },
  },
};

async function main() {
  assert.equal(await nativeIdToken("google", {}), "t");
  assert.deepEqual(calls, ["initialize", "logout:google", "login:google"], "구글 로그인 창 앞에서 기억한 계정을 지운다");
  calls.length = 0;
  await nativeIdToken("apple", {});
  assert.deepEqual(calls, ["login:apple"], "애플 로그인은 그대로");
  assert.ok(readFileSync(new URL("../lib/native-app.ts", import.meta.url), "utf8").includes('plugin.logout?.({ provider: "google" })'));
  console.log("rule-google-login-asks-account: ok");
}
void main();
