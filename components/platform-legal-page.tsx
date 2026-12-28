import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { headers } from "next/headers";
import { LegalBackLink } from "./legal-back-link";
import { LegalText } from "./legal-text";
import { createLegalDocument, type LegalDocumentType } from "../lib/platform-legal/domain";
import { getPlatformLegalSettings } from "../lib/platform-legal/repository";
import { LEGAL_TABS } from "../lib/platform-legal/tabs";

export async function PlatformLegalPage({ type }: { type: LegalDocumentType }) {
  const settings = await getPlatformLegalSettings();
  // 앱 안에서 열면 결제 방법을 앱 기준(스토어 결제)으로 보인다 — 앱은 User-Agent 끝에 OneulstartApp 을 붙인다
  const inApp = (await headers()).get("user-agent")?.includes("OneulstartApp") === true;
  const document = createLegalDocument(type, settings, { inApp });
  return (
    <main className="platform-legal-page">
      <header className="platform-legal-header">
        <Link href="/" aria-label="오늘창업 홈"><img src="/today-startup-logo-2026-sm.webp" width="384" height="96" alt="오늘창업" /></Link>
        <LegalBackLink />
      </header>
      <div className="platform-legal-layout">
        <aside>
          <strong>약관·정책</strong>
          <nav>{LEGAL_TABS.map((tab) => <Link className={tab.id === type ? "active" : ""} key={tab.id} href={tab.path} aria-current={tab.id === type ? "page" : undefined}>{tab.label}</Link>)}</nav>
        </aside>
        <article className="platform-legal-document">
          <header>
            <h1>{document.title}</h1>
            <p>{document.summary}</p>
            <small>시행일 {document.effectiveDate || "입력 예정"}</small>
          </header>
          {document.sections.map((section) => (
            <section key={section.title} id={section.id}>
              <h2>{section.title}</h2>
              {section.paragraphs?.map((paragraph) => <p key={paragraph}><LegalText text={paragraph} /></p>)}
              {section.items && <ul>{section.items.map((item) => <li key={item}><LegalText text={item} /></li>)}</ul>}
            </section>
          ))}
          <footer>
            <strong>기준 원문</strong>
            <div>
              <a href="https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1022784631" target="_blank" rel="noreferrer">전자상거래법 제13조 <ExternalLink /></a>
              <a href="https://www.law.go.kr/법령/인공지능발전과신뢰기반조성등에관한기본법/제31조" target="_blank" rel="noreferrer">인공지능기본법 제31조 <ExternalLink /></a>
              <a href="https://law.go.kr/LSW/lsInfoP.do?lsiSeq=283839&viewCls=lsRvsDocInfoR" target="_blank" rel="noreferrer">개인정보보호법 제28조의8 <ExternalLink /></a>
              <a href="https://m.pipc.go.kr/np/cop/bbs/selectBoardArticle.do?bbsId=BS212&mCode=C040030000&nttId=11360" target="_blank" rel="noreferrer">개인정보보호위원회 안내 <ExternalLink /></a>
              {(type === "ai" || type === "privacy") && <><a href="https://www.anthropic.com/legal/privacy" target="_blank" rel="noreferrer">Anthropic 개인정보 처리방침 <ExternalLink /></a>
              <a href="https://platform.openai.com/docs/models/default-usage-policies-by-endpoint" target="_blank" rel="noreferrer">OpenAI API 데이터 기준 <ExternalLink /></a>
              <a href="https://openai.com/policies/sub-processor-list/" target="_blank" rel="noreferrer">OpenAI 하위처리자 목록 <ExternalLink /></a></>}
            </div>
          </footer>
        </article>
      </div>
    </main>
  );
}
