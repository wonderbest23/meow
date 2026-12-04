import type { CSSProperties } from "react";
import styles from "./dots.module.css";

/** 공개 범위 점 아이콘 — 채운 점 수 = 단계(dots.module.css). 크기 · 빈 점 색은 놓이는 자리의 실측 값 */
export function PersonDots({ on, size, off }: { on: number; size: 8 | 10 | 12; off: "#AFAFAF" | "#CCCCCC" }) {
  return <span className={styles.dots} style={{ "--dots-size": `${size}px`, "--dots-off": off } as CSSProperties} aria-hidden="true" data-person-dots={on}>
    {[1, 2, 3, 4].map((at) => <span key={at} data-on={at <= on ? "" : undefined} />)}
  </span>;
}
