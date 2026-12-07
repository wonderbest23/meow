/*
 * 남에게 말해도 되는 것 — R-SHARE-1(명세 05 ②) · 한 마디 막기(05-L114 · 앱 코드 zk2.java 938~962 · ou6.java 43, 84) · 받는 쪽 하루 상한(05-L089 · ou6.java 22).
 *   단계     에이전트가 손님 아닌 사람(거래처 · 통화 상대 · 남의 AI)에게 손님 정보를 말할 때는 그 사람의 공유 단계(1~4, 명세 10 의 12-4)를 따른다.
 *            단계가 없으면 가장 좁은 단계(1 — 이름 · 상호 · 용건만).
 *   당부     손님이 "이건 ○○에게(또는 아무에게도) 말하지 마"라고 한 글(save_clone_brief)은 단계와 상관없이 먼저 막는다.
 *   한 마디  대화에서 말풍선을 길게 눌러 '{이름}에게 말하지 않기 / 아무에게도 말하지 않기' → 그 말풍선 글이 당부 한 줄이 된다(briefFromMessage).
 *   하루 상한 남의 AI 에게 보내는 말은 받는 쪽도 하루 상한이 있다(대입: 20 — 참고 앱 값은 서버). 넘으면 보내지 않고 정해진 한 줄.
 */
export type ShareLevel = 1 | 2 | 3 | 4;
export type FactKind = "name" | "business" | "errand" | "greeting" | "interest" | "free_time" | "recent" | "schedule" | "location" | "contact";
/** 단계마다 말해도 되는 것(명세 10 의 12-4 예시 대화와 같은 뜻 — 단계가 오를수록 더한다) */
export const LEVEL_FACTS: Record<ShareLevel, readonly FactKind[]> = {
  1: ["name", "business", "errand"],
  2: ["name", "business", "errand", "greeting", "interest"],
  3: ["name", "business", "errand", "greeting", "interest", "free_time", "recent"],
  4: ["name", "business", "errand", "greeting", "interest", "free_time", "recent", "schedule", "location", "contact"],
};
export const RECEIVE_DAILY_LIMIT = 20;
export const RECEIVE_LIMIT_LINE = "이 AI는 오늘 더 이상 메시지를 받을 수 없어요";
export type Fact = { kind: FactKind; text: string };

const clean = (text: string) => text.toLowerCase().replace(/\s+/g, "");
/** 이 사람(publicId · 없으면 null)에게 말해도 되는 사실만 — 단계 먼저, 그다음 당부(그 사람 몫 + 모두 몫)로 한 번 더 거른다 */
export function shareableFacts(input: { level: ShareLevel | null | undefined; facts: readonly Fact[]; briefs: Readonly<Record<string, readonly string[]>>; person: string | null }): Fact[] {
  const level: ShareLevel = input.level ?? 1;
  const allowed = new Set(LEVEL_FACTS[level]);
  const blocked = [...(input.briefs["*"] ?? []), ...(input.person ? input.briefs[input.person] ?? [] : [])].map(clean).filter((text) => text.length >= 2);
  return input.facts.filter((fact) => allowed.has(fact.kind) && !blocked.some((brief) => clean(fact.text).includes(brief) || brief.includes(clean(fact.text))));
}
/** 길게 누른 말풍선 → 당부 한 줄. scope 'one' 이면 그 사람 몫, 'all' 이면 모두 몫('*') */
export function briefFromMessage(text: string, scope: "one" | "all", person: string | null): { key: string; line: string } | null {
  const line = text.replace(/\s+/g, " ").trim().slice(0, 200);
  if (line.length < 2) return null;
  if (scope === "one" && !person) return null;
  return { key: scope === "all" ? "*" : person!, line };
}
