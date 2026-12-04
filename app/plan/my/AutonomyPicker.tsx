"use client";

import { useState } from "react";
import { ALWAYS_ASK_LINE, AUTONOMY_LEVELS, type AutonomyLevel } from "../../../lib/prefs/autonomy";
import styles from "./my.module.css";

/*
 * 어디까지 알아서 할까요 — 세 단계 가운데 하나. 고르면 바로 저장한다(PUT /api/prefs/autonomy).
 * 저장이 안 되면 앞의 단계로 되돌리고 한 줄로 알린다(됐다고 보이지 않게). 아래 한 줄(결제 · 송금 · 최종 제출 · 삭제는 언제나 묻는다)은 늘 보인다.
 */
export function AutonomyPicker({ initial }: { initial: AutonomyLevel }) {
  const [level, setLevel] = useState(initial);
  const [saving, setSaving] = useState<AutonomyLevel | null>(null);
  const [note, setNote] = useState<"saved" | "failed" | null>(null);

  const pick = async (next: AutonomyLevel) => {
    if (next === level || saving) return;
    const before = level;
    setLevel(next); setSaving(next); setNote(null);
    const ok = await fetch("/api/prefs/autonomy", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ level: next }) }).then((res) => res.ok).catch(() => false);
    if (!ok) setLevel(before);
    setSaving(null); setNote(ok ? "saved" : "failed");
  };

  return <div className={styles.picker} role="radiogroup" aria-labelledby="my-autonomy" aria-busy={saving ? true : undefined} data-my-autonomy={level}>
    {AUTONOMY_LEVELS.map((item) => <label key={item.id} className={styles.option} data-on={level === item.id ? "" : undefined} data-autonomy-option={item.id}>
      <input type="radio" name="autonomy" value={item.id} checked={level === item.id} onChange={() => void pick(item.id)} />
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.rowText}><b>{item.label}</b><span>{item.line}</span></span>
    </label>)}
    <p className={styles.small}>{ALWAYS_ASK_LINE}</p>
    <p className={styles.note} role="status" data-failed={note === "failed" ? "" : undefined}>{note === "saved" ? "저장했어요" : note === "failed" ? "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." : ""}</p>
  </div>;
}
