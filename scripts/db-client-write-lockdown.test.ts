import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * 손님 쪽(로그인한 사람 · 로그인 안 한 사람)이 DB 에 직접 쓰지 못한다 — 2026-12-05 보안 점검.
 * 앱은 DB 를 모두 서버에서 운영 키(service role)로만 쓴다. 그런데 0001 의 "owners update projects" 정책이 남아 있어서
 * 로그인한 사람이 Supabase 에 직접 요청하면 자기 projects 줄의 payment_status · opportunity 를 바꿔 결제 확인(lib/project-ai-access.ts)을 건너뛸 수 있었다.
 *   (a) public 표에 손님 역할(anon · authenticated · public)이 쓸 수 있는 정책(for update · insert · delete · all)을 만들면, 뒤 마이그레이션이 그 정책을 지운다
 *   (b) public.projects 는 anon · authenticated 에게서 insert · update · delete 를 거둔다(다른 표처럼 revoke)
 *   (c) 앱 코드(app · components · lib · middleware)는 손님 키(anon · publishable)나 브라우저용 Supabase 클라이언트를 쓰지 않는다 — 그래서 select 도 거둬도 된다
 */
const ROOT = process.cwd();
const DIR = join(ROOT, "supabase", "migrations");
const files = readdirSync(DIR).filter((name) => name.endsWith(".sql")).sort();
const strip = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
const sqlOf = (name: string) => strip(readFileSync(join(DIR, name), "utf8")).toLowerCase();
const tableName = (raw: string) => { const name = raw.replace(/"/g, ""); return name.includes(".") ? name : `public.${name}`; };

const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const CREATE_POLICY = /create\s+policy\s+"([^"]+)"\s+on\s+((?:"?[a-z_][a-z0-9_]*"?\.)?"?[a-z_][a-z0-9_]*"?)([\s\S]*?);/g;
const DROP_POLICY = /drop\s+policy\s+(?:if\s+exists\s+)?"([^"]+)"\s+on\s+((?:"?[a-z_][a-z0-9_]*"?\.)?"?[a-z_][a-z0-9_]*"?)/g;

/** 손님 역할이 쓸 수 있는 정책인가 — for update/insert/delete/all 이고 to 가 없거나(= public) anon · authenticated · public 을 포함 */
function clientWritePolicy(body: string): boolean {
  const kind = /\bfor\s+(select|insert|update|delete|all)\b/.exec(body)?.[1] ?? "all";
  if (kind === "select") return false;
  const to = /\bto\s+([a-z_,\s]+?)(?:\busing\b|\bwith\b|$)/.exec(body)?.[1];
  if (!to) return true;
  return to.split(",").map((role) => role.trim()).some((role) => ["anon", "authenticated", "public"].includes(role));
}

/** 남아 있는 손님 쓰기 정책 — 파일 순서대로 만들고 지운다 */
function liveClientWritePolicies(): string[] {
  const live = new Map<string, string>();
  for (const name of files) {
    const sql = sqlOf(name);
    const events: Array<{ at: number; kind: "create" | "drop"; key: string; body?: string }> = [];
    for (const m of sql.matchAll(CREATE_POLICY)) events.push({ at: m.index ?? 0, kind: "create", key: `${tableName(m[2])} "${m[1]}"`, body: m[3] });
    for (const m of sql.matchAll(DROP_POLICY)) events.push({ at: m.index ?? 0, kind: "drop", key: `${tableName(m[2])} "${m[1]}"` });
    for (const event of events.sort((a, b) => a.at - b.at)) {
      if (event.kind === "drop") live.delete(event.key);
      else if (event.key.startsWith("public.") && clientWritePolicy(event.body ?? "")) live.set(event.key, name);
    }
  }
  return [...live.entries()].map(([key, file]) => `${key}(${file})`);
}

/** 마지막으로 표에 손님 역할의 쓰기 권한을 거뒀는가(그 뒤에 다시 주지 않았는가) */
function writesRevoked(table: string): { revoked: boolean; file: string | null } {
  let revoked = false, file: string | null = null;
  const target = table.replace(/^public\./, "");
  const onTable = `(?:table\\s+)?(?:public\\.)?"?${target}"?`;
  const REVOKE = new RegExp(`revoke\\s+([a-z,\\s]+?)\\s+on\\s+${onTable}\\s+from\\s+([a-z_,\\s]+);`, "g");
  const GRANT = new RegExp(`grant\\s+([a-z,\\s]+?)\\s+on\\s+${onTable}\\s+to\\s+([a-z_,\\s]+);`, "g");
  const writes = (privs: string) => privs.trim() === "all" || privs.trim() === "all privileges" || ["insert", "update", "delete"].every((p) => privs.includes(p));
  const anyWrite = (privs: string) => /\ball\b|insert|update|delete/.test(privs);
  const both = (roles: string) => ["anon", "authenticated"].every((role) => roles.split(",").map((r) => r.trim()).includes(role));
  const either = (roles: string) => roles.split(",").map((r) => r.trim()).some((role) => ["anon", "authenticated", "public"].includes(role));
  for (const name of files) {
    const sql = sqlOf(name);
    const events: Array<{ at: number; on: boolean }> = [];
    for (const m of sql.matchAll(REVOKE)) if (writes(m[1]) && both(m[2])) events.push({ at: m.index ?? 0, on: true });
    for (const m of sql.matchAll(GRANT)) if (anyWrite(m[1]) && either(m[2])) events.push({ at: m.index ?? 0, on: false });
    for (const event of events.sort((a, b) => a.at - b.at)) { revoked = event.on; if (event.on) file = name; }
  }
  return { revoked, file };
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

rule("(a) public 표에 손님 역할이 쓸 수 있는 정책이 남아 있지 않다", () => {
  assert.equal(clientWritePolicy(` for update using (auth.uid() = owner_id)`), true, "to 가 없으면 모든 역할");
  assert.equal(clientWritePolicy(` for select using (true)`), false);
  assert.equal(clientWritePolicy(` for all to service_role using (true)`), false);
  assert.equal(clientWritePolicy(` for insert to authenticated with check (true)`), true);
  assert.deepEqual(liveClientWritePolicies(), [], "뒤 마이그레이션에서 drop policy 로 지운다");
});

rule("(b) public.projects 는 anon · authenticated 의 insert · update · delete 를 거둔다", () => {
  const state = writesRevoked("public.projects");
  assert.ok(state.revoked, "revoke … on public.projects from anon, authenticated 가 있고 그 뒤에 다시 주지 않는다");
  assert.notEqual(state.file, "0001_service_core.sql");
});

rule("(c) 앱 코드는 손님 키 · 브라우저용 Supabase 클라이언트를 쓰지 않는다 — DB 는 서버의 운영 키로만", () => {
  const offenders = ["app", "components", "lib"].flatMap((dir) => sourceFiles(join(ROOT, dir))).concat([join(ROOT, "middleware.ts")])
    .filter((path) => /SUPABASE_ANON_KEY|SUPABASE_PUBLISHABLE|NEXT_PUBLIC_SUPABASE|createBrowserClient|@supabase\/ssr|@supabase\/auth-helpers/.test(readFileSync(path, "utf8")))
    .map((path) => path.slice(ROOT.length + 1));
  assert.deepEqual(offenders, [], "손님 키로 DB 를 부르면 RLS 정책 · 권한이 곧 보안이 된다 — 이 시험과 마이그레이션을 먼저 바꿔라");
});

if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
console.log("\ndb-client-write-lockdown: 손님 역할의 쓰기 정책 0 · projects 쓰기 권한 거둠 · 앱은 운영 키로만");
