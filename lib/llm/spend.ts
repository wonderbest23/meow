import { krwPerUsd, MODEL_PRICES, priceFor, rowCostUsd, webSearchCostUsd } from "./cost";
import { currentUsageContext } from "./usage-context-reader";

/*
 * AI 를 부를 때마다 값을 먼저 잡고, 끝나면 실제로 든 값으로 바꾼다.
 *
 * 왜(2026-12-27 독립 검토 3차): 일마다 정한 어림값으로 세면 손님이 아주 긴 글을 보낼 때 실제 값이 어림의 몇 배가 된다
 * (장 하나 200원으로 셌는데 15만 자를 보내면 약 870원). 그래서 부르는 자리에서, 정말 보내는 글의 길이와 받을 수 있는 가장 긴 답으로 잡는다.
 * 끝을 두는 쪽은 문맥에 계량기(meter)를 건다(lib/plan-builder/free-plan.ts planMeter). 걸지 않은 호출은 예전과 똑같이 나간다.
 * AI 회사를 부르는 자리(complete.ts · tool-turn.ts)는 모두 여기를 지난다 — 규칙 시험 scripts/rule-plan-work-end.test.ts
 */
export type SpendMeter = {
  /** 이만큼(원)을 잡는다. 못 잡으면 null — 부르지 않는다. 잡으면 실제 값으로 바꾸는 함수를 준다 */
  hold(krw: number): Promise<((real: number) => Promise<void>) | null>;
};

type CallUsage = { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number; webSearchRequests?: number };
type CallEnd = { ok: boolean; usage?: CallUsage | null; failure?: string };

/** AI 회사가 받지 않고 돌려보낸 답 — 쓴 양(usage)도 오지 않았으면 값이 나가지 않았다. 여기 없는 까닭(끊음 · 시간 초과 · 모름)은 나갔을 수 있다고 본다 */
const NOT_CHARGED = new Set(["quota_exhausted", "rate_limited", "unavailable", "invalid_request", "authentication"]);
/** 답을 받다가 끊겼다 — 알려 온 양이 전부가 아닐 수 있다(broken: 흘려 받던 글이 끝 표시 없이 끊김) */
const CUT = new Set(["cancelled", "timeout", "unavailable", "broken"]);
/** 답 없이 끊긴 연결(unavailable) — 바로 끊겼으면 시작도 못 한 것이지만, 이만큼 기다렸으면 쓰고 있었을 수 있다 */
const MAY_HAVE_WORKED_MS = 10_000;
/** 웹 검색 한 번이 입력에 더하는 글(토큰) — 2026-12-26 실측(검색 8번 안쪽에 447원)보다 넉넉히 */
const SEARCH_INPUT_TOKENS = 10_000;
const dearest = MODEL_PRICES.reduce((top, item) => (item.price.output > top.price.output ? item : top));

/** 이 호출이 가장 많이 들 수 있는 값(원) */
export function callCeilingKrw(call: { model: string; input: readonly string[]; maxOutputTokens: number; searches?: number }): number {
  const { price } = priceFor(call.model) ?? dearest, encoder = new TextEncoder(), searches = call.searches ?? 0;
  // 토큰 하나는 한 바이트보다 짧지 않다 — 어떤 글을 보내도 실제 입력이 이보다 길 수 없다
  const input = call.input.reduce((sum, text) => sum + encoder.encode(text).length, 0) + searches * SEARCH_INPUT_TOKENS;
  return Math.ceil(((input * price.cacheWrite + call.maxOutputTokens * price.output) / 1_000_000 + webSearchCostUsd(searches)) * krwPerUsd());
}

/** 끝난 호출의 실제 값(원) — 알 수 없으면 잡아 둔 값 그대로 */
export function callCostKrw(model: string, held: number, end: CallEnd, tookMs = 0): number {
  const { usage, failure = "" } = end;
  if (!usage) return !end.ok && NOT_CHARGED.has(failure) && !(failure === "unavailable" && tookMs >= MAY_HAVE_WORKED_MS) ? 0 : held;
  const usd = rowCostUsd({ kind: null, model, ok: end.ok, input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, cache_read_tokens: usage.cacheReadTokens ?? 0, cache_write_tokens: usage.cacheWriteTokens ?? 0, created_at: "" });
  if (usd === null) return held;
  const krw = Math.ceil((usd + webSearchCostUsd(usage.webSearchRequests ?? 0)) * krwPerUsd());
  return !end.ok && CUT.has(failure) ? Math.max(held, krw) : krw;
}

/** AI 회사를 부르기 바로 앞 — null 이면 부르지 않는다. 받은 함수는 그 호출이 끝나면(성공 · 실패 · 끊김) 꼭 부른다 */
export async function holdCall(call: Parameters<typeof callCeilingKrw>[0]): Promise<((end: CallEnd, model?: string) => Promise<void>) | null> {
  const meter = currentUsageContext()?.meter;
  if (!meter) return async () => undefined;
  const krw = callCeilingKrw(call), settle = await meter.hold(krw), sentAt = Date.now();
  return settle && ((end, model = call.model) => settle(callCostKrw(model, krw, end, Date.now() - sentAt)));
}
