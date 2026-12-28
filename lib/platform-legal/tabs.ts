import type { LegalDocumentType } from "./domain";

/** 약관 · 정책 문서 다섯의 탭 이름과 순서 — 앱 안(/plan/info)과 바깥(/terms …)이 같이 쓴다. 휴대폰 한 줄에 다 들어가는 짧은 이름이고, 문서의 정식 이름은 본문 제목이 말한다 */
export const LEGAL_TABS: Array<{ id: LegalDocumentType; label: string; path: string }> = [
  { id: "business", label: "사업자 정보", path: "/business-info" },
  { id: "terms", label: "이용약관", path: "/terms" },
  { id: "privacy", label: "개인정보", path: "/privacy" },
  { id: "ai", label: "AI 안내", path: "/ai-notice" },
  { id: "refund", label: "환불", path: "/refund" },
];
