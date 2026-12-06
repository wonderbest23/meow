"use client";

import { useEffect, useRef, useState } from "react";
import { Globe } from "lucide-react";
import { browserElapsed } from "../lib/agent/elapsed";
import { pressOnce } from "../lib/talk/reopen";
import styles from "./agent-browser-card.module.css";

/*
 * 서버 브라우저 카드(자율 채팅의 화면 넘겨받기 입구) — 참고 앱 화면을 재서 그대로 그린다(저장소 밖 명세 10 §4-3). 실측에 없는 것은 새로 만들지 않는다.
 *   회색 말풍선: [아이콘 타일] 제목 / 안내 한 줄(길면 …) · 경과 시간 m:ss(초마다 늘어난다) → 서버 화면 썸네일(가로 꽉) → 검정 알약 [열기].
 *   [열기]를 누르면 onOpen — 작업 카드가 넘겨받기 전체 화면(components/agent-handover-screen.tsx)을 띄운다. [← 대화로]면 이 카드로 돌아온다.
 *   끝/만료(손님이 마쳤거나 일이 끝났을 때): 썸네일이 흐려지고 단추 자리가 흰 알약 '만료됨 · 다시 열기'('만료됨' 회색 · '다시 열기' 검정 굵게)가 된다. 경과 시간이 사라진다.
 *   [다시 열기]를 누르면 onReopen — 손님 대신 '브라우저를 다시 열어 줘'를 대화에 보낸다(참고 앱 도움말 "만료됨. 다시 열어 달라고 하기", lib/talk/reopen.ts).
 *     한 번만: 같은 순간 두 번 닿아도 한 번(pressOnce), 누른 뒤 · 대화 기록에 그 말이 이미 있으면(reopened) 못 누른다(사이트 전역의 못 누르는 단추 흐림).
 * 할 일 문장(line)은 잘리지 않는다(운영 실제 AI 시험 2026-12-06: 카드 한 줄이 '이름, 전화번호, 피자 크기(…' 에서 잘려 무엇을 눌러야 하는지 안 보였다).
 *   참고 앱 실측(명세 10 §4-3): 카드 안내는 한 줄(doc10/4-3/hint.lines — 길면 …), 할 일 안내는 카드 다음 말풍선(doc10/4-3/guide.where).
 *   그래서 카드 한 줄은 그대로 두고, 대화 안(questionClassName — 대화의 AI 답 모양, 승인 카드와 같은 길)에서는 문장 전체를 카드 바로 다음 말풍선으로 한 번 더 놓는다.
 *   만료된 카드(할 일이 끝남)와 말풍선 모양을 받지 않는 곳(옛 팝업)에는 없다. 규칙 시험: scripts/talk-card-readable.test.ts J
 * 손님이 화면에서 누르고 넣은 것은 이 부품이 모른다. 썸네일은 이미 받는 화면 그림을 작게 보일 뿐이고 저장하지 않는다.
 */

export function AgentBrowserCard({ title, emoji, line, thumb, since, expired = false, onOpen, onReopen, reopened = false, questionClassName }: { title: string; emoji?: string; line: string; thumb?: string; /** 넘겨받기를 시작한 때(ms) — 경과 시간 */ since?: number; expired?: boolean; onOpen?(): void; /** (만료) [다시 열기] — 손님 대신 다시 열어 달라고 말한다 */ onReopen?(): void; /** (만료) 이 카드로 이미 다시 열어 달라고 했다 — 대화 기록에서 */ reopened?: boolean; /** (대화 안) 할 일 문장 전체를 놓을 다음 말풍선의 모양 — 대화의 AI 답과 같은 클래스 */ questionClassName?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expired || !since) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expired, since]);
  const [asked, setAsked] = useState(false);
  const pressed = useRef(false);
  const reopen = () => { if (pressOnce(pressed, reopened, () => onReopen?.())) setAsked(true); };

  const say = !expired && questionClassName ? <p className={questionClassName} data-agent-browser-say="">{line}</p> : null;
  return <><section className={styles.card} data-agent-browser="" data-expired={expired ? "" : undefined}>
    <div className={styles.head}>
      <span className={styles.tile} aria-hidden="true">{emoji ?? <Globe size={20} />}</span>
      <div className={styles.headText}>
        <strong className={styles.title}>{title}</strong>
        <p className={styles.line} data-agent-browser-line=""><span className={styles.text}>{line}</span>{!expired && since ? <span className={styles.time} data-agent-browser-time="">{`\u00a0· ${browserElapsed(since, now)}`}</span> : null}</p>
      </div>
    </div>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {thumb ? <img className={styles.thumb} src={thumb} alt="서버 브라우저 화면" data-agent-browser-thumb="" /> : <span className={styles.thumb} data-agent-browser-thumb="" data-empty="" />}
    {expired ? <p className={styles.expired} data-agent-browser-expired=""><span>만료됨</span>{onReopen ? <>{"\u00a0·\u00a0"}<button type="button" className={styles.reopen} onClick={reopen} disabled={asked || reopened} data-agent-browser-reopen="">다시 열기</button></> : null}</p>
      : <button type="button" className={styles.open} onClick={onOpen} data-agent-browser-open="">열기</button>}
  </section>{say}</>;
}
