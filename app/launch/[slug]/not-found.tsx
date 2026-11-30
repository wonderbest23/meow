import { ChevronRight } from "lucide-react";
import styles from "../../not-found.module.css";

/*
 * 공개 홈페이지(/launch/주소·사장님 도메인)가 없거나 닫혀 있을 때 — 보는 사람은 가게 손님이다.
 * 전체 404(app/not-found.tsx)의 '내 사업 보기'·오늘창업 로고는 사장님용이라 여기선 보여 주지 않는다.
 * 다만 누를 곳이 하나도 없으면 막다른 화면이다(손님 여정 3회차 점검 6위) — 이 홈페이지를 만든 곳(오늘창업 첫 화면)으로 가는 길 하나.
 * 사장님 도메인에서는 '/'가 이 화면 자신이라 오늘창업 주소를 그대로 적는다.
 * 제목(메타데이터)은 page.tsx 의 generateMetadata 가 정한다.
 */
const HOMEPAGE_MISSING_EXIT = "https://oneulstart.com/";

export default function LaunchNotFound() {
  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="launch-not-found-title">
        <h1 id="launch-not-found-title">이 홈페이지는 지금 볼 수 없어요</h1>
        <p>주소가 바뀌었거나 사장님이 잠시 닫아 두었을 수 있어요. 주소를 다시 확인하거나 가게에 직접 물어봐 주세요.</p>
        <div className={`${styles.actions} ${styles.single}`}><a className={styles.secondary} href={HOMEPAGE_MISSING_EXIT}>오늘창업 홈으로<ChevronRight size={18} aria-hidden="true" /></a></div>
      </section>
    </main>
  );
}
