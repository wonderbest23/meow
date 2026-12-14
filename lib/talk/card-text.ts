import table from "../../data/talk/card-text.json";
import { approvalVerb } from "../agent/run/approval";
import { WORK_SOURCE_LABEL } from "../work/types";

/*
 * 대화 카드 글 규칙(2026-12-11 사장님 '쓸데없는 문구는 없어졌으면' · '가독성이 떨어지잖아') — 글은 data/talk/card-text.json 한 곳.
 *   카드에는 제목 · 칸 · 단추 · 새 사실만. 제목 · 칸 · 단추를 되풀이하는 도움 문장은 없고, 상태 · 종류는 제목 옆 작은 표.
 * 규칙 시험: scripts/rule-card-text-plain.test.ts · 화면 규칙 scripts/ui-rules.d/card-text-plain.mjs
 */
type Helper = { pattern: string; why: string; examples: string[] };
export const CARD_HELPERS: readonly { re: RegExp; why: string; examples: readonly string[] }[] = (table.helper as Helper[]).map((row) => ({ re: new RegExp(row.pattern, "i"), why: row.why, examples: row.examples }));

/*
 * 코드가 쓰는 카드 앞 · 뒤 한 줄(data/talk/card-text.json lead) — 많아야 짧은 한 문장 · 카드 제목 · 단추 · 누르는 법을 되풀이하지 않는다 · 안전 약속이 있으면 그 한 문장.
 * 빈 글이면 줄 없이 카드만. 2026-12-11 사장님 '가독성이 떨어지잖아'(신청 카드 앞 두 문장). 규칙 시험: scripts/rule-card-text-plain.test.ts 10
 */
export type CardLeadKey = keyof typeof table.lead;
export const CARD_LEAD = Object.fromEntries(Object.entries(table.lead).map(([key, row]) => [key, row.text])) as Readonly<Record<CardLeadKey, string>>;
/** 카드 종류 ↔ /dev/talk-cards 장면 표(data/talk/card-text.json kinds) */
export const CARD_KIND_SCENES: Readonly<Record<string, readonly string[]>> = table.kinds;

/** 카드 글 한 줄이 되풀이 도움 문장 꼴이면 그 까닭(무엇이 이미 말하는가), 아니면 빈 글. 줄바꿈 묶음 글자(U+2060 · U+00A0)는 빼고 본다 */
export function cardHelperLine(text: string): string {
  const plain = text.replace(/⁠/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  if (!plain) return "";
  return CARD_HELPERS.find((helper) => helper.re.test(plain))?.why ?? "";
}

/*
 * 카드 상태 → 제목 옆 작은 표(data/talk/card-text.json status 한 곳 — 2026-12-11 사장님: 상태는 제목 옆 작은 표, '상태' 칸 · 상태 문장 없음).
 * 그리기는 components/card-tag.tsx CardTitle. 규칙 시험: scripts/rule-card-text-plain.test.ts 13 · 화면 scripts/ui-rules.d/card-text-plain.mjs ⑦
 */
export const CARD_STATUS = table.status;
/** 서류 표 체크리스트에서 낼 필요가 없을 수 있는 줄의 이름(lib/documents/card.ts REQUIREMENT_LABEL.official — 시험이 같은지 본다 · 부제의 '공무원 확인 k개'도 이 이름) */
export const DOCUMENT_OFFICIAL_LABEL = "공무원 확인";
const fill = (text: string, vars: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (all, key: string) => (key in vars ? String(vars[key]) : all));
/** 답하기 전 승인 카드(전화 카드 포함)의 표 — 표의 동사면 'OO 전', 사이트 단추 이름이면 '누르기 전'. 답한 카드는 단추의 ✓ 가 상태라 빈 글 */
export function approvalTag(verb: string, answered = false): string {
  if (answered) return "";
  return approvalVerb(verb).verb === verb ? fill(CARD_STATUS.approval.waiting, { verb }) : CARD_STATUS.approval.button;
}
type DocumentsCountCard = { ready: number; total: number; task?: string; rows: readonly { source: string; status: string; has?: boolean; optional?: boolean }[] };
/** 서류 표 체크리스트의 '공무원 확인' 줄 — 떼는 이(who official)가 상황판 출처 '확인 필요'로 온 줄(lib/documents/requirements.ts WHO_SOURCE). 상태(있어요 · 올림)와 상관없이 그 줄이다 */
export const officialRow = (row: { source: string }): boolean => row.source === WORK_SOURCE_LABEL.check;
/*
 * 서류 카드 한 장의 수 한 곳 — 제목 'N개' · 제목 옆 표 '준비 n/N' · 부제 '있어요 n개 · 아직 m개' · 접힌 줄의 '다 됨'이 모두 이것만 읽는다.
 *   서류 표 체크리스트(task): N = 손님이 챙길 서류(공무원 확인 줄 · 해당할 때만 줄을 뺀 줄) · n = 그 가운데 있어요 · 올린 것 · official = 공무원 확인 줄 · optional = 해당할 때만 줄(둘 다 목록에는 그대로 두고 부제가 따로 센다)
 *   세무사 글 서류(그 밖): N = 모든 줄 · n = 준비됨
 * 2026-12-13 운영: 제목 '음식점 · 카페 영업신고 서류 6개' 옆 표 '준비 0/5'. 규칙 시험: scripts/rule-doc-card-count.test.ts
 */
export function documentsCount(card: DocumentsCountCard): { ready: number; total: number; official: number; optional: number } {
  if (!card.task) return { ready: card.ready, total: card.total, official: 0, optional: 0 };
  // '해당할 때만' 줄(손님에게 해당하는지 모름 — lib/documents/card.ts)은 챙길 서류 수에 넣지 않고 따로 센다(2026-12-15 사장님)
  const optional = card.rows.filter((row) => row.optional === true).length;
  const own = card.rows.filter((row) => !officialRow(row) && row.optional !== true);
  return { ready: own.filter((row) => row.status === "ready" || row.has === true).length, total: own.length, official: card.rows.length - own.length - optional, optional };
}
/** 서류 카드 표 — '준비 n/N'(documentsCount). 서류가 없으면 빈 글(그때는 '찾지 못했어요' 사실 줄) */
export function documentsTag(card: DocumentsCountCard): string {
  const { ready, total } = documentsCount(card);
  return total > 0 ? fill(CARD_STATUS.documents.count, { ready, total }) : "";
}
/** 접힌 서류 줄의 '다 됨' — 표가 다 찼을 때만(documentsCount) */
export function documentsDone(card: DocumentsCountCard): boolean {
  const { ready, total } = documentsCount(card);
  return total > 0 && ready >= total;
}
/** 끝난 서버 브라우저 카드의 표 — 끝 상태(완료 · 못 끝냄 · 멈춤) · 만료됨 */
export const browserTag = (state: keyof typeof CARD_STATUS.browser): string => CARD_STATUS.browser[state];
/** 카드에 그릴 사실 한 줄 — 되풀이 도움 · 상태 문장 꼴이면 그리지 않는다(빈 글). 옛 기록 · 작업 서버 · 다른 폴더가 만든 줄도 같은 문 */
export const cardFactLine = (line: string | undefined | null): string => (line && !cardHelperLine(line) ? line : "");
