import assert from "node:assert/strict";
import { DOMAIN_PRODUCT_AMOUNT, DOMAIN_PRODUCT_NAME, PLAN_FREE_DAILY_LIMIT, TERMS_VERSION, HOMEPAGE_CARE_PRODUCT_AMOUNT, HOMEPAGE_CARE_PRODUCT_NAME, HOMEPAGE_MAKE_PRODUCT_AMOUNT, HOMEPAGE_MAKE_PRODUCT_NAME } from "../lib/payments/domain";
const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
import { readFileSync } from "node:fs";
import { applyCurrentPlatformPolicy, countryNamesKo, createLegalDocument, defaultPlatformLegalSettings, evaluatePlatformLaunchReadiness, formatRoadAddress, platformLegalSettingsSchema } from "../lib/platform-legal/domain";
import { ftcBusinessCheckUrl } from "../lib/platform-legal/footer";
import { AI_TRANSFER_AGENT_ITEMS } from "../lib/platform-legal/domain";
import { RETENTION_DAYS } from "../lib/retention/rules";
import { AUTONOMY_DEFAULT, AUTONOMY_LEVELS } from "../lib/prefs/autonomy";
import { hashIdentityToken, userProjectToken } from "../lib/identity-tokens";

const draftReadiness = evaluatePlatformLaunchReadiness(defaultPlatformLegalSettings, { authConfigured: true, paymentsConfigured: true });
assert.equal(draftReadiness.ready, false);
assert.equal(draftReadiness.paymentAllowed, false);
assert.equal(draftReadiness.siteOpen, false);
assert.ok(draftReadiness.missing.includes("대표자명"));
assert.ok(draftReadiness.missing.includes("실제 국외 처리 국가"));
assert.ok(draftReadiness.missing.includes("통신판매업 신고 완료 또는 신고 면제 근거"));

const complete = platformLegalSettingsSchema.parse({
  ...defaultPlatformLegalSettings,
  operatorName: "오늘창업 테스트",
  representativeName: "테스트 대표",
  businessRegistrationNumber: "123-45-67890",
  mailOrderStatus: "reported",
  mailOrderSalesNumber: "2026-서울테스트-0001",
  businessAddress: "서울특별시 테스트구 테스트로 1",
  supportEmail: "help@example.com",
  supportPhone: "02-0000-0000",
  privacyOfficer: "테스트 책임자",
  privacyEmail: "privacy@example.com",
  overseasCountries: "미국, 대한민국",
  infrastructureCountries: "싱가포르, 대한민국, 미국",
  openAiRegionConfirmed: true,
  infrastructureRegionConfirmed: true,
  authEmailDeliveryConfirmed: true,
  legalReviewConfirmed: true,
});

const freeReady = evaluatePlatformLaunchReadiness(complete, { authConfigured: true, paymentsConfigured: false });
assert.equal(freeReady.ready, true);
assert.equal(freeReady.paymentAllowed, false);
assert.equal(freeReady.siteOpen, true);
assert.equal(freeReady.commerceReportReady, true);
const paidReady = evaluatePlatformLaunchReadiness(complete, { authConfigured: true, paymentsConfigured: true });
assert.equal(paidReady.paymentAllowed, true);
assert.equal(evaluatePlatformLaunchReadiness(complete, { authConfigured: false, paymentsConfigured: true }).paymentAllowed, false);

const business = createLegalDocument("business", complete);
assert.ok(business.sections[0].items?.some((item) => item.includes("123-45-67890")));
// 2026-12-27 사업계획서 무료 — 판매 목록의 값은 도메인 연결뿐이고, 계획서 줄은 무료와 하루 편수(가격표 한 곳)를 말한다
assert.ok(business.sections.some((section) => section.items?.some((item) => item.includes(DOMAIN_PRODUCT_NAME) && item.includes(won(DOMAIN_PRODUCT_AMOUNT)))));
assert.ok(business.sections.some((section) => section.items?.some((item) => item.startsWith("사업계획서") && item.includes("무료(로그인 필요)") && item.includes(`하루 ${PLAN_FREE_DAILY_LIMIT}편`) && !/\d원/.test(item))));
const businessText = JSON.stringify(business);
assert.ok(!businessText.includes("카카오뱅크 계좌이체"), "받지 않는 결제 수단을 안내하지 않는다");
for (const expected of ["신용·체크카드", "나이스페이먼츠", won(DOMAIN_PRODUCT_AMOUNT), "만들기·수정·공개: 무료"]) assert.ok(businessText.includes(expected), expected);
// 19,000원은 홈페이지 관리(2026-12-28)의 값으로만 — 그 줄을 빼면 예전 홈페이지 상품 값은 없다
for (const line of [`${HOMEPAGE_MAKE_PRODUCT_NAME}: ${won(HOMEPAGE_MAKE_PRODUCT_AMOUNT)}`, `${HOMEPAGE_CARE_PRODUCT_NAME}: ${won(HOMEPAGE_CARE_PRODUCT_AMOUNT)}`]) assert.ok(businessText.includes(line), line);
for (const gone of ["사업계획서 + 홈페이지:", "49,000원", "19,000원", "59,000원"]) assert.ok(!businessText.replaceAll(`${HOMEPAGE_CARE_PRODUCT_NAME}: ${won(HOMEPAGE_CARE_PRODUCT_AMOUNT)}`, "").includes(gone), `판매를 마친 값 ${gone}`);
// 다시 생성 10회 추가는 2026-11-30 판매를 마쳤다 — 판매 목록 · 환불 확인 문장에 없다
for (const gone of ["다시 생성 10회 추가", "다시 생성 추가 횟수는 남은"]) assert.ok(!businessText.includes(gone), gone);
// 오픈 범위(2026-10-08): 팔지 않는 상품(AI 수정 토큰·맞춤 홈페이지 제작)은 판매 목록에 없다. 토큰 묶음은 이름으로 본다
for (const closed of ["홈페이지 AI 수정 토큰 20만", "맞춤 홈페이지 제작", "홈페이지 AI 수정 토큰, 맞춤 홈페이지 디자인"]) assert.ok(!businessText.includes(closed), closed);
const ai = createLegalDocument("ai", complete);
// AI 처리 국가는 업체 표(AI_TRANSFER_RECIPIENTS)의 확인된 값 — 동의 카드와 같은 자료(scripts/ai-transfer-consent.test.ts)
assert.ok(ai.sections.some((section) => section.items?.some((item) => item.includes("처리 국가: 미국"))));
const privacy = createLegalDocument("privacy", complete);
assert.ok(privacy.sections.some((section) => section.title.includes("개인정보")));
const privacyText = JSON.stringify(privacy);
for (const expected of ["나이스페이먼츠", "승인번호", "수집·저장하지 않습니다", "Resend"]) assert.ok(privacyText.includes(expected), expected);
assert.ok(!privacyText.includes("현재 대금은 안내된 계좌로 직접 이체받고"));
for (const expected of ["5년 (전자상거래", "3개월 (통신비밀보호법)", "1833-6972", "118", "1301", "182", "2026-09-28 시행", "2026-10-05 시행", "2026-10-14 시행", "카카오·구글·애플", "앱 안 결제", "Google LLC(Google Play 결제 확인)", "제3자에게 제공하지 않습니다", "카카오·구글", "privacy@supabase.com", "privacyquestions@cloudflare.com", "support@resend.com", "홈페이지 운영자(이용자)"]) assert.ok(privacyText.includes(expected), expected);
assert.ok(JSON.stringify(ai).includes("anthropic_privacy@kimchang.com"));
const terms = JSON.stringify(createLegalDocument("terms", complete));
for (const expected of ["충전일부터 1년", "도메인 등록(구매)은 이용자가"]) assert.ok(terms.includes(expected), expected);
// 약관 4항에 AI 수정 토큰 가격이 있다(새로 팔지 않는 상품이라 이미 충전한 토큰의 기준으로) — 사업자 정보의 판매 목록에는 없다
assert.ok(terms.includes("AI 수정 토큰: 지금은 새로 판매하지 않습니다. 이미 충전한 토큰은 20만 토큰 9,900원(부가세 포함) 기준"), "terms state the token price");
// 사업계획서 고치기(2026-11-30 대표 승인 · 2026-12-27 무료가 된 뒤에도 AI 로 다시 쓰지 않는다) — 표대로, 코드로 확인한 사실만
for (const text of ["7. 사업계획서 수정", "작성을 시작한 뒤에는 인공지능으로 본문을 다시 쓰거나, 바꾼 답으로 새로 작성하지 않습니다.", "고친 글은 Word·PDF 다운로드에 그대로 들어갑니다.", "고친 문장이 그대로 옮겨지지 않을 수 있습니다.", "따로 산 추가 횟수 중 쓰지 않은 횟수는 그만큼 환불을 요청할 수 있습니다."]) assert.ok(terms.includes(text), text);
assert.ok(!terms.includes("7. 다시 생성 횟수") && !terms.includes("Word·PDF·PPT 다운로드에 그대로"), "PPT 에 고친 문장이 그대로 들어간다고 약속하지 않는다");
{
  const refundText = JSON.stringify(createLegalDocument("refund", complete));
  assert.ok(refundText.includes("6. 예전에 산 다시 생성 추가 횟수") && refundText.includes("다시 생성 추가 횟수는 2026년 11월 30일에 판매를 마쳤습니다."));
  assert.ok(!refundText.includes("다시 생성 추가 구매") && !refundText.includes("AI 수정 토큰·다시 생성"), "환불 요약에 판매를 마친 상품이 없다");
}
assert.ok(!businessText.includes("AI 수정 토큰: 지금은"), "the business-info sales list does not list tokens");
// 앱 안에서 여는 안내는 앱에서 파는 상품이 없다고만 말한다(App Store 3.1.1 — 앱 안에서 카드·웹 결제를 안내하지 않는다 · 2026-12-27 사업계획서 무료)
const appBusiness = JSON.stringify(createLegalDocument("business", complete, { inApp: true }));
const appTerms = JSON.stringify(createLegalDocument("terms", complete, { inApp: true }));
for (const text of [appBusiness, appTerms]) {
  assert.ok(text.includes("앱 안에서는 지금 판매하는 상품이 없습니다"), "app documents say nothing is sold in the app");
  assert.ok(!/결제 방법: [^"]*(카드|나이스)/.test(text), "app documents do not list card payment as a way to pay");
}
assert.ok(terms.includes("앱 안에서는 지금 판매하는 상품이 없습니다"), "the web terms also say the apps sell nothing");
const refund = createLegalDocument("refund", complete);
assert.match(refund.summary, /단순 변심 환불이 제한/);
assert.ok(refund.sections.some((section) => section.paragraphs?.some((paragraph) => paragraph.includes("표시·광고 또는 계약 내용과 다르게"))));
const refundText = JSON.stringify(refund);
for (const expected of ["reportaproblem.apple.com", won(Math.floor((DOMAIN_PRODUCT_AMOUNT * 9) / 12)), "5,940원", "연결을 완료한 날부터 7일 이내", "충전일부터 1년", "승인 취소", "3영업일 이내"]) assert.ok(refundText.includes(expected), expected);
const upgradedPolicy = applyCurrentPlatformPolicy({ ...complete, policyEffectiveDate: "2026-07-19", refundAfterSupply: "이전 기준" });
assert.equal(upgradedPolicy.policyEffectiveDate, "2027-01-12", "시행일 2027-01-12(홈페이지 제작 · 홈페이지 관리)");
// 16조 — 바뀐 내용은 시행 전에 이 글에서 알린다. 약관 판 이름도 같은 날짜다
assert.ok(terms.includes("17. 이번에 바뀐 내용") && terms.includes("시행일 2027-01-12: 홈페이지 제작") && terms.includes("시행일 2027-01-05: 사업계획서를 무료로 바꾸고"), "무엇이 언제 바뀌는지 약관에 적는다");
assert.ok(TERMS_VERSION.startsWith("2027-01-12"), "결제 때 남기는 약관 판도 같은 날짜");
assert.match(upgradedPolicy.serviceSupplyTiming, /NicePay/);
assert.match(upgradedPolicy.refundAfterSupply, /단순 변심/);

// 환불 기준은 '작성이 시작되기 전(시작 못 함·실패)/시작된 뒤' 하나(대표 결정 2026-11-17, 결제하면 바로 작성 시작) — 예전 '결제 승인 즉시 제공'·'생성이 시작되지 않았으면'이 함께 있어 모호했다
const ONE_RULE_BEFORE = "작성이 시작되지 못했거나 작성이 실패하면 전액 환불됩니다";
const ONE_RULE_AFTER = "작성이 시작된 뒤에는 AI 작성 비용이 들어 환불되지 않습니다";
assert.ok(refundText.includes(ONE_RULE_BEFORE) && refundText.includes(ONE_RULE_AFTER), "refund page states the one rule");
assert.ok(terms.includes(ONE_RULE_AFTER) && terms.includes("결제 후 사업계획서 작성이 시작된 때가"), "terms use the same moment");
assert.ok(businessText.includes(ONE_RULE_BEFORE), "business-info refund check uses the same rule");
for (const text of [refundText, terms, businessText]) {
  assert.ok(!text.includes("생성이 실제로 시작되지 않았다면"), "the old 'generation not started' rule is gone");
  assert.ok(!text.includes("결제 승인(앱 안 결제는 스토어 결제 확인)이 맞춤 디지털 결과물 제공 개시 시점"), "payment approval is no longer the refund moment");
  assert.ok(text.includes("제17조 제2항") || text === businessText, "the e-commerce act withdrawal limit stays");
}
const appRefund = JSON.stringify(createLegalDocument("refund", complete, { inApp: true }));
assert.ok(appRefund.includes("작성이 시작되지 못했거나 실패했다면 전액 환불 대상") && appRefund.includes("App Store"), "app refund page keeps the store path with the same rule");
assert.ok(readFileSync("lib/support-chat/faq.ts", "utf8").includes("작성이 시작되지 못했거나 실패하면 전액 환불"), "자주 묻는 질문도 예전 계획서 주문의 같은 기준");
{
  // 결제 화면은 이제 도메인만 판다(2026-12-27) — 결제 전에 읽는 환불 문장이 약관의 도메인 환불 기준과 같은 말을 한다
  const checkout = readFileSync("app/plan/pay/PlanCheckout.tsx", "utf8");
  const domainRefund = JSON.stringify(refund.sections.find((section) => section.title.includes("도메인 연결")));
  for (const [onScreen, inTerms] of [["연결을 완료하기 전이나 연결 완료 후 7일 이내에는 전액 환불", "연결을 완료한 날부터 7일 이내에 요청하면 전액 환불"], ["남은 개월 수만큼 월할로 환불", "남은 개월 수만큼 월할로 환불"], ["수수료 없음", "환불 수수료는 받지 않습니다"]] as const) {
    assert.ok(checkout.includes(onScreen), `결제 화면: ${onScreen}`); assert.ok(domainRefund.includes(inTerms), `환불 기준: ${inTerms}`);
  }
}
for (const path of ["app/plan/pay/PlanCheckout.tsx", "lib/support-chat/faq.ts"]) {
  const source = readFileSync(path, "utf8");
  assert.ok(!source.includes("인공지능 작성이 시작되기 전에는") && !source.includes("결제가 승인되면 바로 내 사업에 맞춘"), `${path}: 예전 환불 기준 문구가 남았다`);
}

// 공개 문서 표기 — 처리 국가는 한국어, 도로명 주소는 건물번호 앞을 띄운다, 닫힌 기능(로고 이미지 생성)은 말하지 않는다(점검 2026-11-16)
assert.equal(countryNamesKo("usa, singapore"), "미국, 싱가포르");
assert.equal(countryNamesKo("싱가포르, 대한민국, 미국"), "싱가포르, 대한민국, 미국");
assert.equal(formatRoadAddress("서울특별시 마포구 독막로6길9"), "서울특별시 마포구 독막로6길 9");
assert.equal(formatRoadAddress("서울특별시 테스트구 테스트로 1"), "서울특별시 테스트구 테스트로 1");
const rawSettings = { ...complete, overseasCountries: "usa, singapore", infrastructureCountries: "usa", businessAddress: "서울특별시 마포구 독막로6길9" };
const rawAi = JSON.stringify(createLegalDocument("ai", rawSettings));
const rawPrivacy = JSON.stringify(createLegalDocument("privacy", rawSettings));
assert.ok(rawAi.includes("처리 국가: 미국") && !/usa|singapore/i.test(rawAi), "AI notice shows Korean country names");
assert.ok(!/국가: usa|국가 usa/i.test(rawPrivacy), "privacy policy shows Korean country names");
assert.ok(JSON.stringify(createLegalDocument("business", rawSettings)).includes("독막로6길 9"), "business info spaces the building number");
assert.ok(!rawAi.includes("로고 이미지 생성"), "the closed logo-image feature is not mentioned");
assert.match(readFileSync("wrangler.jsonc", "utf8"), /"PLATFORM_BUSINESS_ADDRESS": "서울특별시 마포구 독막로6길 9"/);

// 인공지능기본법 제31조 링크 — 예전 lsSideInfoP 주소가 404 였다. 법 이름 주소로(국가법령정보센터)
for (const path of ["components/platform-legal-page.tsx", "app/plan/info/page.tsx"]) {
  const source = readFileSync(path, "utf8");
  assert.ok(source.includes("https://www.law.go.kr/법령/인공지능발전과신뢰기반조성등에관한기본법/제31조"), `${path}: 인공지능기본법 제31조 링크`);
  assert.ok(!source.includes("lsiSeq=282791"), `${path}: 404 나던 예전 링크가 남았다`);
}

// 첫 화면 바닥글 — 사업자 정보는 서버가 첫 HTML 에 그리고(늦게 불러오지 않음) 처음부터 펼쳐 두며, 공정위 사업자정보 확인 링크를 붙인다
assert.equal(ftcBusinessCheckUrl("186-17-01752"), "https://www.ftc.go.kr/bizCommPop.do?wrkr_no=1861701752");
assert.equal(ftcBusinessCheckUrl(""), null);
assert.equal(ftcBusinessCheckUrl("123-45"), null);
const homePage = readFileSync("app/home-page.tsx", "utf8");
const homeServer = readFileSync("app/page.tsx", "utf8");
assert.match(homeServer, /export const dynamic = "force-dynamic"/, "home footer reads the live settings on the server");
assert.match(homeServer, /<HomePage business=\{business\}(?: intro=\{intro\})?(?: sells=\{sells\})? \/>/, "the server passes the business info to the home page");
assert.match(homePage, /<details className="home-footer-details" open>/, "footer details start open");
assert.match(homePage, /ftcBusinessCheckUrl\(/, "footer links the FTC business check");
assert.doesNotMatch(homePage, /사업자 정보를 불러오고 있어요|\/api\/platform\/readiness/, "footer no longer loads the business info late");

// 약관 · 처리방침 = 지금 앱이 하는 일(2026-12-07 검토) — 문장이 코드 사실에서 멀어지면 PR 마다 빨강
{
  // ① 대화는 요금 없이 · 하루 한도 · 한도는 '내 설정' 사용량에서 보인다 — 대화 요금 · 크레딧 문장이 다시 생기면 실패
  assert.ok(terms.includes("대화 요금 없이") && terms.includes("하루에 쓸 수 있는 대화 수") && terms.includes("‘내 설정’의 사용량"), "약관에 무료 대화와 하루 한도가 없다");
  for (const text of [terms, privacyText, refundText, businessText]) assert.ok(!/크레딧|대화 이용료|대화 요금[을를이가]|말 한 번에 \d/.test(text), "대화 요금 · 크레딧을 말하는 문장이 남았다(2026-12-07 대화 요금 받지 않기로)");
  // ② 대행 승인 원칙 = 안전 규칙 표(lib/agent/run/guard.ts) — 승인해도 손님이 직접 누르는(hand) 버튼 종류가 약관에 모두 있다
  const guard = readFileSync("lib/agent/run/guard.ts", "utf8");
  const HAND_WORD: Record<string, string> = { pay: "결제", transfer: "송금", leave: "탈퇴", sign: "서명" };
  const handKinds = [...guard.matchAll(/\{ kind: "(\w+)", reason: "\w+", tier: "hand"/g)].map((match) => match[1]);
  assert.ok(handKinds.length >= 4, "안전 규칙 표에서 hand 줄을 못 읽었다 — 시험의 읽는 모양을 고쳐야 한다");
  for (const kind of handKinds) {
    assert.ok(HAND_WORD[kind], `안전 규칙 표에 새 hand 종류 '${kind}' — 약관 14조와 이 표(HAND_WORD)에 함께 적어야 한다`);
    assert.ok(terms.includes(HAND_WORD[kind]) && terms.includes("승인하더라도 AI가 누르지 않습니다"), `약관 14조에 '${HAND_WORD[kind]}' 버튼을 손님이 직접 누른다는 말이 없다`);
  }
  // ③ 알아서 단계 이름 · 기본값 = 설정 표(lib/prefs/autonomy.ts)
  const label = (id: string) => AUTONOMY_LEVELS.find((level) => level.id === id)?.label ?? "";
  assert.ok(terms.includes(`기본 설정(‘${label(AUTONOMY_DEFAULT)}’)`) && terms.includes(`‘${label("max_auto")}’`), "약관 14조의 단계 이름 · 기본값이 설정 표와 다르다");
  // ④ 보관 기간 숫자 = 코드 상수(대화 기록 · 금고) — 문서에 숫자를 직접 적지 않는다
  assert.ok(privacyText.includes(`마지막 말로부터 ${RETENTION_DAYS.talkHistory}일`) && privacyText.includes(`맡긴 때)부터 ${RETENTION_DAYS.vault}일`), "처리방침 보관 기간이 코드 값과 다르다");
  assert.ok(terms.includes(`맡긴 때)부터 ${RETENTION_DAYS.vault}일`), "약관 15조 금고 보관 기간이 코드 값과 다르다");
  // ⑤ 처리방침 · AI 국외 이전 항목에 대화 · 첨부 · 웹 검색 · 대행 · 금고 · 알림이 있다 / 없는 기능('API 키 직접 연결')은 없다
  for (const need of ["대화(AI 비서)", "대화에 붙인 사진·파일", "대신 하기(대행)", "로그인 정보 맡기기(금고", "예약한 일", "알림(선택)", "Apple Inc.(아이폰 앱 알림)"]) assert.ok(privacyText.includes(need), `처리방침에 '${need}' 가 없다`);
  for (const need of ["사진 · 파일", "검색어", "휴대폰 안 브라우저"]) assert.ok(AI_TRANSFER_AGENT_ITEMS.includes(need), `AI 국외 이전 항목에 '${need}' 가 없다`);
  assert.ok(!privacyText.includes("서버 메모리에서 최대 4시간"), "쓰지 않는 'API 키 직접 연결' 항목이 남았다");
  // ⑥ 만 14세 미만 — 법정대리인 동의 절차가 없으니 '동의 있으면 가입'처럼 읽히는 문장을 쓰지 않는다
  assert.ok(!privacyText.includes("법정대리인 동의 없이 가입할 수 없습니다") && privacyText.includes("만 14세 미만은 회원으로 가입할 수 없으며") && terms.includes("만 14세 미만은 가입할 수 없습니다"), "만 14세 미만 문장이 약관 · 처리방침에서 다르다");
  // ⑦ AI 답은 전문가 자문이 아니다 · 약관 변경 조항이 있다
  assert.ok(terms.includes("전문가의 자문이 아니며") && JSON.stringify(ai).includes("전문가의 자문이 아닙니다"), "AI 답의 한계(전문가 자문 아님)가 없다");
  assert.ok(terms.includes("16. 약관 변경") && terms.includes("시행 7일 전"), "약관 변경 조항이 없다");
}

process.env.AUTH_PROJECT_SECRET = "test-secret-that-is-long-enough-for-a-stable-hmac";
const firstHash = hashIdentityToken(userProjectToken("user-a"));
const secondHash = hashIdentityToken(userProjectToken("user-a"));
const otherHash = hashIdentityToken(userProjectToken("user-b"));
assert.equal(firstHash, secondHash);
assert.notEqual(firstHash, otherHash);

console.log(JSON.stringify({ passed: 57, missingBeforeLaunch: draftReadiness.missing.length, documents: [business.title, ai.title, privacy.title, refund.title], stableAccountProjectAccess: true }, null, 2));
