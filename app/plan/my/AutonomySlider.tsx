"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ALWAYS_ASK_LINE, AUTONOMY_LEVELS, autonomyAt, autonomyIndex, type AutonomyLevel } from "../../../lib/prefs/autonomy";
import { MY_SUB_SCREENS } from "../../../lib/prefs/settings-menu";
import styles from "./my.module.css";

/*
 * 얼마나 맡기실래요(옛 이름 어디까지 알아서 할까요) — 3칸 슬라이더(참고 앱 실측 2-7-2 · 명세 6-0 의 10번: 라디오 줄이 아니다).
 *   칸 ↔ 저장 값은 표의 함수(autonomyAt · autonomyIndex)로만 — 운영 표 account_prefs.autonomy 의 세 값과 같다(#570, scripts/prefs-autonomy.test.ts).
 *   움직이면 칸 이름 · 요약 카드가 바로 바뀌고, 멈추면(0.25초) 저장한다(PUT /api/prefs/autonomy). 저장이 안 되면 앞의 칸으로 되돌리고 한 줄로 알린다.
 *   진짜 입력은 투명한 range 하나(끌기 · 누르기 · 화살표 키 · 화면 읽기 프로그램) — 그림(채움 · 칸 점 · 손잡이)은 그 위치를 따라 그린다.
 *   모양은 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json): 흰 바탕 · 테두리 대표 카드 · 파란 기운 요약 · 아래 안내 13 회색 + 파란 링크. 막대 한 벌(판 · 채움 · 칸 점 · 손잡이)은 실측 값 그대로.
 *   아래 한 줄(결제 · 송금 · 최종 제출 · 삭제는 언제나 묻는다)은 늘 보인다. 첫 대화의 같은 세 단계 선택지(app/plan/talk/TalkFirst.tsx)도 같은 길로 저장한다.
 */
const LAST = AUTONOMY_LEVELS.length - 1;
const TITLE = MY_SUB_SCREENS.autonomy.title;

export function AutonomySlider({ initial }: { initial: AutonomyLevel }) {
  const [index, setIndex] = useState(() => autonomyIndex(initial));
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<"saved" | "failed" | null>(null);
  const saved = useRef(autonomyIndex(initial));
  const latest = useRef(autonomyIndex(initial));
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const flush = async (target: number) => {
    // 앞 저장이 아직이면 끝난 뒤 마지막 칸으로 한 번 더
    if (running.current) { timer.current = setTimeout(() => void flush(latest.current), 120); return; }
    running.current = true;
    const before = saved.current;
    const ok = target === before || await fetch("/api/prefs/autonomy", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ level: autonomyAt(target) }) }).then((res) => res.ok).catch(() => false);
    if (ok) saved.current = target;
    running.current = false;
    if (ok && latest.current !== target) { timer.current = setTimeout(() => void flush(latest.current), 0); return; }
    const shown = ok ? target : before;
    latest.current = shown;
    setIndex(shown); setPending(false); setNote(target === before ? null : ok ? "saved" : "failed");
  };
  const pick = (value: number) => {
    const target = autonomyIndex(autonomyAt(value));
    latest.current = target;
    setIndex(target); setNote(null); setPending(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(target), 250);
  };

  const level = AUTONOMY_LEVELS[index];
  return <section className={`${styles.level} ${styles.v2}`} aria-label={TITLE} data-my-autonomy={level.id} aria-busy={pending || undefined}>
    <div className={`${styles.v2Card} ${styles.v2LevelCard}`} data-my-autonomy-card="">
      <div className={styles.slider} style={{ "--at": index / LAST } as CSSProperties}>
        <div className={styles.track} aria-hidden="true" data-my-autonomy-track="">
          <i className={styles.fill} data-my-autonomy-fill="" />
          {AUTONOMY_LEVELS.map((item, at) => at === index ? null : <b key={item.id} className={styles.dot} style={{ "--i": at / LAST } as CSSProperties} data-on={at < index ? "" : undefined} data-my-autonomy-dot="" />)}
        </div>
        <span className={styles.thumb} aria-hidden="true" data-my-autonomy-thumb="" />
        <input type="range" min={0} max={LAST} step={1} value={index} onChange={(event) => pick(Number(event.target.value))} className={styles.range} aria-label={TITLE} aria-valuetext={level.label} data-my-autonomy-range="" />
      </div>
      <div className={styles.stops} aria-hidden="true">
        {AUTONOMY_LEVELS.map((item, at) => <span key={item.id} style={{ "--i": at / LAST } as CSSProperties} data-on={at === index ? "" : undefined} data-autonomy-option={item.id}>{item.short}</span>)}
      </div>
      <div className={styles.v2Summary} data-my-autonomy-summary="">
        <b>{level.label}</b>
        <p>{AUTONOMY_LEVELS[index].line}</p>
      </div>
    </div>
    <p className={styles.saveNote} role="status" data-failed={note === "failed" ? "" : undefined}>{note === "saved" ? "저장했어요" : note === "failed" ? "지금은 저장하지 못했어요. 잠시 후 다시 움직여 주세요." : ""}</p>
    <p className={styles.v2LevelNote} data-my-autonomy-note="">{ALWAYS_ASK_LINE} 세부는 대화에서 말로 바꿀 수 있어요.<br /><Link href="/plan/talk" className={styles.v2Link} data-my-autonomy-talk="">대화에서 말하기</Link></p>
  </section>;
}
