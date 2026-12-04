import type { TalkAskKey } from "../talk/asks";
import { DOC_FORMAT_INFO, type ArtifactKind, type ArtifactSummary } from "./types";

/*
 * 보관함 화면의 결과물 부분 — 결과물 스위치(TALK_ARTIFACTS_ENABLED)를 켠 운영자에게만 보인다(app/plan/files/page.tsx 가 artifactsOpen 으로 넘긴다).
 *   만들기 시트  참고 앱 실측 2-6 의 종류 줄 순서 그대로 문서 · 이미지 · 미니앱 — 그다음 우리 세 줄(사업계획서 · 홈페이지 · 서류)은 지우지 않고 그대로.
 *               줄 모양은 우리 줄과 같다(files.module.css .kind — 실측 88 · 사이 8 · #FAFAFA · 타일 48). 누르면 대화 초안(lib/talk/asks.ts — 우리 줄과 같은 길)
 *               설명 글은 우리 말로 썼다(참고 앱 문구를 옮기지 않는다)
 *   파일 목록    만든 결과물을 기존 파일 줄(files.module.css .item)에 날짜 묶음으로 함께 — 문서 · 그림은 누르면 파일 받기(/api/artifacts/[id]/file),
 *               미니앱은 미니앱 화면이 실측 대기라 아직 누를 수 없다(aria-disabled)
 * 규칙 시험: scripts/artifacts.test.ts · scripts/five-tabs-measured.test.ts · scripts/ui-rules.mjs ⑬
 */
export const ARTIFACT_SHEET_ROWS: ReadonlyArray<{ key: Extract<TalkAskKey, ArtifactKind>; title: string; text: string }> = [
  { key: "document", title: "문서", text: "PPT · 워드 · 엑셀 · PDF 파일을 말로 만들어 드려요" },
  { key: "image", title: "이미지", text: "포스터 · 메뉴판 · SNS 그림을 말로 그려 드려요" },
  { key: "miniapp", title: "미니앱", text: "장부 · 예약표 · 대시보드 같은 작은 앱을 만들어요" },
];

export type ArtifactFileItem = { key: string; kind: ArtifactKind; title: string; label: string; href: string | null; at: number };

const KIND_LABEL: Record<ArtifactKind, string> = { document: "문서", image: "이미지", miniapp: "미니앱" };

/** /api/artifacts 목록 → 파일 줄. 고친 때가 새 것이 위. 판이 둘 이상이면 'N판'을 붙인다 */
export function artifactFileItems(items: ArtifactSummary[]): ArtifactFileItem[] {
  return items
    .map((item) => ({
      key: `artifact-${item.id}`,
      kind: item.kind,
      title: item.title,
      label: [item.kind === "document" && item.format ? `${DOC_FORMAT_INFO[item.format].label} 문서` : KIND_LABEL[item.kind], ...(item.version > 1 ? [`${item.version}판`] : [])].join(" · "),
      href: item.kind === "miniapp" ? null : `/api/artifacts/${encodeURIComponent(item.id)}/file?download=1`,
      at: Date.parse(item.updatedAt) || 0,
    }))
    .sort((a, b) => b.at - a.at);
}
