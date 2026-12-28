"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AppButton } from "../../../../components/app-button";
import { leavePhoneFrame } from "../../../../lib/client/phone-frame";
import { cancelInstagram, disconnectInstagramHere, IG_STATE_KEYS, igErrorKey, igSendStage, igSendView, INSTAGRAM_APPS_HREF, INSTAGRAM_CONNECT_HREF, readInstagram, readInstagramPost, sendInstagram, type IgPostView, type IgView } from "../../../../lib/channel/instagram-view";
import { slotLabel } from "../../../../lib/channel/posts";
import type { translator } from "../../../../lib/i18n";
import { Fold } from "./Fold";
import styles from "./channel.module.css";

/*
 * 내 채널의 인스타그램 칸 — 연결 · 보낸 글 목록(InstagramBox) · 지금 올리기 · 예약(InstagramSend).
 * 스위치가 꺼져 있으면(길이 404) 이 칸은 없고 화면은 예전 그대로다(사진 저장 · 글 복사 — Channel.tsx 가 channel.notYet 을 보인다).
 * 글의 상태는 서버가 준 것을 표(IG_STATE_KEYS)로만 글로 바꾼다 — 화면이 제 손으로 '올렸다'고 말하지 않는다(규칙 시험 scripts/instagram-publish.test.ts 6).
 */
type Say = ReturnType<typeof translator>;
/** undefined = 읽는 중 · null = 꺼짐(또는 읽지 못함) */
export type Ig = IgView | null | undefined;
const SOON_MS = 2 * 60 * 1000;

export function useInstagram(): { ig: Ig; reload: () => Promise<void> } {
  const [ig, setIg] = useState<Ig>(undefined);
  const reload = useCallback(async () => { setIg(await readInstagram()); }, []);
  useEffect(() => { void reload(); }, [reload]);
  // 올리는 중인 글이 있으면 끝날 때까지 가끔 다시 읽는다(5분 예약 실행이 잇는다)
  const sending = !!ig && ig.posts.some((post) => post.state === "sending");
  useEffect(() => {
    if (!sending) return;
    const timer = window.setInterval(() => void reload(), 20_000);
    return () => window.clearInterval(timer);
  }, [sending, reload]);
  return { ig, reload };
}
/** 연결하러 가기 — 브라우저 제어 길은 앱 안의 앱 연결 화면으로, 공식 API 길은 인스타그램 허락 화면으로(전화 틀 밖) */
const connectVia = (ig: IgView) => () => { if (ig.via === "browser") window.location.assign(INSTAGRAM_APPS_HREF); else leavePhoneFrame(INSTAGRAM_CONNECT_HREF); };
const nameOf = (ig: IgView) => ig.account?.username ?? "Instagram";

function PostLine({ say, post, onCancel }: { say: Say; post: IgPostView; onCancel?: () => void }) {
  return <div className={styles.igPost} data-ig-post={post.state}>
    <span className={styles.rowTop}><span className={styles.kind} data-ig-state="">{say(IG_STATE_KEYS[post.state])}</span><b className={styles.rowTitle}>{post.line || say("channel.ig.untitled")}</b></span>
    <span className={styles.rowLine}>{post.state === "failed" || post.state === "unsure" ? say(igErrorKey(post.error)) : say("channel.ig.row", { when: slotLabel(post.at), count: post.photos })}</span>
    {post.link ? <a className={styles.igLink} href={post.link} target="_blank" rel="noreferrer">{say("channel.ig.view")}</a> : null}
    {post.state === "scheduled" && onCancel ? <AppButton variant="text" onClick={onCancel} data-ig-cancel="">{say("channel.ig.cancel")}</AppButton> : null}
  </div>;
}

/** 목록 화면 — 연결 줄(지금 연결할 수 있을 때만) + 인스타그램에 보낸 글 */
export function InstagramBox({ say, ig, reload }: { say: Say; ig: IgView; reload: () => Promise<void> }) {
  const [said, setSaid] = useState(""), [sure, setSure] = useState(false), [busy, setBusy] = useState(false);
  // 인스타그램에서 돌아온 길(?ig=connected · 실패 이름) — 한 번 말하고 주소에서 지운다
  useEffect(() => {
    const url = new URL(window.location.href), back = url.searchParams.get("ig");
    if (!back) return;
    setSaid(back === "connected" ? say("channel.ig.connected.done") : say(igErrorKey(back)));
    url.searchParams.delete("ig");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function disconnect() {
    if (!sure) { setSure(true); return; }
    setBusy(true);
    const ok = await disconnectInstagramHere();
    await reload();
    setBusy(false); setSure(false); setSaid(ok ? say("channel.ig.disconnected") : say("channel.ig.err.failed"));
  }
  async function cancel(id: string) {
    const done = await cancelInstagram(id);
    await reload();
    setSaid(done.ok ? say("channel.ig.canceled") : say(igErrorKey(done.code)));
  }
  // 지금 연결할 수 없고(앱 · 서비스 연결 화면도 '준비 중') 보여 줄 글도 없으면 칸을 그리지 않는다 — 안 되는 연결을 권하지 않는다
  const offer = !ig.account && ig.ready;
  if (!ig.account && !offer && !ig.posts.length && !said) return null;
  return <section className={styles.ig} data-ig-box={ig.account ? "connected" : "open"}>
    {ig.account ? <div className={styles.igHead}>
      <b className={styles.igName} data-ig-name="">{ig.via === "browser" ? say("channel.ig.b.connected") : say("channel.ig.connected", { name: nameOf(ig) })}</b>
      {ig.account.reconnect ? <AppButton variant="secondary" onClick={connectVia(ig)} data-ig-reconnect="">{say("channel.ig.reconnect")}</AppButton>
        : ig.via === "browser" ? <AppButton variant="text" onClick={connectVia(ig)} data-ig-manage="">{say("channel.ig.manage")}</AppButton>
          : <AppButton variant="text" onClick={() => void disconnect()} loading={busy} data-ig-disconnect="">{say(sure ? "channel.ig.disconnect.sure" : "channel.ig.disconnect")}</AppButton>}
    </div> : offer ? <div className={styles.igHead}>
      <b className={styles.igName}>{say("channel.ig.connect.title")}</b>
      <AppButton variant="secondary" onClick={connectVia(ig)} data-ig-connect="">{say("channel.ig.connect")}</AppButton>
    </div> : null}
    {ig.account?.reconnect ? <p className={styles.note}>{say("channel.ig.err.reconnect")}</p> : null}
    {offer ? <p className={styles.note}>{say(ig.via === "browser" ? "channel.ig.b.connect.line" : "channel.ig.connect.line")}</p> : null}
    <p className={styles.said} role="status" data-ig-said="">{said}</p>
    {ig.posts.length ? <div className={styles.igPosts} data-ig-posts="">
      <p className={styles.fieldLabel}>{say("channel.ig.sent.title")}</p>
      {ig.posts.map((post) => <PostLine key={post.id} say={say} post={post} onCancel={() => void cancel(post.id)} />)}
    </div> : null}
  </section>;
}

/**
 * 글과 올릴 날 화면 — 연결돼 있으면 큰 [지금 올리기] 하나(이 화면의 주 단추). 예약은 그 아래 접힌 줄 [날짜 정해 예약] 안에: 올릴 날 칸(when) + [이 날에 예약].
 * 이미 보낸 글이면 단추 대신 그 글의 상태
 */
export function InstagramSend({ say, ig, reload, caption, at, photos, sentId, onSent, when }: {
  say: Say; ig: IgView; reload: () => Promise<void>; caption: string; at: number; photos: () => Promise<Blob[]>; sentId: string | undefined; onSent: (id: string | undefined) => void; /** 올릴 날을 고치는 칸 — 예약 줄을 펼치면 보인다 */ when: ReactNode;
}) {
  const [busy, setBusy] = useState<"" | "now" | "later">(""), [sure, setSure] = useState(false), [said, setSaid] = useState(""), [later, setLater] = useState(false);
  // 내가 보낸 그 글 — 목록(최근 20줄)에 없으면 서버에 그 번호 하나를 묻는다. 있는지 모르는 동안(읽는 중 · 못 읽음)에는 다시 보내기 단추를 내지 않는다(두 번 올라가지 않게)
  const listed = sentId ? ig.posts.find((post) => post.id === sentId) : undefined;
  const [asked, setAsked] = useState<{ id: string; ig: IgView; post: IgPostView | null | undefined } | null>(null);
  useEffect(() => {
    if (!sentId || listed) return;
    let live = true;
    void readInstagramPost(sentId).then((post) => { if (live) setAsked({ id: sentId, ig, post }); });
    return () => { live = false; };
  }, [sentId, listed, ig]);
  // 목록을 다시 읽으면(ig 가 새것) 앞서 받은 답은 버린다 — 다시 묻는 동안은 모르는 것이다
  const one = sentId && asked?.id === sentId && asked.ig === ig ? asked.post : undefined;
  const { sent, failed, unknown } = igSendView(sentId, listed, one), found = sent ?? failed;
  // 칸의 모양은 igSendStage 한 곳에서 — 브라우저 제어 길은 로그인이 먼저가 아니다(올리기 단추는 늘 있고, 로그인이 없으면 누른 그때 로그인 화면으로)
  const stage = igSendStage(ig), loginFirst = stage === "login";
  if (stage === "open") return <section className={styles.ig} data-ig-send="open">
    <p className={styles.note}>{say(ig.ready ? (ig.via === "browser" ? "channel.ig.b.connect.line" : "channel.ig.connect.line") : "channel.ig.err.notReady")}</p>
    {ig.ready ? <AppButton variant="secondary" size="large" onClick={connectVia(ig)} data-ig-connect="">{say("channel.ig.connect")}</AppButton> : null}
  </section>;
  if (stage === "reconnect") return <section className={styles.ig} data-ig-send="reconnect">
    <p className={styles.note}>{say("channel.ig.err.reconnect")}</p>
    <AppButton variant="secondary" size="large" onClick={connectVia(ig)} data-ig-reconnect="">{say("channel.ig.reconnect")}</AppButton>
  </section>;

  async function send(mode: "now" | "later") {
    if (loginFirst) { connectVia(ig)(); return; }
    if (mode === "now" && !sure) { setSure(true); return; }
    setBusy(mode); setSaid(""); setSure(false);
    try {
      const files = await photos();
      if (!files.length) { setSaid(say("channel.save.none")); return; }
      // 글 번호를 먼저 정해 이 기기에 적어 둔다 — 답을 못 받아도 같은 번호로만 다시 묻고, 서버는 그 번호를 한 번만 받는다. 서버에 없다고 확인된 번호는 그대로 다시 쓴다(늦게 닿은 앞 요청과 겹쳐도 하나)
      const id = sentId && !found ? sentId : crypto.randomUUID();
      onSent(id);
      const done = await sendInstagram({ id, caption, when: mode === "later" ? at : null, photos: files });
      if (done.ok && done.post.id !== id) onSent(done.post.id);
      if (!done.ok && !done.unknown) { onSent(undefined); setSaid(say(igErrorKey(done.code))); }
      else if (!done.ok) setSaid(say("channel.ig.checking"));
      await reload();
    } catch { setSaid(say("channel.ig.checking")); }
    finally { setBusy(""); }
  }
  async function cancel(id: string) {
    const done = await cancelInstagram(id);
    if (done.ok) onSent(undefined);
    await reload();
    setSaid(done.ok ? say("channel.ig.canceled") : say(igErrorKey(done.code)));
  }
  return <section className={sent ? styles.ig : styles.send} data-ig-send={sent ? sent.state : loginFirst ? "login" : "ready"}>
    {sent ? <PostLine say={say} post={sent} onCancel={() => void cancel(sent.id)} /> : unknown && !busy ? <p className={styles.note} data-ig-checking="">{say("channel.ig.checking")}</p> : <>
      {failed ? <p className={styles.note} data-ig-failed="">{say(igErrorKey(failed.error))}</p> : null}
      <AppButton variant="primary" size="large" className={styles.wide} onClick={() => void send("now")} loading={busy === "now"} disabled={busy === "later"} data-ig-now="">{say(sure ? "channel.ig.send.now.sure" : "channel.ig.send.now")}</AppButton>
      <p className={styles.note}>{busy ? say("channel.ig.sending") : loginFirst ? say("channel.ig.b.login.line") : (ig.via === "browser" ? say("channel.ig.b.send.line", { when: slotLabel(at) }) : say("channel.ig.send.line", { name: nameOf(ig), when: slotLabel(at) }))}</p>
      <Fold name="later" label={say("channel.ig.later.open")} line={slotLabel(at)} open={later} onToggle={() => setLater(!later)}>
        {when}
        <AppButton variant="secondary" size="large" className={styles.wide} onClick={() => void send("later")} loading={busy === "later"} disabled={busy === "now" || (!loginFirst && at <= Date.now() + SOON_MS)} data-ig-later="">{say("channel.ig.send.later")}</AppButton>
      </Fold>
    </>}
    <p className={styles.said} role="status" data-ig-said="">{said}</p>
  </section>;
}
