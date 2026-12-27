import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { AGENT_RECIPES } from "../lib/agent/recipes";
import { own } from "../lib/look/own-look.mjs";
import { EXPLORE_CATEGORIES, EXPLORE_CHIPS, EXPLORE_TASK_EMOJI, EXPLORE_TASKS, EXPLORE_TOOLS, exploreCleanHash, exploreSentence, exploreStartHref, exploreTasksIn, exploreViewOf, type ExploreTask } from "../lib/explore/tasks";
import { EXPLORE_SHEET_TEXT, EXPLORE_TASK_DETAILS, EXPLORE_TOOL_LINE } from "../lib/explore/task-details";
import { PAID_OFFERS } from "../lib/talk/paid-offers";

/*
 * 둘러보기(/plan/explore)의 규칙 — 일감 표(lib/explore/tasks.ts)와 화면 소스로 본다(크롬 없이 PR 마다 돈다).
 *   (a) '지금 되는 일'은 모두 [시작]이 자율 채팅(/plan/talk)으로 이어지고, 보낼 문장이 비어 있지 않다
 *   (b) '준비 중'인 일은 시작되지 않는다 — 주소도 문장도 나오지 않고, 화면은 링크 대신 눌리지 않는 '준비 중'을 그린다
 *   (c) 지어낸 숫자 · 후기가 없다 — 일감 표에 집계 칸(몇 명 · 별점 · 후기 · 인기)이 없고, 손님이 읽는 글에 숫자 자랑이 없다
 *   (d) 표시가 실제와 맞는다(2026-12-08 바꿈 — 범용 엔진) — 지금 되는 일은 열린 도구만 쓴다. 브라우저는 설명서 없이 어느 사이트든 돌고(로그인 카드 · 승인 카드),
 *       첨부 읽기는 대화의 + 단추가 운영 설정(TALK_EXTRAS_OPEN)으로 모두에게 열려 있다. 작업 설명서가 있는 일은 그 설명서와 표시가 같다
 *       (대화 AI 는 '준비 중' 설명서의 일을 "준비하고 있어요"라고 답한다). 전화 · 예약은 닫혀 있다.
 *       예전 규칙("서버 브라우저를 쓰는 지금 되는 일은 열린 작업 설명서가 있어야")은 엔진이 설명서 없이 도는 지금 사실이 아니어서 뺐다.
 *   (g) 사업하는 사람의 길 — 단계 칩 순서가 고정(추천 맨 앞 · 전체 맨 뒤), 단계마다 지금 되는 일이 있다(빈 단계 없음)
 *   (e) 기관 제출 · 결제가 들어가는 일은 "제출 · 결제는 직접"을 글로 밝힌다
 *   (f) 참고 앱 실측 구조(명세 10 의 2-4) — 칩 · 줄마다 이모지, 줄 → 상세 시트. 시트의 번호 목록은 작업 설명서에 있을 때만
 *       우리 모양(lib/look/own-look.json explore.* — scripts/own-look.test.ts): 줄 끝 [시작] 알약 없이 줄 전체 → 시트, 맡기기는 시트 단추 하나
 *   (h) 일감 시트 자료(2026-12-08 — lib/explore/task-details.ts 한 곳) — 62개 모두 ① 해 드리는 일 ② 미리 알려 주시면 좋아요 ③ 받는 것 ⑤ 쓰는 도구가 있고,
 *       '직접'이 들어간 일은 ④ 직접 하실 일이 정확히 한 곳(작업 설명서 손님 몫 또는 자료)에 있다. 준비 중인 일은 왜 아직인지 + 대신 할 '지금 되는 일'.
 *       같은 줄 복사 붙이기 · 지어낸 숫자 · 시간 장담이 없다. 시트는 대신 할 일을 링크가 아니라 단추로(맡기기 링크는 하나)
 *   (j) 무료인 일(값 표 data/talk/paid-offers.json 의 paid: false)의 줄 · 시트는 결제를 말하지 않는다 — 따로 돈이 드는 주소 연결을 말할 때만(2026-12-27 사업계획서가 무료가 된 뒤에도 '결제는 직접'이 남아 있었다)
 *   (i) 보기 주소 — #showcase · #showcase/mine 만 사업 구경, 겹친 해시(#showcase#showcase)도 하나로 접힌다
 * 진짜로 눌러 보는 확인(375px 넘침)은 scripts/ui-rules.mjs 의 '둘러보기' 장면.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ready = EXPLORE_TASKS.filter((task) => task.status === "ready"), soon = EXPLORE_TASKS.filter((task) => task.status === "soon");

// ── 표의 모양 ──
{
  assert.ok(EXPLORE_TASKS.length >= 24, `일감은 24개 이상(${EXPLORE_TASKS.length}개)`);
  assert.equal(new Set(EXPLORE_TASKS.map((task) => task.id)).size, EXPLORE_TASKS.length, "일감 id 가 겹치지 않는다");
  assert.equal(new Set(EXPLORE_TASKS.map((task) => task.title)).size, EXPLORE_TASKS.length, "일감 제목이 겹치지 않는다");
  const categoryIds = new Set(EXPLORE_CATEGORIES.map((category) => category.id));
  for (const task of EXPLORE_TASKS) {
    assert.match(task.id, /^[a-z0-9-]{3,40}$/, `${task.id}: id 는 주소에 그대로 쓸 수 있는 글자만`);
    assert.ok(categoryIds.has(task.category), `${task.id}: 분류(${task.category})가 분류 표에 있다`);
    assert.ok(task.title.trim().length >= 4 && task.title.length <= 24 && !task.title.includes("\n"), `${task.id}: 제목은 한 줄(24자까지)`);
    assert.ok(task.line.trim().length >= 8 && task.line.length <= 44 && !task.line.includes("\n"), `${task.id}: 설명은 한 줄(44자까지) — ${task.line.length}자`);
    assert.ok(task.tools.length > 0 && task.tools.every((tool) => tool in EXPLORE_TOOLS), `${task.id}: 필요한 도구가 도구 표에 있다`);
    assert.equal(new Set(task.tools).size, task.tools.length, `${task.id}: 도구가 겹치지 않는다`);
  }
  // 분류마다 일감이 있고, '추천'은 지금 되는 일만 보인다
  for (const category of EXPLORE_CATEGORIES) assert.ok(exploreTasksIn(category.id).length >= 3, `${category.label}: 일감이 3개 이상`);
  const featured = exploreTasksIn("featured");
  assert.ok(featured.length >= 4 && featured.every((task) => task.status === "ready"), "추천에는 지금 되는 일만");
  assert.deepEqual(exploreTasksIn("all").map((task) => task.id).sort(), EXPLORE_TASKS.map((task) => task.id).sort(), "전체에는 모든 일감");
  // 어느 분류에서도 지금 되는 일이 준비 중인 일보다 앞에 온다
  for (const id of ["all", "featured", ...categoryIds] as const) {
    const order = exploreTasksIn(id).map((task) => task.status);
    assert.ok(order.lastIndexOf("ready") < (order.indexOf("soon") === -1 ? Infinity : order.indexOf("soon")), `${id}: 지금 되는 일이 먼저`);
  }
  assert.ok(ready.length >= 8, `지금 되는 일이 8개 이상(${ready.length}개)`);
}

// ── (a) 지금 되는 일은 채팅으로 이어진다 · 문장이 비어 있지 않다 ──
for (const task of ready) {
  const sentence = exploreSentence(task.id), href = exploreStartHref(task);
  assert.ok(sentence && sentence.trim().length >= 6, `${task.id}: 채팅에 보낼 문장이 있다`);
  assert.equal(sentence, task.say, `${task.id}: 주소의 일감 번호로 같은 문장을 찾는다`);
  assert.ok(sentence!.length <= 200 && !sentence!.includes("\n"), `${task.id}: 문장은 한 줄`);
  assert.ok(href, `${task.id}: [시작] 주소가 있다`);
  const url = new URL(href!, "https://oneulstart.com");
  assert.equal(url.pathname, "/plan/talk", `${task.id}: [시작]은 자율 채팅으로 간다`);
  assert.equal(url.searchParams.get("task"), task.id, `${task.id}: 주소에는 일감 번호만 싣는다`);
  // 주소에 아무 글이나 실어 보낼 수 없다 — 문장은 표에서만 나온다(남이 만든 링크로 손님 계정이 말을 보내지 않게)
  assert.deepEqual([...url.searchParams.keys()], ["task"], `${task.id}: 주소에 다른 값이 없다`);
}

// ── (b) 준비 중인 일은 시작되지 않는다 ──
{
  assert.ok(soon.length > 0, "준비 중인 일이 있다(이 규칙이 실제로 돈다)");
  for (const task of soon) {
    assert.equal(exploreStartHref(task), null, `${task.id}: 준비 중이면 [시작] 주소가 없다`);
    assert.equal(exploreSentence(task.id), null, `${task.id}: 준비 중이면 일감 번호로도 문장이 나오지 않는다(주소를 직접 쳐도 시작되지 않는다)`);
  }
  assert.equal(exploreSentence("없는-일"), null, "표에 없는 번호");
  assert.equal(exploreSentence(""), null, "빈 번호");
  assert.equal(exploreSentence(null), null, "번호 없음");
  // 상태를 속인 값이 들어와도(표 밖에서 만든 일감) 주소가 나오지 않는다
  assert.equal(exploreStartHref({ ...soon[0], status: "soon", say: "해 줘" } as ExploreTask), null, "준비 중은 문장이 있어도 주소가 없다");
  assert.equal(exploreStartHref({ ...ready[0], say: "   " } as ExploreTask), null, "문장이 비면 주소가 없다");
  // 화면 — 목록 줄에는 링크가 없다(우리 모양 explore.rowEnd: 줄 끝 › · 맡기기는 시트 단추 하나). 준비 중이면 눌리지 않는 '준비 중' 표시
  const screen = read("app/plan/explore/Explore.tsx"), sheet = read("app/plan/explore/ExploreSheet.tsx");
  assert.match(screen, /exploreStartHref\(task\)/, "화면은 표의 함수로 주소를 정한다");
  assert.ok(!/<a href=\{href\}/.test(screen) && !/styles\.start/.test(screen), "목록 줄에는 [시작] 링크가 없다(우리 모양 — 시트에서 맡긴다)");
  assert.match(screen, /data-explore-chevron=""/, "줄 끝 ›");
  // '준비 중'은 줄 끝(› 자리)에 글자로 — 색 배지 · 알약 · 따로 한 줄이 아니다(2026-12-25 새 모양). 쓰는 도구(문서 · 브라우저)는 시트에
  assert.match(screen, /\{href \? <ChevronRight [^>]*data-explore-chevron="" \/> : <span className=\{styles\.soon\} data-explore-soon="">\{EXPLORE_SOON\}<\/span>\}/, "없으면 '준비 중' 표시(눌리지 않는다)");
  assert.match(screen, /const EXPLORE_SOON = "준비 중";/);
  for (const [name, source] of [["목록", screen], ["상세 시트", sheet]] as const) assert.equal(source.split("/plan/talk").length, 1, `${name}이 채팅 주소를 직접 만들지 않는다`);
  // 줄 = 상세 시트를 여는 것뿐. 줄로 일이 시작되지 않는다(맡기기는 시트 단추에서 한 번 더 누른다)
  assert.deepEqual([...screen.matchAll(/onClick=\{[^}]*\}/g)].map((match) => match[0]).filter((handler) => /task/.test(handler)), ["onClick={() => show(task)}"], "줄을 누르면 상세 시트만 연다");
  assert.match(screen, /const show = \(task: ExploreTask\) => \{ setOpen\(task\); taste\.learn\([^;]*\); taste\.read\([^;]*\); \};/, "여는 일 = 시트 열기 + 이 기기에서 배우기(대화로 가지 않는다)");
  assert.match(screen, /onClick=\{\(\) => show\(recent\)\}/, "최근에 본 일도 시트만 연다");
  assert.match(sheet, /const href = exploreStartHref\(task\);/, "시트의 맡기기 단추는 표의 함수로 주소를 정한다");
  assert.match(sheet, new RegExp(`href \\? <a href=\\{href\\}[^\\n]*?>${own("explore.sheetButton")}</a> : <span[^>]*>준비 중</span>`), "시트 단추 글은 우리 모양 표 · 준비 중인 일은 시트에서도 눌리지 않는다");
  assert.match(sheet, /<dialog /, "시트는 dialog(초점이 안에서 돌고 Esc 로 닫힌다)");
  assert.match(sheet, /showModal\(\)/, "막(바깥) 위에 뜬다");
  assert.match(sheet, /if \(event\.target === event\.currentTarget\) onClose\(\)/, "바깥(막)을 누르면 닫힌다(실측)");
  assert.match(sheet, /onCancel=\{\(event\) => \{ event\.preventDefault\(\); if \(whole\) show\(false\); else onClose\(\); \}\}/, "Esc 로도 닫힌다(예시 전체를 보던 중이면 시트로 돌아온다)");
}

// ── (f) 시트의 번호 목록은 작업 설명서에서만 · 이모지 표는 참고 판(운영자)에서만 쓴다 ──
{
  assert.ok(!/emoji|EMOJI/.test(read("app/plan/explore/Explore.tsx") + read("app/plan/explore/ExploreSheet.tsx")), "본 화면 · 시트에는 이모지를 그리지 않는다(2026-12-25)");
  for (const chip of EXPLORE_CHIPS) assert.ok(chip.emoji && [...chip.emoji].length <= 3, `칩 '${chip.label}': 앞에 이모지 하나(실측 2-4)`);
  for (const task of EXPLORE_TASKS) assert.ok(EXPLORE_TASK_EMOJI[task.id], `${task.id}: 목록 줄 왼쪽 이모지(40 칸)가 있다 — 일감을 더하면 EXPLORE_TASK_EMOJI 에도 더한다`);
  for (const id of Object.keys(EXPLORE_TASK_EMOJI)) assert.ok(EXPLORE_TASKS.some((task) => task.id === id), `이모지 표에 없는 일감(${id})이 없다`);
  const page = read("app/plan/explore/page.tsx");
  assert.match(page, /AGENT_RECIPES\.find\(\(recipe\) => recipe\.id === task\.recipeId\)\?\.customerActions/, "시트의 '직접 하실 일'은 작업 설명서의 손님 몫 그대로(지어내지 않는다)");
  assert.match(read("app/plan/explore/Explore.tsx"), /steps=\{selfSteps\[open\.id\] \?\? \[\]\}/, "설명서가 없는 일은 번호 목록이 없다");
  // 참고 앱의 집계 · 인기 묶음('n명이 맡겼어요' · '실시간 인기')은 실제 집계가 없어 만들지 않는다 — (c) 와 같은 규칙
  assert.ok(!/맡겼어요|실시간|인기/.test(read("app/plan/explore/Explore.tsx").replace(/\/\*[\s\S]*?\*\//g, "")), "집계 · 인기 묶음 글이 없다");
}

// ── (c) 지어낸 숫자 · 후기가 없다 ──
{
  const ALLOWED = ["id", "category", "title", "line", "say", "status", "tools", "featured", "recipeId", "selfSubmit"];
  for (const task of EXPLORE_TASKS) for (const key of Object.keys(task)) assert.ok(ALLOWED.includes(key), `${task.id}: 표에 없는 칸 '${key}' — 집계 · 후기 칸은 실제 집계가 생기기 전에는 넣지 않는다`);
  const source = read("lib/explore/tasks.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.ok(!/\b(count|users|requests|requested|rating|stars|reviews?|popular|rank|likes|uses)\b\s*[:?]/i.test(source), "일감 표에 집계 · 별점 · 후기 · 순위 칸이 없다");
  const BRAG = /\d[\d,.]*\s*(명|분|건|회|곳|개 사|%|만)|요청했|이용했|사용했|후기|별점|인기|많이 찾|1위|베스트|만족도|★|⭐/;
  for (const task of EXPLORE_TASKS) assert.ok(!BRAG.test(`${task.title} ${task.line}`), `${task.id}: 글에 숫자 자랑 · 후기 말이 없다 — ${task.title} / ${task.line}`);
  const screen = read("app/plan/explore/Explore.tsx").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!BRAG.test(screen), "화면 글에 숫자 자랑 · 후기 말이 없다");
  assert.ok(!/toLocaleString|Math\.random|\.length\}\s*(명|건)/.test(screen), "화면이 숫자를 만들어 내지 않는다");
}

// ── (d) 표시가 실제와 맞는다(범용 엔진 기준) ──
{
  for (const task of ready) for (const tool of task.tools) assert.ok(EXPLORE_TOOLS[tool].open, `${task.id}: 지금 되는 일인데 아직 열리지 않은 도구(${EXPLORE_TOOLS[tool].label})가 필요하다`);
  for (const task of EXPLORE_TASKS) {
    if (!task.recipeId) continue;
    const recipe = AGENT_RECIPES.find((item) => item.id === task.recipeId);
    assert.ok(recipe, `${task.id}: 작업 설명서 ${task.recipeId} 가 있다`);
    assert.equal(task.status, recipe!.status === "ready" ? "ready" : "soon", `${task.id}: 작업 설명서(${recipe!.status})와 표시가 같다 — 대화 AI 는 준비 중인 설명서의 일을 "준비하고 있어요"라고 답한다`);
  }
  // 설명서가 없는 지금 되는 일이 준비 중인 설명서와 같은 일이면 대화가 "준비하고 있어요"로 멈춘다 — 이름이 겹치면 안 된다
  const squash = (value: string) => value.replace(/[\s.,·()]/g, "");
  for (const task of ready) for (const recipe of AGENT_RECIPES.filter((item) => item.status !== "ready")) assert.notEqual(squash(task.title), squash(recipe.title), `${task.id}: 준비 중인 설명서 '${recipe.title}' 와 같은 일이다`);
  // 도구가 열렸다는 표시는 코드 · 운영 설정이 증명한다
  assert.equal(EXPLORE_TOOLS.doc.open && EXPLORE_TOOLS.browser.open, true, "문서 · 브라우저는 열려 있다");
  assert.equal(EXPLORE_TOOLS.attachment.open, /"TALK_EXTRAS_OPEN":\s*"1"/.test(read("wrangler.jsonc")) && existsSync(new URL("../app/plan/talk/TalkAttachMenu.tsx", import.meta.url)), "첨부 읽기는 운영 설정(TALK_EXTRAS_OPEN=1) + 대화의 첨부 메뉴가 있을 때만 열림");
  assert.equal(EXPLORE_TOOLS.phone.open, false, "전화는 아직 닫혀 있다(회선 계약이 먼저)");
  assert.equal(EXPLORE_TOOLS.booking.open, false, "예약 도구는 아직 닫혀 있다");
  assert.ok(Object.values(EXPLORE_TOOLS).some((tool) => !tool.open), "아직 열리지 않은 도구가 표에 있다(전화 · 예약)");
  // 브라우저로 결제 · 주문 · 신청 · 제출 · 계약까지 가는 일은 승인 카드에서 멈춘다 — 손님 몫을 글로 밝힌다(selfSubmit)
  for (const task of EXPLORE_TASKS) if (task.tools.includes("browser") && /(결제|주문|신청|제출|계약|발행)\s?(해|하|까지|을 넣|넣|준비)/.test(`${task.say} ${task.title}`)) assert.ok(task.selfSubmit && /직접/.test(task.line), `${task.id}: 브라우저로 되돌리기 어려운 걸음까지 가는 일 — 설명에 '…는 직접'`);
  // 준비 중인 일은 닫힌 도구가 필요하거나, 준비 중인 설명서의 일이다(까닭 없는 준비 중이 없다)
  for (const task of soon) {
    const recipe = AGENT_RECIPES.find((item) => item.id === task.recipeId);
    assert.ok(task.tools.some((tool) => !EXPLORE_TOOLS[tool].open) || (recipe && recipe.status !== "ready"), `${task.id}: 준비 중인 까닭(닫힌 도구 · 준비 중 설명서)이 없다 — 지금 되는 일로 바꾼다`);
  }
}

// ── (g) 사업하는 사람의 길 — 단계 순서 · 빈 단계 없음 ──
{
  assert.deepEqual(EXPLORE_CATEGORIES.map((category) => category.id), ["idea", "setup", "money", "product", "sell", "promo", "customer", "ops", "staff", "paper", "grow"], "단계 순서: 아이디어 → 등록 → 돈 → 상품 → 판매 → 홍보 → 손님 → 운영 → 직원 → 서류 → 키우기 · 정리");
  assert.equal(EXPLORE_CHIPS[0].id, "featured", "'추천'이 맨 앞");
  assert.equal(EXPLORE_CHIPS.at(-1)!.id, "all", "'전체'가 맨 뒤");
  for (const category of EXPLORE_CATEGORIES) assert.ok(exploreTasksIn(category.id).some((task) => task.status === "ready"), `${category.label}: 지금 되는 일이 하나 이상(빈 단계 없음)`);
  assert.equal(new Set(Object.values(EXPLORE_TASK_EMOJI)).size, Object.keys(EXPLORE_TASK_EMOJI).length, "일감 이모지가 겹치지 않는다(줄을 이모지로 구별)");
  assert.ok(EXPLORE_TASKS.length >= 56, `일감 56개 이상 — 단계마다 빈칸 없이(${EXPLORE_TASKS.length}개)`);
}

// ── (e) 제출 · 결제는 직접 ──
{
  const SELF = /제출|결제|신고|신청|납부|발행|계약|주문|예약|송금/;
  for (const task of EXPLORE_TASKS) {
    if (task.selfSubmit) assert.match(task.line, /직접/, `${task.id}: 제출 · 결제가 들어가는 일은 설명에 '직접'을 밝힌다 — ${task.line}`);
    // 거꾸로 — 작업 설명서에 손님이 직접 하는 제출 · 결제가 적힌 일은 표시가 붙어 있어야 한다(표시는 설명서에서 나온다)
    const actions = AGENT_RECIPES.find((item) => item.id === task.recipeId)?.customerActions ?? [];
    if (actions.some((action) => /제출|결제|납부|발행|서명|계약|신고/.test(action))) assert.ok(task.selfSubmit, `${task.id}: 작업 설명서에 손님이 직접 하는 일(${actions.join(" · ")})이 있다 — selfSubmit 을 붙이고 설명에 '직접'을 밝힌다`);
  }
  assert.ok(EXPLORE_TASKS.filter((task) => task.selfSubmit).length >= 5 && EXPLORE_TASKS.some((task) => task.selfSubmit && SELF.test(task.line)), "제출 · 결제가 들어가는 일이 표에 있다(이 규칙이 실제로 돈다)");
}

// ── (j) 무료인 일은 결제를 말하지 않는다 — 무엇이 무료인지는 값 표가 정한다 ──
{
  const NAMES: Record<string, RegExp> = { plan: /계획서/, homepage: /홈페이지/ };
  const PAY = /결제|유료|구매|\d\s*원/, PAID_PART = /주소 연결|도메인/;
  const wrong = (text: string) => PAY.test(text) && !PAID_PART.test(text);
  // 이 규칙이 실제로 잡는지 — 고치기 전의 두 줄은 걸리고, 따로 돈이 드는 주소 연결 줄은 지나간다
  for (const bad of ["대화로 정리한 내용으로 계획서를 써요. 결제는 직접.", "홈페이지 초안을 열어요. 공개와 결제는 직접."]) assert.ok(wrong(bad), `잡아야 하는 줄: ${bad}`);
  assert.ok(!wrong("주소 연결이 필요하면 결제"), "따로 돈이 드는 주소 연결은 말해도 된다");
  for (const offer of PAID_OFFERS.filter((item) => !item.paid && item.tools.length > 0)) {
    const name = NAMES[offer.id];
    assert.ok(name, `${offer.id}: 무료인 일이 늘었다 — 이 규칙의 이름 표에 더한다`);
    const tasks = EXPLORE_TASKS.filter((task) => name.test(task.title));
    assert.ok(tasks.length > 0, `${offer.id}: 찾아보기에 그 일감이 있다`);
    for (const task of tasks) {
      const detail = EXPLORE_TASK_DETAILS[task.id];
      for (const text of [task.line, ...detail.does, ...detail.bring, ...detail.get, ...(detail.self ?? [])]) assert.ok(!wrong(text), `${task.id}: 무료인 일인데 결제를 말한다 — '${text}'`);
    }
  }
}

// ── (h) 일감 시트 자료 — 62개 모두 · 한 곳 · 그 일에 맞는 말 ──
{
  const ids = new Set(EXPLORE_TASKS.map((task) => task.id));
  assert.deepEqual(Object.keys(EXPLORE_TASK_DETAILS).sort(), [...ids].sort(), "일감마다 시트 자료가 하나씩(빠진 일감도 표에 없는 번호도 없다)");
  const line = (where: string, text: string) => assert.ok(typeof text === "string" && text.trim().length >= 2 && text.length <= 40 && !text.includes("\n"), `${where}: 한 줄(2~40자) — '${text}'`);
  // 지어낸 숫자 · 장담 · 자랑 — 몇 분이면 · 100% · 1위 · 누구나 · 보장 · 완벽 · 최고
  const BRAG = /\d+\s*(분|초|시간)\s*(이면|만에|안에)|100%|1위|[0-9,]+\s*명|별점|후기|누구나|보장|완벽|최고|무조건|확실히|반드시/;
  const count = new Map<string, number>();
  for (const task of EXPLORE_TASKS) {
    const detail = EXPLORE_TASK_DETAILS[task.id];
    const parts: Array<[string, readonly string[], number, number]> = [["does", detail.does, 2, 4], ["bring", detail.bring, 1, 4], ["get", detail.get, 1, 3]];
    if (detail.self) parts.push(["self", detail.self, 1, 4]);
    for (const [name, list, min, max] of parts) {
      assert.ok(list.length >= min && list.length <= max, `${task.id}.${name}: ${min}~${max}줄(${list.length}줄)`);
      assert.equal(new Set(list).size, list.length, `${task.id}.${name}: 줄이 겹치지 않는다`);
      for (const text of list) {
        line(`${task.id}.${name}`, text);
        assert.ok(!BRAG.test(text), `${task.id}.${name}: 지어낸 숫자 · 장담 · 자랑이 없다 — '${text}'`);
        count.set(`${name}:${text}`, (count.get(`${name}:${text}`) ?? 0) + 1);
      }
    }
    // ④ 직접 하실 일 — '직접'이 걸린 일은 정확히 한 곳에(작업 설명서 손님 몫 XOR 자료). 설명서 손님 몫이 있으면 자료에 또 적지 않는다
    const actions = AGENT_RECIPES.find((item) => item.id === task.recipeId)?.customerActions ?? [];
    if (actions.length) assert.ok(!detail.self, `${task.id}: 작업 설명서에 손님 몫이 있다 — 자료(self)에 또 적지 않는다(한 곳)`);
    if (task.selfSubmit || /직접/.test(task.line)) assert.ok(actions.length > 0 || (detail.self?.length ?? 0) > 0, `${task.id}: 설명에 '직접'이 있다 — 시트에 '직접 하실 일'이 보여야 한다(설명서 손님 몫이나 자료 self)`);
    // 준비 중 ⇔ 까닭 + 대신 할 일(지금 되는 일 1~3개)
    if (task.status === "soon") {
      assert.ok(detail.soon, `${task.id}: 준비 중인 일은 왜 아직인지 + 대신 할 일이 있다`);
      line(`${task.id}.soon.why`, detail.soon!.why);
      assert.ok(detail.soon!.instead.length >= 1 && detail.soon!.instead.length <= 3, `${task.id}: 대신 할 일 1~3개`);
      for (const id of detail.soon!.instead) {
        const alt = EXPLORE_TASKS.find((item) => item.id === id);
        assert.ok(alt && alt.status === "ready" && exploreStartHref(alt), `${task.id}: 대신 할 일 ${id} 은 표에 있는 '지금 되는 일'`);
        assert.notEqual(id, task.id, `${task.id}: 자기 자신을 대신 할 일로 걸지 않는다`);
      }
    } else assert.ok(!detail.soon, `${task.id}: 지금 되는 일에는 '준비 중' 까닭이 없다`);
  }
  // 복사 붙이기 금지 — 해 드리는 일은 일감마다 다르다, 미리 알려 줄 것 · 받는 것은 3곳까지
  for (const [key, n] of count) {
    if (key.startsWith("does:")) assert.equal(n, 1, `해 드리는 일 한 줄이 여러 일감에 되풀이된다 — ${key.slice(5)}`);
    else assert.ok(n <= 3, `같은 줄이 ${n}개 일감에 되풀이된다(3곳까지) — ${key}`);
  }
  for (const tool of Object.keys(EXPLORE_TOOLS) as Array<keyof typeof EXPLORE_TOOLS>) line(`도구 ${tool}`, EXPLORE_TOOL_LINE[tool]);
  for (const [key, text] of Object.entries(EXPLORE_SHEET_TEXT)) assert.ok(text.length >= 3 && text.length <= 28, `시트 소제목 ${key}: 짧게`);
  // 시트 소스 — 다섯 칸을 그린다 · 대신 할 일은 단추(링크 아님) · 맡기기 링크는 하나 · 열면 초점은 제목
  const sheet = read("app/plan/explore/ExploreSheet.tsx");
  for (const part of ["does", "bring", "get", "self", "tools"]) assert.match(sheet, new RegExp(`data-explore-sheet-part="${part}"`), `시트가 '${part}' 칸을 그린다`);
  assert.match(sheet, /<button type="button"[^>]*onClick=\{\(\) => onPick\(item\)\}[^>]*data-explore-sheet-instead=/, "대신 할 일은 그 일의 시트로 바꾸는 단추(링크가 아니다 — 준비 중 시트에는 링크가 없다)");
  assert.equal((sheet.match(/<a\b/g) ?? []).length, 2, "시트의 링크는 [이 일 맡기기]와 예시 그림 둘뿐");
  assert.match(sheet, /const sample = href \? detail\?\.sample/, "예시 그림도 준비 중 시트에는 없다(어느 일에 붙는지는 scripts/rule-sample-links.test.ts)");
  assert.match(sheet, /const self = steps\.length \? steps : detail\?\.self \?\? \[\]/, "④는 설명서 손님 몫이 정본, 없으면 자료");
  assert.match(sheet, /titleRef\.current\?\.focus\(/, "열면 초점은 맨 위 제목");
  assert.match(read("app/plan/explore/Explore.tsx"), /<ExploreSheet key=\{open\.id\}[^\n]*onPick=\{show\}/, "대신 할 일을 누르면 그 일의 시트로 바뀐다(새로 그린다)");
}

// ── (i) 보기 주소 ──
{
  for (const hash of ["#showcase", "#showcase/mine", "#showcase#showcase", "#showcase/mine#showcase"]) assert.equal(exploreViewOf(hash), "showcase", `${hash}: 사업 구경`);
  for (const hash of ["", "#", "#showcases", "#tasks", "#show"]) assert.equal(exploreViewOf(hash), "tasks", `${hash}: 맡길 일`);
  assert.equal(exploreCleanHash("#showcase#showcase"), "#showcase", "겹친 해시는 하나로");
  assert.equal(exploreCleanHash("#showcase/mine"), "#showcase/mine");
  assert.equal(exploreCleanHash("#showcase/mine#showcase"), "#showcase/mine");
}

// ── 화면 틀 — 기존 채팅과 같은 틀 · 로딩 모양 · 문 ──
{
  const page = read("app/plan/explore/page.tsx");
  assert.match(page, /talkPageGate\(\)/, "자율 채팅과 같은 문을 쓴다(꺼져 있거나 운영자가 아니면 없는 화면)");
  assert.match(page, /notFound\(\)/, "문이 닫혀 있으면 404");
  assert.ok(existsSync(new URL("../app/plan/explore/loading.tsx", import.meta.url)), "로딩 모양이 있다");
  const shell = read("components/talk-side-screen.tsx");
  assert.match(shell, /import \{ TalkFrame(, type TalkHeadAction)? \} from "..\/app\/plan\/talk\/TalkFrame"/, "기존 채팅과 같은 화면 틀(TalkFrame)을 그대로 쓴다(머리줄 오른쪽 원 타입만 같이)");
  const css = read("components/talk-side-screen.module.css") + read("app/plan/explore/explore.module.css");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "색은 토큰(--app-*)만 쓴다");
  // 경쟁 제품의 이름 · 문구를 가져오지 않는다
  for (const path of ["lib/explore/tasks.ts", "app/plan/explore/Explore.tsx", "app/plan/explore/ExploreSheet.tsx", "app/plan/explore/explore.module.css", "app/plan/explore/page.tsx", "components/talk-side-screen.tsx"]) assert.ok(!/\uD53C\uD074|p[i]ckle/i.test(read(path)), `${path}: 경쟁 제품 이름이 없다`);
}

console.log(`explore-tasks: ok (일감 ${EXPLORE_TASKS.length}개 — 지금 되는 일 ${ready.length} · 준비 중 ${soon.length})`);
