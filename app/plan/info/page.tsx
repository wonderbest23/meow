import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { createLegalDocument, type LegalDocumentType } from "../../../lib/platform-legal/domain";
import { getPlatformLegalSettings } from "../../../lib/platform-legal/repository";
import { LEGAL_TABS } from "../../../lib/platform-legal/tabs";
import styles from "./PlanInfo.module.css";
import { SettingsCard, SettingsHelpLink, SettingsRow, SettingsSection } from "../../../components/settings-row";
import { POLICY_SCREEN_TITLE } from "../../../lib/prefs/settings-menu";
import { LegalText } from "../../../components/legal-text";
import { SubScreen } from "../my/SubScreen";

export const metadata: Metadata = { title: "약관·정책 | 오늘창업" };

export const dynamic = "force-dynamic";

/*
 * 약관·정책(예전 이름 '이용 안내') — 내 설정 하위 화면 틀(app/plan/my/SubScreen: ← 는 내 설정 · 가운데 제목 · 아래 탭 줄 없음).
 * 흰 바탕 · 테두리 카드 · 밑줄 탭(사장님 2026-12-17 남은 화면 맞추기 — 값 lib/look/frame-v2.json · 모양 PlanInfo.module.css). 문서 · 탭 · 글은 그대로다.
 * 2026-12-07 점검 C-27: 예전 틀(AppFrame)이라 내 설정에서 들어와도 아래에 옛 2칸 막대가 뜨고 ← 가 /plan 으로 갔다(규칙 시험 scripts/site-check-doors.test.ts).
 * 예전에는 레일의 이 항목이 /business-info로 나가서 자체 헤더와 '홈으로'가 있는
 * 바깥 페이지가 떴고, 작업하던 흐름에서 튕겨 나가는 느낌이었다.
 * 내용은 같은 고지 문서를 쓰되 셸 안에서 탭으로 오간다.
 * 탭 이름 · 순서는 바깥 고지 화면(components/platform-legal-page)과 같은 표(lib/platform-legal/tabs.ts)를 쓴다. 준비 상태는 운영자 화면(/admin/legal)에만 보인다.
 */

const SOURCES = [
  { href: "https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1022784631", label: "전자상거래법 제13조" },
  { href: "https://www.law.go.kr/법령/인공지능발전과신뢰기반조성등에관한기본법/제31조", label: "인공지능기본법 제31조" },
  { href: "https://law.go.kr/LSW/lsInfoP.do?lsiSeq=283839&viewCls=lsRvsDocInfoR", label: "개인정보보호법 제28조의8" },
  { href: "https://m.pipc.go.kr/np/cop/bbs/selectBoardArticle.do?bbsId=BS212&mCode=C040030000&nttId=11360", label: "개인정보보호위원회 안내" },
];

function resolveDoc(raw: string | string[] | undefined): LegalDocumentType {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return LEGAL_TABS.some((d) => d.id === value) ? (value as LegalDocumentType) : "business";
}

export default async function PlanInfoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const type = resolveDoc((await searchParams).doc);
  const settings = await getPlatformLegalSettings();
  // 앱 안에서 열면 결제 방법을 앱 기준(스토어 결제)으로 보인다 — 앱은 User-Agent 끝에 OneulstartApp 을 붙인다
  const inApp = (await headers()).get("user-agent")?.includes("OneulstartApp") === true;
  const document = createLegalDocument(type, settings, { inApp });
  /* 문서 탭 한 줄(다섯 개) → 요약 · 시행일 → 행 카드(조항마다 한 행). 화면 제목은 틀(SubScreen) 하나 */
  return (
    <SubScreen id="policy" title={POLICY_SCREEN_TITLE} tone="white"><div className={styles.page}>
      <nav className={styles.tabs} aria-label="약관·정책 문서">
        {LEGAL_TABS.map((doc) => (
          <Link
            key={doc.id}
            href={`/plan/info?doc=${doc.id}`}
            className={`${styles.tab} ${doc.id === type ? styles.tabOn : ""}`}
            aria-current={doc.id === type ? "page" : undefined}
          >
            {doc.label}
          </Link>
        ))}
      </nav>
      <div className={styles.lead}>
        <p><span className={styles.effective}>시행일 {document.effectiveDate || "입력 예정"}</span></p>
        <SettingsHelpLink href="/account/support">고객센터</SettingsHelpLink>
      </div>

      <SettingsSection id="info-doc" title={document.title}>
        <SettingsCard>
          {document.sections.map((section) => (
            <SettingsRow key={section.title} stack title={<span className={styles.sectionTitle}>{section.title}</span>}>
              <div className={styles.section}>
                {section.paragraphs?.map((paragraph) => <p key={paragraph}><LegalText text={paragraph} /></p>)}
                {section.items ? <ul>{section.items.map((item) => <li key={item}><LegalText text={item} /></li>)}</ul> : null}
              </div>
            </SettingsRow>
          ))}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection id="info-sources" title="기준 원문">
        <SettingsCard>
          <div className={styles.sourceList}>
            {SOURCES.map((s) => (
              <a key={s.href} href={s.href} target="_blank" rel="noreferrer">{s.label}</a>
            ))}
          </div>
        </SettingsCard>
      </SettingsSection>
    </div></SubScreen>
  );
}
