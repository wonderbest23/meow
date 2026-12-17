import type { CSSProperties } from "react";
import styles from "./dots.module.css";

/** 공개 범위 점 아이콘 — 채운 점 수 = 단계(dots.module.css). 크기는 놓이는 자리의 실측 값, 색은 토큰(dots.module.css) */
export function PersonDots({ on, size }: { on: number; size: 8 | 10 | 12 }) {
  return <span className={styles.dots} style={{ "--dots-size": `${size}px` } as CSSProperties} aria-hidden="true" data-person-dots={on}>
    {[1, 2, 3, 4].map((at) => <span key={at} data-on={at <= on ? "" : undefined} />)}
  </span>;
}
