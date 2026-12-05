import type { TalkCard } from "./protocol";

/*
 * 비교 카드의 자료 — 참고 앱이 쿠팡 일에서 낸 '비교 카드'(명세 16 §2 · 캡처 16-3): 이모지 + 제목 · 'n개 항목' · 설명 · 표(머리 둘 + 줄마다 이름 · 값, 1등 줄만 굵게) · 상품 줄(사진 · 번호 이모지 + 이름 · 가격 · 배송 · ›).
 * 카드 값은 AI 의 말이 아니라 작업 서버가 준 자료(run.result.compare)에서 이 파일이 만든다. 받은 자료는 믿지 않는다:
 *   글은 줄바꿈을 띄어쓰기로 바꾸고 길이를 자른다 · 상품 주소 · 그림 주소는 https 만(사용자 정보가 든 주소는 버린다) · 줄 수 상한 · 이모지 칸은 이모지 하나만
 *   상품 줄은 주소와 그림이 다 있을 때만(참고 앱은 상품 줄마다 사진과 › 가 있다 — 사진 없는 줄 모양은 실측이 없다)
 * 화면: components/talk-compare-card.tsx · 규칙 시험: scripts/talk-compare-card.test.ts · 화면 규칙 ⑲
 */
export type TalkCompareRow = { name: string; value: string };
/** image 가 없으면(https 그림이 아니면) 사진 자리에 번호 이모지 칸(components/talk-compare-card — 값은 lib/talk/cards-rest-values.json compare) */
export type TalkCompareItem = { name: string; sub: string; url: string; image?: string };
export type TalkCompare = { emoji?: string; title: string; line: string; columns: [string, string]; rows: TalkCompareRow[]; items: TalkCompareItem[] };

export const COMPARE_LIMITS = { title: 60, line: 200, column: 12, rows: 10, items: 5, name: 80, value: 30, sub: 60, url: 500 } as const;
/** 상품 이름 앞 번호(참고 앱 캡처 16-3 의 1️⃣ 2️⃣ 3️⃣) */
export const COMPARE_KEYCAPS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"] as const;

// 줄바꿈(\s 는 줄 구분 문자까지 포함)을 띄어쓰기 하나로 — 받은 글이 새 줄 · 칸을 만들지 못한다
const flat = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const httpsUrl = (value: unknown) => {
  if (typeof value !== "string" || value.length > COMPARE_LIMITS.url) return "";
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : ""; } catch { return ""; }
};
const EMOJI = /^\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*$/u;
const list = (value: unknown) => (Array.isArray(value) ? value : []);

export function cleanCompare(input: unknown): TalkCompare | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const title = flat(raw.title, COMPARE_LIMITS.title);
  if (!title) return null;
  const columns = list(raw.columns);
  const rows = list(raw.rows).flatMap((item): TalkCompareRow[] => { const row = (item ?? {}) as Record<string, unknown>; const name = flat(row.name, COMPARE_LIMITS.name), value = flat(row.value, COMPARE_LIMITS.value); return name && value ? [{ name, value }] : []; }).slice(0, COMPARE_LIMITS.rows);
  const items = list(raw.items).flatMap((item): TalkCompareItem[] => {
    const one = (item ?? {}) as Record<string, unknown>;
    const name = flat(one.name, COMPARE_LIMITS.name), url = httpsUrl(one.url), image = httpsUrl(one.image);
    return name && url ? [{ name, sub: flat(one.sub, COMPARE_LIMITS.sub), url, ...(image ? { image } : {}) }] : [];
  }).slice(0, COMPARE_LIMITS.items);
  if (!rows.length && !items.length) return null;
  const emoji = typeof raw.emoji === "string" && raw.emoji.length <= 16 && EMOJI.test(raw.emoji) ? raw.emoji : undefined;
  return { ...(emoji ? { emoji } : {}), title, line: flat(raw.line, COMPARE_LIMITS.line),
    columns: columns.length === 2 ? [flat(columns[0], COMPARE_LIMITS.column), flat(columns[1], COMPARE_LIMITS.column)] : ["", ""], rows, items };
}

/** 이 카드는 같은 AI 차례의 말보다 먼저 놓는다 — 참고 앱은 비교 카드 다음 말풍선이 요약 · 제안(명세 16 §2 · 캡처 16-3). 링크 카드(page)도 표 다음 · 말 앞(실측 2026-12-06 · 순서는 lib/talk/result-cards.ts turnCards) */
export const cardBeforeWords = (card: TalkCard) => card.kind === "compare" || card.kind === "page";

/** 대화 카드로 — 제목 · 한 줄은 다른 카드와 같은 칸(접힌 한 줄 · 서버 기록용), 내용은 compare */
export function compareCard(input: unknown, id: string): Extract<TalkCard, { kind: "compare" }> | null {
  const compare = cleanCompare(input);
  return compare ? { kind: "compare", id, title: compare.title, line: compare.line, compare } : null;
}
