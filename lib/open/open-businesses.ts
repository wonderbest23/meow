import type { AgentIdentity } from "../agent/remote/service";
import { SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_STAGES } from "../explore/showcase-data";
import {
  OPEN_ERROR, OPEN_ID, OPEN_LIMITS, OPEN_REGIONS, openBusinessesOn, sampleOf,
  type OpenBusinessView, type OpenDetailView, type OpenRegion, type OpenSuggestionView,
} from "./open-config";
import type { OpenClosed, OpenRow, OpenStore } from "./open-store";
import { bareText, openText, openTextProblem } from "./open-text";

/*
 * 열린 사업의 판단 — 올리기 · 고치기 · 내리기 · 고칠 점 적기 · 반영 표시 · 신고로 내려가기. AI 를 부르지 않는다. 길: /api/open/businesses · 규칙 시험: scripts/open-businesses.test.ts
 *   보기는 로그인 전에도, 올리기 · 적기는 로그인한 계정만. 답에는 계정을 가리키는 값이 없다(mine 참 · 거짓만).
 *   글은 한 줄로 눌러 담고 연락처 · 링크 · 투자 모집 글은 받지 않는다(lib/open/open-text.ts).
 *   신고한 계정은 그 사업에서만 뜻이 있는 짧은 표시(reporterMark)로 세고, 서로 다른 셋이면 운영팀이 볼 때까지 가려진다(held).
 *   가려진 사업은 올린 사람(내릴 수 있다)과 운영자(다시 보이게 · 지우기)만 본다. 다시 보이게 하면 그때까지의 신고는 본 것으로 치고 새로 센다.
 *   신고는 글을 따라간다: 신고가 있던 글을 내렸다가 같은 글을 다시 올리면 그 자리(번호 · 신고 · 가려짐)로 돌아가고, 운영팀이 지운 글은 다시 올릴 수 없다. 저장소: open-store.ts
 */
export type OpenDeps = {
  env?: Record<string, string | undefined>;
  previewCookie(): Promise<boolean>;
  /** 표가 없거나 운영 DB 가 없으면 null */
  store(): OpenStore | null;
  admit(kind: "share" | "suggest" | "edit" | "mark", owner: string, limit: number): Promise<boolean>;
  /** 우리 운영자인가 — 가려진 글을 보고 되돌린다(없으면 아무도 아니다) */
  operator?(identity: AgentIdentity): boolean;
  now?: () => Date;
  newId?: () => string;
};
type Fail = { error: { code: string; message: string } };
export type OpenResult<T> = { status: number; body: T | Fail };
const fail = (status: number, code: string): OpenResult<never> => ({ status, body: { error: { code, message: OPEN_ERROR[code] ?? "요청을 처리하지 못했어요." } } });
const closed = (): OpenResult<never> => fail(404, "OPEN_CLOSED");

const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
export const newOpenId = () => { const bytes = crypto.getRandomValues(new Uint8Array(10)); return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join(""); };
async function reporterMark(rowId: string, reporter: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`open-report|${rowId}|${reporter}`)));
  return Array.from(bytes.slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
/** 같은 계정이 올린 같은 글인지 알아볼 표시 — 글을 되돌려 읽을 수 없고, 띄어쓰기 · 부호를 바꿔도 같다. 한 줄 소개가 짧으면 이름과 함께 본다 */
async function prints(owner: string, text: Pick<OpenRow, "name" | "line" | "learned">): Promise<string[]> {
  const line = bareText(text.line), learned = bareText(text.learned);
  const parts = [line.length >= 8 ? line : `${bareText(text.name)}|${line}`, ...(learned.length >= 20 ? [learned] : [])];
  return Promise.all(parts.map(async (part) => {
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`open-print|${owner}|${part}`)));
    return Array.from(bytes.slice(0, 12), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }));
}
/** 이 계정의 같은 글 — 지금 있는 글(가려진 것 먼저)이나 신고가 있던 채 내린 자리 */
async function twinOf(store: OpenStore, owner: string, rows: readonly OpenRow[], text: Pick<OpenRow, "name" | "line" | "learned">, self?: string): Promise<OpenRow["state"] | OpenClosed | null> {
  const mine = await prints(owner, text), same = (list: readonly string[]) => list.some((print) => mine.includes(print));
  for (const row of [...rows].sort((a, b) => Number(b.state === "held") - Number(a.state === "held"))) if (row.id !== self && same(await prints(owner, row))) return row.state;
  // 아직 있는 사업의 번호를 단 표시는 내리다 만 것 — 없는 것으로 본다
  return (await store.closed(owner)).find((item) => same(item.prints) && !rows.some((row) => row.id === item.id)) ?? null;
}
/** 겹치면 다시 읽고 다시 한다 — 신고 여럿이 한꺼번에 들어올 때 */
const TURNS = 8;
/** 운영자가 본 신고는 앞에 - 를 달아 세지 않는다(같은 계정이 다시 눌러도 늘지 않는다) */
const SEEN = "-";
const seenMarks = (marks: readonly string[]) => marks.map((mark) => (mark.startsWith(SEEN) ? mark : `${SEEN}${mark}`));
const freshCount = (marks: readonly string[]) => marks.filter((mark) => !mark.startsWith(SEEN)).length;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 고치거나 반영하면 목록 위로 — 하루 한 번까지(자꾸 고쳐 맨 위를 차지하지 못하게) */
const raised = (row: OpenRow, now: string) => (Date.parse(now) - Date.parse(row.updatedAt) >= DAY_MS ? now : row.updatedAt);
const inTable = <T extends string>(table: ReadonlyArray<{ id: T }>, value: unknown): value is T => table.some((item) => item.id === value);

async function ready(deps: OpenDeps): Promise<OpenStore | null> {
  return openBusinessesOn({ env: deps.env, previewCookie: await deps.previewCookie() }) ? deps.store() : null;
}

async function views(store: OpenStore, rows: readonly OpenRow[], all: readonly OpenRow[], owner: string | null): Promise<OpenBusinessView[]> {
  const used = rows.length ? await store.usedCounts(rows.map((row) => row.id)) : {};
  const started = new Map<string, number>();
  for (const row of all) if (row.from && row.state === "open") started.set(row.from, (started.get(row.from) ?? 0) + 1);
  return Promise.all(rows.map(async (row) => {
    const sample = sampleOf(row.from);
    const parent = sample || !row.from ? null : all.find((item) => item.id === row.from) ?? await store.get(row.from);
    return {
      id: row.id, name: row.name, category: row.category, stage: row.stage, region: row.region, line: row.line, costBand: row.costBand, learned: row.learned,
      from: sample ? { id: row.from!, name: sample.name } : parent && parent.state === "open" ? { id: parent.id, name: parent.name } : null,
      started: started.get(row.id) ?? 0, used: used[row.id] ?? 0, createdAt: row.createdAt, updatedAt: row.updatedAt, mine: owner !== null && row.owner === owner, held: row.state === "held",
    };
  }));
}

/** 목록 — 새로 올리거나 고친 것이 위. 신고로 가려진 내 사업은 나에게만, 맨 위에 */
export async function listOpen(identity: AgentIdentity | null, deps: OpenDeps): Promise<OpenResult<{ businesses: OpenBusinessView[]; signedIn: boolean }>> {
  const store = await ready(deps);
  if (!store) return closed();
  const owner = identity?.ownerHash ?? null;
  const all = await store.list(OPEN_LIMITS.list), held = owner ? (await store.ofOwner(owner)).filter((row) => row.state === "held") : [];
  return { status: 200, body: { businesses: await views(store, [...held, ...all.filter((row) => row.state === "open")], all, owner), signedIn: Boolean(identity) } };
}

export async function readOpen(identity: AgentIdentity | null, id: unknown, deps: OpenDeps): Promise<OpenResult<OpenDetailView>> {
  const store = await ready(deps);
  if (!store) return closed();
  const row = typeof id === "string" && OPEN_ID.test(id) ? await store.get(id) : null;
  const owner = identity?.ownerHash ?? null;
  const operator = identity !== null && deps.operator?.(identity) === true;
  if (!row || (row.state !== "open" && row.owner !== owner && !operator)) return fail(404, "OPEN_MISSING");
  const [business] = await views(store, [row], await store.list(OPEN_LIMITS.list), owner);
  const mine = row.owner === owner;
  const suggestions = (await store.suggestions(row.id, OPEN_LIMITS.suggestions))
    .filter((item) => (item.held ? operator : item.state !== "hidden" || mine || item.owner === owner))
    .map((item): OpenSuggestionView => ({ id: item.id, text: item.text, state: item.held ? "held" : item.state, at: item.createdAt, mine: item.owner === owner }));
  return { status: 200, body: { business: business!, suggestions, signedIn: Boolean(identity), operator } };
}

type Clean = Pick<OpenRow, "name" | "category" | "stage" | "region" | "line" | "costBand" | "learned">;
function clean(input: Record<string, unknown>): Clean | string {
  const name = openText(input.name, OPEN_LIMITS.name), line = openText(input.line, OPEN_LIMITS.line), learned = openText(input.learned ?? "", OPEN_LIMITS.learned);
  if (!name) return "OPEN_NAME";
  if (!inTable(SHOWCASE_CATEGORIES, input.category) || !inTable(SHOWCASE_STAGES, input.stage) || !(OPEN_REGIONS as readonly unknown[]).includes(input.region)) return "OPEN_PICK";
  if (!line) return "OPEN_LINE";
  if (learned === null) return "OPEN_TEXT";
  const problem = openTextProblem(name, line, learned);
  if (problem) return problem;
  return { name, line, learned, category: input.category, stage: input.stage, region: input.region as OpenRegion, costBand: inTable(SHOWCASE_COST_BANDS, input.costBand) ? input.costBand : null };
}

export async function writeOpen(identity: AgentIdentity | null, body: unknown, deps: OpenDeps): Promise<OpenResult<{ id: string }>> {
  const store = await ready(deps);
  if (!store) return closed();
  if (!identity) return fail(401, "OPEN_LOGIN");
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const owner = identity.ownerHash, now = (deps.now ?? (() => new Date()))().toISOString(), newId = deps.newId ?? newOpenId;

  if (input.op === "share") {
    const next = clean(input);
    if (typeof next === "string") return fail(400, next);
    if (input.agree !== true) return fail(400, "OPEN_AGREE");
    const rows = await store.ofOwner(owner), twin = await twinOf(store, owner, rows, next);
    if (typeof twin === "string") return fail(409, twin === "held" ? "OPEN_HELD" : "OPEN_SAME");
    if (twin?.state === "removed") return fail(409, "OPEN_REMOVED");
    if (rows.filter((row) => row.state === "open").length >= OPEN_LIMITS.perAccount) return fail(409, "OPEN_MANY");
    // 시작한 곳 — 표에 있는 예시이거나 지금 열려 있는 사업일 때만 적는다
    const from = typeof input.from === "string" ? input.from : null;
    const parent = from && OPEN_ID.test(from) ? await store.get(from) : null;
    if (!(await deps.admit("share", owner, OPEN_LIMITS.sharesPerDay))) return fail(429, "OPEN_DAILY");
    // 신고가 있던 글을 내렸다가 다시 올리면 그 번호 · 그 신고로 돌아간다(가려졌던 글은 가려진 채)
    const id = twin?.id ?? newId();
    const added = await store.add({ id, owner, ...next, from: sampleOf(from) || parent?.state === "open" ? from : null, state: twin?.state ?? "open", reporters: twin?.reporters ?? [], createdAt: now, updatedAt: now });
    if (!added) return fail(409, "OPEN_SAME");
    if (twin) await store.dropClosed(id);
    return { status: 200, body: { id } };
  }

  const row = typeof input.id === "string" && OPEN_ID.test(input.id) ? await store.get(input.id) : null;
  const operator = deps.operator?.(identity) === true;
  if (!row || (row.state !== "open" && row.owner !== owner && !operator)) return fail(404, "OPEN_MISSING");

  // 운영자 — 가려진 사업 · 고칠 점을 다시 보이게, 아니면 지운다
  if (input.op === "restore") {
    if (!operator) return fail(404, "OPEN_MISSING");
    if (input.suggestion === undefined) return (await store.change(row.id, { held: true }, { state: "open", reporters: seenMarks(row.reporters) })) ? { status: 200, body: { id: row.id } } : fail(404, "OPEN_MISSING");
    const item = typeof input.suggestion === "string" && OPEN_ID.test(input.suggestion) ? await store.suggestion(input.suggestion) : null;
    if (!item || item.businessId !== row.id || !(await store.changeSuggestion(item.id, { held: true }, { held: false, reporters: seenMarks(item.reporters) }))) return fail(404, "OPEN_MISSING");
    return { status: 200, body: { id: item.id } };
  }
  if (input.op === "close" && (row.owner === owner || (operator && row.state === "held"))) return closeOpen(store, row, row.owner !== owner, now);
  if (row.state !== "open") return fail(404, "OPEN_MISSING");

  if (input.op === "suggest") {
    // 내 사업에 스스로 적고 반영해 '반영한 제안' 수를 올리지 못하게
    if (row.owner === owner) return fail(403, "OPEN_OWN");
    const text = openText(input.text, OPEN_LIMITS.suggestion);
    if (!text) return fail(400, "OPEN_TEXT");
    const problem = openTextProblem(text);
    if (problem) return fail(400, problem);
    const twin = (await store.suggestionsBy(row.id, owner)).filter((item) => bareText(item.text) === bareText(text));
    if (twin.length) return fail(409, twin.some((item) => item.held) ? "OPEN_HELD" : "OPEN_SAME");
    if (!(await deps.admit("suggest", owner, OPEN_LIMITS.suggestionsPerDay))) return fail(429, "OPEN_DAILY");
    const id = newId();
    await store.addSuggestion({ id, businessId: row.id, owner, text, state: "new", held: false, reporters: [], createdAt: now });
    return { status: 200, body: { id } };
  }

  // 여기부터는 올린 사람만 — 남에게는 '없는 사업'과 같은 답
  if (row.owner !== owner) return fail(404, "OPEN_MISSING");
  if (input.op === "edit") {
    const next = clean(input);
    if (typeof next === "string") return fail(400, next);
    const twin = await twinOf(store, owner, await store.ofOwner(owner), next, row.id);
    if (twin) return fail(409, twin === "open" ? "OPEN_SAME" : twin === "held" ? "OPEN_HELD" : twin.state === "removed" ? "OPEN_REMOVED" : twin.state === "held" ? "OPEN_HELD" : "OPEN_AGAIN");
    if (!(await deps.admit("edit", owner, OPEN_LIMITS.editsPerDay))) return fail(429, "OPEN_DAILY");
    return (await store.change(row.id, { held: false }, { ...next, updatedAt: raised(row, now) })) ? { status: 200, body: { id: row.id } } : fail(404, "OPEN_MISSING");
  }
  if (input.op === "mark") {
    const item = typeof input.suggestion === "string" && OPEN_ID.test(input.suggestion) ? await store.suggestion(input.suggestion) : null;
    if (!item || item.businessId !== row.id || item.held) return fail(404, "OPEN_MISSING");
    if (input.state !== "new" && input.state !== "used" && input.state !== "hidden") return fail(400, "OPEN_TEXT");
    if (!(await deps.admit("mark", owner, OPEN_LIMITS.marksPerDay))) return fail(429, "OPEN_DAILY");
    if (!(await store.changeSuggestion(item.id, { held: false }, { state: input.state }))) return fail(404, "OPEN_MISSING");
    // 제안을 반영하면 사업도 '고친 것' — 목록에서 위로
    if (input.state === "used") await store.change(row.id, { held: false }, { updatedAt: raised(row, now) });
    return { status: 200, body: { id: item.id } };
  }
  return fail(400, "OPEN_TEXT");
}

/** 내리기 — 글은 지운다. 신고가 있었거나 운영팀이 지웠으면 같은 글을 알아볼 표시만 남긴다. 그 사이 신고가 더 들어왔으면 다시 읽고 내린다 */
async function closeOpen(store: OpenStore, first: OpenRow, byOperator: boolean, now: string): Promise<OpenResult<{ id: string }>> {
  let row: OpenRow | null = first;
  for (let turn = 0; row && turn < TURNS; turn++) {
    if (byOperator || row.reporters.length) await store.keepClosed({ id: row.id, owner: row.owner, prints: await prints(row.owner, row), state: byOperator ? "removed" : row.state, reporters: row.reporters, closedAt: now });
    if (await store.remove(row.id, { held: row.state === "held", reporters: row.reporters })) return { status: 200, body: { id: row.id } };
    row = await store.get(row.id);
  }
  return fail(404, "OPEN_MISSING");
}

/**
 * 신고(lib/reports/reports.ts 가 부른다) — 있는 글이면 이름을 돌려준다. 로그인한 계정의 신고만 세어 서로 다른 셋이면 내린다
 * (로그인 전 신고도 운영팀에 가지만 저절로 내리지는 않는다 — 한 사람이 여러 번 눌러 남의 글을 내리지 못하게).
 */
export async function reportOpen(kind: "business" | "suggestion", ref: unknown, reporter: string | null, deps: OpenDeps): Promise<{ label: string; held: boolean } | null> {
  const store = await ready(deps);
  if (!store || typeof ref !== "string" || !OPEN_ID.test(ref)) return null;
  const read = async () => {
    if (kind === "business") { const row = await store.get(ref); return row && { ...row, label: row.name, held: row.state === "held" }; }
    const row = await store.suggestion(ref); return row && { ...row, label: row.text };
  };
  let label: string | null = null;
  for (let turn = 0; turn < TURNS; turn++) {
    const row = await read();
    // 처음부터 없거나 가려진 글이면 없는 글, 세는 사이에 가려졌으면 받은 신고
    if (!row || row.held) return label === null ? null : { label, held: false };
    label = row.label;
    if (!reporter || row.owner === reporter) return { label, held: false };
    const mark = await reporterMark(row.id, reporter);
    if (row.reporters.includes(mark) || row.reporters.includes(`${SEEN}${mark}`)) return { label, held: false };
    const reporters = [...row.reporters, mark], held = freshCount(reporters) >= OPEN_LIMITS.holdAfterReports, when = { held: false, reporters: row.reporters };
    const done = kind === "business" ? await store.change(row.id, when, { reporters, ...(held ? { state: "held" as const } : {}) }) : await store.changeSuggestion(row.id, when, { reporters, ...(held ? { held } : {}) });
    if (done) return { label, held };
  }
  return label === null ? null : { label, held: false };
}
