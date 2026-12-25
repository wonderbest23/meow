import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EXPLORE_ALL_VIEWS, EXPLORE_STARTUP_HASH, EXPLORE_VIEWS, exploreCleanHash, exploreViewHash, exploreViewOf } from "../lib/explore/tasks";
import { BIZINFO_KEY_ENV, KSTARTUP_KEY_ENV, STARTUP_INFO_ENGINE_ENV, STARTUP_INFO_SWITCH, startupInfoAvailable, startupInfoMode } from "../lib/startup-info/config";
import {
  STARTUP_SOURCE_LIST_URL, STARTUP_SUMMARY_MAX, STARTUP_GROUPS, STARTUP_SOON_DAYS, STARTUP_SOON_MAX, dDay, filterNotices, groupOf, kstToday, mergeNotices, noticeFacets, noticeGroups, parseBizinfo, parseDay, parseKStartup, parsePeriod, plainText, safeNoticeUrl, soonNotices,
  type StartupNotice,
} from "../lib/startup-info/domain";
import { FAKE_STARTUP_NOTICES, fakeStartupNotices } from "../lib/startup-info/fake";
import { BIZINFO_CATEGORIES, BIZINFO_MAX_PAGES, BIZINFO_URL, KSTARTUP_URL, STARTUP_INFO_TTL_MS, createStartupInfoService, startupInfoBody } from "../lib/startup-info/service";
import { HUB_TABS, hubTabOf, hubTabs } from "../lib/startup-hub/text";
import { FEATURE_SWITCHES } from "../ops/feature-switches";
import { ko } from "../lib/i18n/messages/ko";
import { showcaseInvestWord } from "../lib/reward-words";

/*
 * 찾아보기의 세 번째 보기 '창업 정보' — 정부 창업 지원사업 공고 목록(K-Startup · 기업마당 공개 API).
 * 이 시험이 지키는 규칙(실제 바깥 호출 0 — 주입한 가짜 fetch 만)
 *   A 파서는 믿지 않고 읽는다 — 응답 모양 두 가지(배열 · {item}) · 이상한 날짜 · HTML · 빠진 칸 · 모르는 모양(null → 실패로 친다)
 *   B 원문 주소는 https + 공공 사이트 허용 목록일 때만 — 아니면 출처 사이트의 목록 주소
 *   C 합치기 — 제목 기준 중복 제거 · 마감 지난 것 빼기 · 마감 임박순(마감일 없는 것은 뒤) · D-day 는 한국 날짜
 *   D 스위치 — 꺼져 있으면 available false · 창업 정보 안에서 지원사업 칸만 빠진다(성공 사례 · 투자 · 배우기는 늘 있다 — 2026-12-25). 열쇠는 둘 중 하나만 있어도 켜지고 있는 출처만 부른다
 *     합성 미리보기는 가짜 공고(바깥 호출 없음) · 가짜 엔진 값은 운영에서 무시
 *   E 열쇠 · 원 응답 · 오류 원문은 응답 · 기록에 없다
 *   F 캐시 — 6시간 안에는 다시 부르지 않고, 새로 받기에 실패하면 지난 성공본을 그대로 쓴다
 *   H 새 모양(2026-12-17) — 금액 줄은 그리지 않는다(틀린 금액을 낼 수 있어 뺐다) · 분야 큰 묶음(groupOf) · 임박 묶음(D-7 이내 · 최대 3건 · 목록과 중복 없음)
 *     화면 소스 고정: 필터는 한 줄(고르는 단추 셋) · 그림자 없음 · 고정 색 없음 · 이모지 없음
 *   G 화면 — 보기 셋의 주소 규칙 · 꺼지면 지원사업 칸만 없음 · 외부 HTML 을 그대로 그리지 않음 · 자격을 단정하는 글 없음 · 색은 토큰만
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const strip = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const TODAY = "2026-12-17";
const NOW = new Date("2026-12-17T03:00:00.000Z"); // 한국 2026-12-17 12:00
const KEY_A = "KSTARTUP-SECRET-KEY+/=="; const KEY_B = "BIZINFO-SECRET-KEY";

const kRow = (over: Record<string, unknown> = {}) => ({
  pbanc_sn: 170001, biz_pbanc_nm: "2027년 예비창업패키지 모집 공고", pbanc_ntrp_nm: "예시진흥원", sprv_inst: "예시부",
  pbanc_rcpt_bgng_dt: "20261201", pbanc_rcpt_end_dt: "20261231", supt_regin: "서울특별시", supt_biz_clsfc: "사업화", aply_trgt: "일반인,대학생",
  biz_enyy: "예비창업자,1년미만,5년미만", pbanc_ctnt: "예비 창업자에게 <b>사업화 자금</b>을&nbsp;지원합니다.", detl_pg_url: "https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do?schM=view&pbancSn=170001",
  rcrt_prgs_yn: "Y", ...over,
});
const bRow = (over: Record<string, unknown> = {}) => ({
  pblancId: "PBLN_000000000090001", pblancNm: "경기 청년 창업 공간 입주기업 모집", pblancUrl: "/web/lay1/bbs/S1T122C128/AS/74/view.do?pblancId=PBLN_000000000090001",
  jrsdInsttNm: "예시도", excInsttNm: "예시재단", reqstBeginEndDe: "20261210 ~ 20270115", bsnsSumryCn: "<p>입주 공간과 <a href=\"javascript:alert(1)\">멘토링</a>을 드립니다.</p><script>alert(1)</script>",
  pldirSportRealmLclasCodeNm: "창업", trgetNm: "중소기업", hashTags: "창업,경기,입주,2027", ...over,
});

// ── A 파서 ──
{
  // K-Startup — data 가 배열 · {item:[…]} 둘 다
  for (const body of [{ currentCount: 1, matchCount: 1, page: 1, perPage: 100, totalCount: 1, data: [kRow()] }, { data: { item: [kRow()] } }, { data: { item: kRow() } }]) {
    const list = parseKStartup(body);
    assert.ok(list && list.length === 1, "K-Startup 응답 모양 세 가지를 모두 읽는다");
    const n = list![0];
    assert.equal(n.id, "kstartup:170001"); assert.equal(n.source, "kstartup");
    assert.equal(n.title, "2027년 예비창업패키지 모집 공고"); assert.equal(n.org, "예시진흥원");
    assert.equal(n.startDate, "2026-12-01"); assert.equal(n.endDate, "2026-12-31");
    assert.equal(n.region, "서울"); assert.equal(n.field, "사업화"); assert.equal(n.target, "일반인, 대학생");
    assert.deepEqual(n.stages, ["예비 창업", "창업 3년 이내", "창업 7년 이내"]);
    assert.equal(n.summary, "예비 창업자에게 사업화 자금을 지원합니다.", "내용은 태그 · 엔티티를 뺀 평문");
    assert.equal(n.url, "https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do?schM=view&pbancSn=170001");
  }
  // K-Startup 지역 칸에 시 · 도가 둘 이상이면 하나로 정하지 않는다(빈칸) — 조건 가르기가 지역 칸을 '다르다'의 근거로 쓰기 때문(2026-12-18 독립 대조)
  const kRegion = (supt_regin: string) => parseKStartup({ data: [kRow({ supt_regin })] })![0].region;
  assert.equal(kRegion("서울,경기"), ""); assert.equal(kRegion("경기/서울/인천"), ""); assert.equal(kRegion("충청북도, 충청남도"), "");
  assert.equal(kRegion("경기"), "경기"); assert.equal(kRegion("경상남도"), "경남"); assert.equal(kRegion("전국"), "전국"); assert.equal(kRegion("서울,전국"), "전국");
  // 모르는 모양은 null(빈 목록이 아니다 — 실패로 쳐서 지난 성공본을 지키게)
  for (const bad of [null, undefined, "", "<html>오류</html>", 42, [], {}, { data: "x" }, { resultCode: "30", resultMsg: "SERVICE KEY IS NOT REGISTERED" }]) assert.equal(parseKStartup(bad), null, `K-Startup 모르는 모양: ${JSON.stringify(bad)}`);
  assert.deepEqual(parseKStartup({ data: [] }), [], "빈 목록은 빈 목록");
  // 이상한 줄 — 제목 없는 줄 · 줄이 아닌 값은 버리고, 날짜가 이상하면 null, 모집 끝(N)은 뺀다
  const odd = parseKStartup({ data: [null, 3, "x", kRow({ biz_pbanc_nm: "   " }), kRow({ pbanc_sn: 2, biz_pbanc_nm: "모집 끝난 공고", rcrt_prgs_yn: "N" }),
    kRow({ pbanc_sn: 3, biz_pbanc_nm: "날짜가 이상한 공고", pbanc_rcpt_bgng_dt: "2026-13-45", pbanc_rcpt_end_dt: 20261240, pbanc_ntrp_nm: null, sprv_inst: "예시부", supt_regin: undefined, supt_biz_clsfc: { a: 1 }, aply_trgt: ["x"], biz_enyy: 7, pbanc_ctnt: null, detl_pg_url: null, biz_aply_url: "javascript:alert(1)", biz_gdnc_url: "https://www.k-startup.go.kr/x" }),
    kRow({ pbanc_sn: undefined, biz_pbanc_nm: "번호 없는 공고" })] })!;
  assert.deepEqual(odd.map((n) => n.title), ["날짜가 이상한 공고", "번호 없는 공고"]);
  assert.deepEqual([odd[0].startDate, odd[0].endDate, odd[0].org, odd[0].region, odd[0].field, odd[0].target, odd[0].summary], [null, null, "예시부", "", "", "", ""]);
  assert.deepEqual(odd[0].stages, []);
  assert.equal(odd[0].url, "https://www.k-startup.go.kr/x", "detl_pg_url 이 없으면 다른 링크 칸 가운데 허용되는 것");
  assert.match(odd[1].id, /^kstartup:t[0-9a-z]+$/, "번호가 없으면 제목으로 만든 번호");
  // 긴 내용은 잘라 낸다
  const long = parseKStartup({ data: [kRow({ pbanc_ctnt: "가나다라마바사 ".repeat(100) })] })![0];
  assert.ok(long.summary.length <= STARTUP_SUMMARY_MAX && long.summary.endsWith("…"), `요약은 ${STARTUP_SUMMARY_MAX}자까지`);
  assert.ok(parseKStartup({ data: [kRow({ biz_pbanc_nm: "가".repeat(500) })] })![0].title.length <= 120, "제목도 길이를 자른다");

  // 기업마당 — jsonArray 가 {item:[…]} · 배열 · {item:{…}}
  for (const body of [{ jsonArray: { item: [bRow()] } }, { jsonArray: [bRow()] }, { jsonArray: { item: bRow() } }]) {
    const list = parseBizinfo(body);
    assert.ok(list && list.length === 1, "기업마당 응답 모양 세 가지를 모두 읽는다");
    const n = list![0];
    assert.equal(n.id, "bizinfo:PBLN_000000000090001"); assert.equal(n.source, "bizinfo");
    assert.equal(n.org, "예시도"); assert.equal(n.region, "경기"); assert.equal(n.field, "창업"); assert.equal(n.target, "중소기업");
    assert.equal(n.startDate, "2026-12-10"); assert.equal(n.endDate, "2027-01-15");
    assert.equal(n.summary, "입주 공간과 멘토링을 드립니다.", "태그 · 스크립트 안 글은 버린다");
    assert.equal(n.url, "https://www.bizinfo.go.kr/web/lay1/bbs/S1T122C128/AS/74/view.do?pblancId=PBLN_000000000090001", "상대 주소에는 기업마당 주소를 붙인다");
    assert.deepEqual(n.stages, []);
  }
  for (const bad of [null, "", {}, { jsonArray: "x" }, { reqErr: "인증키가 유효하지 않습니다" }, []]) assert.equal(parseBizinfo(bad), null, `기업마당 모르는 모양: ${JSON.stringify(bad)}`);
  assert.deepEqual(parseBizinfo({ jsonArray: [] }), []);
  // 기간이 글일 때 — 마감일 없음
  const open = parseBizinfo({ jsonArray: [bRow({ reqstBeginEndDe: "예산 소진시까지", hashTags: "금융,전국" }), bRow({ pblancId: "B2", pblancNm: "지역 모르는 공고", reqstBeginEndDe: null, hashTags: 3, pblancUrl: "//evil.example.com/x" })] })!;
  assert.deepEqual([open[0].startDate, open[0].endDate, open[0].region], [null, null, "전국"]);
  assert.deepEqual([open[1].endDate, open[1].region, open[1].url], [null, "", STARTUP_SOURCE_LIST_URL.bizinfo]);
  // 지역 — 해시태그에 시 · 도가 없으면 제목 맨 앞 [ ] → 소관 지자체 이름 순으로 찾는다(2026-12-18 운영: 전북 · 경남 공고의 지역이 빈칸). 어디에도 없으면 빈칸 그대로(짐작으로 '전국'을 붙이지 않는다)
  const where = (over: Record<string, unknown>) => parseBizinfo({ jsonArray: [bRow({ hashTags: "창업,2027", jrsdInsttNm: "금융위원회", ...over })] })![0].region;
  assert.equal(where({ jrsdInsttNm: "전북특별자치도" }), "전북", "소관 지자체 이름");
  assert.equal(where({ jrsdInsttNm: "강원특별자치도" }), "강원");
  assert.equal(where({ jrsdInsttNm: "경상남도", pblancNm: "[경남] 하동군 청년창업농 지원사업" }), "경남");
  assert.equal(where({ pblancNm: "[충북] 창업 공간 입주 모집" }), "충북", "제목 맨 앞 [ ]");
  assert.equal(where({ pblancNm: "[서울] 입주 모집", jrsdInsttNm: "부산광역시" }), "서울", "제목 [ ] 가 소관 기관보다 먼저");
  // 시 · 도가 여럿이면 첫 이름 하나로 정하지 않는다(2026-12-18 운영: 전국 대상 중앙 부처 공고 233건이 '서울'로 읽힘 — 해시태그에 시 · 도가 모두 달려 있었다)
  const ALL = "서울,부산,대구,인천,광주,대전,울산,세종,경기,강원,충북,충남,전북,전남,경북,경남,제주";
  assert.equal(where({ hashTags: `2026,${ALL},판매`, jrsdInsttNm: "중소벤처기업부" }), "전국", "시 · 도가 거의 다 달린 해시태그는 전국");
  assert.equal(where({ hashTags: "서울,부산,대구,인천,전남광주,대전,울산,세종,경기,강원,충북,충남,전북,경북,경남,제주,2026" }), "전국", "합쳐진 이름(전남광주)이 섞여도 전국");
  assert.equal(where({ hashTags: "창업,서울,경기,인천", jrsdInsttNm: "부산광역시", pblancNm: "[충북] 공고" }), "", "몇 곳만 달렸으면 하나로 정하지 않고, 뒤 차례(제목 · 기관)로도 넘어가지 않는다");
  assert.equal(where({ pblancNm: "[서울ㆍ경기] 입주 모집", jrsdInsttNm: "부산광역시" }), "", "제목 [ ] 에 시 · 도가 둘이면 정하지 않는다");
  assert.equal(where({ hashTags: "창업,전국,서울" }), "전국");
  assert.equal(where({ hashTags: "창업,대전,2027", pblancNm: "[충북] 공고", jrsdInsttNm: "부산광역시" }), "대전", "해시태그가 가장 먼저");
  assert.equal(where({ hashtags: "창업,울산", hashTags: undefined }), "울산", "칸 이름이 소문자로 와도 읽는다");
  assert.equal(where({ pblancNm: "KDB NextONE 부산 6기 모집 공고" }), "", "제목 가운데 낱말로는 정하지 않는다");
  assert.equal(where({ pblancNm: "[모집] 서울대 창업 강좌" }), "", "[ ] 안에 시 · 도가 없으면 넘어간다");
  assert.equal(where({}), "", "중앙 부처 공고는 빈칸");

  // 날짜 · 기간
  assert.equal(parseDay("20261231"), "2026-12-31"); assert.equal(parseDay(20261231), "2026-12-31", "숫자로 와도 읽는다"); assert.equal(parseDay("2026-12-31"), "2026-12-31"); assert.equal(parseDay("2026.12.31"), "2026-12-31"); assert.equal(parseDay("2026-12-31 18:00:00"), "2026-12-31");
  for (const bad of ["20261301", "20260230", "2026123", "00000000", "", "상시", null, undefined, 20261301, {}, "99999999", NaN]) assert.equal(parseDay(bad), null, `이상한 날짜 ${String(bad)}`);
  assert.deepEqual(parsePeriod("20220727 ~ 20220930"), { start: "2022-07-27", end: "2022-09-30" });
  assert.deepEqual(parsePeriod("2026-12-01~2026-12-31"), { start: "2026-12-01", end: "2026-12-31" });
  assert.deepEqual(parsePeriod("예산 소진시까지"), { start: null, end: null });
  assert.deepEqual(parsePeriod("20261201 ~ 예산 소진시까지"), { start: "2026-12-01", end: null });
  assert.deepEqual(parsePeriod(undefined), { start: null, end: null });
  // 평문
  assert.equal(plainText("<p>a&amp;b &lt;script&gt; &#44; &nbsp;c</p><style>p{}</style><br/>d", 100), "a&b script , c d", "엔티티를 풀고 남은 꺾쇠도 지운다");
  assert.ok(!/[<>]/.test(plainText("<img src=x onerror=alert(1)>글<<b>b>", 100)), "꺾쇠가 남지 않는다");
  assert.equal(plainText({ a: 1 }, 100), ""); assert.equal(plainText(12, 100), "12");
}

// ── B 원문 주소 ──
{
  const ok = ["https://www.k-startup.go.kr/a?b=1", "https://k-startup.go.kr/a", "https://www.bizinfo.go.kr/x", "https://www.mss.go.kr/site/smba/ex/bbs/View.do?cbIdx=310", "https://www.kised.or.kr/menu.es?mid=a1", "http://www.k-startup.go.kr/a", "www.k-startup.go.kr/a"];
  for (const url of ok) assert.match(safeNoticeUrl(url, "kstartup"), /^https:\/\/[a-z0-9.-]+\.(go|or)\.kr\//, `${url}: 그대로(https 로) 내보낸다`);
  assert.equal(safeNoticeUrl("http://www.k-startup.go.kr/a", "kstartup"), "https://www.k-startup.go.kr/a", "http 는 https 로 바꿔 내보낸다");
  const bad = ["javascript:alert(1)", "data:text/html,x", "https://evil.example.com/go.kr", "https://go.kr.evil.com/x", "https://www.k-startup.go.kr.evil.com/", "https://evilgo.kr/x", "https://user:pw@www.k-startup.go.kr/", "https://www.k-startup.go.kr:8443/x", "ftp://www.k-startup.go.kr/x", "//evil.example.com/x", "https://k-startup.go.kr@evil.com/", "", "   ", null, undefined, 3, "https://naver.com", "https://example.co.kr/x", "https://\u0000.go.kr/", "https://evil.or.kr/a", "https://kised.or.kr.evil.or.kr/a", "https://notkised.or.kr/a"];
  for (const url of bad) assert.equal(safeNoticeUrl(url, "kstartup"), STARTUP_SOURCE_LIST_URL.kstartup, `${String(url)}: 출처 목록 주소로 바꾼다`);
  // 대체 목록 주소는 실제로 열리는 곳 — 기업마당은 옛 게시판 주소가 다른 화면으로 넘어가서 첫 화면을 쓴다
  assert.equal(STARTUP_SOURCE_LIST_URL.bizinfo, "https://www.bizinfo.go.kr/");
  // 접수가 아직 시작되지 않은 공고는 "지금 접수 중" 목록에 넣지 않는다
  {
    const base = { id: "f1", source: "bizinfo" as const, title: "아직 안 열린 공고", org: "", region: "전국", field: "", target: "", stages: [], stageYears: [], summary: "", url: STARTUP_SOURCE_LIST_URL.bizinfo };
    const today = "2026-12-17";
    assert.equal(mergeNotices([[{ ...base, startDate: "2026-12-18", endDate: "2026-12-31" }]], today).length, 0, "시작 전 공고는 뺀다");
    assert.equal(mergeNotices([[{ ...base, startDate: "2026-12-17", endDate: "2026-12-31" }]], today).length, 1, "오늘 시작은 넣는다");
    assert.equal(mergeNotices([[{ ...base, startDate: null, endDate: null }]], today).length, 1, "날짜를 모르면 넣는다");
  }
  assert.equal(safeNoticeUrl("/web/x.do?a=1", "bizinfo"), "https://www.bizinfo.go.kr/web/x.do?a=1");
  assert.equal(safeNoticeUrl("/web/x.do", "kstartup"), STARTUP_SOURCE_LIST_URL.kstartup, "상대 주소는 기업마당만 붙인다");
  for (const url of Object.values(STARTUP_SOURCE_LIST_URL)) assert.match(url, /^https:\/\/www\.(k-startup|bizinfo)\.go\.kr\//);
}

// ── C 합치기 · D-day ──
{
  const n = (over: Partial<StartupNotice>): StartupNotice => ({ id: "x", source: "kstartup", title: "공고", org: "", region: "", field: "", target: "", stages: [], stageYears: [], startDate: null, endDate: null, summary: "", url: STARTUP_SOURCE_LIST_URL.kstartup, ...over });
  const merged = mergeNotices([
    [n({ id: "k1", title: "2027년 예비창업패키지 모집 공고", endDate: "2026-12-31" }), n({ id: "k2", title: "지난 공고", endDate: "2026-12-16" }), n({ id: "k3", title: "오늘 마감 공고", endDate: "2026-12-17" }), n({ id: "k4", title: "늘 받는 공고", endDate: null })],
    [n({ id: "b1", source: "bizinfo", title: "[서울] 2027년  예비창업패키지 모집공고", endDate: "2026-12-31" }), n({ id: "b2", source: "bizinfo", title: "내일 마감 공고", endDate: "2026-12-18" }), n({ id: "b3", source: "bizinfo", title: "가나다 공고", endDate: null }), n({ id: "k1", source: "bizinfo", title: "번호가 겹친 다른 공고", endDate: "2027-03-01" })],
  ], TODAY);
  assert.deepEqual(merged.map((item) => item.title), ["오늘 마감 공고", "내일 마감 공고", "2027년 예비창업패키지 모집 공고", "번호가 겹친 다른 공고", "가나다 공고", "늘 받는 공고"], "마감 임박순 · 마감일 없는 것은 뒤 · 지난 것은 빠짐 · 같은 제목은 하나(앞 출처)");
  assert.equal(merged.find((item) => item.title.startsWith("2027년"))!.source, "kstartup", "겹치면 앞 출처(K-Startup) 것을 남긴다");
  assert.equal(new Set(merged.map((item) => item.id)).size, merged.length, "번호는 겹치지 않는다(화면 key)");
  // 한국 날짜 — UTC 로는 전날인 시각
  assert.equal(kstToday(new Date("2026-12-16T15:00:00.000Z")), "2026-12-17"); assert.equal(kstToday(new Date("2026-12-16T14:59:59.000Z")), "2026-12-16");
  assert.equal(dDay("2026-12-17", TODAY), 0); assert.equal(dDay("2026-12-24", TODAY), 7); assert.equal(dDay("2027-01-01", TODAY), 15); assert.equal(dDay("2026-12-16", TODAY), -1); assert.equal(dDay(null, TODAY), null); assert.equal(dDay("이상", TODAY), null);
  // 고르기 — 받은 데이터에 실제 있는 값만
  const list = [n({ id: "1", region: "서울", field: "사업화", stages: ["예비 창업"] }), n({ id: "2", region: "경기", field: "", stages: [] }), n({ id: "3", region: "전국", field: "사업화", stages: ["예비 창업", "창업 3년 이내"] })];
  assert.deepEqual(noticeFacets(list), { regions: ["전국", "서울", "경기"], fields: ["사업화"], stages: ["예비 창업", "창업 3년 이내"] });
  assert.deepEqual(filterNotices(list, { region: "서울" }).map((item) => item.id), ["1", "3"], "지역을 고르면 그 지역 + 전국");
  assert.deepEqual(filterNotices(list, { region: "전국" }).map((item) => item.id), ["3"]);
  assert.deepEqual(filterNotices(list, { stage: "창업 3년 이내" }).map((item) => item.id), ["3"]);
  assert.deepEqual(filterNotices(list, { field: "사업화", region: "경기" }).map((item) => item.id), ["3"]);
  assert.equal(filterNotices(list, {}).length, 3);
}

// ── D 스위치 ──
{
  const prod = { NODE_ENV: "production" };
  assert.deepEqual(startupInfoMode({ ...prod }, false), { kind: "off" }, "운영 기본 = 꺼짐");
  assert.deepEqual(startupInfoMode({ ...prod, [KSTARTUP_KEY_ENV]: KEY_A, [BIZINFO_KEY_ENV]: KEY_B }, false), { kind: "off" }, "열쇠만 있고 스위치가 없으면 꺼짐");
  assert.deepEqual(startupInfoMode({ ...prod, [STARTUP_INFO_SWITCH]: "1" }, false), { kind: "off" }, "스위치만 있고 열쇠가 없으면 꺼짐");
  for (const value of ["true", "0", "on", " 1x", ""]) assert.equal(startupInfoAvailable({ ...prod, [STARTUP_INFO_SWITCH]: value, [KSTARTUP_KEY_ENV]: KEY_A }, false), false, `스위치 값 '${value}' 는 꺼짐("1" 만 켜짐)`);
  assert.deepEqual(startupInfoMode({ ...prod, [STARTUP_INFO_SWITCH]: "1", [KSTARTUP_KEY_ENV]: ` ${KEY_A} ` }, false), { kind: "live", keys: { kstartup: KEY_A } }, "열쇠 하나만 있어도 켜짐 — 있는 출처만");
  assert.deepEqual(startupInfoMode({ ...prod, [STARTUP_INFO_SWITCH]: "1", [BIZINFO_KEY_ENV]: KEY_B, [KSTARTUP_KEY_ENV]: "  " }, false), { kind: "live", keys: { bizinfo: KEY_B } });
  assert.deepEqual(startupInfoMode({ ...prod, [STARTUP_INFO_SWITCH]: "1", [BIZINFO_KEY_ENV]: KEY_B, [KSTARTUP_KEY_ENV]: KEY_A }, false), { kind: "live", keys: { kstartup: KEY_A, bizinfo: KEY_B } });
  // 합성 미리보기 = 가짜(열쇠가 있어도) · 가짜 엔진 값은 운영에서 무시
  assert.deepEqual(startupInfoMode({ ...prod, [STARTUP_INFO_SWITCH]: "1", [KSTARTUP_KEY_ENV]: KEY_A }, true), { kind: "fake" });
  assert.deepEqual(startupInfoMode({ NODE_ENV: "production", SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "prelaunch" }), { kind: "fake" }, "합성 미리보기는 env 로 스스로 알아본다");
  assert.deepEqual(startupInfoMode({ ...prod, [STARTUP_INFO_ENGINE_ENV]: "fake" }, false), { kind: "off" }, "운영에서는 가짜 엔진 값을 듣지 않는다");
  assert.deepEqual(startupInfoMode({ ...prod, [STARTUP_INFO_ENGINE_ENV]: "fake", [STARTUP_INFO_SWITCH]: "1", [KSTARTUP_KEY_ENV]: KEY_A }, false), { kind: "live", keys: { kstartup: KEY_A } });
  assert.deepEqual(startupInfoMode({ NODE_ENV: "development", [STARTUP_INFO_ENGINE_ENV]: "fake" }, false), { kind: "fake" }, "개발에서는 가짜 엔진");
  // 보기 셋은 늘 있다(2026-12-25) — 스위치가 닫는 것은 창업 정보 안의 지원사업 칸 하나
  assert.deepEqual(EXPLORE_VIEWS.map((view) => view.id), ["tasks", "showcase"], "기본 탭 표는 둘 그대로");
  assert.deepEqual(hubTabs(true).map((tab) => tab.id), ["support", "cases", "invest", "learn"]);
  assert.deepEqual(hubTabs(false).map((tab) => tab.id), ["cases", "invest", "learn"], "꺼져 있으면 지원사업 칸이 없다");
  assert.deepEqual(EXPLORE_ALL_VIEWS.map((view) => [view.id, view.label]), [["tasks", "맡길 일"], ["showcase", "사업 구경"], ["startup", "창업 정보"]]);
  // 스위치 표
  const row = FEATURE_SWITCHES.find((item) => item.env === STARTUP_INFO_SWITCH);
  assert.ok(row && row.state === "secret", "스위치 표에 secret 으로");
  assert.ok(row!.secrets!.some((name) => name.startsWith(KSTARTUP_KEY_ENV)) && row!.secrets!.some((name) => name.startsWith(BIZINFO_KEY_ENV)), "필요한 비밀값 이름 둘");
  assert.ok(row!.why && row!.why.trim().length > 0, "까닭 한 줄");
  assert.ok(!new RegExp(STARTUP_INFO_SWITCH).test(read("wrangler.jsonc")), "운영 설정에는 켜 두지 않는다");
}

// ── 가짜 공고 ──
{
  assert.ok(FAKE_STARTUP_NOTICES.length >= 8 && FAKE_STARTUP_NOTICES.length <= 14, "가짜 공고 10건쯤");
  const list = fakeStartupNotices(NOW);
  for (const item of list) {
    assert.match(item.title, /^\[예시\] /, `${item.id}: 제목에 '예시'`);
    assert.match(item.org, /예시/, `${item.id}: 기관 이름에 '예시'(실제 기관이 아니다)`);
    assert.ok(Object.values(STARTUP_SOURCE_LIST_URL).includes(item.url), `${item.id}: 주소는 출처 목록 주소`);
    assert.ok(item.summary.length > 0 && item.summary.length <= STARTUP_SUMMARY_MAX);
    assert.equal(showcaseInvestWord(`${item.title} ${item.summary} ${item.field} ${item.target}`), null, `${item.id}: 금지 낱말 없음`);
  }
  const days = list.map((item) => dDay(item.endDate, kstToday(NOW)));
  assert.ok(days.some((d) => d !== null && d <= 3) && days.some((d) => d !== null && d >= 20) && days.some((d) => d === null), "마감 임박 · 여유 · 없음이 섞여 있다");
  assert.ok(days.every((d) => d === null || d >= 0), "지난 공고는 없다");
  assert.deepEqual(list, mergeNotices([list], kstToday(NOW)), "이미 정렬 · 중복 없음");
  assert.ok(new Set(list.map((item) => item.source)).size === 2 && noticeFacets(list).regions.length >= 3 && noticeFacets(list).stages.length >= 2);
}

// ── E · F 받아 오기 · 열쇠 · 캐시 ──
const serviceChecks = (async () => {
  type Call = { url: string; init?: RequestInit };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const leak = (value: unknown) => { const text = typeof value === "string" ? value : JSON.stringify(value); assert.ok(!text.includes(KEY_A) && !text.includes(encodeURIComponent(KEY_A)) && !text.includes(KEY_B) && !/serviceKey|crtfcKey/.test(text), `열쇠가 샜다: ${text.slice(0, 120)}`); };
  const logs: string[] = [];
  const original = { warn: console.warn, error: console.error, log: console.log };
  console.warn = console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  try {
    // 1) 두 출처 모두 · 쪽 넘기기 · 주소 모양
    let clock = NOW.getTime();
    const calls: Call[] = [];
    const page1 = Array.from({ length: 100 }, (_, i) => kRow({ pbanc_sn: 1000 + i, biz_pbanc_nm: `창업 지원 공고 ${i}` }));
    const page2 = [kRow({ pbanc_sn: 2000, biz_pbanc_nm: "둘째 쪽 공고" })];
    const fetchOk = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push({ url, init });
      if (url.startsWith(KSTARTUP_URL)) { const page = new URL(url).searchParams.get("page"); return json({ totalCount: 101, matchCount: 101, page: Number(page), perPage: 100, data: page === "1" ? page1 : page2 }); }
      if (url.startsWith(BIZINFO_URL)) return json({ jsonArray: { item: [bRow()] } });
      throw new Error(`모르는 주소 ${url}`);
    }) as typeof fetch;
    // 뒤에서 받는 일(rule-startup-info-fast) — 시험은 끝난 뒤를 본다
    const behind: Promise<unknown>[] = [], keepAlive = (work: Promise<unknown>) => { behind.push(work); }, settle = () => Promise.all(behind.splice(0));
    const service = createStartupInfoService({ mode: { kind: "live", keys: { kstartup: KEY_A, bizinfo: KEY_B } }, fetch: fetchOk, now: () => clock, keepAlive });
    const first = await service.load();
    assert.ok(first.ok && first.notices.length === 102, "두 쪽 + 기업마당 한 건");
    assert.deepEqual(first.ok && first.sources, ["kstartup", "bizinfo"]);
    assert.equal(first.ok && first.fetchedAt, NOW.toISOString());
    const kCalls = calls.filter((call) => call.url.startsWith(KSTARTUP_URL)), bCalls = calls.filter((call) => call.url.startsWith(BIZINFO_URL));
    assert.equal(kCalls.length, 2, "K-Startup 은 전체 수만큼만 쪽을 넘긴다"); assert.equal(bCalls.length, BIZINFO_CATEGORIES.length, "기업마당은 분야마다 덜 찬 쪽에서 멈춘다");
    const k = new URL(kCalls[0].url);
    assert.equal(k.searchParams.get("serviceKey"), KEY_A); assert.equal(k.searchParams.get("returnType"), "json"); assert.equal(k.searchParams.get("cond[rcrt_prgs_yn::EQ]"), "Y"); assert.equal(k.searchParams.get("perPage"), "100");
    const b = new URL(bCalls[0].url);
    assert.equal(b.searchParams.get("crtfcKey"), KEY_B); assert.equal(b.searchParams.get("dataType"), "json"); assert.deepEqual(bCalls.map((call) => new URL(call.url).searchParams.get("searchLclasId")).sort(), [...BIZINFO_CATEGORIES], "기업마당은 분야 여덟을 하나씩(창업 06 만이 아니다 — rule-startup-match)");
    for (const call of calls) { assert.ok(call.init?.signal instanceof AbortSignal, "부를 때마다 시간 제한"); assert.equal(call.init?.method ?? "GET", "GET"); assert.match(call.url, /^https:\/\/(apis\.data\.go\.kr|www\.bizinfo\.go\.kr)\//); }
    leak(first); leak(startupInfoBody(first));
    // 2) 캐시 — 6시간 안에는 다시 부르지 않는다
    assert.equal(STARTUP_INFO_TTL_MS, 6 * 60 * 60 * 1000);
    clock += STARTUP_INFO_TTL_MS - 1;
    const again = await service.load();
    const firstCalls = 2 + BIZINFO_CATEGORIES.length;
    assert.equal(calls.length, firstCalls, "TTL 안에는 바깥을 다시 부르지 않는다"); assert.equal(again.ok && again.fetchedAt, NOW.toISOString());
    // 같은 때 여러 번 불러도 한 번만 받는다
    clock += 2;
    const [p, q] = await Promise.all([service.load(), service.load()]);
    assert.equal(p.ok && p.fetchedAt, NOW.toISOString(), "TTL 이 지나도 지난 목록을 바로 준다"); await settle();
    const renewed = await service.load(); assert.equal(renewed.ok && renewed.fetchedAt, new Date(clock).toISOString(), "뒤에서 받은 새것은 다음 손님이 본다");
    assert.equal(calls.length, firstCalls * 2, "TTL 이 지나면 한 번만 새로 받는다"); assert.deepEqual(p, q);

    // 3) 실패하면 지난 성공본 — 오류 원문 · 주소 · 열쇠는 어디에도 없다
    let mode: "ok" | "throw" | "500" | "html" | "badshape" = "ok"; let t = NOW.getTime(); let count = 0;
    const flaky = (async (input: RequestInfo | URL) => {
      count++; const url = String(input);
      if (mode === "throw") throw new Error(`fetch failed: ${url}`);
      if (mode === "500") return new Response(`Internal error at ${url}`, { status: 500 });
      if (mode === "html") return new Response("<html>점검 중</html>", { status: 200 });
      if (mode === "badshape") return json({ resultCode: "30", resultMsg: `SERVICE KEY IS NOT REGISTERED ${KEY_A}` });
      return url.startsWith(KSTARTUP_URL) ? json({ totalCount: 1, data: [kRow()] }) : json({ jsonArray: [bRow()] });
    }) as typeof fetch;
    const s2 = createStartupInfoService({ mode: { kind: "live", keys: { kstartup: KEY_A, bizinfo: KEY_B } }, fetch: flaky, now: () => t, keepAlive });
    const good = await s2.load();
    assert.ok(good.ok && good.notices.length === 2);
    for (const next of ["throw", "500", "html", "badshape"] as const) {
      mode = next; t += STARTUP_INFO_TTL_MS + 1; const before = count;
      await s2.load(); await settle(); const kept = await s2.load();
      assert.ok(count > before, `${next}: 새로 받으려 했다`);
      assert.ok(kept.ok && kept.notices.length === 2 && kept.fetchedAt === NOW.toISOString(), `${next}: 실패하면 지난 성공본 그대로(받은 때도 그때)`);
      leak(kept);
      const tries = count; t += 1000; await s2.load(); await settle();
      assert.equal(count, tries, `${next}: 실패 직후에는 잠깐 쉬었다가 다시 받는다(한도 지키기)`);
    }
    // 한 출처만 실패 — 성공한 쪽은 새것, 실패한 쪽은 지난 것
    mode = "ok"; t += STARTUP_INFO_TTL_MS + 1;
    const half = (async (input: RequestInfo | URL) => (String(input).startsWith(KSTARTUP_URL) ? json({ totalCount: 1, data: [kRow({ biz_pbanc_nm: "새로 받은 공고" })] }) : new Response("x", { status: 503 }))) as typeof fetch;
    const s3 = createStartupInfoService({ mode: { kind: "live", keys: { kstartup: KEY_A, bizinfo: KEY_B } }, fetch: half, now: () => t });
    const partial = await s3.load();
    assert.ok(partial.ok && partial.notices.length === 1, "한 출처만 돼도 그 출처 것은 보여 준다"); assert.deepEqual(partial.ok && partial.sources, ["kstartup"]);
    // 처음부터 실패 — 지난 성공본이 없으면 실패(빈 목록으로 속이지 않는다)
    const dead = createStartupInfoService({ mode: { kind: "live", keys: { kstartup: KEY_A } }, fetch: (async (input: RequestInfo | URL) => { throw new Error(`boom ${String(input)}`); }) as typeof fetch, now: () => t });
    const none = await dead.load();
    assert.deepEqual(none, { ok: false }, "실패는 까닭 없이 ok:false 만");
    leak(none); leak(startupInfoBody(none));
    assert.deepEqual(startupInfoBody(none), { status: 503, body: { available: true, error: "unavailable" } });
    for (const line of logs) leak(line);
    assert.ok(logs.length > 0 && logs.every((line) => !/https?:\/\//.test(line)), "기록에는 주소가 없다(출처 이름 · 까닭 낱말만)");

    // 4) 있는 출처만 부른다 · 쪽 넘기기 상한
    const only: string[] = [];
    const endless = (async (input: RequestInfo | URL) => { const url = String(input); only.push(url); const page = Number(new URL(url).searchParams.get("page") ?? new URL(url).searchParams.get("pageIndex")); return url.startsWith(KSTARTUP_URL) ? json({ totalCount: 999999, data: Array.from({ length: 100 }, (_, i) => kRow({ pbanc_sn: page * 1000 + i, biz_pbanc_nm: `공고 ${page}-${i}` })) }) : json({ jsonArray: Array.from({ length: 100 }, (_, i) => bRow({ pblancId: `B${page}-${i}`, pblancNm: `기업 공고 ${page}-${i}` })) }); }) as typeof fetch;
    const kOnly = await createStartupInfoService({ mode: { kind: "live", keys: { kstartup: KEY_A } }, fetch: endless, now: () => t }).load();
    assert.ok(only.length > 0 && only.length <= 5 && only.every((url) => url.startsWith(KSTARTUP_URL)), `열쇠가 있는 출처만 · 쪽은 5쪽까지(${only.length})`);
    assert.deepEqual(kOnly.ok && kOnly.sources, ["kstartup"]);
    only.length = 0;
    await createStartupInfoService({ mode: { kind: "live", keys: { bizinfo: KEY_B } }, fetch: endless, now: () => t }).load();
    assert.ok(only.length > 0 && only.length <= BIZINFO_CATEGORIES.length * BIZINFO_MAX_PAGES && only.every((url) => url.startsWith(BIZINFO_URL)), `기업마당은 분야마다 ${BIZINFO_MAX_PAGES}쪽까지(${only.length})`);

    // 5) 가짜 · 꺼짐 — 바깥을 부르지 않는다
    const never = (async () => { throw new Error("부르면 안 된다"); }) as typeof fetch;
    const fake = await createStartupInfoService({ mode: { kind: "fake" }, fetch: never, now: () => t }).load();
    assert.ok(fake.ok && fake.notices.length === fakeStartupNotices(new Date(t)).length && fake.sample === true);
    assert.deepEqual(await createStartupInfoService({ mode: { kind: "off" }, fetch: never, now: () => t }).load(), { ok: false });
    // 응답 몸
    assert.deepEqual(startupInfoBody(null), { status: 200, body: { available: false } }, "꺼져 있으면 available:false 하나");
    const body = startupInfoBody(first);
    assert.equal(body.status, 200);
    assert.deepEqual(Object.keys(body.body).sort(), ["available", "fetchedAt", "notices", "sample", "sources"]);
    assert.deepEqual(Object.keys((body.body as { notices: StartupNotice[] }).notices[0]).sort(), ["endDate", "field", "id", "org", "region", "source", "stageYears", "stages", "startDate", "summary", "target", "title", "url"], "공고는 정해 둔 칸만(원 응답을 싣지 않는다)");
  } finally { Object.assign(console, original); }
})();

// ── H 새 모양 — 혜택 한 줄 · 분야 묶음 · 임박 묶음 · 화면 소스 고정 ──
{

  // 금액은 따로 그리지 않는다 — 공고 글에서 금액을 뽑는 규칙은 2026-12 세 번, 2026-12-19 다섯 번의 독립 대조에서 모두 틀린 금액을 냈다
  // (융자 · 이미 받은 기업 제외 · 현물 · 주관기관 몫 · 총 예산 · 재원 한도 · 자격 조건 · 내는 돈). 틀린 금액을 보여 주느니 원문으로 보낸다. 요약 글 안의 금액 칠하기(원문 그대로)는 그대로.
  for (const file of ["lib/startup-info/domain.ts", "lib/startup-info/keypoint.ts", "lib/startup-info/fake.ts", "app/plan/explore/StartupInfoSection.tsx"]) {
    assert.ok(!/amount|firstMoney/i.test(read(file)), `금액 칸 · 금액 칩이 없다: ${file}`);
  }

  // 분야 큰 묶음 — 정해 둔 여섯 · 모르는 글은 기타
  assert.deepEqual([...STARTUP_GROUPS], ["funding", "space", "learn", "tech", "market", "people", "manage", "etc"], "기업마당 분야 전부를 받으면서 인력 · 경영이 따로 묶음(rule-startup-match)");
  const groups: Array<[string, string]> = [
    ["사업화", "funding"], ["금융", "funding"], ["융자", "funding"], ["정책자금", "funding"],
    ["시설 · 공간 · 보육", "space"], ["시설ㆍ공간ㆍ보육", "space"],
    ["멘토링 · 컨설팅 · 교육", "learn"], ["멘토링ㆍ컨설팅ㆍ교육", "learn"],
    ["기술개발(R&D)", "tech"], ["기술", "tech"], ["R&D", "tech"],
    ["글로벌", "market"], ["수출", "market"], ["판로ㆍ해외진출", "market"], ["내수", "market"],
    ["인력", "people"], ["경영", "manage"], ["창업", "etc"], ["행사 · 네트워크", "etc"], ["기타", "etc"], ["", "etc"], ["알 수 없는 분야", "etc"],
  ];
  for (const [field, want] of groups) assert.equal(groupOf(field), want, `분야 묶음: '${field}'`);
  const n = (over: Partial<StartupNotice>): StartupNotice => ({ id: "x", source: "kstartup", title: "공고", org: "", region: "", field: "", target: "", stages: [], stageYears: [], startDate: null, endDate: null, summary: "", url: STARTUP_SOURCE_LIST_URL.kstartup, ...over });
  const mixed = [n({ id: "1", field: "글로벌" }), n({ id: "2", field: "사업화" }), n({ id: "3", field: "행사 · 네트워크" }), n({ id: "4", field: "금융" })];
  assert.deepEqual(noticeGroups(mixed), ["funding", "market", "etc"], "받은 공고에 실제 있는 묶음만 · 정해 둔 순서");
  assert.deepEqual(noticeGroups([]), []);
  assert.deepEqual(filterNotices(mixed, { group: "funding" }).map((item) => item.id), ["2", "4"], "묶음으로 거른다");
  assert.deepEqual(filterNotices(mixed, { group: "etc" }).map((item) => item.id), ["3"]);
  assert.equal(filterNotices(mixed, { group: undefined }).length, 4);

  // 임박 묶음 — D-7 이내 · 가장 급한 순 · 최대 3건 · 나머지와 겹치지 않는다
  assert.equal(STARTUP_SOON_DAYS, 7); assert.equal(STARTUP_SOON_MAX, 3);
  const dated = [n({ id: "a", endDate: "2026-12-30" }), n({ id: "b", endDate: "2026-12-24" }), n({ id: "c", endDate: null }), n({ id: "d", endDate: "2026-12-17" }), n({ id: "e", endDate: "2026-12-19" }), n({ id: "f", endDate: "2026-12-25" }), n({ id: "g", endDate: "2026-12-20" }), n({ id: "h", endDate: "2026-12-16" })];
  const split = soonNotices(dated, TODAY);
  assert.deepEqual(split.soon.map((item) => item.id), ["d", "e", "g"], "오늘 마감부터 D-7 까지 가운데 가장 급한 3건");
  assert.deepEqual(split.rest.map((item) => item.id), ["a", "b", "c", "f", "h"], "나머지는 받은 순서 그대로");
  assert.equal(new Set([...split.soon, ...split.rest].map((item) => item.id)).size, dated.length, "임박 묶음과 목록은 겹치지 않고 빠지는 것도 없다");
  for (const item of split.soon) { const d = dDay(item.endDate, TODAY); assert.ok(d !== null && d >= 0 && d <= STARTUP_SOON_DAYS); }
  assert.deepEqual(soonNotices([n({ id: "a", endDate: "2026-12-25" }), n({ id: "c", endDate: null })], TODAY).soon, [], "D-8 · 마감일 없음은 임박이 아니다(묶음을 그리지 않는다)");
  assert.deepEqual(soonNotices([n({ id: "b", endDate: "2026-12-24" })], TODAY).soon.map((item) => item.id), ["b"], "D-7 은 임박");
  assert.deepEqual(soonNotices([], TODAY), { soon: [], rest: [] });

  // 가짜 공고 — 금액이 있는 것 · 없는 것, D-7 이내 2~3건
  const fake = fakeStartupNotices(NOW);
  const fakeSoon = fake.filter((item) => { const d = dDay(item.endDate, kstToday(NOW)); return d !== null && d <= STARTUP_SOON_DAYS; });
  assert.ok(fakeSoon.length >= 2 && fakeSoon.length <= 3, `가짜 공고의 D-7 이내는 2~3건(${fakeSoon.length})`);
  assert.ok(noticeGroups(fake).length >= 4, "가짜 공고의 분야 묶음 넷 이상(타일 줄 확인)");

  // 화면 소스 고정
  const section = strip(read("app/plan/explore/StartupInfoSection.tsx"));
  const css = read("app/plan/explore/startup-info.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const bar = strip(read("app/plan/explore/ExploreBar.tsx"));
  assert.equal((section.match(/<ExploreBar\b/g) ?? []).length, 1, "고르기는 [맞추기] 한 곳"); assert.match(section, /mark: \{ "data-startup-filter": filter\.id \}/);
  assert.equal((section.match(/<select\b/g) ?? []).length, 0, "첫 화면에 고르는 상자를 늘어놓지 않는다"); assert.equal((bar.match(/<select\b/g) ?? []).length, 1, "고르는 줄은 한 곳에서 모두 그린다(네이티브 select)");
  assert.match(section, /FILTERS\.filter\([^\n]*?\)\.map\(\(filter\) =>/, "고르기는 표에서"); assert.match(section, /FILTERS[^\n]*=\s*\[\s*\n(?:\s*\{ id: "(?:region|group|stage)"[^\n]*\n){3}\];/, "필터는 지역 · 분야 · 단계 셋");
  assert.ok(!/styles\.chips\b|chipsLabel|data-startup-chip/.test(section), "칩 세 줄은 없다");
  assert.ok(!/\.filters\b/.test(css), "옆으로 미는 거르기 줄은 없다"); assert.match(css, /\.profileField \{[^}]*min-height: (?:4[4-9]|[5-9]\d)px/, "고르는 줄은 누르는 자리 44 이상");
  assert.ok(!/data-startup-tile|styles\.tile|GROUP_ICON/.test(section), "분야를 두 번 고르지 않는다 — 고르기 한 줄에 분야가 있다(그림 네모 줄은 2026-12-25 에 없앴다)");
  for (const mark of ["data-startup-reset", "data-startup-soon", "data-startup-card", "data-startup-count", "data-startup-sample", "data-startup-more"]) assert.ok(section.includes(mark), `화면에 ${mark}`);
  assert.match(section, /soonNotices\(/, "임박 묶음은 규칙 함수로 고른다"); assert.match(section, /soon\.length \?/, "임박 공고가 없으면 묶음을 그리지 않는다");
  assert.match(section, /aria-pressed=\{/, "판정 단추는 눌린 상태를 알린다");
  assert.ok(!/box-shadow/.test(css), "그림자 없음(가는 테만)");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|:\s*(?:white|black|red|blue|gray|grey|silver)\s*[;}!]/.test(css), "고정 색 없음(이름 색 · hex · rgb)");
  assert.ok(!/\p{Extended_Pictographic}/u.test(section) && !/\p{Extended_Pictographic}/u.test(css), "이모지 없음 — 아이콘은 lucide");
  assert.match(bar, /from "lucide-react"/, "고르기의 아이콘은 lucide"); assert.ok(!/<svg\b/.test(section) && !/<svg\b/.test(bar), "직접 그린 아이콘은 없다");
  assert.ok(!/bookmark|search|북마크/i.test(section), "북마크 · 검색은 없다(기능이 없다)");
  for (const rule of css.match(/\.(?:filter|action|reset)\b[^{]*\{[^}]*\}/g) ?? []) if (/^\.(?:filter|action|reset) \{/.test(rule)) assert.match(rule, /min-height: 44px|height: 44px/, `누르는 자리 44 — ${rule.slice(0, 40)}`);
  assert.match(css, /\.profileField \{/); assert.match(css, /\.action \{/); assert.match(section, /className=\{styles\.action\}[^>]*data-startup-reset=/, "처음부터 단추도 같은 44 단추");
  // 문구 — 새 열쇠 · '나에게 맞는' 같은 맞춤 문구 없음
  for (const key of ["explore.startup.soonTitle", "explore.startup.openTitle", "explore.startup.reset", "explore.startup.groups", ...STARTUP_GROUPS.map((id) => `explore.startup.group.${id}`)]) assert.ok(key in ko, `문구 표에 ${key}`);
  for (const key of (Object.keys(ko) as (keyof typeof ko)[]).filter((name) => name.startsWith("explore.startup."))) assert.ok(!/나에게|맞춤|딱 맞는|추천/.test(ko[key]), `${key}: 맞춤 문구 없음(그런 기능이 없다)`);
}

// ── G 화면 ──
{
  // 주소 규칙 — 보기 셋
  assert.equal(EXPLORE_STARTUP_HASH, "#startup");
  for (const hash of ["#startup", "#startup#startup", "#startup/x"]) assert.equal(exploreViewOf(hash), "startup", `${hash}: 창업 정보`);
  for (const hash of ["", "#", "#startups", "#start", "#tasks"]) assert.equal(exploreViewOf(hash), "tasks", `${hash}: 맡길 일`);
  for (const hash of ["#showcase", "#showcase/mine", "#showcase#showcase"]) assert.equal(exploreViewOf(hash), "showcase", `${hash}: 사업 구경`);
  assert.equal(exploreCleanHash("#startup#startup"), "#startup", "겹친 주소는 하나로");
  assert.equal(exploreCleanHash("#startup"), "#startup");
  assert.equal(exploreCleanHash("#showcase/mine#showcase"), "#showcase/mine");
  assert.deepEqual([exploreViewHash("tasks"), exploreViewHash("showcase"), exploreViewHash("startup")], ["", "#showcase", "#startup"]);
  // 창업 정보의 네 칸 — 주소 #startup/칸. 모르는 칸은 첫 칸, 지원사업이 꺼져 있으면 성공 사례가 첫 칸
  for (const tab of HUB_TABS) {
    assert.equal(hubTabOf(`#startup/${tab.id}`, true), tab.id); assert.equal(exploreViewOf(`#startup/${tab.id}`), "startup");
    assert.equal(exploreCleanHash(`#startup/${tab.id}`), `#startup/${tab.id}`, "칸 주소는 새로고침해도 남는다");
    assert.equal(hubTabOf(`#startup/${tab.id}`, false), tab.id === "support" ? "cases" : tab.id);
  }
  for (const hash of ["#startup", "#startup/x", "", "#showcase"]) { assert.equal(hubTabOf(hash, true), "support"); assert.equal(hubTabOf(hash, false), "cases"); }

  const page = strip(read("app/plan/explore/page.tsx")), explore = strip(read("app/plan/explore/Explore.tsx"));
  assert.match(page, /<Explore selfSteps=\{SELF_STEPS\} startupInfo=\{startupInfoAvailable\(\)\} people=\{people\} lessons=\{lessons\} \/>/, "지원사업 칸을 넣을지는 서버가 정해 넘긴다");
  assert.ok(!/await startupInfo|startupInfoSnapshot|createStartupInfoService/.test(page), "화면의 서버 쪽은 공고를 기다리지 않는다(켜짐 판정뿐 — 탭 전환이 느려지지 않게)");
  assert.match(explore, /EXPLORE_ALL_VIEWS\.map\(/, "탭 줄은 표에서");
  assert.match(explore, /startupInfo = false/, "기본은 꺼짐");
  assert.match(explore, /view === "showcase" \? <ShowcaseSection taste=\{taste\} people=\{people\} [^\n]*?\/> : view === "startup" \? <StartupHub support=\{startupInfo\}/, "보기 셋 — 사업 구경 · 창업 정보 · 맡길 일");
  const hub = strip(read("app/plan/explore/StartupHub.tsx"));
  assert.match(hub, /hubTabs\(support\)/, "창업 정보 칸 줄은 서버 판정대로"); assert.match(hub, /tab === "support"[^\n]*<StartupInfoSection profile=\{taste\.profile\} bar=\{bar\} \/>/, "지원사업 칸");
  assert.ok(!/fetch\(|\/api\//.test(hub), "성공 사례 · 투자 · 배우기는 서버를 부르지 않는다(확인한 자료 표만)");
  assert.match(explore, /exploreViewOf\(hash\)/); assert.match(explore, /exploreCleanHash\(hash\)/);
  assert.ok(!/fetch\(|\/api\//.test(explore), "찾아보기 틀은 서버를 부르지 않는다(창업 정보 구역만 부른다)");

  const section = strip(read("app/plan/explore/StartupInfoSection.tsx"));
  assert.match(section, /^\s*"use client";/);
  assert.match(section, /fetch\("\/api\/explore\/startup-info"/, "공고는 우리 서버 길에서만 받는다");
  assert.ok(!/apis\.data\.go\.kr|bizinfoApi|serviceKey|crtfcKey/.test(section), "화면은 공공 API 를 직접 부르지 않는다");
  assert.ok(!/dangerouslySetInnerHTML|innerHTML|srcDoc|<iframe/i.test(section), "외부 글을 HTML 로 그리지 않는다(평문만)");
  for (const mark of ["data-startup-loading", "data-startup-empty", "data-startup-failed", "data-startup-retry", "data-startup-notice", "data-startup-dday", "data-startup-source", "data-startup-filter"]) assert.ok(section.includes(mark), `화면에 ${mark}`);
  const links = section.match(/<a\b[^>]*>/g) ?? [];
  assert.ok(links.length >= 1, "원문 보기 링크가 있다");
  for (const tag of links) { assert.match(tag, /target="_blank"/); assert.match(tag, /rel="noopener noreferrer"/); assert.match(tag, /href=\{safeHref\(/, "링크는 화면에서도 https 인지 한 번 더 본다"); }
  for (const tag of section.match(/<button\b[^>]*>/g) ?? []) assert.match(tag, /onClick=/, `누를 데가 없는 단추 — ${tag.slice(0, 60)}`);
  assert.ok(!/[ㄱ-힣]/.test(section), "화면 글은 문구 표(lib/i18n) 열쇠로 — 한국어를 직접 적지 않는다");
  // 문구 — 다섯 언어 · 자격 단정 금지 · 출처 한 줄
  const keys = (Object.keys(ko) as (keyof typeof ko)[]).filter((key) => key.startsWith("explore.startup."));
  assert.ok(keys.length >= 10, `문구 열쇠(${keys.length}개)`);
  for (const key of section.match(/t\("explore\.startup\.[a-zA-Z.]+"/g) ?? []) assert.ok(key.slice(3, -1) in ko, `${key}: 문구 표에 있다`);
  for (const key of keys) {
    assert.ok(!/받을 수 있어요|받으실 수 있|대상이에요|자격이 돼|선정돼|해당돼요|지원 가능/.test(ko[key]), `${key}: 자격을 우리가 단정하지 않는다 — ${ko[key]}`);
    assert.equal(showcaseInvestWord(ko[key]), null, `${key}: 금지 낱말 없음`);
  }
  assert.match(ko["explore.startup.source"], /K-Startup\(창업진흥원\)/); assert.match(ko["explore.startup.source"], /기업마당\(중소벤처기업부\)/); assert.match(ko["explore.startup.source"], /원문에서 꼭 확인/);
  for (const lang of ["en", "ja", "zh", "vi"]) for (const key of keys) assert.ok(read(`lib/i18n/messages/${lang}.ts`).includes(`"${key}":`), `${lang}: ${key}`);
  // 모양 — 색은 토큰만 · 넘침 방지
  const css = read("app/plan/explore/startup-info.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(css), "색은 토큰(--ui-* · --app-*)만");
  assert.match(css, /var\(--ui-/); assert.match(css, /overflow-wrap: anywhere/); assert.match(css, /min-width: 0/);
  assert.ok(!/\bwidth: \d{3,}px/.test(css), "고정 너비로 375 화면을 넘기지 않는다");

  // 서버 길
  const route = strip(read("app/api/explore/startup-info/route.ts"));
  assert.match(route, /export async function GET\(/); assert.ok(!/export async function (POST|PUT|PATCH|DELETE)/.test(route), "읽기 길 하나");
  assert.match(route, /talkGate\(/, "찾아보기 화면과 같은 문"); assert.match(route, /if \(!browseOpen\(gate\)\)/, "로그인 전에도 본다 — 닫힌 계정만 막는다(scripts/rule-guest-first-use.test.ts)");
  assert.match(route, /enforceRateLimit\(/);
  assert.match(route, /no-store/);
  assert.ok(!/console\.|process\.env\[|DATA_GO_KR|BIZINFO_API_KEY/.test(route), "길은 열쇠 · 기록을 직접 다루지 않는다");
  const service = strip(read("lib/startup-info/service.ts"));
  for (const call of service.match(/console\.\w+\([^\n]*\)/g) ?? []) assert.ok(!/url|error|err\b|message|key|body|\$\{(?!source|why)/i.test(call.replace(/"[^"]*"|`[^`$]*`/g, "")), `기록에 주소 · 오류 원문 · 열쇠를 넣지 않는다 — ${call}`);
  // 건드리지 않은 것
  assert.ok(existsSync(join(ROOT, "lib/grants")), "기존 정적 카탈로그(lib/grants)는 그대로 있다");
  assert.ok(!/startup-info|StartupInfo/.test(read("app/plan/explore/ShowcaseSection.tsx")), "사업 구경 구역은 그대로(서버를 부르지 않는다)");
}

serviceChecks.then(() => console.log(`startup-info: ok (가짜 공고 ${FAKE_STARTUP_NOTICES.length}건)`)).catch((error) => { console.error(error); process.exit(1); });
