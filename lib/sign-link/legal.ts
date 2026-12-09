/*
 * 서명 링크 안내의 법 근거 — 국가법령정보센터(law.go.kr)에서 현행 조문 문언을 직접 읽고 적었다. 화면 · 확인서는 이 표에 있는 조문만 인용한다.
 *   확인한 날 · 주소 · 시행일 · 법률 번호를 함께 둔다. 조문을 바꾸거나 새로 인용하려면 다시 읽고 이 표부터 고친다(시험이 날짜 · 주소 모양을 본다)
 * 규칙 시험: scripts/sign-link.test.ts
 */
export type LegalBasis = { law: string; article: string; title: string; text: string; inForce: string; act: string; checked: string; url: string };

export const SIGN_LINK_LEGAL: readonly LegalBasis[] = [
  {
    law: "전자서명법",
    article: "제3조",
    title: "전자서명의 효력",
    text: "① 전자서명은 전자적 형태라는 이유만으로 서명, 서명날인 또는 기명날인으로서의 효력이 부인되지 아니한다. ② 법령의 규정 또는 당사자 간의 약정에 따라 서명, 서명날인 또는 기명날인의 방식으로 전자서명을 선택한 경우 그 전자서명은 서명, 서명날인 또는 기명날인으로서의 효력을 가진다.",
    inForce: "2022-10-20",
    act: "법률 제18479호",
    checked: "2026-12-09",
    url: "https://www.law.go.kr/법령/전자서명법/제3조",
  },
  {
    law: "전자문서 및 전자거래 기본법",
    article: "제4조",
    title: "전자문서의 효력",
    text: "① 전자문서는 전자적 형태로 되어 있다는 이유만으로 법적 효력이 부인되지 아니한다.",
    inForce: "2022-10-20",
    act: "법률 제18478호",
    checked: "2026-12-09",
    url: "https://www.law.go.kr/법령/전자문서및전자거래기본법/제4조",
  },
  {
    // 법으로 정한 방식이 따로 있는 문서 — '이 서명으로 안 될 수 있어요' 한 줄의 근거
    law: "전자문서 및 전자거래 기본법",
    article: "제4조의2 단서",
    title: "전자문서의 서면요건",
    text: "다만, 다른 법령에 특별한 규정이 있거나 성질상 전자적 형태가 허용되지 아니하는 경우에는 서면으로 보지 아니한다.",
    inForce: "2022-10-20",
    act: "법률 제18478호",
    checked: "2026-12-09",
    url: "https://www.law.go.kr/법령/전자문서및전자거래기본법/제4조의2",
  },
];

/** 화면 · 확인서에 싣는 짧은 근거 줄 — 표의 조문 이름만 이어 붙인다 */
export const legalCitation = () => SIGN_LINK_LEGAL.slice(0, 2).map((row) => `${row.law} ${row.article}`).join(" · ");
