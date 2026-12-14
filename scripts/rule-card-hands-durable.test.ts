import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";
import type { WorkCard, WorkStore } from "../lib/work/checklist";
import type { WorkBoard } from "../lib/work/types";

/*
 * 규칙: 운영 저장 모드(지속 저장 — lib/persistence.ts 가 supabase 를 고를 때)에서 대화 카드의 손(단추)이 기대는 저장소는 프로세스 메모리가 아니다.
 *   서버가 다시 뜨거나(배포) 요청이 다른 서버 조각으로 가도(새 저장소 객체 · 새 메모리) 앞에서 저장한 판을 읽고, 그 판에 손을 댈 수 있다.
 * 2026-12-13 운영(iOS 앱): 대화 안 서류 카드('음식점 · 카페 영업신고 서류 …', 도구 document_checklist)에서 [있어요]를 누르면 아무것도 바뀌지 않고
 *   카드 아래에 "서류 목록을 찾지 못했어요. 다시 물어봐 주세요." — 다시 연 카드의 지금 모양 읽기(GET /api/talk/documents?view=card)도 404.
 *   원인: lib/talk/server.ts talkWorkStore 가 운영에서도 메모리 저장소(globalThis 하나)만 돌려줬다 — 같은 날 배포로 서버가 다시 떠 판이 사라졌다.
 * '다시 뜬 서버' 흉내: 이 시험이 시작한 뒤 globalThis 에 생긴 것(메모리 저장소)을 모두 지우고 저장소를 새로 받는다. 가짜 DB(운영 표 work_boards 의 칸 그대로)는 남는다.
 * 칸(실제 DB · AI · 네트워크 0):
 *   1) 운영 저장 모드에서 대화 도구가 만든 판은 운영 표 work_boards 에 한 줄 — 계정 해시 · revision · 판 · 지금 사업이 있으면 plan_id(없으면 비움)
 *   2) 다시 뜬 서버에서 [있어요] → 판을 찾고 표시가 붙는다 · 또 다시 뜬 서버에서 다시 연 카드(지금 모양 읽기)도 그 모양
 *   3) 다시 뜬 서버에서 [파일 올리기] → '올렸어요'(준비됨) · 파일 이름이 판에 남는다.
 *      올린 파일 내용은 아직 서버 메모리(비공개 버킷 · 사본 보관 표가 없다) — 다시 뜬 서버의 묶음은 빈 zip 이 아니라 '찾지 못했어요'(파일을 운영 저장소로 옮기면 이 칸을 '묶음이 된다'로 바꾼다)
 *   4) 낙관적 잠금은 DB 가 지킨다 — 두 서버가 같은 revision 을 읽고 쓰면 하나만 저장 · 동시에 누른 [있어요] 둘 중 하나는 '잠시 뒤에'(잃어버린 쓰기 없음) · 새 판 번호가 이미 있으면 덮어쓰지 않는다
 *   5) 남의 계정 해시로는 읽지도 · 손대지도 · 덮어쓰지도 못한다(없는 판과 같다)
 *   6) 지속 저장이 아니면(데모 · 시험) 지금처럼 메모리 — DB 에 닿지 않는다
 *   7) 표가 없으면(PGRST205) 메모리로 깨지지 않고, 다른 DB 오류는 저장됐다고 하지 않는다(던진다)
 *   8) 표에 쓰는 코드는 한 곳(lib/work/board-store.ts — 고르기 serverWorkStore 도 여기) · 카드 손 길과 대화 도구는 고르는 곳(talkWorkStore) 하나 · 탈퇴 때 지우는 목록에 work_boards
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const FIXTURE_HOST = "work-boards.fixture.invalid";
const OWNER = "a".repeat(64), OTHER = "b".repeat(64);
const NOW = new Date("2026-12-13T05:00:00Z");

/* ── 가짜 DB — 운영 표 work_boards(id 기본 키 · owner_hash · plan_id · revision · board jsonb · created_at · updated_at)를 PostgREST 모양으로 ── */
type Row = { id: string; owner_hash: string; plan_id: string | null; revision: number; board: WorkBoard; created_at: string; updated_at: string };
const db = { rows: [] as Row[], calls: 0, mode: "ok" as "ok" | "missing" | "broken" };
const COLUMNS = new Set(["id", "owner_hash", "plan_id", "revision", "board", "created_at", "updated_at"]);
function fakePostgrest(input: RequestInfo | URL, init?: RequestInit): Response {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  assert.equal(url.hostname, FIXTURE_HOST, `실제 네트워크 없음: ${url.hostname}`);
  assert.equal(url.pathname, "/rest/v1/work_boards", `운영 표 work_boards 만: ${url.pathname}`);
  db.calls++;
  if (db.mode === "missing") return Response.json({ code: "PGRST205", message: "Could not find the table 'public.work_boards' in the schema cache" }, { status: 404 });
  if (db.mode === "broken") return Response.json({ code: "57014", message: "canceling statement due to statement timeout" }, { status: 500 });
  const method = (init?.method ?? "GET").toUpperCase();
  const filters = [...url.searchParams].filter(([key]) => key !== "select" && key !== "columns");
  for (const [key, value] of filters) assert.ok(COLUMNS.has(key) && value.startsWith("eq."), `표에 있는 칸의 같음 조건만: ${key}=${value}`);
  const match = (row: Row) => filters.every(([key, value]) => String(row[key as keyof Row]) === value.slice(3));
  const pick = (row: Row) => { const wanted = url.searchParams.get("select"); return wanted && wanted !== "*" ? Object.fromEntries(wanted.split(",").map((column) => [column, structuredClone(row[column as keyof Row])])) : structuredClone(row); };
  if (method === "GET") return Response.json(db.rows.filter(match).map(pick));
  const body = JSON.parse(String(init?.body ?? "null")) as Partial<Row> | Partial<Row>[];
  for (const value of [body].flat()) for (const key of Object.keys(value)) assert.ok(COLUMNS.has(key), `표에 없는 칸을 쓰지 않는다: ${key}`);
  if (method === "POST") {
    const made: Row[] = [];
    for (const value of [body].flat()) {
      if (db.rows.some((row) => row.id === value.id)) return Response.json({ code: "23505", message: "duplicate key value violates unique constraint \"work_boards_pkey\"" }, { status: 409 });
      assert.ok(typeof value.id === "string" && typeof value.owner_hash === "string" && typeof value.revision === "number" && value.board, "새 줄에 id · owner_hash · revision · board");
      // 칸 기본값(plan_id null · created_at · updated_at now()) 위에 보낸 값
      const row = { plan_id: null, created_at: NOW.toISOString(), updated_at: NOW.toISOString(), ...(structuredClone(value) as Partial<Row>) } as Row;
      db.rows.push(row); made.push(row);
    }
    return url.searchParams.has("select") ? Response.json(made.map(pick), { status: 201 }) : new Response(null, { status: 201 });
  }
  if (method === "PATCH") {
    const hit = db.rows.filter(match);
    for (const row of hit) Object.assign(row, structuredClone(body));
    return url.searchParams.has("select") ? Response.json(hit.map(pick)) : new Response(null, { status: 204 });
  }
  throw new Error(`이 저장소가 쓰지 않는 요청: ${method}`);
}

/* 다시 뜬 서버 — 시작 뒤 globalThis 에 생긴 것(메모리 저장소)을 모두 지운다 */
let baseline = new Set<PropertyKey>();
const restart = () => { for (const key of Reflect.ownKeys(globalThis)) if (!baseline.has(key)) delete (globalThis as Record<PropertyKey, unknown>)[key]; };
const rowOf = (boardId: string) => db.rows.find((row) => row.id === boardId);

async function main() {
  process.env.PERSISTENCE_MODE = "supabase";
  process.env.SUPABASE_URL = `https://${FIXTURE_HOST}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-only";
  // 요청마다 한 박자 쉰다 — 거의 동시에 온 두 요청이 실제 DB 처럼 서로 끼어든다(4번 칸)
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => { await new Promise((resolve) => setTimeout(resolve, 0)); return fakePostgrest(input, init); }) as typeof fetch;

  const { talkWorkDeps, talkWorkStore } = await import("../lib/talk/server");
  const { serverPersistenceMode } = await import("../lib/persistence");
  const { talkDocuments } = await import("../lib/talk/documents");
  const { documentChecklistTool } = await import("../lib/documents/tool");
  const { attachFile, markHave, requirementsCard, DOCUMENT_REFUSED } = await import("../lib/documents/card");
  const { bundleDocuments } = await import("../lib/work/tool");
  baseline = new Set(Reflect.ownKeys(globalThis));

  /** 대화 한 차례 — 운영 /api/talk 와 같은 연결(talkWorkDeps → talkDocuments → document_checklist) */
  async function checklistTurn(ownerHash: string, planId: string | null): Promise<WorkCard> {
    const events: TalkEvent[] = [], say: string[] = [];
    const deps = talkWorkDeps({ provider: "anthropic", apiKey: "fixture-only", model: "fixture" }, { ownerHash, planId }, new AbortController().signal);
    const documents = talkDocuments({ operator: true, deps: { ...deps, now: () => NOW }, message: "카페를 열려면 어떤 신고부터 해야 해요?", business: async () => [] });
    const context: TalkToolContext = {
      ownerHash, planId, said: ["카페를 열려면 어떤 신고부터 해야 해요?"], store: { loadPlan: async () => null, save: async () => { throw new Error("사업 저장은 하지 않는다"); } },
      remoteAvailable: false, now: () => NOW, emit: (event) => events.push(event), turn: { say, question: "", cards: 0 }, ...(documents ? { documents } : {}),
    };
    const out = await documentChecklistTool.run!(context, { task: "food.report" }, `call-${events.length}`) as { found?: boolean; error?: string };
    const card = events.flatMap((event) => (event.type === "card" && event.card.kind === "documents" ? [event.card.card] : []))[0];
    assert.ok(out.found && card, `서류 카드가 나온다(${out.error ?? ""})`);
    return card;
  }

  assert.equal(serverPersistenceMode(), "supabase", "이 시험은 운영 저장 모드에서 돈다");
  const first = await checklistTurn(OWNER, "plan-cafe");
  const boardId = first.boardId;
  const itemHave = first.rows.find((row) => row.id === "safety")?.id ?? first.rows[0].id;
  const itemFile = first.rows.find((row) => row.id === "water")?.id ?? first.rows[1].id;

  await rule("1) 운영 저장 모드에서 대화 도구가 만든 판은 운영 표 work_boards 에 한 줄(계정 해시 · revision · 판 · 지금 사업 plan_id)", async () => {
    const row = rowOf(boardId);
    assert.ok(row, "판이 메모리가 아니라 운영 표에 있다");
    assert.equal(row.owner_hash, OWNER, "계정 해시 그대로");
    assert.equal(row.revision, 1, "처음 판은 revision 1");
    assert.equal(row.board.id, boardId);
    assert.equal(row.board.task, "food.report", "판 내용(jsonb) 그대로");
    assert.equal(row.plan_id, "plan-cafe", "대화에 지금 사업이 있으면 plan_id 칸");
    const lone = await checklistTurn(OWNER, null);
    assert.equal(rowOf(lone.boardId)?.plan_id ?? null, null, "사업이 없으면 plan_id 는 비운다");
  });

  await rule("2) 다시 뜬 서버에서 [있어요] → 판을 찾고 표시가 붙는다 · 또 다시 뜬 서버에서 다시 연 카드(지금 모양 읽기)도 그 모양", async () => {
    restart();
    const out = await markHave(talkWorkStore(), OWNER, boardId, itemHave, NOW);
    assert.ok(out.ok, `[있어요]가 판을 찾는다 — 실패면 손님이 본 '${DOCUMENT_REFUSED["no-board"]}'`);
    assert.equal(out.card.rows.find((row) => row.id === itemHave)?.has, true, "돌려준 카드에 '있어요'");
    restart();
    const saved = await talkWorkStore().loadBoard(OWNER, boardId);
    assert.ok(saved?.task, "다시 연 카드의 지금 모양 읽기(GET view=card)가 판을 찾는다 — 404 가 아니다");
    const card = requirementsCard(saved);
    assert.equal(card.rows.find((row) => row.id === itemHave)?.statusLabel, "있어요", "다시 연 카드도 '있어요'");
    assert.equal(card.have, 1, "부제 '있어요 1개'");
  });

  await rule("3) 다시 뜬 서버에서 [파일 올리기] → '올렸어요' · 파일 이름이 판에 남는다(파일 내용은 아직 메모리 — 다시 뜬 서버의 묶음은 빈 zip 이 아니라 '찾지 못했어요')", async () => {
    restart();
    const bytes = new TextEncoder().encode("%PDF-1.4 수질검사");
    const out = await attachFile(talkWorkStore(), OWNER, boardId, itemFile, { id: "dfilefixture2345", name: "수질검사성적서.pdf", mime: "application/pdf", bytes }, NOW);
    assert.ok(out.ok, "[파일 올리기]가 판을 찾는다");
    const same = await bundleDocuments({ store: talkWorkStore(), today: () => "2026-12-13" }, { ownerHash: OWNER, board: boardId });
    assert.ok(same.ok, "같은 서버에서는 묶음이 된다");
    restart();
    const saved = await talkWorkStore().loadBoard(OWNER, boardId);
    const row = saved?.rows.find((entry) => entry.item.id === itemFile);
    assert.equal(row?.status, "ready", "다시 뜬 서버에서도 준비됨");
    assert.deepEqual(row?.files.map((file) => file.name), ["수질검사성적서.pdf"], "올린 파일 이름이 판에 남는다");
    assert.equal(requirementsCard(saved!).rows.find((entry) => entry.id === itemFile)?.statusLabel, "올렸어요");
    assert.ok(saved?.rows.find((entry) => entry.item.id === itemHave)?.has, "앞서 누른 '있어요'도 그대로");
    const later = await bundleDocuments({ store: talkWorkStore(), today: () => "2026-12-13" }, { ownerHash: OWNER, board: boardId });
    assert.ok(!later.ok && /찾지 못했어요/.test(later.say), "파일 내용이 없는 서버의 묶음은 빈 zip 대신 '찾지 못했어요'");
  });

  await rule("4) 낙관적 잠금은 DB 가 지킨다 — 같은 revision 을 읽은 두 서버 중 하나만 저장 · 동시에 누른 [있어요] 하나는 '잠시 뒤에' · 있는 판 번호에 새 판을 덮어쓰지 않는다", async () => {
    restart(); const serverA = talkWorkStore();
    restart(); const serverB = talkWorkStore();
    const seenA = await serverA.loadBoard(OWNER, boardId), seenB = await serverB.loadBoard(OWNER, boardId);
    assert.ok(seenA && seenB && seenA.revision === seenB.revision, "두 서버가 같은 판 · 같은 revision 을 읽는다");
    const base = seenA.revision;
    const note = (board: WorkBoard, unread: string): WorkBoard => ({ ...board, revision: base + 1, unread: [unread] });
    assert.equal(await serverA.saveBoard(OWNER, note(seenA, "A"), base), true, "먼저 쓴 서버는 저장");
    assert.equal(await serverB.saveBoard(OWNER, note(seenB, "B"), base), false, "같은 revision 으로 늦게 쓴 서버는 false(다른 요청이 먼저 바꿨다)");
    assert.equal(rowOf(boardId)?.revision, base + 1, "DB revision 은 한 번만 오른다");
    assert.deepEqual(rowOf(boardId)?.board.unread, ["A"], "먼저 쓴 내용이 남는다(늦은 쓰기가 덮지 않는다)");
    // 손님이 두 줄을 거의 동시에 눌렀고 요청이 서로 다른 서버로 갔다
    const others = first.rows.map((row) => row.id).filter((id) => id !== itemHave && id !== itemFile).slice(0, 2);
    const both = await Promise.all([markHave(serverA, OWNER, boardId, others[0], NOW), markHave(serverB, OWNER, boardId, others[1], NOW)]);
    assert.equal(both.filter((out) => out.ok).length, 1, "하나만 저장된다");
    assert.deepEqual(both.filter((out) => !out.ok).map((out) => !out.ok && out.why), ["busy"], "다른 하나는 '잠시 뒤에 다시 눌러 주세요'");
    const winner = both[0].ok ? others[0] : others[1], loser = both[0].ok ? others[1] : others[0];
    const after = rowOf(boardId)!.board;
    assert.equal(after.rows.find((row) => row.item.id === winner)?.has, true, "저장된 쪽 '있어요'가 DB 에");
    assert.ok(!after.rows.find((row) => row.item.id === loser)?.has, "'잠시 뒤에'라고 답한 쪽은 저장되지 않았다(됐다고 하지 않는다)");
    assert.equal(rowOf(boardId)!.revision, base + 2, "동시에 누른 둘 중 하나만 revision 을 올렸다");
    assert.equal(after.revision, rowOf(boardId)!.revision, "판 안의 revision = 칸 revision");
    const before = structuredClone(rowOf(boardId)!);
    assert.equal(await serverA.saveBoard(OWNER, { ...after, revision: 1, rows: [] }, null), false, "있는 판 번호에 새 판(expected null)은 저장하지 않는다");
    assert.deepEqual(rowOf(boardId), before, "DB 줄은 그대로");
  });

  await rule("5) 남의 계정 해시로는 읽지도 · 손대지도 · 덮어쓰지도 못한다", async () => {
    const mine = rowOf(boardId);
    assert.ok(mine, "내 판은 운영 표에 있다");
    const before = structuredClone(mine);
    restart(); const store = talkWorkStore();
    assert.equal(await store.loadBoard(OTHER, boardId), null, "남의 판 번호는 없는 판과 같다");
    const have = await markHave(store, OTHER, boardId, itemHave, NOW);
    assert.ok(!have.ok && have.why === "no-board", "남의 판에 [있어요]를 못 누른다");
    const file = await attachFile(store, OTHER, boardId, itemFile, { id: "dfileother23456", name: "남의파일.pdf", mime: "application/pdf", bytes: new Uint8Array([1]) }, NOW);
    assert.ok(!file.ok && file.why === "no-board", "남의 판에 파일을 못 올린다");
    assert.equal(await store.saveBoard(OTHER, { ...before.board, revision: 1, rows: [] }, null), false, "같은 번호로 새 판을 만들어 가로채지 못한다");
    assert.equal(await store.saveBoard(OTHER, { ...before.board, revision: before.revision + 1, rows: [] }, before.revision), false, "남의 판을 이어 쓰지 못한다");
    assert.deepEqual(rowOf(boardId), before, "내 판은 그대로");
    assert.equal(await store.getFile(OTHER, boardId, "dfilefixture2345"), null, "남의 파일을 못 읽는다");
  });

  await rule("6) 지속 저장이 아니면(데모 · 시험) 지금처럼 메모리 — 같은 서버 안에서 판이 남고 DB 에 닿지 않는다", async () => {
    process.env.PERSISTENCE_MODE = "demo-memory";
    try {
      assert.equal(serverPersistenceMode(), "demo-memory");
      const calls = db.calls;
      const board: WorkBoard = { id: "ddemoboard234567", revision: 1, updatedAt: NOW.toISOString(), unread: [], transcribed: false, task: "food.report", rows: [] };
      assert.equal(await talkWorkStore().saveBoard(OWNER, board, null), true);
      assert.deepEqual(await talkWorkStore().loadBoard(OWNER, board.id), board, "같은 서버(같은 메모리)에서 읽힌다");
      assert.equal(db.calls, calls, "운영 표에 닿지 않는다");
      assert.equal(rowOf(board.id), undefined);
    } finally { process.env.PERSISTENCE_MODE = "supabase"; }
  });

  await rule("7) 표가 없으면(PGRST205) 메모리로 깨지지 않고 · 다른 DB 오류는 저장됐다고 하지 않는다(던진다)", async () => {
    const board: WorkBoard = { id: "dmissingboard234", revision: 1, updatedAt: NOW.toISOString(), unread: [], transcribed: false, task: "food.report", rows: [] };
    db.mode = "missing";
    try {
      const store = talkWorkStore();
      assert.equal(await store.saveBoard(OWNER, board, null), true, "표가 없어도 저장은 된다(메모리)");
      assert.equal((await store.loadBoard(OWNER, board.id))?.id, board.id, "같은 서버에서 읽힌다");
    } finally { db.mode = "ok"; }
    db.mode = "broken";
    try {
      const store: WorkStore = talkWorkStore();
      await assert.rejects(() => store.saveBoard(OWNER, { ...board, id: "dbrokenboard2345" }, null), "DB 오류면 저장됐다고 하지 않는다");
      await assert.rejects(() => store.loadBoard(OWNER, boardId), "DB 오류를 '판 없음'으로 바꾸지 않는다");
    } finally { db.mode = "ok"; }
  });

  await rule("8) 표에 쓰는 코드는 한 곳(lib/work/board-store.ts) · 카드 손 길과 대화 도구는 고르는 곳(talkWorkStore) 하나 · 탈퇴 때 지우는 목록에 work_boards", async () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.(ts|tsx)$/.test(name)) files.push(path); } };
    for (const top of ["lib", "app", "components"]) walk(new URL(`../${top}`, import.meta.url).pathname);
    const root = new URL("../", import.meta.url).pathname;
    const naming = files.filter((path) => /["'`]work_boards["'`]/.test(readFileSync(path, "utf8"))).map((path) => path.slice(root.length)).sort();
    assert.deepEqual(naming, ["lib/agent/work-rows-delete.ts", "lib/schema-readiness.ts", "lib/work/board-store.ts"], "운영 표 이름을 쓰는 곳 — 저장소 · 탈퇴 지우기 · DB 준비 확인뿐");
    const server = read("lib/talk/server.ts");
    assert.match(server, /export function talkWorkStore\(\): WorkStore \{\s*return serverWorkStore\(\);/, "대화 쪽 고르는 곳은 저장소의 고르기 하나만 부른다");
    assert.match(read("lib/work/board-store.ts"), /export function serverWorkStore\(\): WorkStore \{[\s\S]*?workStoreFor\(getServerSupabase\(\)/, "고르기가 지속 저장 모드(getServerSupabase)를 본다");
    assert.match(server, /store: (\w+\()?talkWorkStore\(\)/, "대화 도구도 같은 고르는 곳");
    const route = read("app/api/talk/documents/route.ts");
    assert.equal((route.match(/talkWorkStore\(\)/g) ?? []).length >= 2 && !/memoryWorkStore/.test(route), true, "카드 손 길(있어요 · 파일 · 지금 모양 · 묶음)은 고르는 곳만 쓰고 메모리 저장소를 바로 쓰지 않는다");
    const { AGENT_WORK_TABLES } = await import("../lib/agent/work-rows-delete");
    assert.ok(AGENT_WORK_TABLES.some((entry) => entry.table === "work_boards" && entry.column === "owner_hash" && entry.by === "ownerHash"), "탈퇴 때 계정 해시로 work_boards 줄을 지운다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-card-hands-durable: all rules passed");
}
void main().catch((error) => { console.error(error); process.exit(1); });
