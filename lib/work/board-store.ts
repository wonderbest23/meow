import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabase } from "../persistence";
import { memoryWorkStore, type WorkStore } from "./checklist";
import type { WorkBoard } from "./types";

/*
 * 서류 판 저장소 — 운영 표 work_boards(supabase/migrations/20261204120000_agent_work_tables.sql, 표 구조는 그대로 · 서비스 열쇠로만).
 *   판      한 줄 = 판 하나(id 기본 키 · owner_hash · plan_id · revision · board jsonb). 읽기 · 쓰기 모두 owner_hash 를 건다 — 남의 판 번호는 없는 판과 같다
 *   잠금    saveBoard 의 revision 은 DB 가 지킨다. 새 판(expected null)은 insert — 같은 id 가 이미 있으면(23505) false, 덮어쓰지 않는다.
 *           이어 쓰기는 update … where id · owner_hash · revision = expected — 바뀐 줄이 없으면 false(다른 요청이 먼저 바꿨다)
 *   사업    판에 planId 가 있으면 plan_id 칸에(대화가 지금 사업을 붙인다 — withBoardPlan)
 *   파일    putFile · getFile 은 메모리 그대로 — 비공개 저장 버킷이 없고(있는 버킷은 공개 홈페이지 사진 landing-images 하나),
 *           손님 사본을 담는 표(work_files)는 보관 기간 · 처리방침을 정한 뒤에 만들기로 했다(위 마이그레이션 주석).
 *           그래서 다시 뜬 서버에는 올린 파일 내용이 없을 수 있다 — 판(상태 · 있어요 · 파일 이름)은 남고, 묶음은 빈 zip 대신 '찾지 못했어요'(lib/work/tool.ts bundleDocuments)
 *   표 없음 PGRST205 · 42P01 이면 메모리로(개발 DB · 적용 전). 그 밖의 DB 오류는 던진다 — 저장됐다고 답하지 않는다
 * 고르기는 serverWorkStore 한 함수 — 지속 저장 모드(lib/persistence.ts getServerSupabase)면 이 저장소, 아니면(데모 · 시험) 메모리.
 *   대화 쪽은 lib/talk/server.ts talkWorkStore 가 이것만 부른다(대화 서버 파일은 저장소를 직접 만지지 않는다 — scripts/talk-engine.test.ts 소스 규칙).
 * 규칙 시험: scripts/rule-card-hands-durable.test.ts
 */
const TABLE = "work_boards";
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);
const DUPLICATE_KEY = "23505";
class BoardTableMissing extends Error {}
type DbError = { code?: string | null } | null;
/** 오류 글에는 줄 내용이 섞일 수 있어 코드만 싣는다 */
const check = (error: DbError, what: string) => {
  if (!error) return;
  if (MISSING_TABLE.has(error.code ?? "")) throw new BoardTableMissing(what);
  throw Object.assign(new Error(`서류 판 ${what}에 실패했어요`), { code: error.code ?? "unknown" });
};

type BoardRow = { id?: unknown; revision?: unknown; board?: unknown };
/** 줄 → 판. revision 은 칸 값이 정본(잠금이 보는 값) */
function boardOf(row: BoardRow | null): WorkBoard | null {
  const board = row?.board as WorkBoard | null | undefined;
  if (!row || !board || typeof board !== "object" || board.id !== row.id || !Array.isArray(board.rows)) return null;
  const revision = Number(row.revision);
  return Number.isInteger(revision) ? { ...board, revision } : null;
}

type BoardStore = Pick<WorkStore, "loadBoard" | "saveBoard">;
export function supabaseBoardStore(db: SupabaseClient): BoardStore {
  return {
    async loadBoard(ownerHash, boardId) {
      const found = await db.from(TABLE).select("id,revision,board").eq("owner_hash", ownerHash).eq("id", boardId).maybeSingle();
      check(found.error, "읽기");
      return boardOf(found.data as BoardRow | null);
    },
    async saveBoard(ownerHash, board, expectedRevision) {
      const plan = board.planId ? { plan_id: board.planId } : {};
      if (expectedRevision === null) {
        const made = await db.from(TABLE).insert({ id: board.id, owner_hash: ownerHash, ...plan, revision: board.revision, board, updated_at: board.updatedAt });
        if (made.error?.code === DUPLICATE_KEY) return false;
        check(made.error, "만들기");
        return true;
      }
      const written = await db.from(TABLE).update({ ...plan, revision: board.revision, board, updated_at: board.updatedAt }).eq("id", board.id).eq("owner_hash", ownerHash).eq("revision", expectedRevision).select("id");
      check(written.error, "쓰기");
      return (written.data ?? []).length > 0;
    },
  };
}

/** 저장 위치 고르기 — DB 가 있으면 판은 운영 표(표가 없으면 메모리로), 파일은 메모리. DB 가 없으면 메모리 그대로 */
export function workStoreFor(db: SupabaseClient | null, memory: WorkStore): WorkStore {
  if (!db) return memory;
  const boards = supabaseBoardStore(db);
  let useDb = true;
  const onBoards = async <T>(work: (store: BoardStore) => Promise<T>): Promise<T> => {
    if (useDb) {
      try { return await work(boards); }
      catch (error) { if (!(error instanceof BoardTableMissing)) throw error; useDb = false; }
    }
    return work(memory);
  };
  return {
    loadBoard: (ownerHash, boardId) => onBoards((store) => store.loadBoard(ownerHash, boardId)),
    saveBoard: (ownerHash, board, expectedRevision) => onBoards((store) => store.saveBoard(ownerHash, board, expectedRevision)),
    putFile: (ownerHash, boardId, file) => memory.putFile(ownerHash, boardId, file),
    getFile: (ownerHash, boardId, fileId) => memory.getFile(ownerHash, boardId, fileId),
  };
}

/**
 * 서버가 쓰는 서류 판 저장소 — 지속 저장 모드면 판은 운영 표, 아니면 메모리. 메모리(데모의 판 · 올린 파일)는 같은 프로세스 안의 다른 경로가
 * 같은 것을 보도록 globalThis 에 하나만 둔다(이름은 예전 그대로).
 */
const MEMORY_KEY = "__oneulstartTalkWorkStore";
export function serverWorkStore(): WorkStore {
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: WorkStore };
  return workStoreFor(getServerSupabase(), (holder[MEMORY_KEY] ??= memoryWorkStore()));
}

/** 대화가 만든 판에 지금 사업을 붙인다(판에 아직 사업이 없을 때만 — 이미 붙은 사업은 바꾸지 않는다). 사업은 저장할 때 읽는다(차례 중에 사업이 정해질 수 있다) */
export function withBoardPlan(store: WorkStore, planOf: () => string | null | undefined): WorkStore {
  return {
    loadBoard: (ownerHash, boardId) => store.loadBoard(ownerHash, boardId),
    saveBoard: (ownerHash, board, expectedRevision) => {
      const planId = board.planId ?? planOf() ?? undefined;
      return store.saveBoard(ownerHash, planId && !board.planId ? { ...board, planId } : board, expectedRevision);
    },
    putFile: (ownerHash, boardId, file) => store.putFile(ownerHash, boardId, file),
    getFile: (ownerHash, boardId, fileId) => store.getFile(ownerHash, boardId, fileId),
  };
}
