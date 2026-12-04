/*
 * 결과물 화면의 참고 앱 실측값(1dp = 1px) — 명세 10 '추가 실측'. 값을 바꾸면 scripts/artifacts.test.ts · scripts/ui-rules.mjs ⑯가 같이 본다.
 *   miniappCard  12-1-f 대화 안 미니앱 카드: AI 말풍선 다음에 붙는 알약. #F4F4F4 · 폭 = 말풍선 최대(357/412) · 높이 55.6 · 완전 알약(반지름 27.8)
 *                · 앞뒤 말풍선과 2 · 왼 안쪽 16 → 이모지 24 → 이름 16(획 4px = 본문 3px 보다 굵음 → 500) #000 → 오른쪽 끝 › #7A7A7A(잉크 3.4×5.7, 안쪽 20). 설명 줄 없음
 *                누르면 미니앱 화면(12-8)
 *   miniappScreen 12-8 기존 미니앱 화면: 아래 탭 줄 없음 · 머리줄 왼쪽 ☰ 원 44 · 가운데 캐릭터 44(이름 알약 없음) · 오른쪽 ⋯ 원 44. 본문 = 웹 화면(참고 앱 본문 모양은 [못 봄])
 *   miniappMenu  12-8 ⋯ 아래 시트: 위에 아이콘 타일 + 이름 ≈19 굵게 + 종류 라벨 '미니앱' 회색 → 줄 4개(40 · 왼쪽 선 아이콘 + 글 ≈17):
 *                이름 바꾸기 · AI와 이 미니앱 고치기(대화로 감) · 탭에서 빼기 · 삭제(빨강). 실측에서 누르지 않았다 — 이름 바꾸기 = 대입(3-8 확인창 + 입력창 실측) · 탭에서 빼기 = 대입(서랍 미니앱 줄 12-1-a 에서 빼기)
 *                실측 없는 값(이웃 실측에서 가져옴): 타일 48(만들기 시트 타일) · 회색 #999999(서랍 묶음 라벨) · 빨강 #F96E6E(말풍선 메뉴 되돌리기) · 줄 아이콘 24 · 사이 12(서랍 줄)
 *   sendOnSheet  12-8 만들기 시트 '미니앱'을 누르면 별도 화면 없이 대화로 가서 손님 말이 저절로 보내진다 → AI 가 말풍선 3개(소개 · '예를 들면' + 번호 3 · 주제를 물음)로 답하고 멈춘다(카드 · 보기 없음)
 *   createSheet  2-6 만들기 시트 종류 줄(값은 lib/talk/measured.json createSheet) — 참고 앱 줄 순서 문서 · 이미지 · 미니앱, 그다음 우리 줄(사업계획서 · 홈페이지 · 서류)
 */
export const ARTIFACT_MEASURED = {
  miniappCard: {
    section: "12-1-f",
    background: "#F4F4F4",
    height: 56,
    radius: 28,
    sameGap: 2,
    padLeft: 16,
    icon: 24,
    iconGap: 8,
    title: 16,
    titleWeight: 500,
    titleColor: "#000000",
    chevronColor: "#7A7A7A",
    chevronWidth: 4,
    chevronHeight: 6,
    padRight: 20,
  },
  createSheetOrder: ["document", "image", "miniapp"],
  miniappScreen: { section: "12-8", menu: 44, mark: 44, more: 44, tabBar: false, namePill: false },
  miniappMenu: {
    section: "12-8",
    name: 19,
    nameWeight: 700,
    kind: "미니앱",
    row: 40,
    rowText: 17,
    rows: ["rename", "edit", "untab", "delete"],
    /** 실측 없음 — 이웃 실측 값 */
    tile: 48,
    kindColor: "#999999",
    danger: "#F96E6E",
    rowIcon: 24,
  },
  sendOnSheet: { section: "12-8", rows: ["miniapp"], /** 대입: 같은 시트의 문서 · 이미지 줄도 미니앱 줄의 실측 동작 그대로 */ substituted: ["document", "image"], bubbles: 3, examples: 3 },
} as const;
