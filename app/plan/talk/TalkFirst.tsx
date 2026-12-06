"use client";

import { useRef } from "react";
import { AgentChoiceCard } from "../../../components/agent-choice-card";
import { INTRO_QUESTION } from "../../../lib/talk/intro";
import { AUTONOMY_LEVELS } from "../../../lib/prefs/autonomy";
import { settingReply } from "../../../lib/talk/no-ai-turns";

/*
 * 첫 대화의 자율 단계 선택지 — 참고 앱 실측 3-12(첫 대화: 인사 → 할 수 있는 일 → 선택지). 생김새는 4-2 선택지 카드 한 벌(components/agent-choice-card.tsx — 서버 일의 선택지와 같은 부품).
 * 보기는 내 설정과 같은 세 단계(lib/prefs/autonomy.ts)이고, 고르면 내 설정과 같은 곳(PUT /api/prefs/autonomy)에 저장한다. 고른 뒤에는 더 못 누른다(바꾸기는 내 설정에서).
 * 저장되면 고른 이름이 손님 말풍선으로 남고, 저장한 서버가 돌려준 한 줄(line)이 그 답이 된다 — AI 를 부르지 않는다(2026-12-06 운영: 고르자 AI 가 인사를 또 했다).
 *   AI 없이 끝나는 차례는 한 표 lib/talk/no-ai-turns.ts — 규칙 시험 scripts/no-ai-turns.test.ts
 * 규칙 시험: scripts/talk-frame-measured.test.ts R-FIRST-1 · scripts/talk-cards.test.ts(선택지 부품은 한 벌)
 */
const OPTIONS = AUTONOMY_LEVELS.map((level) => ({ id: level.id, label: level.label }));

export function AutonomyChoice({ answered, onPicked }: { answered: string | null; onPicked(label: string, line: string): void }) {
  const chosen = AUTONOMY_LEVELS.find((level) => level.label === answered)?.id;
  const reply = useRef("");
  const save = async (level: string) => {
    const saved = await fetch("/api/prefs/autonomy", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ level }) })
      .then(async (res) => (res.ok ? await res.json().catch(() => ({})) as { line?: unknown } : null)).catch(() => null);
    if (!saved) return { ok: false as const, why: "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." };
    reply.current = typeof saved.line === "string" ? saved.line : settingReply(level) ?? ""; // 한 줄을 모르는 예전 서버와 섞여도 같은 한 줄
    return { ok: true as const };
  };
  return <div data-side="ai" data-talk-choice="autonomy">
    <AgentChoiceCard view={{ question: INTRO_QUESTION, options: OPTIONS }} {...(chosen ? { chosen } : {})} onChoose={save}
      onDone={(id) => onPicked(AUTONOMY_LEVELS.find((level) => level.id === id)?.label ?? "", reply.current)} />
  </div>;
}
