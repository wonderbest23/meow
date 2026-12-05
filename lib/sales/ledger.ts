/*
 * 매출 장부의 계산 — 저장된 줄(달마다 매출 · 비용 칸)에서 모든 숫자를 코드가 만든다. AI 는 숫자를 계산하지 않는다(칸만 읽는다 — lib/sales/tool.ts).
 *   줄       { month: "YYYY-MM", revenue: 원 | null(아직 안 말함), costs: [{ name, amount: 원 }] } — 같은 달을 다시 말하면 말한 칸만 덮는다
 *   계산     비용 합 · 남은 돈(매출 − 비용) · 남는 비율 · 비용 칸 비율 · 앞 기록과의 차이 · 바뀐 비율(%) · 비율 차이(%p) · 연속 감소 달 수
 *   반올림   비율은 모두 정수 %(Math.round). 비율 차이는 '보이는 정수 비율'끼리의 차 — 보이는 앞 값 + 차이 = 보이는 이번 값(왕복)
 *   앞 기록  바로 앞에 기록된 달(건너뛴 달이 있으면 그 달 이름으로 — '지난달'은 정말 바로 앞 달일 때만)
 * 아무것도 가져오지 않는 순수 모듈 — 화면 · 서버 · 시험이 같이 쓴다. 규칙 시험: scripts/sales-ledger.test.ts
 */
export type SalesCost = { name: string; amount: number };
export type SalesMonth = { month: string; revenue: number | null; costs: SalesCost[]; at: string };

export const SALES_LIMITS = { months: 36, costs: 10, name: 20, amount: 1_000_000_000_000 } as const;

const comma = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** 원 → 읽기 쉬운 글: 8,200,000 → '820만 원' · 123,450,000 → '1억 2,345만 원' · 8,205,000 → '820만 5,000원' · 0 → '0원'. 음수는 받지 않는다(부르는 쪽이 절댓값으로) */
export function formatWon(value: number): string {
  const won = Math.max(0, Math.round(value));
  const eok = Math.floor(won / 100_000_000), man = Math.floor((won % 100_000_000) / 10_000), rest = won % 10_000;
  const parts = [eok ? `${comma(eok)}억` : "", man ? `${comma(man)}만` : ""].filter(Boolean);
  if (!parts.length) return `${comma(rest)}원`;
  return rest ? `${parts.join(" ")} ${comma(rest)}원` : `${parts.join(" ")} 원`;
}

/** 정수 비율(%) — 나누는 값이 0 이하면 null */
export const percent = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part * 100) / whole) || 0 : null); // -0 → 0

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
/** 한국 시각의 이번 달 */
export function koreaMonth(now: Date): string {
  const korea = new Date(now.getTime() + 9 * 3_600_000);
  return `${korea.getUTCFullYear()}-${String(korea.getUTCMonth() + 1).padStart(2, "0")}`;
}
const shift = (month: string, by: number) => {
  const [year, mon] = month.split("-").map(Number);
  const index = year * 12 + (mon - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
};
/** a 에서 b 까지 몇 달인가(같은 달 0) */
export function monthGap(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number), [by, bm] = b.split("-").map(Number);
  return (by * 12 + bm) - (ay * 12 + am);
}
/**
 * AI 가 넘긴 달 → 'YYYY-MM'. this_month · last_month 는 한국 시각으로 코드가 정한다. 모양이 다르거나 아직 오지 않은 달이면 null.
 */
export function resolveMonth(input: unknown, now: Date): string | null {
  const current = koreaMonth(now);
  if (input === undefined || input === null || input === "" || input === "this_month") return current;
  if (input === "last_month") return shift(current, -1);
  if (typeof input !== "string" || !MONTH.test(input.trim())) return null;
  const month = input.trim();
  return monthGap(month, current) >= 0 && Number(month.slice(0, 4)) >= 2000 ? month : null;
}

/** 'YYYY-MM' → '11월' (withYear 면 '2026년 11월') */
export function monthLabel(month: string, withYear = false): string {
  const [year, mon] = month.split("-");
  return withYear ? `${year}년 ${Number(mon)}월` : `${Number(mon)}월`;
}

/** 비용 이름 — 손님 말의 낱말. 숫자는 지운다(화면의 숫자는 모두 계산한 값이어야 해서) · 20자 */
export function cleanCostName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f<>"'`]/g, " ").replace(/\d+/g, "").replace(/[,.:;·]+/g, " ").replace(/\s+/g, " ").trim().slice(0, SALES_LIMITS.name).trim();
}
const amountOk = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= SALES_LIMITS.amount;

/** 저장소 · 기기에서 읽은 줄을 다시 고른다 — 모양이 틀린 줄 · 칸은 버리고, 달마다 하나(뒤의 것), 달 순서, 최근 36달 */
export function cleanSalesRows(raw: unknown): SalesMonth[] {
  const byMonth = new Map<string, SalesMonth>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const row = (item ?? {}) as Record<string, unknown>;
    if (typeof row.month !== "string" || !MONTH.test(row.month)) continue;
    const revenue = row.revenue === null || row.revenue === undefined ? null : amountOk(row.revenue) ? row.revenue : undefined;
    if (revenue === undefined) continue;
    const costs: SalesCost[] = [];
    for (const cost of Array.isArray(row.costs) ? row.costs : []) {
      const one = (cost ?? {}) as Record<string, unknown>;
      const name = cleanCostName(one.name);
      if (!name || !amountOk(one.amount) || costs.some((other) => other.name === name)) continue;
      costs.push({ name, amount: one.amount });
    }
    if (revenue === null && !costs.length) continue;
    byMonth.set(row.month, { month: row.month, revenue, costs: costs.slice(0, SALES_LIMITS.costs), at: typeof row.at === "string" ? row.at.slice(0, 40) : "" });
  }
  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-SALES_LIMITS.months);
}

/** 한 달 기록을 더한다 — 같은 달이면 말한 칸만 덮는다(매출을 말했으면 매출, 비용은 이름이 같은 칸만 바꾸고 새 이름은 뒤에) */
export function mergeSalesMonth(rows: readonly SalesMonth[], entry: { month: string; revenue?: number | null; costs: SalesCost[] }, at: string): SalesMonth[] {
  const before = rows.find((row) => row.month === entry.month);
  const costs = before ? before.costs.map((cost) => ({ ...cost })) : [];
  for (const cost of entry.costs) {
    const same = costs.find((other) => other.name === cost.name);
    if (same) same.amount = cost.amount; else costs.push({ ...cost });
  }
  const revenue = entry.revenue !== undefined && entry.revenue !== null ? entry.revenue : before?.revenue ?? null;
  return cleanSalesRows([...rows.filter((row) => row.month !== entry.month), { month: entry.month, revenue, costs, at }]);
}

export type SalesFigures = {
  month: string;
  revenue: number | null;
  /** 비용 칸들의 합 */
  cost: number;
  /** 매출 − 비용 (매출을 아직 모르면 null) */
  profit: number | null;
  /** 남는 비율 = 남은 돈 ÷ 매출 (정수 %) */
  margin: number | null;
  /** 비용 비율 = 비용 ÷ 매출 (정수 %) */
  costRatio: number | null;
  costs: Array<SalesCost & { ratio: number | null }>;
};
export function monthFigures(row: SalesMonth): SalesFigures {
  const cost = row.costs.reduce((sum, item) => sum + item.amount, 0);
  const profit = row.revenue === null ? null : row.revenue - cost;
  return {
    month: row.month, revenue: row.revenue, cost, profit,
    margin: row.revenue !== null && profit !== null ? percent(profit, row.revenue) : null,
    costRatio: row.revenue !== null ? percent(cost, row.revenue) : null,
    costs: row.costs.map((item) => ({ ...item, ratio: row.revenue !== null ? percent(item.amount, row.revenue) : null })),
  };
}

export type SalesCostChange = { name: string; amount: number; before: number; delta: number; pct: number | null; ratio: number | null; ratioBefore: number | null; ratioPts: number | null };
export type SalesChange = {
  revenueDelta: number | null; revenuePct: number | null;
  costDelta: number; costPct: number | null;
  profitDelta: number | null;
  /** 남는 비율 차이(%p) — 보이는 정수 비율끼리의 차 */
  marginPts: number | null;
  costRatioPts: number | null;
  costs: SalesCostChange[];
};
export function compareFigures(now: SalesFigures, prev: SalesFigures): SalesChange {
  const revenueDelta = now.revenue !== null && prev.revenue !== null ? now.revenue - prev.revenue : null;
  const costDelta = now.cost - prev.cost;
  return {
    revenueDelta, revenuePct: revenueDelta !== null && prev.revenue !== null ? percent(revenueDelta, prev.revenue) : null,
    costDelta, costPct: percent(costDelta, prev.cost),
    profitDelta: now.profit !== null && prev.profit !== null ? now.profit - prev.profit : null,
    marginPts: now.margin !== null && prev.margin !== null ? now.margin - prev.margin : null,
    costRatioPts: now.costRatio !== null && prev.costRatio !== null ? now.costRatio - prev.costRatio : null,
    costs: now.costs.flatMap((item): SalesCostChange[] => {
      const before = prev.costs.find((other) => other.name === item.name);
      if (!before) return [];
      return [{ name: item.name, amount: item.amount, before: before.amount, delta: item.amount - before.amount, pct: percent(item.amount - before.amount, before.amount),
        ratio: item.ratio, ratioBefore: before.ratio, ratioPts: item.ratio !== null && before.ratio !== null ? item.ratio - before.ratio : null }];
    }),
  };
}

export type SalesSnapshot = {
  now: SalesFigures;
  /** 바로 앞에 기록된 달(없으면 null) */
  prev: SalesFigures | null;
  /** 앞 기록과 몇 달 떨어졌나(1 = 지난달) */
  gap: number | null;
  change: SalesChange | null;
  /** 매출이 바로 앞 달보다 줄어든 것이 몇 번 이어졌나(달을 건너뛰면 끊긴다) */
  streak: number;
  /** 연속 감소가 시작된 달(streak ≥ 1 일 때) */
  streakFrom: SalesFigures | null;
  /** 가장 큰 비용 칸 */
  top: (SalesCost & { ratio: number | null }) | null;
};

/** 그 달의 계산 묶음 — 그 달이 없으면 null */
export function salesSnapshot(rows: readonly SalesMonth[], month: string): SalesSnapshot | null {
  const sorted = cleanSalesRows(rows);
  const index = sorted.findIndex((row) => row.month === month);
  if (index < 0) return null;
  const figures = sorted.map(monthFigures);
  const now = figures[index], prev = figures[index - 1] ?? null;
  let streak = 0;
  for (let at = index; at > 0; at--) {
    const a = figures[at], b = figures[at - 1];
    if (a.revenue === null || b.revenue === null || a.revenue >= b.revenue || monthGap(b.month, a.month) !== 1) break;
    streak += 1;
  }
  const top = now.costs.reduce<SalesFigures["costs"][number] | null>((best, item) => (!best || item.amount > best.amount ? item : best), null);
  return { now, prev, gap: prev ? monthGap(prev.month, now.month) : null, change: prev ? compareFigures(now, prev) : null, streak, streakFrom: streak ? figures[index - streak] : null, top };
}
