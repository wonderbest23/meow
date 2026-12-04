import styles from "./talk.module.css";

/* 들어가는 동안에도 진짜 화면과 같은 틀(위쪽 줄 · 입력창 자리)을 먼저 그린다(route-loading 시험) — 글 · 단추는 진짜 화면이 뜬 뒤에 */
export default function Loading() {
  return <main className={styles.page} data-talk="loading" aria-busy="true">
    <div className={styles.top}><span className={styles.round} /><p className={styles.name}><span>새 대화</span></p><span className={styles.round} /></div>
    <div className={styles.stage} />
  </main>;
}
