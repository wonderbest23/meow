"use client";

import Link from "next/link";
import { useT } from "../../../lib/i18n/client";
import { LEARN_HREF } from "../../../lib/staff-learn/config";
import styles from "./people.module.css";

/*
 * 사람 탭의 업무 가르치기 입구 — 직원 연결 2단계(lib/staff-learn). 스위치 STAFF_LEARN_ENABLED(기본 꺼짐)가 켜져 있고 문이 준 판정(gate.sees)일 때만 page.tsx 가 on 을 넘긴다.
 * 꺼져 있으면 아무것도 그리지 않는다(사람 탭은 지금 그대로). 생김새는 일 지도 입구(StaffMapEntry.tsx)와 같은 빈 상태 카드 부품.
 * 시험: scripts/staff-learn.test.ts(꺼짐 = 변화 없음) · scripts/ui-rules.d/staff-learn.mjs
 */
export function StaffLearnSlot({ on }: { on: boolean }) {
  return on ? <StaffLearnEntry /> : null;
}

function StaffLearnEntry() {
  const t = useT();
  return <section className={`${styles.card} ${styles.empty}`} data-staff-learn-entry="">
    <h2 className={styles.emptyTitle}>{t("learn.title")}</h2>
    <p className={styles.emptyText}>{t("learn.entry.line")}</p>
    <Link href={LEARN_HREF} className={styles.emptyButton} data-staff-learn-open="">{t("learn.title")}</Link>
  </section>;
}
