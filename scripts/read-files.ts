import JSZip from "jszip";

/* 받는 파일(PDF · 워드)의 글을 되읽는다 — rule-file-words · rule-sample-files 가 함께 쓴다 */
export const PAGE_HEIGHT = 841.89, BOTTOM = 72;
export type Row = { page: number; x: number; y: number; size: number; text: string };
export type Box = { page: number; top: number; bottom: number };
/** PDF 를 읽는다 — 글자는 글꼴 표(ToUnicode)로 되돌리고, 상자는 왼쪽 굵은 줄(폭 3)로 찾는다. y 는 위에서부터 */
export function readPdf(pdf: Buffer): { rows: Row[]; boxes: Box[] } {
  const raw = pdf.toString("latin1"), glyphs = new Map<string, string>();
  for (const [, from, to] of raw.matchAll(/<([0-9A-F]{4})>\s*<([0-9A-F]{4,8})>/g)) glyphs.set(from, Buffer.from(to, "hex").swap16().toString("utf16le"));
  const rows: Row[] = [], boxes: Box[] = [];
  [...raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)].map(match => match[1]).filter(body => /\/F1 [\d.]+ Tf/.test(body)).forEach((body, page) => {
    for (const [, size, x, y, hex] of body.matchAll(/\/F1 ([\d.]+) Tf .*? 1 0 0 1 ([\d.-]+) ([\d.-]+) Tm <([0-9A-F]*)> Tj/g)) {
      rows.push({ page, x: Number(x), y: PAGE_HEIGHT - Number(y), size: Number(size), text: (hex.match(/.{4}/g) ?? []).map(glyph => glyphs.get(glyph) ?? "?").join("") });
    }
    for (const [, y, height] of body.matchAll(/ rg [\d.]+ ([\d.-]+) 3\.00 ([\d.]+) re f Q/g)) boxes.push({ page, top: PAGE_HEIGHT - Number(y) - Number(height), bottom: PAGE_HEIGHT - Number(y) });
  });
  return { rows, boxes };
}
export const unescape = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
export const squash = (text: string) => text.replace(/\s+/g, "");
export async function readDocx(bytes: Buffer): Promise<string> {
  const xml = await (await JSZip.loadAsync(bytes)).file("word/document.xml")!.async("string");
  return unescape([...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:br\/>|<\/w:p>/g)].map(match => match[1] ?? "\n").join(""));
}
