"use client";

import Link from "next/link";
import { EmptyState } from "../../BusinessEmptyState";
import { useEffect, useState, type FormEvent } from "react";
import { TalkSideScreen, TalkSideTitle } from "../../../../components/talk-side-screen";
import { FRIEND_LIMITS, FRIENDS_TEXT, friendsError, type LinkState } from "../../../../lib/people/friends-config";
import { REPORT_TEXT } from "../../../../lib/reports/report-config";
import { ReportForm } from "../ReportForm";
import styles from "../people.module.css";
import f from "../friends.module.css";

/*
 * 친구 요청 화면 — 초대 링크를 연 사람. 서버가 링크를 열어 보낸 사람 이름과 지금 사이를 준다(GET /api/people/friends?invite=).
 * 이미 친구 · 이미 보냄이면 그 한 줄, 아니면 내 이름을 적어 [친구 요청 보내기]. 엇갈린 요청(상대도 나에게 보냄)이면 바로 친구가 된다.
 * 링크가 틀리거나 지났거나 막힌 사이면 공통 빈 화면으로 까닭 한 줄 + [확인](누가 막았는지는 말하지 않는다). AI 를 부르지 않는다.
 * [신고](lib/reports/surfaces.ts 의 friend-invite) — 까닭을 골라 신고하거나 신고 없이 막는다. 어느 쪽이든 보낸 사람이 막히고 이름은 화면에서 사라진다.
 */
type Seen = { name: string; state: LinkState | null };

export default function AddFriend({ invite }: { invite: string }) {
  const [seen, setSeen] = useState<Seen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  /** 신고 · 막기를 마쳤다 — 보낸 사람 이름을 더 보이지 않는다 */
  const [closed, setClosed] = useState<string | null>(null);
  const blockOnly = async () => {
    try {
      const response = await fetch("/api/people/friends", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "block-invite", invite }), cache: "no-store" });
      if (!response.ok) return false;
      setClosed(FRIENDS_TEXT.blockLine); return true;
    } catch { return false; }
  };

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const response = await fetch(`/api/people/friends?invite=${encodeURIComponent(invite)}`, { cache: "no-store" });
        const body = await response.json().catch(() => null) as (Seen & { error?: { code?: string } }) | null;
        if (!live) return;
        if (response.ok && body && typeof body.name === "string") setSeen({ name: body.name, state: body.state ?? null });
        else setError(friendsError(body?.error?.code));
      } catch { if (live) setError(friendsError(null)); }
    })();
    return () => { live = false; };
  }, [invite]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !seen || !name.trim()) return;
    setBusy(true);
    try {
      const response = await fetch("/api/people/friends", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "request", invite, name }), cache: "no-store" });
      const body = await response.json().catch(() => null) as { state?: LinkState; error?: { code?: string } } | null;
      if (response.ok && body?.state) { setSeen({ ...seen, state: body.state }); setError(null); }
      else setError(friendsError(body?.error?.code));
    } catch { setError(friendsError(null)); }
    setBusy(false);
  };

  const state = seen?.state ?? null;
  return <TalkSideScreen title={FRIENDS_TEXT.addTitle} current="people" tone="white" side={16}>
    <div className={styles.screen} data-friend-add="" aria-busy={!seen && !error}>
      <TalkSideTitle look="page" row>{FRIENDS_TEXT.addTitle}</TalkSideTitle>
      {!seen && error ? <EmptyState heading="p" role="alert" title={error} actions={<Link href="/plan/people" className={styles.emptyButton} data-friend-add-back="">{FRIENDS_TEXT.addBack}</Link>} data-friend-add-error="" /> : <section className={`${styles.card} ${f.addCard}`}>
        {closed && <p className={f.sheetLine} data-friend-add-closed="">{closed}</p>}
        {seen && !closed && reporting && <ReportForm surface="friend-invite" target="invite" refValue={invite} onDone={() => setClosed(REPORT_TEXT.done)} onBlockOnly={blockOnly} onBack={() => setReporting(false)} />}
        {seen && !closed && !reporting && <>
          <span className={f.bigFace} aria-hidden="true">{seen.name.slice(0, 1)}</span>
          <h2 className={f.addName} data-friend-add-name="">{seen.name}</h2>
          {state === "friends" && <p className={f.sheetLine} data-friend-add-state="friends">{FRIENDS_TEXT.addFriends}</p>}
          {state === "sent" && <p className={f.sheetLine} data-friend-add-state="sent">{FRIENDS_TEXT.addSent}</p>}
          {state !== "friends" && state !== "sent" && <form className={styles.form} onSubmit={submit} data-friend-add-form="">
            <p className={f.sheetLine}>{FRIENDS_TEXT.addLine(seen.name)}</p>
            <input name="name" className={styles.field} value={name} onChange={(event) => setName(event.target.value)} maxLength={FRIEND_LIMITS.nameMax}
              placeholder={FRIENDS_TEXT.addName} aria-label={FRIENDS_TEXT.addName} autoComplete="nickname" />
            <button type="submit" className={styles.submit} disabled={busy || !name.trim()} data-friend-add-send="">{FRIENDS_TEXT.addSend}</button>
          </form>}
          {state !== "friends" && <button type="button" className={f.plain} onClick={() => setReporting(true)} data-report-entry="friend-invite">{REPORT_TEXT.open}</button>}
        </>}
        {error && <p className={f.error} role="alert" data-friend-add-error="">{error}</p>}
        <Link href="/plan/people" className={f.back} data-friend-add-back="">{FRIENDS_TEXT.addBack}</Link>
      </section>}
    </div>
  </TalkSideScreen>;
}
