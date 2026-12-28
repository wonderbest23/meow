import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STUDIO_TABS, STUDIO_TAB_LABELS, studioTabLabel, isEntryMode, isStudioTab, newChatEntryHref, newChatHref, stepForStudioTab, studioChatComplete, studioChips, studioEntryHref, studioHref, studioLockedStep, studioNewHref, studioRedirectHref, studioStatusText, studioSteps, studioSwitchUrl, studioTabForStep, studioTabParam, studioTarget } from "../lib/plan-builder/studio";
import { businessChatHref, documentHref, workspaceHref } from "../lib/plan-builder/business-hub";
import { careHref, homepageHref, launchHref } from "../lib/plan-builder/journey";
import { JOURNEY_ORDER, journeyPrepLabel } from "../lib/plan-builder/journey-steps";
import { readLandingIdea } from "../lib/plan-builder/landing-idea";

/** 스튜디오 시안(캡처 project-pc)의 새로고침 + 페이지 선택 알약 폭 — 프로필 실측 표(lib/measured/registry.json)의 같은 숫자와 상관없는 값 */
const SELECT_PILL = 256;
const id = "business / 1";
const origin = "http://localhost:8083";

/* 작업실 주소 — 사업 · 탭 · 실어 나르는 값 · 해시 */
{
  const url = new URL(studioHref(id, "chat", { start: "1" }), origin);
  assert.equal(url.pathname, "/plan/studio");
  assert.equal(url.searchParams.get("planId"), id);
  assert.equal(url.searchParams.get("tab"), "chat");
  assert.equal(url.searchParams.get("start"), "1");
  assert.equal(new URL(studioHref(id), origin).searchParams.get("tab"), "chat", "탭을 안 주면 대화");
  // extra 가 planId·tab 을 덮어쓰지 못한다
  const guarded = new URL(studioHref(id, "plan", { planId: "other", tab: "homepage", edit: "facts" }, "sec-2"), origin);
  assert.equal(guarded.searchParams.get("planId"), id);
  assert.equal(guarded.searchParams.get("tab"), "plan");
  assert.equal(guarded.searchParams.get("edit"), "facts");
  assert.equal(guarded.hash, "#sec-2");
  assert.equal(new URL(studioHref(id, "plan", {}, "#sec-3"), origin).hash, "#sec-3");
}

/* 예전 화면 주소 → 탭 (주소 만드는 함수 그대로) */
assert.deepEqual(studioTarget(businessChatHref(id), id, origin), { tab: "chat", params: {}, hash: "" });
assert.deepEqual(studioTarget(documentHref(id), id, origin), { tab: "plan", params: {}, hash: "" });
assert.deepEqual(studioTarget(homepageHref(id), id, origin), { tab: "homepage", params: {}, hash: "" });
assert.deepEqual(studioTarget(launchHref(id), id, origin), { tab: "operations", params: {}, hash: "" }, "시작 준비는 유지보수 칸 안에 있다");
assert.deepEqual(studioTarget(careHref(id), id, origin), { tab: "operations", params: {}, hash: "" });
assert.equal(studioTarget(workspaceHref(id), id, origin)?.tab, "operations", "탭 없는 사업 관리 주소는 유지보수(시작 준비를 담는다)");
assert.equal(studioTarget(`${workspaceHref(id)}&tab=action`, id, origin)?.tab, "operations");
assert.equal(studioTarget(`/plan/studio?planId=${id}&tab=launch`, id, origin)?.tab, "operations", "예전 작업실 주소 tab=launch 는 유지보수로");
assert.equal(studioTabParam("launch"), "operations");
assert.equal(studioTabParam("nope"), null);
assert.equal(studioTarget(`${workspaceHref(id)}&tab=summary`, id, origin), null, "작업실에 없는 사업 요약 탭은 예전 화면으로");
assert.equal(studioTarget(`${workspaceHref(id)}&tab=documents`, id, origin), null);
assert.equal(studioTarget(`/plan/document/?planId=${encodeURIComponent(id)}`, id, origin)?.tab, "plan", "끝의 / 는 같은 화면");

/* 각 칸이 읽는 값(edit · start · step · prompt)과 해시를 그대로 실어 나른다 */
assert.deepEqual(studioTarget(`/plan/document?planId=${encodeURIComponent(id)}&edit=facts#sec-4`, id, origin), { tab: "plan", params: { edit: "facts" }, hash: "#sec-4" });
assert.deepEqual(studioTarget(`/plan/chat?planId=${encodeURIComponent(id)}&start=1`, id, origin), { tab: "chat", params: { start: "1" }, hash: "" });
assert.deepEqual(studioTarget(`/plan/chat?planId=${encodeURIComponent(id)}&edit=chat`, id, origin), { tab: "chat", params: { edit: "chat" }, hash: "" });
assert.deepEqual(studioTarget(`${careHref(id)}&step=marketing`, id, origin), { tab: "operations", params: { step: "marketing" }, hash: "" });
assert.deepEqual(studioTarget(`${launchHref(id)}&step=marketing`, id, origin), { tab: "operations", params: { step: "marketing" }, hash: "" });
assert.deepEqual(studioTarget(businessChatHref(id, "상품을 다듬어 주세요"), id, origin), { tab: "chat", params: { prompt: "상품을 다듬어 주세요" }, hash: "" });
assert.equal(studioTarget(`${origin}/plan/homepage?planId=${encodeURIComponent(id)}`, id, origin)?.tab, "homepage", "같은 사이트의 전체 주소도");

/* 작업실 주소끼리는 탭만 */
assert.deepEqual(studioTarget(studioHref(id, "homepage"), id, origin), { tab: "homepage", params: {}, hash: "" });
assert.equal(studioTarget(`/plan/studio?planId=${encodeURIComponent(id)}&tab=unknown`, id, origin)?.tab, "chat");

/* 다른 사업 · 새 사업 · 결제 · 계정 · 바깥 주소는 실제로 이동(null) */
assert.equal(studioTarget(documentHref("other"), id, origin), null, "다른 사업");
assert.equal(studioTarget(studioHref("other", "plan"), id, origin), null, "다른 사업의 작업실");
assert.equal(studioTarget("/plan/chat?new=1", id, origin), null, "새 사업");
assert.equal(studioTarget("/plan/document", id, origin), null, "사업 없는 주소");
assert.equal(studioTarget(documentHref(id), "", origin), null, "작업실 사업이 비었으면");
assert.equal(studioTarget(`/plan/pay?planId=${encodeURIComponent(id)}&product=plan`, id, origin), null, "결제");
assert.equal(studioTarget(`/plan/pay/result?planId=${encodeURIComponent(id)}`, id, origin), null, "결제 결과");
assert.equal(studioTarget(`/account?next=${encodeURIComponent(documentHref(id))}`, id, origin), null, "계정");
assert.equal(studioTarget("/plan", id, origin), null, "내 사업 목록");
assert.equal(studioTarget(`/plan/inquiries?planId=${encodeURIComponent(id)}`, id, origin), null, "손님 문의");
assert.equal(studioTarget(`https://example.com/plan/document?planId=${encodeURIComponent(id)}`, id, origin), null, "바깥 사이트");
assert.equal(studioTarget("http://[::1", id, origin), null, "고장 난 주소");

/* 예전 화면 → 작업실 입구 */
assert.equal(studioEntryHref(`/plan/document?planId=a&edit=facts#sec-2`, origin), "/plan/studio?planId=a&tab=plan&edit=facts#sec-2");
assert.equal(studioEntryHref(careHref("a"), origin), "/plan/studio?planId=a&tab=operations");
assert.equal(studioEntryHref(workspaceHref("a"), origin), "/plan/studio?planId=a&tab=operations");
assert.equal(studioEntryHref("/plan/chat?new=1", origin), null);
assert.equal(studioEntryHref("/plan/pay?planId=a", origin), null);

/* 탭을 바꾼 뒤의 주소 — 앞 링크의 값(edit · step · start · prompt)과 해시는 남기지 않는다 */
{
  const base = `/plan/studio?planId=${encodeURIComponent(id)}`;
  const read = (href: string) => new URL(href, origin);
  // 링크로 계획서 고치기 → 그 링크의 값과 해시만
  const facts = read(studioSwitchUrl(`${base}&tab=launch&step=marketing&start=1#old`, "plan", { params: { edit: "facts" }, hash: "#sec-2" }));
  assert.equal(facts.searchParams.get("tab"), "plan");
  assert.equal(facts.searchParams.get("edit"), "facts");
  assert.equal(facts.searchParams.get("step"), null, "앞 링크의 step 은 지운다");
  assert.equal(facts.searchParams.get("start"), null, "앞 링크의 start 는 지운다");
  assert.equal(facts.hash, "#sec-2");
  assert.equal(facts.searchParams.get("planId"), id, "사업은 그대로");
  // 탭을 그냥 누르면 링크 값과 해시를 모두 지운다
  const plain = read(studioSwitchUrl(`${base}&tab=plan&edit=facts#sec-2`, "homepage"));
  assert.equal(plain.searchParams.get("tab"), "homepage");
  assert.equal(plain.searchParams.get("edit"), null);
  assert.equal(plain.hash, "");
  // 다른 링크로 바꾸면 앞 링크의 해시·값은 남지 않는다
  const step = read(studioSwitchUrl(`${base}&tab=plan&edit=facts#sec-2`, "operations", { params: { step: "marketing" }, hash: "" }));
  assert.deepEqual([...step.searchParams.keys()].sort(), ["planId", "step", "tab"]);
  assert.equal(step.hash, "");
  // 대화 수정 모드(edit=chat)는 대화 칸이 살아 있는 상태라 탭을 바꿔도 남는다 — 링크가 edit 를 새로 주면 그 값
  assert.equal(read(studioSwitchUrl(`${base}&tab=chat&edit=chat`, "plan")).searchParams.get("edit"), "chat");
  assert.equal(read(studioSwitchUrl(`${base}&tab=chat&edit=chat`, "plan", { params: { edit: "facts" }, hash: "" })).searchParams.get("edit"), "facts");
  // 링크가 planId·tab 을 덮어쓰지 못한다 · 작업실과 상관없는 값(new 등)은 건드리지 않는다
  const guarded = read(studioSwitchUrl(`${base}&tab=chat&new=1`, "plan", { params: { planId: "other", tab: "homepage" }, hash: "" }));
  assert.equal(guarded.searchParams.get("planId"), id);
  assert.equal(guarded.searchParams.get("tab"), "plan");
  assert.equal(guarded.searchParams.get("new"), "1");
  // 경로 + 쿼리 + 해시만 돌려준다(replaceState 용)
  assert.ok(studioSwitchUrl(`${origin}${base}&tab=chat`, "plan").startsWith("/plan/studio?"));
}

/* 탭 목록 · 단계 ↔ 탭 */
assert.deepEqual([...STUDIO_TABS], ["chat", "plan", "homepage", "operations"]);
assert.ok(isStudioTab("plan") && !isStudioTab("care") && !isStudioTab(null));
/* 시작 준비는 유지보수 칸 안에 있어 되돌리면 유지보수다 */
for (const step of JOURNEY_ORDER) assert.equal(stepForStudioTab(studioTabForStep(step)), step === "launch" ? "care" : step, step);
assert.deepEqual(JOURNEY_ORDER.map(studioTabForStep), ["chat", "plan", "homepage", "operations", "operations"]);

/* 작업실 화면 — 소스 점검(브라우저 없이 확인할 수 있는 약속만) */
{
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const studio = read("../app/plan/studio/Studio.tsx");
  const studioCss = read("../app/plan/studio/Studio.module.css");
  const documentSource = read("../app/plan/document/DocumentWorkspace.tsx");
  // 링크로 칸을 열 때마다 그 칸의 이동 번호가 오른다 — 이미 보이는 계획서 칸도 edit=facts · #sec- 를 다시 읽는다
  assert.match(studio, /if \(options\.link\) setNavSeq\(/);
  assert.match(studio, /nav=\{navSeq\[id\] \?\? 0\}/);
  assert.match(documentSource, /\}, \[factEntry, paneActive, paneNav\]\);/);
  assert.match(documentSource, /\}, \[grouped\.length, paneActive, paneNav\]\);/);
  // 탭 주소는 studioSwitchUrl 하나로 만든다(앞 링크의 값이 쌓이지 않게)
  assert.match(studio, /const nextUrl = studioSwitchUrl\(window\.location\.href, next, options\.link\);/);
  // 찾지 못한 사업은 작업실에서 한 번만 알린다 — 칸마다 따로 그리지 않는다
  assert.equal((studio.match(/<MissingBusinessBody \/>/g) ?? []).length, 1);
  assert.match(studio, /\{missing \? <div className=\{styles\.missingNote\}>/);
  // 칸 안의 아무 요소나 늘리지 않는다 — 칸 본문 자리와 각 화면의 작업실 루트만
  assert.ok(!/\.pane > :not\(\.paneHeading\)/.test(studioCss), "칸 안의 아무 요소나 늘리면 단추가 칸 높이만큼 커진다");
  assert.match(studioCss, /\.paneBody > \[data-embedded\] \{ flex:1 1 auto; min-height:0; \}/);
  // 예전 화면 머리줄 — 단추가 함께 있으면 좁은 화면에서 입구 링크를 접는다
  assert.match(studioCss, /@media \(max-width:560px\) \{ \.entryLink\[data-with-actions\] \{ display:none; \}/);
  // 작업실 안 계획서 사업명은 h2(작업실 머리줄의 사업명이 h1)
  assert.match(documentSource, /<DocumentReadHeading level=\{pane \? 2 : 1\}/);
}

/* 2단계: 예전 화면 → 작업실(예전 화면 감싸기의 router.replace) */
{
  const enc = encodeURIComponent(id);
  // 같은 사업의 예전 화면 — 결제 · 메일 링크의 값(start · step · edit · #sec-)이 그대로 탭으로 이어진다
  assert.equal(studioRedirectHref(`/plan/chat?planId=${enc}&start=1`, origin), studioHref(id, "chat", { start: "1" }), "결제 결과의 작성 시작");
  assert.equal(studioRedirectHref(`/plan/document?planId=a&edit=facts#sec-2`, origin), "/plan/studio?planId=a&tab=plan&edit=facts#sec-2");
  assert.equal(studioRedirectHref(homepageHref("a"), origin), "/plan/studio?planId=a&tab=homepage", "손님 문의 알림 메일");
  assert.equal(studioRedirectHref(careHref("a"), origin), "/plan/studio?planId=a&tab=operations", "주간 리포트 메일");
  assert.equal(studioRedirectHref(`${launchHref("a")}&step=marketing`, origin), "/plan/studio?planId=a&tab=operations&step=marketing");
  assert.equal(studioRedirectHref(`${workspaceHref("a")}&tab=action`, origin), "/plan/studio?planId=a&tab=operations");
  // 사업 관리의 요약 · 문서 탭과 탭 없는 주소(기본이 사업 요약)는 작업실에 없어 그대로
  assert.equal(studioRedirectHref(workspaceHref("a"), origin), null, "탭 없는 사업 관리 = 사업 요약");
  assert.equal(studioRedirectHref(`${workspaceHref("a")}&tab=summary`, origin), null);
  assert.equal(studioRedirectHref(`${workspaceHref("a")}&tab=documents`, origin), null);
  // ?classic=1 이면 예전 화면 그대로
  assert.equal(studioRedirectHref(`/plan/document?planId=a&classic=1`, origin), null);
  assert.equal(studioRedirectHref(`/plan/chat?new=1&classic=1`, origin), null);
  // 새 대화 — idea · prompt · start 를 그대로 싣고 작업실 새 대화로(탭 · classic 은 싣지 않는다)
  assert.equal(studioRedirectHref("/plan/chat?new=1", origin), "/plan/studio?new=1");
  {
    const carried = new URL(studioRedirectHref(`/plan/chat?new=1&idea=${encodeURIComponent("무인 김밥 판매점")}`, origin)!, origin);
    assert.equal(carried.pathname, "/plan/studio");
    assert.equal(carried.searchParams.get("new"), "1");
    assert.equal(readLandingIdea(carried.search, null, Date.now())?.text, "무인 김밥 판매점", "작업실 대화 칸도 같은 방식으로 idea 를 읽는다");
  }
  assert.equal(studioRedirectHref("/plan/chat?prompt=x&start=1&tab=plan", origin), "/plan/studio?prompt=x&start=1");
  assert.equal(studioRedirectHref("/plan/chat", origin), "/plan/studio", "사업 없는 대화(최근 사업 이어 하기)도 작업실 대화 칸에서");
  assert.equal(studioRedirectHref("/plan/chat/?new=1", origin), "/plan/studio?new=1", "끝의 / 는 같은 화면");
  // 작업실과 상관없는 주소는 보내지 않는다
  for (const href of ["/plan", "/plan/document", "/plan/homepage", `/plan/pay?planId=a`, `/plan/pay/result?planId=a&product=plan`, "/plan/studio?planId=a", "/account", "/plan/inquiries?planId=a"]) assert.equal(studioRedirectHref(href, origin), null, href);
  // classic 은 작업실 주소에 싣지 않는다(입구 링크 · 탭 바꾸기)
  assert.equal(studioEntryHref("/plan/document?planId=a&classic=1", origin), "/plan/studio?planId=a&tab=plan");
  assert.deepEqual(studioTarget(`/plan/homepage?planId=${enc}&classic=1`, id, origin), { tab: "homepage", params: {}, hash: "" });
}

/* 2단계: 새 대화 주소 — 작업실이 켜져 있으면 작업실 새 대화, 아니면 예전 대화 화면 */
assert.equal(studioNewHref(), "/plan/studio?new=1");
assert.equal(studioNewHref({ idea: "반찬", planId: "x", tab: "plan", new: "0", prompt: "" }), `/plan/studio?new=1&idea=${encodeURIComponent("반찬")}`, "planId · tab · new 는 덮어쓰지 못하고 빈 값은 싣지 않는다");
assert.equal(newChatHref("", true), "/plan/studio?new=1");
assert.equal(new URL(newChatHref("무인 김밥 판매점", true), origin).searchParams.get("idea"), "무인 김밥 판매점");
assert.equal(new URL(newChatHref("무인 김밥 판매점", true), origin).pathname, "/plan/studio");
assert.equal(newChatHref("", false), "/plan/chat?new=1");
assert.equal(newChatHref("무인 김밥", false), `/plan/chat?new=1&idea=${encodeURIComponent("무인 김밥")}`);

/* 첫 화면 '어떤 사업이든' 카드 — 시작 방식(entry)을 실어 새 대화로. start=1(결제 뒤 작성 시작)과 이름이 겹치지 않는다 */
assert.equal(newChatEntryHref("operating", true), "/plan/studio?new=1&entry=operating");
assert.equal(newChatEntryHref("exploring", false), "/plan/chat?new=1&entry=exploring");
assert.equal(studioRedirectHref("/plan/chat?new=1&entry=startup", origin), "/plan/studio?new=1&entry=startup", "예전 대화 주소로 와도 시작 방식이 이어진다");
assert.ok(isEntryMode("startup") && !isEntryMode("1") && !isEntryMode(null));

/* 단계 이름은 한 곳(journey-steps) — 작업실 탭 · 머리줄 칩 · 부제가 같은 이름 */
assert.equal("launch" in STUDIO_TAB_LABELS, false, "시작 준비는 따로 탭이 없다");
assert.equal(journeyPrepLabel(), "준비·운영", "휴대폰 넷째 탭은 시작 준비와 유지보수를 함께 담는다");
assert.equal(journeyPrepLabel(true), "운영");
assert.equal(STUDIO_TAB_LABELS.plan, "사업계획서");
{
  /* 왼쪽 메뉴에서 사업을 누르면 바로 그 사업의 대화로 들어간다 — 단계 목록만 펼치는 단추가 아니다(대표 지적 2026-11-26) */
  const railSource = readFileSync(new URL("../app/plan/BusinessRailTree.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(railSource, /setOpenId|aria-expanded=\{open\}/, "사업 줄은 펼치기 단추가 아니다");
  assert.equal([...railSource.matchAll(/<Link className=\{styles\.planRow\}[^>]*href=\{planOpenHref\(plan\.id\)\}/g)].length, 2, "사업 줄은 그 사업의 대화로 가는 링크(두 모양 모두)");
  assert.match(railSource, /planOpenHref = \(id: string\) => \(STUDIO_REDIRECT \|\| pathname\.startsWith\(STUDIO_PATH\) \? studioHref\(id, "chat"\) : businessChatHref\(id\)\)/);
  /* 작업실 로딩은 화면 가운데 하나 — 칸마다 따로 그리지 않는다 */
  const studioSource = readFileSync(new URL("../app/plan/studio/Studio.tsx", import.meta.url), "utf8");
  assert.equal([...studioSource.matchAll(/<PlanLoading\b/g)].length, 1, "작업실은 로딩을 한 곳에서만 그린다");
  assert.match(studioSource, /\{studioLoading && <PlanLoading fill note="사업을 불러오고 있어요" \/>\}/);
  // 새 대화가 첫 메시지로 만든 사업은 서버 목록을 다시 읽는 동안 작업실을 덮지 않는다(2026-11-29: 첫 메시지 뒤 약 6초 동안 화면이 사라졌다)
  assert.match(studioSource, /const chatMade = startedFresh && !!planId && !isSamplePlan\(planId\);\n\s*const studioLoading = \(!ready && !fresh && !chatMade\) \|\| chatLoading;/);
  assert.match(studioSource, /if \(!ready && !\(\(fresh \|\| chatMade\) && lock\)\) return null;/);
  assert.match(readFileSync(new URL("../app/plan/chat/BusinessIntake.tsx", import.meta.url), "utf8"), /\(onLoadingChange \? null : <PlanLoading fill=\{!embedded\} note="대화를 불러오고 있어요" \/>\)/, "작업실 안의 대화 칸은 로딩을 따로 그리지 않는다");
  const studioCss = readFileSync(new URL("../app/plan/studio/Studio.module.css", import.meta.url), "utf8");
  assert.match(studioCss, /\.studio\[data-loading\] > \* \{ opacity:0; pointer-events:none; \}/, "불러오는 동안 칸을 숨긴다");
  assert.match(studioCss, /@media \(prefers-reduced-motion:reduce\) \{ \.studio > \* \{ transition:none; \} \.pane\[data-visible\] \{ animation:none; \} \}/, "움직임 줄이기면 바로 나타난다");
}
/* 넷째 칸 이름 — 홈페이지를 공개하기 전에는 그 칸에 시작 준비 할 일만 있어 '시작 준비'(운영 중이면 '운영 개선'), 공개하면 '유지보수' */
assert.equal(studioTabLabel("operations", { open: false }), "시작 준비", "공개 전 넷째 칸은 시작 준비");
assert.equal(studioTabLabel("operations", { open: false, operating: true }), "운영 개선", "운영 중인 사업의 공개 전 넷째 칸은 운영 개선");
assert.equal(studioTabLabel("operations", { open: true }), "유지보수", "공개한 뒤 넷째 칸은 유지보수");
assert.equal(studioTabLabel("plan", { open: false }), "사업계획서", "다른 칸 이름은 그대로");
{
  // 왼쪽 메뉴와 작업실이 같은 규칙을 쓴다 — 한쪽만 '유지보수'로 남으면 다시 헷갈린다
  const rail = readFileSync(new URL("../app/plan/BusinessRailTree.tsx", import.meta.url), "utf8");
  const studioSource = readFileSync(new URL("../app/plan/studio/Studio.tsx", import.meta.url), "utf8");
  assert.match(rail, /careAsLaunch = toStudio && homepage !== "published" && !isSamplePlan\(plan\.id\)/, "왼쪽 메뉴: 공개 전에는 넷째 줄을 시작 준비로");
  assert.match(studioSource, /careOpen = homepage === "published" \|\| isSamplePlan\(planId\)/, "작업실: 공개 전에는 넷째 칸을 시작 준비로");
  assert.doesNotMatch(studioSource, /STUDIO_TAB_LABELS/, "작업실 칸 이름은 studioTabLabel 한 곳에서");
}

/* 2단계: 머리줄 진행 단계 칩 · 부제 */
{
  type S = "done" | "active" | "todo";
  const steps = (chat: S, document: S, homepage: S, launch: S, care: S = "todo") => [
    { id: "chat" as const, state: chat }, { id: "document" as const, state: document }, { id: "homepage" as const, state: homepage },
    { id: "launch" as const, state: launch }, { id: "care" as const, state: care },
  ];
  const states = (list: ReturnType<typeof studioChips>) => list.map(chip => chip.state);
  assert.deepEqual(studioChips(null).map(chip => [chip.step, chip.tab, chip.label]), [["chat", "chat", "대화"], ["document", "plan", "계획서"], ["homepage", "homepage", "홈페이지"], ["launch", "operations", "시작 준비"]]);
  assert.deepEqual(states(studioChips(null)), ["current", "upcoming", "upcoming", "upcoming"], "새 대화는 대화가 지금 단계");
  assert.deepEqual(states(studioChips(steps("done", "active", "todo", "todo"))), ["done", "current", "upcoming", "upcoming"]);
  assert.deepEqual(states(studioChips(steps("done", "done", "active", "todo"))), ["done", "done", "current", "upcoming"]);
  assert.deepEqual(states(studioChips(steps("done", "done", "done", "todo", "active"))), ["done", "done", "done", "current"], "유지보수는 칩에 없다");
  assert.deepEqual(states(studioChips(steps("done", "done", "done", "done", "active"))), ["done", "done", "done", "done"]);
  assert.deepEqual(states(studioChips(steps("done", "done", "todo", "active"))), ["done", "done", "upcoming", "current"], "홈페이지를 건너뛰고 시작 준비 중");
  assert.equal(studioChips(null, true)[3].label, "운영 개선");

  const base = { homepage: null as "none" | "draft" | "published" | null };
  assert.equal(studioStatusText({ ...base, fresh: true, steps: null }), "대화 중");
  assert.equal(studioStatusText({ ...base, loading: true, steps: null }), "불러오는 중", "사업을 불러오는 동안 '대화 중'으로 미리 말하지 않는다");
  assert.equal(studioStatusText({ ...base, fresh: true, loading: true, steps: null }), "대화 중");
  assert.equal(studioStatusText({ ...base, steps: steps("active", "todo", "todo", "todo"), intake: { answered: 6, total: 14, complete: false } }), "대화 중 · 질문 7/14", "지금 묻는 질문 번호(답한 수 + 1) — 대화 칸의 '질문 7 / 14'와 같다");
  assert.equal(studioStatusText({ ...base, steps: steps("active", "todo", "todo", "todo"), intake: { answered: 14, total: 14, complete: false } }), "대화 중 · 질문 14/14", "질문 수를 넘지 않는다");
  assert.equal(studioStatusText({ ...base, steps: steps("active", "todo", "todo", "todo"), intake: { answered: 6, total: 14, complete: false }, questionCount: true }), "대화 중", "PC 는 대화 칸 진행 줄이 번호를 보여 머리줄은 되풀이하지 않는다(PC 점검 2026-10-24)");
  assert.equal(studioStatusText({ ...base, steps: steps("active", "todo", "todo", "todo"), intake: { answered: 14, total: 14, complete: true } }), "대화 중 · 마무리");
  assert.equal(studioStatusText({ ...base, steps: steps("active", "todo", "todo", "todo") }), "대화 중", "질문 진행을 모르면 숫자 없이");
  assert.equal(studioStatusText({ ...base, steps: steps("done", "active", "todo", "todo"), generation: { done: 6, total: 10, active: true, stalled: false } }), "사업계획서 만드는 중 · 6/10 항목");
  assert.equal(studioStatusText({ ...base, steps: steps("done", "active", "todo", "todo"), generation: { done: 6, total: 10, active: true, stalled: false }, generationCount: true }), "사업계획서 만드는 중", "같은 화면에 항목 수가 보이면(PC 대화 칸 · 계획서 칸 진행 카드) 머리줄은 수를 되풀이하지 않는다(r40 점검)");
  assert.equal(studioStatusText({ ...base, steps: steps("done", "active", "todo", "todo"), generation: { done: 6, total: 10, active: true, stalled: true } }), "사업계획서 · 6/10 항목에서 멈춤");
  assert.equal(studioStatusText({ ...base, steps: steps("done", "todo", "todo", "todo") }), "사업 방향 정리됨 · 계획서 만들 차례");
  assert.equal(studioStatusText({ ...base, steps: steps("done", "active", "todo", "todo"), documents: { done: 3, total: 10 } }), "사업계획서 · 3/10 항목");
  assert.equal(studioStatusText({ homepage: "draft", steps: steps("done", "done", "active", "todo") }), "홈페이지 · 공개 전");
  assert.equal(studioStatusText({ homepage: "published", steps: steps("done", "done", "done", "todo", "active") }), "홈페이지 공개 중 · 다음은 시작 준비", "공개 뒤에는 진행 단계 칩의 지금 단계(시작 준비)와 같게");
  assert.equal(studioStatusText({ homepage: "published", steps: steps("done", "done", "done", "done", "active") }), "홈페이지 · 공개 중", "시작 준비까지 마쳤으면 공개 상태만");
  assert.equal(studioStatusText({ homepage: "published", steps: steps("done", "done", "done", "active", "active"), launch: { done: 3, total: 9, configured: true } }), "시작 준비 · 3/9");
  assert.equal(studioStatusText({ homepage: "published", steps: steps("done", "done", "done", "active", "active"), launch: { done: 3, total: 9, configured: true }, operating: true }), "운영 개선 · 3/9");
  assert.equal(studioStatusText({ homepage: "none", steps: steps("done", "done", "todo", "todo") }), "문서 완성", "사업 목록 카드와 같은 말");
  // 여정 점검 2026-10-23 — 사업안 유무 · 다시 쓰기 · 보고 있는 칸
  assert.equal(studioStatusText({ ...base, steps: steps("done", "todo", "todo", "todo"), design: false, designRunning: true }), "사업 방향 정리 중", "정리하는 중에 '정리됨'이 아니다");
  assert.equal(studioStatusText({ ...base, steps: steps("done", "todo", "todo", "todo"), design: false }), "대화 중 · 마무리");
  assert.equal(studioStatusText({ ...base, steps: steps("done", "todo", "todo", "todo"), design: true }), "사업 방향 정리됨 · 계획서 만들 차례");
  assert.equal(studioStatusText({ homepage: "none", steps: steps("done", "done", "todo", "todo"), stale: true }), "수정 내용 반영 필요");
  assert.equal(studioStatusText({ homepage: "none", steps: steps("done", "done", "todo", "todo"), stale: true, generation: { done: 0, total: 10, active: true, stalled: false } }), "사업계획서 만드는 중 · 0/10 항목", "다시 쓰는 중");
  assert.equal(studioStatusText({ homepage: "draft", steps: steps("done", "done", "active", "todo"), tab: "operations" }), "시작 준비 · 시작 전", "공개 전 유지보수 칸은 시작 준비를 말한다");
  assert.equal(studioStatusText({ homepage: "published", steps: steps("done", "done", "done", "active", "active"), launch: { done: 2, total: 9, configured: true }, tab: "operations" }), "유지보수 · 실적과 개선 기록", "유지보수 칸에서 시작 준비 진행을 말하지 않는다");
  assert.equal(studioStatusText({ homepage: "draft", steps: steps("done", "done", "active", "todo"), tab: "plan" }), "", "끝난 계획서 칸은 머리줄 상태를 숨긴다(r37 — 칸 안이 이미 말한다)");
  assert.equal(studioStatusText({ homepage: "draft", steps: steps("done", "done", "active", "todo"), stale: true, tab: "plan" }), "사업계획서 · 수정 내용 반영 필요");
  assert.equal(studioStatusText({ homepage: "draft", steps: steps("done", "done", "active", "todo"), tab: "homepage" }), "", "홈페이지 공개 여부는 주소창 이름표 한 곳에서만(r37)");
  assert.equal(studioStatusText({ homepage: "draft", steps: steps("done", "done", "active", "active"), launch: { done: 2, total: 9, configured: true }, tab: "operations" }), "", "진행 수는 칸 안 '2 / 9' 한 곳에서만(r37)");
  assert.equal(studioStatusText({ homepage: "none", steps: steps("done", "done", "todo", "todo"), tab: "homepage" }), "홈페이지 · 만들기 전");

  /* 작업실의 대화 완료 — 첫 답(coach.ready)만으로는 끝나지 않는다: 사업안 · 계획서 장 · 쓰는 중 · 핵심 질문 모두 답함 중 하나 */
  assert.equal(studioChatComplete({ design: false, documents: 0 }), false, "첫 답만 한 사업");
  assert.equal(studioChatComplete({ design: false, documents: 0, coreComplete: false }), false);
  assert.equal(studioChatComplete({ design: true, documents: 0 }), true, "사업안이 만들어졌다");
  assert.equal(studioChatComplete({ design: false, documents: 2 }), true, "계획서 장이 있다");
  assert.equal(studioChatComplete({ design: false, documents: 0, running: true }), true, "쓰는 중");
  assert.equal(studioChatComplete({ design: false, documents: 0, coreComplete: true }), true, "핵심 질문을 다 답했다");
  // 사업 방향을 정리하는 동안은 아직 대화 단계 — 칩 '대화(지금)' · 부제 '사업 방향 정리 중'이 대화 칸의 정리 카드와 같다
  assert.equal(studioChatComplete({ design: false, documents: 0, coreComplete: true, designRunning: true }), false, "정리하는 중");
  assert.equal(studioChatComplete({ design: true, documents: 0, coreComplete: true, designRunning: true }), true, "사업안이 오면 정리 중 표시가 늦게 꺼져도 끝남");
  const designing = studioSteps(steps("done", "todo", "todo", "todo"), studioChatComplete({ design: false, documents: 0, coreComplete: true, designRunning: true }));
  assert.deepEqual(states(studioChips(designing)), ["current", "upcoming", "upcoming", "upcoming"], "정리하는 중에 대화 ✓ 가 없다");
  assert.equal(studioStatusText({ ...base, steps: designing, intake: { answered: 14, total: 14, complete: true }, design: false, designRunning: true }), "사업 방향 정리 중", "정리하는 중에 '대화 중 · 마무리'가 아니다");
  assert.equal(studioStatusText({ ...base, steps: designing, intake: { answered: 14, total: 14, complete: true }, design: false }), "대화 중 · 마무리");
  // journeySteps 가 coach.ready 로 대화를 done 으로 봐도 작업실은 대화 active — 부제는 질문 수, 칩·휴대폰 탭 ✓ 없음
  const readyOnly = studioSteps(steps("done", "todo", "todo", "todo"), false);
  assert.deepEqual(readyOnly.map(step => step.state), ["active", "todo", "todo", "todo", "todo"]);
  assert.equal(studioStatusText({ ...base, steps: readyOnly, intake: { answered: 1, total: 14, complete: false } }), "대화 중 · 질문 2/14", "첫 답 뒤에도 '사업 방향 정리됨'이 아니다");
  assert.deepEqual(states(studioChips(readyOnly)), ["current", "upcoming", "upcoming", "upcoming"], "대화 칩에 ✓ 가 없다");
  assert.deepEqual(studioSteps(steps("active", "todo", "todo", "todo"), true).map(step => step.state), ["done", "todo", "todo", "todo", "todo"]);
  assert.equal(studioStatusText({ ...base, steps: studioSteps(steps("done", "todo", "todo", "todo"), true) }), "사업 방향 정리됨 · 계획서 만들 차례");
  assert.deepEqual(studioSteps(steps("active", "todo", "todo", "todo"), true, true).map(step => step.state).slice(0, 2), ["done", "active"], "쓰는 중이면 계획서 진행 중");
  // 막힌 탭 — 대화가 안 끝났으면 계획서는 막히고(왼쪽 메뉴 문구), 시작 준비 · 유지보수는 사업 관리가 열려야
  assert.equal(studioLockedStep("plan", readyOnly, false), "document");
  assert.equal(studioLockedStep("homepage", readyOnly, false), "homepage");
  assert.equal(studioLockedStep("operations", readyOnly, false), "care");
  assert.equal(studioLockedStep("chat", readyOnly, false), null);
  const designed = studioSteps(steps("done", "todo", "todo", "todo"), true);
  assert.equal(studioLockedStep("plan", designed, true), null, "대화를 마치면 계획서가 열린다");
  assert.equal(studioLockedStep("homepage", designed, true), null, "홈페이지는 무료라 계획서(결제)를 기다리지 않고 대화를 마치면 열린다(2026-12-05)");
  assert.equal(studioLockedStep("operations", designed, true), null, "유지보수는 대화를 마치면 열린다 — 공개 전에는 시작 준비를 보여 준다");
  assert.equal(studioLockedStep("operations", studioSteps(steps("done", "done", "done", "todo"), true), true), null, "홈페이지를 공개하면 유지보수가 열린다");
  assert.equal(studioLockedStep("plan", studioSteps(steps("done", "active", "todo", "todo"), true), true), null, "문서가 이미 있으면 막히지 않는다");
  assert.equal(studioLockedStep("homepage", studioSteps(steps("done", "done", "todo", "todo"), true), true), null);
}

/* 2단계 화면 — 소스 점검 */
{
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const studio = read("../app/plan/studio/Studio.tsx");
  const redirect = read("../app/plan/studio/StudioRedirect.tsx");
  // lovable 구조 2단계 — 휴대폰 네 칸 탭 줄은 없다. 페이지는 머리의 페이지 이름 알약(휴대폰) · 위 막대 페이지 선택(PC)에서 고른다(예전 '준비' 이름도 쓰지 않는다)
  assert.ok(!studio.includes("styles.narrowTabs"), "휴대폰 네 칸 탭 줄을 다시 그리지 않는다");
  assert.ok(!studio.includes('prep: "준비"'), "휴대폰 탭 이름 '준비'를 다시 쓰지 않는다");
  assert.match(studio, /const RIGHT_TABS: RightTab\[\] = \["plan", "homepage", "operations"\];/);
  // 예전 4개 화면 감싸기는 모두 StudioRedirect 로 — 보낼 때는 본문을 그리지 않는다(홈페이지 자동 생성 · AI 비용 방지)
  for (const page of ["chat", "document", "homepage", "workspace"]) assert.match(read(`../app/plan/${page}/page.tsx`), /<StudioRedirect fallback=/, page);
  assert.match(redirect, /const target = STUDIO_REDIRECT \? studioRedirectHref\(/);
  assert.match(redirect, /return <>\{target \? fallback : children\}<\/>;/);
  // 새 대화도 작업실에서 — 주소에 사업이 없어도 예전 대화로 보내지 않는다(새 대화 화면이 꺼졌을 때만)
  assert.ok(!studio.includes(`router.replace("/plan/chat?new=1")`), "작업실 새 대화를 예전 대화로 되돌리지 않는다");
  assert.match(studio, /if \(!intakeV2\) router\.replace\(/);
  // 대화가 막 만든 사업을 못 찾았다고 대화까지 덮지 않는다
  assert.match(studio, /const lost = !found && !lastHydrationFailed\(\) && !isSamplePlan\(planId\) && !startedFresh;/);
  // 로그인이 풀려 못 찾았으면 '찾지 못했어요' 대신 다시 로그인하는 길(로그인 상태를 확인하지 못하면 예전처럼)
  assert.match(studio, /const loggedOut = lost && await loadAuthSession\(\)\.then\(session => session\.authenticated === false, \(\) => false\);/);
  // 칸 단추: 같은 것을 다시 주면 상태를 바꾸지 않는다(되풀이 등록 막기) · 보이는 칸의 것만 머리줄에
  assert.match(studio, /if \(\(current\[target\] \?\? null\) === next\) return current;/);
  assert.match(studio, /if \(!node \|\| !isVisible\(id\)\) return null;/);
  // 칸이 요청한 탭 바꾸기는 주소의 다른 값을 지우지 않는다
  assert.match(studio, /url\.searchParams\.set\("tab", next\);/);
  // 깔때기 이벤트는 허용 목록에 있는 이름만
  const funnel = read("../lib/funnel/domain.ts");
  for (const event of ["studio_open", "studio_tab_view"]) { assert.ok(funnel.includes(`"${event}"`), event); assert.ok(studio.includes(`trackFunnel("${event}"`), event); }
  // 랜딩 입력칸 · '대화로 시작하기'는 대화 탭으로(2026-12-08 — 옛 작업실 새 대화가 아니라. 첫 마디 넘기기 규칙: scripts/home-input-to-talk.test.ts)
  assert.match(read("../components/home-prompt-hero.tsx"), /router\.push\(homeStartHref\(tabStorage\(\), idea, Date\.now\(\)\)\);/);
  assert.match(read("../components/home-prompt-sections.tsx"), /const NEW_CHAT = TALK_HOME;/);
  // 예전 화면의 '작업실에서 보기'는 ?classic=1 로 연 예전 화면에만
  assert.match(read("../app/plan/BusinessAppChrome.tsx"), /params\.get\(STUDIO_CLASSIC_PARAM\) !== "1"\) return null;/);
  // 대화 완료는 작업실 기준(studioChatComplete)으로 — 칩 · 휴대폰 ✓ · 부제 · 질문 수 묻기 · 오른쪽 탭 잠김이 같은 값을 쓴다
  assert.match(studio, /const chatComplete = !!plan && studioChatComplete\(\{ design: !!hubState\?\.coach\?\.design,/);
  assert.match(studio, /return studioSteps\(journeySteps\(plan, homepage,/);
  assert.match(studio, /result\[id\] = lockFor\(id, plan, steps, chatComplete, pending, careOpen\);/);
  assert.match(studio, /const workspaceOpen = !shouldResumeBusinessChat\(plan\) && \(chatComplete \|\| !readCoach\(plan\.answers\)\);/);
  assert.match(studio, /if \(!planId \|\| !ready \|\| !watchIntake \|\| !intakeV2\) return;/, "대화가 끝나기 전까지(사업 방향을 정리하는 동안도) 질문 수를 묻는다");
  assert.match(studio, /const watchIntake = !chatDone \|\| designPending;/);
  // 사업 방향 정리 — 대화 칸이 시작 · 끝을 바로 알리고(15초 질문 수 묻기를 기다리지 않음), 칩 · 부제 · 대화 완료가 같은 값을 쓴다
  const intakeSource = read("../app/plan/chat/BusinessIntake.tsx");
  assert.match(intakeSource, /useEffect\(\(\) => \{ studioNav\?\.setDesignRunning\?\.\(designActive\); \}, \[studioNav, designActive\]\);/);
  assert.match(studio, /const designRunning = !hubState\?\.coach\?\.design && \(chatDesign !== null \|\| !!intake\?\.designRunning\);/);
  assert.match(studio, /coreComplete: intake\?\.complete, designRunning \}\);/);
  assert.match(studio, /\n\s*designRunning,\n\s*stale: !!hubState\?\.stale,/);
  assert.match(studio, /\n\s*setDesignRunning,\n/, "nav 에 setDesignRunning");
  // 대화 칸이 알리면(보이는 채로도) 질문 수를 바로 다시 묻고, 보이는 칸에는 점을 찍지 않는다
  assert.ok(studio.indexOf(`if (target === "chat") setIntakeTick(`) < studio.indexOf("if (visibleRef.current.includes(target)) return;"));
  // 계획서 칸 새로 읽기 — 탭 보여 주기 · 새 소식마다 그 칸의 번호를 올리고, 계획서 칸은 진행을 다시 묻고 문서를 다시 받는다
  assert.match(studio, /if \(next !== "chat"\) bumpRefresh\(next\);/);
  assert.match(studio, /else bumpRefresh\(target\);/);
  assert.match(studio, /refresh: refreshSeq\[id\] \?\? 0/);
  const planBody = read("../app/plan/document/PlanDocumentBody.tsx");
  assert.match(planBody, /const paneRefresh = pane\?\.refresh \?\? 0;/);
  assert.match(planBody, /generation\.restart\(\);\n\s*if \(syncing\.current\) return;\n\s*hydrateFromServer\(false\)/);
  assert.match(planBody, /if \(arrived\.length \|\| finished\) \{/, "작성이 끝나면 새 장이 없어도 한 번 맞춘다");
  {
    const workspace = read("../app/plan/document/DocumentWorkspace.tsx");
    // 만들기 전(장 0개)에는 '아직 만들기 전이에요'를 보인다 — 쓰는 중이면 '쓰는 중'(점검 2026-11-16)
    assert.doesNotMatch(workspace, /autoSummary/, "만들기 전에 요약을 저절로 띄우지 않는다");
    assert.match(workspace, /\{notMade && props\.writing \? <article[\s\S]*: notMade \? <EmptyState [^>]*title="아직 만들기 전이에요"/);
    // 휴대폰 작업실 머리의 '내려받기'는 계획서가 있어야 눌린다(만들기 전에는 눌러도 반응이 없었다)
    /* 아직 쓸 수 없는 주 단추(없는 홈페이지의 공개하기 · 쓰기 전 계획서의 내려받기)는 꺼서 보이지 않고 자리만 둔다 */
    assert.match(read("../app/plan/studio/Studio.tsx"), /locks\[rightTab\] \|\| panePrimary\[rightTab\]\?\.hide \|\| rightTab === "plan" && !planTools\s+\/\*[^*]*\*\/\s+\? <span className=\{styles\.mHeadSpace\} aria-hidden="true" \/>/);
    /*
     * 사업에 들어오면 늘 계획서 1장부터(대표 결정 2026-11-30) — '쉽게 보기' 화면과 보기 전환(전체 문서 · 쉽게 보기)은 없앴다.
     * 그 안의 막대 하나만 계획서 맨 앞 위, 종이(article) 바깥에 숫자 띠로 남는다. 쓰는 중 · 고치는 중에는 두지 않는다.
     */
    assert.doesNotMatch(workspace, /summaryMode|easy-view-seen|쉽게 보기<|plan-summary|publishPlanView/, "쉽게 보기를 저절로 띄우거나 바꾸는 길이 없다");
    assert.match(workspace, /const front = !props\.writing && !factMode && !editing && \(continuous \|\| chapter === 0\);\s+const moneyStrip = front && \(props\.summary\?\.lead \|\| props\.summary\?\.easy\)/);
    assert.match(workspace, /: <>\{moneyStrip\}<article className=\{styles\.article\}>/, "숫자 띠는 종이 바깥 위쪽");
    {
      const strip = read("../app/plan/document/MoneyStrip.tsx"), studio = read("../app/plan/studio/Studio.tsx");
      assert.match(strip, /<details className=\{styles\.strip\} data-folded=\{folded \|\| undefined\} open=\{!folded\}>/, "숫자 띠는 접을 수 있고, 위에 결론 카드가 있으면 접힌 채로 시작한다(2026-12-26)");
      assert.match(strip, /본전 \{num\(safe\)\}\{unit\}/, "'안전선' 대신 누구나 아는 말 '본전'");
      assert.doesNotMatch(strip, /안전선|대표님 몫|easy\.(limit|budget|shortfall)/, "준비 돈은 계획서 본문과 기준이 달라 띠에서 말하지 않는다");
      assert.doesNotMatch(studio, /쉽게 보기|plan-summary|usePlanView/, "작업실 머리의 계획서 단추는 내려받기 하나");
      assert.doesNotMatch(read("../app/plan/document/DocumentWorkspace.module.css"), /\.pager \{[^}]*position:sticky/, "장 넘기기는 글 아래 제자리 — 떠서 본문을 가리지 않는다");
    }
    // 2026-12-27 무료 — 결제로 잠근 목차 대신 아직 안 쓴 항목을 이어서 쓰게 한다
    assert.doesNotMatch(read("../app/plan/document/DocumentWorkspace.tsx"), /lockedOutline|결제/);
    /* 계획서를 쓰기 전에는 페이지 메뉴에 꺼진 계획서 도구(목차 · 내려받기 · 직접 고치기)를 두지 않는다 */
    assert.match(read("../app/plan/studio/Studio.tsx"), /\.\.\.\(rightTab === "plan" && planTools \? \[/);
  }
  // 사업을 못 찾았으면 위 막대의 미리보기 도구(페이지 선택 · 진행 점)를 그리지 않는다
  /* 한 칸 대화(계획서를 쓰기 전, 대표 승인 2026-11-14)에서는 계획서가 있어야 쓰는 위 막대 도구를 그리지 않는다 */
  assert.match(studio, /\{!missing && !focus && <div className=\{styles\.toolbar\}>/);
  assert.match(studio, /const chips = useMemo\(\(\) => \(steps \|\| pending \? studioChips\(steps, operating\) : \[\]\)/);
  // 작업실에서는 상담 버튼을 띄우지 않는다(대화 입력칸 · 마무리 단추와 겹쳤다)
  assert.match(read("../components/support-chat-visibility.ts"), /pathname === "\/plan\/studio"/);
  // 결제 결과의 작성 시작 — 작업실로 보낼 수 있을 때만 작업실, 아니면 예전 대화의 start=1(작업실이 예전 대화로 되돌릴 때도 start=1 을 싣는다)
  assert.match(read("../app/plan/pay/result/PlanPayResult.tsx"), /startsDocument \? \(STUDIO_REDIRECT \? studioHref\(planId!, "chat", \{ start: "1" \}\) : `\/plan\/chat\?/);
  assert.match(studio, /`\$\{businessChatHref\(planId\)\}\$\{start \? `&start=\$\{encodeURIComponent\(start\)\}` : ""\}`/);
}

/* 3단계 — 대화로 고치기 처리기 보관함 · 대화 입력창 열기(소스 점검) */
{
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const studio = read("../app/plan/studio/Studio.tsx");
  const context = read("../app/plan/studio/StudioContext.tsx");
  // 등록하면 내리는 함수를 돌려주고, 늦게 내린 앞 처리기가 새 처리기를 지우지 않는다(같은 것일 때만 지운다)
  assert.match(studio, /editHandlers\.current\.set\(target, handler\);\n\s*return \(\) => \{ if \(editHandlers\.current\.get\(target\) === handler\) editHandlers\.current\.delete\(target\); \};/);
  assert.match(studio, /const editHandler = useCallback\(\(target: StudioEditTarget\) => editHandlers\.current\.get\(target\) \?\? null, \[\]\);/);
  // 대화 입력창 열기 — 휴대폰은 대화 탭으로, 받는 곳이 아직 없으면 하나만 보관했다가 등록할 때 넘긴다
  assert.match(studio, /if \(!readWide\(\)\) showTab\("chat"\);\n\s*else setChatCollapsed\(false\);\n\s*if \(composeListener\.current\) composeListener\.current\(request\);\n\s*else pendingCompose\.current = request;/);
  assert.match(studio, /pendingCompose\.current = null;\n\s*if \(waiting\) listener\(waiting\);/);
  for (const name of ["registerEditHandler", "editHandler", "composeInChat", "onComposeRequest"]) assert.match(studio, new RegExp(`\\n\\s*${name},\\n`), `nav 에 ${name}`);
  assert.match(context, /onComposeRequest\?: \(listener: \(request: StudioComposeRequest\) => void\) => \(\) => void;/);
  // PC 에서 오른쪽에 보이는 열린 칸을 대화 칸에 알린다(막힌 칸이면 null) — '홈페이지를 대화로 고치기' 제안
  assert.match(studio, /studioSide=\{wide && !focus && !locks\[rightTab\] \? rightTab : null\}/);
}

console.log("studio navigation ok");

// 오른쪽 칸 따라가기(대표 요청 2026-10-24) — 대화로 반영된 요약 줄과 작성 중 새로 써진 장으로 화면을 옮긴다
{
  const summary = readFileSync(new URL("../app/plan/studio/StudioIntakeSummary.tsx", import.meta.url), "utf8");
  assert.match(summary, /scrollIntoView\(\{ block: "nearest"/, "새로 반영된 요약 줄이 보이는 곳까지 내린다");
  assert.match(summary, /data-fresh=\{fresh\.includes\(row\.id\)/, "새로 반영된 줄을 잠깐 밝힌다");
  const doc = readFileSync(new URL("../app/plan/document/DocumentWorkspace.tsx", import.meta.url), "utf8");
  assert.match(doc, /Date\.now\(\) - lastReadAt\.current > 8000/, "직접 읽는 중이면 자리를 빼앗지 않는다");
}

// 대화만 할 때는 탭 줄을 숨긴다(대표 요청 2026-10-24) — 칸이 모두 막혀 있는 동안 네 칸 탭이 헷갈렸다
{
  const studio = readFileSync(new URL("../app/plan/studio/Studio.tsx", import.meta.url), "utf8");
  assert.match(studio, /const chatOnly = !isSamplePlan\(planId\) && !chatComplete && RIGHT_TABS\.every\(id => !!locks\[id\]\)/);
  // 대화만 할 때 휴대폰은 대화 화면만(미리보기로 가는 › 는 꺼 둔다) — lovable 구조 2단계
  /* PC 는 한 칸 대화(계획서를 쓰기 전)가 아닐 때만 오른쪽 칸이 보인다(대표 승인 2026-11-14) */
  assert.match(studio, /const rightVisible = wide \? !focus : tab !== "chat" && !chatOnly;/);
  /* 한 칸 대화는 장이 없고 작성도 시작하지 않았을 때만 — 작성이 시작되면(작업 번호 · 알림 · 진행 중) 바로 끝난다. 예시 · 못 찾은 사업 · 대화 없는 사업은 아니다 */
  /* 대화 방식은 하나뿐이다(2026-12-04, scripts/no-expert-mode.test.ts). 말로 입력하기(마이크)는 뺐다(대표 결정 2026-11-14) */
  {
    const home = readFileSync(new URL("../app/plan/PlanList.tsx", import.meta.url), "utf8"), chat = readFileSync(new URL("../app/plan/chat/BusinessIntake.tsx", import.meta.url), "utf8");
    /* 입력칸 아래 '하나씩 자세히 정할게요' 링크는 뺐다(2026-11-17 사장님) — 주소 인자(depth)도 더는 읽지 않는다(2026-12-04) */
    assert.doesNotMatch(home, /하나씩 자세히 정할게요/);
    assert.doesNotMatch(chat, /searchParams\.get\(["']depth["']\)/);
    for (const source of [home, chat]) assert.doesNotMatch(source, /SpeechRecognition|useDictation|말로 적기"|말로 입력하기"/);
  }
  assert.match(studio, /const writingStarted = generationWanted \|\| !!generationKey \|\| !!generation\?\.active;/);
  assert.match(studio, /const focus = !isSamplePlan\(planId\) && !missing && !noChat && \(tab === "chat" \|\| !!locks\[tab\]\)\s+&& \(plan \? !hubState\?\.documents\.length && !writingStarted : pending \|\| !ready && focusHint\);/);
  assert.match(studio, /disabled=\{chatOnly \|\| missing\}/);
  // PC 는 대화만 할 때 칸 단추 · 가운데 알약을 위 막대에 올리지 않는다(지금까지 정한 내용만)
  assert.match(studio, /\{!chatOnly && rightTab !== "plan" && centerSlot\(rightTab\)\}/);
  assert.doesNotMatch(studio, /질문을 마치면 사업계획서부터 차례로 열려요|답할 때마다 저장돼요/, "질문 중 머리줄에 군더더기 안내를 두지 않는다");
}

// 새 PC 작업실(대표 승인 시안 2026-10-24) — 한 줄 머리줄 · 가운데 알약 · 오른쪽 카드 · 지금까지 정한 내용
{
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const studio = read("../app/plan/studio/Studio.tsx");
  const studioCss = read("../app/plan/studio/Studio.module.css");
  const chrome = read("../app/plan/BusinessAppChrome.tsx");
  // lovable 구조 2단계 — 위 막대는 작업실이 그린다: PC 48px(사업명 ▾ · 기록 · 패널 접기 | 미리보기 막대), 휴대폰 대화 화면 56px(✕ · 사업명 · ›)
  assert.match(studio, /topBar=\{menu => \(wide \? pcBar\(menu\) : mobileHead\)\}/);
  // lovable 구조 5단계(캡처 project-pc) — 작업 화면 PC 는 왼쪽 메뉴를 늘 접고 대화 열 머리 ☰ 로 같은 메뉴(서랍)를 연다
  assert.match(studio, /showRail=\{false\} bare=\{wide && !focus\} rail=\{wide && focus \? focusRail : undefined\}/, "PC 작업 화면은 왼쪽 메뉴 없이 판 없는 본문(둥근 판은 미리보기 판) — 배경 그라데이션(hero)은 걷었다: 다른 화면과 같은 흰 바탕(2026-12-17 사장님 남은 화면 맞추기 · scripts/rule-rest-v2.test.ts R3), 좁은 메뉴 줄은 한 칸 대화만");
  assert.match(studio, /\{menu\.button\(styles\.tool, 16\)\}/, "대화 열 머리 ☰ 로 같은 메뉴를 연다");
  assert.match(chrome, /\{topBar \? topBar\(\{ button: menuButton, open: \(\) => setOpen\(true\), isOpen: open \}\) : <>/);
  // 휴대폰 — 단추 줄·부제가 없는 화면은 설정 화면과 같은 머리(44 원 ‹ · 가운데 제목 · 아바타), PC 는 예전 머리줄
  assert.match(chrome, /\{simpleNarrow && <header className=\{`\$\{chrome\.settingsBar\} \$\{drawer\.narrowOnly\}`\}>/);
  assert.match(chrome, /<header className=\{`\$\{styles\.header\} \$\{simpleNarrow \? drawer\.wideOnly : ""\}`\}>/);
  // 예전 넓은 탭 줄 · 머리줄 진행 단계 목록은 없다(머리줄 한 줄의 탭 · 진행 막대로)
  assert.ok(!studio.includes("styles.wideTabs") && !studioCss.includes(".wideTabs"), "예전 넓은 탭 줄을 다시 그리지 않는다");
  // 가운데 알약 — PC 에서만 통로를 준다(휴대폰은 칸이 자기 안에 그린다) · 보이는 칸의 것만 · 같은 것을 다시 주면 무시
  assert.match(studio, /setHeaderCenter: wide \? setHeaderCenter : undefined,/);
  assert.match(studio, /const centerSlot = \(id: StudioTab\) => \{\n\s*const node = centerNodes\[id\];\n\s*if \(!node \|\| !isVisible\(id\)\) return null;/);
  // 휴대폰 미리보기 머리 — ‹ · 페이지 이름 알약 · 주 단추(계획서 내려받기 · 홈페이지 공개하기 · 시작 준비 다음 단계)
  assert.match(studio, /plan: \{ label: "다운로드", command: "plan-download" \}/);
  assert.match(studio, /homepage: \{ label: "공개하기", command: "homepage-publish" \}/);
  assert.match(studio, /LAUNCH_PRIMARY[^\n]*\{ label: "다음 단계", command: "launch-next" \}/);
  assert.match(studio, /rightTab === "operations" && launchFront \? LAUNCH_PRIMARY : PRIMARY\[rightTab\]/, "시작 준비가 앞에 있는 동안 유지보수 칸의 주 단추는 다음 단계");
  // 휴대폰 미리보기는 칸 위에 머리와 같은 단추를 두지 않는다 — 계획서 '내려받기' 칩, 홈페이지 '저장 · 공개하기' 줄(저장은 … 메뉴로)
  assert.match(read("../app/plan/document/DocumentWorkspace.tsx"), /onDownload=\{grouped\.length && !nav\?\.toolbarTools \? \(\) => setModal\("download"\) : undefined\}/);
  assert.match(read("../app/plan/homepage/HomepageScreen.tsx"), /studioHeader && nav\?\.toolbarTools \? <div className=\{`\$\{styles\.studioNarrowBar\} \$\{paneHeader\.narrowOnly\}`\} data-switch-only=\{kitAddress \|\| undefined\}>\{previewSwitch\}\{kitAddress \? null : publishedMenu\(styles\.headerPrimary\)\}<\/div>/);
  assert.match(read("../app/plan/homepage/HomepageScreen.tsx"), /useStudioCommand\("homepage-save",/);
  assert.match(studio, /label: "홈페이지 저장", icon: <Save \/>, onSelect: \(\) => sendStudioCommand\("homepage-save"\)/);
  // 페이지 선택의 ✓ 는 진행 칩과 같은 값(유지보수는 끝나는 단계가 아니라 없다)
  assert.match(studio, /const tabDone = \(item: RightTab\) => item !== "operations" && chipFor\(/);
  // 대화 열 451(시안 실측)과 위 막대 왼쪽 칸이 같은 값 · 미리보기 판은 r16 흰 판 · 위 막대 48
  assert.match(studioCss, /--studio-chat-w:430px/);
  assert.match(studioCss, /\.topBar \{ min-height:48px;[^}]*grid-template-columns:var\(--studio-chat-w/);
  // 5단계(캡처 project-pc): 미리보기 판 x431 — 오른쪽·아래 8 띄운 r16 판(bg-primary + 판 그림자), 페이지 선택 202 를 새로고침과 함께 256 알약에
  assert.match(studioCss, /\.rightCol \{ grid-column:2; margin:0 8px 8px 1px; border-radius:var\(--ui-r\); background:var\(--app-panel\); box-shadow:var\(--app-ring-shadow\);/);
  assert.match(studioCss, new RegExp(String.raw`\.selectWrap \{ display:flex; align-items:center; flex:none; width:${SELECT_PILL}px;`), "새로고침 + 페이지 선택 256 알약");
  assert.match(studioCss, /\.selectWrap > div \{ flex:none; width:202px;/, "페이지 선택 202");

  // 지금까지 정한 내용 — 남는 돈은 가격과 한 건 비용을 둘 다 숫자로 답했을 때만 계산한다(지어내지 않는다)
  const summary = read("../app/plan/studio/StudioIntakeSummary.tsx");
  assert.match(summary, /if \(price !== undefined && unitCost !== undefined\) \{/);
  // 군더더기 안내는 두지 않는다(대표 요청 2026-10-24) — 빈 상태는 가운데 한 줄만
  assert.doesNotMatch(summary, /30~40초|왼쪽에서 답하면 여기에 바로 정리돼요/);
  assert.match(summary, /아직 정한 내용이 없어요/);
  // 질문 수는 머리줄 · 진행 막대만 — 요약에서 'N개 답함 · N개 남았어요'를 되풀이하지 않는다(r37)
  assert.doesNotMatch(summary, /`기본 질문 \$\{answeredCount\}개 답함`|`질문 \$\{remaining\.length\}개가 남았어요\.`|남은 질문 \{remaining\.length\}개/);
  assert.match(summary, /\{item\.now && <small>지금 묻는 중<\/small>\}/);
}
