import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { createLegalDocument, evaluatePlatformLaunchReadiness, type LegalDocumentType } from "../../../lib/platform-legal/domain";
import { nicepayConfigured } from "../../../lib/payments/nicepay-client";
import { getPlatformLegalSettings } from "../../../lib/platform-legal/repository";
import styles from "./PlanInfo.module.css";
import { SettingsCard, SettingsHelpLink, SettingsNote, SettingsRow, SettingsSection } from "../../../components/settings-row";
import { POLICY_SCREEN_TITLE } from "../../../lib/prefs/settings-menu";
import { LegalText } from "../../../components/legal-text";
import { SubScreen } from "../my/SubScreen";

export const metadata: Metadata = { title: "약관·정책 | 오늘창업" };

export const dynamic = "force-dynamic";

/*
 * 약관·정책(예전 이름 '이용 안내') — 내 설정 하위 화면 틀(app/plan/my/SubScreen: ← 는 내 설정 · 가운데 제목 · 아래 탭 줄 없음).
 * 흰 바탕 · 테두리 카드 · 파란 기운 알약(사장님 2026-12-17 남은 화면 맞추기 — 값 lib/look/frame-v2.json · 모양 PlanInfo.module.css). 문서 · 탭 · 글은 그대로다.
 * 2026-12-07 점검 C-27: 예전 틀(AppFrame)이라 내 설정에서 들어와도 아래에 옛 2칸 막대가 뜨고 ← 가 /plan 으로 갔다(규칙 시험 scripts/site-check-doors.test.ts).
 * 예전에는 레일의 이 항목이 /business-info로 나가서 자체 헤더와 '홈으로'가 있는
 * 바깥 페이지가 떴고, 작업하던 흐름에서 튕겨 나가는 느낌이었다.
 * 내용은 같은 고지 문서를 쓰되 셸 안에서 탭으로 오간다.
 * 탭 순서는 바깥 고지 화면(components/platform-legal-page)과 같게 둔다.
 */

const DOCS: Array<{ id: LegalDocumentType; label: string }> = [
  { id: "business", label: "사업자·통신판매 정보" },
  { id: "terms", label: "이용약관" },
  { id: "privacy", label: "개인정보처리방침" },
  { id: "ai", label: "인공지능·국외 처리" },
  { id: "refund", label: "취소·환불" },
];

const SOURCES = [
  { href: "https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1022784631", label: "전자상거래법 제13조" },
  { href: "https://www.law.go.kr/법령/인공지능발전과신뢰기반조성등에관한기본법/제31조", label: "인공지능기본법 제31조" },
  { href: "https://law.go.kr/LSW/lsInfoP.do?lsiSeq=283839&viewCls=lsRvsDocInfoR", label: "개인정보보호법 제28조의8" },
  { href: "https://m.pipc.go.kr/np/cop/bbs/selectBoardArticle.do?bbsId=BS212&mCode=C040030000&nttId=11360", label: "개인정보보호위원회 안내" },
];

function resolveDoc(raw: string | string[] | undefined): LegalDocumentType {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return DOCS.some((d) => d.id === value) ? (value as LegalDocumentType) : "business";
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
  const readiness = evaluatePlatformLaunchReadiness(settings, {
    authConfigured: Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    paymentsConfigured: nicepayConfigured(),
  });

  /* 문서 전환 알약(다섯 개) → 요약 · 시행일 → 행 카드(조항마다 한 행). 화면 제목은 틀(SubScreen) 하나 */
  return (
    <SubScreen id="policy" title={POLICY_SCREEN_TITLE} tone="white"><div className={styles.page}>
      <nav className={styles.tabs} aria-label="약관·정책 문서">
        {DOCS.map((doc) => (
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
        <p>{document.summary} <span className={styles.effective}>시행일 {document.effectiveDate || "입력 예정"}</span></p>
        <SettingsHelpLink href="/account/support">고객센터</SettingsHelpLink>
      </div>

      {!readiness.ready ? (
        <div className={styles.notice}><SettingsNote title={readiness.siteOpen ? "사이트는 정상 공개 중입니다." : "신고용 공개 정보를 준비하고 있습니다."}
          description="통신판매업 신고번호 또는 면제 근거와 실제 운영 정보를 확인하기 전에는 유료 결제만 제한됩니다." /></div>
      ) : null}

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

      <SettingsSection id="info-sources" title="기준 원문" description="안내의 근거가 되는 법령·기관 원문이에요.">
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
