import { normalizeLabel } from "./label-norm";
import { onSites } from "./net-guard";
import type { ScreenElement } from "./types";

/*
 * 준비된 게시물 — 손님이 우리 화면에서 사진 · 글을 보고 [올리기 · 예약]을 누른 일(내 채널 → 인스타그램).
 * 사진 파일과 글은 엔진이 쥐고 있고 두뇌는 '붙여라 · 넣어라'만 말한다(값을 보지도 바꾸지도 못한다).
 * 그래서 손님의 그 한 번이 '이 사진 · 이 글을 올린다'는 승인이고, 엔진은 사진과 글이 다 들어간 뒤의 올리기 단추 하나만 누른다.
 * 사이트마다 다른 것(올리기 단추 글 · 만들기 창 글 · 올라갔다는 글)은 이 표 한 곳에 — 규칙 시험 scripts/rule-prepared-post.test.ts
 */
/** maybe: 사진 · 글이 다 들어간 뒤 만들기 창에서 무엇인가를 눌렀다 — 이름 없는 그림 단추였거나 누르다 오류가 났어도 올라갔을 수 있다(그 뒤로는 '올리지 못했어요'가 아니라 '확인하지 못했어요') */
export type PostProgress = { attached: boolean; texted: boolean; shared: boolean; confirmed: boolean; maybe?: boolean };

export const PUBLISH_SITES: ReadonlyArray<{ site: string; name: string; start: string; /** 만들기 창을 여는 단추(아직 아무것도 올리지 않는다) */ open: RegExp; button: RegExp; screen: RegExp; done: RegExp }> = [
  // 2026-12-18 실측(크롬 · 로그인한 계정): [게시물] → '새 게시물 만들기' 창 → 파일 칸(여러 장) → 다음 → 다음 → 문구 → [공유하기]
  { site: "instagram.com", name: "인스타그램", start: "https://www.instagram.com/", open: /^(게시물|새 게시물|새로운 게시물|만들기|새 게시물 만들기|create|new post|post)$/i, button: /^(공유하기|share)$/i, screen: /새 게시물 만들기|create new post/i, done: /게시물이 공유되었습니다|your post has been shared|post shared/i },
];

export const publishSite = (url: string) => PUBLISH_SITES.find((row) => onSites(url, [row.site])) ?? null;

/** 이 사이트의 '올리기' 단추인가 — 누르면 공개 글이 올라간다. 준비된 게시물 일이 아니면 늘 손님에게 묻는다(guard.ts) */
export function publishButton(el: ScreenElement | null | undefined, url: string): boolean {
  const row = publishSite(url);
  if (!row || !el || el.kind === "input" || el.kind === "textarea" || el.kind === "select") return false;
  return row.button.test(normalizeLabel(el.label).trim());
}

/** 만들기 창을 여는 단추인가 — 이름에 '게시'가 있어 제출 단추처럼 보이지만 창만 연다. 준비된 게시물 일에서 사진을 넣기 전에만 묻지 않고 누른다(guard.ts) */
export function publishOpener(el: ScreenElement | null | undefined, url: string): boolean {
  const row = publishSite(url);
  if (!row || !el || el.kind === "input" || el.kind === "textarea" || el.kind === "select") return false;
  return row.open.test(normalizeLabel(el.label).trim());
}

/** 만들기 창이 떠 있는 화면인가 — 피드의 '공유하기'(남의 글 보내기) 그림 단추와 가른다 */
export const publishScreen = (url: string, text: string | undefined) => Boolean(publishSite(url)?.screen.test(text ?? ""));
/** 올라갔다는 글이 화면에 보이는가 — 이것을 본 뒤에만 '올렸어요'라고 말한다 */
export const publishDone = (url: string, text: string | undefined) => Boolean(publishSite(url)?.done.test(text ?? ""));

/** 준비된 게시물 일의 화면 크기 — 손님이 지켜보는 일이 아니라(대화 밖) 실측한 넓은 화면 그대로 연다 */
export const POST_VIEWPORT = { width: 1280, height: 800 } as const;
export const POST_LIMITS = { photosMax: 10, captionMax: 2200, fileBytesMax: 8 * 1024 * 1024 } as const;
