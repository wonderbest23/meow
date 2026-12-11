import type { ReactNode } from "react";
import { oursVars } from "../lib/look/ours";
import { keyOn, type KeyKind } from "../lib/talk/key-values";
import styles from "./talk-key-value.module.css";

/*
 * 집중 값 한 조각 — 손님이 먼저 봐야 하는 값(가격 · 기한 · 받는 곳 · 번호 · 때)을 굵게 · 본문색으로(2026-12-12 사장님 '가격 쪽에는 굵기 볼드 처리해서 전체적으로 가독성 높여').
 * 무엇을 굵게 할지는 data/talk/card-text.json emphasis 표(lib/talk/key-values.ts) — 표에 없는 종류 · 역할이면 글만 그린다. 생김새는 lib/look/ours.json emphasis(이 부품 CSS 는 변수만).
 * 화면 표식: [data-key-value=역할][data-key-kind=종류]. 규칙 시험: scripts/rule-key-values.test.ts · scripts/ui-rules.d/key-values.mjs
 */
const LOOK = oursVars("emphasis");

export function KeyValue({ kind, role, on = true, children }: { kind: KeyKind; role: string; /** 이 칸이 굵게 할 칸인가(칸 고르기 keyPairs 의 답) */ on?: boolean; children: ReactNode }): ReactNode {
  if (!on || !keyOn(kind, role)) return children;
  return <b className={styles.key} style={LOOK} data-key-value={role} data-key-kind={kind}>{children}</b>;
}
