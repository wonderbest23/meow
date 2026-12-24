import registration from "../../data/business-facts/registration.json";
import taxCalendar from "../../data/business-facts/tax-calendar.json";
import taxType from "../../data/business-facts/tax-type.json";
import { HUB_LESSONS } from "./learn";

/*
 * 배우기 일곱 가지의 답 — 확인된 사업 사실 표(data/business-facts)에서 서버가 꺼내 화면에 넘긴다. 답을 여기서 새로 쓰지 않는다.
 *   확인이 끝나지 않았거나(status) 다시 확인할 날이 지난 사실은 싣지 않는다(틀린 세금 이야기가 남지 않게)
 * 규칙 시험: scripts/startup-hub.test.ts
 */
type Fact = { id: string; status: string; answer: string; checkedAt: string; recheckBy: string; agency?: string; sources: ReadonlyArray<{ url: string; title: string }> };
const FACTS = [...registration, ...taxCalendar, ...taxType] as unknown as readonly Fact[];
export type HubLessonView = { id: string; title: string; todo?: string; stage: "idea" | "prep" | "open"; answer: string; minutes: number; checkedAt: string; source: { url: string; title: string } };

export function hubLessons(today: string): HubLessonView[] {
  return HUB_LESSONS.flatMap((lesson) => {
    const fact = FACTS.find((item) => item.id === lesson.fact);
    const source = fact?.sources.find((item) => item.url.startsWith("https://"));
    if (!fact || !source || fact.status !== "verified" || fact.recheckBy < today) return [];
    return [{ id: lesson.id, title: lesson.title, todo: lesson.todo, stage: lesson.stage, answer: fact.answer, minutes: Math.max(1, Math.ceil(fact.answer.length / 500)), checkedAt: fact.checkedAt, source: { url: source.url, title: source.title } }];
  });
}
