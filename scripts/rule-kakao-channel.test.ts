import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LandingDraft, LandingSiteRecord } from "../lib/landing/domain";
import type { KakaoStore } from "../lib/cs-kakao/store";

/*
 * 규칙: 카카오톡 채널 문의 받기(lib/cs-kakao) — 2026-12-20 사장님 "응 전부 니추천대로할게"(홈페이지 문의 → 네이버 톡톡 → 카카오 채널 → 인스타 순서의 셋째).
 * 채널 챗봇의 스킬로 손님 말이 '손님 문의'에 모이고, 손님이 [14세 이상 · AI 동의]를 누른 대화만 홈페이지 AI 답 초안과 같은 엔진이 초안을 쓰고,
 * 사장님이 [카카오로 보내기]를 누를 때만 Event API 로 나간다(1건 15원 · 채널 친구에게만).
 * 칸(실제 AI · 네트워크 0):
 *   1) 꺼짐 — 스위치가 꺼지면 받는 길 · 사장님 길 · 목록 모두 없던 것과 같다. 보관 정리만은 스위치와 상관없이
 *   2) 받는 길 검증 — 주소 열쇠 · 헤더 비밀 값 · 처음 받은 봇 번호 중 하나라도 틀리면 404 · 이상한 몸은 400 · 404 · 413 은 몸을 읽기 전에
 *   3) 5초 답 모양 — 맞는 요청은 늘 스킬 응답 2.0(말풍선 1~3 · 1,000자 안) · 바로가기는 안내에만, 글 14자 안, 우리 고정 값은 extra 로 · 저장이 실패해도 응답 모양
 *   4) 나이와 동의 — 고르기가 먼저: 안내 전 말 · 고르지 않은 대화 · 손님이 같은 글을 직접 친 것 · 안내 전 동의 단추는 AI 에 안 감 · 동의 단추 뒤 글만 AI 재료 · AI 꺼진 홈페이지는 안내 없음
 *   5) 거절 — [AI 빼고] 단추 · 글 거절(톡톡 거절 판별) · 동의 뒤에도 언제든 · 거절 뒤 동의 단추는 무효 · 확인은 한 번 · 거절은 말보다 먼저
 *   6) 상담 연결 — 사람을 찾는 글은 거절(그 대화는 AI 에 다시 안 감) · 응답 단추에 상담 연결을 우리가 만들지 않는다
 *   7) 친구 아님 — 접수 한 줄에 채널 추가 · 보내기는 카카오를 부르지 않고 NOT_FRIEND · 화면은 잠금 + 다른 길
 *   8) 보내기 한 번 — '보내는 중'을 먼저 적고 부름 · 글은 우리 스킬이 내준다(같은 손님 대화의 30분 안 답만) · 겹치면 SEND_BUSY · 같은 누름은 다시 안 보냄 ·
 *      Event API 결과(SUCCESS · FAIL 안내 문구 · ERROR · 5xx · 끊김 · 3xx) · 머리말에만 키 · 다른 주소로 안 넘어감
 *   9) 키 봉인 — 주소 열쇠 · 헤더 값은 해시와 봉인 사본만 · 보내기 키는 봉인만 · 화면 · 답 · 기록에 열쇠 · 값 · 키 · 사용자 값 · 손님 글이 없다 · 로그인한 계정만 연결
 *   10) 남의 것 — 남의 홈페이지 · 남의 대화는 없는 것과 같다
 *   11) 초안 — AI 꺼짐 · 동의 안 함 · 거절 · 민감 · 글 없는 메시지 · 동의 뒤 글만 · AI 를 부르는 동안 거절하면 버림
 *   12) 말 — 손님 · 사장님이 읽는 말에 기술 말이 없다(카카오 메뉴 이름만 그대로) · 안내에 28조의8 ② 다섯 가지 · 톡톡 안내와 같은 표 · 길에는 한국어 없음
 *   13) 가져오기 그래프 — 받는 길 · 연결 길 · 목록 · 보관은 AI 코드를 가져오지 않는다 · AI 는 대화 길의 POST 하나(동의 문)
 *   14) 표 — 스위치(owner · 운영 꺼짐) · DB 점검 · 미리보기 켬 · 마이그레이션(RLS · cascade · 글자 그대로 둔 비밀 없음) · 보관 정리 · 길의 머리말
 *   15) 화면 — 연결 칸 아홉 걸음 · 붙여넣을 값 넷마다 [복사] · 보내기 잠금(키 · 친구) · 비용 한 줄
 *   28~38) 2차 대조(#966) — 안내 없는 단추 없음 · 판정 시간(64KB) · 철회 문법 · 답 내주기 순서 · 갔는지 모름 뒤 같은 글 · 단추만 누른 대화 · 봇 테스트 번호 · 거절 뒤 초안 · 말 · 장면 · 표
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
  process.env.CS_KAKAO_ENABLED = "";
  process.env.CS_REPLY_ENABLED = "";
  const events = await import("../lib/cs-kakao/events");
  const inbound = await import("../lib/cs-kakao/inbound");
  const server = await import("../lib/cs-kakao/server");
  const draftModule = await import("../lib/cs-kakao/draft");
  const sendModule = await import("../lib/cs-kakao/send");
  const copy = await import("../lib/cs-kakao/copy");
  const config = await import("../lib/cs-kakao/config");
  const retention = await import("../lib/cs-kakao/retention");
  const { kakaoNoticeText } = await import("../lib/cs-kakao/notice");
  const { memoryKakaoStore } = await import("../lib/cs-kakao/store");
  const { memoryReplyStore } = await import("../lib/cs-reply/store");
  const replyConfig = await import("../lib/cs-reply/config");
  const { ephemeralKeyRing } = await import("../lib/agent/vault-sealed/crypto");
  const { memoryDailyUsageStore } = await import("../lib/daily-usage");
  const { createLandingDraft } = await import("../lib/landing/domain");
  const { CUSTOMER_BANNED } = await import("../lib/talk/customer-words");
  const { AI_TRANSFER_RECIPIENTS, defaultPlatformLegalSettings } = await import("../lib/platform-legal/domain");
  const { talkNoticeText, talkRetentionDays } = await import("../lib/cs-talktalk/notice");
  const { TALK_CUSTOMER } = await import("../lib/cs-talktalk/copy");
  const talkConfig = await import("../lib/cs-talktalk/config");
  const { isRefusal } = await import("../lib/cs-talktalk/events");
  const { sensitiveKind } = await import("../lib/cs-reply/sensitive");
  const { LEAD_RETENTION_AFTER_HANDLED_DAYS, LEAD_RETENTION_UNHANDLED_DAYS } = await import("../lib/landing/lead-retention");

  /* ---------- 장면: 동네 빵집 홈페이지(공개한 판) + 카카오 채널 연결 ---------- */
  const base = createLandingDraft({ title: "달빛 베이커리", oneLiner: "", customer: "", model: "" });
  const published = { ...base, businessName: "달빛 베이커리", headline: "매일 아침 굽는 동네 빵집", businessPhone: "02-123-4567", openHours: "매일 08:00-20:00", priceLabel: "홀케이크 32,000원부터" } as LandingDraft;
  const NOW = Date.parse("2026-12-20T03:00:00Z");
  const ORIGIN = "https://oneulstart.com";
  const PROJECT = "project-1", OWNER = "owner-hash", KEY = "0123456789abcdefABCDEF0123456789", BOT = "5f9a0c1d2e3b4a5968778899";
  const ENV = { CS_KAKAO_ENABLED: "1", CS_REPLY_ENABLED: "1" };
  const GOOD = { draft: "안녕하세요, 달빛 베이커리입니다. 문의 주셔서 고맙습니다. 확인해서 바로 안내해 드릴게요.", need: "none", reasons: [], unknown: [] };
  const siteOf = (id: string, projectId: string): LandingSiteRecord => ({
    id, projectId, slug: `dalbit-${id}`, status: "published", draft: published, publishedVersion: 1,
    versions: [{ id: "v1", version: 1, config: published, createdAt: new Date(NOW).toISOString(), publishedAt: new Date(NOW).toISOString() }],
    customDomain: null, createdAt: new Date(NOW).toISOString(), updatedAt: new Date(NOW).toISOString(), metrics: { pageViews: 0, ctaClicks: 0, leads: 0, conversionRate: 0 },
  } as LandingSiteRecord);
  type Outcome = Awaited<ReturnType<typeof sendModule.sendKakaoEvent>>;
  type Body = ReturnType<typeof events.skillResponse>;

  async function makeWorld(options: { aiOn?: boolean; env?: Record<string, string | undefined>; wrap?: (store: KakaoStore) => KakaoStore } = {}) {
    const env = options.env ?? ENV;
    const store = memoryKakaoStore();
    const used: KakaoStore = options.wrap ? options.wrap(store) : store;
    const replyStore = memoryReplyStore();
    const ring = await ephemeralKeyRing();
    const sites = new Map([["site-1", siteOf("site-1", PROJECT)], ["site-2", siteOf("site-2", "project-2")]]);
    const owners = new Map([[PROJECT, OWNER], ["project-2", "other-owner"]]);
    const clock = { at: NOW };
    const sent: Array<{ key: string; bot: string; user: string; replyId: string; pendingState?: string }> = [];
    const hooks: { onSend?: (input: { replyId: string }) => Promise<void> } = {};
    const outcomes: Outcome[] = [];
    const calls: Array<{ system: string; user: string }> = [];
    let answer: (n: number) => Record<string, unknown> | null = () => GOOD;
    const deps = {
      env, now: () => clock.at, store: used, replyStore,
      site: async (projectId: string, ownerHash: string) => (owners.get(projectId) === ownerHash ? [...sites.values()].find((site) => site.projectId === projectId) ?? null : null),
      sites: async (ownerHash: string) => [...sites.values()].filter((site) => owners.get(site.projectId) === ownerHash).map((site) => ({ siteId: site.id, projectId: site.projectId, planId: `plan-${site.id}`, projectTitle: "달빛", businessName: "달빛 베이커리" })),
      ring: async () => ring,
      send: async (input: { key: string; bot: string; user: string; replyId: string }) => {
        // 부를 때 그 답 줄이 이미 '보내는 중'으로 적혀 있어야 한다(이벤트 블록이 우리 스킬을 부르면 그 줄을 내준다)
        const connection = await store.connectionBySite("site-1");
        const thread = connection ? await store.threadByUser(connection.id, input.user) : null;
        const pending = thread ? await store.messageById(thread.id, input.replyId) : null;
        sent.push({ ...input, pendingState: pending?.state });
        if (hooks.onSend) await hooks.onSend(input);
        return outcomes.shift() ?? { ok: true as const };
      },
    };
    const draftDeps = { ...deps, usage: memoryDailyUsageStore(), tree: async () => null, complete: async (input: { system: string; user: string }) => { calls.push(input); return answer(calls.length); } };
    if (options.aiOn !== false) await replyStore.writeSite("site-1", true, { version: replyConfig.CS_REPLY_OWNER_CONSENT_VERSION, userId: "user-1" }, NOW);
    const connected = await server.connectKakao(PROJECT, { hash: OWNER, userId: "user-1" }, ORIGIN, deps);
    assert.ok(connected.connected && connected.url && connected.header, "연결 주소 · 헤더 값");
    const token = connected.url!.slice(`${ORIGIN}${server.KAKAO_INBOUND_PATH}`.length);
    const secret = connected.header!.value;
    const inboundDeps = { env, now: () => clock.at, store: used, replyStore, siteName: async () => "달빛 베이커리", allow: async () => true };
    const post = (body: unknown, use: { token?: string; secret?: string | null } = {}) => inbound.handleKakaoInbound(use.token ?? token, use.secret === undefined ? secret : use.secret, body, inboundDeps);
    const skill = (user: string, text: string, extra: { friend?: boolean; code?: string; params?: Record<string, unknown>; bot?: string } = {}) => ({
      intent: { id: "fallback", name: "폴백 블록" },
      userRequest: { timezone: "Asia/Seoul", utterance: text, lang: "ko", block: { id: "b1", name: "폴백 블록" }, params: extra.params ?? {}, user: { id: user, type: "botUserKey", properties: extra.friend === false ? {} : { isFriend: true } } },
      bot: { id: extra.bot ?? BOT, name: "달빛봇" },
      action: { id: "a1", name: "스킬", params: {}, detailParams: {}, clientExtra: extra.code ? { [config.KAKAO_EXTRA_KEY]: extra.code } : {} },
    });
    const say = (user: string, text: string, extra: Parameters<typeof skill>[2] = {}) => post(skill(user, text, extra));
    const consent = (user: string) => say(user, copy.KAKAO_CUSTOMER.consentSay, { code: config.KAKAO_CONSENT_CODE });
    const refuse = (user: string) => say(user, copy.KAKAO_CUSTOMER.refuseSay, { code: config.KAKAO_REFUSE_CODE });
    const threadOf = async (user: string) => { const connection = await store.connectionBySite("site-1"); return connection ? store.threadByUser(connection.id, user) : null; };
    const view = async (user: string) => server.kakaoThreadView(PROJECT, OWNER, (await threadOf(user))!.id, deps);
    const draft = async (user: string, regenerate = false) => draftModule.draftKakaoReply(PROJECT, OWNER, (await threadOf(user))!.id, { regenerate }, draftDeps);
    const reply = async (user: string, text: string, sendId?: string) => server.sendKakaoReply(PROJECT, OWNER, (await threadOf(user))!.id, { text, edited: false, ...(sendId ? { sendId } : {}) }, deps);
    const saveKey = () => server.saveKakaoKey(PROJECT, OWNER, KEY, ORIGIN, deps);
    return { env, store, replyStore, ring, deps, draftDeps, inboundDeps, token, secret, clock, sent, outcomes, calls, hooks, post, skill, say, consent, refuse, threadOf, view, draft, reply, saveKey, setAnswer: (next: typeof answer) => { answer = next; } };
  }
  const dirs = async (store: KakaoStore, threadId: string) => (await store.listMessages(threadId)).map((message) => `${message.dir}${message.aiOk ? "+ai" : ""}`);
  const rejects = async (run: () => Promise<unknown>, code: string) => { await assert.rejects(run, (error: unknown) => error instanceof Error && error.message === code, `${code} 여야 해요`); };
  const texts = (body: Body | null) => (body?.template.outputs ?? []).map((item) => item.simpleText.text);
  const NOTICE = kakaoNoticeText("달빛 베이커리");
  /** 손님 대화를 연다 — 첫 말(안내 받음) + 동의 단추 */
  const consented = async (w: Awaited<ReturnType<typeof makeWorld>>, user: string) => { await w.say(user, "안녕하세요"); await w.consent(user); };

  await rule("1) 꺼짐 — 스위치가 꺼지면 받는 길 · 사장님 길 · 목록 모두 없던 것과 같다(보관 정리만은 기한대로)", async () => {
    const w = await makeWorld();
    const before = JSON.stringify([...w.store.memory.threads.values()]);
    const off = await inbound.handleKakaoInbound(w.token, w.secret, w.skill("u_off", "안녕하세요"), { ...w.inboundDeps, env: { CS_REPLY_ENABLED: "1" } });
    assert.deepEqual(off, { status: 404, body: null }, "받는 길 404");
    assert.equal(JSON.stringify([...w.store.memory.threads.values()]), before, "꺼지면 적지 않는다");
    assert.equal(inbound.kakaoInboundOpen(w.token, { CS_REPLY_ENABLED: "1" }), false, "몸을 읽기 전 문도 닫힘");
    const offDeps = { ...w.deps, env: { CS_REPLY_ENABLED: "1" } };
    await rejects(() => server.kakaoConnectionState(PROJECT, OWNER, ORIGIN, offDeps), "KAKAO_OFF");
    await rejects(() => server.connectKakao(PROJECT, { hash: OWNER, userId: "user-1" }, ORIGIN, offDeps), "KAKAO_OFF");
    await rejects(() => server.saveKakaoKey(PROJECT, OWNER, KEY, ORIGIN, offDeps), "KAKAO_OFF");
    await rejects(() => server.disconnectKakao(PROJECT, OWNER, offDeps), "KAKAO_OFF");
    await rejects(() => server.kakaoThreadView(PROJECT, OWNER, "00000000-0000-4000-8000-000000000000", offDeps), "KAKAO_OFF");
    await rejects(() => server.sendKakaoReply(PROJECT, OWNER, "00000000-0000-4000-8000-000000000000", { text: "a", edited: false }, offDeps), "KAKAO_OFF");
    await rejects(() => server.markKakaoHandled(PROJECT, OWNER, "00000000-0000-4000-8000-000000000000", true, offDeps), "KAKAO_OFF");
    await rejects(() => draftModule.draftKakaoReply(PROJECT, OWNER, "00000000-0000-4000-8000-000000000000", {}, { ...w.draftDeps, env: { CS_REPLY_ENABLED: "1" } }), "KAKAO_OFF");
    assert.deepEqual(await server.listKakaoInbox(OWNER, offDeps), [], "목록은 빈 칸");
    assert.ok(!/csKakaoEnabled/.test(strip(read("lib/cs-kakao/retention.ts"))), "보관 정리는 스위치를 보지 않는다");
    for (const [file, count] of [["app/api/projects/[projectId]/kakao/route.ts", 4], ["app/api/projects/[projectId]/kakao/threads/[threadId]/route.ts", 4]] as const) {
      const source = strip(read(file));
      const handlers = [...source.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\([^)]*\) \{\n\s*(.*)/g)];
      assert.equal(handlers.length, count, `${file} 메서드 수`);
      for (const handler of handlers) assert.equal(handler[2].trim(), 'if (!csKakaoEnabled()) return kakaoFail("KAKAO_OFF", 404);', `${file} ${handler[1]} 는 스위치 먼저`);
    }
    // 목록 길 — 스위치가 꺼지면 표를 읽지 않는다(listKakaoInbox 가 먼저 본다)
    assert.match(strip(read("lib/cs-kakao/server.ts")), /export async function listKakaoInbox[\s\S]*?if \(!csKakaoEnabled\(r\.env\)\) return \[\];/);
  });

  await rule("2) 받는 길 검증 — 주소 열쇠 · 헤더 비밀 값 · 처음 받은 봇 번호 중 하나라도 틀리면 404 · 이상한 몸은 400 · 404 · 413 은 몸을 읽기 전에", async () => {
    const w = await makeWorld();
    const body = w.skill("u_a", "안녕하세요");
    assert.equal((await w.post(body, { token: "A".repeat(43) })).status, 404, "없는 열쇠");
    assert.equal((await w.post(body, { token: "short" })).status, 404, "모양이 틀린 열쇠");
    assert.equal((await w.post(body, { secret: null })).status, 404, "헤더 값 없음");
    assert.equal((await w.post(body, { secret: "B".repeat(43) })).status, 404, "틀린 헤더 값");
    assert.equal((await w.post(body, { secret: `${w.secret}x` })).status, 404, "모양이 틀린 헤더 값");
    // 남의 가게 헤더 값 — 다른 연결의 값으로는 못 들어온다
    const other = await makeWorld();
    assert.equal((await w.post(body, { secret: other.secret })).status, 404, "다른 가게의 헤더 값");
    assert.equal(w.store.memory.threads.size, 0, "검증 전에는 적지 않는다");
    // 처음 받은 봇만 — 그 뒤 다른 봇은 404
    assert.equal((await w.post(body)).status, 200);
    assert.equal((await w.store.connectionBySite("site-1"))?.botId, BOT, "봇 번호를 잡아 둔다");
    assert.equal((await w.say("u_b", "다른 봇", { bot: "aaaaaaaaaaaaaaaaaaaaaaaa" })).status, 404, "다른 봇은 받지 않는다");
    // 이상한 몸 — 400(적지 않음)
    for (const bad of [null, "글", {}, { userRequest: { user: { id: "" } }, bot: { id: BOT } }, { userRequest: { user: { id: "u 공백" }, utterance: "a" }, bot: { id: BOT } }, { userRequest: { user: { id: "u_c" }, utterance: "a" }, bot: {} }])
      assert.equal((await w.post(bad)).status, 400, `이상한 몸: ${JSON.stringify(bad)}`);
    // 길 — 스위치 · 열쇠 모양(문)을 먼저, 그다음 크기(머리말 · 읽으며), 그다음 handleKakaoInbound(머리말 값)
    const route = strip(read("app/api/inbound/kakao/[token]/route.ts"));
    const order = ["kakaoInboundOpen(token)", "content-length", "readCappedText(request", "handleKakaoInbound(token, request.headers.get(KAKAO_HEADER_NAME), body)"].map((part) => route.indexOf(part));
    assert.ok(order.every((at) => at >= 0) && order.every((at, index) => index === 0 || at > order[index - 1]), `받는 길 순서: ${order.join(",")}`);
    assert.match(route, /status: 413/);
    assert.match(read("lib/cs-kakao/inbound.ts"), /if \(!csKakaoEnabled\(env\) \|\| !KAKAO_TOKEN_PATTERN\.test\(token\)\) return hidden;/);
    assert.ok(config.KAKAO_LIMITS.bodyBytes <= 64_000);
  });

  await rule("3) 5초 답 모양 — 스킬 응답 2.0 · 말풍선 1~3 · 1,000자 안 · 바로가기는 안내에만(글 14자 안 · 우리 값은 extra) · 저장 실패에도 응답 모양", async () => {
    const w = await makeWorld();
    const shapes: Array<Body | null> = [];
    const first = await w.say("u_s", "케이크 주문돼요?"); shapes.push(first.body);
    shapes.push((await w.say("u_s", "또 물어요")).body);
    shapes.push((await w.consent("u_s")).body);
    shapes.push((await w.say("u_s", "2호 있어요?")).body);
    shapes.push((await w.refuse("u_s")).body);
    shapes.push((await w.say("u_s", "x".repeat(3000))).body);
    for (const body of shapes) {
      assert.ok(body && body.version === "2.0", "version 2.0");
      const outs = body.template.outputs;
      assert.ok(outs.length >= 1 && outs.length <= 3, `말풍선 ${outs.length}`);
      for (const out of outs) assert.ok(out.simpleText.text.length > 0 && out.simpleText.text.length <= 1000, "simpleText 1~1000자");
    }
    // 바로가기 — 첫 안내 응답에만, 둘(동의 · 거절), 글 14자 안, action message, extra 에 우리 고정 값
    assert.deepEqual(texts(first.body), [copy.KAKAO_CUSTOMER.received, NOTICE], "접수 한 줄 + 안내");
    const quick = first.body!.template.quickReplies!;
    assert.equal(quick.length, 2);
    assert.deepEqual(quick.map((item) => item.extra[config.KAKAO_EXTRA_KEY]), [config.KAKAO_CONSENT_CODE, config.KAKAO_REFUSE_CODE]);
    for (const item of quick) { assert.ok(item.label.length <= 14, `단추 글 14자: ${item.label}`); assert.equal(item.action, "message"); assert.ok(item.messageText); }
    // 단추는 고르기 전에만 — 안내 응답 · 고르기 전 자동 답(칸 24)에는 있고, 고른 뒤(동의 · 거절)에는 없다
    assert.equal(shapes[1]?.template.quickReplies?.length, 2, "고르기 전 자동 답에도 단추 둘");
    // 바꾼 까닭: 단추를 다는 응답에는 늘 안내 글이 같이 간다(칸 28 — 안내가 닿았는지 우리는 모른다, 대조 #966 2차 a1)
    assert.deepEqual(texts(shapes[1]), [copy.KAKAO_CUSTOMER.received, NOTICE], "단추를 다시 달 때 안내 글도 다시 싣는다");
    assert.equal(shapes.slice(2).filter((body) => body?.template.quickReplies).length, 0, "고른 뒤에는 단추 없음");
    // 상담 연결(operator) 단추를 우리가 만들지 않는다 — 손님은 채팅방의 상담 연결을 쓴다
    assert.ok(!JSON.stringify(shapes).includes("operator"));
    // 저장이 실패해도 길은 스킬 응답 모양으로 '받지 못했어요'(받았다고 하지 않는다)
    const route = strip(read("app/api/inbound/kakao/[token]/route.ts"));
    assert.match(route, /catch \(error\) \{[\s\S]*?skillResponse\(\{ texts: \[KAKAO_CUSTOMER\.busy\]/);
    // 1분 한도 — 적지 않고 '받지 못했어요'
    const limited = await inbound.handleKakaoInbound(w.token, w.secret, w.skill("u_lim", "한도"), { ...w.inboundDeps, allow: async () => false });
    assert.deepEqual(texts(limited.body), [copy.KAKAO_CUSTOMER.busy]);
    assert.equal(await w.threadOf("u_lim"), null, "한도면 적지 않는다");
    // 받는 길에는 AI 를 부르는 코드가 없다(칸 13) — 같은 요청 안의 일은 저장 몇 번뿐
  });

  await rule("4) 나이와 동의 — 고르기가 먼저: 안내 전 말 · 고르지 않은 대화 · 직접 친 같은 글 · 안내 전 동의 단추는 AI 에 안 감 · 동의 뒤 글만 · AI 꺼진 홈페이지는 안내 없음", async () => {
    const w = await makeWorld();
    await w.say("u_c", "케이크 주문돼요?");
    let thread = (await w.threadOf("u_c"))!;
    assert.ok(thread.noticeAt && thread.aiChoice === "none", "안내 보냄 · 아직 고르지 않음");
    // 고르지 않고 계속 말함 — AI 재료가 아니다
    await w.say("u_c", "2호요");
    // 손님이 단추 글을 직접 쳤다(extra 없음) — 동의가 아니다
    const typed = await w.say("u_c", copy.KAKAO_CUSTOMER.consentSay);
    // 고르기 전 자동 답 — 단추와 안내 글이 같이(칸 28)
    assert.deepEqual(texts(typed.body), [copy.KAKAO_CUSTOMER.received, NOTICE]);
    assert.equal((await w.threadOf("u_c"))!.aiChoice, "none", "직접 친 글은 동의가 아니다");
    // 동의 단추 — 그때부터
    const ok = await w.consent("u_c");
    assert.deepEqual(texts(ok.body), [copy.KAKAO_CUSTOMER.consentAck]);
    thread = (await w.threadOf("u_c"))!;
    assert.equal(thread.aiChoice, "consented");
    await w.say("u_c", "가격은요?");
    assert.deepEqual(await dirs(w.store, thread.id), ["in", "notice", "in", "in", "consent", "in+ai"], "동의 뒤 글만 AI 재료");
    // 두 번 누른 동의 단추 — 확인은 한 번, 대화에 남지만 AI 재료가 아니다
    const twice = await w.consent("u_c");
    assert.deepEqual(texts(twice.body), [copy.KAKAO_CUSTOMER.received]);
    assert.equal((await dirs(w.store, thread.id)).at(-1), "in");
    // 안내 전 동의 단추(다른 블록 · 옛 대화에서 온 값) — 동의가 아니다
    const early = await w.consent("u_early");
    assert.equal((await w.threadOf("u_early"))!.aiChoice, "none", "안내 전 동의는 무효");
    assert.equal(early.body?.template.quickReplies, undefined);
    // AI 답 초안이 꺼진 홈페이지 — 안내 · 단추 없음 · 말은 AI 재료가 아니다
    const quiet = await makeWorld({ aiOn: false });
    const said = await quiet.say("u_q", "안녕하세요");
    assert.deepEqual(texts(said.body), [copy.KAKAO_CUSTOMER.received]);
    await quiet.consent("u_q");
    const q = (await quiet.threadOf("u_q"))!;
    assert.ok(q.noticeAt === null && q.aiChoice === "none");
    assert.ok((await dirs(quiet.store, q.id)).every((item) => !item.includes("+ai")));
    // 나이: 안내 · 단추 글에 '만 14세 이상'이 들어 있다(동의 = 나이를 밝힘)
    assert.ok(copy.KAKAO_CUSTOMER.consentSay.includes("만 14세 이상") && copy.KAKAO_CUSTOMER.consentButton.includes("14세 이상") && NOTICE.includes("만 14세 이상"));
    // 동시에 온 안내 둘 — 안내는 한 번(조건부)
    const race = await makeWorld();
    const [a, b] = await Promise.all([race.say("u_r", "하나"), race.say("u_r", "둘")]);
    // 바꾼 까닭: 단추를 다는 응답에는 늘 안내 글(칸 28) — 응답 둘 다 안내를 싣고, 안내를 잡는 일(대화의 안내 줄)은 한 번
    assert.equal([a, b].filter((result) => texts(result.body).includes(NOTICE)).length, 2, "단추 단 응답마다 안내 글");
    const r = (await race.threadOf("u_r"))!;
    assert.equal((await dirs(race.store, r.id)).filter((item) => item === "notice").length, 1);
  });

  await rule("5) 거절 — [AI 빼고] 단추 · 글 거절(톡톡 판별) · 동의 뒤에도 언제든 · 거절 뒤 동의 무효 · 확인 한 번 · 거절은 말보다 먼저", async () => {
    const w = await makeWorld();
    await w.say("u_r1", "안녕하세요");
    const no = await w.refuse("u_r1");
    assert.deepEqual(texts(no.body), [copy.KAKAO_CUSTOMER.refusedAck]);
    assert.equal((await w.threadOf("u_r1"))!.aiChoice, "refused");
    const again = await w.refuse("u_r1");
    assert.deepEqual(texts(again.body), [copy.KAKAO_CUSTOMER.received], "확인은 한 번");
    await w.consent("u_r1");
    assert.equal((await w.threadOf("u_r1"))!.aiChoice, "refused", "거절 뒤 동의 단추는 무효");
    // 동의 뒤 글 거절 — 톡톡과 같은 판별(lib/cs-talktalk/events.ts isRefusal 를 가져다 쓴다)
    await consented(w, "u_r2");
    const typed = await w.say("u_r2", "AI 쓰지 마세요");
    assert.deepEqual(texts(typed.body), [copy.KAKAO_CUSTOMER.refusedAck]);
    const t2 = (await w.threadOf("u_r2"))!;
    assert.equal(t2.aiChoice, "refused");
    assert.ok((await dirs(w.store, t2.id)).at(-2) === "in" && (await dirs(w.store, t2.id)).at(-1) === "auto", "거절 말 · 확인");
    assert.match(read("lib/cs-kakao/events.ts"), /import \{ isRefusal, talkTextKey \} from "\.\.\/cs-talktalk\/events";/);
    // 안내 전 첫 말이 거절이면 — 안내하지 않고 확인도 없다(안내를 보지 않았다) · AI 에 가지 않는다
    const first = await w.say("u_r3", "AI 빼고 답해 주세요");
    assert.deepEqual(texts(first.body), [copy.KAKAO_CUSTOMER.received]);
    const t3 = (await w.threadOf("u_r3"))!;
    assert.ok(t3.aiChoice === "refused" && t3.noticeAt === null);
    await w.say("u_r3", "케이크 있어요?");
    assert.equal((await w.threadOf("u_r3"))!.noticeAt, null, "거절한 대화에는 안내를 보내지 않는다");
    // 거절은 말보다 먼저 — 잡기가 먼저 적힌다(그 사이 연 초안이 거절 직전 말로 AI 를 부르지 않게)
    const source = strip(read("lib/cs-kakao/inbound.ts"));
    assert.ok(source.indexOf("claimRefusal(thread.id") < source.indexOf("for (const message of decision.messages)"), "거절 잡기 → 말 적기");
  });

  await rule("5-1) 홀로 쓴 거절('아니요' · '동의 안 합니다')은 고르기 전 안내 바로 뒤(톡톡과 같은 창) · 동의 뒤 사장님 답이 아직 없을 때 거절 — 사장님 답이 나간 뒤의 '아니요'는 그 물음에 한 답 · '동의'를 가리킨 거절은 언제든", async () => {
    const w = await makeWorld();
    // 고르기 전 안내 바로 뒤 — 홀로 쓴 거절도 거절
    await w.say("u_a1", "안녕하세요");
    const alone = await w.say("u_a1", "동의 안 합니다");
    assert.deepEqual(texts(alone.body), [copy.KAKAO_CUSTOMER.refusedAck]);
    assert.equal((await w.threadOf("u_a1"))!.aiChoice, "refused");
    // 동의한 대화 · 사장님 답이 아직 없음 — 그 말이 답할 물음은 안내뿐이라 홀로 쓴 거절도 거절(문장마다 따로 된 대화)
    for (const [index, text] of ["아니요", "동의 안 합니다", "아니요 괜찮아요"].entries()) {
      const user = `u_a2_${index}`;
      await consented(w, user);
      const answer = await w.say(user, text);
      assert.deepEqual(texts(answer.body), [copy.KAKAO_CUSTOMER.refusedAck], `동의 뒤 사장님 답 전 '${text}'는 거절 확인`);
      assert.equal((await w.threadOf(user))!.aiChoice, "refused", `동의 뒤 사장님 답 전 '${text}'는 거절`);
      assert.ok((await dirs(w.store, (await w.threadOf(user))!.id)).every((item) => !item.includes("+ai")), `'${text}'는 AI 재료가 아니다`);
    }
    // 동의한 대화 · 사장님 답('매장에서 드시나요?')이 손님에게 간 뒤 — 그 물음에 답한 '아니요'는 거절이 아니다. '동의'를 가리킨 거절은 그래도 거절
    await w.saveKey();
    for (const [index, [text, choice]] of ([["아니요", "consented"], ["아니요 괜찮아요", "consented"], ["동의 안 합니다", "refused"]] as const).entries()) {
      const user = `u_a4_${index}`;
      await consented(w, user);
      await w.say(user, "포장 되나요?");
      w.clock.at += 1000;
      await w.reply(user, "매장에서 드시나요?");
      await w.say(user, "", { params: { [config.KAKAO_REPLY_PARAM]: w.sent.at(-1)!.replyId } });
      const answer = await w.say(user, text);
      assert.equal((await w.threadOf(user))!.aiChoice, choice, `사장님 답 뒤 '${text}' → ${choice}`);
      assert.deepEqual(texts(answer.body), [choice === "refused" ? copy.KAKAO_CUSTOMER.refusedAck : copy.KAKAO_CUSTOMER.received]);
    }
    const u_a2 = "u_a2_anchored";
    await consented(w, u_a2);
    // 동의 뒤에도 AI 를 가리킨 거절은 언제든 거절(닻 + 신호)
    const anchored = await w.say(u_a2, "AI 답은 빼 주세요");
    assert.deepEqual(texts(anchored.body), [copy.KAKAO_CUSTOMER.refusedAck]);
    assert.equal((await w.threadOf(u_a2))!.aiChoice, "refused");
    // 고르기 전이라도 안내 뒤 창(톡톡 TALKTALK_LIMITS.refusalAloneWindowMs)이 지난 홀로 말은 거절로 치지 않는다 — 고르지 않은 대화는 어차피 AI 에 가지 않는다
    await w.say("u_a3", "안녕하세요");
    w.clock.at = NOW + talkConfig.TALKTALK_LIMITS.refusalAloneWindowMs + 60_000;
    const late = await w.say("u_a3", "아니요");
    // 고르기 전 자동 답 — 단추와 안내 글이 같이(칸 28)
    assert.deepEqual(texts(late.body), [copy.KAKAO_CUSTOMER.received, NOTICE]);
    assert.equal((await w.threadOf("u_a3"))!.aiChoice, "none");
    w.clock.at = NOW;
    // 같은 창 · 같은 판별을 쓴다(따로 만든 창 · 따로 만든 낱말 없음)
    assert.match(read("lib/cs-kakao/events.ts"), /TALKTALK_LIMITS\.refusalAloneWindowMs/);
  });

  await rule("6) 상담 연결 — 사람을 찾는 글은 거절(그 대화는 다시 AI 에 안 감) · 단추로 상담 연결을 만들지 않는다", async () => {
    const w = await makeWorld();
    await consented(w, "u_h");
    for (const text of ["상담사 연결해 주세요", "사람이랑 얘기하고 싶어요"]) {
      const user = `u_h_${text.length}`;
      await consented(w, user);
      await w.say(user, text);
      assert.equal((await w.threadOf(user))!.aiChoice, "refused", `사람 찾기는 거절: ${text}`);
      await w.say(user, "그럼 가격은요?");
      assert.ok((await dirs(w.store, (await w.threadOf(user))!.id)).every((item) => !item.includes("+ai")), "그 뒤 말도 AI 재료가 아니다");
    }
    assert.ok(!/operator/.test(strip(read("lib/cs-kakao/events.ts"))), "상담 연결 단추는 만들지 않는다(채팅방 메뉴 · 1:1 채팅)");
    assert.ok(copy.KAKAO_CONNECT.step9.includes("{oneToOne}"), "연결 칸이 1:1 채팅 켜기를 알려 준다");
  });

  await rule("7) 친구 아님 — 접수 한 줄에 채널 추가 · 보내기는 카카오를 부르지 않고 NOT_FRIEND · 친구가 되면 보낸다", async () => {
    const w = await makeWorld();
    await w.saveKey();
    const said = await w.say("u_nf", "안녕하세요", { friend: false });
    assert.equal(texts(said.body)[0], `${copy.KAKAO_CUSTOMER.received}\n${copy.KAKAO_CUSTOMER.addChannel}`);
    assert.equal((await w.threadOf("u_nf"))!.friend, false);
    const view = await w.view("u_nf");
    assert.equal(view.thread.friend, false, "화면이 친구 아님을 안다(보내기 잠금 · 다른 길 한 줄 — 칸 15)");
    await rejects(() => w.reply("u_nf", "네 가능해요"), "NOT_FRIEND");
    assert.equal(w.sent.length, 0, "카카오를 부르지 않는다(돈 · 실패 없음)");
    assert.equal((await w.store.listMessages((await w.threadOf("u_nf"))!.id)).filter((m) => m.dir === "out").length, 0, "보낸 줄을 남기지 않는다");
    // 손님이 채널을 추가하고 다시 말하면 — 보낸다
    await w.say("u_nf", "추가했어요");
    await w.reply("u_nf", "네 가능해요");
    assert.equal(w.sent.length, 1);
    // 카카오 손님은 연락처를 남기지 않는다 — 다른 길은 상담 연결 뒤 1:1 채팅만(대조 #966 2차 b11: '남긴 연락처로 문자 · 전화'를 뺐다)
    assert.match(copy.KAKAO_UI.notFriend, /1:1 채팅/); assert.ok(!/연락처|문자|전화/.test(copy.KAKAO_UI.notFriend), "카카오 손님이 남기지 않은 연락처를 말하지 않는다");
  });

  await rule("8) 보내기 한 번 — 보내는 중 먼저 · 글은 우리 스킬이 내줌(같은 손님 · 30분) · 겹침 SEND_BUSY · 같은 누름은 다시 안 보냄 · 키 없음 · 틀린 키", async () => {
    const w = await makeWorld();
    await w.say("u_p", "주차돼요?");
    await rejects(() => w.reply("u_p", "네"), "KEY_MISSING");
    await w.saveKey();
    await rejects(() => w.reply("u_p", "  "), "TEXT_EMPTY");
    await rejects(() => w.reply("u_p", "가".repeat(1001)), "TEXT_TOO_LONG");
    const done = await w.reply("u_p", "가게 앞 두 대 돼요", "11111111-1111-4111-8111-111111111111");
    assert.equal(w.sent.length, 1);
    assert.equal(w.sent[0].pendingState, "sending", "부르기 전에 '보내는 중'으로 적어 둔다");
    assert.deepEqual({ key: w.sent[0].key, bot: w.sent[0].bot, user: w.sent[0].user }, { key: KEY, bot: BOT, user: "u_p" });
    // 카카오의 SUCCESS 는 요청 접수 — 우리 스킬이 그 답을 내주기 전에는 '보내는 중'(칸 21)
    const out = done.messages.filter((m) => m.dir === "out");
    assert.equal(out.length, 1); assert.equal(out[0].state, "sending");
    assert.equal(done.thread.answeredAt, null, "내주기 전에는 답한 때가 없다");
    // 이벤트 블록이 우리 스킬을 부른다 — 저장해 둔 글 그대로(손님 말로 적지 않는다)
    const replyId = w.sent[0].replyId;
    const served = await w.say("u_p", "", { params: { [config.KAKAO_REPLY_PARAM]: replyId } });
    assert.deepEqual(texts(served.body), ["가게 앞 두 대 돼요"]);
    assert.equal(served.body?.template.quickReplies, undefined);
    const shown = await w.view("u_p");
    assert.equal(shown.messages.filter((m) => m.dir === "out")[0].state, "done");
    assert.ok(shown.thread.answeredAt, "답한 때");
    assert.equal((await dirs(w.store, (await w.threadOf("u_p"))!.id)).filter((item) => item === "in").length, 1, "내준 요청은 손님 말이 아니다");
    // 다른 손님 · 모르는 번호 · 30분 지난 답은 내주지 않는다
    assert.equal((await w.say("u_other", "", { params: { [config.KAKAO_REPLY_PARAM]: replyId } })).status, 404, "다른 손님");
    assert.equal((await w.say("u_p", "", { params: { [config.KAKAO_REPLY_PARAM]: "00000000-0000-4000-8000-000000000000" } })).status, 404, "모르는 번호");
    w.clock.at += config.KAKAO_LIMITS.replyServeMs + 1000;
    assert.equal((await w.say("u_p", "", { params: { [config.KAKAO_REPLY_PARAM]: replyId } })).status, 404, "오래된 답");
    // 같은 누름의 다시 시도 — 다시 안 보낸다
    await w.reply("u_p", "가게 앞 두 대 돼요", "11111111-1111-4111-8111-111111111111");
    assert.equal(w.sent.length, 1, "같은 누름은 한 번");
    // 겹침 — 한 대화에 보내기는 하나씩
    await w.say("u_p", "고마워요");
    let release: () => void = () => undefined;
    w.hooks.onSend = () => new Promise<void>((resolve) => { release = resolve; });
    const first = w.reply("u_p", "또 오세요", "22222222-2222-4222-8222-222222222222");
    await new Promise((resolve) => setTimeout(resolve, 10));
    await rejects(() => w.reply("u_p", "또 오세요!", "33333333-3333-4333-8333-333333333333"), "SEND_BUSY");
    release(); await first; w.hooks.onSend = undefined;
    assert.equal(w.sent.length, 2, "겹친 요청은 카카오를 부르지 않는다");
    // 결과 — 갔는지 모름은 대화에 남고 같은 누름은 SEND_UNKNOWN · 확실히 안 감은 지운다 · 틀린 키는 다시 넣기 전까지 안 보냄
    await w.say("u_p", "하나 더요");
    w.outcomes.push({ ok: false, code: "unknown" });
    await rejects(() => w.reply("u_p", "확인할게요", "44444444-4444-4444-8444-444444444444"), "SEND_UNKNOWN");
    await rejects(() => w.reply("u_p", "확인할게요", "44444444-4444-4444-8444-444444444444"), "SEND_UNKNOWN");
    assert.equal(w.sent.length, 3, "갔는지 모름인 누름도 다시 안 보낸다");
    const t = (await w.threadOf("u_p"))!;
    assert.equal((await w.store.listMessages(t.id)).filter((m) => m.state === "unknown").length, 1);
    for (const [code, error] of [["wallet", "WALLET"], ["setup", "SETUP"], ["failed", "SEND_FAILED"]] as const) {
      const before = (await w.store.listMessages(t.id)).length;
      w.outcomes.push({ ok: false, code });
      await rejects(() => w.reply("u_p", `다른 글 ${code}`), error);
      assert.equal((await w.store.listMessages(t.id)).length, before, `${code}: 안 간 줄은 지운다`);
    }
    w.outcomes.push({ ok: false, code: "key_invalid" });
    await rejects(() => w.reply("u_p", "키 틀림"), "KEY_INVALID");
    const calls = w.sent.length;
    await rejects(() => w.reply("u_p", "키 틀림 다시"), "KEY_INVALID");
    assert.equal(w.sent.length, calls, "틀린 키로는 다시 부르지 않는다");
    await w.saveKey();
    await w.reply("u_p", "키 고침");
    assert.equal(w.sent.length, calls + 1);
  });

  await rule("8-1) Event API 한 번 — 주소 · 머리말에만 키 · 글은 싣지 않음 · 다른 주소로 안 넘어감 · 결과(SUCCESS · FAIL 문구 · ERROR · 5xx · 끊김 · 3xx · 결과 없음)", async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const answer = (status: number, body: unknown) => async (url: string | URL | Request, init?: RequestInit) => { seen.push({ url: String(url), init: init ?? {} }); return new Response(body === null ? "" : JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); };
    const input = { key: KEY, bot: BOT, user: "u_p", replyId: "11111111-1111-4111-8111-111111111111" };
    assert.deepEqual(await sendModule.sendKakaoEvent(input, { fetch: answer(200, { taskId: "t", status: "SUCCESS", message: "", timestamp: 1 }) as typeof fetch }), { ok: true, taskId: "t" });
    const call = seen[0];
    assert.equal(call.url, `https://bot-api.kakao.com/v2/bots/${BOT}/talk`);
    assert.equal(new Headers(call.init.headers).get("authorization"), `KakaoAK ${KEY}`);
    assert.equal(call.init.redirect, "manual", "다른 주소로 넘어가지 않는다");
    const sentBody = JSON.parse(String(call.init.body));
    assert.deepEqual(sentBody, { event: { name: config.KAKAO_EVENT_NAME }, user: [{ type: "botUserKey", id: "u_p" }], params: { [config.KAKAO_REPLY_PARAM]: input.replyId } });
    assert.ok(!String(call.init.body).includes(KEY) && !call.url.includes(KEY), "키는 머리말에만");
    const cases: Array<[number, unknown, string]> = [
      [200, { status: "FAIL", message: "Invalid appKey" }, "key_invalid"], [200, { status: "FAIL", message: "App key not found" }, "key_invalid"],
      [200, { status: "FAIL", message: "Non-sufficient funds" }, "wallet"], [200, { status: "FAIL", message: "Wallet not found" }, "wallet"],
      [200, { status: "FAIL", message: "Invalid bot ID" }, "setup"], [200, { status: "FAIL", message: "Invalid Event name" }, "setup"], [200, { status: "FAIL", message: "The channel is not connected" }, "setup"],
      [200, { status: "FAIL", message: "API request limit exceeded" }, "failed"],
      [200, { status: "ERROR", message: "x" }, "unknown"], [500, null, "unknown"], [200, null, "unknown"], [200, { status: "OK?" }, "unknown"], [400, null, "failed"], [302, null, "failed"],
    ];
    for (const [status, body, code] of cases) assert.deepEqual(await sendModule.sendKakaoEvent(input, { fetch: answer(status, body) as typeof fetch }), { ok: false, code }, `${status} ${JSON.stringify(body)}`);
    assert.deepEqual(await sendModule.sendKakaoEvent(input, { fetch: (async () => { throw new Error("net"); }) as typeof fetch }), { ok: false, code: "unknown" }, "끊김은 갔는지 모름");
    // 미리보기 바꿔 끼우기 — 합성 미리보기에서 이 컴퓨터 주소만
    assert.equal(config.kakaoEventOrigin({ CS_KAKAO_EVENT_ORIGIN: "http://127.0.0.1:9" }), config.KAKAO_EVENT_ORIGIN, "합성 미리보기가 아니면 바꾸지 않는다");
    assert.equal(config.kakaoEventOrigin({ CS_KAKAO_EVENT_ORIGIN: "https://evil.example", SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "prelaunch" }), config.KAKAO_EVENT_ORIGIN);
  });

  await rule("9) 키 봉인 — 해시 · 봉인만 저장 · 화면 · 답 · 기록에 열쇠 · 헤더 값 · 키 · 사용자 값 · 손님 글이 없다 · 로그인한 계정만 연결", async () => {
    const logs: string[] = [];
    const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
    for (const name of ["log", "warn", "error", "info"] as const) console[name] = (...args: unknown[]) => { logs.push(args.map((item) => (typeof item === "string" ? item : JSON.stringify(item))).join(" ")); };
    try {
      const w = await makeWorld();
      assert.match(w.token, inbound.KAKAO_TOKEN_PATTERN); assert.match(w.secret, inbound.KAKAO_TOKEN_PATTERN);
      assert.notEqual(w.token, w.secret, "주소 열쇠와 헤더 값은 다르다");
      const connection = (await w.store.connectionBySite("site-1"))!;
      assert.equal(connection.tokenHash, await inbound.kakaoTokenHash(w.token));
      assert.equal(connection.secretHash, await inbound.kakaoSecretHash(w.secret));
      const stored = JSON.stringify(w.store.memory.connections.get(connection.id));
      assert.ok(!stored.includes(w.token) && !stored.includes(w.secret), "열쇠 · 헤더 값 그대로는 저장하지 않는다");
      const again = await server.connectKakao(PROJECT, { hash: OWNER, userId: "user-1" }, ORIGIN, w.deps);
      assert.ok(again.connected && again.url === `${ORIGIN}${server.KAKAO_INBOUND_PATH}${w.token}` && again.header?.value === w.secret, "다시 눌러도 같은 값");
      const fresh = await makeWorld();
      await fresh.store.deleteConnection((await fresh.store.connectionBySite("site-1"))!.id);
      await rejects(() => server.connectKakao(PROJECT, { hash: OWNER, userId: null }, ORIGIN, fresh.deps), "ACCOUNT_LOGIN_REQUIRED");
      await rejects(() => server.connectKakao(PROJECT, { hash: OWNER, userId: "user-1" }, ORIGIN, { ...fresh.deps, ring: async () => null }), "VAULT_UNAVAILABLE");
      // 보내기 키 — 모양 · 봉인 · 다시 보여 주지 않음
      await rejects(() => server.saveKakaoKey(PROJECT, OWNER, "짧음", ORIGIN, w.deps), "KEY_FORMAT");
      await rejects(() => server.saveKakaoKey(PROJECT, OWNER, "has space inside the key 0000", ORIGIN, w.deps), "KEY_FORMAT");
      const state = await server.saveKakaoKey(PROJECT, OWNER, `  ${KEY}  `, ORIGIN, w.deps);
      assert.ok(state.connected && state.key === "ok");
      assert.ok(!JSON.stringify(state).includes(KEY), "연결 상태에 키가 없다");
      assert.ok(!JSON.stringify([...w.store.memory.connections.values()]).includes(KEY), "키 그대로는 저장하지 않는다");
      // 봉인은 가게마다 묶인다 — 다른 가게 자리로는 열리지 않는다
      const { open } = await import("../lib/agent/vault-sealed/crypto");
      const sealed = (await w.store.connectionBySite("site-1"))!.keySealed!;
      await assert.rejects(() => open(w.ring, { id: "site-2", customerId: "site-2", site: "kakao", kind: "rest-key" }, sealed));
      // 손님 대화 · 보내기 · 실패 — 기록에 남지 않는다
      const SECRET_TEXT = "제 번호는 010-9876-5432 예요";
      await consented(w, "u_secret_user"); await w.say("u_secret_user", SECRET_TEXT);
      const view = await w.view("u_secret_user");
      for (const secret of [KEY, w.token, w.secret, "u_secret_user"]) assert.ok(!JSON.stringify(view).includes(secret), "대화 화면에 키 · 열쇠 · 값 · 사용자 값이 없다");
      await w.reply("u_secret_user", "네 가능해요");
      w.outcomes.push({ ok: false, code: "failed" });
      await rejects(() => w.reply("u_secret_user", "두 번째 답"), "SEND_FAILED");
      w.outcomes.push({ ok: false, code: "unknown" });
      await rejects(() => w.reply("u_secret_user", "세 번째 답"), "SEND_UNKNOWN");
      await inbound.handleKakaoInbound(w.token, w.secret, w.skill("u_secret_user", SECRET_TEXT), { ...w.inboundDeps, store: { ...w.store, addMessage: async () => { throw new Error("DB_DOWN"); } } as KakaoStore }).catch(() => null);
      for (const line of logs) for (const secret of [KEY, w.token, w.secret, "u_secret_user", "9876", "네 가능해요", "두 번째 답"]) assert.ok(!line.includes(secret), `기록에 남으면 안 돼요: ${line.slice(0, 80)}`);
      for (const file of ["app/api/inbound/kakao/[token]/route.ts", "app/api/projects/[projectId]/kakao/route.ts", "app/api/projects/[projectId]/kakao/threads/[threadId]/route.ts", "lib/cs-kakao/http.ts", "lib/cs-kakao/inbound.ts", "lib/cs-kakao/server.ts", "lib/cs-kakao/draft.ts", "lib/cs-kakao/send.ts"]) {
        const source = strip(read(file));
        for (const call of source.match(/console\.(log|warn|error|info)\([^;]*\);/g) ?? []) assert.ok(!/token|key|secret|text|body|user|message|draft|parsed/i.test(call.replace(/JSON\.stringify\(\{ event: "[a-z_]+", code(: [^}]+)? \}\)/, "")), `${file}: ${call}`);
      }
    } finally {
      Object.assign(console, saved);
    }
  });

  await rule("10) 남의 것 — 남의 홈페이지 · 남의 대화는 없는 것과 같다", async () => {
    const w = await makeWorld();
    await w.saveKey();
    await consented(w, "u_mine");
    const thread = (await w.threadOf("u_mine"))!;
    await rejects(() => server.kakaoConnectionState("project-2", OWNER, ORIGIN, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => server.connectKakao("project-2", { hash: OWNER, userId: "user-1" }, ORIGIN, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => server.saveKakaoKey("project-2", OWNER, KEY, ORIGIN, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => server.disconnectKakao("project-2", OWNER, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => server.kakaoThreadView(PROJECT, "other-owner", thread.id, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => server.sendKakaoReply(PROJECT, "other-owner", thread.id, { text: "a", edited: false }, w.deps), "PROJECT_NOT_FOUND");
    await rejects(() => draftModule.draftKakaoReply(PROJECT, "other-owner", thread.id, {}, w.draftDeps), "PROJECT_NOT_FOUND");
    // 남의 홈페이지 주인이 자기 프로젝트로 내 대화 번호를 부름 — 없는 대화
    const other = { ...w.deps, site: async (projectId: string) => (projectId === "project-2" ? siteOf("site-2", "project-2") : null) };
    await w.store.createConnection({ siteId: "site-2", tokenHash: "f".repeat(64), tokenSealed: (await w.store.connectionBySite("site-1"))!.tokenSealed, secretHash: "e".repeat(64), secretSealed: (await w.store.connectionBySite("site-1"))!.secretSealed }, NOW);
    await rejects(() => server.kakaoThreadView("project-2", "other-owner", thread.id, other), "THREAD_NOT_FOUND");
    await rejects(() => server.sendKakaoReply("project-2", "other-owner", thread.id, { text: "a", edited: false }, other), "THREAD_NOT_FOUND");
    await rejects(() => server.markKakaoHandled("project-2", "other-owner", thread.id, true, other), "THREAD_NOT_FOUND");
    assert.deepEqual(await server.listKakaoInbox("other-owner", w.deps), [], "남의 목록에 안 보인다");
    assert.equal((await server.listKakaoInbox(OWNER, w.deps)).length, 1);
    assert.equal(w.sent.length, 0);
  });

  await rule("11) 초안 — AI 꺼짐 · 동의 안 함 · 거절 · 민감 · 글 없는 메시지 · 동의 뒤 글만 · AI 를 부르는 동안 거절하면 버림", async () => {
    const w = await makeWorld();
    // 동의 안 함 — AI 를 부르지 않는다
    await w.say("u_d1", "케이크 주문돼요?");
    assert.deepEqual(await w.draft("u_d1"), { kind: "skipped", why: "no_consent" });
    // 동의 — 동의 전 말은 빼고 동의 뒤 글만 AI 에
    await w.say("u_d2", "동의 전 비밀 말이에요");
    await w.consent("u_d2");
    await w.say("u_d2", "2호 케이크 가격 알려 주세요");
    const state = await w.draft("u_d2");
    assert.equal(state.kind, "ready");
    assert.equal(w.calls.length, 1);
    assert.ok(w.calls[0].user.includes("2호 케이크 가격") && !w.calls[0].user.includes("동의 전 비밀") && !w.calls[0].user.includes(copy.KAKAO_CUSTOMER.consentSay), "동의 뒤 글만");
    // 동의만 하고 아직 글이 없음 — AI 안 부름
    await w.say("u_d3", "안녕"); await w.consent("u_d3");
    assert.notEqual((await w.draft("u_d3")).kind, "ready");
    // 사진 · 파일 — AI 에 가지 않는다
    await consented(w, "u_d4");
    await w.say("u_d4", "https://talk.kakaocdn.net/dna/abc/def/img.jpg");
    assert.deepEqual(await w.draft("u_d4"), { kind: "skipped", why: "no_message" });
    // 민감 — AI 에 가지 않는다
    await consented(w, "u_d5");
    await w.say("u_d5", "제가 당뇨가 있는데 무설탕 케이크 되나요?");
    assert.deepEqual(await w.draft("u_d5"), { kind: "skipped", why: "sensitive" });
    // 거절 — 상태 refused
    await consented(w, "u_d6"); await w.say("u_d6", "가격요?"); await w.refuse("u_d6");
    assert.deepEqual(await w.draft("u_d6"), { kind: "refused" });
    // AI 꺼짐
    const quiet = await makeWorld({ aiOn: false });
    await quiet.say("u_q", "안녕"); await quiet.consent("u_q"); await quiet.say("u_q", "가격요?");
    assert.deepEqual(await quiet.draft("u_q"), { kind: "off" });
    assert.equal(w.calls.length, 1, "지금까지 AI 는 한 번");
    // AI 를 부르는 동안 거절 — 초안을 버린다(저장 안 함)
    await consented(w, "u_d7"); await w.say("u_d7", "주차돼요?");
    // AI 가 답을 쓰는 사이 손님이 [AI 빼고]를 누른다
    w.setAnswer((() => w.refuse("u_d7").then(() => GOOD)) as unknown as Parameters<typeof w.setAnswer>[0]);
    const raced = await w.draft("u_d7");
    const after = (await w.threadOf("u_d7"))!;
    assert.ok(raced.kind !== "ready" && after.draft === null, `거절 뒤 초안 없음: ${raced.kind}`);
    // 새 말이 오면 새 차례
    w.setAnswer(() => GOOD);
    await w.say("u_d2", "하나 더요");
    assert.equal((await w.view("u_d2")).reply.kind, "pending");
  });

  await rule("12) 말 — 기술 말 없음(카카오 메뉴 이름만 그대로) · 안내에 28조의8 ② 다섯 가지 · 톡톡 안내와 같은 표 · 길에는 한국어 없음", () => {
    const menu = Object.values(copy.KAKAO_MENU);
    const lines = [copy.KAKAO_CUSTOMER, copy.KAKAO_UI, copy.KAKAO_CONNECT, copy.KAKAO_ROUTE_MESSAGES].flatMap((table) => Object.entries(table));
    const banned = lines.flatMap(([name, value]) => { let text = String(value); for (const item of menu) text = text.split(item).join(""); const hit = CUSTOMER_BANNED.filter((word) => text.includes(word)); return hit.length ? [`${name}: ${hit.join(", ")}`] : []; });
    assert.deepEqual(banned, [], "기술 말");
    assert.ok(!CUSTOMER_BANNED.some((word) => NOTICE.includes(word)), "안내에 기술 말 없음");
    const anthropic = AI_TRANSFER_RECIPIENTS.find((item) => item.id === "anthropic")!;
    for (const [what, part] of [["받는 곳", anthropic.to], ["나라", anthropic.country], ["연락처", anthropic.contact], ["보관", `최대 ${talkRetentionDays(defaultPlatformLegalSettings.overseasRetention)}일`], ["거부 방법", "AI 빼고"], ["거부 결과", "사장님이 직접"], ["보내는 항목", "메시지 글"], ["때 · 방법", "암호화"]] as const)
      assert.ok(NOTICE.includes(part), `안내에 ${what}`);
    assert.ok(NOTICE.length <= 1000, `한 말풍선(1,000자): ${NOTICE.length}`);
    // 톡톡 안내와 같은 표 — 28조의8 ② 줄이 글자 그대로 같다(한 곳에서 고치면 두 채널이 같이 바뀐다)
    const talk = talkNoticeText("달빛 베이커리");
    for (const line of [TALK_CUSTOMER.noticeItems, TALK_CUSTOMER.noticeWhen]) assert.ok(NOTICE.includes(line) && talk.includes(line), "같은 표의 줄");
    for (const line of talk.split("\n").filter((item) => /^[1-4]\. /.test(item))) assert.ok(NOTICE.includes(line), `톡톡 안내 줄이 카카오 안내에도: ${line.slice(0, 20)}`);
    for (const [name, lead] of [["달빛 베이커리", "달빛 베이커리는 "], ["오늘 식당", "오늘 식당은 "], ["  ", "이 가게는 "]] as const)
      assert.ok(kakaoNoticeText(name).split("\n")[1].startsWith(lead), `안내 첫 줄이 '${lead}'로 시작`);
    const DOUBLE_JOSA = /\((?:은|는|이|가|을|를|과|와|으로|로|이에요|예요)\)/;
    for (const [what, text] of [["안내", NOTICE], ...Object.entries(copy.KAKAO_CUSTOMER), ...Object.entries(copy.KAKAO_UI), ...Object.entries(copy.KAKAO_CONNECT)] as const)
      assert.ok(!DOUBLE_JOSA.test(String(text)), `${what}에 두 조사 표기`);
    // 걸음의 메뉴 이름 자리는 모두 표에 있다(빈 자리 {…} 가 화면에 남지 않는다)
    for (const [name, text] of Object.entries(copy.KAKAO_CONNECT)) assert.ok(!/\{\w+\}/.test(copy.fillKakao(text, copy.KAKAO_MENU)), `${name} 에 채우지 못한 자리`);
    for (const file of ["app/api/inbound/kakao/[token]/route.ts", "app/api/projects/[projectId]/kakao/route.ts", "app/api/projects/[projectId]/kakao/threads/[threadId]/route.ts", "components/kakao-thread.tsx", "components/kakao-connect.tsx", "app/dev/kakao/KakaoFixture.tsx", "app/dev/kakao/page.tsx"])
      assert.ok(!/[가-힣]/.test(strip(read(file))), `${file} 에 한국어를 직접 쓰지 않는다(lib/cs-kakao/copy.ts)`);
    for (const code of Object.keys(copy.KAKAO_ROUTE_MESSAGES)) assert.ok(/^[A-Z_]+$/.test(code));
    // 접수 한 줄은 받았을 때만 — 한도 · 실패 줄은 '받았어요'라고 하지 않는다
    assert.ok(!copy.KAKAO_CUSTOMER.busy.includes("받았"));
  });

  await rule("13) 가져오기 그래프 — 받는 길 · 연결 길 · 목록 · 보관은 AI 코드를 가져오지 않는다 · AI 는 대화 길의 POST 하나(동의 문)", async () => {
    const AI = /^lib\/(llm\/|cs-reply\/(server|prompt|gate|compose)\.ts$|cs-kakao\/draft\.ts$|cs-talktalk\/draft\.ts$)/;
    for (const entry of ["app/api/inbound/kakao/[token]/route.ts", "lib/cs-kakao/inbound.ts", "lib/cs-kakao/server.ts", "app/api/projects/[projectId]/kakao/route.ts", "lib/cs-kakao/retention.ts", "lib/cs-kakao/send.ts", "lib/cs-kakao/events.ts"]) {
      const files = [...closure(entry)];
      assert.deepEqual(files.map(rel).filter((file) => AI.test(file)), [], `${entry} 가 AI 코드를 가져와요`);
      assert.deepEqual(files.filter((file) => SINK.test(readFileSync(file, "utf8"))).map(rel), [], `${entry} 가 AI 주소에 닿아요`);
    }
    const thread = strip(read("app/api/projects/[projectId]/kakao/threads/[threadId]/route.ts"));
    assert.match(thread, /export async function POST[\s\S]*?draftKakaoReply\(/, "초안은 POST 에서만");
    for (const method of ["GET", "PUT", "PATCH"]) {
      const part = thread.split(/export async function /).filter((item) => item.startsWith(`${method}(`)).join("");
      assert.ok(part && !part.includes("draftKakaoReply("), `${method} 는 AI 를 부르지 않는다`);
    }
    const { AI_CONSENT_ROUTES } = await import("../lib/consent/ai-routes");
    const route = AI_CONSENT_ROUTES.find((item) => item.path === "/api/projects/[projectId]/kakao/threads/[threadId]");
    assert.ok(route && route.methods.length === 1 && route.methods[0] === "POST", "초안 쓰기는 AI 국외 이전 동의 문을 지난다");
    assert.ok(route.plain?.PUT && route.plain?.PATCH, "보내기 · 처리 완료는 까닭");
    const importers = ["app/api/projects/[projectId]/kakao/route.ts", "app/api/inbound/kakao/[token]/route.ts", "app/api/plan/inquiries/route.ts"].filter((file) => existsSync(path.join(ROOT, file)) && [...closure(file)].map(rel).includes("lib/cs-kakao/draft.ts"));
    assert.deepEqual(importers, []);
  });

  await rule("14) 표 — 스위치 · DB 점검 · 미리보기 · 마이그레이션 · 보관 정리 · 길의 머리말", async () => {
    const { FEATURE_SWITCHES } = await import("../ops/feature-switches");
    const row = FEATURE_SWITCHES.find((item) => item.env === "CS_KAKAO_ENABLED");
    assert.ok(row && row.state === "owner" && row.why, "스위치 표 — 사장님이 처리방침 PR 과 함께 켠다");
    assert.ok(!/"CS_KAKAO_ENABLED"\s*:\s*"1"/.test(read("wrangler.jsonc")), "운영에서는 꺼져 있다");
    assert.match(read("scripts/preview/env.sh"), /export CS_KAKAO_ENABLED="\$\{CS_KAKAO_ENABLED:-1\}"/, "미리보기는 켬");
    const { MIGRATION_CHECKS } = await import("../lib/schema-readiness");
    const check = MIGRATION_CHECKS.find((item) => item.file === "20261220090000_cs_kakao.sql");
    assert.ok(check && check.onlyWhen?.env === "CS_KAKAO_ENABLED" && check.tables?.length === 3 && check.functions?.includes(retention.KAKAO_MESSAGE_PURGE), "DB 점검 표");
    const sql = read("supabase/migrations/20261220090000_cs_kakao.sql").toLowerCase();
    for (const table of ["kakao_connections", "kakao_threads", "kakao_messages"]) {
      assert.ok(sql.includes(`create table if not exists public.${table}`), `${table} 반복 실행 안전`);
      assert.ok(sql.includes(`alter table public.${table} enable row level security`), `${table} RLS`);
      assert.ok(sql.includes(`revoke all on public.${table} from public, anon, authenticated`), `${table} 손님 열쇠로 못 읽음`);
      assert.ok(sql.includes(`grant all on public.${table} to service_role`), `${table} 서버만`);
    }
    assert.ok((sql.match(/on delete cascade/g) ?? []).length >= 4, "홈페이지 · 연결 · 대화가 지워지면 함께 지워진다");
    assert.ok(!/\b(token|secret|key|rest_key) (text|jsonb)/.test(sql.replace(/token_hash text|token_sealed jsonb|secret_hash text|secret_sealed jsonb|key_sealed jsonb|key_state text/g, "")), "열쇠 · 값 · 키를 글자 그대로 두는 칸이 없다");
    assert.match(sql, /function public\.kakao_purge_old_messages[\s\S]*security definer[\s\S]*set search_path = ''/);
    assert.match(sql, /revoke all on function public\.kakao_purge_old_messages\(timestamptz, timestamptz, integer\) from public, anon, authenticated/);
    // 보관 — 홈페이지 문의와 같은 기간
    const asked: string[] = [];
    const chain = (parts: string[]): Record<string, unknown> => ({
      lt: (column: string, value: string) => chain([...parts, `${column}<${value}`]),
      is: (column: string, value: unknown) => chain([...parts, `${column} is ${String(value)}`]),
      or: (filter: string) => chain([...parts, `or(${filter})`]),
      limit: async () => { asked.push(parts.join(" & ")); return { data: [{ id: "t1" }], error: null }; },
    });
    const db = {
      rpc: async (name: string, args: Record<string, unknown>) => { asked.push(`rpc:${name}:${JSON.stringify(args)}`); return { data: 0, error: null }; },
      from: (table: string) => { asked.push(`from:${table}`); return { select: () => chain([]), delete: () => ({ in: (_c: string, ids: string[]) => ({ select: async () => ({ data: ids.map((id) => ({ id })), error: null }) }) }) }; },
    } as unknown as SupabaseClient;
    assert.deepEqual(await retention.purgeExpiredKakaoThreads(db, NOW), { deleted: 1 });
    assert.ok(asked.some((line) => line.includes(`answered_at<${new Date(NOW - LEAD_RETENTION_AFTER_HANDLED_DAYS * 86_400_000).toISOString()}`)), "답한 뒤 3개월");
    assert.ok(asked.some((line) => line.includes(`last_in_at<${new Date(NOW - LEAD_RETENTION_UNHANDLED_DAYS * 86_400_000).toISOString()}`)), "마지막 손님 말에서 1년");
    assert.ok(asked.some((line) => line.startsWith(`rpc:${retention.KAKAO_MESSAGE_PURGE}:`)), "말 단위 기한");
    assert.ok(asked.includes("from:kakao_threads") && !asked.some((line) => line.includes("talktalk")), "카카오 표만");
    const empty = await retention.purgeExpiredKakaoThreads({ from: () => ({ select: () => ({ lt: () => ({ limit: async () => ({ data: null, error: { code: "42P01" } }), or: () => ({ limit: async () => ({ data: null, error: { code: "42P01" } }) }) }), is: () => ({ lt: () => ({ limit: async () => ({ data: null, error: { code: "42P01" } }) }) }) }) }) } as unknown as SupabaseClient, NOW);
    assert.deepEqual(empty, { deleted: 0, reason: "no_table" }, "표가 없으면 조용히");
    const tick = read("lib/plan-builder/section-service.ts");
    assert.match(tick, /step\("kakao_purge", purgeExpiredKakaoThreadsNow\)/, "5분 예약 실행에서 지운다");
    for (const file of ["app/api/projects/[projectId]/kakao/route.ts", "app/api/projects/[projectId]/kakao/threads/[threadId]/route.ts"]) assert.match(read(file), /KAKAO_HEADERS/);
    assert.match(read("lib/cs-kakao/http.ts"), /"Cache-Control": "private, no-store"/);
    assert.match(read("app/api/inbound/kakao/[token]/route.ts"), /"Cache-Control": "no-store"/);
    // 가짜 카카오(미리보기) — 바깥으로 나가지 않는다
    assert.match(read("scripts/synthetic-e2e/fake-anthropic.mjs"), /https:\/\/bot-api\.kakao\.com\//);
    assert.match(read("scripts/reliability-tests.mts"), /suites\.push\("rule-kakao-channel"\)/);
  });

  await rule("15) 화면 — 연결 칸 아홉 걸음 · 붙여넣을 값 넷마다 [복사] · 보내기 잠금(키 · 친구) · 비용 한 줄", () => {
    const connect = strip(read("components/kakao-connect.tsx"));
    const stepKeys = Object.keys(copy.KAKAO_CONNECT).filter((name) => /^step\d+$/.test(name));
    assert.equal((connect.match(/<li>/g) ?? []).length, stepKeys.length, "문구 표의 걸음이 모두 그려진다");
    for (const name of stepKeys) assert.ok(connect.includes(`KAKAO_CONNECT.${name})`), `${name} 를 그린다`);
    for (const field of ["url", "headerName", "headerValue", "event"]) assert.ok(connect.includes(`row("${field}"`), `${field} 복사 줄`);
    assert.ok(!/state\.key\b[^=]*\bvalue=/.test(connect) && !connect.includes("keySealed"), "키를 다시 보여 주지 않는다");
    // 일반 규칙 — 앱의 비밀 값 입력 칸(…-key-input 표식 · name="password")은 모두 가린 칸 + 보기 단추다(톡톡 · 카카오 · 금고 로그인 · 앞으로 붙일 채널)
    const tsxUnder = (dir: string): string[] => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? tsxUnder(path.join(dir, entry.name)) : entry.name.endsWith(".tsx") ? [path.join(dir, entry.name)] : []);
    let secretInputs = 0;
    for (const file of [...tsxUnder("components"), ...tsxUnder("app")]) {
      const source = strip(read(file));
      for (const input of source.match(/<input\b[\s\S]*?\/>/g) ?? []) {
        if (!/data-[a-z-]+-key-input|name="password"/.test(input)) continue;
        secretInputs += 1;
        assert.match(input, /type=\{\s*show[A-Za-z]*\s*\?\s*"text"\s*:\s*"password"\s*\}|type=\{\s*shown\s*\?\s*"text"\s*:\s*"password"\s*\}/, `${file} 의 비밀 값 칸은 가린 칸이어야 해요`);
        assert.match(source, /aria-pressed=\{\s*show/, `${file} 에 가린 값을 보는 단추(aria-pressed)가 있어야 해요`);
      }
    }
    assert.ok(secretInputs >= 3, "톡톡 · 카카오 키 칸 · 금고 비밀번호 칸을 찾았다");
    const thread = strip(read("components/kakao-thread.tsx"));
    assert.match(thread, /const canSend = keyOk && view\.thread\.friend;/);
    assert.match(thread, /disabled=\{Boolean\(busy\) \|\| !canSend\}/);
    assert.match(thread, /data-kakao-friend="no"/);
    assert.match(thread, /data-kakao-cost=""/);
    assert.ok(existsSync(path.join(ROOT, "scripts/ui-rules.d/kakao.mjs")), "화면 규칙(375 · 320)");
    // 확인 화면 장면 — 친구 아님 · 키 없음 · 틀린 키가 있다
    const ui = read("scripts/ui-rules.d/kakao.mjs");
    for (const scene of ["not-friend", "key-missing", "key-invalid"]) assert.ok(ui.includes(`"${scene}"`), `장면 ${scene}`);
  });

  const replyParam = (replyId: string) => ({ params: { [config.KAKAO_REPLY_PARAM]: replyId } });
  const outOf = (view: { messages: Array<{ dir: string; state: string }> }) => view.messages.filter((message) => message.dir === "out");

  await rule("16) 동의 철회 — '동의'를 가리킨 거절(안 · 않 · 철회 · 취소 · 잘못 눌)은 동의한 대화에서 언제든 거절 · 동의 뒤 사장님 답이 아직 없으면 홀로 거절도 · 사장님 답 뒤의 '아니요'는 답 · 동의 확인에 빼는 법", async () => {
    // 대조자 p6-mistap · p1-consent A — 단추를 누른 뒤 사장님 답이 아직 없는 대화
    const SAID = [
      "아니요 동의 안 해요",
      "동의 철회합니다", "동의 철회할게요", "동의 취소할게요", "동의 취소해 주세요", "아까 동의한 거 취소해 주세요", "동의 안 할래요", "동의 안 합니다", "동의하지 않습니다",
      "AI 동의 취소", "AI 동의 철회합니다", "AI 동의 취소해 주세요", "AI 동의 안 할래요", "AI 답 초안 동의 철회합니다", "AI 그만 써 주세요", "AI 빼고", "AI 빼고 답해 주세요.", "AI 빼 주세요",
      "에이아이 빼 주세요", "인공지능 쓰지 마세요", "챗봇 말고 사람이요", "제 글 AI에 보내지 마세요", "AI에 제 글 넘기지 말아 주세요", "AI 초안 싫어요", "ai 안써도 돼요", "동의 잘못 눌렀어요", "잘못 눌렀어요 취소요",
    ];
    for (const text of SAID) {
      const w = await makeWorld();
      await consented(w, "u");
      w.clock.at = NOW + 3000;
      const said = await w.say("u", text);
      const thread = (await w.threadOf("u"))!;
      assert.equal(thread.aiChoice, "refused", `동의 뒤 '${text}'는 거절`);
      assert.deepEqual(texts(said.body), [copy.KAKAO_CUSTOMER.refusedAck], `'${text}' → 거절 확인 한 줄`);
      assert.ok((await dirs(w.store, thread.id)).every((item) => !item.includes("+ai")), `'${text}'는 AI 재료가 아니다`);
      const state = await w.draft("u");
      assert.deepEqual(state, { kind: "refused" }); assert.equal(w.calls.length, 0, `'${text}' 뒤 AI 0번`);
    }
    // 대조자 p1-consent B — 철회한 글이 AI 호출에 실리지 않는다
    const b = await makeWorld();
    await consented(b, "u_b"); await b.say("u_b", "동의 철회합니다. 제 글 쓰지 말아 주세요.");
    assert.deepEqual(await b.draft("u_b"), { kind: "refused" });
    assert.equal(b.calls.length, 0);
    // 사장님 답이 손님에게 간 뒤(우리 스킬이 내줌) — '아니요'는 그 물음에 한 답, '동의'를 가리킨 거절은 그래도 거절, '동의'를 가리키되 거절이 아닌 말은 그대로
    const o = await makeWorld();
    await o.saveKey();
    for (const [text, choice] of [["아니요", "consented"], ["아니요 괜찮아요", "consented"], ["싫어요", "consented"], ["동의 철회합니다", "refused"], ["AI 동의 취소해 주세요", "refused"], ["동의 잘못 눌렀어요", "refused"], ["부모님 동의 받았어요", "consented"], ["네 동의해요", "consented"], ["동의합니다. 안녕히 계세요", "consented"]] as const) {
      const user = `u_o_${choice}_${text.length}_${text.charCodeAt(0)}`;
      await consented(o, user);
      await o.say(user, "포장 되나요?");
      o.clock.at += 1000;
      await o.reply(user, "매장에서 드시나요?");
      await o.say(user, "", replyParam(o.sent.at(-1)!.replyId));
      await o.say(user, text);
      assert.equal((await o.threadOf(user))!.aiChoice, choice, `사장님 답 뒤 '${text}' → ${choice}`);
    }
    // 보냈지만 아직 손님에게 닿지 않은 답(우리 스킬이 내주기 전) — 그 물음은 손님이 못 봤으니 '아니요'는 거절
    await consented(o, "u_o_sending"); await o.reply("u_o_sending", "매장에서 드시나요?");
    await o.say("u_o_sending", "아니요");
    assert.equal((await o.threadOf("u_o_sending"))!.aiChoice, "refused", "닿지 않은 답 뒤 '아니요'는 거절");
    // 고르기 전 '안내 뒤 5분' 창 — 안내 뒤 사장님 답이 손님에게 갔으면 홀로 거절을 보지 않는다(그 물음에 한 답)
    await o.say("u_o_none", "포장 되나요?");
    o.clock.at += 1000;
    await o.reply("u_o_none", "매장에서 드시나요?");
    await o.say("u_o_none", "", replyParam(o.sent.at(-1)!.replyId));
    await o.say("u_o_none", "아니요");
    assert.equal((await o.threadOf("u_o_none"))!.aiChoice, "none", "안내 뒤 사장님 답이 간 뒤의 '아니요'는 거절이 아니다");
    // 동의 확인 글이 빼는 법을 알려 준다
    assert.ok(copy.KAKAO_CUSTOMER.consentAck.includes("언제든 'AI 빼고'라고 보내 주시면 AI 없이 답해 드려요"), "동의 확인에 빼는 법");
    // 문법 규칙 하나 — 문장 표가 아니다
    const source = strip(read("lib/cs-kakao/events.ts"));
    assert.ok(!SAID.some((text) => text.length > 4 && source.includes(text)), "철회 문장을 사례로 더하지 않는다");
    assert.match(source, /export function consentWithdrawn\(/);
  });

  await rule("17) 자르기 전 글 전체로 판정 — 거절 · 사진 · 주소뿐인 말 · 민감은 받은 글 전체로, 1,000자 자르기는 저장 · AI 재료에만", async () => {
    const filler = "케이크 주문 관련해서 여쭤볼게요. ";
    const long = `${filler.repeat(Math.ceil(1200 / filler.length)).slice(0, 1200)} AI 빼고 답해 주세요`;
    assert.ok(long.length > 1200);
    const w = await makeWorld();
    // 고르기 전(안내 뒤)
    await w.say("u_n", "안녕하세요");
    const none = await w.say("u_n", long);
    assert.equal((await w.threadOf("u_n"))!.aiChoice, "refused", "고르기 전 긴 글 끝의 'AI 빼고'");
    assert.deepEqual(texts(none.body), [copy.KAKAO_CUSTOMER.refusedAck]);
    // 동의한 대화
    await consented(w, "u_c");
    const after = await w.say("u_c", long);
    const thread = (await w.threadOf("u_c"))!;
    assert.equal(thread.aiChoice, "refused", "동의 뒤 긴 글 끝의 'AI 빼고'");
    assert.deepEqual(texts(after.body), [copy.KAKAO_CUSTOMER.refusedAck]);
    const stored = (await w.store.listMessages(thread.id)).filter((message) => message.dir === "in").at(-1)!;
    assert.ok(stored.text.length <= config.KAKAO_LIMITS.messageChars && !stored.aiOk, "저장은 1,000자 · AI 재료 아님");
    // 민감한 말이 1,000자 뒤에만 있어도 AI 에 가지 않는다
    await consented(w, "u_s");
    await w.say("u_s", `${filler.repeat(Math.ceil(1100 / filler.length))} 제가 당뇨가 있어서 무설탕으로 부탁드려요`);
    assert.deepEqual((await dirs(w.store, (await w.threadOf("u_s"))!.id)).at(-1), "in", "민감 — 자르기 전 글로 판정");
    assert.deepEqual(await w.draft("u_s"), { kind: "skipped", why: "sensitive" });
    assert.equal(w.calls.length, 0);
    // 순수 함수 — 판정용 글은 자르지 않는다
    const read1 = events.readUtterance(long);
    assert.ok(read1.text.length <= config.KAKAO_LIMITS.messageChars && read1.full.length > config.KAKAO_LIMITS.messageChars);
  });

  await rule("18) 봇 번호 — 끝의 '!'를 뗀 꼴로 견주고 저장(개발 채널 'botid!' = 운영 'botid') · 정규식 = 표 길이 · 관리자센터 봇 테스트는 대화를 만들지 않고 연결 한 줄", async () => {
    const w = await makeWorld();
    const test = w.skill("tester", "테스트", { bot: `${BOT}!` }) as ReturnType<typeof w.skill> & { userRequest: { params: Record<string, unknown> } };
    test.userRequest.params = { surface: "BuilderBotTest" };
    const tested = await w.post(test);
    assert.equal(tested.status, 200);
    assert.deepEqual(texts(tested.body), [copy.KAKAO_CUSTOMER.builderTest]);
    assert.equal(copy.KAKAO_CUSTOMER.builderTest, "오늘창업과 연결됐어요.");
    assert.equal(w.store.memory.threads.size, 0, "봇 테스트 뒤 대화 0개");
    // 바꾼 까닭: 봇 테스트는 봇 번호를 잡지 않는다(칸 34 — 대조 #966 2차 a9). 연결됨 표시만
    assert.equal((await w.store.connectionBySite("site-1"))?.botId, null, "봇 테스트는 봇 번호를 잡지 않는다");
    assert.ok((await w.store.connectionBySite("site-1"))?.lastEventAt, "봇 테스트로 연결됨");
    assert.equal((await w.say("u_dev0", "개발 채널 먼저", { bot: `${BOT}!` })).status, 200);
    assert.equal((await w.store.connectionBySite("site-1"))?.botId, BOT, "끝의 '!'를 뗀 꼴로 저장");
    assert.equal((await w.say("u_real", "안녕하세요")).status, 200, "'!' 요청이 먼저 와도 운영 손님 말이 들어온다");
    assert.equal((await w.say("u_dev", "개발 채널", { bot: `${BOT}!` })).status, 200, "개발 채널 요청도 같은 봇");
    assert.equal((await w.say("u_x", "다른 봇", { bot: "aaaaaaaaaaaaaaaaaaaaaaaa!" })).status, 404, "다른 봇은 여전히 404");
    // 길이 — 정규식이 받는 번호는 표 제약(64자)에 든다
    const at64 = events.readKakaoEvent(w.skill("u", "a", { bot: `${"a".repeat(64)}!` }));
    assert.ok(at64.kind === "say" && at64.bot === "a".repeat(64));
    assert.equal(events.readKakaoEvent(w.skill("u", "a", { bot: "a".repeat(65) })).kind, "ignore");
    assert.match(read("supabase/migrations/20261220090000_cs_kakao.sql"), /coalesce\(char_length\(bot_id\), 0\) <= 64/);
    // 보내기는 뗀 번호로(운영 봇)
    await w.saveKey();
    await w.reply("u_dev", "네");
    assert.equal(w.sent.at(-1)!.bot, BOT);
  });

  await rule("19) 빈 발화 — 글도 사진도 없는 요청은 손님 말 줄을 만들지 않는다 · 안내 전이면 안내 + 단추만 · 연결 안내는 폴백 블록만", async () => {
    const w = await makeWorld();
    for (const [index, utter] of (["", undefined, "\n  "] as const).entries()) {
      const user = `u_w${index}`;
      const first = await w.post(w.skill(user, utter as unknown as string));
      assert.deepEqual(texts(first.body), [NOTICE], "안내만(받지 않은 말을 받았다고 하지 않는다)");
      assert.equal(first.body?.template.quickReplies?.length, 2, "단추 둘");
      const thread = (await w.threadOf(user))!;
      assert.deepEqual(await dirs(w.store, thread.id), ["notice"], "in 줄 0");
      assert.equal(thread.lastInAt, null);
      const again = await w.post(w.skill(user, utter as unknown as string));
      // 바꾼 까닭: 단추를 다는 응답에는 늘 안내 글(칸 28 — 대조 #966 2차 a1)
      assert.ok(texts(again.body).includes(NOTICE) && again.body?.template.quickReplies?.length === 2, "두 번째 빈 요청도 안내 + 단추");
      assert.deepEqual(await dirs(w.store, thread.id), ["notice"]);
    }
    assert.deepEqual(await server.listKakaoInbox(OWNER, w.deps), [], "답할 문의 0");
    // AI 꺼진 홈페이지 — 대화도 만들지 않는다
    const quiet = await makeWorld({ aiOn: false });
    const said = await quiet.post(quiet.skill("u_q", ""));
    assert.equal(said.status, 200);
    assert.ok(!texts(said.body).some((text) => text.includes(copy.KAKAO_CUSTOMER.received)), "받았다고 하지 않는다");
    assert.equal(quiet.store.memory.threads.size, 0);
    // 연결 안내 — 폴백 블록만(웰컴 블록에 스킬을 걸지 않는다)
    assert.ok(!copy.KAKAO_CONNECT.step5.includes("{welcome}") && !("welcome" in copy.KAKAO_MENU));
  });

  await rule("20) 주소뿐인 말은 글이 아니다 — 호스트와 상관없이 주소(들)만 · List(…)로 싼 주소는 AI 재료가 아니다(사진 · 파일과 같게)", async () => {
    for (const text of [
      "https://talk.kakaocdn.net/dna/abc/def/img.jpg",
      "http://dn-m.talk.kakao.com/talkm/bl3AbCdEfG/xYz123/i_abc123.jpg",
      "http://secure.kakaocdn.net/dna/abc/K6b/xyz/i_1.jpg?credential=zf3biCPbmWRjbqf40YGePFCRKe7HkxKF&expires=1700000000&signature=abc%3D",
      "List(http://secure.kakaocdn.net/dna/a/b/c/i_1.jpg?credential=x&expires=1&signature=y)",
      "https://kage.kakao.com/dn/abc/file.pdf",
      "https://talk.kakaocdn.net/dna/abc/def/img.jpg https://talk.kakaocdn.net/dna/abc/def/img2.jpg",
      "https://evil.example/?x=kakaocdn.net/a",
    ]) {
      const read1 = events.readUtterance(text);
      assert.ok(!read1.plain && read1.text === copy.KAKAO_UI.photo, `주소뿐인 말: ${text.slice(0, 40)}`);
    }
    assert.ok(events.readUtterance("https://evil.example/kakaocdn.net/ 제 주문 사진이에요").plain, "글이 있으면 글");
    const w = await makeWorld();
    await consented(w, "u");
    await w.say("u", "List(http://secure.kakaocdn.net/dna/a/b/c/i_1.jpg?credential=x&expires=1&signature=y)");
    assert.equal((await dirs(w.store, (await w.threadOf("u"))!.id)).at(-1), "in", "AI 재료가 아니다");
    assert.deepEqual(await w.draft("u"), { kind: "skipped", why: "no_message" });
  });

  await rule("21) 보내기 상태 — SUCCESS 는 '보내는 중'(taskId) · 우리 스킬이 답을 내줄 때 '보냄' + 답함(그 뒤 손님 새 말 없을 때) · 2분 넘게 그대로면 '갔는지 모름' · 이미 보낸 같은 글은 다시 안 부름(notSent) · 401 · 403 은 키 틀림 · 키 틀림은 보낸 키일 때만 · 안 간 줄은 남지 않음 · 답 내주기 저장 실패는 200 아님", async () => {
    // S3 — 접수만 받고 카카오가 답을 그리러 오지 않음
    {
      const w = await makeWorld(); await w.saveKey(); await w.say("u", "주차돼요?");
      w.outcomes.push({ ok: true, taskId: "task-1" } as Outcome);
      const view = await w.reply("u", "네 돼요");
      assert.equal(outOf(view).at(-1)?.state, "sending", "SUCCESS 는 보내는 중");
      assert.equal(view.thread.answeredAt, null);
      const row = (await w.store.listMessages((await w.threadOf("u"))!.id)).find((message) => message.dir === "out")!;
      assert.equal(row.taskId, "task-1", "taskId 를 남긴다");
      w.clock.at += config.KAKAO_LIMITS.confirmMs + 1000;
      const later = await w.view("u");
      assert.equal(outOf(later).at(-1)?.state, "unknown", "2분 넘게 그대로면 갔는지 모름");
      assert.equal(later.thread.answeredAt, null);
      assert.equal(config.KAKAO_LIMITS.confirmMs, 2 * 60_000);
    }
    // 우리 스킬이 답을 내줌 → 보냄 + 답함 · 그 사이 손님 새 말이 있으면 답함은 아님
    {
      const w = await makeWorld(); await w.saveKey(); await w.say("u", "주차돼요?"); await w.say("u2", "영업해요?");
      await w.reply("u", "네 돼요");
      assert.equal((await w.say("u", "", replyParam(w.sent.at(-1)!.replyId))).status, 200);
      const t = (await w.threadOf("u"))!;
      assert.ok(t.answeredAt && t.lastOutAt, "내줄 때 답한 것으로");
      assert.equal(outOf(await w.view("u")).at(-1)?.state, "done");
      assert.ok((await server.listKakaoInbox(OWNER, w.deps)).find((item) => item.id === t.id)?.answeredAt);
      await w.reply("u2", "네 해요");
      await w.say("u2", "몇 시까지요?");
      await w.say("u2", "", replyParam(w.sent.at(-1)!.replyId));
      const t2 = (await w.threadOf("u2"))!;
      assert.equal(outOf(await w.view("u2")).at(-1)?.state, "done");
      assert.equal(t2.answeredAt, null, "보내기 시작 뒤 손님 새 말이 있으면 답한 것으로 적지 않는다");
    }
    // S4 — 갔는지 모름 뒤 카카오가 답을 그리러 옴 → 보냄 + 답함 · 31초 뒤 같은 글은 다시 안 부름
    {
      const w = await makeWorld(); await w.saveKey(); await w.say("u", "주차돼요?");
      w.outcomes.push({ ok: false, code: "unknown" });
      await rejects(() => w.reply("u", "네 돼요", "11111111-1111-4111-8111-111111111111"), "SEND_UNKNOWN");
      w.clock.at += 2000;
      assert.equal((await w.say("u", "", replyParam(w.sent[0].replyId))).status, 200);
      const t = (await w.threadOf("u"))!;
      assert.ok(t.answeredAt && t.lastOutAt, "보냄이 되면 대화도 답한 것으로");
      w.clock.at += 31_000;
      const again = await w.reply("u", "네 돼요", "22222222-2222-4222-8222-222222222222");
      assert.equal(w.sent.length, 1, "이미 보낸 같은 글은 다시 부르지 않는다");
      assert.equal(again.notSent, "repeat");
    }
    // S2 — 같은 글 두 번 누름(다른 누름 번호) · 보내는 중(자리 기한 안)도 · 손님 새 말 뒤에는 보낸다
    {
      const w = await makeWorld(); await w.saveKey(); await w.say("u", "주차돼요?");
      const first = await w.reply("u", "네 돼요", "11111111-1111-4111-8111-111111111111");
      assert.equal(first.notSent, undefined);
      w.clock.at += 5000;
      const second = await w.reply("u", "네 돼요", "22222222-2222-4222-8222-222222222222");
      assert.equal(w.sent.length, 1); assert.equal(second.notSent, "repeat", "보내는 중인 같은 글");
      await w.say("u", "", replyParam(w.sent[0].replyId));
      w.clock.at += 10 * 60_000;
      assert.equal((await w.reply("u", "네 돼요", "33333333-3333-4333-8333-333333333333")).notSent, "repeat", "보낸 같은 글은 30초 뒤에도");
      assert.equal(w.sent.length, 1);
      await w.say("u", "하나 더 물어요");
      await w.reply("u", "네 돼요", "44444444-4444-4444-8444-444444444444");
      assert.equal(w.sent.length, 2, "손님 새 말 뒤에는 같은 글도 보낸다");
      assert.match(strip(read("components/kakao-thread.tsx")), /notSent === "repeat"[\s\S]{0,80}KAKAO_UI\.repeatNotSent/);
    }
    // S1 — 옛 키로 보내는 사이 새 키를 넣음 → 새 키는 틀림이 아니다
    {
      const w = await makeWorld(); await w.saveKey(); await w.say("u", "주차돼요?");
      const KEY2 = "ffffffffffffffffffffffffffffffff";
      w.outcomes.push({ ok: false, code: "key_invalid" });
      w.hooks.onSend = async () => { await server.saveKakaoKey(PROJECT, OWNER, KEY2, ORIGIN, w.deps); };
      await rejects(() => w.reply("u", "네 돼요"), "KEY_INVALID");
      w.hooks.onSend = undefined;
      assert.equal((await w.store.connectionBySite("site-1"))!.keyState, "ok", "새 키는 그대로");
      await w.reply("u", "네 돼요 다시");
      assert.equal(w.sent.length, 2); assert.equal(w.sent[1].key, KEY2);
    }
    // S6 — 확실히 안 간 답의 줄 지우기가 실패해도 그 줄은 대화에 남지 않고, 그 차례는 답한 것이 아니다
    {
      const w = await makeWorld({ wrap: (store) => ({ ...store, deleteSendingMessage: async () => { throw new Error("CS_KAKAO_STORE"); } }) });
      await w.saveKey(); await consented(w, "u"); await w.say("u", "주차돼요?");
      w.outcomes.push({ ok: false, code: "wallet" });
      await rejects(() => w.reply("u", "네 돼요"), "WALLET");
      w.clock.at += config.KAKAO_LIMITS.confirmMs + 1000;
      const view = await w.view("u");
      assert.equal(outOf(view).length, 0, "안 간 답은 남지 않는다");
      assert.equal(view.reply.kind, "pending", "그 차례는 아직 답할 차례");
    }
    // 답 내주기(이벤트 블록 요청)에서 저장이 실패하면 200 이 아니다 — 엉뚱한 글이 사장님 답으로 나가지 않는다
    {
      const w = await makeWorld(); await w.saveKey(); await w.say("u", "주차돼요?");
      await w.reply("u", "네 돼요");
      const id = w.sent[0].replyId;
      for (const broken of [{ messageById: async () => { throw new Error("CS_KAKAO_STORE"); } }, { connectionByToken: async () => { throw new Error("CS_KAKAO_STORE"); } }, { threadByUser: async () => { throw new Error("CS_KAKAO_STORE"); } }]) {
        const result = await inbound.handleKakaoInbound(w.token, w.secret, w.skill("u", "", replyParam(id)), { ...w.inboundDeps, store: { ...w.store, ...broken } as KakaoStore });
        assert.notEqual(result.status, 200, "답 내주기 실패는 200 이 아니다");
        assert.equal(result.body, null);
      }
    }
    // 401 · 403 은 몸과 상관없이 키 틀림
    const input = { key: KEY, bot: BOT, user: "u_p", replyId: "11111111-1111-4111-8111-111111111111" };
    for (const [status, body] of [[401, { msg: "unauthorized", code: -401 }], [403, { msg: "forbidden", code: -403 }], [403, { status: "FAIL", message: "x" }], [401, null]] as const)
      assert.deepEqual(await sendModule.sendKakaoEvent(input, { fetch: (async () => new Response(body === null ? "" : JSON.stringify(body), { status })) as typeof fetch }), { ok: false, code: "key_invalid" }, `${status}`);
  });

  await rule("22) 초안 — AI 를 부르기 바로 앞에서 대화 줄을 다시 읽어, 그 사이 온 거절이면 AI 를 부르지 않는다", async () => {
    let fired = false;
    let refuse: (() => Promise<unknown>) | null = null;
    const w = await makeWorld({ wrap: (store) => ({ ...store, updateDraft: async (row, patch, now) => { if (!fired && patch.draftStatus === "drafting" && refuse) { fired = true; await refuse(); } return store.updateDraft(row, patch, now); } }) });
    refuse = () => w.refuse("u");
    await consented(w, "u"); await w.say("u", "주차돼요?");
    const state = await w.draft("u");
    assert.ok(fired);
    assert.equal(w.calls.length, 0, "읽은 뒤 · 부르기 전 거절 → AI 0번");
    assert.equal(state.kind, "refused");
    assert.equal((await w.threadOf("u"))!.draft, null);
  });

  await rule("23) 표 — 대화의 (site_id, connection_id) 겹친 외래키 · 순번 권한 거둠 · 지우기 함수는 보낸(done) 줄만 답 · 고른 때와 안내 판을 대화에 남김 · 보낸 줄 상태(failed) · taskId", async () => {
    const sql = read("supabase/migrations/20261220090000_cs_kakao.sql").toLowerCase();
    assert.match(sql, /constraint kakao_threads_site_connection_fkey foreign key \(site_id, connection_id\) references public\.kakao_connections\(site_id, id\) on delete cascade/);
    assert.match(sql, /add constraint kakao_connections_site_id_id_key unique \(site_id, id\)/);
    assert.match(sql, /revoke all on sequence public\.kakao_messages_seq_seq from public, anon, authenticated/);
    assert.match(sql, /where dir = 'out' and state = 'done' and created_at < answered_before/);
    for (const column of ["notice_version text", "choice_at timestamptz", "task_id text"]) assert.ok(sql.includes(column), column);
    assert.match(sql, /state in \('done', 'sending', 'unknown', 'failed'\)/);
    // 이미 돌린 데이터베이스(미리보기)에도 — 칸은 add column if not exists, 바뀐 제약은 지우고 다시
    for (const column of ["notice_version", "choice_at", "task_id"]) assert.match(sql, new RegExp(`add column if not exists ${column}`));
    assert.match(sql, /drop constraint if exists kakao_messages_values_check/);
    // 안내 판 · 고른 때 — 쓰는 곳이 있다(안 쓰는 상수가 아니다)
    const w = await makeWorld();
    await w.say("u", "안녕하세요");
    assert.equal((await w.threadOf("u"))!.noticeVersion, config.KAKAO_NOTICE_VERSION, "안내 판");
    w.clock.at = NOW + 5000;
    await w.consent("u");
    assert.equal((await w.threadOf("u"))!.choiceAt, new Date(NOW + 5000).toISOString(), "동의한 때");
    await w.refuse("u");
    assert.ok((await w.threadOf("u"))!.choiceAt, "거절한 때");
    const store = strip(read("lib/cs-kakao/store.ts"));
    for (const column of ["notice_version", "choice_at", "task_id"]) assert.ok(store.includes(column), `저장이 ${column} 를 쓴다`);
    assert.match(store, /KAKAO_NOTICE_VERSION/);
  });

  // 바꾼 까닭: '긴 안내 글은 다시 안 보냄'은 칸 28(단추를 다는 응답에는 늘 안내 글 — 대조 #966 2차 a1)과 부딪혀 안내 글도 다시 싣는 것으로 바꿨다
  await rule("24) 단추 다시 — 고르기 전(안내 뒤) 손님이 단추 대신 글을 보내도 자동 답마다 두 단추 + 안내 글(칸 28)", async () => {
    const w = await makeWorld();
    const first = await w.say("u", "케이크 주문돼요?");
    assert.equal(first.body?.template.quickReplies?.length, 2);
    for (const text of ["2호요", "가격은요?"]) {
      const said = await w.say("u", text);
      assert.deepEqual(texts(said.body), [copy.KAKAO_CUSTOMER.received, NOTICE], "안내 글도 다시 싣는다");
      assert.equal(said.body?.template.quickReplies?.length, 2, `'${text}' 답에도 단추`);
    }
    await w.consent("u");
    assert.equal((await w.say("u", "주차돼요?")).body?.template.quickReplies, undefined, "고른 뒤에는 없다");
  });

  await rule("25) 화면 · 말 — 친구 아님에 사장님 할 일 한 줄 · 카카오 목록 실패는 카카오 문구 · 연결 4번 값 셋에 보이는 이름표 · 헤더 값 · 열쇠 든 주소는 가린 채 [보기] · [복사]", () => {
    assert.equal(copy.KAKAO_UI.notFriendNext, "손님이 채널을 추가하고 다시 말을 보내면 여기서 보낼 수 있어요.");
    const thread = strip(read("components/kakao-thread.tsx"));
    assert.match(thread, /data-kakao-friend="no"[\s\S]{0,200}KAKAO_UI\.notFriendNext/);
    const page = strip(read("app/plan/inquiries/page.tsx"));
    assert.match(page, /kakaoError[\s\S]{0,120}KAKAO_UI\.listFailed/, "카카오 목록 실패는 카카오 문구");
    assert.match(strip(read("app/plan/inquiries/use-inquiries.ts")), /kakaoError: data\.kakao === null/);
    assert.ok(!/talkError: data\.talk === null \|\| data\.kakao === null/.test(read("app/plan/inquiries/use-inquiries.ts")), "톡톡 실패 줄에 카카오를 섞지 않는다");
    const connect = strip(read("components/kakao-connect.tsx"));
    assert.match(connect, /data-kakao-label=\{field\}/, "값마다 보이는 이름표");
    for (const field of ["url", "headerValue"]) assert.match(connect, new RegExp(`row\\("${field}",[^)]*true\\)`), `${field} 는 가린 값`);
    assert.match(connect, /data-secret-display=/);
    assert.match(connect, /aria-pressed=\{shown\}/);
    assert.match(connect, /type=\{shown \? "text" : "password"\}/);
  });

  await rule("26) 근거(홈페이지 나무)를 못 읽으면 AI 를 부르지 않는다 — 숨긴 섹션 글이 섞이지 않게 닫힌 쪽 · 잡은 자리 · 부른 수 돌려줌 · 나무가 돌아오면 [다시 쓰기]로 쓴다 (홈페이지 문의 · 톡톡과 같은 길 · lib/cs-reply/compose.ts readFactsTree)", async () => {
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
    await w.say("u_tree", "안녕하세요");
    await w.consent("u_tree");
    await w.say("u_tree", "2호 케이크 가격 알려 주세요");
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

  await rule("27) 손님에게 가는 스킬 응답 글도 글자 단위로 자른다 — 반쪽 이모지 없음(lib/cs-reply/text.ts cutChars)", async () => {
    const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
    const text = "가".repeat(999) + "😀" + "나";
    const out = events.skillResponse({ texts: [text], buttons: false }).template.outputs[0].simpleText.text;
    assert.ok(!lone.test(out) && [...out].length === 1000 && out.endsWith("😀"), "이모지를 반으로 가르지 않는다");
  });

  await rule("28) 안내 없는 단추 없음 — 바로가기 단추([14세 이상 · AI 동의] [AI 빼고])를 다는 모든 응답에는 같은 응답에 안내 글(28조의8 다섯 가지)이 있다 · 단추를 다시 달 때 안내도 다시 · 말풍선 셋 이하 · AI 답 초안이 꺼진 홈페이지는 단추도 없다 (대조 #966 2차 a1 · a6)", async () => {
    // 순수 함수 — decideKakaoEvent 의 모든 갈래(첫 말 · 빈 발화 · 안내 뒤 말 · 동의 · 거절 · 꺼짐) × 대화 상태 × 홈페이지 스위치
    const at = new Date(NOW).toISOString();
    const states: Array<Parameters<typeof events.decideKakaoEvent>[1]> = [
      null,
      { noticeAt: at, aiChoice: "none" },
      { noticeAt: new Date(NOW - 3 * 86_400_000).toISOString(), aiChoice: "none" },
      { noticeAt: at, aiChoice: "consented", consentAt: at },
      { noticeAt: at, aiChoice: "refused" },
      { noticeAt: null, aiChoice: "refused" },
    ];
    const sayOf = (text: string, choice: "consent" | "refuse" | null, friend = true) => ({ kind: "say" as const, user: "u", bot: BOT, ...events.readUtterance(text), friend, choice });
    const inputs = [sayOf("케이크 주문돼요?", null), sayOf("", null), sayOf("아니요", null), sayOf("동의 안 합니다", null), sayOf(copy.KAKAO_CUSTOMER.consentSay, "consent"), sayOf(copy.KAKAO_CUSTOMER.refuseSay, "refuse"), sayOf("https://a.b/c.jpg", null), sayOf("주차돼요?", null, false)];
    let seen = 0;
    for (const thread of states) for (const input of inputs) for (const aiOn of [true, false]) {
      const decision = events.decideKakaoEvent(input, thread, { aiOn, now: new Date(NOW + 60_000).toISOString(), notice: aiOn ? NOTICE : "" });
      for (const reply of [decision.reply, decision.claimed?.reply].filter((item): item is NonNullable<typeof item> => Boolean(item))) {
        seen++;
        const label = `${thread ? `${thread.aiChoice}/${thread.noticeAt ? "안내함" : "안내 전"}` : "새 대화"} · '${input.full.slice(0, 10)}'(${input.choice ?? "글"}) · AI ${aiOn ? "켬" : "끔"}`;
        assert.ok(reply.texts.length >= 1 && reply.texts.length <= 3, `${label}: 말풍선 ${reply.texts.length}`);
        if (reply.buttons) assert.ok(reply.texts.includes(NOTICE), `${label}: 단추가 있으면 안내 글도`);
        if (!aiOn) assert.equal(reply.buttons, false, `${label}: AI 꺼진 홈페이지는 단추 없음`);
        const body = events.skillResponse(reply);
        if (body.template.quickReplies) assert.ok(texts(body).some((text) => text === NOTICE), `${label}: 스킬 응답에 단추가 있으면 안내 말풍선`);
      }
    }
    assert.ok(seen >= 120, `갈래 ${seen}개를 돌렸다`);
    // 스킬 응답 수준의 막이 — 안내 없는 단추 요청은 단추를 떼고 낸다
    assert.equal(events.skillResponse({ texts: [copy.KAKAO_CUSTOMER.received], buttons: true }).template.quickReplies, undefined, "안내 없는 단추는 skillResponse 가 떼어 낸다");
    // 받는 길 — 안내를 잡은 뒤 저장이 실패해 손님이 안내를 못 본 대화: 다음 말에 단추를 달면 안내도 다시(그 뒤 동의는 안내를 본 동의)
    let failNext = false;
    const w = await makeWorld({ wrap: (store) => new Proxy(store, { get(target, prop, receiver) {
      if (prop === "addMessage") return async (...args: Parameters<KakaoStore["addMessage"]>) => { if (failNext) { failNext = false; throw new Error("CS_KAKAO_STORE"); } return target.addMessage(...args); };
      return Reflect.get(target, prop, receiver);
    } }) });
    failNext = true;
    await assert.rejects(() => w.say("u_b", "케이크 예약돼요?"));
    assert.ok((await w.threadOf("u_b"))!.noticeAt, "안내 자리는 잡혔다");
    for (const [gap, text] of [[30_000, "저기요?"], [3 * 86_400_000, "사흘 뒤 다시요"]] as const) {
      w.clock.at += gap;
      const next = await w.say("u_b", text);
      assert.equal(next.body?.template.quickReplies?.length, 2, `${text}: 단추`);
      assert.deepEqual(texts(next.body), [copy.KAKAO_CUSTOMER.received, NOTICE], `${text}: 단추와 함께 안내 글`);
    }
    // 빈 발화(들어오기만) — 안내 뒤에도 단추를 달면 안내 글
    const empty = await w.post(w.skill("u_b", ""));
    assert.deepEqual(texts(empty.body), [NOTICE]); assert.equal(empty.body?.template.quickReplies?.length, 2);
    // 친구 아님 — 접수 두 줄 말풍선 + 안내(셋 이하)
    const nf = await w.say("u_nf", "포장돼요?", { friend: false });
    assert.deepEqual(texts(nf.body), [`${copy.KAKAO_CUSTOMER.received}\n${copy.KAKAO_CUSTOMER.addChannel}`, NOTICE]);
    // AI 답 초안을 끈 뒤 — 고르기 전 대화에도 단추 없음(안내도 없음)
    await w.replyStore.writeSite("site-1", false, { version: replyConfig.CS_REPLY_OWNER_CONSENT_VERSION, userId: "user-1" }, NOW);
    const off = await w.say("u_b", "AI 껐어요?");
    assert.equal(off.body?.template.quickReplies, undefined, "AI 끈 뒤 단추 없음");
    assert.deepEqual(texts(off.body), [copy.KAKAO_CUSTOMER.received]);
    // 받는 길은 고르기 전 · AI 켜짐이면 안내 글을 늘 만든다(needsNotice 때만이 아니라)
    const source = strip(read("lib/cs-kakao/inbound.ts"));
    assert.ok(!/needsNotice/.test(source), "안내 글을 첫 안내 때만 만들지 않는다");
  });

  await rule("29) 판정 시간 — 받은 몸(64KB 안)의 어떤 글도 판정(주소뿐 · 거절 · 철회 · 민감)이 글 길이에 비례하는 시간 안에 끝난다 · 손님 글 판정은 열쇠 · 헤더 확인 뒤 · 주소뿐 판별의 꼴(www · naver.me · <> · [] · kakaotalk://) (대조 #966 2차 a2 · a10)", async () => {
    const LIMIT_MS = 200;
    const fill = (unit: string) => unit.repeat(Math.floor(60_000 / unit.length));
    const nasty: Array<[string, string]> = [];
    for (const n of [20, 26, 40, 200]) nasty.push([`주소 ${n}개 + ' !'`, "http://a" + ",http://a".repeat(n) + " !"]);
    nasty.push(["List( 앞머리", "List(http://a" + ",http://a".repeat(40) + " !"]);
    nasty.push(["쉼표 주소 + 보통 말", "http://a" + ",http://a".repeat(40) + " 이 중에 뭐가 좋아요"]);
    for (const unit of [",http://a", "http://a ", "List(", "동의 ", "동의", "동의 거 ", " 동의 다 ", "보호자 동의 ", "안 ", "a.", "www.a", "<http://a>,", "[", "ai 빼", "아니요 ", "잘못 ", "😀", "​동의", "가", " "]) nasty.push([`64KB '${unit.trim() || "빈칸"}' 되풀이`, fill(unit)]);
    nasty.push(["64KB 주소 하나 + 끝 '!'", "http://a" + "a".repeat(60_000) + " !"]);
    const judges: Array<[string, (text: string) => unknown]> = [
      ["주소뿐(readUtterance)", (text) => events.readUtterance(text)],
      ["isUrlOnly", (text) => events.isUrlOnly(text)],
      ["거절(isRefusal)", (text) => isRefusal(text, { afterNotice: true })],
      ["철회(consentWithdrawn)", (text) => events.consentWithdrawn(text, { alone: true })],
      ["민감(sensitiveKind)", (text) => sensitiveKind(text)],
    ];
    const slow: string[] = [];
    for (const [label, text] of nasty) for (const [name, judge] of judges) {
      const started = performance.now(); judge(text); const took = performance.now() - started;
      if (took > LIMIT_MS) slow.push(`${name} · ${label}: ${Math.round(took)}ms`);
    }
    assert.deepEqual(slow, [], "판정이 정해 둔 시간 안");
    // 받는 길 — 맞는 열쇠 · 헤더로 끝까지(판정 · 저장 포함) · 없는 열쇠로(판정 전 404)
    const w = await makeWorld();
    for (const [label, text] of nasty) {
      for (const [who, use] of [["맞는 열쇠", {}], ["없는 열쇠", { token: "A".repeat(43) }], ["헤더 없음", { secret: null }]] as const) {
        const started = performance.now();
        const result = await w.post(w.skill(`u_t${label.length}`, text), use);
        const took = performance.now() - started;
        assert.ok(took < LIMIT_MS * 2, `받는 길 ${who} · ${label}: ${Math.round(took)}ms`);
        if (who !== "맞는 열쇠") assert.equal(result.status, 404);
      }
    }
    // 손님 글 판정은 열쇠 · 헤더 확인 뒤 — 받는 길이 확인 전에 읽는 것은 답 내주기 요청인지(글을 보지 않는 값싼 읽기)뿐
    const source = strip(read("lib/cs-kakao/inbound.ts"));
    const secretCheck = source.indexOf("connection.secretHash");
    assert.ok(secretCheck > 0 && source.indexOf("readKakaoEvent(body)") > secretCheck, "readKakaoEvent 는 헤더 확인 뒤");
    assert.equal((source.match(/readKakaoEvent\(/g) ?? []).length, 1);
    assert.match(source, /const replyRequest = isKakaoReplyRequest\(body\);/);
    assert.equal(events.isKakaoReplyRequest(w.skill("u", "x", { params: { [config.KAKAO_REPLY_PARAM]: "11111111-1111-4111-8111-111111111111" } })), true);
    assert.equal(events.isKakaoReplyRequest(w.skill("u", "x")), false);
    // 주소뿐 판별 — 둘레 벗김 · 아무 scheme · www · 영문 도메인/경로. 숫자 · 보통 말은 글
    for (const text of ["www.naver.com/abc", "www.naver.com", "naver.me/xyz", "<https://a.b/c>", "[https://a.b/c]", "(https://a.b/c)", "kakaotalk://x", "ftp://a.b/c", "List(https://a.b/c, naver.me/x)", "https://a.b/c, www.d.com/e"])
      assert.ok(!events.readUtterance(text).plain, `주소뿐: ${text}`);
    for (const text of ["3.5/10", "1.5/2 정도요", "naver.me/xyz 이거 보세요", "2.5kg", "a.b", "주소는 www.naver.com/abc 예요", "10.12/3"])
      assert.ok(events.readUtterance(text).plain, `글: ${text}`);
    // 하나로 된 큰 정규식이 아니라 쪼개 보기
    assert.ok(!/URL_ONLY/.test(strip(read("lib/cs-kakao/events.ts"))), "옛 한 줄 정규식이 없다");
  });

  await rule("30) 동의 철회 문법 — 우리 동의(동의로 시작하는 어절 · 다른 동의 이름씨 뒤가 아님) + 그 어절 나머지 · 다음 어절(채움 말 하나까지)의 신호 · 뒤집힌 순서 · 홀로 쓴 철회 · 보이지 않는 글자 정리 — 보통 말은 철회가 아니다 (대조 #966 2차 a3 · a4)", async () => {
    const NOT = ["동의했는데 답이 안 오네요", "동의는 했고요 예약 취소하고 싶어요", "보호자 동의 없이 안 되나요", "부모님 동의서 안 가져가도 되나요", "촬영 동의 취소하고 싶어요", "문자 수신 동의 철회 어떻게 하나요", "동의했습니다. 예약 취소 부탁드려요", "동의했어요 근데 케이크 안 달게 되나요", "예약 취소 동의", "부모님 동의 받았어요", "네 동의해요", "동의합니다. 안녕히 계세요", "마케팅 동의 안 했는데 문자가 와요", "보호자의 동의 없이도 되나요"];
    const YES = [
      // 칸 16 의 말 그대로
      "아니요 동의 안 해요", "동의 안 합니다", "동의하지 않습니다", "동의 안 할래요", "동의 철회합니다", "동의 취소해 주세요", "아까 동의한 거 취소해 주세요", "동의 잘못 눌렀어요",
      "AI 동의 취소", "AI 동의 철회합니다", "AI 동의 취소해 주세요", "AI 답 초안 동의 철회합니다", "동의 철회합니다. 제 글 쓰지 말아 주세요.", "동의 철회할게요", "동의 취소할게요", "AI 동의 안 할래요",
      // 놓치던 꼴
      "동의... 취소요", "동의요? 안 해요", "취소해 주세요 동의", "동의 무를게요", "동의 번복할게요", "동의 해제", "동의한 거 없던 걸로 해주세요", "동의했던 거 빼주세요", "동의 ㄴㄴ",
      "동의 버튼 실수로 눌렀어요", "동의 아닙니다 잘못 누름", "동​의 안 합니다", "동의\n안 합니다", "ＡＩ 동의 취소", "동의…취소요", "동의안함", "동의 X", "동의 노", "비동의", "미동의합니다",
    ];
    const ALONE = ["실수로 눌렀어요", "아까 누른 거 취소해 주세요", "잘못 눌렀어요 취소요", "취소요", "방금 누른 거 무를게요", "누른 거 없던 걸로 해 주세요"];
    for (const text of NOT) assert.equal(events.consentWithdrawn(text, { alone: true }), false, `철회 아님: ${text}`);
    for (const text of YES) assert.equal(events.consentWithdrawn(text), true, `철회: ${JSON.stringify(text)}`);
    for (const text of ALONE) {
      assert.equal(events.consentWithdrawn(text, { alone: true }), true, `홀로 창에서 철회: ${text}`);
      assert.equal(events.consentWithdrawn(text), false, `홀로 창 밖에서는 아님: ${text}`);
    }
    // 받는 길 — 동의한 대화에서 보통 말은 동의 그대로 · AI 재료(엉뚱한 거절 확인이 가지 않는다). 사장님 답 전(홀로 창)에도
    for (const text of NOT.filter((item) => !/^(?:네 동의해요|동의합니다\. 안녕히 계세요)$/.test(item))) {
      const w = await makeWorld();
      await consented(w, "u");
      w.clock.at += 4000;
      const said = await w.say("u", text);
      assert.equal((await w.threadOf("u"))!.aiChoice, "consented", `동의 유지: ${text}`);
      assert.deepEqual(texts(said.body), [copy.KAKAO_CUSTOMER.received], `'${text}' → 접수 한 줄`);
    }
    for (const text of [...YES, ...ALONE]) {
      const w = await makeWorld();
      await consented(w, "u");
      w.clock.at += 4000;
      await w.say("u", text);
      assert.equal((await w.threadOf("u"))!.aiChoice, "refused", `동의 뒤 '${JSON.stringify(text)}'는 거절`);
    }
    // 다른 동의 이름씨 표는 한 곳(config) · 우리 안내의 말(개인정보 · 정보 · 국외 · 이전 · AI)은 표에 없다
    for (const word of ["촬영", "수신", "보호자", "부모님", "법정대리인", "문자"]) assert.ok(config.KAKAO_OTHER_CONSENT_WORDS.includes(word), word);
    for (const word of ["개인정보", "정보", "국외", "이전", "AI", "ai"]) assert.ok(!config.KAKAO_OTHER_CONSENT_WORDS.includes(word), `${word}는 우리 안내의 말`);
    const source = strip(read("lib/cs-kakao/events.ts"));
    assert.match(source, /normalizeText\(text\)/, "톡톡과 같은 정리를 거친다");
    assert.ok(![...NOT, ...YES, ...ALONE].some((text) => text.length > 6 && source.includes(text)), "문장을 사례로 더하지 않는다");
  });

  await rule("31) 답 내주기 순서 — 말 목록 읽기 → 상태 바꾸기 → 대화 고치기. 어느 저장이 실패해도 500 을 준 줄은 '보냄'이 아니다 · 다음 요청이 오면 제대로 보냄 · 답함 (대조 #966 2차 a5 · b1)", async () => {
    for (const broken of ["threadByUser", "messageById", "listMessages", "setMessageState", "patchOwner"] as const) {
      let fail = false;
      const w = await makeWorld({ wrap: (store) => new Proxy(store, { get(target, prop, receiver) {
        if (prop === broken) return async (...args: unknown[]) => { if (fail) throw new Error("CS_KAKAO_STORE"); return (target[broken] as (...a: unknown[]) => unknown)(...args); };
        return Reflect.get(target, prop, receiver);
      } }) });
      await w.saveKey();
      await w.say("u", "포장돼요?");
      await w.reply("u", "네 돼요");
      const replyId = w.sent.at(-1)!.replyId;
      const threadId = (await w.threadOf("u"))!.id;
      fail = true;
      const failedServe = await w.say("u", "", { params: { [config.KAKAO_REPLY_PARAM]: replyId } });
      fail = false;
      assert.equal(failedServe.status, 500, `${broken} 실패 → 500`);
      const row = (await w.store.listMessages(threadId)).find((message) => message.id === replyId)!;
      assert.notEqual(row.state, "done", `${broken} 실패 → 그 줄은 보냄이 아니다`);
      assert.equal((await w.threadOf("u"))!.answeredAt, null, `${broken} 실패 → 답함이 아니다`);
      const served = await w.say("u", "", { params: { [config.KAKAO_REPLY_PARAM]: replyId } });
      assert.equal(served.status, 200);
      assert.deepEqual(texts(served.body), ["네 돼요"]);
      assert.equal((await w.store.listMessages(threadId)).find((message) => message.id === replyId)!.state, "done", `${broken} 뒤 다시 → 보냄`);
      assert.ok((await w.threadOf("u"))!.answeredAt, `${broken} 뒤 다시 → 답함`);
    }
    const source = strip(read("lib/cs-kakao/inbound.ts"));
    assert.ok(source.indexOf("store.listMessages(thread.id)") < source.indexOf('setMessageState(message.id, thread.id, "done"'), "말 목록 읽기가 상태 바꾸기보다 먼저");
  });

  await rule("32) '갔는지 모름' 바로 뒤 같은 글 — 2분 안이면 다시 부르지 않는다(두 번 나가지 않게) · 2분 넘으면 다시 보낼 수 있다 (대조 #966 2차 b3)", async () => {
    const w = await makeWorld();
    await w.saveKey();
    await w.say("u", "포장돼요?");
    w.outcomes.push({ ok: false, code: "unknown" });
    await rejects(() => w.reply("u", "네 돼요", "11111111-1111-4111-8111-111111111111"), "SEND_UNKNOWN");
    assert.equal(w.sent.length, 1);
    w.clock.at += 30_000;
    await rejects(() => w.reply("u", "네 돼요", "22222222-2222-4222-8222-222222222222"), "SEND_UNKNOWN");
    await rejects(() => w.reply("u", "네 돼요"), "SEND_UNKNOWN");
    assert.equal(w.sent.length, 1, "2분 안의 갔는지 모름인 같은 글은 다시 부르지 않는다");
    await w.reply("u", "다른 글이에요");
    assert.equal(w.sent.length, 2, "다른 글은 보낸다");
    w.clock.at += config.KAKAO_LIMITS.confirmMs;
    await w.reply("u", "네 돼요", "33333333-3333-4333-8333-333333333333");
    assert.equal(w.sent.length, 3, "2분 넘으면 다시 보낼 수 있다");
  });

  await rule("33) 단추만 누른 대화는 '답할 문의'가 아니다 — 단추로 온 말은 받은 때 · 마지막 글 · 답한 때를 고치지 않는다(친구 여부만) · 단추 뒤 진짜 말이 오면 뜬다 (대조 #966 2차 a7)", async () => {
    const w = await makeWorld();
    await w.post(w.skill("u", ""));
    await w.consent("u");
    assert.deepEqual(await server.listKakaoInbox(OWNER, w.deps), [], "들어오기 → 안내 → 동의 단추: 목록 0");
    await w.post(w.skill("u2", ""));
    await w.refuse("u2");
    assert.deepEqual(await server.listKakaoInbox(OWNER, w.deps), [], "들어오기 → 안내 → [AI 빼고]: 목록 0");
    const thread = (await w.threadOf("u"))!;
    assert.ok(thread.lastInAt === null && thread.lastText === null, "받은 때 · 마지막 글 그대로");
    await w.say("u", "케이크 있어요?");
    const list = await server.listKakaoInbox(OWNER, w.deps);
    assert.equal(list.length, 1); assert.equal(list[0].lastText, "케이크 있어요?"); assert.equal(list[0].answeredAt, null);
    // 처리 완료한 대화에 단추가 와도 답할 문의로 되돌지 않는다
    await server.markKakaoHandled(PROJECT, OWNER, list[0].id, true, w.deps);
    await w.consent("u");
    assert.ok((await server.listKakaoInbox(OWNER, w.deps))[0].answeredAt, "단추는 답한 때를 지우지 않는다");
    // 친구 여부는 고친다
    await w.say("u3", "안녕하세요", { friend: false });
    await w.consent("u3");
    assert.equal((await w.threadOf("u3"))!.friend, true);
  });

  await rule("34) 봇 테스트는 봇 번호를 잡지 않는다 — 관리자센터 봇 테스트(다른 봇 번호여도)는 claimBot 앞에서 답하고, 그 뒤 운영 봇 손님 말이 들어온다 (대조 #966 2차 a9)", async () => {
    const w = await makeWorld();
    const test = w.skill("tester", "테스트", { bot: "aaaaaaaaaaaaaaaaaaaaaaaa" }) as ReturnType<typeof w.skill> & { userRequest: { params: Record<string, unknown> } };
    test.userRequest.params = { surface: "BuilderBotTest" };
    const tested = await w.post(test);
    assert.deepEqual(texts(tested.body), [copy.KAKAO_CUSTOMER.builderTest]);
    assert.equal((await w.store.connectionBySite("site-1"))?.botId, null, "봇 번호를 잡지 않는다");
    assert.equal((await w.say("u", "안녕하세요")).status, 200, "운영 봇 손님 말이 들어온다");
    assert.equal((await w.store.connectionBySite("site-1"))?.botId, BOT);
    const source = strip(read("lib/cs-kakao/inbound.ts"));
    assert.ok(source.indexOf('event.kind === "test"') < source.indexOf("store.claimBot("), "봇 테스트는 claimBot 앞");
  });

  await rule("35) 거절한 대화에 옛 초안이 남지 않는다 — 거절을 잡을 때 초안 칸을 비운다(메모리 · 데이터베이스 같은 값) (대조 #966 2차 a8)", async () => {
    const w = await makeWorld();
    await consented(w, "u");
    await w.say("u", "2호 케이크 있어요?");
    assert.equal((await w.draft("u")).kind, "ready");
    assert.ok((await w.threadOf("u"))!.draft, "거절 전 초안");
    await w.refuse("u");
    const thread = (await w.threadOf("u"))!;
    assert.equal(thread.aiChoice, "refused");
    assert.ok(thread.draft === null && thread.draftStatus === "none" && thread.reasons.length === 0 && thread.unknown.length === 0, "거절 뒤 초안 칸이 비었다");
    const store = strip(read("lib/cs-kakao/store.ts"));
    assert.match(store, /async claimRefusal[\s\S]{0,200}REFUSED_DRAFT_MEMORY/, "메모리 저장");
    assert.match(store, /ai_choice: "refused"[\s\S]{0,80}REFUSED_DRAFT_COLUMNS/, "데이터베이스 저장");
    assert.match(store, /REFUSED_DRAFT_COLUMNS = \{ draft_status: "none", draft: null/);
  });

  await rule("36) 사장님이 읽는 말 — 같은 글 막기는 '방금'이라 하지 않는다 · 친구 아님 줄에 카카오 손님이 남기지 않은 연락처 없음 · 문서로 확인 못 한 안내(관리자센터 채팅에서 확인) 없음 (대조 #966 2차 b5 · b11)", () => {
    assert.ok(!copy.KAKAO_UI.repeatNotSent.includes("방금"), "보낸 때와 상관없이 맞는 말");
    assert.ok(!/연락처|문자|전화/.test(copy.KAKAO_UI.notFriend));
    for (const key of ["sendUnknown", "unknownMark", "notFriend"] as const) assert.ok(!/관리자센터 채팅에서 확인/.test(copy.KAKAO_UI[key]), `${key}: 확인 못 한 안내 없음`);
    assert.equal(copy.KAKAO_UI.sendUnknown, "손님에게 닿았는지 확인하지 못했어요. 같은 글을 다시 보내기 전에 잠시 기다려 주세요.");
  });

  await rule("37) 확인 화면 장면 — '보내는 중' 줄 + 보낸 뒤 접수 한 줄 장면을 화면 규칙이 잰다 (대조 #966 2차 b9)", async () => {
    const { KAKAO_THREAD_SCENES } = await import("../lib/cs-kakao/fixture");
    const scene = KAKAO_THREAD_SCENES.find((item) => item.id === "sending");
    assert.ok(scene, "sending 장면");
    assert.ok(scene!.view.messages.some((message) => message.dir === "out" && message.state === "sending"), "'보내는 중' 줄");
    assert.equal(scene!.note, copy.KAKAO_UI.accepted, "접수 한 줄");
    const rules = read("scripts/ui-rules.d/kakao.mjs");
    assert.match(rules, /const THREADS = \[[^\]]*"sending"/, "화면 규칙이 그 장면을 잰다");
    assert.match(rules, /\[data-kakao-note\]/);
    assert.match(strip(read("components/kakao-thread.tsx")), /data-kakao-note=""/);
  });

  await rule("38) 표 — 받은 말(in · notice · auto · consent)은 state 가 done(CHECK) · 두 번 돌려도 같게(지우고 다시) (대조 #966 2차 b12)", () => {
    const sql = read("supabase/migrations/20261220090000_cs_kakao.sql").toLowerCase();
    assert.match(sql, /alter table public\.kakao_messages drop constraint if exists kakao_messages_received_done_check;/);
    assert.match(sql, /add constraint kakao_messages_received_done_check check \(dir = 'out' or state = 'done'\)/);
    assert.ok(sql.indexOf("drop constraint if exists kakao_messages_received_done_check") < sql.indexOf("add constraint kakao_messages_received_done_check"));
  });

  console.log(failed ? `\n${failed}개 규칙 실패` : "\n카카오톡 채널 규칙 모두 통과");
  if (failed) process.exitCode = 1;
}

void main();
