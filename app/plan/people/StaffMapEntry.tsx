import Link from "next/link";
import { WORK_MAP_HREF } from "../../../lib/staff-map/config";
import { WORK_MAP_TEXT } from "../../../lib/staff-map/text";
import styles from "./people.module.css";

/*
 * 사람 탭의 일 지도 입구 — 직원 연결 1단계(lib/staff-map). 스위치 STAFF_MAP_ENABLED(기본 꺼짐)가 켜져 있고 운영자 계정일 때만 page.tsx 가 on 을 넘긴다.
 * 꺼져 있으면 아무것도 그리지 않는다(사람 탭은 지금 그대로). 생김새는 사람 탭 빈 상태 카드 부품(흰 카드 r21 · 굵은 제목 · 회색 설명 · 검정 알약 43)을 그대로 쓴다.
 * 시험: scripts/staff-map.test.ts(꺼짐 = 변화 없음) · scripts/ui-rules.d/staff-map.mjs(375 · 412)
 */
export function StaffMapSlot({ on }: { on: boolean }) {
  return on ? <StaffMapEntry /> : null;
}

function StaffMapEntry() {
  return <section className={`${styles.card} ${styles.empty}`} data-staff-map-entry="">
    <h2 className={styles.emptyTitle}>{WORK_MAP_TEXT.entryTitle}</h2>
    <p className={styles.emptyText}>{WORK_MAP_TEXT.entryLine}</p>
    <Link href={WORK_MAP_HREF} className={styles.emptyButton} data-staff-map-open="">{WORK_MAP_TEXT.entryButton}</Link>
  </section>;
}
