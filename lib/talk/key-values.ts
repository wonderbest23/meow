import table from "../../data/talk/card-text.json";
import { amountRanges } from "../client/amount-highlight";

/*
 * 집중 값 — 손님이 먼저 봐야 하는 값은 굵게(2026-12-12 사장님 '가격 쪽에는 굵기 볼드 처리해서 전체적으로 가독성 높여. 굳이 가격뿐만 아니라 사용자가 집중적으로 봐야 하는 부분들').
 *   무엇을 = data/talk/card-text.json emphasis 한 곳(카드 종류마다 역할 또는 '없음'), 그리는 부품 = components/talk-key-value.tsx KeyValue, 생김새 = lib/look/ours.json emphasis.
 *   한 카드에 역할은 emphasisLimit 가지까지 — 강조가 죽지 않게. 규칙 시험: scripts/rule-key-values.test.ts · scripts/ui-rules.d/key-values.mjs
 */
type Entry = { roles?: Record<string, string>; pairs?: string[]; words?: string[]; prefix?: string; first?: boolean; quiet?: string[]; none?: string };
const TABLE: Readonly<Record<string, Entry>> = table.emphasis;
export type KeyKind = keyof typeof table.emphasis;
/** 굵게 할 자리 — 카드 종류와 그 종류의 역할(표에 있어야 그린다) */
export type KeyMark = { kind: KeyKind; role: string };
export const KEY_LIMIT: number = table.emphasisLimit;

/** 표에 그 종류 · 역할이 있는가 — 없으면 부품은 그냥 글로 그린다 */
export const keyOn = (kind: KeyKind, role: string): boolean => Boolean(TABLE[kind]?.roles?.[role]);

/**
 * 이름–값 칸 가운데 굵게 할 칸 이름 — 칸 순서대로, 표(pairs)에 있는 이름만, 남은 자리(상한 − 다른 역할 수)까지.
 * 승인 카드의 돈 · 받는 곳, 전화 카드의 상대, 보내기 · 서명 카드의 받는 사람 · 기한, 신청 카드의 지역 따위.
 */
export function keyPairs(kind: KeyKind, names: readonly string[]): ReadonlySet<string> {
  const entry = TABLE[kind];
  if (!entry?.roles?.pair || !entry.pairs) return new Set();
  const room = KEY_LIMIT - (Object.keys(entry.roles).length - 1);
  return new Set(names.filter((name) => entry.pairs!.includes(name)).slice(0, Math.max(0, room)));
}

/**
 * 글 안의 금액 · 비율 자리 [시작, 끝) — 줄바꿈 묶음 글자(U+2060)가 끼어 있어도 원래 글로 찾고 그 글의 자리로 돌려준다(lib/client/amount-highlight.ts 와 같은 꼴).
 * 글자는 바꾸지 않는다 — 자리만 알려 준다(그리는 쪽이 그 자리를 굵은 조각으로 감싼다).
 */
export function keyRanges(text: string, kind?: KeyKind): [number, number][] {
  const at: number[] = [];
  let plain = "";
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (char === "⁠") continue;
    at.push(index);
    plain += char === " " ? " " : char;
  }
  // 표의 prefix(기간 말 '월 ' 따위)가 금액 바로 앞에 있으면 함께 — 앞 금액이 끝난 자리보다 앞으로는 가지 않는다
  const prefix = kind && TABLE[kind]?.prefix ? new RegExp(TABLE[kind].prefix!) : null;
  let last = 0;
  // 표의 words('무료' 따위) — 숫자가 아닌 값. 낱말 첫머리에서만('유무료'의 '무료'는 아님)
  const words = (kind && TABLE[kind]?.words) || [];
  const found = [...amountRanges(plain), ...words.flatMap((word) => [...plain.matchAll(new RegExp(`(?<![가-힣A-Za-z0-9])${word}`, "g"))].map((match): [number, number] => [match.index, match.index + word.length]))].sort((a, b) => a[0] - b[0]);
  // first — 값 줄의 대표 값(첫 금액) 하나만
  return (kind && TABLE[kind]?.first ? found.slice(0, 1) : found).map(([start, end]): [number, number] => {
    const before = prefix?.exec(plain.slice(last, start));
    const head = before ? last + before.index : start;
    // 기간 말은 낱말 첫머리에서만('매월'의 '월'만 떼지 않는다)
    const from = before && (head === 0 || /[\s(·]/.test(plain[head - 1]!)) ? head : start;
    last = end;
    return [at[from]!, at[end - 1]! + 1];
  });
}
