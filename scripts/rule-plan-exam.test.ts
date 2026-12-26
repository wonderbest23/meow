import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MODEL_ROLES } from "../lib/llm/models";

/*
 * 규칙: 새 모델 견주기 시험지(scripts/plan-eval/exam)는 늘 돌아가는 상태다 — 새 모델이 나온 날 시험지부터 고치지 않게(2026-12-26 사장님 "새 모델이 나오면 바로바로 적용").
 * 가짜 AI 로 0원에 돌린다: 앞 단계의 얼린 답이 지금 코드에서 그대로 쓰이고, 장이 모두 저장되고, 실제로 부르는 것은 편당 쓰기 · 검토 두 번뿐이다.
 */
const { ANTHROPIC_API_KEY: _key, ...env } = process.env;
const run = (out: string, ...args: string[]) => spawnSync(process.execPath, ["--require", "./scripts/ledger-test-runtime.cjs", "--import", "tsx", "scripts/plan-eval/run.mts", "--exam", "--out", out, ...args], { encoding: "utf8", env, timeout: 50_000 });
const out = mkdtempSync(join(tmpdir(), "plan-exam-"));
try {
  const papers = readdirSync("scripts/plan-eval/exam").map(name => name.replace(/\.json$/, "")).sort();
  const done = run(out), log = `${done.stdout}${done.stderr}`;
  assert.equal(done.status, 0, log.slice(-1500));
  const saved = [...log.matchAll(/\[whole-plan\] (\{.*\})/g)].map(match => JSON.parse(match[1]) as { asked: number; saved: number; failed: string[] });
  assert.equal(saved.length, papers.length);
  for (const one of saved) assert.deepEqual([one.saved, one.failed], [one.asked, []]);
  const results = JSON.parse(readFileSync(join(out, "results.json"), "utf8")) as Array<{ id: string }> | { results: Array<{ id: string }> };
  assert.deepEqual((Array.isArray(results) ? results : results.results).map(item => item.id).sort(), papers);
  // 새로 부르는 것은 쓰기 · 검토뿐 — 견주기 값이 편당 두 번을 넘지 않는다
  const fresh = [...log.matchAll(/usage kind=(plan-[\w-]+) model=([\w-]+)/g)];
  assert.deepEqual([...new Set(fresh.map(match => match[1]))].sort(), ["plan-whole-review", "plan-whole-write"]);
  assert.equal(fresh.length, papers.length * 2);
  assert.ok(fresh.every(match => match[2] === MODEL_ROLES.planWrite.model), "고르지 않으면 지금 쓰는 모델로");
  // 요금표에 없는 이름은 부르기 전에 멈춘다(값을 모르면 쓴 돈을 셀 수 없다)
  const unknown = run(out, "--model", "claude-none-9");
  assert.notEqual(unknown.status, 0);
  assert.match(`${unknown.stdout}${unknown.stderr}`, /요금표에 없는 모델입니다/);
  // 시험지 없이 모델만 고르면 지금 쓰는 모델로 돌아 엉뚱한 값을 견준다 — 멈춘다
  const alone = spawnSync(process.execPath, ["--require", "./scripts/ledger-test-runtime.cjs", "--import", "tsx", "scripts/plan-eval/run.mts", "--model", "claude-opus-5-6", "--out", out], { encoding: "utf8", env, timeout: 50_000 });
  assert.notEqual(alone.status, 0);
  assert.match(`${alone.stdout}${alone.stderr}`, /--model 은 --exam 과 함께/);
  // 얼린 답이 하나라도 모자라면 그 부름이 (실제로 돌릴 때) 돈 드는 AI 로 말없이 넘어가지 않고 멈춘다
  const short = join(out, "short");
  mkdirSync(short);
  for (const name of papers) { const paper = JSON.parse(readFileSync(`scripts/plan-eval/exam/${name}.json`, "utf8")) as { replies: string[] }; writeFileSync(join(short, `${name}.json`), JSON.stringify({ ...paper, replies: paper.replies.slice(0, -1) })); }
  const lacking = run(out, "--exam-dir", short, "--cases", "nail"), said = `${lacking.stdout}${lacking.stderr}`;
  assert.match(said, /얼린 답이 모자랍니다/);
  assert.doesNotMatch(said, /usage kind=plan-whole-write/);
} finally {
  rmSync(out, { recursive: true, force: true });
}
console.log("rule-plan-exam ok");
