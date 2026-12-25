import { exploreStart } from "../explore/tasks";
import { showcaseSentence } from "../explore/showcase-data";
import { IDEA_PARAM, IDEA_PICK_PARAM, ideaStart } from "../people/idea-start";
import { findPerson, type PeopleStorage } from "../people/store";
import { TALK_ASK_PARAM, TALK_PERSON_ASK, TALK_PERSON_PARAM, personAskSentence, talkAskSentence } from "./asks";
import { CONNECT_DRAFT_KEY, TALK_CONNECT_PARAM, isConnectDraft } from "../connect/apps";
import { OPEN_DRAFT_KEY, TALK_OPEN_PARAM, isOpenDraft } from "../open/open-config";
import { SCHEDULE_ID, TALK_SCHEDULE_EDIT_PARAM } from "./profile-view";
import type { TalkFrom } from "./from";

/*
 * 둘러보기(/plan/explore)의 [시작] → 자율 채팅(/plan/talk?task=<번호>). 주소에는 일감 번호만 있고 보낼 문장 · 일의 이름은 일감 표(lib/explore/tasks.ts)에서 찾는다.
 * 묻지 않고 바로 손님 말로 보낸다 — 내 말풍선 위에 꼬리표 한 줄(어디서 고른 일인지 · 일의 이름 — lib/talk/from.ts)이 붙는다(2026-12-06 참고 앱 행동 표 [둘러보기 [시작]]).
 * 한 번만 보낸다: 문장을 꺼내기 전에 주소에서 task 를 먼저 지운다(history.replaceState — 기록 줄을 바꾼다). 그래서 새로 고침 · 뒤로 가기 · 앞으로 가기로
 * 같은 주소에 다시 와도 task 가 없어 두 번 보내지 않는다. 표에 없는 번호 · 준비 중인 일은 주소에서 지우기만 하고 보내지 않는다.
 * 사람 탭 직원 연결 아이디어의 큰 단추(?idea=<번호>&pick=<순번> — lib/people/idea-start.ts)도 같은 길: 문장은 아이디어 표에서 만들고, 바로 보내고, 출처 줄은 kind "idea".
 * 사례 · 사람 · 보관함 · 연결에서 온 문장은 그대로 입력창 초안(손님이 고쳐 보낸다).
 * 규칙 시험: scripts/talk-explore-start.test.ts
 */
export const EXPLORE_TASK_PARAM = "task";

export type ExploreStartWindow = {
  location: { pathname: string; search: string; hash: string };
  history: { replaceState(data: unknown, unused: string, url: string): void };
  /** 앱 · 서비스 연결에서 목록에 없을 때 넘기는 초안('○○ 연결하고 싶어') — 이 기기 세션 저장소에만 있다(lib/connect/apps.ts) · 사람들 사업의 [가져와서 고치기] 초안(lib/open/open-config.ts)도 같다 */
  sessionStorage?: { getItem(key: string): string | null; removeItem(key: string): void };
};

/** 알림 메일 [확인하기](lib/notify-work/content.ts workLink) — /plan/talk?run=<작업 번호> */
export const TALK_RUN_PARAM = "run";
/**
 * 사업 구경의 '이 사업처럼 시작하기'(lib/explore/showcase-data.ts showcaseStartHref) — /plan/talk?showcase=<사업 번호>.
 * 문장은 사업 표의 showcaseSentence 로 찾는다(표에 없는 번호 · 주소에 실린 아무 글은 지우기만 하고 초안을 넣지 않는다)
 */
export const TALK_SHOWCASE_PARAM = "showcase";
const RUN_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** scheduleEdit = 프로필의 예약 고치기(?schedule-edit=) — 대화 끝에 고치기 첫 말을 더할 예약 번호(app/plan/talk/talk-profile.tsx) */
/** 바로 보낼 손님 말 — 문장과 출처(말풍선 위 꼬리표 한 줄) */
export type TalkStart = { text: string; from: TalkFrom };
/** draft: 입력창 초안 · start: 바로 보낼 말(둘러보기 [시작]일 때만 있다) · runId: 열 작업 */
export type TalkOpen = { draft: string | null; runId: string | null; start?: TalkStart; scheduleEdit?: string | null };

/**
 * 대화 화면을 열 때 주소에서 꺼내는 것 — task(둘러보기 [시작])는 바로 보낼 말, showcase · ask(사람 · 보관함 탭 — lib/talk/asks.ts) · 연결은 입력창 초안, run 은 열 작업.
 * 모두 꺼낸 뒤 주소에서 지운다(새로 고침 · 뒤로 가기로 다시 넣지 않게). 초안은 보내지 않는다 — 손님이 고쳐 보낸다.
 * 문장은 주소가 아니라 표에서 찾는다(남이 만든 링크로 손님 말을 지어 넣지 못하게). 작업 번호는 모양만 본다 — 그 손님의 작업인지는 작업 카드가 서버에 물을 때 문지기가 본다.
 */
/** 사람 프로필의 [AI에게 부탁하기](?ask=person&person=<번호>) — 이름은 이 기기의 사람 목록에서만 찾는다(주소에는 번호만) */
const personSentence = (id: string | null, storage: PeopleStorage | null) => {
  const person = id && storage ? findPerson(storage, id) : null;
  // 차단한 사람(lib/people/store.ts blocked)은 초안을 만들지 않는다 — 프로필에도 [AI에게 부탁하기]가 없다
  return person && !person.blocked ? personAskSentence(person.name) : null;
};
const localPeople = (): PeopleStorage | null => { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } };

export function takeTalkOpen(win: ExploreStartWindow, sentences: { showcase(id: string | null): string | null } = { showcase: showcaseSentence }, people: PeopleStorage | null = localPeople()): TalkOpen {
  const params = new URLSearchParams(win.location.search);
  const keys = [EXPLORE_TASK_PARAM, IDEA_PARAM, IDEA_PICK_PARAM, TALK_SHOWCASE_PARAM, TALK_ASK_PARAM, TALK_PERSON_PARAM, TALK_RUN_PARAM, TALK_CONNECT_PARAM, TALK_OPEN_PARAM, TALK_SCHEDULE_EDIT_PARAM].filter((key) => params.has(key));
  if (!keys.length) return { draft: null, runId: null };
  const task = params.get(EXPLORE_TASK_PARAM), idea = params.get(IDEA_PARAM), pick = params.get(IDEA_PICK_PARAM), showcase = params.get(TALK_SHOWCASE_PARAM), ask = params.get(TALK_ASK_PARAM), person = params.get(TALK_PERSON_PARAM), run = params.get(TALK_RUN_PARAM) ?? "", edit = params.get(TALK_SCHEDULE_EDIT_PARAM) ?? "";
  for (const key of keys) params.delete(key);
  const query = params.toString();
  win.history.replaceState(null, "", `${win.location.pathname}${query ? `?${query}` : ""}${win.location.hash}`);
  const found = task !== null ? exploreStart(task) : null;
  const fromIdea = !found && idea !== null ? ideaStart(idea, pick) : null;
  const start: TalkStart | null = found ? { text: found.say, from: { kind: "suggestion", title: found.title } } : fromIdea ? { text: fromIdea.say, from: { kind: "idea", title: fromIdea.title } } : null;
  const draft = start ? null : (showcase !== null ? sentences.showcase(showcase) : null) ?? (ask === TALK_PERSON_ASK ? personSentence(person, people) : talkAskSentence(ask)) ?? (keys.includes(TALK_CONNECT_PARAM) ? takeKept(win, CONNECT_DRAFT_KEY, isConnectDraft) : null) ?? (keys.includes(TALK_OPEN_PARAM) ? takeKept(win, OPEN_DRAFT_KEY, isOpenDraft) : null);
  return { draft, runId: RUN_ID.test(run) ? run : null, ...(start ? { start } : {}), ...(SCHEDULE_ID.test(edit) ? { scheduleEdit: edit } : {}) };
}

/** 연결 추가 · 사람들 사업의 초안 — 주소의 글은 쓰지 않고 세션 저장소에서 한 번만 꺼내 지운다. 우리 모양('… 연결하고 싶어' · 길이 상한)이 아니면 버린다 */
function takeKept(win: ExploreStartWindow, key: string, ours: (value: unknown) => value is string): string | null {
  try {
    const value = win.sessionStorage?.getItem(key) ?? null;
    win.sessionStorage?.removeItem(key);
    return ours(value) ? value : null;
  } catch { return null; }
}

/** 주소의 task 를 꺼내 지우고, 바로 보낼 말을 돌려준다. task 가 없으면 아무것도 바꾸지 않고 null */
export function takeExploreStart(win: ExploreStartWindow): TalkStart | null {
  return new URLSearchParams(win.location.search).has(EXPLORE_TASK_PARAM) ? takeTalkOpen(win).start ?? null : null;
}
