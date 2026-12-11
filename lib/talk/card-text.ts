import table from "../../data/talk/card-text.json";
import { approvalVerb } from "../agent/run/approval";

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
/** 서류 표 체크리스트에서 낼 필요가 없을 수 있는 줄의 이름(lib/documents/card.ts REQUIREMENT_LABEL.official — 시험이 같은지 본다) */
export const DOCUMENT_OFFICIAL_LABEL = "공무원 확인";
const fill = (text: string, vars: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (all, key: string) => (key in vars ? String(vars[key]) : all));
/** 답하기 전 승인 카드(전화 카드 포함)의 표 — 표의 동사면 'OO 전', 사이트 단추 이름이면 '누르기 전'. 답한 카드는 단추의 ✓ 가 상태라 빈 글 */
export function approvalTag(verb: string, answered = false): string {
  if (answered) return "";
  return approvalVerb(verb).verb === verb ? fill(CARD_STATUS.approval.waiting, { verb }) : CARD_STATUS.approval.button;
}
/** 서류 카드 표 — '준비 n/m'(서류 표 체크리스트면 있어요 수 / 공무원 확인을 뺀 수 — 카드 예전 줄과 같은 수). 서류가 없으면 빈 글(그때는 '찾지 못했어요' 사실 줄) */
export function documentsTag(card: { ready: number; total: number; task?: string; have?: number; rows: readonly { statusLabel: string }[] }): string {
  const ready = card.task ? card.have ?? 0 : card.ready;
  const total = card.task ? card.rows.filter((row) => row.statusLabel !== DOCUMENT_OFFICIAL_LABEL).length : card.total;
  return total > 0 ? fill(CARD_STATUS.documents.count, { ready, total }) : "";
}
/** 끝난 서버 브라우저 카드의 표 — 끝 상태(완료 · 못 끝냄 · 멈춤) · 만료됨 */
export const browserTag = (state: keyof typeof CARD_STATUS.browser): string => CARD_STATUS.browser[state];
/** 카드에 그릴 사실 한 줄 — 되풀이 도움 · 상태 문장 꼴이면 그리지 않는다(빈 글). 옛 기록 · 작업 서버 · 다른 폴더가 만든 줄도 같은 문 */
export const cardFactLine = (line: string | undefined | null): string => (line && !cardHelperLine(line) ? line : "");

/*
 * 상태 → 작은 표의 종류(색) 한 곳(data/talk/card-text.json statusTone — 2026-12-12 사장님 토스식 대비 그림 승인). 표에 없는 칸은 중립(회색).
 * 그리는 부품 components/talk-badge.tsx(종류 이름은 lib/look/ours.json badge.tones 와 같다 — 시험이 본다). 규칙 시험: scripts/rule-toss-badge.test.ts 3
 */
export type BadgeTone = "todo" | "neutral" | "danger" | "done";
type ToneTable = Record<string, Record<string, string> | string>;
const TONE_TABLE = table.statusTone as ToneTable;
const asTone = (value: unknown): BadgeTone => (value === "todo" || value === "danger" || value === "done" ? value : "neutral");
/** 카드 종류 · 상태의 표 종류 — kind = status 표의 칸 이름(approval · confirm-plan · browser …) 또는 row · sign · explore */
export function badgeTone(kind: string | undefined, state?: string): BadgeTone {
  const row = kind ? TONE_TABLE[kind] : undefined;
  if (typeof row === "string") return asTone(row);
  return asTone(row && state ? row[state] : undefined);
}
/** 믿을 수 있는 픽 표의 종류 */
export const PICK_TONE: BadgeTone = asTone(TONE_TABLE.pick);
