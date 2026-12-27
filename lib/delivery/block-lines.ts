import type { Token, Tokens } from "marked";
import { CHART_FENCE_LANG } from "../plan-builder/chart";
import { readableUrl } from "./readable-url";

/*
 * 목록과 상자 안에 든 글을 보이는 차례대로 한 줄씩 편다 — PDF(lightweight-pdf.ts)와 워드(document-renderer.ts)가 이것 하나를 그린다.
 * 예전에는 두 파일이 저마다 안쪽을 읽어, 상자 안에 목록이 들면 둘 다 건너뛰고 빈 상자만 남겼다(2026-12-26 실제 AI 카페 계획서 5쪽).
 * 규칙 시험: scripts/rule-file-words.test.ts — 화면에 보이는 글은 파일에도 모두 있다.
 */

/** '1.1 한눈에 보기'처럼 스스로 번호를 단 목록 항목(목차) — 글머리표를 또 붙이지 않는다 */
export const SELF_NUMBERED = /^\d+(\.\d+)+\s/;

export function inlineText(tokens: Token[] | undefined, fallback = "", link = (label: string, url: string) => `${label} (${url})`): string {
  if (!tokens?.length) return fallback.replace(/\s+/g, " ").trim();
  return tokens.map((token) => {
    // 링크는 주소까지 남긴다 — 종이에서는 글자만 남으면 출처를 따라갈 수 없다
    if (token.type === "link") return link(inlineText(token.tokens, token.text), readableUrl(token.href));
    if ("tokens" in token && Array.isArray(token.tokens)) return inlineText(token.tokens, "text" in token ? String(token.text) : "", link);
    if (isBreak(token)) return "\n";
    return "text" in token ? String(token.text) : "";
  }).join("").replace(/[ \t]+/g, " ").trim();
}
/**
 * 표의 글자 — 칸에는 출처 이름과 번호만('polle 1)'), 주소는 표 아래 '출처' 줄로 내린다(공문서 표의 '주 1)' 방식).
 * 주소를 칸에 넣으면 긴 주소 한 줄이 표 폭을 다 차지해 정작 값을 읽을 수 없었다(2026-12-27). 같은 주소는 같은 번호를 쓴다.
 */
export function tableText(table: Tokens.Table): { rows: string[][]; sources: string[] } {
  const urls: string[] = [];
  const cite = (label: string, url: string) => { if (!urls.includes(url)) urls.push(url); return `${label} ${urls.indexOf(url) + 1})`; };
  const rows = [table.header, ...table.rows].map(row => row.map(cell => inlineText(cell.tokens, cell.text, cite)));
  return { rows, sources: urls.map((url, at) => `${at + 1}) ${url}`) };
}
/** 줄 바꿈 — 화면처럼 '<br>'도 글자로 보이지 않고 줄을 바꾼다 */
export const isBreak = (token: Token) => token.type === "br" || (token.type === "html" && /^\s*<br\s*\/?>\s*$/i.test(token.raw));

/** 한 줄 — mark: 글머리표나 번호(없으면 빈 글), level: 몇 칸 안쪽인지, tokens: 굵은 글씨를 살려 그릴 때 */
export type BlockLine = { mark: string; level: number; text: string; tokens?: Token[]; bold?: true; numbered?: true };

export function blockLines(tokens: readonly Token[], level = 0): BlockLine[] {
  return tokens.flatMap((token): BlockLine[] => {
    if (token.type === "list") return listLines(token as Tokens.List, level);
    if (token.type === "blockquote") return blockLines(token.tokens ?? [], level);
    if (token.type === "table") {
      const table = token as Tokens.Table;
      // 빈 칸도 자리를 지킨다 — 빼면 다음 칸의 값이 앞 칸의 것으로 읽힌다
      return [table.header, ...table.rows].map((row, at) => ({ cells: row.map(cell => inlineText(cell.tokens, cell.text) || "-"), at })).filter(({ cells }) => cells.some(cell => cell !== "-")).map(({ cells, at }) => ({ mark: "", level, text: cells.join(" | "), ...(at ? {} : { bold: true as const }) }));
    }
    // 차트 자료는 글이 아니다 — 원시 JSON 을 문서에 흘리지 않는다
    if (token.type === "code") return (token as Tokens.Code).lang === CHART_FENCE_LANG ? [] : (token as Tokens.Code).text.split("\n").map(text => ({ mark: "", level, text }));
    if (token.type === "space" || token.type === "hr" || token.type === "def") return [];
    const inner = "tokens" in token && Array.isArray(token.tokens) ? token.tokens : undefined, text = inlineText(inner, "text" in token ? String(token.text) : "");
    return text ? [{ mark: "", level, text, ...(inner ? { tokens: inner } : {}), ...(token.type === "heading" ? { bold: true as const } : {}) }] : [];
  });
}

/** 목록 — 'ㅇ', 안쪽은 '-', 번호 목록은 화면과 같은 수부터 */
function listLines(list: Tokens.List, level: number): BlockLine[] {
  const first = typeof list.start === "number" ? list.start : 1;
  return list.items.flatMap((item, index) => {
    let marked = false;
    return item.tokens.flatMap((child): BlockLine[] => {
      if (child.type === "list") return listLines(child as Tokens.List, level + 1);
      return blockLines([child], level).map(line => {
        // 글머리표는 그 항목의 첫 줄에만. 상자 속 목록처럼 이미 제 표시가 있는 줄은 그대로 둔다
        if (marked || line.mark) return line;
        marked = true;
        return SELF_NUMBERED.test(line.text) ? { ...line, numbered: true } : { ...line, mark: list.ordered ? `${first + index}.` : level ? "-" : "ㅇ" };
      });
    });
  });
}
