import assert from "node:assert/strict";

/*
 * 규칙: 맡기는 일의 이름은 손님의 업종이 아니다 — '홈페이지 만들어 줘'는 홈페이지 제작 사업을 한다는 말이 아니다.
 * 까닭: 2026-12-28 운영 — 치킨집을 저장한 손님이 '홈페이지 초안부터 만들어 줘' 다음에 구인 글을 맡기자, 홈페이지가 다른 사업으로 읽혀 저장된 치킨집에 '지금 이야기하는 사업 아님'이 붙었고
 *   답이 "가게 이름이나 위치는 말씀하신 적이 없어서 비워 두었어요"가 됐다. 우리 일감 버튼 63개 가운데 8개가 같은 식으로 읽혔다(블로그 글 · 안내 문구 · 동네 앱 등록 · 4대보험 …).
 * 칸(실제 AI · 네트워크 0):
 *   1) 일감 버튼의 말 전부 — 어떤 가게를 저장했든 그 말 하나로 다른 사업이 되지 않고, 다음 말에도 저장된 가게가 남는다
 *   2) 직접 친 부탁도 같다
 *   3) 그 일을 장사로 하겠다는 · 한다는 말은 여전히 업종이다 · 부탁 안에 적은 가게 종류(우리 카페 · 꽃집)도 여전히 업종이다
 *   4) 다른 가게 · 직업을 말하면서 맡긴 일 — 업종 × 맡기는 말 격자. 저장된 가게로 넘겨짚지 않는다(2026-12-28 독립 대조: '세무사인데 홈페이지 만들어줘'가 치킨집 일이 됐다). 저장된 가게와 같은 업종이면 저장된 가게다 · 말끝이 부탁인지 해 주는 말인지
 *   5) 긴 글에도 느려지지 않는다
 * 판단하는 곳: lib/talk/business-line.ts kindsIn · 표 data/talk/work-names.json
 */
import { EXPLORE_TASKS } from "../lib/explore/tasks";
import { aboutOtherShop, businessIsCurrent, savedAsideState, savedBusinessInPlay } from "../lib/talk/business-line";

const SHOPS = [
  { title: "배달 전문 치킨", about: "대구 수성구에서 배달 전문 치킨집을 해요" },
  { title: "퇴근길 반찬가게", about: "저녁 반찬 묶음을 파는 반찬가게를 해요" },
  { title: "동네 꽃집", about: "작은 꽃집을 열고 싶어요" },
  { title: "네일숍", about: "네일숍 창업을 준비 중이에요" },
];
const NEXT = "1월부터 일할 평일 저녁 알바 구하는 글 써줘요. 5시부터 9시까지고 시급은 10500원이요";
const failures: string[] = [];
const check = (ok: boolean, what: string) => { if (!ok) failures.push(what); };

for (const shop of SHOPS) {
  for (const task of EXPLORE_TASKS) {
    check(businessIsCurrent(shop.title, [task.say]), `1) ${shop.title} · 버튼 「${task.say}」`);
    check(savedAsideState(shop, [task.say, NEXT]) === "", `1) ${shop.title} · 「${task.say}」 다음 말`);
  }
  for (const said of ["홈페이지 초안부터 만들어 줘", "홈페이지 하나 만들어 주세요", "블로그 글 좀 써줘요", "블로그에 올릴 글 써 주실 수 있나요?", "유튜브 영상 제목 지어줘", "예약 앱 하나 만들어 줘", "메뉴판 영어로 번역해 줘", "안내 문구 부탁해요",
    "우리 회사 홈페이지 만들어 줘", "제 사업 홈페이지 하나 만들어 줘", "내 사업을 알릴 블로그 글 써 줘", "네이버에 판매할 상세페이지 만들어 줘", "매일 하는 블로그 글 좀 써 줘", "회사 소개 문구 써 줘",
    "인테리어 업체 견적 비교해 줘", "홈페이지 제작 업체 찾아 줘", "번역 회사 알아봐 줘", "로고 외주 맡길 곳 추천해 줘", "블로그 광고 대행 업체 비교해 줘", "인스타 대행 맡길 곳 찾아 줘", "앱 개발 외주 견적 받아 줘", "스티커 파는 곳 찾아 줘",
    "홈페이지에 넣을 문구 써주세요 감사합니다", "일하는 직원 안내 문구 써줘", "인테리어 업체에 보낼 문자 써줘", "홈페이지 업체에 보낼 요청서 써줘", "배달 대행 업체 비교해 줘", "블로그랑 인스타에 올릴 글 써 줘",
    "인테리어 견적 비교해줘", "노무사 찾아줘", "직원 보험 신고하는 법 알려 줘", "로고 디자인해 줘", "안녕하세요. 상세페이지 만들어 줄래요?"]) {
    check(businessIsCurrent(shop.title, [said]), `2) ${shop.title} · 「${said}」`);
    check(savedAsideState(shop, [said, NEXT]) === "", `2) ${shop.title} · 「${said}」 다음 말`);
  }
}
const chicken = SHOPS[0]!;
for (const said of ["홈페이지 제작 사업을 하려고요", "홈페이지 만들어 주는 일을 해요", "블로그로 돈 벌어 보려고요", "번역 일을 시작하려고 해요", "인테리어 업체를 하고 있어요", "앱 개발 창업을 준비 중이에요",
  "홈페이지 제작 사업을 하려는데 이름 지어 줘", "보험 대리점 창업 계획서 써 줘", "문구점 여는 순서 알려 줘", "번역 회사 홈페이지 만들어 줘", "인스타 대행 회사 홈페이지 만들어 줘", "마케팅 대행 홈페이지 만들어 줘", "인테리어 업체인데 전단지 만들어 줘", "스티커 파는 가게 인스타 글 써 줘", "홈페이지 제작 사업 계획서 써 줘", "홈페이지 만드는 일을 하는데 견적서 만들어 줘", "카페 창업 계획서 써 줘", "꽃집 인스타 글 써줘", "네일숍 홈페이지 만들어 줘"])
  check(!businessIsCurrent(chicken.title, [said]), `3) 업종으로 남아야 한다 「${said}」`);
check(!savedBusinessInPlay(chicken, ["네일숍 홈페이지 만들어 줘"]), "3) 부탁 안의 다른 가게");

const OTHERS = ["세무사 사무실", "법무사 사무실", "노무사 사무소", "번역 회사", "인테리어 가게", "인테리어 전문점", "인테리어 업체", "시공 전문 업체", "디자인 스튜디오", "보험 설계사", "보험 대리점", "홈페이지 제작 업체", "앱 개발 회사", "블로그 대행사", "인스타 대행 회사", "문구점",
  "스티커 가게", "간판 가게", "우산 가게", "철학관", "연구소", "병원", "교회", "변호사", "디자이너", "사진작가", "새로 여는 가게", "세무사", "보험왕", "수리점", "친구네 가게", "카페", "네일숍", "꽃집", "학원", "친구 가게", "친구", "옆 가게"];
// 로고 · 간판은 맡기려는 서비스 이름이라 예전부터 업종으로 세지 않는다(data/providers/services.json) — 여기서는 보지 않는다
const ASKS = ["홈페이지 만들어 줘", "블로그 글 써 줘", "홍보 문구 써줘", "앱 하나 만들어 줘", "안내 문구 부탁해요", "유튜브 영상 제목 지어줘", "영어로 번역해 줘", "인테리어 업체 찾아 줘"];
const loaded = (said: string[]) => businessIsCurrent(chicken.title, said) || !aboutOtherShop(chicken, said);
for (const other of OTHERS) for (const ask of ASKS) for (const link of [" ", "인데 ", "이에요. ", " 하는데 ", "네 ", " 쪽 "]) check(!loaded([`${other}${link}${ask}`]), `4) 「${other}${link}${ask}」`);
for (const said of ["홈페이지 제작 외주를 받는데 견적서 만들어줘", "디자인 하는데 홈페이지 만들어 줘", "우산 파는데 홈페이지 만들어 줘", "번역 일을 하는데 홈페이지 만들어 줘", "친구 치킨집 홈페이지 만들어 줘", "옆 치킨집인데 블로그 글 써 줘"]) check(!businessIsCurrent(chicken.title, [said]), `4) 「${said}」`);
// 말끝 — 해 달라는 말만 부탁이다. 남에게 해 준다 · 해 줄 수 있다 · 해 줘야 한다는 말은 그 일을 하는 사람의 말이다(2026-12-28 2차 대조: '홈페이지 만들어 드려요'가 치킨집 일이 됐다)
const DOING = ["홈페이지 만들어", "홈페이지 예쁘게 만들어", "블로그 글 써", "영어 번역해", "캐릭터 그려", "앱 하나 만들어", "안내 문구 지어", "인테리어 업체 소개해", "청소 업체 비교해", "보험 알아봐"];
const ASKING = ["줘", "줘요", "줘봐", "줘라", "주세요", "주세요.", "주십시오", "줄래?", "줄래요", "줄 수 있어?", "줄 수 있나요", "줄 수 있을까요?", "주실 수 있어요?", "주실 수 있나요?", "주시겠어요?", "주시면 좋겠어요"];
const OFFERING = ["드려요", "드립니다", "드리고 있어요", "드릴 수 있어요", "드려야 해요", "줄 수 있어요", "줄 수 있습니다", "주고 있어요", "주는 일을 해요", "주는 사람이에요", "주기도 해요", "줘서 돈을 받아요", "줘야 해요", "줬어요", "준 적이 있어요", "주면 얼마 받을까요"];
for (const work of DOING) {
  for (const end of ASKING) for (const own of ["", "우리 가게 "]) check(businessIsCurrent(chicken.title, [`${own}${work} ${end}`]), `4) 부탁 「${own}${work} ${end}」`);
  for (const end of OFFERING) for (const own of ["", "손님들 ", "우리 회사 "]) check(!businessIsCurrent(chicken.title, [`${own}${work} ${end}`]), `4) 해 주는 사람 「${own}${work} ${end}」`);
}
for (const said of ["홈페이지 부탁받아요", "번역 부탁받은 게 있어요"]) check(!businessIsCurrent(chicken.title, [said]), `4) 「${said}」`);
{ const started = Date.now(); for (const pad of [" ", "홈페이지 하나 좀 새로 ", "인테리어 업체 전문 "]) businessIsCurrent(chicken.title, [`블로그${pad.repeat(Math.ceil(50_000 / pad.length))}`]); check(Date.now() - started < 1_000, `5) 긴 글 ${Date.now() - started}ms`); }
for (const ask of ASKS) for (const own of ["치킨집인데 ", "우리 치킨집 ", "우리 가게 ", "저희 매장 ", ""]) check(businessIsCurrent(chicken.title, [`${own}${ask}`]), `4) 저장된 가게 「${own}${ask}」`);

if (failures.length) { console.log(failures.slice(0, 40).join("\n")); console.log(`${failures.length}칸 실패`); }
assert.equal(failures.length, 0, "맡기는 일의 이름은 손님의 업종이 아니다");
console.log("rule-task-is-not-business: ok");
