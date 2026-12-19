"use client";

import { useEffect, useRef, useState } from "react";
import { AppButton } from "../../../../components/app-button";
import { TextArea, TextField } from "../../../../components/app-field";
import { askAdapt, type AdaptFail } from "../../../../lib/channel/adapt-client";
import { DEFAULT_POST_PLACES, fitPost, postForm } from "../../../../lib/channel/places";
import { CAPTION_MAX, photoRatio, type ChannelPost } from "../../../../lib/channel/posts";
import { ADAPT_BATCH, addSample, addStyle, autoTargets, handVersion, liveVersion, mergeWritten, needsWrite, NOTE_MAX, noteFailed, outgoingText, placeShape, readVoice, restingVersion, reviveVersion, saveVoice, sourceMark, STYLE_MAX, tagRoom, textRoom, VERSION_TITLE_MAX, type PostPlace, type VersionText, type Voice } from "../../../../lib/channel/versions";
import type { MessageKey, translator } from "../../../../lib/i18n";
import { Fold } from "./Fold";
import { fitLine } from "./Places";
import styles from "./channel.module.css";

/*
 * 곳마다 올라갈 글 — 고른 곳마다 카드 하나: 곳 이름 · 글의 모양(게시글 · 짧은 글 · 긴 글 · 소식) · 맞는지 한 줄 · 그 곳에 나가는 글 그대로.
 * 맞춰 쓰기는 서버가 한다(lib/channel/adapt-client.ts → app/api/channel/adapt). 이 화면은 부르고, 받은 글을 글과 함께 이 기기에 저장하고(post.versions), 보여 주기만 한다.
 *   스스로 쓴다  = 올릴 곳을 고르고 닫았을 때 · 본문을 고치고 나왔을 때(run 이 오른다) — 아직 안 쓴 곳과 원문이 바뀐 'ai' 글만(autoTargets). 직접 고친 글은 덮지 않는다.
 *                 헛돌지 않는다: 고치는 중인 곳은 건드리지 않고, 같은 본문으로 방금 못 쓴 곳은 본문이 바뀔 때까지 다시 부르지 않고, 쓰는 중에 본문이 또 바뀌면 끝난 뒤 한 번 더 본다.
 *   지금 글만    = 본문을 고치면 그 전 글은 나가지 않는다(liveVersion · outgoingText) — 카드에는 쓴 글 그대로가 보인다. 직접 고친 옛 글은 쉬게 두고 [그 글 쓰기]로 되살린다.
 *                 고치기 창에서 저장한 글도 같다: 창을 연 때의 본문 표시(opened)로 찍으므로, 창을 연 뒤 본문이 바뀌었으면 쉬는 글이 된다.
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
  const ids = picked.map((place) => place.id), hasText = !!(post.body.trim() || post.title.trim()), need = needsWrite(ids, versions, mark);
  const written = picked.filter((place) => liveVersion(versions, place.id, mark)).length;
  const [busy, setBusy] = useState<string[]>([]);
  const [said, setSaid] = useState("");
  // 곳이 여럿이거나 맞춰 쓴 글이 있으면 펼쳐 둔다 — 곳마다 무엇이 나가는지 한눈에
  const [open, setOpen] = useState(() => picked.length > 1 || written > 0);
  const [edit, setEdit] = useState("");
  // 고치기 창을 연 때의 본문 표시 — 창에서 저장한 글은 이 표시로 찍는다. 창을 연 뒤 본문이 바뀌었으면 저장한 글은 지금 글이 아니라 쉬는 글이 된다(옛 값이 든 글이 말없이 나가지 않게)
  const opened = useRef("");
  function openEdit(id: string) { opened.current = mark; setEdit(id); }
  const [keep, setKeep] = useState("");
  const [voice, setVoice] = useState<Voice>({ style: "", samples: [] });
  const [voiceOpen, setVoiceOpen] = useState(false);
  const working = useRef(false), waiting = useRef(false);
  // 같은 본문으로 방금 못 쓴 곳 — 본문이 바뀔 때까지 스스로 다시 부르지 않는다(단추를 누르면 다시 해 본다)
  const failed = useRef<{ mark: string; ids: string[] }>({ mark: "", ids: [] });
  const [again, setAgain] = useState(0);
  useEffect(() => { setVoice(readVoice(window.localStorage)); }, []);

  /** 그 곳들의 글을 쓴다 — 곳이 많으면 나눠 부르고 먼저 끝난 곳부터 보인다. note 가 있으면 지금 글을 그 말대로 고친다 */
  async function write(ids: string[], note = "") {
    if (working.current || !ids.length || !hasText) return;
    working.current = true; setBusy(ids); setSaid(""); setKeep(""); setOpen(true);
    const stamp = { at: Date.now(), from: mark }, known = readVoice(window.localStorage);
    const current = Object.fromEntries(ids.map((id) => { const now = liveVersion(versions, id, mark); return [id, { title: now?.title ?? "", text: now?.text ?? (post.body.trim() || post.title.trim()) }]; }));
    const got = new Set<string>();
    const groups: string[][] = [];
    for (let at = 0; at < ids.length; at += ADAPT_BATCH) groups.push(ids.slice(at, at + ADAPT_BATCH));
    let done = 0, why: AdaptFail | null = null;
    await Promise.all(groups.map(async (places) => {
      const answer = await askAdapt({
        kind: post.kind, title: post.title, body: post.body, tags: post.tags, footer, photos: post.photos.length, places,
        ...(known.style ? { style: known.style } : {}), ...(known.samples.length ? { samples: known.samples } : {}),
        ...(note ? { note, current: Object.fromEntries(places.map((id) => [id, current[id]])) } : {}),
      });
      if (answer.ok) { for (const id of Object.keys(answer.versions)) got.add(id); done += Object.keys(answer.versions).length; change((before) => ({ ...before, versions: mergeWritten(before.versions, answer.versions, stamp, !!note, sourceMark({ title: before.title, body: before.body, tags: before.tags, footer })) })); }
      else why = answer.why;
      setBusy((now) => now.filter((id) => !places.includes(id)));
    }));
    working.current = false; setBusy([]);
    failed.current = noteFailed(failed.current, stamp.from, ids, got);
    if (done && note) setKeep(note);
    setSaid(!done ? say(FAIL_KEYS[why ?? "failed"]) : done < ids.length ? say("channel.adapt.fail.some", { n: ids.length - done }) : say("channel.adapt.done", { n: done }));
    // 쓰는 동안 본문이 또 바뀌었으면 한 번 더 본다
    if (waiting.current) { waiting.current = false; setAgain((count) => count + 1); }
  }
  // 올릴 곳을 고르고 닫았을 때 · 본문을 고치고 나왔을 때 — 쓸 것이 있으면 묻지 않고 쓴다
  useEffect(() => {
    if (run <= 0) return;
    if (working.current) { waiting.current = true; return; }
    const targets = autoTargets({ picked: ids, versions, mark, hasText, first: DEFAULT_POST_PLACES, editing: edit, failed: failed.current });
    if (targets.length) void write(targets);
  }, [run, again]); // eslint-disable-line react-hooks/exhaustive-deps -- 부르는 때(run · 쓰기가 끝난 뒤 한 번 더)에만

  function saveByHand(place: PostPlace, start: VersionText, draft: { title: string; text: string; tags: string[] }) {
    const made = handVersion(place, start, draft, { at: Date.now(), from: opened.current });
    if (!made) return;
    change((before) => ({ ...before, versions: { ...(before.versions ?? {}), [place.id]: made } }));
    // 직접 고친 글은 다음 글의 본보기가 된다
    setVoice(saveVoice(window.localStorage, addSample(readVoice(window.localStorage), place.post.form, made.text)));
    setEdit(""); setSaid(say(made.from === mark ? "channel.adapt.saved" : "channel.adapt.stale"));
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setSaid(say("channel.adapt.copied")); }
    catch { setSaid(say("channel.adapt.copyFailed")); }
  }
  /** 쉬는 글(본문을 고치기 전에 직접 고친 글)을 지금 글로 되살린다 */
  function revive(place: PostPlace) {
    const resting = restingVersion(versions, place.id, mark);
    if (resting) change((before) => ({ ...before, versions: { ...(before.versions ?? {}), [place.id]: reviveVersion(resting, { at: Date.now(), from: mark }) } }));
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
          // 카드의 글 = 그 곳에 나가는 글. 본문을 고치기 전 글은 지금 글이 아니다
          const version = liveVersion(versions, place.id, mark), text = outgoingText(place, ids, versions, mark, footer, caption), resting = restingVersion(versions, place.id, mark);
          const fit = fitPost(place.post, placeShape(place, base, version, footer));
          // 손으로 고치기의 처음 글 — 맞춰 쓴 글이 없으면 쓴 본문에서(해시태그는 그 곳에 붙일 수까지만)
          const start: VersionText = version ?? { title: place.post.title ? post.title : "", text: post.body.trim() || post.title.trim(), tags: post.tags.slice(0, tagRoom(place)) };
          const origin: MessageKey = !version ? "channel.adapt.by.same" : version.by === "me" ? "channel.adapt.by.me" : "channel.adapt.by.ai";
          return <li key={place.id} className={styles.vcard} data-channel-version={place.id} data-by={version ? version.by : "same"} data-resting={!!resting}>
            <div className={styles.vhead}>
              <b className={styles.placeName}>{place.name}</b>
              <span className={styles.kind}>{say(postForm(place.post.form).key)}</span>
              <span className={styles.vby} data-channel-version-by="">{say(origin)}</span>
            </div>
            <p className={styles.placeLine} data-fit={fit.state} data-channel-version-fit="">{fitLine(say, fit, place.ready.post)}</p>
            {busy.includes(place.id) ? <p className={styles.note} data-channel-version-busy="">{say("channel.adapt.busy")}</p>
              : edit === place.id ? <Editor say={say} place={place} start={start} footer={footer} onSave={(draft) => saveByHand(place, start, draft)} onClose={() => setEdit("")} onRevise={(note) => { setEdit(""); void write([place.id], note); }} canRevise={!busy.length} />
              : <VersionView say={say} title={version?.title ?? ""} text={text} onCopy={copy} onEdit={() => openEdit(place.id)} canEdit={hasText} />}
            {resting && edit !== place.id && !busy.includes(place.id) ? <div className={styles.vrest} data-channel-version-resting="">
              <p className={styles.note}>{say("channel.adapt.stale")}</p>
              <button type="button" className={styles.vact} onClick={() => revive(place)} data-channel-version-revive="">{say("channel.adapt.revive")}</button>
            </div> : null}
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
    {need.length && hasText && !busy.length ? <AppButton variant="secondary" size="large" className={styles.wide} onClick={() => void write(need.filter((id) => id !== edit))} data-channel-adapt="">{say("channel.adapt.run")}</AppButton> : null}
    <p className={`${styles.said} ${styles.vsaid}`} role="status" data-channel-adapt-said="">{said}</p>
  </section>;
}

function VersionView({ say, title, text, onCopy, onEdit, canEdit }: { say: Say; title: string; text: string; onCopy: (text: string) => void; onEdit: () => void; canEdit: boolean }) {
  const [wide, setWide] = useState(false);
  const long = text.length > LONG || text.split("\n").length > LINES;
  return <>
    {title ? <p className={styles.vtitle} data-channel-version-title="">{title}</p> : null}
    {/* 해시태그는 # 과 낱말이 줄 끝에서 떨어지지 않게 한 덩어리로 그린다 — 글자는 나가는 글 그대로 */}
    <pre className={styles.vtext} data-wide={wide || !long} data-channel-version-text="">{text ? text.split(/([#＃][^\s#＃]+)/).map((part, at) => at % 2 ? <span key={at} className={styles.vtag}>{part}</span> : part) : say("channel.caption.empty")}</pre>
    <div className={styles.vacts}>
      {long ? <button type="button" className={styles.vact} aria-expanded={wide} onClick={() => setWide(!wide)}>{say(wide ? "channel.adapt.less" : "channel.adapt.more")}</button> : null}
      {title ? <button type="button" className={styles.vact} onClick={() => onCopy(title)}>{say("channel.adapt.copyTitle")}</button> : null}
      <button type="button" className={styles.vact} disabled={!text} onClick={() => onCopy(text)} data-channel-version-copy="">{say("channel.adapt.copy")}</button>
      <button type="button" className={styles.vact} disabled={!canEdit} onClick={onEdit} data-channel-version-edit="">{say("channel.adapt.edit")}</button>
    </div>
  </>;
}

function Editor({ say, place, start, footer, onSave, onClose, onRevise, canRevise }: { say: Say; place: PostPlace; start: VersionText; footer: string; onSave: (draft: { title: string; text: string; tags: string[] }) => void; onClose: () => void; onRevise: (note: string) => void; canRevise: boolean }) {
  const [title, setTitle] = useState(start.title);
  const [text, setText] = useState(start.text);
  const [tagText, setTagText] = useState(start.tags.map((tag) => `#${tag}`).join(" "));
  const [note, setNote] = useState("");
  // 해시태그는 해시태그가 붙는 곳에서만 고친다 — 지우거나 바꾼 대로 나간다(그 곳에 붙일 수까지만)
  const room = tagRoom(place), tags = room ? tagText.split(/[\s,#＃]+/).filter(Boolean).slice(0, room) : start.tags;
  return <div className={styles.vedit} data-channel-version-editor="">
    {place.post.title ? <label className={styles.field}>
      <span className={styles.fieldLabel}>{say("channel.adapt.title")}</span>
      <TextField value={title} maxLength={place.post.title.max ?? VERSION_TITLE_MAX} onChange={(event) => setTitle(event.target.value)} data-channel-version-title-input="" />
    </label> : null}
    <TextArea rows={7} value={text} maxLength={textRoom(place, { ...start, tags }, footer)} aria-label={say("channel.body")} onChange={(event) => setText(event.target.value)} data-channel-version-input="" />
    {room ? <TextField value={tagText} aria-label={say("channel.tags")} placeholder={say("channel.tags")} onChange={(event) => setTagText(event.target.value)} data-channel-version-tags="" /> : null}
    <div className={styles.pair}>
      <AppButton variant="secondary" size="large" onClick={() => onSave({ title, text, tags })} disabled={!text.trim()} data-channel-version-save="">{say("channel.adapt.save")}</AppButton>
      <AppButton variant="text" size="large" onClick={onClose}>{say("channel.adapt.close")}</AppButton>
    </div>
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{say("channel.adapt.note.label")}</span>
      <TextField value={note} maxLength={NOTE_MAX} placeholder={say("channel.adapt.note.hint")} onChange={(event) => setNote(event.target.value)} data-channel-version-note="" />
    </label>
    <AppButton variant="secondary" size="large" className={styles.wide} onClick={() => onRevise(note.trim())} disabled={!note.trim() || !canRevise} data-channel-version-revise="">{say("channel.adapt.note.run")}</AppButton>
  </div>;
}
