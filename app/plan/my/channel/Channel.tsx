"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Images } from "lucide-react";
import { AppButton } from "../../../../components/app-button";
import { TextArea, TextField } from "../../../../components/app-field";
import { deletePhoto, getPhoto } from "../../../../lib/channel/photo-db";
import { cleanPlaces, POST_PLACES } from "../../../../lib/channel/places";
import { CAPTION_MAX, CHANNEL_HREF, cleanTags, FOOTER_MAX, kindLabel, newPost, photoFileLabel, POST_KINDS, postCaption, postHref, readFooter, readPosts, removePost, saveFooter, savePost, slotInputValue, slotLabel, TAG_MAX, type ChannelPost, type PostKindId } from "../../../../lib/channel/posts";
import { exportPhoto, openPhoto } from "../../../../lib/channel/render";
import { translator } from "../../../../lib/i18n";
import { useLocale } from "../../../../lib/i18n/client";
import { nativePlatform } from "../../../../lib/native-app";
import { saveFile } from "../../../../lib/save-file";
import { EmptyState } from "../../BusinessEmptyState";
import { InstagramBox, InstagramSend, useInstagram, type Ig } from "./Instagram";
import { Fold } from "./Fold";
import { Inbox } from "./Inbox";
import { PhotoEdit } from "./PhotoEdit";
import { igCanSendHere } from "../../../../lib/channel/instagram-view";
import { PlacePick } from "./Places";
import styles from "./channel.module.css";

/*
 * 내 채널 — 올릴 글 목록 → 사진 고치기 → 글과 올릴 날. 글은 이 기기에만 저장한다(lib/channel/posts.ts).
 * 인스타그램에 대신 올리는 연결(./Instagram.tsx · 스위치 INSTAGRAM_PUBLISH_ENABLED)이 꺼져 있으면 끝은 '사진 저장 · 글 복사'이고, 준비 중이라고 말한다.
 * 켜져 있으면 연결 · 지금 올리기 · 날짜 정해 두기가 더해진다 — 글의 상태는 서버가 준 대로만 말한다(규칙 시험 scripts/rule-my-channel.test.ts · scripts/instagram-publish.test.ts).
 * 보이는 글은 번역 표(lib/i18n/messages — channel.*)에서 읽는다.
 * 화면마다 한 가지만 크게(2026-12-19 사장님 "너무 어렵잖아"): 목록은 글 · [새 글 만들기]가 먼저(인스타그램 연결 칸은 그 아래 — 로그인은 올릴 때 묻는다),
 * 글 화면은 본문 → 해시태그 → 올릴 곳 한 줄 → [지금 올리기]. 올라갈 글 미리 보기 · 날짜 정해 예약은 접어 둔다. 주 단추는 화면에 하나(규칙 시험 scripts/rule-channel-places.test.ts 8).
 */
const newId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
type Say = ReturnType<typeof translator>;

export function Channel({ postId, step }: { postId: string; step: "list" | "photo" | "text" }) {
  const router = useRouter(), say = translator(useLocale());
  const [posts, setPosts] = useState<ChannelPost[] | null>(null);
  const [footer, setFooter] = useState("");
  const latest = useRef<ChannelPost[]>([]);
  const { ig, reload } = useInstagram();
  useEffect(() => { const read = readPosts(window.localStorage); latest.current = read; setPosts(read); setFooter(readFooter(window.localStorage)); }, []);

  const change = useCallback((update: (post: ChannelPost) => ChannelPost) => {
    const before = latest.current.find((post) => post.id === postId);
    if (!before) return;
    const after = update(before);
    if (after === before) return;
    latest.current = latest.current.map((post) => (post.id === postId ? after : post));
    savePost(window.localStorage, after);
    setPosts(latest.current);
  }, [postId]);

  if (posts === null) return <div className={styles.wait} aria-hidden="true" />;
  if (step === "list") return <List say={say} ig={ig} reload={reload} posts={posts} footer={footer} onFooter={(text) => { setFooter(text); saveFooter(window.localStorage, text); }}
    onNew={(kind) => router.push(postHref(newPost(window.localStorage, kind, Date.now(), newId()).id))} />;
  const post = posts.find((item) => item.id === postId);
  if (!post) return <EmptyState icon={Images} title={say("channel.missing.title")} description={say("channel.missing.line")} actions={<AppButton href={CHANNEL_HREF} variant="primary">{say("channel.missing.back")}</AppButton>} />;
  if (step === "photo") return <PhotoEdit post={post} change={change} />;
  return <TextStep say={say} ig={ig} reload={reload} post={post} footer={footer} change={change} onGone={() => {
    const gone = removePost(window.localStorage, post.id);
    for (const photo of gone?.photos ?? []) void deletePhoto(photo.id);
    router.replace(CHANNEL_HREF);
  }} />;
}

function List({ say, ig, reload, posts, footer, onFooter, onNew }: { say: Say; ig: Ig; reload: () => Promise<void>; posts: ChannelPost[]; footer: string; onFooter: (text: string) => void; onNew: (kind: PostKindId) => void }) {
  const [picking, setPicking] = useState(false);
  const [tab, setTab] = useState<"post" | "inbox">("post");
  const tabs = <div className={`${styles.tabs} ${styles.tabs2}`} role="tablist" aria-label={say("channel.tab.label")} data-channel-tabs="">
    {(["post", "inbox"] as const).map((id) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={styles.tab} onClick={() => setTab(id)} data-channel-tab={id}>{say(id === "post" ? "channel.tab.post" : "channel.tab.inbox")}</button>)}
  </div>;
  if (tab === "inbox") return <div className={styles.list} data-channel-step="list">{tabs}<Inbox say={say} /></div>;
  return <div className={styles.list} data-channel-step="list">
    {tabs}
    {posts.length === 0 ? <EmptyState icon={Images} title={say("channel.empty.title")} description={say("channel.empty.line")} />
      : <ul className={styles.rows} data-channel-rows="">
        {posts.map((post) => <li key={post.id}>
          <Link href={postHref(post.id)} className={styles.row} data-channel-row="">
            {/* 이 기기에서 만든 작은 사진(data:) — 서버 사진이 아니라 next/image 를 쓰지 않는다 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {post.thumb ? <img src={post.thumb} alt="" className={styles.thumb} /> : <span className={styles.thumb} aria-hidden="true" />}
            <span className={styles.rowText}>
              <span className={styles.rowTop}><span className={styles.kind}>{kindLabel(post.kind)}</span><b className={styles.rowTitle}>{post.title || say("channel.untitled")}</b></span>
              <span className={styles.rowLine}>{say("channel.row.line", { when: slotLabel(post.at), count: post.photos.length })}</span>
            </span>
            <ChevronRight className={styles.chev} size={18} aria-hidden="true" />
          </Link>
        </li>)}
      </ul>}

    {picking ? <div className={styles.kinds} data-channel-kinds="">
      <p className={styles.kindsLabel}>{say("channel.kinds.ask")}</p>
      <div className={styles.chips} role="group" aria-label={say("channel.kinds.label")}>
        {POST_KINDS.map((kind) => <button key={kind.id} type="button" className={styles.chip} onClick={() => onNew(kind.id)}>{kind.label}</button>)}
      </div>
    </div> : <AppButton variant="primary" size="large" className={styles.wide} onClick={() => setPicking(true)} data-channel-new="">{say("channel.new")}</AppButton>}

    {ig ? <InstagramBox say={say} ig={ig} reload={reload} /> : ig === null ? <p className={styles.note} data-channel-note="">{say("channel.notYet")}</p> : null}

    <label className={styles.field}>
      <span className={styles.fieldLabel}>{say("channel.footer.label")}</span>
      <TextArea rows={3} maxLength={FOOTER_MAX} value={footer} placeholder={say("channel.footer.hint")} onChange={(event) => onFooter(event.target.value)} data-channel-footer="" />
      <span className={styles.fieldNote}>{say("channel.footer.note")}</span>
    </label>
  </div>;
}

function TextStep({ say, ig, reload, post, footer, change, onGone }: { say: Say; ig: Ig; reload: () => Promise<void>; post: ChannelPost; footer: string; change: (update: (post: ChannelPost) => ChannelPost) => void; onGone: () => void }) {
  const [tagText, setTagText] = useState(post.tags.map((tag) => `#${tag}`).join(" "));
  const [said, setSaid] = useState("");
  const [saving, setSaving] = useState(false);
  const [sure, setSure] = useState(false);
  const [showCaption, setShowCaption] = useState(false);
  const caption = postCaption(post, footer), kind = POST_KINDS.find((item) => item.id === post.kind);
  // 올리기 단추가 이 화면에 있는가 — 있으면 그것이 주 단추이고, 사진 저장 · 글 복사는 직접 올리는 곳을 위한 둘째 단추다
  const canSend = igCanSendHere(ig);
  const picked = cleanPlaces(post.places), hand = POST_PLACES.filter((place) => picked.includes(place.id) && !(place.ready.post && canSend)).length;

  /** 올릴 사진 — 화면에 보이는 그대로(자르기 · 필터 · 조정 · 제목 글자)를 JPEG 로 */
  async function makeFiles(): Promise<File[]> {
    const files: File[] = [];
    for (const [order, photo] of post.photos.entries()) {
      const blob = await getPhoto(photo.id), source = blob ? await openPhoto(blob) : null;
      if (!source) continue;
      try {
        const made = await exportPhoto(source, photo, { ratio: post.ratio, title: post.onPhoto && order === 0 ? post.title : "", place: post.place });
        if (made) files.push(new File([made], photoFileLabel(order), { type: "image/jpeg" }));
      } finally { source.close(); }
    }
    return files;
  }
  async function savePhotos() {
    setSaving(true); setSaid("");
    try {
      const files = await makeFiles();
      if (!files.length) { setSaid(say("channel.save.none")); return; }
      // 앱 안에서는 여러 장을 한 번에 공유 창으로(장마다 창이 뜨지 않게). 안 되면 한 장씩
      if (nativePlatform() && files.length > 1 && typeof navigator.share === "function" && navigator.canShare?.({ files })) {
        try { await navigator.share({ files }); setSaid(say("channel.save.shared", { count: files.length })); return; }
        catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
      }
      let done = 0;
      for (const file of files) { const result = await saveFile(file, file.name); if (result === "saved" || result === "shared") done++; }
      setSaid(done ? say("channel.save.done", { count: done }) : say("channel.save.unsupported"));
    } catch { setSaid(say("channel.save.failed")); }
    finally { setSaving(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(caption); setSaid(say("channel.copy.done")); }
    // 복사가 안 되면 글을 펼쳐 손으로 길게 눌러 복사할 수 있게 한다
    catch { setShowCaption(true); setSaid(say("channel.copy.failed")); }
  }

  const whenField = <label className={styles.field}>
    <span className={styles.fieldLabel}>{say("channel.when")}</span>
    <TextField type="datetime-local" value={slotInputValue(post.at)} onChange={(event) => { const at = new Date(event.target.value).getTime(); if (Number.isFinite(at)) change((before) => ({ ...before, at })); }} data-channel-when="" />
  </label>;
  return <div className={styles.text} data-channel-step="text">
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{say("channel.body")}</span>
      <TextArea rows={4} value={post.body} placeholder={kind?.hint} onChange={(event) => change((before) => ({ ...before, body: event.target.value }))} data-channel-body="" />
    </label>
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{say("channel.tags")}</span>
      <TextField value={tagText} placeholder={say("channel.tags.hint")} onChange={(event) => { setTagText(event.target.value); const tags = cleanTags(event.target.value); change((before) => ({ ...before, tags })); }} data-channel-tags="" />
      <span className={styles.fieldNote}>{say("channel.tags.note", { max: TAG_MAX })}</span>
    </label>

    <PlacePick say={say} post={post} caption={caption} live={igCanSendHere(ig)} change={change} />

    <Fold name="caption" label={say("channel.caption.show")} line={`${caption.length.toLocaleString()} / ${CAPTION_MAX.toLocaleString()}`} open={showCaption} onToggle={() => setShowCaption(!showCaption)}>
      <section className={styles.preview} aria-label={say("channel.caption.label")}>
        <pre className={styles.caption} data-channel-caption="">{caption || say("channel.caption.empty")}</pre>
      </section>
    </Fold>

    {/* 올릴 날 — 올리기 단추가 있으면 [날짜 정해 예약] 안에, 없으면 여기에 */}
    {canSend ? null : whenField}
    {ig ? <InstagramSend say={say} ig={ig} reload={reload} caption={caption} at={post.at} photos={makeFiles} sentId={post.sentId} when={whenField}
      onSent={(id) => change((before) => { const { sentId: _gone, ...rest } = before; return id ? { ...rest, sentId: id } : rest; })} />
      : ig === null ? <p className={styles.note}>{say("channel.notYet")}</p> : null}
    {hand > 0 ? <p className={styles.note} data-channel-hand="">{say("channel.hand.line", { n: hand })}</p> : null}
    <div className={styles.pair}>
      <AppButton variant={canSend ? "secondary" : "primary"} size="large" onClick={() => void savePhotos()} loading={saving} data-channel-save="">{say("channel.savePhotos")}</AppButton>
      <AppButton variant="secondary" size="large" onClick={() => void copy()} disabled={!caption} data-channel-copy="">{say("channel.copyText")}</AppButton>
    </div>
    <p className={styles.said} role="status" data-channel-said="">{said}</p>
    <AppButton variant="text" onClick={() => (sure ? onGone() : setSure(true))} data-channel-remove="">{say(sure ? "channel.remove.sure" : "channel.remove")}</AppButton>
  </div>;
}
