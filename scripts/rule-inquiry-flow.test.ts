import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import type { LandingDraft, LandingLeadRecord, LandingSiteRecord } from "../lib/landing/domain";
import type { BrainwaveNode } from "../components/brainwave-page";
import type { DailyUsageStore } from "../lib/daily-usage";
import type { ReplyDeps, ReplyState } from "../lib/cs-reply/server";
import type { ReplyBasis } from "../lib/cs-reply/config";

/*
 * 규칙: 손님 문의 AI 답 초안(lib/cs-reply)의 흐름 — 2026-12-20 독립 대조 6차(흐름 갈래)가 찾은 틈을 일반 규칙으로.
 * 가리기 · 민감 판별 · 초안 검사는 scripts/rule-inquiry-reply.test.ts · rule-inquiry-sensitive.test.ts 가 본다. 여기는 흐름 · 표 · 처리방침 · 화면 동작.
 * 칸(실제 AI · 네트워크 0):
 *   F1) 사실 묶음을 못 만들면 초안을 쓰지 않는다(닫힌 쪽) — 홈페이지 나무를 못 읽으면 AI 0번 · 다시 쓰기로 다시 할 수 있는 실패 · 한도 자리 · 횟수 돌려줌.
 *       나무 없이 숨긴 자리가 있으면 홈페이지 글은 하나도 근거에 넣지 않는다(숨긴 섹션 하위 '도매가 9,900원'이 새지 않는다)
 *   F2) AI 로 보낼지는 손님이 그때 본 안내 방식(알림 · 동의)과 고른 것으로 정한다 — 판 글자가 방식을 담고, 동의 방식에서는 동의 안내에서 '동의'를 고른 기록만 AI 로.
 *       옛 알림 기록 · 열려 있던 알림 화면의 제출 · 모르는 판 · 판과 다른 고름은 AI 0번. 지금 설정(알림)의 동작은 그대로
 *   F3) 사장님이 고친 글은 사장님이 모르게 바뀌지 않는다 — 고친 뒤 [다시 쓰기]는 한 줄 확인 · [그래도 다시 쓰기] 뒤에만 덮고, 다시 쓰기가 실패하면 글 칸을 건드리지 않는다
 *   F4) 처리방침 보유 기간 줄은 이 일(문의 답 초안)의 말 — 다른 기능 말('이미지 생성' 등) 없음 · 숫자는 플랫폼 처리방침과 같은 출처 · 28조의8 ② 다섯 항목 그대로
 *   F5) 하루 수 자리를 먼저 잡은 뒤 저장이 실패(던짐)하면 자리를 돌려준다
 *   F6) 표가 스스로 막는다 — 문의와 다른 홈페이지 번호(새 표의 트리거 · 기존 표는 그대로) · 거부인데 초안 · 준비됨 · 확인할 것 크기(CHECK)
 *   F7) 초안 글 칸은 글 높이에 맞춘다(줄 수 어림 없음 — 좁은 폭에서 마지막 줄이 반쯤 가려지지 않게). 화면 잼은 scripts/ui-rules.d/inquiry-reply.mjs
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 3).join(" | ") : String(error)}`); }
}
const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

async function main() {
  process.env.CS_REPLY_ENABLED = "";
  (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
  const { buildFacts } = await import("../lib/cs-reply/facts");
  const { memoryReplyStore } = await import("../lib/cs-reply/store");
  const { recordInquiryNotice, publicReplyNoticeFor } = await import("../lib/cs-reply/notice");
  const { replyTransferPolicyLines, publicReplyNotice } = await import("../lib/cs-reply/transfer");
  const server = await import("../lib/cs-reply/server");
  const config = await import("../lib/cs-reply/config");
  const copy = await import("../lib/cs-reply/copy");
  const draftText = await import("../lib/cs-reply/draft-text");
  const { createLandingDraft } = await import("../lib/landing/domain");
  const { memoryDailyUsageStore } = await import("../lib/daily-usage");
  const { AI_TRANSFER_RECIPIENTS, defaultPlatformLegalSettings } = await import("../lib/platform-legal/domain");

  /* ---------- 장면: 동네 빵집 — 숨긴 섹션 아래에 도매가 ---------- */
  const HIDDEN_FACT = "도매가 9,900원";
  const base = createLandingDraft({ title: "달빛 베이커리", oneLiner: "", customer: "", model: "" });
  const published: LandingDraft = {
    ...base,
    businessName: "달빛 베이커리",
    headline: "매일 아침 굽는 동네 빵집",
    openHours: "매일 08:00-20:00",
    priceLabel: "홀케이크 32,000원부터",
    pageData: { brainwave: { page: "bakery-1", texts: { t1: "주문 케이크는 3일 전까지 예약해 주세요", t2: "숨긴 섹션 제목", t3: HIDDEN_FACT }, images: {}, links: {}, sizes: {}, hidden: ["sec2"], order: [] } },
  } as unknown as LandingDraft;
  const TREE: BrainwaveNode = { tag: "main", id: "root", ch: [{ tag: "section", id: "sec1", ch: [{ tag: "p", id: "t1" }] }, { tag: "section", id: "sec2", ch: [{ tag: "p", id: "t2" }, { tag: "div", ch: [{ tag: "p", id: "t3" }] }] }] } as unknown as BrainwaveNode;
  const NOW = Date.parse("2026-12-20T03:00:00Z");
  const SITE = "site-1", PROJECT = "project-1", OWNER = "owner-hash";
  const siteOf = (config: LandingDraft = published): LandingSiteRecord => ({
    id: SITE, projectId: PROJECT, slug: "dalbit", status: "published", draft: config, publishedVersion: 1,
    versions: [{ id: "v1", version: 1, config, createdAt: new Date(NOW).toISOString(), publishedAt: new Date(NOW).toISOString() }],
    customDomain: null, createdAt: new Date(NOW).toISOString(), updatedAt: new Date(NOW).toISOString(), metrics: { pageViews: 0, ctaClicks: 0, leads: 0, conversionRate: 0 },
  });
  const GOOD = { draft: "안녕하세요, 달빛 베이커리입니다. 문의 주셔서 고맙습니다. 확인해서 바로 안내해 드릴게요.", need: "none", reasons: [], unknown: [] };

  /** 하루 수 자리를 세는 저장 — 잡은 수 - 돌려준 수 */
  function countingUsage() {
    const inner = memoryDailyUsageStore();
    const held = new Map<string, number>();
    const store: DailyUsageStore = {
      async bump(kind, owner, day, limit, bytes, byteLimit) { const got = await inner.bump(kind, owner, day, limit, bytes, byteLimit); if (typeof got === "number" && got > 0) held.set(kind, (held.get(kind) ?? 0) + 1); return got; },
      async release(kind, owner, day, bytes) { held.set(kind, (held.get(kind) ?? 0) - 1); return inner.release(kind, owner, day, bytes); },
    };
    return { store, held: (kind: string) => held.get(kind) ?? 0 };
  }

  type World = ReturnType<typeof makeWorld>;
  function makeWorld(options: { basis?: ReplyBasis; tree?: ReplyDeps["tree"] | null; site?: LandingSiteRecord } = {}) {
    const store = memoryReplyStore();
    const usage = countingUsage();
    const calls: Array<{ system: string; user: string }> = [];
    const leads = new Map<string, LandingLeadRecord>();
    const site = options.site ?? siteOf();
    const deps: ReplyDeps = {
      env: { CS_REPLY_ENABLED: "1" }, now: () => NOW, store, usage: usage.store, basis: options.basis,
      complete: async (input) => { calls.push(input); return GOOD; },
      site: async (projectId, ownerHash) => (projectId === PROJECT && ownerHash === OWNER ? site : null),
      lead: async (_siteId, leadId) => leads.get(leadId) ?? null,
      markHandled: async () => ({ handledAt: new Date(NOW).toISOString() }),
    };
    if (options.tree !== null) deps.tree = options.tree ?? (async () => TREE);
    /** basis = 그 손님이 문의할 때의 방식(화면을 연 때) — 판은 그 방식의 판 */
    const add = async (id: string, message: string, choice: { version: string; refused: boolean } | null, recordBasis?: ReplyBasis) => {
      leads.set(id, { id, siteId: SITE, createdAt: new Date(NOW).toISOString(), name: "박민수", email: "minsu@example.com", phone: "010-1234-5678", message, privacyAgreed: true, marketingAgreed: false, source: "public_landing", handledAt: null } as LandingLeadRecord);
      return recordInquiryNotice(SITE, id, choice ?? undefined, { store, env: { CS_REPLY_ENABLED: "1" }, now: NOW, basis: recordBasis ?? options.basis });
    };
    const turnOn = () => server.setSiteReply(PROJECT, { hash: OWNER, userId: "user-1" }, true, deps);
    return { store, usage, calls, deps, add, turnOn };
  }
  const draft = (w: World, id: string, regenerate = false, deps: Partial<ReplyDeps> = {}) => server.draftLeadReply(PROJECT, OWNER, id, { regenerate }, { ...w.deps, ...deps });
  const noticeV = config.noticeVersionFor("notice"), consentV = config.noticeVersionFor("consent");

  await rule("F1) 홈페이지 나무를 못 읽으면 AI 0번 · 다시 할 수 있는 실패 · 숨긴 섹션 하위 글이 근거에 들어가지 않는다", async () => {
    // 근거 만들기 — 나무가 없고 숨긴 자리가 있으면 홈페이지 글은 하나도 넣지 않는다(어느 글이 숨긴 섹션 아래인지 모른다)
    const blind = buildFacts({ config: published, tree: null });
    assert.ok(!blind.includes(HIDDEN_FACT) && !blind.includes("숨긴 섹션"), `나무 없이 숨긴 섹션 글이 들어갔어요:\n${blind}`);
    assert.ok(blind.includes("홀케이크 32,000원부터"), "칸에 적은 사실은 그대로");
    assert.ok(!buildFacts({ config: published, tree: TREE }).includes(HIDDEN_FACT), "나무가 있으면 하위까지 뺀다");
    const open = { ...published, pageData: { brainwave: { ...published.pageData!.brainwave!, hidden: [] } } } as unknown as LandingDraft;
    assert.ok(buildFacts({ config: open, tree: null }).includes(HIDDEN_FACT), "숨긴 자리가 없으면 나무 없이도 글을 쓴다(빼는 쪽만 닫힘)");

    // 흐름 — 나무 읽기가 던짐
    let treeFails = true;
    const w = makeWorld({ tree: async () => { if (treeFails) throw new Error("tree"); return TREE; } });
    await w.turnOn();
    await w.add("lead-1", "케이크 도매가 얼마예요?", { version: noticeV, refused: false });
    const first = await draft(w, "lead-1");
    assert.equal(w.calls.length, 0, "나무를 못 읽었는데 AI 를 불렀어요");
    assert.equal(first.kind, "failed", JSON.stringify(first));
    assert.ok(first.kind === "failed" && first.regenLeft > 0, "다시 쓰기로 다시 할 수 있어야 해요");
    const row = await w.store.readReply("lead-1", SITE);
    assert.ok(row && row.attempts === 0 && row.regenerations === 0 && row.leaseUntil === null && row.errorCode, `AI 를 안 불렀으니 횟수를 쓰지 않는다: ${JSON.stringify(row)}`);
    for (const kind of ["cs-reply-draft", "cs-reply-draft-all", "cs-reply-regen"]) assert.equal(w.usage.held(kind), 0, `${kind} 자리를 돌려줘야 해요`);
    // 나무 읽기가 '없음'을 돌려줘도(던지지 않고) 숨긴 글은 새지 않는다
    const nulls = makeWorld({ tree: async () => null });
    await nulls.turnOn();
    await nulls.add("lead-n", "케이크 도매가 얼마예요?", { version: noticeV, refused: false });
    await draft(nulls, "lead-n");
    assert.ok(nulls.calls.every((call) => !call.user.includes(HIDDEN_FACT)), "나무가 없을 때 숨긴 글이 AI 로 갔어요");
    // 기본 나무 읽기 — 홈페이지 판을 못 찾으면 '없음'이 아니라 실패(닫힌 쪽)
    const missing = { ...published, pageData: { brainwave: { ...published.pageData!.brainwave!, page: "no-such-page" } } } as unknown as LandingDraft;
    const d = makeWorld({ tree: null, site: siteOf(missing) });
    await d.turnOn();
    await d.add("lead-d", "케이크 도매가 얼마예요?", { version: noticeV, refused: false });
    assert.equal((await draft(d, "lead-d")).kind, "failed");
    assert.equal(d.calls.length, 0, "기본 나무 읽기가 실패했는데 AI 를 불렀어요");
    // 다시 쓰기 — 나무가 돌아오면 쓴다(숨긴 글 없이)
    treeFails = false;
    const again = await draft(w, "lead-1", true);
    assert.equal(again.kind, "ready", JSON.stringify(again));
    assert.equal(w.calls.length, 1);
    assert.ok(!w.calls[0].user.includes(HIDDEN_FACT), "숨긴 섹션 하위 글이 AI 로 갔어요");
  });

  await rule("F2) 동의 방식에서는 동의 안내에서 '동의'를 고른 기록만 AI 로 — 옛 알림 기록 · 열려 있던 알림 화면의 제출은 0번", async () => {
    // 판 글자가 방식을 담는다 — 두 방식의 판이 다르고, 판에서 방식을 읽을 수 있다
    assert.notEqual(noticeV, consentV, "알림 판과 동의 판이 같은 글자예요");
    assert.equal(config.noticeBasisOf(noticeV), "notice");
    assert.equal(config.noticeBasisOf(consentV), "consent");
    assert.equal(config.noticeBasisOf("2020-01-01"), null);
    assert.equal(config.CS_REPLY_NOTICE_VERSION, config.noticeVersionFor(config.CS_REPLY_BASIS), "지금 판 = 지금 방식의 판");
    for (const basis of ["notice", "consent"] as const) assert.equal(publicReplyNotice(true, "달빛 베이커리", basis)?.version, config.noticeVersionFor(basis), `공개 화면의 판이 방식(${basis})을 담아야 해요`);
    const shown = makeWorld({ basis: "consent" });
    await shown.store.writeSite(SITE, true, { version: "v", userId: "u" }, NOW);
    const notice = await publicReplyNoticeFor(SITE, "달빛 베이커리", { store: shown.store, env: { CS_REPLY_ENABLED: "1" }, basis: "consent" });
    assert.ok(notice?.basis === "consent" && notice.version === consentV, "공개 화면도 주어진 방식으로");

    // 동의 방식으로 바꾼 세계(이 시험 안에서만)
    const w = makeWorld({ basis: "consent" });
    await w.turnOn();
    // 옛 알림 기록 — 바꾸기 전에 알림 화면에서 들어와 적힌 것
    await w.add("lead-old", "케이크 예약 문의드려요", { version: noticeV, refused: false }, "notice");
    // 이미 열려 있던 알림 화면에서 바꾼 뒤에 낸 제출(판은 알림 판, 거부 안 함)
    assert.equal(await w.add("lead-open", "케이크 예약 문의드려요", { version: noticeV, refused: false }), "recorded");
    const open = await w.store.readReply("lead-open", SITE);
    assert.ok(open && open.aiChoice !== "consent", `알림 화면의 제출이 '동의'로 적혔어요: ${open?.aiChoice}`);
    // 모르는 판 · 동의 화면에서 고르지 않음
    await w.add("lead-unknown", "케이크 예약 문의드려요", { version: "2020-01-01", refused: false });
    await w.add("lead-no", "케이크 예약 문의드려요", { version: consentV, refused: true });
    for (const id of ["lead-old", "lead-open", "lead-unknown", "lead-no"]) {
      const state = await draft(w, id);
      assert.ok(state.kind === "none" || state.kind === "refused", `${id}: ${JSON.stringify(state)}`);
      assert.ok(!["pending", "drafting", "ready"].includes((await server.leadReplyState(PROJECT, OWNER, id, w.deps)).kind), `${id} 가 쓸 차례로 보여요`);
    }
    // 저장된 줄을 '동의'로 바꿔 써도 판이 알림이면 보내지 않는다(판과 고름이 같이 맞아야)
    const forged = await w.store.readReply("lead-old", SITE);
    await w.store.update(forged!, { aiChoice: "consent" }, NOW);
    assert.equal((await draft(w, "lead-old")).kind, "none", "알림 판인데 '동의'로 적힌 줄");
    assert.equal(w.calls.length, 0, "동의 방식에서 동의하지 않은 문의를 AI 에 보냈어요");
    // 동의 화면에서 '동의'를 고른 문의만 쓴다
    await w.add("lead-yes", "케이크 예약 문의드려요", { version: consentV, refused: false });
    assert.equal((await w.store.readReply("lead-yes", SITE))?.aiChoice, "consent");
    assert.equal((await draft(w, "lead-yes")).kind, "ready");
    assert.equal(w.calls.length, 1);

    // 지금 설정(알림)의 동작은 그대로 — 알림 판 · 거부 안 함은 쓴다, 거부는 안 쓴다
    assert.equal(config.CS_REPLY_BASIS, "notice", "운영 설정은 알림");
    const now = makeWorld();
    await now.turnOn();
    await now.add("lead-a", "케이크 예약 문의드려요", { version: config.CS_REPLY_NOTICE_VERSION, refused: false });
    assert.equal((await now.store.readReply("lead-a", SITE))?.aiChoice, "notice");
    assert.equal((await draft(now, "lead-a")).kind, "ready");
    await now.add("lead-b", "케이크 예약 문의드려요", { version: config.CS_REPLY_NOTICE_VERSION, refused: true });
    assert.equal((await draft(now, "lead-b")).kind, "refused");
    assert.equal(now.calls.length, 1);
  });

  await rule("F3) 고친 글은 모르게 바뀌지 않는다 — 다시 쓰기는 한 줄 확인 뒤에만 덮고, 실패하면 글 칸을 그대로 둔다", () => {
    const ready = (over: Partial<Extract<ReplyState, { kind: "ready" }>> = {}): ReplyState => ({ kind: "ready", draft: "새 초안", need: "none", reasons: [], unknown: [], regenLeft: 2, retryFailed: false, sentVia: null, ...over });
    const shown = ready({ draft: "옛 초안" });
    // 누를 때 — 고치지 않았으면 바로, 고쳤으면 먼저 묻고, 물은 뒤에는 쓴다
    assert.equal(draftText.regenStep("옛 초안", shown, false), "write");
    assert.equal(draftText.regenStep("  옛 초안\n", shown, false), "write", "앞뒤 빈칸만 다르면 고친 게 아니다");
    assert.equal(draftText.regenStep("옛 초안에 한 줄 더", shown, false), "ask");
    assert.equal(draftText.regenStep("옛 초안에 한 줄 더", shown, true), "write");
    // 답이 온 뒤 글 칸 — 새 초안을 받았을 때만 바꾼다
    assert.equal(draftText.textAfterRegen("고친 글", ready()), "새 초안");
    assert.equal(draftText.textAfterRegen("고친 글", ready({ draft: "옛 초안", retryFailed: true })), "고친 글", "다시 쓰기가 실패했는데 글 칸이 옛 초안으로 돌아갔어요");
    for (const other of [{ kind: "limit" }, { kind: "failed", regenLeft: 1 }, { kind: "drafting" }] as ReplyState[]) assert.equal(draftText.textAfterRegen("고친 글", other), "고친 글", `${other.kind}`);
    // 말은 copy.ts 한 곳
    assert.ok(copy.REPLY_UI.regenConfirm && copy.REPLY_UI.regenAnyway, "확인 한 줄 · [그래도 다시 쓰기] 말");
    // 화면은 이 두 함수를 거친다 — 다시 쓰기 단추가 바로 write(true) 를 부르지 않고, 다시 쓰기의 답으로 글 칸을 직접 덮지 않는다
    const ui = strip(read("components/inquiry-reply.tsx"));
    assert.match(ui, /regenStep\(/, "다시 쓰기 단추는 regenStep 을 거친다");
    assert.match(ui, /textAfterRegen\(/, "다시 쓰기의 답은 textAfterRegen 을 거친다");
    assert.match(ui, /REPLY_UI\.regenConfirm/);
    assert.match(ui, /REPLY_UI\.regenAnyway/);
    assert.ok(!/onClick=\{\(\) => void write\(true\)\}/.test(ui), "다시 쓰기 단추가 묻지 않고 바로 써요");
    const write = /async function write\([\s\S]*?\n {2}\}\n/.exec(ui)?.[0] ?? "";
    assert.ok(write && !/show\(reply\)/.test(write) && !/setText\(reply\.draft\)/.test(write.replace(/regenerate \?[^:]*:/, "")), "write 가 다시 쓰기 답으로 글 칸을 바로 덮어요");
  });

  await rule("F4) 처리방침 보유 기간 줄 — 이 일의 말 · 출처 있는 숫자 · 28조의8 ② 다섯 항목", () => {
    const anthropic = AI_TRANSFER_RECIPIENTS.find((item) => item.id === "anthropic")!;
    for (const basis of ["notice", "consent"] as const) {
      const lines = replyTransferPolicyLines("달빛 베이커리", basis);
      const keep = lines.find((line) => line.startsWith("4. "))!;
      assert.ok(keep && /이용 목적/.test(keep) && /보유 기간/.test(keep) && /문의 답변 초안/.test(keep), `4번 줄: ${keep}`);
      assert.ok(!/이미지|사업 추천|문서 초안|생성 등|기능별/.test(keep), `4번 줄에 이 일과 상관없는 말: ${keep}`);
      assert.ok(/문의/.test(keep.split(" / ")[1] ?? "") && /지웁니다|삭제/.test(keep), `우리 쪽 보관(문의와 함께 지움)이 없어요: ${keep}`);
      // 숫자는 새로 짓지 않는다 — 4번 줄의 날 수는 플랫폼 처리방침의 같은 줄에 있는 숫자여야
      const days = [...keep.matchAll(/(\d+)\s*일/g)].map((match) => match[1]);
      assert.ok(days.length > 0, "Anthropic 쪽 보관 날 수가 없어요");
      for (const day of days) assert.ok(new RegExp(`${day}일`).test(defaultPlatformLegalSettings.overseasRetention), `${day}일은 출처(플랫폼 처리방침 overseasRetention)에 없는 숫자예요`);
      // 28조의8 ② — 이전 항목 · 국가/시기/방법 · 받는 자와 연락처 · 목적/보유 기간 · 거부 방법과 효과
      const five: Array<[string, RegExp, string[]]> = [
        ["1. ", /이전 항목/, ["문의 내용"]],
        ["2. ", /이전 국가 · 시기 · 방법/, [anthropic.country, "암호화"]],
        ["3. ", /이전받는 자/, [anthropic.to, anthropic.contact]],
        ["4. ", /이용 목적 · 보유 기간/, ["문의 답변 초안"]],
        ["5. ", /거부 방법과 효과/, [basis === "notice" ? copy.VISITOR_NOTICE.optOut : copy.VISITOR_NOTICE.optIn]],
      ];
      for (const [head, label, parts] of five) {
        const line = lines.find((item) => item.startsWith(head));
        assert.ok(line && label.test(line), `${basis}: '${head}${label.source}' 줄이 없어요`);
        for (const part of parts) assert.ok(line.includes(part), `${basis}: ${head}줄에 '${part}' 가 없어요`);
      }
    }
  });

  await rule("F5) 자리를 잡은 뒤 저장이 던지면 하루 수 자리를 돌려준다", async () => {
    const w = makeWorld();
    await w.turnOn();
    await w.add("lead-1", "케이크 예약 문의드려요", { version: noticeV, refused: false });
    const inner = w.store;
    const broken = { ...inner, update: async () => { throw new Error("CS_REPLY_STORE"); } };
    await assert.rejects(() => draft(w, "lead-1", false, { store: broken }), /CS_REPLY_STORE/);
    assert.equal(w.calls.length, 0);
    for (const kind of ["cs-reply-draft", "cs-reply-draft-all"]) assert.equal(w.usage.held(kind), 0, `${kind} 자리를 돌려주지 않았어요`);
    // 다시 쓰기 자리도
    assert.equal((await draft(w, "lead-1")).kind, "ready");
    await assert.rejects(() => draft(w, "lead-1", true, { store: broken }), /CS_REPLY_STORE/);
    assert.equal(w.usage.held("cs-reply-regen"), 0, "다시 쓰기 자리를 돌려주지 않았어요");
    assert.equal(w.usage.held("cs-reply-draft"), 1, "돈이 든 첫 초안 자리만 남는다");
  });

  await rule("F6) 표 — 문의와 같은 홈페이지 번호만 · 거부면 초안 없음 · 확인할 것 크기 상한", () => {
    const sql = strip(read("supabase/migrations/20261220034829_cs_reply.sql")).replace(/--.*$/gm, "").toLowerCase().replace(/\s+/g, " ");
    // 문의와 같은 홈페이지 번호만 — 새 표의 트리거(넣기 · 번호 바꾸기 때마다)가 막는다. 기존 표(landing_leads)는 건드리지 않는다(사장님 OK 없이 운영에 넣을 수 있는 새 표 안에서 끝낸다)
    assert.match(sql, /create trigger inquiry_replies_same_site before insert or update of lead_id, site_id on public\.inquiry_replies for each row execute function public\.inquiry_replies_same_site\(\)/, "넣기 · 번호 바꾸기마다 확인");
    assert.match(sql, /function public\.inquiry_replies_same_site\(\)[\s\S]*?security definer set search_path = ''[\s\S]*?public\.landing_leads lead where lead\.id = new\.lead_id and lead\.site_id = new\.site_id/, "문의의 홈페이지 번호와 맞춰 본다(search_path 고정)");
    assert.match(sql, /revoke all on function public\.inquiry_replies_same_site\(\) from public, anon, authenticated/, "손님 열쇠로 못 부름");
    assert.ok(!/(?:alter table|create (?:unique )?index[^;]*? on) public\.landing_leads\b/.test(sql), "기존 표(landing_leads)를 바꾸지 않는다");
    assert.match(sql, /check \( ?ai_choice <> 'refused' or \(draft is null and status <> 'ready'\) ?\)/, "거부면 초안 없음 · 준비됨 아님");
    assert.match(sql, /jsonb_array_length\(unknown\) <= (\d+)/, "확인할 것 줄 수 상한");
    const items = Number(/jsonb_array_length\(unknown\) <= (\d+)/.exec(sql)![1]);
    assert.ok(items >= config.CS_REPLY_LIMITS.unknownItems, "표 상한이 코드 상한보다 작으면 저장이 깨진다");
    assert.match(sql, /octet_length\(unknown::text\) <= \d+/, "확인할 것 크기 상한");
  });

  await rule("F7) 초안 글 칸 높이는 글에 맞춘다 — 한 줄 글자 수 어림 없음", () => {
    const ui = strip(read("components/inquiry-reply.tsx"));
    assert.ok(!/line\.length \/ \d+/.test(ui), "줄 수를 한 줄 글자 수로 어림해요(좁은 폭에서 마지막 줄이 잘림)");
    assert.match(ui, /scrollHeight/, "글 높이(scrollHeight)로 맞춘다");
    assert.match(read("scripts/ui-rules.d/inquiry-reply.mjs"), /area\.scrollHeight > area\.clientHeight/, "화면 규칙이 가려진 줄을 잰다");
  });

  await rule("F8) 손님 글 · 근거 · 초안을 글자 수 한도로 자르는 곳은 lib/cs-* 모두 cutChars 하나 — 글자(코드 포인트) 단위, 반쪽 글자 없음", async () => {
    const { cutChars } = await import("../lib/cs-reply/text");
    const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
    assert.equal(cutChars("😀😀😀", 2), "😀😀");
    assert.equal(cutChars("abc", 5), "abc");
    const { maskInquiry } = await import("../lib/cs-reply/mask");
    const { replyUserText } = await import("../lib/cs-reply/prompt");
    const long = "가".repeat(config.CS_REPLY_LIMITS.messageChars - 1) + "😀" + "나";
    assert.ok(!lone.test(maskInquiry(long, null, config.CS_REPLY_LIMITS.messageChars).text), "가린 글에 반쪽 글자 없음");
    assert.ok(!lone.test(replyUserText({ facts: "빵".repeat(config.CS_REPLY_LIMITS.factsChars - 1) + "😀", inquiry: long })), "AI 에 가는 글에 반쪽 글자 없음");
    const dirs = readdirSync(path.join(ROOT, "lib")).filter((name) => name.startsWith("cs-"));
    assert.ok(dirs.includes("cs-reply"));
    for (const dir of dirs) for (const file of readdirSync(path.join(ROOT, "lib", dir)).filter((name) => /\.tsx?$/.test(name))) {
      const body = strip(read(`lib/${dir}/${file}`)).replace(/export function cutChars\([\s\S]*?\n}/, "");
      const raw = [...body.matchAll(/\.(?:slice|substring|substr)\(\s*0\s*,\s*([^)]*)\)/g)].filter((match) => /chars/i.test(match[1])); // 글자 수 한도 이름(…Chars)만 — 목록 수 한도(limit)는 글이 아니다. 한도를 인자로 받는 maskInquiry 는 위에서 결과로 본다
      assert.deepEqual(raw.map((match) => match[0]), [], `lib/${dir}/${file} — 글자 수 한도로 자를 때는 cutChars`);
    }
  });

  await rule("F9) 초안을 쓰는 곳(composeDraft 를 부르는 lib/cs-* 모두)은 근거 나무를 readFactsTree 로 읽는다 — 못 읽으면 '없음'으로 넘기지 않는다(.catch(() => null) 없음)", () => {
    const callers: string[] = [];
    for (const dir of readdirSync(path.join(ROOT, "lib")).filter((name) => name.startsWith("cs-"))) for (const file of readdirSync(path.join(ROOT, "lib", dir)).filter((name) => /\.tsx?$/.test(name))) {
      const body = strip(read(`lib/${dir}/${file}`));
      if (!/(?<!function )\bcomposeDraft\(\{/.test(body)) continue;
      callers.push(`lib/${dir}/${file}`);
      assert.match(body, /readFactsTree\(/, `lib/${dir}/${file}: 나무는 readFactsTree 로 읽는다`);
      assert.ok(!/tree\)?\(config\)\.catch\(\(\) => null\)/.test(body) && !/Tree\)\(config\)\.catch\(\(\) => null\)/.test(body), `lib/${dir}/${file}: 나무 읽기 실패를 '없음'으로 바꾸지 않는다`);
      assert.match(body, /facts_unavailable/, `lib/${dir}/${file}: 못 읽으면 facts_unavailable 실패로 둔다`);
    }
    assert.ok(callers.length >= 1, `초안을 쓰는 곳을 찾는다: ${callers.join(", ")}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-inquiry-flow: all rules passed");
}

main().catch((error) => { console.error(error); process.exit(1); });
