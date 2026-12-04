"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { INTRO_QUESTION } from "../../../lib/talk/intro";
import { AUTONOMY_LEVELS, type AutonomyLevel } from "../../../lib/prefs/autonomy";
import styles from "./talk.module.css";

/*
 * 첫 대화의 자율 단계 선택지 — 참고 앱 실측 3-12(첫 대화: 인사 → 할 수 있는 일 → 선택지) · 4-2(선택지 생김새: 회색 묶음 321 r22 안쪽 8 · 흰 줄 40 r14 사이 4 · 번호 칸 24 #F2F2F2 13 #A8A8A8).
 * 보기는 내 설정과 같은 세 단계(lib/prefs/autonomy.ts)이고, 고르면 내 설정과 같은 곳(PUT /api/prefs/autonomy)에 저장한다. 고른 뒤에는 더 못 누른다(바꾸기는 내 설정에서).
 * 저장되면 고른 이름이 손님 말풍선으로 대화에 남는다 — 이 말은 AI 에게 보내지 않는다(지난 대화에서도 뺀다: lib/talk/intro.ts isIntro). AI 를 부르지 않는다.
 * 규칙 시험: scripts/talk-frame-measured.test.ts R-FIRST-1
 */
export function AutonomyChoice({ answered, onPicked }: { answered: string | null; onPicked(label: string): void }) {
  const [saving, setSaving] = useState<AutonomyLevel | null>(null);
  const [note, setNote] = useState("");
  const picked = answered ?? saving;
  const pick = async (level: AutonomyLevel, label: string) => {
    if (picked) return;
    setSaving(level); setNote("");
    const ok = await fetch("/api/prefs/autonomy", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ level }) }).then((res) => res.ok).catch(() => false);
    setSaving(null);
    if (ok) onPicked(label); else setNote("지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요.");
  };
  return <div className={styles.choice} data-side="ai" data-talk-choice="autonomy">
    <p className={styles.choiceAsk}>{INTRO_QUESTION}</p>
    <div className={styles.choiceRows} role="group" aria-label={INTRO_QUESTION}>
      {AUTONOMY_LEVELS.map((level, index) => <button key={level.id} type="button" disabled={Boolean(picked)} aria-pressed={answered === level.label || saving === level.id} onClick={() => void pick(level.id, level.label)}>
        <span className={styles.choiceNo} aria-hidden="true">{index + 1}</span>{level.label}
        {answered === level.label && <Check className={styles.choiceCheck} aria-hidden="true" />}
      </button>)}
    </div>
    {note && <p className={styles.choiceNote} role="status">{note}</p>}
  </div>;
}
