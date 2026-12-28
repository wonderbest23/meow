/*
 * 계정 삭제 안내 글 — 공개 페이지(app/account-deletion)가 그대로 그린다. 구글 플레이 '데이터 보안'의 계정 삭제 주소가 그 페이지를 가리킨다
 * (앱 이름 · 삭제 요청 방법 · 지우는 것 · 남기는 것과 기간이 보여야 한다).
 * 실제 삭제는 앱 안 내 설정 › 로그아웃 · 회원 탈퇴(app/plan/settings/security — /api/auth/delete — lib/account-delete.ts)가 한다.
 * 보존 기간의 정본은 개인정보처리방침(lib/platform-legal/domain.ts 의 법정 보존 기간). 규칙 시험: scripts/account-deletion-page.test.ts
 */
export type AccountDeletionLink = { href: string; label: string };
export type AccountDeletionSection = { title: string; paragraph?: string; items?: string[]; link?: AccountDeletionLink };

export const ACCOUNT_DELETION_PATH = "/account-deletion";

export const ACCOUNT_DELETION = {
  metaTitle: "계정 삭제 안내",
  metaDescription: "오늘창업 계정과 데이터를 지우는 방법, 삭제되는 정보와 법에 따라 보관하는 정보를 안내해요.",
  title: "오늘창업 계정 삭제 안내",
  summary: "오늘창업 앱과 웹(oneulstart.com)에서 만든 계정과 데이터를 지우는 방법이에요.",
  homeLabel: "오늘창업 홈",
  logoAlt: "오늘창업",
} as const;

/** email — 운영자가 저장한 문의 메일(없으면 사업자 정보 페이지로 안내) */
export function accountDeletionSections(email: string | null): AccountDeletionSection[] {
  return [
    {
      title: "앱이나 웹에서 바로 삭제",
      items: ["로그인한 뒤 내 설정 › 로그아웃 · 회원 탈퇴를 눌러요.", "화면에 보이는 내 이메일을 그대로 적고 탈퇴를 누르면 바로 처리돼요."],
      link: { href: "/plan/settings/security", label: "회원 탈퇴 화면 열기" },
    },
    email
      ? { title: "로그인할 수 없을 때", paragraph: "가입한 이메일 주소를 적어 아래 주소로 계정 삭제를 요청해 주세요. 본인 확인 뒤 지워 드려요.", link: { href: `mailto:${email}`, label: email } }
      : { title: "로그인할 수 없을 때", paragraph: "가입한 이메일 주소를 적어 사업자 정보에 있는 문의처로 계정 삭제를 요청해 주세요. 본인 확인 뒤 지워 드려요.", link: { href: "/business-info", label: "사업자 정보 보기" } },
    {
      title: "삭제되는 정보",
      items: ["계정 정보(이메일, 이름, 로그인 연결)", "대화 기록과 대화에서 정리한 사업 정보 · 기억", "만든 사업과 계획서, 올리거나 만든 파일", "금고에 맡긴 로그인 정보와 서비스 연결"],
    },
    {
      title: "법에 따라 보관하는 정보",
      paragraph: "결제 · 환불 · 문의 처리 기록처럼 법이 보관하라고 정한 정보는 정해진 기간(3년 또는 5년) 동안 따로 보관한 뒤 지워요. 항목과 기간은 개인정보처리방침에 있어요.",
      link: { href: "/privacy", label: "개인정보처리방침 보기" },
    },
  ];
}
