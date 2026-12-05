/*
 * 시험이 단언(node:assert)을 실제로 불렀는지 센다 — 신뢰성 시험이 모든 시험 파일에 미리 싣는다(--require).
 * 통과 줄(ok · PASS · ✓ 이름)을 찍을 때 바로 뒤에 "##asserts <수> <이름>" 줄을 덧붙이고 수를 0 으로 되돌린다(FAIL 줄도 되돌린다).
 * scripts/rules-inventory.test.ts 의 검사 10 이 이 줄로 "✅ 줄이 드는 시험이 몸통을 돌려 단언을 하나 이상 했다"를 본다 —
 * 몸통을 돌리지 않고 ok 만 찍는 도우미는 0 이 되어 걸린다.
 */
const assert = require("node:assert");
const { syncBuiltinESMExports } = require("node:module");

let count = 0;
const wrap = (target) => {
  for (const key of Object.keys(target)) {
    const fn = target[key];
    if (typeof fn !== "function" || key === "AssertionError" || key === "CallTracker" || key === "strict") continue;
    target[key] = function counted(...args) { count += 1; return fn.apply(this, args); };
  }
};
wrap(assert);
wrap(assert.strict);
syncBuiltinESMExports();

const PASS = /^\s*(?:ok|PASS|✓)\s+(.+?)\s*$/;
const FAIL = /^\s*FAIL\s/;
const log = console.log;
console.log = function countedLog(...args) {
  log.apply(this, args);
  const text = args.map((arg) => (typeof arg === "string" ? arg : String(arg))).join(" ");
  for (const line of text.split("\n")) {
    const pass = PASS.exec(line);
    if (pass) { log(`##asserts ${count} ${pass[1]}`); count = 0; }
    else if (FAIL.test(line)) count = 0;
  }
};
