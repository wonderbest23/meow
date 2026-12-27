import { koreaToday } from "../agent/vault";
import type { WorkCard } from "../work/checklist";
import { businessFacts } from "../work/business";
import type { WorkDeps } from "../work/tool";
import type { Fact, WorkUpload } from "../work/types";
import { guessedRowText, loadBusiness, type BusinessStore, type TalkBusiness } from "./business";
import { maskPii } from "./pii";
import type { TalkCard } from "./protocol";

/*
 * 서류 준비 부품(lib/work)을 자율 채팅의 도구(prepare_documents · bundle_documents)로 쓰는 연결 — next 전용 기능을 쓰지 않아 시험이 그대로 돈다.
 *   문        운영자 계정에게만 준다(operator 가 아니면 undefined → 엔진이 두 도구를 AI 에게 주지 않는다). /api/talk 의 문(운영자 · 비용 상한 · 하루 횟수)을 지난 뒤에만 만든다
 *   올린 것    이번 말에 붙여 넣은 글(개인 식별 정보 모양은 가린다 — 대화 AI 에게 가는 글과 같다) + 이번 말에 첨부한 사진 · 파일(lib/talk/attach.ts — 읽는 것은 lib/work/intake.ts)
 *   저장       deps.store — 어디에 둘지는 부르는 쪽이 정한다(lib/talk/server.ts 의 talkWorkStore 한 곳 — 운영은 표 work_boards, 데모 · 시험은 메모리)
 *   카드       단추는 많아야 하나(보내기 · 저장 — 준비된 서류가 있을 때만). 카드 내용은 lib/work/checklist.ts boardCard 그대로
 * 규칙 시험: scripts/talk-work-tool.test.ts
 */
export type TalkDocuments = {
  deps: WorkDeps;
  /** 이번 말에 올린 것 — 붙여 넣은 글 · 첨부한 사진 · 파일 */
  uploads: WorkUpload[];
  /** 서류에 넣을 사업 정보(손님이 말한 값만 — lib/work/business.ts) */
  business(): Promise<Fact[]>;
};

export function talkDocuments(input: { operator: boolean; deps: WorkDeps; message: string; files?: WorkUpload[]; business(): Promise<Fact[]> }): TalkDocuments | undefined {
  if (!input.operator) return undefined;
  const text = maskPii(input.message.trim());
  return { deps: input.deps, uploads: [...(text ? [{ kind: "text" as const, text }] : []), ...(input.files ?? [])], business: input.business };
}

/**
 * 서류 목록 · 파일 번호 — AI 에게 지난 대화로 다시 가는 번호라 개인 식별 정보 가리기(lib/talk/pii.ts)에 걸리면 안 된다.
 * uuid 는 숫자가 13자 넘게 이어지면 카드 번호로 가려진다(2026-12-04 확인) — 글자 위주 16자로 만든다(숫자는 2~9 여덟 개뿐)
 */
const ID_LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
export function talkWorkId(): string {
  return `d${Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => ID_LETTERS[byte % ID_LETTERS.length]).join("")}`;
}

/** 지금 사업의 정보 — 사업이 없으면 빈 목록(서류의 모르는 칸은 '확인 필요'로 남는다) */
export async function talkDocumentFacts(store: BusinessStore, ownerHash: string, planId: string | null, now: Date = new Date()): Promise<Fact[]> {
  const current = await loadBusiness(store, ownerHash, planId).catch(() => null);
  return current ? businessFacts(current.plan, koreaToday(now)) : [];
}

/** 묶음 받는 주소 — 운영자 문을 지나는 같은 출처 주소(app/api/talk/documents/route.ts) */
export const documentsDownloadHref = (boardId: string) => `/api/talk/documents?board=${encodeURIComponent(boardId)}`;

/** 카드의 단추 — 많아야 하나. 준비된 서류가 있을 때만 [보내기 · 저장] */
export function documentsAction(card: Pick<WorkCard, "boardId" | "ready">): { label: string; href: string; download: string } | null {
  return card.ready > 0 ? { label: "보내기 · 저장", href: documentsDownloadHref(card.boardId), download: "서류묶음.zip" } : null;
}

export function documentsCard(id: string, card: WorkCard, note?: string): Extract<TalkCard, { kind: "documents" }> {
  return { kind: "documents", id, title: card.title.slice(0, 80), line: card.line.slice(0, 300), card, ...(note ? { note: note.slice(0, 4000) } : {}) };
}

/**
 * 문서 · 미니앱 · 그림을 쓰는 AI 에게 넘기는 사업 메모 — 손님이 말한 값은 그대로, 서비스가 짐작한 값은 짐작이라고 적어서(lib/talk/business.ts guessedRowText).
 * 2026-12-27: 서류에 넣는 값(businessFacts)만 넘겼더니 짐작한 '파는 것 · 파는 곳'이 '손님이 말한 것' 칸에 섞였고, 손님이 말한 나머지(하루 몇 개 · 여는 시간)는 빠졌다. 규칙 시험: scripts/rule-common-base.test.ts 4-3
 */
export function businessNote(rows: Pick<TalkBusiness, "known" | "guessed">, facts: readonly Fact[]): string {
  // 서류 값 가운데 손님이 말한 줄에 이미 있거나 짐작 줄에 있는 것은 빼고 — 짐작은 아래에서 짐작이라고 적힌 줄로만 간다
  const listed = (value: string) => [...rows.known, ...rows.guessed].some((row) => row.value.trim() === value.trim());
  return [...[...rows.known, ...facts.filter((fact) => !listed(fact.value))].map((row) => `${row.label}: ${row.value}`), ...rows.guessed.map(guessedRowText)].join("\n");
}
export async function talkBusinessNote(store: BusinessStore, ownerHash: string, planId: string | null, now: Date = new Date()): Promise<string> {
  const current = await loadBusiness(store, ownerHash, planId).catch(() => null);
  return current ? businessNote(current.business, businessFacts(current.plan, koreaToday(now))) : "";
}
