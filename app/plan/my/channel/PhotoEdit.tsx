"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Plus } from "lucide-react";
import { AppButton } from "../../../../components/app-button";
import { imageCropRect } from "../../../../lib/landing/image-crop";
import { deletePhoto, getPhoto, putPhoto } from "../../../../lib/channel/photo-db";
import { ADJUST_ROWS, adjustLine, NO_ADJUST, PHOTO_FILTERS, PHOTO_MAX, PHOTO_RATIOS, photoRatio, postHref, TITLE_MAX, TITLE_PLACES, type ChannelPhoto, type ChannelPost, type PhotoAdjust } from "../../../../lib/channel/posts";
import { translator, type MessageKey } from "../../../../lib/i18n";
import { useLocale } from "../../../../lib/i18n/client";
import { TextField } from "../../../../components/app-field";
import { drawPhoto, keepPhoto, measurePhoto, openPhoto, PHOTO_TYPES, thumbPhoto, type PhotoSource } from "../../../../lib/channel/render";
import styles from "./channel.module.css";

/*
 * 사진 고치기 — 제목 글자가 먼저다(조사: 공식 계정 글은 거의 다 제목 한 줄로 시작한다. 2026-12-18 사장님 "순서가 글자가 먼저").
 * 사진은 끌어서 자리를 맞추고, 비율 · 필터 · 조정은 그리는 함수 하나(lib/channel/render.ts drawPhoto)로 미리 보기와 저장이 같다.
 * 사진이 아직 없으면 고치는 칸들(사진 줄 · 비율 · 글자 · 필터 · 조정)을 그리지 않는다 — [사진 고르기] 하나만 보인다. 주 단추는 화면에 하나([다음], 사진이 없으면 [사진 고르기]).
 */
type Tab = "title" | "filter" | "adjust";
const TABS: ReadonlyArray<{ id: Tab; label: MessageKey }> = [{ id: "title", label: "channel.tab.title" }, { id: "filter", label: "channel.tab.filter" }, { id: "adjust", label: "channel.tab.adjust" }];
const sameAdjust = (a: PhotoAdjust, b: PhotoAdjust) => ADJUST_ROWS.every((row) => a[row.id] === b[row.id]);
const newId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function PhotoEdit({ post, change }: { post: ChannelPost; change: (update: (post: ChannelPost) => ChannelPost) => void }) {
  const say = translator(useLocale());
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState<Tab>("title");
  const [sources, setSources] = useState<Record<string, PhotoSource | null>>({});
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null), picker = useRef<HTMLInputElement>(null), opened = useRef(new Map<string, PhotoSource>());
  const drag = useRef<{ x: number; y: number; photo: ChannelPhoto } | null>(null);
  const at = Math.min(index, Math.max(0, post.photos.length - 1)), photo = post.photos[at] as ChannelPhoto | undefined, source = photo ? sources[photo.id] : undefined;
  const titleOn = post.onPhoto && at === 0 ? post.title : "";

  // 기기 저장소에서 사진을 연다(한 번 연 사진은 화면을 떠날 때 닫는다)
  const ids = post.photos.map((item) => item.id).join(",");
  useEffect(() => {
    let live = true;
    for (const id of ids ? ids.split(",") : []) {
      if (opened.current.has(id)) continue;
      void getPhoto(id).then((blob) => (blob ? openPhoto(blob) : null)).then((next) => {
        if (!live) { next?.close(); return; }
        if (next) opened.current.set(id, next);
        setSources((before) => ({ ...before, [id]: next }));
      });
    }
    return () => { live = false; };
  }, [ids]);
  useEffect(() => { const map = opened.current; return () => { for (const item of map.values()) item.close(); map.clear(); }; }, []);

  useEffect(() => {
    if (canvas.current && source && photo) drawPhoto(canvas.current, source, photo, { ratio: post.ratio, width: 540, title: titleOn, place: post.place });
  }, [source, photo, post.ratio, post.place, titleOn]);

  // 목록에 보일 작은 사진 — 첫 장이 바뀌면 잠깐 뒤에 다시 만든다
  const first = post.photos[0], firstSource = first ? sources[first.id] : undefined, firstKey = first ? JSON.stringify(first) : "";
  useEffect(() => {
    if (!first || !firstSource) return;
    const timer = window.setTimeout(() => {
      const thumb = thumbPhoto(firstSource, first, { ratio: post.ratio, title: post.onPhoto ? post.title : "", place: post.place });
      change((before) => (before.thumb === thumb ? before : { ...before, thumb }));
    }, 400);
    return () => window.clearTimeout(timer);
    // first 는 firstKey 로 본다(값이 같으면 다시 만들지 않는다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstKey, firstSource, post.ratio, post.onPhoto, post.title, post.place, change]);

  const setPhoto = useCallback((next: Partial<ChannelPhoto>) => change((before) => ({ ...before, photos: before.photos.map((item, order) => (order === at ? { ...item, ...next } : item)) })), [change, at]);

  async function add(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])].slice(0, PHOTO_MAX - post.photos.length);
    event.target.value = "";
    if (!files.length) return;
    setBusy(true); setSaid("");
    const added: ChannelPhoto[] = []; let failed = 0;
    for (const file of files) {
      const kept = PHOTO_TYPES.includes(file.type) ? await keepPhoto(file) : null;
      if (!kept) { failed++; continue; }
      const id = newId();
      await putPhoto(id, kept);
      added.push({ id, x: 0.5, y: 0.5, zoom: 1, adjust: NO_ADJUST });
    }
    setBusy(false);
    if (failed) setSaid(say("channel.photo.failed", { count: failed }));
    if (!added.length) return;
    setIndex(post.photos.length);
    change((before) => ({ ...before, photos: [...before.photos, ...added].slice(0, PHOTO_MAX) }));
  }
  function remove() {
    if (!photo) return;
    opened.current.get(photo.id)?.close(); opened.current.delete(photo.id);
    void deletePhoto(photo.id);
    setSaid(""); setIndex(Math.max(0, at - 1));
    change((before) => { const photos = before.photos.filter((item) => item.id !== photo.id); return { ...before, photos, ...(photos.length ? {} : { thumb: undefined }) }; });
  }
  function auto() {
    if (!photo || !source) return;
    const adjust = measurePhoto(source, photo, post.ratio);
    setPhoto({ adjust }); setSaid(adjustLine(adjust));
  }

  function down(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!photo) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, photo };
  }
  function move(event: ReactPointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    if (!start || !source) return;
    const box = event.currentTarget.getBoundingClientRect(), rect = imageCropRect({ width: source.width, height: source.height }, photoRatio(post.ratio).ratio, start.photo);
    const scale = box.width / rect.width, roomX = (source.width - rect.width) * scale, roomY = (source.height - rect.height) * scale;
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    setPhoto({ x: roomX > 1 ? clamp(start.photo.x - (event.clientX - start.x) / roomX) : start.photo.x, y: roomY > 1 ? clamp(start.photo.y - (event.clientY - start.y) / roomY) : start.photo.y });
  }
  const up = () => { drag.current = null; };

  const ratio = photoRatio(post.ratio);
  return <div className={styles.edit} data-channel-step="photo">
    {/* 사진이 아직 없으면 사진 비율만큼 자리를 잡지 않는다 — 빈 칸이 첫 화면을 다 차지해 아래 단추가 안 보였다(2026-12-19) */}
    <div className={styles.frame} style={photo ? { aspectRatio: String(ratio.ratio) } : undefined} data-channel-frame={photo ? "photo" : "empty"}>
      {photo && source ? <canvas ref={canvas} className={styles.canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label={say("channel.photo.canvas")} role="img" />
        : <button type="button" className={styles.pick} onClick={() => picker.current?.click()} disabled={busy || (!!photo && source === undefined)}>
          <Plus size={28} strokeWidth={1.75} aria-hidden="true" />
          <span>{say(busy ? "channel.photo.adding" : photo && source === null ? "channel.photo.again" : photo ? "channel.photo.opening" : "channel.photo.add")}</span>
        </button>}
    </div>
    <input ref={picker} type="file" accept={PHOTO_TYPES.join(",")} multiple hidden onChange={(event) => void add(event)} data-channel-picker="" />

    {post.photos.length ? <>
    <div className={styles.strip} data-channel-strip="">
      {post.photos.map((item, order) => <button key={item.id} type="button" className={styles.stripItem} aria-pressed={order === at} aria-label={say("channel.photo.nth", { n: order + 1 })} onClick={() => { setIndex(order); setSaid(""); }}>{order + 1}</button>)}
      {post.photos.length < PHOTO_MAX && <button type="button" className={styles.stripAdd} aria-label={say("channel.photo.more")} onClick={() => picker.current?.click()} disabled={busy}><Plus size={20} strokeWidth={2} aria-hidden="true" /></button>}
      <span className={styles.stripCount}>{post.photos.length ? say("channel.photo.count", { n: at + 1, count: post.photos.length }) : say("channel.photo.max", { max: PHOTO_MAX })}</span>
    </div>

    <div className={styles.chips} role="group" aria-label={say("channel.photo.ratio")}>
      {PHOTO_RATIOS.map((item) => <button key={item.id} type="button" className={styles.chip} aria-pressed={post.ratio === item.id} onClick={() => change((before) => ({ ...before, ratio: item.id }))}>{item.label}</button>)}
    </div>

    <AppButton variant="secondary" size="large" className={styles.wide} onClick={auto} disabled={!photo || !source}>{say("channel.auto")}</AppButton>
    <p className={styles.said} role="status" data-channel-said="">{said}</p>

    <div className={styles.tabs} role="tablist" aria-label={say("channel.edit")}>
      {TABS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={styles.tab} onClick={() => setTab(item.id)}>{say(item.label)}</button>)}
    </div>

    {tab === "title" && <div className={styles.panel} data-channel-panel="title">
      <label className={styles.field}>
        <span className={styles.fieldLabel}>{say("channel.title")}</span>
        <TextField value={post.title} maxLength={TITLE_MAX} placeholder={say("channel.title.hint")} onChange={(event) => change((before) => ({ ...before, title: event.target.value }))} data-channel-title="" />
      </label>
      <label className={styles.switchRow}>
        <span>{say("channel.title.onPhoto")}</span>
        <input type="checkbox" className={styles.check} checked={post.onPhoto} onChange={(event) => change((before) => ({ ...before, onPhoto: event.target.checked }))} />
      </label>
      {post.onPhoto && <div className={styles.chips} role="group" aria-label={say("channel.title.place")}>
        {TITLE_PLACES.map((item) => <button key={item.id} type="button" className={styles.chip} aria-pressed={post.place === item.id} onClick={() => change((before) => ({ ...before, place: item.id }))}>{item.label}</button>)}
      </div>}
    </div>}

    {tab === "filter" && <div className={styles.panel} data-channel-panel="filter">
      <div className={styles.chips} role="group" aria-label={say("channel.tab.filter")}>
        {PHOTO_FILTERS.map((item) => <button key={item.id} type="button" className={styles.chip} aria-pressed={!!photo && sameAdjust(photo.adjust, item.adjust)} disabled={!photo} onClick={() => { setPhoto({ adjust: item.adjust }); setSaid(""); }}>{item.label}</button>)}
      </div>
    </div>}

    {tab === "adjust" && <div className={styles.panel} data-channel-panel="adjust">
      {ADJUST_ROWS.map((row) => <label key={row.id} className={styles.slider}>
        <span>{row.label}</span>
        <input type="range" min={-100} max={100} step={1} value={photo?.adjust[row.id] ?? 0} disabled={!photo} onChange={(event) => { if (photo) setPhoto({ adjust: { ...photo.adjust, [row.id]: Number(event.target.value) } }); }} />
        <output>{photo?.adjust[row.id] ?? 0}</output>
      </label>)}
      <label className={styles.slider}>
        <span>{say("channel.zoom")}</span>
        <input type="range" min={1} max={3} step={0.05} value={photo?.zoom ?? 1} disabled={!photo} onChange={(event) => setPhoto({ zoom: Number(event.target.value) })} />
        <output>{say("channel.zoom.value", { value: (photo?.zoom ?? 1).toFixed(1) })}</output>
      </label>
      <AppButton variant="secondary" onClick={() => { setPhoto({ adjust: NO_ADJUST, zoom: 1, x: 0.5, y: 0.5 }); setSaid(""); }} disabled={!photo}>{say("channel.reset")}</AppButton>
    </div>}

    {photo && <AppButton variant="text" onClick={remove}>{say("channel.photo.remove")}</AppButton>}
    <div className={styles.foot}>
      <AppButton variant="primary" size="large" className={styles.wide} href={postHref(post.id, "text")} data-channel-next="">{say("channel.next")}</AppButton>
    </div>
    </> : <>
      <AppButton variant="primary" size="large" className={styles.wide} onClick={() => picker.current?.click()} loading={busy} data-channel-pick="">{say("channel.photo.pick")}</AppButton>
      <p className={styles.note} data-channel-need="">{say("channel.photo.need")} · {say("channel.photo.max", { max: PHOTO_MAX })}</p>
      <p className={styles.said} role="status" data-channel-said="">{said}</p>
    </>}
  </div>;
}
