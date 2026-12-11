import type { ReactNode } from "react";
import { badgeTone } from "../lib/talk/card-text";
import { boundTextWithTag } from "./bound-text";
import { TalkBadge } from "./talk-badge";

/*
 * 카드 제목 + 상태 작은 표(2026-12-11 사장님: 상태는 제목 옆 작은 표 — '상태' 칸 · 상태 문장 없음). 표 글은 data/talk/card-text.json status 한 곳(lib/talk/card-text.ts).
 * 표는 제목 끝 낱말과 줄이 안 바뀌는 한 묶음(boundTextWithTag — 픽 표 · 서명 표와 같은 부품).
 * 생김새는 대화 배지 하나(components/talk-badge.tsx — 2026-12-12 토스식), 색(종류)은 kind · state 로 표(card-text.json statusTone)에서 읽는다.
 * 표가 없으면 제목 글만. 화면 표식: 제목 칸 [data-card-title] · 표 [data-card-tag=상태]. 규칙 시험 scripts/rule-card-text-plain.test.ts 13 · scripts/rule-toss-badge.test.ts · scripts/ui-rules.d/card-text-plain.mjs
 */
export function CardTitle({ title, tag, state, kind }: { title: string; tag?: string; state?: string; kind?: string }): ReactNode {
  if (!tag) return title;
  return boundTextWithTag(title, <TalkBadge tone={badgeTone(kind, state)} data-card-tag={state ?? ""}>{tag}</TalkBadge>);
}
