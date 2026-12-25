import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { AgentIdentity } from "../lib/agent/remote/service";
import { PEOPLE_AGENT_CHAT_ENV, PEOPLE_FRIENDS_ENV, type FriendView } from "../lib/people/friends-config";
import { actOnFriend, listFriends, makeInvite, memoryLinkStore, readInvite, sendRequest, type FriendsDeps, type LinkStore } from "../lib/people/friends";
import { peerAgentHandler } from "../lib/people/peer-agent";
import { businessMarkdown, catalogBusinesses } from "../lib/open/catalog";
import { listOpen, reportOpen, writeOpen, type OpenDeps } from "../lib/open/open-businesses";
import { memoryOpenStore } from "../lib/open/open-store";
import { CONTENT_REPORTS_ENV, REPORT_LIMITS, REPORT_REASONS, REPORT_TARGETS } from "../lib/reports/report-config";
import { adminReportView, memoryReportStore, submitReport, type ReportDeps, type ReportRow, type ReportStore } from "../lib/reports/reports";
import { USER_CONTENT_FIND, USER_CONTENT_ROOTS, USER_CONTENT_SURFACES, type UserContentSurface } from "../lib/reports/surfaces";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";

/*
 * 신고 · 차단 — 스토어 심사 규칙 "다른 계정(사람)의 내용이 보이는 면마다 [신고]와 [막기] 진입점이 있다"를 표(lib/reports/surfaces.ts) 한 곳에서 읽어 PR 마다.
 *   가) 표 — entry 가 있는 줄은 그 파일에 신고 · 막기 표시가 둘 다 · 없는 줄은 까닭 + 지킴(아래 guard 가 실제로 본다) · 적힌 파일이 모두 있다
 *   나) 빠진 면 없음 — 다른 계정의 내용을 그리는 글자(USER_CONTENT_FIND)가 든 화면 · 길 파일은 모두 표에 있다(새 면이 생기면 빨강)
 *   다) 지킴 — 카드 그림은 공개 홈페이지와 같은 문 · 친구의 AI 대화는 아직 501 · 사업 구경은 내장 예시뿐 · 손님 문의는 계정 없는 방문자
 *   라) 신고 접수(메모리 저장소 · 가짜 계정) — 친구 · 받은 요청 · 초대 링크 신고는 그 사람을 막는다 · 홈페이지는 로그인 전에도 · 까닭 3~5개 · 메모 500자 · 하루 한도
 *   마) 표가 없어도 — 스위치 꺼짐 · 표 없음(저장 실패)이어도 200 + 서버 기록 + 운영 알림 · 막기는 그대로
 *   바) 계정 값 — 화면에 가는 답 · 운영 알림 메일에 상대 계정 해시가 없다 · 운영자 화면에는 짧게만
 *   사) 운영 DB — 새 표 하나(기존 표 안 바꿈) · 서비스 열쇠만 · 준비 표는 스위치를 켠 경우만 · 탈퇴하면 신고한 계정 표시를 지운다 · 운영자 화면은 관리자 로그인
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 3).join(" / ") : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const NOW = new Date("2026-12-08T01:00:00.000Z");
const SECRET = "people-v1|test-only-secret";
const who = (n: string): AgentIdentity => ({ userId: `u-${n}`, email: `${n}@example.com`, ownerHash: `owner-hash-${n}` });
const A = who("a"), B = who("b");

function friendDeps(store: LinkStore, env: Record<string, string> = { [PEOPLE_FRIENDS_ENV]: "1" }): FriendsDeps {
  return { env, synthetic: () => false, previewCookie: async () => false, store: () => store, secret: () => SECRET, admitRequest: async () => true, now: () => NOW };
}
type Sent = { subject: string; lines: string[] };
function reportDeps(patch: Partial<ReportDeps> & { links?: LinkStore } = {}) {
  const links = patch.links ?? memoryLinkStore();
  const reports = memoryReportStore();
  const sent: Sent[] = [], logs: string[] = [];
  let id = 0;
  const deps: ReportDeps = {
    friends: friendDeps(links),
    store: () => reports,
    homepage: async (slug) => (slug === "bakery-1" ? { label: "아침 빵집" } : null),
    admit: async () => true,
    notify: async (subject, lines) => { sent.push({ subject, lines }); },
    log: (line) => { logs.push(line); },
    now: () => NOW,
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
    ...patch,
  };
  return { deps, links, reports, sent, logs };
}
async function befriend(d: FriendsDeps): Promise<{ aLink: string; bLink: string }> {
  const made = await makeInvite(B, { name: "비" }, d);
  const token = new URL((made.body as { href: string }).href, "https://x").searchParams.get("invite")!;
  await sendRequest(A, { invite: token, name: "에이" }, d);
  const bRows = (await listFriends(B, d)).body as { friends: FriendView[] };
  await actOnFriend(B, { action: "accept", link: bRows.friends[0].link }, d);
  const aRows = (await listFriends(A, d)).body as { friends: FriendView[] };
  return { aLink: aRows.friends[0].link, bLink: bRows.friends[0].link };
}
const all = async (store: ReportStore) => store.list(100);

/* ── 가) · 나) 표 ── */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    const path = `${dir}/${name}`;
    if (statSync(join(ROOT, path)).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}
/** 다른 계정의 내용을 그리는데 표에 없는 파일 */
function unlistedSurfaceFiles(files: ReadonlyArray<{ path: string; source: string }>, surfaces: ReadonlyArray<UserContentSurface>): string[] {
  const listed = new Set(surfaces.flatMap((row) => row.files));
  return files.filter((file) => USER_CONTENT_FIND.some((find) => find.pattern.test(code(file.source))) && !listed.has(file.path)).map((file) => file.path);
}
/** entry 줄의 빠진 표시 */
function missingEntries(surfaces: ReadonlyArray<UserContentSurface>, source: (path: string) => string): string[] {
  const out: string[] = [];
  for (const row of surfaces) {
    if (!row.entry) continue;
    const text = source(row.entry);
    if (!text.includes(`data-report-entry="${row.id}"`)) out.push(`${row.id}: 신고 진입점(data-report-entry="${row.id}")이 ${row.entry} 에 없어요`);
    const blockHere = text.includes(`data-block-entry="${row.id}"`), blockInForm = /<ReportForm\b/.test(text);
    if (!blockHere && !blockInForm) out.push(`${row.id}: 막기 진입점(data-block-entry="${row.id}" 또는 신고 칸의 [신고 없이 막기])이 ${row.entry} 에 없어요`);
  }
  return out;
}

const GUARDS: Record<string, () => Promise<void> | void> = {
  "share-card-is-homepage": () => {
    const route = code(read("app/api/public/share-card/[slug]/route.ts"));
    assert.match(route, /getPublishedLandingBySlug\(slug\)/, "카드 그림은 공개 홈페이지와 같은 문(공개 중인 홈페이지만)을 지나야 한다");
    assert.match(read("app/launch/[slug]/page.tsx"), /PublicLandingClient/, "카드를 누르면 열리는 홈페이지에 신고 칸이 있어야 한다");
  },
  "peer-agent-chat-closed": async () => {
    const d = friendDeps(memoryLinkStore(), { [PEOPLE_FRIENDS_ENV]: "1", [PEOPLE_AGENT_CHAT_ENV]: "1" });
    const { aLink } = await befriend(d);
    assert.equal((await peerAgentHandler(A, { link: aLink, text: "안녕" }, d)).status, 501, "친구의 AI 대화가 열렸다 — surfaces.ts 의 peer-agent-chat 줄에 entry(신고 · 막기)를 달아야 한다");
    assert.doesNotMatch(code(read("lib/people/peer-agent.ts")), /from "\.\.\/llm/, "친구의 AI 대화가 AI 를 부른다 — 오가는 글이 생겼으니 신고 · 막기를 단다");
  },
  "showcase-builtin-only": () => {
    const store = code(read("lib/explore/showcase-store.ts"));
    assert.doesNotMatch(store, /fetch\(|getServerSupabase|supabase|\/api\//, "사업 구경이 서버 · DB 에서 읽는다 — 다른 계정의 사업이 실리면 surfaces.ts 의 showcase 줄에 entry 를 단다");
    // 2026-12-08: 운영자가 만든 예시임을 밝히는 글로 바꿨다 — '예시로 만든 사업이에요'는 그대로 들어 있다(다른 계정 사업이 아니다)
    assert.match(read("lib/explore/showcase-data.ts"), /SHOWCASE_EXAMPLE_LABEL = "오늘창업이 예시로 만든 사업이에요"/);
  },
  "open-data-links-to-page": async () => {
    const store = memoryOpenStore(), deps: OpenDeps = { env: { OPEN_BUSINESSES_ENABLED: "1" }, previewCookie: async () => false, store: () => store, admit: async () => true };
    const made = await writeOpen(A, { op: "share", name: "반찬", category: "food", stage: "open", region: "부산", line: "반찬을 배달해요", agree: true }, deps);
    const id = (made.body as { id: string }).id, now = async () => { const body = (await listOpen(null, deps)).body; assert.ok("businesses" in body); return catalogBusinesses(body.businesses).find((item) => item.id === id); };
    assert.ok(businessMarkdown((await now())!).includes(`https://oneulstart.com/plan/explore/open/${id}`), "글에 신고할 수 있는 화면 주소가 없다");
    for (const reporter of ["r1", "r2", "r3"]) await reportOpen("business", id, reporter, deps);
    assert.equal(await now(), undefined, "신고로 내려간 사업이 열린 자료에 남았다");
  },
  "inquiries-visitor-only": () => {
    const route = code(read("app/api/public/landing/[slug]/lead/route.ts"));
    assert.doesNotMatch(route, /agentIdentity|getAuthenticatedUser|ownerHash/, "문의에 계정이 붙었다 — 계정끼리의 글이면 신고 · 막기를 단다");
  },
};

(async () => {
await rule("가1) 표 — 줄마다 이름 · 설명 · 파일이 있고, 이름이 겹치지 않고, 적힌 파일이 모두 있다", () => {
  const ids = USER_CONTENT_SURFACES.map((row) => row.id);
  assert.equal(new Set(ids).size, ids.length, "이름이 겹친다");
  for (const row of USER_CONTENT_SURFACES) {
    assert.ok(row.what && row.files.length, `${row.id}: 설명 · 파일이 비었다`);
    for (const file of [...row.files, ...(row.entry ? [row.entry] : [])]) assert.ok(existsSync(join(ROOT, file)), `${row.id}: 없는 파일 ${file}`);
    if (row.entry) assert.ok(row.files.includes(row.entry), `${row.id}: entry 파일이 files 에 없다`);
  }
});
await rule("가2) entry 가 있는 줄 — 그 파일에 [신고]와 [막기](또는 숨기기) 진입점이 둘 다", () => {
  assert.deepEqual(missingEntries(USER_CONTENT_SURFACES, read), []);
  const form = read("app/plan/people/ReportForm.tsx");
  assert.match(form, /data-block-entry=\{surface\}/, "신고 칸에 [신고 없이 막기]가 없다");
  assert.match(form, /fetch\("\/api\/reports"/, "신고 칸이 신고 길을 부르지 않는다");
  // 스스로 시험 — 표시를 지우면 잡는다
  const stripped = (path: string) => read(path).replace(/data-report-entry="friend-invite"/g, "");
  assert.ok(missingEntries(USER_CONTENT_SURFACES, stripped).some((line) => line.startsWith("friend-invite")), "신고 표시가 없어도 잡지 못했다");
});
await rule("가3) entry 가 없는 줄 — 까닭 한 줄과 지킴이 있고, 지킴이 지금도 맞다", async () => {
  for (const row of USER_CONTENT_SURFACES.filter((item) => !item.entry)) {
    assert.ok(row.why && row.why.length > 10, `${row.id}: 까닭이 없다`);
    assert.ok(row.guard && GUARDS[row.guard], `${row.id}: 지킴(guard)이 시험에 없다`);
    await GUARDS[row.guard!]();
  }
  assert.ok(USER_CONTENT_SURFACES.filter((row) => row.source === "account" && !row.entry).every((row) => row.id === "share-card" || row.id === "open-data"), "다른 계정이 만든 내용인데 진입점이 없는 면은 카드 그림(홈페이지로 이어짐)과 열린 자료(글 파일 — 신고할 수 있는 화면 주소를 싣는다)뿐이어야 한다");
});
await rule("나) 빠진 면 없음 — 다른 계정의 내용을 그리는 화면 · 길 파일은 모두 표에 있다", () => {
  const files = USER_CONTENT_ROOTS.flatMap((dir) => walk(dir)).map((path) => ({ path, source: read(path) }));
  assert.deepEqual(unlistedSurfaceFiles(files, USER_CONTENT_SURFACES), [], "새 면 — lib/reports/surfaces.ts 에 줄을 더하고 신고 · 막기를 단다");
  // 스스로 시험 — 표에 없는 새 화면을 잡는다
  assert.deepEqual(unlistedSurfaceFiles([{ path: "app/new/Chat.tsx", source: "type X = FriendView;" }], USER_CONTENT_SURFACES), ["app/new/Chat.tsx"]);
});

/* ── 라) 접수 ── */
await rule("라1) 까닭은 3~5개 · 대상은 다섯 가지 · 메모는 500자까지", async () => {
  assert.ok(REPORT_REASONS.length >= 3 && REPORT_REASONS.length <= 5);
  assert.deepEqual([...REPORT_TARGETS], ["friend", "invite", "homepage", "business", "suggestion"]);
  const { deps } = reportDeps();
  assert.equal((await submitReport(null, { target: "homepage", ref: "bakery-1", reason: "nope" }, deps, "ip")).status, 400);
  assert.equal((await submitReport(null, { target: "homepage", ref: "bakery-1", reason: "spam", memo: "가".repeat(REPORT_LIMITS.memoMax + 1) }, deps, "ip")).status, 400);
  assert.equal((await submitReport(null, { target: "people", ref: "x", reason: "spam" }, deps, "ip")).status, 400);
  assert.equal((await submitReport(null, { target: "homepage", ref: "../etc", reason: "spam" }, deps, "ip")).status, 404);
  assert.equal((await submitReport(null, { target: "homepage", ref: "nobody", reason: "spam" }, deps, "ip")).status, 404, "공개 중이 아닌 홈페이지");
});
await rule("라2) 친구 신고 — 저장 · 운영 알림 · 그 사람을 막는다(상대 쪽 줄이 사라지고 상대는 다시 요청 못 함)", async () => {
  const { deps, links, reports, sent } = reportDeps();
  const { aLink } = await befriend(deps.friends);
  const result = await submitReport(A, { target: "friend", ref: aLink, reason: "abuse", memo: "  욕을 했어요 " }, deps, "ip");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, blocked: true });
  assert.equal((await links.get(A.ownerHash, B.ownerHash))?.state, "blocked");
  assert.equal(await links.get(B.ownerHash, A.ownerHash), null, "상대 쪽 줄이 남았다");
  const [row] = await all(reports);
  assert.equal(row.target, "friend"); assert.equal(row.targetRef, B.ownerHash); assert.equal(row.targetLabel, "비"); assert.equal(row.memo, "욕을 했어요"); assert.equal(row.reporter, A.ownerHash);
  assert.equal(sent.length, 1);
  const invite = await makeInvite(A, { name: "에이" }, deps.friends);
  const token = new URL((invite.body as { href: string }).href, "https://x").searchParams.get("invite")!;
  assert.equal((await readInvite(B, token, deps.friends)).status, 403, "막힌 사람이 다시 요청할 수 있다");
});
await rule("라3) 받은 요청 신고 — 수락 전에도 신고하면 막힌다", async () => {
  const { deps, links } = reportDeps();
  const made = await makeInvite(A, { name: "에이" }, deps.friends);
  const token = new URL((made.body as { href: string }).href, "https://x").searchParams.get("invite")!;
  await sendRequest(B, { invite: token, name: "스팸 가게" }, deps.friends);
  const rows = (await listFriends(A, deps.friends)).body as { friends: FriendView[] };
  assert.equal(rows.friends[0].state, "received");
  assert.equal((await submitReport(A, { target: "friend", ref: rows.friends[0].link, reason: "spam" }, deps, "ip")).status, 200);
  assert.equal((await links.get(A.ownerHash, B.ownerHash))?.state, "blocked");
  assert.equal(await links.get(B.ownerHash, A.ownerHash), null);
});
await rule("라4) 초대 링크 신고 — 링크를 보낸 사람을 막는다 · 내 링크 · 지어낸 링크는 안 된다 · 로그인 필요", async () => {
  const { deps, links, reports } = reportDeps();
  const made = await makeInvite(B, { name: "사칭 가게" }, deps.friends);
  const token = new URL((made.body as { href: string }).href, "https://x").searchParams.get("invite")!;
  assert.equal((await submitReport(null, { target: "invite", ref: token, reason: "fraud" }, deps, "ip")).status, 401);
  assert.equal((await submitReport(B, { target: "invite", ref: token, reason: "fraud" }, deps, "ip")).status, 404, "내 링크");
  assert.equal((await submitReport(A, { target: "invite", ref: "x".repeat(40), reason: "fraud" }, deps, "ip")).status, 404);
  assert.equal((await submitReport(A, { target: "invite", ref: token, reason: "fraud" }, deps, "ip")).status, 200);
  assert.equal((await links.get(A.ownerHash, B.ownerHash))?.state, "blocked");
  assert.equal((await all(reports))[0].targetLabel, "사칭 가게");
  assert.equal((await readInvite(A, token, deps.friends)).status, 403, "막은 뒤에도 링크 화면이 열린다");
});
await rule("라5) 공개 홈페이지 신고 — 로그인 전 손님도 · 친구 기능이 꺼져 있어도 · 사람 신고는 친구 기능이 꺼지면 없는 길", async () => {
  const { deps, reports } = reportDeps();
  const off = { ...deps, friends: friendDeps(memoryLinkStore(), {}) };
  assert.equal((await submitReport(null, { target: "homepage", ref: "bakery-1", reason: "sexual" }, off, "ip")).status, 200);
  const [row] = await all(reports);
  assert.equal(row.reporter, null); assert.equal(row.targetRef, "bakery-1"); assert.equal(row.targetLabel, "아침 빵집");
  assert.equal((await submitReport(A, { target: "friend", ref: "l_xxxxxxxxxxxxxxxxxxxxxx", reason: "spam" }, off, "ip")).status, 404);
});
await rule("라5-2) 사람들 사업 · 고칠 점 신고 — 로그인 전에도 접수 · 없는 글은 404 · 서로 다른 계정 셋이면 내려가고 운영 알림이 그렇게 말한다", async () => {
  const store = memoryOpenStore(), open: OpenDeps = { env: { OPEN_BUSINESSES_ENABLED: "1" }, previewCookie: async () => false, store: () => store, admit: async () => true };
  const { deps, sent } = reportDeps(); const with_ = { ...deps, open, admit: async () => true };
  const id = ((await writeOpen(A, { op: "share", name: "반찬", category: "food", stage: "open", region: "부산", line: "반찬을 배달해요", agree: true }, open)).body as { id: string }).id;
  assert.equal((await submitReport(null, { target: "business", ref: "abcabcabca", reason: "spam" }, with_, "ip")).status, 404);
  assert.equal((await submitReport(null, { target: "business", ref: id, reason: "spam" }, deps, "ip")).status, 404, "기능이 꺼져 있으면 받지 않는다");
  for (const reporter of [null, null, null, null]) assert.equal((await submitReport(reporter, { target: "business", ref: id, reason: "spam" }, with_, "ip")).status, 200);
  assert.equal((await store.get(id))!.state, "open", "로그인 전 신고로 내려갔다");
  for (const name of ["c1", "c2", "c3"]) assert.equal((await submitReport({ ...A, ownerHash: `hash-${name}` }, { target: "business", ref: id, reason: "spam" }, with_, name)).status, 200);
  assert.equal((await store.get(id))!.state, "held"); assert.match(JSON.stringify(sent.at(-1)), /이 글을 내렸어요/);
});
await rule("라6) 하루 한도 — 넘으면 429, 막기 · 저장 없음", async () => {
  const { deps, reports } = reportDeps({ admit: async () => false });
  assert.equal((await submitReport(null, { target: "homepage", ref: "bakery-1", reason: "spam" }, deps, "ip")).status, 429);
  assert.equal((await all(reports)).length, 0);
});

/* ── 마) 표가 없어도 ── */
await rule("마) 스위치 꺼짐 · 표 없음이어도 신고는 접수 — 서버 기록 + 운영 알림, 막기는 그대로", async () => {
  const off = reportDeps({ store: () => null });
  const { aLink } = await befriend(off.deps.friends);
  assert.equal((await submitReport(A, { target: "friend", ref: aLink, reason: "abuse" }, off.deps, "ip")).status, 200);
  assert.equal((await off.links.get(A.ownerHash, B.ownerHash))?.state, "blocked");
  assert.equal(off.logs.length, 1); assert.equal(off.sent.length, 1);
  assert.match(off.sent[0].lines.join("\n"), /메일 · 서버 기록으로만/);
  const broken: ReportStore = { insert: async () => { throw Object.assign(new Error("relation does not exist"), { code: "42P01" }); }, list: async () => [], mark: async () => null };
  const missing = reportDeps({ store: () => broken });
  assert.equal((await submitReport(null, { target: "homepage", ref: "bakery-1", reason: "spam" }, missing.deps, "ip")).status, 200);
  assert.equal(missing.logs.length, 2, "저장 실패 + 신고 한 줄");
  assert.equal(missing.sent.length, 1);
  const noMail = reportDeps({ notify: async () => { throw new Error("mail down"); } });
  assert.equal((await submitReport(null, { target: "homepage", ref: "bakery-1", reason: "spam" }, noMail.deps, "ip")).status, 200, "메일이 실패해도 신고는 접수");
});

/* ── 바) 계정 값 ── */
await rule("바) 화면에 가는 답 · 운영 알림에는 상대 계정 해시가 없다 · 운영자 화면은 짧게", async () => {
  const { deps, reports, sent } = reportDeps();
  const { aLink } = await befriend(deps.friends);
  const result = await submitReport(A, { target: "friend", ref: aLink, reason: "abuse" }, deps, "ip");
  assert.doesNotMatch(JSON.stringify(result.body), /owner-hash/);
  assert.doesNotMatch(JSON.stringify(sent), /owner-hash/);
  const view = adminReportView((await all(reports))[0] as ReportRow);
  assert.doesNotMatch(JSON.stringify(view), /owner-hash-a/, "신고한 계정 해시가 운영자 화면에 간다");
  assert.ok(view.targetRef.length <= 9, "상대 계정 해시가 통째로 간다");
  const route = code(read("app/api/people/friends/route.ts"));
  assert.match(route, /blockInviteView/); assert.match(route, /body: \{ state: result\.body\.state \}/, "초대 링크 막기 답에 상대 값이 실린다");
});

/* ── 사) 운영 DB · 운영자 ── */
await rule("사) 새 표 하나 · 서비스 열쇠만 · 준비 표는 스위치를 켠 경우만 · 탈퇴 · 운영자 화면은 관리자 로그인", () => {
  const sql = read("supabase/migrations/20261210100000_content_reports.sql");
  assert.match(sql, /create table if not exists public\.content_reports/);
  assert.doesNotMatch(sql.replace(/content_reports/g, ""), /alter table public\.\w+|drop /i, "다른 표를 바꾼다");
  assert.match(sql, /enable row level security/); assert.match(sql, /revoke all on public\.content_reports from public, anon, authenticated/);
  const check = MIGRATION_CHECKS.find((row) => row.file === "20261210100000_content_reports.sql");
  assert.deepEqual(check?.tables, ["content_reports"]); assert.equal(check?.onlyWhen?.env, CONTENT_REPORTS_ENV);
  assert.match(read("lib/account-delete.ts"), /from\("content_reports"\)\.update\(\{ reporter_hash: null \}\)/);
  assert.match(read("app/api/admin/reports/route.ts"), /hasAdminSession\("support"\)/);
  assert.match(read("app/admin/AdminNav.tsx"), /href: "\/admin\/reports"/);
  for (const path of ["lib/reports/reports.ts", "lib/reports/reports-server.ts", "app/api/reports/route.ts"]) assert.doesNotMatch(code(read(path)), /from "[./]*llm/, `${path} 가 AI 를 부른다`);
});

if (failures.length) { console.log(`\nuser-content-report: ${failures.length} FAIL`); process.exitCode = 1; }
else console.log("user-content-report: ok");
})();
