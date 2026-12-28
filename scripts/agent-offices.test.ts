import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ABROAD_CAUTION, OFFICES, OFFICES_CHECKED_AT, OFFICE_KIND_LABEL, type Office } from "../lib/agent/offices";
import { BIZ_ADDRESS_LABEL, BUSINESS_TAG_LABEL, CONTRACT_LABEL, NEEDS_CHECK, cheapestFirst, checkedDay, officeAction, officeProfile, pickOffices, priceShort, regionMatches, shown } from "../lib/agent/office-pick";
import { agentChatReply } from "../lib/agent/chat-ask";
import { agentTaskHref } from "../lib/agent/links";
import { findRecipe } from "../lib/agent/recipes";
import { prepareFields } from "../lib/agent/fill";

/*
 * 사무실 주소 업체 표 · 고르는 규칙 — 업체가 몇 곳으로 늘어도 지켜야 하는 것(docs/소호오피스-업체-조사-2026-12-04.md).
 * 1) 표: 줄마다 출처(https)와 확인 날짜, 신청 주소는 https, 가격 숫자가 있으면 통화 · 단위가 있고 가격 글도 있다, id 는 겹치지 않는다
 * 2) 사실만: 못 읽은 칸은 null 이고 화면 글은 '확인 필요'. 확인 안 된 줄(verified 아님)은 '신청 화면 열기'(온라인 계약) 단추를 내지 않는다
 * 3) 제휴 · 광고가 아니다: 광고성 표현('최고 · 1위 · 추천 · 최저가')이 없고, 화면에 '제휴한 업체가 아니에요'와 확인 날짜 · '다시 확인하세요'가 있다
 * 4) 나라별 최소 개수: 한국 8곳 이상, 해외 6곳 이상(가상 주소 · 법인 설립 · 글로벌 공유 오피스가 각각 2곳 이상)
 * 5) 고르기: 가격 순위가 아니라 조건(확인됨 · 사업자등록 주소 가능 · 내 업종을 막지 않음)이 먼저. 내 업종을 안 된다고 안내한 곳은 경고가 붙어 뒤로 간다.
 *    이유 한 줄은 표의 값에서 만든다. 업종을 모르면 경고를 지어내지 않는다
 * 6) 연결: 작업 설명서 office-search 는 열려 있고 화면(/plan/agent/offices)으로 간다. office-contract 는 준비 중. 채팅 부탁 · 사업자등록 준비 화면의 주소 줄이 이 화면으로 이어진다
 * 7) 화면: 공통 단추만, 서버 · AI 를 부르지 않는다, 바깥 링크는 새 창 + rel noopener, 색은 --app-* 토큰만
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const uncomment = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const texts = (office: Office) => [office.name, office.product, office.region, office.priceText, office.minTerm, office.blockedText, office.documents, office.identity, office.duration, office.note, ...office.blocked.map((item) => item.text)].filter((text): text is string => typeof text === "string");

// 1) 표의 모양
const ids = new Set<string>();
for (const office of OFFICES) {
  assert.ok(!ids.has(office.id), `id 가 겹친다: ${office.id}`); ids.add(office.id);
  assert.match(office.id, /^[a-z0-9-]+$/, `${office.id}: id 모양`);
  assert.ok(office.name && office.product, `${office.id}: 이름 · 상품 한 줄`);
  assert.ok(office.sources.length > 0, `${office.id}: 출처가 없다`);
  for (const url of [...office.sources, office.applyUrl]) assert.match(url, /^https:\/\/[^\s]+$/, `${office.id}: 주소는 https — ${url}`);
  assert.match(office.checkedAt, /^\d{4}-\d{2}-\d{2}$/, `${office.id}: 확인 날짜`);
  assert.ok(office.checkedAt <= OFFICES_CHECKED_AT, `${office.id}: 화면에 보이는 확인 날짜(OFFICES_CHECKED_AT)가 가장 최근이어야 한다`);
  assert.ok(office.offers.length > 0 && OFFICE_KIND_LABEL[office.kind], `${office.id}: 종류`);
  assert.equal(office.country === "KR", office.kind.startsWith("kr-"), `${office.id}: 나라와 부류가 어긋난다`);
  if (office.price) {
    assert.ok(office.price.currency && office.price.per && office.price.amount > 0, `${office.id}: 가격 숫자에는 통화 · 단위가 있다`);
    assert.ok(office.priceText, `${office.id}: 가격 숫자가 있으면 본 그대로의 가격 글도 있다`);
    const digits = String(office.price.amount).replace(/\D/g, ""), seen = office.priceText!.replace(/[,.\s]/g, "");
    assert.ok(seen.includes(digits), `${office.id}: 가격 숫자(${office.price.amount})가 가격 글에 없다 — 글에 없는 숫자를 만들지 않는다`);
    if (office.country === "KR") assert.equal(office.price.currency, "KRW", `${office.id}: 한국 업체는 원`);
  }
  for (const item of office.blocked) { assert.ok(BUSINESS_TAG_LABEL[item.tag], `${office.id}: 모르는 업종 꼬리표`); assert.ok(item.text.length > 8, `${office.id}: 업종 안내 글`); }
  if (office.blocked.some((item) => item.level === "no")) assert.ok(office.blockedText, `${office.id}: 안 되는 업종이 있으면 안내 글도 있다`);
  // 2) 온라인 계약은 확인된 줄에서만 말한다
  const action = officeAction(office);
  assert.equal(action.href, office.applyUrl);
  if (!office.verified) assert.equal(action.kind, "site", `${office.id}: 확인 안 된 줄이 계약 · 상담 단추를 낸다`);
  if (action.kind === "apply") assert.ok(office.verified && office.contract === "online", `${office.id}: '신청 화면 열기'는 확인된 온라인 계약에만`);
  assert.doesNotMatch(action.label, /계약하기|결제/, `${office.id}: 단추는 화면을 여는 것뿐`);
  // 3) 광고성 표현 · 말투
  for (const text of texts(office)) {
    assert.doesNotMatch(text, /최고|1위|일등|최저가|가장 (싼|좋은|저렴)|추천|강추|인기|(환불|승인|최저가) ?보장/, `${office.id}: 광고성 표현 — ${text}`);
    assert.doesNotMatch(text, /습니다|합니다|하십시오/, `${office.id}: 해요체로 — ${text}`);
  }
}
// 2) 못 읽은 칸은 '확인 필요'
assert.equal(shown(null), NEEDS_CHECK); assert.equal(shown("  "), NEEDS_CHECK); assert.equal(shown(" 6개월 "), "6개월");
assert.equal(BIZ_ADDRESS_LABEL.unknown, NEEDS_CHECK); assert.ok(CONTRACT_LABEL.unknown.includes(NEEDS_CHECK));
assert.ok(OFFICES.some((office) => office.priceText === null), "가격을 못 읽은 업체는 지어내지 않고 비워 둔다");
for (const office of OFFICES) if (!office.priceText) { assert.equal(office.price, undefined); assert.ok(priceShort(office).includes(NEEDS_CHECK), `${office.id}: 가격을 모르면 '확인 필요'`); }
assert.equal(priceShort(OFFICES.find((office) => office.id === "coworkcity")!), "월 20,000원부터");
assert.equal(checkedDay("2026-12-04"), "12월 4일");

// 4) 나라별 최소 개수
const kr = OFFICES.filter((office) => office.country === "KR"), abroad = OFFICES.filter((office) => office.country !== "KR");
assert.ok(kr.length >= 8, `한국 ${kr.length}곳`); assert.ok(abroad.length >= 6, `해외 ${abroad.length}곳`);
for (const kind of ["abroad-address", "abroad-incorp", "global-shared"] as const) assert.ok(abroad.filter((office) => office.kind === kind).length >= 2, `해외 ${kind} 2곳 이상`);
assert.ok(kr.filter((office) => office.verified && office.contract === "online").length >= 3, "온라인으로 계약까지 되는 한국 업체");
assert.match(ABROAD_CAUTION.text, /은행.*세무사|세무사.*은행/, "해외 법인 주의: 전문가 확인"); for (const url of ABROAD_CAUTION.sources) assert.match(url, /^https:\/\/(fss\.or\.kr|taxlaw\.nts\.go\.kr)\//, "해외 법인 주의의 근거는 공식 기관");

// 5) 고르기
const banchan = officeProfile({ industry: "반찬 제조 · 온라인 판매", items: "수제 반찬 세트" }, true);
assert.ok(banchan.tags.includes("food") && banchan.tags.includes("manufacturing") && banchan.tags.includes("online-sales"));
const dev = officeProfile({ industry: "소프트웨어 개발", items: "앱 외주 개발", address: "서울 마포구 월드컵북로 1" }, false);
assert.deepEqual(dev.tags, [], "업종에 분명한 낱말이 없으면 꼬리표가 없다");
assert.deepEqual(officeProfile({}, false).tags, [], "업종을 모르면 경고를 지어내지 않는다");
{
  const picks = pickOffices(banchan, { where: "kr", offer: "address" });
  assert.equal(picks.length, kr.filter((office) => office.offers.includes("address")).length, "걸러서 숨기지 않는다 — 경고를 붙여 뒤로 보낸다");
  const order = picks.map((pick) => pick.fit);
  assert.deepEqual(order, [...order].sort((a, b) => ["match", "check", "warn"].indexOf(a) - ["match", "check", "warn"].indexOf(b)), "조건이 맞는 곳 → 확인 필요 → 경고 순");
  for (const pick of picks) {
    const blockedNo = pick.office.blocked.some((item) => item.level === "no" && banchan.tags.includes(item.tag));
    assert.equal(pick.fit === "warn", blockedNo || pick.office.bizAddress === "no", `${pick.office.id}: 내 업종을 안 된다고 안내한 곳에만 경고`);
    if (blockedNo) { assert.ok(pick.warnings.length > 0); assert.ok(pick.reason.includes(pick.warnings[0]), `${pick.office.id}: 경고 이유는 업체 안내 글에서`); }
    if (pick.fit === "match") assert.ok(pick.office.verified && pick.office.bizAddress === "yes" && pick.office.contract !== "unknown" && pick.office.blockedText !== null, `${pick.office.id}: 조건이 맞다고 하려면 확인됨 · 주소 가능 · 계약 방식 · 업종 안내를 다 읽었어야 한다`);
    assert.ok(pick.reason.length > 0 && pick.reason.length <= 120 && !pick.reason.includes("\n"), `${pick.office.id}: 이유 한 줄`);
  }
  const bisangju = picks.find((pick) => pick.office.id === "bisangju")!;
  assert.equal(bisangju.fit, "warn", "반찬 제조: 식품 · 제조를 안 된다고 안내한 곳");
  // 같은 업체가 개발 사업에는 경고 없이 조건이 맞는다
  const forDev = pickOffices(dev, { where: "kr", offer: "address", region: dev.region });
  assert.equal(forDev.find((pick) => pick.office.id === "bisangju")!.fit, "match");
  // 묶음(조건) 안은 언제나 싼 순 (사장님 2026-12-10 '모든 목록은 싼 순' · 2026-12-29 화면 점검: 39,000원 다음에 20,900원)
  for (const picks of [forDev, pickOffices(banchan, { where: "kr", offer: "address", region: "서울 마포구" }), pickOffices(dev, { where: "kr", offer: "seat", region: "부산" })]) for (const fit of ["match", "check", "warn"]) {
    const prices = picks.filter((pick) => pick.fit === fit).map((pick) => pick.office.price).map((price) => (price ? [`${price.currency}/${price.per}`, price.amount] as const : null));
    for (let i = 1; i < prices.length; i++) { const [a, b] = [prices[i - 1], prices[i]]; assert.ok(!b || (a && (a[0] !== b[0] || a[1] <= b[1])), `${fit} ${i}번째: 가격 순서가 어긋난다`); }
  }
  assert.equal(forDev[0].fit, "match");
  assert.ok(forDev.every((pick) => pick.warnings.length === 0));
}
{
  // 가격은 조건 뒤 — 더 싸도 확인 안 된 줄 · 경고가 붙은 줄은 앞에 오지 않는다
  const base = OFFICES.find((office) => office.id === "coworkcity")!;
  const row = (extra: Partial<Office>): Office => ({ ...base, blockedText: "안내 있음", blocked: [], ...extra });
  const picks = pickOffices(dev, { where: "kr", offer: "address" }, [
    row({ id: "cheap-unverified", name: "가", verified: false, price: { amount: 100, currency: "KRW", per: "month" } }),
    row({ id: "same-consult", name: "나", contract: "consult", price: { amount: 30000, currency: "KRW", per: "month" } }),
    row({ id: "no-price", name: "가나", price: undefined }),
    row({ id: "online-b", name: "라", price: { amount: 30000, currency: "KRW", per: "month" } }),
    row({ id: "online-a", name: "다", price: { amount: 20000, currency: "KRW", per: "month" } }),
    row({ id: "usd", name: "마", country: "US", kind: "abroad-address" }),
  ]);
  assert.deepEqual(picks.map((pick) => pick.office.id), ["online-a", "online-b", "same-consult", "no-price", "cheap-unverified"], "조건(확인됨) → 가격 → 값이 같으면 온라인 계약, 가격을 모르면 뒤");
  assert.match(picks.at(-1)!.reason, /확인하지 못했어요/, "확인 안 된 줄의 이유");
  assert.equal(officeAction(picks.at(-1)!.office).label, "업체 사이트 열기");
  assert.equal(officeAction(picks[0].office).label, "신청 화면 열기"); assert.equal(officeAction(picks[2].office).label, "상담 신청 페이지 열기");
  // 지역은 값이 같을 때만
  const budget = pickOffices(dev, { where: "kr", offer: "address" }, [row({ id: "over", name: "가", price: { amount: 30000, currency: "KRW", per: "month" } }), row({ id: "in", name: "나", price: { amount: 20000, currency: "KRW", per: "month" } })]);
  assert.deepEqual(budget.map((pick) => pick.office.id), ["in", "over"]);
  const near = pickOffices(dev, { where: "kr", offer: "address", region: "부산 해운대구" }, [row({ id: "seoul", name: "가", region: "서울 강남" }), row({ id: "busan", name: "나", region: "부산 · 대구" })]);
  assert.deepEqual(near.map((pick) => pick.office.id), ["busan", "seoul"], "값이 같으면 찾는 지역에 지점이 있는 곳이 먼저");
  assert.match(near[0].reason, /부산에 지점/);
  assert.ok(regionMatches(row({ region: "전국 250개 이상 지점" }), "제주 제주시")); assert.ok(!regionMatches(row({ region: "서울 강남" }), undefined)); assert.ok(!regionMatches(row({ region: null }), "서울"));
}
// 이름 옆 표 — 바로 신청할 수 있는 곳에는 없고, 아닌 곳에는 까닭이 꼭 하나 있다(묶음 제목만 보고 무엇을 확인할지 모르는 일이 없게)
for (const [who, wish] of [[banchan, "address"], [dev, "address"], [banchan, "seat"], [dev, "seat"]] as const) for (const pick of pickOffices(who, { where: "kr", offer: wish })) {
  assert.equal(pick.tag === null, pick.fit === "match", `${pick.office.id}: 표 '${pick.tag}' · ${pick.fit}`);
  assert.equal(pick.tag === "업종 제한", pick.fit === "warn" && pick.warnings.length > 0, `${pick.office.id}: 업체가 내 업종을 안 된다고 안내했을 때만 '업종 제한'`);
  assert.equal(pick.tag === "업체에 확인", pick.fit === "check" && !pick.office.verified, `${pick.office.id}: 못 본 곳만 '업체에 확인'`);
}
assert.ok(pickOffices(banchan, { where: "kr", offer: "address" }).some((pick) => pick.tag === "업종 제한"), "반찬 제조: 식품 · 제조를 안 된다고 안내한 곳이 보인다");
assert.deepEqual(officeProfile({ industry: "생산성 앱 개발", items: "일정 관리 앱" }, false).tags, [], "'생산성'은 제조가 아니다");
{
  // 카드의 사실 줄(계약 방식 · 주소 가능)을 이유가 되풀이하지 않는다
  for (const pick of pickOffices(dev, { where: "kr", offer: "address" })) assert.doesNotMatch(pick.reason, /온라인으로 계약까지|사업자등록 주소로 쓸 수 있어요/, `${pick.office.id}: 이유가 사실 줄을 되풀이한다`);
  const incorp = pickOffices(dev, { where: "abroad", offer: "incorp" });
  assert.ok(incorp.filter((pick) => pick.fit === "match").every((pick) => pick.office.verified && pick.office.contract !== "unknown"));
}
for (const offer of ["address", "incorp"] as const) {
  const picks = pickOffices(dev, { where: "abroad", offer });
  assert.ok(picks.length >= 3, `해외 ${offer} 후보`); assert.ok(picks.every((pick) => pick.office.country !== "KR"));
}
assert.ok(pickOffices(dev, { where: "kr", offer: "seat" }).length >= 2, "한국 공유 좌석 후보");

// '낮은 가격순' 이라고 적힌 묶음은 정말 싼 순서다 — 통화 · 단위가 섞인 묶음에는 적지 않는다(2026-12-29 해외 주소: HK$585 다음에 US$6.99)
for (const who of [banchan, dev]) for (const [where, offers] of [["kr", ["address", "seat"]], ["abroad", ["address", "incorp"]]] as const) for (const offer of offers) for (const fit of ["match", "check", "warn"] as const) {
  const rows = pickOffices(who, { where, offer }).filter((pick) => pick.fit === fit), known = rows.map((pick) => pick.office.price).filter((price) => !!price);
  if (cheapestFirst(rows)) assert.ok(known.length > 1 && known.every((price, i) => price.currency === known[0].currency && price.per === known[0].per && (i === 0 || known[i - 1].amount <= price.amount)), `${where} ${offer} ${fit}: '낮은 가격순'인데 싼 순서가 아니다`);
  else assert.ok(new Set(known.map((price) => `${price.currency}/${price.per}`)).size !== 1 || known.length < 2, `${where} ${offer} ${fit}: 싼 순서인데 적지 않는다`);
}
assert.equal(cheapestFirst(pickOffices(dev, { where: "abroad", offer: "address" })), false, "통화가 섞인 해외 주소");

// 6) 연결
const search = findRecipe("office-search")!, contract = findRecipe("office-contract")!;
assert.equal(search.status, "ready"); assert.equal(search.mode, "remote"); assert.equal(search.page?.path, "offices");
assert.equal(contract.status, "soon", "계약 화면 대행은 다음 조각");
assert.equal(agentTaskHref("office-search", "p 1"), "/plan/agent/offices?planId=p%201");
assert.ok(existsSync(new URL("../app/plan/agent/offices/page.tsx", import.meta.url)), "화면 주소가 있다");
for (const said of ["소호 오피스 찾아 줘", "비상주 사무실 알아봐 줘", "공유오피스 비교해 주세요", "해외 법인 주소 찾아 줘", "가상 오피스 알아봐 줄 수 있어?", "사업장 주소 구해 줘"]) {
  const reply = agentChatReply(said, "p1");
  assert.equal(reply?.action?.href, "/plan/agent/offices?planId=p1", `${said} → 사무실 주소 찾기 화면`);
  assert.equal(reply?.action?.label, "후보 보기"); assert.equal(reply?.remote ?? null, null, "서버 브라우저 대행이 아니다");
}
for (const said of ["비상주 사무실 계약해 줘", "소호 오피스 계약 진행해 줘"]) assert.ok(!agentChatReply(said, "p1")?.action?.href.includes("offices"), `${said}: 계약은 아직 준비 중`);
for (const said of ["해외 주소로 배송해 줘", "해외 법인 설립해 줘", "사무실 청소 업체 찾아 줘"]) assert.ok(!agentChatReply(said, "p1")?.action?.href.includes("offices"), `${said}: 사무실 주소 찾기가 아니다`);
const address = prepareFields(findRecipe("biz-registration")!, {}).find((field) => field.vaultKey === "address")!;
assert.equal(address.before?.recipeId, "office-search", "사업자등록 준비 화면의 주소 줄 → 사무실 주소 찾기");
assert.equal(address.before!.text, "소호오피스 찾기", "가는 화면과 같은 이름으로 부른다");
assert.ok(search.title.startsWith(address.before!.text));
const task = uncomment(read("app/plan/agent/AgentTask.tsx"));
assert.match(task, /findRecipe\(field\.before\.recipeId\)\?\.status === "ready" \? agentTaskHref\(field\.before\.recipeId, plan\.id\) : null/, "이어 주는 일은 열려 있을 때만");

// 7) 화면
const screen = uncomment(read("app/plan/agent/offices/AgentOffices.tsx")), css = read("app/plan/agent/offices/offices.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
assert.doesNotMatch(screen, /<(?:button|input|textarea|select)\b/, "맨 버튼 · 입력칸 — AppButton 으로");
assert.doesNotMatch(screen, /style=\{\{/); assert.doesNotMatch(screen, /\bfetch\(|["'`]\/api\//, "서버 · AI 를 부르지 않는다");
assert.doesNotMatch(screen, /["'`]\/plan\/agent/, "주소는 lib/agent/links 로");
for (const [tag] of screen.matchAll(/<(?:a|AppButton as="a")\b[^>]*href=\{[^>]*>/g)) { assert.match(tag, /target="_blank"/, `바깥 링크는 새 창: ${tag.slice(0, 60)}`); assert.match(tag, /rel="noopener noreferrer"/); }
assert.match(screen, /오늘창업과 제휴한 업체가 아니에요/, "제휴가 아니라는 한 줄");
assert.match(screen, /가격과 조건은 \{checkedDay\(OFFICES_CHECKED_AT\)\}에 확인한 내용이에요\. 계약 전에 업체 화면에서 다시 확인하세요\./, "확인 날짜 한 줄");
assert.match(screen, /계약 · 결제는 업체 화면에서 직접 하셔야 해요/, "계약 · 결제는 손님이 직접");
assert.match(screen, /<section key=\{group\.fit\}[\s\S]*?\{group\.title\}\{cheapestFirst\(group\.rows\) && <span>낮은 가격순<\/span>\}<\/h2>/, "조건이 맞는 정도로 묶고 순서를 적는다"); assert.doesNotMatch(screen, /FIT_BADGE|조건에 맞는 순/, "카드마다 표를 되풀이하지 않는다");
assert.match(screen, /pickOffices\(profile,/, "순서는 고르는 규칙이 정한다"); assert.match(screen, /officeAction\(office\)/, "단추는 규칙이 정한다");
assert.equal(screen.split("data-office-open").length - 1, 1, "카드의 단추는 하나");
for (const text of [...screen.matchAll(/>([^<>{}\n]*[가-힣][^<>{}\n]*)</g), ...screen.matchAll(/["'`]([^"'`\n]*[가-힣][^"'`\n]*)["'`]/g)].map((match) => match[1])) {
  assert.doesNotMatch(text, /레시피|금고|vault|recipe|설명서|추천|최고|1위|습니다|합니다/i, `손님이 읽는 글 — ${text}`);
}
// 색은 토큰만 — 앱 공통(--app-*) · 새 화면 토큰(--ui-*) · 틀이 주는 강조색(--frame-*). 새 모양 값은 lib/look/frame-v2.json(사장님 2026-12-17 남은 화면 맞추기), scripts/rule-frame-v2.test.ts 가 본다
assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, "색은 토큰만");
for (const [, name] of css.matchAll(/var\(--([a-z-]+)/g)) assert.match(name, /^(?:app|ui|frame)-/, `--app-* · --ui-* · --frame-* 토큰이 아니다: --${name}`);
assert.doesNotMatch(css, /outline:\s*(?:none|0)\b/); assert.match(css, /word-break:keep-all; overflow-wrap:anywhere;/);
for (const [, size] of css.matchAll(/font-size:\s*([^;}]+)/g)) assert.ok(parseFloat(size) >= 0.8125, `글자가 13px 밑이다: ${size}`);

console.log(`agent-offices ok: 한국 ${kr.length}곳 · 해외 ${abroad.length}곳(확인됨 ${OFFICES.filter((office) => office.verified).length} · 확인 필요 ${OFFICES.filter((office) => !office.verified).length}), 온라인 계약 ${OFFICES.filter((office) => officeAction(office).kind === "apply").length}곳`);
