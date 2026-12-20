import { randomUUID } from "node:crypto";
import { businessSaid } from "../talk/business-switch";
import { STATUS_WORDS } from "../agent/status-words";
import type { TalkTool, TalkToolContext } from "../talk/tools";
import { applyCard } from "./card";
import { APPLY_SAY } from "./copy";
import { cleanPrefill } from "./domain";
import { chatFieldsFor, isApplyKind, OFFICE_UNDECIDED, APPLY_OFFICES, findField, type ApplyKind } from "./fields";
import { ordinaryPlaceName, regionInLine } from "../providers/region";
import { askedKinds, PRICED_SERVICES, rowKinds } from "../providers/services";
import { loadBusiness, savedIndustry } from "../talk/business";
import { readCoach } from "../plan-builder/coach";
import { businessIsCurrent } from "../talk/business-line";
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
      // 흔한 낱말이기도 한 동네 이름(서면 — '서면에 적어 주세요')은 regionInLine 이 분명한 꼴(부산 서면 · 서면역 · 서면 쪽)만 읽는다(scripts/rule-price-region-now.test.ts 10)
      if (ordinaryPlaceName(name)) continue;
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

/*
 * 미리 채우는 값은 어디서 오나(2026-12-11 점검 20차 10 · 12 — 사업 여럿을 말한 대화에서 사무실 신청서의 업종이 저장된 사업 '유통 · 온라인 판매'):
 *   (1) 손님의 이번 말 → (2) 이 대화에서 분명한 값 → 아니면 비운다(손님이 시트에서 채운다).
 *   분명한 값: 업종 = 손님이 지금 이야기하는 사업(사업으로 잇는 한 줄과 같은 판단 lib/talk/business-line.ts businessIsCurrent — 대화의 사업 종류가 없거나 하나뿐이고 그 사업일 때)
 *             지역 = 이 대화에서 손님이 말한 지역이 하나뿐일 때 · 그 밖의 글 칸(상호)은 손님이 한 말에 있으면
 *   앞 차례의 값은 뒤에 다른 사업 · 지역을 말했으면 쓰지 않는다. 규칙 시험: scripts/rule-apply-prefill-current.test.ts
 */
const lastOf = (said: readonly string[]) => (said.length ? [said[said.length - 1]!] : []);
/** 한 줄의 지역 — 행정구역 이름(regionInLine) → 동네 이름(areaRegion) */
const lineRegion = (line: string) => regionInLine(line) || areaRegion([line]);
/** 이 대화에서 손님이 말한 지역들(같은 글자는 하나) */
const talkRegions = (said: readonly string[]) => [...new Set(said.map((line) => (typeof line === "string" ? lineRegion(line) : "")).filter(Boolean))];
/** 이번 말 → 대화에 하나뿐인 지역 → 빈 글 */
export function currentRegion(said: readonly string[]): string {
  const now = lastOf(said)[0];
  const here = typeof now === "string" ? lineRegion(now) : "";
  if (here) return here;
  // 대화에 하나뿐인 지역이어도 다른 사업을 말하던 때의 지역이면 쓰지 않는다(lib/talk/business-switch.ts businessSaid)
  const all = talkRegions(said);
  return all.length === 1 && talkRegions(businessSaid(said)).includes(all[0]!) ? all[0]! : "";
}
/** 앞 차례에만 있는 글 칸 값을 써도 되는가 — 그 칸이 대화에서 분명할 때만 */
function clearInTalk(id: string, value: string, said: readonly string[]): boolean {
  if (id === "industry") return businessIsCurrent(value, said);
  if (id === "region") return talkRegions(said).length <= 1;
  return true;
}
/** 글 칸 값 — 이번 말에 있으면 받고, 앞 차례에만 있으면 대화에서 분명할 때만 */
const textFrom = (id: string, value: string, said: readonly string[]) => saidIn(value, lastOf(said)) || (saidIn(value, said) && clearInTalk(id, value, said));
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
/**
 * 저장된 사업에서 아는 칸 — 업종(손님이 고른 · 말한 것만 · lib/talk/business.ts savedIndustry). 사업이 없으면 빈 값.
 * 저장된 사업이 손님이 이 대화에서 이야기하는 사업일 때만(businessIsCurrent — 사업 이름 · 첫 사업 문장으로 본다). 다른 사업 · 여러 사업을 말했으면 빈 값(20차 10 · 12)
 */
export async function savedApplyFacts(context: { store?: TalkToolContext["store"]; ownerHash?: string; planId?: string | null; said?: readonly string[] }): Promise<Record<string, string>> {
  if (!context.store || !context.planId || !context.ownerHash) return {};
  const current = await loadBusiness(context.store, context.ownerHash, context.planId).catch(() => null);
  const industry = current ? savedIndustry(current.plan) : "";
  if (!current || !industry) return {};
  const said = context.said ?? [];
  return [current.business.title, current.business.about].some((name) => name && businessIsCurrent(name, said)) ? { industry } : {};
}

/**
 * 저장된 지금 사업의 지역 — 사업 칸의 지역 → 계획서 개요의 도시 → 손님이 말한 첫 사업 문장 · 사업 이름 속 행정구역(regionInLine). 없으면 빈 글.
 * savedApplyFacts 와 같은 문 — 저장된 사업이 손님이 이 대화에서 이야기하는 사업일 때만(다른 사업의 지역을 가져오지 않는다 · 2026-12-13 운영 점검).
 * 가격 찾기(lib/providers/tools.ts turnRegion)가 이번 말 · 같은 사업 앞 말에 지역이 없을 때 쓴다(2026-12-20 '소호 오피스 찾아 줘' — 저장된 사업에 지역이 있어도 쓰지 않았다).
 * 규칙 시험: scripts/rule-price-region-now.test.ts 6
 */
type SavedContext = { store?: TalkToolContext["store"]; ownerHash?: string; planId?: string | null; said?: readonly string[] };
/** 한 차례(같은 도구 문맥 · 같은 사업 · 같은 손님 말)에 저장된 사업은 한 번만 읽는다 — 가격 찾기의 두 도구(찾기 · 보여 주기)가 같은 차례에 둘 다 부른다(2026-12-20 PR #961 대조 2차) */
const savedRegionOnce = new WeakMap<object, { key: string; value: Promise<string> }>();
export function savedRegion(context: SavedContext): Promise<string> {
  const key = `${context.ownerHash ?? ""}|${context.planId ?? ""}|${(context.said ?? []).length}`;
  const hit = savedRegionOnce.get(context);
  if (hit && hit.key === key) return hit.value;
  const value = readSavedRegion(context);
  savedRegionOnce.set(context, { key, value });
  return value;
}
async function readSavedRegion(context: SavedContext): Promise<string> {
  if (!context.store || !context.planId || !context.ownerHash) return "";
  const current = await loadBusiness(context.store, context.ownerHash, context.planId).catch(() => null);
  if (!current) return "";
  const said = context.said ?? [];
  if (![current.business.title, current.business.about].some((name) => name && businessIsCurrent(name, said))) return "";
  const answers = current.plan.answers ?? {};
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  for (const line of [text(readCoach(answers)?.business.region), text(answers["overview/summary"]?.city), current.business.about ?? "", current.business.title]) {
    const found = line ? regionInLine(line) : "";
    if (found) return found;
  }
  return "";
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
    // 글 칸은 손님이 이번 말에 한 값 · 대화에서 분명한 값만(하고 싶은 말 칸은 대화 요약이라 예외 — 손님이 시트에서 고친다)
    if (field.type === "text" && !textFrom(field.id, value, said)) continue;
    raw[field.id] = value;
  }
  // 지역이 없으면 손님 말에서 코드가 — 이번 말 → 대화에 하나뿐인 지역(행정구역 이름 · 동네 이름 판교 · 송도 · 서면 … — 2026-12-09 점검 3차 12 · 20차)
  if (!raw.region) { const region = currentRegion(said); if (region) raw.region = region; }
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
