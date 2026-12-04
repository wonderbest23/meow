/*
 * 결과물 화면의 참고 앱 실측값(1dp = 1px) — 명세 10 '추가 실측'. 값을 바꾸면 scripts/artifacts.test.ts · scripts/ui-rules.mjs ⑭가 같이 본다.
 *   miniappCard  12-1-f 대화 안 미니앱 카드: AI 말풍선 다음에 붙는 알약. #F4F4F4 · 폭 = 말풍선 최대(357/412) · 높이 55.6 · 완전 알약(반지름 27.8)
 *                · 앞뒤 말풍선과 2 · 왼 안쪽 16 → 이모지 24 → 이름 16(획 4px = 본문 3px 보다 굵음 → 500) #000 → 오른쪽 끝 › #7A7A7A(잉크 3.4×5.7, 안쪽 20). 설명 줄 없음
 *                누르면 미니앱 화면 — 그 화면은 실측 대기(아직 이동하지 않는다)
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
} as const;
