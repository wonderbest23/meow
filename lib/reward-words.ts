/*
 * 금지 낱말 한 표 — 사업 구경 펀딩은 보상형 하나(2026-12-09 사장님 "과감하게 포기하자, 다른 방향으로 가자"): 돈을 내고 물건 · 서비스 · 이용권 · 멤버십을 받는다.
 * 그래서 돈으로 돌려주는 약속(유사수신 · 증권으로 읽히는 말)과 투자 낱말이 손님 글에 나오면 안 된다. 모든 검사가 이 표 하나를 쓴다.
 *   SHOWCASE_MONEY_BACK_WORDS  보상 글 · 펀딩 화면 글 · 화면 파일에 없어야 할 말. percent=true(기본)면 '숫자 %'도 막는다
 *                              (보상 글에 퍼센트가 나올 일은 없다 — '몇 % 돌려드림' · '적립 5%'. 화면 글은 수수료 · 목표(100%) 같은 사실 글이라 percent=false 로 본다)
 *   SHOWCASE_INVEST_WORDS      손님에게 보이는 글(찾아보기 · 맡길 일 · 시작 노트 · 직원 연결 아이디어 · i18n)에 없어야 할 투자 낱말
 * 이 파일은 손님 화면 글이 아니라 검사 표라 찾아보기 폴더 밖에 둔다(그 폴더의 글은 투자 낱말 검사를 받는다).
 * 규칙 시험: scripts/explore-reward-only.test.ts
 */
export const SHOWCASE_MONEY_BACK_WORDS: readonly string[] = ["수익", "이자", "배당", "원금", "지분", "주식", "투자", "캐시백", "적립금", "환급", "돌려드", "돌려받", "현금", "돈으로 돌려", "이익을 나눠", "이익 나눔", "확정", "보장"];
export const SHOWCASE_INVEST_WORDS: readonly string[] = ["투자", "배당", "지분", "수익 배분", "수익배분", "수익 나눔"];

export function showcaseMoneyBackWord(text: string, options: { percent?: boolean } = {}): string | null {
  const word = SHOWCASE_MONEY_BACK_WORDS.find((item) => text.includes(item));
  if (word) return word;
  if (options.percent !== false) { const percent = text.match(/\d+(\.\d+)? ?%/); if (percent) return percent[0]; }
  return null;
}
export const showcaseInvestWord = (text: string): string | null => SHOWCASE_INVEST_WORDS.find((item) => text.includes(item)) ?? null;
