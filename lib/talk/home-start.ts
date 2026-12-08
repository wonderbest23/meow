import { clearLandingIdea, normalizeLandingIdea, readLandingIdea, stashLandingIdea } from "../plan-builder/landing-idea";
import { TALK_HOME } from "./entry";

/*
 * 첫 화면(/) 입력칸 · 시작 단추 → 대화 탭(/plan/talk)의 첫 마디(2026-12-08 사이트 점검: 큰 입력칸에 쓴 말이 옛 작업실(/plan/studio)로 갔다).
 * 순수 모듈(첫 화면 · 대화 화면 · 시험이 같이 쓴다).
 *   보내는 쪽  homeStartHref — 쓴 말을 이 탭의 세션 저장소에 잠깐(5분, lib/plan-builder/landing-idea.ts) 맡기고 대화 탭 주소를 돌려준다.
 *              주소에는 글을 싣지 않는다 — 남이 만든 링크(/plan/talk?idea=…)로 손님 말을 지어 바로 보내지 못하게(lib/talk/explore-start.ts 와 같은 원칙).
 *              로그인 전이면 대화 탭이 로그인 안내를 그리고, 로그인하고 돌아오면 같은 탭의 보관본을 읽는다.
 *   받는 쪽    takeHomeStart — 대화 화면이 열릴 때 한 번 읽고 바로 지운다(새로 고침 · 뒤로 가기로 두 번 보내지 않게). 뜻 없는 글 · 5분 지난 글은 버린다.
 * 규칙 시험: scripts/home-input-to-talk.test.ts · scripts/rule-no-studio-links.test.ts
 */
type KeyStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

/** 시작 단추(입력칸 아래 · '내 사업으로 해 보기' 카드)가 대신 보내는 첫 마디 — 예전 새 대화의 첫 선택지(?entry=)와 같은 세 갈래 */
export const HOME_ENTRY_SAY = {
  startup: "처음 창업하려고 해요. 생각한 사업을 같이 정리해 주세요.",
  operating: "이미 사업을 하고 있어요. 내 사업을 더 잘되게 하고 싶어요.",
  exploring: "아직 사업 아이디어가 없어요. 저에게 맞는 사업을 추천해 주세요.",
} as const;
export type HomeEntry = keyof typeof HOME_ENTRY_SAY;

/** 쓴 말을 맡기고 대화 탭 주소를 돌려준다. 비었거나 뜻 없는 글이면 맡기지 않고 대화 탭만 연다 */
export function homeStartHref(storage: KeyStorage | null | undefined, text: string, now: number): string {
  if (normalizeLandingIdea(text)) stashLandingIdea(storage, text, now);
  return TALK_HOME;
}

/** 대화 화면이 열릴 때 — 맡긴 첫 마디(없으면 null)를 꺼내고 지운다. 주소는 보지 않는다 */
export function takeHomeStart(storage: KeyStorage | null | undefined, now: number): string | null {
  if (!storage) return null;
  const found = readLandingIdea("", storage, now);
  clearLandingIdea(storage);
  return found?.text ?? null;
}

/** 브라우저의 이 탭 세션 저장소 — 막혀 있으면 null */
export function tabStorage(): KeyStorage | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}
