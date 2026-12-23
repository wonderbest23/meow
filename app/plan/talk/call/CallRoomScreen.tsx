"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { whenLine } from "../../../../lib/talk/bubbles";
import { CALL_ROOM_TEXT, callRooms, readCallRoomQuery, type CallRoom } from "../../../../lib/talk/call-rooms";
import { openTalkDevice } from "../../../../lib/talk/storage";
import { useT } from "../../../../lib/i18n/client";
import { TalkFrame } from "../TalkFrame";
import { TALK_PARTNER } from "../talk-partner";
import talk from "../talk.module.css";
import styles from "./call-room.module.css";

/*
 * 통화 방(2026-12-06 참고 앱 실측 — 측정 폴더 screens 135~137 · registry call-room/*): 머리줄 ☰ · 가운데 제목 두 줄 → 받은 때 → 받아쓰기 말풍선 → 맨 아래 '통화 끝 · 때'.
 *   말풍선은 대화 화면의 것 그대로(talk.module.css) — 상대는 왼쪽 회색(.ai) · 우리 AI 는 오른쪽(.me). 입력줄 · 아래 탭 없음(TalkFrame variant "room").
 *   자료는 이 기기의 대화 기록의 전화 카드(lib/talk/call-rooms.ts) — 서버 · AI 를 부르지 않는다. 끝나지 않았으면 한 줄 안내, 받아쓰기가 없으면 한 줄 안내.
 *   account: 서버 화면이 넘긴 지금 계정 — 이 기기의 대화 기록은 그 계정 것만 읽는다(다른 계정이 남긴 통화는 없는 통화로 보인다 · lib/talk/storage.ts openTalkDevice).
 */
export default function CallRoomScreen({ account }: { account: string | null }) {
  const [room, setRoom] = useState<CallRoom | null | undefined>(undefined);
  useEffect(() => {
    const key = readCallRoomQuery(window.location.search), mine = openTalkDevice(account);
    setRoom(key && mine ? callRooms([{ planId: key.planId, messages: mine.read(key.planId) }]).find((one) => one.id === key.id) ?? null : null);
  }, [account]);
  const tr = useT();
  const now = Date.now();
  if (room === undefined) return <TalkFrame title={tr("call.title")} state="loading" variant="room" />;
  if (!room) return <TalkFrame title={tr("call.title")} state="thread" variant="room" heading={{ title: tr("call.title"), sub: CALL_ROOM_TEXT.sub(TALK_PARTNER) }}>
    <div className={styles.room} data-call-room="missing"><p className={talk.when}>{tr("call.missing")}</p><Link href="/plan/talk" className={styles.back}>{tr("call.back")}</Link></div>
  </TalkFrame>;
  return <TalkFrame title={room.title} state="thread" variant="room" planId={room.planId} heading={{ title: room.title, sub: CALL_ROOM_TEXT.head(TALK_PARTNER, room) }}>
    <div className={styles.room} data-call-room={room.id}>
      <p className={talk.when} data-call-room-start="">{whenLine(room.from ?? room.at, null, now)}</p>
      <div className={styles.lines}>
        {room.lines.map((line, index) => line.side === "me"
          ? <div key={index} className={talk.mine} data-call-line="me"><p className={talk.me}>{line.text}</p></div>
          : <div key={index} className={talk.turn} data-call-line="them"><p className={talk.ai}>{line.text}</p></div>)}
        {!room.lines.length && <p className={talk.when} data-call-room-note="">{room.endedAt ? CALL_ROOM_TEXT.none : CALL_ROOM_TEXT.live}</p>}
      </div>
      {room.endedAt && <p className={`${talk.when} ${styles.end}`} data-call-room-end="">{CALL_ROOM_TEXT.end(whenLine(room.endedAt, null, now) ?? "")}</p>}
    </div>
  </TalkFrame>;
}
