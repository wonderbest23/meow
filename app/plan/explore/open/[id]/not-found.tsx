import Link from "next/link";
import { OPEN_BACK, OPEN_TEXT } from "../../../../../lib/open/open-config";
import { SubScreen } from "../../../my/SubScreen";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";

/* 내려간 사업 — 공통 404 대신 같은 틀에서 사람들 사업으로 돌아가는 단추 */
export default function OpenNotFound() {
  return <SubScreen id="open-business" title={OPEN_TEXT.title} tone="white" back={OPEN_BACK}><div className={`${styles.detail} ${styles.noPhoto}`} data-open-missing="">
    <section className={styles.layer}><h2>{OPEN_TEXT.missing}</h2><Link href={OPEN_BACK.href} className={explore.sheetStart}>{OPEN_TEXT.toList}</Link></section>
  </div></SubScreen>;
}
