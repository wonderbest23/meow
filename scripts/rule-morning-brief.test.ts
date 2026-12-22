import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BRIEF, BRIEF_DUE, TALK_MORNING_BRIEF_ENABLED_ENV, morningBriefEnabled } from "../lib/brief/config";
import { BRIEF_ORDER, briefMessageId, buildBriefItems, composeBrief, type BriefInquiry, type BriefItem, type BriefRun, type BriefSite } from "../lib/brief/items";
import { briefShows, sweepMorningBrief, type BriefAccount, type BriefDeps } from "../lib/brief/sweep";
import { TAX_FACTS, deadlineText, nextDeadline } from "../lib/facts/tax-basics";
import { withEunNeun, withIGa } from "../lib/josa";
import { SITE_ORIGIN } from "../lib/notify-work/content";
import { inQuietHours } from "../lib/notify-work/rules";
import { pushPath } from "../lib/push/web-push";
import { ACTIVITY_HREF, ACTIVITY_REASON_TEXT, ACTIVITY_TEXT, buildActivityMail, memoryActivityStore, memoryNoticeSettings } from "../lib/schedule/notices";
import { customerText, hasBanned, hasIdentifier, hasInternalState } from "../lib/talk/customer-words";
import { MemoryTalkHistoryStore, TalkHistory } from "../lib/talk/history";
import { NEXT_SAY, cleanNextSays } from "../lib/talk/next-say";
import { profileDoneItems } from "../lib/talk/profile-view";
import { TALK_PATH, talkHref } from "../lib/talk/talk-links";

/*
 * 규칙 — 아침 챙김(lib/brief): 손님이 채팅을 치지 않아도 아침 8시(한국 시간)에 '오늘 챙길 일'을 대화에 한 번 남긴다.
 * 사장님 2026-12-22: "매일 아침 채팅안쳐도 알아서 사업 다 뒤져서 오늘뭐해야하는지 니가놓친게 있는지없는지 찾아주는 것도 필요해".
 *   (가) 스위치(TALK_MORNING_BRIEF_ENABLED)가 "1" 이 아니면 아무 저장소도 부르지 않는다
 *   (나) 아침 8시대(한국 시간)가 아니거나 조용한 시간이면 아무 저장소도 부르지 않는다
 *   (다) 챙길 일이 0개면 대화에 아무것도 남기지 않고 알림도 없다
 *   (라) 하루에 한 번 — 두 실행이 동시에 돌아도, 5분 뒤 다시 돌아도 말 한 줄 · 알림 한 줄(맡기가 고장 나도 말 번호가 막는다)
 *   (마) 줄마다 저장된 줄에서 온다 — 저장된 줄이 없으면 그 줄도 없다(지어내지 않는다)
 *   (바) 많아야 5줄 · 급한 순서 · 제목은 '오늘 챙길 일 N가지'
 *   (사) 알림 설정('에이전트가 스스로 한 일')을 끈 계정은 건너뛴다 — 자료도 읽지 않는다
 *   (아) 손님 글 규칙 — 금지 말 · 영문 식별자 · 안쪽 상태 말이 없고, 다음 말 칩은 칩 거르기를 그대로 지난다
 *   (자) 저장한 사업이 없는 계정은 건너뛴다
 *   (차) 세금 줄은 확인된 세금 사실 표의 마감만, 7일 안일 때만 — 날짜는 표의 계산과 같다
 *   (파) 같은 줄을 매일 되풀이하지 않는다 — 말은 '보낼 까닭'이 있는 날에만 남기고, 남길 때는 살아 있는 줄을 모두 담는다.
 *        까닭은 날짜로만 정한다(lib/brief/config.ts BRIEF_DUE 한 곳): 확인 기다림 = 늘 · 못 끝낸 예약 = 지난 하루 · 세금 = 7 · 3 · 1 · 0일 전 ·
 *        문의 = 새로 온 날 · 3일 · 7일째 · 초안 홈페이지 = 고친 뒤 1 · 3 · 7일째(고친 시각을 모르면 까닭이 아니다).
 *        자료가 그대로인 30일 동안 초안 홈페이지만 · 처리 전 문의 하나만 있는 계정은 3번 이하, 까닭 없는 날에는 적기 · 알림 · 메일 0번
 *   (하) 세금 줄은 표의 칸(deadlines 의 brief — 누구에게 해당하는지)이 있는 마감만 — 일부에게만 해당하는 마감은 혼자서는 어느 날에도 줄도 까닭도 되지 않고, 줄은 그 조건 말로 시작한다.
 *        그 표 줄(row)의 나머지 마감은 지우지 않는다 — 같은 줄 뒤에 예외 문장으로 모두 붙인다(이름 + 표 계산과 같은 날짜). 조건에 드는 사람 가운데 마감이 다른 사람에게 거짓이 되지 않게
 *   (거) 알림 글이 말하는 곳 = 눌렀을 때 가는 곳 — 아침 챙김 알림은 그 말이 적힌 대화(그 사업)로 간다(앱 안 알림 줄 · 밀어 보내기 · 메일이 같은 주소)
 *   (카) AI 를 부르지 않는다 — lib/brief 는 AI 호출 모듈을 들이지 않는다. 알림 글은 까닭 표 한 곳
 *   (타) 5분 실행에 한 걸음으로 붙고, 꺼져 있으면 결과 줄에 칸이 생기지 않는다
 * 메모리 저장 · 가짜 시계만 쓴다(실제 AI · DB · 네트워크 없음).
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}

const HOUR = 60 * 60_000;
const kst = (text: string) => new Date(Date.parse(`${text}:00+09:00`));
/** 종합소득세 마감(2027-05-31 월) 5일 전 아침 */
const TAX_MORNING = kst("2027-05-26T08:00");
/** 세금 마감이 7일 안에 없는 아침 */
const PLAIN_MORNING = kst("2026-12-22T08:00");

type Seed = { runs?: BriefRun[]; inquiries?: BriefInquiry[]; sites?: BriefSite[]; businesses?: number; /** 지금 쓰는 사업(1부터, 기본 1) */ active?: number; off?: boolean };
const run = (id: string, name: string, status: string, at: Date, patch: Partial<BriefRun> = {}): BriefRun => ({ id, scheduleId: `schedule-${id}`, name, status, startedAt: new Date(at.getTime() - 3 * HOUR).toISOString(), endedAt: null, waitingUntil: null, ...patch });
const ended = (at: Date, hoursAgo: number) => ({ endedAt: new Date(at.getTime() - hoursAgo * HOUR).toISOString() });
const lead = (id: string, at: Date, daysAgo: number, handledAt: string | null = null): BriefInquiry => ({ id, createdAt: new Date(at.getTime() - daysAgo * 24 * HOUR).toISOString(), handledAt });
/** '처리 완료' 칸이 아직 없는 문의(마이그레이션 전) — 처리했는지 모른다 */
const leadUnknown = (id: string, at: Date, daysAgo: number): BriefInquiry => ({ id, createdAt: new Date(at.getTime() - daysAgo * 24 * HOUR).toISOString() });

async function world(seed: Record<string, Seed>, start: Date, options: { claim?: "real" | "always"; env?: Record<string, string | undefined> } = {}) {
  let nowMs = start.getTime();
  const calls: string[] = [];
  const history = new TalkHistory(new MemoryTalkHistoryStore(() => nowMs), { now: () => nowMs, random: () => 1, log: () => undefined });
  const activity = memoryActivityStore();
  const settings = memoryNoticeSettings();
  for (const [ownerHash, item] of Object.entries(seed)) if (item.off) await settings.write(ownerHash, { systemOwnedActions: false });
  const claimed = new Set<string>();
  const pushed: string[] = [];
  const pushedHref: string[] = [];
  const accounts: BriefAccount[] = Object.keys(seed).map((ownerHash) => ({ ownerHash, userId: `user-${ownerHash}` }));
  const deps: BriefDeps = {
    env: options.env ?? { [TALK_MORNING_BRIEF_ENABLED_ENV]: "1" },
    now: () => new Date(nowMs),
    // 어느 쪽(5분 칸)을 물어도 같은 계정을 돌려준다 — 5분 뒤 실행이 같은 계정을 다시 만나는 가장 나쁜 경우
    async accounts(page) { calls.push(`accounts:${page}`); return accounts; },
    async claim(ownerHash, day) {
      calls.push(`claim:${ownerHash}`);
      if (options.claim === "always") return true;
      const key = `${ownerHash}:${day}`;
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    },
    settings: { async read(ownerHash) { calls.push(`settings:${ownerHash}`); return settings.read(ownerHash); } },
    async businesses(ownerHash) { calls.push(`businesses:${ownerHash}`); return Array.from({ length: seed[ownerHash].businesses ?? 1 }, (_, index) => ({ planId: `plan-${ownerHash}-${index + 1}`, active: index + 1 === (seed[ownerHash].active ?? 1) })); },
    sources: {
      async runs(ownerHash) { calls.push(`runs:${ownerHash}`); return seed[ownerHash].runs ?? []; },
      async inquiries(ownerHash) { calls.push(`inquiries:${ownerHash}`); return seed[ownerHash].inquiries ?? []; },
      async sites(ownerHash) { calls.push(`sites:${ownerHash}`); return seed[ownerHash].sites ?? []; },
      facts: () => TAX_FACTS,
    },
    async record(ownerHash, planId, message) {
      calls.push(`record:${ownerHash}`);
      const saved = await history.record(ownerHash, planId, { clientMsgId: message.id, role: "assistant", kind: "server", status: "done", text: message.text, cards: null, choices: null, meta: message.next.length ? { next: message.next } : null, at: new Date(message.at).toISOString() });
      return saved?.created === true;
    },
    activity,
    async route(account) { return `route-${account.ownerHash}`; },
    async push(row, account) { pushed.push(`${account.ownerHash}:${row.title}`); pushedHref.push(row.href); },
  };
  const messages = async (ownerHash: string, plan = 1) => (await history.read(ownerHash, `plan-${ownerHash}-${plan}`))?.messages ?? [];
  return { deps, calls, activity, pushed, pushedHref, messages, advance: (ms: number) => { nowMs += ms; }, setNow: (at: Date) => { nowMs = at.getTime(); } };
}

const site = (id: string, name: string, at: Date, daysAgo: number | null, status = "draft"): BriefSite => ({ id, name, status, ...(daysAgo === null ? {} : { updatedAt: new Date(at.getTime() - daysAgo * 24 * HOUR).toISOString() }) });
const sourceReads = (calls: string[]) => calls.filter((call) => /^(runs|inquiries|sites|record):/.test(call));
const numbered = (text: string) => text.split("\n").filter((line) => /^\d+\. /.test(line));

async function main() {
  await rule("(가) 스위치가 \"1\" 이 아니면 아무 저장소도 부르지 않는다(기본 꺼짐)", async () => {
    assert.equal(TALK_MORNING_BRIEF_ENABLED_ENV, "TALK_MORNING_BRIEF_ENABLED");
    assert.equal(morningBriefEnabled({}), false, "기본은 꺼짐");
    for (const value of [undefined, "", "0", "true", "on", " 2 "]) {
      const made = await world({ a: { inquiries: [lead("lead-1", TAX_MORNING, 2)] } }, TAX_MORNING, { env: { [TALK_MORNING_BRIEF_ENABLED_ENV]: value } });
      assert.deepEqual(await sweepMorningBrief(made.deps), { off: true }, `값 ${JSON.stringify(value)}`);
      assert.deepEqual(made.calls, [], `값 ${JSON.stringify(value)} — 부른 저장소 없음`);
      assert.equal((await made.messages("a")).length, 0);
    }
  });

  await rule("(나) 아침 8시대(한국 시간)가 아니거나 조용한 시간이면 아무 저장소도 부르지 않는다", async () => {
    assert.equal(BRIEF.hourKst, 8);
    assert.equal(inQuietHours(TAX_MORNING.getTime()), false, "아침 8시는 조용한 시간이 아니다");
    for (const time of ["2027-05-26T07:55", "2027-05-26T09:00", "2027-05-26T13:20", "2027-05-26T21:30", "2027-05-27T03:00"]) {
      const made = await world({ a: { inquiries: [lead("lead-1", TAX_MORNING, 2)] } }, kst(time));
      assert.deepEqual(await sweepMorningBrief(made.deps), { due: false }, time);
      assert.deepEqual(made.calls, [], `${time} — 부른 저장소 없음`);
    }
    const last = await world({ a: { inquiries: [lead("lead-1", TAX_MORNING, 0.5)] } }, kst("2027-05-26T08:55"));
    const result = await sweepMorningBrief(last.deps);
    assert.ok("due" in result && result.due === true && result.sent === 1, "8시 55분 실행까지는 보낸다");
  });

  await rule("(다) 챙길 일이 0개면 대화에 아무것도 남기지 않고 알림도 없다", async () => {
    const made = await world({ a: { runs: [run("run-done", "매출 정리", "done", PLAIN_MORNING, ended(PLAIN_MORNING, 2))], inquiries: [lead("lead-1", PLAIN_MORNING, 1, "2026-12-21T03:00:00.000Z")], sites: [site("site-1", "달빛 공방", PLAIN_MORNING, 1.5, "published")] } }, PLAIN_MORNING);
    const result = await sweepMorningBrief(made.deps);
    assert.ok("due" in result && result.due === true);
    assert.equal(result.sent, 0); assert.equal(result.empty, 1);
    assert.equal((await made.messages("a")).length, 0, "대화에 말이 없다");
    assert.equal((await made.activity.list("a", 10)).length, 0, "알림이 없다");
    assert.deepEqual(made.pushed, []);
    assert.ok(!made.calls.includes("record:a"), "적기를 부르지 않는다");
  });

  await rule("(라) 하루에 한 번 — 동시에 두 번 · 5분 뒤 다시 돌아도 말 한 줄 · 알림 한 줄", async () => {
    for (const claim of ["real", "always"] as const) {
      const made = await world({ a: { inquiries: [lead("lead-1", PLAIN_MORNING, 0.5)] }, b: { sites: [site("site-b", "모퉁이 빵집", PLAIN_MORNING, 1.5)] } }, PLAIN_MORNING, { claim });
      const both = await Promise.all([sweepMorningBrief(made.deps), sweepMorningBrief(made.deps)]);
      assert.equal(both.reduce((sum, item) => sum + ("due" in item && item.due ? item.sent : 0), 0), 2, `${claim}: 두 계정에 한 번씩만 보냈다`);
      made.advance(5 * 60_000);
      const later = await sweepMorningBrief(made.deps);
      assert.ok("due" in later && later.due === true && later.sent === 0, `${claim}: 5분 뒤 실행은 다시 보내지 않는다`);
      for (const owner of ["a", "b"]) {
        const messages = await made.messages(owner);
        assert.equal(messages.length, 1, `${claim}: ${owner} 대화에 말 한 줄`);
        assert.equal((await made.activity.list(owner, 10)).length, 1, `${claim}: ${owner} 알림 한 줄`);
      }
      assert.equal(made.pushed.length, 2, `${claim}: 밀어 보내기도 계정마다 한 번`);
    }
    // 다음 날 아침에도 보낼 까닭이 있으면(확인을 기다리는 예약) 다시 한 번
    const made = await world({ a: { runs: [run("run-wait", "인스타 글 올리기", "waiting_human", PLAIN_MORNING)] } }, PLAIN_MORNING);
    await sweepMorningBrief(made.deps);
    made.advance(24 * HOUR);
    await sweepMorningBrief(made.deps);
    assert.equal((await made.messages("a")).length, 2, "날이 바뀌면 새 말 한 줄");
    assert.notEqual(briefMessageId("2026-12-22"), briefMessageId("2026-12-23"));
  });

  const FULL: Seed = {
    runs: [
      run("run-wait-1", "인스타 글 올리기", "waiting_approval", TAX_MORNING, { waitingUntil: new Date(TAX_MORNING.getTime() + 10 * HOUR).toISOString() }),
      run("run-wait-2", "네이버 예약 확인", "waiting_human", TAX_MORNING),
      run("run-fail-1", "거래처 메일 보내기", "failed", TAX_MORNING, ended(TAX_MORNING, 5)),
      run("run-fail-2", "주간 매출 정리", "expired", TAX_MORNING, ended(TAX_MORNING, 9)),
    ],
    inquiries: [lead("lead-1", TAX_MORNING, 3), lead("lead-2", TAX_MORNING, 1), lead("lead-3", TAX_MORNING, 4, "2027-05-23T01:00:00.000Z")],
    sites: [site("site-1", "달빛 공방", TAX_MORNING, 2.5), site("site-2", "달빛 공방 2호점", TAX_MORNING, null), site("site-3", "문 닫은 곳", TAX_MORNING, 1.5, "unpublished")],
  };
  const stored = (seed: Seed): Record<BriefItem["source"]["table"], Set<string>> => ({
    playbook_runs: new Set((seed.runs ?? []).map((item) => item.id)),
    landing_leads: new Set((seed.inquiries ?? []).map((item) => item.id)),
    landing_sites: new Set((seed.sites ?? []).map((item) => item.id)),
    tax_facts: new Set(TAX_FACTS.map((item) => item.id)),
  });

  await rule("(마) 줄마다 저장된 줄에서 온다 — 저장된 줄이 없으면 그 줄도 없다", () => {
    const rows = { runs: FULL.runs!, inquiries: FULL.inquiries!, sites: FULL.sites!, facts: TAX_FACTS };
    const items = buildBriefItems(rows, TAX_MORNING);
    const known = stored(FULL);
    assert.ok(items.length >= 7, `줄 ${items.length}개`);
    for (const item of items) {
      assert.ok(item.source.ids.length > 0, `${item.line} — 근거 줄 번호가 있다`);
      for (const id of item.source.ids) assert.ok(known[item.source.table].has(id), `${item.line} — ${item.source.table} 의 ${id} 가 저장돼 있다`);
    }
    // 처리한 문의 · 공개했거나 내린 홈페이지 · 끝난 실행은 줄이 되지 않는다
    const used = new Set(items.flatMap((item) => item.source.ids));
    for (const id of ["lead-3", "site-3"]) assert.ok(!used.has(id), `${id} 는 챙길 일이 아니다`);
    // 종류마다 그 줄을 빼면 그 줄만 사라진다
    assert.equal(buildBriefItems({ ...rows, runs: [] }, TAX_MORNING).filter((item) => item.source.table === "playbook_runs").length, 0);
    assert.equal(buildBriefItems({ ...rows, inquiries: [] }, TAX_MORNING).filter((item) => item.kind === "inquiry").length, 0);
    assert.equal(buildBriefItems({ ...rows, sites: [] }, TAX_MORNING).filter((item) => item.kind === "site").length, 0);
    assert.equal(buildBriefItems({ ...rows, facts: [] }, TAX_MORNING).filter((item) => item.kind === "tax").length, 0);
    assert.deepEqual(buildBriefItems({ runs: [], inquiries: [], sites: [], facts: [] }, TAX_MORNING), []);
    // 모르는 것은 말하지 않는다 — '처리 완료' 칸이 없는 문의(undefined) · 아직 도는 실행 · 기다림이 이미 끝난 실행 · 하루보다 오래된 실패
    const unknown = buildBriefItems({
      runs: [
        run("run-running", "도는 중", "running", TAX_MORNING),
        run("run-late", "기다림 끝남", "waiting_approval", TAX_MORNING, { waitingUntil: new Date(TAX_MORNING.getTime() - HOUR).toISOString() }),
        run("run-old", "오래된 실패", "failed", TAX_MORNING, ended(TAX_MORNING, 30)),
      ],
      inquiries: [leadUnknown("lead-x", TAX_MORNING, 2)], sites: [], facts: [],
    }, TAX_MORNING);
    assert.deepEqual(unknown, []);
    // 같은 예약은 가장 최근 실행 하나로 — 어제 실패했어도 그 뒤에 잘 끝났으면 줄이 없다
    const healed = buildBriefItems({ runs: [
      { ...run("run-a1", "매출 정리", "failed", TAX_MORNING, ended(TAX_MORNING, 20)), scheduleId: "schedule-a", startedAt: new Date(TAX_MORNING.getTime() - 21 * HOUR).toISOString() },
      { ...run("run-a2", "매출 정리", "done", TAX_MORNING, ended(TAX_MORNING, 2)), scheduleId: "schedule-a" },
    ], inquiries: [], sites: [], facts: [] }, TAX_MORNING);
    assert.deepEqual(healed, []);
  });

  await rule("(바) 많아야 5줄 · 급한 순서 · 제목은 '오늘 챙길 일 N가지'", async () => {
    assert.equal(BRIEF.maxLines, 5);
    assert.deepEqual([...BRIEF_ORDER], ["waiting", "tax", "inquiry", "failed", "site"]);
    const made = await world({ a: FULL }, TAX_MORNING);
    await sweepMorningBrief(made.deps);
    const [message] = await made.messages("a");
    assert.ok(message, "말이 남았다");
    const lines = numbered(message.text);
    assert.equal(lines.length, 5, message.text);
    assert.equal(message.text.split("\n")[0], "오늘 챙길 일 5가지");
    const brief = composeBrief(buildBriefItems({ runs: FULL.runs!, inquiries: FULL.inquiries!, sites: FULL.sites!, facts: TAX_FACTS }, TAX_MORNING))!;
    assert.deepEqual(brief.lines.map((item) => item.kind), ["waiting", "waiting", "tax", "inquiry", "failed"], "확인 기다림 → 세금 마감 → 문의 → 못 끝낸 예약 → 홈페이지");
    assert.deepEqual(lines, brief.lines.map((item, index) => `${index + 1}. ${item.line}`), "말의 줄 = 근거가 있는 줄");
    const order = brief.lines.map((item) => BRIEF_ORDER.indexOf(item.kind));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    // 한 가지면 번호 없이 한 줄
    const one = composeBrief(buildBriefItems({ runs: [], inquiries: [lead("lead-1", PLAIN_MORNING, 0)], sites: [], facts: [] }, PLAIN_MORNING))!;
    assert.equal(one.title, "오늘 챙길 일 1가지");
    assert.equal(numbered(one.text).length, 0);
    assert.equal(composeBrief([]), null);
  });

  await rule("(사) 알림 설정을 끈 계정은 건너뛴다 — 자료도 읽지 않는다", async () => {
    const made = await world({ off: { ...FULL, off: true }, on: { inquiries: [lead("lead-9", TAX_MORNING, 0.5)] } }, TAX_MORNING);
    const result = await sweepMorningBrief(made.deps);
    assert.ok("due" in result && result.due === true && result.sent === 1 && result.skipped === 1);
    assert.equal((await made.messages("off")).length, 0);
    assert.equal((await made.activity.list("off", 10)).length, 0);
    assert.deepEqual(sourceReads(made.calls).filter((call) => call.endsWith(":off")), [], "끈 계정의 자료는 읽지 않는다");
    assert.ok(!made.calls.includes("claim:off"), "끈 계정은 맡지도 않는다");
    assert.equal((await made.messages("on")).length, 1);
  });

  await rule("(아) 손님 글 규칙 — 금지 말 · 영문 식별자 · 안쪽 상태 말 없음 · 다음 말 칩은 칩 거르기를 그대로 지난다", async () => {
    const made = await world({ a: FULL }, TAX_MORNING);
    await sweepMorningBrief(made.deps);
    const [message] = await made.messages("a");
    const [notice] = await made.activity.list("a", 10);
    for (const text of [message.text, notice.title, notice.line, ...(message.next ?? [])]) {
      assert.equal(hasBanned(text), false, `금지 말: ${text}`);
      assert.equal(hasIdentifier(text), false, `영문 식별자: ${text}`);
      assert.equal(hasInternalState(text), false, `안쪽 상태 말: ${text}`);
      assert.ok(!/[A-Za-z]{3,}/.test(text), `영문 낱말: ${text}`);
    }
    assert.equal(customerText(message.text, { now: TAX_MORNING }), message.text, "손님 글 다듬기를 지나도 그대로");
    const next = message.next ?? [];
    assert.ok(next.length >= 1 && next.length <= NEXT_SAY.max, `칩 ${next.length}개`);
    assert.deepEqual(cleanNextSays(next, { message: "" }), { kept: next, dropped: [] }, "칩 거르기에 걸리는 칩이 없다");
    // 칩은 보이는 줄의 것만 · 급한 순서
    const brief = composeBrief(buildBriefItems({ runs: FULL.runs!, inquiries: FULL.inquiries!, sites: FULL.sites!, facts: TAX_FACTS }, TAX_MORNING))!;
    const says = [...new Set(brief.lines.map((item) => item.say))];
    assert.deepEqual(next, says.slice(0, NEXT_SAY.max));
    // 줄 종류마다 칩 하나 — 다섯 종류 모두 거르기를 지난다(한 번에 max 개씩)
    const all = [...new Set(buildBriefItems({ runs: FULL.runs!, inquiries: FULL.inquiries!, sites: FULL.sites!, facts: TAX_FACTS }, TAX_MORNING).map((item) => item.say))];
    assert.equal(all.length, BRIEF_ORDER.length, "종류마다 다른 칩");
    for (let index = 0; index < all.length; index += NEXT_SAY.max) assert.deepEqual(cleanNextSays(all.slice(index, index + NEXT_SAY.max), { message: "" }).dropped, []);
  });

  await rule("(자) 저장한 사업이 없는 계정은 건너뛴다", async () => {
    const made = await world({ none: { ...FULL, businesses: 0 }, two: { inquiries: [lead("lead-2", TAX_MORNING, 0.5)], businesses: 2 } }, TAX_MORNING);
    const result = await sweepMorningBrief(made.deps);
    assert.ok("due" in result && result.due === true && result.sent === 1 && result.skipped === 1);
    assert.deepEqual(sourceReads(made.calls).filter((call) => call.endsWith(":none")), []);
    assert.equal((await made.activity.list("none", 10)).length, 0);
    // 사업이 여럿이면 지금 쓰는 사업의 대화에
    assert.equal((await made.messages("two", 1)).length, 1);
    assert.equal((await made.messages("two", 2)).length, 0);
  });

  await rule("(차) 세금 줄은 확인된 세금 사실 표의 마감만, 7일 안일 때만 — 날짜는 표의 계산과 같다", () => {
    assert.equal(BRIEF.taxDays, Math.max(...BRIEF_DUE.taxDaysLeft), "세금 줄이 살아 있는 기간 = 날짜 표의 가장 이른 날");
    assert.equal(BRIEF.taxDays, 7);
    const row = TAX_FACTS.find((item) => item.deadlines?.length);
    assert.ok(row, "표에 마감이 있는 줄이 있다");
    const rows = { runs: [], inquiries: [], sites: [], facts: TAX_FACTS };
    const taxOn = (time: string) => buildBriefItems(rows, kst(time)).filter((item) => item.kind === "tax");
    const due = taxOn("2027-05-26T08:00");
    assert.equal(due.length, 1);
    const first = nextDeadline(row!.deadlines![0], TAX_MORNING);
    assert.ok(due[0].line.includes(first.label) && due[0].line.includes(deadlineText(first.date)), due[0].line);
    assert.ok(due[0].line.includes("5일 남았어요"), due[0].line);
    assert.deepEqual(due[0].source, { table: "tax_facts", ids: [row!.id] });
    assert.equal(taxOn("2027-05-23T08:00").length, 0, "8일 전에는 없다");
    assert.equal(taxOn("2027-05-24T08:00").length, 1, "7일 전부터");
    assert.ok(taxOn("2027-05-31T08:00")[0].line.includes("오늘이 마지막 날"), "마감 날");
    assert.equal(taxOn("2027-06-01T08:00").filter((item) => item.line.includes(first.label)).length, 0, "지난 마감은 말하지 않는다");
    assert.equal(taxOn("2026-12-22T08:00").length, 0, "마감이 멀면 없다");
    // 표에 없는 세금 말은 어느 줄에도 없다 — 줄의 세금 이름은 표의 마감 이름뿐
    const labels = TAX_FACTS.flatMap((item) => item.deadlines ?? []).map((item) => item.label);
    for (const time of ["2027-01-20T08:00", "2027-07-20T08:00", "2027-05-26T08:00", "2027-06-25T08:00"]) for (const item of taxOn(time)) assert.ok(labels.some((label) => item.line.includes(label)), item.line);
  });

  await rule("(카) AI 를 부르지 않는다 · 알림 글은 까닭 표 한 곳 · 메일은 조용한 시간 규칙을 따른다", async () => {
    for (const file of readdirSync(join(ROOT, "lib/brief")).filter((name) => name.endsWith(".ts"))) {
      const source = read(`lib/brief/${file}`);
      assert.ok(!/from "\.\.\/(llm|openai)\b|from "\.\.\/talk\/(engine|server|prompt|tools)"|streamToolTurn|runTalkTurn|talkModel/.test(source), `lib/brief/${file} 는 AI 호출 모듈을 들이지 않는다`);
    }
    const text = ACTIVITY_REASON_TEXT.morning_brief;
    assert.ok(text, "까닭 표에 아침 챙김 줄");
    assert.equal(ACTIVITY_TEXT[text.kind].owned, false, "저장 종류는 표 제약 안의 칸");
    const made = await world({ a: { inquiries: [lead("lead-1", PLAIN_MORNING, 0.5)] } }, PLAIN_MORNING);
    await sweepMorningBrief(made.deps);
    const [row] = await made.activity.list("a", 10);
    assert.equal(row.title, text.title);
    assert.equal(row.line, text.line.replace("{name}", "‘오늘 챙길 일 1가지’"));
    assert.equal(row.route, "route-a");
    assert.equal(row.mailState, "pending");
    assert.equal(row.mailAfter, PLAIN_MORNING.toISOString(), "아침 8시는 조용한 시간이 아니라 바로");
    assert.deepEqual(made.pushed, [`a:${text.title}`]);
  });

  await rule("(파) 같은 줄을 매일 되풀이하지 않는다 — 자료가 그대로인 30일 · 까닭 없는 날에는 적기 · 알림 · 메일 0번 · 까닭 있는 날에는 살아 있는 줄을 모두", async () => {
    assert.deepEqual(BRIEF_DUE, { taxDaysLeft: [7, 3, 1, 0], inquiryDays: [3, 7], siteDays: [1, 3, 7] }, "날짜 표는 한 곳");
    /** 자료를 하나도 바꾸지 않고 days 일 동안 아침마다(8시대의 서로 다른 분에) 한 번씩 돌린다 → 계정마다 말이 남은 날 */
    const everyMorning = async (seed: Record<string, Seed>, start: Date, days = 30) => {
      const made = await world(seed, start);
      const owners = Object.keys(seed);
      const sentOn: Record<string, number[]> = Object.fromEntries(owners.map((owner) => [owner, []]));
      for (let day = 0; day < days; day++) {
        made.setNow(new Date(start.getTime() + day * 24 * HOUR + ((day * 17) % 55) * 60_000));
        const callsBefore = made.calls.length;
        const before: Record<string, number> = {};
        for (const owner of owners) before[owner] = (await made.activity.list(owner, 1000)).length;
        const result = await sweepMorningBrief(made.deps);
        assert.ok("due" in result && result.due === true, `${day}일: 8시대 실행`);
        const today = made.calls.slice(callsBefore);
        for (const owner of owners) {
          const added = (await made.activity.list(owner, 1000)).length - before[owner];
          assert.ok(added === 0 || added === 1, `${owner} ${day}일: 알림 ${added}줄`);
          if (added) sentOn[owner].push(day);
          else assert.ok(!today.includes(`record:${owner}`), `${owner} ${day}일: 까닭 없는 날에는 적기를 부르지 않는다`);
        }
      }
      const mail = await made.activity.pendingMail(new Date(start.getTime() + 400 * 24 * HOUR), 1000);
      for (const owner of owners) {
        const count = sentOn[owner].length;
        assert.equal((await made.messages(owner)).length, count, `${owner}: 말 수 = 보낸 날 수`);
        assert.equal(made.calls.filter((call) => call === `record:${owner}`).length, count, `${owner}: 적기 수 = 보낸 날 수`);
        assert.equal(mail.filter((row) => row.ownerHash === owner).length, count, `${owner}: 메일 수 = 보낸 날 수`);
        assert.equal(made.pushed.filter((line) => line.startsWith(`${owner}:`)).length, count, `${owner}: 밀어 보내기 수 = 보낸 날 수`);
      }
      return { made, sentOn };
    };
    const START = kst("2026-09-01T08:00"); // 세금 마감이 먼 때
    const { made, sentOn } = await everyMorning({
      siteOnly: { sites: [site("site-1", "달빛 공방", START, 0.25)] },
      siteUnknown: { sites: [site("site-u", "모퉁이 빵집", START, null)] },
      leadOnly: { inquiries: [lead("lead-1", START, 0.1)] },
      waiting: { runs: [run("run-w", "인스타 글 올리기", "waiting_human", START)] },
      both: { inquiries: [lead("lead-b", START, 0.1)], sites: [site("site-b", "별빛 서점", START, 2.5)] },
      nothing: {},
    }, START);
    assert.ok(sentOn.siteOnly.length <= 3, `초안 홈페이지만: ${sentOn.siteOnly.length}번`);
    assert.deepEqual(sentOn.siteOnly, [1, 3, 7], "초안 홈페이지 — 고친 뒤 1 · 3 · 7일째");
    assert.deepEqual(sentOn.siteUnknown, [], "고친 시각을 모르는 초안 홈페이지는 까닭이 되지 않는다");
    assert.ok(sentOn.leadOnly.length <= 3, `처리 전 문의 하나만: ${sentOn.leadOnly.length}번`);
    assert.deepEqual(sentOn.leadOnly, [0, 3, 7], "처리 전 문의 — 온 날 · 3일 · 7일째");
    assert.equal(sentOn.waiting.length, 30, "확인을 기다리는 예약은 날마다 까닭이 된다");
    assert.deepEqual(sentOn.nothing, []);
    // 까닭이 있는 날의 말에는 까닭이 아닌 살아 있는 줄도 실린다 — 0일: 문의가 까닭 · 홈페이지는 따라 실림, 1일: 홈페이지(고친 뒤 3일째)가 까닭 · 문의는 따라 실림
    assert.deepEqual(sentOn.both, [0, 1, 3, 5, 7]);
    for (const message of (await made.messages("both")).slice(0, 2)) {
      assert.equal(message.text.split("\n")[0], "오늘 챙길 일 2가지");
      assert.ok(/홈페이지 문의가 1건/.test(message.text) && /‘별빛 서점’ 홈페이지/.test(message.text), message.text);
    }
    // 까닭 없는 날의 결과 — 챙길 일 없음(empty)과 따로 센다(quiet)
    const quietDay = await world({ a: { sites: [site("site-q", "달빛 공방", START, 2.5)] } }, START);
    const quiet = await sweepMorningBrief(quietDay.deps);
    assert.ok("due" in quiet && quiet.due === true && quiet.quiet === 1 && quiet.sent === 0 && quiet.empty === 0, JSON.stringify(quiet));
    assert.ok(!quietDay.calls.includes("record:a") && (await quietDay.activity.list("a", 10)).length === 0);
    // 줄에 '오늘 보낼 까닭인가'가 붙어 있다
    const items = buildBriefItems({ runs: [], inquiries: [lead("lead-b", START, 0.1)], sites: [site("site-b", "별빛 서점", START, 2.5)], facts: [] }, START);
    assert.deepEqual(items.map((item) => [item.kind, item.due]), [["inquiry", true], ["site", false]]);
    // 문의 — 8시 뒤에 온 문의는 그날이 아니라 다음 날 아침의 '새 문의'(한 번만 센다) · 새 문의가 하나라도 있으면 까닭
    const afterEight = { runs: [], inquiries: [{ id: "lead-late", createdAt: kst("2026-09-01T08:20").toISOString(), handledAt: null }], sites: [], facts: [] };
    assert.deepEqual([kst("2026-09-01T08:40"), kst("2026-09-02T08:05"), kst("2026-09-03T08:50")].map((at) => buildBriefItems(afterEight, at)[0].due), [false, true, false]);
    assert.equal(buildBriefItems({ runs: [], inquiries: [lead("lead-old", START, 5.5), lead("lead-new", START, 0.5)], sites: [], facts: [] }, START)[0].due, true, "오래된 문의 사이에 새 문의");
    assert.equal(buildBriefItems({ runs: [], inquiries: [lead("lead-old", START, 5.5), lead("lead-mid", START, 1.5)], sites: [], facts: [] }, START)[0].due, false, "새 문의도 없고 3 · 7일째도 아니다");
    // 세금 — 사업만 저장한 계정: 마감 7 · 3 · 1 · 0일 전 아침에만(2027-05-31 마감 → 5/24 · 5/28 · 5/30 · 5/31)
    const tax = await everyMorning({ plain: {} }, kst("2027-05-20T08:00"), 17);
    assert.deepEqual(tax.sentOn.plain, [4, 8, 10, 11]);
  });

  await rule("(하) 세금 줄은 표의 칸(brief)이 있는 마감만 · 조건 말로 시작 · 같은 표 줄의 나머지 마감은 예외 문장으로 모두 붙는다 · 예외 마감 혼자서는 줄도 까닭도 아니다", () => {
    const deadlines = TAX_FACTS.flatMap((row) => row.deadlines ?? []);
    const general = deadlines.filter((item) => item.brief), limited = deadlines.filter((item) => !item.brief);
    assert.ok(general.length >= 1, "싣는 마감이 표에 있다");
    assert.ok(limited.some((item) => item.label.includes("성실신고확인")), "성실신고확인 대상 마감에는 칸이 없다(일부에게만 해당)");
    for (const item of general) assert.ok(/면$/.test(item.brief!) && item.brief === item.brief!.trim(), `${item.label}: 조건 말 '${item.brief}'`);
    const DAYS = 24 * HOUR, KST_MS = 9 * HOUR;
    const leftOf = (date: Date, at: Date) => { const local = new Date(at.getTime() + KST_MS); return Math.round((date.getTime() - Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())) / DAYS); };
    /** 표에서 그대로 만든 줄 — 본 마감(조건 말 · 이름 · 날짜) → 남은 날 수 → 같은 표 줄의 나머지 마감(이름 · 날짜) */
    const expected = (facts: typeof TAX_FACTS, at: Date) => facts.flatMap((row) => (row.deadlines ?? []).filter((one) => one.brief).flatMap((one) => {
      const next = nextDeadline(one, at), left = leftOf(next.date, at);
      if (left < 0 || left > BRIEF.taxDays) return [];
      const others = row.deadlines!.filter((other) => other !== one && !other.brief).map((other) => ` ${withEunNeun(other.label)} ${deadlineText(nextDeadline(other, at).date)}까지예요.`).join("");
      return [`${one.brief}, ${withIGa(one.label)} ${deadlineText(next.date)}이에요. ${left === 0 ? "오늘이 마지막 날이에요." : `${left}일 남았어요.`}${others}`];
    }));
    const taxLines = (facts: typeof TAX_FACTS, at: Date) => buildBriefItems({ runs: [], inquiries: [], sites: [], facts }, at).filter((item) => item.kind === "tax").map((item) => item.line);
    const yearStart = kst("2027-01-01T08:00").getTime();
    let seen = 0;
    for (let day = 0; day < 366; day++) {
      const at = new Date(yearStart + day * DAYS);
      const lines = taxLines(TAX_FACTS, at);
      assert.deepEqual(lines, expected(TAX_FACTS, at), `${day}일째`);
      seen += lines.length;
      for (const line of lines) assert.ok(/^[^,]+면, .+이에요\. (\d+일 남았어요|오늘이 마지막 날이에요)\.( .+까지예요\.)*$/.test(line), `꼴: ${line}`);
    }
    assert.equal(seen, 8 * general.length, "마감마다 7일 전부터 마감 날까지 여드레 — 예외 마감 때(6월 말)에는 따로 줄이 없다");
    // 같은 표 줄의 나머지 마감이 모두 들어 있다(이름 + 표 계산과 같은 날짜)
    const [line] = taxLines(TAX_FACTS, TAX_MORNING);
    const row = TAX_FACTS.find((item) => item.deadlines?.some((one) => one.brief))!;
    const rest = row.deadlines!.filter((one) => !one.brief);
    assert.ok(rest.length >= 1, "표 줄에 예외 마감이 있다");
    for (const other of rest) assert.ok(line.includes(`${withEunNeun(other.label)} ${deadlineText(nextDeadline(other, TAX_MORNING).date)}까지예요.`), `${other.label} 이 빠졌다: ${line}`);
    assert.ok(line.indexOf("5일 남았어요.") < line.indexOf(rest[0].label), "남은 날 수는 본 마감 바로 뒤, 예외는 그다음 문장");
    // 낱말 맞추기가 아니라 표에서 온다 — 예외 마감을 하나 더 넣은 가짜 표 줄로도 성립한다
    const fake = [{ ...row, id: "fake-row", deadlines: [{ label: "가짜 신고 마감", month: 9, day: 15, brief: "가짜 조건이면" }, { label: "가짜 예외 하나", month: 10, day: 15 }, { label: "가짜 예외 둘", month: 11, day: 16 }] }];
    const fakeAt = kst("2027-09-10T08:00");
    const [fakeLine] = taxLines(fake, fakeAt);
    assert.deepEqual([fakeLine], expected(fake, fakeAt));
    for (const other of fake[0].deadlines.slice(1)) assert.ok(fakeLine.includes(other.label) && fakeLine.includes(deadlineText(nextDeadline(other, fakeAt).date)), `${other.label}: ${fakeLine}`);
    assert.ok(fakeLine.startsWith("가짜 조건이면, 가짜 신고 마감이 "), fakeLine);
    for (const time of ["2027-10-12T08:00", "2027-10-15T08:00", "2027-11-14T08:00", "2027-11-16T08:00"]) assert.deepEqual(taxLines(fake, kst(time)), [], `${time}: 예외 마감 혼자서는 줄이 아니다`);
    // 칸이 없는 마감만 남기면 한 해 어느 날에도 줄이 없다(까닭도 없다)
    const onlyLimited = TAX_FACTS.filter((item) => item.deadlines?.length).map((item) => ({ ...item, deadlines: item.deadlines!.filter((one) => !one.brief) }));
    for (let day = 0; day < 366; day++) assert.deepEqual(buildBriefItems({ runs: [], inquiries: [], sites: [], facts: onlyLimited }, new Date(yearStart + day * DAYS)), []);
    // 보낼 까닭은 본 마감 7 · 3 · 1 · 0일 전에만(그 사이 날에는 살아 있는 줄일 뿐)
    const dueOn = (time: string) => buildBriefItems({ runs: [], inquiries: [], sites: [], facts: TAX_FACTS }, kst(time)).filter((item) => item.kind === "tax").map((item) => item.due);
    assert.deepEqual(["24", "25", "26", "27", "28", "29", "30", "31"].map((date) => dueOn(`2027-05-${date}T08:00`)), [[true], [false], [false], [false], [true], [false], [true], [true]]);
    assert.deepEqual(["23", "27", "29", "30"].map((date) => dueOn(`2027-06-${date}T08:00`)), [[], [], [], []], "예외 마감(6/30) 앞에서는 까닭이 없다");
  });

  await rule("(거) 알림 글이 말하는 곳 = 눌렀을 때 가는 곳 — 아침 챙김 알림은 그 말이 적힌 대화로(앱 안 알림 줄 · 밀어 보내기 · 메일)", async () => {
    assert.equal(ACTIVITY_HREF, TALK_PATH, "알림의 기본 가는 곳은 대화 화면");
    assert.ok(ACTIVITY_REASON_TEXT.morning_brief.line.includes("대화"), "글이 대화를 가리킨다");
    // 사업이 둘이고 지금 쓰는 사업이 둘째 — 말은 둘째 사업의 대화에 남고, 알림도 그 대화로 간다
    const made = await world({ a: { inquiries: [lead("lead-1", PLAIN_MORNING, 0.5)], businesses: 2, active: 2 } }, PLAIN_MORNING);
    await sweepMorningBrief(made.deps);
    assert.equal((await made.messages("a", 2)).length, 1, "말은 지금 쓰는 사업의 대화에");
    assert.equal((await made.messages("a", 1)).length, 0);
    const [row] = await made.activity.list("a", 10);
    assert.equal(row.href, talkHref("plan-a-2"), "앱 안 알림 줄의 주소 = 그 사업의 대화 주소");
    const url = new URL(row.href, SITE_ORIGIN);
    assert.equal(url.pathname, TALK_PATH);
    assert.equal(url.searchParams.get("planId"), "plan-a-2");
    // 앱 안 알림 줄(프로필 '한 일' 카드)은 그 줄의 주소 그대로
    assert.equal(profileDoneItems([row])[0].href, row.href);
    // 가는 곳을 정하는 곳은 한 곳 — 메모리 · DB 저장소가 같은 함수로 주소를 적는다
    const noticeSource = read("lib/schedule/notices.ts");
    assert.equal((noticeSource.match(/href: activityHref\(input\.planId\)/g) ?? []).length, 2, "두 저장소 모두 activityHref");
    assert.ok(!/href: ACTIVITY_HREF/.test(noticeSource), "저장소가 주소를 따로 적지 않는다");
    // 밀어 보내기는 그 줄의 주소 그대로 — 주소 다듬기를 지나도 사업이 남는다
    assert.deepEqual(made.pushedHref, [row.href]);
    assert.equal(pushPath(row.href), row.href);
    assert.ok(/deeplink: row\.href/.test(read("lib/push/server.ts")), "밀어 보내기는 알림 줄의 주소를 쓴다");
    // 메일의 [확인하기]도 같은 대화
    assert.ok(buildActivityMail(row, "from@example.com", "to@example.com").text.includes(`확인하기: ${SITE_ORIGIN}${row.href}`));
    // 다른 알림(예약 결과 등)은 그대로 — 사업을 주지 않으면 대화 화면
    const other = await memoryActivityStore().add({ ownerHash: "x", kind: "schedule_done", runId: "run-1", route: null, name: "매출 정리", mail: false, now: PLAIN_MORNING.getTime() });
    assert.equal(other!.href, ACTIVITY_HREF);
  });

  await rule("(타) 5분 실행에 한 걸음으로 붙고, 꺼져 있으면 결과 줄에 칸이 생기지 않는다", () => {
    const source = read("lib/plan-builder/section-service.ts");
    assert.equal((source.match(/step\("morning_brief"/g) ?? []).length, 1, "걸음 하나");
    assert.ok(/briefShows\(brief\)\) Object\.assign\(result, \{ morningBrief: brief \}\)/.test(source), "결과 줄 칸은 보일 때만");
    assert.equal(briefShows({ off: true }), false, "꺼짐 — 칸 없음");
    assert.equal(briefShows({ due: false }), false, "때가 아님 — 칸 없음");
    assert.equal(briefShows({ due: true, page: 0, accounts: 0, sent: 0, empty: 0, quiet: 0, skipped: 0, failed: 0 }), true);
    assert.equal(briefShows({ error: "MORNING_BRIEF_FAILED" }), true, "실패는 보인다");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nrule-morning-brief: all passed");
}

main().catch((error) => { console.error(error); process.exit(1); });
