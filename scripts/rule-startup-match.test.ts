import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  STARTUP_NOTICE_MAX, STARTUP_REGIONS, STARTUP_SOURCE_LIST_URL, STARTUP_SUMMARY_MAX, groupOf, mergeNotices, parseBizinfo, parseKStartup, stageYearsOf,
  type StartupNotice,
} from "../lib/startup-info/domain";
import {
  MATCH_ENTITIES, MATCH_INDUSTRIES, MATCH_REGIONS, MATCH_STAGES, MATCH_TRAITS, STARTUP_PROFILE_STORAGE_KEY, matchNotice, orderByMatch, parseStartupProfile, profileIsEmpty,
  type MatchResult, type StartupProfile,
} from "../lib/startup-info/match";
import { BIZINFO_CATEGORIES, BIZINFO_MAX_PAGES, BIZINFO_URL, KSTARTUP_URL, STARTUP_INFO_MAX_PAGES, STARTUP_INFO_MAX_SUBREQUESTS, createStartupInfoService, startupInfoBody } from "../lib/startup-info/service";
import { PROPOSAL_SECTORS } from "../lib/plan-builder/proposal-blueprint";
import { ko } from "../lib/i18n/messages/ko";
import { showcaseInvestWord } from "../lib/reward-words";

/*
 * 창업 정보 — '내 조건에 맞는 공고'(손님이 넣은 조건으로 공고를 가르기)와 넓힌 공고 범위의 일반 규칙(2026-12-18 사장님: 더 많은 지원사업 · 내 조건에 맞는 공고).
 *   1 판정 표   공고 하나 × 손님 조건 → fit(맞아요) · check(조건 확인 필요) · out(조건 달라요)
 *               out 은 공고가 칸으로 가진 사실(지역 · 창업 기간)과 어긋날 때만 — 글(대상 · 제목)에서 읽은 것은 절대 out 이 아니다
 *               fit 은 칸으로 된 조건 하나 이상이 맞고, 어긋나거나 모르는 것이 없을 때만 — 글로만 맞으면 check
 *               빈 조건이면 판정이 없고 목록이 한 줄도 바뀌지 않는다
 *   2 조건은 이 기기에만 — 화면 · 서버 길 · 판정 함수 어디에서도 조건을 바깥으로 보내지 않는다(소스 고정)
 *   3 기업마당 분야 전부(금융 01 · 기술 02 · 인력 03 · 수출 04 · 내수 05 · 창업 06 · 경영 07 · 기타 09) — 분야마다 따로 받고 따로 지킨다 · 한 번 받는 데 바깥 호출 상한
 *   4 응답 크기 — 공고 수 상한(마감 가까운 순으로 남김) · 요약은 카드에서 보이는 만큼만 · 실제 같은 공고로 상한까지 채워도 400KB(압축 100KB) 아래
 * 실제 바깥 호출 0 — 주입한 가짜 fetch 만.
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const strip = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const TODAY = "2026-12-18";
const NOW = new Date("2026-12-18T03:00:00.000Z");

const notice = (over: Partial<StartupNotice> = {}): StartupNotice => ({
  id: "n", source: "kstartup", title: "창업 지원 공고", org: "", region: "", field: "", target: "", stages: [], stageYears: [], startDate: null, endDate: null, summary: "", url: STARTUP_SOURCE_LIST_URL.kstartup, ...over,
});
const verdict = (n: StartupNotice, p: StartupProfile) => matchNotice(n, p)?.verdict ?? null;

// ── 0 조건 표 — 손님이 고르는 값 ──
{
  assert.deepEqual([...MATCH_REGIONS], STARTUP_REGIONS.filter((region) => region !== "전국"), "지역은 시 · 도(전국 빼고)");
  assert.deepEqual([...MATCH_INDUSTRIES], [...PROPOSAL_SECTORS], "업종은 저장소에 있는 업종 표(PROPOSAL_SECTORS)를 그대로 쓴다");
  assert.deepEqual([...MATCH_STAGES], ["pre", "y0", "y1", "y3", "y5", "y7", "y10"]);
  assert.deepEqual([...MATCH_ENTITIES], ["personal", "corp", "none"]);
  assert.deepEqual([...MATCH_TRAITS], ["youth", "women", "disabled", "student", "senior", "solo", "restart"]);
  // 저장된 값은 믿지 않고 읽는다 — 모르는 값은 버린다
  for (const bad of [null, undefined, "", "x", 3, [], { region: "전국" }, { region: "뉴욕" }, { age: 3 }, { age: 130 }, { age: "서른" }, { stage: "y99" }, { traits: "women" }, { traits: ["alien"] }, { industry: "casino" }, { entity: "x" }, { small: "maybe" }]) {
    assert.ok(profileIsEmpty(parseStartupProfile(bad)), `모르는 값은 빈 조건: ${JSON.stringify(bad)}`);
  }
  assert.deepEqual(parseStartupProfile({ region: "서울", stage: "y1", age: 34.7, industry: "software", entity: "corp", small: "no", traits: ["women", "women", "youth", "alien"], extra: "x" }),
    { region: "서울", stage: "y1", age: 34, industry: "software", entity: "corp", small: "no", traits: ["youth", "women"] }, "아는 칸만 · 나이는 정수 · 해당 사항은 겹치지 않게 정해 둔 순서");
  assert.equal(STARTUP_PROFILE_STORAGE_KEY, "oneul.startup-profile.v1");
}

// ── 1 판정 표 ──
{
  // 빈 조건 = 판정 없음 · 목록 그대로
  const many = [notice({ id: "a", region: "부산" }), notice({ id: "b", region: "서울", target: "여성" }), notice({ id: "c" })];
  for (const empty of [{}, parseStartupProfile(null), { traits: [] }]) {
    assert.ok(profileIsEmpty(empty));
    for (const n of many) assert.equal(matchNotice(n, empty), null, "빈 조건이면 판정하지 않는다");
    const ordered = orderByMatch(many, empty);
    assert.equal(ordered, null, "빈 조건이면 가르지 않는다(화면은 받은 목록을 그대로 그린다)");
  }

  // 지역(칸) — 같은 지역 · 전국은 맞음, 다른 지역은 out, 모르면 check
  const seoul: StartupProfile = { region: "서울" };
  assert.equal(verdict(notice({ region: "서울" }), seoul), "fit");
  assert.equal(verdict(notice({ region: "전국" }), seoul), "fit");
  assert.equal(verdict(notice({ region: "부산" }), seoul), "out");
  assert.equal(verdict(notice({ region: "" }), seoul), "check", "공고에 지역이 없으면 짐작하지 않는다");
  // 기업마당은 지역 칸이 없다(해시태그 · 제목 · 소관 기관 글에서 읽은 값) — 글이라서 다르다고 정하지 않는다. 여러 지역 공고가 첫 지역 하나로 읽혀도 받을 수 있는 손님을 접지 않는다(2026-12-18 독립 대조)
  assert.equal(verdict(notice({ source: "bizinfo", region: "부산" }), seoul), "check", "기업마당 지역이 달라 보여도 out 이 아니다");
  assert.equal(verdict(notice({ source: "bizinfo", region: "부산", stages: ["예비 창업"], stageYears: [] }), { region: "서울", stage: "pre" }), "check");
  assert.equal(verdict(notice({ source: "bizinfo", region: "서울" }), seoul), "fit");
  assert.equal(verdict(notice({ source: "bizinfo", region: "전국" }), seoul), "fit");

  // 창업 기간(칸) — K-Startup 의 업력 표(예비창업자 · 1 · 2 · 3 · 5 · 7 · 10년미만)
  const ladder = stageYearsOf("예비창업자,1년미만,2년미만,3년미만,5년미만,7년미만,10년미만");
  assert.deepEqual(ladder, ["<1", "<2", "<3", "<5", "<7", "<10"]);
  assert.deepEqual(stageYearsOf("3년 이내, 5년이하"), ["<=3", "<=5"]); assert.deepEqual(stageYearsOf(""), []); assert.deepEqual(stageYearsOf(7), []); assert.deepEqual(stageYearsOf("예비창업자"), []);
  const pre = ["예비 창업"];
  const stageCases: Array<[StartupProfile["stage"], string[], string[], "fit" | "check" | "out", string]> = [
    ["pre", pre, [], "fit", "예비 창업자 공고에 예비 창업자"],
    ["pre", ["창업 3년 이내"], ["<3"], "out", "창업한 기업만 받는 공고"],
    ["pre", [], [], "check", "창업 기간이 없으면 모른다"],
    ["y0", pre, [], "out", "예비 창업자만 받는 공고에 창업한 기업"],
    ["y1", [...pre, "창업 3년 이내"], ["<1", "<2", "<3"], "fit", "1~3년이 1 · 2 · 3년미만에 모두 든다"],
    ["y1", ["창업 3년 이내", "창업 7년 이내"], ["<1", "<5"], "check", "2년미만 · 3년미만이 빠진 틈 — 읽는 법에 따라 달라 맞다고 하지 않는다"],
    ["y1", ["창업 3년 이내"], ["<1"], "out", "1년미만만 받는데 1년이 넘음"],
    ["y1", ["창업 3년 이내"], ["<=1"], "check", "1년 이내(이하) — 딱 1년이면 될 수 있어 out 이 아니다"],
    ["y3", ["창업 3년 이내", "창업 7년 이내"], ladder.slice(0, 4), "fit", "3~5년이 5년미만 안"],
    ["y5", ["창업 3년 이내", "창업 7년 이내"], ["<1", "<5"], "out", "5년미만 공고에 5~7년"],
    ["y10", ["창업 3년 이내", "창업 7년 이내", "창업 10년 이내"], ladder, "out", "10년미만 공고에 10년 이상"],
    ["y10", [], [], "check", "창업 기간이 없으면 모른다"],
  ];
  for (const [stage, stages, stageYears, want, why] of stageCases) assert.equal(verdict(notice({ stages, stageYears }), { stage }), want, `창업 기간 ${stage} × [${stageYears}]: ${why}`);

  // 둘 다 — 하나라도 어긋나면 out · 하나라도 모르면 check · 모두 맞아야 fit
  const both: StartupProfile = { region: "서울", stage: "y1" };
  assert.equal(verdict(notice({ region: "부산", stages: pre, stageYears: [] }), both), "out");
  // 공고에 창업 기간이 없으면 중립(2026-12-19 바뀜 — 예전에는 check: 기업마당 397건이 모두 '창업 단계 확인'이 되어 가르지 못했다 · rule-startup-useful 1)
  assert.equal(verdict(notice({ region: "서울", stages: [], stageYears: [] }), both), "fit");
  assert.equal(verdict(notice({ region: "전국", stages: ["창업 3년 이내"], stageYears: ["<1", "<2", "<3"] }), both), "fit");
  assert.equal(verdict(notice({ region: "", stages: ["창업 3년 이내"], stageYears: ["<1", "<2", "<3"] }), both), "check");

  // 글(대상 · 제목)은 절대 out 이 아니다 · 글로만 맞으면 fit 이 아니다
  const textOnly: StartupProfile = { age: 52, traits: [], small: "no", entity: "personal", industry: "software" };
  for (const target of ["만 39세 이하 청년", "여성 창업자", "장애인 기업", "대학생 창업 동아리", "소상공인", "법인 사업자", "농업인 · 귀농인", "재창업 기업"]) {
    const result = matchNotice(notice({ target, region: "전국" }), textOnly)!;
    assert.equal(result.verdict, "check", `글 조건 '${target}' 은 조건 확인 필요(맞다 · 아니다를 정하지 않는다)`);
    assert.ok(result.reasons.every((reason) => reason.tone !== "out"), `글 조건 '${target}' 에서 out 이유가 나오지 않는다`);
  }
  // 글이 손님 조건과 같아도 그것만으로는 fit 이 아니다(칸으로 된 조건이 있어야)
  assert.equal(verdict(notice({ target: "여성 창업자", region: "" }), { traits: ["women"] }), "check");
  assert.equal(verdict(notice({ target: "여성 창업자", region: "서울" }), { traits: ["women"] }), "check", "손님이 지역을 넣지 않았으면 지역도 확인 못 한 것");
  // 칸으로 맞고, 글도 손님 조건과 같으면 fit(글은 막지 않을 뿐 근거가 되지 않는다)
  const fit = matchNotice(notice({ target: "여성 창업자", region: "서울" }), { region: "서울", traits: ["women"] })!;
  assert.equal(fit.verdict, "fit");
  assert.ok(fit.reasons.some((reason) => reason.code === "region" && reason.tone === "ok") && fit.reasons.some((reason) => reason.code === "trait" && reason.value === "women" && reason.tone === "ok"));
  // 칸으로 맞아도 글에 확인할 조건이 있으면 check
  assert.equal(verdict(notice({ target: "여성 창업자", region: "서울" }), { region: "서울" }), "check");
  assert.equal(verdict(notice({ target: "만 39세 이하", region: "서울" }), { region: "서울", age: 45 }), "check", "글 속 나이 조건과 어긋나도 out 이 아니다(글이라서)");
  assert.equal(verdict(notice({ target: "만 39세 이하", region: "서울" }), { region: "서울", age: 30 }), "fit", "글 속 나이 조건 안이면 막지 않는다");
  assert.equal(verdict(notice({ title: "농식품 창업 지원", region: "서울" }), { region: "서울", industry: "software" }), "check", "다른 업종 낱말이면 확인");
  assert.equal(verdict(notice({ title: "식품 창업 지원", region: "서울" }), { region: "서울", industry: "food_beverage" }), "fit", "같은 업종 낱말은 막지 않는다");
  // 칸으로 된 조건이 하나도 확인되지 않으면 fit 이 아니다
  assert.equal(verdict(notice({ region: "서울", stages: pre }), { age: 30, industry: "software", traits: ["women"] }), "check", "칸으로 된 조건(지역 · 단계)을 넣지 않았으면 fit 이 없다");

  // 이유는 판정과 맞는다 — out 이면 out 이유(지역 · 단계 칸만) · fit 이면 ok 이유만 · check 이면 check 이유가 하나 이상
  const PROFILES: StartupProfile[] = [];
  for (const region of [undefined, "서울"]) for (const stage of [undefined, "pre", "y1", "y10"] as const) for (const age of [undefined, 30, 50]) for (const traits of [[], ["women"]] as const) {
    const p = parseStartupProfile({ region, stage, age, traits });
    if (!profileIsEmpty(p)) PROFILES.push(p);
  }
  const NOTICES: StartupNotice[] = [];
  for (const region of ["", "전국", "서울", "부산"]) for (const [stages, stageYears] of [[[], []], [pre, []], [[...pre, "창업 3년 이내", "창업 7년 이내", "창업 10년 이내"], ladder], [["창업 3년 이내"], ["<1"]]] as Array<[string[], string[]]>) for (const target of ["", "여성", "만 39세 이하 청년", "소상공인"]) {
    NOTICES.push(notice({ region, stages, stageYears, target }));
  }
  // 따로 만든 답(칸만 보는 판정) — out 은 이것과 정확히 같아야 한다
  const lower: Record<string, number> = { y0: 0, y1: 1, y3: 3, y5: 5, y7: 7, y10: 10 };
  const structuredOut = (n: StartupNotice, p: StartupProfile) => {
    const regionOut = Boolean(p.region && n.region && n.region !== "전국" && n.region !== p.region);
    let stageOut = false;
    if (p.stage === "pre") stageOut = n.stages.length > 0 && !n.stages.includes("예비 창업");
    else if (p.stage) stageOut = (n.stageYears.length === 0 && n.stages.length > 0 && n.stages.every((s) => s === "예비 창업"))
      || (n.stageYears.length > 0 && n.stageYears.every((code) => { const at = Number(code.replace(/[<=]/g, "")); return code.startsWith("<=") ? lower[p.stage!] > at : lower[p.stage!] >= at; }));
    return regionOut || stageOut;
  };
  let seen = { fit: 0, check: 0, out: 0 };
  for (const p of PROFILES) for (const n of NOTICES) {
    const result = matchNotice(n, p)!;
    seen[result.verdict]++;
    assert.equal(result.verdict === "out", structuredOut(n, p), `out 은 칸이 어긋날 때만: ${JSON.stringify(p)} × ${JSON.stringify([n.region, n.stageYears, n.target])}`);
    // 글을 지워도 out 여부는 같다(글은 out 을 만들지도 없애지도 않는다)
    assert.equal(verdict(notice({ ...n, target: "" }), p) === "out", result.verdict === "out");
    if (result.verdict === "out") assert.ok(result.reasons.some((r) => r.tone === "out") && result.reasons.filter((r) => r.tone === "out").every((r) => r.code === "region" || r.code === "stage"));
    if (result.verdict === "fit") assert.ok(result.reasons.every((r) => r.tone === "ok") && result.reasons.some((r) => (r.code === "region" || r.code === "stage")), "fit 이면 칸으로 확인한 이유가 있고 확인 필요가 없다");
    if (result.verdict === "check") assert.ok(result.reasons.some((r) => r.tone === "check"), "check 이면 확인할 이유를 하나 이상 말한다");
    assert.ok(result.reasons.length > 0);
  }
  console.log(`rule-startup-match: 판정 표 ${JSON.stringify(seen)}`);
  assert.ok(seen.fit > 0 && seen.check > 0 && seen.out > 0, `표가 세 판정을 모두 지난다 ${JSON.stringify(seen)}`);

  // 가르기 — fit 먼저 · 그다음 check(각자 받은 순서) · out 은 따로(화면은 접어 둔다) · 빠지거나 겹치는 것 없음
  const list = [notice({ id: "1", region: "부산" }), notice({ id: "2", region: "" }), notice({ id: "3", region: "서울" }), notice({ id: "4", region: "전국" }), notice({ id: "5", region: "대구" })];
  const ordered = orderByMatch(list, seoul)!;
  assert.deepEqual(ordered.fit.map((n) => n.id), ["3", "4"]); assert.deepEqual(ordered.check.map((n) => n.id), ["2"]); assert.deepEqual(ordered.out.map((n) => n.id), ["1", "5"]);
  assert.equal(ordered.results.size, list.length);
  for (const n of list) assert.equal((ordered.results.get(n.id) as MatchResult).verdict, matchNotice(n, seoul)!.verdict);
}

// ── 2 조건은 이 기기에만 ──
{
  const match = strip(read("lib/startup-info/match.ts"));
  const form = strip(read("app/plan/explore/StartupMatchProfile.tsx"));
  const section = strip(read("app/plan/explore/StartupInfoSection.tsx"));
  const route = strip(read("app/api/explore/startup-info/route.ts"));
  const SEND = /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\baxios\b|document\.cookie|postMessage\(/;
  assert.ok(!SEND.test(match), "판정 함수는 아무것도 보내지 않는다");
  assert.ok(!SEND.test(form), "조건 입력 화면은 아무것도 보내지 않는다");
  assert.ok(!/from "[^"]*(?:server|supabase|agent|api)[^"]*"/.test(match + form), "서버 쪽 모듈을 들이지 않는다");
  const fetches = section.match(/\bfetch\([^)]*\)/g) ?? [];
  assert.deepEqual(fetches, ["fetch(\"/api/explore/startup-info\", { credentials: \"same-origin\", cache: \"no-store\" })"], "창업 정보 화면이 부르는 길은 공고 목록 하나 — 몸 · 쿼리 없음(조건을 싣지 않는다)");
  assert.ok(!/sendBeacon|XMLHttpRequest|WebSocket|EventSource|document\.cookie/.test(section));
  assert.ok(!/request\.(?:json|text|formData|body|url|nextUrl|headers)|searchParams/.test(route), "서버 길은 요청 몸 · 주소 쿼리를 읽지 않는다(받을 조건이 없다)");
  // 저장은 이 기기(localStorage)의 정해 둔 칸 둘(조건 · 본 것) — 한 곳(use-taste.ts)에서만 다루고, 다른 곳으로 보내지 않는다
  const box = strip(read("app/plan/explore/use-taste.ts")), fit = strip(read("app/plan/explore/FitSheet.tsx"));
  assert.ok(!SEND.test(box) && !SEND.test(fit), "조건 · 본 것을 다루는 곳은 아무것도 보내지 않는다");
  assert.match(box, /localStorage\.(?:getItem|setItem|removeItem)\(STARTUP_PROFILE_STORAGE_KEY/);
  assert.ok(!/(?:sessionStorage|indexedDB)/.test(section + form + box + fit));
  assert.ok(!/localStorage/.test(section + form + fit), "저장은 use-taste.ts 한 곳");
  for (const call of box.match(/localStorage\.\w+\([^)]*\)/g) ?? []) assert.match(call, /\((?:STARTUP_PROFILE_STORAGE_KEY|TASTE_STORAGE_KEY)/, `다른 저장 칸 없음 — ${call}`);
  // 화면에 한 줄 — 이 기기에만 저장
  assert.match(ko["explore.startup.match.local"], /이 기기에만/);
  assert.match(form, /t\("explore\.startup\.match\.local"\)/);
}

// ── 3 기업마당 분야 전부 · 바깥 호출 상한 ──
const serviceChecks = (async () => {
  assert.deepEqual([...BIZINFO_CATEGORIES], ["01", "02", "03", "04", "05", "06", "07", "09"], "기업마당 분야 여덟(금융 · 기술 · 인력 · 수출 · 내수 · 창업 · 경영 · 기타)");
  assert.equal(STARTUP_INFO_MAX_SUBREQUESTS, STARTUP_INFO_MAX_PAGES + BIZINFO_CATEGORIES.length * BIZINFO_MAX_PAGES);
  assert.ok(STARTUP_INFO_MAX_SUBREQUESTS <= 25, `한 번 새로 받는 데 바깥 호출 ${STARTUP_INFO_MAX_SUBREQUESTS}번 이하(워커 한도 50 의 절반 아래)`);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const bRow = (id: string, title: string, field = "창업") => ({ pblancId: id, pblancNm: title, pblancUrl: `/web/lay1/view.do?pblancId=${id}`, jrsdInsttNm: "중소벤처기업부", reqstBeginEndDe: "20261201 ~ 20270131", bsnsSumryCn: "요약", pldirSportRealmLclasCodeNm: field, trgetNm: "중소기업", hashTags: "전국" });
  const NAMES: Record<string, string> = { "01": "금융", "02": "기술", "03": "인력", "04": "수출", "05": "내수", "06": "창업", "07": "경영", "09": "기타" };

  // 끝없이 주는 출처 — 상한까지만 부른다 · 분야마다 부른다
  const urls: string[] = [];
  const endless = (async (input: RequestInfo | URL) => {
    const url = String(input); urls.push(url);
    const at = new URL(url);
    if (url.startsWith(KSTARTUP_URL)) { const page = Number(at.searchParams.get("page")); return json({ totalCount: 999999, data: Array.from({ length: 100 }, (_, i) => ({ pbanc_sn: page * 1000 + i, biz_pbanc_nm: `K 공고 ${page}-${i}`, pbanc_rcpt_end_dt: "20270101", rcrt_prgs_yn: "Y" })) }); }
    const c = at.searchParams.get("searchLclasId")!, page = at.searchParams.get("pageIndex");
    return json({ jsonArray: Array.from({ length: 100 }, (_, i) => bRow(`B${c}-${page}-${i}`, `${NAMES[c]} 공고 ${page}-${i}`, NAMES[c])) });
  }) as typeof fetch;
  const all = await createStartupInfoService({ mode: { kind: "live", keys: { kstartup: "K", bizinfo: "B" } }, fetch: endless, now: () => NOW.getTime() }).load();
  assert.ok(urls.length <= STARTUP_INFO_MAX_SUBREQUESTS, `바깥 호출 ${urls.length}번 ≤ ${STARTUP_INFO_MAX_SUBREQUESTS}`);
  const asked = new Set(urls.filter((url) => url.startsWith(BIZINFO_URL)).map((url) => new URL(url).searchParams.get("searchLclasId")));
  assert.deepEqual([...asked].sort(), [...BIZINFO_CATEGORIES], "기업마당은 여덟 분야 모두");
  for (const c of BIZINFO_CATEGORIES) assert.ok(urls.filter((url) => url.startsWith(BIZINFO_URL) && new URL(url).searchParams.get("searchLclasId") === c).length <= BIZINFO_MAX_PAGES, `분야 ${c} 는 ${BIZINFO_MAX_PAGES}쪽까지`);
  // 4 응답 크기 — 공고 수 상한
  assert.ok(all.ok && all.notices.length === STARTUP_NOTICE_MAX, `공고는 ${STARTUP_NOTICE_MAX}건까지(${all.ok && all.notices.length})`);

  // 분야 하나만 실패 — 다른 분야는 새것, 실패한 분야는 지난 성공본(출처 전체를 잃지 않는다)
  let broken = ""; let t = NOW.getTime(); const behind: Promise<unknown>[] = [];
  const flaky = (async (input: RequestInfo | URL) => {
    const url = String(input), c = new URL(url).searchParams.get("searchLclasId") ?? "";
    if (c === broken) return new Response("x", { status: 500 });
    return json({ jsonArray: [bRow(`B${c}-${t}`, `${NAMES[c]} 공고 ${t}`, NAMES[c])] });
  }) as typeof fetch;
  const service = createStartupInfoService({ mode: { kind: "live", keys: { bizinfo: "B" } }, fetch: flaky, now: () => t, keepAlive: (work) => { behind.push(work); } });
  const first = await service.load();
  assert.ok(first.ok && first.notices.length === BIZINFO_CATEGORIES.length, "분야마다 한 건");
  const firstTitles = first.ok ? first.notices.map((n) => n.title) : [];
  broken = "02"; t += 7 * 60 * 60 * 1000;
  await service.load(); await Promise.all(behind); // 새것은 뒤에서 받는다(rule-startup-info-fast)
  const second = await service.load();
  assert.ok(second.ok && second.notices.length === BIZINFO_CATEGORIES.length, "실패한 분야도 지난 것이 남는다");
  const titles = second.ok ? second.notices.map((n) => n.title) : [];
  assert.ok(titles.some((title) => firstTitles.includes(title) && title.startsWith("기술")), "실패한 분야(기술)는 지난 성공본");
  assert.ok(titles.filter((title) => !title.startsWith("기술")).every((title) => !firstTitles.includes(title)), "나머지 분야는 새것");
  assert.ok(second.ok && second.sources.includes("bizinfo"));
  // 분야 이름은 모두 뜻 있는 묶음으로(창업 · 기타만 '그 밖')
  const want: Record<string, string> = { 금융: "funding", 기술: "tech", 인력: "people", 수출: "market", 내수: "market", 창업: "etc", 경영: "manage", 기타: "etc" };
  for (const [name, group] of Object.entries(want)) assert.equal(groupOf(name), group, `기업마당 분야 '${name}' → ${group}`);
})();

// ── 4 응답 크기 ──
{
  assert.ok(STARTUP_SUMMARY_MAX <= 90, `요약은 카드에서 보이는 두 줄 남짓(${STARTUP_SUMMARY_MAX}자)까지`);
  assert.ok(STARTUP_NOTICE_MAX >= 300 && STARTUP_NOTICE_MAX <= 600, "공고 수 상한");
  // 실제 같은 공고(기업마당 · K-Startup 칸 모양, 흔한 길이)로 상한까지 채운 응답 몸 크기 — 글은 공고마다 다르게(같은 글 반복은 압축이 너무 잘 돼 속는다)
  let seed = 7;
  const words = ["지원", "사업", "기업", "모집", "창업", "기술", "개발", "수출", "판로", "교육", "멘토링", "공간", "입주", "자금", "융자", "보증", "청년", "지역", "혁신", "성장", "도약", "제품", "서비스", "시장", "참여", "선정", "평가", "신청", "접수", "운영"];
  const prose = (n: number) => Array.from({ length: n }, () => { seed = (seed * 1103515245 + 12345) % 2147483648; return words[seed % words.length]; }).join(" ");
  const kRows = Array.from({ length: STARTUP_NOTICE_MAX / 2 }, (_, i) => ({ pbanc_sn: 175000 + i, biz_pbanc_nm: `2027년 지역 기반 창업 도약 지원사업 참여 기업 모집 공고 ${i}`, pbanc_ntrp_nm: "창업진흥원", supt_regin: "전국", supt_biz_clsfc: "사업화", aply_trgt: "일반기업,대학생,일반인", biz_enyy: "예비창업자,1년미만,2년미만,3년미만,5년미만,7년미만", pbanc_rcpt_bgng_dt: "20261201", pbanc_rcpt_end_dt: "20270115", pbanc_ctnt: `${prose(120)} 기업당 최대 1억 5천만 원`, detl_pg_url: `https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do?schM=view&pbancSn=${175000 + i}`, rcrt_prgs_yn: "Y" }));
  const bRows = Array.from({ length: STARTUP_NOTICE_MAX / 2 }, (_, i) => ({ pblancId: `PBLN_0000000001${String(i).padStart(5, "0")}`, pblancNm: `[경기] 2027년 중소기업 수출 바우처 지원사업 참여기업 모집 공고 ${i}`, pblancUrl: `/web/lay1/bbs/S1T122C128/AS/74/view.do?pblancId=PBLN_0000000001${String(i).padStart(5, "0")}`, jrsdInsttNm: "경기도", excInsttNm: "경기도경제과학진흥원", reqstBeginEndDe: "20261201 ~ 20270120", bsnsSumryCn: `${prose(120)} 기업당 최대 1억 5천만 원`, pldirSportRealmLclasCodeNm: "수출", trgetNm: "중소기업", hashTags: "수출,경기" }));
  const merged = mergeNotices([parseKStartup({ data: kRows })!, parseBizinfo({ jsonArray: bRows })!], TODAY);
  assert.equal(merged.length, STARTUP_NOTICE_MAX);
  for (const n of merged) assert.ok(n.summary.length <= STARTUP_SUMMARY_MAX);
  const text = JSON.stringify(startupInfoBody({ ok: true, notices: merged, fetchedAt: NOW.toISOString(), sources: ["kstartup", "bizinfo"], sample: false }).body);
  const bytes = Buffer.byteLength(text), zipped = gzipSync(text).length;
  console.log(`rule-startup-match: 응답 ${Math.round(bytes / 1000)}KB · 압축 ${Math.round(zipped / 1000)}KB`);
  assert.ok(bytes <= 400_000, `상한까지 채운 응답 원래 크기 400KB 아래(${Math.round(bytes / 1000)}KB)`);
  assert.ok(zipped <= 100_000, `상한까지 채운 응답이 압축해서(폰이 받는 크기) 100KB 아래(${Math.round(zipped / 1000)}KB)`);
  // 넘치면 마감이 가까운 것부터 남긴다(마감일 없는 것은 뒤)
  const svc = read("lib/startup-info/service.ts");
  assert.match(strip(svc), /mergeNotices\([^;]*\)\.slice\(0, STARTUP_NOTICE_MAX\)/, "상한은 합친(마감 가까운 순) 목록에서 자른다");
}

// ── 5 화면 ──
{
  const section = strip(read("app/plan/explore/StartupInfoSection.tsx"));
  const form = strip(read("app/plan/explore/StartupMatchProfile.tsx"));
  const css = read("app/plan/explore/startup-info.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(section, /orderByMatch\(/, "가르기는 규칙 함수로");
  assert.match(section, /profileIsEmpty\(/, "빈 조건이면 가르지 않는다");
  for (const mark of ["data-startup-match", "data-startup-verdict", "data-startup-why", "data-startup-verdict-chip", "data-startup-match-edit"]) assert.ok(section.includes(mark), `화면에 ${mark}`);
  assert.equal((strip(read("app/plan/explore/ExploreBar.tsx")).match(/data-startup-match-open=""/g) ?? []).length, 1, "조건은 세 화면 공통 단추 하나('맞추기')에서 연다");
  for (const name of ["Explore", "ShowcaseSection", "StartupHub", "StartupInfoSection", "OpenList"]) assert.match(strip(read(`app/plan/explore/${name}.tsx`)), /<ExploreBar /, `${name}: 같은 한 줄을 쓴다`);
  assert.match(strip(read("app/plan/explore/Explore.tsx")), /fitting \? <FitSheet taste=\{taste\}/, "내 조건 칸은 찾아보기 틀 한 곳");
  for (const mark of ["data-startup-profile", "data-startup-profile-clear", "data-startup-profile-close"]) assert.ok(form.includes(mark), `조건 입력에 ${mark}`);
  assert.ok(!/[ㄱ-힣]/.test(form), "조건 입력 화면 글도 문구 표로");
  for (const tag of form.match(/<button\b[^>]*>/g) ?? []) assert.match(tag, /onClick=/, `누를 데가 없는 단추 — ${tag.slice(0, 60)}`);
  for (const tag of section.match(/<button\b[^>]*>/g) ?? []) assert.match(tag, /onClick=/);
  assert.ok(!/dangerouslySetInnerHTML|innerHTML/.test(form));
  // 고르는 칸은 모두 이름표가 있다
  const controls = (form.match(/<(?:select|input)\b/g) ?? []).length;
  assert.equal((form.match(/<label\b/g) ?? []).length, controls, "칸(select · input)마다 이름표 하나");
  assert.deepEqual(form.match(/\{select\("(\w+)"\)\}/g)?.map((call) => call.slice(9, -3)), ["stage", "region", "industry", "entity", "small"], "고르는 칸 다섯(사업 상태 · 지역 · 업종 · 사업자 형태 · 소상공인) + 나이 · 해당 사항");
  assert.match(form, /type="number"/); assert.match(form, /MATCH_TRAITS\.map\(/);
  // 문구 — 다섯 언어 · 맞춤 · 단정 낱말 없음 · 원문 확인 한 줄
  const keys = (Object.keys(ko) as (keyof typeof ko)[]).filter((key) => key.startsWith("explore.startup.match."));
  assert.ok(keys.length >= 30, `조건 문구 열쇠(${keys.length})`);
  for (const key of [...section.match(/t\("explore\.startup\.match\.[a-zA-Z0-9_.]+"/g) ?? [], ...form.match(/t\("explore\.startup\.match\.[a-zA-Z0-9_.]+"/g) ?? []]) assert.ok(key.slice(3, -1) in ko, `${key}: 문구 표에 있다`);
  for (const id of MATCH_TRAITS) assert.ok(`explore.startup.match.trait.${id}` in ko);
  for (const id of MATCH_STAGES) assert.ok(`explore.startup.match.stage.${id}` in ko);
  for (const id of MATCH_ENTITIES) assert.ok(`explore.startup.match.entity.${id}` in ko);
  for (const id of MATCH_INDUSTRIES) assert.ok(`explore.startup.match.industry.${id}` in ko);
  for (const key of keys) {
    assert.ok(!/나에게|맞춤|딱 맞는|추천|받을 수 있어요|받으실 수 있|대상이에요|자격이 돼|선정돼|해당돼요|지원 가능/.test(ko[key]), `${key}: 맞춤 · 자격 단정 없음 — ${ko[key]}`);
    assert.equal(showcaseInvestWord(ko[key]), null);
    for (const lang of ["en", "ja", "zh", "vi"]) assert.ok(read(`lib/i18n/messages/${lang}.ts`).includes(`"${key}":`), `${lang}: ${key}`);
  }
  assert.match(ko["explore.startup.match.confirm"], /원문/, "원문에서 확인하라는 한 줄");
  assert.equal(ko["explore.startup.match.verdict.fit"], "맞아요"); assert.equal(ko["explore.startup.match.verdict.check"], "조건 확인 필요");
  // 모양 — 토큰 색만 · 고정 너비 없음 · 누르는 자리 44
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|box-shadow/.test(css));
  for (const name of ["matchEdit", "profileAction", "trait", "verdictChip"]) assert.ok(Number(new RegExp(`\\.${name} \\{[^}]*min-height: (\\d+)px`).exec(css)?.[1]) >= 44, `.${name} 누르는 자리 44 이상`);
  assert.match(css, /\.profileField \{[^}]*minmax\(0, 1fr\)/, "이름 · 고르기 두 칸은 넘치지 않게(minmax 0)");
  assert.match(css, /\.control \{[^}]*font-size: 16px/, "입력 글자 16(아이폰이 화면을 키우지 않게)");
}

serviceChecks.then(() => console.log("rule-startup-match: ok")).catch((error) => { console.error(error); process.exit(1); });
