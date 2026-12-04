"use client";

import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { browserElapsed } from "../lib/agent/elapsed";
import styles from "./agent-browser-card.module.css";

/*
 * 서버 브라우저 카드(자율 채팅의 화면 넘겨받기 입구) — 참고 앱 화면을 재서 그대로 그린다(저장소 밖 명세 10 §4-3). 실측에 없는 것은 새로 만들지 않는다.
 *   회색 말풍선: [아이콘 타일] 제목 / 안내 한 줄(길면 …) · 경과 시간 m:ss(초마다 늘어난다) → 서버 화면 썸네일(가로 꽉) → 검정 알약 [열기].
 *   [열기]를 누르면 onOpen — 작업 카드가 넘겨받기 전체 화면(components/agent-handover-screen.tsx)을 띄운다. [← 대화로]면 이 카드로 돌아온다.
 *   끝/만료(손님이 마쳤거나 일이 끝났을 때): 썸네일이 흐려지고 단추 자리가 흰 알약 '만료됨'이 된다. 경과 시간이 사라진다.
 *   참고 앱의 만료 알약에는 '다시 열기'도 있지만, 누르면 무엇이 되는지 실측이 없어 넣지 않는다.
 * 손님이 화면에서 누르고 넣은 것은 이 부품이 모른다. 썸네일은 이미 받는 화면 그림을 작게 보일 뿐이고 저장하지 않는다.
 */

export function AgentBrowserCard({ title, emoji, line, thumb, since, expired = false, onOpen }: { title: string; emoji?: string; line: string; thumb?: string; /** 넘겨받기를 시작한 때(ms) — 경과 시간 */ since?: number; expired?: boolean; onOpen?(): void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expired || !since) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expired, since]);

  return <section className={styles.card} data-agent-browser="" data-expired={expired ? "" : undefined}>
    <div className={styles.head}>
      <span className={styles.tile} aria-hidden="true">{emoji ?? <Globe size={20} />}</span>
      <div className={styles.headText}>
        <strong className={styles.title}>{title}</strong>
        <p className={styles.line} data-agent-browser-line=""><span className={styles.text}>{line}</span>{!expired && since ? <span className={styles.time} data-agent-browser-time="">{`\u00a0· ${browserElapsed(since, now)}`}</span> : null}</p>
      </div>
    </div>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {thumb ? <img className={styles.thumb} src={thumb} alt="서버 브라우저 화면" data-agent-browser-thumb="" /> : <span className={styles.thumb} data-agent-browser-thumb="" data-empty="" />}
    {expired ? <p className={styles.expired} data-agent-browser-expired="">만료됨</p>
      : <button type="button" className={styles.open} onClick={onOpen} data-agent-browser-open="">열기</button>}
  </section>;
}
