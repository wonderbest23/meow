import { EXPLORE_TASKS } from "../explore/tasks";
import { SHOWCASE_BUSINESSES } from "../explore/showcase-data";
import { IDEA_PARAM, IDEA_PICK_PARAM, ideaStart } from "../people/idea-start";
import { TALK_ASK_PARAM, TALK_PERSON_PARAM, talkAskSentence } from "./asks";
import { EXPLORE_TASK_PARAM, TALK_RUN_PARAM, TALK_SHOWCASE_PARAM } from "./explore-start";

/*
 * 로그인하고 돌아올 대화 주소 — 고른 일(일감 · 사업 · 예시 질문)을 잃지 않게 그 열쇠를 그대로 싣는다(2026-12-25: 예전에는 늘 /plan/talk 로 돌아와 고른 일이 사라졌다).
 * 아는 열쇠 · 짧은 번호 모양 값만 싣는다 — 문장은 언제나 우리 표에서 찾는다(lib/talk/explore-start.ts takeTalkOpen). 규칙 시험: scripts/rule-guest-first-use.test.ts
 */
export type TalkLoginParams = Record<string, string | string[] | undefined>;
const KEYS = [EXPLORE_TASK_PARAM, IDEA_PARAM, IDEA_PICK_PARAM, TALK_SHOWCASE_PARAM, TALK_ASK_PARAM, TALK_PERSON_PARAM, TALK_RUN_PARAM, "planId", "new"] as const;
const VALUE = /^[A-Za-z0-9_-]{1,80}$/;
const one = (params: TalkLoginParams, key: string) => { const value = params[key]; return typeof value === "string" && VALUE.test(value) ? value : null; };

export function talkLoginNext(params: TalkLoginParams): string {
  const query = new URLSearchParams();
  for (const key of KEYS) { const value = one(params, key); if (value !== null) query.set(key, value); }
  const text = query.toString();
  return `/plan/talk${text ? `?${text}` : ""}`;
}

/** 로그인 앞 화면이 보여 줄 '이어 갈 일' 한 줄 — 표에 있는 것만(없으면 null) */
export function askedLine(params: TalkLoginParams): string | null {
  const task = one(params, EXPLORE_TASK_PARAM), idea = one(params, IDEA_PARAM), showcase = one(params, TALK_SHOWCASE_PARAM), ask = one(params, TALK_ASK_PARAM);
  if (task) return EXPLORE_TASKS.find((item) => item.id === task)?.title ?? null;
  if (idea) return ideaStart(idea, one(params, IDEA_PICK_PARAM))?.title ?? null;
  if (showcase) { const found = SHOWCASE_BUSINESSES.find((item) => item.id === showcase); return found ? `${found.name}처럼 시작하기` : null; }
  return ask ? talkAskSentence(ask) : null;
}
