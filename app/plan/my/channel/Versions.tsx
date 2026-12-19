"use client";

import { useEffect, useRef, useState } from "react";
import { AppButton } from "../../../../components/app-button";
import { TextArea, TextField } from "../../../../components/app-field";
import { askAdapt, type AdaptFail } from "../../../../lib/channel/adapt-client";
import { DEFAULT_POST_PLACES, fitPost, postForm } from "../../../../lib/channel/places";
import { CAPTION_MAX, photoRatio, type ChannelPost } from "../../../../lib/channel/posts";
import { ADAPT_BATCH, addSample, addStyle, handVersion, mergeWritten, needsWrite, NOTE_MAX, placeShape, readVoice, saveVoice, shouldAutoWrite, sourceMark, STYLE_MAX, tagRoom, textRoom, VERSION_TITLE_MAX, versionText, type PostPlace, type VersionText, type Voice } from "../../../../lib/channel/versions";
import type { MessageKey, translator } from "../../../../lib/i18n";
import { Fold } from "./Fold";
import { fitLine } from "./Places";
import styles from "./channel.module.css";

/*
 * 곳마다 올라갈 글 — 고른 곳마다 카드 하나: 곳 이름 · 글의 모양(게시글 · 짧은 글 · 긴 글 · 소식) · 맞는지 한 줄 · 그 곳에 나가는 글 그대로.
 * 맞춰 쓰기는 서버가 한다(lib/channel/adapt-client.ts → app/api/channel/adapt). 이 화면은 부르고, 받은 글을 글과 함께 이 기기에 저장하고(post.versions), 보여 주기만 한다.
 *   스스로 쓴다  = 올릴 곳을 고르고 닫았을 때 · 본문을 고치고 나왔을 때(run 이 오른다) — 아직 안 쓴 곳과 원문이 바뀐 'ai' 글만(needsWrite · shouldAutoWrite). 직접 고친 글은 덮지 않는다.
 *   고친다      = 카드의 [고치기]: 손으로 고쳐 [저장](by 'me' · 내 글투의 본보기가 된다) 또는 한마디로 [이 말대로 다시 쓰기](그 곳만).
 *   내 글투     = 정해 둔 한 줄과 직접 고친 글 몇 편을 맞춰 쓸 때마다 같이 보낸다 — 고칠수록 사장님 글에 가까워진다. [앞으로도 이렇게 쓰기]는 방금 한 말을 글투에 적는다.
 * 카드의 글은 나가는 글과 같고(versionText), 맞는지는 그 글로 잰다(placeShape → fitPost) — 넘는 글을 맞다고 하지 않는다. 올렸다고 말하지 않는다(올리기는 Instagram.tsx · 사진 저장 · 복사).
 * 규칙 시험: scripts/rule-channel-adapt.test.ts
 */
type Say = ReturnType<typeof translator>;
type Change = (update: (post: ChannelPost) => ChannelPost) => void;
const FAIL_KEYS: Record<AdaptFail, MessageKey> = { login: "channel.adapt.fail.login", limit: "channel.adapt.fail.limit", consent: "channel.adapt.fail.consent", failed: "channel.adapt.fail" };
/** 이보다 긴 글(글자 수 · 줄 수)은 카드에서 접어 보인다 — 카드 여럿이 한 화면에 들어오게 */
const LONG = 100, LINES = 4;

export function Versions({ say, post, picked, footer, caption, run, change }: { say: Say; post: ChannelPost; picked: PostPlace[]; footer: string; caption: string; run: number; change: Change }) {
  const versions = post.versions ?? {}, mark = sourceMark({ title: post.title, body: post.body, tags: post.tags, footer });
  const hasText = !!(post.body.trim() || post.title.trim()), need = needsWrite(picked.map((place) => place.id), versions, mark);
  const written = picked.filter((place) => versions[place.id]).length;
  const [busy, setBusy] = useState<string[]>([]);
  const [said, setSaid] = useState("");
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState("");
  const [keep, setKeep] = useState("");
  const [voice, setVoice] = useState<Voice>({ style: "", samples: [] });
  const [voiceOpen, setVoiceOpen] = useState(false);
  const working = useRef(false);
  useEffect(() => { setVoice(readVoice(window.localStorage)); }, []);

  /** 그 곳들의 글을 쓴다 — 곳이 많으면 나눠 부르고 먼저 끝난 곳부터 보인다. note 가 있으면 지금 글을 그 말대로 고친다 */
  async function write(ids: string[], note = "") {
    if (working.current || !ids.length || !hasText) return;
    working.current = true; setBusy(ids); setSaid(""); setKeep(""); setOpen(true);
    const stamp = { at: Date.now(), from: mark }, known = readVoice(window.localStorage);
    const current = Object.fromEntries(ids.map((id) => [id, { title: versions[id]?.title ?? "", text: versions[id]?.text ?? (post.body.trim() || post.title.trim()) }]));
    const groups: string[][] = [];
    for (let at = 0; at < ids.length; at += ADAPT_BATCH) groups.push(ids.slice(at, at + ADAPT_BATCH));
    let done = 0, why: AdaptFail | null = null;
    await Promise.all(groups.map(async (places) => {
      const answer = await askAdapt({
        kind: post.kind, title: post.title, body: post.body, tags: post.tags, footer, photos: post.photos.length, places,
        ...(known.style ? { style: known.style } : {}), ...(known.samples.length ? { samples: known.samples } : {}),
        ...(note ? { note, current: Object.fromEntries(places.map((id) => [id, current[id]])) } : {}),
      });
      if (answer.ok) { done += Object.keys(answer.versions).length; change((before) => ({ ...before, versions: mergeWritten(before.versions, answer.versions, stamp, !!note) })); }
      else why = answer.why;
      setBusy((now) => now.filter((id) => !places.includes(id)));
    }));
    working.current = false; setBusy([]);
    if (done && note) setKeep(note);
    setSaid(!done ? say(FAIL_KEYS[why ?? "failed"]) : done < ids.length ? say("channel.adapt.fail.some", { n: ids.length - done }) : say("channel.adapt.done", { n: done }));
  }
  // 올릴 곳을 고르고 닫았을 때 · 본문을 고치고 나왔을 때 — 쓸 것이 있으면 묻지 않고 쓴다
  useEffect(() => {
    if (run > 0 && shouldAutoWrite(need, versions, hasText, DEFAULT_POST_PLACES)) void write(need);
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps -- 부르는 때(run)에만

  function saveByHand(place: PostPlace, start: VersionText, draft: { title: string; text: string }) {
    const made = handVersion(place, start, draft, { at: Date.now(), from: mark });
    if (!made) return;
    change((before) => ({ ...before, versions: { ...(before.versions ?? {}), [place.id]: made } }));
    // 직접 고친 글은 다음 글의 본보기가 된다
    setVoice(saveVoice(window.localStorage, addSample(readVoice(window.localStorage), place.post.form, made.text)));
    setEdit(""); setSaid(say("channel.adapt.saved"));
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setSaid(say("channel.adapt.copied")); }
    catch { setSaid(say("channel.adapt.copyFailed")); }
  }
  function keepStyle() {
    const next = addStyle(readVoice(window.localStorage), keep);
    setVoice(saveVoice(window.localStorage, next)); setKeep(""); setSaid(say("channel.adapt.kept"));
  }

  const only = picked.length === 1 && DEFAULT_POST_PLACES.includes(picked[0].id) && !written;
  const line = busy.length ? say("channel.adapt.busy") : written ? say("channel.adapt.count", { all: picked.length, n: written })
    : only ? `${caption.length.toLocaleString()} / ${CAPTION_MAX.toLocaleString()}` : say("channel.adapt.same", { n: picked.length });
  const base = { title: post.title, caption, photos: post.photos.length, ratio: photoRatio(post.ratio).ratio };
  return <section className={styles.field} data-channel-versions="" data-busy={busy.length > 0}>
    <Fold name="caption" label={say("channel.caption.show")} line={line} open={open} onToggle={() => setOpen(!open)}>
      <ul className={styles.vlist} aria-label={say("channel.caption.label")}>
        {picked.map((place) => {
          const version = versions[place.id], text = version ? versionText(place, version, footer) : caption;
          const fit = fitPost(place.post, placeShape(place, base, version, footer));
          // 손으로 고치기의 처음 글 — 맞춰 쓴 글이 없으면 쓴 본문에서(해시태그는 그 곳에 붙일 수까지만)
          const start: VersionText = version ?? { title: place.post.title ? post.title : "", text: post.body.trim() || post.title.trim(), tags: post.tags.slice(0, tagRoom(place)) };
          const origin: MessageKey = !version ? "channel.adapt.by.same" : version.by === "me" ? "channel.adapt.by.me" : version.from !== mark ? "channel.adapt.stale" : "channel.adapt.by.ai";
          return <li key={place.id} className={styles.vcard} data-channel-version={place.id} data-by={version ? version.by : "same"} data-stale={!!version && version.by === "ai" && version.from !== mark}>
            <div className={styles.vhead}>
              <b className={styles.placeName}>{place.name}</b>
              <span className={styles.kind}>{say(postForm(place.post.form).key)}</span>
              <span className={styles.vby} data-channel-version-by="">{say(origin)}</span>
            </div>
            <p className={styles.placeLine} data-fit={fit.state} data-channel-version-fit="">{fitLine(say, fit, place.ready.post)}</p>
            {busy.includes(place.id) ? <p className={styles.note} data-channel-version-busy="">{say("channel.adapt.busy")}</p>
              : edit === place.id ? <Editor say={say} place={place} start={start} footer={footer} onSave={(draft) => saveByHand(place, start, draft)} onClose={() => setEdit("")} onRevise={(note) => { setEdit(""); void write([place.id], note); }} />
              : <VersionView say={say} title={version?.title ?? ""} text={text} onCopy={copy} onEdit={() => setEdit(place.id)} canEdit={hasText} />}
          </li>;
        })}
      </ul>
      {keep ? <div className={styles.vkeep} data-channel-keep="">
        <p className={styles.note}>{say("channel.adapt.keep.line", { note: keep })}</p>
        <AppButton variant="secondary" onClick={keepStyle}>{say("channel.adapt.keep")}</AppButton>
      </div> : null}
      <Fold name="voice" label={say("channel.voice.label")} line={voice.style.split("\n")[0] || say("channel.voice.none")} open={voiceOpen} onToggle={() => setVoiceOpen(!voiceOpen)}>
        <TextArea rows={3} maxLength={STYLE_MAX} value={voice.style} placeholder={say("channel.voice.hint")} aria-label={say("channel.voice.label")} data-channel-voice=""
          onChange={(event) => { const next = { ...voice, style: event.target.value }; setVoice(next); saveVoice(window.localStorage, next); }} />
        {voice.samples.length ? <div className={styles.vkeep}>
          <p className={styles.note}>{say("channel.voice.samples", { n: voice.samples.length })}</p>
          <AppButton variant="text" onClick={() => setVoice(saveVoice(window.localStorage, { ...voice, samples: [] }))} data-channel-voice-clear="">{say("channel.voice.clear")}</AppButton>
        </div> : null}
      </Fold>
    </Fold>
    {need.length && hasText && !busy.length ? <AppButton variant="secondary" size="large" className={styles.wide} onClick={() => void write(need)} data-channel-adapt="">{say("channel.adapt.run")}</AppButton> : null}
    <p className={`${styles.said} ${styles.vsaid}`} role="status" data-channel-adapt-said="">{said}</p>
  </section>;
}

function VersionView({ say, title, text, onCopy, onEdit, canEdit }: { say: Say; title: string; text: string; onCopy: (text: string) => void; onEdit: () => void; canEdit: boolean }) {
  const [wide, setWide] = useState(false);
  const long = text.length > LONG || text.split("\n").length > LINES;
  return <>
    {title ? <p className={styles.vtitle} data-channel-version-title="">{title}</p> : null}
    <pre className={styles.vtext} data-wide={wide || !long} data-channel-version-text="">{text || say("channel.caption.empty")}</pre>
    <div className={styles.vacts}>
      {long ? <button type="button" className={styles.vact} aria-expanded={wide} onClick={() => setWide(!wide)}>{say(wide ? "channel.adapt.less" : "channel.adapt.more")}</button> : null}
      {title ? <button type="button" className={styles.vact} onClick={() => onCopy(title)}>{say("channel.adapt.copyTitle")}</button> : null}
      <button type="button" className={styles.vact} disabled={!text} onClick={() => onCopy(text)} data-channel-version-copy="">{say("channel.adapt.copy")}</button>
      <button type="button" className={styles.vact} disabled={!canEdit} onClick={onEdit} data-channel-version-edit="">{say("channel.adapt.edit")}</button>
    </div>
  </>;
}

function Editor({ say, place, start, footer, onSave, onClose, onRevise }: { say: Say; place: PostPlace; start: VersionText; footer: string; onSave: (draft: { title: string; text: string }) => void; onClose: () => void; onRevise: (note: string) => void }) {
  const [title, setTitle] = useState(start.title);
  const [text, setText] = useState(start.text);
  const [note, setNote] = useState("");
  return <div className={styles.vedit} data-channel-version-editor="">
    {place.post.title ? <label className={styles.field}>
      <span className={styles.fieldLabel}>{say("channel.adapt.title")}</span>
      <TextField value={title} maxLength={place.post.title.max ?? VERSION_TITLE_MAX} onChange={(event) => setTitle(event.target.value)} data-channel-version-title-input="" />
    </label> : null}
    <TextArea rows={7} value={text} maxLength={textRoom(place, start, footer)} aria-label={say("channel.body")} onChange={(event) => setText(event.target.value)} data-channel-version-input="" />
    <div className={styles.pair}>
      <AppButton variant="secondary" size="large" onClick={() => onSave({ title, text })} disabled={!text.trim()} data-channel-version-save="">{say("channel.adapt.save")}</AppButton>
      <AppButton variant="text" size="large" onClick={onClose}>{say("channel.adapt.close")}</AppButton>
    </div>
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{say("channel.adapt.note.label")}</span>
      <TextField value={note} maxLength={NOTE_MAX} placeholder={say("channel.adapt.note.hint")} onChange={(event) => setNote(event.target.value)} data-channel-version-note="" />
    </label>
    <AppButton variant="secondary" size="large" className={styles.wide} onClick={() => onRevise(note.trim())} disabled={!note.trim()} data-channel-version-revise="">{say("channel.adapt.note.run")}</AppButton>
  </div>;
}
