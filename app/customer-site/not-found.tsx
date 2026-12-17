import { ChevronRight } from "lucide-react";
import { AppButton } from "../../components/app-button";
import { t } from "../../lib/i18n";
import styles from "./not-found.module.css";

/*
 * 손님의 공개 홈페이지가 없거나 닫혀 있을 때 — 사장님 도메인(내 도메인)과 /launch/주소(app/launch/[slug]/not-found.tsx 가 이 컴포넌트를 그대로 내보낸다)가 함께 쓰는 안내 하나.
 * 보는 사람은 가게 손님이다 — 오늘창업 로고 · '내 사업 보기'는 두지 않고, 이 홈페이지를 만든 곳(오늘창업 첫 화면)으로 가는 길 하나만.
 * 사장님 도메인에서는 '/'가 이 화면 자신이라 오늘창업 주소를 그대로 적는다. 제목(메타데이터)은 page.tsx 의 generateMetadata 가 정한다.
 * 모양은 우리 값(사장님 2026-12-17 남은 화면 맞추기 · lib/look/rest-v2.json): 흰 바탕 · 굵은 제목 · 공통 단추 주 종류. 규칙 시험: scripts/rule-rest-v2.test.ts
 */
const HOMEPAGE_MISSING_EXIT = "https://oneulstart.com/";

export default function CustomerSiteNotFound() {
  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="launch-not-found-title">
        <h1 id="launch-not-found-title" className={styles.title}>{t("ko", "site.missing.title")}</h1>
        <p className={styles.line}>{t("ko", "site.missing.line")}</p>
        <div className={styles.actions}><AppButton variant="primary" as="a" href={HOMEPAGE_MISSING_EXIT}>{t("ko", "site.missing.home")}<ChevronRight size={18} aria-hidden="true" /></AppButton></div>
      </section>
    </main>
  );
}
