import { josa, prevName, salesAdvice } from "./advice";
import { cleanSalesRows, formatWon, monthLabel, salesSnapshot, type SalesMonth, type SalesSnapshot } from "./ledger";

/*
 * 화면에 보이는 매출 글 — 대화 카드(TalkSalesCard)와 장부 미니앱의 화면 자료(LedgerView)를 저장된 줄에서만 만든다.
 * 숫자는 모두 lib/sales/ledger.ts 가 계산한 값을 formatWon · % 로 쓴 것, 제안은 lib/sales/advice.ts 규칙 표의 글 그대로. 여기서 새 문장 · 새 숫자를 짓지 않는다.
 * 카드 생김새: components/talk-sales-card.tsx (참고 앱 실측 없음 — 비교 카드 틀을 빌림). 규칙 시험: scripts/sales-ledger.test.ts
 */
export type SalesCardRow = { label: string; value: string; change?: string };
export type TalkSalesCard = { kind: "sales"; id: string; title: string; line: string; artifactId: string; rows: SalesCardRow[]; advice: string[] };
export type LedgerMonthView = { month: string; label: string; rows: SalesCardRow[]; costs: SalesCardRow[] };
export type LedgerView = { latest: { title: string; line: string; advice: string[] } | null; months: LedgerMonthView[] };

const arrow = (value: number, unit: string) => (value > 0 ? `↑${value}${unit}` : value < 0 ? `↓${-value}${unit}` : "그대로");
const wonArrow = (value: number) => (value > 0 ? `↑${formatWon(value)}` : value < 0 ? `↓${formatWon(-value)}` : "그대로");

/** 매출 · 비용 · 남은 돈(손해) · 남는 비율 — 바뀐 폭은 앞 기록과 견줄 수 있을 때만 */
function rowsOf(s: SalesSnapshot): SalesCardRow[] {
  const { now, change } = s;
  const rows: SalesCardRow[] = [];
  if (now.revenue !== null) rows.push({ label: "매출", value: formatWon(now.revenue), ...(change?.revenuePct != null ? { change: arrow(change.revenuePct, "%") } : {}) });
  rows.push({ label: "비용", value: formatWon(now.cost), ...(change?.costPct != null ? { change: arrow(change.costPct, "%") } : {}) });
  if (now.profit !== null && now.profit < 0) rows.push({ label: "손해", value: formatWon(-now.profit) });
  else if (now.profit !== null) rows.push({ label: "남은 돈", value: formatWon(now.profit), ...(change?.profitDelta != null ? { change: wonArrow(change.profitDelta) } : {}) });
  if (now.margin !== null && now.profit !== null && now.profit >= 0) rows.push({ label: "남는 비율", value: `${now.margin}%`, ...(change?.marginPts != null && s.prev!.margin! >= 0 ? { change: arrow(change.marginPts, "%p") } : {}) });
  return rows;
}

/** 카드 한 줄 — 앞 기록과 견준 매출(바로 앞 달이면 '지난달') */
function lineOf(s: SalesSnapshot): string {
  if (s.now.revenue === null) return "매출은 아직 적지 않았어요.";
  if (!s.prev) return "처음 적은 달이에요.";
  const pct = s.change?.revenuePct;
  if (pct === null || pct === undefined) return `${josa(prevName(s), "은는")} 매출 기록이 없어 비교하지 못했어요.`;
  return pct > 0 ? `${prevName(s)}보다 매출 ${pct}% 늘었어요.` : pct < 0 ? `${prevName(s)}보다 매출 ${-pct}% 줄었어요.` : `${josa(prevName(s), "과와")} 매출이 같아요.`;
}

/** 대화 카드 — 그 달이 장부에 없으면 빈 카드 대신 예외(부르는 쪽이 저장한 뒤에만 부른다) */
export function salesCard(rows: readonly SalesMonth[], month: string, id: string, artifactId: string): TalkSalesCard {
  const snapshot = salesSnapshot(rows, month);
  if (!snapshot) throw new Error("SALES_MONTH_MISSING");
  return { kind: "sales", id, title: `${monthLabel(month)} 매출`, line: lineOf(snapshot), artifactId, rows: rowsOf(snapshot), advice: salesAdvice(snapshot).map((item) => item.text) };
}

/** 장부 미니앱의 화면 자료 — 최근 달이 위. 미니앱은 이 글을 그대로 그리기만 한다(lib/sales/miniapp-html.ts) */
export function ledgerView(raw: readonly SalesMonth[]): LedgerView {
  const rows = cleanSalesRows(raw);
  const months = rows.map((row) => {
    const s = salesSnapshot(rows, row.month)!;
    return { month: row.month, label: monthLabel(row.month, true), rows: rowsOf(s), costs: s.now.costs.map((item) => ({ label: item.name, value: formatWon(item.amount), ...(item.ratio !== null ? { change: `매출의 ${item.ratio}%` } : {}) })) };
  }).reverse();
  const last = rows.at(-1);
  const snapshot = last ? salesSnapshot(rows, last.month) : null;
  return { latest: last && snapshot ? { title: `${monthLabel(last.month, true)} 매출`, line: lineOf(snapshot), advice: salesAdvice(snapshot).map((item) => item.text) } : null, months };
}

/** AI 가 말 없이 도구만 불렀을 때 보일 한 줄(lib/talk/engine.ts speakIfSilent) */
export const salesSay = (card: TalkSalesCard, kind: "recorded" | "shown") => (kind === "recorded" ? `${josa(card.title, "을를")} 장부에 적었어요.` : `${card.title} 장부예요.`);

/** 대화 기록에 남은 카드를 다시 고른다(기기 · 서버 기록) — 모양 · 길이가 틀리면 버린다 */
export function cleanSalesCard(raw: Record<string, unknown>): TalkSalesCard | null {
  const text = (value: unknown, max: number) => (typeof value === "string" && value.length <= max ? value : null);
  const id = text(raw.id, 120), title = text(raw.title, 80), line = text(raw.line, 300);
  const artifactId = typeof raw.artifactId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.artifactId) ? raw.artifactId : null;
  if (!id || !title || !line || !artifactId) return null;
  const rows = (Array.isArray(raw.rows) ? raw.rows : []).flatMap((item): SalesCardRow[] => {
    const row = (item ?? {}) as Record<string, unknown>;
    const label = text(row.label, 20), value = text(row.value, 40), change = row.change === undefined ? undefined : text(row.change, 30);
    return label && value && change !== null ? [{ label, value, ...(change ? { change } : {}) }] : [];
  }).slice(0, 6);
  const advice = (Array.isArray(raw.advice) ? raw.advice : []).filter((item): item is string => typeof item === "string" && item.length > 0 && item.length <= 400).slice(0, 3);
  return rows.length ? { kind: "sales", id, title, line, artifactId, rows, advice } : null;
}
