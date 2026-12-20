import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LandingDraft, LandingSiteRecord } from "../lib/landing/domain";
import type { TalkStore } from "../lib/cs-talktalk/store";

/*
 * 규칙: 네이버 톡톡 문의 받기(lib/cs-talktalk) — 2026-12-20 사장님 "응 전부 니추천대로할게"(홈페이지 문의 → 네이버 톡톡 → 카카오 채널 → 인스타 순서의 둘째).
 * 톡톡 손님 말이 '손님 문의'에 모이고, 사장님이 열면 홈페이지 AI 답 초안과 같은 엔진이 초안을 쓰고, 사장님이 [톡톡으로 보내기]를 누를 때만 나간다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 꺼짐 — 스위치가 꺼지면 받는 길 · 사장님 길 · 목록 · 보관 정리 모두 없던 것과 같다(404 · 빈 목록 · 표를 읽지 않음)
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
  const { talkNoticeText } = await import("../lib/cs-talktalk/notice");
  const { memoryTalkStore } = await import("../lib/cs-talktalk/store");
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
  async function makeWorld(options: { aiOn?: boolean; env?: Record<string, string | undefined> } = {}) {
    const env = options.env ?? ENV;
    const store = memoryTalkStore();
    const replyStore = memoryReplyStore();
    const ring = await ephemeralKeyRing();
    const sites = new Map([["site-1", siteOf("site-1", PROJECT)], ["site-2", siteOf("site-2", "project-2")]]);
    const owners = new Map([[PROJECT, OWNER], ["project-2", "other-owner"]]);
    const clock = { at: NOW };
    const sent: Array<{ key: string; user: string; text: string }> = [];
    const outcomes: SendOutcome[] = [];
    const calls: Array<{ system: string; user: string }> = [];
    let answer: (n: number) => Record<string, unknown> | null = () => GOOD;
    const deps = {
      env, now: () => clock.at, store, replyStore,
      site: async (projectId: string, ownerHash: string) => (owners.get(projectId) === ownerHash ? [...sites.values()].find((site) => site.projectId === projectId) ?? null : null),
      sites: async (ownerHash: string) => [...sites.values()].filter((site) => owners.get(site.projectId) === ownerHash).map((site) => ({ siteId: site.id, projectId: site.projectId, planId: `plan-${site.id}`, projectTitle: "달빛", businessName: "달빛 베이커리" })),
      ring: async () => ring,
      send: async (input: { key: string; user: string; text: string }) => { sent.push(input); return outcomes.shift() ?? { ok: true as const }; },
    };
    const draftDeps = { ...deps, usage: memoryDailyUsageStore(), tree: async () => null, complete: async (input: { system: string; user: string }) => { calls.push(input); return answer(calls.length); } };
    if (options.aiOn !== false) await replyStore.writeSite("site-1", true, { version: replyConfig.CS_REPLY_OWNER_CONSENT_VERSION, userId: "user-1" }, NOW);
    const connected = await server.connectTalk(PROJECT, { hash: OWNER, userId: "user-1" }, ORIGIN, deps);
    assert.ok(connected.connected && connected.url, "연결 주소");
    const token = connected.url!.slice(`${ORIGIN}${server.INBOUND_PATH}`.length);
    const inboundDeps = { env, now: () => clock.at, store, replyStore, siteName: async () => "달빛 베이커리", allow: async () => true };
    const post = (body: unknown, useToken = token) => inbound.handleTalkInbound(useToken, body, inboundDeps);
    /** under14 null = open 에 나이 칸이 없음(undefined 를 넘기면 기본값 false 가 들어가므로 null 로 비운다) */
    const open = (user: string, extra: Record<string, unknown> = {}, under14: boolean | null = false) => post({ event: "open", user, options: under14 === null ? {} : { under14 }, ...extra });
    const say = (user: string, text: string, extra: Record<string, unknown> = {}) => post({ event: "send", user, textContent: { text }, ...extra });
    const echo = (user: string, text: string, sourceId?: number) => post({ event: "echo", echoedEvent: "send", user, textContent: { text }, options: sourceId === undefined ? {} : { sourceId } });
    const threadOf = async (user: string) => { const connection = await store.connectionBySite("site-1"); return connection ? store.threadByUser(connection.id, user) : null; };
    const view = async (user: string) => server.talkThreadView(PROJECT, OWNER, (await threadOf(user))!.id, deps);
    const draft = async (user: string, regenerate = false) => draftModule.draftTalkReply(PROJECT, OWNER, (await threadOf(user))!.id, { regenerate }, draftDeps);
    const reply = async (user: string, text: string) => server.sendTalkReply(PROJECT, OWNER, (await threadOf(user))!.id, { text, edited: false }, deps);
    return { env, store, replyStore, ring, deps, draftDeps, inboundDeps, token, clock, sent, outcomes, calls, post, open, say, echo, threadOf, view, draft, reply, setAnswer: (next: typeof answer) => { answer = next; } };
  }
  const NOTICE = talkNoticeText("달빛 베이커리");
  const dirs = async (store: TalkStore, threadId: string) => (await store.listMessages(threadId)).map((message) => `${message.dir}${message.aiOk ? "+ai" : ""}:${message.text.slice(0, 12)}`);
  const rejects = async (run: () => Promise<unknown>, code: string) => { await assert.rejects(run, (error: unknown) => error instanceof Error && error.message === code, `${code} 여야 해요`); };

  await rule("1) 꺼짐 — 스위치가 꺼지면 받는 길 · 사장님 길 · 목록 · 보관 정리 모두 없던 것과 같다", async () => {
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
    const untouchable = new Proxy({}, { get() { throw new Error("꺼져 있으면 표를 읽지 않아요"); } }) as unknown as SupabaseClient;
    assert.deepEqual(await retention.purgeExpiredTalkThreads(untouchable, NOW, {}), { off: true });
    // 길 — 사장님 길의 모든 메서드는 스위치를 먼저 본다 · 받는 길은 몸 크기만 본 뒤 handleTalkInbound(스위치 · 열쇠)로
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
    assert.deepEqual(first, { status: 200, body: events.syncReplyBody(NOTICE) }, "안내를 같은 응답 몸에");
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
    assert.deepEqual(await dark.open("u_a"), { status: 200, body: events.syncReplyBody(NOTICE) });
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
      [200, { success: true, resultCode: "00" }, "ok"], [200, { success: false, resultCode: "01" }, "key_invalid"], [401, {}, "key_invalid"], [403, {}, "key_invalid"],
      [200, { success: false, resultCode: "02" }, "bad_request"], [500, {}, "failed"], [200, { success: true, resultCode: "99" }, "failed"], [200, "not json", "failed"],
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
    assert.deepEqual(await sendModule.sendTalkText({ key: KEY, user: "u", text: "t" }, { fetch: (async () => { throw new TypeError("network"); }) as typeof fetch, env: {} }), { ok: false, code: "failed" });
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
    for (const [what, part] of [["받는 곳", anthropic.to], ["나라", anthropic.country], ["연락처", anthropic.contact], ["보관", defaultPlatformLegalSettings.overseasRetention], ["거부 방법", "AI 빼고"], ["보내는 항목", "메시지 글"], ["때 · 방법", "암호화"]] as const)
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
    // 보관 — 홈페이지 문의와 같은 기간 · 5분 예약 실행에서 지운다
    const asked: string[] = [];
    const db = {
      from: () => ({
        select: () => ({ lt: (column: string, value: string) => ({ limit: async () => { asked.push(`${column}<${value}`); return { data: column === "answered_at" ? [{ id: "t1" }] : [{ id: "t1" }, { id: "t2" }], error: null }; } }) }),
        delete: () => ({ in: (_column: string, ids: string[]) => ({ select: async () => { asked.push(`delete:${ids.join(",")}`); return { data: ids.map((id) => ({ id })), error: null }; } }) }),
      }),
    } as unknown as SupabaseClient;
    assert.deepEqual(await retention.purgeExpiredTalkThreads(db, NOW, { CS_TALKTALK_ENABLED: "1" }), { deleted: 2 });
    assert.deepEqual(asked, [
      `answered_at<${new Date(NOW - LEAD_RETENTION_AFTER_HANDLED_DAYS * 86_400_000).toISOString()}`,
      `updated_at<${new Date(NOW - LEAD_RETENTION_UNHANDLED_DAYS * 86_400_000).toISOString()}`,
      "delete:t1,t2",
    ]);
    const tick = read("lib/plan-builder/section-service.ts");
    assert.match(tick, /step\("talk_purge", purgeExpiredTalkThreadsNow\)/, "5분 예약 실행에서 지운다");
    for (const file of ["app/api/projects/[projectId]/talktalk/route.ts", "app/api/projects/[projectId]/talktalk/threads/[threadId]/route.ts"]) assert.match(read(file), /TALK_HEADERS/);
    assert.match(read("lib/cs-talktalk/http.ts"), /"Cache-Control": "private, no-store"/);
    assert.match(read("app/api/inbound/talktalk/[token]/route.ts"), /"Cache-Control": "no-store"/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nall rules passed");
}

main().catch((error) => { console.error(error); process.exit(1); });
