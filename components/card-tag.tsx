import type { ReactNode } from "react";
import { boundTextWithTag } from "./bound-text";
import styles from "./card-tag.module.css";

/*
 * 카드 제목 + 상태 작은 표(2026-12-11 사장님: 상태는 제목 옆 작은 표 — '상태' 칸 · 상태 문장 없음). 표 글은 data/talk/card-text.json status 한 곳(lib/talk/card-text.ts).
 * 표는 제목 끝 낱말과 줄이 안 바뀌는 한 묶음(boundTextWithTag — 픽 알약 · 서명 표와 같은 부품) · 생김새는 서명 표와 같은 회색 알약(card-tag.module.css).
 * 표가 없으면 제목 글만. 화면 표식: 제목 칸 [data-card-title] · 표 [data-card-tag=상태]. 규칙 시험 scripts/rule-card-text-plain.test.ts 13 · scripts/ui-rules.d/card-text-plain.mjs
 */
export function CardTitle({ title, tag, state, tone }: { title: string; tag?: string; state?: string; tone?: "done" }): ReactNode {
  if (!tag) return title;
  return boundTextWithTag(title, <b className={styles.tag} data-card-tag={state ?? ""} data-tone={tone}>{tag}</b>);
}
