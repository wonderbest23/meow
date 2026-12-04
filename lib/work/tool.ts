import { bundleBoard, sourceSummary, type WorkBundle } from "./bundle";
import { boardCard, countBoard, createBoard, giveValues, moveRow, type MoveResult, type WorkCard, type WorkStore } from "./checklist";
import { readRequest } from "./intake";
import { makeDocument, type WorkTable } from "./make";
import { squash, type Fact, type WorkAi, type WorkBoard, type WorkUpload } from "./types";

/*
 * 대화에 꽂는 곳 — 함수 둘이 도구 둘이다. lib/talk/tools.ts 의 표에 아래처럼 한 줄씩 등록하면 된다(이 파일은 대화 쪽 코드를 불러오지 않는다):
 *
 *   { ...WORK_TOOL_SPECS.prepare_documents, status: "ready", async run(context, input, callId) {
 *       const out = await prepareDocuments(deps, { ownerHash: context.ownerHash, uploads: <이번 말에 붙은 글 · 캡처 · 파일>, business: businessFacts(plan, today), said: context.said, ...input });
 *       if (out.ok) { context.emit({ type: "card", card: { kind: "work", id: callId, ...out.card } }); context.turn?.say.push(out.say); }
 *       return out.forAi; } }
 *   { ...WORK_TOOL_SPECS.bundle_documents, status: "ready", async run(context, input) { const out = await bundleDocuments(deps, { ownerHash: context.ownerHash, ...input }); return out.forAi; } }
 *
 * 올린 파일은 AI 의 도구 입력으로 오지 않는다(AI 는 파일을 들고 있지 않다) — 대화 서버가 이번 말에 붙은 것을 uploads 로 넘긴다.
 * AI 가 주는 것은 손님이 답한 값(answers · tables)뿐이고, said 를 주면 손님 말에 없는 값은 거절한다(save_facts 와 같은 규칙).
 * 이 함수들은 기관 사이트에 가지 않고, 아무것도 보내지 않는다.
 */
export const WORK_TOOL_SPECS = {
  prepare_documents: {
    name: "prepare_documents",
    when: "the founder shares a message from their tax accountant (pasted text, a KakaoTalk screenshot or a file) that asks for documents, or gives values for a document being prepared",
    description: "Read the request the founder uploaded in this message and prepare the documents it asks for. It lists only documents written in the uploaded request (with the exact sentence that asks for each), writes the ones 오늘창업 can draft (tables, statements) as files using only the business facts and the founder's own answers, and shows a checklist card. Unknown fields are left blank and marked 확인 필요 - never fill them yourself. A table or statement whose content the founder has not given yet is not made (it stays 'needs content'): ask the founder for the rows or the text. To fill blanks later, call again with `board` and `answers` (the founder's exact words) or `tables`. It does not issue certificates from 홈택스/정부24, does not send anything, and gives no tax advice: do not tell the founder a requested document is unnecessary or that another one is needed.",
    input_schema: { type: "object", properties: {
      board: { type: "string", description: "Checklist id from an earlier call (omit for a new request)." },
      answers: { type: "array", description: "Values the founder said for a document's blank fields.", items: { type: "object", properties: { item: { type: "string", description: "Document id from the checklist (for example w4)." }, label: { type: "string", description: "Field name (for example 대표자)." }, value: { type: "string", description: "The founder's exact words." } }, required: ["item", "label", "value"] } },
      tables: { type: "array", description: "Rows the founder gave for a table document.", items: { type: "object", properties: { item: { type: "string" }, columns: { type: "array", items: { type: "string" } }, rows: { type: "array", items: { type: "array", items: { type: "string" } } } }, required: ["item", "columns", "rows"] } },
    } },
  },
  bundle_documents: {
    name: "bundle_documents",
    when: "the founder wants the prepared documents packed to send to the tax accountant",
    description: "Pack the prepared files of a checklist into one zip and write the cover note for the tax accountant (what is ready, what is still missing, what was unclear). The founder sends it themselves over KakaoTalk - never say it was sent.",
    input_schema: { type: "object", properties: { board: { type: "string", description: "Checklist id." } }, required: ["board"] },
  },
} as const;

export type WorkDeps = { ai: WorkAi; store: WorkStore; now: () => Date; /** 오늘(한국 날짜 YYYY-MM-DD) */ today: () => string; newId: () => string };
export type PrepareInput = {
  ownerHash: string;
  board?: string;
  uploads?: readonly WorkUpload[];
  /** 사업 정보 — lib/work/business.ts businessFacts(plan, today) */
  business: readonly Fact[];
  answers?: unknown;
  tables?: unknown;
  /** 손님이 이 대화에서 한 말 — 주면 answers · tables 의 값이 이 안에 있을 때만 받는다 */
  said?: readonly string[];
};
export type PrepareResult =
  | { ok: true; board: WorkBoard; card: WorkCard; say: string; forAi: Record<string, unknown> }
  | { ok: false; say: string; forAi: { error: string } };

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const forAiBoard = (board: WorkBoard) => ({
  board: board.id, summary: sourceSummary(board),
  documents: board.rows.map((row) => ({ id: row.item.id, name: row.item.name, how: row.item.source, status: row.status, ...(row.item.due ? { due: row.item.due } : {}), ...(row.item.where ? { where: row.item.where } : {}), ...(row.item.condition ? { only_if: row.item.condition } : {}), asked_in: row.item.reason, ...(row.blanks.length ? { blank_fields: row.blanks } : {}) })),
  ...(board.unread.length ? { could_not_read: board.unread } : {}),
});

export async function prepareDocuments(deps: WorkDeps, input: PrepareInput): Promise<PrepareResult> {
  let board: WorkBoard | null = null, expected: number | null = null;
  if (input.board) {
    board = await deps.store.loadBoard(input.ownerHash, input.board);
    if (!board) return { ok: false, say: "", forAi: { error: "checklist not found - ask the founder to share the request again" } };
    expected = board.revision;
  } else {
    if (!input.uploads?.length) return { ok: false, say: "", forAi: { error: "nothing was uploaded in this message - ask the founder to paste the accountant's message or attach the screenshot" } };
    const intake = await readRequest(input.uploads, deps.ai);
    if (!intake.items.length) return { ok: false, say: "올려 주신 글에서 준비할 서류를 찾지 못했어요.", forAi: { error: `no documents found in the upload${intake.unread.length ? ` (could not read: ${intake.unread.join(" / ")})` : ""} - do not invent a list; ask the founder which message lists the documents` } };
    board = createBoard(deps.newId(), intake, deps.now());
  }
  // 손님이 답한 값 — 항목마다. 손님 말에 없는 값은 받지 않는다
  const rejected: Array<{ item: string; label: string; why: string }> = [];
  const said = input.said ? input.said.map(squash) : null;
  const spoken = (value: string) => !said || (squash(value).length > 0 && said.some((line) => line.includes(squash(value))));
  const answers = new Map<string, Fact[]>(), tables = new Map<string, WorkTable>();
  for (const entry of Array.isArray(input.answers) ? input.answers.slice(0, 60) : []) {
    const row = (entry ?? {}) as Record<string, unknown>, item = text(row.item, 20), label = text(row.label, 40), value = text(row.value, 300);
    if (!item || !label || !value) continue;
    if (!spoken(value)) { rejected.push({ item, label, why: "value is not in the founder's messages" }); continue; }
    answers.set(item, [...(answers.get(item) ?? []), { label, value }]);
  }
  for (const entry of Array.isArray(input.tables) ? input.tables.slice(0, 10) : []) {
    const row = (entry ?? {}) as Record<string, unknown>, item = text(row.item, 20);
    const columns = (Array.isArray(row.columns) ? row.columns : []).map((name) => text(name, 30)).filter(Boolean);
    const rows = (Array.isArray(row.rows) ? row.rows : []).filter(Array.isArray).map((cells) => (cells as unknown[]).map((cell) => text(cell, 200)));
    if (!item || !columns.length || !rows.length) continue;
    if (!rows.flat().filter(Boolean).every(spoken)) { rejected.push({ item, label: "table", why: "a cell is not in the founder's messages" }); continue; }
    tables.set(item, { columns, rows });
  }
  // 만들 수 있는 것 만들기 — 새 목록이면 '작성' 항목 전부, 이어서 부른 것이면 값이 새로 온 항목만 다시
  const made: string[] = [], need: string[] = [];
  let current: WorkBoard = board;
  for (const row of board.rows) {
    const id = row.item.id, fresh = answers.has(id) || tables.has(id);
    if (row.item.source !== "make" || (input.board && !fresh) || row.status === "failed") continue;
    // 새로 알려 준 값을 판에 적어 두고(앞서 알려 준 값과 합친다) 그 값 전부로 만든다
    const noted = fresh ? giveValues(current, id, answers.get(id) ?? [], tables.get(id) ?? null, deps.now()) : { ok: true as const, board: current };
    if (!noted.ok) continue;
    const given = noted.board.rows.find((entry) => entry.item.id === id)?.given;
    const started: MoveResult = row.status === "working" ? noted : moveRow(noted.board, id, "working", deps.now());
    if (!started.ok) continue;
    const result = await makeDocument({ item: row.item, business: input.business, answers: given?.answers, table: given?.table ?? undefined, today: deps.today() });
    // 알맹이(표 내용 · 내용)가 비었으면 보낼 서류가 아니다 — 파일을 붙이지 않고 '올려 주세요'로 두고, 알려 줄 칸을 남긴다
    if (!result.ok) { const back = moveRow(started.board, id, "customer", deps.now(), { blanks: result.why === "needs-content" ? result.blanks : [] }); if (back.ok) { current = back.board; need.push(row.item.name); } continue; }
    const files = result.files.map((file) => ({ id: deps.newId(), name: file.name, mime: file.mime, bytes: file.bytes, from: "made" as const }));
    for (const file of files) await deps.store.putFile(input.ownerHash, current.id, file);
    const done = moveRow(started.board, id, "ready", deps.now(), { files, blanks: result.blanks });
    if (done.ok) { current = done.board; made.push(row.item.name); }
  }
  board = current;
  if (!(await deps.store.saveBoard(input.ownerHash, board, expected))) return { ok: false, say: "", forAi: { error: "the checklist changed in another request - call again" } };
  const counts = countBoard(board);
  const say = input.board ? (made.length ? `${made.join(", ")}, 알려 주신 값으로 만들었어요.` : need.length ? `${need.join(", ")}, 내용이 아직 비어 있어요.` : "바꾼 것이 없어요.") : `요청 글에서 서류 ${counts.total}개를 찾았어요.${made.length ? ` ${made.length}개는 초안을 만들어 뒀어요.` : ""}${need.length ? ` ${need.length}개는 내용을 알려 주시면 만들어 드릴게요.` : ""}`;
  return { ok: true, board, card: boardCard(board), say, forAi: { ...forAiBoard(board), made_now: made, ...(need.length ? { needs_content_from_founder: need } : {}), ...(rejected.length ? { rejected } : {}), note: "Only what the request says is listed. Blank fields are left for the founder - ask for them, do not fill them. Nothing was issued or sent." } };
}

export type BundleResult = { ok: true; bundle: WorkBundle; say: string; forAi: Record<string, unknown> } | { ok: false; say: string; forAi: { error: string } };

export async function bundleDocuments(deps: Pick<WorkDeps, "store" | "today">, input: { ownerHash: string; board: string }): Promise<BundleResult> {
  const board = await deps.store.loadBoard(input.ownerHash, text(input.board, 80));
  if (!board) return { ok: false, say: "", forAi: { error: "checklist not found" } };
  if (!countBoard(board).ready) return { ok: false, say: "아직 준비된 서류가 없어요.", forAi: { error: "nothing is ready yet - nothing to pack" } };
  const bundle = await bundleBoard(board, (fileId) => deps.store.getFile(input.ownerHash, board.id, fileId), deps.today());
  if (bundle.lost.length) return { ok: false, say: "준비된 파일을 찾지 못했어요. 다시 만들어야 해요.", forAi: { error: `files missing for: ${bundle.lost.join(", ")}` } };
  return { ok: true, bundle, say: `준비된 ${bundle.message.ready}개를 묶었어요. 아직 없는 것은 ${bundle.message.missing}개예요.`, forAi: { packed: bundle.files, ready: bundle.message.ready, missing: bundle.message.missing, cover_note: bundle.message.text, note: "Not sent. The founder downloads the zip and sends it themselves." } };
}
