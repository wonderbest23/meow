import { isDocFormat } from "./document";
import { ARTIFACT_KINDS, type ArtifactKind, type TalkArtifactCard } from "./types";

/*
 * 대화 기록에 남은 결과물 카드 고르기 — 이 기기 · 서버 대화 기록(lib/talk/storage.ts cleanTalkCard)이 다시 읽을 때. 모양이 틀리면 null(버린다).
 * 결과물 번호는 uuid 모양만, 아이콘은 짧은 글 하나만(그리는 쪽이 이모지로 쓴다).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function cleanArtifactCard(card: Record<string, unknown>): TalkArtifactCard | null {
  const what = card.what as ArtifactKind;
  if (typeof card.id !== "string" || typeof card.title !== "string" || typeof card.line !== "string") return null;
  if (typeof card.artifactId !== "string" || !UUID.test(card.artifactId) || !ARTIFACT_KINDS.includes(what)) return null;
  const version = typeof card.version === "number" && Number.isInteger(card.version) && card.version >= 1 && card.version <= 100000 ? card.version : 1;
  const icon = typeof card.icon === "string" && card.icon.trim() && card.icon.length <= 16 ? card.icon : undefined;
  return { kind: "artifact", id: card.id, artifactId: card.artifactId, what, title: card.title, line: card.line, version, ...(isDocFormat(card.format) ? { format: card.format } : {}), ...(icon ? { icon } : {}) };
}
