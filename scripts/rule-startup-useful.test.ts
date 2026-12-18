import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { STARTUP_NOTICE_MAX, STARTUP_SOURCE_LIST_URL, mergeNotices, parseBizinfo, parseKStartup, type StartupNotice } from "../lib/startup-info/domain";
import { keyParts, summaryParts } from "../lib/startup-info/highlight";
import { BENEFIT_KINDS, WHO_KINDS, applicantOf, noticeKeyChips, stageRange, whoOf } from "../lib/startup-info/keypoint";
import { matchNotice, localOrgRegion, matchView, orderByMatch, type MatchResult, type StartupProfile } from "../lib/startup-info/match";
import { fakeStartupNotices } from "../lib/startup-info/fake";
import { startupInfoBody } from "../lib/startup-info/service";
import { ko } from "../lib/i18n/messages/ko";
import { showcaseInvestWord } from "../lib/reward-words";

/*
 * 창업 정보 '쓸모 있게 가르기'(2026-12-19 운영 실측: 공고 500건 · 프로필 {부산 · 창업 1~3년 · 청년} → 맞아요 6 · 확인 필요 452 · 조건 다름 42 — 가르기가 가르지 못함).
 * 이 시험이 지키는 일반 규칙
 *   1 공고가 말하지 않은 조건은 확인할 까닭이 아니다 — 창업 기간이 빈 공고는 중립 · K-Startup 대상 목록은 '받는 신청자 종류의 합'(낱말마다 조건이 아니다)
 *     · 기관만 받는 공고(대학 · 연구기관)는 조건 다름(칸) · 기관(주관 · 운영 · 수행 …)을 뽑는 공고는 맞아요가 될 수 없다 · '참여기업 모집'은 보통 공고
 *     · 기업마당 대상 한 낱말(중소기업 · 창업벤처 · 소상공인 …)은 사업자가 있는 손님에게 중립, 예비 창업자에게는 확인(조건 다름이 아니다)
 *   2 순서 — 조건이 있으면 맞아요(마감순) → 확인 필요, '곧 마감돼요 / 접수 중인 공고' 두 묶음으로 나누지 않는다
 *   3 핵심 — 카드 제목 아래 핵심 칩(혜택 종류 · 누가)만 노란 형광펜 · 대상 목록 통째 칠하기 없음
 *   4 읽기 쉽게 — 이유는 쉬운 한 문장 두 개까지 · 창업 기간은 범위 하나 · 조건 칸은 셋만 먼저(나머지는 '더 자세히')
 * 표는 실측 분포를 본뜬 합성 공고(기업마당 397 · K-Startup 103 비율) — 실제 바깥 호출 0.
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const strip = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const TODAY = "2026-12-19";
const ALL = "서울,부산,대구,인천,광주,대전,울산,세종,경기,강원,충북,충남,전북,전남,경북,경남,제주";

// ── 합성 표(실측 분포 본뜸) ──
type Kind = "plain" | "institution" | "operator" | "union" | "label";
const rows: Array<{ notice: StartupNotice; kind: Kind; nationwide: boolean }> = [];
{
  const b: Record<string, unknown>[] = [], bKind: Kind[] = [];
  const bizinfo = (i: number, title: string, target: string, hashTags: string, kind: Kind = "plain", summary = "기업의 성장을 돕는 사업입니다. 세부 내용은 공고문을 확인하세요.") => {
    b.push({ pblancId: `PBLN_${String(i).padStart(6, "0")}`, pblancNm: title, pblancUrl: `/web/x.do?pblancId=${i}`, jrsdInsttNm: "중소벤처기업부", reqstBeginEndDe: `20261201 ~ 2027${String(1 + (i % 12)).padStart(2, "0")}15`, bsnsSumryCn: summary, pldirSportRealmLclasCodeNm: ["금융", "기술", "수출", "내수", "창업", "경영"][i % 6], trgetNm: target, hashTags });
    bKind.push(kind);
  };
  const themes = ["수출 바우처 지원사업 참여기업 모집", "스마트공장 구축 지원사업 공고", "판로 개척 지원 참여기업 모집 공고", "디지털 전환 바우처 지원 공고", "해외 전시회 참가 지원사업 모집", "기술개발 사업 시행 공고", "정책자금 융자 지원 공고", "마케팅 지원사업 참여기업 모집"];
  let n = 0;
  // 중소기업 315 — 전국(해시태그에 시 · 도가 다 달림) 200 · 서울 하나 70 · 부산 하나 45
  for (let i = 0; i < 200; i++) bizinfo(n++, `2027년 ${themes[i % themes.length]} ${i}`, "중소기업", `${ALL},2027`);
  for (let i = 0; i < 70; i++) bizinfo(n++, `[서울] 2027년 ${themes[i % themes.length]} ${i}`, "중소기업", "서울,2027");
  for (let i = 0; i < 45; i++) bizinfo(n++, `[부산] 2027년 ${themes[i % themes.length]} ${i}`, "중소기업", "부산,2027");
  for (let i = 0; i < 43; i++) bizinfo(n++, `2027년 창업기업 ${themes[i % themes.length]} ${i}`, "창업벤처", `${ALL}`);
  for (let i = 0; i < 26; i++) bizinfo(n++, `2027년 소상공인 경영 개선 지원 ${i}`, "소상공인", `${ALL}`, "label");
  for (const [label, count] of [["마을기업", 4], ["사회적기업", 4], ["여성기업", 2], ["제조업", 2], ["장애인기업", 1]] as const) for (let i = 0; i < count; i++) bizinfo(n++, `2027년 ${label} 육성 지원사업 ${i}`, label, `${ALL}`, "label");
  // 기관을 뽑는 기업마당 공고 — 대상 칸은 흔한 '중소기업'
  for (const title of ["2027년 창업보육센터 운영기관 모집 공고", "2027년 수출 지원 수행기관 선정 공고", "2027년 지역 혁신 전문기관 공모", "2027년 판로 지원 위탁기관 모집", "2027년 홍보 영상 제작 용역 입찰 공고"]) bizinfo(n++, title, "중소기업", `${ALL}`, "operator");
  const k: Record<string, unknown>[] = [], kKind: Kind[] = [];
  const kstartup = (i: number, title: string, target: string, enyy: string, region: string, kind: Kind) => {
    k.push({ pbanc_sn: 180000 + i, biz_pbanc_nm: title, pbanc_ntrp_nm: "창업진흥원", supt_regin: region, supt_biz_clsfc: ["사업화", "멘토링ㆍ컨설팅ㆍ교육", "시설ㆍ공간ㆍ보육", "글로벌"][i % 4], aply_trgt: target, biz_enyy: enyy, pbanc_rcpt_bgng_dt: "20261201", pbanc_rcpt_end_dt: `2027${String(1 + (i % 12)).padStart(2, "0")}20`, pbanc_ctnt: "창업 기업의 성장을 돕습니다. 세부 내용은 공고문을 확인하세요.", rcrt_prgs_yn: "Y" });
    kKind.push(kind);
  };
  const UNION = "청소년, 대학생, 일반인, 대학, 연구기관, 일반기업, 1인 창조기업";
  const LADDER = "예비창업자,1년미만,2년미만,3년미만,5년미만,7년미만";
  let m = 0;
  for (let i = 0; i < 36; i++) kstartup(m++, `2027년 창업 도약 지원 프로그램 참여기업 모집 ${i}`, UNION, i % 3 === 0 ? "" : LADDER, i % 4 === 0 ? "부산" : "전국", "union");
  for (let i = 0; i < 10; i++) kstartup(m++, `2027년 초기 창업 사업화 지원 참여기업 모집 ${i}`, "일반기업", i % 2 ? "1년미만,2년미만,3년미만" : "", "전국", "union");
  for (let i = 0; i < 6; i++) kstartup(m++, `2027년 예비 창업 교육 프로그램 ${i}`, "일반인, 대학생", "예비창업자", "전국", "union");
  kstartup(m++, "2027년 창업중심대학 신규 주관기관 모집공고", "대학", "", "전국", "institution");
  for (let i = 0; i < 5; i++) kstartup(m++, `2027년 창업 지원 인프라 구축 기관 공모 ${i}`, "대학, 연구기관", "", "전국", "institution");
  for (let i = 0; i < 4; i++) kstartup(m++, `2027년 창업 프로그램 주관기관 모집 공고 ${i}`, "연구기관, 일반기업", "", "전국", "operator");
  for (let i = 0; i < 6; i++) kstartup(m++, `2027년 서울 창업 지원 참여기업 모집 ${i}`, "일반기업, 1인 창조기업", LADDER, "서울", "union");
  const bList = parseBizinfo({ jsonArray: b })!, kList = parseKStartup({ data: k })!;
  bList.forEach((notice, i) => rows.push({ notice, kind: bKind[i], nationwide: notice.region === "전국" }));
  kList.forEach((notice, i) => rows.push({ notice, kind: kKind[i], nationwide: notice.region === "전국" }));
}

const PROFILE: StartupProfile = { region: "부산", stage: "y1", traits: ["youth"] };
const count = (profile: StartupProfile) => {
  const seen = { fit: 0, check: 0, out: 0 };
  for (const { notice } of rows) seen[matchNotice(notice, profile)!.verdict]++;
  return seen;
};
console.log(`rule-startup-useful: 합성 ${rows.length}건 · {부산 · y1 · 청년} ${JSON.stringify(count(PROFILE))} · {예비} ${JSON.stringify(count({ stage: "pre" }))}`);

// ── 1 판정 규칙 ──
{
  assert.ok(rows.length >= 450, `합성 표 ${rows.length}건`);
  // 전국 · 조건 없는 공고(기업마당 중소기업 · 창업벤처, 기관 공고 아님)는 절반 넘게 맞아요
  const plainNation = rows.filter((row) => row.kind === "plain" && row.nationwide);
  const fitShare = plainNation.filter((row) => matchNotice(row.notice, PROFILE)!.verdict === "fit").length / plainNation.length;
  assert.ok(plainNation.length >= 200 && fitShare > 0.5, `전국 · 조건 없는 공고의 맞아요 비율 ${Math.round(fitShare * 100)}%(${plainNation.length}건)`);
  // 기관 공고는 어떤 손님에게도 맞아요가 아니다
  const PROFILES: StartupProfile[] = [PROFILE, { region: "서울" }, { stage: "pre" }, { stage: "y3", region: "부산" }, { region: "부산", stage: "pre", traits: ["student"] }, { stage: "y10" }];
  for (const row of rows.filter((item) => item.kind === "institution" || item.kind === "operator")) for (const profile of PROFILES) {
    const result = matchNotice(row.notice, profile)!;
    assert.notEqual(result.verdict, "fit", `기관 공고가 맞아요: ${row.notice.title} × ${JSON.stringify(profile)}`);
  }
  // 기관만 받는 K-Startup 공고 → 조건 다름(칸) · 기관을 뽑는 제목 → 확인 필요 + '기관을 뽑는 공고'
  for (const row of rows.filter((item) => item.kind === "institution")) {
    const result = matchNotice(row.notice, PROFILE)!;
    assert.equal(result.verdict, "out", `기관만 받는 공고는 조건 다름: ${row.notice.title}`);
    assert.ok(result.reasons.some((reason) => reason.tone === "out" && reason.code === "institution"));
  }
  for (const row of rows.filter((item) => item.kind === "operator")) {
    const result = matchNotice(row.notice, PROFILE)!;
    assert.ok(result.verdict !== "fit" && result.reasons.some((reason) => reason.code === "operator" && reason.tone === "check"), `기관을 뽑는 공고: ${row.notice.title}`);
  }
  // '참여기업 모집'은 보통 공고(기관을 뽑는 공고가 아니다)
  const OPERATOR_WORD = /기관|용역|입찰/;
  for (const { notice } of rows) if (!OPERATOR_WORD.test(notice.title)) for (const profile of PROFILES) assert.ok(!matchNotice(notice, profile)!.reasons.some((reason) => reason.code === "operator"), `기관 낱말 없는 제목에 '기관을 뽑는 공고': ${notice.title}`);
  // 공고가 말하지 않은 조건으로 확인하지 않는다
  for (const { notice, kind } of rows) for (const profile of PROFILES) {
    const result = matchNotice(notice, profile)!;
    for (const reason of result.reasons.filter((item) => item.tone !== "ok")) {
      const where = `${notice.title} [${notice.target}] × ${JSON.stringify(profile)} → ${reason.code}`;
      if (reason.code === "stage") assert.ok(notice.stages.length > 0 || notice.stageYears.length > 0, `창업 기간이 없는 공고에 창업 기간 이유: ${where}`);
      // '전국'으로 적힌 공고의 지역 이유는 하나뿐 — 주관이 다른 지역 지자체일 때(7장)
      if (reason.code === "region") assert.ok(notice.region !== profile.region && (notice.region !== "전국" || localOrgRegion(notice.org) !== null), where);
      if (["who", "business", "institution"].includes(reason.code)) assert.ok(notice.target.length > 0, where);
      if (reason.code === "trait" || reason.code === "small" || reason.code === "corp" || reason.code === "industry" || reason.code === "age") {
        if (kind === "union") assert.ok(!/대학생|1인 창조기업|법인|청소년/.test(notice.target) || new RegExp(String(reason.value ?? "@@")).test(notice.title) || reason.code === "trait" && /청년|여성|장애인|중장년|재창업/.test(notice.title), `신청자 종류 목록의 낱말을 조건으로 읽음: ${where}`);
      }
    }
    if (kind === "union") assert.ok(!result.reasons.some((reason) => reason.tone === "check" && ((reason.code === "trait" && ["student", "solo"].includes(String(reason.value))) || reason.code === "corp")), `K-Startup 신청자 종류 목록을 조건으로 읽지 않는다: ${notice.title} × ${JSON.stringify(profile)}`);
  }
  // 예비 창업자 × 중소기업 · 소상공인 → 확인(조건 다름이 아니다) · '사업자가 있어야'
  for (const { notice } of rows.filter((row) => row.notice.source === "bizinfo" && /^(?:중소기업|소상공인)$/.test(row.notice.target))) {
    const result = matchNotice(notice, { stage: "pre", region: "부산" })!;
    assert.notEqual(result.verdict, "out", `예비 창업자 × ${notice.target} 은 조건 다름이 아니다`);
    if (notice.region === "전국" || notice.region === "부산") assert.equal(result.verdict, "check");
    assert.ok(result.reasons.some((reason) => reason.code === "business" && reason.tone === "check"), `예비 창업자 × ${notice.target}: 사업자 이유`);
  }
  // 사업자 있는 손님 × 중소기업 · 창업벤처 → 중립(이유 없음)
  const bare = (target: string, source: StartupNotice["source"] = "bizinfo"): StartupNotice => ({ id: "x", source, title: "2027년 판로 지원 참여기업 모집", org: "", region: "전국", field: "", target, stages: [], stageYears: [], startDate: null, endDate: null, summary: "", url: STARTUP_SOURCE_LIST_URL[source] });
  for (const target of ["중소기업", "창업벤처"]) assert.deepEqual(matchNotice(bare(target), { region: "부산", stage: "y3" }), { verdict: "fit", reasons: [{ tone: "ok", code: "region", value: "전국" }] }, `${target} 은 사업자 있는 손님에게 중립`);
  assert.equal(matchNotice(bare("창업벤처"), { region: "부산", stage: "pre" })!.verdict, "fit", "창업벤처는 예비 창업자에게도 중립");
  // 소상공인 — 예 ok · 모름 확인 · 아니요 확인(글이라 조건 다름이 아니다)
  assert.equal(matchNotice(bare("소상공인"), { region: "부산", stage: "y1", small: "yes" })!.verdict, "fit");
  assert.equal(matchNotice(bare("소상공인"), { region: "부산", stage: "y1" })!.verdict, "check");
  assert.equal(matchNotice(bare("소상공인"), { region: "부산", stage: "y1", small: "no" })!.verdict, "check");
  // 여성기업 · 장애인기업 · 제조업 — 손님이 그 사항이면 맞음, 아니면 확인 · 사회적기업 · 마을기업은 늘 확인
  assert.equal(matchNotice(bare("여성기업"), { region: "부산", traits: ["women"] })!.verdict, "fit");
  assert.equal(matchNotice(bare("여성기업"), { region: "부산" })!.verdict, "check");
  assert.equal(matchNotice(bare("장애인기업"), { region: "부산", traits: ["disabled"] })!.verdict, "fit");
  assert.equal(matchNotice(bare("제조업"), { region: "부산", industry: "manufacturing" })!.verdict, "fit");
  assert.equal(matchNotice(bare("제조업"), { region: "부산", industry: "software" })!.verdict, "check");
  for (const target of ["사회적기업", "마을기업"]) assert.equal(matchNotice(bare(target), { region: "부산", stage: "y1" })!.verdict, "check");
  // K-Startup 신청자 종류 합 — 손님이 될 수 있는 종류가 하나라도 있으면 그 목록으로는 확인하지 않는다
  const k = (target: string) => bare(target, "kstartup");
  assert.equal(matchNotice(k("청소년, 대학생, 일반인, 대학, 연구기관, 일반기업, 1인 창조기업"), { region: "부산", stage: "y1" })!.verdict, "fit");
  assert.equal(matchNotice(k("청소년, 대학생, 일반인, 대학, 연구기관, 일반기업, 1인 창조기업"), { region: "부산", stage: "pre" })!.verdict, "fit");
  assert.equal(matchNotice(k("일반기업"), { region: "부산", stage: "y1" })!.verdict, "fit");
  assert.equal(matchNotice(k("일반기업"), { region: "부산" })!.verdict, "fit", "사업 상태를 안 넣었으면 될 수 있다고 본다");
  assert.equal(matchNotice(k("일반기업"), { region: "부산", stage: "pre" })!.verdict, "check", "예비 창업자 × 기업만");
  assert.equal(matchNotice(k("일반인"), { region: "부산", stage: "pre" })!.verdict, "fit");
  assert.equal(matchNotice(k("대학, 연구기관"), { region: "부산" })!.verdict, "out", "기관만 받는 공고");
  assert.equal(matchNotice(k("대학"), {})?.verdict ?? null, null, "빈 조건이면 판정 없음 그대로");
  assert.deepEqual(applicantOf("청소년, 대학생, 일반인, 대학, 연구기관, 일반기업, 1인 창조기업").kind, "union");
  assert.deepEqual(applicantOf("중소기업").kind, "label");
  assert.deepEqual(applicantOf("만 39세 이하 창업자").kind, "text");
}

// ── 2 순서 ──
{
  const sorted = mergeNotices([rows.map((row) => row.notice)], TODAY);
  const ordered = orderByMatch(sorted, PROFILE)!;
  const view = matchView(ordered, null);
  const firstCheck = view.notices.findIndex((notice) => ordered.results.get(notice.id)!.verdict === "check");
  assert.ok(firstCheck > 0 && view.notices.slice(0, firstCheck).every((notice) => ordered.results.get(notice.id)!.verdict === "fit"), "맞아요가 먼저");
  const ends = (list: StartupNotice[]) => list.map((notice) => notice.endDate ?? "9999");
  for (const part of [ordered.fit, ordered.check]) assert.deepEqual(ends(part), [...ends(part)].sort(), "각 묶음 안은 마감이 가까운 순");
  const section = strip(read("app/plan/explore/StartupInfoSection.tsx"));
  assert.match(section, /matched \? <ul\b[^>]*data-startup-list="matched"/, "조건이 있으면 목록 하나(곧 마감 · 접수 중 두 묶음으로 나누지 않는다)");
  assert.match(section, /soon\.length && !matched|!matched && soon\.length/, "곧 마감돼요 묶음은 조건이 없을 때만");
}

// ── 3 핵심 ──
{
  // 금액 칩은 없다 — 글에서 뽑은 금액은 틀린다(scripts/startup-info.test.ts H). 핵심 칩은 혜택 종류 · 누가 둘
  assert.ok(!("amount" in parseKStartup({ data: [{ pbanc_sn: 1, biz_pbanc_nm: "공고", pbanc_ctnt: "선정 기업에는 최대 3억 원을 지원합니다.", rcrt_prgs_yn: "Y" }] })![0]));

  // 혜택 종류 — 표 한 곳 · 제목 먼저, 없으면 요약 · 글에서 가장 앞에 나온 낱말
  assert.ok(BENEFIT_KINDS.length >= 15);
  for (const kind of BENEFIT_KINDS) for (const lang of ["ko", "en", "ja", "zh", "vi"]) assert.ok(read(`lib/i18n/messages/${lang}.ts`).includes(`"explore.startup.benefit.${kind.id}":`), `${lang}: 혜택 ${kind.id}`);
  const nb = (title: string, summary = ""): StartupNotice => ({ id: "x", source: "bizinfo", title, org: "", region: "", field: "", target: "", stages: [], stageYears: [], startDate: null, endDate: null, summary, url: STARTUP_SOURCE_LIST_URL.bizinfo });
  // 핵심 칩은 공고의 정해진 칸(대상)에서만 — 제목 · 요약 글에서 짐작한 혜택 · 금액은 칩으로 만들지 않는다(2026-12-19 대조: 기관 이름 '특허청' → '특허', '보증금' → '보증', '지급하지 않음' → 혜택)
  for (const title of ["[특허청] 2027 청년 창업 지원사업 모집", "[한국수출입은행] 청년 창업 상담", "청년 창업 임대 보증금 지원", "2027년 수출 바우처 지원사업"]) {
    assert.deepEqual(noticeKeyChips({ ...nb(title, "보조금은 지급하지 않음"), target: "소상공인" }), [{ kind: "who", id: "small" }], `칩은 대상 칸에서만: ${title}`);
    assert.deepEqual(noticeKeyChips(nb(title, "인증서 발급 불가")), [], `대상 칸이 없으면 칩 없음: ${title}`);
  }
  // 기관을 뽑는 공고에는 '누가' 칩을 붙이지 않는다(판정 '기관을 뽑는 공고예요'와 어긋난다)
  assert.deepEqual(noticeKeyChips({ ...nb("창업보육센터 운영기관 선정"), target: "일반기업" }), []);
  assert.ok(!/benefitOf|kind: "benefit"/.test(strip(read("lib/startup-info/keypoint.ts"))), "글에서 짐작한 혜택 칩 없음");
  // 누가 — 대상에서 짧은 이름 하나(목록 통째 아님)
  for (const id of WHO_KINDS) for (const lang of ["ko", "en", "ja", "zh", "vi"]) assert.ok(read(`lib/i18n/messages/${lang}.ts`).includes(`"explore.startup.who.${id}":`), `${lang}: 누가 ${id}`);
  assert.deepEqual(whoOf("청소년, 대학생, 일반인, 대학, 연구기관, 일반기업, 1인 창조기업"), { id: "anyone" });
  assert.deepEqual(whoOf("일반기업"), { id: "business" });
  assert.deepEqual(whoOf("대학, 연구기관"), { id: "institution" });
  assert.deepEqual(whoOf("중소기업"), { id: "sme" });
  assert.deepEqual(whoOf("소상공인"), { id: "small" });
  assert.deepEqual(whoOf("만 39세 이하 창업자"), { text: "만 39세 이하 창업자" });
  assert.equal(whoOf("수출을 준비하는 창업 기업, 해외 진출을 하려는 중소기업"), null, "긴 글은 칩으로 만들지 않는다");
  assert.equal(whoOf(""), null);
  // 요약 칠하기 — 금액 · 비율 · 수(그대로) + 혜택 낱말 · 잃는 글자 없음
  const parts = summaryParts("최대 1억 원 사업화 자금과 멘토링 10회를 드려요");
  assert.equal(parts.map((part) => part.text).join(""), "최대 1억 원 사업화 자금과 멘토링 10회를 드려요");
  assert.deepEqual(parts.filter((part) => part.key).map((part) => part.text), ["최대 1억 원", "사업화", "멘토링", "10회"]);
  assert.deepEqual(keyParts("창업 교육과 멘토링을 지원합니다.").filter((part) => part.key), [], "keyParts(수 칠하기)는 그대로");

  // 화면 — 제목 바로 아래 핵심 줄(칩 셋까지 · 형광펜은 칩에만) · 대상 목록 통째 칠하기 없음
  const section = strip(read("app/plan/explore/StartupInfoSection.tsx"));
  const css = read("app/plan/explore/startup-info.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(section, /data-startup-title="">\{notice\.title\}<\/strong>\s*\{chips\.length \? <p className=\{styles\.keyRow\} data-startup-keyrow=""/, "핵심 줄은 제목 바로 아래");
  assert.match(section, /noticeKeyChips\(notice/, "칩은 규칙 함수 하나로");
  assert.ok(!/<mark[^>]*>\{notice\.target\}<\/mark>/.test(section) && !/data-startup-target/.test(section), "대상 목록 통째 칠하기 없음");
  assert.match(section, /summaryParts\(notice\.summary\)/);
  assert.match(css, /\.keyChip \{[^}]*background: var\(--app-marker\)[^}]*color: var\(--app-on-marker\)/, "핵심 칩은 노란 형광펜 토큰");
  assert.match(css, /\.keyRow \{[^}]*flex-wrap: wrap/, "핵심 줄은 320 에서 줄바꿈");
  assert.match(css, /\.keyChip \{[^}]*overflow-wrap: anywhere|\.keyChip \{[^}]*text-overflow: ellipsis/);
  // 가짜 공고(미리보기) — 금액 · 혜택 · 누가 칩이 보이고 기관 공고가 하나 이상
  const fake = fakeStartupNotices(new Date("2026-12-19T03:00:00.000Z"));
  assert.ok(fake.filter((notice) => whoOf(notice.target)).length >= 6, "가짜 공고 대부분에 누가");
  assert.ok(fake.some((notice) => matchNotice(notice, PROFILE)!.reasons.some((reason) => reason.code === "institution" || reason.code === "operator")), "가짜 공고에 기관 공고 하나 이상");
}

// ── 4 읽기 쉽게 ──
{
  // 이유 — 쉬운 한 문장(…요) · 짧게 · 전문 말 없음 · 다섯 언어
  const why = (Object.keys(ko) as (keyof typeof ko)[]).filter((key) => key.startsWith("explore.startup.match.why."));
  for (const need of ["institution", "operator", "business", "whoCheck"]) assert.ok(why.includes(`explore.startup.match.why.${need}` as keyof typeof ko), `이유 문구 ${need}`);
  for (const key of why) {
    const text = ko[key];
    assert.match(text, /요$/, `${key}: 문장으로 — ${text}`);
    assert.ok(text.replace(/\{[a-z]+\}/g, "").length <= 22, `${key}: 짧게 — ${text}`);
    assert.ok(!/조건 정보|칸|판정|대상이에요|받을 수 있어요/.test(text), `${key}: 쉬운 말 — ${text}`);
    assert.equal(showcaseInvestWord(text), null);
    for (const lang of ["en", "ja", "zh", "vi"]) assert.ok(read(`lib/i18n/messages/${lang}.ts`).includes(`"${key}":`), `${lang}: ${key}`);
  }
  const section = strip(read("app/plan/explore/StartupInfoSection.tsx"));
  assert.match(section, /match\.reasons\.slice\(0, 2\)/, "이유는 두 개까지");
  // 창업 기간은 범위 하나
  const ns = (stages: string[], stageYears: string[]) => ({ stages, stageYears });
  assert.deepEqual(stageRange(ns(["예비 창업", "창업 3년 이내", "창업 7년 이내", "창업 10년 이내"], ["<1", "<2", "<3", "<5", "<7", "<10"])), { pre: true, years: 10, inclusive: false });
  assert.deepEqual(stageRange(ns(["창업 3년 이내", "창업 7년 이내"], ["<3", "<5", "<7"])), { pre: false, years: 7, inclusive: false });
  assert.deepEqual(stageRange(ns(["예비 창업"], [])), { pre: true, years: null, inclusive: false });
  assert.deepEqual(stageRange(ns(["창업 7년 이내"], ["<=7"])), { pre: false, years: 7, inclusive: true });
  assert.equal(stageRange(ns([], [])), null, "창업 기간이 없으면 적지 않는다");
  assert.ok(!/\.\.\.notice\.stages/.test(section), "카드에 단계 묶음을 늘어놓지 않는다");
  assert.match(section, /stageRange\(notice\)/);
  for (const key of ["explore.startup.stageRange.pre", "explore.startup.stageRange.under", "explore.startup.stageRange.within", "explore.startup.stageRange.preUnder", "explore.startup.stageRange.preWithin"]) {
    assert.ok(key in ko, key);
    for (const lang of ["en", "ja", "zh", "vi"]) assert.ok(read(`lib/i18n/messages/${lang}.ts`).includes(`"${key}":`), `${lang}: ${key}`);
  }
  // 조건 칸 — 사업 상태 · 지역 · 해당 사항만 먼저, 나머지 넷은 '더 자세히' 뒤(aria-expanded · 값이 있으면 열린 채로 시작)
  const form = strip(read("app/plan/explore/StartupMatchProfile.tsx"));
  const at = form.indexOf("{more ?");
  assert.ok(at > 0, "'더 자세히' 뒤 칸 묶음");
  const before = form.slice(0, at), after = form.slice(at);
  for (const id of ["stage", "region"]) assert.ok(before.includes(`select("${id}")`), `${id} 는 먼저`);
  assert.ok(before.includes("MATCH_TRAITS.map("), "해당 사항 알약은 먼저");
  for (const id of ["industry", "entity", "small"]) assert.ok(!before.includes(`select("${id}")`) && after.includes(`select("${id}")`), `${id} 는 '더 자세히' 뒤`);
  assert.ok(!before.includes('data-startup-profile-field="age"') && after.includes('data-startup-profile-field="age"'), "나이는 '더 자세히' 뒤");
  assert.match(form, /aria-expanded=\{more\}/); assert.match(form, /data-startup-profile-more=""/);
  assert.match(form, /useState\(\(\) => MORE_FIELDS\.some\(/, "넷 가운데 값이 있으면 열린 채로 시작");
  assert.ok("explore.startup.match.more" in ko);
  const css = read("app/plan/explore/startup-info.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const tap = (name: string) => new RegExp(`\\.${name} \\{[^}]*min-height: ([^;]+);`).exec(css)?.[1];
  assert.ok(tap("profileMore") && tap("profileMore") === tap("trait"), "'더 자세히' 누르는 자리는 해당 사항 알약과 같다");
}

// ── 6 대조에서 걸린 것(2026-12-19) — 틀린 금액 · 틀린 '맞아요'는 내보내지 않는다 ──
{
  // 긴 숫자열에도 느려지지 않는다(원문 6,000자 × 500건을 서버가 읽는다)
  for (const fn of [keyParts, summaryParts]) {
    const started = performance.now();
    fn(`1억${"1".repeat(4000)}x ${"1억 1천 ".repeat(800)}x`);
    assert.ok(performance.now() - started < 200, `금액 문법은 긴 숫자열에도 바로 끝난다: ${fn.name}`);
  }
  // 기관을 뽑는 공고 — 낱말이 달라도 맞아요가 될 수 없다 · 수혜 기업을 모으는 공고는 그대로
  const titled = (title: string): StartupNotice => ({ id: "t", source: "bizinfo", title, org: "", region: "전국", field: "", target: "중소기업", stages: [], stageYears: [], startDate: null, endDate: null, summary: "", url: STARTUP_SOURCE_LIST_URL.bizinfo });
  const who: StartupProfile = { region: "부산", stage: "y3" };
  for (const title of ["2027년 창업중심대학 주관기관 모집", "민관협력 액셀러레이터 모집 공고", "모태펀드 위탁운용사 선정", "TIPS 운영사 추가 선정", "창업지원 프로그램 운영 대행사 선정", "예비창업패키지 주관기관 및 참여기업 모집", "창업보육센터 운영기관(대학) 신규 지정", "홍보 영상 제작 용역 입찰 공고", "초기창업패키지 전담기관 모집", "창업지원기관 모집", "위탁 운영 업체 모집", "운영 파트너 모집", "성장지원기관 공모", "글로벌 창업 지원 파트너 기관 모집"]) {
    const result = matchNotice(titled(title), who)!;
    assert.equal(result.verdict, "check", `기관을 뽑는 공고는 확인 필요: ${title}`);
    assert.ok(result.reasons.some((reason) => reason.code === "operator"), title);
  }
  for (const title of ["수출 바우처 지원사업 참여기업 모집", "서울창업허브 운영기관 입주기업 모집", "액셀러레이터 연계 프로그램 참여기업 모집", "운영 자금 지원사업 공고", "온라인 판로 지원 참여업체 모집", "주관기관 지원 창업팀 모집"]) {
    assert.equal(matchNotice(titled(title), who)!.verdict, "fit", `수혜 기업을 모으는 공고는 그대로: ${title}`);
  }
  // 예비 창업자 × 이미 기업이어야 하는 대상(창업벤처만 빼고 — 예비 창업을 품는 분류) → 맞아요가 될 수 없다
  const labelled = (target: string): StartupNotice => ({ ...titled("2027년 판로 지원 참여기업 모집"), target });
  for (const target of ["중소기업", "소상공인", "여성기업", "장애인기업", "사회적기업", "마을기업", "제조업"]) {
    const result = matchNotice(labelled(target), { region: "부산", stage: "pre", traits: ["women", "disabled"], industry: "manufacturing", small: "yes" })!;
    assert.equal(result.verdict, "check", `예비 창업자 × ${target}`);
    assert.ok(result.reasons.some((reason) => reason.code === "business"), target);
  }
}

// ── 7. 출처가 '전국'이라 적어도 주관이 다른 지역 지자체면 '맞아요'가 아니다 ──────────────
// 운영 실측(2026-12-19): '전국' 308건 가운데 32건의 주관이 시 · 도(서울특별시 양천구청 · 울산광역시 …) — 부산 손님에게 '맞아요'로 나갔다
{
  const local = (org: string, region = "전국"): StartupNotice => ({ id: "x", source: "bizinfo", title: "2027년 공유오피스 입주기업 모집 공고", org, region, field: "space", target: "", stages: [], stageYears: [], startDate: "", endDate: "", summary: "", url: "https://example.com" } as StartupNotice);
  const busan: StartupProfile = { region: "부산", stage: "y1" };
  for (const [org, region] of [["서울특별시 양천구청", "서울"], ["울산광역시", "울산"], ["경기도경제과학진흥원", "경기"], ["충청북도", "충북"], ["전북특별자치도", "전북"], ["세종특별자치시", "세종"], ["강원특별자치도", "강원"], ["제주특별자치도", "제주"]] as const) {
    assert.equal(localOrgRegion(org), region, org);
    const result = matchNotice(local(org), busan)!;
    assert.equal(result.verdict, "check", `다른 지역 지자체 공고가 맞아요: ${org}`);
    assert.ok(result.reasons.some((reason) => reason.code === "region" && reason.tone === "check"), org);
    assert.equal(matchNotice(local(org), { region })!.verdict, "fit", `그 지역 손님에게는 맞아요: ${org}`);
  }
  // 시 · 도를 알 수 없는 기초 지자체 — 어느 지역 손님에게든 확인
  for (const org of ["의정부시", "동작구청", "서울 강동구청", "해남군청"]) {
    assert.equal(localOrgRegion(org), "", org);
    assert.equal(matchNotice(local(org), busan)!.verdict, "check", org);
  }
  // 같은 지역 · 나라 기관 · 민간은 그대로
  assert.equal(matchNotice(local("부산광역시"), busan)!.verdict, "fit");
  for (const org of ["중소벤처기업부", "창업진흥원장", "국세청", "산업통상부", "소상공인시장진흥공단", "인탑스 주식회사", "한국토지주택공사 경기남부지역본부", "서울경제진흥원", "방위사업청", "농촌진흥청", "지식재산처", "", "한전KDN"]) {
    assert.equal(localOrgRegion(org), null, org);
    assert.equal(matchNotice(local(org), busan)!.verdict, "fit", org);
  }
  // 지역 칸이 이미 있는 공고는 건드리지 않는다
  assert.equal(matchNotice(local("서울특별시", "부산"), busan)!.verdict, "fit");
  // 지역 조건이 없는 손님에게는 지역 이유가 없다
  assert.ok(!matchNotice(local("서울특별시"), { stage: "y1" })!.reasons.some((reason) => reason.code === "region"));
}

console.log("rule-startup-useful: ok");
