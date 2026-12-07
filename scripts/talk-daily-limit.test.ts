import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

/*
 * 대화 하루 한도(TALK_DAILY_LIMIT_ENABLED · 기본 꺼짐) — 참고 앱처럼 '하루 한도 · 매일 새벽 4시에 다시 참 · 다 쓰면 띠 · 사용량은 %와 다시 차는 때'.
 * 근거(저장소 밖 명세): 05 §2 L082 실측(사장님 기기 설정 화면 — 하루 한도를 %로 · 매일 새벽 4시 초기화) · 앱 코드 다 썼을 때 문구('오늘 … 다 썼어요. {때}에 다시 채워져요.') ·
 *   10 §2-7-1 실측 사용량 카드(별도 화면 없음 — 설정 맨 위 카드: 제목 + 'n% 사용' + 안내 + 막대 8) · 23 앱 코드 값(다 썼을 때 막힘 문구 + 제안 단추).
 * 하루 한도 숫자는 참고 앱 서버 값이라 앱 코드에 없다 → 우리 기존 하루 말 수 설정(TALK_DAILY_TURN_LIMIT · TALK_CUSTOMER_DAILY_TURNS)을 그대로 한도로 쓴다.
 * 결제 · 충전 · 쿠폰 · 요금제는 여기서 다루지 않는다(사장님 결정 전 — #637).
 * 일반 규칙(사례 하나가 아니라 모든 값에):
 *   1) 스위치    환경값이 없으면 꺼짐 — 꺼져 있으면 지금 하루 말 수 그대로, DB 준비 확인도 켰을 때만 본다
 *   2) 창        어느 시각이든 그 시각이 든 창은 한국 시각 resetHour(기본 4)시에 시작해 꼭 24시간 · 다시 차는 때는 언제나 앞으로의 시각
 *   3) 계량      한도 N 이면 동시에 몰려도 꼭 N 번만 받는다 · 거절에는 다시 차는 때까지의 초 · 끊긴 차례는 돌려주되 0 아래로 내려가지 않는다 · 창이 바뀌면 다시 찬다
 *   4) 저장소    표 · 함수가 없거나 읽지 못하면 계량기는 null — 부르는 쪽이 지금 하루 말 수로 이어 간다(지어내지 않는다)
 *   5) 보이기    사용량은 %와 다시 차는 때(한국 시각)만 — 원가(원 · 토큰)는 손님 화면에 없다(R-USE-1) · 다 쓴 줄은 '오늘' 로 시작
 *   6) 띠        한도 거절 응답에는 사용량 화면으로 가는 단추가 실리고, 화면은 그 단추를 띠 안에 그린다 · 쓴 말은 입력창에 남는다(R-USE-3)
 *   7) 마이그레이션 새 표 하나만 · 다시 실행해도 안전 · 결제 표와 공유 카운터는 건드리지 않는다 · 탈퇴 때 지운다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const KST = 9 * 3_600_000, HOUR = 3_600_000, DAY = 24 * HOUR;
const kstHour = (at: Date) => new Date(at.getTime() + KST).getUTCHours();

async function main() {
const mod = await import("../lib/talk/daily-limit");

await rule("1) 스위치 — 환경값이 없으면 꺼짐(설정 null) · \"1\" 일 때만 켜짐 · 한도는 기존 하루 말 수 설정 그대로", async () => {
  assert.equal(mod.TALK_DAILY_LIMIT_ENABLED_ENV, "TALK_DAILY_LIMIT_ENABLED");
  assert.equal(mod.dailyLimitEnabled({}), false);
  for (const value of ["0", "true", "yes", " ", ""]) assert.equal(mod.dailyLimitEnabled({ TALK_DAILY_LIMIT_ENABLED: value }), false, `'${value}' 은 꺼짐`);
  assert.equal(mod.dailyLimitConfig(false, {}), null, "꺼져 있으면 설정 없음 → 지금 하루 말 수 그대로");
  const { accountLimit } = await import("../lib/account-limits");
  const talkTurnLimitFor = (operator: boolean, env: Record<string, string>) => accountLimit("talk-turns", operator, env);
  const on = { TALK_DAILY_LIMIT_ENABLED: "1" };
  assert.deepEqual(mod.dailyLimitConfig(false, on), { allowance: talkTurnLimitFor(false, on), resetHour: 4 }, "손님 한도 · 새벽 4시(참고 앱 실측)");
  assert.deepEqual(mod.dailyLimitConfig(true, on), { allowance: talkTurnLimitFor(true, on), resetHour: 4 }, "운영자 한도");
  assert.equal(mod.dailyLimitConfig(false, { ...on, TALK_CUSTOMER_DAILY_TURNS: "12", OPEN_ALL_TO_SIGNED_IN: "0" })?.allowance, 12, "숫자는 환경값에서(모두에게 열기를 닫았을 때의 손님 몫)");
  assert.equal(mod.dailyLimitConfig(false, { ...on, TALK_DAILY_TURN_LIMIT: "150", TALK_CUSTOMER_DAILY_TURNS: "12" })?.allowance, 150, "기본(모두에게 열기)에서는 운영자 값 하나 — 숫자는 환경값에서");
  for (const [raw, hour] of [["0", 0], ["23", 23], ["24", 4], ["-1", 4], ["4.5", 4], ["abc", 4], ["", 4]] as const) assert.equal(mod.dailyLimitConfig(false, { ...on, TALK_DAILY_LIMIT_RESET_HOUR: raw })?.resetHour, hour, `다시 차는 시각 '${raw}'`);
  // 기본값의 근거 — 한 마디 원가 약 20원(손님 기본 30마디 ≈ 600원/일). 원가 숫자는 코드 안 설명에만, 화면에는 없다
  assert.equal(mod.TALK_TURN_COST_KRW_HINT, 20);
  const { MIGRATION_CHECKS } = await import("../lib/schema-readiness");
  const check = MIGRATION_CHECKS.find((item) => item.tables?.includes("talk_daily_usage"));
  assert.ok(check, "DB 준비 확인 목록에 새 표가 있다");
  assert.equal(check.onlyWhen?.env, "TALK_DAILY_LIMIT_ENABLED", "켰을 때만 확인한다(꺼져 있으면 운영 상태가 '준비 안 됨'이 되지 않게)");
  assert.deepEqual(check.functions, ["bump_talk_daily_usage", "refund_talk_daily_usage"]);
});

await rule("2) 창 — 어느 시각이든 한국 시각 resetHour 시에 시작해 꼭 24시간, 다시 차는 때는 앞으로의 시각", async () => {
  for (const resetHour of [4, 0, 9, 23]) {
    for (let at = Date.UTC(2026, 11, 30, 0, 0); at < Date.UTC(2027, 0, 3, 0, 0); at += 17 * 60_000 + 13_000) { // 해 · 달이 바뀌는 날을 지난다
      const now = new Date(at), { start, resetAt } = mod.dailyWindow(now, resetHour);
      assert.ok(start.getTime() <= now.getTime() && now.getTime() < resetAt.getTime(), `${now.toISOString()} 가 창 안`);
      assert.equal(resetAt.getTime() - start.getTime(), DAY, "꼭 24시간");
      assert.equal(kstHour(start), resetHour, `한국 ${resetHour}시 시작 — ${start.toISOString()}`);
      assert.equal(start.getUTCMinutes() + start.getUTCSeconds() + start.getUTCMilliseconds(), 0, "정시");
    }
  }
  // 새벽 3시 59분은 전날 창, 4시 정각은 새 창(참고 앱: 매일 새벽 4시 초기화)
  const before = mod.dailyWindow(new Date("2026-12-05T18:59:59Z"), 4), after = mod.dailyWindow(new Date("2026-12-05T19:00:00Z"), 4);
  assert.equal(before.resetAt.toISOString(), "2026-12-05T19:00:00.000Z");
  assert.equal(after.start.toISOString(), "2026-12-05T19:00:00.000Z");
});

await rule("3) 계량 — 한도 N 이면 동시에 몰려도 꼭 N 번 · 거절에는 남은 초 · 끊긴 차례는 돌려주되 0 아래로 안 감 · 창이 바뀌면 다시 참", async () => {
  const store = mod.memoryDailyUsageStore();
  let now = new Date("2026-12-05T03:00:00Z"); // 한국 정오
  const meter = mod.dailyLimitMeter(store, { allowance: 3, resetHour: 4 }, () => now);
  const results = await Promise.all(Array.from({ length: 10 }, () => meter.admit("u1")));
  assert.equal(results.filter((item) => item?.ok).length, 3, "꼭 3 번만 받는다");
  const refused = results.find((item) => item && !item.ok);
  assert.ok(refused && !refused.ok);
  const resetAt = mod.dailyWindow(now, 4).resetAt;
  assert.equal(refused.retryAfterSeconds, Math.ceil((resetAt.getTime() - now.getTime()) / 1000), "다시 차는 때(새벽 4시)까지의 초");
  const { dailyLimitLine } = await import("../lib/talk/limits");
  assert.match(dailyLimitLine(refused.retryAfterSeconds, now.getTime()), /^오늘 .*내일 오전 4시에 다시 채워지니/, "거절 문구에 다시 차는 시각");
  assert.equal((await meter.admit("u2"))?.ok, true, "계정마다 따로 센다");
  await meter.refund("u1");
  assert.equal((await meter.admit("u1"))?.ok, true, "끊긴 차례를 돌려주면 한 번 더");
  assert.equal((await meter.admit("u1"))?.ok, false);
  for (let i = 0; i < 9; i++) await meter.refund("u3"); // 센 적 없는 계정에 돌려주기
  assert.equal((await meter.usage("u3")).used, 0, "0 아래로 내려가지 않는다");
  assert.equal((await meter.admit("u3"))?.ok, true);
  const u3 = await Promise.all(Array.from({ length: 5 }, () => meter.admit("u3")));
  assert.equal(u3.filter((item) => item?.ok).length, 2, "돌려주기를 미리 쌓아 한도를 넘길 수 없다");
  now = new Date(resetAt.getTime()); // 새벽 4시 정각
  assert.equal((await meter.admit("u1"))?.ok, true, "창이 바뀌면 다시 찬다");
  assert.equal((await meter.usage("u1")).used, 1);
  const zero = mod.dailyLimitMeter(store, { allowance: 0, resetHour: 4 }, () => now);
  assert.equal((await zero.admit("u9"))?.ok, false, "한도 0 이면 아무도 못 보낸다");
});

await rule("4) 저장소를 쓸 수 없으면 계량기는 null — 부르는 쪽이 지금 하루 말 수로 이어 간다", async () => {
  const broken: import("../lib/talk/daily-limit").DailyUsageStore = { bump: async () => null, refund: async () => false, used: async () => null };
  const meter = mod.dailyLimitMeter(broken, { allowance: 3, resetHour: 4 }, () => new Date());
  assert.equal(await meter.admit("u1"), null);
  const usage = await meter.usage("u1");
  assert.equal(usage.used, null, "쓴 양을 지어내지 않는다");
  const server = read("lib/talk/server.ts");
  assert.match(server, /talkDailyLimitMeter\(/, "자율 채팅 문이 하루 한도 계량기를 쓴다");
  assert.match(server, /countDailyTurn:[\s\S]*?=== null|countDailyTurn:[\s\S]*?\?\?/, "계량기가 null 이면 기존 공유 카운터로");
  assert.match(read("lib/prefs/usage-server.ts"), /talkDailyLimitMeter\(/, "내 설정 사용량도 같은 계량기에서 읽는다");
});

await rule("5) 보이기 — %와 다시 차는 때(한국 시각)만, 원가 없음 · 다 쓴 줄은 '오늘' 로 시작", async () => {
  const { usageSummary } = await import("../lib/prefs/usage-period");
  const store = mod.memoryDailyUsageStore(), now = new Date("2026-12-05T03:00:00Z");
  for (const allowance of [1, 3, 7, 30, 200]) {
    const meter = mod.dailyLimitMeter(store, { allowance, resetHour: 4 }, () => now), who = `p${allowance}`;
    for (let used = 0; used <= allowance; used++) {
      const usage = await meter.usage(who);
      assert.equal(usage.limit, allowance); assert.equal(usage.used, used); assert.equal(usage.period, "day");
      assert.ok(usage.resetAt && usage.resetAt.getTime() > now.getTime(), "다시 차는 때는 앞으로");
      const card = usageSummary(usage, now);
      const lines = [card.headline, card.detail];
      for (const line of lines) assert.ok(!/원|토큰|token|\$/.test(line), `원가가 보이지 않는다 — ${line}`);
      assert.ok(card.percent !== null && card.percent >= 0 && card.percent <= 100);
      if (used === allowance) { assert.equal(card.exhausted, true); assert.match(card.detail, /^오늘 .*내일 오전 4시에 다시 채워져요\.$/, card.detail); }
      else assert.match(card.detail, /내일 오전 4시에 다시 채워져요$/, card.detail);
      await meter.admit(who);
    }
  }
});

await rule("6) 띠 — 한도 거절 응답에 사용량 화면 단추가 실리고 화면이 띠 안에 그린다 · 쓴 말은 입력창에 남는다", async () => {
  assert.deepEqual(mod.DAILY_LIMIT_LINK, { href: "/plan/my", label: "사용량 보기" });
  assert.ok(existsSync(new URL("../app/plan/my/page.tsx", import.meta.url)), "단추가 가는 화면이 있다(사용량 = 내 설정 맨 위 카드, 실측 2-7-1)");
  const route = read("app/api/talk/route.ts");
  assert.match(route, /TALK_DAILY_LIMIT[\s\S]{0,200}dailyLimitEnabled\(\)[\s\S]{0,200}DAILY_LIMIT_LINK|dailyLimitEnabled\(\)[\s\S]{0,200}TALK_DAILY_LIMIT[\s\S]{0,200}DAILY_LIMIT_LINK/, "켜져 있을 때 한도 거절에 단추를 싣는다");
  const talk = read("app/plan/talk/Talk.tsx");
  assert.match(talk, /data-talk-band-link/, "띠 안 단추");
  assert.match(talk, /bandLink\.for === shownBand/, "단추는 그 글이 띠에 있을 때만");
  assert.match(talk, /setDraft\(\(current\) => \(current\.trim\(\) \? current : said\.text\)\)/, "거절돼도 쓴 말은 입력창에(R-USE-3)");
  assert.match(read("app/plan/talk/talk.module.css"), /\.band a\b/, "띠 단추 모양");
});

await rule("7) 마이그레이션 — 새 표 하나 · 반복 실행 안전 · 결제 표 · 공유 카운터는 건드리지 않음 · 탈퇴 때 지운다", async () => {
  const file = readdirSync(new URL("../supabase/migrations", import.meta.url)).find((name) => /_talk_daily_usage\.sql$/.test(name));
  assert.ok(file, "마이그레이션 파일");
  const sql = read(`supabase/migrations/${file}`).replace(/--[^\n]*/g, "");
  const created = [...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z_]+)/gi)].map((match) => match[1]);
  assert.deepEqual(created, ["talk_daily_usage"], "새 표 하나만");
  assert.match(sql, /create\s+table\s+if\s+not\s+exists/i, "다시 실행해도 안전(표)");
  for (const fn of sql.matchAll(/create\s+(or\s+replace\s+)?function/gi)) assert.ok(fn[1], "다시 실행해도 안전(함수)");
  assert.ok(!/\b(payment_orders|payment_events|refund_requests|rate_limits|bump_rate_limit|plan_regen_packs)\b/i.test(sql), "결제 표 · 공유 카운터를 건드리지 않는다");
  assert.ok(!/\b(drop\s+table|alter\s+table\s+(?!public\.talk_daily_usage|talk_daily_usage))/i.test(sql), "다른 표를 바꾸거나 지우지 않는다");
  assert.match(sql, /enable\s+row\s+level\s+security/i);
  assert.match(sql, /revoke\s+all[\s\S]*from[\s\S]*anon[\s\S]*authenticated/i, "손님 열쇠로는 못 읽는다(서비스 역할만)");
  assert.match(read("lib/account-delete.ts"), /optionalDelete\("talk_daily_usage", "user_id", userId\)/, "탈퇴 때 지운다");
});

}
main().then(() => {
  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n대화 하루 한도 규칙 통과");
});

// 2026-12-05 사장님 "한도 정해 놓자 참고 앱처럼" — 운영 설정에 하루 한도가 켜져 있어야 한다.
assert.match(read("wrangler.jsonc"), /"TALK_DAILY_LIMIT_ENABLED": "1"/, "운영 설정(wrangler.jsonc)에 TALK_DAILY_LIMIT_ENABLED=1 (사장님 결정 2026-12-05)");
