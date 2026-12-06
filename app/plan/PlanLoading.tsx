"use client";

import { useEffect, useState } from "react";
import styles from "./PlanLoading.module.css";
import { Orbit, ScreenFail } from "../../components/screen-state";

export function Spinner() {
  return <span className={styles.spinner} aria-hidden="true" />;
}

export function LoadingStatus({ note, announce = true }: { note: string; announce?: boolean }) {
  return <div className={styles.status} role={announce ? "status" : undefined} aria-live={announce ? "polite" : undefined} aria-atomic={announce ? true : undefined}>
    <span className={styles.dots} aria-hidden="true"><i /><i /><i /></span><p>{note}</p>
  </div>;
}

export type PlanLoadingVariant = "deck" | "rows" | "document" | "compact";
export interface PlanLoadingProps {
  /** compact — 카드 안 같은 작은 자리(높이를 줄인다). 나머지는 예전 호출 그대로 받는다 */
  variant?: PlanLoadingVariant;
  note?: string;
  count?: number;
  fullPage?: boolean;
  fill?: boolean;
  /** 늦어질 때 '다시 시도' — 없으면 화면을 새로 불러온다 */
  onRetry?: () => void;
  /** 이만큼 지나도 끝나지 않으면 '늦어지고 있어요'와 다시 시도를 보여 준다 */
  slowAfterMs?: number;
}

/*
 * 화면 로딩 — 참고 앱의 불러오는 모양(검정 점 셋이 타원을 돈다 · components/screen-state 의 Orbit). 글은 화면에 두지 않고 읽기 프로그램에만 알린다
 * (예전: 얇은 원 + 회색 안내 글 — 2026-12-06 사장님 '로딩 디자인도 참고 앱 것으로').
 * 화면을 채우는 로딩(fill·fullPage)은 감싸는 틀(왼쪽 메뉴 유무·대화 칸 폭)과 상관없이 늘 화면 한가운데 같은 자리에 둔다.
 * 빨리 끝나는 로딩은 깜빡이지 않게 잠깐 뒤에 나타난다. 한참 끝나지 않으면 참고 앱 시작 막과 같은 '한 줄 + [다시 시도]'(ScreenFail).
 */
export default function PlanLoading({ note = "화면을 불러오고 있어요", fullPage = false, fill = false, onRetry, slowAfterMs = 15000, variant }: PlanLoadingProps) {
  /* 서버가 답을 주지 않으면 끝없이 돌았다 — 한참 지나면 늦어진다고 알리고 다시 시도를 둔다 */
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), slowAfterMs);
    return () => window.clearTimeout(timer);
  }, [slowAfterMs]);
  return <div className={`${styles.wrap} ${fullPage || fill ? styles.pinned : ""} ${fill ? styles.fill : ""} ${fullPage ? styles.fullPage : ""}`} data-variant={variant === "compact" && !fullPage && !fill ? "compact" : undefined}>
    <div className={`${styles.loader} ${slow ? styles.slow : ""}`} data-plan-loading="">
      {slow
        ? <ScreenFail line="불러오기가 늦어지고 있어요" onRetry={onRetry ? () => { setSlow(false); onRetry(); } : undefined} />
        : <Orbit label={note} />}
    </div>
  </div>;
}
