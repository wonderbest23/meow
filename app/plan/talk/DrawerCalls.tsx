"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PhoneOutgoing } from "lucide-react";
import { CALL_ROOM_TEXT, callRoomHref, callRooms, type CallRoom } from "../../../lib/talk/call-rooms";
import { deviceHasTalk, openTalkDevice } from "../../../lib/talk/storage";
import { confirmedAccount } from "../../../lib/plan-builder/plan-store";
import { TALK_PARTNER } from "./talk-partner";
import styles from "./frame.module.css";

/*
 * ☰ 서랍의 '통화' 묶음 — 참고 앱 실측(2026-12-06 act2/20-outside 서랍 · registry call-room/*): 가는 줄 → 회색 묶음 이름 → 줄마다 📞(선 그림) + 제목 / 회색 한 줄.
 *   줄 = 손님이 [걸기]를 누른 전화 카드 하나(lib/talk/call-rooms.ts). 누르면 그 통화의 방(/plan/talk/call).
 *   꺼짐 = 변화 없음: 이 기기에 걸린 전화 카드가 없으면 묻지도 그리지도 않는다. 있어도 전화 기능이 꺼진 계정(GET /api/talk/calls phone false)이면 그리지 않는다.
 *   이 기기의 대화는 서버가 지금 계정을 확인해 준 뒤에, 그 계정 것만 읽는다(같은 기기를 쓴 다른 계정의 통화 줄이 보이지 않게 — lib/talk/storage.ts openTalkDevice). 대화가 하나도 없는 기기는 계정도 묻지 않는다.
 *   참고 앱 묶음 오른쪽의 '넣어둔 대화' 상자 · 길게 누르기(이름 바꾸기 · 넣어두기 · 지우기)는 아직 없다(대화 넣어두기가 우리에게 없다).
 */
export function DrawerCalls() {
  const [rooms, setRooms] = useState<CallRoom[] | null>(null);
  useEffect(() => {
    let alive = true;
    if (!deviceHasTalk()) return;
    void confirmedAccount().then((account) => {
      const mine = alive ? openTalkDevice(account) : null;
      if (!mine) return;
      const found = callRooms(mine.threads());
      if (!found.length) return;
      return fetch("/api/talk/calls", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null))
        .then((body: { phone?: unknown } | null) => { if (alive && body?.phone === true) setRooms(found); });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  if (!rooms?.length) return null;
  return <div data-drawer-calls="">
    <hr className={styles.drawerRule} />
    <p className={styles.drawerLabel}>{CALL_ROOM_TEXT.label}</p>
    <nav className={styles.drawerList} aria-label={CALL_ROOM_TEXT.label}>
      {rooms.map((room) => <Link key={room.id} href={callRoomHref(room)} className={styles.drawerCall} data-drawer-call={room.id}>
        <span className={styles.drawerCallTitle}><PhoneOutgoing aria-hidden="true" strokeWidth={2} />{room.title}</span>
        <span className={styles.drawerCallSub}>{CALL_ROOM_TEXT.sub(TALK_PARTNER)}</span>
      </Link>)}
    </nav>
  </div>;
}
