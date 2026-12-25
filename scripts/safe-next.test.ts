import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { safeNextPath } from "../lib/http/safe-next";
import { isSameOriginRequest } from "../lib/http/same-origin";

// 로그인 뒤 이동 경로: 내부 경로만 통과, 외부로 나가는 형태는 모두 버린다.
for (const ok of ["/plan", "/plan/chat?new=1", "/account#top", "/plan/workspace?id=a%2Fb"]) assert.equal(safeNextPath(ok), ok, ok);
for (const bad of ["//evil.com", "/\\evil.com", "/\\/evil.com", "https://evil.com", "evil.com", "", null, undefined, "javascript:alert(1)", "/%5Cevil.com\\x"]) assert.equal(safeNextPath(bad as string | null | undefined), null, String(bad));
// 규칙: 돌려준 값을 브라우저가 다시 풀어도 늘 우리 사이트 안이다 — '.' · '..' 을 접으면 '//밖' 이 되는 주소, 브라우저가 지우는 탭 · 줄바꿈이 섞인 주소까지
for (const dots of [".", "..", "./.", "a/..", "plan/../.", "%2e", "%2E%2e"]) for (const gap of ["", "\t", "\n", "\r"]) for (const tail of ["evil.com", "evil.com/plan", "/evil.com"]) {
  const raw = `/${dots}/${gap}/${tail}`, next = safeNextPath(raw);
  assert.ok(next === null || new URL(next, "https://oneulstart.com").origin === "https://oneulstart.com", `${JSON.stringify(raw)} → ${JSON.stringify(next)} 는 밖으로 나가요`);
}
for (const bad of ["/\t/evil.com", "/pl\nan", "/plan\r"]) assert.equal(safeNextPath(bad), null, JSON.stringify(bad));
// 규칙: 옮겨 갈 주소를 손으로 검사하지 않는다 — '/ 로 시작하고 // 가 아니면' 같은 짧은 검사는 탭 · 줄바꿈 · 점 접기를 놓친다(2단계 인증 화면이 그랬다). 판단은 safeNextPath 한 곳
{
  const files: string[] = [];
  const walk = (dir: string) => { for (const item of readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) { const path = `${dir}/${item.name}`; if (item.isDirectory()) walk(path); else if (/\.tsx?$/.test(item.name)) files.push(path); } };
  walk("app"); walk("components"); walk("lib");
  const bare = files.map((path) => [path, readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")] as const);
  const byHand = bare.filter(([path, code]) => path !== "lib/http/safe-next.ts" && /(\w+(?:\.\w+)*)\.startsWith\("\/"\)\s*&&\s*!\1\.startsWith\("\/\/"\)/.test(code)).map(([path]) => path);
  assert.deepEqual(byHand, [], "옮겨 갈 주소는 lib/http/safe-next.ts 의 safeNextPath 로 본다");
  const jumps = bare.filter(([, code]) => /typeof \w+\??\.go === "string" && \w+\.go\.startsWith\("\/"\)\) window\.location/.test(code)).map(([path]) => path);
  assert.deepEqual(jumps, [], "서버가 준 go 도 safeNextPath 를 거친다");
}
// 주소에 같은 이름이 두 번 오면(?next=/a&next=/b) 값은 배열이다 — 첫 값을 같은 규칙으로 보고, 화면이 멈추지 않는다
assert.equal(safeNextPath(["/plan/my", "//evil.com"]), "/plan/my"); for (const bad of [["//evil.com", "/plan"], [], [undefined], 3, {}]) assert.equal(safeNextPath(bad as string[]), null, JSON.stringify(bad));
// 규칙: 화면이 받는 주소 값의 꼴에는 늘 배열이 있다 — string 으로만 적으면 타입 검사가 못 보고 화면이 500 이 된다(개발용 화면 app/dev 는 뺀다)
{
  const pages: string[] = []; const walk = (dir: string) => { for (const item of readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) { const path = `${dir}/${item.name}`; if (item.isDirectory()) { if (path !== "app/dev") walk(path); } else if (item.name === "page.tsx" || item.name === "layout.tsx") pages.push(path); } };
  walk("app");
  const narrow = pages.filter((path) => [...readFileSync(new URL(`../${path}`, import.meta.url), "utf8").matchAll(/searchParams\??:\s*Promise<(\{[^}]*\}|Record<[^>]*>)>/g)].some(([, shape]) => shape.replace(/^Record<string,/, "x:").replace(/[{}>]/g, "").split(/[;,]/).some((field) => /\bstring\b/.test(field) && !field.includes("string[]"))));
  assert.ok(pages.length > 40); assert.deepEqual(narrow, [], "주소 값은 string | string[] 로 받는다");
}
// 로그인 API: 다른 사이트에서 온 요청은 거절, 같은 출처·헤더 없는 서버 간 호출은 통과
const req = (headers: Record<string, string>) => new Request("https://oneulstart.com/api/auth/session", { method: "POST", headers });
assert.equal(isSameOriginRequest(req({ origin: "https://oneulstart.com" })), true);
assert.equal(isSameOriginRequest(req({ origin: "https://evil.example" })), false);
assert.equal(isSameOriginRequest(req({ origin: "null" })), false, "sandboxed/opaque origins are rejected");
assert.equal(isSameOriginRequest(req({ referer: "https://oneulstart.com/account" })), true);
assert.equal(isSameOriginRequest(req({ referer: "https://evil.example/x" })), false);
assert.equal(isSameOriginRequest(req({})), true, "no browser headers: server-to-server call");
console.log("same-origin: cross-site login posts rejected; ");
console.log("safe-next: internal paths pass, protocol-relative, backslash, absolute and script URLs are rejected");
