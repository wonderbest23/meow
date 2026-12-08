"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChevronUp, Link2 } from "lucide-react";
import { TalkSheet } from "../../../components/talk-sheet";
import { FRIEND_LIMITS, FRIENDS_TEXT, friendsError, type FriendView } from "../../../lib/people/friends-config";
import { PERSON_LEVELS } from "../../../lib/people/store";
import { REPORT_TEXT } from "../../../lib/reports/report-config";
import { ReportForm } from "./ReportForm";
import styles from "./people.module.css";
import f from "./friends.module.css";

/*
 * 사람 탭 · 친구 칸(계정끼리) — 받은 요청(수락 · 거절) · 친구(누르면 공개 범위 4단계 · 말하지 말 것 · 친구 끊기 · 막기) · 보낸 요청(취소) · 막은 사람(풀기) · 초대 링크.
 * 신고(lib/reports/surfaces.ts 의 friend-request · friend): 받은 요청 · 보낸 요청 줄의 [신고] → 신고 시트, 친구 시트의 [신고] → 같은 시트 안 신고 칸. 신고하면 막힌다.
 * 서버가 판단한다(lib/people/friends.ts · /api/people/friends). 화면은 상대 계정 값을 모르고 줄 번호(link)만 쓴다. AI 를 부르지 않는다.
 * 스위치(PEOPLE_FRIENDS_ENABLED · 운영자만)가 꺼져 있으면 FriendsSlot 은 아무것도 그리지 않고 요청도 보내지 않는다.
 * 규칙 시험: scripts/people-friends.test.ts · 화면 규칙 scripts/ui-rules.d/people-friends.mjs
 */
export function FriendsSlot({ on }: { on: boolean }) {
  return on ? <FriendsSection /> : null;
}

type ApiError = { error?: { code?: string } };
const levelName = (level: number) => PERSON_LEVELS[Math.min(4, Math.max(1, level)) - 1].name;

async function call<T>(init?: { op: string; [key: string]: unknown }): Promise<{ ok: true; body: T } | { ok: false; message: string }> {
  try {
    const response = await fetch("/api/people/friends", init
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(init), cache: "no-store" }
      : { cache: "no-store" });
    const body = await response.json().catch(() => null) as (T & ApiError) | null;
    if (!response.ok || !body) return { ok: false, message: friendsError(body?.error?.code) };
    return { ok: true, body };
  } catch { return { ok: false, message: friendsError(null) }; }
}

function FriendsSection() {
  const [rows, setRows] = useState<FriendView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openLink, setOpenLink] = useState<string | null>(null);
  const [blocking, setBlocking] = useState(false);
  const [reporting, setReporting] = useState(false);
  /** 받은 요청 · 보낸 요청 줄에서 연 신고 시트의 줄 번호 · 면 이름(lib/reports/surfaces.ts) */
  const [reportLink, setReportLink] = useState<{ link: string; surface: "friend-request" | "friend" } | null>(null);
  const [showBlocked, setShowBlocked] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [invite, setInvite] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [brief, setBrief] = useState("");
  const [briefSaved, setBriefSaved] = useState(false);

  const load = useCallback(async () => {
    const result = await call<{ friends: FriendView[] }>();
    if (result.ok) { setRows(result.body.friends); setError(null); } else { setRows((value) => value ?? []); setError(result.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (link: string, action: string, extra: Record<string, unknown> = {}) => {
    if (busy) return false;
    setBusy(true);
    const result = await call<{ state: string | null }>({ op: "act", action, link, ...extra });
    if (!result.ok) setError(result.message);
    await load();
    setBusy(false);
    return result.ok;
  };

  const makeLink = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !inviteName.trim()) return;
    setBusy(true);
    const result = await call<{ href: string }>({ op: "invite", name: inviteName });
    setBusy(false);
    if (!result.ok) { setError(result.message); return; }
    setError(null); setCopied(false);
    setInvite(`${window.location.origin}${result.body.href}`);
  };
  const copy = async () => {
    if (!invite) return;
    try { await navigator.clipboard.writeText(invite); setCopied(true); }
    catch { (document.querySelector("[data-friends-invite-link]") as HTMLInputElement | null)?.select(); }
  };
  const closeInvite = () => { setInviting(false); setInvite(null); setCopied(false); };
  const closeFriend = () => { setOpenLink(null); setBlocking(false); setReporting(false); setBriefSaved(false); };
  const reported = () => { closeFriend(); setReportLink(null); setError(null); void load(); };
  const openFriend = (row: FriendView) => { setOpenLink(row.link); setBrief(row.brief); setBriefSaved(false); };
  const saveBrief = async (event: FormEvent) => {
    event.preventDefault();
    if (!openLink) return;
    setBriefSaved(false);
    if (await act(openLink, "brief", { brief })) setBriefSaved(true);
  };

  const list = rows ?? [];
  const received = list.filter((row) => row.state === "received");
  const friends = list.filter((row) => row.state === "friends");
  const sent = list.filter((row) => row.state === "sent");
  const blocked = list.filter((row) => row.state === "blocked");
  const opened = friends.find((row) => row.link === openLink) ?? null;
  const face = (row: FriendView) => <span className={styles.face} aria-hidden="true">{row.name.slice(0, 1)}</span>;
  const who = (row: FriendView, sub?: string) => <span className={f.who}><span className={styles.name} data-friend-name="">{row.name}</span>{sub && <span className={f.sub}>{sub}</span>}</span>;

  return <>
  <section className={styles.card} data-friends="" aria-label={FRIENDS_TEXT.section} aria-busy={rows === null || busy}>
    <div className={f.head}>
      <h2 className={f.title}><span>{FRIENDS_TEXT.section}</span><span className={styles.count} data-friends-count="">{friends.length}</span></h2>
      <button type="button" className={f.invite} aria-label={FRIENDS_TEXT.invite} onClick={() => setInviting(true)} data-friends-invite=""><Link2 aria-hidden="true" /></button>
    </div>
    {error && <p className={f.error} role="alert" data-friends-error="">{error}</p>}
    {received.map((row) => <div key={row.link} className={styles.row} data-friend="received" data-friend-link={row.link}>
      {face(row)}{who(row, FRIENDS_TEXT.received)}
      <span className={f.acts}>
        <button type="button" className={f.pill} data-strong="" disabled={busy} onClick={() => void act(row.link, "accept")} data-friend-accept="">{FRIENDS_TEXT.accept}</button>
        <button type="button" className={f.pill} disabled={busy} onClick={() => void act(row.link, "decline")} data-friend-decline="">{FRIENDS_TEXT.decline}</button>
        <button type="button" className={f.pill} disabled={busy} onClick={() => setReportLink({ link: row.link, surface: "friend-request" })} data-report-entry="friend-request">{REPORT_TEXT.open}</button>
      </span>
    </div>)}
    {friends.map((row) => <button key={row.link} type="button" className={styles.row} onClick={() => openFriend(row)} data-friend="friends" data-friend-link={row.link}>
      {face(row)}{who(row, levelName(row.level))}
    </button>)}
    {sent.map((row) => <div key={row.link} className={styles.row} data-friend="sent" data-friend-link={row.link}>
      {face(row)}{who(row, FRIENDS_TEXT.waiting)}
      <span className={f.acts}><button type="button" className={f.pill} disabled={busy} onClick={() => void act(row.link, "cancel")} data-friend-cancel="">{FRIENDS_TEXT.cancel}</button>
        <button type="button" className={f.pill} disabled={busy} onClick={() => setReportLink({ link: row.link, surface: "friend" })} data-report-entry="friend">{REPORT_TEXT.open}</button></span>
    </div>)}
    {rows !== null && !received.length && !friends.length && !sent.length && <p className={f.note} data-friends-empty="">{FRIENDS_TEXT.empty}</p>}
    {blocked.length > 0 && <>
      <button type="button" className={f.subHead} aria-expanded={showBlocked} onClick={() => setShowBlocked((value) => !value)} data-friends-blocked-fold="">
        <span>{FRIENDS_TEXT.blockedList}</span><span>{blocked.length}</span><ChevronUp aria-hidden="true" />
      </button>
      {showBlocked && blocked.map((row) => <div key={row.link} className={styles.row} data-friend="blocked" data-friend-link={row.link}>
        {face(row)}{who(row)}
        <span className={f.acts}><button type="button" className={f.pill} disabled={busy} onClick={() => void act(row.link, "unblock")} data-friend-unblock="">{FRIENDS_TEXT.unblock}</button></span>
      </div>)}
    </>}
  </section>

    <TalkSheet name="friend" title={opened?.name ?? FRIENDS_TEXT.section} open={opened !== null} onClose={closeFriend}>
      {opened && !blocking && !reporting && <div className={styles.form}>
        <p className={f.sheetLine}>{FRIENDS_TEXT.levelLine}</p>
        <div className={f.levels} role="radiogroup" aria-label={FRIENDS_TEXT.level}>
          {PERSON_LEVELS.map((step) => <button key={step.level} type="button" role="radio" aria-checked={opened.level === step.level} className={f.level} disabled={busy}
            onClick={() => { if (opened.level !== step.level) void act(opened.link, "level", { level: step.level }); }} data-friend-level={step.level}>
            <strong>{step.name}</strong><span>{step.line}</span>
          </button>)}
        </div>
        <form className={f.briefForm} onSubmit={saveBrief} data-friend-brief-form="">
          <label className={f.briefLabel} htmlFor="friend-brief">{FRIENDS_TEXT.brief}</label>
          <textarea id="friend-brief" name="brief" className={f.brief} value={brief} maxLength={FRIEND_LIMITS.briefMax} rows={2}
            onChange={(event) => { setBrief(event.target.value); setBriefSaved(false); }} placeholder={FRIENDS_TEXT.briefHint} />
          <button type="submit" className={f.pill} data-strong="" disabled={busy || brief.trim() === opened.brief} data-friend-brief-save="">{briefSaved ? FRIENDS_TEXT.briefSaved : FRIENDS_TEXT.briefSave}</button>
        </form>
        <div className={f.sheetActs}>
          <button type="button" className={f.plain} disabled={busy} onClick={async () => { if (await act(opened.link, "remove")) closeFriend(); }} data-friend-remove="">{FRIENDS_TEXT.remove}</button>
          <button type="button" className={f.danger} disabled={busy} onClick={() => setBlocking(true)} data-friend-block="" data-block-entry="friend">{FRIENDS_TEXT.block}</button>
          <button type="button" className={f.plain} disabled={busy} onClick={() => setReporting(true)} data-report-entry="friend">{REPORT_TEXT.open}</button>
        </div>
      </div>}
      {opened && blocking && <div className={styles.form}>
        <p className={f.sheetLine}>{FRIENDS_TEXT.blockLine}</p>
        <div className={f.sheetActs}>
          <button type="button" className={f.danger} disabled={busy} onClick={async () => { if (await act(opened.link, "block")) closeFriend(); }} data-friend-block-confirm="">{FRIENDS_TEXT.blockConfirm}</button>
          <button type="button" className={f.plain} disabled={busy} onClick={() => setBlocking(false)}>{FRIENDS_TEXT.back}</button>
        </div>
      </div>}
      {opened && reporting && <ReportForm surface="friend" target="friend" refValue={opened.link} onDone={reported}
        onBlockOnly={async () => { const ok = await act(opened.link, "block"); if (ok) closeFriend(); return ok; }} onBack={() => setReporting(false)} />}
    </TalkSheet>

    <TalkSheet name="report" title={REPORT_TEXT.title} open={reportLink !== null} onClose={() => setReportLink(null)}>
      {reportLink && <ReportForm surface={reportLink.surface} target="friend" refValue={reportLink.link} onDone={reported}
        onBlockOnly={async () => { const ok = await act(reportLink.link, "block"); if (ok) setReportLink(null); return ok; }} onBack={() => setReportLink(null)} />}
    </TalkSheet>

    <TalkSheet name="friends-invite" title={FRIENDS_TEXT.inviteTitle} open={inviting} onClose={closeInvite}>
      {!invite && <form className={styles.form} onSubmit={makeLink} data-friends-invite-form="">
        <p className={f.sheetLine}>{FRIENDS_TEXT.inviteLine}</p>
        <input name="name" className={styles.field} value={inviteName} onChange={(event) => setInviteName(event.target.value)} maxLength={FRIEND_LIMITS.nameMax}
          placeholder={FRIENDS_TEXT.inviteName} aria-label={FRIENDS_TEXT.inviteName} autoComplete="nickname" />
        <button type="submit" className={styles.submit} disabled={busy || !inviteName.trim()}>{FRIENDS_TEXT.inviteMake}</button>
      </form>}
      {invite && <div className={styles.form}>
        <input className={styles.field} value={invite} readOnly aria-label={FRIENDS_TEXT.invite} onFocus={(event) => event.currentTarget.select()} data-friends-invite-link="" />
        <p className={f.sheetLine}>{FRIENDS_TEXT.inviteExpires}</p>
        <button type="button" className={styles.submit} onClick={() => void copy()} data-friends-invite-copy="">{copied ? FRIENDS_TEXT.inviteCopied : FRIENDS_TEXT.inviteCopy}</button>
      </div>}
    </TalkSheet>
  </>;
}
