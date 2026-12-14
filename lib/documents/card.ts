import { documentsCount } from "../talk/card-text";
import { boardCard, moveRow, type WorkCard, type WorkStore } from "../work/checklist";
import type { WorkBoard, WorkFile } from "../work/types";
import { findRequirement, isPublicSource, type Requirement } from "./requirements";

/*
 * 서류 표 체크리스트 카드 — 지금 서류 카드(lib/work/checklist.ts boardCard · components/work-checklist-card.tsx)를 그대로 넓혀 쓴다(새 카드 종류 없음).
 * 줄마다 상태 이름: 아직 · 있어요(손님이 표시) · 올렸어요(파일이 붙음) · 공무원 확인(낼 필요 없을 수 있음).
 * 제목 'N개' · 표 '준비 n/N' · 부제는 손님이 챙길 서류(공무원 확인 줄을 뺀 줄)로 센다 — 공무원 확인 줄은 목록에 그대로, 부제에 '공무원 확인 k개'로 따로(규칙 시험: scripts/rule-doc-card-count.test.ts).
 * 손이 하는 일 두 가지 — 둘 다 판을 바꾸고 새 카드를 돌려준다(AI 를 부르지 않는다):
 *   있어요     markHave — 상태는 '올려 주세요' 그대로, has 표시만(나중에 파일을 올리면 준비됨)
 *   파일 올리기 attachFile — 파일을 저장소에 두고 '준비됨'(lib/work 상태 길: 올려 주세요 → 준비됨). 준비된 것은 [보내기 · 저장] 묶음 → 보관함(lib/artifacts/archive.ts)
 * 규칙 시험: scripts/documents-requirements.test.ts
 */
export const REQUIREMENT_LABEL = { todo: "아직", has: "있어요", uploaded: "올렸어요", official: "공무원 확인", optional: "해당 시" } as const;
/*
 * '해당할 때만' — 조건 붙은 서류(표의 condition)인데 손님에게 해당하는지 모를 때(사장님 2026-12-15: 초보자가 보면 다 해야 하는 줄 안다).
 * 꼭 필요한 서류 다음에 묶음 머리 한 번 · 상태 '해당 시' · 수(제목 N · 표 n/N)에 넣지 않고 부제가 '해당할 때만 k개'로 따로 센다.
 * 손님 말로 해당 없다고 정한 서류(fit no — lib/documents/fit.ts)는 줄을 빼고 카드 아래 한 줄로 이름을 남긴다. 규칙 시험: scripts/rule-doc-optional.test.ts
 */
export { OPTIONAL_COUNT, OPTIONAL_HEAD, skippedLine } from "./labels";
import { OPTIONAL_COUNT } from "./labels";

export function requirementsCard(board: WorkBoard, row: Requirement | null = findRequirement(board.task)): WorkCard {
  const base = boardCard(board);
  const skipped: string[] = [];
  const drawn = base.rows.flatMap((cardRow) => {
    const saved = board.rows.find((entry) => entry.item.id === cardRow.id)!;
    const uploaded = saved.status === "ready", official = saved.item.who === "official";
    // 손님이 가진 것(있어요 · 올림)은 조건과 상관없이 챙길 서류 — 해당 없다고 정했어도 줄을 남긴다
    const theirs = uploaded || Boolean(saved.has), conditional = Boolean(saved.item.condition) && !theirs;
    if (conditional && saved.fit === "no") { skipped.push(saved.item.name); return []; }
    const optional = conditional && saved.fit !== "yes" && !official;
    const label = uploaded ? REQUIREMENT_LABEL.uploaded : saved.has ? REQUIREMENT_LABEL.has : official ? REQUIREMENT_LABEL.official : optional ? REQUIREMENT_LABEL.optional : REQUIREMENT_LABEL.todo;
    const tone: WorkCard["rows"][number]["tone"] = uploaded || saved.has ? "success" : official ? "info" : "neutral";
    const link = saved.item.link && isPublicSource(saved.item.link) ? saved.item.link : undefined;
    return [{ ...cardRow, statusLabel: label, tone, ...(link ? { link } : {}), ...(saved.item.caution ? { caution: saved.item.caution } : {}), ...(saved.has ? { has: true } : {}), ...(typeof saved.item.online === "boolean" ? { online: saved.item.online } : {}), ...(optional ? { optional: true as const } : {}) }];
  });
  // 꼭 필요한 서류 먼저, '해당할 때만'은 그 뒤(표 순서는 각 묶음 안에서 그대로)
  const rows = [...drawn.filter((row) => !row.optional), ...drawn.filter((row) => row.optional)];
  // 수는 한 곳(lib/talk/card-text.ts documentsCount)에서 — 제목 · 표 '준비 n/N' · 부제 · 접힌 줄이 같은 N(손님이 챙길 서류). 공무원 확인 줄은 목록에 그대로 두고 부제가 따로 센다
  const count = documentsCount({ ...base, rows, task: board.task });
  const name = row?.name ?? "서류";
  return {
    ...base, rows, have: count.ready, task: board.task, title: `${name} 서류 ${count.total}개`.slice(0, 80),
    line: `${row ? `${row.when} ` : ""}있어요 ${count.ready}개 · 아직 ${count.total - count.ready}개${count.official ? ` · ${REQUIREMENT_LABEL.official} ${count.official}개` : ""}${count.optional ? ` · ${OPTIONAL_COUNT} ${count.optional}개` : ""}`.slice(0, 300),
    ...(skipped.length ? { skipped } : {}),
    ...(row ? { notes: row.notes, sources: row.sources, checkedAt: row.checkedAt } : {}),
  };
}

/** 카드의 손이 안 될 때 손님에게 하는 말 — 길(app/api/talk/documents)은 여기서만 읽는다 */
export const DOCUMENT_REFUSED = {
  missing: "서류 목록을 찾지 못했어요.",
  action: "무엇을 할지 모르겠어요.",
  "no-board": "서류 목록을 찾지 못했어요. 다시 물어봐 주세요.",
  "unknown-item": "그 서류를 찾지 못했어요.",
  "not-allowed": "이미 올린 서류예요.",
  busy: "잠시 뒤에 다시 눌러 주세요.",
} as const;

export type RowActionResult = { ok: true; card: WorkCard } | { ok: false; why: "no-board" | "unknown-item" | "not-allowed" | "busy" };

/** '있어요' — 다시 누르면 지운다(상태는 그대로) */
export async function markHave(store: WorkStore, ownerHash: string, boardId: string, itemId: string, now: Date): Promise<RowActionResult> {
  const board = await store.loadBoard(ownerHash, boardId);
  if (!board?.task) return { ok: false, why: "no-board" };
  const row = board.rows.find((entry) => entry.item.id === itemId);
  if (!row) return { ok: false, why: "unknown-item" };
  if (row.status === "ready") return { ok: false, why: "not-allowed" };
  const { has: _had, ...rest } = row;
  const next: WorkBoard = { ...board, revision: board.revision + 1, updatedAt: now.toISOString(), rows: board.rows.map((entry) => (entry === row ? (row.has ? rest : { ...rest, has: true as const }) : entry)) };
  if (!(await store.saveBoard(ownerHash, next, board.revision))) return { ok: false, why: "busy" };
  return { ok: true, card: requirementsCard(next) };
}

/** 파일 올리기 — 저장소에 두고 준비됨으로(이미 올렸으면 새 파일로 바꾼다: 준비됨 → 준비 중 → 준비됨, lib/work 상태 길 그대로) */
export async function attachFile(store: WorkStore, ownerHash: string, boardId: string, itemId: string, file: Omit<WorkFile, "from">, now: Date): Promise<RowActionResult> {
  const board = await store.loadBoard(ownerHash, boardId);
  if (!board?.task) return { ok: false, why: "no-board" };
  const row = board.rows.find((entry) => entry.item.id === itemId);
  if (!row) return { ok: false, why: "unknown-item" };
  let current = board;
  if (row.status === "ready") { const back = moveRow(current, itemId, "working", now); if (!back.ok) return { ok: false, why: "not-allowed" }; current = back.board; }
  const saved: WorkFile = { ...file, from: "customer" };
  const done = moveRow(current, itemId, "ready", now, { files: [saved] });
  if (!done.ok) return { ok: false, why: done.why === "unknown-item" ? "unknown-item" : "not-allowed" };
  await store.putFile(ownerHash, board.id, saved);
  if (!(await store.saveBoard(ownerHash, done.board, board.revision))) return { ok: false, why: "busy" };
  return { ok: true, card: requirementsCard(done.board) };
}
