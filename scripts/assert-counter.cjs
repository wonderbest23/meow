/*
 * 시험이 단언(node:assert)을 실제로 불러 통과했는지 기록한다 — 신뢰성 시험이 ✅ 줄이 드는 시험 파일에 미리 싣는다(--require).
 *
 *   어디에 쓰나  ASSERT_COUNTER_OUT 이 가리키는 파일(표준 출력이 아니다 — console.log · process.stdout.write 로 꾸밀 수 없다).
 *               끝날 때 한 번 JSON 으로 쓴다: { asserts: [[부른 자리 "파일:줄", 그 위 자리, …], …], passes: [이름, …], exitCode }
 *   언제 세나    단언 함수가 오류 없이 돌아온 뒤에만(rejects · doesNotReject 는 약속이 이루어진 뒤). 실패해 던진 단언은
 *               try/catch 로 삼켜도 세지 않는다.
 *   무엇을 세나  assert(x) 맨 부르기 · assert.equal 같은 메서드 · assert.strict 모두 — node:assert · node:assert/strict 를
 *               require 하면(tsx 가 import 를 require 로 바꾼다) 센 함수로 바꿔 돌려준다.
 *   어느 시험    부른 자리의 호출 쌓임(파일:줄)을 남긴다. scripts/rules-inventory.test.ts 가 그 시험 몸통의 줄 범위 안에서
 *               부른 단언만 그 시험 것으로 본다 — 시험 밖(맨 위) 단언이 다음 시험에 붙지 않는다.
 *   통과 줄      console.log 의 "ok 이름" 줄을 기록만 한다(표준 출력에 아무것도 더하지 않는다).
 *   오류 모양    실패한 단언의 원래 메시지 · 쌓임을 그대로 둔다 — 이 파일의 자리만 쌓임에서 뺀다.
 */
const Module = require("node:module");
const { writeFileSync } = require("node:fs");

const OUT = process.env.ASSERT_COUNTER_OUT;
const asserts = [];
const passes = [];
const ME = __filename;
const strip = (error) => {
  if (error && typeof error === "object" && typeof error.stack === "string" && error.stack.includes(ME)) {
    try { error.stack = error.stack.split("\n").filter((line) => !line.includes(ME)).join("\n"); } catch { /* 읽기 전용 쌓임은 그대로 */ }
  }
  return error;
};
const FRAME = /(?:\(|\bat )((?:file:\/\/)?\/[^()]*?):(\d+):\d+\)?\s*$/;
function where(skip) {
  const holder = {}, limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 40;
  Error.captureStackTrace(holder, skip);
  Error.stackTraceLimit = limit;
  const frames = [];
  for (const line of String(holder.stack).split("\n").slice(1)) {
    const m = FRAME.exec(line);
    if (!m || m[1].includes("/node_modules/") || m[1] === ME) continue;
    frames.push(`${m[1].replace(/^file:\/\//, "")}:${m[2]}`);
  }
  return frames;
}

const counted = (fn) => {
  if (fn.__counted) return fn;
  const wrapper = function countedAssert(...args) {
    let result;
    try { result = fn.apply(this, args); } catch (error) { throw strip(error); }
    const frames = OUT ? where(wrapper) : [];
    if (result && typeof result.then === "function") return result.then((value) => { asserts.push(frames); return value; }, (error) => { throw strip(error); });
    asserts.push(frames);
    return result;
  };
  Object.defineProperty(wrapper, "__counted", { value: true });
  Object.defineProperty(wrapper, "name", { value: fn.name });
  return wrapper;
};
/** 단언 모듈 하나를 센 것으로 — 맨 부르기(assert(x))도 세려고 함수 자체를 감싼 새 함수를 돌려준다 */
const cache = new Map();
function countedModule(original) {
  if (cache.has(original)) return cache.get(original);
  const out = counted(original);
  cache.set(original, out);
  for (const key of Object.keys(original)) {
    const value = original[key];
    if (key === "strict") continue;
    out[key] = typeof value === "function" && key !== "AssertionError" && key !== "CallTracker" && !/^[A-Z]/.test(key) ? counted(value) : value;
  }
  out.strict = original.strict === original ? out : countedModule(original.strict);
  return out;
}
const ASSERT = /^(?:node:)?assert(?:\/strict)?$/;
const load = Module._load;
Module._load = function loadCounted(request, parent, isMain) {
  const value = load.call(this, request, parent, isMain);
  return typeof request === "string" && ASSERT.test(request) && typeof value === "function" ? countedModule(value) : value;
};

const PASS = /^\s*(?:ok|PASS|✓)\s+(.+?)\s*$/;
const log = console.log;
console.log = function countedLog(...args) {
  log.apply(this, args);
  const text = args.map((arg) => (typeof arg === "string" ? arg : String(arg))).join(" ");
  for (const line of text.split("\n")) { const pass = PASS.exec(line); if (pass) passes.push(pass[1]); }
};

if (OUT) process.on("exit", (code) => { writeFileSync(OUT, JSON.stringify({ asserts, passes, exitCode: code })); });
