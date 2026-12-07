"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, Download, FileText, Play } from "lucide-react";
import type { TalkFileMeta } from "../../../lib/talk/attach";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import { useT } from "../../../lib/i18n/client";
import { clock } from "./TalkAttachTray";
import { loadThumbs } from "./talk-media";
import styles from "./talk-extras.module.css";

/*
 * 말풍선 안 사진 · 동영상 · 파일(손님 말) — 글 말풍선 위에 붙는다.
 *   사진 · 동영상  한 장 구현(실측 12-11) 185 × 150 · 테두리 1 #E5E5E5 / 여러 장 구현(앱 코드, 23 문서 C-3) 겹친 카드 더미 203 × 220 · 밀어 넘김.
 *                 그림은 이 기기에만 있다(talk-media.ts) — 없으면 '사진을 볼 수 없어요'(앱 문구)
 *   파일          구현(앱 코드, 23 문서 C-3) r20 · #F4F4F4 · 안쪽 12/9/12/11 · 아이콘 36 · 글 칸 164 · 이름 16 / 설명 12
 *   누르면        그림 보기 화면(실측 12-11-b) — 이 대화의 그림들이 아래 썸네일 줄
 */
const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);

export function TalkFiles({ messageId, files, at, onOpen }: { messageId: string; files: TalkFileMeta[]; at: number; onOpen(start: { messageId: string; index: number }): void }) {
  const tr = useT();
  const [thumbs, setThumbs] = useState<string[]>([]);
  useEffect(() => { let alive = true; void loadThumbs(messageId).then((found) => { if (alive) setThumbs(found); }); return () => { alive = false; }; }, [messageId, at]);
  const shown = files.map((file, index) => ({ file, index })).filter(({ file }) => file.kind !== "file"), docs = files.filter((file) => file.kind === "file");
  const tile = ({ file, index }: { file: TalkFileMeta; index: number }, style?: CSSProperties, open = true) => <button key={index} type="button" className={styles.shot} style={style} tabIndex={open ? 0 : -1} aria-hidden={open ? undefined : true} aria-label={tr(file.kind === "video" ? "talk.media.video" : "talk.media.photo", { name: file.name })} onClick={() => onOpen({ messageId, index })} data-talk-media-item={file.kind}>
    {thumbs[index]
      // eslint-disable-next-line @next/next/no-img-element -- 이 기기에 둔 작은 그림
      ? <img src={thumbs[index]} alt="" draggable={false} />
      : <span className={styles.shotMissing}>{tr(file.kind === "video" ? "talk.media.videoMissing" : "talk.media.photoMissing")}</span>}
    {file.kind === "video" && <><span className={styles.play}><Play aria-hidden="true" /></span>{file.seconds !== undefined && <span className={styles.shotTime}>{clock(file.seconds)}</span>}</>}
  </button>;
  return <>
    {shown.length === 1 && <div className={styles.media} data-talk-media>{tile(shown[0])}</div>}
    {shown.length > 1 && <div className={styles.media} data-talk-media><Stack count={shown.length} render={(n, style, top) => tile(shown[n], style, top)} /></div>}
    {docs.length > 0 && <div className={styles.files}>{docs.map((file, n) => <div key={n} className={styles.file} data-talk-file><FileText aria-hidden="true" /><span><strong>{file.name}</strong><small>{(file.name.split(".").pop() ?? tr("talk.media.file")).toUpperCase()} · {size(file.size)}</small></span></div>)}</div>}
  </>;
}

/** 여러 장 — 겹친 카드 더미(앱 코드 203 × 220): 맨 위 카드를 옆으로 폭 50% 넘게(또는 빠르게) 밀면 다음 장, 뒤 카드는 조금씩 기울어 보인다 */
function Stack({ count, render }: { count: number; render(index: number, style: CSSProperties, top: boolean): ReactNode }) {
  const [front, setFront] = useState(0);
  const [drag, setDrag] = useState(0);
  const from = useRef<{ x: number; t: number; moved: boolean } | null>(null);
  const end = (x: number) => {
    const start = from.current; from.current = null;
    if (!start) return;
    const dx = x - start.x, speed = Math.abs(dx) / Math.max(1, performance.now() - start.t) * 1000;
    if (Math.abs(dx) > 203 / 2 || speed > 620) setFront((n) => (n + (dx < 0 ? 1 : count - 1)) % count);
    setDrag(0);
  };
  return <div className={styles.stack} data-talk-media-stack
    onPointerDown={(event) => { from.current = { x: event.clientX, t: performance.now(), moved: false }; }}
    onPointerMove={(event) => { if (from.current) { const dx = event.clientX - from.current.x; if (Math.abs(dx) > 6) from.current.moved = true; setDrag(dx); } }}
    onPointerUp={(event) => end(event.clientX)} onPointerCancel={(event) => end(event.clientX)}
    onClickCapture={(event) => { if (drag !== 0) event.stopPropagation(); }}>
    <span className={styles.stackCount}>{front + 1}/{count}</span>
    {Array.from({ length: count }, (_, n) => (n - front + count) % count).map((depth, n) => ({ depth, n })).sort((a, b) => b.depth - a.depth).map(({ depth, n }) =>
      render(n, { zIndex: count - depth, transform: depth === 0 ? `translateX(${drag}px) rotate(${drag / 30}deg)` : `rotate(${depth % 2 ? 3 * Math.min(depth, 2) : -3 * Math.min(depth, 2)}deg)`, transition: depth === 0 && drag ? "none" : undefined }, depth === 0))}
  </div>;
}

export type ViewerShot = { messageId: string; index: number; at: number; name: string };
export function TalkImageViewer({ shots, start, onClose }: { shots: ViewerShot[]; start: number; onClose(): void }) {
  const tr = useT();
  const [at, setAt] = useState(start);
  const [images, setImages] = useState<Record<string, string>>({});
  const box = useDialogFocus<HTMLDivElement>(true, { onEscape: onClose });
  useEffect(() => {
    let alive = true;
    void Promise.all([...new Set(shots.map((shot) => shot.messageId))].map(async (id) => [id, await loadThumbs(id)] as const)).then((rows) => {
      if (!alive) return;
      const out: Record<string, string> = {};
      for (const shot of shots) { const thumbs = rows.find(([id]) => id === shot.messageId)?.[1] ?? []; if (thumbs[shot.index]) out[`${shot.messageId}:${shot.index}`] = thumbs[shot.index]; }
      setImages(out);
    });
    return () => { alive = false; };
  }, [shots]);
  const shot = shots[at], src = shot ? images[`${shot.messageId}:${shot.index}`] : undefined;
  const when = shot ? new Date(shot.at).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  return <div ref={box} className={styles.viewer} role="dialog" aria-modal="true" aria-label={tr("talk.viewer.title")} data-talk-viewer>
    <div className={styles.viewerTop}>
      <button type="button" aria-label={tr("talk.close")} onClick={onClose}><ArrowLeft aria-hidden="true" /></button>
      <span className={styles.viewerTitle}><strong>{tr("talk.viewer.me")}</strong><small>{when}</small></span>
      {src ? <a href={src} download={(shot?.name ?? tr("talk.viewer.photo")).replace(/\.[a-z0-9]+$/i, "") + ".jpg"} aria-label={tr("talk.viewer.save")}><Download aria-hidden="true" /></a> : <span />}
    </div>
    <div className={styles.viewerBody}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 이 기기에 둔 그림 */}
      {src ? <img src={src} alt={shot?.name ?? ""} /> : <span>{tr("talk.media.photoMissing")}</span>}
    </div>
    <div className={styles.viewerStrip} data-talk-viewer-strip>
      {shots.map((item, n) => { const thumb = images[`${item.messageId}:${item.index}`]; return <button key={`${item.messageId}:${item.index}`} type="button" aria-label={tr("talk.viewer.nth", { n: n + 1 })} aria-current={n === at ? "true" : undefined} onClick={() => setAt(n)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- 이 기기에 둔 그림 */}
        {thumb && <img src={thumb} alt="" />}
      </button>; })}
    </div>
  </div>;
}
