/*
 * 규칙: 앱에서 구글로 로그인할 때는 늘 계정을 고를 수 있다.
 * 구글 로그인 도구는 마지막 계정을 기억해 묻지 않고 다시 들어가므로, 로그인 창을 열기 전에 그 기억을 지워야 한다
 * (2026-12-07: 로그아웃한 뒤 다른 계정으로 들어가려 해도 앞 계정으로 로그인됨).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nativeIdToken } from "../lib/native-app";
import { idTokenHasNonce } from "../lib/id-token-nonce";

const calls: string[] = [];
let sentNonce: string | undefined;
(globalThis as unknown as { window: unknown }).window = {
  Capacitor: {
    Plugins: {
      SocialLogin: {
        initialize: async () => { calls.push("initialize"); },
        logout: async ({ provider }: { provider: string }) => { calls.push(`logout:${provider}`); throw new Error("기억이 없어도 로그인은 이어 간다"); },
        login: async ({ provider, options }: { provider: string; options: { nonce?: string } }) => { calls.push(`login:${provider}`); sentNonce = options.nonce; return { result: { idToken: "t" } }; },
      },
    },
  },
};

async function main() {
  const google = await nativeIdToken("google", {});
  assert.equal(google.token, "t");
  // 규칙: 새 구글 로그인 토큰에는 확인값이 들어가므로, 도구에는 해시를 · 서버에는 원본을 보낸다(둘이 한 쌍이어야 Supabase 가 받는다)
  assert.ok(google.nonce && sentNonce, "확인값 한 쌍");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(google.nonce!));
  assert.equal(Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(""), sentNonce, "도구에 넘긴 값 = 원본의 SHA-256");
  assert.deepEqual(calls, ["initialize", "logout:google", "login:google"], "구글 로그인 창 앞에서 기억한 계정을 지운다");
  calls.length = 0;
  sentNonce = undefined;
  assert.equal((await nativeIdToken("apple", {})).nonce, undefined, "애플은 확인값 없음");
  assert.deepEqual(calls, ["login:apple"], "애플 로그인은 그대로");
  assert.ok(readFileSync(new URL("../lib/native-app.ts", import.meta.url), "utf8").includes('plugin.logout?.({ provider: "google" })'));
  // 서버: 토큰에 확인값이 있을 때만 원본을 넘긴다
  const jwt = (payload: object) => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;
  assert.equal(idTokenHasNonce(jwt({ sub: "1", nonce: "abc" })), true);
  assert.equal(idTokenHasNonce(jwt({ sub: "1" })), false);
  assert.equal(idTokenHasNonce("깨진 토큰"), false);
  const server = readFileSync(new URL("../lib/id-token-sign-in.ts", import.meta.url), "utf8");
  assert.ok(server.includes("nonce && idTokenHasNonce(token) ? { nonce } : {}"), "서버가 확인값을 Supabase 에 넘긴다");
  assert.ok(readFileSync(new URL("../components/account-auth-form.tsx", import.meta.url), "utf8").includes("finishIdTokenLogin(provider, token, nonce)"), "화면이 확인값을 서버로 보낸다");
  console.log("rule-google-login-asks-account: ok");
}
void main();
