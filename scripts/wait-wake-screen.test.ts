import assert from "node:assert/strict";
import { ko } from "../lib/i18n/messages/ko";
import { readFileSync } from "node:fs";

/*
 * 규칙 시험 — 기다림 화면 · 알림 줄 · 끝난 기다림 청소(실제 AI 없음 · 메모리 저장).
 *   ① 문: TALK_WAIT_ENABLED 가 꺼져 있으면 화면 · API 가 없다(404 — 로그인했어도). 켜져 있으면 로그인한 모든 계정(운영자만이 아님). 로그인 전 401
 *   ② 목록 한 줄 = 무엇을 · 언제까지 · 몇 번 확인했나 · 상태(표의 statuses · 막힌 까닭은 blockReasons) + 열린 것만 [그만두기]. 열린 것이 먼저
 *   ③ 그만두기는 손님 자기 것 · 열린 것만(남의 번호 · 끝난 것 · 없는 번호는 not_found) — 대화 도구의 그만두기와 같은 상태 기계 길
 *   ④ 알림 줄은 최신부터 · 기기 알림 · 메일이 여는 곳 = 기다림 화면
 *   ⑤ 자리: 프로필의 '예약한 작업' 칸 — 그 칸은 다른 작업이 고치는 중이라 따로 화면을 두고 링크 한 줄만(문이 켜졌을 때만)
 *   ⑥ 청소: 끝난 기다림 줄은 끝난 때부터 보관 기간 뒤 지운다(보관 기간 표 한 줄 · 알림 줄은 외래키로 함께). 지우는 문(RETENTION_PURGE_ENABLED)은 그대로 꺼져 있다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

(async () => {
  const { WAIT_TABLE } = await import("../lib/rules/wait-wake");
  const { waitScreenGate, waitScreen, stopWaitById, WAIT_SCREEN_HREF } = await import("../lib/wait/screen");
  const { memoryWaitStore } = await import("../lib/wait/store");
  const { createWait } = await import("../lib/wait/service");
  const { sweepWaits } = await import("../lib/wait/sweep");
  const { waitLimits } = await import("../lib/wait/config");
  const { RETENTION_RULES, RETENTION_DAYS, RETENTION_PURGE_ENV } = await import("../lib/retention/rules");
  const { runRetentionPurgeNow } = await import("../lib/retention/purge");

  const ON = { TALK_WAIT_ENABLED: "1" };
  const who = { userId: "u-1", email: "someone@example.com", ownerHash: "owner-1" };

  // ① 문
  assert.equal(waitScreenGate(who, {}).ok, false);
  assert.equal((waitScreenGate(who, {}) as { status: number }).status, 404, "꺼져 있으면 로그인했어도 없는 화면");
  assert.equal((waitScreenGate(null, {}) as { status: number }).status, 404, "꺼져 있으면 로그인 전에도 404(문이 있는지 알리지 않는다)");
  assert.equal((waitScreenGate(null, ON) as { status: number }).status, 401);
  assert.equal(waitScreenGate(who, ON).ok, true, "켜져 있으면 로그인한 모든 계정(운영자만이 아님)");

  // ② 목록
  let t = Date.parse("2026-12-10T00:00:00Z");
  const store = memoryWaitStore();
  const limits = waitLimits(ON);
  const svc = { env: ON, now: () => new Date(t), store, limits, countStart: async () => true, probes: { page: async () => ({ state: "blocked" as const, reason: "site_blocked" as const }) }, record: async () => true };
  const example = (kind: string, mail = false) => WAIT_TABLE.examples.map((item) => item.draft as { kind?: string; check?: Record<string, unknown> }).find((item) => item.kind === kind && Boolean(item.check?.mail) === mail)!;
  const page = await createWait(svc, { ownerHash: "owner-1", planId: null, route: null }, example("condition"));
  const reply = await createWait(svc, { ownerHash: "owner-1", planId: null, route: null }, example("reply"));
  const other = await createWait(svc, { ownerHash: "owner-2", planId: null, route: null }, example("condition"));
  assert.ok(page.ok && reply.ok && other.ok);
  await sweepWaits(svc); // 화면 기다림 둘이 막힘(사이트가 막음)
  t += 60_000;
  const stopped = await stopWaitById(svc, "owner-1", reply.wait.id);
  assert.ok(stopped.ok && stopped.wait.status === "cancelled");

  const screen = await waitScreen(store, "owner-1", new Date(t));
  assert.deepEqual(screen.waits.map((row) => row.id), [page.wait.id, reply.wait.id], "열린 것이 먼저 · 남의 것 없음");
  const [first, second] = screen.waits;
  assert.equal(first.name, page.wait.name);
  assert.ok(first.what.includes(WAIT_TABLE.kinds[0].label) && first.what.includes("example.com"), "무엇을 = 종류 + 사이트(호스트만)");
  assert.match(first.until, /^\d{1,2}월 \d{1,2}일까지$/, "언제까지");
  assert.equal(first.checks, `${page.wait.maxChecks}번 가운데 1번 확인`, "몇 번 확인했나");
  assert.equal(first.state, `${WAIT_TABLE.statuses.blocked} — ${WAIT_TABLE.blockReasons.site_blocked.line}`, "상태 = 표의 말 + 막힌 까닭");
  assert.equal(first.open, true);
  assert.equal(second.open, false, "그만둔 것은 [그만두기]가 없다");
  assert.equal(second.state, WAIT_TABLE.statuses.cancelled);
  assert.match(second.checks, /^답 \d+\/\d+곳$/, "답 기다림은 받은 답 수");
  assert.ok(!JSON.stringify(screen).includes("https://"), "목록에 전체 주소는 내보내지 않는다(호스트만)");
  // ④ 알림 줄 · 여는 곳
  assert.ok(screen.notices.length >= 1 && screen.notices.every((row) => row.title && row.line && row.at));
  assert.ok(screen.notices.every((row, i, all) => i === 0 || all[i - 1].at >= row.at), "알림은 최신부터");
  const raw = await store.notices("owner-1", 5);
  assert.ok(raw.length && raw.every((row) => row.href === WAIT_SCREEN_HREF), "기기 알림 · 메일이 여는 곳 = 기다림 화면");
  assert.equal(WAIT_SCREEN_HREF, "/plan/talk/waits");

  // ③ 그만두기
  for (const [why, owner, id] of [["남의 기다림", "owner-1", other.wait.id], ["끝난 기다림", "owner-1", reply.wait.id], ["없는 번호", "owner-1", "nope"], ["빈 번호", "owner-1", ""]] as const) {
    const out = await stopWaitById(svc, owner, id);
    assert.ok(!out.ok && out.why === "not_found", why);
  }
  assert.equal((await store.get(other.wait.id))!.status, "blocked", "남의 것은 그대로");

  // ⑤ 자리 · 화면 · API 문
  const api = strip(read("app/api/talk/waits/route.ts"));
  assert.match(api, /waitScreenGate\(await talkIdentity\(\)\)/, "API 문 = 기다림 문 + 로그인");
  assert.match(api, /export async function GET/); assert.match(api, /export async function POST/);
  assert.match(api, /body\.op === "stop"/, "POST 는 그만두기 하나");
  assert.ok(!/anthropic|llm|startAgentRun|countDailyStart/.test(api), "화면은 AI · 맡긴 일 · 하루 장부를 쓰지 않는다");
  const pageCode = strip(read("app/plan/talk/waits/page.tsx"));
  assert.match(pageCode, /if \(!waitEnabled\(\)\) notFound\(\)/, "문이 꺼져 있으면 없는 화면");
  assert.match(pageCode, /<TalkLogin \/>/, "로그인 전이면 로그인 안내");
  const profilePage = strip(read("app/plan/talk/profile/page.tsx"));
  assert.match(profilePage, /waitsHref=\{waitEnabled\(\) \? WAIT_SCREEN_HREF : null\}/, "프로필 링크는 문이 켜졌을 때만");
  const profile = strip(read("app/plan/talk/profile/TalkProfile.tsx"));
  assert.match(profile, /tab === "scheduled" && waitsHref/, "예약한 작업 칸에 링크 한 줄");
  const view = strip(read("app/plan/talk/waits/TalkWaits.tsx"));
  assert.match(view, /row\.open &&/, "[그만두기]는 열린 줄만");
  // 단추 글은 번역 표에서 읽는다(lib/i18n/messages/ko.ts) — 화면에 한국어를 직접 적지 않는다
  assert.match(view, /tr\("waits\.stop"\)/, "[그만두기] 단추 글은 번역 표에서");
  assert.equal(ko["waits.stop"], "중단");
  // 비었을 때(2026-12-29) — 안내 두 문장 대신 공통 빈 화면: 한 줄 + 대화로 가는 단추 하나
  assert.match(view, /!waits\.length && <div className=\{tabs\.done\} data-talk-waits-empty=""><p className=\{tabs\.doneTitle\}>\{EMPTY\}<\/p><Link href="\/plan\/talk" className=\{tabs\.doneButton\}>/, "비었을 때 = 한 줄 + 대화로 가는 단추 하나");
  assert.doesNotMatch(ko["waits.empty"], /[.!?]/, "빈 화면은 한 줄");

  // ⑥ 청소
  const rule = RETENTION_RULES.find((item) => item.table === "talk_waits");
  assert.ok(rule, "보관 기간 표에 끝난 기다림 한 줄");
  assert.equal(rule!.column, "ended_at"); assert.equal(rule!.whereNotNull, "ended_at", "끝난 줄만(열린 기다림은 지우지 않는다)");
  assert.equal(rule!.days, RETENTION_DAYS.inactive, "끝난 백그라운드 작업과 같은 날 수");
  assert.ok(!rule!.optional, "표는 이 가지의 마이그레이션에 있다");
  assert.match(rule!.basis, /^구현\((앱 코드|대입)\): /);
  assert.ok(!RETENTION_RULES.some((item) => item.table === "talk_wait_notices"), "알림 줄은 외래키 cascade 로 함께(따로 줄을 두지 않는다)");
  assert.match(read("supabase/migrations/20261206023911_talk_waits.sql"), /references public\.talk_waits \(id\) on delete cascade/);
  const saved = process.env[RETENTION_PURGE_ENV];
  delete process.env[RETENTION_PURGE_ENV];
  assert.deepEqual(await runRetentionPurgeNow(new Date("2026-12-10T19:01:00Z"), { force: true }), { off: true }, "지우는 문은 그대로 꺼져 있다");
  if (saved !== undefined) process.env[RETENTION_PURGE_ENV] = saved;

  console.log(`wait-wake-screen: 문 5 · 목록 · 그만두기 4갈래 · 알림 여는 곳 · 자리 · 청소 한 줄(${rule!.days}일) 통과`);
})().catch((error) => { console.error(error); process.exit(1); });
