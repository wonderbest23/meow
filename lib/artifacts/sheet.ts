import type { TalkAskKey } from "../talk/asks";
import { archiveLinks } from "./archive-actions";
import { DOC_FORMAT_INFO, type ArtifactKind, type ArtifactSummary, type MadeKind } from "./types";

/*
 * 보관함 화면의 결과물 부분 — 결과물 스위치(TALK_ARTIFACTS_ENABLED)가 켜져 있으면 보인다(app/plan/files/page.tsx 가 artifactsOpen 으로 넘긴다).
 *   만들기 시트  참고 앱 실측 2-6 의 종류 줄 순서 그대로 문서 · 이미지 · 미니앱 — 그다음 우리 세 줄(사업계획서 · 홈페이지 · 서류)은 지우지 않고 그대로.
 *               줄 모양은 우리 줄과 같다(files.module.css .kind — 실측 88 · 사이 8 · #FAFAFA · 타일 48). 누르면 대화 초안(lib/talk/asks.ts — 우리 줄과 같은 길)
 *               설명 글은 우리 말로 썼다(참고 앱 문구를 옮기지 않는다)
 *   파일 목록    만든 결과물 · 대화의 서류 묶음을 기존 파일 줄(files.module.css .item)에 날짜 묶음으로 함께 — 누르면 열기(미니앱은 미니앱 화면 — 실측 12-8),
 *               길게 누르면 동작 메뉴(lib/artifacts/archive-actions.ts). 화면 캡처는 '미디어' 칸, 만든 그림은 '파일' 칸과 '미디어' 칸 둘 다(2026-12-07 사이트 점검 B-64)
 *               열기는 앱 안에서 보인다 — 문서는 문서 보기 시트(components/talk-doc-viewer.tsx), 그림 · 캡처는 그림 보기(components/image-viewer.tsx — <img> 라 SVG 안 스크립트가 돌지 않는다)
 * 규칙 시험: scripts/artifacts.test.ts · scripts/five-tabs-measured.test.ts · scripts/ui-rules.mjs ⑬
 */
export const ARTIFACT_SHEET_ROWS: ReadonlyArray<{ key: Extract<TalkAskKey, MadeKind>; title: string; text: string }> = [
  { key: "document", title: "문서", text: "PPT · 워드 · 엑셀 · PDF 파일을 말로 만들어 드려요" },
  { key: "image", title: "이미지", text: "포스터 · 메뉴판 · SNS 그림을 말로 그려 드려요" },
  { key: "miniapp", title: "미니앱", text: "장부 · 예약표 · 대시보드 같은 작은 앱을 만들어요" },
];

/** 보관함 줄 하나 — summary 는 동작 메뉴(app/plan/files/FileMenu.tsx)가 쓴다 */
export type ArtifactFileItem = { key: string; kind: ArtifactKind; title: string; label: string; href: string; at: number; summary: ArtifactSummary };

const KIND_LABEL: Record<ArtifactKind, string> = { document: "문서", image: "이미지", miniapp: "미니앱", bundle: "서류 묶음", capture: "화면 캡처" };

/**
 * /api/artifacts 목록 → 줄. 고친 때가 새 것이 위. 판이 둘 이상이면 'N판'을 붙인다.
 * 누르면 열기(lib/artifacts/archive-actions.ts archiveLinks — 미니앱은 미니앱 화면, 나머지는 파일 길). 화면 캡처는 '미디어' 칸(artifactMediaItems), 나머지는 '파일' 칸
 */
export function artifactFileItems(items: ArtifactSummary[]): ArtifactFileItem[] {
  return items
    .filter((item) => item.kind !== "capture")
    .map((item) => ({
      key: `artifact-${item.id}`,
      kind: item.kind,
      title: item.title,
      label: [item.kind === "document" && item.format ? `${DOC_FORMAT_INFO[item.format].label} 문서` : KIND_LABEL[item.kind], ...(item.version > 1 ? [`${item.version}판`] : [])].join(" · "),
      href: archiveLinks(item).open,
      at: Date.parse(item.updatedAt) || 0,
      summary: item,
    }))
    .sort((a, b) => b.at - a.at);
}

/** 그림이 보이는 결과물 — '미디어' 칸 · 그림 보기에 들어간다 */
export const ARTIFACT_PICTURE_KINDS: readonly ArtifactKind[] = ["image", "capture"];
/** 만든 그림 · 화면 캡처 → '미디어' 칸의 그림(새 것이 앞). src 는 파일 길(그 계정만 — 문이 본다) */
export type ArtifactMediaItem = { key: string; title: string; src: string; at: number; summary: ArtifactSummary };
export function artifactMediaItems(items: ArtifactSummary[]): ArtifactMediaItem[] {
  return items
    .filter((item) => ARTIFACT_PICTURE_KINDS.includes(item.kind))
    .map((item) => ({ key: `artifact-${item.id}`, title: item.title, src: archiveLinks(item).open, at: Date.parse(item.updatedAt) || 0, summary: item }))
    .sort((a, b) => b.at - a.at);
}
