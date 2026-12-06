"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { WaitScreen } from "../../../../lib/wait/screen";
import { ScreenBackdrop } from "../../../../components/screen-backdrop";
import base from "../profile/profile.module.css";
import styles from "./waits.module.css";

/*
 * 기다리는 일 — 프로필과 같은 틀(← 원 · 묶음 제목 · 카드). 한 줄 = 이름 · 무엇을 · 언제까지 · 몇 번 확인했나 · 상태, 열린 줄만 [그만두기].
 * 알림 줄은 최신부터 제목 · 한 줄. 값은 서버가 만든 글 그대로(lib/wait/screen.ts) — 화면이 고쳐 쓰지 않는다.
 */
const EMPTY = "기다리는 일이 없어요. 대화에서 '자리 나면 알려 줘'처럼 부탁하면 여기에 생겨요.";
const FAILED = "지금 읽지 못했어요. 잠시 뒤에 다시 열어 주세요.";

export function TalkWaits({ initial, loading = false }: { initial: WaitScreen | null; loading?: boolean }) {
  const [screen, setScreen] = useState<WaitScreen | null>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function stop(id: string) {
    if (busy) return;
    setBusy(id); setNote(null);
    try {
      const res = await fetch("/api/talk/waits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "stop", id }) });
      const body = await res.json().catch(() => null) as (WaitScreen & { error?: { message?: string } }) | null;
      if (res.ok && body?.waits) setScreen({ waits: body.waits, notices: body.notices ?? [] });
      else setNote(body?.error?.message ?? FAILED);
    } catch { setNote(FAILED); }
    finally { setBusy(null); }
  }

  const waits = screen?.waits ?? [];
  const notices = screen?.notices ?? [];
  return <main className={base.page} data-talk-waits="" data-screen-bg="white">
    <ScreenBackdrop />
    <Link href="/plan/talk" className={base.back} aria-label="대화로 돌아가기" data-talk-waits-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
    <h1 className={styles.title}>기다리는 일</h1>
    <section aria-label="기다리는 일 목록">
      {!screen && !loading && <p className={base.soon} role="status">{FAILED}</p>}
      {screen && !loading && !waits.length && <p className={base.soon} role="status">{EMPTY}</p>}
      {note && <p className={base.soon} role="status">{note}</p>}
      {waits.length > 0 && <ul className={base.cards}>
        {waits.map((row) => <li key={row.id}>
          <div className={`${base.card} ${styles.row}`} data-wait-row={row.id} data-wait-open={row.open ? "1" : "0"}>
            <div className={styles.text}>
              <strong className={base.cardTitle}>{row.name}</strong>
              <span className={styles.line}>{row.what} · {row.until}</span>
              <span className={styles.line}>{row.checks} · {row.state}</span>
            </div>
            {row.open && <button type="button" className={styles.stop} onClick={() => stop(row.id)} disabled={busy === row.id} data-wait-stop={row.id}>{busy === row.id ? "그만두는 중" : "그만두기"}</button>}
          </div>
        </li>)}
      </ul>}
    </section>
    {notices.length > 0 && <section aria-label="알림">
      <h2 className={base.section}>알림</h2>
      <ul className={base.cards}>
        {notices.map((row) => <li key={row.id}>
          <div className={base.card} data-wait-notice={row.id}>
            <strong className={base.cardTitle}>{row.title}</strong>
            <span className={styles.line}>{row.line}</span>
          </div>
        </li>)}
      </ul>
    </section>}
  </main>;
}
