import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/*
 * 규칙: 규칙 시험(scripts/rule-*.test.ts)은 모두 신뢰성 시험 목록(scripts/reliability-tests.mts)에 있다 — PR 검사는 그 목록만 돌린다.
 * 2026-12-29 독립 대조 — 새 규칙 시험을 만들어 손으로는 돌렸는데 목록에 안 넣어 PR 에서 한 번도 안 돌 뻔했다. 세어 보니 12-07 · 12-20 에 만든 넷도 빠져 있었다.
 */
const names = readdirSync(new URL(".", import.meta.url)).map((file) => /^(rule-.+)\.test\.tsx?$/.exec(file)?.[1]).filter((name): name is string => Boolean(name));
const list = readFileSync(new URL("./reliability-tests.mts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
const listed = new Set([...list.matchAll(/"([\w-]+)"/g)].map((match) => match[1]));
const missing = (files: string[], has: Set<string>) => files.filter((name) => !has.has(name));

assert.ok(names.length > 100, `규칙 시험을 찾지 못했다(${names.length})`);
assert.deepEqual(missing(["rule-a", "rule-b"], new Set(["rule-a"])), ["rule-b"], "자기 시험 — 빠진 것을 찾는다");
assert.deepEqual(missing(names, listed), [], "PR 검사 목록에 없는 규칙 시험 — scripts/reliability-tests.mts 에 suites.push 한 줄을 더한다");
console.log(`rule-all-registered: 규칙 시험 ${names.length}개 모두 목록에 있다`);
