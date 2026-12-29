import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/*
 * 규칙 — 손님이 읽는 '누가 누르나' 글은 되돌리기 어려운 상태 변경 표(lib/agent/run/guard.ts IRREVERSIBLE_TABLE)의 hand / press 와 어긋나지 않는다.
 *   (2026-12-07: #763 로 최종 제출 · 신청은 press(승인한 값 그대로면 엔진이 — 사장님 결정 D4)가 됐는데, 일 목록 화면 · 직원 배우기 · 사람 아이디어 · 입점 일 설명서에
 *   '제출은 직접 · 사람이 해요'가 남아 있었다. 정부 사이트(run/site-policy.ts pressAfterApproval: false)는 제출까지 손님이 누르므로 그곳 이야기는 맞는 말이다.)
 *   1) 검사기(pressClaimConflicts)가 옛 정책 말을 실제로 잡고, 맞는 말은 놓아준다 — 정부 사이트 마디 · 정부 사이트 일은 '제출은 직접'이 맞다
 *   2) 손님이 읽는 글 한 벌(일 목록 · 일 화면 · 둘러보기 일 · 참고 일 · 사람 아이디어 · 자율 단계 · 연결 권한 · 일 설명서 손님 몫 · 서비스 안내)에 어긋남이 없다
 *   3) 일 화면의 한 줄은 표에서 만든 문장(press-promise.ts sitePressLineKo)을 쓴다 — 글을 손으로 다시 적지 않는다. 일 목록에는 그 글이 없다
 *   4) 직원 배우기 초안의 '사람이 해요'는 표를 따른다 — hand 줄 · 정부 사이트 · 로그인은 사람, press 줄(최종 제출 · 담기 …)은 AI(승인 카드는 엔진이 연다). 저장 문도 같다
 *   5) 저장소의 손님 쪽 코드(app · components · lib — 법 문서 제외)에 옛 정책 한국어 말이 남지 않는다(주석 포함)
 * 실제 AI 0.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

type PressMod = { oldPolicyClaims?: (text: string, site?: string) => string[]; pressClaimConflicts?: (text: string, site?: string) => string[]; sitePressLineKo?: (site: { url: string }, name: string) => string; handNamesKo?: () => string };

async function main() {
  const mod = await import("../lib/agent/press-promise") as PressMod;
  const check = (text: string, site?: string) => {
    assert.equal(typeof mod.pressClaimConflicts, "function", "pressClaimConflicts");
    return mod.pressClaimConflicts!(text, site);
  };
  const { IRREVERSIBLE_TABLE } = await import("../lib/agent/run/guard");
  const { PRESS_NAMES } = await import("../lib/agent/press-promise");
  const { AGENT_RECIPES } = await import("../lib/agent/recipes");
  const { EXPLORE_TASKS } = await import("../lib/explore/tasks");
  const { REFERENCE_TASKS } = await import("../lib/explore/reference-board");
  const { PEOPLE_IDEAS } = await import("../lib/people/ideas");
  const { AUTONOMY_LEVELS, ALWAYS_ASK_LINE } = await import("../lib/prefs/autonomy");
  const { ALWAYS_ASK_NOTE } = await import("../lib/agent/connection-settings");
  const { agentServiceBrief } = await import("../lib/agent/service-brief");
  // 이름–값 줄(label · value)은 한 줄로 읽는다 — '4대 보험 취득 신고: 제출은 직접'
  const strings = (value: unknown): string[] => typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(strings)
    : value && typeof value === "object" ? ("label" in value && "value" in value && typeof value.label === "string" && typeof value.value === "string" ? [`${value.label}: ${value.value}`] : Object.values(value).flatMap(strings)) : [];

  await rule("1) 검사기가 옛 정책 말을 잡고 맞는 말은 놓아준다 — 정부 사이트는 제출까지 손님이", () => {
    for (const bad of ["인증 · 결제 · 제출은 늘 직접 누르세요.", "신청서를 채워요. 인증과 제출은 직접.", "AI는 준비까지만 해요. 서명과 제출은 사장님이 승인해요.", "최종 제출은 손님이 누름", "'제출' 누르기 — 사람이 해요", "제출은 사장님 본인이 한다.", "결제 · 제출은 손님 몫"])
      assert.ok(check(bad).length > 0, `잡아야 함: ${bad}`);
    for (const good of ["결제는 직접 눌러 주세요.", "제출은 여쭤본 뒤 제가 눌러요.", "계약과 결제는 직접.", "정부 사이트에서는 제출도 직접 눌러요.", "4대 보험 신고 제출은 사장님이 직접 눌러요.", "로그인과 사업자 확인은 직접."])
      assert.deepEqual(check(good), [], `괜찮은 말: ${good}`);
    assert.deepEqual(check("신청서를 채워요. 인증과 제출은 직접.", "https://hometax.go.kr/"), [], "정부 사이트 일은 '제출은 직접'이 맞다");
    assert.ok(check("결제는 승인 뒤 제가 할게요.", "https://hometax.go.kr/").length > 0, "정부 사이트여도 hand 를 AI 가 승인 뒤 한다는 말은 틀리다");
    for (const row of IRREVERSIBLE_TABLE.filter((item) => item.tier === "press")) assert.ok(check(`${row.examples[0]}은(는) 손님이 직접 누름`).length > 0, `${row.kind}: press 줄을 손님 몫이라 하면 잡는다`);
  });

  await rule("2) 손님이 읽는 글 한 벌에 표와 어긋난 '누가 누르나'가 없다", () => {
    const siteOf = (recipeId?: string) => AGENT_RECIPES.find((recipe) => recipe.id === recipeId)?.site?.url;
    const texts: Array<[string, string, string?]> = [
      ...EXPLORE_TASKS.map((task) => [`둘러보기 ${task.id}`, task.line, siteOf(task.recipeId)] as [string, string, string?]),
      ...REFERENCE_TASKS.map((task) => [`참고 일 ${task.id}`, task.line] as [string, string]),
      ...PEOPLE_IDEAS.flatMap((idea) => strings(idea).map((text) => [`사람 아이디어 ${idea.id}`, text] as [string, string])),
      ...AUTONOMY_LEVELS.map((level) => [`자율 ${level.id}`, `${level.label}. ${level.line}`] as [string, string]), ["자율 늘 묻는 줄", ALWAYS_ASK_LINE], ["연결 권한 줄", ALWAYS_ASK_NOTE],
      // 사이트가 없는 안내형 일은 엔진이 아무것도 누르지 않는다(모두 손님이 밖에서) — 사이트가 있는 일만 본다
      // 손님 몫 한 줄 = 손님이 직접 하는 걸음. '…승인'은 승인 카드에서 답하는 걸음이라 press 줄이어도 맞다
      ...AGENT_RECIPES.filter((recipe) => recipe.site).flatMap((recipe) => recipe.customerActions.filter((action) => !/승인$/.test(action)).map((action) => [`일 설명서 ${recipe.id} 손님 몫 '${action}'`, `${action}은 손님이 직접 한다.`, recipe.site?.url] as [string, string, string?])),
      ...AGENT_RECIPES.filter((recipe) => recipe.site).map((recipe) => [`일 화면 ${recipe.id}`, mod.sitePressLineKo?.(recipe.site!, recipe.site!.name) ?? "", recipe.site!.url] as [string, string, string?]),
      ["서비스 안내(정부 사이트 일)", agentServiceBrief(AGENT_RECIPES.filter((recipe) => recipe.site && !recipe.site.url.includes("naver"))), "https://hometax.go.kr/"],
    ];
    for (const [where, text, site] of texts) { assert.ok(text, `${where}: 글이 있다`); assert.deepEqual(check(text, site), [], `${where}: 표와 어긋남`); }
  });

  await rule("3) 일 화면의 한 줄은 표에서 만든 문장을 쓴다 · 일 목록에는 없다", () => {
    // 일 목록에는 '누가 누르나' 글이 없다(2026-12-29 화면 점검 — 일을 고르기 전의 긴 주의 글) — 손으로 적어 넣어도 막힌다
    assert.doesNotMatch(read("app/plan/agent/AgentBoard.tsx").replace(/\/\*[\s\S]*?\*\//g, ""), /직접|누르세요|눌러요/, "일 목록에 손으로 적은 '누가 누르나' 글");
    assert.match(read("app/plan/agent/AgentTask.tsx"), /\{sitePressLineKo\(recipe\.site, siteName\)\}/, "일 화면 아래 한 줄 = sitePressLineKo(사이트)");
    assert.equal(mod.sitePressLineKo?.({ url: "https://hometax.go.kr/" }, "홈택스"), "제출은 홈택스에서 직접 누르셔야 해요", "정부 사이트 — 제출까지 손님이(글 그대로)");
    const shop = mod.sitePressLineKo?.({ url: "https://sell.smartstore.naver.com/" }, "판매자센터") ?? "";
    assert.ok(!/제출/.test(shop) && shop.startsWith(mod.handNamesKo?.() ?? "<없음>"), `정부 사이트가 아니면 표의 hand 줄만 손님이 (${shop})`);
    for (const row of IRREVERSIBLE_TABLE.filter((item) => item.tier === "hand")) assert.ok(shop.includes(PRESS_NAMES[row.kind].ko) && mod.handNamesKo!().includes(PRESS_NAMES[row.kind].ko), row.kind);
  });

  await rule("4) 직원 배우기 초안의 '사람이 해요'는 표를 따른다(저장 문도 같다)", async () => {
    const { draftFromRecording, playbookViolations, tapBy } = await import("../lib/staff-learn/draft");
    const tap = (page: string, label: string) => ({ at: 1, page, act: "tap" as const, target: { kind: "button" as const, label, submit: true as const } });
    const by = (page: string, label: string) => draftFromRecording([tap(page, label)], { name: "업무", start: page })!.body.steps.at(-1)!;
    for (const [page, label, who] of [
      ["shop.example.com/order", "주문서 제출", "ai"], ["shop.example.com/cart", "장바구니 담기", "ai"], ["shop.example.com/form", "신청하기", "ai"],
      ["shop.example.com/pay", "결제하기", "person"], ["shop.example.com/bank", "송금하기", "person"], ["shop.example.com/sign", "전자서명 제출", "person"], ["shop.example.com/leave", "회원 탈퇴", "person"],
      ["hometax.go.kr/form", "제출", "person"], ["hometax.go.kr/apply", "신청하기", "person"], ["4insure.or.kr/form", "보내기", "person"],
    ] as const) {
      const step = by(page, label);
      assert.equal(step.by, who, `${page} [${label}]: ${who}`);
      assert.equal(tapBy({ kind: "button", label, submit: true }, page), who, `${page} [${label}]: tapBy 가 표(pressTier)대로`);
      const draft = draftFromRecording([tap(page, label)], { name: "업무", start: page })!;
      assert.deepEqual(playbookViolations(draft.name, draft.body), [], `${page} [${label}]: 저장 문 통과`);
      assert.deepEqual(check(draft.body.task, `https://${page}`), [], `${page} [${label}]: 초안 글이 표와 같다`);
    }
    // 저장 문은 표와 다른 '누가'를 막는다 — hand 를 ai 로 · 정부 사이트 제출을 ai 로
    for (const [page, label] of [["shop.example.com/pay", "결제하기"], ["hometax.go.kr/form", "제출"]] as const) {
      const draft = draftFromRecording([tap(page, label)], { name: "업무", start: page })!;
      const forged = { ...draft.body, steps: draft.body.steps.map((step) => ({ ...step, by: "ai" as const })) };
      assert.ok(playbookViolations(draft.name, forged).length > 0, `${page} [${label}]: 사람 몫을 ai 로 바꾸면 저장하지 않는다`);
    }
  });

  await rule("5) 손님 쪽 코드(app · components · lib)에 옛 정책 한국어 말이 남지 않는다(주석 포함 · 정부 사이트 마디 · 정부 사이트 일 줄은 맞는 말)", () => {
    // 보는 곳: 남의 사이트 단추를 누가 누르나를 말하는 코드 전부(에이전트 · 대화 · 직원 배우기 · 연결 · 둘러보기 · 사람 · 자율 단계 · 알림 · 기다림 · 예약 · 서비스 안내).
    // 계획서 본문 견본 · 결제 · 법 문서(약관 · 처리방침 — 이 PR 에서 고치지 않고 찾은 줄은 PR 본문에 적는다)는 사이트 단추 이야기가 아니다
    const SCOPE = /^(app\/plan\/(agent|people|talk|my)\/|app\/api\/(agent|talk)\/|components\/agent-|lib\/(agent|talk|staff-learn|staff-map|connect|explore|people|prefs|notify-work|wait|schedule|push|services)\/)/;
    const files = execSync("git ls-files app components lib", { encoding: "utf8" }).trim().split("\n").filter((file) => /\.(ts|tsx|mts|mjs)$/.test(file) && SCOPE.test(file));
    const recipeSite = new Map(AGENT_RECIPES.map((recipe) => [recipe.id, recipe.site?.url]));
    let hits: string[] = [];
    for (const file of files) read(file).split("\n").forEach((line, index) => {
      // 영문 식별자(selfSubmit · onSubmit …)는 말이 아니다 — 한글 말만 본다
      const words = line.replace(/[A-Za-z_$][\w$]*/g, " ");
      if (!/[가-힣]/.test(words)) return;
      const site = recipeSite.get(line.match(/recipeId: "([^"]+)"/)?.[1] ?? "") ?? undefined;
      const found = mod.oldPolicyClaims!(words, site);
      if (found.length) hits.push(`${file}:${index + 1} ${found[0].slice(0, 80)}`);
    });
    // 이름 붙여 뺀 한 줄: AI 없는 대본 두뇌(개발 · 시험용 scripted-brain)는 아직 제출 단추를 손님에게 넘긴다 — 대본이 누르게 바꾸면 엔진이 실제로 누르는 범위가 넓어져 이 PR 밖(PR 본문에 적음).
    // 그 파일에서도 그 한 줄만 — 다른 줄이 생기면 떨어진다
    const KNOWN = "lib/agent/run/scripted-brain.ts:";
    assert.equal(hits.filter((hit) => hit.startsWith(KNOWN)).length, 1, "대본 두뇌의 넘기기 한 줄만 이름 붙여 뺀다");
    hits = hits.filter((hit) => !hit.startsWith(KNOWN));
    assert.deepEqual(hits, [], `옛 정책 말 ${hits.length}줄\n${hits.join("\n")}`);
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\npress-claims-match-table: 손님이 읽는 '누가 누르나'는 표(IRREVERSIBLE_TABLE · site-policy)와 같다");
}
void main();
