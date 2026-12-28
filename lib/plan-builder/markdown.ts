import { Marked, type MarkedExtension, type Token, type Tokens } from "marked";
import { CHART_FENCE_LANG, parseChartSpec, chartToSvg } from "./chart";
import { isNumericColumn, isShortCell } from "./table-cells";

/*
 * 취소선(~ / ~~)은 쓰지 않는다. 사업계획서에는 '2~3곳', '10~20만원', '9~10월' 같은 범위가 많은데,
 * 한 칸에 '2~3곳 … 각 2~3곳'처럼 물결이 두 번 나오면 GFM 이 그 사이를 취소선으로 묶어 '23곳'으로 읽혔다
 * (실제 AI 생성 2026-10-22, 화면·PDF·Word 모두). 물결은 언제나 글자 그대로 둔다.
 */
export const NO_STRIKETHROUGH: MarkedExtension = { tokenizer: { del: () => undefined } };

/*
 * 굵은 글 뒤에 조사가 바로 붙는다 — '**절화 재고(꽃 자체)**를', '**재구매율 25%**는'.
 * 표준 규칙은 닫는 별표 앞이 괄호 · 따옴표 · %이고 뒤가 글자면 굵은 글로 보지 않아, 손님 화면에 별표가 그대로 보였다(2026-12-29 화면 점검 — 예시 셋).
 * 띄어쓰기 없이 감싼 '**…**' 는 언제나 굵은 글이다.
 */
const BOLD = /^\*\*(?=[^\s*])((?:[^*\n]|\*(?!\*))*?[^\s*])\*\*(?!\*)/;
const KOREAN_BOLD: MarkedExtension = { tokenizer: { emStrong(src) { const hit = src.match(BOLD); return hit ? { type: "strong", raw: hit[0], text: hit[1]!, tokens: this.lexer.inlineTokens(hit[1]!) } : false; } } };

/**
 * 숫자 열 정렬 — 머리줄에 정렬(---:)이 없어도 금액·수량만 든 열은 오른쪽에 맞춘다.
 * 화면(renderPlanMarkdown)과 PDF·Word(lexPlanMarkdown)가 같은 표를 같은 정렬로 그리게 여기 한 곳에서 정한다.
 */
function alignNumericColumns(token: Token) {
  if (token.type !== "table") return;
  const table = token as Tokens.Table;
  table.header.forEach((cell, column) => {
    if (table.align[column] || !isNumericColumn(table.rows.map(row => (row[column]?.text ?? "").replace(/[*_`]/g, "")), null, column)) return;
    table.align[column] = "right";
    cell.align = "right";
    for (const row of table.rows) if (row[column]) row[column].align = "right";
  });
}

/** PDF·Word 가 쓰는 마크다운 분해기 — 화면과 같은 규칙(GFM 표, 취소선 없음, 숫자 열 오른쪽) */
const documentMarked = new Marked({ gfm: true }).use(NO_STRIKETHROUGH, KOREAN_BOLD);
export function lexPlanMarkdown(markdown: string): Token[] {
  const tokens = documentMarked.lexer(markdown);
  documentMarked.walkTokens(tokens, alignNumericColumns);
  return tokens;
}

/**
 * 굵은 머리말로 시작하는 문단('**문제.** …')을 머리말과 나머지로 나눈다 — PDF·Word 가 머리말을 '□ 문제' 소제목 줄로 올린다.
 * 문장 속 강조('**새벽커피**는 …')와 번호를 단 줄(목차 '**1. 사업 개요**')은 나누지 않는다:
 * 굵은 글자가 문단 전체이거나 마침표·쌍점으로 끝나는 짧은 말일 때만.
 */
export function splitLeadLabel(tokens: Token[] | undefined): { label: string; rest: Token[] } | null {
  const [first, ...rest] = tokens ?? [];
  if (first?.type !== "strong") return null;
  const text = (first as Tokens.Strong).text.trim();
  if (text.length > 40 || /^\d+\./.test(text)) return null;
  if (rest.some((token) => token.raw.trim()) && !/[.:]$/.test(text)) return null;
  return { label: text.replace(/[.:]$/, "").trim(), rest };
}

/**
 * 플랜 전용 마크다운 인스턴스.
 * ```plan-chart 펜스는 코드 블록이 아니라 인라인 SVG 차트로 그리고,
 * 나머지 코드 블록은 기본 렌더러에 맡긴다(false 반환).
 */
const escapeHtml = (text: string) => text.replace(/&(?!(?:#\d+|#x[\da-f]+|[a-z]+);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const planMarked = new Marked({ async: true }).use(NO_STRIKETHROUGH, KOREAN_BOLD).use({
  walkTokens: alignNumericColumns,
  renderer: {
    /*
     * 본문은 AI 와 웹에서 온 글이 섞인 자료다 — 태그는 글자로 보이고(줄바꿈 <br>만 그대로), 누르는 주소는 http(s) · 메일 · 전화 · 문서 안만, 그림은 설명 글만 남긴다.
     * 화면이 이 HTML 을 그대로 그리므로(DocumentWorkspace) 여기 한 곳에서 막는다.
     */
    html({ text }) { return /^\s*<br\s*\/?>\s*$/i.test(text) ? "<br>" : escapeHtml(text); },
    link({ href, tokens }) {
      const inner = this.parser.parseInline(tokens);
      return /^(?:https?:\/\/|mailto:|tel:|#|\/(?!\/))/i.test(href.trim()) ? `<a href="${escapeHtml(href.trim())}">${inner}</a>` : inner;
    },
    image({ text }) { return escapeHtml(text); },
    code({ text, lang }) {
      if (lang !== CHART_FENCE_LANG) return false;
      const spec = parseChartSpec(text);
      // 형식이 어긋나면 원시 JSON을 노출하지 않고 조용히 지운다
      if (!spec) return "";
      // 인라인 편집 후 마크다운으로 되돌릴 때 쓰도록 원본 스펙을 함께 심는다
      const raw = JSON.stringify(spec).replace(/"/g, "&quot;");
      return `<figure class="plan-chart-figure" data-chart-spec="${raw}">${chartToSvg(spec)}</figure>`;
    },
    // 짧은 칸(숫자·짧은 낱말)에 표시를 남긴다 — 폰에서 이 칸만 한 줄로 두고 줄글 칸은 줄을 바꾼다
    tablecell(token) {
      const tag = token.header ? "th" : "td";
      const align = token.align ? ` align="${token.align}"` : "";
      const short = isShortCell(token.text) ? " data-short" : "";
      return `<${tag}${align}${short}>${this.parser.parseInline(token.tokens)}</${tag}>\n`;
    },
  },
});

/** 플랜 본문 마크다운 → HTML */
export async function renderPlanMarkdown(markdown: string): Promise<string> {
  return planMarked.parse(markdown) as Promise<string>;
}
