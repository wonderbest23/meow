import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 무료로 써 본 문서 수(회원당 FREE_PLAN_LIMIT 개)는 지운 문서까지 센다.
 * 2026-12-07 점검: lib/plan-builder/access.ts freePlanLimitReached 가 지금 목록에 있는 문서로만 세어,
 *   첫 항목을 무료로 받은 문서를 지우고 새로 만들면 다시 무료가 됐다(지우고 만들기를 되풀이하면 끝없이 AI 비용).
 * 칸: 지운 문서 3(본문 있음 · 본문 없음 · 결제한 문서) × 지금 목록 2(무료로 쓴 문서 있음 · 없음)
 *     + 지우는 길이 '본문 있던 문서'만 기록 · 저장(병합)이 그 기록을 지우지 않음 · 두 생성 길(대화 미리보기 · 생성)이 기록을 넘김
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  const { FREE_PLAN_LIMIT } = await import("../lib/plan-builder/free-tier");
  const { freePlanLimitReached } = await import("../lib/plan-builder/access");
  const store = await import("../lib/plan-builder/plan-server-store");
  const business = { name: "동네 빵집", description: "", role: "", industry: "", region: "", stage: "" };
  const now = new Date().toISOString();
  const plan = (id: string, body: boolean): import("../lib/plan-builder/plan-server-store").ServerPlan => ({
    id, title: id, planType: "창업 초기 · 사업계획서", createdAt: now, updatedAt: now, answers: {},
    sections: body ? { "overview/summary": { markdown: "첫 항목 본문", html: "<p>첫 항목 본문</p>", generatedAt: now } } : {},
  });

  await rule("1) 지우는 길은 본문이 있던 문서만 '무료로 써 본 문서'로 남긴다", async () => {
    const owner = `owner-${Date.now()}`;
    await store.savePlanState(owner, { business, plans: [plan("used", true), plan("empty", false), plan("keep", true)], activePlanId: "used" });
    await store.deletePlanById(owner, "used");
    await store.deletePlanById(owner, "empty");
    assert.deepEqual(await store.loadFreeUsedDeletedIds(owner), ["used"], "본문 있던 문서만");
    assert.deepEqual((await store.loadDeletedPlanIds(owner)).sort(), ["empty", "used"], "지운 기록은 둘 다(되살림 막기)");
    // 옛 사본을 든 화면이 기록 없이 저장해도 기록은 줄지 않는다
    await store.savePlanState(owner, { business, plans: [plan("keep", true), plan("used", true)], activePlanId: "keep" });
    assert.deepEqual(await store.loadFreeUsedDeletedIds(owner), ["used"], "저장(병합)은 서버 기록을 그대로 둔다");
    assert.ok(!(await store.loadPlanState(owner)).plans.some(p => p.id === "used"), "지운 문서는 되살아나지 않는다");
  });

  await rule(`2) 지우고 다시 만들기 — 본문 받은 문서 ${FREE_PLAN_LIMIT}개를 지워도 새 문서는 무료가 아니다`, async () => {
    const owner = `owner-cycle-${Date.now()}`;
    for (let index = 0; index < FREE_PLAN_LIMIT; index++) {
      const id = `round-${index}`;
      await store.savePlanState(owner, { business, plans: [plan(id, true)], activePlanId: id });
      await store.deletePlanById(owner, id);
    }
    await store.savePlanState(owner, { business, plans: [plan("fresh", false)], activePlanId: "fresh" });
    const state = await store.loadPlanState(owner);
    assert.equal(state.plans.length, 1, "지금 목록에는 새 문서 하나뿐");
    assert.equal(freePlanLimitReached("fresh", state.plans, new Set(), await store.loadFreeUsedDeletedIds(owner)), true, "지운 문서까지 세어 한도");
    assert.equal(freePlanLimitReached("fresh", state.plans, new Set(), []), false, "(예전 셈 — 지금 목록만 보면 다시 무료였다)");
  });

  await rule("3) 칸 — 지운 문서(본문 있음 · 없음 · 결제함) × 지금 목록(무료로 쓴 문서 있음 · 없음)", () => {
    const paid = new Set(["paid-gone"]);
    const usedNow = Array.from({ length: FREE_PLAN_LIMIT - 1 }, (_, index) => plan(`now-${index}`, true));
    for (const deleted of [["used-gone"], [], ["paid-gone"]] as const) for (const listed of [usedNow, []]) {
      const counted = listed.length + deleted.filter(id => !paid.has(id)).length;
      assert.equal(freePlanLimitReached("new", listed, paid, deleted), counted >= FREE_PLAN_LIMIT, `지운 ${deleted.join(",") || "없음"} · 지금 ${listed.length}개`);
    }
    assert.equal(freePlanLimitReached("now-0", usedNow, paid, ["used-gone"]), false, "이미 무료로 쓰기 시작한 문서는 계속 쓴다");
  });

  await rule("4) 두 생성 길이 모두 지운 문서 기록을 넘긴다 · 셈 함수는 기록을 필수로 받는다", () => {
    assert.match(read("lib/plan-builder/access.ts"), /paidPlanIds: Set<string>,\n\s*deletedUsedIds: readonly string\[\],\n\): boolean/, "빠뜨리면 타입 검사가 막는다");
    assert.match(read("app/api/plan/chat/route.ts"), /freePlanLimitReached\(plan\.id, state\.plans, access\.paidPlanIds, freeUsedDeleted\)/);
    assert.match(read("app/api/plan/chat/route.ts"), /const freeUsedDeleted = access\.paid \? \[\] : await loadFreeUsedDeletedIds\(ownerHash\)/);
    assert.match(read("app/api/plan/generate/route.ts"), /freePlanLimitReached\(body\.planId, savedState\.plans, access\.paidPlanIds, await loadFreeUsedDeletedIds\(identity\.hash\)\)/);
  });
}

main().then(() => {
  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n무료 문서 수는 지운 문서까지 센다 규칙 통과");
});
