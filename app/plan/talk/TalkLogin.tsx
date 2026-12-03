import { AppButton } from "../../../components/app-button";
import styles from "./talk.module.css";

/* 로그인 전 — 제목 한 줄 + 단추 하나 */
export function TalkLogin() {
  return <main className={styles.page} data-talk="login">
    <div className={styles.empty}>
      <h1>로그인하면 이어서 이야기할 수 있어요</h1>
      <div className={styles.emptyAction}><AppButton as="link" href="/account?next=%2Fplan%2Ftalk" variant="primary">로그인하기</AppButton></div>
    </div>
  </main>;
}
