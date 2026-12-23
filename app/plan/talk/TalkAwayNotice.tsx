"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { readRunOnce, watchRun, workOutcome } from "../../../lib/agent/remote/run-watch";
import { AWAY_NOTICE, awayHref, awayWorkCards, noticeLine, onChatScreen, readPostedNotices } from "../../../lib/talk/away-notice";
import { deviceHasTalk, openTalkDevice } from "../../../lib/talk/storage";
import { confirmedAccount } from "../../../lib/plan-builder/plan-store";
import { awayNotices, useAwayState } from "./away-store";
import { TALK_PARTNER } from "./talk-partner";
import styles from "./frame.module.css";

/*
 * 다른 화면에 있을 때 오는 결과 알림(lib/talk/away-notice.ts) — 대화 틀(TalkFrame)이 머리줄 자리에 그린다. 대화 화면에서는 아무것도 하지 않는다.
 *   맡긴 일   이 기기에 적힌 끝나지 않은 일 카드마다 지킴이(lib/agent/remote/run-watch.ts — 대화 화면의 TalkRunWatch 와 같은 길). 끝나면 알림 하나.
 *             기기 기록은 읽기만 한다 — 결과 차례(AI 가 말로 전하기)는 손님이 대화 화면에 돌아왔을 때 대화 화면이 그대로 한다.
 *             서버가 지금 계정을 확인해 준 뒤에, 그 계정 것만 읽는다(같은 기기를 쓴 다른 계정이 맡긴 일의 알림이 뜨지 않게 — lib/talk/storage.ts openTalkDevice). 대화가 하나도 없는 기기는 계정도 묻지 않는다.
 *   예약한 일 GET /api/talk/notices 를 AWAY_NOTICE.pollMs 마다(화면이 가려져 있으면 쉰다) — 서버가 적은 결과 줄. 누르면 그 대화의 그 말까지.
 *   알림      보낸 이 이름 / 결과 첫 줄 · 약 4초 · 누르면 그 대화 · 밀어 올리면 닫힘 · 겹치면 차례로. 값은 frame.module.css .away(registry talk-notice/*)
 */
/** 마지막으로 물은 시각 — 탭을 옮길 때마다(들어가는 동안의 틀 → 진짜 화면) 곧바로 두 번 묻지 않게 */
let lastAsk = 0;
const MIN_GAP_MS = 3_000;

export function TalkAwayNotice() {
  const path = (usePathname() || "").replace(/\/$/, "");
  const chat = onChatScreen(path);
  const { current } = useAwayState();

  useEffect(() => { awayNotices()?.setPath(path); }, [path]);
  // 대화 화면에 있는 동안 온 결과는 대화에 보였다 — 떠날 때의 시각부터 묻는다
  useEffect(() => {
    if (!chat) return;
    awayNotices()?.markChatNow();
    return () => awayNotices()?.markChatNow();
  }, [chat]);

  // 맡긴 일 — 이 기기의 끝나지 않은 일 카드(마지막 사업 대화 · 사업 전 대화)
  useEffect(() => {
    const store = awayNotices();
    if (chat || !store || !deviceHasTalk()) return;
    let stopped = false, watches: Array<{ stop(): void }> = [];
    void confirmedAccount().then((account) => {
      const mine = stopped ? null : openTalkDevice(account);
      if (!mine) return;
      const plan = mine.lastPlan();
      const threads = [{ planId: null, messages: mine.read(null) }, ...(plan ? [{ planId: plan, messages: mine.read(plan) }] : [])];
      watches = awayWorkCards(threads, Date.now()).filter((card) => !store.seen(`run:${card.runId}`)).map((card) => watchRun({
        read: () => readRunOnce(card.runId),
        clock: { after: (fn, ms) => { const timer = window.setTimeout(fn, ms); return () => window.clearTimeout(timer); } },
        doc: document,
        onEnd: (run) => { store.push({ key: `run:${card.runId}`, name: TALK_PARTNER, line: noticeLine(workOutcome(run).line) || noticeLine(card.title), href: awayHref(card.planId) }); },
      }));
    }).catch(() => undefined);
    return () => { stopped = true; for (const watch of watches) watch.stop(); };
  }, [chat]);

  // 예약한 일 — 서버가 적은 결과
  useEffect(() => {
    const store = awayNotices();
    if (chat || !store) return;
    let stopped = false, timer = 0;
    const ask = async () => {
      if (stopped) return;
      if (document.visibilityState === "visible") {
        lastAsk = Date.now();
        const after = store.cursor();
        const res = await fetch(`${AWAY_NOTICE.api}${after ? `?after=${encodeURIComponent(after)}` : ""}`, { cache: "no-store" }).catch(() => null);
        if (stopped) return;
        // 문이 닫힌 계정 · 서버 기록이 꺼짐 — 이 화면에서는 더 묻지 않는다
        if (res && [401, 403, 404].includes(res.status)) return;
        const body = res?.ok ? readPostedNotices(await res.json().catch(() => null)) : null;
        if (body && !body.enabled) return;
        if (body?.cursor) store.setCursor(body.cursor);
        for (const notice of body?.notices ?? []) store.push({ key: notice.key, name: TALK_PARTNER, line: notice.line, href: awayHref(notice.planId, notice.id) });
      }
      timer = window.setTimeout(() => void ask(), AWAY_NOTICE.pollMs);
    };
    timer = window.setTimeout(() => void ask(), Math.max(0, lastAsk + MIN_GAP_MS - Date.now()));
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [chat]);

  // 밀어 올리면 닫는다(아래 손잡이 — 실측 그림의 막대). 밀었으면 누르기(열기)는 하지 않는다
  const start = useRef<number | null>(null), swiped = useRef(false);
  if (chat || !current) return null;
  return <div className={styles.awayWrap} role="status" aria-live="polite" data-talk-away="">
    <Link key={current.key} href={current.href} className={styles.away} data-talk-away-notice={current.key} aria-label={`${current.name}: ${current.line}`}
      onPointerDown={(event) => { start.current = event.clientY; swiped.current = false; }}
      onPointerUp={(event) => { if (start.current !== null && start.current - event.clientY > 24) { swiped.current = true; awayNotices()?.dismiss(); } start.current = null; }}
      onClick={(event) => { if (swiped.current) { event.preventDefault(); swiped.current = false; return; } awayNotices()?.dismiss(); }}>
      <span className={styles.awayFace} aria-hidden="true"><img src="/today-startup-mark-2026-128.webp" width="24" height="24" alt="" /></span>
      <span className={styles.awayText}><b>{current.name}</b><span>{current.line}</span></span>
      <span className={styles.awayHandle} aria-hidden="true" />
    </Link>
  </div>;
}
