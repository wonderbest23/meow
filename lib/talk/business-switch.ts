import raw from "../../data/talk/business-switch.json";
import { otherBusiness, sameBusiness, statesBusiness, kindsKnown } from "./business-line";

/*
 * 사업 바꾸기 한 번 묻기 — 표 data/talk/business-switch.json(까닭 · 사례는 표의 about).
 *   switchNeeded   저장된 사업(이름 · 첫 사업 문장)과 이번 사업 문장이 다른 사업이라고 코드가 보일 때만 true(종류를 모르면 묻지 않는다)
 *   switchAsk      물음 한 문장 + 보기 둘(새 사업으로 · ○○ 이어 가기) — 있는 보기 칩(choices 사건)으로 낸다(lib/talk/tools.ts save_facts · make_plan)
 *   switchAnswer   바로 앞 AI 답이 그 물음이고 이번 말이 보기 가운데 하나면 고른 쪽과 물음을 낳은 손님 말(새 사업 문장)
 *   businessSaid   지역 · 동네를 앞 말에서 가져올 때 볼 말 — 지금 사업 종류를 말한 줄보다 앞서 다른 사업을 말한 줄이 있으면 그 뒤부터만
 * 규칙 시험: scripts/rule-business-switch.test.ts
 */
const TABLE = raw as { question: string; questionHead: string; newOption: string; oldOption: string; nameMax: number; newAnswer: string[]; oldAnswer: string[]; genericNouns: string[] };
const GENERIC = new Set(TABLE.genericNouns);
const PARTICLE = /(으로|에서|이랑|하고|까지|부터|이에요|예요|에게|한테|을|를|이|가|은|는|의|에|로|와|과|도|만|랑)$/;
const VERB_INSIDE = /(려|싶|하고|하는|해요|했|할|겠|리고|습니|니다|어요|아요|에요|예요|할게|하자|정해|정했)/;
const VERB_END = /(요|다|어|아|해|지|면|서|며|죠|까|래|게요)$/;
/** 핵심 명사(2글자 이상) — 일반 낱말 · 조사 · 말끝을 뺀 낱말 */
export function coreNouns(text: string): string[] {
  return text.split(/[^가-힣A-Za-z0-9]+/).map((word) => word.replace(PARTICLE, "")).filter((word) => word.length >= 2 && !GENERIC.has(word) && !VERB_INSIDE.test(word) && !VERB_END.test(word));
}
const pieces = (words: readonly string[]) => new Set(words.flatMap((word) => Array.from({ length: word.length - 1 }, (_, at) => word.slice(at, at + 2))));
/** 두 글의 핵심 명사가 두 글자 이상 겹치는가 */
export function nounsOverlap(a: string, b: string): boolean {
  const left = pieces(coreNouns(a)), right = pieces(coreNouns(b));
  return [...left].some((piece) => right.has(piece));
}
const sameOrNoun = (a: string, b: string) => Boolean(a.trim() && b.trim()) && (sameBusiness(a, b) || nounsOverlap(a, b));
const NEW_ANSWER = TABLE.newAnswer.map((pattern) => new RegExp(pattern)), OLD_ANSWER = TABLE.oldAnswer.map((pattern) => new RegExp(pattern));
type Saved = { title: string; about?: string };

const shortName = (saved: Saved) => {
  const name = (saved.title || saved.about || "").replace(/\s+/g, " ").trim();
  return name.length > TABLE.nameMax ? `${name.slice(0, TABLE.nameMax).trim()}…` : name;
};

/** 저장된 사업과 이번 사업 문장이 다른 사업인가 — 둘 다 업종 종류가 있고 겹치지 않을 때만 */
export function switchNeeded(saved: Saved | null, sentence: string, message = sentence): boolean {
  if (!saved || !sentence.trim()) return false;
  const names = [saved.title, saved.about ?? ""].filter((name) => name.trim()).join("\n");
  if (!names) return false;
  // ① 사전 판정 — 둘 다 종류가 있으면 그것으로 끝
  if (kindsKnown(sentence) && kindsKnown(names)) return otherBusiness(sentence, names);
  // ② 한쪽이라도 종류를 모르면 핵심 명사 — 이번 말이 사업을 말하고, 새 문장에 명사가 있고, 하나도 겹치지 않을 때만(잘못 묻기보다 안 묻기)
  if (!statesBusiness(message) && !statesBusiness(sentence)) return false;
  if (sameBusiness(sentence, names)) return false;
  return coreNouns(sentence).length > 0 && coreNouns(names).length > 0 && !nounsOverlap(sentence, names);
}

export function switchAsk(saved: Saved): { question: string; options: string[] } {
  const name = shortName(saved);
  return { question: TABLE.question.replace("{name}", name), options: [TABLE.newOption, TABLE.oldOption.replace("{name}", name)] };
}

/** 그 글이 사업 바꾸기 물음인가(지난 차례가 코드가 쓴 물음인지 — 엔진의 '배경' 표시 · 답 읽기) */
export const switchAsked = (text: string): boolean => text.includes(TABLE.questionHead);

export function switchAnswer(history: ReadonlyArray<{ role: string; text: string }>, message: string, saved?: Saved | null): { choice: "new" | "old"; sentence: string } | null {
  const turns = history.filter((item) => (item.role === "user" || item.role === "assistant") && typeof item.text === "string");
  const last = turns.at(-1);
  if (!last || last.role !== "assistant" || !switchAsked(last.text)) return null;
  const said = message.trim();
  const sentence = turns.slice(0, -1).reverse().find((item) => item.role === "user")?.text.trim() ?? "";
  if (!sentence) return null;
  const names = saved ? [saved.title, saved.about ?? ""].map((name) => name.trim()).filter(Boolean) : [];
  // 저장된 이름 · 새 문장 글자는 패턴에서 빼고 본다(이름에 '새로' · '계속'이 들어도 답 낱말로 보지 않는다)
  let bare = said;
  for (const name of [...names, sentence]) if (name.length >= 2) bare = bare.split(name).join(" ");
  const fresh = NEW_ANSWER.some((pattern) => pattern.test(bare)) || sameOrNoun(said, sentence);
  const old = OLD_ANSWER.some((pattern) => pattern.test(bare)) || names.some((name) => sameOrNoun(said, name));
  if (fresh === old) return null;
  return { choice: fresh ? "new" : "old", sentence };
}

/** 지역 · 동네를 앞 말에서 가져올 때 볼 손님 말 — 가장 최근에 사업 종류가 바뀐 곳 뒤부터(한 사업의 지역을 다른 사업에 쓰지 않는다) */
export function businessSaid(said: readonly string[]): string[] {
  for (let anchor = said.length - 1; anchor > 0; anchor--) {
    const line = said[anchor] ?? "";
    if (!line.trim()) continue;
    for (let earlier = anchor - 1; earlier >= 0; earlier--) {
      if (!otherBusiness(said[earlier] ?? "", line)) continue;
      // 다른 사업 줄 뒤 · 지금 사업을 처음 말한 줄부터(그 사이 종류 없는 줄은 앞 사업의 이야기)
      let start = earlier + 1;
      while (start < anchor && !sameBusiness(said[start] ?? "", line)) start++;
      return said.slice(start);
    }
  }
  return [...said];
}

/**
 * 물음의 답을 코드가 받는다(AI 에 맡기지 않는다) — 새 사업이면 그 문장으로 사업을 만들고 그 사업 번호를, 원래 사업이면 저장된 번호 그대로.
 * 답이 아니거나 저장된 사업이 없으면 null(아무것도 바꾸지 않는다). 부르는 곳: app/api/talk/route.ts(차례 시작 · context 를 만들기 전)
 */
export async function settleSwitch(
  input: { history: ReadonlyArray<{ role: string; text: string }>; message: string; planId: string | null; saved?: Saved | null },
  start: (sentence: string) => Promise<{ ok: true; business: { planId: string; title: string } } | { ok: false }>,
): Promise<{ choice: "new" | "old"; planId: string; title?: string } | null> {
  if (!input.planId) return null;
  const answer = switchAnswer(input.history, input.message, input.saved);
  if (!answer) return null;
  if (answer.choice === "old") return { choice: "old", planId: input.planId };
  const started = await start(answer.sentence);
  return started.ok ? { choice: "new", planId: started.business.planId, title: started.business.title } : null;
}
