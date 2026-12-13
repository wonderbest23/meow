import { primeLinkPreview } from "../../plan/talk/TalkLinkPreview";
import { primeScheduleDraft } from "../../plan/talk/TalkScheduleCard";
import type { LinkPreview } from "../../../lib/talk/link-preview";
import type { TalkCard } from "../../../lib/talk/protocol";

/*
 * 확인 화면(/dev/talk-cards)의 카드 종류 장면 — 서버에 묻는 카드도 서버 답과 상관없이 같은 모양으로 그린다(화면 규칙이 재는 장면이 로그인 · 앞 검사의 흔적에 따라 사라지지 않게).
 * 묻는 대신 장면 자료를 먼저 넣어 둔다: 링크 카드는 미리보기 · 예약 확인 카드는 '아직 초안'(2026-12-13 — 로그인한 화면 규칙에서 404 SCHEDULE_NOT_FOUND 를 받아 장면이 사라졌다).
 * 규칙 시험: scripts/rule-card-scenes-steady.test.ts(서버가 어떤 답을 해도 장면마다 같은 그림)
 */
export type KindScene = { key: string; card: TalkCard; live?: boolean; preview?: LinkPreview };

export function primeKindScenes(scenes: readonly KindScene[]) {
  for (const scene of scenes) {
    if (scene.preview && scene.card.kind === "link") primeLinkPreview(scene.card.url, scene.preview);
    if (scene.card.kind === "schedule") primeScheduleDraft(scene.card.scheduleId);
  }
}
