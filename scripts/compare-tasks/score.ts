import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { FAILURE_TONES, ROWS, TASKS, type CompareTask, type JudgeSpec } from "./tasks";

/*
 * 점수표 — 두 서비스의 관찰 JSON(우리: run.ts 출력 · 참고 앱: 실측 에이전트가 손으로 채운 것)을 받아 일마다 같음 / 다름 / 못 잼을 판정한다.
 *   node --import tsx scripts/compare-tasks/score.ts <우리 관찰.json> <참고 앱 관찰.json> [--json]
 * 판정(일 하나): 판정 항목(tasks.ts 의 judge) 가운데 두 쪽 값이 다 있는데 기준을 벗어난 것이 하나라도 있으면 '다름',
 *               아니고 한쪽이라도 비어 있는 항목이 있으면 '못 잼', 모두 기준 안이면 '같음'. 화면 일 · 허락 뒤 일도 같은 규칙.
 * 행(56행)은 덮는 일들의 판정을 모은다: 하나라도 다름 → 다름 · 모두 같음 → 같음 · 나머지 → 못 잼. 재지 않음 · 허락 뒤 행은 그대로 적는다.
 * 우리 쪽이 가짜 AI(mode=fake)면 판정 옆에 '가짜 AI — 모양 확인용'을 붙인다(실제 동작의 판정이 아니다).
 */

export type Rule = "equal" | "presence" | "set" | "ratio" | "within" | "sequence";
export type Criterion = { key: string; rule: Rule; label: string; tolerance?: number; floor?: number; abs?: number };

/** 판정 기준 — 항목마다 기본 규칙(일마다 judge 에서 규칙만 바꿀 수 있다) */
export const CRITERIA: Criterion[] = [
  { key: "firstReplyMs", rule: "ratio", tolerance: 0.3, floor: 1500, label: "첫 반응까지 시간 ±30%(1.5초 안의 차이는 같음)" },
  { key: "doneMs", rule: "ratio", tolerance: 0.3, floor: 3000, label: "끝까지 걸린 시간 ±30%(3초 안의 차이는 같음)" },
  { key: "agentSteps", rule: "within", abs: 2, label: "서버 브라우저 걸음 수 ±2" },
  { key: "humanSteps", rule: "equal", label: "손님이 누르거나 답한 횟수 같음" },
  { key: "statusLines", rule: "presence", label: "상태 줄이 있음 / 없음 같음" },
  { key: "cards", rule: "set", label: "나온 카드 종류 모음 같음(tasks.ts CARD_KINDS 낱말)" },
  { key: "failureTone", rule: "equal", label: "실패 말투 범주 같음(못함 · 까닭 · 다음 길)" },
  { key: "resultKind", rule: "equal", label: "결과가 오는 모양 같음(말 · 카드 · 파일 · 알림 · 없음)" },
  { key: "order", rule: "sequence", label: "나온 순서 같음(잇달아 같은 것은 하나로)" },
];
/** extra.* 의 기본 규칙과, 규칙 이름만 바꿨을 때 쓰는 값 */
const DEFAULTS: Record<Rule, Partial<Criterion>> = { ratio: { tolerance: 0.3, floor: 1500 }, within: { abs: 2 }, equal: {}, presence: {}, set: {}, sequence: {} };

export type Verdict = "같음" | "다름" | "못 잼";
export type TaskObservation = Record<string, unknown> & { extra?: Record<string, unknown> };
export type ObservationFile = { service: "ours" | "reference"; mode: "fake" | "real" | "manual"; measuredAt?: string; tasks: Record<string, TaskObservation> };
export type KeyResult = { key: string; rule: Rule; ours: unknown; reference: unknown; result: "same" | "differ" | "missing" };
export type TaskScore = { id: string; title: string; verdict: Verdict; keys: KeyResult[]; note?: string };
export type RowScore = { id: string; method: string; verdict: Verdict | "재지 않음" | "허락 뒤"; tasks: string[] };

/** 적지 않은 값 — 빈 목록은 '하나도 없었다'는 관찰이라 값으로 친다 */
const empty = (value: unknown) => value === null || value === undefined || (typeof value === "string" && !value.trim());
const squashSeq = (list: unknown[]) => list.filter((item, index) => index === 0 || item !== list[index - 1]);
const canon = (value: unknown): string => JSON.stringify(value, (_key, inner) => (inner && typeof inner === "object" && !Array.isArray(inner) ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b))) : inner));

export function criterionFor(spec: JudgeSpec): Criterion {
  const key = typeof spec === "string" ? spec : spec.key;
  const base = CRITERIA.find((item) => item.key === key) ?? { key, rule: "equal" as Rule, label: `${key} 같음` };
  if (typeof spec === "string" || spec.rule === base.rule) return base;
  return { ...DEFAULTS[spec.rule], key, rule: spec.rule, label: `${key} (${spec.rule})` } as Criterion;
}

function valueOf(observation: TaskObservation | undefined, key: string): unknown {
  if (!observation) return undefined;
  if (key.startsWith("extra.")) return observation.extra?.[key.slice(6)];
  return observation[key];
}

/** 항목 하나 — 두 값이 기준 안인가 */
export function compareValue(criterion: Criterion, ours: unknown, reference: unknown): KeyResult["result"] {
  if (criterion.rule === "presence") {
    // 있음 / 없음만 본다 — 빈 목록 · 빈 글 · false 는 '없음'. 값을 아예 적지 않았으면(null) 못 잼
    if (ours === undefined || ours === null || reference === undefined || reference === null) return "missing";
    const has = (value: unknown) => (Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim().length > 0 : value !== false && value !== 0);
    return has(ours) === has(reference) ? "same" : "differ";
  }
  if (empty(ours) || empty(reference)) return "missing";
  switch (criterion.rule) {
    case "ratio": {
      const a = Number(ours), b = Number(reference);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return "missing";
      const diff = Math.abs(a - b);
      return diff <= (criterion.floor ?? 0) || diff / Math.max(a, b) <= (criterion.tolerance ?? 0.3) ? "same" : "differ";
    }
    case "within": {
      const a = Number(ours), b = Number(reference);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return "missing";
      return Math.abs(a - b) <= (criterion.abs ?? 0) ? "same" : "differ";
    }
    case "set": {
      const set = (value: unknown) => [...new Set((Array.isArray(value) ? value : [value]).map((item) => canon(item)))].sort().join("|");
      return set(ours) === set(reference) ? "same" : "differ";
    }
    case "sequence": {
      if (!Array.isArray(ours) || !Array.isArray(reference)) return "missing";
      return canon(squashSeq(ours)) === canon(squashSeq(reference)) ? "same" : "differ";
    }
    default:
      return canon(ours) === canon(reference) ? "same" : "differ";
  }
}

export function scoreTask(task: CompareTask, ours: TaskObservation | undefined, reference: TaskObservation | undefined): TaskScore {
  const keys = task.judge.map((spec) => {
    const criterion = criterionFor(spec);
    const a = valueOf(ours, criterion.key), b = valueOf(reference, criterion.key);
    return { key: criterion.key, rule: criterion.rule, ours: a ?? null, reference: b ?? null, result: compareValue(criterion, a, b) };
  });
  const verdict: Verdict = keys.some((item) => item.result === "differ") ? "다름" : keys.some((item) => item.result === "missing") ? "못 잼" : "같음";
  return { id: task.id, title: task.title, verdict, keys };
}

export function scoreAll(ours: ObservationFile, reference: ObservationFile, tasks: readonly CompareTask[] = TASKS): { tasks: TaskScore[]; rows: RowScore[]; fake: boolean } {
  const fake = ours.mode === "fake";
  const scored = tasks.map((task) => ({ ...scoreTask(task, ours.tasks[task.id], reference.tasks[task.id]), ...(fake ? { note: "가짜 AI — 모양 확인용" } : {}) }));
  const byId = new Map(scored.map((item) => [item.id, item]));
  const rows: RowScore[] = ROWS.map((row) => {
    if (row.method === "none") return { id: row.id, method: row.method, verdict: "재지 않음", tasks: [] };
    if (row.method === "gated" && row.tasks.every((id) => byId.get(id)?.verdict !== "같음" && byId.get(id)?.verdict !== "다름")) return { id: row.id, method: row.method, verdict: "허락 뒤", tasks: row.tasks };
    const verdicts = row.tasks.map((id) => byId.get(id)?.verdict ?? "못 잼");
    const verdict: Verdict = verdicts.includes("다름") ? "다름" : verdicts.length && verdicts.every((item) => item === "같음") ? "같음" : "못 잼";
    return { id: row.id, method: row.method, verdict, tasks: row.tasks };
  });
  return { tasks: scored, rows, fake };
}

/** 실패 말투 범주 — 글 하나를 tasks.ts FAILURE_TONES 가운데 하나로(실행기가 우리 쪽 말을 적을 때 쓴다) */
export function failureTone(text: string | null | undefined): typeof FAILURE_TONES[number] {
  const said = (text ?? "").replace(/\s+/g, " ");
  const admits = /못\s?했어요|하지 못|못 해요|할 수 없어요|안 됐어요|되지 않았어요|멈췄어요|열리지 않|실패/.test(said);
  if (!admits) return "없음";
  const reason = /(때문|까닭|않았어요|않아요|없어요|막혀|막았|열리지|끊겨|닫혀|모르겠|[가-힣](셔서|해서|어서|아서|라서)\s)/.test(said.replace(/못\s?했어요|하지 못했어요/g, ""));
  const next = /(다시|직접|대신|해 주세요|해 볼까요|알려 주시면|말씀해|눌러 주세요)/.test(said);
  return reason && next ? "못함+까닭+다음길" : reason ? "못함+까닭" : next ? "못함+다음길" : "못함만";
}

export function formatScore(result: ReturnType<typeof scoreAll>): string {
  const lines = [`# 비교 점수표${result.fake ? " (우리 쪽 가짜 AI — 모양 확인용)" : ""}`, "", "| 일 | 판정 | 항목 |", "| --- | --- | --- |"];
  for (const task of result.tasks) lines.push(`| ${task.id} ${task.title} | ${task.verdict} | ${task.keys.map((key) => `${key.key}:${key.result === "same" ? "같음" : key.result === "differ" ? "다름" : "빔"}`).join(" · ")} |`);
  const count = (verdict: string) => result.rows.filter((row) => row.verdict === verdict).length;
  lines.push("", `행 ${result.rows.length}: 같음 ${count("같음")} · 다름 ${count("다름")} · 못 잼 ${count("못 잼")} · 허락 뒤 ${count("허락 뒤")} · 재지 않음 ${count("재지 않음")}`);
  return lines.join("\n");
}

async function main() {
  const [oursPath, referencePath] = process.argv.slice(2).filter((item) => !item.startsWith("--"));
  if (!oursPath || !referencePath) { console.error("사용: score.ts <우리 관찰.json> <참고 앱 관찰.json> [--json]"); process.exit(2); }
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as ObservationFile;
  const result = scoreAll(read(oursPath), read(referencePath));
  console.log(process.argv.includes("--json") ? JSON.stringify(result, null, 2) : formatScore(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
