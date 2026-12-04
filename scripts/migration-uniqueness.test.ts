import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * 마이그레이션 번호 · 표 이름 규칙(2026-12-05) — 세 PR 이 같은 번호(20261206120000)를 쓰고, 두 PR 이 push_devices 를 서로 다른 칸으로 만들었다.
 * 번호가 겹치면 하나만 적용되고, 같은 표를 두 파일이 만들면 먼저 적용된 칸만 남아 다른 쪽 코드가 깨진다.
 *   (a) supabase/migrations 파일 번호(맨 앞 숫자 — supabase 가 버전으로 쓰는 값)가 서로 다르다
 *   (b) `create table [if not exists] [스키마.]표` 는 표마다 한 파일에만 있다(스키마를 안 쓰면 public). 이미 있는 표는 alter table … add column 으로 칸만 더한다
 * 번호는 파일을 만드는 순간의 실제 UTC 시각(`date -u +%Y%m%d%H%M%S`)으로 — 미래 날짜를 지어 쓰지 않는다.
 */
const DIR = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(DIR).filter((name) => name.endsWith(".sql")).sort();
assert.ok(files.length > 10, `마이그레이션 파일을 읽었다(${files.length}개)`);

// (a) 번호
const byVersion = new Map<string, string[]>();
for (const name of files) {
  const version = /^(\d+)_/.exec(name)?.[1];
  assert.ok(version, `${name}: 이름이 '숫자_설명.sql' 모양이다`);
  byVersion.set(version, [...(byVersion.get(version) ?? []), name]);
}
const sameVersion = [...byVersion.entries()].filter(([, names]) => names.length > 1);
assert.deepEqual(sameVersion, [], `마이그레이션 번호가 겹친다 — 새 파일 번호를 지금 UTC 시각으로 다시 매겨라: ${sameVersion.map(([version, names]) => `${version}(${names.join(", ")})`).join(" / ")}`);

// (b) 같은 표를 두 파일이 만들지 않는다
const CREATE = /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?((?:"?[a-z_][a-z0-9_]*"?\.)?"?[a-z_][a-z0-9_]*"?)/gi;
const byTable = new Map<string, Set<string>>();
for (const name of files) {
  const sql = readFileSync(join(DIR, name), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
  for (const match of sql.matchAll(CREATE)) {
    const raw = match[1].replace(/"/g, "").toLowerCase();
    const table = raw.includes(".") ? raw : `public.${raw}`;
    byTable.set(table, new Set([...(byTable.get(table) ?? []), name]));
  }
}
assert.ok(byTable.size > 20, `만드는 표를 읽었다(${byTable.size}개)`);
const twice = [...byTable.entries()].filter(([, names]) => names.size > 1);
assert.deepEqual(twice, [], `같은 표를 두 파일이 만든다 — 뒤 파일은 alter table … add column if not exists 로 칸만 더하라: ${twice.map(([table, names]) => `${table}(${[...names].join(", ")})`).join(" / ")}`);

// 시험이 실제로 잡는지 — 규칙 자체를 짧은 예로 확인
{
  const sample = "create table if not exists public.a (id int);\n-- create table public.b (x int)\ncreate table \"C\" (id int);";
  const found = [...sample.replace(/--[^\n]*/g, "").matchAll(CREATE)].map((match) => match[1].replace(/"/g, "").toLowerCase());
  assert.deepEqual(found, ["public.a", "c"], "주석 속 create table 은 세지 않고, 따옴표 · if not exists 를 읽는다");
}

console.log(`migration-uniqueness: ok (파일 ${files.length}개 · 표 ${byTable.size}개)`);
