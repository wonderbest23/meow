import type { TalkCard, TalkMessage } from "../talk/protocol";
import type { ArtifactKind, ArtifactSummary } from "./types";

/*
 * 보관함 줄의 동작 — 참고 앱 앱 코드 사실(명세 05 §6: open_chat_file · share_chat_file · save_chat_file · copy_chat_file · open_chat_file_message · delete_chat_file,
 * 그 순서로 한 덩어리 — dha.java:151-156)과 우리 규칙 R-FILE-1 · R-FILE-2(명세 05 437 · 438행):
 *   줄마다 열기 · 공유 · 저장 · 복사(글이면) · 대화에서 보기 · 지우기. 지울 수 없는 것(deletable 아님)은 지우기가 없다. 지우기는 한 번 묻는다.
 *   공유는 휴대폰의 공유 시트(navigator.share — 파일을 넘길 수 없는 기기에서는 줄을 빼고 그린다 — 화면이 정한다)
 *   복사는 글인 것만 — 문서(장 · 문단 · 목록 · 표를 글로, lib/artifacts/document.ts docSpecMarkdown). 그림 · 묶음 · 미니앱은 복사가 없다
 *   대화에서 보기는 그 파일이 나온 대화 자리로 — 대화 화면이 ?find= 의 카드를 찾아 그 말풍선까지 내린다(app/plan/talk/use-talk-extras.ts).
 *     이 기기에 그 대화가 없으면(다른 기기에서 만든 것) 대화만 연다 — 구현(대입: 대화 첫 화면 그대로)
 * 메뉴가 뜨는 몸짓(길게 누르기 · 오른쪽 클릭)과 상자는 대화 말풍선 길게 누르기 실측(10 문서 3-7 · 3-8)의 부품을 그대로 쓴다 — 보관함에서 뜨는 모양 = 구현(대입: 그 실측 부품).
 * 규칙 시험: scripts/artifacts-archive.test.ts
 */
export type ArchiveAction = "open" | "share" | "save" | "copy" | "chat" | "delete";
export const ARCHIVE_ACTION_ORDER: readonly ArchiveAction[] = ["open", "share", "save", "copy", "chat", "delete"];
export const ARCHIVE_ACTION_LABEL: Record<ArchiveAction, string> = { open: "열기", share: "공유", save: "저장", copy: "복사", chat: "대화에서 보기", delete: "지우기" };

/** R-FILE-2 — 지우기는 한 번 묻는다, 여러 개면 개수를 말한다 */
export const archiveDeleteAsk = (count = 1) => (count > 1 ? `파일 ${count}개를 지울까요?` : "이 파일을 지울까요?");
export const ARCHIVE_DELETE_FAILED = "지우지 못했어요. 잠시 뒤에 다시 해 주세요.";
export const ARCHIVE_COPIED = "복사했어요";

const HAS: Record<ArtifactKind, readonly ArchiveAction[]> = {
  document: ["open", "share", "save", "copy", "chat", "delete"],
  image: ["open", "share", "save", "chat", "delete"],
  capture: ["open", "share", "save", "chat", "delete"],
  bundle: ["open", "share", "save", "chat", "delete"],
  // 미니앱은 파일이 아니다(바깥으로 내보내지 않는다 — lib/artifacts/miniapp.ts) — 열면 미니앱 화면
  miniapp: ["open", "chat", "delete"],
};

export function archiveActions(item: Pick<ArtifactSummary, "kind" | "deletable">): ArchiveAction[] {
  return ARCHIVE_ACTION_ORDER.filter((action) => HAS[item.kind].includes(action) && (action !== "delete" || item.deletable));
}

/**
 * 받는 파일 이름 = 결과물 제목 + 확장자(예: '가게 포스터.svg'). 파일 이름에 못 쓰는 글자 · 제어 글자는 빼고 80자까지, 비면 대신 이름.
 * 예전엔 그림이 늘 image.svg · 캡처가 capture.png 로 받아졌다(2026-12-07 사이트 점검 B-57). 규칙 시험: scripts/site-check-tabs.test.ts
 */
export function artifactFileName(title: string | null | undefined, ext: string, fallback: string): string {
  const clean = (title ?? "").normalize("NFC").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").slice(0, 80).trim();
  return `${clean || fallback}.${ext}`;
}

export const TALK_FIND_PARAM = "find";
export const miniappHref = (id: string) => `/plan/miniapp/${encodeURIComponent(id)}`;

/** 줄 하나의 주소 — 열기(미니앱은 미니앱 화면, 나머지는 파일 길) · 저장(내려받기) · 대화에서 보기 */
export function archiveLinks(item: Pick<ArtifactSummary, "id" | "kind" | "planId" | "chatKey">): { open: string; save: string | null; chat: string } {
  const id = encodeURIComponent(item.id);
  const find = `${TALK_FIND_PARAM}=${encodeURIComponent(item.chatKey ?? item.id)}`;
  return {
    open: item.kind === "miniapp" ? miniappHref(item.id) : `/api/artifacts/${id}/file`,
    save: item.kind === "miniapp" ? null : `/api/artifacts/${id}/file?download=1`,
    chat: `/plan/talk?${item.planId ? `planId=${encodeURIComponent(item.planId)}&` : ""}${find}`,
  };
}

/** 대화 카드가 보관함 줄의 것인가 — 결과물 카드는 결과물 번호, 서류 카드는 서류 목록 번호, 그 밖(승인 · 브라우저 카드)은 카드 번호 */
export function cardMatches(card: TalkCard, key: string): boolean {
  if (card.kind === "artifact") return card.artifactId === key;
  if (card.kind === "documents") return card.card.boardId === key;
  return card.id === key;
}

/** 그 카드가 든 마지막 말 — 같은 서류 목록의 카드가 여럿이면(만들기 → 채우기 → 묶기) 마지막(묶은 것) */
export function findCardMessage(messages: readonly TalkMessage[], key: string): string | null {
  for (let at = messages.length - 1; at >= 0; at -= 1) if (messages[at].cards?.some((card) => cardMatches(card, key))) return messages[at].id;
  return null;
}
