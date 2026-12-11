"use client";

import { useEffect, useRef, useState } from "react";
import { Globe } from "lucide-react";
import { browserElapsed } from "../lib/agent/elapsed";
import { cleanFinishWords } from "../lib/agent/run/finish-words";
import { browserTag } from "../lib/talk/card-text";
import type { RunEnd } from "../lib/talk/browser-card";
import { pressOnce } from "../lib/talk/reopen";
import { CardTitle } from "./card-tag";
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
 * 끝난 일의 카드(ended — 일이 성공 · 실패 · 취소로 끝남, 실행 길과 상관없이): 끝 상태는 제목 옆 작은 표(완료 · 못 끝냄 · 멈춤 — data/talk/card-text.json status.browser)뿐이고 부제 · 단추가 없다.
 *   예전 부제 '맡기신 일을 마쳤어요'(알림 표 runEndLine) 문장은 2026-12-11 사장님 결정('상태는 제목 옆 작은 표')으로 표가 됐다. 그림이 없으면 그림 상자도 없다.
 *   만료된 카드(일은 아직 돈다)도 그림이 없으면 상자가 없고, 부제는 끝말 거름(cleanFinishWords)을 거친다 — 일하던 중의 속말이 기록에 그대로 남지 않게. 규칙 시험: scripts/rule-finished-run-card.test.ts
 * 미리보기 자리: 보여 줄 그림이 없으면 그리지 않는다. 빈 자리를 잡는 것은 실시간 화면 그림이 곧 오는 진행 중 서버 브라우저 카드(live)뿐 —
 *   휴대폰 안 브라우저 일(live=false)은 마지막으로 찍은 화면이 있으면 그것을, 없으면 자리 자체가 없다. 규칙 시험: scripts/rule-no-empty-preview.test.ts
 * 손님이 화면에서 누르고 넣은 것은 이 부품이 모른다. 썸네일은 이미 받는 화면 그림을 작게 보일 뿐이고 저장하지 않는다.
 */

export function AgentBrowserCard({ title, emoji, line, thumb, since, live = true, expired: expiredProp = false, ended, onOpen, onReopen, reopened = false, questionClassName }: { title: string; emoji?: string; line: string; thumb?: string; /** 넘겨받기를 시작한 때(ms) — 경과 시간 */ since?: number; /** 실시간 화면 그림이 오는 일인가(서버 브라우저) — 아니면(휴대폰 안 브라우저) 그림이 없을 때 자리를 잡지 않는다 */ live?: boolean; expired?: boolean; /** 이 카드의 일이 끝났다(성공 · 실패 · 취소) — 끝 상태 한 줄만 */ ended?: RunEnd; onOpen?(): void; /** (만료) [다시 열기] — 손님 대신 다시 열어 달라고 말한다 */ onReopen?(): void; /** (만료) 이 카드로 이미 다시 열어 달라고 했다 — 대화 기록에서 */ reopened?: boolean; /** (대화 안) 할 일 문장 전체를 놓을 다음 말풍선의 모양 — 대화의 AI 답과 같은 클래스 */ questionClassName?: string }) {
  // 끝난 일의 카드도 기록에 남은(만료된) 카드다 — 경과 시간 · [열기] · 말풍선이 없다
  const expired = expiredProp || Boolean(ended);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expired || !since) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expired, since]);
  const [asked, setAsked] = useState(false);
  const pressed = useRef(false);
  const reopen = () => { if (pressOnce(pressed, reopened, () => onReopen?.())) setAsked(true); };

  // 기록에 남은 카드의 부제 — 끝난 일이면 끝 상태 한 줄, 아직 도는 일이면 끝말 거름을 거친 글(다 걸러지면 없음). 진행 중 카드는 그대로
  const shownLine = ended ? "" : expired ? cleanFinishWords(line, "") : line;
  const endTag = ended ? browserTag(ended === "done" || ended === "stopped" ? ended : "failed") : "";
  const say = !expired && questionClassName ? <p className={questionClassName} data-agent-browser-say="">{line}</p> : null;
  return <><section className={styles.card} data-agent-browser="" data-expired={expired ? "" : undefined} data-ended={ended}>
    <div className={styles.head}>
      <span className={styles.tile} aria-hidden="true">{emoji ?? <Globe size={20} />}</span>
      <div className={styles.headText}>
        <strong className={styles.title} data-card-title=""><CardTitle title={title} tag={endTag} {...(ended ? { state: ended } : {})} {...(ended === "done" ? { tone: "done" as const } : {})} /></strong>
        {shownLine ? <p className={styles.line} data-agent-browser-line=""><span className={styles.text}>{shownLine}</span>{!expired && since ? <span className={styles.time} data-agent-browser-time="">{`\u00a0· ${browserElapsed(since, now)}`}</span> : null}</p> : null}
      </div>
    </div>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {thumb ? <img className={styles.thumb} src={thumb} alt="일하던 화면" data-agent-browser-thumb="" /> : expired || !live ? null : <span className={styles.thumb} data-agent-browser-thumb="" data-empty="" />}
    {ended ? null
      : expired ? <p className={styles.expired} data-agent-browser-expired=""><span>만료됨</span>{onReopen ? <>{"\u00a0·\u00a0"}<button type="button" className={styles.reopen} onClick={reopen} disabled={asked || reopened} data-agent-browser-reopen="">다시 열기</button></> : null}</p>
      : <button type="button" className={styles.open} onClick={onOpen} data-agent-browser-open="">열기</button>}
  </section>{say}</>;
}
