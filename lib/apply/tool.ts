import { randomUUID } from "node:crypto";
import { STATUS_WORDS } from "../agent/status-words";
import type { TalkTool, TalkToolContext } from "../talk/tools";
import { applyCard } from "./card";
import { APPLY_SAY } from "./copy";
import { cleanPrefill } from "./domain";
import { chatFieldsFor, isApplyKind, OFFICE_UNDECIDED, APPLY_OFFICES, findField, type ApplyKind } from "./fields";
import { detectRegion } from "../providers/region";
import { askedKinds, PRICED_SERVICES, rowKinds } from "../providers/services";
import { loadBusiness, savedIndustry } from "../talk/business";
import regionTable from "../../data/providers/regions.json";

/*
 * 손님 말(최근부터)의 동네 이름 → "시도 시군구" — 손으로 넣은 동네 표(areas: 판교 · 송도 · 서면 …)만, 뒤에 장소 말(에 · 에서 · 쪽 · 근처 · 역)이 올 때만.
 * 줄인 시군구 이름(기장 · 고양)은 보지 않는다 — "기장 맡기고 싶어"가 부산 기장군이 되지 않게(scripts/apply-request.test.ts 11)
 */
const AREAS = Object.entries((regionTable as { areas?: Record<string, string> }).areas ?? {});
const areaRegion = (said: readonly string[]) => {
  for (let i = said.length - 1; i >= 0; i--) {
    const line = typeof said[i] === "string" ? said[i] : "";
    for (const [name, where] of AREAS) {
      const at = line.indexOf(name);
      if (at < 0 || (at > 0 && /[가-힣]/.test(line[at - 1])) || !/^(?:에서|에|쪽|근처|역|\s|[,.!?]|$)/.test(line.slice(at + name.length))) continue;
      return where.replace("|", " ");
    }
  }
  return "";
};

/*
 * 대화 도구 apply_request — 신청 카드만 낸다(저장 · 알림은 손님이 시트에서 [신청하기]를 누를 때 /api/apply 가). 스위치가 켜졌을 때만 도구 목록에 붙는다(lib/apply/server.ts applyTalkTools).
 *   미리 채우기  표(lib/apply/fields.ts)의 대화 칸만. 고르는 칸은 표의 값만, 글 칸(업종 · 지역 · 상호)은 손님이 이 대화에서 한 말에 있는 것만(AI 가 지어낸 값은 버린다).
 *               이름 · 휴대폰 · 이메일은 받지 않는다 — 손님이 시트에 직접 넣는다. 주민등록번호 · 비밀번호 · 계좌 같은 값은 어느 칸에도 없다
 *   지역 칸     AI 가 빠뜨리면 손님 말에서 코드가 찾은 행정구역 이름(lib/providers/region.ts — 2026-12-09 점검 09: "전주에서 …"인데 지역 칸이 비었다)
 *   AI 는 신청 여부 · 값을 다시 보지 못한다 — 다음 차례 기록에는 '신청 카드를 보여 줬다'는 한 줄만(lib/apply/card.ts applyHistory)
 * 규칙 시험: scripts/apply-request.test.ts
 */
const squash = (value: string) => value.replace(/[\s.,!?~·"'“”‘’()]/g, "");
const saidIn = (value: string, said: readonly string[]) => { const needle = squash(value); return needle.length > 0 && said.some((line) => squash(line).includes(needle)); };
const enumOf = (id: string) => [...(findField(id)?.options ?? [])];

/*
 * 대화가 이미 아는 칸(2026-12-10 점검 13차 10 · 12 — 비상주 사무실을 비교한 차례에 연 사무실 신청서의 종류 칸이 없고 업종 칸이 비었다, 저장된 사업이 있는데도):
 *   모든 신청서가 같은 길(applyPrefill)로 — 손님이 이 대화에서 한 말(AI 가 넘긴 값 · 지역) → 물은 서비스 종류(서비스 표 kinds 의 apply) → 저장된 사업(업종).
 *   규칙 시험: scripts/rule-apply-prefill-known.test.ts(신청서 × 아는 칸)
 */
/** 그 신청 갈래로 이어지는 서비스 줄(services.json next)에서 손님이 말한 종류 — 이 대화의 손님 말 전체에서 */
export function askedApplyKinds(kind: ApplyKind, said: readonly string[]): string[] {
  const row = PRICED_SERVICES.find((item) => item.next === kind);
  return row ? askedKinds(row, said) : [];
}
/** 물은 종류가 정하는 신청서 칸 값(종류 표의 apply) — 종류를 하나만 물었을 때만(둘 다 물었거나 안 물었으면 비운다) */
export function kindApplyValues(kind: ApplyKind, asked: readonly string[]): Record<string, string> {
  const row = PRICED_SERVICES.find((item) => item.next === kind);
  if (!row || asked.length !== 1) return {};
  return { ...(rowKinds(row).find((item) => item.label === asked[0])?.apply ?? {}) };
}
/** 저장된 사업에서 아는 칸 — 업종(손님이 고른 · 말한 것만 · lib/talk/business.ts savedIndustry). 사업이 없으면 빈 값 */
export async function savedApplyFacts(context: { store?: TalkToolContext["store"]; ownerHash?: string; planId?: string | null }): Promise<Record<string, string>> {
  if (!context.store || !context.planId || !context.ownerHash) return {};
  const current = await loadBusiness(context.store, context.ownerHash, context.planId).catch(() => null);
  const industry = current ? savedIndustry(current.plan) : "";
  return industry ? { industry } : {};
}

/**
 * 신청 카드에 미리 채울 값 — 표의 대화 칸만, 글 칸은 손님이 한 말에 있는 값만. 지역은 비면 손님 말에서 찾은 행정구역(detectRegion).
 * known: 대화가 이미 아는 칸(물은 종류 · 저장된 사업) — 손님 말 · AI 값이 없는 칸에만. 고르는 칸은 표의 값만 남는다(cleanPrefill)
 * apply_request 와 가격 비교 카드 뒤의 신청 카드(lib/providers/tools.ts)가 같이 쓴다
 */
export function applyPrefill(kind: ApplyKind, input: Record<string, unknown>, said: readonly string[], now: Date, known: Readonly<Record<string, string>> = {}): Record<string, string> {
  const raw: Record<string, unknown> = {};
  for (const field of chatFieldsFor(kind)) {
    const value = input[field.id];
    if (typeof value !== "string" || !value.trim()) continue;
    // 글 칸은 손님이 한 말에 있는 값만(하고 싶은 말 칸은 대화 요약이라 예외 — 손님이 시트에서 고친다)
    if (field.type === "text" && !saidIn(value, said)) continue;
    raw[field.id] = value;
  }
  // 행정구역 이름이 없으면 동네 이름(판교 · 송도 · 서면 …)의 시군구로(data/providers/regions.json areas — 2026-12-09 점검 3차 12: "판교에서 …"인데 지역 칸이 비었다)
  if (!raw.region) { const region = detectRegion(said) || areaRegion(said); if (region) raw.region = region; }
  for (const field of chatFieldsFor(kind)) if (!raw[field.id] && known[field.id]) raw[field.id] = known[field.id];
  return cleanPrefill(kind, raw, now);
}

export const APPLY_TOOL: TalkTool = {
  name: "apply_request", status: "ready", activity: STATUS_WORDS.command, ends: true,
  when: "the founder wants to sign a contract with a 비상주 사무실 / 공유 오피스 (business address office) they picked or compared, or asks to be connected to a 세무사 (tax accountant) for bookkeeping, tax filing, incorporation or a consultation",
  description: "Show an application card inside the chat: kind \"office\" (사무실 계약 신청) or \"tax\" (세무사 상담 신청). Prefill only what the founder already said in this conversation - the card shows it and the founder only checks it; leave out anything they did not say. Never pass the founder's name, phone number or email (they type those themselves on the form), and never pass 주민등록번호, passwords, 홈택스 or certificate details, card or bank account numbers. Nothing is sent until the founder checks the form, ticks the two consents and taps 신청하기. Applications go to 오늘창업's operator first, who contacts the founder within 2 business days; for a 세무사, the founder's contact details are not passed to any accountant until the founder chooses one. 오늘창업 takes no money for connecting a 세무사. Do not say it was applied or sent. After the card say at most one short line. When the founder says they want to apply, sign or be connected, call this in the same turn - never ask \"신청서를 띄워 드릴까요?\" first.",
  input_schema: { type: "object", properties: {
    kind: { type: "string", enum: ["office", "tax"] },
    bizType: { type: "string", enum: enumOf("bizType"), description: "personal 개인사업자 · corp 법인 · planned 아직 없음(설립 예정) - only if said." },
    industry: { type: "string", description: "업종 in the founder's words." },
    region: { type: "string", description: "지역 in the founder's words (시도 · 시군구)." },
    officeType: { type: "string", enum: enumOf("officeType"), description: "kind office: address = 비상주 사무실(사업자등록 주소만) · seat = 1인 소호 · 공유오피스 자리, only if the founder said which." },
    officePick: { type: "string", enum: [...APPLY_OFFICES.map((office) => office.id), OFFICE_UNDECIDED], description: "kind office: the office the founder picked (id), or undecided." },
    company: { type: "string", description: "kind office: 상호, only if the founder said one." },
    want: { type: "string", enum: enumOf("want"), description: "kind tax: bookkeeping 기장 · filing 신고 · incorporation 법인 설립 · consult 상담." },
    taxType: { type: "string", enum: enumOf("taxType"), description: "kind tax: 과세 유형 if said, else leave out." },
    sales: { type: "string", enum: enumOf("sales"), description: "kind tax: 연매출 구간 if said (none = 매출 없음 · u75m = 7,500만 원 이하 …)." },
    staff: { type: "string", enum: enumOf("staff"), description: "kind tax: 직원 수 if said." },
    situation: { type: "string", enum: enumOf("situation"), description: "kind tax: new 새로 시작 · switch 세무사 바꾸기 · never 장부를 써 본 적 없음 · software 회계 프로그램 사용." },
    memo: { type: "string", description: "Optional: one or two short Korean sentences summing up what the founder wants, from this conversation." },
  }, required: ["kind"] },
  async run(context, input, callId) {
    if (!isApplyKind(input.kind)) return { error: "kind must be office or tax" };
    const kind: ApplyKind = input.kind;
    const prefill = applyPrefill(kind, input, context.said, context.now(), { ...kindApplyValues(kind, askedApplyKinds(kind, context.said)), ...(await savedApplyFacts(context)) });
    // 카드 번호 = 도구 호출 번호 + 무작위 8자 — 신청 한 건의 열쇠(계정 + 카드)라 다른 카드와 절대 겹치면 안 된다(가짜 AI 는 서버를 다시 켜면 호출 번호가 1부터 다시 시작했다)
    context.emit({ type: "card", card: applyCard(`${callId}-${randomUUID().slice(0, 8)}`.slice(-120), kind, prefill) });
    context.turn?.say.push(APPLY_SAY[kind]);
    return { status: "waiting_for_founder", prefilled: Object.keys(prefill), note: "Only the application card is shown. Nothing is saved or sent until the founder checks the form and taps 신청하기. Do not say it was applied. Your turn ends here." };
  },
};
