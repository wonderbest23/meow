"use client";

import { useState, type CSSProperties } from "react";
import { Check } from "lucide-react";
import { INTRO_PICK_DONE, INTRO_PICK_GO, INTRO_QUESTION } from "../../../lib/talk/intro";
import { AUTONOMY_LEVELS, autonomyAt, autonomyIndex } from "../../../lib/prefs/autonomy";
import { settingReply } from "../../../lib/talk/no-ai-turns";
import slider from "../my/my.module.css";
import styles from "./talk-first.module.css";

/*
 * 첫 대화의 자율 단계 고르기 — 밀어서 고르는 3칸 막대(2026-12-06 사장님: 번호 줄 셋 대신 '이름이 위에 뜨고 손잡이를 미는' 모양으로. 참고 앱의 번호 선택지와 일부러 다르다).
 * 막대 생김새는 내 설정의 막대 한 벌(app/plan/my/my.module.css 의 slider · track · fill · dot · thumb · range)을 그대로 쓴다 — 첫 대화와 내 설정이 같은 막대다.
 * 보기는 내 설정과 같은 세 단계(lib/prefs/autonomy.ts), 처음 자리는 오른쪽 끝 '자동 처리'(2026-12-06 사장님), 눈금마다 아래에 이름이 있어 옮겨 보지 않아도 세 단계가 보이고, 옮기면 손잡이 · 채움이 미끄러지고 이름이 떠오르며 바뀐다. 밀면 위의 이름 · 한 줄이 바로 바뀌고, 아래 단추를 눌러야 저장한다(PUT /api/prefs/autonomy — 내 설정과 같은 곳).
 * 저장되면 고른 이름이 손님 말풍선으로 남고, 저장한 서버가 돌려준 한 줄(line)이 그 답이 된다 — AI 를 부르지 않는다(lib/talk/no-ai-turns.ts · scripts/no-ai-turns.test.ts).
 * 고른 뒤에는 막대가 멈추고 단추 자리에 ✓ 만 남는다(바꾸기는 내 설정에서). 규칙 시험: scripts/talk-frame-measured.test.ts R-FIRST-1 · scripts/talk-cards.test.ts
 */
const LAST = AUTONOMY_LEVELS.length - 1;
const START = autonomyIndex("max_auto");

export function AutonomyChoice({ answered, onPicked }: { answered: string | null; onPicked(label: string, line: string): void }) {
  const chosen = AUTONOMY_LEVELS.findIndex((level) => level.label === answered || level.was === answered);
  const [moved, setMoved] = useState(START);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const done = chosen >= 0;
  const index = done ? chosen : moved;
  const level = AUTONOMY_LEVELS[index];
  const save = async () => {
    if (busy || done) return;
    setBusy(true); setWhy("");
    const id = autonomyAt(index);
    const saved = await fetch("/api/prefs/autonomy", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ level: id }) })
      .then(async (res) => (res.ok ? await res.json().catch(() => ({})) as { line?: unknown } : null)).catch(() => null);
    setBusy(false);
    if (!saved) { setWhy("지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요."); return; }
    // 한 줄을 모르는 예전 서버와 섞여도 같은 한 줄
    onPicked(level.label, typeof saved.line === "string" ? saved.line : settingReply(id) ?? "");
  };
  return <div data-side="ai" data-talk-choice="autonomy" data-level={level.id}>
    <section className={styles.card} data-answered={done ? "" : undefined} aria-label={INTRO_QUESTION}>
      <p className={styles.question}>{INTRO_QUESTION}</p>
      <div className={styles.panel}>
        <div key={level.id} className={styles.swap}>
          <b className={styles.name} data-talk-choice-name="">{level.label}</b>
          <p className={styles.line}>{level.line}</p>
        </div>
        <div className={slider.slider} style={{ "--at": index / LAST } as CSSProperties}>
          <div className={slider.track} aria-hidden="true">
            <i className={slider.fill} />
            {AUTONOMY_LEVELS.map((item, at) => at === index ? null : <b key={item.id} className={slider.dot} style={{ "--i": at / LAST } as CSSProperties} data-on={at < index ? "" : undefined} />)}
          </div>
          <span className={slider.thumb} aria-hidden="true" />
          <input type="range" min={0} max={LAST} step={1} value={index} disabled={done || busy} onChange={(event) => setMoved(autonomyIndex(autonomyAt(Number(event.target.value))))}
            className={slider.range} aria-label={INTRO_QUESTION} aria-valuetext={level.label} data-talk-choice-range="" />
        </div>
        <div className={slider.stops} aria-hidden="true">
          {AUTONOMY_LEVELS.map((item, at) => <span key={item.id} data-on={at === index ? "" : undefined} data-talk-choice-stop={item.id}>{item.short}</span>)}
        </div>
      </div>
      {done
        ? <p className={styles.done}><Check size={18} aria-hidden="true" />{INTRO_PICK_DONE}</p>
        : <button type="button" className={styles.go} onClick={() => void save()} disabled={busy} data-talk-choice-go="">{INTRO_PICK_GO}</button>}
      {why && <p className={styles.why} role="alert">{why}</p>}
    </section>
  </div>;
}
