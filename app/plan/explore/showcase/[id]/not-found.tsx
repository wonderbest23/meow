import Link from "next/link";
import { SubScreen } from "../../../my/SubScreen";
import { SHOWCASE_MISSING_TEXT } from "../../../../../lib/explore/showcase-data";
import { EXPLORE_VIEW_HASH } from "../../../../../lib/explore/tasks";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";

/*
 * 없는 사업 번호(/plan/explore/showcase/없는번호) — 사이트 공통 404(처음 화면 · 내 사업 보기) 대신 같은 하위 화면 틀에서 '찾는 사업이 없어요' + 사업 구경으로 돌아가는 단추.
 * 틀 값(제목 · ←)은 상세(ShowcaseDetail.tsx 의 SHOWCASE_DETAIL_TITLE · SHOWCASE_BACK)와 같은 글 — 서버 화면이라 'use client' 파일의 값을 점으로 읽지 못해 여기 다시 적는다(시험이 같은지 본다)
 * 2026-12-08 눌러 보기: 공통 404 로 떨어져 찾아보기로 돌아가는 길이 없었다. 상태는 그대로 404(page.tsx 의 notFound()).
 */
const BACK = { href: `/plan/explore${EXPLORE_VIEW_HASH}`, label: "찾아보기로 돌아가기" };
export default function ShowcaseNotFound() {
  return <SubScreen id="showcase" title="사업 구경" tone="white" back={BACK}><div className={styles.detail} data-showcase-missing="">
    <section className={styles.layer}>
      <h2>{SHOWCASE_MISSING_TEXT.title}</h2>
      <p className={styles.text}>{SHOWCASE_MISSING_TEXT.body}</p>
      <Link href={BACK.href} className={explore.sheetStart} data-showcase-missing-back="">{SHOWCASE_MISSING_TEXT.back}</Link>
    </section>
  </div></SubScreen>;
}
