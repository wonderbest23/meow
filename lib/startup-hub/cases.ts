import type { HubCase, HubSource } from "./types";

/*
 * 성공 사례 — 공개된 공식 자료에서 사람이 확인한 사실만. 회사가 스스로 한 말 · 기사 요약 · 우리 해석은 넣지 않는다.
 *   line     무엇을 만들어 어떤 성과를 냈는지(자료에 적힌 것만)
 *   figure   자료에 적힌 숫자 하나 — 없으면 이룬 일 한 마디
 *   caution  숫자가 오해를 부를 때 꼭 같이 보이는 한 줄(상장 ≠ 이익)
 *   todo     비슷한 일을 맡길 수 있는 찾아보기 일감(lib/explore/tasks.ts 의 '지금 되는 일'만 — 시험이 본다)
 * 대표 · 직원 이름은 싣지 않는다. 사진은 허락 범위가 글뿐이라(공공누리 제1유형도 사진 제외) 싣지 않는다.
 * 규칙 시험: scripts/startup-hub.test.ts
 */
const LOCAL: HubSource = { name: "중소벤처기업부 보도자료", url: "https://m.korea.kr/briefing/pressReleaseView.do?newsId=156789463", date: "2026-11-16", checkedAt: "2026-12-25", recheckBy: "2027-12-31", use: "text" };
const LISTED: HubSource = { name: "한국거래소 상장법인목록", url: "https://kind.krx.co.kr/corpgeneral/corpList.do?method=searchCorpList&searchType=13&orderMode=3&orderStat=D&currentPageSize=5000&pageIndex=1&location=all&fiscalYearEnd=all", date: "2026-12-25", checkedAt: "2026-12-25", recheckBy: "2027-12-31", use: "fact" };
const listed = (id: string, name: string, line: string, day: string, field: HubCase["field"]): HubCase => ({ id, kind: "listed", field, name, line, figure: { value: day.replaceAll("-", "."), label: "코스닥 상장" }, day, facts: [], source: LISTED });

export const HUB_CASES: readonly HubCase[] = [
  {
    id: "tomamong", kind: "first", field: "food", name: "토마몽", place: "강원", day: "2026-11-16",
    line: "못 팔던 토마토로 저당 소스를 만들었어요", figure: { value: "1천만 원", label: "납품 계약" },
    facts: ["강원 농가의 규격에 안 맞는 토마토를 재료로 썼어요", "저당 소스로 납품 계약을 맺었어요"],
    caution: "계약 금액이에요. 이익은 자료에 없어요", todo: "cost-sheet", source: LOCAL,
  },
  {
    id: "riatol", kind: "first", field: "beauty", name: "리아톨", place: "제주", day: "2026-11-16",
    line: "제주 원료로 피부관리 제품을 만들었어요", figure: { value: "약 2억 원", label: "첫 민간 투자" },
    facts: ["'모두의 창업' 로컬 부문에 참가했어요", "민간에서 첫 투자를 받았어요"],
    todo: "plan-write", source: LOCAL,
  },
  {
    id: "jogakbo", kind: "first", field: "craft", name: "조각보 스튜디오", place: "부산", day: "2026-11-16",
    line: "전통 조각보로 소품을 만들었어요", figure: { value: "해외 입점", label: "온라인 판매처" },
    facts: ["전통 조각보를 살린 소품을 만들었어요", "해외 온라인 판매처에 들어갔어요"],
    caution: "판매액은 자료에 없어요", todo: "export-check", source: LOCAL,
  },
  {
    id: "traceweave", kind: "award", field: "it", name: "트레이스위브", day: "2026-12-14",
    line: "긴 자료를 적은 메모리로 읽는 AI를 만들었어요", figure: { value: "대통령상", label: "올해의 K-스타트업" },
    facts: ["4,550팀 가운데 1위를 했어요", "상금은 5억 원이에요"], todo: "gov-support",
    source: { name: "중소벤처기업부 영문 보도자료", url: "https://www.mss.go.kr/site/eng/ex/bbs/View.do?cbIdx=244&bcIdx=1073265", date: "2026-12-14", checkedAt: "2026-12-25", recheckBy: "2027-12-31", use: "fact" },
  },
  {
    id: "sketchsoft", kind: "award", field: "it", name: "스케치소프트", day: "2025-05-26",
    line: "펜으로 3D 그림을 그리는 앱을 만들었어요", figure: { value: "120개국", label: "매출이 난 나라" },
    facts: ["2025년 아기유니콘 50곳에 뽑혔어요", "뽑힌 50곳의 평균 매출은 44억 원, 직원은 30명이에요"], todo: "similar-cases",
    source: { name: "정책브리핑 · 중소벤처기업부", url: "https://www.korea.kr/news/policyNewsView.do?newsId=148943644", date: "2025-05-26", checkedAt: "2026-12-25", recheckBy: "2027-12-31", use: "text" },
  },
  {
    id: "benow", kind: "unicorn", field: "beauty", name: "비나우", day: "2026-02-13",
    line: "화장품으로 기업가치 1조 원을 넘었어요", figure: { value: "1조 원", label: "기업가치 돌파" },
    facts: ["2025년에 새로 오른 유니콘 4곳 가운데 하나예요", "국내 유니콘은 27곳, 오르기까지 평균 7년 8개월이에요"],
    caution: "기업가치는 이익과 다른 숫자예요", todo: "similar-cases",
    source: { name: "정책브리핑 · 중소벤처기업부", url: "https://www.korea.kr/news/policyNewsView.do?newsId=148959558", date: "2026-02-13", checkedAt: "2026-12-25", recheckBy: "2027-12-31", use: "text" },
  },
  {
    id: "semifive", kind: "listed", field: "it", name: "세미파이브", day: "2025-12-29",
    line: "반도체 설계를 맡아 하는 회사예요", figure: { value: "2025.12.29", label: "코스닥 상장" },
    facts: ["2019년 5월에 세워 6년 7개월 만에 상장했어요", "심사 때 매출 1,118억 원, 순손실 2,909억 원이었어요"],
    caution: "매출이 커도 손실이 더 컸어요. 상장은 이익이 난다는 뜻이 아니에요",
    source: { name: "한국거래소 예비심사기업", url: "https://kind.krx.co.kr/listinvstg/listinvstgcom.do?method=searchListInvstgCorpDetail&bizProcNo=20250321000279", date: "2025-12-29", checkedAt: "2026-12-25", recheckBy: "2027-12-31", use: "fact" },
  },
  {
    id: "nota", kind: "listed", field: "it", name: "노타", place: "대전", day: "2025-11-03",
    line: "AI를 가볍게 만드는 소프트웨어 회사예요", figure: { value: "2025.11.03", label: "코스닥 상장" },
    facts: ["2015년 4월에 세워 10년 만에 상장했어요", "심사를 청구하고 상장까지 5개월 반이 걸렸어요", "심사 때 매출 84억 원, 순손실 249억 원이었어요"],
    caution: "상장은 이익이 난다는 뜻이 아니에요",
    source: { name: "한국거래소 예비심사기업", url: "https://kind.krx.co.kr/listinvstg/listinvstgcom.do?method=searchListInvstgCorpDetail&bizProcNo=20250131000143", date: "2025-11-03", checkedAt: "2026-12-25", recheckBy: "2027-12-31", use: "fact" },
  },
  listed("baropharm", "바로팜", "약국이 쓰는 통합 플랫폼", "2026-11-11", "it"),
  listed("lablup", "래블업", "AI 인프라 운영 플랫폼", "2026-11-03", "it"),
  listed("elice", "엘리스", "기업용 AI 전환 · 클라우드", "2026-10-20", "it"),
  listed("neosapience", "네오사피엔스", "AI 목소리 서비스 타입캐스트", "2026-09-21", "media"),
  listed("nearthlab", "니어스랩", "스스로 나는 드론 점검", "2026-08-24", "it"),
  listed("dealicious", "딜리셔스", "패션 도매 · 소매를 잇는 신상마켓", "2026-08-12", "online"),
  listed("stradvision", "스트라드비젼", "자동차 카메라 AI", "2026-06-30", "it"),
  listed("peacepiece", "피스피스스튜디오", "의류 · 모자 브랜드", "2026-06-08", "online"),
  listed("makinarocks", "마키나락스", "공장용 AI 플랫폼", "2026-05-20", "it"),
  listed("mezoo", "메쥬", "몸에 붙이는 환자 감시 패치", "2026-03-26", "care"),
];
