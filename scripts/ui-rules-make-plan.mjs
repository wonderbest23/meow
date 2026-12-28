/*
 * 화면 규칙이 쓸 사업 하나 만들기 — page.evaluate 로 창 안에서 돈다(가짜 AI · 메모리 DB).
 * 대화 답을 차례로 넣고 사업 방향 정리까지. scripts/ui-audit/seed.mjs 와 같은 길. 돌려주는 값: { planId } 또는 { error }
 */
export async function makePlanInPage() {
  const send = async (method, path, body) => {
    const res = await fetch(path, { method, headers: { "content-type": "application/json", "x-business-intake": "2" }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
  const consent = await send("GET", "/api/consent/ai");
  if (consent.agreed !== true) await send("POST", "/api/consent/ai", { version: consent.version });
  await send("GET", "/api/plan/chat");
  let res = await send("POST", "/api/plan/chat", { action: "start", mode: "startup", revision: 0, requestId: crypto.randomUUID() });
  let plan = res.plan;
  if (!plan) return { error: `사업을 시작하지 못했어요(${res.status} ${res.code ?? ""})` };
  const planId = plan.planId;
  const values = { business: "아파트 단지 앞 수제 도시락 가게", customer: "근처 직장인", offer: "수제 도시락", channel: "네이버 플레이스", price: 9000, budget: 3000000, "structure.cost": 500000 };
  for (let i = 0; i < 40; i++) {
    const q = plan.nextQuestion;
    if (!q) break;
    if (plan.sectorSuggestion && q.id !== "industry" && q.id !== "business") { res = await send("POST", "/api/plan/chat", { action: "answer", planId, revision: plan.coach.revision, requestId: crypto.randomUUID(), questionId: "industry", value: plan.sectorSuggestion.sector }); plan = res.plan ?? plan; continue; }
    let value = values[q.id]; const extra = {};
    if (q.id === "industry" && plan.ksicCandidates?.length) { extra.ksic = plan.ksicCandidates[0].code; value = plan.ksicCandidates[0].sector; }
    if (value === undefined) value = q.kind === "number" ? (q.unit === "원" ? 3000 : 10) : q.kind === "single" ? q.options?.[0]?.value : q.kind === "multi" ? [q.options?.[0]?.value].filter(Boolean) : (q.options?.[0]?.value ?? "직접 확인 예정");
    if (q.id === "channel" && q.options?.length && q.kind === "multi") value = [q.options[0].value];
    res = await send("POST", "/api/plan/chat", { action: "answer", planId, revision: plan.coach.revision, requestId: crypto.randomUUID(), questionId: q.id, value, ...extra });
    if (!res.plan) res = await send("POST", "/api/plan/chat", { action: "answer", planId, revision: plan.coach.revision, requestId: crypto.randomUUID(), questionId: q.id, unknown: true });
    plan = res.plan ?? plan;
  }
  res = await send("POST", "/api/plan/chat", { action: "design", planId, revision: plan.coach.revision, requestId: crypto.randomUUID() });
  if (res.plan) plan = res.plan;
  for (let i = 0; i < 40 && plan.intake?.job && !["done", "complete", "failed"].includes(plan.intake.job.status); i++) { await new Promise((r) => setTimeout(r, 1000)); const g = await send("GET", `/api/plan/chat?planId=${planId}`); if (g.plan) plan = g.plan; }
  return { planId };
}
