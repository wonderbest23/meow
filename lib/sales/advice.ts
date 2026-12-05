import { formatWon, monthLabel, type SalesSnapshot } from "./ledger";

/*
 * 할 일 제안 규칙 표 — 계산된 숫자(lib/sales/ledger.ts salesSnapshot)만 보고 고른다. AI 가 제안을 짓지 않는다(말로 다듬을 수만 있다).
 *   줄마다  id · 무게(높을수록 먼저) · 조건(숫자) · 글(숫자는 묶음의 값을 formatWon · % 로 쓴 것뿐 — 고정된 숫자를 글에 쓰지 않는다)
 *   고르기  조건이 맞는 줄을 무게 순으로 셋까지. 둘이 안 되면 채움 줄(pad — 언제나 맞음)로 채운다 → 늘 2~3개
 *   업종마다 줄을 덧붙이지 않는다 — 비용 칸 이름은 손님이 말한 이름을 그대로 쓴다(재료비 · 월세 · 수수료 …)
 * 규칙 시험: scripts/sales-ledger.test.ts (R1: 제안 글의 숫자도 저장된 줄에서 계산한 값 · R4: 숫자 조건대로 2~3개)
 */
export type SalesAdvice = { id: string; text: string };
type Rule = { id: string; weight: number; pad?: true; when(s: SalesSnapshot): boolean; say(s: SalesSnapshot): string };

/** 받침에 맞춘 조사 — 이/가 · 은/는 · 을/를 · 과/와 */
export function josa(word: string, pair: "이가" | "은는" | "을를" | "과와"): string {
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  const batchim = code >= 0 && code <= 11171 ? code % 28 !== 0 : false;
  return `${word}${batchim ? pair[0] : pair[1]}`;
}
/** 앞 기록의 이름 — 바로 앞 달이면 '지난달', 아니면 그 달 이름 */
export const prevName = (s: SalesSnapshot) => (!s.prev ? "" : s.gap === 1 ? "지난달" : monthLabel(s.prev.month, s.prev.month.slice(0, 4) !== s.now.month.slice(0, 4)));

const abs = Math.abs;
/** 비용 칸 가운데 비율이 가장 많이 오른 것(5%p 이상) */
const ratioJump = (s: SalesSnapshot) => (s.change?.costs ?? []).filter((item) => item.ratioPts !== null && item.ratioPts >= 5).sort((a, b) => b.ratioPts! - a.ratioPts!)[0] ?? null;
/** 비용 칸 가운데 금액이 가장 크게 오른 것(20% 이상 · 10만 원 이상) — 비율 상승으로 이미 말한 칸은 뺀다 */
const amountJump = (s: SalesSnapshot) => (s.change?.costs ?? []).filter((item) => item.pct !== null && item.pct >= 20 && item.delta >= 100_000 && item.name !== ratioJump(s)?.name).sort((a, b) => b.delta - a.delta)[0] ?? null;
const small = (s: SalesSnapshot) => Boolean(s.change && (s.change.revenuePct === null || abs(s.change.revenuePct) < 10) && (s.change.marginPts === null || abs(s.change.marginPts) < 5));

export const SALES_ADVICE_RULES: readonly Rule[] = [
  {
    id: "loss", weight: 100,
    when: (s) => s.now.profit !== null && s.now.profit < 0 && Boolean(s.top),
    say: (s) => `이번 달은 ${formatWon(-s.now.profit!)} 손해예요. 가장 큰 비용인 ${s.top!.name}(${formatWon(s.top!.amount)})부터 줄일 방법을 하나 정해 봐요.`,
  },
  {
    id: "revenue_down_streak", weight: 95,
    when: (s) => s.streak >= 3 && s.streakFrom?.revenue != null && s.now.revenue !== null,
    say: (s) => `매출이 ${s.streak}달 연속 줄었어요(${formatWon(s.streakFrom!.revenue!)} → ${formatWon(s.now.revenue!)}). 단골 몇 분께 요즘 덜 오시는 까닭을 직접 여쭤보고, 이번 달 안에 새 손님을 부를 행사 하나를 정해 봐요.`,
  },
  {
    id: "margin_drop", weight: 90,
    when: (s) => s.change?.marginPts != null && s.change.marginPts <= -5 && s.prev!.margin! >= 0 && s.now.margin! >= 0,
    say: (s) => `남는 비율이 ${s.prev!.margin}%에서 ${s.now.margin}%로 ${abs(s.change!.marginPts!)}%p 떨어졌어요. 값을 올리지 않았다면 늘어난 비용 칸이나 할인부터 살펴봐요.`,
  },
  {
    id: "cost_ratio_up", weight: 85,
    when: (s) => Boolean(ratioJump(s)),
    say: (s) => { const item = ratioJump(s)!; return `${item.name} 비율이 매출의 ${item.ratioBefore}%에서 ${item.ratio}%로 올랐어요. 거래처에 단가를 다시 물어보거나 다른 곳 견적을 한 번 받아 봐요.`; },
  },
  {
    id: "cost_total_up", weight: 80,
    when: (s) => !ratioJump(s) && s.change?.costRatioPts != null && s.change.costRatioPts >= 5,
    say: (s) => `비용이 매출의 ${s.prev!.costRatio}%에서 ${s.now.costRatio}%로 올랐어요. 새로 생긴 비용이 꼭 필요한지 하나씩 따져 봐요.`,
  },
  {
    id: "cost_item_jump", weight: 75,
    when: (s) => Boolean(amountJump(s)),
    say: (s) => { const item = amountJump(s)!; return `${josa(item.name, "이가")} ${formatWon(item.before)}에서 ${formatWon(item.amount)}로 ${item.pct}% 늘었어요. 왜 늘었는지 영수증을 한 번 맞춰 봐요.`; },
  },
  {
    id: "revenue_down", weight: 70,
    when: (s) => s.streak < 3 && s.change?.revenuePct != null && s.change.revenuePct <= -10,
    say: (s) => `매출이 ${prevName(s)}보다 ${abs(s.change!.revenuePct!)}% 줄었어요. 손님 수가 줄었는지, 한 번에 쓰는 돈이 줄었는지 나눠 보면 고칠 곳이 보여요. 이번 주에 하나만 골라 봐요.`,
  },
  {
    id: "revenue_up_margin_down", weight: 65,
    when: (s) => s.change?.revenuePct != null && s.change.revenuePct >= 10 && s.change.marginPts != null && s.change.marginPts <= -3,
    say: (s) => `매출은 ${s.change!.revenuePct}% 늘었는데 남는 비율은 ${abs(s.change!.marginPts!)}%p 줄었어요. 많이 팔린 것이 남는 게 적은 상품은 아닌지 봐요.`,
  },
  {
    id: "revenue_up", weight: 50,
    when: (s) => s.change?.revenuePct != null && s.change.revenuePct >= 10 && (s.change.marginPts === null || s.change.marginPts > -3),
    say: (s) => `매출이 ${prevName(s)}보다 ${s.change!.revenuePct}% 늘었어요. 무엇이 잘됐는지 한 줄로 적어 두고 다음 달에도 그대로 해 봐요.`,
  },
  {
    id: "big_cost_share", weight: 45,
    when: (s) => s.top?.ratio != null && s.top.ratio >= 40 && s.now.profit !== null && s.now.profit >= 0,
    say: (s) => `${josa(s.top!.name, "이가")} 매출의 ${s.top!.ratio}%로 가장 큰 비용이에요. 이 칸부터 줄일 방법을 하나 찾아봐요.`,
  },
  {
    id: "no_costs", weight: 40,
    when: (s) => s.now.revenue !== null && !s.now.costs.length,
    say: () => "비용도 알려 주시면 남는 돈과 남는 비율을 계산해 드려요. 재료비 · 월세 · 인건비처럼 큰 것부터 말씀해 주세요.",
  },
  {
    id: "no_revenue", weight: 40,
    when: (s) => s.now.revenue === null,
    say: () => "이번 달 매출도 알려 주시면 남는 돈을 계산해 드려요.",
  },
  {
    id: "first_month", weight: 30,
    when: (s) => !s.prev,
    say: () => "다음 달 매출도 말씀해 주시면 이번 달과 비교해서 고칠 곳을 찾아 드려요.",
  },
  {
    id: "steady", weight: 20,
    when: (s) => small(s) && Boolean(s.top),
    say: (s) => `${josa(prevName(s), "과와")} 비교해 큰 변화는 없어요. 가장 큰 비용인 ${s.top!.name}의 단가를 다른 곳과 한 번 견줘 봐요.`,
  },
  {
    id: "keep_record", weight: 10, pad: true,
    when: () => true,
    say: () => "다음 달에도 매출과 비용을 알려 주시면 달마다 바뀐 점을 짚어 드려요.",
  },
  {
    id: "note_days", weight: 5, pad: true,
    when: () => true,
    say: () => "장사가 잘된 날과 안된 날을 한두 개씩 적어 두면 다음 비교 때 까닭을 찾기 쉬워요.",
  },
];

/** 그 달의 제안 2~3개 — 규칙 표에서만 */
export function salesAdvice(snapshot: SalesSnapshot | null): SalesAdvice[] {
  if (!snapshot) return [];
  const byWeight = [...SALES_ADVICE_RULES].sort((a, b) => b.weight - a.weight);
  const picked = byWeight.filter((rule) => !rule.pad && rule.when(snapshot)).slice(0, 3);
  for (const rule of byWeight) { if (picked.length >= 2) break; if (rule.pad && rule.when(snapshot)) picked.push(rule); }
  return picked.map((rule) => ({ id: rule.id, text: rule.say(snapshot) }));
}
