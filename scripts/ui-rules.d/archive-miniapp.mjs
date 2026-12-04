/*
 * 미니앱 화면 · 보관함 동작(참고 앱 실측 12-8 · R-FILE-1 · R-FILE-2) — 보관함 '미니앱' 줄이 손님 말을 바로 보내고 AI 답이 말풍선 3개 · 미니앱 카드 → 미니앱 화면
 * (탭 줄 없음 · ☰ · 캐릭터 · ⋯ 44) · ⋯ 시트 4줄 40 · 17 · 보관함 길게 누르기 메뉴(종류별 동작 · 170 · r20) · 대화에서 보기 → 그 카드 · 지우기는 한 번 묻는다.
 * 검사 몸통은 scripts/ui-rules-archive.mjs(#635). 휴대폰 폭에서만(본 고리의 WIDE 700 미만).
 */
import { ruleArchive } from "../ui-rules-archive.mjs";

export default async function archiveMiniapp({ page, BASE, width, check, violations }) {
  if (width >= 700) return;
  await ruleArchive({ page, base: BASE, width, violations, check });
}
