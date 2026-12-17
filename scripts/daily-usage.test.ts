/*
 * 규칙 시험 — 무료 기능 하루 상한은 '쓰기 전에 자리 잡기'로, 서버가 여러 대여도 새지 않게 DB 한 문장으로 센다(독립 검토 2026-12-05).
 *  a) 동시에 10번 와도 하루 3번만 통과(AI 채우기) · 실패하면 돌려줘 다시 쓸 수 있다 · 한국 날짜가 바뀌면 새로
 *  b) 사진: 장수와 바이트 합 둘 다 상한 — 큰 파일이 바이트 상한을 넘으면 장수가 남아도 막는다
 *  c) DB 를 못 읽으면 '모름' → 막는다(열어 두면 손실이 쌓인다)
 *  d) 운영 저장소는 DB 함수(bump_daily_usage · release_daily_usage)를 부르고, 마이그레이션은 한 문장 조건부 올리기 · 손님 권한 없음
 *  e) 라우트 배선 — AI 채우기는 AI 전에 자리, 사진은 메모리 카운터(enforceRateLimit) 대신 이 상한, 실패하면 돌려준다
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { kstDay, memoryDailyUsageStore, reserveDailyUsage, supabaseDailyUsageStore, UPLOAD_DAILY_CAPS, withDailySlot, type DailyUsageStore } from "../lib/daily-usage";
import { HOMEPAGE_AI_FILL_DAILY_LIMIT } from "../lib/payments/domain";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const now = Date.parse("2026-12-05T03:00:00Z"); // 한국 12-05 12:00

/* 일부러 늦게 답하는 저장소 — 요청이 서로 끼어들게 해서 '세고 나서 쓰기' 경쟁을 재현한다 */
function slowStore(inner: DailyUsageStore): DailyUsageStore {
  const wait = () => new Promise((resolve) => setTimeout(resolve, Math.random() * 5));
  return {
    async bump(...args) { await wait(); const value = await inner.bump(...args); await wait(); return value; },
    async release(...args) { await wait(); return inner.release(...args); },
  };
}

async function main() {
// a) 동시에 10번 → 3번만
{
  const store = slowStore(memoryDailyUsageStore());
  const results = await Promise.all(Array.from({ length: 10 }, () => reserveDailyUsage("landing-ai-fill", "owner-a", HOMEPAGE_AI_FILL_DAILY_LIMIT, { store, now })));
  assert.equal(results.filter((r) => r.ok).length, HOMEPAGE_AI_FILL_DAILY_LIMIT, "동시에 와도 하루 상한만큼만");
  assert.ok(results.filter((r) => !r.ok).every((r) => !r.ok && r.reason === "limit"));
  // 실패한 호출은 자리를 돌려준다 → 한 번 더 쓸 수 있다(두 번 돌려줘도 한 번만)
  const first = results.find((r) => r.ok);
  if (!first || !first.ok) throw new Error("no slot");
  await first.release(); await first.release();
  assert.equal((await reserveDailyUsage("landing-ai-fill", "owner-a", HOMEPAGE_AI_FILL_DAILY_LIMIT, { store, now })).ok, true);
  assert.equal((await reserveDailyUsage("landing-ai-fill", "owner-a", HOMEPAGE_AI_FILL_DAILY_LIMIT, { store, now })).ok, false);
  // 다른 손님은 따로, 한국 날짜가 바뀌면 새로
  assert.equal((await reserveDailyUsage("landing-ai-fill", "owner-b", HOMEPAGE_AI_FILL_DAILY_LIMIT, { store, now })).ok, true);
  assert.equal(kstDay(Date.parse("2026-12-05T14:59:00Z")), "2026-12-05");
  assert.equal(kstDay(Date.parse("2026-12-05T15:00:00Z")), "2026-12-06");
  assert.equal((await reserveDailyUsage("landing-ai-fill", "owner-a", HOMEPAGE_AI_FILL_DAILY_LIMIT, { store, now: Date.parse("2026-12-05T15:00:00Z") })).ok, true);
}

// a-2) AI 를 부른 뒤 저장 충돌(409)이 나도 자리를 돌려주지 않는다 — 3번 충돌 뒤 4번째는 429(독립 검토 2026-12-05)
{
  const store = memoryDailyUsageStore();
  let aiCalls = 0;
  const fillOnce = async () => {
    const slot = await reserveDailyUsage("landing-ai-fill", "owner-c", HOMEPAGE_AI_FILL_DAILY_LIMIT, { store, now });
    if (!slot.ok) return 429;
    return withDailySlot(slot, async (markSpent) => {
      markSpent(); aiCalls += 1; // AI 호출
      return 409; // 손님이 AI 도중 초안을 저장해 충돌
    });
  };
  const statuses = [];
  for (let i = 0; i < HOMEPAGE_AI_FILL_DAILY_LIMIT + 1; i++) statuses.push(await fillOnce());
  assert.deepEqual(statuses, [409, 409, 409, 429], "충돌로 자리를 되찾을 수 없다");
  assert.equal(aiCalls, HOMEPAGE_AI_FILL_DAILY_LIMIT, "AI 는 하루 상한만큼만 불린다");
  // 오류로 끝나도(AI 를 부른 뒤) 그대로
  const store2 = memoryDailyUsageStore();
  for (let i = 0; i < HOMEPAGE_AI_FILL_DAILY_LIMIT; i++) {
    const slot = await reserveDailyUsage("landing-ai-fill", "owner-d", HOMEPAGE_AI_FILL_DAILY_LIMIT, { store: store2, now });
    if (!slot.ok) throw new Error("slot");
    await assert.rejects(withDailySlot(slot, async (markSpent) => { markSpent(); throw new Error("timeout"); }));
  }
  assert.equal((await reserveDailyUsage("landing-ai-fill", "owner-d", HOMEPAGE_AI_FILL_DAILY_LIMIT, { store: store2, now })).ok, false);
  // AI 를 부르기 전에 끝나면 돌려준다
  const store3 = memoryDailyUsageStore();
  for (let i = 0; i < HOMEPAGE_AI_FILL_DAILY_LIMIT + 2; i++) {
    const slot = await reserveDailyUsage("landing-ai-fill", "owner-e", HOMEPAGE_AI_FILL_DAILY_LIMIT, { store: store3, now });
    if (!slot.ok) throw new Error("부르기 전 실패는 자리를 쓰지 않는다");
    await withDailySlot(slot, async () => 400);
  }
}

// b) 사진: 장수 · 바이트
{
  const store = slowStore(memoryDailyUsageStore());
  const free = UPLOAD_DAILY_CAPS.free;
  const results = await Promise.all(Array.from({ length: free.count + 5 }, () => reserveDailyUsage("upload-image", "user-1", free.count, { bytes: 1024, byteLimit: free.bytes, store, now })));
  assert.equal(results.filter((r) => r.ok).length, free.count, "무료 계정 하루 장수");
  const big = 5 * 1024 * 1024;
  const fits = Math.floor(free.bytes / big);
  const bigResults = await Promise.all(Array.from({ length: fits + 3 }, () => reserveDailyUsage("upload-image", "user-2", free.count, { bytes: big, byteLimit: free.bytes, store, now })));
  assert.equal(bigResults.filter((r) => r.ok).length, fits, "바이트 합 상한 — 장수가 남아도 막는다");
  assert.ok(UPLOAD_DAILY_CAPS.paid.count > free.count && UPLOAD_DAILY_CAPS.paid.bytes > free.bytes);
}

// c) 못 읽으면 막는다
{
  const broken: DailyUsageStore = { async bump() { return null; }, async release() {} };
  assert.deepEqual(await reserveDailyUsage("landing-ai-fill", "o", 3, { store: broken }), { ok: false, reason: "unavailable" });
  const throwing: DailyUsageStore = { async bump() { throw new Error("down"); }, async release() {} };
  assert.deepEqual(await reserveDailyUsage("landing-ai-fill", "o", 3, { store: throwing }), { ok: false, reason: "unavailable" });
}

// d) 운영 저장소 · 마이그레이션
{
  const calls: Array<[string, Record<string, unknown>]> = [];
  const client = { rpc(name: string, args: Record<string, unknown>) { calls.push([name, args]); return Promise.resolve({ data: name === "bump_daily_usage" ? -1 : null, error: null }); } };
  const store = supabaseDailyUsageStore(client);
  assert.equal(await store.bump("upload-image", "u", "2026-12-05", 30, 10, 100), -1);
  await store.release("upload-image", "u", "2026-12-05", 10);
  assert.deepEqual(calls.map(([name]) => name), ["bump_daily_usage", "release_daily_usage"]);
  assert.deepEqual(calls[0][1], { p_kind: "upload-image", p_owner: "u", p_day: "2026-12-05", p_limit: 30, p_bytes: 10, p_byte_limit: 100 });
  const failing = supabaseDailyUsageStore({ rpc: () => Promise.resolve({ data: null, error: { code: "PGRST202" } }) });
  assert.equal(await failing.bump("upload-image", "u", "d", 1, 0, null), null, "함수가 없으면 '모름'");

  const file = readdirSync(new URL("../supabase/migrations", import.meta.url)).find((name) => /_daily_usage_counters\.sql$/.test(name));
  assert.ok(file, "마이그레이션");
  const sql = read(`supabase/migrations/${file}`);
  assert.deepEqual([...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]), ["daily_usage_counters"], "새 표 하나만");
  assert.match(sql, /primary key \(kind, owner, day\)/);
  assert.match(sql, /on conflict \(kind, owner, day\) do update[\s\S]*where u\.used < p_limit and \(p_byte_limit is null or u\.bytes \+ coalesce\(p_bytes, 0\) <= p_byte_limit\)/, "한 문장 조건부 올리기");
  assert.match(sql, /enable row level security/); assert.match(sql, /revoke all on public\.daily_usage_counters from public, anon, authenticated/);
  assert.ok(!/create policy/i.test(sql), "손님 정책 없음(운영 키로만)");
  assert.ok(!/\b(drop\s+table|alter\s+table\s+(?!public\.daily_usage_counters))/i.test(sql), "다른 표를 바꾸지 않는다");
  const check = MIGRATION_CHECKS.find((item) => item.file === file);
  assert.deepEqual(check?.functions, ["bump_daily_usage", "release_daily_usage"]);
  assert.match(read("lib/account-delete.ts"), /optionalDelete\("daily_usage_counters", "owner", ownerHash\)[\s\S]*optionalDelete\("daily_usage_counters", "owner", userId\)/, "탈퇴 때 지운다");
}

// e) 라우트 배선
{
  const fill = read("app/api/projects/[projectId]/landing/ai-fill/route.ts");
  assert.ok(fill.indexOf('reserveDailyUsage("landing-ai-fill", identity.hash, limit)') > 0 && fill.indexOf("reserveDailyUsage(") < fill.indexOf("completeJson("), "AI 전에 자리");
  assert.match(fill, /return withDailySlot\(slot, async \(markSpent\) => \{/);
  const marked = fill.indexOf("markSpent();");
  assert.ok(marked > 0 && marked < fill.indexOf("completeJson(") && fill.indexOf("completeJson(") < fill.indexOf("saveLandingDraft("), "AI 를 부르기 직전에 markSpent — 그 뒤 저장 충돌은 자리를 돌려주지 않는다");
  assert.ok(!/slot\.release\(\)/.test(fill), "라우트가 직접 돌려주지 않는다");
  const uploads = read("app/api/uploads/route.ts");
  assert.match(uploads, /const slot = await reserveUploadSlot\(user\.id, paidAccount, file\.size\);/);
  assert.match(uploads, /if \(!slot\.ok\) return NextResponse\.json\(\{ error: "daily_limit"[^\n]*\{ status: 429 \}\);/, "상한을 넘으면 429");
  /* 올리기는 저장 함수(lib/landing/image-store.ts putLandingImage)로 옮겼다 — 자리를 먼저 잡는 순서는 그대로 */
  assert.ok(uploads.indexOf("putLandingImage(supabase, name, file") > 0 && uploads.indexOf("reserveUploadSlot(") < uploads.indexOf("putLandingImage(supabase, name, file"), "올리기 전에 자리를 잡는다");
  assert.ok(!/enforceRateLimit\("upload-image-day/.test(uploads), "하루 상한은 서버마다 따로 세는 메모리 카운터로 세지 않는다");
  assert.equal(uploads.match(/await slot\.release\(\);/g)?.length, 2, "올리기 · 주소 만들기 실패 때 돌려준다");
}

console.log("daily-usage: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
