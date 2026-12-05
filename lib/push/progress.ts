import { WORK_NOTICE_TEXT, isNeedKey, type NoticeKey, type WorkNotice } from "../notify-work/content";

/*
 * 진행 표시 내용(2026-12-06) — 작업 알림 한 벌(WorkNotice)을 진행 표시 한 칸으로 바꾸는 순수 함수. 시험: scripts/app-push.test.ts
 * 근거: 참고 앱 진행 알림(명세 04 2-1 ~ 2-4, 10 5장 실측).
 *   - 내용은 9칸(headline · detail · tone · badge · glyph · siteHost · progress · marks · complete) — 전부 서버가 정한다. 앱은 칸을 보고 색 · 그림만 고른다.
 *   - tone: attention(사람이 필요 — 눈에 띄는 색 + [확인하기]) · failure(실패) · normal / glyph: approval · input · none
 *   - 같은 일(displayId = 알림 자리)은 같은 자리를 고치고, 번호(stamp)가 작은 소식은 버린다
 *   - 진행 중 걸음은 조용히, 사람이 필요 · 끝 · 실패만 울린다(alert)
 *   - 끝(end)이면 정해진 초 뒤 사라진다 — 실측 4분 59초(10 5장) → 300초
 *   - 내용 숨김이면 제목은 서버 표의 숨김 글, 세부 · 사이트는 비운다
 * 아이폰에서는 이 내용이 잠금 화면 진행 표시(Live Activity)의 상태 칸이 된다(mobile/ios/App/OneulWidgets/WorkActivityAttributes.swift 와 같은 이름).
 */

export type ProgressTone = "attention" | "failure" | "normal";
export type ProgressGlyph = "approval" | "input" | "none";
export type TaskProgressContent = {
  headline: string;
  detail: string;
  tone: ProgressTone;
  badge: string;
  glyph: ProgressGlyph;
  siteHost: string;
  /** 0 ~ 1 */
  progress: number;
  /** 막대 위 단계 점(0 과 1 사이) */
  marks: number[];
  complete: boolean;
};
export type ProgressEvent = { displayId: string; event: "update" | "end"; stamp: number; alert: boolean; dismissAfterS: number; account: string; link: string; content: TaskProgressContent };

/** 끝난 진행 표시가 사라지기까지 — 실측(10 5장): 끝난 진행 알림 timeout 4분 59초 */
export const END_DISMISS_AFTER_S = 300;
/** 내용 숨김 때 제목이 고르는 자리 — 실패 · 끝 · 승인 · 입력 · 진행 중(명세 04 2-3). 글은 서버 문구 표(lib/notify-work/content.ts)에서 */
export const HIDDEN_PROGRESS_SLOTS = ["failure", "complete", "approval", "input", "working"] as const;

/** 숨김 제목 자리 고르기 — 차례 그대로: 실패 → 끝 → 승인 → 입력 → 진행 중(명세 04 2-3) */
export function hiddenProgressSlot(content: Pick<TaskProgressContent, "tone" | "complete" | "glyph">): typeof HIDDEN_PROGRESS_SLOTS[number] {
  if (content.tone === "failure") return "failure";
  if (content.complete) return "complete";
  if (content.glyph === "approval") return "approval";
  if (content.glyph === "input") return "input";
  return "working";
}

const HIDDEN_SLOT_TEXT: Record<typeof HIDDEN_PROGRESS_SLOTS[number], NoticeKey> = { failure: "failed", complete: "done", approval: "need_approval", input: "need_input", working: "running" };
/** 이미 보낸 진행 내용을 '내용 숨김'으로 — 제목은 자리에 맞는 표의 숨김 글, 세부 · 사이트 · 짧은 글은 비운다 */
export function hideProgressContent(content: TaskProgressContent): TaskProgressContent {
  return { ...content, headline: WORK_NOTICE_TEXT[HIDDEN_SLOT_TEXT[hiddenProgressSlot(content)]].hiddenTitle, detail: "", siteHost: "", badge: "" };
}

const glyphOf = (key: NoticeKey): ProgressGlyph => key === "need_approval" ? "approval" : isNeedKey(key) ? "input" : "none";
const toneOf = (key: NoticeKey): ProgressTone => isNeedKey(key) ? "attention" : key === "failed" ? "failure" : "normal";
const ENDS: readonly NoticeKey[] = ["done", "failed", "stopped"];

export function progressFromNotice(notice: WorkNotice, account: string): ProgressEvent {
  const end = ENDS.includes(notice.key);
  const done = notice.progress ? notice.progress.done : 0, total = notice.progress ? notice.progress.total : 0;
  const ratio = notice.key === "done" ? 1 : total > 0 ? Math.min(Math.max(done / total, 0), 1) : 0;
  return {
    displayId: notice.slot,
    event: end ? "end" : "update",
    stamp: notice.stamp,
    alert: notice.sound,
    dismissAfterS: end ? END_DISMISS_AFTER_S : 0,
    account,
    link: notice.link,
    content: {
      headline: notice.title,
      detail: notice.hidden ? "" : notice.detail ?? "",
      tone: toneOf(notice.key),
      // 진행 중일 때만 짧은 글(몇 번째 걸음)
      badge: !end && !notice.hidden && total > 0 ? `${done}/${total}` : "",
      glyph: glyphOf(notice.key),
      siteHost: notice.hidden ? "" : notice.siteName ?? "",
      progress: Math.round(ratio * 1000) / 1000,
      marks: [],
      complete: notice.key === "done",
    },
  };
}
