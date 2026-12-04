/*
 * 결과물(보관함 '파일 · 미디어'에 쌓이는 것)의 모양 — 서버 · 화면 · 시험이 같이 본다. 아무것도 가져오지 않는다.
 * 근거(참고 앱 앱 코드 분석 — 명세 05 §6 · 01 §3-2, [확인] 표시만):
 *   보관함 목록 자료  archive_file_sections[{date_label, items[path, name, kind, detail, thumbnail_path, deletable]}] · archive_media_sections
 *   파일이 열리는 길  마크다운 문서 · HTML 결과물(html_artifact) · 동영상 · 다른 앱
 *   html_artifact     가둔 틀(sandbox allow-scripts allow-forms · default-src 'none') + 저장 칸(storage — 쓰기 opId · 읽기 seq 로 서버와 맞춤) + 스냅숏 보관
 * 우리 것: 고치면 새 판(version)이 생기고 옛 판도 남는다(최대 ARTIFACT_LIMITS.versions).
 */
export type ArtifactKind = "document" | "image" | "miniapp";
export const ARTIFACT_KINDS: readonly ArtifactKind[] = ["document", "image", "miniapp"];

/** 문서 파일 형식 — 만들기 시트 '문서' 줄의 네 가지(실측 2-6 설명의 역할: PPT · 워드 · 엑셀 · PDF) */
export type DocFormat = "pptx" | "docx" | "xlsx" | "pdf";
export const DOC_FORMATS: readonly DocFormat[] = ["pptx", "docx", "xlsx", "pdf"];
export const DOC_FORMAT_INFO: Record<DocFormat, { label: string; ext: string; mime: string }> = {
  pptx: { label: "PPT", ext: "pptx", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  docx: { label: "워드", ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  xlsx: { label: "엑셀", ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  pdf: { label: "PDF", ext: "pdf", mime: "application/pdf" },
};

/** 문서 한 판의 내용 — 형식과 상관없이 한 벌(장 = PPT 한 장 · 워드/PDF 한 절 · 엑셀 한 덩어리). 글은 모두 그대로 쓰는 글(꾸밈 문법 없음) */
export type DocBlock =
  | { type: "paragraph"; text: string }
  | { type: "bullets"; items: string[] }
  | { type: "table"; columns: string[]; rows: string[][] };
export type DocSection = { title: string; blocks: DocBlock[] };
export type DocSpec = { title: string; sections: DocSection[] };

export type ImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml";
export const IMAGE_MIMES: readonly ImageMime[] = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];

/** 판 하나의 내용 — 그림은 바이트를 base64 로(지금은 표 안에. 실제 엔진을 붙이면 파일 저장소로 옮긴다 — 보고서) */
export type ArtifactContent =
  | { kind: "document"; format: DocFormat; spec: DocSpec }
  | { kind: "miniapp"; html: string }
  | { kind: "image"; mime: ImageMime; prompt: string; engine: string; base64: string };

export type ArtifactVersionInfo = { version: number; at: string; note: string };
export type ArtifactVersion = ArtifactVersionInfo & { content: ArtifactContent };
/** 목록 한 줄 — deletable 은 참고 앱 목록 자료의 칸(지금 우리 결과물은 모두 지울 수 있다) */
/** icon: 미니앱 아이콘 이모지 하나(참고 앱 실측 12-1-f — 대화 카드 · 서랍 줄에 24dp). 문서 · 그림은 null */
export type ArtifactSummary = { id: string; kind: ArtifactKind; title: string; icon: string | null; planId: string | null; format: DocFormat | null; version: number; createdAt: string; updatedAt: string; deletable: boolean };

/**
 * 대화 카드 — 도구(make_document · make_image · make_miniapp)가 만들었을 때만 생긴다(AI 가 말로 지어내지 않는다).
 * 대화 카드의 생김새는 참고 앱 실측 대기(명세 10 '추가 실측') — 화면은 아직 그리지 않는다. 기록에는 남는다.
 */
export type TalkArtifactCard = { kind: "artifact"; id: string; artifactId: string; what: ArtifactKind; title: string; line: string; version: number; format?: DocFormat; icon?: string };
