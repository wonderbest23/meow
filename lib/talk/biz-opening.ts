import raw from "../../data/talk/light-questions.json";
import { dropFillerSentences, hasLightQuestions, isAsking, isIntentLine, LIGHT_QUESTION, sentenceCount } from "./light-questions";
import { saveFacts, startBusiness } from "./business";
import { sameBusiness } from "./business-line";
import { pendingSwitch, relationOf } from "./business-switch";
import { detectPii, maskPii } from "./pii";
import { businessSwitchStep, saidByFounder, type TalkTool } from "./tools";

/*
 * 이 사업의 첫마디 차례인가 — 코드가 정하는 한 곳(표 data/talk/light-questions.json openingAbout · openingDetail · openingNote).
 * 2026-12-11 손님 대화 점검 19차 2: 꽃집 첫마디(되짚기 + '건너뛰셔도 돼요.' + 질문 둘) 다음 말 '중고 명품 가방을 온라인으로 팔아보려고요'의 답이
 *   질문 없이 "고객이나 가격 같은 나머지는 제가 먼저 짐작해서 적어 두었고, 언제든 바꿀 수 있어요." + "지금 바로 할 수 있는 일은 두 가지예요. 1. … 2. …" + "어느 쪽부터 할까요?".
 *   그 글은 지침 business 줄(lib/talk/prompt.ts GENERAL_BUSINESS)의 '사업을 저장한 뒤에는 그 차례에 나머지는 짐작이고 언제든 바꿀 수 있다고 말하고,
 *   할 수 있는 일 한두 가지를 권하고 어느 쪽부터 할지 물어라' 그대로다. 저장 도구(save_facts)를 부른 차례에는 그 줄이 biz-start(첫마디 모양)를 이겼다 —
 *   도구 결과가 짐작 줄(guessed_by_service)과 '나머지는 제가 먼저 정해 둘게요' 말을 들고 왔다. 18차의 같은 말은 글을 쓴 뒤 도구를 불러 답을 다시 썼다(두 번 — #863).
 * 그래서 한 곳에서 정한다: AI 가 save_facts 에 넘긴 사업 문장(business)이 이번 손님 말에서 왔고, 손님 말이 물음이 아니고(isAsking), 뜻을 밝힌 한 문장이고(isIntentLine),
 *   자세한 값이 없고(openingDetail · 두 문장 이상이면 자세함), 바로 앞 답이 같은 사업의 첫마디 질문이 아니면 그 차례는 첫마디다(저장된 사업과 같아도 — 23차 2).
 *   첫마디 차례에는 (lib/talk/tools.ts save_facts) 저장 · 짐작 말이 없고 짐작 줄을 AI 에게 돌려주지 않으며, 다른 사업이 저장돼 있으면 아무것도 저장하지 않는다.
 *   (lib/talk/engine.ts) 질문 모양 글이 이미 나갔으면 AI 를 다시 부르지 않고 닫고, 확정 답에서는 저장 · 짐작을 알리는 문장(표 filler)을 문장째 뺀다.
 * 이 문은 범용 비서(계획서 옵션 — 기본) 도구에만 건다(lib/talk/plan-optional.ts planOptionalTools). 옛 '계획서 먼저'(되돌리는 스위치 TALK_PLAN_FORCED=1)는 그 규칙 표 그대로 —
 *   그 표에는 첫마디 규칙(biz-start)이 없고 첫 말에 바로 계획서 확인 카드를 낸다(scripts/talk-no-questionnaire.test.ts).
 * 사업마다 다른 규칙 없음. 규칙 시험: scripts/rule-business-opening.test.ts
 */
type Table = { openingDetail: string[]; openingNote: string };
const TABLE = raw as unknown as Table;
const DETAILS = TABLE.openingDetail.map((pattern) => new RegExp(pattern));
/** 첫마디 차례의 save_facts 결과에 싣는 한 줄(AI 에게 — 첫마디 모양으로만 답하라) */
export const BUSINESS_OPENING_NOTE: string = TABLE.openingNote;

const squash = (value: string) => value.replace(/[\s.,!?~·"'“”‘’()]/g, "");
/** 앞 답의 되짚기 — 첫 질문 줄 앞 글(첫마디 답이 아니면 빈 글). 엔진도 쓴다(앞 답이 다른 사업 질문인가 — lib/talk/engine.ts) */
export function openingAbout(reply: string): string {
  if (!hasLightQuestions(reply)) return "";
  const lines = reply.split("\n");
  const at = lines.findIndex((line) => LIGHT_QUESTION.test(line));
  return lines.slice(0, at < 0 ? 0 : at).join(" ").trim();
}

/**
 * 이번 차례가 이 사업의 첫마디인가.
 * message: 이번 손님 말 · business: AI 가 save_facts 에 넘긴 사업 문장 · asked: 바로 앞 답(없으면 빈 글)
 * '이미 물었다'는 바로 앞 답이 같은 사업 종류(lib/talk/business-line.ts sameBusiness)의 첫마디 질문일 때만 — 저장된 사업은 보지 않는다.
 *   2026-12-11 점검 23차 2: 저장된 사업(예전 차례의 중고 명품 가방)과 같은 말을 긴 대화에서 다시 했더니(앞 답은 꽃집 첫마디) '같은 사업 → 첫마디 아님'이 되어
 *   save_facts 가 '이미 저장된 사업' 메모를 돌려줬고, 답은 가방을 되짚지 않고 앞 꽃집 질문을 가리켰다. 규칙 시험: scripts/rule-reply-about-this-business.test.ts
 */
export function businessOpening(input: { message?: string; business?: string; asked?: string }): boolean {
  const message = (input.message ?? "").trim(), business = (input.business ?? "").trim();
  if (!message || !business) return false;
  // 사업 문장이 이번 손님 말에서 온 것 — 앞 차례 말을 옮긴 것(답한 뒤 저장)은 첫마디가 아니다
  if (!squash(message).includes(squash(business))) return false;
  if (isAsking(message) || !isIntentLine(message)) return false;
  if (sentenceCount(message) > 1 || DETAILS.some((pattern) => pattern.test(message))) return false;
  // 바로 앞 답이 같은 사업의 첫마디 질문이면 이미 물었다
  const about = openingAbout(input.asked ?? "");
  return !(about && sameBusiness(about, message));
}

/** 첫마디 차례의 확정 답 — 저장 · 짐작을 알리는 문장(표 filler)은 어디에 있든 문장째 뺀다 */
export function openingText(text: string): string {
  return dropFillerSentences(text);
}

const text = (value: unknown, max = 1200) => (typeof value === "string" ? value.trim().slice(0, max) : "");
/**
 * 첫마디 문을 건 save_facts — 이 사업의 첫마디 차례면 저장 · 짐작을 말하지 않는다(손님에게 '적어 뒀어요' 없음 · AI 에게 짐작 줄 없음).
 * 사업이 없으면 손님 말 그대로 조용히 만들고(같은 말의 사실 · 이름도 조용히), 다른 사업이 저장돼 있으면 아무것도 저장하지 않는다(새 사업의 사실을 옛 사업에 넣지 않는다).
 * 첫마디가 아니면 원래 도구 그대로. 2026-12-11 점검 19차 2
 */
export function withBusinessOpening(base: TalkTool): TalkTool {
  if (base.name !== "save_facts" || !base.run) return base;
  const run = base.run;
  return {
    ...base,
    async run(context, input, callId) {
      const business = text(input.business);
      const existed = Boolean(context.planId);
      // 사업 바꾸기 물음의 답(바로 앞 AI 차례가 그 물음)은 저장 도구 본체의 한 문이 받는다(lib/talk/tools.ts businessSwitchStep)
      if (existed && pendingSwitch(context.history ?? [])) return run(context, input, callId);
      // 저장된 사업과 다른 사업이라고 AI 가 판단했으면(business_relation other) 첫마디 전에 같은 한 문이 본다 — 묻거나 되돌리면 그 결과, 아니면(사전 거부권 등) 첫마디 그대로
      if (existed && relationOf(input.business_relation) === "other") {
        const step = await businessSwitchStep(context, input, { legacy: false });
        if (step?.kind === "ask" || step?.kind === "refuse") return step.result;
      }
      if (!business) return run(context, input, callId);
      // 바로 앞 답 — 같은 사업의 첫마디를 이미 물었는지만 본다(저장된 사업은 보지 않는다 · 2026-12-11 점검 23차 2)
      const asked = [...(context.history ?? [])].reverse().find((item) => item.role === "assistant")?.text ?? "";
      if (!businessOpening({ message: context.turn?.message, business, asked })) return run(context, input, callId);
      if (context.turn) context.turn.opening = true;
      if (detectPii(business)) return run(context, input, callId);
      const said = [...context.said, ...(context.adopted ?? [])];
      if (!existed && saidByFounder(business, said)) {
        const started = await startBusiness(context.store, context.ownerHash, business);
        if (started.ok) {
          context.planId = started.business.planId;
          context.emit({ type: "plan", planId: started.business.planId, title: started.business.title });
          // 같은 말의 사실 · 이름 — 손님 말 안에 근거가 있고 개인 식별 정보가 아닌 것만, 조용히
          const name = text(input.name, 40);
          const facts = (Array.isArray(input.facts) ? input.facts : []).flatMap((item) => {
            const row = (item ?? {}) as Record<string, unknown>; const key = text(row.key, 100), value = text(row.value), quote = text(row.quote);
            return key && value && !detectPii(`${value} ${quote}`) && saidByFounder(quote, said) ? [{ key, value, quote }] : [];
          }).slice(0, 12);
          const keepName = name && !detectPii(name) && saidByFounder(name, said) ? name : undefined;
          if (facts.length || keepName) await saveFacts(context.store, context.ownerHash, started.business.planId, facts, keepName, []).catch(() => null);
        }
      }
      // 메모가 말하는 '이 사업'은 이번 손님 말의 사업 — 그 말을 그대로 싣는다(저장된 사업 · 앞 차례 사업으로 읽히지 않게 · 2026-12-11 점검 31차, scripts/rule-reply-answers-latest.test.ts)
      return { saved: [], opening: true, latest_message: maskPii(context.turn?.message ?? ""), note: BUSINESS_OPENING_NOTE };
    },
  };
}
