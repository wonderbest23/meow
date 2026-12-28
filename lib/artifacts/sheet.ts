import type { TalkAskKey } from "../talk/asks";
import { archiveLinks } from "./archive-actions";
import { DOC_FORMAT_INFO, type ArtifactKind, type ArtifactSummary, type MadeKind } from "./types";

/*
 * 모음함(옛 이름 보관함) 화면의 결과물 부분 — 결과물 스위치(TALK_ARTIFACTS_ENABLED)가 켜져 있으면 보인다(app/plan/files/page.tsx 가 artifactsOpen 으로 넘긴다).
 *   만들기 시트  참고 앱 실측 2-6 의 종류 줄 순서 그대로 문서 · 이미지 · 미니앱 — 그다음 우리 세 줄(사업계획서 · 홈페이지 · 서류)은 지우지 않고 그대로.
 *               줄 모양은 우리 줄과 같다(files.module.css .kind — 실측 88 · 사이 8 · #FAFAFA · 타일 48). 누르면 대화 초안(lib/talk/asks.ts — 우리 줄과 같은 길)
 *               설명은 문장이 아니라 명사 예시만(2026-12-29 화면 점검 — 여섯 줄이 모두 '… 드려요'였다). 우리 말로 썼다(참고 앱 문구를 옮기지 않는다). 문서 줄은 파일 형식 대신 사장님 일 예시(견적서 · 안내문 · 매출표 — 워드 · PDF · 엑셀로 나온다, own-look files.documentLine)
 *   파일 목록    만든 결과물 · 대화의 서류 묶음을 기존 파일 줄(files.module.css .item)에 날짜 묶음으로 함께 — 누르면 열기(미니앱은 미니앱 화면 — 실측 12-8),
 *               길게 누르면 동작 메뉴(lib/artifacts/archive-actions.ts). 화면 캡처는 '미디어' 칸
 * 규칙 시험: scripts/artifacts.test.ts · scripts/five-tabs-measured.test.ts · scripts/ui-rules.mjs ⑬
 */
export const ARTIFACT_SHEET_ROWS: ReadonlyArray<{ key: Extract<TalkAskKey, MadeKind>; title: string; text: string }> = [
  { key: "document", title: "문서", text: "견적서 · 안내문 · 매출표" },
  { key: "image", title: "이미지", text: "포스터 · 메뉴판 · SNS 이미지" },
  { key: "miniapp", title: "미니앱", text: "장부 · 예약표 · 대시보드" },
];

/** 보관함 줄 하나 — summary 는 동작 메뉴(app/plan/files/FileMenu.tsx)가 쓴다 */
export type ArtifactFileItem = { key: string; kind: ArtifactKind; title: string; label: string; href: string; at: number; summary: ArtifactSummary; /** 그림 파일 — 누르면 원본 주소로 화면을 바꾸지 않고 앱 안 그림 보기(ImageViewer)로 연다(2026-12-12 운영 iOS: 돌아갈 길이 없었다) */ viewer: boolean };

/** 그림인 결과물 종류 — 열기 주소가 원본 파일이면 모음함은 앱 안 보기 창으로 연다(규칙 시험 scripts/rule-files-image-in-viewer.test.ts) */
export const ARTIFACT_IMAGE_KINDS: ReadonlySet<ArtifactKind> = new Set<ArtifactKind>(["image", "capture"]);
export const opensInViewer = (item: Pick<ArtifactSummary, "id" | "kind" | "planId" | "chatKey">): boolean => ARTIFACT_IMAGE_KINDS.has(item.kind) && archiveLinks(item).open.startsWith("/api/artifacts/");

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
      viewer: opensInViewer(item),
    }))
    .sort((a, b) => b.at - a.at);
}

/** 화면 캡처 → '미디어' 칸의 그림(새 것이 앞). src 는 파일 길(그 계정만 — 문이 본다) */
export type ArtifactMediaItem = { key: string; title: string; src: string; at: number; summary: ArtifactSummary };
export function artifactMediaItems(items: ArtifactSummary[]): ArtifactMediaItem[] {
  return items
    .filter((item) => item.kind === "capture")
    .map((item) => ({ key: `artifact-${item.id}`, title: item.title, src: archiveLinks(item).open, at: Date.parse(item.updatedAt) || 0, summary: item }))
    .sort((a, b) => b.at - a.at);
}
