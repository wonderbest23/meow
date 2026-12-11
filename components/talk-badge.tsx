import type { ReactNode } from "react";
import type { BadgeTone } from "../lib/look/ours";
import styles from "./talk-badge.module.css";

/*
 * 대화 카드의 작은 표(배지) 하나 — 제목 옆 상태 · 믿을 수 있는 픽 · 서명 상태 · 서류 줄 상태 · 찾아보기 종류가 모두 이 부품을 쓴다(카드마다 알약 CSS 를 만들지 않는다).
 * 종류(tone)는 data/talk/card-text.json statusTone 이 정한다(lib/talk/card-text.ts). 모양 · 색은 lib/look/ours.json badge. 화면 표식 [data-talk-badge=종류].
 * 2026-12-12 사장님: 지금 표는 "너무 AI 기본 디자인" → 토스식(형태 원칙만). 규칙 시험 scripts/rule-toss-badge.test.ts · scripts/ui-rules.d/toss-badge.mjs
 */
type DataProps = { [key: `data-${string}`]: string | undefined };
export function TalkBadge({ tone, end, children, ...data }: { tone: BadgeTone; end?: boolean; children: ReactNode } & DataProps) {
  return <b className={styles.badge} data-talk-badge={tone} {...(end ? { "data-place": "end" } : {})} {...data}>{children}</b>;
}
