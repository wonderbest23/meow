import { NextResponse } from "next/server";
import { requireAuthenticatedIdentity } from "../../../../lib/api-auth";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { resolveLLMConfig } from "../../../../lib/llm/config";
import { completeJson } from "../../../../lib/llm/complete";
import { withUsageContext } from "../../../../lib/llm/usage-context";
import { ADAPT_DAILY, ADAPT_SYSTEM, adaptAskSchema, adaptOutputSchema, adaptPlaces, adaptUser, CHECK_SYSTEM, checkOutputSchema, checkUser, findProblems, readAnswer, readCheck, settle, type AdaptProblem } from "../../../../lib/channel/adapt";
import type { PostPlace, VersionText } from "../../../../lib/channel/versions";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
/** 못 한 까닭은 이름(code)으로만 돌려준다 — 손님이 읽는 글은 화면이 번역 표(channel.adapt.fail.*)에서 읽는다 */
const fail = (code: string, status: number) => json({ error: { code } }, status);

/*
 * 내 채널 — 글 한 편을 고른 곳마다 맞춰 쓴다(lib/channel/adapt.ts). 로그인한 계정만, AI 비용을 지키려고 계정마다 하루 ADAPT_DAILY 번까지.
 * 한 번에 곳 넷까지 받는다(곳이 많으면 화면이 나눠 부른다). 결과는 돌려주기만 하고 저장은 화면이 이 기기에 한다 — 사장님이 고친 글을 서버가 덮지 않게.
 * 차례: AI 가 쓴다 → 스스로 검사(빠진 곳 · 원문에 없는 숫자 · 넘친 글)에 걸린 곳만 까닭을 붙여 한 번 다시 쓰게 한다
 *       → AI 다시 읽기: 다 쓴 글을 원문과 한 번 더 견줘 원문에 없는 사실을 말한 문장을 고른다(고르기만 — 글을 쓰지 않는다)
 *       → 코드가 고른 칸(본문 문장 · 제목 · 태그)만 빼고, 남은 것(금지 표현 · 코드 그물에 걸린 문장 · 길이)을 고친다(settle).
 *         다시 읽기가 돌았으면 코드 그물은 값 갈래(수 · 때 · 전화 · 링크)로만 빼고, 실패했으면 코드 그물을 모두 돌린다.
 *   AI 를 부르는 수: 쓰기 1번(형식이 깨지면 +1) + 걸린 곳 다시 쓰기 0~1번 + 다시 읽기 1번 = 2~4번. 다른 회사 AI 로 넘겨 다시 부르지 않는다(allowFallback: false —
 *   8차 독립 대조: 막히면 반대 공급자로 한 번 더 불러 최대 8번이 되고, 가게 글이 동의받지 않은 곳으로 갈 수 있었다).
 * 기록에는 내용을 남기지 않는다(곳 수 · 걸린 까닭의 이름만).
 */
export async function POST(request: Request) {
  /* 주소(IP)별로는 짧은 폭주만 막는다 — 같은 인터넷을 쓰는 여러 사장님이 하루 횟수를 나눠 쓰지 않게 */
  const burst = await enforceRateLimit("channel-adapt-burst", request, { limit: 40, windowMs: 10 * 60_000 });
  if (burst) return burst;
  const parsed = adaptAskSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("BAD_REQUEST", 400);
  try {
    const identity = await requireAuthenticatedIdentity();
    const limited = await enforceRateLimit("channel-adapt", request, { key: identity.hash, limit: ADAPT_DAILY, windowMs: 24 * 60 * 60_000 });
    if (limited) return limited;
    const config = resolveLLMConfig(identity.hash, "anthropic");
    if (!config) return fail("AI_UNAVAILABLE", 503);
    const ask = parsed.data, places = adaptPlaces(ask.places);
    const write = async (targets: readonly PostPlace[], retry: readonly AdaptProblem[] = [], wrote: ReadonlyMap<string, VersionText> = new Map()) => {
      let failure: string | undefined;
      const raw = await withUsageContext({ ownerHash: identity.hash }, () => completeJson(config, {
        kind: "channel-adapt", system: ADAPT_SYSTEM, user: adaptUser(ask, targets, retry, wrote), effort: "medium", maxOutputTokens: 6000, timeoutMs: 90_000,
        jsonSchema: adaptOutputSchema(targets.map((place) => place.id)), anthropicJsonSchema: true, allowFallback: false, onFailure: (event) => { failure = event.code; },
      }));
      return { raw, failure };
    };
    let first = await write(places);
    // 형식이 깨진 답이면 한 번만 다시 부른다 — 한도 · 장애 · 시간 초과는 다시 불러도 같다
    if (!first.raw && (!first.failure || first.failure === "invalid_json" || first.failure === "invalid_response")) first = await write(places);
    if (!first.raw) {
      console.warn("[channel-adapt]", JSON.stringify({ event: "failed", reason: first.failure ?? "format" }));
      return fail("AI_FAILED", 502);
    }
    const answer = readAnswer(first.raw, places), problems = findProblems(ask, places, answer);
    if (problems.length) {
      const again = places.filter((place) => problems.some((item) => item.place === place.id)), second = await write(again, problems, answer);
      if (second.raw) for (const [id, version] of readAnswer(second.raw, again)) answer.set(id, version);
    }
    // AI 다시 읽기 — 고른 문장은 코드가 뺀다(settle). 실패해도 글은 돌려준다: 코드 그물은 그대로 돌고, 마지막 확인은 사장님이 곳마다 읽는 카드다
    let checkFailure: string | undefined;
    const checkRaw = answer.size ? await withUsageContext({ ownerHash: identity.hash }, () => completeJson(config, {
      kind: "channel-adapt-check", system: CHECK_SYSTEM, user: checkUser(ask, answer), effort: "medium", maxOutputTokens: 2000, timeoutMs: 60_000,
      jsonSchema: checkOutputSchema([...answer.keys()]), anthropicJsonSchema: true, allowFallback: false, onFailure: (event) => { checkFailure = event.code; },
    })) : null;
    const check = readCheck(checkRaw, answer);
    const result = settle(ask, places, answer, check);
    console.info("[channel-adapt]", JSON.stringify({ event: "done", places: places.length, retried: problems.map((item) => item.code), check: check ? "ok" : checkRaw ? "shape" : checkFailure ?? "skipped", picked: check ? [...check.marks.values()].reduce((sum, list) => sum + list.length, 0) : 0, loose: check?.loose.size ?? 0, fixed: result.fixed.map((item) => item.what), failed: result.failed.length }));
    if (!Object.keys(result.versions).length) return fail("AI_FAILED", 502);
    return json({ versions: result.versions, failed: result.failed });
  } catch (error) {
    if (error instanceof Error && error.message === "ACCOUNT_LOGIN_REQUIRED") return fail("ACCOUNT_LOGIN_REQUIRED", 401);
    return fail("CHANNEL_ADAPT_FAILED", 500);
  }
}
