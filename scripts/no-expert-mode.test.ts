import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/*
 * 대화 방식은 하나뿐이다(2026-12-04 사장님: "일반인 모드 전문가 모드는 필요 없어졌어. 전문가 모드 아예 없애 버려").
 * 말하듯 적으면 AI가 읽고 코드가 계산한다 — 참고 앱처럼 모드를 고르지 않는다. 모드가 하나면 이름도 필요 없다.
 * 1) 화면 · 코드에 모드 이름('전문가 모드' · '일반 모드')과 모드 전환 단추가 없다(문서 .md 는 기록이라 빼고 본다).
 * 2) 예전에 depth:"expert" 로 저장된 대화 · 예전 화면이 보낸 depth 도 깨지지 않고 같은 한 가지 방식으로 이어 간다(저장 형식은 그대로).
 * 3) 목록에서 뺀 예시(sample_banchan_expert) 주소는 남은 예시로 보낸다.
 */
async function main() {
const root = new URL("..", import.meta.url).pathname;
const SCAN = ["app", "components", "lib", "middleware.ts"];
const CODE = /\.(tsx?|mjs|cjs|js|css)$/;
const files: string[] = [];
const walk = (path: string) => {
  const stat = statSync(path);
  if (stat.isDirectory()) { for (const name of readdirSync(path)) if (name !== "node_modules" && !name.startsWith(".")) walk(join(path, name)); }
  else if (CODE.test(path)) files.push(path);
};
for (const entry of SCAN) walk(join(root, entry));
assert.ok(files.length > 300, "app · components · lib 의 코드 파일을 읽는다");

const banned: Array<[RegExp, string]> = [
  [/전문가 ?모드/, "'전문가 모드' 글자"],
  [/일반 모드/, "'일반 모드' 글자 — 모드가 하나면 이름이 필요 없다"],
  [/전문가로 만든|일반으로 만든/, "모드별 예시 이름"],
  [/aria-label="대화 모드"|aria-label="사업 편집 모드"/, "모드 전환 단추 묶음"],
  [/\bdepthPick\b|\bdepthControl\b|\bstartDepth\b|\bdepthNow\b|\bDEPTH_PARAM\b/, "모드 전환 코드"],
  [/depth\s*[!=]==\s*["']expert["']|depth:\s*["']expert["']|["']easy["']\s*\|\s*["']expert["']/, "expert 분기"],
  [/ExpertEditor|setExpert\b/, "사업 요약 화면의 '기본 | 전문가' 전환"],
];
const found: string[] = [];
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const [pattern, why] of banned) {
    const lines = text.split("\n").flatMap((line, index) => pattern.test(line) ? [index + 1] : []);
    if (lines.length) found.push(`${relative(root, file)}:${lines.join(",")} — ${why}`);
  }
}
// 시험 · 점검 도구(scripts)에도 '전문가 모드' 글자와 전환 단추 찾기가 남지 않는다(이 시험 파일만 빼고)
const scripts: string[] = [];
const walkScripts = (path: string) => { const stat = statSync(path); if (stat.isDirectory()) { for (const name of readdirSync(path)) if (name !== "node_modules" && !name.startsWith(".")) walkScripts(join(path, name)); } else if (/\.(tsx?|mts|mjs|cjs|js)$/.test(path) && !path.endsWith("no-expert-mode.test.ts")) scripts.push(path); };
walkScripts(join(root, "scripts"));
for (const file of scripts) {
  const text = readFileSync(file, "utf8");
  for (const [pattern, why] of [banned[0], banned[3]]) if (pattern.test(text)) found.push(`${relative(root, file)} — ${why}`);
}
assert.deepEqual(found, [], `모드 이름 · 전환이 남아 있다:\n${found.join("\n")}`);

// 목록 · 작업실 예시에서 뺐고, 옛 주소는 남은 예시로 보낸다
const { retiredSampleHref } = await import("../lib/plan-builder/sample-id");
const { SAMPLE_DOCS } = await import("../lib/plan-builder/samples");
assert.ok(!SAMPLE_DOCS.some(doc => doc.id === "sample_banchan_expert"), "완성 예시 목록에 전문가 예시가 남아 있다");
assert.equal(retiredSampleHref("/plan/document?planId=sample_banchan_expert"), "/plan/document?planId=sample_banchan_easy");
assert.equal(retiredSampleHref("/plan/studio?planId=sample_banchan_expert&tab=plan"), "/plan/studio?planId=sample_banchan_easy&tab=plan");
assert.equal(retiredSampleHref("/plan/document?planId=sample_banchan_easy"), null, "남은 예시는 그대로");
assert.equal(retiredSampleHref("/plan/document?planId=abc"), null);
const middleware = readFileSync(join(root, "middleware.ts"), "utf8");
assert.match(middleware, /retiredSampleHref\(/, "서버가 옛 예시 주소를 남은 예시로 보낸다");
const studio = readFileSync(join(root, "app/plan/studio/Studio.tsx"), "utf8");
assert.ok(!/sample_banchan_expert/.test(studio), "작업실 완성 예시에 전문가 예시가 남아 있다");

// 예전 저장 · 예전 화면 호환 — 실제 서비스 코드로(AI · 네트워크 없음)
Object.assign(process.env, {
  NODE_ENV: "test", PERSISTENCE_MODE: "demo-memory", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "",
  NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", RATE_LIMIT_BACKEND: "memory",
  PLAN_ACCOUNT_LINKING_ENABLED: "false", NEXT_PUBLIC_BUSINESS_INTAKE_V2: "1", OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "", INTAKE_ESTIMATE: "1",
});
globalThis.fetch = async url => { throw new Error(`network blocked: ${String(url)}`); };
const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
const { readCoach } = await import("../lib/plan-builder/coach");
const { readIntake, intakeSnapshot } = await import("../lib/plan-builder/intake-core");
const { INTAKE_KEY } = await import("../lib/plan-builder/intake-types");
const { loadPlanState, savePlanState } = await import("../lib/plan-builder/plan-server-store");
const { intakeCommandSchema } = await import("../lib/plan-builder/intake-command");
const off = { aiAvailable: false, aiAllowed: false };
const business = "동네 네일샵을 열려고 해요";

// 예전 화면(배포 직후 열려 있던 창 · 기기에 남은 보내기 대기)이 depth 를 실어 보내도 받는다 — 받기만 하고 쓰지 않는다
assert.ok(intakeCommandSchema.safeParse({ action: "start", mode: "startup", depth: "expert", questionId: "business", value: business, requestId: randomUUID() }).success, "예전 화면의 depth 를 거절한다");
assert.ok(intakeCommandSchema.safeParse({ action: "depth", depth: "easy", planId: "p", requestId: randomUUID() }).success, "예전 화면의 방식 바꾸기를 거절한다");

const plain = await saveIntakeCommand(`no-expert-${randomUUID()}`, { action: "start", mode: "startup", questionId: "business", value: business, revision: 0, requestId: randomUUID() }, off);
const oldClient = await saveIntakeCommand(`no-expert-${randomUUID()}`, { action: "start", mode: "startup", depth: "expert", questionId: "business", value: business, revision: 0, requestId: randomUUID() } as never, off);
assert.equal(oldClient.snapshot.coreAnswered, plain.snapshot.coreAnswered, "depth:expert 를 실은 시작도 같은 한 가지 방식으로 채운다");
assert.ok(!("depth" in (readIntake(oldClient.plan.answers) as object)), "새로 저장하는 대화에 depth 를 쓰지 않는다");

// 이미 depth:"expert" 로 저장된 대화 — 열고, 답하고, 문장 읽기(understand)까지 그대로 된다
{
  const owner = `no-expert-${randomUUID()}`;
  const made = await saveIntakeCommand(owner, { action: "start", mode: "startup", questionId: "business", value: business, revision: 0, requestId: randomUUID() }, off);
  const state = await loadPlanState(owner);
  const stored = state.plans.find(item => item.id === made.plan.id)!;
  (stored.answers[INTAKE_KEY].state as Record<string, unknown>).depth = "expert";
  await savePlanState(owner, state);
  const reopened = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!;
  assert.equal((readIntake(reopened.answers) as unknown as Record<string, unknown>).depth, "expert", "시험 준비: 옛 값이 저장돼 있다");
  const snapshot = intakeSnapshot(reopened, readCoach(reopened.answers)!, readIntake(reopened.answers)!);
  assert.equal(snapshot.coreAnswered, made.snapshot.coreAnswered, "옛 대화도 화면 상태가 같다");
  const next = async (command: Record<string, unknown>) => { const current = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!; return saveIntakeCommand(owner, { ...command, planId: made.plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off); };
  await next({ action: "answer", questionId: "budget", value: 30000000 });
  const priceId = made.snapshot.questions.find(question => question.fieldKey === "price")!.id;
  const said = await next({ action: "understand", understood: [{ questionId: priceId, value: 45000 }] });
  assert.match(said.snapshot.intake.answers[priceId]!.messageId, /:said$/, "옛 전문가 대화에서도 적은 문장을 읽어 넣는다");
  // 예전 화면의 방식 바꾸기는 아무것도 바꾸지 않는다
  const before = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!;
  const toggled = await next({ action: "depth", depth: "expert" });
  assert.equal(toggled.snapshot.coreAnswered, intakeSnapshot(before, readCoach(before.answers)!, readIntake(before.answers)!).coreAnswered, "방식 바꾸기가 채운 답을 걷지 않는다");
}

console.log("no-expert-mode: passed");
}
main().catch(error => { console.error(error); process.exit(1); });
