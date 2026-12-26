import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { MODEL_PRICES as RUN_PRICES } from "../lib/agent/run/cost-meter";
import { MODEL_PRICES, priceFor } from "../lib/llm/cost";
import { FALLBACK_MODELS, MODEL_ROLES } from "../lib/llm/models";
import { MODEL_NOTES } from "../lib/llm/model-notes";
import { compareModels, readPrices } from "../lib/llm/model-watch";

/*
 * 규칙: AI 모델 이름은 lib/llm/models.ts(누가 무슨 일을 하나)와 lib/llm/cost.ts(요금) 두 표에만 적는다.
 * 왜(2026-12-26 사장님 "새 모델이 나오면 바로바로 적용"): 이름이 여덟 파일에 흩어져 있어, 새 모델이 나와도 어디가 옛 이름인지 뒤져야 알았고,
 * 요금표도 둘이라 Sonnet 5.5 의 캐시 읽기 값이 서로 달랐다. 유료 AI 호출 없음.
 */
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? files(join(dir, entry.name)) : /\.(?:ts|tsx|mjs)$/.test(entry.name) ? [join(dir, entry.name)] : []));
const HOMES = new Set(["lib/llm/models.ts", "lib/llm/cost.ts"]);
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const stray = [...files("lib"), ...files("app"), ...files("components")].filter(file => !HOMES.has(file) && /["'`]claude-(?:opus|sonnet|haiku|fable|mythos)-\d/.test(code(readFileSync(file, "utf8"))));
assert.deepEqual(stray, [], "모델 이름은 lib/llm/models.ts 에만");

for (const [key, role] of Object.entries(MODEL_ROLES)) {
  const priced = priceFor(role.model);
  assert.ok(priced, `${key}: 요금표에 있는 모델만 쓴다(값을 모르면 쓴 돈을 셀 수 없다)`);
  const note = MODEL_NOTES[key as keyof typeof MODEL_NOTES]; assert.ok(note.work && note.tested, `${key}: 무슨 일이고 무엇으로 견주었는지 적는다`);
  assert.deepEqual(Object.keys(role).sort(), ["env", "model"], `${key}: 이름표에는 이름만(설명과 드는 돈은 model-notes.ts)`);
  assert.ok(MODEL_PRICES.some(row => row.prefix === role.model), `${key}: 날짜를 붙이지 않은 이름`);
}
/* 손님 화면이 끌어 쓰는 파일에는 편당 드는 돈 · 견준 기록 · 요금표가 없다 — "use client" 파일에서 import 를 따라 닿는 파일을 모두 본다(2026-12-26 독립 대조: 대화 화면 → talk/config → 모델 표) */
{
  const sources = [...files("app"), ...files("components"), ...files("lib")], seen = new Set<string>(), from = new Map<string, string>();
  const resolve = (file: string, spec: string) => { const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? normalize(join(dirname(file), spec)) : null; return base == null ? null : [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(path => /\.tsx?$/.test(path) && existsSync(path)) ?? null; };
  // 운영자만 보는 관리자 화면(app/admin)은 드는 돈을 보여 주는 곳이라 출발점에서 뺀다
  const queue = sources.filter(file => !file.startsWith("app/admin/") && /^\s*(?:\/\*[\s\S]*?\*\/\s*)?["']use client["']/.test(readFileSync(file, "utf8")));
  assert.ok(queue.length > 50, "손님 화면 파일을 찾지 못했다");
  while (queue.length) {
    const file = queue.pop()!; if (seen.has(file)) continue; seen.add(file);
    // 형만 가져오는 import 는 화면에 실리지 않는다
    for (const [, spec] of readFileSync(file, "utf8").matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?from\s+)?["']([^"']+)["']/gm)) { const next = resolve(file, spec); if (next && !seen.has(next)) { from.set(next, file); queue.push(next); } }
  }
  assert.ok(seen.has("lib/talk/config.ts"), "대화 화면이 쓰는 설정까지 따라가야 시험이 된다");
  for (const secret of ["lib/llm/model-notes.ts", "lib/llm/cost.ts", "lib/llm/model-watch.ts"]) assert.ok(!seen.has(secret), `손님 화면에 실림: ${secret} ← ${from.get(secret)}`);
}
// 다음 말 채우기의 모델은 data/talk/next-say.json 에 있다 — 그 이름도 요금표에 있어야 한다
assert.ok(priceFor((JSON.parse(readFileSync("data/talk/next-say.json", "utf8")) as { fill: { model: string } }).fill.model));
for (const model of FALLBACK_MODELS) assert.ok(MODEL_PRICES.some(row => row.prefix === model), `${model}: 요금표에 없는 이름`);
// 작업 서버의 계량기도 같은 요금을 쓴다
for (const row of MODEL_PRICES) { const run = RUN_PRICES[row.prefix]; assert.deepEqual([run.input, run.output, run.cacheRead, run.cacheWrite5m], [row.price.input, row.price.output, row.price.cacheRead, row.price.cacheWrite], row.prefix); }
// 더 새 이름이 옛 이름의 요금으로 잡히지 않는다(Fable 5.2 가 Fable 5 요금으로 세졌다)
for (const row of MODEL_PRICES) assert.equal(priceFor(row.prefix)?.label, row.label);
assert.equal(priceFor("claude-fable-5-2")?.price.input, 8);

/* ── 매일 보고가 읽는 '새 모델 살피기' ── */
const PAGE = `# Pricing

| Model | Base Input Tokens | 5m Cache Writes | 1h Cache Writes | Cache Hits & Refreshes | Output Tokens |
|---|---|---|---|---|---|
| Claude Opus 6 | $3 / MTok | $3.75 / MTok | $6 / MTok | $0.15 / MTok | $15 / MTok |
| Claude Opus 5.6 | $4 / MTok | $5 / MTok | $8 / MTok | $0.20 / MTok | $20 / MTok |
| Claude Opus 5.5 | $4 / MTok | $5 / MTok | $8 / MTok | $0.20 / MTok | $20 / MTok |
| Claude Opus 4 ([retired](/docs/x)) | $15 / MTok | $18 / MTok | $30 / MTok | $1.50 / MTok | $75 / MTok |
| Claude Sonnet 4.1 | $3 / MTok | $3.75 / MTok | $6 / MTok | $0.30 / MTok | $15 / MTok |
| Claude Sonnet 5.6 | $2.5 / MTok | $2.5 / MTok | $4 / MTok | $0.10 / MTok | $10 / MTok |

| Model | Batch input | Batch output |
|---|---|---|
| Claude Opus 7 | $1 / MTok | $2 / MTok |
`;
const prices = readPrices(PAGE);
assert.deepEqual(prices.map(row => row.model), ["claude-opus-6", "claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-4-1", "claude-sonnet-5-6"], "첫 표만, 그만둔 모델은 빼고");
assert.deepEqual(prices[0], { model: "claude-opus-6", label: "Claude Opus 6", input: 3, output: 15, cacheRead: 0.15 });
// 표 모양이 바뀌어 못 읽으면 '새 소식 없음'이 아니라 못 읽었다고 멈춘다
for (const broken of ["", "# Pricing\n\n가격은 문의", PAGE.replace(/Claude /g, "")]) assert.throws(() => readPrices(broken), /읽지 못했습니다/);
const watched = compareModels(prices, MODEL_PRICES, { plan: { model: "claude-opus-5-5", work: "계획" }, talk: { model: "claude-sonnet-5-6", work: "대화" }, gone: { model: "claude-haiku-5-5", work: "읽기" } });
assert.deepEqual(watched.unknown.map(row => row.model), ["claude-opus-6"], "옛 모델(4.x)은 새 소식이 아니다");
assert.deepEqual(watched.changed.map(row => row.model), ["claude-sonnet-5-6"]);
assert.deepEqual(watched.upgrades.map(row => [row.role, row.newest, row.price]), [["plan", "claude-opus-6", "더 쌈"]]);
// 우리 표와 같은 요금표면 소식이 없다
const same = MODEL_PRICES.map(row => ({ model: row.prefix, label: row.label, input: row.price.input, output: row.price.output, cacheRead: row.price.cacheRead }));
assert.deepEqual([compareModels(same).unknown, compareModels(same).changed], [[], []]);
/* ── 새 모델과 견주는 시험지 — 옛 답을 그대로 두고 쓰기와 다시 읽기만 새로 부른다. 공개 저장소라 연락처가 없어야 한다 ── */
for (const name of readdirSync("scripts/plan-eval/exam")) {
  const text = readFileSync(join("scripts/plan-eval/exam", name), "utf8"), exam = JSON.parse(text) as { answers?: unknown; replies?: unknown; facts?: unknown };
  assert.ok(exam.answers && exam.replies && exam.facts, `${name}: 시험지에 빠진 칸`);
  assert.doesNotMatch(text, /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}|[\w.+-]+@[\w-]+\.\w+/, `${name}: 연락처`);
  // 작은 가게와 매물은 이름 · 주소를 지운 값만(공개 저장소에 남의 가게를 올리지 않는다)
  for (const fact of (JSON.parse(String(exam.facts)) as { facts: Array<{ kind: string; name: string; url: string }> }).facts) if (["competitor", "site"].includes(fact.kind)) assert.match(fact.url, /^https:\/\/[a-z0-9]+\.example\/$/, `${name}: ${fact.name}`);
}
console.log("rule-model-map ok");
