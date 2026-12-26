import { modelFor } from "../llm/models";
import { streamToolTurn, type TurnBlock, type TurnMessage } from "../llm/tool-turn";
import type { LLMConfig } from "../llm/complete";
import { priceFor } from "../llm/cost";
import { stillOpen } from "./local-facts-live";
import { areaWords, factsRequest, FACTS_SYSTEM, verifiedFacts, type FactRequest, type LocalFacts } from "./local-facts";

/*
 * 동네 사실 찾기 — Anthropic 웹 검색 도구로 한 번 찾는다(계획서 한 부에 한 번). 찾은 줄의 대조는 local-facts.ts, 지금도 있는지는 local-facts-live.ts.
 * 기본 모델은 Sonnet(찾아 옮기는 일이라 글솜씨가 필요 없다) — 검색 8번 안쪽 + 글 읽기로 약 300원.
 * 끄기: PLAN_LOCAL_FACTS=0 (꺼도 계획서는 그대로 만든다 — 찾은 값 표만 없다). 모델 바꾸기: PLAN_FACTS_MODEL(값을 아는 claude- 이름만).
 */
export const PLAN_FACTS_KIND = "plan-local-facts";
export const PLAN_FACTS_DEFAULT_MODEL = modelFor("planFacts");
export const PLAN_FACTS_MAX_SEARCHES = 8;
/** 검색이 길어지면 서버가 쉬었다 이으라고 답한다(pause_turn) — 받은 블록을 그대로 돌려보내 잇는다 */
const MAX_TURNS = 3;
const TIMEOUT_MS = 240_000;
type Env = Record<string, string | undefined>;
export const localFactsEnabled = (env: Env = process.env) => env.PLAN_LOCAL_FACTS !== "0";
export function localFactsModel(env: Env = process.env): string {
  const wanted = env.PLAN_FACTS_MODEL?.trim();
  return wanted && /^claude-/.test(wanted) && priceFor(wanted) ? wanted : PLAN_FACTS_DEFAULT_MODEL;
}

const koreaDate = (now: Date) => new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

/** 못 찾거나 실패하면 null — 계획서 쓰기를 막지 않는다 */
export async function searchLocalFacts(config: LLMConfig | null, request: FactRequest, now = new Date()): Promise<LocalFacts | null> {
  if (!localFactsEnabled() || config?.provider !== "anthropic" || !request.business.trim()) return null;
  const model = localFactsModel(), messages: TurnMessage[] = [{ role: "user", content: factsRequest(request) }], blocks: TurnBlock[] = [];
  let left = PLAN_FACTS_MAX_SEARCHES;
  for (let turn = 0; turn < MAX_TURNS && left > 0; turn++) {
    const result = await streamToolTurn({ ...config, model }, {
      system: FACTS_SYSTEM, tools: [], messages, maxOutputTokens: 4_000, effort: "low", kind: PLAN_FACTS_KIND, timeoutMs: TIMEOUT_MS,
      serverTools: [{ type: "web_search_20250305", name: "web_search", max_uses: left, user_location: { type: "approximate", country: "KR", timezone: "Asia/Seoul" } }],
    });
    if (!result.ok) break;
    blocks.push(...result.content);
    left -= result.usage?.webSearchRequests ?? 0;
    if (result.stopReason !== "pause_turn") break;
    messages.push({ role: "assistant", content: result.content });
  }
  const area = request.online ? [] : areaWords(request.area);
  const cited = verifiedFacts(blocks, { now, area, ...(request.place ? { place: request.place } : {}), kitchen: !!request.kitchen, delivers: !!request.delivers }), facts = await stillOpen(cited);
  console.info("[plan-local-facts]", JSON.stringify({ found: facts.length, closed: cited.length - facts.length, kinds: [...new Set(facts.map(fact => fact.kind))], searches: PLAN_FACTS_MAX_SEARCHES - left }));
  return facts.length ? { checkedOn: koreaDate(now), area: area[0] ?? "", facts } : null;
}
