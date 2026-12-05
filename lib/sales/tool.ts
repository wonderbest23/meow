import { STATUS_WORDS } from "../agent/status-words";
import type { ArtifactStore } from "../artifacts/store";
import { koreanNumeralsToDigits, parseWonAmount } from "../plan-builder/answer-number";
import type { TalkTool, TalkToolContext } from "../talk/tools";
import { cleanCostName, mergeSalesMonth, resolveMonth, SALES_LIMITS, type SalesCost } from "./ledger";
import { ensureLedger, findLedger, readLedgerRows, SALES_STATE, writeLedgerRows } from "./store";
import { salesCard, salesSay } from "./view";

export { SALES_STATE };

/*
 * 자율 채팅의 매출 도구 — 운영자 + TALK_SALES_ENABLED=1 + 결과물 스위치일 때만 AI 에게 준다(app/api/talk/route.ts · lib/sales/config.ts).
 *   record_sales  손님 문장을 칸으로 읽어 넘긴다: 달(this_month · last_month · YYYY-MM) · 매출 · 비용(이름 · 금액). 금액은 '말한 그대로' 글.
 *                 코드가 ① 금액 글이 손님 말 안에 그대로 있는지(근거) ② 원으로 읽기 ③ 달 정하기를 한 뒤 장부에 적고, 계산 · 비교 · 제안이 든 카드 한 장을 낸다.
 *                 AI 가 더하거나 뺀 수(손님이 말하지 않은 금액)는 근거가 없어 거절된다. 칸에는 합계 · 남은 돈 · 비율 자리가 없다
 *   show_sales    이미 적은 달의 같은 카드를 다시 보인다(비교해 줘 · 요즘 어때)
 *   차례 끝      카드를 냈으면 차례가 끝난다 — AI 가 숫자를 다시 말하거나 계산하는 걸음이 없다. 말 없이 불렀으면 코드의 한 줄(salesSay)
 * 규칙 시험: scripts/sales-ledger.test.ts
 */
export type SalesDeps = { store: ArtifactStore };

const squash = (text: string) => text.replace(/\s+/g, "");
/** 금액 글이 손님 말 안에 그대로 있는가(띄어쓰기는 보지 않는다) */
const saidIt = (amount: string, said: readonly string[]) => { const needle = squash(amount); return needle.length > 0 && said.some((line) => squash(line).includes(needle)); };
/** 말한 금액 글 → 원. '약 · 대략 · 정도 · 쯤'은 떼고, 한글 숫자(삼백만 원)도 읽는다. 금액이 아니면 null */
export function saidAmount(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const plain = raw.trim().replace(/^(약|대략|거의|한)\s*/, "").replace(/\s*(정도|쯤|가량|남짓)$/, "").trim();
  const value = parseWonAmount(plain) ?? parseWonAmount(koreanNumeralsToDigits(plain));
  return value !== undefined && value <= SALES_LIMITS.amount ? value : null;
}

const DONE = "The card shows every number and 2-3 things to do, all calculated by 오늘창업's code from the saved ledger. Do not restate, round or calculate any number yourself. Your turn ends here.";
const ended = (result: unknown) => { const status = (result as { status?: unknown } | null)?.status; return status === "recorded" || status === "shown"; };
const SAVE_FAILED = { error: "could not save the sales ledger right now - nothing was saved; say so in one short line" };

function emitCard(context: TalkToolContext, card: ReturnType<typeof salesCard>, kind: "recorded" | "shown") {
  context.emit({ type: "card", card });
  context.turn?.say.push(salesSay(card, kind));
}

export function salesTools(deps: SalesDeps): TalkTool[] {
  return [
    {
      name: "record_sales", status: "ready", activity: STATUS_WORDS.command, ends: ended,
      when: "the founder, whose business is already running, tells you sales (매출) or costs for a month (for example 이번 달 매출 820만 원, 재료비 310만 원) - write them into their sales ledger (매출 장부); 오늘창업 then compares months and suggests what to fix",
      description: "Write one month of sales and costs into the founder's sales ledger (매출 장부, a mini app in 보관함) and show a card with the comparison to the previous month and 2-3 suggestions. Read the founder's sentence into fields only: `month` (this_month, last_month, or YYYY-MM when they name a month), `revenue` (the sales amount) and `costs` (each cost with its name and amount). Pass every amount exactly as the founder said it (for example \"820만 원\"); never add, subtract, round or convert numbers yourself and never pass a total or a profit - 오늘창업's code calculates totals, what is left, ratios and month-over-month changes, and picks the suggestions. Saying the same month again only replaces the fields given.",
      input_schema: { type: "object", properties: {
        month: { type: "string", description: "this_month, last_month, or YYYY-MM when the founder names the month" },
        revenue: { type: "string", description: "The sales amount exactly as the founder said it, for example 820만 원. Omit if they did not say it." },
        costs: { type: "array", description: "Each cost the founder named, as said. Omit if none.", items: { type: "object", properties: {
          name: { type: "string", description: "The cost's name in the founder's words, for example 재료비, 월세, 인건비" },
          amount: { type: "string", description: "The amount exactly as said, for example 310만 원" },
        }, required: ["name", "amount"] } },
      }, required: ["month"] },
      async run(context, input, callId) {
        const month = resolveMonth(input.month, context.now());
        if (!month) return { error: "month must be this_month, last_month or YYYY-MM, and not a month that has not come yet" };
        let revenue: number | null = null;
        if (input.revenue !== undefined && input.revenue !== null && input.revenue !== "") {
          if (typeof input.revenue !== "string" || !saidIt(input.revenue, context.said)) return { error: "revenue must be the amount exactly as the founder said it in their own words - do not calculate or convert it; nothing was saved" };
          revenue = saidAmount(input.revenue);
          if (revenue === null) return { error: "revenue is not an amount of money - ask the founder for the number; nothing was saved" };
        }
        const costs: SalesCost[] = [];
        for (const item of (Array.isArray(input.costs) ? input.costs : []).slice(0, SALES_LIMITS.costs)) {
          const one = (item ?? {}) as Record<string, unknown>;
          const name = cleanCostName(one.name);
          if (!name) return { error: "each cost needs a name in the founder's words; nothing was saved" };
          if (typeof one.amount !== "string" || !saidIt(one.amount, context.said)) return { error: `the amount for ${name} must be exactly as the founder said it - never pass a number you calculated (a total, what is left, a difference); nothing was saved` };
          const amount = saidAmount(one.amount);
          if (amount === null) return { error: `the amount for ${name} is not an amount of money; nothing was saved` };
          const same = costs.find((cost) => cost.name === name);
          if (same) same.amount = amount; else costs.push({ name, amount });
        }
        if (revenue === null && !costs.length) return { error: "nothing to record - pass the sales amount or at least one cost as the founder said it" };
        try {
          const ledger = await ensureLedger(deps.store, context.ownerHash, context.planId);
          if (ledger === "full") return { error: "the founder's 보관함 is full - nothing was saved; say so and suggest deleting old items" };
          const before = await readLedgerRows(deps.store, context.ownerHash, ledger.id);
          const saved = await writeLedgerRows(deps.store, context.ownerHash, ledger.id, mergeSalesMonth(before, { month, ...(revenue !== null ? { revenue } : {}), costs }, context.now().toISOString()));
          if (!saved) return SAVE_FAILED;
          // 카드는 저장소가 받아 적은 줄에서 만든다(R1)
          emitCard(context, salesCard(saved, month, callId, ledger.id), "recorded");
          return { status: "recorded", month, note: DONE };
        } catch { return SAVE_FAILED; }
      },
    },
    {
      name: "show_sales", status: "ready", activity: STATUS_WORDS.command, ends: ended,
      when: "the founder asks how sales are going, how this month compares, or what to fix in their running business, and you have not just recorded sales in this turn",
      description: "Show the sales ledger card for a month already recorded (default: the latest month): the comparison to the previous record and 2-3 suggestions, all calculated by code. Pass `month` only when the founder names one (this_month, last_month or YYYY-MM).",
      input_schema: { type: "object", properties: { month: { type: "string", description: "Optional: this_month, last_month or YYYY-MM" } } },
      async run(context, input, callId) {
        try {
          const ledger = await findLedger(deps.store, context.ownerHash, context.planId);
          const rows = ledger ? await readLedgerRows(deps.store, context.ownerHash, ledger.id) : [];
          if (!ledger || !rows.length) return { error: "nothing is recorded yet - ask the founder for this month's sales (매출) and main costs" };
          const month = input.month === undefined || input.month === "" ? rows.at(-1)!.month : resolveMonth(input.month, context.now());
          if (!month || !rows.some((row) => row.month === month)) return { error: `that month is not recorded; recorded months: ${rows.map((row) => row.month).join(", ")}` };
          emitCard(context, salesCard(rows, month, callId, ledger.id), "shown");
          return { status: "shown", month, note: DONE };
        } catch { return { error: "could not read the sales ledger right now - say so in one short line" }; }
      },
    },
  ];
}
