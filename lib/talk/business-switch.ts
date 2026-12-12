import raw from "../../data/talk/business-switch.json";
import { otherBusiness, sameBusiness } from "./business-line";

/*
 * 사업 바꾸기 한 번 묻기 — 표 data/talk/business-switch.json(까닭 · 사례는 표의 about).
 *   switchNeeded   저장된 사업(이름 · 첫 사업 문장)과 이번 사업 문장이 다른 사업이라고 코드가 보일 때만 true(종류를 모르면 묻지 않는다)
 *   switchAsk      물음 한 문장 + 보기 둘(새 사업으로 · ○○ 이어 가기) — 있는 보기 칩(choices 사건)으로 낸다(lib/talk/tools.ts save_facts · make_plan)
 *   switchAnswer   바로 앞 AI 답이 그 물음이고 이번 말이 보기 가운데 하나면 고른 쪽과 물음을 낳은 손님 말(새 사업 문장)
 *   businessSaid   지역 · 동네를 앞 말에서 가져올 때 볼 말 — 지금 사업 종류를 말한 줄보다 앞서 다른 사업을 말한 줄이 있으면 그 뒤부터만
 * 규칙 시험: scripts/rule-business-switch.test.ts
 */
const TABLE = raw as { question: string; questionHead: string; newOption: string; oldOption: string; nameMax: number; newAnswer: string[]; oldAnswer: string[] };
const NEW_ANSWER = TABLE.newAnswer.map((pattern) => new RegExp(pattern)), OLD_ANSWER = TABLE.oldAnswer.map((pattern) => new RegExp(pattern));
type Saved = { title: string; about?: string };

const shortName = (saved: Saved) => {
  const name = (saved.title || saved.about || "").replace(/\s+/g, " ").trim();
  return name.length > TABLE.nameMax ? `${name.slice(0, TABLE.nameMax).trim()}…` : name;
};

/** 저장된 사업과 이번 사업 문장이 다른 사업인가 — 둘 다 업종 종류가 있고 겹치지 않을 때만 */
export function switchNeeded(saved: Saved | null, sentence: string): boolean {
  if (!saved || !sentence.trim()) return false;
  const names = [saved.title, saved.about ?? ""].filter((name) => name.trim()).join("\n");
  return Boolean(names) && otherBusiness(sentence, names);
}

export function switchAsk(saved: Saved): { question: string; options: string[] } {
  const name = shortName(saved);
  return { question: TABLE.question.replace("{name}", name), options: [TABLE.newOption, TABLE.oldOption.replace("{name}", name)] };
}

/** 그 글이 사업 바꾸기 물음인가(지난 차례가 코드가 쓴 물음인지 — 엔진의 '배경' 표시 · 답 읽기) */
export const switchAsked = (text: string): boolean => text.includes(TABLE.questionHead);

export function switchAnswer(history: ReadonlyArray<{ role: string; text: string }>, message: string): { choice: "new" | "old"; sentence: string } | null {
  const turns = history.filter((item) => (item.role === "user" || item.role === "assistant") && typeof item.text === "string");
  const last = turns.at(-1);
  if (!last || last.role !== "assistant" || !switchAsked(last.text)) return null;
  const said = message.trim();
  const choice = NEW_ANSWER.some((pattern) => pattern.test(said)) ? "new" : OLD_ANSWER.some((pattern) => pattern.test(said)) ? "old" : null;
  if (!choice) return null;
  const sentence = turns.slice(0, -1).reverse().find((item) => item.role === "user")?.text.trim() ?? "";
  return sentence ? { choice, sentence } : null;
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
  input: { history: ReadonlyArray<{ role: string; text: string }>; message: string; planId: string | null },
  start: (sentence: string) => Promise<{ ok: true; business: { planId: string; title: string } } | { ok: false }>,
): Promise<{ choice: "new" | "old"; planId: string; title?: string } | null> {
  if (!input.planId) return null;
  const answer = switchAnswer(input.history, input.message);
  if (!answer) return null;
  if (answer.choice === "old") return { choice: "old", planId: input.planId };
  const started = await start(answer.sentence);
  return started.ok ? { choice: "new", planId: started.business.planId, title: started.business.title } : null;
}
