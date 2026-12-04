import { ARTIFACT_LIMITS } from "./config";
import { DOC_FORMATS, type DocBlock, type DocFormat, type DocSection, type DocSpec } from "./types";

/*
 * 문서 한 판의 내용(DocSpec)을 고르고 바꾸는 순수 함수 — 파일로 그리는 것은 서버 전용 lib/artifacts/document-render.ts.
 * AI 가 준 JSON 은 그대로 믿지 않는다: 모르는 칸은 버리고, 글은 제어 문자를 빼고 자르고, 칸 수 · 글 양 상한을 넘으면 거절한다.
 * 규칙 시험: scripts/artifacts.test.ts
 */
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(CONTROL, "").replace(/[ \t]+/g, " ").trim().slice(0, max) : "");

export const isDocFormat = (value: unknown): value is DocFormat => typeof value === "string" && (DOC_FORMATS as readonly string[]).includes(value);

function cleanBlock(raw: unknown): DocBlock | null {
  if (!raw || typeof raw !== "object") return null;
  const block = raw as Record<string, unknown>;
  if (block.type === "paragraph") { const text = clean(block.text, 4000); return text ? { type: "paragraph", text } : null; }
  if (block.type === "bullets") { const items = (Array.isArray(block.items) ? block.items : []).map((item) => clean(item, 600)).filter(Boolean).slice(0, 30); return items.length ? { type: "bullets", items } : null; }
  if (block.type === "table") {
    const columns = (Array.isArray(block.columns) ? block.columns : []).map((cell) => clean(cell, 80)).slice(0, 12);
    if (!columns.length || columns.every((cell) => !cell)) return null;
    const rows = (Array.isArray(block.rows) ? block.rows : []).filter(Array.isArray).slice(0, 200).map((row) => columns.map((_, index) => clean((row as unknown[])[index], 400)));
    return { type: "table", columns, rows };
  }
  return null;
}

/** AI 가 준 문서 내용 → 고른 문서. 제목이 없거나 장이 하나도 없거나 상한을 넘으면 거절 */
export function cleanDocSpec(raw: unknown, fallbackTitle = ""): { ok: true; spec: DocSpec } | { ok: false; why: string } {
  if (!raw || typeof raw !== "object") return { ok: false, why: "empty" };
  const input = raw as Record<string, unknown>;
  const title = clean(input.title, ARTIFACT_LIMITS.title) || clean(fallbackTitle, ARTIFACT_LIMITS.title);
  if (!title) return { ok: false, why: "no_title" };
  const sections: DocSection[] = (Array.isArray(input.sections) ? input.sections : []).slice(0, 60).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const section = item as Record<string, unknown>;
    const blocks = (Array.isArray(section.blocks) ? section.blocks : []).map(cleanBlock).filter((block): block is DocBlock => block !== null);
    const name = clean(section.title, 120);
    return name || blocks.length ? [{ title: name, blocks }] : [];
  });
  if (!sections.length) return { ok: false, why: "no_sections" };
  const spec = { title, sections };
  if (docBlockCount(spec) > ARTIFACT_LIMITS.docBlocks) return { ok: false, why: "too_many_blocks" };
  if (docText(spec).length > ARTIFACT_LIMITS.docText) return { ok: false, why: "too_long" };
  return { ok: true, spec };
}

export const docBlockCount = (spec: DocSpec) => spec.sections.reduce((sum, section) => sum + section.blocks.length, 0);

/** 문서의 글 전부(검색 · 길이 상한 · 시험이 '파일 안의 글 = 이 글'인지 견주는 데 쓴다) */
export function docText(spec: DocSpec): string {
  const lines: string[] = [spec.title];
  for (const section of spec.sections) {
    if (section.title) lines.push(section.title);
    for (const block of section.blocks) {
      if (block.type === "paragraph") lines.push(block.text);
      else if (block.type === "bullets") lines.push(...block.items);
      else lines.push(block.columns.join(" "), ...block.rows.map((row) => row.join(" ")));
    }
  }
  return lines.join("\n");
}

/** 표 칸 안의 | · 줄 바꿈이 표를 깨지 않게 */
const cell = (value: string) => value.replace(/\|/g, "∣").replace(/\s*\n\s*/g, " ");
/** 마크다운으로 — PDF 그리개(lib/delivery/lightweight-pdf.ts)가 읽는 모양. 글 안의 꾸밈 기호는 꾸밈으로 읽히지 않게 그대로 둔다 */
export function docSpecMarkdown(spec: DocSpec): string {
  const out: string[] = [];
  for (const section of spec.sections) {
    if (section.title) out.push(`## ${section.title.replace(/^#+\s*/, "")}`);
    for (const block of section.blocks) {
      if (block.type === "paragraph") out.push(block.text);
      else if (block.type === "bullets") out.push(block.items.map((item) => `- ${item}`).join("\n"));
      else out.push([`| ${block.columns.map(cell).join(" | ")} |`, `| ${block.columns.map(() => "---").join(" | ")} |`, ...block.rows.map((row) => `| ${row.map(cell).join(" | ")} |`)].join("\n"));
    }
  }
  return out.join("\n\n");
}
