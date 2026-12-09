import { translator } from "../../../lib/i18n";
import styles from "./sign.module.css";

/** 없는 · 지난 · 취소된 서명 링크 — 모두 같은 화면(무엇이 틀렸는지 가르지 않는다) */
export default function SignNotFound() {
  const tr = translator("ko");
  return <main className={styles.page} data-sign-screen="gone">
    <section className={styles.result}>
      <h1 className={styles.resultTitle}>{tr("sign.goneTitle")}</h1>
      <p className={styles.muted}>{tr("sign.goneLine")}</p>
    </section>
  </main>;
}
