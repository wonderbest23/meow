import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LandingDraft, LandingSiteRecord } from "../lib/landing/domain";
import type { TalkStore } from "../lib/cs-talktalk/store";

/*
 * 규칙: 네이버 톡톡 문의 받기(lib/cs-talktalk) — 2026-12-20 사장님 "응 전부 니추천대로할게"(홈페이지 문의 → 네이버 톡톡 → 카카오 채널 → 인스타 순서의 둘째).
 * 톡톡 손님 말이 '손님 문의'에 모이고, 사장님이 열면 홈페이지 AI 답 초안과 같은 엔진이 초안을 쓰고, 사장님이 [톡톡으로 보내기]를 누를 때만 나간다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 꺼짐 — 스위치가 꺼지면 받는 길 · 사장님 길 · 목록 모두 없던 것과 같다(404 · 빈 목록). 보관 정리만은 스위치와 상관없이 기한대로 지운다
 *   2) 받는 길 — 나이(만 14세 미만) · 안내 한 번 · 상담사가 잡은 대화(standby) · 'AI 빼고' · 상담사 답(echo sourceId 1) · 우리 말의 echo 는 다시 적지 않음 ·
 *      모르는 일 · 이상한 사용자 값 · 1분 한도 · 손님 말에 혼자 답하지 않음
 *   3) 열쇠 — 받는 주소 열쇠는 해시와 봉인 사본만 · 보내기 키는 봉인만 · 화면 · 답 · 기록(로그)에 열쇠 · 키 · 사용자 값 · 손님 글이 없다 · 로그인한 계정만 연결
 *   4) 남의 것 — 남의 홈페이지 · 남의 대화는 없는 것과 같다
 *   5) 보내기 — 결과 번호(00 · 01 · 02 · 401 · 그 밖) · 시간 넘음은 '갔는지 모름' · 머리말에만 키 · 다른 주소로 안 넘어감 · 키가 틀리면 다시 넣기 전까지 안 보냄
 *   6) 초안 — AI 꺼짐 · 거절 · 만 14세 미만 · 안내 전 · 글 없는 메시지(사진 · 스티커) · 민감 · 이번 차례의 안내 뒤 글만 AI 에 · 번호는 가림 ·
 *      새 말이 오면 새 차례(다시 쓰기 수 · 부른 수 새로) · 한 차례에 부르는 수 한도(쓰다 끊긴 것 포함) · 다시 쓰기 3번
 *   7) 말 — 손님 · 사장님이 읽는 말에 기술 말이 없다(파트너센터 메뉴 이름만 그대로) · 안내에 28조의8 ② 다섯 가지 · 길에는 한국어를 직접 쓰지 않는다
 *   8) 가져오기 그래프 — 받는 길 · 연결 길 · 목록은 AI 코드를 가져오지 않는다 · AI 는 대화 길의 POST 하나(동의 문)
 *   9) 표 — 스위치(owner · 운영 꺼짐) · DB 점검 · 미리보기 켬 · 마이그레이션(RLS · cascade) · 보관 정리(홈페이지 문의와 같은 기간) · 길의 머리말
 *   10~17) 독립 대조 지적(PR #965) — 거절 말 표 × 조사 · 띄어쓰기 · 'ai' 앞 영문자 · 확인 한 번 / 보내기 겹침 · 같은 누름 · 보낸 뒤 기록 실패 · 알림 · 갔는지 모름 /
 *      echo 맞추기(먼저 도착 · 1,000자 · 빈 줄) / standby / 안심번호 표시 줄 / 받는 길 404 · 413 순서와 바이트 / 보관(스위치 무관 · open 이 기한을 밀지 않음 · 말 없는 대화 30일) / 답 글 칸 · 단계 번호
 *   18~27) 독립 대조 2차 지적 — [AI 빼고] 단추 먼저 · 표로 만든 거절 문법(곱한 칸 · 안내가 쓴 동사 · 대조가 준 말 · 홀로 말 · 사람 찾기) · 거절 아님(물음 · 조건 · 두 번 부정 · 기간) /
 *      안내 · 확인 한 번(경합) · 거절은 말보다 먼저 · 한계(대조 7: 안내가 실제로 보였는지 모름) / 초안 저장 전 다시 봄 · standby / echo 가 확인한 줄 · '보냈어요'는 보냈을 때만 · 겹침 번호 /
 *      보낸 뒤일 수 있는 실패는 갔는지 모름 / echo 로 답한 때 · 한 줄에 echo 하나 / 말 단위 보관 · 목록에 뜸 / 안내 4번 줄 말투
 *   39~41) 독립 대조 5차 — 홀로 쓴 거절의 낱말은 통째로(표 낱말 + 풀이말 끝만) · 글 전체가 거절 / 신호 어간의 줄어든 지난 꼴('뺐 · 껐') /
 *      거절 · 만 14세 미만이 되면 쓴 초안을 비운다(메모리 · DB 저장 둘 다)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 4).join(" | ") : String(error)}`); }
}
const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/* ---------- 가져오기 그래프(scripts/ai-transfer-consent.test.ts 와 같은 읽기) ---------- */
const SINK = /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com/;
function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? path.join(ROOT, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const ext of ["", ".ts", ".tsx", ".mts", "/index.ts", "/index.tsx"]) { const file = base + ext; if (existsSync(file) && statSync(file).isFile()) return file; }
  return null;
}
function closure(entry: string): Set<string> {
  const start = path.join(ROOT, entry), seen = new Set([start]), stack = [start];
  while (stack.length) {
    const file = stack.pop()!;
    for (const match of readFileSync(file, "utf8").matchAll(/(?:import|export)\s+(type\s+)?[^'"]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|(?:^|[;\n])\s*import\s+["']([^"']+)["']/g)) {
      if (match[1]) continue;
      const next = resolveImport(file, match[2] ?? match[3] ?? match[4]);
      if (next && !seen.has(next)) { seen.add(next); stack.push(next); }
    }
  }
  return seen;
}
const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join("/");

async function main() {
  process.env.CS_TALKTALK_ENABLED = "";
  process.env.CS_REPLY_ENABLED = "";
  const events = await import("../lib/cs-talktalk/events");
  const inbound = await import("../lib/cs-talktalk/inbound");
  const server = await import("../lib/cs-talktalk/server");
  const draftModule = await import("../lib/cs-talktalk/draft");
  const sendModule = await import("../lib/cs-talktalk/send");
  const copy = await import("../lib/cs-talktalk/copy");
  const talkConfig = await import("../lib/cs-talktalk/config");
  const retention = await import("../lib/cs-talktalk/retention");
  const { talkNoticeText, talkRetentionDays } = await import("../lib/cs-talktalk/notice");
  const { memoryTalkStore, databaseTalkStore } = await import("../lib/cs-talktalk/store");
  const { memoryReplyStore } = await import("../lib/cs-reply/store");
  const replyConfig = await import("../lib/cs-reply/config");
  const { ephemeralKeyRing } = await import("../lib/agent/vault-sealed/crypto");
  const { memoryDailyUsageStore } = await import("../lib/daily-usage");
  const { createLandingDraft } = await import("../lib/landing/domain");
  const { CUSTOMER_BANNED } = await import("../lib/talk/customer-words");
  const { AI_TRANSFER_RECIPIENTS, defaultPlatformLegalSettings } = await import("../lib/platform-legal/domain");
  const { LEAD_RETENTION_AFTER_HANDLED_DAYS, LEAD_RETENTION_UNHANDLED_DAYS } = await import("../lib/landing/lead-retention");

  /* ---------- 장면: 동네 빵집 홈페이지(공개한 판) + 톡톡 연결 ---------- */
  const base = createLandingDraft({ title: "달빛 베이커리", oneLiner: "", customer: "", model: "" });
  const published = { ...base, businessName: "달빛 베이커리", headline: "매일 아침 굽는 동네 빵집", businessPhone: "02-123-4567", openHours: "매일 08:00-20:00", priceLabel: "홀케이크 32,000원부터" } as LandingDraft;
  const NOW = Date.parse("2026-12-20T03:00:00Z");
  const ORIGIN = "https://oneulstart.com";
  const PROJECT = "project-1", OWNER = "owner-hash", KEY = "ct_SendKey_0123456789abcdefXYZ";
  const ENV = { CS_TALKTALK_ENABLED: "1", CS_REPLY_ENABLED: "1" };
  const GOOD = { draft: "안녕하세요, 달빛 베이커리입니다. 문의 주셔서 고맙습니다. 확인해서 바로 안내해 드릴게요.", need: "none", reasons: [], unknown: [] };
  const siteOf = (id: string, projectId: string): LandingSiteRecord => ({
    id, projectId, slug: `dalbit-${id}`, status: "published", draft: published, publishedVersion: 1,
    versions: [{ id: "v1", version: 1, config: published, createdAt: new Date(NOW).toISOString(), publishedAt: new Date(NOW).toISOString() }],
    customDomain: null, createdAt: new Date(NOW).toISOString(), updatedAt: new Date(NOW).toISOString(), metrics: { pageViews: 0, ctaClicks: 0, leads: 0, conversionRate: 0 },
  } as LandingSiteRecord);

  type SendOutcome = Awaited<ReturnType<typeof sendModule.sendTalkText>>;
  async function makeWorld(options: { aiOn?: boolean; env?: Record<string, string | undefined>; wrap?: (store: TalkStore) => TalkStore } = {}) {
    const env = options.env ?? ENV;
    const store = memoryTalkStore();
    /** 길 · 받는 쪽이 쓰는 저장(시험이 실패를 끼워 넣을 수 있다) — 시험이 읽는 것은 늘 store(메모리 그대로) */
    const used: TalkStore = options.wrap ? options.wrap(store) : store;
    const replyStore = memoryReplyStore();
    const ring = await ephemeralKeyRing();
    const sites = new Map([["site-1", siteOf("site-1", PROJECT)], ["site-2", siteOf("site-2", "project-2")]]);
    const owners = new Map([[PROJECT, OWNER], ["project-2", "other-owner"]]);
    const clock = { at: NOW };
    const sent: Array<{ key: string; user: string; text: string; notify?: boolean }> = [];
    /** 보내기 API 가 답하기 전에 끼워 넣을 일(예: echo 가 먼저 도착) */
    const hooks: { onSend?: (input: { key: string; user: string; text: string }) => Promise<void> } = {};
    const outcomes: SendOutcome[] = [];
    const calls: Array<{ system: string; user: string }> = [];
    let answer: (n: number) => Record<string, unknown> | null = () => GOOD;
    const deps = {
      env, now: () => clock.at, store: used, replyStore,
      site: async (projectId: string, ownerHash: string) => (owners.get(projectId) === ownerHash ? [...sites.values()].find((site) => site.projectId === projectId) ?? null : null),
      sites: async (ownerHash: string) => [...sites.values()].filter((site) => owners.get(site.projectId) === ownerHash).map((site) => ({ siteId: site.id, projectId: site.projectId, planId: `plan-${site.id}`, projectTitle: "달빛", businessName: "달빛 베이커리" })),
      ring: async () => ring,
      send: async (input: { key: string; user: string; text: string; notify?: boolean }) => { sent.push(input); if (hooks.onSend) await hooks.onSend(input); return outcomes.shift() ?? { ok: true as const }; },
    };
    const draftDeps = { ...deps, usage: memoryDailyUsageStore(), tree: async () => null, complete: async (input: { system: string; user: string }) => { calls.push(input); return answer(calls.length); } };
    if (options.aiOn !== false) await replyStore.writeSite("site-1", true, { version: replyConfig.CS_REPLY_OWNER_CONSENT_VERSION, userId: "user-1" }, NOW);
    const connected = await server.connectTalk(PROJECT, { hash: OWNER, userId: "user-1" }, ORIGIN, deps);
    assert.ok(connected.connected && connected.url, "연결 주소");
    const token = connected.url!.slice(`${ORIGIN}${server.INBOUND_PATH}`.length);
    const inboundDeps = { env, now: () => clock.at, store: used, replyStore, siteName: async () => "달빛 베이커리", allow: async () => true };
    const post = (body: unknown, useToken = token) => inbound.handleTalkInbound(useToken, body, inboundDeps);
    /** under14 null = open 에 나이 칸이 없음(undefined 를 넘기면 기본값 false 가 들어가므로 null 로 비운다) */
    const open = (user: string, extra: Record<string, unknown> = {}, under14: boolean | null = false) => post({ event: "open", user, options: under14 === null ? {} : { under14 }, ...extra });
    const say = (user: string, text: string, extra: Record<string, unknown> = {}) => post({ event: "send", user, textContent: { text }, ...extra });
    const echo = (user: string, text: string, sourceId?: number) => post({ event: "echo", echoedEvent: "send", user, textContent: { text }, options: sourceId === undefined ? {} : { sourceId } });
    const threadOf = async (user: string) => { const connection = await store.connectionBySite("site-1"); return connection ? store.threadByUser(connection.id, user) : null; };
    const view = async (user: string) => server.talkThreadView(PROJECT, OWNER, (await threadOf(user))!.id, deps);
    const draft = async (user: string, regenerate = false) => draftModule.draftTalkReply(PROJECT, OWNER, (await threadOf(user))!.id, { regenerate }, draftDeps);
    const reply = async (user: string, text: string, sendId?: string) => server.sendTalkReply(PROJECT, OWNER, (await threadOf(user))!.id, { text, edited: false, ...(sendId ? { sendId } : {}) }, deps);
    return { env, store, replyStore, ring, deps, draftDeps, inboundDeps, token, clock, sent, outcomes, calls, hooks, post, open, say, echo, threadOf, view, draft, reply, setAnswer: (next: typeof answer) => { answer = next; } };
  }
  /** 보관 정리의 질의를 적는 가짜 표 — select 마다 걸러 낸 조건을 한 줄로, delete 는 지운 번호 */
  const retentionDb = (rows: Record<string, string[]> = { answered_at: ["t1"], last_in_at: ["t1", "t2"], created_at: ["t3"] }) => {
    const asked: string[] = [];
    const chain = (parts: string[], ids: string[]) => {
      const self: Record<string, unknown> = {
        lt: (column: string, value: string) => { parts.push(`${column}<${value}`); return chain(parts, rows[column] ?? ids); },
        is: (column: string, value: unknown) => { parts.push(`${column} is ${String(value)}`); return chain(parts, ids); },
        or: (filter: string) => { parts.push(`or(${filter})`); return chain(parts, ids); },
        not: (column: string, op: string, value: unknown) => { parts.push(`${column} not ${op} ${String(value)}`); return chain(parts, ids); },
        limit: async () => { asked.push(parts.join(" & ")); return { data: ids.map((id) => ({ id })), error: null }; },
      };
      return self;
    };
    const db = {
      rpc: async (name: string, args: Record<string, unknown>) => { asked.push(`rpc:${name}:${JSON.stringify(args)}`); return { data: 0, error: null }; },
      from: () => ({
        select: () => chain([], []),
        delete: () => ({ in: (_column: string, ids: string[]) => ({ select: async () => { asked.push(`delete:${ids.join(",")}`); return { data: ids.map((id) => ({ id })), error: null }; } }) }),
      }),
    } as unknown as SupabaseClient;
    return { db, asked };
  };
  const NOTICE = talkNoticeText("달빛 베이커리");
  const dirs = async (store: TalkStore, threadId: string) => (await store.listMessages(threadId)).map((message) => `${message.dir}${message.aiOk ? "+ai" : ""}:${message.text.slice(0, 12)}`);
  const rejects = async (run: () => Promise<unknown>, code: string) => { await assert.rejects(run, (error: unknown) => error instanceof Error && error.message === code, `${code} 여야 해요`); };

  await rule("1) 꺼짐 — 스위치가 꺼지면 받는 길 · 사장님 길 · 목록 모두 없던 것과 같다(보관 정리만은 기한대로)", async () => {
    const w = await makeWorld();
    const off = { ...w.inboundDeps, env: { CS_REPLY_ENABLED: "1" } };
    const before = JSON.stringify([...w.store.memory.threads.values()]);
    const result = await inbound.handleTalkInbound(w.token, { event: "send", user: "u_off", textContent: { text: "안녕하세요" } }, off);
    assert.deepEqual(result, { status: 404, body: null }, "받는 길 404");
    assert.equal(JSON.stringify([...w.store.memory.threads.values()]), before, "꺼지면 적지 않는다");
    const offDeps = { ...w.deps, env: { CS_REPLY_ENABLED: "1" } };
    await rejects(() => server.talkConnectionState(PROJECT, OWNER, ORIGIN, offDeps), "TALKTALK_OFF");
    await rejects(() => server.connectTalk(PROJECT, { hash: OWNER, userId: "user-1" }, ORIGIN, offDeps), "TALKTALK_OFF");
    await rejects(() => server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, offDeps), "TALKTALK_OFF");
    await rejects(() => server.disconnectTalk(PROJECT, OWNER, offDeps), "TALKTALK_OFF");
    await rejects(() => server.talkThreadView(PROJECT, OWNER, "00000000-0000-4000-8000-000000000000", offDeps), "TALKTALK_OFF");
    await rejects(() => draftModule.draftTalkReply(PROJECT, OWNER, "00000000-0000-4000-8000-000000000000", {}, { ...w.draftDeps, env: { CS_REPLY_ENABLED: "1" } }), "TALKTALK_OFF");
    assert.deepEqual(await server.listTalkInbox(OWNER, offDeps), [], "목록은 빈 칸");
    // 보관 정리는 예외 — 이미 모은 것은 스위치와 상관없이 기한대로 지운다(대조 14 · 칸 16)
    assert.ok(!/csTalktalkEnabled/.test(strip(read("lib/cs-talktalk/retention.ts"))), "보관 정리는 스위치를 보지 않는다");
    // 길 — 사장님 길의 모든 메서드는 스위치를 먼저 본다 · 받는 길은 스위치 · 열쇠 모양을 본 뒤 몸 크기를 보고 handleTalkInbound 로
    for (const [file, count] of [["app/api/projects/[projectId]/talktalk/route.ts", 4], ["app/api/projects/[projectId]/talktalk/threads/[threadId]/route.ts", 4]] as const) {
      const source = strip(read(file));
      const handlers = [...source.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\([^)]*\) \{\n\s*(.*)/g)];
      assert.equal(handlers.length, count, `${file} 메서드 수`);
      for (const handler of handlers) assert.equal(handler[2].trim(), 'if (!csTalktalkEnabled()) return talkFail("TALKTALK_OFF", 404);', `${file} ${handler[1]} 는 스위치 먼저`);
    }
    const inboundRoute = strip(read("app/api/inbound/talktalk/[token]/route.ts"));
    assert.match(inboundRoute, /handleTalkInbound\(token, body\)/);
    assert.match(read("lib/cs-talktalk/inbound.ts"), /if \(!csTalktalkEnabled\(env\) \|\| !TALK_TOKEN_PATTERN\.test\(token\)\) return \{ status: 404, body: null \};/);
  });

  await rule("2) 받는 길 — 나이 · 안내 한 번 · standby · 'AI 빼고' · 상담사 답 · 우리 말의 echo · 모르는 일 · 한도 · 혼자 답하지 않음", async () => {
    const w = await makeWorld();
    // 만 14세 미만 — 안내 없음 · 나이만 적음
    assert.deepEqual(await w.open("u_kid", {}, true), { status: 200, body: null });
    assert.equal((await w.threadOf("u_kid"))?.age, "under14");
    // 나이를 모르는 open — 안내하지 않는다
    assert.deepEqual(await w.open("u_noage", {}, null), { status: 200, body: null });
    assert.equal((await w.threadOf("u_noage"))?.noticeAt, null);
    // 상담사가 잡은 대화 — 안내하지 않는다
    assert.deepEqual(await w.open("u_standby", { standby: true }), { status: 200, body: null });
    // 만 14세 이상 · 처음 — 같은 응답에 안내 한 번
    const first = await w.open("u_minsu");
    assert.deepEqual(first, { status: 200, body: events.syncReplyBody(NOTICE, [events.REFUSE_BUTTON]) }, "안내를 같은 응답 몸에 — 아래에 [AI 빼고] 단추");
    assert.ok(NOTICE.includes("달빛 베이커리"), "가게 이름");
    assert.deepEqual(await w.open("u_minsu"), { status: 200, body: null }, "두 번째 open 에는 안내하지 않는다");
    // 손님 말 — 혼자 답하지 않는다 · 안내 뒤 글만 AI 에 갈 수 있다
    assert.deepEqual(await w.say("u_minsu", "케이크 예약 되나요"), { status: 200, body: null }, "손님 말에 자동 답 없음");
    assert.deepEqual(await w.post({ event: "send", user: "u_minsu", textContent: { inputType: "sticker", text: "" } }), { status: 200, body: null });
    assert.deepEqual(await w.post({ event: "send", user: "u_minsu", imageContent: { imageUrl: "https://example.com/a.jpg" } }), { status: 200, body: null });
    const minsu = (await w.threadOf("u_minsu"))!;
    assert.deepEqual(await dirs(w.store, minsu.id), [`notice:${NOTICE.slice(0, 12)}`, "in+ai:케이크 예약 되나요", `in:${copy.TALK_UI.sticker}`, `in:${copy.TALK_UI.photo}`]);
    // 안내 전에 온 말은 AI 에 가지 않는다
    await w.say("u_early", "안내 전 말");
    assert.deepEqual(await dirs(w.store, (await w.threadOf("u_early"))!.id), ["in:안내 전 말"]);
    // AI 가 꺼진 홈페이지 — 안내하지 않는다 · 켠 뒤 다음 open 에 안내
    const dark = await makeWorld({ aiOn: false });
    assert.deepEqual(await dark.open("u_a"), { status: 200, body: null });
    await dark.replyStore.writeSite("site-1", true, { version: replyConfig.CS_REPLY_OWNER_CONSENT_VERSION, userId: "user-1" }, NOW);
    assert.deepEqual(await dark.open("u_a"), { status: 200, body: events.syncReplyBody(NOTICE, [events.REFUSE_BUTTON]) });
    // 'AI 빼고' — 거절 · 확인 한 줄(standby 면 보내지 않음) · 그 뒤 안내 없음
    for (const text of ["AI 빼고 답해 주세요", "ai 없이 부탁해요", "에이아이 말고 사람이요", "A.I. 빼고요", "AI 쓰지 마세요"]) assert.ok(events.isRefusal(text), `거절: ${text}`);
    for (const text of ["AI 추천 메뉴 있나요", "양파 빼고 주세요", "빼고 싶은 재료가 있어요"]) assert.ok(!events.isRefusal(text), `거절 아님: ${text}`);
    assert.deepEqual(await w.say("u_minsu", "AI 빼고 답해 주세요"), { status: 200, body: events.syncReplyBody(copy.TALK_CUSTOMER.refusedAck) });
    assert.equal((await w.threadOf("u_minsu"))?.aiChoice, "refused");
    await w.open("u_quiet");
    assert.deepEqual(await w.say("u_quiet", "AI 빼고요", { standby: true }), { status: 200, body: null }, "standby 면 확인 줄을 보내지 않는다");
    assert.equal((await w.threadOf("u_quiet"))?.aiChoice, "refused");
    await w.open("u_late", {}, null);
    await w.say("u_late", "AI 빼고요");
    assert.deepEqual(await w.open("u_late"), { status: 200, body: null }, "거절한 손님에게는 안내를 보내지 않는다");
    // 상담사 답(echo sourceId 1) — 사장님이 답한 것으로 · 챗봇 echo(다른 숫자)는 버림 · sourceId 없는 우리 말 echo 는 다시 적지 않음
    await w.open("u_echo"); await w.say("u_echo", "몇 시까지 하세요");
    assert.deepEqual(await w.echo("u_echo", "저녁 8시까지예요", 1), { status: 200, body: null });
    const echoed = (await w.threadOf("u_echo"))!;
    assert.ok(echoed.answeredAt, "상담사 답은 답한 것으로");
    assert.deepEqual(await w.echo("u_echo", NOTICE, 2), { status: 200, body: null });
    assert.deepEqual(await w.echo("u_echo", NOTICE), { status: 200, body: null }, "우리가 보낸 안내의 echo");
    assert.deepEqual((await dirs(w.store, echoed.id)).filter((line) => line.startsWith("partner")), ["partner:저녁 8시까지예요"], "echo 를 다시 적지 않는다");
    w.clock.at += talkConfig.TALKTALK_LIMITS.echoMatchMs + 1;
    await w.echo("u_echo", NOTICE);
    assert.equal((await dirs(w.store, echoed.id)).filter((line) => line.startsWith("partner")).length, 2, "10분이 지난 같은 글은 상담사 답으로");
    // 모르는 일 · 이상한 사용자 값 · 1분 한도 — 적지 않고 200
    const count = () => w.store.memory.threads.size;
    const size = count();
    for (const body of [{ event: "leave", user: "u_x" }, { event: "friend", user: "u_x", options: { set: "on" } }, { event: "handover", user: "u_x" }, { event: "send", user: "u x", textContent: { text: "a" } }, { event: "send", user: "u".repeat(129), textContent: { text: "a" } }, null, "text", [1, 2]])
      assert.deepEqual(await w.post(body), { status: 200, body: null });
    assert.equal(count(), size, "모르는 일은 대화를 만들지 않는다");
    const busy = await inbound.handleTalkInbound(w.token, { event: "send", user: "u_busy", textContent: { text: "안녕하세요" } }, { ...w.inboundDeps, allow: async () => false });
    assert.deepEqual(busy, { status: 200, body: null });
    assert.equal(await w.threadOf("u_busy"), null, "한도를 넘으면 적지 않는다");
    // 몸 크기 — 64KB 넘으면 413(읽기 전에)
    assert.match(strip(read("app/api/inbound/talktalk/[token]/route.ts")), /length > TALKTALK_LIMITS\.bodyBytes\) return new NextResponse\(null, \{ status: 413/);
  });

  await rule("3) 열쇠 — 해시 · 봉인만 저장 · 화면 · 답 · 기록에 열쇠 · 키 · 사용자 값 · 손님 글이 없다 · 로그인한 계정만 연결", async () => {
    const logs: string[] = [];
    const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
    for (const name of ["log", "warn", "error", "info"] as const) console[name] = (...args: unknown[]) => { logs.push(args.map((item) => (typeof item === "string" ? item : JSON.stringify(item))).join(" ")); };
    try {
      const w = await makeWorld();
      assert.match(w.token, inbound.TALK_TOKEN_PATTERN);
      const connection = (await w.store.connectionBySite("site-1"))!;
      assert.equal(connection.tokenHash, await inbound.talkTokenHash(w.token));
      assert.ok(!JSON.stringify(w.store.memory.connections.get(connection.id)).includes(w.token), "열쇠 그대로는 저장하지 않는다");
      const again = await server.connectTalk(PROJECT, { hash: OWNER, userId: "user-1" }, ORIGIN, w.deps);
      assert.ok(again.connected && again.url === `${ORIGIN}${server.INBOUND_PATH}${w.token}`, "다시 눌러도 같은 주소");
      await rejects(() => server.connectTalk("project-x", { hash: OWNER, userId: null }, ORIGIN, w.deps), "PROJECT_NOT_FOUND");
      const fresh = await makeWorld();
      await fresh.store.deleteConnection((await fresh.store.connectionBySite("site-1"))!.id);
      await rejects(() => server.connectTalk(PROJECT, { hash: OWNER, userId: null }, ORIGIN, fresh.deps), "ACCOUNT_LOGIN_REQUIRED");
      await rejects(() => server.connectTalk(PROJECT, { hash: OWNER, userId: "user-1" }, ORIGIN, { ...fresh.deps, ring: async () => null }), "VAULT_UNAVAILABLE");
      // 틀린 열쇠 · 모양이 틀린 열쇠 — 404(있는지도 알리지 않는다)
      assert.equal((await w.post({ event: "open", user: "u_a", options: { under14: false } }, "A".repeat(43))).status, 404);
      assert.equal((await w.post({ event: "open", user: "u_a", options: { under14: false } }, "short")).status, 404);
      assert.equal((await w.post({ event: "open", user: "u_a", options: { under14: false } }, `${w.token}x`)).status, 404);
      // 보내기 키 — 모양 · 봉인 · 다시 보여 주지 않음
      await rejects(() => server.saveTalkKey(PROJECT, OWNER, "짧음", ORIGIN, w.deps), "KEY_FORMAT");
      await rejects(() => server.saveTalkKey(PROJECT, OWNER, "has space inside key", ORIGIN, w.deps), "KEY_FORMAT");
      const state = await server.saveTalkKey(PROJECT, OWNER, `  ${KEY}  `, ORIGIN, w.deps);
      assert.ok(state.connected && state.key === "ok");
      assert.ok(!JSON.stringify(state).includes(KEY), "연결 상태에 키가 없다");
      assert.ok(!JSON.stringify([...w.store.memory.connections.values()]).includes(KEY), "키 그대로는 저장하지 않는다");
      // 손님 대화 · 보내기 · 실패 — 기록에 열쇠 · 키 · 사용자 값 · 손님 글이 없다
      const SECRET_TEXT = "제 번호는 010-9876-5432 예요";
      await w.open("u_secret_user"); await w.say("u_secret_user", SECRET_TEXT);
      const view = await w.view("u_secret_user");
      assert.ok(!JSON.stringify(view).includes(KEY) && !JSON.stringify(view).includes(w.token), "대화 화면에 키 · 열쇠가 없다");
      assert.ok(!JSON.stringify(view).includes("u_secret_user"), "대화 화면에 톡톡 사용자 값이 없다(짧은 표시만)");
      await w.reply("u_secret_user", "네 가능해요");
      assert.equal(w.sent[0]?.key, KEY, "보낼 때만 봉인을 연다");
      w.outcomes.push({ ok: false, code: "failed" });
      await rejects(() => w.reply("u_secret_user", "두 번째 답"), "SEND_FAILED");
      await inbound.handleTalkInbound(w.token, { event: "send", user: "u_secret_user", textContent: { text: SECRET_TEXT } }, { ...w.inboundDeps, store: { ...w.store, addMessage: async () => { throw new Error("DB_DOWN"); } } as TalkStore }).catch(() => null);
      for (const line of logs) for (const secret of [KEY, w.token, "u_secret_user", "9876", "네 가능해요", "두 번째 답"]) assert.ok(!line.includes(secret), `기록에 남으면 안 돼요: ${line.slice(0, 80)}`);
      // 길 — 열쇠 · 키 · 손님 글을 기록에 넘기지 않는다
      for (const file of ["app/api/inbound/talktalk/[token]/route.ts", "app/api/projects/[projectId]/talktalk/route.ts", "app/api/projects/[projectId]/talktalk/threads/[threadId]/route.ts", "lib/cs-talktalk/http.ts", "lib/cs-talktalk/inbound.ts", "lib/cs-talktalk/server.ts", "lib/cs-talktalk/draft.ts", "lib/cs-talktalk/send.ts"]) {
        const source = strip(read(file));
        for (const call of source.match(/console\.(log|warn|error|info)\([^;]*\);/g) ?? []) assert.ok(!/token|key|text|body|user|message|draft|parsed/i.test(call.replace(/JSON\.stringify\(\{ event: "[a-z_]+", code(: [^}]+)? \}\)/, "")), `${file}: ${call}`);
      }
    } finally {
      Object.assign(console, saved);
    }
  });

  await rule("4) 남의 것 — 남의 홈페이지 · 남의 대화는 없는 것과 같다", async () => {
    const w = await makeWorld();
    await w.open("u_minsu"); await w.say("u_minsu", "케이크 예약 되나요");
    const thread = (await w.threadOf("u_minsu"))!;
    await rejects(() => server.talkThreadView(PROJECT, "other-owner", thread.id, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => server.sendTalkReply(PROJECT, "other-owner", thread.id, { text: "안녕하세요", edited: false }, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => draftModule.draftTalkReply(PROJECT, "other-owner", thread.id, {}, w.draftDeps), "PROJECT_NOT_FOUND");
    await rejects(() => server.markTalkHandled(PROJECT, "other-owner", thread.id, true, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => server.saveTalkKey(PROJECT, "other-owner", KEY, ORIGIN, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => server.disconnectTalk(PROJECT, "other-owner", w.deps), "PROJECT_NOT_FOUND");
    // 다른 주인의 홈페이지(site-2) 대화 번호를 내 홈페이지 길로 열면 없는 것
    await server.connectTalk("project-2", { hash: "other-owner", userId: "user-2" }, ORIGIN, w.deps);
    const otherConnection = (await w.store.connectionBySite("site-2"))!;
    const otherThread = await w.store.ensureThread(otherConnection.id, "site-2", "u_other", NOW);
    await rejects(() => server.talkThreadView(PROJECT, OWNER, otherThread.id, w.deps), "THREAD_NOT_FOUND");
    await rejects(() => server.sendTalkReply(PROJECT, OWNER, otherThread.id, { text: "안녕하세요", edited: false }, w.deps), "THREAD_NOT_FOUND");
    await rejects(() => draftModule.draftTalkReply(PROJECT, OWNER, otherThread.id, {}, w.draftDeps), "THREAD_NOT_FOUND");
    await rejects(() => server.talkThreadView(PROJECT, OWNER, "not-a-thread", w.deps), "THREAD_NOT_FOUND");
    // 목록 — 내 홈페이지의 받은 말이 있는 대화만
    const mine = await server.listTalkInbox(OWNER, w.deps);
    assert.deepEqual(mine.map((item) => item.id), [thread.id]);
    assert.deepEqual(await server.listTalkInbox("nobody", w.deps), []);
    // 길 — 대화 번호는 uuid 모양만(아니면 404)
    assert.match(strip(read("app/api/projects/[projectId]/talktalk/threads/[threadId]/route.ts")), /const threadIdSchema = z\.string\(\)\.uuid\(\);/);
  });

  await rule("5) 보내기 — 결과 번호 · 시간 넘음은 '갔는지 모름' · 머리말에만 키 · 다른 주소로 안 넘어감 · 틀린 키는 다시 넣기 전까지 안 보냄", async () => {
    const requests: Array<{ url: string; init: RequestInit }> = [];
    const fake = (status: number, json: unknown) => (async (url: string | URL | Request, init?: RequestInit) => { requests.push({ url: String(url), init: init ?? {} }); return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } }); }) as typeof fetch;
    const table: Array<[number, unknown, string]> = [
      // 키가 틀림은 문서 오류 명세의 01 하나뿐 — 401 · 403 이라도 01 이 아니면 '잠시 뒤 다시'(키를 '틀림'으로 바꾸지 않는다 · 대조 16)
      [200, { success: true, resultCode: "00" }, "ok"], [200, { success: false, resultCode: "01" }, "key_invalid"], [401, {}, "failed"], [403, {}, "failed"], [401, { success: false, resultCode: "01" }, "key_invalid"],
      // 보낸 뒤일 수 있는 실패(5xx · 2xx 인데 결과를 읽을 수 없음)는 '갔는지 모름'(대조 2차 4) — 결과 코드가 실패라고 말한 것만 '실패'
      [200, { success: false, resultCode: "02" }, "bad_request"], [500, {}, "unknown"], [502, {}, "unknown"], [504, {}, "unknown"], [500, { success: false, resultCode: "99" }, "failed"], [200, { success: true, resultCode: "99" }, "failed"], [200, "not json", "unknown"], [200, {}, "unknown"],
      // 다른 주소로 넘기려는 답은 몸이 '성공'이어도 실패다(따라가지 않는다)
      [301, { success: true, resultCode: "00" }, "failed"], [302, { success: true, resultCode: "00" }, "failed"], [307, {}, "failed"], [308, {}, "failed"],
    ];
    for (const [status, json, want] of table) {
      const out = await sendModule.sendTalkText({ key: KEY, user: "u_minsu", text: "안녕하세요" }, { fetch: fake(status, json), env: {} });
      assert.equal(out.ok ? "ok" : out.code, want, `${status} ${JSON.stringify(json)}`);
    }
    const request = requests[0];
    assert.equal(request.url, talkConfig.TALKTALK_SEND_URL);
    assert.equal(request.init.method, "POST");
    assert.equal(request.init.redirect, "manual", "다른 주소로 넘어가지 않는다(운영 Workers 는 'error'를 받지 않는다 — manual 로 받고 3xx 는 실패)");
    assert.equal((request.init.headers as Record<string, string>).Authorization, KEY, "키는 머리말에만");
    assert.deepEqual(JSON.parse(String(request.init.body)), { event: "send", user: "u_minsu", textContent: { text: "안녕하세요" } });
    assert.ok(!String(request.init.body).includes(KEY), "몸에 키가 없다");
    for (const name of ["TimeoutError", "AbortError"]) {
      const out = await sendModule.sendTalkText({ key: KEY, user: "u", text: "t" }, { fetch: (async () => { throw new DOMException("late", name); }) as typeof fetch, env: {} });
      assert.deepEqual(out, { ok: false, code: "unknown" }, `${name} 는 갔는지 모름`);
    }
    // 요청 중 끊김(시간 넘음이 아닌 오류)도 톡톡이 받았는지 알 수 없다 — '갔는지 모름'(대조 2차 4)
    assert.deepEqual(await sendModule.sendTalkText({ key: KEY, user: "u", text: "t" }, { fetch: (async () => { throw new TypeError("network"); }) as typeof fetch, env: {} }), { ok: false, code: "unknown" });
    const html = (async () => new Response("<html>bad gateway</html>", { status: 200, headers: { "Content-Type": "text/html" } })) as typeof fetch;
    assert.deepEqual(await sendModule.sendTalkText({ key: KEY, user: "u", text: "t" }, { fetch: html, env: {} }), { ok: false, code: "unknown" }, "200 인데 JSON 아님");
    // 보내는 주소 — 합성 미리보기의 이 컴퓨터 주소만 바꿀 수 있다
    assert.equal(talkConfig.talktalkSendUrl({ CS_TALKTALK_SEND_URL: "http://127.0.0.1:9/x" }), talkConfig.TALKTALK_SEND_URL, "미리보기가 아니면 바꾸지 않는다");
    // 사장님 보내기 — 글 · 키 · 결과
    const w = await makeWorld();
    await w.open("u_minsu"); await w.say("u_minsu", "케이크 예약 되나요");
    await rejects(() => w.reply("u_minsu", "네"), "KEY_MISSING");
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
    await rejects(() => w.reply("u_minsu", "   "), "TEXT_EMPTY");
    await rejects(() => w.reply("u_minsu", "가".repeat(talkConfig.TALKTALK_LIMITS.sendChars + 1)), "TEXT_TOO_LONG");
    assert.equal(w.sent.length, 0, "검사에서 막힌 글은 보내지 않는다");
    const done = await w.reply("u_minsu", "네 가능해요");
    assert.ok(done.thread.answeredAt, "보내면 처리 완료");
    assert.deepEqual(done.messages.map((message) => message.dir), ["notice", "in", "out"]);
    assert.equal(done.reply.kind, "none", "답했으면 이번 차례는 끝");
    // 우리가 보낸 말의 echo(sourceId 없음)는 다시 적지 않는다
    await w.echo("u_minsu", "네 가능해요");
    assert.equal((await w.view("u_minsu")).messages.length, 3);
    w.outcomes.push({ ok: false, code: "unknown" });
    await rejects(() => w.reply("u_minsu", "또 보낼게요"), "SEND_UNKNOWN");
    w.outcomes.push({ ok: false, code: "bad_request" });
    await rejects(() => w.reply("u_minsu", "또 보낼게요"), "SEND_FAILED");
    w.outcomes.push({ ok: false, code: "key_invalid" });
    await rejects(() => w.reply("u_minsu", "또 보낼게요"), "KEY_INVALID");
    const sentBefore = w.sent.length;
    await rejects(() => w.reply("u_minsu", "또 보낼게요"), "KEY_INVALID");
    assert.equal(w.sent.length, sentBefore, "틀린 키로는 다시 넣기 전까지 보내지 않는다");
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
    await w.reply("u_minsu", "다시 넣은 뒤");
    assert.equal(w.sent.length, sentBefore + 1);
  });

  await rule("6) 초안 — 꺼짐 · 거절 · 만 14세 미만 · 안내 전 · 글 없는 메시지 · 민감 · 이번 차례의 안내 뒤 글만 · 새 차례 · 부르는 수 한도", async () => {
    const w = await makeWorld();
    // AI 가 꺼진 홈페이지
    const dark = await makeWorld({ aiOn: false });
    await dark.open("u_a"); await dark.say("u_a", "케이크 예약 되나요");
    assert.deepEqual((await dark.view("u_a")).reply, { kind: "off" });
    assert.deepEqual(await dark.draft("u_a"), { kind: "off" });
    assert.equal(dark.calls.length, 0);
    // 만 14세 미만
    await w.open("u_kid", {}, true); await w.say("u_kid", "케이크 예약 되나요");
    assert.deepEqual(await w.draft("u_kid"), { kind: "skipped", why: "minor" });
    // 안내 전 · 나이 모름
    await w.say("u_early", "케이크 예약 되나요");
    assert.deepEqual(await w.draft("u_early"), { kind: "skipped", why: "before_notice" });
    // 안내 뒤 글 없는 메시지(사진 · 스티커)만 — '안내 전'이 아니다
    await w.open("u_photo"); await w.post({ event: "send", user: "u_photo", imageContent: { imageUrl: "https://example.com/a.jpg" } });
    assert.deepEqual((await w.view("u_photo")).reply, { kind: "skipped", why: "no_message" }, "사진만 온 차례");
    // 거절
    await w.open("u_no"); await w.say("u_no", "케이크 예약 되나요"); await w.say("u_no", "AI 빼고요");
    assert.deepEqual(await w.draft("u_no"), { kind: "refused" });
    // 민감
    await w.open("u_sick"); await w.say("u_sick", "허리 통증 때문에 병원 다녀와서 예약 미룰게요"); // 낱말 표 자체는 rule-inquiry-reply 가 본다 — 여기는 '민감하면 건너뛴다'만
    assert.deepEqual(await w.draft("u_sick"), { kind: "skipped", why: "sensitive" });
    assert.equal(w.calls.length, 0, "여기까지 AI 를 부르지 않았어요");
    // 이번 차례의 안내 뒤 글만 · 번호는 가림
    await w.say("u_minsu", "안내 전 말");
    await w.open("u_minsu");
    await w.say("u_minsu", "케이크 예약 되나요? 제 번호는 010-9876-5432 예요");
    const ready = await w.draft("u_minsu");
    assert.ok(ready.kind === "ready" && ready.regenLeft === replyConfig.CS_REPLY_LIMITS.regenPerLead, `초안 → ${JSON.stringify(ready)}`);
    assert.equal(w.calls.length, 1);
    assert.ok(w.calls[0].user.includes("케이크 예약 되나요"), "이번 말");
    assert.ok(!w.calls[0].user.includes("안내 전 말"), "안내 전 말은 AI 에 가지 않는다");
    assert.ok(!w.calls[0].user.includes("9876"), "번호는 가린다");
    assert.ok(!w.calls[0].user.includes(copy.TALK_CUSTOMER.noticeTitle), "안내 글은 손님 말이 아니다");
    assert.deepEqual(await w.draft("u_minsu"), ready, "다시 열어도 부르지 않는다");
    // 다시 쓰기 3번
    for (let n = 1; n <= replyConfig.CS_REPLY_LIMITS.regenPerLead; n++) {
      const again = await w.draft("u_minsu", true);
      assert.ok(again.kind === "ready" && again.regenLeft === replyConfig.CS_REPLY_LIMITS.regenPerLead - n, `다시 쓰기 ${n} → ${JSON.stringify(again)}`);
    }
    assert.equal((await w.draft("u_minsu", true)).kind, "ready");
    assert.equal(w.calls.length, 1 + replyConfig.CS_REPLY_LIMITS.regenPerLead, "다 쓰면 더 부르지 않는다");
    // 새 말 = 새 차례 — 옛 초안은 '새 메시지' · 다시 쓰기 수 새로
    await w.say("u_minsu", "몇 시까지 하세요?");
    assert.deepEqual((await w.view("u_minsu")).reply, { kind: "pending", stale: true });
    const next = await w.draft("u_minsu");
    assert.ok(next.kind === "ready" && next.regenLeft === replyConfig.CS_REPLY_LIMITS.regenPerLead, `새 차례 → ${JSON.stringify(next)}`);
    assert.ok(w.calls.at(-1)!.user.includes("몇 시까지") && w.calls.at(-1)!.user.includes("케이크 예약"), "답하기 전까지 온 말은 한 차례");
    // 사장님이 답하면 차례가 끝 · 손님 새 말에서 다시
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
    await w.reply("u_minsu", "저녁 8시까지예요");
    assert.deepEqual((await w.view("u_minsu")).reply, { kind: "none" });
    await w.say("u_minsu", "주차 되나요?");
    await w.draft("u_minsu");
    assert.ok(!w.calls.at(-1)!.user.includes("몇 시까지"), "답한 차례의 말은 다시 보내지 않는다");
    // 한 차례에 부르는 수 — 쓰다 끊긴 것(잠금이 풀려 다시 '대기')도 센다 · 새 차례는 새로 센다
    const cap = replyConfig.CS_REPLY_LIMITS.attemptsPerLead;
    await w.open("u_crash"); await w.say("u_crash", "케이크 예약 되나요");
    const crash = async () => {
      const thread = (await w.threadOf("u_crash"))!;
      const last = (await w.store.listMessages(thread.id)).filter((message) => message.aiOk).at(-1)!;
      await w.store.updateDraft(thread, { draftStatus: "drafting", leaseUntil: new Date(w.clock.at - 1).toISOString(), attempts: thread.draftUpTo === last.id ? thread.attempts + 1 : 1, draftUpTo: last.id, draft: null }, w.clock.at);
    };
    for (let n = 0; n < cap; n++) await crash();
    const callsBefore = w.calls.length;
    assert.deepEqual((await w.view("u_crash")).reply, { kind: "failed", regenLeft: 0 }, "끊긴 횟수를 다 쓰면 실패로 둔다");
    assert.deepEqual(await w.draft("u_crash"), { kind: "failed", regenLeft: 0 });
    assert.deepEqual(await w.draft("u_crash", true), { kind: "failed", regenLeft: 0 });
    assert.equal(w.calls.length, callsBefore, "AI 를 부르면 안 됐어요");
    await w.say("u_crash", "다시 여쭤요, 케이크 예약 되나요");
    const recovered = await w.draft("u_crash");
    assert.ok(recovered.kind === "ready", `새 차례는 새로 센다 → ${JSON.stringify(recovered)}`);
    assert.equal((await w.threadOf("u_crash"))?.attempts, 1);
    // AI 실패 · 검사 실패 — 실패로 남고 다시 쓰기로 다시
    w.setAnswer(() => null);
    await w.open("u_fail"); await w.say("u_fail", "케이크 예약 되나요");
    const failedState = await w.draft("u_fail");
    assert.deepEqual(failedState, { kind: "failed", regenLeft: replyConfig.CS_REPLY_LIMITS.regenPerLead });
    w.setAnswer(() => GOOD);
    assert.equal((await w.draft("u_fail", true)).kind, "ready");
  });

  await rule("7) 말 — 기술 말 없음(파트너센터 메뉴 이름만 그대로) · 안내에 28조의8 ② 다섯 가지 · 조사는 가게 이름 받침에 맞춤(은(는) 없음) · 길에는 한국어를 직접 쓰지 않는다", () => {
    const menu = Object.values(copy.PARTNER_MENU);
    const lines = [copy.TALK_CUSTOMER, copy.TALK_UI, copy.TALK_CONNECT, copy.TALK_ROUTE_MESSAGES].flatMap((table) => Object.entries(table));
    const banned = lines.flatMap(([name, value]) => { let text = String(value); for (const item of menu) text = text.split(item).join(""); const hit = CUSTOMER_BANNED.filter((word) => text.includes(word)); return hit.length ? [`${name}: ${hit.join(", ")}`] : []; });
    assert.deepEqual(banned, [], "기술 말");
    assert.ok(!CUSTOMER_BANNED.some((word) => NOTICE.includes(word)), "안내에 기술 말 없음");
    const anthropic = AI_TRANSFER_RECIPIENTS.find((item) => item.id === "anthropic")!;
    for (const [what, part] of [["받는 곳", anthropic.to], ["나라", anthropic.country], ["연락처", anthropic.contact], ["보관", `최대 ${talkRetentionDays(defaultPlatformLegalSettings.overseasRetention)}일`], ["거부 방법", "AI 빼고"], ["보내는 항목", "메시지 글"], ["때 · 방법", "암호화"]] as const)
      assert.ok(NOTICE.includes(part), `안내에 ${what}`);
    assert.ok(NOTICE.length < 1000, "한 메시지");
    // 조사는 가게 이름 받침에 맞춘다 — '달빛 베이커리은(는)'처럼 두 조사를 같이 적지 않는다(받침 없음 · 받침 있음 · 이름 없음). 확인 화면 자료도 같은 글에서 만든다
    for (const [name, lead] of [["달빛 베이커리", "달빛 베이커리는 "], ["오늘 식당", "오늘 식당은 "], ["  ", "이 가게는 "]] as const)
      assert.ok(talkNoticeText(name).split("\n")[1].startsWith(lead), `안내 첫 줄이 '${lead}'로 시작: ${talkNoticeText(name).split("\n")[1]}`);
    const DOUBLE_JOSA = /\((?:은|는|이|가|을|를|과|와|으로|로|이에요|예요)\)/;
    for (const [what, text] of [["안내", NOTICE], ["받침 있는 이름의 안내", talkNoticeText("오늘 식당")], ...Object.entries(copy.TALK_CUSTOMER), ...Object.entries(copy.TALK_UI), ["확인 화면 자료", read("lib/cs-talktalk/fixture.ts")]] as const)
      assert.ok(!DOUBLE_JOSA.test(String(text)), `${what}에 두 조사 표기 ${String(text).match(DOUBLE_JOSA)?.[0]}`);
    for (const file of ["app/api/inbound/talktalk/[token]/route.ts", "app/api/projects/[projectId]/talktalk/route.ts", "app/api/projects/[projectId]/talktalk/threads/[threadId]/route.ts"])
      assert.ok(!/[가-힣]/.test(strip(read(file))), `${file} 에 한국어를 직접 쓰지 않는다(lib/cs-talktalk/copy.ts)`);
    for (const code of Object.keys(copy.TALK_ROUTE_MESSAGES)) assert.ok(/^[A-Z_]+$/.test(code));
  });

  await rule("8) 가져오기 그래프 — 받는 길 · 연결 길 · 목록은 AI 코드를 가져오지 않는다 · AI 는 대화 길의 POST 하나(동의 문)", async () => {
    const AI = /^lib\/(llm\/|cs-reply\/(server|prompt|gate|compose)\.ts$|cs-talktalk\/draft\.ts$)/;
    for (const entry of ["app/api/inbound/talktalk/[token]/route.ts", "lib/cs-talktalk/inbound.ts", "lib/cs-talktalk/server.ts", "app/api/projects/[projectId]/talktalk/route.ts", "lib/cs-talktalk/retention.ts"]) {
      const files = [...closure(entry)];
      assert.deepEqual(files.map(rel).filter((file) => AI.test(file)), [], `${entry} 가 AI 코드를 가져와요`);
      assert.deepEqual(files.filter((file) => SINK.test(readFileSync(file, "utf8"))).map(rel), [], `${entry} 가 AI 주소에 닿아요`);
    }
    const thread = strip(read("app/api/projects/[projectId]/talktalk/threads/[threadId]/route.ts"));
    assert.match(thread, /export async function POST[\s\S]*?draftTalkReply\(/, "초안은 POST 에서만");
    for (const method of ["GET", "PUT", "PATCH"]) assert.ok(!new RegExp(`export async function ${method}\\([^)]*\\) \\{[\\s\\S]*?draftTalkReply\\(`).test(thread.split(/export async function /).filter((part) => part.startsWith(`${method}(`)).map((part) => `export async function ${part}`).join("")), `${method} 는 AI 를 부르지 않는다`);
    const { AI_CONSENT_ROUTES } = await import("../lib/consent/ai-routes");
    const route = AI_CONSENT_ROUTES.find((item) => item.path === "/api/projects/[projectId]/talktalk/threads/[threadId]");
    assert.ok(route && route.methods.length === 1 && route.methods[0] === "POST", "초안 쓰기는 AI 국외 이전 동의 문을 지난다");
    assert.ok(route.plain?.PUT && route.plain?.PATCH, "보내기 · 처리 완료는 까닭");
    // draft.ts 를 가져오는 길은 대화 길 하나
    const importers = ["app/api/projects/[projectId]/talktalk/route.ts", "app/api/inbound/talktalk/[token]/route.ts", "app/api/plan/inquiries/route.ts"].filter((file) => existsSync(path.join(ROOT, file)) && [...closure(file)].map(rel).includes("lib/cs-talktalk/draft.ts"));
    assert.deepEqual(importers, []);
  });

  await rule("9) 표 — 스위치 · DB 점검 · 미리보기 · 마이그레이션 · 보관 정리 · 길의 머리말", async () => {
    const { FEATURE_SWITCHES } = await import("../ops/feature-switches");
    const row = FEATURE_SWITCHES.find((item) => item.env === "CS_TALKTALK_ENABLED");
    assert.ok(row && row.state === "owner" && row.why, "스위치 표 — 사장님이 처리방침 PR 과 함께 켠다");
    assert.ok(!/"CS_TALKTALK_ENABLED"\s*:\s*"1"/.test(read("wrangler.jsonc")), "운영에서는 꺼져 있다");
    assert.match(read("scripts/preview/env.sh"), /export CS_TALKTALK_ENABLED="\$\{CS_TALKTALK_ENABLED:-1\}"/, "미리보기는 켬");
    const { MIGRATION_CHECKS } = await import("../lib/schema-readiness");
    const check = MIGRATION_CHECKS.find((item) => item.file === "20261220060000_cs_talktalk.sql");
    assert.ok(check && check.onlyWhen?.env === "CS_TALKTALK_ENABLED" && check.tables?.length === 3, "DB 점검 표");
    const sql = read("supabase/migrations/20261220060000_cs_talktalk.sql").toLowerCase();
    for (const table of ["talktalk_connections", "talktalk_threads", "talktalk_messages"]) {
      assert.ok(sql.includes(`alter table public.${table} enable row level security`), `${table} RLS`);
      assert.ok(sql.includes(`revoke all on public.${table} from public, anon, authenticated`), `${table} 손님 열쇠로 못 읽음`);
    }
    assert.ok((sql.match(/on delete cascade/g) ?? []).length >= 4, "홈페이지 · 연결 · 대화가 지워지면 함께 지워진다");
    assert.ok(!/token text|key text|"key"/.test(sql.replace(/token_hash text|token_sealed jsonb|key_sealed jsonb|key_state text/g, "")), "열쇠 · 키를 글자 그대로 두는 칸이 없다");
    // 보관 — 홈페이지 문의와 같은 기간 · 5분 예약 실행에서 지운다(자세한 질의는 칸 16)
    const { db, asked } = retentionDb();
    assert.deepEqual(await retention.purgeExpiredTalkThreads(db, NOW), { deleted: 3 });
    assert.ok(asked.some((line) => line.includes(`answered_at<${new Date(NOW - LEAD_RETENTION_AFTER_HANDLED_DAYS * 86_400_000).toISOString()}`)), `답한 뒤 3개월: ${asked.join(" / ")}`);
    assert.ok(asked.some((line) => line.includes(`last_in_at<${new Date(NOW - LEAD_RETENTION_UNHANDLED_DAYS * 86_400_000).toISOString()}`)), `마지막 손님 말에서 1년: ${asked.join(" / ")}`);
    const tick = read("lib/plan-builder/section-service.ts");
    assert.match(tick, /step\("talk_purge", purgeExpiredTalkThreadsNow\)/, "5분 예약 실행에서 지운다");
    for (const file of ["app/api/projects/[projectId]/talktalk/route.ts", "app/api/projects/[projectId]/talktalk/threads/[threadId]/route.ts"]) assert.match(read(file), /TALK_HEADERS/);
    assert.match(read("lib/cs-talktalk/http.ts"), /"Cache-Control": "private, no-store"/);
    assert.match(read("app/api/inbound/talktalk/[token]/route.ts"), /"Cache-Control": "no-store"/);
  });

  /* ---------- 대조 지적(2026-12-20 PR #965 독립 대조 FAIL) — 지적마다 그 지적이 어긴 일반 규칙을 칸으로 ---------- */

  await rule("10) 거절 — 안내가 알려 준 거절 말 × AI 를 가리키는 말 × 조사 · 띄어쓰기 · 덧붙인 말은 모두 거절 · 'ai' 앞이 영문자면 AI 가 아니다 · 물음은 거절이 아니다 · 확인 답은 대화마다 한 번", async () => {
    // 안내 글이 손님에게 알려 준 거절 말 — 표(copy.ts 의 안내 문구)에서 읽는다
    const taught = [...copy.TALK_CUSTOMER.noticeRefuse.matchAll(/'([^']+)'/g)].map((match) => match[1]);
    assert.ok(taught.length >= 1 && taught.every((phrase) => /^AI /.test(phrase)), `안내가 알려 준 거절 말: ${JSON.stringify(taught)}`);
    const AI_FORMS = ["AI", "ai", "Ai", "ＡＩ", "A.I.", "A.I", "A I", "에이아이", "인공지능"];
    const JOINTS = ["", " ", "는 ", "는", "은 ", "를 ", "을 ", "로 ", " 좀 ", "는 좀 ", "로는 "];
    const ENDINGS = ["", "요", "요.", " 답해 주세요", "요 ㅎㅎ 내일 케이크 예약돼요?", "!!"];
    const misses: string[] = [];
    for (const phrase of taught) {
      const tail = phrase.replace(/^AI /, "");
      for (const ai of AI_FORMS) for (const joint of JOINTS) for (const ending of ENDINGS) {
        const text = `${ai}${joint}${tail}${ending}`;
        if (!events.isRefusal(text)) misses.push(text);
        const quoted = `'${text}'`;
        if (!events.isRefusal(quoted)) misses.push(quoted);
      }
    }
    assert.deepEqual(misses.slice(0, 12), [], `안내가 알려 준 거절 말이 안 잡혀요(${misses.length}개)`);
    // 손님이 실제로 쓰는 다른 거절 — 같은 마디 안에서 AI 말 뒤(조사 · 짧은 말을 건너) 거절 술어
    const REFUSALS = ["AI는 빼고 답해 주세요", "AI를 빼주세요", "AI 좀 빼고요", "에이아이는 빼고", "인공지능 빼고", "AI는 쓰지 말아 주세요", "AI로 답하지 마세요", "AI 안 써주세요", "AI 답변 거부합니다", "AI 거절", "AI 원하지 않아요",
      "AI 빼 고", "A.I 빼고", "A I 빼고", "인공지능 말고 사람이 답해주세요", "AI 사용 안 했으면 해요", "AI 싫어요", "AI 답장은 원치 않아요", "AI 제외해 주세요", "ai없이 부탁해요", "챗봇 말고 사장님이 답해주세요"];
    for (const text of REFUSALS) {
      const w = await makeWorld();
      await w.open("u_r");
      const answer = await w.say("u_r", text);
      assert.deepEqual(answer, { status: 200, body: events.syncReplyBody(copy.TALK_CUSTOMER.refusedAck) }, `거절 확인 한 줄: ${text}`);
      assert.equal((await w.threadOf("u_r"))?.aiChoice, "refused", `거절: ${text}`);
      assert.deepEqual(await w.draft("u_r"), { kind: "refused" }, `초안 안 씀: ${text}`);
      assert.equal(w.calls.length, 0, `AI 호출 0: ${text}`);
    }
    // 거절이 아닌 말 — 'ai' 앞이 영문자(Thai · Chai · Dubai) · AI 에 대한 물음 · 다른 것을 빼 달라는 말
    const NOT_REFUSALS = ["Thai 빼고 주문할게요", "Chai 없이 라떼만요", "Dubai 말고 서울 배송", "sai싫어요", "에어프라이 빼고", "AI가 쓴 답인가요?", "AI 추천 메뉴 있나요", "양파 빼고 주세요", "빼고 싶은 재료가 있어요", "AI 안 쓰나요?", "AI로 만든 케이크 사진 말고 실물 사진 있나요?"];
    for (const text of NOT_REFUSALS) {
      assert.ok(!events.isRefusal(text), `거절 아님: ${text}`);
      const w = await makeWorld();
      await w.open("u_n");
      assert.deepEqual(await w.say("u_n", text), { status: 200, body: null }, `혼자 답하지 않음: ${text}`);
      assert.equal((await w.threadOf("u_n"))?.aiChoice, "notice", `거절 아님: ${text}`);
    }
    // 확인 답은 대화마다 한 번(대조 9) — 되풀이한 거절은 적기만 한다
    const w = await makeWorld();
    await w.open("u_again");
    assert.ok((await w.say("u_again", "AI 빼고")).body, "첫 거절에는 확인 한 줄");
    assert.deepEqual(await w.say("u_again", "AI 빼고요"), { status: 200, body: null }, "되풀이한 거절에는 확인을 다시 보내지 않는다");
    assert.deepEqual(await w.say("u_again", "AI 빼 주세요"), { status: 200, body: null });
    assert.deepEqual((await dirs(w.store, (await w.threadOf("u_again"))!.id)).filter((line) => line.startsWith("auto")), [`auto:${copy.TALK_CUSTOMER.refusedAck.slice(0, 12)}`]);
  });

  await rule("11) 보내기 — 한 대화에 보내기는 하나씩(겹치면 톡톡 호출 1번) · 같은 누름의 다시 시도는 다시 보내지 않음 · 보낸 뒤 기록 실패는 '보냈어요' · 사장님 답에는 알림 · 갔는지 모름은 대화에 남고 echo 가 오면 보냄으로", async () => {
    // 겹친 보내기(두 탭 · 두 기기) — 톡톡 호출 1번 · 보낸 줄 1줄 · 다른 하나는 '다른 화면에서 보내는 중'
    const w = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
    await w.open("u_d"); await w.say("u_d", "문의요");
    // 보내기 API 가 답하는 동안 다른 요청이 들어온다(겹침)
    w.hooks.onSend = () => new Promise((resolve) => setTimeout(resolve, 80));
    const both = await Promise.allSettled([w.reply("u_d", "답입니다"), w.reply("u_d", "답입니다")]);
    w.hooks.onSend = undefined;
    assert.equal(w.sent.length, 1, "톡톡 보내기 API 는 한 번만");
    assert.deepEqual((await dirs(w.store, (await w.threadOf("u_d"))!.id)).filter((line) => line.startsWith("out")), ["out:답입니다"], "보낸 줄 하나");
    assert.deepEqual(both.map((item) => item.status).sort(), ["fulfilled", "rejected"]);
    const busy = both.find((item) => item.status === "rejected") as PromiseRejectedResult;
    assert.equal((busy.reason as Error).message, "SEND_BUSY");
    assert.ok(copy.TALK_ROUTE_MESSAGES.SEND_BUSY, "겹침 한 줄");
    // 보내기 API 가 바로 답해 겹치지 않은 두 번 누름(번호 없음) — 같은 글이 방금 나갔으면 다시 보내지 않는다
    const quick = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, quick.deps);
    await quick.open("u_q"); await quick.say("u_q", "문의요");
    await Promise.allSettled([quick.reply("u_q", "답입니다"), quick.reply("u_q", "답입니다")]);
    await quick.reply("u_q", "답입니다").catch(() => null);
    assert.equal(quick.sent.length, 1, "방금 나간 같은 글은 다시 보내지 않는다");
    assert.equal((await dirs(quick.store, (await quick.threadOf("u_q"))!.id)).filter((line) => line.startsWith("out")).length, 1);
    quick.clock.at += talkConfig.TALKTALK_LIMITS.sendLeaseMs + 1;
    await quick.reply("u_q", "답입니다");
    assert.equal(quick.sent.length, 2, "시간이 지나면 같은 글도 새 답이다");
    // 같은 누름의 다시 시도(끊긴 요청) — 같은 sendId 면 다시 보내지 않고 대화를 돌려준다
    await w.say("u_d", "하나 더요");
    await w.reply("u_d", "네 알겠어요", "11111111-1111-4111-8111-111111111111");
    const again = await w.reply("u_d", "네 알겠어요", "11111111-1111-4111-8111-111111111111");
    assert.equal(w.sent.length, 2, "같은 누름은 두 번 보내지 않는다");
    assert.equal(again.messages.filter((message) => message.dir === "out" && message.text === "네 알겠어요").length, 1);
    // 사장님 답은 손님이 대화창을 떠난 뒤 가는 말이다 — 알림(options.notification)을 붙인다(문서 readme 'send 이벤트' 세 번째 경우)
    assert.ok(w.sent.every((input) => input.notify === true), "사장님 답에는 알림");
    const bodies: unknown[] = [];
    await sendModule.sendTalkText({ key: KEY, user: "u", text: "t", notify: true }, { fetch: (async (_url: string | URL | Request, init?: RequestInit) => { bodies.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ success: true, resultCode: "00" }), { status: 200 }); }) as typeof fetch, env: {} });
    assert.deepEqual(bodies[0], { event: "send", user: "u", textContent: { text: "t" }, options: { notification: true } });
    // 손님 글에 바로 답하는 안내 · 거절 확인(같은 응답 몸)에는 알림을 붙이지 않는다
    assert.deepEqual(events.syncReplyBody("x"), { event: "send", textContent: { text: "x" } });

    // 보내기는 됐는데 바로 뒤 기록이 DB 오류 — 던지지 않고 '보냈어요'(다시 누르게 하지 않는다)
    let broken = false;
    const flaky = await makeWorld({
      wrap: (store) => ({
        ...store,
        setMessageState: async (...args: Parameters<TalkStore["setMessageState"]>) => { if (broken) throw new Error("CS_TALKTALK_STORE"); return store.setMessageState(...args); },
        patchOwner: async (...args: Parameters<TalkStore["patchOwner"]>) => { if (broken) throw new Error("CS_TALKTALK_STORE"); return store.patchOwner(...args); },
        listMessages: async (...args: Parameters<TalkStore["listMessages"]>) => { if (broken) throw new Error("CS_TALKTALK_STORE"); return store.listMessages(...args); },
        releaseSend: async (...args: Parameters<TalkStore["releaseSend"]>) => { if (broken) throw new Error("CS_TALKTALK_STORE"); return store.releaseSend(...args); },
      }),
    });
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, flaky.deps);
    await flaky.open("u_f"); await flaky.say("u_f", "문의요");
    flaky.hooks.onSend = async () => { broken = true; };
    const kept = await flaky.reply("u_f", "답입니다", "22222222-2222-4222-8222-222222222222");
    assert.equal(flaky.sent.length, 1);
    assert.ok(kept.messages.some((message) => message.dir === "out" && message.text === "답입니다"), "돌려준 대화에 보낸 답이 있다");
    flaky.hooks.onSend = undefined; broken = false;
    flaky.clock.at += 60_000;
    await flaky.reply("u_f", "답입니다", "22222222-2222-4222-8222-222222222222");
    assert.equal(flaky.sent.length, 1, "기록이 실패했던 누름을 다시 해도 다시 보내지 않는다");
    // 보내기 전에 적지 못하면 보내지 않는다(손님에게 가지 않았으니 다시 해도 된다)
    const noWrite = await makeWorld({ wrap: (store) => ({ ...store, addMessage: async (...args: Parameters<TalkStore["addMessage"]>) => { if (args[1].dir === "out") throw new Error("CS_TALKTALK_STORE"); return store.addMessage(...args); } }) });
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, noWrite.deps);
    await noWrite.open("u_g"); await noWrite.say("u_g", "문의요");
    await assert.rejects(() => noWrite.reply("u_g", "답입니다"));
    assert.equal(noWrite.sent.length, 0, "적지 못하면 보내지 않는다");
    await noWrite.reply("u_g", "답입니다").catch(() => null);
    assert.equal(noWrite.sent.length, 0);

    // 갔는지 모름(시간 넘음) — 대화에 '갔는지 모름'으로 남고 다시 누를 수 있다 · echo 가 오면 보냄으로
    for (const [what, sourceId] of [["출처 없는 echo", undefined], ["챗봇 echo", 7]] as const) {
      const u = await makeWorld();
      await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, u.deps);
      await u.open("u_u"); await u.say("u_u", "문의요");
      u.outcomes.push({ ok: false, code: "unknown" });
      await rejects(() => u.reply("u_u", "늦은 답"), "SEND_UNKNOWN");
      const unknown = (await u.view("u_u")).messages.filter((message) => message.dir === "out");
      assert.deepEqual(unknown.map((message) => [message.text, message.state]), [["늦은 답", "unknown"]], `${what}: 대화에 갔는지 모름으로`);
      await u.echo("u_u", "늦은 답", sourceId);
      const settled = (await u.view("u_u")).messages;
      assert.deepEqual(settled.filter((message) => message.dir === "out").map((message) => [message.text, message.state]), [["늦은 답", "done"]], `${what}: echo 가 오면 보냄`);
      assert.equal(settled.filter((message) => message.dir === "partner").length, 0, `${what}: 상담사 답으로 다시 적지 않는다`);
    }
    // 보내는 중으로 적힌 줄이 오래 남으면(보낸 뒤 서버가 끊김) 화면에는 '갔는지 모름'
    const stuck = await makeWorld();
    await stuck.open("u_s"); await stuck.say("u_s", "문의요");
    await stuck.store.addMessage((await stuck.threadOf("u_s"))!.id, { dir: "out", text: "끊긴 답", aiOk: false, state: "sending", sendId: null }, NOW);
    assert.equal((await stuck.view("u_s")).messages.at(-1)?.state, "sending");
    stuck.clock.at += talkConfig.TALKTALK_LIMITS.sendLeaseMs + 1;
    assert.equal((await stuck.view("u_s")).messages.at(-1)?.state, "unknown");
    // 실패(확실히 안 감)는 대화에 남기지 않는다
    const nope = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, nope.deps);
    await nope.open("u_x"); await nope.say("u_x", "문의요");
    nope.outcomes.push({ ok: false, code: "failed" });
    await rejects(() => nope.reply("u_x", "안 간 답"), "SEND_FAILED");
    assert.equal((await nope.view("u_x")).messages.filter((message) => message.dir === "out").length, 0);
    await nope.reply("u_x", "안 간 답");
    assert.equal(nope.sent.length, 2, "실패 뒤에는 다시 보낼 수 있다(잠금이 풀린다)");
  });

  await rule("12) echo — 우리 답의 echo 는 어떤 차례 · 길이 · 빈 줄이어도 우리 답과 같은 줄(상담사 답 두 번 없음)", async () => {
    const w = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
    await w.open("u_e"); await w.say("u_e", "내일 케이크 예약돼요?");
    // (a) echo 가 보내기 API 답보다 먼저 도착
    w.hooks.onSend = async (input) => { await w.echo("u_e", input.text); };
    await w.reply("u_e", "네, 가능해요. 몇 시에 오실까요?");
    w.hooks.onSend = undefined;
    // (b) 1,000자 넘는 답 · (c) 빈 줄 셋 이상인 답 · 앞뒤 빈칸 · 줄바꿈 모양
    for (const text of ["가".repeat(1500), "안녕하세요\n\n\n\n내일 뵐게요", "  앞뒤 빈칸  ", "줄바꿈\r\n모양"]) {
      await w.say("u_e", "또 질문");
      await w.reply("u_e", text);
      await w.echo("u_e", text);
    }
    const lines = await dirs(w.store, (await w.threadOf("u_e"))!.id);
    assert.deepEqual(lines.filter((line) => line.startsWith("partner")), [], `상담사 답으로 다시 적힘: ${lines.join(" / ")}`);
    assert.equal(lines.filter((line) => line.startsWith("out")).length, 5, "우리 답 다섯 줄");
    // 상담사가 같은 글을 직접 보낸 것(sourceId 1)은 늘 상담사 답
    await w.echo("u_e", "또 질문 고마워요", 1);
    assert.equal((await dirs(w.store, (await w.threadOf("u_e"))!.id)).filter((line) => line.startsWith("partner")).length, 1);
  });

  await rule("13) standby — 상담사가 응대 중인 손님 말은 적기만(AI 초안 없음) · 그 뒤 open 에도 안내 없음", async () => {
    const w = await makeWorld();
    await w.open("u_sb", { standby: true });
    assert.deepEqual(await w.open("u_sb"), { status: 200, body: null }, "standby 로 열었던 대화는 다시 open 해도 안내 없음");
    await w.say("u_sb2", "상담원님 아까 그 건이요", { standby: true });
    assert.deepEqual(await w.open("u_sb2"), { status: 200, body: null }, "마지막 손님 말이 standby 면 안내 없음");
    assert.deepEqual(await dirs(w.store, (await w.threadOf("u_sb2"))!.id), [`in:${"상담원님 아까 그 건이요".slice(0, 12)}`], "AI 에 갈 수 없는 말로 적는다");
    assert.deepEqual(await w.draft("u_sb2"), { kind: "skipped", why: "standby" });
    assert.equal(w.calls.length, 0, "AI 호출 0");
    assert.ok(copy.TALK_UI.standby, "사장님에게 보일 한 줄");
    // 안내를 받은 뒤 standby 로 온 말도 AI 에 가지 않는다
    await w.open("u_sb3"); await w.say("u_sb3", "예약 바꾸려고요", { standby: true });
    assert.deepEqual(await w.draft("u_sb3"), { kind: "skipped", why: "standby" });
    // 상담사가 끝내고(standby 없음) 손님이 다시 말하면 다시 AI 초안
    await w.say("u_sb3", "그리고 주차 되나요?");
    assert.equal((await w.draft("u_sb3")).kind, "ready");
    // standby 가 풀린 뒤 처음 open 하면 안내(아직 안 받았으면)
    await w.say("u_sb2", "이제 다른 질문이요");
    assert.ok((await w.open("u_sb2")).body, "standby 가 풀리면 안내");
  });

  await rule("14) 표시 줄 — 스티커 · 사진 · 카드 · 안심번호는 손님 글이 아니다(AI 에 가지 않는다) · 안심번호는 사장님이 걸 수 있게 번호를 보여 준다", async () => {
    const w = await makeWorld();
    await w.open("u_vp");
    await w.post({ event: "send", user: "u_vp", textContent: { text: "050719003814,2026-12-30", inputType: "vphone" } });
    const lines = await dirs(w.store, (await w.threadOf("u_vp"))!.id);
    assert.ok(lines[1].startsWith("in:") && !lines[1].startsWith("in+ai"), `안심번호는 표시 줄: ${lines[1]}`);
    const shown = (await w.view("u_vp")).messages[1].text;
    assert.ok(shown.includes("050719003814") && shown.includes("2026-12-30"), `번호와 기한이 보인다: ${shown}`);
    assert.deepEqual(await w.draft("u_vp"), { kind: "skipped", why: "no_message" });
    assert.equal(w.calls.length, 0);
    for (const [content, want] of [[{ text: "", inputType: "sticker" }, copy.TALK_UI.sticker], [{ text: "이상한 값", inputType: "vphone" }, copy.TALK_UI.vphoneOnly]] as const)
      assert.deepEqual(events.readMessage({ textContent: content }), { text: want, plain: false });
  });

  await rule("15) 받는 길 — 꺼짐 · 틀린 열쇠 모양은 무엇을 보내도 404(크기 검사보다 먼저) · 크기는 바이트로 · 한도를 넘으면 더 읽지 않음", async () => {
    const route = await import("../app/api/inbound/talktalk/[token]/route");
    const saved = process.env.CS_TALKTALK_ENABLED;
    const call = async (token: string, body: BodyInit, headers: Record<string, string> = {}) => (await route.POST(new Request(`https://oneulstart.com/api/inbound/talktalk/${token}`, { method: "POST", body, headers, ...(typeof body === "string" ? {} : { duplex: "half" }) } as RequestInit), { params: Promise.resolve({ token }) })).status;
    const shaped = "A".repeat(43);
    const small = JSON.stringify({ event: "send", user: "u1", textContent: { text: "hi" } });
    try {
      process.env.CS_TALKTALK_ENABLED = "";
      assert.equal(await call(shaped, small), 404);
      assert.equal(await call(shaped, "x".repeat(70_000)), 404, "꺼짐 · 큰 몸도 404");
      assert.equal(await call(shaped, small, { "content-length": "999999" }), 404, "꺼짐 · 길이 머리말만 커도 404");
      process.env.CS_TALKTALK_ENABLED = "1";
      assert.equal(await call("zz", "x".repeat(70_000)), 404, "틀린 열쇠 모양 · 큰 몸도 404");
      assert.equal(await call(shaped, small), 404, "없는 열쇠");
      assert.equal(await call(shaped, "x".repeat(70_000)), 413, "켜짐 · 모양 맞는 열쇠 · 큰 몸은 413");
      // 글자 수가 아니라 바이트 — 한글 30,000자는 글자로는 한도 안이지만 바이트로는 90KB
      const hangul = JSON.stringify({ event: "send", user: "u1", textContent: { text: "가".repeat(30_000) } });
      assert.ok(hangul.length < talkConfig.TALKTALK_LIMITS.bodyBytes && new TextEncoder().encode(hangul).byteLength > talkConfig.TALKTALK_LIMITS.bodyBytes);
      assert.equal(await call(shaped, hangul), 413, "바이트로 잰다");
      // 길이 머리말이 없어도 한도를 넘으면 더 읽지 않는다
      let pulled = 0;
      const chunk = new TextEncoder().encode("x".repeat(10_000));
      const stream = new ReadableStream<Uint8Array>({ pull(controller) { pulled++; if (pulled > 100) controller.close(); else controller.enqueue(chunk); } });
      assert.equal(await call(shaped, stream), 413);
      assert.ok(pulled <= Math.ceil(talkConfig.TALKTALK_LIMITS.bodyBytes / chunk.byteLength) + 2, `한도에서 멈춘다(${pulled}번 읽음)`);
    } finally {
      process.env.CS_TALKTALK_ENABLED = saved;
    }
  });

  await rule("16) 보관 — 스위치와 상관없이 기한대로 · 마지막 손님 말 · 보낸 답으로 재고(open 은 기한을 밀지 않는다) · 손님 말이 없는 대화는 30일", async () => {
    const { db, asked } = retentionDb();
    assert.deepEqual(await retention.purgeExpiredTalkThreads(db, NOW), { deleted: 3 }, "스위치가 꺼진 채로(process.env 꺼짐)도 지운다");
    assert.ok(!asked.some((line) => line.includes("updated_at")), `다시 open 으로 바뀌는 updated_at 으로 재지 않는다: ${asked.join(" / ")}`);
    const year = new Date(NOW - LEAD_RETENTION_UNHANDLED_DAYS * 86_400_000).toISOString();
    assert.ok(asked.some((line) => line.includes(`last_in_at<${year}`) && line.includes(`or(last_out_at.is.null,last_out_at.lt."${year}")`)), `손님 말 · 보낸 답 둘 다 1년 전: ${asked.join(" / ")}`);
    const month = new Date(NOW - talkConfig.TALKTALK_LIMITS.silentThreadDays * 86_400_000).toISOString();
    assert.ok(talkConfig.TALKTALK_LIMITS.silentThreadDays <= 30);
    assert.ok(asked.some((line) => line.includes("last_in_at is null") && line.includes(`created_at<${month}`)), `손님 말이 없는 대화는 짧게: ${asked.join(" / ")}`);
    assert.ok(asked.includes("delete:t1,t2,t3"));
    // 표가 아직 없는 곳(마이그레이션 전)은 조용히 넘어간다
    const missing = { from: () => ({ select: () => { const self: Record<string, unknown> = { lt: () => self, is: () => self, or: () => self, limit: async () => ({ data: null, error: { code: "42P01" } }) }; return self; } }) } as unknown as SupabaseClient;
    assert.deepEqual(await retention.purgeExpiredTalkThreads(missing, NOW), { deleted: 0, reason: "no_table" });
    // open 은 손님 말 · 보낸 답 시각을 바꾸지 않는다 — 다시 열어도 기한이 밀리지 않는다
    const w = await makeWorld();
    await w.open("u_o");
    const first = (await w.threadOf("u_o"))!;
    w.clock.at += 86_400_000;
    await w.open("u_o"); await w.open("u_o", {}, null);
    const later = (await w.threadOf("u_o"))!;
    assert.deepEqual([later.lastInAt, later.lastOutAt, later.updatedAt], [first.lastInAt, first.lastOutAt, first.updatedAt], "다시 open 해도 그대로");
  });

  await rule("17) 화면 — 답 글 칸은 글 길이에 맞춰 자란다(줄 수 어림 없음) · 연결 칸 단계에 번호", () => {
    const thread = strip(read("components/talktalk-thread.tsx"));
    assert.ok(!/line\.length \/ \d+/.test(thread), "한 줄 글자 수로 줄 수를 어림하지 않는다");
    assert.match(thread, /scrollHeight/, "글 칸 높이를 글 높이에 맞춘다");
    const rules = read("scripts/ui-rules.d/talktalk.mjs");
    assert.match(rules, /scrollHeight > area\.clientHeight/, "화면 규칙: 글 칸 마지막 줄이 잘리지 않는다");
    assert.match(rules, /list-item/, "화면 규칙: 연결 칸 단계에 번호");
    assert.match(read("components/talktalk-connect.module.css"), /\.steps li \{[^}]*display: list-item/);
  });

  /* ---------- 독립 대조 2차(2026-12-20 PR #965 FAIL) — 지적마다 그 지적이 어긴 일반 규칙을 칸으로 ---------- */

  /** 거절이어야 하는 말 — 안내를 받은 손님이 보내면: 확인 한 줄 · 거절로 적힘 · 초안 안 씀 · AI 호출 0 */
  const expectRefused = async (text: string, misses: string[]) => {
    const w = await makeWorld();
    await w.open("u_r");
    const answer = await w.say("u_r", text);
    const ok = JSON.stringify(answer) === JSON.stringify({ status: 200, body: events.syncReplyBody(copy.TALK_CUSTOMER.refusedAck) })
      && (await w.threadOf("u_r"))?.aiChoice === "refused" && (await w.draft("u_r")).kind === "refused" && w.calls.length === 0;
    if (!ok) misses.push(text);
  };
  /** 거절이 아닌 말 — 안내를 받은 손님이 보내도: 자동 답 없음 · 거절로 안 적힘 */
  const expectNotRefused = async (text: string, misses: string[]) => {
    const w = await makeWorld();
    await w.open("u_n");
    const answer = await w.say("u_n", text);
    if (answer.body !== null || (await w.threadOf("u_n"))?.aiChoice !== "notice" || events.isRefusal(text, { afterNotice: true })) misses.push(text);
  };

  await rule("18) 거절 — [AI 빼고] 단추가 먼저(우리 code 로 온 말은 글과 상관없이 거절) · 안내가 단추와 글 두 길을 말한다 · 다른 단추는 글로 판단 (대조 2차 1)", async () => {
    const w = await makeWorld();
    const notice = await w.open("u_btn");
    const body = notice.body as { textContent?: { text?: string; quickReply?: { buttonList?: Array<{ type: string; data: { title: string; code: string } }> } } } | null;
    const buttons = body?.textContent?.quickReply?.buttonList ?? [];
    assert.deepEqual(buttons, [{ type: "TEXT", data: { title: copy.TALK_CUSTOMER.refuseButton, code: talkConfig.TALKTALK_REFUSE_CODE } }], "안내 아래 빠른 답 단추(문서: textContent.quickReply.buttonList · TEXT · title · code)");
    assert.ok(copy.TALK_CUSTOMER.refuseButton.length <= 10, "퀵 버튼 글은 10자까지(문서)");
    assert.ok(talkConfig.TALKTALK_REFUSE_CODE.length <= 1000, "code 는 1,000자까지(문서)");
    assert.ok(copy.TALK_CUSTOMER.noticeRefuse.includes(`[${copy.TALK_CUSTOMER.refuseButton}]`), "안내 글이 단추를 말한다");
    assert.ok(/'[^']+'라고 보내/.test(copy.TALK_CUSTOMER.noticeRefuse), "안내 글이 글로 거절하는 법도 말한다");
    assert.ok(!/(합니다|습니다)/.test(copy.TALK_CUSTOMER.noticeRefuse), "해요체");
    // 홈페이지 안내(VISITOR_NOTICE)와 같은 약속 — 자동 가리기 · 민감 판별은 놓칠 수 있어, 민감한 글은 손님이 먼저 고른다 · 가리기는 '일부 남을 수 있어요'
    assert.match(copy.TALK_CUSTOMER.noticeRefuse, /민감/, "민감한 내용이면 단추를 누르라고 말한다");
    assert.match(copy.TALK_CUSTOMER.noticeItems, /일부 남을 수 있어요/, "가리기는 일부 남을 수 있다고 말한다");
    assert.ok(!/주소는 가려요|이름은 가려요|모두 가려요/.test(copy.TALK_CUSTOMER.noticeItems), "가리기가 다 된다고 약속하지 않는다(번호 · 메일만)");
    // 단추로 온 말 — 글이 무엇이든 거절(손님 화면의 단추 글이 바뀌어 와도)
    for (const text of [copy.TALK_CUSTOMER.refuseButton, "아무 글", "예약 되나요?"]) {
      const v = await makeWorld();
      await v.open("u_b");
      const pressed = await v.post({ event: "send", user: "u_b", textContent: { text, code: talkConfig.TALKTALK_REFUSE_CODE, inputType: "button" } });
      assert.deepEqual(pressed, { status: 200, body: events.syncReplyBody(copy.TALK_CUSTOMER.refusedAck) }, `단추 → 확인 한 줄(단추 없음): ${text}`);
      assert.equal((await v.threadOf("u_b"))?.aiChoice, "refused");
      assert.deepEqual(await v.draft("u_b"), { kind: "refused" });
      assert.equal(v.calls.length, 0, "AI 호출 0");
    }
    // 다른 단추(다른 code)는 글로 판단한다
    const other = await makeWorld();
    await other.open("u_o");
    await other.post({ event: "send", user: "u_o", textContent: { text: "케이크 예약할게요", code: "SOMETHING_ELSE", inputType: "button" } });
    assert.equal((await other.threadOf("u_o"))?.aiChoice, "notice", "다른 단추는 거절이 아니다");
    // 확인 답에는 단추를 달지 않는다 · 안내는 단추 하나만
    assert.equal(events.syncReplyBody(copy.TALK_CUSTOMER.refusedAck).textContent.quickReply, undefined);
  });

  await rule("19) 거절 — 글 거절은 표 하나로 만든 문법: AI 말 × 조사 × 술어(표끼리 곱한 칸 전부) · 안내가 쓴 동사('AI에 보내' → '보내지 마세요') · 대조가 준 말 전부 · 사람 찾기 · 홀로 쓴 거절은 안내 뒤만 (대조 2차 1)", async () => {
    // (가) 표끼리 곱한 칸 — 문법이 표에서만 만들어지는지
    const AIS = ["AI", "ai", "A.I.", ...copy.REFUSAL_WORDS.ai];
    const misses: string[] = [];
    let cells = 0;
    for (const ai of AIS) for (const particle of ["", ...copy.REFUSAL_WORDS.particles]) for (const predicate of copy.REFUSAL_WORDS.predicates) {
      cells++;
      const text = `${ai}${particle} ${predicate}요`;
      if (!events.isRefusal(text)) misses.push(text);
    }
    assert.ok(cells > 5000, `곱한 칸 ${cells}`);
    assert.deepEqual(misses.slice(0, 12), [], `표끼리 곱한 거절이 안 잡혀요(${misses.length}/${cells})`);
    // (나) 안내가 실제로 쓴 동사 — 안내 글에서 읽어 '…지 마세요' 꼴을 만든다
    const used = /AI(에게|한테|에|로)\s*([가-힣]+)/.exec(copy.TALK_CUSTOMER.noticeLead);
    assert.ok(used, `안내 글에서 AI 뒤 동사를 읽어요: ${copy.TALK_CUSTOMER.noticeLead}`);
    const verb = used![2];
    const taughtMisses: string[] = [];
    for (const particle of [used![1], "에", "에게", "한테", "에는", "한테는"]) for (const ending of ["지 마세요", "지 말아 주세요", "지 마요", "지마세요", "지 말아요"]) for (const [lead, tail] of [["", ""], ["제 메시지는 ", ". 예약 되나요?"], ["", " 내일 케이크 예약돼요?"]] as const) {
      const text = `${lead}AI${particle} ${verb}${ending}${tail}`;
      if (!events.isRefusal(text)) taughtMisses.push(text);
    }
    assert.deepEqual(taughtMisses.slice(0, 8), [], `안내가 쓴 동사로 한 거절이 안 잡혀요(${taughtMisses.length})`);
    // (다) 대조가 준 말 전부 + 사람 찾기(브리프) + 지은 변형 — 받는 길을 지나 확인 한 줄 · 거절 · AI 0
    const GIVEN = [
      "제 메시지는 AI에 보내지 마세요. 예약 되나요?", "AI에 보내지 마세요", "AI한테 보내지 마세요", "AI에게 넘기지 마세요", "AI 전송 거부",
      "AI 동의 안 해요", "AI 동의하지 않습니다", "AI 안 쓸래요", "AI 안쓸게요", "ai 뺄게요", "AI 필요 없어요", "AI 안돼요", "AI 안 돼", "AI 사절", "AI 말구",
      "GPT 빼고", "챗GPT 쓰지 마세요", "봇 말고 사람", "사람이 답해 주세요",
      "사람이랑 상담할게요", "상담사 연결해 주세요", "직원 연결 부탁해요", "사람이 직접 답해 주세요", "사장님이 직접 답변해 주세요", "자동응답 말고 사람이요",
      "chatgpt 말고요", "지피티 쓰지 마요", "AI에는 제 글 보내지 말아 주세요", "인공지능한테 넘기지 마세요", "AI 거부할게요", "에이아이 싫어요", "챗봇은 됐어요",
      // 대조 스크립트(review-tt2/break1 S3)가 넣어 본 말
      "AI 답변 받기 싫어요", "AI 삭제해주세요", "AI 초안 안 써도 돼요", "AI 전송 안 해주셨으면 해요", "클로드에 보내지 마세요", "AI NO", "no AI", "AI x", "기계 말고 사람이요",
      "AI 꺼 주세요", "AI 끄고 답해 주세요", "노 AI요", "AI 안 썼으면 좋겠어요",
    ];
    const givenMisses: string[] = [];
    for (const text of GIVEN) await expectRefused(text, givenMisses);
    assert.deepEqual(givenMisses, [], "대조 · 브리프가 준 거절이 안 잡혀요");
    // (라) 홀로 쓴 거절 — 안내를 보낸 대화에서만(안내에 대한 대답이다)
    const ALONE = ["동의하지 않습니다", "동의 안 해요", "거부할게요", "동의하지 않아요", "아니요, 동의 안 함", "저는 거부합니다", "거절할게요", "동의 못 해요"];
    const aloneMisses: string[] = [];
    for (const text of ALONE) {
      await expectRefused(text, aloneMisses);
      if (events.isRefusal(text)) aloneMisses.push(`안내 없이도 거절로 잡힘: ${text}`);
      const v = await makeWorld();
      assert.deepEqual(await v.say("u_x", text), { status: 200, body: null });
      if ((await v.threadOf("u_x"))?.aiChoice !== "notice") aloneMisses.push(`안내 전 홀로 말이 거절로: ${text}`);
    }
    assert.deepEqual(aloneMisses, [], "홀로 쓴 거절");
    // 대조 T3b — '동의하지 않습니다' 뒤 질문은 AI 에 가지 않는다
    const t3 = await makeWorld();
    await t3.open("u_t3"); await t3.say("u_t3", "동의하지 않습니다"); await t3.say("u_t3", "내일 예약 되나요");
    assert.deepEqual(await t3.draft("u_t3"), { kind: "refused" });
    assert.equal(t3.calls.length, 0, "AI 호출 0");
  });

  await rule("20) 거절 아님 — 물음 · 조건 · 두 번 부정 · '없이' 뒤 기간 · '사용 안내' · 다른 것을 빼 달라는 말은 거절이 아니다 · 확인 답은 안내를 보낸 대화에서만 (대조 2차 5)", async () => {
    const NOT = [
      // 대조가 준 말
      "AI 답변 없이 3일째예요 언제 답 주시나요", "인공지능 사용 안내 주세요", "ai는 싫지 않아요", "AI 없이도 되나요?", "AI 사용 안 하면 오래 걸려요?",
      // 지은 변형
      "AI 빼지 마세요", "AI 빼도 되나요?", "AI 없이 며칠 걸려요?", "AI 답변 없이 이틀째예요", "AI 답 없이 벌써 일주일이에요", "인공지능 사용 안내 부탁해요", "AI 싫진 않아요",
      "로봇 청소기 말고 다른 선물 있나요", "AI 안 쓰면 더 걸리나요?", "AI 빼면 오래 걸려요?", "AI 안 쓰나요?", "AI는 거부 안 해요", "AI 쓰는 거 싫지는 않아요",
      "사람이 답하나요?", "상담사 연결되나요?", "동의 안내 다시 보내 주세요", "AI 동의 안내 봤어요", "봇치 말고 다른 맛 있어요?",
      "AI 빼면 하루 걸려요?", "AI 빼면 해결돼요?", "AI 없이도 돼요?", "커피 말고 사장님 추천 메뉴요", "AI note 있나요", "AI 끄지 마세요", "AI x2 속도요", "AI 안 쓰면 안 돼요?", "Noah AI 수업 있어요",
    ];
    const misses: string[] = [];
    for (const text of NOT) await expectNotRefused(text, misses);
    assert.deepEqual(misses, [], "거절이 아닌데 거절로 잡혀요");
    // 안내를 받지 않은 손님(open 없이)의 거절 — 거절로 적지만 확인 답은 보내지 않는다(대조 5)
    const w = await makeWorld();
    assert.deepEqual(await w.say("u_quiet", "AI 빼고 답해 주세요"), { status: 200, body: null }, "안내 전이면 확인 답 없음");
    assert.equal((await w.threadOf("u_quiet"))?.aiChoice, "refused", "그래도 거절은 적는다");
  });

  await rule("21) 안내 · 거절 확인은 한 번 — 같은 손님의 open · 거절이 거의 동시에 와도(조건부 update 로 잡은 쪽만) · 거절은 말보다 먼저 적는다 (대조 2차 6 · 9)", async () => {
    const w = await makeWorld();
    const [a, b] = await Promise.all([w.open("u1"), w.open("u1")]);
    assert.equal([a.body, b.body].filter(Boolean).length, 1, "안내 응답은 하나");
    const thread = (await w.threadOf("u1"))!;
    assert.equal((await w.store.listMessages(thread.id)).filter((message) => message.dir === "notice").length, 1, "안내 줄은 하나");
    await w.say("u1", "문의드려요");
    const [c, d] = await Promise.all([w.say("u1", "AI 빼고"), w.say("u1", "AI 빼고요")]);
    assert.equal([c.body, d.body].filter(Boolean).length, 1, "확인 응답은 하나");
    assert.equal((await w.store.listMessages(thread.id)).filter((message) => message.dir === "auto").length, 1, "확인 줄은 하나");
    // 거절은 말보다 먼저 — 받은 말이 적히는 그 순간 대화 줄은 이미 거절
    const seen: string[] = [];
    const v = await makeWorld({ wrap: (store) => ({ ...store, addMessage: async (...args: Parameters<TalkStore["addMessage"]>) => { if (args[1].dir === "in") seen.push(String((await store.threadById(args[0], "site-1"))?.aiChoice)); return store.addMessage(...args); } }) });
    await v.open("u2"); await v.say("u2", "AI 빼고 답해 주세요");
    assert.deepEqual(seen, ["refused"], "거절 말을 적을 때 이미 거절");
    // 한계(대조 7): 안내는 응답 몸에 실은 때 보낸 것으로 친다 — 실제로 손님에게 보였는지는 알 수 없다(주석으로 적어 둔다)
    assert.match(read("lib/cs-talktalk/inbound.ts"), /한계\(대조 7\)/);
  });

  await rule("22) 초안 — AI 를 부르는 동안 거절 · 만 14세 미만이 되면 초안을 버린다(DB 에도 없음) · 마지막 손님 말이 standby 면 앞선 말로도 초안 안 씀 (대조 2차 9 · 10)", async () => {
    for (const [what, during] of [
      ["거절 글", async (w: Awaited<ReturnType<typeof makeWorld>>) => { await w.say("u_d", "AI 빼고요"); }],
      ["거절 단추", async (w: Awaited<ReturnType<typeof makeWorld>>) => { await w.post({ event: "send", user: "u_d", textContent: { text: "AI 빼고", code: talkConfig.TALKTALK_REFUSE_CODE, inputType: "button" } }); }],
      ["만 14세 미만", async (w: Awaited<ReturnType<typeof makeWorld>>) => { await w.open("u_d", {}, true); }],
    ] as const) {
      const w = await makeWorld();
      await w.open("u_d"); await w.say("u_d", "케이크 예약 되나요");
      let fired = false;
      w.setAnswer(() => GOOD);
      const draftDeps = { ...w.draftDeps, complete: async (input: { system: string; user: string }) => { w.calls.push(input); if (!fired) { fired = true; await during(w); } return GOOD; } };
      const state = await draftModule.draftTalkReply(PROJECT, OWNER, (await w.threadOf("u_d"))!.id, {}, draftDeps);
      assert.ok(state.kind === "refused" || (state.kind === "skipped" && state.why === "minor"), `${what}: ${JSON.stringify(state)}`);
      const row = (await w.threadOf("u_d"))!;
      assert.equal(row.draft, null, `${what}: 초안이 DB 에 남으면 안 돼요`);
      assert.notEqual(row.draftStatus, "ready", what);
    }
    // standby — 안내 → 손님 말 → 상담사가 잡은 말(standby): 앞선 말로도 초안을 쓰지 않는다
    const s = await makeWorld();
    await s.open("u_s"); await s.say("u_s", "영업시간이 어떻게 되나요?"); await s.say("u_s", "상담원님 아까 그 건이요", { standby: true });
    assert.deepEqual((await s.view("u_s")).reply, { kind: "skipped", why: "standby" });
    assert.deepEqual(await s.draft("u_s"), { kind: "skipped", why: "standby" });
    assert.equal(s.calls.length, 0, "AI 호출 0");
  });

  await rule("23) 보내기 — echo 가 '보냄'으로 확인한 줄은 시간 넘음이 덮지 않고 그 요청은 성공 · '보냈어요'는 실제로 보냈을 때만(새 손님 말 뒤 같은 글은 보낸다 · 갔는지 모름인 누름의 다시 시도는 SEND_UNKNOWN) · 겹침 뒤에도 같은 번호 (대조 2차 2 · 3 · 13)", async () => {
    // (2) echo 가 먼저 와서 '보냄' → 보내기 API 는 시간 넘음
    const w = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
    await w.open("u_e"); await w.say("u_e", "내일 예약돼요?");
    w.hooks.onSend = async (input) => { await w.echo("u_e", input.text); };
    w.outcomes.push({ ok: false, code: "unknown" });
    const done = await w.reply("u_e", "네 가능해요", "33333333-3333-4333-8333-333333333333");
    w.hooks.onSend = undefined;
    assert.deepEqual(done.messages.filter((message) => message.dir === "out").map((message) => message.state), ["done"], "보냄으로 남는다");
    assert.ok(done.thread.answeredAt, "그 요청은 성공 — 답한 것으로");
    await w.reply("u_e", "네 가능해요", "44444444-4444-4444-8444-444444444444");
    assert.equal(w.sent.length, 1, "방금 보낸 같은 글을 새 누름으로 다시 눌러도 한 번");
    // (3 가) "네"를 보낸 뒤 30초 안에 손님 새 말 → 다시 "네"(다른 누름)는 새 차례라 보낸다
    const a = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, a.deps);
    await a.open("u_a"); await a.say("u_a", "내일 2시 돼요?");
    await a.reply("u_a", "네", "55555555-5555-4555-8555-555555555555");
    a.clock.at += 5_000;
    await a.say("u_a", "그럼 3시도 돼요?");
    const second = await a.reply("u_a", "네", "66666666-6666-4666-8666-666666666666");
    assert.equal(a.sent.length, 2, "새 손님 말 뒤의 같은 글은 보낸다");
    assert.equal(second.messages.filter((message) => message.dir === "out").length, 2);
    assert.deepEqual(second.reply, { kind: "none" }, "이번 차례도 답했다");
    // (3 나) 갔는지 모름으로 끝난 누름을 같은 번호로 다시(응답을 못 받은 화면) → SEND_UNKNOWN 그대로 · 보내지 않음
    const u = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, u.deps);
    await u.open("u_u"); await u.say("u_u", "문의요");
    u.outcomes.push({ ok: false, code: "unknown" });
    const press = "77777777-7777-4777-8777-777777777777";
    await rejects(() => u.reply("u_u", "늦은 답", press), "SEND_UNKNOWN");
    await rejects(() => u.reply("u_u", "늦은 답", press), "SEND_UNKNOWN");
    assert.equal(u.sent.length, 1, "같은 누름은 다시 보내지 않는다");
    assert.equal((await u.threadOf("u_u"))?.answeredAt, null, "갔는지 모름은 답한 것이 아니다");
    // 한계: 보내는 중으로 남은 누름(보낸 뒤 기록 실패 · 서버 끊김)은 같은 번호로 다시 눌러도 다시 보내지 않고, 그 줄은 화면에 '갔는지 모름'으로 보인다
    const stuck = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, stuck.deps);
    await stuck.open("u_s"); await stuck.say("u_s", "문의요");
    await stuck.store.addMessage((await stuck.threadOf("u_s"))!.id, { dir: "out", text: "끊긴 답", aiOk: false, state: "sending", sendId: press }, NOW);
    stuck.clock.at += talkConfig.TALKTALK_LIMITS.sendLeaseMs + 1;
    const stuckView = await stuck.reply("u_s", "끊긴 답", press);
    assert.equal(stuck.sent.length, 0, "다시 보내지 않는다");
    assert.deepEqual(stuckView.messages.filter((message) => message.dir === "out").map((message) => message.state), ["unknown"], "화면에는 갔는지 모름");
    // (13) 화면 — 겹침(SEND_BUSY)이면 누름 번호를 지킨다
    const thread = strip(read("components/talktalk-thread.tsx"));
    assert.match(thread, /if \(code && code !== "SEND_BUSY"\) sendId\.current = null;/, "겹침 뒤에는 같은 번호");
    assert.match(thread, /if \(mine && mine\.state !== "done"\) \{ setNote\(TALK_UI\.sendUnknown\); return; \}/, "화면은 보낸 줄이 보냄일 때만 '보냈어요'");
  });

  await rule("24) 보내기 결과 — 보낸 뒤일 수 있는 실패(끊김 · 5xx · 2xx 인데 결과 없음)는 '갔는지 모름'으로 대화에 남는다 · 확실히 안 간 것(4xx · 결과 코드 실패 · 3xx)만 지운다 (대조 2차 4)", async () => {
    const cases: Array<[string, typeof fetch, "unknown" | "failed"]> = [
      ["끊김", (async () => { throw new TypeError("socket hang up"); }) as typeof fetch, "unknown"],
      ["502", (async () => new Response("bad gateway", { status: 502 })) as typeof fetch, "unknown"],
      ["504", (async () => new Response(JSON.stringify({}), { status: 504 })) as typeof fetch, "unknown"],
      ["200 JSON 아님", (async () => new Response("<html></html>", { status: 200 })) as typeof fetch, "unknown"],
      ["400 결과 없음", (async () => new Response("{}", { status: 400 })) as typeof fetch, "failed"],
      ["결과 99", (async () => new Response(JSON.stringify({ success: false, resultCode: "99" }), { status: 200 })) as typeof fetch, "failed"],
    ];
    for (const [what, fake, want] of cases) {
      const outcome = await sendModule.sendTalkText({ key: KEY, user: "u", text: "t" }, { fetch: fake, env: {} });
      assert.deepEqual(outcome, { ok: false, code: want }, what);
      const w = await makeWorld();
      await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
      await w.open("u_x"); await w.say("u_x", "문의요");
      w.outcomes.push(outcome);
      await rejects(() => w.reply("u_x", "답이에요"), want === "unknown" ? "SEND_UNKNOWN" : "SEND_FAILED");
      const outs = (await w.view("u_x")).messages.filter((message) => message.dir === "out").map((message) => message.state);
      assert.deepEqual(outs, want === "unknown" ? ["unknown"] : [], `${what}: 대화에 ${want === "unknown" ? "'갔는지 모름'으로 남는다" : "남지 않는다"}`);
    }
  });

  await rule("25) echo — 갔는지 모름이 echo 로 보냄이 되면 답한 때 · 마지막으로 보낸 때도(그 뒤 손님 말이 없을 때만) · 한 줄에 출처 없는 echo 는 하나(그 뒤 같은 글은 파트너센터 답) (대조 2차 11)", async () => {
    const w = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
    await w.open("u_e"); await w.say("u_e", "문의요");
    w.outcomes.push({ ok: false, code: "unknown" });
    await rejects(() => w.reply("u_e", "늦은 답"), "SEND_UNKNOWN");
    w.clock.at += 1_000;
    await w.echo("u_e", "늦은 답");
    const row = (await w.threadOf("u_e"))!;
    assert.ok(row.answeredAt && row.lastOutAt, "echo 로 보냄이 되면 답한 것으로");
    assert.equal((await server.listTalkInbox(OWNER, w.deps)).find((item) => item.id === row.id)?.answeredAt, row.answeredAt, "목록에서 '답할 문의'가 아니다");
    // 그 뒤 손님 말이 왔으면 답한 것으로 치지 않는다
    const v = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, v.deps);
    await v.open("u_v"); await v.say("u_v", "문의요");
    v.outcomes.push({ ok: false, code: "unknown" });
    await rejects(() => v.reply("u_v", "늦은 답"), "SEND_UNKNOWN");
    await v.say("u_v", "답 주셨나요?");
    await v.echo("u_v", "늦은 답");
    assert.equal((await v.threadOf("u_v"))?.answeredAt, null, "새 손님 말은 아직 답하지 않았다");
    assert.deepEqual((await v.view("u_v")).messages.filter((message) => message.dir === "out").map((message) => message.state), ["done"]);
    // 우리 답의 echo(출처 없음)를 맞춘 뒤 사장님이 파트너센터에서 같은 글을 따로 보냄 → 그 echo 는 파트너센터 답으로 적는다
    const p = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, p.deps);
    await p.open("u_p"); await p.say("u_p", "문의요");
    await p.reply("u_p", "감사합니다");
    await p.echo("u_p", "감사합니다");
    await p.say("u_p", "또 문의요");
    await p.echo("u_p", "감사합니다");
    const lines = await dirs(p.store, (await p.threadOf("u_p"))!.id);
    assert.deepEqual(lines.filter((line) => line.startsWith("partner")), ["partner:감사합니다"], `두 번째 같은 글 echo 는 파트너센터 답: ${lines.join(" / ")}`);
  });

  await rule("26) 보관 — 말마다 홈페이지 문의와 같은 기한(답이 나간 지 92일 · 만든 지 365일 — lead-retention.ts 에서 읽음) · 받는 길은 대화 줄을 먼저 고쳐 말 적기가 실패해도 목록에 뜬다 (대조 2차 8 · 12)", async () => {
    const { db, asked } = retentionDb();
    await retention.purgeExpiredTalkThreads(db, NOW);
    const call = asked.find((line) => line.startsWith(`rpc:${retention.MESSAGE_PURGE}:`));
    assert.ok(call, `말 단위 정리 함수를 부른다: ${asked.join(" / ")}`);
    const args = JSON.parse(call!.slice(`rpc:${retention.MESSAGE_PURGE}:`.length)) as Record<string, string>;
    assert.equal(args.answered_before, new Date(NOW - LEAD_RETENTION_AFTER_HANDLED_DAYS * 86_400_000).toISOString(), "답이 나간 지 92일");
    assert.equal(args.created_before, new Date(NOW - LEAD_RETENTION_UNHANDLED_DAYS * 86_400_000).toISOString(), "만든 지 365일");
    assert.ok(!/\b(92|365)\b/.test(strip(read("lib/cs-talktalk/retention.ts"))), "숫자를 직접 적지 않는다(lead-retention.ts 에서 읽는다)");
    const sql = read("supabase/migrations/20261220060000_cs_talktalk.sql").toLowerCase();
    const fn = sql.slice(sql.indexOf("create or replace function public.talktalk_purge_old_messages"));
    for (const part of ["dir in ('out', 'partner') and created_at < answered_before", "m.created_at < created_before or (a.upto is not null and m.seq <= a.upto)", "security definer", "set search_path = ''"])
      assert.ok(fn.includes(part), `정리 함수: ${part}`);
    assert.ok(sql.includes("revoke all on function public.talktalk_purge_old_messages(timestamptz, timestamptz, integer) from public, anon, authenticated"), "손님 열쇠로 못 부름");
    assert.ok(sql.includes("grant execute on function public.talktalk_purge_old_messages(timestamptz, timestamptz, integer) to service_role"));
    assert.ok(sql.includes("add column if not exists echoed boolean not null default false"), "여러 번 돌려도 안전");
    const { MIGRATION_CHECKS } = await import("../lib/schema-readiness");
    const check = MIGRATION_CHECKS.find((item) => item.file === "20261220060000_cs_talktalk.sql")!;
    assert.ok(check.functions?.includes("talktalk_purge_old_messages") && check.columns?.some(([table, column]) => table === "talktalk_messages" && column === "echoed"), "DB 준비 점검");
    // (12) 받은 말 적기가 실패해도 대화 줄(받은 때 · 마지막 글)은 먼저 고쳐져 목록에 뜬다
    const w = await makeWorld({ wrap: (store) => ({ ...store, addMessage: async (...args: Parameters<TalkStore["addMessage"]>) => { if (args[1].dir === "in") throw new Error("CS_TALKTALK_STORE"); return store.addMessage(...args); } }) });
    await w.open("u_l");
    await w.say("u_l", "케이크 예약 되나요").catch(() => null);
    const listed = await server.listTalkInbox(OWNER, w.deps);
    assert.ok(listed.some((item) => item.lastText === "케이크 예약 되나요"), "목록에 뜬다");
  });

  await rule("27) 안내 말투 — 4번 줄은 톡톡 손님에게 맞는 짧은 해요체(이미지 생성 얘기 없음 · 합니다체 없음) · 받는 곳 기록 보관 날 수는 처리방침에서 읽는다 (대조 2차 14)", () => {
    const days = talkRetentionDays();
    assert.match(days, /^\d+$/, "처리방침에서 '최대 N일'을 읽는다");
    const line = NOTICE.split("\n").find((item) => item.startsWith("4."))!;
    assert.ok(line.includes(`최대 ${days}일`), line);
    assert.ok(!/이미지|합니다|습니다|입니다/.test(line), `4번 줄: ${line}`);
    assert.ok(line.length <= 90, `짧게(${line.length}자)`);
    for (const item of NOTICE.split("\n").slice(1)) assert.ok(!/(합니다|습니다)\.?$/.test(item.trim()), `해요체: ${item}`);
  });

  /* ---------- 독립 대조 3차(2026-12-20 PR #965 FAIL) — 거절은 표 곱하기가 아니라 '닻 + 신호' ---------- */

  await rule("28) 거절 — 닻(AI 말) + 같은 마디의 신호(어간만 · 뒤는 무엇이든) · 홀로 쓴 거절은 안내 바로 뒤 말만 · 사람은 기계와 견줄 때만 · 'AI 말고 ○○'는 ○○ 가 사람일 때만 · 표는 copy.ts 한 곳 (대조 3차)", async () => {
    // (가) 대조가 준 거절 — 받는 길을 지나 확인 한 줄 · 거절 · 초안 안 씀 · AI 0 (open 뒤 첫 말 = 안내 바로 뒤)
    const BLOCK = [
      // 홀로 쓴 거절
      "동의 안 합니다", "동의안합니다", "아니요 동의 안 합니다", "동의 하지 않습니다",
      // 합니다체
      "AI 동의 안 합니다", "AI 사용 안 합니다", "AI 안 씁니다", "AI 안 됩니다", "AI에 안 보냅니다",
      // 지 않 · 았으면
      "AI에 보내지 않았으면 좋겠어요", "AI에 보내지 않았으면 합니다", "AI에 안 보냈으면 좋겠어요", "AI에 보내지 않으셨으면 합니다", "AI 쓰지 않았으면 좋겠습니다", "AI 쓰지 않겠습니다",
      // 권고
      "AI 답변 받고 싶지 않아요", "AI 처리 거부합니다", "보내지 마세요",
      // 그 밖
      "아니요", "제 글 보내지 마세요", "빼 주세요", "비동의", "미동의", "동의 X", "동의 거부", "AI 답변 안 받을게요", "AI 활용 거부", "AI가 답하는 거 싫어요",
      "AI에 보내는 거 싫어요", "AI 답변 사양합니다", "AI 반대", "AI 노", "AI 빼줄래요?", "AI는 좀 빼주시면 안될까요",
      // 애매하면 안전한 쪽 — 'AI 빼고 …'는 늘 거절
      "AI 빼고 다른 수업은 뭐가 있어요?",
      // 대조 스크립트(review-tt3/refuse.mts)의 생김새 · 사람 찾기
      "ΑΙ 빼고", "ＡＩ 빼고", "AI\n빼고", "직접 답해 주세요", "상담사 연결", "상담원 연결해주세요",
    ];
    // (나) 지은 변형 — 신호의 뿌리마다(어미 · 띄어쓰기 · 합니다체 · 지 않 · 았으면 · 겠 · 부탁 물음)
    const ROOTS: Record<string, string[]> = {
      빼: ["AI는 빼 주시면 좋겠어요", "AI 빼주실래요?", "ai좀빼줘요", "인공지능은 빼고 답해 주셨으면 해요"],
      제외: ["AI 제외 부탁드려요", "AI는 제외해 주실 수 있나요?"],
      삭제: ["AI 삭제요"],
      그만: ["AI 그만 쓰세요", "AI 이제 그만요"],
      거부: ["AI 거부요", "AI 사용 거부할게요"],
      거절: ["AI 거절합니다", "AI는 거절할래요"],
      반대: ["AI 사용 반대합니다", "AI 반대해요"],
      사양: ["AI는 사양할게요"],
      사절: ["AI 답변 사절합니다"],
      금지: ["AI 금지요", "AI 사용 금지해 주세요"],
      싫: ["AI 싫거든요", "AI는 좀 싫네요", "AI가 쓰는 건 싫어요"],
      끄: ["AI 꺼줘요", "AI 끄면 좋겠어요", "AI 기능 꺼 주세요"],
      비동의: ["AI 사용 비동의합니다", "AI 부동의"],
      됐어: ["AI는 됐어요"],
      stop: ["AI stop", "AI STOP please"],
      안: ["AI 안 써요", "AI 안쓸래요", "AI는 안 썼으면 해요", "AI 사용은 안 하는 걸로 해 주세요", "AI에 안 보내셨으면 합니다", "AI 안 써 주실 수 있나요?"],
      않: ["AI에 보내지 않으면 좋겠어요", "AI 쓰지 않으셨으면 해요", "AI 이용하지 않겠습니다", "AI 사용하지 않기를 바랍니다"],
      못: ["AI 동의 못 해요"],
      "지 마": ["AI로 답 쓰지 마요", "AI한테 넘기지 말아요", "AI 쓰지 말았으면 해요"],
      원치: ["AI 원치 않음", "AI 답변 원하지 않습니다", "AI 사용을 원하지 않아요"],
      "필요 없": ["AI는 필요없습니다", "AI 필요 없을 것 같아요"],
      없이: ["AI 없이 해 주세요", "AI 없이 사장님이 답해 주세요"],
      끝말: ["AI x요", "AI NO요", "AI 노노", "노 AI요", "no ai please"],
      바꾸는말: ["AI 말고요", "챗봇 말고 사장님이요", "AI 대신 사람이 답해 주세요", "자동 응답 대신 직원 연결 부탁해요", "기계 말고 사람이요"],
      사람: ["사람이 직접 답변해 주셨으면 해요", "사람이랑 얘기하고 싶어요", "사람으로 연결해 주세요", "상담사랑 통화할게요", "직접 대답해 주세요", "사장님이 직접 응대해 주세요"],
      생김새: ["ＡＩ빼고요", "Α.Ι 빼고", "A.I. 쓰지 마세요", "'AI 빼고'라고요", "AI요? 빼 주세요"],
    };
    const misses: string[] = [];
    for (const text of [...BLOCK, ...Object.values(ROOTS).flat()]) await expectRefused(text, misses);
    assert.deepEqual(misses, [], `거절인데 안 잡혀요(${misses.length})`);

    // (다) 거절이 아닌 말 — 대조가 준 말 전부 + 지은 변형(안내를 받은 손님이 첫 말로 보내도)
    const NOT = [
      // 사장님 · 직원 말(물음 · 지난 일 · 감사 · 뒤에 이름씨)
      "사장님 상담 가능한가요?", "직원 상담 받고 싶어요", "사장님 상담 예약하고 싶어요", "직원 상담 후 결제하나요?", "사장님 답해 주셔서 감사해요", "직원 답장해 주셔서 감사합니다",
      "사장님 답변해주신 내용 확인했어요", "사장님 봐주세요 사진 보냈어요", "사장님 얘기하신 대로 입금했어요", "직원 연결 케이블 있나요", "주인 상담",
      // '○○ 말고 · 대신 · 빼고 사람' — ○○ 가 AI 말이 아니다
      "택배 말고 사람이 직접 배달해주나요", "커피 말고 사람 많은 시간 알려주세요", "케이크 대신 사람 수대로 컵케이크 될까요", "단체 빼고 사람 몇 명",
      // AI 가 물건 · 주제
      "AI 제외한 상품 추천해 주세요", "AI 삭제 방법 알려주세요", "자동 응답 말고 영업시간 알려주세요", "챗봇 말고 카톡으로 문의해도 되나요", "GPT 말고 클로드 강의도 있나요",
      "AI 안 쓰는 세탁기 있나요", "AI 필요 없는 모델 가격", "AI 안 되는 모델인가요", "AI 사용 안 하는 곳인가요?", "노 AI 스피커 있나요", "AI x 삼성 콜라보 제품 있나요",
      // 대조 스크립트(review-tt3/refuse.mts)의 다른 말
      "AI 스피커 말고 다른 거 있나요", "AI 카메라 빼고 얼마예요", "AI 상담 안 해주나요", "no 설탕 ai", "에이아이 뺄셈 교재", "ai 제외하고 4명이요", "AI 답 안 왔어요",
      "AI는 안 하시나요", "AI 거절 못 해요", "AI 답변 못 받았어요", "AI가 거부감 들지 않게 설명해주는 수업인가요", "AI 싫어하는 분들도 쓰기 쉬운가요", "봇 제외 몇 명이에요",
      // 지은 변형
      "AI 스피커 빼고 얼마예요?", "AI 세탁기 말고 일반 세탁기 있나요", "GPT 강의 빼고 수업 뭐 있어요?", "노 AI 노트북 있나요", "AI 안 들어간 제품 있나요", "AI 기능 없는 모델 있나요",
      "AI 제외된 가격 알려주세요", "AI 안 쓰시나요?", "AI 꺼도 되나요?", "AI 빼면 더 늦나요?", "AI 사용 거부도 되나요?", "AI 답이 안 와요", "AI 답변 못 받았는데요",
      "AI 싫지 않습니다", "AI 반대하지 않아요", "AI 끄지 말아 주세요", "AI 제외하고 3명이요", "봇 빼고 몇 명이에요?", "AI 말고 메뉴 추천 부탁해요", "챗봇 말고 전화로 해도 되나요?",
      "GPT 대신 클로드 수업 있어요?", "사람 많은 시간 알려주세요", "사장님 답장 잘 받았어요", "직원분 연결 감사합니다", "상담사분 친절했어요", "사람이 직접 만든 케이크인가요?",
      "AI 안내문 받았어요", "AI 초안 봤어요", "AI 도안 주세요", "AI 좋아요 양파 빼고 주세요", "네", "네 알겠어요", "안녕하세요", "안녕하세요 예약 문의요",
    ];
    const notMisses: string[] = [];
    for (const text of NOT) await expectNotRefused(text, notMisses);
    assert.deepEqual(notMisses, [], `거절이 아닌데 거절로 잡혀요(${notMisses.length})`);

    // (라) 홀로 쓴 거절은 안내 바로 뒤 말만 — 안내 전 · 대화 첫 말 · 안내 뒤 몇 분이 지난 둘째 말은 거절이 아니다
    const FIRST = ["원하지 않는 상품이 왔어요 교환해주세요", "싫어하는 재료 빼주실 수 있나요", "거절당한 카드 다시 결제해도 되나요", "거부감 없이 먹을 수 있는 맛인가요",
      "저 원치 않게 두 번 결제됐어요", "사절지 인쇄 되나요", "동의 못 받은 사진도 인화되나요", "아니요", "동의 안 합니다", "싫어요"];
    const aloneMisses: string[] = [];
    for (const text of FIRST) {
      const v = await makeWorld();
      if ((await v.say("u_f", text)).body !== null || (await v.threadOf("u_f"))?.aiChoice !== "notice") aloneMisses.push(`대화 첫 말(안내 전): ${text}`);
      if (events.isRefusal(text)) aloneMisses.push(`안내 바로 뒤가 아닌데 거절: ${text}`);
    }
    for (const text of FIRST.slice(0, 7)) if (events.isRefusal(text, { afterNotice: true })) aloneMisses.push(`안내 바로 뒤라도 다른 일을 말하는 글: ${text}`);
    const late = await makeWorld();
    await late.open("u_late"); await late.say("u_late", "예약 문의요");
    late.clock.at += talkConfig.TALKTALK_LIMITS.refusalAloneWindowMs + 1;
    await late.say("u_late", "아니요");
    if ((await late.threadOf("u_late"))?.aiChoice !== "notice") aloneMisses.push("안내 뒤 둘째 말이고 몇 분 지난 '아니요'가 거절로");
    const soon = await makeWorld();
    await soon.open("u_soon"); await soon.say("u_soon", "예약 문의요");
    soon.clock.at += 60_000;
    await soon.say("u_soon", "아니요");
    if ((await soon.threadOf("u_soon"))?.aiChoice !== "refused") aloneMisses.push("안내 1분 뒤 '아니요'는 안내의 대답(거절)");
    const first = await makeWorld();
    await first.open("u_first");
    first.clock.at += 86_400_000;
    await first.say("u_first", "동의 안 합니다");
    if ((await first.threadOf("u_first"))?.aiChoice !== "refused") aloneMisses.push("안내 뒤 첫 말은 하루 뒤라도 안내의 대답(거절)");
    assert.deepEqual(aloneMisses, [], `홀로 쓴 거절은 안내 바로 뒤만: ${aloneMisses.join(" / ")}`);

    // (마) 안내가 쓴 동사('AI에 보내') — 안내 글에서 읽어 홀로 쓴 '…지 마세요'도 잡힌다
    const verb = /AI(?:에게|한테|에|로)\s*([가-힣]+)/.exec(copy.TALK_CUSTOMER.noticeLead)![1];
    for (const text of [`${verb}지 마세요`, `제 글 ${verb}지 마세요`, `${verb}지 말아 주세요`]) assert.ok(events.isRefusal(text, { afterNotice: true }), `안내 동사로 한 홀로 거절: ${text}`);

    // (바) 표는 copy.ts 한 곳 — 읽는 법(events.ts)에 거절 낱말 · 물건 말 · 홀로 쓴 말이 없다
    const code = strip(read("lib/cs-talktalk/events.ts"));
    for (const word of ["거부", "거절", "싫", "빼", "사양", "비동의", "스피커", "세탁기", "아니요", "필요", "상담사", "사람"]) assert.ok(!code.includes(word), `events.ts 에 표 낱말 '${word}'`);
  });

  await rule("29) 받는 길 · 보내기 — 안내를 잡은 뒤 적기가 실패해도 안내 몸은 간다 · 안 간 실패라도 echo 가 이미 '보냄'으로 바꿨으면 성공 · 틀린 키 표시는 보낸 키가 지금 키일 때만 · 나이는 받은 때 · 모르는 나이는 AI 없음 · 키 칸은 가림 (대조 3차 3 · 4 · 7)", async () => {
    // (3) 안내를 잡은 뒤 말 적기가 실패 — 안내 몸은 그래도 돌려준다(몸이 곧 안내다)
    const w = await makeWorld({ wrap: (store) => ({ ...store, addMessage: async (...args: Parameters<TalkStore["addMessage"]>) => { if (args[1].dir === "notice") throw new Error("CS_TALKTALK_STORE"); return store.addMessage(...args); } }) });
    const opened = await w.open("u_n");
    assert.ok((opened.body as { textContent?: { text?: string } } | null)?.textContent?.text?.includes(copy.TALK_CUSTOMER.noticeTitle), "안내 몸은 간다");
    assert.ok((await w.threadOf("u_n"))?.noticeAt, "안내 보낸 때와 몸이 맞다");
    // (4) 확실히 안 간 실패(99)인데 그 사이 echo 가 '보냄'으로 바꿨다 → 보낸 것으로 끝낸다
    const e = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, e.deps);
    await e.open("u_e"); await e.say("u_e", "내일 돼요?");
    e.hooks.onSend = async (input) => { await e.echo("u_e", input.text); };
    e.outcomes.push({ ok: false, code: "failed" });
    const done = await e.reply("u_e", "네 돼요", "88888888-8888-4888-8888-888888888888");
    e.hooks.onSend = undefined;
    assert.deepEqual(done.messages.filter((message) => message.dir === "out").map((message) => message.state), ["done"], "echo 가 확인한 답은 남는다");
    assert.ok(done.thread.answeredAt, "그 요청은 성공");
    // (7) 틀린 키 — 보내는 사이 사장님이 새 키를 넣었으면 '다시 넣기'로 덮지 않는다
    const k = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, k.deps);
    await k.open("u_k"); await k.say("u_k", "문의요");
    k.hooks.onSend = async () => { await server.saveTalkKey(PROJECT, OWNER, `${KEY}x`, ORIGIN, k.deps); };
    k.outcomes.push({ ok: false, code: "key_invalid" });
    await rejects(() => k.reply("u_k", "답"), "KEY_INVALID");
    assert.equal((await k.store.connectionBySite("site-1"))?.keyState, "ok", "새 키는 그대로");
    const k2 = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, k2.deps);
    await k2.open("u_k"); await k2.say("u_k", "문의요");
    k2.outcomes.push({ ok: false, code: "key_invalid" });
    await rejects(() => k2.reply("u_k", "답"), "KEY_INVALID");
    assert.equal((await k2.store.connectionBySite("site-1"))?.keyState, "invalid", "같은 키면 다시 넣기로");
    // (7) 나이는 받은 때 — 만 14세 미만일 때 온 말은 뒤에 나이가 바뀌어도 AI 에 가지 않는다 · 모르는 나이는 AI 없음
    const a = await makeWorld();
    await a.open("u_a");
    const thread = (await a.threadOf("u_a"))!;
    await a.store.patchInbound(thread.id, { age: "under14" }, NOW);
    await a.say("u_a", "내일 예약 돼요?");
    await a.store.patchInbound(thread.id, { age: "ok" }, NOW);
    const lines = await a.store.listMessages(thread.id);
    assert.equal(lines.filter((message) => message.dir === "in" && message.aiOk).length, 0, "받은 때 만 14세 미만이면 AI 에 갈 수 없다");
    assert.notEqual((await a.draft("u_a")).kind, "ready");
    assert.equal(a.calls.length, 0, "AI 호출 0");
    const u = await makeWorld();
    await u.open("u_u"); await u.say("u_u", "문의요");
    const uThread = (await u.threadOf("u_u"))!;
    await u.store.patchInbound(uThread.id, { age: "unknown" }, NOW);
    assert.deepEqual(server.talkReplyStateOf((await u.threadOf("u_u"))!, await u.store.listMessages(uThread.id), NOW, true), { kind: "skipped", why: "before_notice" }, "모르는 나이는 AI 없음");
    // (7) 보관 — '답'은 보냄인 줄만 · 대화의 홈페이지는 연결의 홈페이지와 같다(겹친 외래 키)
    const sql = read("supabase/migrations/20261220060000_cs_talktalk.sql").toLowerCase();
    assert.ok(sql.includes("created_at < answered_before and state = 'done'"), "보내는 중 · 갔는지 모름인 답은 '답'이 아니다(1년 기한)");
    assert.ok(sql.includes("unique (site_id, id)") && sql.includes("foreign key (site_id, connection_id) references public.talktalk_connections(site_id, id)"), "겹친 외래 키");
    assert.ok(!read("lib/cs-talktalk/config.ts").includes("TALKTALK_NOTICE_VERSION"), "쓰지 않는 안내 판 값은 지운다");
    // (7) 키 칸은 가린다 · 보기 단추
    const connect = strip(read("components/talktalk-connect.tsx"));
    assert.match(connect, /type=\{showKey \? "text" : "password"\}/, "키 칸은 password");
    assert.match(connect, /TALK_CONNECT\.showKey/, "보기 단추");
  });

  await rule("30) 같은 글 30초 안 다시 누름 — 보내지 않고 성공으로 돌려주되 돌려준 보기에 '이번 누름은 보내지 않았음'(notSent repeat) · 같은 번호 다시 시도 · 손님 새 말 뒤는 그 칸 없음 · 화면은 글 칸을 남기고 '보냈어요'를 띄우지 않는다 (대조 3차 5)", async () => {
    // 새 누름 번호 · 번호 없음 — resolve · 보낸 수 1 · notSent
    for (const second of ["99999999-9999-4999-8999-999999999999", undefined]) {
      const w = await makeWorld();
      await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
      await w.open("u_r"); await w.say("u_r", "내일 돼요?");
      const first = await w.reply("u_r", "네 돼요", "12121212-1212-4121-8121-121212121212");
      assert.equal(first.notSent, undefined, "처음 누름은 보냈다");
      w.clock.at += 5_000;
      const again = await w.reply("u_r", "네 돼요", second);
      assert.equal(w.sent.length, 1, `보낸 수 1(${second ?? "번호 없음"})`);
      assert.equal(again.notSent, "repeat", `돌려준 보기에 '보내지 않았음'(${second ?? "번호 없음"})`);
      assert.equal(JSON.parse(JSON.stringify({ view: again })).view.notSent, "repeat", "API 응답(JSON)에도 남는다");
    }
    // 같은 번호의 다시 시도(끊긴 요청) — 실제로 보낸 누름이라 그 칸이 없다
    const s = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, s.deps);
    await s.open("u_s"); await s.say("u_s", "내일 돼요?");
    const press = "13131313-1313-4131-8131-131313131313";
    await s.reply("u_s", "네 돼요", press);
    s.clock.at += 2_000;
    const retry = await s.reply("u_s", "네 돼요", press);
    assert.equal(s.sent.length, 1);
    assert.equal(retry.notSent, undefined, "같은 누름의 다시 시도에는 칸이 없다");
    // 손님 새 말 뒤 같은 글 — 보내고 칸이 없다
    const n = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, n.deps);
    await n.open("u_n"); await n.say("u_n", "2시 돼요?");
    await n.reply("u_n", "네", "14141414-1414-4141-8141-141414141414");
    n.clock.at += 5_000;
    await n.say("u_n", "3시도 돼요?");
    const next = await n.reply("u_n", "네", "15151515-1515-4151-8151-151515151515");
    assert.equal(n.sent.length, 2, "새 손님 말 뒤 같은 글은 보낸다");
    assert.equal(next.notSent, undefined);
    // 길은 보기를 그대로 돌려준다(칸을 떨어뜨리지 않는다)
    assert.match(read("app/api/projects/[projectId]/talktalk/threads/[threadId]/route.ts"), /\{ view: await sendTalkReply\(/, "PUT 은 보기 전체를 돌려준다");
    // 화면 — 그 칸이 오면 '보냈어요' · 글 칸 비우기보다 먼저 한 줄로 알리고 끝낸다
    const screen = strip(read("components/talktalk-thread.tsx"));
    const send = screen.slice(screen.indexOf("async function send()"));
    const guard = send.indexOf('if (data.view.notSent === "repeat") { setNote(TALK_UI.repeatNotSent); return; }');
    assert.ok(guard > 0, "notSent 이면 한 줄을 보이고 끝낸다");
    assert.ok(guard < send.indexOf('type("")') && guard < send.indexOf("setNote(TALK_UI.sent)"), "글 칸을 비우거나 '보냈어요'를 띄우기 전에");
    assert.ok(copy.TALK_UI.repeatNotSent.length > 0, "문구는 copy.ts");
  });

  /* ---------- 독립 대조 4차 지적(2026-12-20 PR #965 FAIL) — 지적마다 어긴 일반 규칙을 칸으로 ---------- */

  await rule("31) 판정은 자르기 전 글 전체로 — 거절 · 민감은 받은 글 전체를 본다 · 1,000자로 자르는 곳은 저장(talkTextKey) 하나뿐 · 판정 함수에는 자르기 전 글이 들어간다 · 긴 글 판정도 빠르다 (대조 4차 1 막음)", async () => {
    // 1,200자 넘는 글 끝의 'AI 빼고' — 확인 답 · 거절 · AI 0번
    const w = await makeWorld();
    await w.open("u_long");
    const long = "내일 단체 주문 관련해서 여쭤볼 게 있는데요 수량은 서른 개 정도이고요 ".repeat(30) + " AI 빼고 답해 주세요";
    assert.ok(long.length > 1200);
    const answered = await w.say("u_long", long);
    assert.equal((answered.body as { textContent?: { text?: string } } | null)?.textContent?.text, copy.TALK_CUSTOMER.refusedAck, "긴 글 끝의 'AI 빼고'도 확인 답");
    assert.equal((await w.threadOf("u_long"))!.aiChoice, "refused");
    assert.deepEqual(await w.draft("u_long"), { kind: "refused" });
    assert.equal(w.calls.length, 0, "AI 0번");
    // 저장은 1,000자(글자 단위)로 자른다 · 대화 줄의 마지막 글도 같은 자르기
    const lines = await w.store.listMessages((await w.threadOf("u_long"))!.id);
    const saved = lines.find((message) => message.dir === "in")!;
    assert.equal([...saved.text].length, talkConfig.TALKTALK_LIMITS.messageChars, "저장은 1,000자");
    assert.equal((await w.threadOf("u_long"))!.lastText, saved.text);
    // 민감한 말이 1,000자 뒤에만 있어도 — 초안을 쓰지 않는다(AI 0번)
    const s = await makeWorld();
    await s.open("u_sick_tail");
    await s.say("u_sick_tail", "내일 단체 주문 관련해서 여쭤볼 게 있는데요 수량은 서른 개 정도이고요 ".repeat(30) + " 그리고 제가 당뇨가 있어서 설탕은 빼 주세요");
    assert.deepEqual(await s.draft("u_sick_tail"), { kind: "skipped", why: "sensitive" }, "자른 뒤에만 남은 민감한 말도 본다");
    assert.equal(s.calls.length, 0, "AI 0번");
    // 읽기는 자르지 않는다 — 판정이 받는 글 전체를 본다
    const raw = "가".repeat(1500) + " AI 빼고";
    const event = events.readTalkEvent({ event: "send", user: "u1", textContent: { text: raw } });
    assert.ok(event.kind === "send" && event.text === raw, "readTalkEvent 는 글을 자르지 않는다");
    const echoed = events.readTalkEvent({ event: "echo", echoedEvent: "send", user: "u1", textContent: { text: raw } });
    assert.ok(echoed.kind === "echo" && echoed.text === raw, "echo 도 자르지 않는다(맞추기는 양쪽에 talkTextKey)");
    // 소스: 저장 글자 수(messageChars)는 talkTextKey 한 곳에서만 · 판정(isRefusal · sensitiveKind)에는 event.text(자르기 전)가 들어간다
    const source = strip(read("lib/cs-talktalk/events.ts"));
    const cuts = [...source.matchAll(/messageChars/g)];
    assert.equal(cuts.length, 1, "저장 자르기는 한 곳");
    const keyFn = source.slice(source.indexOf("export function talkTextKey("), source.indexOf("}", source.indexOf("export function talkTextKey(")));
    assert.match(keyFn, /cutChars\(.*messageChars\)/, "그 한 곳이 talkTextKey(글자 단위 자르기)");
    for (const other of ["inbound.ts", "server.ts", "draft.ts", "store.ts"]) assert.ok(!/TALKTALK_LIMITS\.messageChars/.test(strip(read(`lib/cs-talktalk/${other}`))), `${other} 는 저장 글자 수로 자르지 않는다`);
    const decide = source.slice(source.indexOf("export function decideTalkEvent("));
    assert.match(decide, /isRefusal\(event\.text,/, "거절 판정은 자르기 전 글");
    assert.match(decide, /sensitiveKind\(event\.text\)/, "민감 판정은 자르기 전 글");
    assert.ok(!/isRefusal\(\s*talkTextKey|sensitiveKind\(\s*talkTextKey|isRefusal\(\s*stored|sensitiveKind\(\s*stored/.test(decide), "잘린 글로 판정하지 않는다");
    const reader = source.slice(source.indexOf("export function readMessage("), source.indexOf("export const messageText"));
    assert.ok(!/talkTextKey|cutChars/.test(reader), "읽기(readMessage)는 자르지 않는다");
    // 긴 글(받는 몸 한도 안)도 판정이 빠르다 — 닻마다 둘레만 본다
    for (const text of ["ai ".repeat(21_000), "ai 말고 ".repeat(10_000), "ai " + "빼지".repeat(30_000), "a.i. ".repeat(12_000), "ai 빼 ".repeat(12_000), "사람이 ".repeat(15_000)]) {
      const started = performance.now();
      events.isRefusal(text, { afterNotice: true });
      const took = performance.now() - started;
      assert.ok(took < 1500, `긴 글 판정 ${Math.round(took)}ms(${text.slice(0, 8)}…)`);
    }
  });

  await rule("31b) 되풀이 긴 글 판정 비용 — 31 의 긴 글(같은 말 되풀이)마다 판정이 보통 손님 글 2000개(20가지 × 100번) 판정 시간의 2배 안 · 같은 둘레는 한 번만 판정(서버 빠르기와 상관없이 견주는 규칙 — 31 의 1500ms 기준에 여유를 남긴다)", () => {
    const SHORT = ["AI 빼고 답해 주세요", "ai 없이 부탁해요", "에이아이 말고 사람이요", "AI 추천 메뉴 있나요", "양파 빼고 주세요", "빼고 싶은 재료가 있어요", "내일 3시에 케이크 찾으러 가도 되나요?", "주차 되나요", "AI 스피커 말고 다른 거 있나요", "아니요",
      "동의 안 합니다", "상담원 연결해 주세요", "사장님이 직접 답해 주시면 좋겠어요", "AI로 만든 사진 말고 실제 사진 있나요?", "GPT 빼고", "답변은 사람이 해 주세요", "가격이 얼마인가요", "AI 동의 안 합니다", "예약 취소하고 싶어요", "기계 말고 사람이요"];
    const median = (run: () => void, times: number) => { const took: number[] = []; for (let i = 0; i < times; i++) { const t0 = performance.now(); run(); took.push(performance.now() - t0); } return took.sort((a, b) => a - b)[Math.floor(times / 2)]; };
    const plain = () => { for (let round = 0; round < 100; round++) for (const text of SHORT) events.isRefusal(text, { afterNotice: true }); };
    plain();
    const base = median(plain, 5);
    const slow: string[] = [];
    for (const text of ["ai ".repeat(21_000), "ai 말고 ".repeat(10_000), "ai " + "빼지".repeat(30_000), "a.i. ".repeat(12_000), "ai 빼 ".repeat(12_000), "사람이 ".repeat(15_000)]) {
      events.isRefusal(text.slice(0, 600), { afterNotice: true });
      const took = median(() => events.isRefusal(text, { afterNotice: true }), 3);
      if (took > base * 2) slow.push(`${JSON.stringify(text.slice(0, 8))}… ${took.toFixed(1)}ms(보통 글 2000개 ${base.toFixed(1)}ms의 ${(took / base).toFixed(1)}배)`);
    }
    assert.equal(slow.length, 0, `되풀이 긴 글 판정이 느려요:\n${slow.join("\n")}`);
  });

  await rule("32) 자르기는 글자(코드 포인트) 단위 — 반쪽 글자(짝 없는 UTF-16)가 남지 않는다 · lib/cs-* 에서 손님 글을 자르는 곳은 모두 cutChars 하나 (대조 4차 3)", async () => {
    const text = "가".repeat(999) + "😀" + "나";
    const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
    for (const cut of [events.cutChars(text, 1000), events.talkTextKey(text)]) {
      assert.ok(!lone.test(cut), "짝 없는 글자가 없다");
      assert.equal([...cut].length, 1000, "글자 1,000개");
      assert.ok(cut.endsWith("😀"), "이모지를 반으로 가르지 않는다");
    }
    assert.equal(events.cutChars("abc", 5), "abc");
    assert.equal(events.cutChars("😀😀😀", 2), "😀😀");
    // 받은 글에 이미 짝 없는 글자가 있으면 정리에서 버린다(데이터베이스가 그 JSON 을 거부한다)
    assert.ok(!lone.test(events.talkTextKey("가\ud83d나\ude00다")), "받은 글의 반쪽 글자도 버린다");
    const w = await makeWorld();
    await w.open("u_emoji");
    await w.say("u_emoji", text);
    const saved = (await w.store.listMessages((await w.threadOf("u_emoji"))!.id)).find((message) => message.dir === "in")!;
    assert.ok(!lone.test(saved.text) && !lone.test((await w.threadOf("u_emoji"))!.lastText ?? ""), "저장된 글 · 마지막 글에 반쪽 글자 없음");
    // 소스: lib/cs-* 아래 손님 글을 글자 수 한도로 자르는 곳은 cutChars(lib/cs-reply/text.ts) 하나뿐 — 홈페이지 문의 · 톡톡 · 카카오가 같은 함수
    assert.equal(events.cutChars, (await import("../lib/cs-reply/text")).cutChars, "톡톡의 cutChars 는 lib/cs-reply/text 의 그것");
    const dirs = readdirSync(path.join(ROOT, "lib")).filter((name) => name.startsWith("cs-"));
    assert.ok(dirs.includes("cs-talktalk") && dirs.includes("cs-reply"));
    for (const dir of dirs) {
      for (const file of readdirSync(path.join(ROOT, "lib", dir)).filter((name) => /\.tsx?$/.test(name))) {
        const body = strip(read(`lib/${dir}/${file}`)).replace(/export function cutChars\([\s\S]*?\n}/, "");
        const raw = [...body.matchAll(/\.(?:slice|substring|substr)\(\s*0\s*,\s*([^)]*)\)/g)].filter((match) => /chars/i.test(match[1]));
        assert.deepEqual(raw.map((match) => match[0]), [], `lib/${dir}/${file} — 글자 수로 자를 때는 cutChars`);
      }
    }
  });

  await rule("33) 홀로 거절은 안내의 대답일 때만 — 안내 뒤에 사장님 답(우리 화면에서 보낸 답 · 파트너센터 답)이 이미 있으면 5분 안이라도 홀로 쓴 '아니요 · 빼주세요 · 안 해요'는 사장님 물음의 대답이다 (대조 4차 4)", async () => {
    for (const [ask, answer] of [["매장에서 드시나요?", "아니요 포장이요"], ["양파 넣어 드릴까요?", "빼주세요"], ["주차하시나요?", "안 해요"], ["오늘 오실 수 있나요?", "안 돼요"]]) {
      const w = await makeWorld();
      await w.open("u_q");
      w.clock.at += 20_000; await w.say("u_q", "포장 되나요?");
      w.clock.at += 30_000; await w.echo("u_q", ask, 1);
      w.clock.at += 20_000; const result = await w.say("u_q", answer);
      assert.equal(result.body, null, `파트너센터 물음 '${ask}' 뒤 '${answer}'에 확인 답을 보내지 않는다`);
      assert.equal((await w.threadOf("u_q"))!.aiChoice, "notice", `'${answer}'는 거절이 아니다`);
    }
    const o = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, o.deps);
    await o.open("u_o");
    o.clock.at += 20_000; await o.say("u_o", "케이크 예약돼요?");
    o.clock.at += 30_000; await o.reply("u_o", "네 가능해요. 초 필요하세요?", "16161616-1616-4161-8161-161616161616");
    o.clock.at += 20_000; const after = await o.say("u_o", "아니요 괜찮습니다");
    assert.equal(after.body, null, "우리 화면에서 보낸 물음 뒤 '아니요 괜찮습니다'");
    assert.equal((await o.threadOf("u_o"))!.aiChoice, "notice");
    // 사장님 답이 없으면 그대로 — 안내 바로 뒤 홀로 쓴 거절은 거절(5분 안 · 첫 말)
    const n = await makeWorld();
    await n.open("u_n");
    n.clock.at += 20_000; await n.say("u_n", "포장 되나요?");
    n.clock.at += 30_000; const still = await n.say("u_n", "아니요");
    assert.equal((still.body as { textContent?: { text?: string } } | null)?.textContent?.text, copy.TALK_CUSTOMER.refusedAck, "사장님 답이 없으면 안내의 대답");
    // 거절 말(닻 + 신호)은 사장님 답 뒤에도 거절이다
    const a = await makeWorld();
    await a.open("u_a");
    a.clock.at += 20_000; await a.echo("u_a", "무엇을 도와드릴까요?", 1);
    a.clock.at += 20_000; await a.say("u_a", "AI 빼고 답해 주세요");
    assert.equal((await a.threadOf("u_a"))!.aiChoice, "refused", "'AI 빼고'는 언제든 거절");
  });

  await rule("34) 보내는 사이 온 손님 새 말 — 보내기가 성공해도 보내기를 시작한 뒤 손님 말이 왔으면 답한 것으로 적지 않는다(echo 의 inAfter 와 같은 한 함수) (대조 4차 2)", async () => {
    const w = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, w.deps);
    await w.open("u_mid"); await w.say("u_mid", "영업하나요");
    w.hooks.onSend = async () => { w.clock.at += 500; await w.say("u_mid", "그리고 주차도 되나요"); w.clock.at += 500; };
    const view = await w.reply("u_mid", "네 영업합니다", "17171717-1717-4171-8171-171717171717");
    const thread = (await w.threadOf("u_mid"))!;
    assert.equal(thread.answeredAt, null, "답한 때를 적지 않는다");
    assert.ok(thread.lastOutAt && thread.sentAt, "보낸 때는 적는다");
    assert.equal(view.thread.answeredAt, null, "돌려준 보기도 답할 문의");
    assert.equal((await server.listTalkInbox(OWNER, w.deps))[0]?.answeredAt, null, "목록의 '답할 문의'에 남는다");
    // 새 말이 없으면 답한 것으로
    const q = await makeWorld();
    await server.saveTalkKey(PROJECT, OWNER, KEY, ORIGIN, q.deps);
    await q.open("u_ok"); await q.say("u_ok", "영업하나요");
    await q.reply("u_ok", "네 영업합니다", "18181818-1818-4181-8181-181818181818");
    assert.ok((await q.threadOf("u_ok"))!.answeredAt, "새 말이 없으면 답한 때");
    // 기준은 한 함수 — 받는 길의 echo(recentOut.inAfter)와 보내기가 같은 inAfter 를 쓴다
    assert.match(strip(read("lib/cs-talktalk/events.ts")), /export function inAfter\(/);
    assert.match(strip(read("lib/cs-talktalk/inbound.ts")), /inAfter: inAfter\(/, "echo 길");
    assert.match(strip(read("lib/cs-talktalk/server.ts")), /inAfter\(/, "보내기 길");
  });

  await rule("35) 거절 — 공손한 조건꼴 부탁('…시면 감사하겠습니다 · 고맙겠습니다 · 됩니다 · 돼요 · 될 것 같아요')은 거절 · 조건 + 물음('AI 빼면 얼마예요?')은 아니다 (대조 4차 5)", async () => {
    for (const text of ["AI 빼주시면 감사하겠습니다", "AI는 빼주시면 고맙겠습니다", "AI 안 쓰시면 감사하겠습니다", "AI 빼주시면 됩니다", "AI 빼주시면 돼요", "AI 빼주셨으면 감사하겠어요", "AI는 빼주시면 될 것 같아요", "AI 없이 해주시면 감사하겠습니다", "AI 제외해 주시면 감사하겠습니다"]) {
      assert.ok(events.isRefusal(text), `거절: ${text}`);
    }
    for (const text of ["AI 빼면 얼마예요?", "AI 빼면 더 싸나요", "AI 안 쓰면 답이 늦나요", "AI 빼도 되나요", "AI 없이도 되나요", "AI 빼면 되나요?", "AI 빼면 돼요?", "AI 빼면 되는 건가요"]) {
      assert.ok(!events.isRefusal(text), `거절 아님: ${text}`);
    }
  });

  await rule("36) 표 — 이 마이그레이션이 만든 순번(identity · serial)은 anon · authenticated 가 쓸 수 없다(revoke) (대조 4차 11)", async () => {
    const sql = read("supabase/migrations/20261220060000_cs_talktalk.sql").toLowerCase();
    const identities = [...sql.matchAll(/create table if not exists public\.(\w+) \(([\s\S]*?)\n\);/g)].flatMap((table) =>
      [...table[2].matchAll(/^\s*(\w+)\s+(?:bigint|integer|int|smallint)\s+generated\s+(?:always|by default)\s+as\s+identity|^\s*(\w+)\s+(?:big)?serial/gm)].map((column) => `${table[1]}_${column[1] ?? column[2]}_seq`));
    assert.ok(identities.includes("talktalk_messages_seq_seq"), `순번을 찾는다: ${identities.join(", ")}`);
    for (const sequence of identities) assert.ok(sql.includes(`revoke all on sequence public.${sequence} from public, anon, authenticated`), `${sequence} 손님 열쇠로 못 씀`);
  });

  await rule("37) 화면 — 비밀 값(열쇠가 든 받는 주소)은 가린 채 보이고 [보기](aria-pressed) · [복사] 단추를 둔다 · 표식 data-secret-display 하나로 components · app 아래 모든 칸 (대조 4차 7)", async () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(path.join(ROOT, dir))) { const next = `${dir}/${name}`; if (statSync(path.join(ROOT, next)).isDirectory()) { if (!/node_modules|\.next/.test(name)) walk(next); } else if (/\.tsx$/.test(name)) files.push(next); } };
    walk("components"); walk("app");
    const marked = files.filter((file) => /data-secret-display/.test(read(file)));
    assert.ok(marked.includes("components/talktalk-connect.tsx"), "톡톡 연결 칸의 받는 주소");
    for (const file of marked) {
      const source = strip(read(file));
      const tags = (source.match(/<input\b[\s\S]*?\/>/g) ?? []).filter((tag) => tag.includes("data-secret-display"));
      for (const tag of tags) {
        assert.match(tag, /type=\{\s*(\w+)\s*\?\s*"text"\s*:\s*"password"\s*\}/, `${file}: 가림이 기본(password)`);
        const flag = /type=\{\s*(\w+)\s*\?/.exec(tag)![1];
        assert.match(source, new RegExp(`const \\[${flag}, \\w+\\] = useState\\(false\\)`), `${file}: ${flag} 기본 false`);
        assert.match(source, new RegExp(`aria-pressed=\\{${flag}\\}`), `${file}: 보기 단추(aria-pressed)`);
        assert.match(source, /data-secret-copy/, `${file}: 복사 단추`);
      }
      assert.ok(tags.length > 0, `${file}: 표식은 input 에`);
    }
    // 톡톡 연결 칸의 받는 주소는 그 표식을 단 칸이다(그대로 보이는 주소 칸이 남지 않는다)
    const connect = strip(read("components/talktalk-connect.tsx"));
    assert.ok((connect.match(/<input\b[\s\S]*?\/>/g) ?? []).filter((tag) => tag.includes("state.url")).every((tag) => tag.includes("data-secret-display")), "받는 주소 칸은 data-secret-display");
  });

  await rule("38) 근거(홈페이지 나무)를 못 읽으면 AI 를 부르지 않는다 — 숨긴 섹션 글이 섞이지 않게 닫힌 쪽 · 잡은 자리 · 부른 수 돌려줌 · 나무가 돌아오면 [다시 쓰기]로 쓴다 (홈페이지 문의 대조 6차와 같은 길 · lib/cs-reply/compose.ts readFactsTree)", async () => {
    const w = await makeWorld();
    const inner = w.draftDeps.usage;
    const net = { bump: 0, release: 0 };
    w.draftDeps.usage = {
      ...inner,
      bump: async (...args: Parameters<typeof inner.bump>) => { const used = await inner.bump(...args); if (used !== null && used >= 0) net.bump++; return used; },
      release: async (...args: Parameters<typeof inner.release>) => { net.release++; return inner.release(...args); },
    };
    const tree = w.draftDeps.tree;
    w.draftDeps.tree = async () => { throw new Error("tree down"); };
    await w.open("u_tree"); await w.say("u_tree", "케이크 예약 되나요");
    assert.equal((await w.draft("u_tree")).kind, "failed", "나무를 못 읽음 → 실패");
    assert.equal(w.calls.length, 0, "AI 0번");
    assert.ok(net.bump > 0 && net.bump === net.release, `잡은 자리를 모두 돌려줌 — 잡음 ${net.bump} · 돌려줌 ${net.release}`);
    const row = (await w.threadOf("u_tree"))!;
    assert.equal(row.errorCode, "facts_unavailable");
    assert.equal(row.attempts, 0, "부른 수를 쓰지 않음");
    w.draftDeps.tree = tree;
    assert.equal((await w.draft("u_tree", true)).kind, "ready", "나무가 돌아오면 다시 쓴다");
    assert.equal(w.calls.length, 1);
  });

  await rule("39) 홀로 쓴 거절 — 표 낱말로 '시작하는' 이름씨는 표 낱말이 아니다(돕는 말 · 신호 뒤 나머지는 풀이말 끝만) · 글 전체가 거절이어야 한다(첫 마디 뒤 다른 일을 묻는 말이 이어지면 아니다) (대조 5차 권함 1)", async () => {
    const A = copy.REFUSAL_WORDS.alone;
    const ends = new Set<string>(A.endings);
    // (가) 표 낱말 + 풀이말 끝이 아닌 글자 = 이름씨(주문 · 주차 · 할인 · 마감 · 드라이) — 표의 모든 한글 낱말 × 이름씨 꼬리
    const TAILS = ["문", "차", "인", "감", "라이", "말엔", "소", "외"];
    for (const tail of TAILS) assert.ok(!ends.has(tail), `꼬리 '${tail}'는 풀이말 끝 표에 없어야`);
    const heads = [...new Set([...A.signal, ...A.verb, ...A.aux].filter((word) => /^[가-힣]+$/.test(word)))];
    const nounMisses: string[] = [];
    for (const head of heads) for (const tail of TAILS) for (const rest of ["안 돼요", "못 했어요", "안 해요"]) {
      const text = `${head}${tail} ${rest}`;
      if (events.isRefusal(text, { afterNotice: true })) nounMisses.push(text);
    }
    assert.deepEqual(nounMisses, [], `표 낱말로 시작하는 이름씨가 표 낱말로 통과(${nounMisses.length})`);
    // 대조가 준 말 — 받는 길을 지나도 거절로 안 적힘 · 확인 답 없음
    const GIVEN = ["주문 안 돼요", "주문이 안 돼요", "주문 못 했어요", "주차 못 했어요", "주말엔 안 해요 평일만 돼요", "사용 안 했어요 환불 되나요", "주문이 안 됩니다", "사용 못 했어요 쿠폰",
      "할인 안 돼요 쿠폰이", "마감 안 했죠 지금 가요", "주차 안 돼요", "주문 못 하겠어요 오류 나요", "드라이 안 해요 커트만요", "주말 안 돼요", "해외 결제 안 돼요",
      "아니요 내일로 할게요 예약", "그만 보내 주세요 광고 문자"];
    const givenMisses: string[] = [];
    for (const text of GIVEN) await expectNotRefused(text, givenMisses);
    assert.deepEqual(givenMisses, [], `거절이 아닌데 거절로(${givenMisses.length})`);
    // (나) 글 전체가 거절이어야 — 홀로 쓴 거절 뒤에 다른 일이 이어지면 아니다(표의 맺음말만 이어져도 된다)
    const ALONE = ["아니요", "싫어요", "안 할게요", "동의 안 함", "빼 주세요", "안 써요", "동의하지 않습니다", "거부할게요"];
    const wholeMisses: string[] = [];
    for (const text of ALONE) for (const other of ["환불 되나요", "내일로 할게요 예약", "광고 문자", "케이크 픽업 시간이요"]) {
      if (events.isRefusal(`${text} ${other}`, { afterNotice: true })) wholeMisses.push(`${text} ${other}`);
    }
    assert.deepEqual(wholeMisses, [], `다른 일이 이어진 글이 홀로 거절로(${wholeMisses.length})`);
    // (다) 지켜야 할 홀로 거절 — 그대로 거절(맺음말이 이어져도)
    const KEEP = ["아니요", "아니요 괜찮아요", "싫어요", "안 할게요", "동의 안 함", "빼 주세요", "안 써요", "아니요 됐어요", "아니요 감사합니다", "빼 주세요 부탁드려요",
      "아니요, 동의 안 함", "동의안함", "보내지마세요", "그만해줘", "사용하지 마세요", "아니요 동의 안 해요 수고하세요", "아니요 ^^"];
    const keepMisses: string[] = [];
    for (const text of KEEP) await expectRefused(text, keepMisses);
    assert.deepEqual(keepMisses, [], `홀로 거절이 안 잡혀요(${keepMisses.length})`);
  });

  await rule("40) 거절 — 신호 어간의 줄어든 지난 꼴('빼 → 뺐' · '꺼/끄 → 껐')도 같은 신호다 · 표에서 만든다(낱말을 하나씩 덧붙이지 않는다) (대조 5차 권함 2)", async () => {
    const S = copy.REFUSAL_WORDS.signals;
    // 받침 없는 한 글자 어간 → 받침 ㅆ(ㅡ 는 ㅓ) — 시험도 같은 셈으로 표에서 만든다
    const past = (stem: string) => { const code = stem.charCodeAt(0) - 0xac00; const vowel = Math.floor(code / 28) % 21; return String.fromCharCode(0xac00 + Math.floor(code / 588) * 588 + (vowel === 18 ? 4 : vowel) * 28 + 20); };
    const stems = [...S.cut, ...S.verb].filter((word) => /^[가-힣]$/.test(word) && (word.charCodeAt(0) - 0xac00) % 28 === 0);
    assert.ok(stems.length >= 3, `받침 없는 한 글자 어간: ${stems.join(", ")}`);
    const misses: string[] = [];
    for (const stem of stems) for (const anchor of ["AI", "AI는", "인공지능은", "자동 답변은", "챗봇"]) for (const tail of ["으면 해요", "으면 좋겠어요", "으면 합니다", "음 해요", "으면 좋겠습니다"]) {
      const text = `${anchor} ${past(stem)}${tail}`;
      if (!events.isRefusal(text)) misses.push(text);
    }
    assert.deepEqual(misses, [], `지난 꼴 거절이 안 잡혀요(${misses.length})`);
    const GIVEN = ["AI는 뺐으면 해요", "AI 뺐으면 좋겠어요", "인공지능은 뺐으면 합니다", "자동 답변은 껐으면 합니다", "AI 껐으면 좋겠어요", "AI는 뺐음 해요"];
    const givenMisses: string[] = [];
    for (const text of GIVEN) await expectRefused(text, givenMisses);
    assert.deepEqual(givenMisses, [], "대조가 준 지난 꼴");
    // 지난 꼴도 물음 · 조건 + 물음이면 아니다
    for (const text of ["AI 뺐으면 얼마예요?", "AI 껐으면 되나요?", "AI 뺐나요?"]) assert.ok(!events.isRefusal(text), `거절 아님: ${text}`);
  });

  await rule("41) 거절 · 만 14세 미만이 된 대화는 이미 쓴 AI 초안 글을 비운다 — 메모리 · DB 저장 둘 다(화면 상태만이 아니라 저장된 글) (대조 5차 낮음 7)", async () => {
    // 메모리 — 초안을 쓴 뒤 [AI 빼고] · 글 거절 · 만 14세 미만 open
    for (const [label, after] of [
      ["단추", async (w: Awaited<ReturnType<typeof makeWorld>>) => { await w.post({ event: "send", user: "u_d", textContent: { text: "AI 빼고", code: talkConfig.TALKTALK_REFUSE_CODE } }); }],
      ["글", async (w: Awaited<ReturnType<typeof makeWorld>>) => { await w.say("u_d", "AI 빼고 답해 주세요"); }],
      ["만 14세 미만", async (w: Awaited<ReturnType<typeof makeWorld>>) => { await w.open("u_d", {}, true); }],
    ] as const) {
      const w = await makeWorld();
      await w.open("u_d"); await w.say("u_d", "케이크 예약 되나요");
      assert.equal((await w.draft("u_d")).kind, "ready", `${label}: 초안이 먼저 있다`);
      assert.ok((await w.threadOf("u_d"))!.draft, `${label}: 저장된 초안`);
      await after(w);
      const row = (await w.threadOf("u_d"))!;
      assert.equal(row.draft, null, `${label}: 저장된 초안 글이 빈다`);
      assert.deepEqual([row.reasons, row.unknown], [[], []], `${label}: 초안 곁 칸도 빈다`);
    }
    // DB — 거절 잡기 · 나이 바꾸기가 같은 update 에 초안 칸 비우기를 싣는다(나이가 ok 면 싣지 않는다)
    const updates: Array<Record<string, unknown>> = [];
    const chain = (): Record<string, unknown> => {
      const self: Record<string, unknown> = {};
      for (const name of ["eq", "is", "select", "lt", "gt", "in"]) self[name] = () => self;
      self.then = (resolve: (value: unknown) => unknown) => resolve({ data: [{ id: "t1" }], error: null });
      return self;
    };
    const db = { from: () => ({ update: (payload: Record<string, unknown>) => { updates.push(payload); return chain(); } }) } as unknown as SupabaseClient;
    const dbStore = databaseTalkStore(db);
    await dbStore.claimRefusal("t1", NOW);
    await dbStore.patchInbound("t1", { age: "under14" }, NOW);
    await dbStore.patchInbound("t1", { age: "ok" }, NOW);
    for (const [index, label] of [[0, "거절"], [1, "만 14세 미만"]] as const) {
      assert.equal(updates[index].draft, null, `DB ${label}: draft 칸 비움`);
      assert.deepEqual([updates[index].reasons, updates[index].unknown], [[], []], `DB ${label}: 곁 칸 비움`);
    }
    assert.ok(!("draft" in updates[2]), "DB 나이 ok: 초안 칸은 건드리지 않는다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nall rules passed");
}

main().catch((error) => { console.error(error); process.exit(1); });
