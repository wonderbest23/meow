import words from "../../data/talk/customer-words.json";
import { lastSeenLabel } from "../account-protection";
import { isDocFormat } from "./document";
import { DOC_FORMAT_INFO, type DocFormat, type DocSpec, type TalkArtifactCard } from "./types";

/*
 * 대화 안 문서 — 할 일 카드 · 파일 카드 · 앱 안 보기 시트가 같이 쓰는 순수 함수(화면 · 서버 · 시험). 아무것도 부르지 않는다.
 *   참고 앱 실측(2026-12-06, 저장소 밖 측정 폴더 415~418 · registry doc-card/* · doc-viewer/*):
 *     할 일 카드   이모지 + 제목 / 회색 '완료 · 때'
 *     파일 카드   미리보기 · 종류 아이콘 · 이름 · '쪽 · 크기 · 종류'(쪽을 모르는 글 파일은 '크기 · 종류')
 *     보기 시트   ✕ · 파일 이름 · 저장 · 공유 + 글
 *   우리 문서는 형식(PDF · 워드 · PPT · 엑셀)과 상관없이 같은 글 한 벌(DocSpec)이다 — 보기 시트 · 미리보기는 그 글을 그리고, 저장은 그 판의 파일을 받는다.
 * 규칙 시험: scripts/talk-doc-card.test.ts · 화면 규칙 scripts/ui-rules.d/doc-card.mjs
 */
export type DocFileMeta = { name: string; format: DocFormat; size: number; pages: number | null };

/** 우리 말 — 참고 앱 원문을 쓰지 않는다 */
export const DOC_CARD_TEXT = {
  task: (title: string) => `${title} 만들기`,
  done: "완료",
  close: "닫기",
  save: "저장",
  share: "공유",
  copied: "글을 복사했어요",
  loading: "문서를 여는 중이에요",
  failed: "문서를 열지 못했어요. 다시 시도해 주세요.",
} as const;

/**
 * 파일 카드 종류 아이콘(19 × 26 · 글 6px) 안의 글 — 한 줄에 들어가는 세 글자까지만(실측 PDF 빨강 아이콘 안의 흰 'PDF').
 * 네 글자 꼬리('DOCX' · 'PPTX' · 'XLSX')는 'DOC' / 'X' 로 접혀 보였다(2026-12-10 점검 17차 23) — 그런 종류는 아이콘에 글을 쓰지 않고, 종류는 정보 줄의 쉬운 말(docKindWord — '워드 파일')로만.
 * 규칙 시험: scripts/talk-doc-card.test.ts 8
 */
export const DOC_ICON_TEXT_MAX = 3;
export const docIconText = (format: DocFormat | null): string => { const ext = format ? DOC_FORMAT_INFO[format].ext.toUpperCase() : ""; return ext.length <= DOC_ICON_TEXT_MAX ? ext : ""; };
/**
 * 보기 시트의 표 — 칸이 이만큼 이하면 화면 폭에 맞춘다(칸 최소 폭 없이 낱말 사이에서 줄을 바꿈 · 옆으로 밀리지 않음). 더 많으면 예전처럼 옆으로 민다.
 * 2026-12-10 점검 17차 23: 서명 표(구분 · 성명 · 서명 또는 인) 머리 '서명 또는 인'이 375 폭에서 오른끝에 잘렸다(칸마다 최소 120). 화면 규칙 scripts/ui-rules.d/doc-card.mjs
 */
export const DOC_TABLE_FIT_COLUMNS = 3;

/** 미리보기에 싣는 양 — 카드 미리보기 칸(실측 158)에 보이는 만큼만 */
export const DOC_PREVIEW_LIMITS = { sections: 2, blocks: 4, rows: 3, items: 4 } as const;

/** 크기 — 1KB 아래도 1KB, 1MB 부터 소수 한 자리 */
export function docSizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/*
 * 파일 종류의 쉬운 말 — 손님 글의 쉬운 말 표(data/talk/customer-words.json latin.plain) 한 곳에서, 대소문자 무시('docx' → '워드 파일' · 'pdf' → '문서 파일').
 * 2026-12-10 점검 13차 23: 파일 줄이 '10KB · docx'. 표에 없는 종류는 표의 이름(DOC_FORMAT_INFO.label)에 '파일'. 규칙 시험: scripts/rule-sign-promise-kept.test.ts 5
 */
const PLAIN_KIND = new Map((words as { latin: { plain: Array<{ term: string; word: string }> } }).latin.plain.map((item) => [item.term.toLowerCase(), item.word]));
export const docKindWord = (format: DocFormat): string => PLAIN_KIND.get(DOC_FORMAT_INFO[format].ext) ?? `${DOC_FORMAT_INFO[format].label} 파일`;
/**
 * 손님에게 보이는 파일 이름 — 끝의 파일 종류 꼬리('.docx' · '.pdf' …)를 뗀 이름(종류는 정보 줄의 쉬운 말 — docKindWord). 받는 파일 이름은 그대로.
 * 2026-12-10 점검 16차 23: 앱 안 보기 시트 머리가 '근로계약서 (김… .docx'. 규칙 시험: scripts/rule-sign-doc-ready.test.ts · 화면 규칙 scripts/ui-rules.d/doc-card.mjs
 */
export function docDisplayName(name: string): string {
  const exts = Object.values(DOC_FORMAT_INFO).map((info) => info.ext.toLowerCase());
  const dot = name.lastIndexOf(".");
  return dot > 0 && exts.includes(name.slice(dot + 1).toLowerCase()) ? name.slice(0, dot) : name;
}
/** 파일 카드 정보 줄 — 실측 차례 쪽 · 크기 · 종류(쪽을 모르면 빼고) · 종류는 쉬운 말 */
export function docMetaLine(meta: DocFileMeta): string {
  return [meta.pages ? `${meta.pages}페이지` : null, docSizeLabel(meta.size), docKindWord(meta.format)].filter(Boolean).join(" · ");
}

/** 할 일 카드 아래 줄 — 만든 때를 모르면 때를 지어내지 않는다 */
export function docTaskLine(at: number | undefined, now: number): string {
  if (!at || !Number.isFinite(at)) return DOC_CARD_TEXT.done;
  return `${DOC_CARD_TEXT.done} · ${lastSeenLabel(new Date(at).toISOString(), new Date(now), false)}`;
}

/** 미리보기 글 — 앞 절 몇 개의 앞 덩어리 몇 개만(표 줄 · 목록 줄도 앞 몇 개) */
export function docPreviewSpec(spec: DocSpec): DocSpec {
  let left: number = DOC_PREVIEW_LIMITS.blocks;
  const sections: DocSpec["sections"] = [];
  for (const section of spec.sections.slice(0, DOC_PREVIEW_LIMITS.sections)) {
    if (left <= 0) break;
    const blocks = section.blocks.slice(0, left).map((block) => (block.type === "table" ? { ...block, rows: block.rows.slice(0, DOC_PREVIEW_LIMITS.rows) }
      : block.type === "bullets" ? { ...block, items: block.items.slice(0, DOC_PREVIEW_LIMITS.items) } : block));
    left -= blocks.length;
    sections.push({ title: section.title, blocks });
  }
  return { title: spec.title, sections };
}

/** 서버가 준 파일 정보를 다시 거른다 — 모양이 아니면 null, 쪽이 이상하면 쪽만 버린다 */
export function cleanDocMeta(raw: unknown): DocFileMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const meta = raw as Record<string, unknown>;
  if (typeof meta.name !== "string" || !meta.name || meta.name.length > 120 || !isDocFormat(meta.format)) return null;
  if (typeof meta.size !== "number" || !Number.isSafeInteger(meta.size) || meta.size < 0) return null;
  const pages = typeof meta.pages === "number" && Number.isSafeInteger(meta.pages) && meta.pages > 0 && meta.pages < 10_000 ? meta.pages : null;
  return { name: meta.name, format: meta.format, size: meta.size, pages };
}

type DocRef = Pick<TalkArtifactCard, "artifactId" | "version">;
const base = (card: DocRef) => `/api/artifacts/${encodeURIComponent(card.artifactId)}`;
/** 그 판의 파일(받기) */
export const docFileHref = (card: DocRef) => `${base(card)}/file?v=${card.version}`;
/** 그 판의 파일 정보 + 미리보기 글 */
export const docMetaHref = (card: DocRef) => `${docFileHref(card)}&meta=1`;
/** 그 판의 미리보기 글만 — 파일을 그리지 않는 가벼운 길(앱을 막 띄웠을 때 미리보기가 파일 그리기를 기다려 하얗게 비던 것) */
export const docPreviewHref = (card: DocRef) => `${docFileHref(card)}&preview=1`;

/** 카드 정보 · 미리보기를 못 받았을 때 다시 묻는 간격(ms) — 앱을 막 띄워 로그인 쿠키 · 연결이 아직일 때 영영 비지 않게 */
export const DOC_LOAD_RETRY_MS = [1000, 2000, 4000] as const;

/** 받을 때까지 — 처음 한 번 + 간격마다 한 번씩. 끝내 못 받으면 null(던지지 않는다) */
export async function docLoad<T>(get: () => Promise<T | null>, wait: (ms: number) => Promise<void>, delays: readonly number[] = DOC_LOAD_RETRY_MS): Promise<T | null> {
  for (let attempt = 0; ; attempt++) {
    const got = await get().catch(() => null);
    if (got !== null && got !== undefined) return got;
    if (attempt >= delays.length) return null;
    await wait(delays[attempt]);
  }
}

/** 그 판의 글(보기 시트) */
export const docSpecHref = (card: DocRef) => `${base(card)}?v=${card.version}`;
