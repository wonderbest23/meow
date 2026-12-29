import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { WORK_MAP_HREF } from "../../../lib/staff-map/config";
import { WORK_MAP_TEXT } from "../../../lib/staff-map/text";
import styles from "./people.module.css";

/*
 * 사람 탭의 일 지도 입구 — 직원 연결 1단계(lib/staff-map). 스위치 STAFF_MAP_ENABLED(기본 꺼짐)가 켜져 있고 운영자 계정일 때만 page.tsx 가 on 을 넘긴다.
 * 꺼져 있으면 아무것도 그리지 않는다(사람 탭은 지금 그대로). 생김새는 묶음 머리 부품 + 오른쪽 화살표 한 줄(채운 단추는 [직원 연결] 하나).
 * 시험: scripts/staff-map.test.ts(꺼짐 = 변화 없음) · scripts/ui-rules.d/staff-map.mjs(375 · 412)
 */
export function StaffMapSlot({ on }: { on: boolean }) {
  return on ? <StaffMapEntry /> : null;
}

function StaffMapEntry() {
  return <section className={styles.card} data-staff-map-entry="">
    <Link href={WORK_MAP_HREF} className={styles.groupHead} data-staff-map-open=""><span>{WORK_MAP_TEXT.title}</span><span className={styles.fold} aria-hidden="true"><ChevronRight /></span></Link>
  </section>;
}
