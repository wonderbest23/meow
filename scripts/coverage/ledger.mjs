/*
 * 참고 앱 분석 문서 반영 대장(docs/coverage/ledger.tsv) — 읽기 · 검사 도구. 시험은 scripts/coverage-ledger.test.ts.
 *
 * 왜: 2026-12-05 세 감사(문서 00~24, 약 9,057항목)에서 '우리가 만들 규칙' 요약 줄만 옮겨지고
 *     확인된 사실 · 문구 · 흐름 · '안 하기로 한 것'이 기록 없이 빠졌다. 이 대장이 원문 항목 하나를 한 줄로 들고,
 *     시험이 (a) 가리키는 곳이 실제로 있는지 (b) 빠짐(MISSING) 수가 줄기만 하는지 (c) 뺀 줄(EXCLUDED)에 까닭이 있는지
 *     (d) 대상끼리 어긋난 곳 목록이 줄기만 하는지를 PR 마다 본다.
 *
 * 줄 모양(탭으로 나눔): id · doc · imp(상|중|하|미정) · status(COVERED|PARTIAL|MISSING|EXCLUDED) · audit(감사 원판정) · target · summary · reason
 *   target = 빈칸으로 나눈 가리킴: R:규칙id(규칙 표) · X:규칙id(🚫 줄) · M:실측id(실측 표, 끝이 * 면 그 이름으로 시작하는 줄) · H:13-1(HANDOFF 절)
 *   '미정' = 감사자가 중요도를 매기지 않은 덮인 줄(문서 00~08 의 COVERED · EXCLUDED 뿐)
 */
import { readFileSync, existsSync } from "node:fs";

export const ROOT = new URL("../../", import.meta.url);
export const LEDGER_FILE = "docs/coverage/ledger.tsv";
export const CONTRA_FILE = "docs/coverage/contradictions.json";
export const BASELINE_FILE = "docs/coverage/baseline.json";
export const RULES_FILE = "lib/rules/reference-rules.json";
export const REGISTRY_FILE = "lib/measured/registry.json";
export const HANDOFF_FILE = "HANDOFF.md";

export const COLUMNS = ["id", "doc", "imp", "status", "audit", "target", "summary", "reason"];
export const STATUSES = ["COVERED", "PARTIAL", "MISSING", "EXCLUDED"];
export const IMPORTANCE = ["상", "중", "하", "미정"];

const read = (rel) => readFileSync(new URL(rel, ROOT), "utf8");

/** 공개 저장소에 두면 안 되는 것 — 경쟁 제품 이름 · 주소 · 메일 · 전화번호 · 긴 열쇠 모양 글 */
const NAME = new RegExp(["\uD53C\uD074", "pi" + "ckle", "\uD50C\uB85C\uBC84"].join("|"), "i");
export const PRIVATE_PATTERNS = [
  ["경쟁 제품 이름", NAME],
  ["웹 주소", /https?:\/\//i],
  ["도메인", /\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|io|ai|app|dev|kr|co|us|jp)\b/i],
  ["IP 주소", /\b\d{1,3}\.\d{1,3}\.(\d{1,3}|x)\.(\d{1,3}|x)\b|\bec2-/i],
  ["메일 주소", /[\w.+-]+@[\w-]+\.[\w.]+/],
  ["전화번호", /\b0\d{1,2}-\d{3,4}-\d{4}\b/],
  ["긴 열쇠 모양 글", /\b[A-Za-z0-9_]{32,}\b/],
  ["저장소 밖 경로", /\/Volumes\/|\/Users\//],
];

/** 대장 글 → { rows, problems } — 머리 줄과 # 줄은 건너뛴다 */
export function parseLedger(text) {
  const rows = [], problems = [];
  let header = null;
  text.split("\n").forEach((line, index) => {
    if (!line || line.startsWith("#")) return;
    const cells = line.split("\t");
    if (!header) {
      header = cells;
      if (header.join("|") !== COLUMNS.join("|")) problems.push(`머리 줄이 ${COLUMNS.join(" · ")} 가 아니다: ${header.join(" · ")}`);
      return;
    }
    if (cells.length !== COLUMNS.length) { problems.push(`${index + 1}번째 줄 칸 수 ${cells.length}(→ ${COLUMNS.length})`); return; }
    const row = Object.fromEntries(COLUMNS.map((key, i) => [key, cells[i]]));
    row.targets = row.target ? row.target.split(" ").filter(Boolean) : [];
    rows.push(row);
  });
  if (!header) problems.push("머리 줄이 없다");
  return { rows, problems };
}

/** 규칙 표 · 실측 표 · HANDOFF 절 이름 */
export function loadTargets(files = {}) {
  const rulesJson = JSON.parse(files.rules ?? read(RULES_FILE));
  const registryJson = JSON.parse(files.registry ?? read(REGISTRY_FILE));
  const handoff = files.handoff ?? read(HANDOFF_FILE);
  const rules = new Map(rulesJson.rules.map((rule) => [rule.id, rule.verdict]));
  const registry = new Set(registryJson.entries.map((entry) => entry.id));
  const sections = new Set();
  for (const line of handoff.split("\n")) {
    const hit = line.match(/^#{2,3}\s+(\d{1,2}(?:-\d{1,2})?)\./);
    if (hit) sections.add(hit[1]);
  }
  return { rules, registry, registryIds: [...registry], sections };
}

/** 가리킴 하나가 대상에 있나 — 없으면 까닭 글, 있으면 null */
export function pointerProblem(pointer, targets) {
  const hit = pointer.match(/^([RXMH]):(.+)$/);
  if (!hit) return `가리킴 모양이 아니다(R: · X: · M: · H:)`;
  const [, kind, name] = hit;
  if (kind === "R") return targets.rules.has(name) ? null : `규칙 표에 ${name} 이 없다`;
  if (kind === "X") {
    if (!targets.rules.has(name)) return `규칙 표에 ${name} 이 없다`;
    return targets.rules.get(name) === "🚫" ? null : `${name} 은 🚫(따르지 않음) 줄이 아니다(${targets.rules.get(name)})`;
  }
  if (kind === "M") {
    if (name.endsWith("*")) {
      const prefix = name.slice(0, -1);
      return targets.registryIds.some((id) => id.startsWith(prefix)) ? null : `실측 표에 ${prefix} 로 시작하는 줄이 없다`;
    }
    return targets.registry.has(name) ? null : `실측 표에 ${name} 이 없다`;
  }
  return targets.sections.has(name) ? null : `HANDOFF 에 ${name} 절이 없다`;
}

/** (a) 모든 가리킴이 실제로 있다 */
export function checkPointers(rows, targets) {
  const problems = [];
  for (const row of rows) for (const pointer of row.targets) {
    const why = pointerProblem(pointer, targets);
    if (why) problems.push(`${row.id} ${pointer}: ${why}`);
  }
  return problems;
}

/** 줄 모양 — id 하나씩 · 판정 · 중요도 · 공개 저장소에 두면 안 되는 글 */
export function checkShape(rows) {
  const problems = [], seen = new Set();
  for (const row of rows) {
    if (seen.has(row.id)) problems.push(`${row.id}: id 가 두 번 나온다`);
    seen.add(row.id);
    if (!STATUSES.includes(row.status)) problems.push(`${row.id}: 판정 ${row.status} 은 ${STATUSES.join(" · ")} 가 아니다`);
    if (!IMPORTANCE.includes(row.imp)) problems.push(`${row.id}: 중요도 ${row.imp} 은 ${IMPORTANCE.join(" · ")} 가 아니다`);
    if (row.imp === "미정" && !["COVERED", "EXCLUDED"].includes(row.status)) problems.push(`${row.id}: 중요도 '미정'은 덮인 줄(COVERED · EXCLUDED)만 — ${row.status} 줄은 상 · 중 · 하를 매긴다`);
    if (!row.summary.trim()) problems.push(`${row.id}: 요약이 비었다`);
    for (const [what, pattern] of PRIVATE_PATTERNS) {
      for (const key of ["summary", "reason"]) if (pattern.test(row[key])) problems.push(`${row.id} ${key}: ${what}이(가) 들어 있다`);
    }
  }
  return problems;
}

/** (c) 뺀 줄(EXCLUDED)은 까닭이 있다 — 상 줄은 특히(시험이 상을 따로 본다). 지금은 모든 중요도에 같은 기준을 건다 */
export function checkExcluded(rows) {
  const problems = [];
  for (const row of rows) {
    if (row.status !== "EXCLUDED") { if (row.reason.trim()) problems.push(`${row.id}: 까닭(reason)은 EXCLUDED 줄에만 적는다(${row.status})`); continue; }
    if (row.reason.trim().length < 8) problems.push(`${row.id}: ${row.imp} 줄을 EXCLUDED 로 뺐는데 까닭이 없다 — 대상의 🚫 규칙 · HANDOFF 문장이나 원문의 '안 하기로 함'을 적는다`);
  }
  return problems;
}

/** 중요도별 MISSING 수 */
export function countMissing(rows) {
  const out = Object.fromEntries(IMPORTANCE.map((imp) => [imp, 0]));
  for (const row of rows) if (row.status === "MISSING") out[row.imp] = (out[row.imp] ?? 0) + 1;
  return out;
}

/** 판정 × 중요도 표 */
export function tally(rows) {
  const out = {};
  for (const row of rows) {
    out[row.imp] ??= Object.fromEntries(STATUSES.map((s) => [s, 0]));
    out[row.imp][row.status]++;
  }
  return out;
}

/** (b) MISSING 수는 기준선보다 늘 수 없다 · (d) 어긋남 수도 */
export function checkRatchet(missing, contradictions, baseline, label = "기준선") {
  const problems = [];
  for (const imp of IMPORTANCE) {
    const now = missing[imp] ?? 0, base = baseline?.missing?.[imp];
    if (typeof base !== "number") { problems.push(`${label}에 ${imp} MISSING 수가 없다`); continue; }
    if (now > base) problems.push(`${imp} MISSING ${now} > ${label} ${base} — 빠짐은 줄기만 한다(새 원문 항목은 덮거나 까닭을 적어 EXCLUDED 로)`);
  }
  if (typeof baseline?.contradictions !== "number") problems.push(`${label}에 어긋남 수가 없다`);
  else if (contradictions > baseline.contradictions) problems.push(`어긋남 ${contradictions} > ${label} ${baseline.contradictions} — 대상끼리 어긋난 곳은 하나씩 정해 지운다(늘리지 않는다)`);
  return problems;
}

/** (d) 어긋남 목록 — 한 곳마다 양쪽(둘 이상)과 각자 하는 말, 가리킴은 실제로 있다 */
export function checkContradictions(list, targets) {
  const problems = [], seen = new Set();
  if (!Array.isArray(list)) return ["어긋남 목록(items)이 배열이 아니다"];
  for (const item of list) {
    const id = item?.id ?? "(id 없음)";
    if (!item?.id) problems.push("어긋남에 id 가 없다");
    if (seen.has(id)) problems.push(`${id}: id 가 두 번 나온다`);
    seen.add(id);
    if (!item?.topic?.trim?.()) problems.push(`${id}: 무엇이 어긋나는지(topic)가 없다`);
    const sides = Array.isArray(item?.sides) ? item.sides : [];
    if (sides.length < 2) problems.push(`${id}: 양쪽(sides)이 둘 이상이어야 한다(${sides.length})`);
    sides.forEach((side, index) => {
      if (!side?.says?.trim?.()) problems.push(`${id} 쪽 ${index + 1}: 하는 말(says)이 없다`);
      const where = Array.isArray(side?.where) ? side.where : [];
      if (!where.length) problems.push(`${id} 쪽 ${index + 1}: 어디(where)가 없다`);
      for (const place of where) {
        if (/^[RXMH]:/.test(place)) { const why = pointerProblem(place, targets); if (why) problems.push(`${id} 쪽 ${index + 1} ${place}: ${why} — 한쪽을 지워 풀었으면 이 어긋남 줄도 지운다`); }
        else if (/^F:/.test(place)) { if (!existsSync(new URL(place.slice(2), ROOT))) problems.push(`${id} 쪽 ${index + 1} ${place}: 파일이 없다`); }
        else if (!/^원문 /.test(place)) problems.push(`${id} 쪽 ${index + 1} ${place}: 어디는 R: · X: · M: · H: · F:파일 · '원문 NN' 중 하나`);
      }
    });
    const targetSides = sides.filter((side) => (side?.where ?? []).some((place) => /^[RXMHF]:/.test(place)));
    if (sides.length >= 2 && !targetSides.length) problems.push(`${id}: 적어도 한쪽은 저장소 대상(R: · X: · M: · H: · F:)이어야 한다`);
  }
  return problems;
}

export function loadLedger(text = read(LEDGER_FILE)) { return parseLedger(text); }
export function loadContradictions(text = read(CONTRA_FILE)) { return JSON.parse(text); }
export function loadBaseline(text = read(BASELINE_FILE)) { return JSON.parse(text); }
