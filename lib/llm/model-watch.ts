import { MODEL_PRICES } from "./cost";
import { MODEL_NOTES } from "./model-notes";
import { MODEL_ROLES, type ModelRoleKey } from "./models";

/*
 * 공개 요금표를 읽어 우리 표와 견준다(부르는 곳: scripts/model-watch.mts · 규칙 시험 scripts/rule-model-map.test.ts).
 * 글만 받아 셈하는 순수 함수라 돈 · 열쇠 · 네트워크가 없다.
 */
export const PRICE_PAGE = "https://platform.claude.com/docs/en/about-claude/pricing.md";
export type PublicPrice = { model: string; label: string; input: number; output: number; cacheRead: number };

const FAMILIES = ["fable", "opus", "sonnet", "haiku"] as const;
const money = (cell: string | undefined) => {
  const found = (cell ?? "").match(/\$([\d.]+)/);
  return found ? Number(found[1]) : null;
};

/**
 * 첫 표(기본 요금)를 읽는다. 그만둔 모델 · 정해진 곳만 쓰는 모델 · 긴 글 요금 줄은 뺀다.
 * 표 모양이 바뀌어 거의 못 읽으면 던진다 — '새 소식 없음'으로 잘못 알리지 않게.
 */
export function readPrices(markdown: string): PublicPrice[] {
  const lines = markdown.split("\n");
  const head = lines.findIndex(line => line.startsWith("|") && /input/i.test(line) && /output/i.test(line) && /cache/i.test(line));
  const rows: PublicPrice[] = [];
  for (let at = head + 1; head >= 0 && at < lines.length && lines[at].startsWith("|"); at++) {
    const cells = lines[at].split("|").slice(1, -1).map(cell => cell.trim());
    const name = cells[0]?.match(/^Claude (Fable|Opus|Sonnet|Haiku) (\d+(?:\.\d+)?)(.*)$/);
    if (!name || /retired|limited availability|over [\d,]+ tokens/i.test(name[3])) continue;
    const input = money(cells[1]), cacheRead = money(cells[4]), output = money(cells[5]);
    if (input == null || output == null || cacheRead == null) continue;
    rows.push({ model: `claude-${name[1].toLowerCase()}-${name[2].replace(".", "-")}`, label: `Claude ${name[1]} ${name[2]}`, input, output, cacheRead });
  }
  if (rows.length < 3) throw new Error("요금표를 읽지 못했습니다(표 모양이 바뀐 듯합니다)");
  return rows;
}

const versionOf = (model: string) => (model.match(/-(\d+)(?:-(\d+))?$/)?.slice(1) ?? []).map(part => Number(part ?? 0));
const newer = (a: string, b: string) => {
  const x = versionOf(a), y = versionOf(b);
  return (x[0] ?? 0) - (y[0] ?? 0) || (x[1] ?? 0) - (y[1] ?? 0);
};
const familyOf = (model: string) => FAMILIES.find(family => model.startsWith(`claude-${family}-`));

export type WatchResult = {
  /** 요금표에 없는 새 모델 */
  unknown: PublicPrice[];
  /** 값이 달라진 모델 */
  changed: Array<{ model: string; was: string; now: string }>;
  /** 일마다 같은 계열의 더 새 모델 */
  upgrades: Array<{ role: string; work: string; model: string; newest: string; price: "더 쌈" | "값 같음" | "더 비쌈" }>;
};

const ROLES = Object.fromEntries(Object.entries(MODEL_ROLES).map(([role, { model }]) => [role, { model, work: MODEL_NOTES[role as ModelRoleKey].work }]));
export function compareModels(prices: PublicPrice[], known = MODEL_PRICES, roles: Record<string, { model: string; work: string }> = ROLES): WatchResult {
  const say = (row: { input: number; output: number; cacheRead: number }) => `입력 $${row.input} · 출력 $${row.output} · 다시 읽기 $${row.cacheRead}`;
  // 표에 없는 옛 모델(쓰지 않는 4.x)은 새 소식이 아니다 — 같은 계열에서 우리가 아는 것보다 새것만
  const unknown = prices.filter(row => known.filter(entry => familyOf(entry.prefix) === familyOf(row.model)).every(entry => newer(row.model, entry.prefix) > 0));
  const changed = prices.flatMap(row => {
    const entry = known.find(item => item.prefix === row.model);
    if (!entry || (entry.price.input === row.input && entry.price.output === row.output && entry.price.cacheRead === row.cacheRead)) return [];
    return [{ model: row.model, was: say(entry.price), now: say(row) }];
  });
  const upgrades = Object.entries(roles).flatMap(([role, { model, work }]) => {
    const own = prices.find(row => row.model === model);
    const newest = prices.filter(row => familyOf(row.model) === familyOf(model)).sort((a, b) => newer(b.model, a.model))[0];
    if (!own || !newest || newer(newest.model, model) <= 0) return [];
    const gap = newest.input + newest.output - (own.input + own.output);
    return [{ role, work, model, newest: newest.model, price: gap < 0 ? "더 쌈" as const : gap > 0 ? "더 비쌈" as const : "값 같음" as const }];
  });
  return { unknown, changed, upgrades };
}
