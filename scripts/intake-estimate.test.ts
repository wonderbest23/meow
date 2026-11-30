import assert from "node:assert/strict";
import { monthDaysFromFields } from "../lib/plan-builder/operating-days";
import { coachDocumentRevision } from "../lib/plan-builder/coach";
import { randomUUID } from "node:crypto";

/**
 * 한 문장 → 바로 초안: 사업 문장 하나로 창업 핵심 질문이 모두 채워지는지 본다(AI·네트워크 0).
 * 기준표는 업종마다 '감당하는 양으로 본전을 넘길 수 있는' 숫자여야 한다 — 첫 초안이 적자 계획으로 시작하지 않게.
 */
async function main() {
  Object.assign(process.env, {
    NODE_ENV: "test", PERSISTENCE_MODE: "demo-memory", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "",
    NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", RATE_LIMIT_BACKEND: "memory",
    PLAN_ACCOUNT_LINKING_ENABLED: "false", NEXT_PUBLIC_BUSINESS_INTAKE_V2: "1", OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "", INTAKE_ESTIMATE: "1",
  });
  const network: string[] = [];
  globalThis.fetch = async url => { network.push(String(url)); throw new Error(`network blocked: ${String(url)}`); };
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { readCoach } = await import("../lib/plan-builder/coach");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { SECTOR_BASELINES, estimateIntake } = await import("../lib/plan-builder/intake-estimate");
  const { BUSINESS_KINDS } = await import("../lib/plan-builder/business-kinds");
  const { monthlyVolumeFromCapacity } = await import("../lib/plan-builder/coach-feasibility");
  const off = { aiAvailable: false, aiAllowed: false };

  for (const [sector, base] of Object.entries(SECTOR_BASELINES)) {
    const volume = monthlyVolumeFromCapacity(base.capacity)?.volume ?? 0;
    assert.ok(volume * (base.price - base.unitCost) > base.cost, `${sector}: 감당하는 양으로 월 고정비를 넘긴다`);
  }
  for (const [test, kind] of BUSINESS_KINDS) {
    const volume = monthlyVolumeFromCapacity(kind.capacity)?.volume ?? 0;
    assert.ok(volume * (kind.price - kind.unitCost) > kind.cost, `${test}: 감당하는 양으로 월 고정비를 넘긴다`);
  }
  assert.deepEqual(estimateIntake("동네 네일샵을 열려고 해요"), estimateIntake("동네 네일샵을 열려고 해요"), "같은 문장이면 같은 짐작");

  // 낱말 규칙(수만 개): 모든 줄이 분류에 묶여 있고, 실제 계산 함수로 감당하는 양에서 본전을 넘긴다
  const { loadKindRules, kindRuleRows } = await import("../lib/plan-builder/kind-rules");
  const ruleKind = await loadKindRules(), KIND_RULE_ROWS = kindRuleRows();
  assert.ok(KIND_RULE_ROWS.length > 1000, "세부 업종 표(public/data/kind-rules.json)를 읽는다");
  const { sectorForKsic } = await import("../lib/plan-builder/ksic");
  for (const [ksic, offer, , , , price, unitCost, cost, capacity] of KIND_RULE_ROWS) {
    const volume = monthlyVolumeFromCapacity(capacity)?.volume ?? 0;
    assert.ok(sectorForKsic(ksic) && volume * (price - unitCost) > cost, `${ksic} ${offer}: 감당하는 양으로 월 고정비를 넘긴다`);
  }

  // 세부 업종 사전: 흔한 창업 문장이 '범용'으로 떨어지지 않고 그 종류의 답을 받는다
  const kinds: [string, string, RegExp][] = [
    ["배달 전문 치킨집을 하려고 해요", "food_beverage", /치킨/], ["필라테스 스튜디오를 열고 싶어요", "local_service", /필라테스 수업/], ["꽃집을 열고 싶어요", "local_service", /꽃다발/],
    ["동네 빵집을 하고 싶어요", "food_beverage", /베이커리/], ["수제 캔들을 만들어 온라인으로 팔고 싶어요", "retail_commerce", /캔들/], ["요리 유튜브 채널을 키워서 수익을 내고 싶어요", "content_media", /채널/],
    ["키즈카페를 하고 싶어요", "space_hospitality", /키즈카페/], ["해외 구매대행을 하려고 해요", "retail_commerce", /구매대행/], ["한복 대여점을 하고 싶어요", "general", /한복 대여/],
    ["제주에서 게스트하우스를 운영하고 싶어요", "space_hospitality", /숙박/], ["코딩 학원을 열고 싶어요", "education", /그룹 수업/], ["수제 맥주 양조장을 만들고 싶어요", "manufacturing", /주류/],
  ];
  for (const [text, sector, offer] of kinds) {
    const guess = estimateIntake(text);
    assert.equal(guess.sector, sector, `${text}: 업종`);
    assert.match(guess.answers.offer, offer, `${text}: 파는 것`);
  }
  // 업종 규칙이 이미 가른 것은 뒤집지 않는다(카페용 앱은 카페가 아니다), 가게라고 적으면 온라인 장터에 올리지 않는다
  const cafeApp = estimateIntake("카페 사장님을 위한 예약 관리 앱을 만들고 있어요");
  assert.equal(cafeApp.sector, "software");
  assert.doesNotMatch(`${cafeApp.answers.customer} ${cafeApp.answers.offer} ${cafeApp.answers.channel}`, /커피|손님|네이버 예약/);
  assert.equal(estimateIntake("옷가게를 하고 싶어요").answers.channel, "매장 방문");

  // 낱말 규칙: 사전에 없는 업종은 규칙 줄로, 사전 낱말을 품은 더 긴 낱말(청소 → 입주청소)은 더 구체적인 규칙 줄로, 그 밖에는 사전 그대로
  const ruled = (text: string) => estimateIntake(text, undefined, ruleKind);
  assert.deepEqual([ruled("양봉 시작하려고요").ksic, ruled("동네 퀵 배송 대행").ksic, ruled("심리 카운셀러").ksic], ["01299", "49402", "86909"]);
  assert.match(ruled("입주 청소 서비스를 시작하려고 해요").answers.offer, /입주·이사 청소/);
  assert.equal(ruled("굿즈 스마트스토어를 운영하려고 해요").ksic, null);
  assert.doesNotMatch(ruled("라이프 스타일 편집숍").answers.offer, /타일 작업/);
  // 떨어진 낱말도 잇고(매트리스 … 청소), 낱말 경계를 한 글자만 걸친 것(찜닭 가게의 닭가게)은 버리고, 손님 업종 낱말은 종류로 읽지 않는다
  assert.deepEqual(["매트리스 소파 방문 청소", "찜닭 가게", "손두부 제조"].map((text) => ruleKind(text)?.word), ["매트리스청소", "찜닭", "두부제조"]);
  assert.equal(ruled("식당 사장님들에게 식자재 납품").ksic, "46329");
  // 같은 줄의 낱말이 여럿 맞으면 낱말 하나만 맞은 줄보다 먼저다(참기름·들기름 방앗간은 떡집이 아니다). 긴 낱말 하나(식자재마트)는 짧은 낱말 둘에 지지 않는다
  // 문장에 적은 파는 곳이 그 종류의 채널을 이긴다(물건·음식만). 매장 손님 문구는 지우고 묻는다. 대행업은 건드리지 않는다
  assert.deepEqual(["스마트스토어로 여성 의류 판매", "온라인으로만 파는 반찬 가게", "배달 전문 치킨집", "쿠팡에서 생활잡화 위탁판매"].map((text) => ruled(text).answers.channel), ["스마트스토어", "스마트스토어·자사몰", "배달앱", "쿠팡"]);
  assert.equal(ruled("스마트스토어로 여성 의류 판매").answers.customer, undefined);
  assert.ok(ruled("배달 전문 치킨집").answers.customer);
  assert.notEqual(ruled("스마트스토어 운영 대행 해주는 회사").answers.channel, "스마트스토어");
  // 납품·도매·OEM은 소매 채널이 아니라 거래처 영업이다. 도매시장에서 떼다 파는 가게는 그대로다
  assert.deepEqual(["김치 제조 공장, 식당 납품용", "커피 원두 로스팅해서 도매 납품", "향초 디퓨저 OEM 제조"].map((text) => ruled(text).answers.channel), Array(3).fill("직접 영업·기존 거래처"));
  assert.notEqual(ruled("도매시장에서 과일 떼다 파는 과일가게").answers.channel, "직접 영업·기존 거래처");
  // 문장에 적은 전문 분야는 파는 것 뒤에 남긴다. 이미 든 말(전기 자전거)·파는 방식(배달 전문)은 붙이지 않는다
  assert.deepEqual(["독립서점, 그림책 전문", "PT 전문 소규모 헬스장", "소형견 전문 애견 미용실"].map((text) => ruled(text).answers.offer.split(" · ")[1]), ["그림책 전문", "PT 전문", "소형견 전문"]);
  for (const text of ["전기자전거 전문 자전거 판매점", "배달 전문 치킨집", "돈까스 전문점 창업", "중고등 수학 전문 보습학원"]) assert.ok(!ruled(text).answers.offer.includes(" · "), text);
  // 공장·제조라고 적으면 만드는 줄이 먼저다(공장이 손님인 문장은 아니다). 소프트웨어 채널은 지도 검색이 아니다. 기업 납품·출강·시장 안 장사
  assert.equal(ruled("냉동 만두 만드는 식품 공장").ksic, "10709");
  assert.notEqual(ruled("공장 자동화 설비 유지보수").ksic?.slice(0, 2), "29");
  assert.deepEqual(["인테리어 견적 비교 플랫폼", "동네 헬스장 회원 관리 앱"].map((text) => ruled(text).answers.channel), ["검색·블로그 콘텐츠", "직접 영업·업종 커뮤니티"]);
  assert.deepEqual(["판촉물 기념품 기업 납품", "젓갈 제조해서 재래시장에 도매", "기업 출강 엑셀 강의합니다"].map((text) => ruled(text).answers.customer), ["납품받는 기업", "재래시장 상인", "직원 교육을 맡은 기업 인사·교육 담당자"]);
  assert.deepEqual(["전통시장 안에서 족발 장사", "비건 디저트 카페를 열고 싶어요"].map((text) => ruled(text).answers.channel), ["매장 방문", "매장 방문"]);
  // 뒤에 값을 붙여도 프로그램은 소프트웨어다(값은 파는 것에 넣지 않는다). 넓은 '개인 사용자'는 채우지 않고 묻는다. 수출은 해외 바이어, 하청·임가공은 맞은 줄의 고객
  assert.deepEqual([ruled("식당 원가 계산 프로그램, 월 1만원").sector, ruled("식당 원가 계산 프로그램, 월 1만원").answers.offer], ["software", "식당 원가 계산 프로그램"]);
  assert.equal(ruled("화물 배차 앱").answers.customer, undefined);
  assert.match(ruled("일본으로 김 수출").answers.customer, /해외 바이어/);
  assert.equal(ruled("수출 중소기업 대상 해외 마케팅 대행").answers.customer, "수출 중소기업");
  // 짧은 명사구에서 파는 것에 안 담긴 품목 낱말은 뒤에 남긴다. 어디에나 붙는 말·가게 이름·조사가 붙은 문장은 그대로 둔다
  assert.deepEqual(["특허 상표 출원 대행", "속눈썹 연장 왁싱", "치킨집 창업 준비", "대학가 앞에서 컵밥 장사"].map(text => ruled(text).answers.offer.split(" · ")[1]), ["특허", "왁싱", undefined, undefined]);
  assert.match(ruled("도배 장판").answers.offer, /도배.*장판|장판.*도배/);
  assert.match(ruled("도배·장판 시공").answers.offer, /도배.*장판|장판.*도배/);
  // 전문 분야가 파는 것과 일부만 겹치면 남는 말만 붙인다. '겸'·'및'으로 이은 품목도 남긴다. 체험장은 월 회비가 아니라 1회 값이다
  assert.match(ruled("피부관리실, 여드름 관리 전문").answers.offer, / · 여드름 전문$/);
  assert.match(ruled("강아지 유치원 겸 호텔").answers.offer, / · 호텔$/);
  assert.deepEqual([ruled("승마 체험장").answers.offer, ruled("승마 체험장").answers.price], ["승마 체험 1회", "75000원"]);
  // 고른 업종 안에 그 종류가 없으면 전체 표에서 찾는다(업종은 고른 대로). 소프트웨어를 골랐으면 찾지 않는다
  assert.deepEqual(["general", "local_service"].map(chip => estimateIntake("맞춤 정장 테일러숍", chip as never, ruleKind).answers.offer), ["맞춤 정장 한 벌", "맞춤 정장 한 벌"]);
  assert.doesNotMatch(estimateIntake("동네 카페 예약 관리", "software", ruleKind).answers.offer ?? "", /아메리카노|라테/);
  // 공장이라고 적었는데 작은 규모 줄이 맞았으면 처리량 5배·직원 3명 이상으로 본다(이미 공장 규모인 줄은 그대로). 납품이면 값을 납품가(70%)로 낮춘다
  assert.equal(ruled("어묵 공장").answers.capacity, "직원 3명 이상 / 하루 200팩");
  assert.equal(ruled("양말 공장").answers.capacity, ruled("양말 편직").answers.capacity.replace(/^[^/]+/, "직원·아르바이트 1~2명 "));
  assert.equal(ruled("수제 쿠키 만들어 카페에 납품").answers.price, "15000원");
  // 'X도 같이'로 곁들인 것은 본업이 아니다 — 앞쪽 본업의 줄을 쓰고 곁들인 품목은 뒤에 남긴다. 지명의 '도'(제주도)는 건드리지 않는다
  assert.match(ruled("네일샵, 속눈썹도 같이").answers.offer, /네일.* · 속눈썹$/);
  assert.equal(ruled("제주도 감귤 농장").answers.offer, ruled("제주 감귤 농장").answers.offer);
  // 'X 전용'의 X 가 종류 이름의 일부면 떼지 않는다(배드민턴 전용 체육관은 다목적 체육관이 아니다). 표에 없던 업종 줄: 내수면 양식·환자 유치·설치 대행
  assert.match(ruled("배드민턴 전용 체육관, 대관이랑 레슨").answers.offer, /배드민턴/);
  assert.deepEqual(["민물장어 양식장", "외국인 환자 유치업, 의료 관광", "TV 벽걸이 커튼 액자 설치 대행"].map(text => ruled(text).ksic), ["03212", "75290", "95399"]);
  assert.doesNotMatch(ruled("CNC 금속 임가공").answers.customer, /자기 상표/);
  assert.equal(ruled("흰다리새우 양식장").ksic, "03211");
  // 가게·병원·학원 운영자가 쓰는 프로그램은 개인용 앱 값이 아니다. 개인용 앱은 그대로다
  assert.deepEqual(["병원 EMR 프로그램 개발", "동네 헬스장 회원 관리 앱", "가계부 앱"].map((text) => ruled(text).answers.price), ["33000원", "33000원", "4900원"]);
  assert.equal(ruled("미용실 예약 관리 서비스").sector, "software");
  assert.deepEqual(["참기름 들기름 짜는 방앗간", "식자재 마트 창업"].map((text) => ruleKind(text)?.offer), ["국산 참기름 300ml 한 병", "식자재 마트"]);
  // 문장의 낱말이 파는 것에 그대로 든 줄(빙수 → 빙수 한 그릇)이 넓은 낱말의 줄(디저트가게 → 마카롱)보다 먼저다. 어절 토막('판매점'의 매점)은 치지 않는다
  assert.deepEqual(["빙수 전문 디저트 가게", "베이글 전문 베이커리 오픈 예정"].map((text) => ruled(text).answers.offer), ["빙수 한 그릇", "베이글 한 개"]);
  assert.doesNotMatch(ruled("무인 반려동물 간식 판매점").answers.offer, /매점/);
  assert.equal(ruled("학원 전용 출결 관리 앱").sector, "software");
  // 나이대 낱말 하나('유아용품'의 유아)는 종류의 고객(부모)을 덮지 않는다. 짚어 말한 고객('외국인 대상')은 그대로 둔다
  assert.doesNotMatch(ruled("유아용품 온라인몰").answers.customer, /^유아$/);
  assert.equal(ruled("외국인 대상 게스트하우스").answers.customer, "외국인");
  // 사업체를 상대로 하는 일은 앞의 업종이 고객이고, 납품은 받는 곳이 고객이다
  assert.deepEqual(["병원 마케팅 대행사", "카페 창업 컨설팅", "반찬 공장 차려서 마트에 납품"].map((text) => ruled(text).answers.customer), ["병원 운영자", "카페 창업을 준비하는 사람", "납품받는 마트"]);
  assert.notEqual(ruled("동네 카페 창업").answers.customer, "카페 운영자");
  // 소프트웨어는 적은 말이 곧 파는 것이다. 납품·주문자 상표는 받는 업체가 고객이다
  assert.equal(ruled("공유 주차장 예약 플랫폼").answers.offer, "공유 주차장 예약 플랫폼");
  assert.deepEqual(["김치 제조 공장, 식당 납품용", "향초 디퓨저 OEM 제조"].map((text) => ruled(text).answers.customer), ["납품받는 식당", "자기 상표로 팔 제품을 맡기는 판매 업체"]);
  assert.equal(ruled("포장이사 업체, 직원 4명").answers.capacity.split(" / ")[0], "직원 3명 이상");
  // 교육: 문장에 적은 나이대가 종류의 고객 문구 속 나이대를 바꾼다
  assert.match(ruled("초등 수학 학원 차리려고요").answers.customer, /초등학생/);
  // 혼자서는 못 하는 종류는 인원을 그 종류 값으로 잡는다 — 문장에 혼자 한다고 적었으면 그 말이 먼저다
  assert.deepEqual(["요양원 창업", "돼지국밥집", "동네 꽃집", "혼자 하는 1인 국밥집", "김치 제조 공장", "김치 담가서 온라인 판매"].map((text) => ruled(text).answers.capacity.split(" / ")[0]), ["직원 3명 이상", "직원·아르바이트 1~2명", "대표자 혼자", "대표자 혼자", "직원 3명 이상", "대표자 혼자"]);

  // 문장 읽기: 사용자가 이미 적은 고객·가격·자금·시간·목표·양·인원은 짐작하지 않고 그대로 읽는다
  const { readSentence } = await import("../lib/plan-builder/intake-sentence");
  const together = "동업자·가족과 함께";
  const reads: [string, Record<string, unknown>][] = [
    ["20~30대 여성 직장인을 위한 샐러드 가게를 열고 싶어요", { customer: "20~30대 여성 직장인" }], ["초등학생 영어 과외를 하려고 해요", { customer: "초등학생" }],
    ["자본금 3천만원으로 동네 카페를 차리고 싶어요", { budget: 30_000_000 }], ["퇴직금 1억으로 편의점을 하려고 해요", { budget: 100_000_000 }],
    ["월 매출 1,000만원 목표로 네일샵을 열려고 해요", { goal: "6개월 안에 월 매출 1,000만원" }], ["1년 안에 월 500만원 버는 스마트스토어를 하고 싶어요", { goal: "1년 안에 월 순수익 500만원" }],
    ["5만원짜리 원데이 클래스를 일주일에 10명 받으려고 해요", { price: 50_000, capacity: { period: "일주일", count: 10 } }], ["회당 8만원 1:1 PT를 주 20시간만 하려고 해요", { price: 80_000, hours: 20 }],
    ["월 15만원 회원권 필라테스 스튜디오를 열고 싶어요", { price: 150_000, priceMonthly: true }], ["직원 2명 두고 미용실을 열려고 해요", { people: "직원·아르바이트 1~2명" }],
    ["부부가 함께 국밥집을 차리려고 해요", { people: together }], ["친구랑 같이 수제 버거집을 열려고 해요", { people: together }],
    // 읽으면 안 되는 것: 월세·월급·구독자 수·연 매출은 가격·자금·목표가 아니고, 창업자 자신과 함께 놀러 오는 친구는 고객·동업자가 아니다
    ["월세 200만원 상가에서 꽃집을 하려고 해요", { costParts: 1 }], ["월급 300만원 받던 직장인인데 빵집을 하고 싶어요", {}], ["구독자 1만 명 유튜브 채널로 수익을 내고 싶어요", {}],
    ["연 매출 1억 목표로 온라인 쇼핑몰을 하려고 해요", {}], ["친구와 함께 놀러 갈 수 있는 보드게임카페를 하고 싶어요", {}], ["어린이집을 하려고 해요", {}],
  ];
  for (const [text, facts] of reads) assert.deepEqual(JSON.parse(JSON.stringify(readSentence(text))), facts, `${text}: 문장에서 읽은 것`);
  /*
   * 손님이 적은 숫자는 기준값이 덮지 않는다(2026-11-29 운영: 8,000원이 7,000원으로, '매달 250만 원'이 준비 예산으로 들어갔다).
   * 금액의 뜻은 그 금액이 든 구절 안에서만 정하고, 뜻을 못 정한 금액이 있으면 돈 칸은 채우지 않고 묻는다.
   */
  const dosirak = "아파트 단지 상가 1층에서 혼자 수제 도시락 가게를 열고 싶어요. 그날 도시락 1종을 8,000원에 매장 방문 포장으로만 팔아요. 점심(11시~13시)엔 근처 직장인, 저녁(16시 반~18시 반)엔 단지 맞벌이 가정이 손님이에요. 주 6일 열고, 혼자 하루 최대 60개 만들 수 있고, 일주일에 60시간 일할 수 있어요. 도시락 1개 재료비는 3,500원, 매달 나가는 돈은 250만 원 정도로 봐요. 준비 예산은 1,000만~3,000만 원이고, 목표는 문 연 뒤 6개월 안에 손익분기예요.";
  const lunch = readSentence(dosirak);
  assert.deepEqual([lunch.price, lunch.unitCost, lunch.monthlyCost, lunch.budget, lunch.budgetRange, lunch.unread ?? 0], [8000, 3500, 2_500_000, 10_000_000, "1,000만원~3,000만원", 0], "도시락 문장: 가격 · 재료비 · 매달 비용 · 예산 범위를 각자 구절에서 읽는다");
  const lunchDraft = estimateIntake(dosirak);
  assert.deepEqual([lunchDraft.answers.price, lunchDraft.answers["structure.unitCost"], lunchDraft.answers["structure.cost"], lunchDraft.answers.budget, lunchDraft.answers.channel], ["8000원", "3500원", "2500000원", "1,000만원~3,000만원", "매장 방문"], "도시락 문장: 적은 값이 그대로 들어간다");
  for (const id of ["price", "structure.unitCost", "structure.cost", "budget", "hoursPerWeek", "channel"]) assert.ok(lunchDraft.stated.includes(id), `${id}: 말한 값으로 표시`);
  const statedReads: [string, Partial<Record<"price" | "unitCost" | "monthlyCost" | "budget", number>> & { budgetRange?: string }][] = [
    ["네일샵을 열 건데 기본 케어 4만원 받고, 재료비는 5천원쯤 들어요. 고정비 200만원.", { price: 40_000, unitCost: 5000, monthlyCost: 2_000_000 }],
    ["김밥집을 하는데 한 줄 4,000원에 팔고 재료비는 1,600원, 매월 나가는 비용은 400만 원, 퇴직금 6천만원으로 준비해요", { price: 4000, unitCost: 1600, monthlyCost: 4_000_000, budget: 60_000_000 }],
    ["떡볶이 포장 전문점을 하려고요. 1인분 5천원, 배달은 안 해요.", { price: 5000 }],
    ["세차장 창업. 1회 2만원, 한 달 고정비 500만원, 예산 1억~1억5천만원", { price: 20_000, monthlyCost: 5_000_000, budget: 100_000_000, budgetRange: "1억원~1억5천만원" }],
    ["수학 과외를 회당 4만원에 하려고요. 한 달에 나가는 돈은 30만원 정도예요.", { price: 40_000, monthlyCost: 300_000 }],
    ["동네 책방을 하고 싶어요. 책 한 권 평균 15,000원이고 권당 원가는 10,500원이에요.", { price: 15_000, unitCost: 10_500 }],
  ];
  for (const [text, want] of statedReads) { const got = readSentence(text) as Record<string, unknown>; for (const [key, value] of Object.entries(want)) assert.equal(got[key], value, `${text}: ${key}`); assert.equal(got.unread ?? 0, 0, `${text}: 뜻을 못 정한 금액이 없다`); }
  // 뜻을 못 정한 금액이 있으면(값만 적고 무슨 돈인지 안 적음) 돈 칸에 기준값을 넣지 않는다 — 그 질문을 묻는다
  const vague = estimateIntake("베이커리 카페요. 빵은 3천원대, 커피는 4천원대로 생각해요.").answers;
  assert.deepEqual([vague.price, vague["structure.unitCost"], vague["structure.cost"]], [undefined, undefined, undefined], "못 읽은 금액이 있으면 돈 칸은 묻는다");
  // 월세 · 인건비만 적었으면 매달 비용 합계를 기준값으로 채우지 않는다
  assert.equal(estimateIntake("키즈카페 입장료 2시간 15,000원, 임대료 700만원, 인건비 600만원, 창업 비용 2억").answers["structure.cost"], undefined, "매달 비용의 일부만 적었으면 합계는 묻는다");
  // 금액을 적지 않은 문장은 예전처럼 기준값으로 채운다
  const plain = estimateIntake("동네에서 수제 도시락 가게를 열고 싶어요");
  assert.ok(plain.answers.price && plain.answers["structure.cost"] && !plain.stated.includes("price"), "금액이 없는 문장은 기준값(제안)으로 채운다");
  // 읽은 가격에는 건당 비용이 같은 비율로 따라가고, 한 달 값으로 적은 가격은 한 달 회원 수로 센다(건당 자리에 두면 매출이 몇십 배로 부푼다)
  const coffee = estimateIntake("한 잔 3,500원 테이크아웃 커피 전문점을 하려고 해요").answers;
  assert.deepEqual([coffee.price, coffee["structure.unitCost"]], ["3500원", "1200원"]);
  const pilates = estimateIntake("월 15만원 회원권 필라테스 스튜디오를 열고 싶어요").answers;
  assert.deepEqual([pilates.price, pilates["structure.unitCost"], pilates.capacity], ["150000원", "15000원", "대표자 혼자 / 한 달 36명"]);
  assert.equal(estimateIntake("5만원짜리 원데이 클래스를 일주일에 10명 받으려고 해요").answers.capacity, "대표자 혼자 / 일주일 10명");
  const lesson = estimateIntake("회당 4만원 초등학생 영어 과외를 하려고 해요").answers;
  assert.deepEqual([lesson.price, lesson["structure.unitCost"], lesson.capacity], ["40000원", "2000원", "대표자 혼자 / 한 달 60회"]);
  assert.equal(estimateIntake("소상공인에게 세무 기장 대행을 월 10만원에 하려고 해요").answers.customer, "소상공인");
  // 표에 없던 흔한 종류도 '범용'으로 떨어지지 않는다
  for (const [text, sector] of [["편의점을 하려고 해요", "retail_commerce"], ["태권도장을 열고 싶어요", "education"], ["스크린골프장을 하고 싶어요", "space_hospitality"], ["번역 프리랜서로 일하려고 해요", "b2b_service"], ["동네 약국을 열려고 해요", "retail_commerce"], ["신혼부부 대상 집 정리 서비스를 하려고 해요", "local_service"], ["배달 대행을 하려고 해요", "logistics"]]) {
    assert.equal(estimateIntake(text).sector, sector, `${text}: 업종`);
  }

  // 종류를 못 찾은 문장은 짐작으로 채우지 않는다 — 업종부터 묻는다
  {
    const { snapshot } = await saveIntakeCommand(`intake-estimate-${randomUUID()}`, { action: "start", mode: "startup", questionId: "business", value: "무언가 새로 해 보려고 해요", revision: 0, requestId: randomUUID() }, off);
    assert.equal(snapshot.coreComplete, false, "모르는 사업은 묻는다");
    assert.equal(estimateIntake("무언가 새로 해 보려고 해요").matched, false);
  }
  for (const text of ["동네 네일샵을 열려고 해요", "반찬가게를 열고 싶어요", "굿즈 스마트스토어를 운영하려고 해요", "소규모 팀용 예약 관리 SaaS를 만들고 있어요", "배달 전문 치킨집을 하려고 해요", "한복 대여점을 하고 싶어요", "요리 유튜브 채널을 키워서 수익을 내고 싶어요"]) {
    const ownerHash = `intake-estimate-${randomUUID()}`;
    const { plan, snapshot } = await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: text, revision: 0, requestId: randomUUID() }, off);
    // 한 문장으로 나머지는 채워지고, 준비 예산·일할 시간 두 가지만 남아 그대로 묻는다(짐작도 '모름'도 아니다)
    assert.deepEqual([snapshot.coreComplete, snapshot.coreTotal - snapshot.coreAnswered, snapshot.nextQuestion?.id], [false, 2, "budget"], `${text}: 예산·시간만 남는다`);
    const coach = readCoach(plan.answers)!;
    assert.equal(coach.fields.find(field => field.key === "business")?.basis, "user");
    for (const key of ["customer", "problem", "offer", "channel", "price", "unitCost", "cost", "capacity", "goal"]) assert.equal(coach.fields.find(field => field.key === key)?.basis, "proposal", `${text}: ${key} 는 제안으로 표시된다`);
    assert.ok(!coach.fields.some(field => field.key === "budget" || field.key === "hoursPerWeek"), "예산·시간은 짐작하지 않는다");
    assert.equal(coach.messages.filter(message => message.role === "user").length, 1, "짐작을 사용자가 말한 것처럼 대화에 넣지 않는다");

    // 사용자가 답하면 그 답이 짐작을 이긴다
    const send = async (command: Record<string, unknown>) => {
      const current = (await loadPlanState(ownerHash)).plans.find(item => item.id === plan.id)!;
      return saveIntakeCommand(ownerHash, { ...command, planId: plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off);
    };
    const priced = await send({ action: "answer", questionId: "price", value: "9,900원" });
    const price = readCoach(priced.plan.answers)!.fields.find(field => field.key === "price")!;
    assert.deepEqual([price.basis, price.value], ["user", "9900원"]);
  }
  // 업종을 '잘 모르겠어요'로 넘긴 뒤 적은 문장도 표에서 종류를 찾는다(넓은 업종으로 거르지 않는다)
  {
    const ownerHash = `intake-estimate-${randomUUID()}`;
    const { plan } = await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: "무언가 새로 해 보려고 해요", revision: 0, requestId: randomUUID() }, off);
    const send = async (command: Record<string, unknown>) => saveIntakeCommand(ownerHash, { ...command, planId: plan.id, revision: readCoach((await loadPlanState(ownerHash)).plans.find(item => item.id === plan.id)!.answers)!.revision, requestId: randomUUID() } as never, off);
    await send({ action: "answer", questionId: "industry", value: null, unknown: true });
    const riding = await send({ action: "answer", questionId: "business", value: "승마 체험장" });
    assert.match(readCoach(riding.plan.answers)!.fields.find(field => field.key === "offer")?.value ?? "", /승마/);
  }
  // 문장에 적은 자금·시간은 초안에 들어간다(적지 않았으면 위처럼 비워 둔다)
  // 길게 적은 문장이 제목이 되지 않는다 — 기준표가 찾은 이름(적은 띄어쓰기대로), 못 찾으면 첫 구절만
  {
    const long = "강아지 수제 간식을 만들어서 스마트스토어랑 인스타에서 팔고 싶어요. 한 봉지에 8천원 정도 생각해요";
    const named = await saveIntakeCommand(`intake-estimate-${randomUUID()}`, { action: "start", mode: "startup", questionId: "business", value: long, revision: 0, requestId: randomUUID() }, off);
    assert.equal(named.plan.title, "강아지 수제 간식");
    assert.equal(readCoach(named.plan.answers)!.business.description, long, "적은 문장은 그대로 남는다");
    const vague = await saveIntakeCommand(`intake-estimate-${randomUUID()}`, { action: "start", mode: "startup", questionId: "business", value: "뭔가 사람들한테 도움되는 걸 하고 싶어요. 아직 잘 모르겠지만 천천히 정해 보려고 합니다", revision: 0, requestId: randomUUID() }, off);
    assert.equal(vague.plan.title, "뭔가 사람들한테 도움되는 걸 하고 싶어요");
    // 'X에서 팔아요'의 X(플리마켓)는 파는 곳이라 제목이 되지 않는다
    const place = await saveIntakeCommand(`intake-estimate-${randomUUID()}`, { action: "start", mode: "startup", questionId: "business", value: "손뜨개 인형을 인스타, 플리마켓, 아이디어스에서 팔 거예요. 하나에 2만원", revision: 0, requestId: randomUUID() }, off);
    // 파는 곳 구절을 빼고 찾은 종류(손뜨개 인형)가 제목과 기준값이 된다 — 플리마켓 판매가 아니다
    assert.equal(place.plan.title, "손뜨개 인형");
    const { estimateIntake } = await import("../lib/plan-builder/intake-estimate");
    const ruleKind = await (await import("../lib/plan-builder/kind-rules")).loadKindRules();
    assert.equal(estimateIntake("직접 만든 비누를 플리마켓이랑 스마트스토어에서 팔아 보려고요", undefined, ruleKind).word, "비누");
    assert.equal(estimateIntake("수제청을 담가 인스타그램과 플리마켓에서 팔 계획이에요", undefined, ruleKind).word, "수제청");
    // 목록에 없는 파는 곳(맘카페) · 파는 방식(정기배송) · 값을 붙인 품목 하나(원피스)는 종류가 아니다 — 2026-11-14 문장 66개 점검
    assert.equal(estimateIntake("초등학생 4명 소그룹 코딩 학원을 열려고 해요. 맘카페랑 당근으로 알리고 월 20만원", undefined, ruleKind).word, "코딩학원");
    assert.equal(estimateIntake("맞벌이 집에 주 2회 반찬을 정기배송하려고 해요. 당근이랑 네이버 밴드로 주문받고 한 번에 2만원", undefined, ruleKind).word, "반찬");
    assert.equal(estimateIntake("20대 여성 의류를 온라인 쇼핑몰이랑 지그재그, 에이블리에서 팔려고요. 원피스 3만원대", undefined, ruleKind).word, "여성의류");
    assert.equal(estimateIntake("직접 볶은 원두를 스마트스토어랑 오늘의집에서 팔고 싶어요. 200g에 만5천원", undefined, ruleKind).word, "원두판매");
    // 두 쪽을 잇는 사업은 공급자가 하는 일이 아니라 연결이 사업이다 — 한 건 수수료(공급자 값의 10%)
    const match = estimateIntake("학부모와 대학생 과외 선생님을 매칭해 주는 서비스를 하고 싶어요", undefined, ruleKind);
    assert.equal(match.sector, "software"); assert.equal(match.word, "과외 선생님 연결"); assert.equal(match.answers.offer, "과외 선생님 연결 수수료(1건)"); assert.equal(match.answers.price, "40000원");
    assert.equal(estimateIntake("반려견 보호자와 동네 펫시터를 연결해 주는 예약 서비스를 앱으로 만들려고요", undefined, ruleKind).word, "펫시터 연결");
    // 이미 잇는 사업 줄(소개팅 주선)과 잇는 말이 없는 문장(과외를 직접 한다)은 그대로
    assert.equal(estimateIntake("혼자 지내는 어르신을 서로 소개해 주는 소개팅 서비스를 하려고요", undefined, ruleKind).word, "소개팅");
    assert.equal(estimateIntake("중학생 코딩 과외를 숨고와 김과외에서 구해서 하려고 합니다", undefined, ruleKind).sector, "education");
    // 실제 대화 흐름: 문장부터 적으면 연결 수수료 값이 채워지고, 스스로 채운 업종을 바꾸자고 묻지 않는다. 업종을 골라도 값은 연결 수수료다
    {
      const text = "학부모와 대학생 과외 선생님을 매칭해 주는 서비스를 하고 싶어요. 성사되면 수수료 10%";
      const made = await saveIntakeCommand(`intake-estimate-${randomUUID()}`, { action: "start", mode: "startup", questionId: "business", value: text, revision: 0, requestId: randomUUID() }, off);
      const offer = readCoach(made.plan.answers)!.fields.find(field => field.key === "offer")?.value ?? "";
      assert.match(offer, /연결 수수료/, offer);
      assert.equal(made.snapshot.sectorSuggestion ?? null, null);
      const chosen = estimateIntake(text, "education", ruleKind);
      assert.equal(chosen.sector, "education"); assert.match(chosen.answers.offer, /연결 수수료/);
    }
    // 수수료 비율을 적으면 거래 한 건 값의 그 비율로 계산하고 근거를 남긴다(거래 값도 적었으면 그 값으로)
    const rated = estimateIntake("학부모와 대학생 과외 선생님을 매칭해 주는 서비스. 과외비는 월 50만원이고 수수료 15% 받을 거예요", undefined, ruleKind);
    assert.equal(rated.answers.price, "75000원"); assert.equal(rated.answers.offer, "과외 선생님 연결 수수료(거래 한 건 500,000원의 15%)");
    assert.equal(estimateIntake("학부모와 대학생 과외 선생님을 매칭해 주는 서비스를 하고 싶어요. 성사되면 수수료 10%", undefined, ruleKind).answers.offer, "과외 선생님 연결 수수료(거래 한 건 400,000원의 10%)");
    // 남는 종류가 없으면 파는 곳이 곧 사업이다 — 다만 제목은 문장 앞부분
    assert.equal(estimateIntake("플리마켓에서 이것저것 팔아 보려고요", undefined, ruleKind).word, "플리마켓");
    const venue = await saveIntakeCommand(`intake-estimate-${randomUUID()}`, { action: "start", mode: "startup", questionId: "business", value: "플리마켓에서 이것저것 팔아 보려고요", revision: 0, requestId: randomUUID() }, off);
    assert.equal(venue.plan.title, "플리마켓에서 이것저것 팔아 보려고요");
    // 전문가 모드도 제목은 찾은 이름으로
    const pro = await saveIntakeCommand(`intake-estimate-${randomUUID()}`, { action: "start", mode: "startup", depth: "expert", questionId: "business", value: "퇴근길 직장인을 상대로 동네에서 반찬가게를 열고 싶어요. 혼자서 하루 30묶음 정도 만들어 팔 생각입니다", revision: 0, requestId: randomUUID() }, off);
    assert.equal(pro.plan.title, "반찬가게");
  }
  const stated = await saveIntakeCommand(`intake-estimate-${randomUUID()}`, { action: "start", mode: "startup", questionId: "business", value: "자본금 3천만원으로 주 20시간만 하는 네일샵을 열려고 해요", revision: 0, requestId: randomUUID() }, off);
  const statedFields = readCoach(stated.plan.answers)!.fields;
  assert.deepEqual(["budget", "hoursPerWeek"].map(key => statedFields.find(field => field.key === key)?.value), ["30000000원", "20시간"]);
  // 대화 방식(2026-11-13): 전문가로 시작하면 채우지 않고 하나씩 묻는다. 중간에 일반으로 바꾸면 채우고, 다시 전문가로 바꾸면 채운 것만 걷는다(직접 답한 것은 남는다)
  {
    const owner = `intake-estimate-${randomUUID()}`;
    const expert = await saveIntakeCommand(owner, { action: "start", mode: "startup", depth: "expert", questionId: "business", value: "동네 네일샵을 열려고 해요", revision: 0, requestId: randomUUID() }, off);
    assert.equal(expert.snapshot.coreAnswered, 1, "전문가: 사업 문장만 답한 상태");
    const next = async (command: Record<string, unknown>) => { const current = (await loadPlanState(owner)).plans.find(item => item.id === expert.plan.id)!; return saveIntakeCommand(owner, { ...command, planId: expert.plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off); };
    const easy = await next({ action: "depth", depth: "easy" });
    assert.ok(easy.snapshot.coreAnswered > 5 && easy.snapshot.intake.depth === undefined, "일반으로 바꾸면 기준값으로 채운다");
    const priced = await next({ action: "answer", questionId: "price", value: 33000 });
    const back = await next({ action: "depth", depth: "expert" });
    assert.ok(back.snapshot.coreAnswered < priced.snapshot.coreAnswered && back.snapshot.intake.depth === "expert", "전문가로 바꾸면 채운 답을 걷는다");
    assert.match(String(back.snapshot.intake.answers.price?.value), /^33000/, "직접 답한 가격은 남는다");
    // 전문가 방식에서 한 개 비용이 가격보다 크면 한 번 되묻고, [맞아요](confirmed)면 받는다
    const unitCostId = back.snapshot.questions.find(question => question.fieldKey === "unitCost")?.id;
    if (unitCostId) {
      await assert.rejects(() => next({ action: "answer", questionId: unitCostId, value: 50000 }), /팔수록 손해/);
      const confirmed = await next({ action: "answer", questionId: unitCostId, value: 50000, confirmed: true });
      assert.match(String(confirmed.snapshot.intake.answers[unitCostId]?.value), /^50000/);
    } else assert.fail("전문가 방식 질문에 한 개 비용이 있어야 한다");
  }
  // 일반 모드 '문장에서 읽은 답'(understand): 기준값으로 채운 답만 바꾸고(근거는 사용자), 사용자가 직접 답한 것은 건드리지 않는다. 사업마다 한 번 표시
  {
    const owner = `intake-estimate-${randomUUID()}`;
    const made = await saveIntakeCommand(owner, { action: "start", mode: "startup", questionId: "business", value: "동네 네일샵을 열려고 해요", revision: 0, requestId: randomUUID() }, off);
    const next = async (command: Record<string, unknown>) => { const current = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!; return saveIntakeCommand(owner, { ...command, planId: made.plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off); };
    await next({ action: "answer", questionId: "budget", value: 30000000 });
    const priceId = made.snapshot.questions.find(question => question.fieldKey === "price")!.id;
    const said = await next({ action: "understand", understood: [{ questionId: priceId, value: 45000 }, { questionId: "budget", value: 10000000 }, { questionId: "no-such-question", value: "x" }] });
    assert.match(said.snapshot.intake.answers[priceId]!.messageId, /:said$/);
    assert.equal(readCoach(said.plan.answers)!.fields.find(field => field.key === "price")?.basis, "user", "읽은 값은 사용자가 말한 값이다");
    assert.match(String(said.snapshot.intake.answers.budget?.value), /^30000000/, "직접 답한 준비금은 읽은 값으로 덮지 않는다");
    assert.equal(said.snapshot.intake.understood, true);
  }
  // 첫 문장 읽기의 짐작(guessed, 2026-11-17): 기준표로 채운 칸만 이 사업에 맞춘 값(제안)으로 바꾸고, 말한 값 · 직접 답한 값 · 준비금은 그대로.
  // 업종을 다시 골라도 기준표가 짐작을 덮지 않는다. 짐작으로 채운 한 번 비용이 가격 이상이면(가격을 바꾼 뒤에도) 가격의 40%로 낮춘다
  {
    const owner = `intake-guess-${randomUUID()}`;
    const made = await saveIntakeCommand(owner, { action: "start", mode: "startup", questionId: "business", value: "동네 네일샵을 열려고 해요", revision: 0, requestId: randomUUID() }, off);
    const next = async (command: Record<string, unknown>) => { const current = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!; return saveIntakeCommand(owner, { ...command, planId: made.plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off); };
    const id = (key: string) => made.snapshot.questions.find(question => question.fieldKey === key)!.id;
    await next({ action: "answer", questionId: "budget", value: 30000000 });
    const guessed = await next({ action: "understand", understood: [{ questionId: id("price"), value: 45000 }],
      guessed: [{ questionId: id("price"), value: 1000 }, { questionId: id("offer"), value: "손톱 케어 + 원컬러 젤네일 1회" }, { questionId: id("unitCost"), value: 90000 }, { questionId: "budget", value: 1000 }, { questionId: "no-such-question", value: "x" }] });
    const answers = guessed.snapshot.intake.answers;
    assert.match(answers[id("price")]!.messageId, /:said$/, "말한 가격은 짐작이 덮지 않는다");
    assert.equal(answers[id("offer")]?.value, "손톱 케어 + 원컬러 젤네일 1회");
    assert.match(answers[id("offer")]!.messageId, /:guess:estimate$/, "짐작은 채운 값(:estimate)으로 보인다");
    assert.equal(readCoach(guessed.plan.answers)!.fields.find(field => field.key === "offer")?.basis, "proposal", "짐작은 사용자가 한 말이 아니다");
    assert.match(String(answers.budget?.value), /^30000000/, "준비금은 짐작하지 않는다");
    assert.match(String(answers[id("unitCost")]?.value), /^18000/, "짐작한 한 번 비용이 가격(45,000원) 이상이면 가격의 40%");
    const { GUESS_NOTICE } = await import("../lib/plan-builder/intake-core");
    assert.ok(readCoach(guessed.plan.answers)!.messages.some(message => message.text === GUESS_NOTICE), "안내도 '이 사업에 맞춰'로 바뀐다");
    assert.ok(!readCoach(guessed.plan.answers)!.messages.some(message => message.text.startsWith("나머지는 같은 업종 기준값")), "예전 안내가 남지 않는다");
    const cheaper = await next({ action: "answer", questionId: id("price"), value: 15000 });
    assert.match(String(cheaper.snapshot.intake.answers[id("unitCost")]?.value), /^6000/, "가격을 낮추면 채운 한 번 비용도 가격 아래로");
    const typed = await next({ action: "answer", questionId: id("unitCost"), value: 9000 });
    assert.match(String(typed.snapshot.intake.answers[id("unitCost")]?.value), /^9000/);
    const lower = await next({ action: "answer", questionId: id("price"), value: 8000, confirmed: true }).catch(() => null);
    if (lower) assert.match(String(lower.snapshot.intake.answers[id("unitCost")]?.value), /^9000/, "직접 답한 한 번 비용은 검사가 바꾸지 않는다");
    const resector = await next({ action: "answer", questionId: "industry", value: "retail_commerce" });
    assert.equal(resector.snapshot.intake.answers[id("offer")]?.value, "손톱 케어 + 원컬러 젤네일 1회", "업종을 다시 골라도 이 사업에 맞춘 짐작은 남는다");
  }
  // 업종 짐작(2026-11-18 AI 손님 점검: '동네 헌책방 카페'가 유통 · 온라인 판매로, '필라테스'가 제조 · 제품으로 채워졌다):
  // 낱말 기준표가 채운 업종은 첫 문장 읽기의 짐작으로 바뀌고, 그 업종 기준으로 나머지가 다시 채워진다. 말한 값 · 직접 답한 값은 남고, 사용자가 고른 업종은 건드리지 않는다
  {
    const owner = `intake-guess-sector-${randomUUID()}`;
    const made = await saveIntakeCommand(owner, { action: "start", mode: "startup", questionId: "business", value: "역세권 1층에 필라테스 스튜디오를 하려고요. 리포머 6대 놓고요", revision: 0, requestId: randomUUID() }, off);
    const next = async (command: Record<string, unknown>) => { const current = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!; return saveIntakeCommand(owner, { ...command, planId: made.plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off); };
    const before = made.snapshot.intake.sector, target = before === "local_service" ? "education" : "local_service";
    await next({ action: "answer", questionId: "budget", value: 30000000 });
    const guessed = await next({ action: "understand", understood: [], guessed: [{ questionId: "industry", value: target }] });
    assert.equal(guessed.snapshot.intake.sector, target, "기준표가 채운 업종은 짐작으로 바뀐다");
    assert.equal(guessed.snapshot.intake.answers.industry?.value, target);
    assert.match(guessed.snapshot.intake.answers.industry!.messageId, /:guess:estimate$/, "짐작한 업종도 채운 값으로 보인다");
    assert.equal(readCoach(guessed.plan.answers)!.business.industry, target === "local_service" ? "생활 · 지역 서비스" : "교육 · 코칭");
    assert.equal(guessed.snapshot.intake.ksic ?? null, null, "앞 업종의 세부 분류는 남기지 않는다");
    assert.match(String(guessed.snapshot.intake.answers.budget?.value), /^30000000/, "직접 답한 준비금은 그대로");
    assert.equal(guessed.snapshot.sectorSuggestion ?? null, null, "자기가 짐작한 업종을 다시 바꾸자고 묻지 않는다");
    assert.ok(readCoach(guessed.plan.answers)!.messages.filter(message => /^나머지는 /.test(message.text)).length <= 1, "채웠다는 안내는 한 번만");
    const same = await next({ action: "understand", understood: [], guessed: [{ questionId: "industry", value: "general" }, { questionId: "industry", value: "no_such_sector" }] });
    assert.equal(same.snapshot.intake.sector, target, "'기타'나 없는 값은 넣지 않는다");
    const chosen = await next({ action: "answer", questionId: "industry", value: "food_beverage" });
    const kept = await next({ action: "understand", understood: [], guessed: [{ questionId: "industry", value: "education" }] });
    assert.equal(chosen.snapshot.intake.sector, "food_beverage");
    assert.equal(kept.snapshot.intake.sector, "food_beverage", "사용자가 고른 업종은 짐작이 바꾸지 않는다");
  }
  // 이미 운영 중인 가게(2026-11-18): '생각한 사업'으로 들어와도 글이 운영 중이면 목표를 '6개월 안에 손익분기'로 채우지 않고 묻고, 준비 예산은 '이번에 새로 해 볼 일에 쓸 돈'으로 묻는다
  {
    const owner = `intake-running-${randomUUID()}`;
    const made = await saveIntakeCommand(owner, { action: "start", mode: "startup", questionId: "business", value: "미용실이요 요즘 손님이 너무 줄어서 계획 다시 세워보고 싶어요", revision: 0, requestId: randomUUID() }, off);
    const next = async (command: Record<string, unknown>) => { const current = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!; return saveIntakeCommand(owner, { ...command, planId: made.plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off); };
    const goalId = made.snapshot.questions.find(question => question.fieldKey === "goal")!.id;
    assert.match(String(made.snapshot.intake.answers[goalId]?.value), /손익분기/, "기준표는 목표를 채운다(고치기 전 동작)");
    assert.match(made.snapshot.questions.find(question => question.id === "budget")!.prompt, /준비에 쓸 수 있는 돈/);
    const running = await next({ action: "understand", understood: [], guessed: [{ questionId: "__running", value: "yes" }] });
    assert.equal(running.snapshot.intake.running, true);
    assert.equal(running.snapshot.intake.answers[goalId], undefined, "운영 중인 가게에 6개월 손익분기 목표를 채워 두지 않는다");
    assert.ok(!readCoach(running.plan.answers)!.fields.some(field => field.key === "goal"), "채운 목표가 표에서 빠진다");
    assert.match(running.snapshot.questions.find(question => question.id === "budget")!.prompt, /이번에 새로 해 볼 일/, "준비 예산 질문이 운영 중 말로 바뀐다");
    const resector = await next({ action: "answer", questionId: "industry", value: "local_service" });
    assert.equal(resector.snapshot.intake.answers[goalId], undefined, "업종을 다시 골라 기준표가 다시 채워도 목표는 넣지 않는다");
    const said = await next({ action: "answer", questionId: goalId, value: "떠난 단골 다시 오게 하기" });
    const again = await next({ action: "understand", understood: [], guessed: [{ questionId: "__running", value: "yes" }] }).catch(() => said);
    assert.match(String(again.snapshot.intake.answers[goalId]?.value), /단골/, "직접 답한 목표는 그대로");
  }
  // 운영 범위 짐작(2026-11-18): 기준표의 수('일주일 10건' 등)를 이 사업에 맞춘 수로 바꾼다. 직접 답한 운영 범위는 그대로
  {
    const owner = `intake-guess-capacity-${randomUUID()}`;
    const made = await saveIntakeCommand(owner, { action: "start", mode: "startup", questionId: "business", value: "온라인으로 타로 상담을 해 보고 싶어요", revision: 0, requestId: randomUUID() }, off);
    const next = async (command: Record<string, unknown>) => { const current = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!; return saveIntakeCommand(owner, { ...command, planId: made.plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off); };
    const capacityId = made.snapshot.questions.find(question => question.fieldKey === "capacity")!.id;
    const guessed = await next({ action: "understand", understood: [], guessed: [{ questionId: capacityId, value: "대표자 혼자 / 일주일 6명" }] });
    assert.equal(readCoach(guessed.plan.answers)!.fields.find(field => field.key === "capacity")?.value, "대표자 혼자 / 일주일 6명");
    assert.match(guessed.snapshot.intake.answers[capacityId]!.messageId, /:guess:estimate$/);
    const typed = await next({ action: "answer", questionId: capacityId, value: "대표자 혼자 / 일주일 12명" });
    const again = await next({ action: "understand", understood: [], guessed: [{ questionId: capacityId, value: "대표자 혼자 / 일주일 3명" }] });
    assert.equal(readCoach(typed.plan.answers)!.fields.find(field => field.key === "capacity")?.value, readCoach(again.plan.answers)!.fields.find(field => field.key === "capacity")?.value, "직접 답한 운영 범위는 짐작이 바꾸지 않는다");
  }
  // 대화 중 적은 말에서 읽은 것(read, 2026-11-16): 방금 한 말이므로 직접 답한 칸도 새 값으로 바꾼다. 영업일은 표에 바로 적히고 계산표가 읽는다
  {
    const owner = `intake-read-${randomUUID()}`;
    const made = await saveIntakeCommand(owner, { action: "start", mode: "startup", questionId: "business", value: "동네에 작은 카페를 열려고 해요", revision: 0, requestId: randomUUID() }, off);
    const next = async (command: Record<string, unknown>) => { const current = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!; return saveIntakeCommand(owner, { ...command, planId: made.plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off); };
    await next({ action: "answer", questionId: "budget", value: 3000000 });
    const before = readCoach((await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!.answers)!;
    assert.equal(monthDaysFromFields(before.fields), 26, "영업일을 말하기 전에는 월 26일");
    const read = await next({ action: "read", read: { answers: [{ questionId: "budget", value: 10000000, quote: "예산 천만원" }, { questionId: "no-such-question", value: "x", quote: "x" }, { questionId: "hoursPerWeek", value: 999, quote: "999시간" }], operatingDays: { days: 2, quote: "주말에만" }, unknown: ["budget", "no-such-question"] } });
    const coach = readCoach(read.plan.answers)!;
    assert.match(String(read.snapshot.intake.answers.budget?.value), /^10000000/, "방금 한 말이면 직접 답한 준비금도 새 값으로 바꾼다");
    assert.match(read.snapshot.intake.answers.budget!.messageId, /:read$/);
    assert.equal(read.snapshot.intake.answers.budget?.status, "answered", "같은 말에서 값을 읽은 칸은 '모름'으로 만들지 않는다");
    assert.notEqual(read.snapshot.intake.answers.hoursPerWeek?.value, 999, "형식이 안 맞는 값(주 999시간)은 버린다");
    const days = coach.fields.find(field => field.key === "operatingDays");
    assert.deepEqual([days?.value, days?.basis, days?.quote], ["주 2일", "user", "주말에만"]);
    assert.equal(monthDaysFromFields(coach.fields), 9, "주말만 열면 계산표는 월 9일로 계산한다");
    assert.ok(coachDocumentRevision(coach) > coachDocumentRevision(before), "내용이 바뀌었으므로 사업 방향을 다시 정리해야 한다");
    // 모른다고 한 질문: 답이 없으면 '모름'으로 넘기고, 직접 답한 것은 지우지 않는다
    const again = await next({ action: "read", read: { answers: [], unknown: ["budget"] } });
    assert.match(String(again.snapshot.intake.answers.budget?.value), /^10000000/, "직접 답한 것은 '모름'으로 지우지 않는다");
  }
  // ux-firstmsg(2026-11-16): 첫 메시지에 적은 예산('예산 300' = 300만원)은 '이렇게 알아들었어요'(:said, 근거는 사용자)로 넣고 다시 묻지 않는다
  {
    const { readSentence } = await import("../lib/plan-builder/intake-sentence");
    const cookie = "퇴근 후 동네에서 수제 쿠키 팔고 싶어요, 예산 300";
    assert.equal(readSentence(cookie).budget, 3_000_000, "예산 뒤 단위 없는 작은 수는 만원");
    assert.equal(readSentence("예산은 1500 정도로 카페를 하려고요").budget, 15_000_000);
    assert.equal(readSentence("쿠키 300개를 팔고 싶어요").budget, undefined, "예산 말이 없으면 읽지 않는다");
    assert.equal(readSentence("월세 300 상가에서 꽃집").budget, undefined, "월세는 예산이 아니다");
    const started = await saveIntakeCommand(`intake-firstmsg-${randomUUID()}`, { action: "start", mode: "startup", questionId: "business", value: cookie, revision: 0, requestId: randomUUID() }, off);
    const budget = started.snapshot.intake.answers.budget;
    assert.equal(budget?.status, "answered");
    assert.match(String(budget?.value), /^3000000/);
    assert.match(budget!.messageId, /:said$/, "한 말은 '이렇게 알아들었어요'로 보인다");
    assert.equal(readCoach(started.plan.answers)!.fields.find(field => field.key === "budget")?.basis, "user");
    assert.notEqual(started.snapshot.nextQuestion?.id, "budget", "예산을 다시 묻지 않는다");
  }
  // ux-dup(2026-11-16): 업종을 바꿔 기준값을 다시 채워도 안내는 대화에 한 번만 — 처음 안내를 지금 업종에 맞게 고친다
  {
    const { ESTIMATE_NOTICE } = await import("../lib/plan-builder/intake-core");
    const owner = `intake-dup-${randomUUID()}`;
    const made = await saveIntakeCommand(owner, { action: "start", mode: "startup", questionId: "business", value: "아파트 단지 앞 수제 도시락 가게", revision: 0, requestId: randomUUID() }, off);
    const next = async (command: Record<string, unknown>) => { const current = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!; return saveIntakeCommand(owner, { ...command, planId: made.plan.id, revision: readCoach(current.answers)!.revision, requestId: randomUUID() } as never, off); };
    const notices = (messages: Array<{ id: string; role: string; text: string }>) => messages.filter(message => message.role === "assistant" && message.id.endsWith(":estimate"));
    assert.deepEqual(notices(made.snapshot.coach.messages).map(message => message.text), [ESTIMATE_NOTICE]);
    const changed = await next({ action: "answer", questionId: "industry", value: "retail_commerce" });
    const after = notices(changed.snapshot.coach.messages);
    assert.equal(after.length, 1, "업종을 바꿔도 안내는 하나");
    assert.match(after[0].text, /소매·커머스|기준값으로 다시 채웠어요/, after[0].text);
    const again = await next({ action: "answer", questionId: "industry", value: "food_beverage" });
    assert.equal(notices(again.snapshot.coach.messages).length, 1, "두 번 바꿔도 하나");
  }
  assert.deepEqual(network, [], "네트워크 호출 0");
  console.log("intake-estimate: 8 businesses drafted from one sentence (AI 0회)");
}

main().catch(error => { console.error(error); process.exit(1); });
