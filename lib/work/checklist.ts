import { WORK_SOURCE_LABEL, WORK_STATUS_LABEL, squash, type Fact, type WorkBoard, type WorkFile, type WorkFileRef, type WorkIntake, type WorkRow, type WorkStatus, type WorkTable } from "./types";

/*
 * 준비 상황판 — 목록의 항목마다 상태와 파일을 든다. 전부 순수 함수(판을 바꾸지 않고 새 판을 돌려준다).
 *
 * 상태가 가는 길(이 표에 없는 길은 거절한다 — scripts/work-parts.test.ts 가 5×5 를 전부 본다):
 *   대기(waiting)        → 준비 중 · 올려 주세요 · 못 구함
 *   준비 중(working)     → 준비됨 · 올려 주세요 · 못 구함
 *   올려 주세요(customer) → 준비됨(손님이 올림) · 준비 중(손님이 값을 알려 줘 다시 만든다) · 못 구함
 *   준비됨(ready)        → 준비 중(다시 만든다 — 붙어 있던 파일은 뗀다)
 *   못 구함(failed)      → 대기(다시 해 본다)
 * 준비됨은 파일이 붙을 때만 된다. 준비됨이 아닌 항목에는 파일이 없다. 빈칸 목록은 준비됨(빈칸이 남은 서류)과 올려 주세요(손님이 알려 줄 칸)에만 남는다.
 * 처음 상태: 작성 · 발급 = 대기, 손님 보유 · 확인 필요 = 올려 주세요.
 */
export const WORK_PATHS: Record<WorkStatus, readonly WorkStatus[]> = {
  waiting: ["working", "customer", "failed"],
  working: ["ready", "customer", "failed"],
  customer: ["ready", "working", "failed"],
  ready: ["working"],
  failed: ["waiting"],
};
export const canMove = (from: WorkStatus, to: WorkStatus) => WORK_PATHS[from].includes(to);

export function createBoard(id: string, intake: Pick<WorkIntake, "items" | "unread" | "transcribed">, now: Date): WorkBoard {
  return {
    id, revision: 1, updatedAt: now.toISOString(), unread: [...intake.unread], transcribed: intake.transcribed,
    rows: intake.items.map((item) => ({ item, status: item.source === "make" || item.source === "issue" ? "waiting" : "customer", files: [], blanks: [] })),
  };
}

export type MoveResult = { ok: true; board: WorkBoard } | { ok: false; why: "unknown-item" | "not-allowed" | "file-required" | "file-not-allowed" };

/** 항목 하나의 상태를 바꾼다. 준비됨으로 갈 때는 파일을 함께 준다 */
export function moveRow(board: WorkBoard, itemId: string, to: WorkStatus, now: Date, extra: { files?: readonly WorkFileRef[]; blanks?: readonly string[] } = {}): MoveResult {
  const row = board.rows.find((entry) => entry.item.id === itemId);
  if (!row) return { ok: false, why: "unknown-item" };
  if (!canMove(row.status, to)) return { ok: false, why: "not-allowed" };
  if (to === "ready" && !extra.files?.length) return { ok: false, why: "file-required" };
  if (to !== "ready" && extra.files?.length) return { ok: false, why: "file-not-allowed" };
  const next: WorkRow = { ...(row.given ? { given: row.given } : {}), item: row.item, status: to, files: to === "ready" ? extra.files!.map(({ id, name, from }) => ({ id, name, from })) : [], blanks: to === "ready" || to === "customer" ? [...(extra.blanks ?? [])] : [] };
  return { ok: true, board: { ...board, revision: board.revision + 1, updatedAt: now.toISOString(), rows: board.rows.map((entry) => (entry === row ? next : entry)) } };
}

/** 손님이 알려 준 값을 항목에 적어 둔다(상태는 그대로) — 같은 칸은 새 값이 덮고, 표는 새 표로 바꾼다 */
export function giveValues(board: WorkBoard, itemId: string, answers: readonly Fact[], table: WorkTable | null, now: Date): MoveResult {
  const row = board.rows.find((entry) => entry.item.id === itemId);
  if (!row) return { ok: false, why: "unknown-item" };
  const kept = (row.given?.answers ?? []).filter((old) => !answers.some((fresh) => squash(fresh.label) === squash(old.label)));
  const next: WorkRow = { ...row, given: { answers: [...kept, ...answers.map(({ label, value }) => ({ label, value }))], table: table ?? row.given?.table ?? null } };
  return { ok: true, board: { ...board, revision: board.revision + 1, updatedAt: now.toISOString(), rows: board.rows.map((entry) => (entry === row ? next : entry)) } };
}

export type WorkCounts = { total: number; ready: number; missing: number; byStatus: Record<WorkStatus, number> };
export function countBoard(board: WorkBoard): WorkCounts {
  const byStatus: Record<WorkStatus, number> = { waiting: 0, working: 0, ready: 0, customer: 0, failed: 0 };
  for (const row of board.rows) byStatus[row.status]++;
  return { total: board.rows.length, ready: byStatus.ready, missing: board.rows.length - byStatus.ready, byStatus };
}

/* ── 채팅 카드에 넣을 내용 ── 카드(components/work-checklist-card.tsx)는 이것만 그린다 */
export type WorkCardRow = { id: string; name: string; status: WorkStatus; statusLabel: string; tone: "success" | "info" | "warning" | "danger" | "neutral"; source: string; reason: string; due: string | null; where: string | null; condition: string | null; files: string[]; blanks: string[];
  /* 서류 표 체크리스트만(lib/documents/card.ts) — [떼러 가기] 공식 주소 · 주의 한 줄 · '있어요' 표시 · 온라인 여부 */
  link?: string; caution?: string; has?: boolean; online?: boolean; /** 조건 붙은 서류인데 손님에게 해당하는지 모름 — '해당할 때만' 묶음(수에 넣지 않음) */ optional?: true };
export type WorkCard = { boardId: string; title: string; line: string; rows: WorkCardRow[]; unread: string[]; transcribed: boolean; ready: number; total: number; makeable: number;
  /* 서류 표 체크리스트만 — 일 id · 알아 둘 것 · 출처(공식 주소) · 확인 날짜 · 있어요(있어요 + 올림) 개수 */
  task?: string; notes?: string[]; sources?: Array<{ url: string; title: string }>; checkedAt?: string; have?: number; /** 손님 말로 해당 없다고 정해 목록에서 뺀 서류 이름 */ skipped?: string[] };
/** 작성 항목이 손님을 기다릴 때 — 파일을 올리는 것이 아니라 내용을 알려 주면 된다 */
const MAKE_NEEDS = "알려 주세요";
const TONE: Record<WorkStatus, WorkCardRow["tone"]> = { waiting: "neutral", working: "info", ready: "success", customer: "warning", failed: "danger" };

export function boardCard(board: WorkBoard): WorkCard {
  const counts = countBoard(board);
  return {
    boardId: board.id, title: `준비할 서류 ${counts.total}개`, line: counts.total ? `준비됨 ${counts.ready}개 · 아직 ${counts.missing}개` : "요청 글에서 서류를 찾지 못했어요.",
    rows: board.rows.map((row) => ({ id: row.item.id, name: row.item.name, status: row.status, statusLabel: row.status === "customer" && row.item.source === "make" ? MAKE_NEEDS : WORK_STATUS_LABEL[row.status], tone: TONE[row.status], source: WORK_SOURCE_LABEL[row.item.source], reason: row.item.reason, due: row.item.due, where: row.item.where, condition: row.item.condition ?? null, files: row.files.map((file) => file.name), blanks: row.blanks })),
    unread: board.unread, transcribed: board.transcribed, ready: counts.ready, total: counts.total,
    makeable: board.rows.filter((row) => row.item.source === "make" && (row.status === "waiting" || row.status === "customer")).length,
  };
}

/* ── 저장 ── 인터페이스와 메모리 구현(데모 · 시험). 운영 표 work_boards 구현과 고르기는 lib/work/board-store.ts — 고르는 곳은 lib/talk/server.ts talkWorkStore 한 곳 */
export interface WorkStore {
  loadBoard(ownerHash: string, boardId: string): Promise<WorkBoard | null>;
  /** 낙관적 잠금 — 저장된 판의 revision 이 expected 와 다르면 false(다른 요청이 먼저 바꿨다) */
  saveBoard(ownerHash: string, board: WorkBoard, expectedRevision: number | null): Promise<boolean>;
  putFile(ownerHash: string, boardId: string, file: WorkFile): Promise<void>;
  getFile(ownerHash: string, boardId: string, fileId: string): Promise<WorkFile | null>;
}

export function memoryWorkStore(): WorkStore {
  const boards = new Map<string, WorkBoard>(), files = new Map<string, WorkFile>();
  const key = (...parts: string[]) => parts.join("\u0000");
  return {
    async loadBoard(ownerHash, boardId) { return boards.get(key(ownerHash, boardId)) ?? null; },
    async saveBoard(ownerHash, board, expectedRevision) {
      const saved = boards.get(key(ownerHash, board.id));
      if ((saved?.revision ?? null) !== expectedRevision) return false;
      boards.set(key(ownerHash, board.id), board);
      return true;
    },
    async putFile(ownerHash, boardId, file) { files.set(key(ownerHash, boardId, file.id), file); },
    async getFile(ownerHash, boardId, fileId) { return files.get(key(ownerHash, boardId, fileId)) ?? null; },
  };
}
