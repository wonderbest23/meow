"use client";

import { FileText, X } from "lucide-react";
import { Spinner } from "../PlanLoading";
import { useT } from "../../../lib/i18n/client";
import { tilesOf, type PickedAttachment } from "./talk-attach";
import styles from "./talk-extras.module.css";

/*
 * 보내기 전 첨부 줄 — 고른 사진 · 동영상 · 파일이 입력창 바로 위에 한 칸씩(구현(앱 코드), 23 문서 C-4 — 값은 talk-extras.module.css .tray).
 * 문구 그대로: '첨부 삭제' · '업로드 중, 탭해서 취소'. 칸의 × 로 빼고, 읽는 중인 칸은 눌러서 취소.
 */
export function TalkAttachTray({ items, reading, onRemove, onCancel }: { items: PickedAttachment[]; reading: number; onRemove(ids: string[]): void; onCancel(): void }) {
  const tr = useT();
  const tiles = tilesOf(items);
  if (!tiles.length && !reading) return null;
  return <div className={styles.tray} data-talk-tray aria-label={tr("talk.attach.tray")}>
    {tiles.map((tile) => <div key={tile.id} className={styles.tile} data-talk-tray-tile={tile.kind}>
      {tile.thumb
        // eslint-disable-next-line @next/next/no-img-element -- 이 기기에서 만든 작은 그림(data URL)
        ? <img src={tile.thumb} alt={tile.name} />
        : <span className={styles.tileFile}><FileText aria-hidden="true" />{(tile.name.split(".").pop() ?? "").slice(0, 4).toUpperCase()}</span>}
      {tile.kind === "video" && tile.seconds !== undefined && <span className={styles.tileTime}>{clock(tile.seconds)}</span>}
      <button type="button" className={styles.tileRemove} aria-label={tr("talk.attach.remove")} onClick={() => onRemove(tile.ids)} data-talk-tray-remove><X aria-hidden="true" /></button>
    </div>)}
    {reading > 0 && <div className={styles.tile} data-talk-tray-busy><button type="button" className={styles.tileBusy} aria-label={tr("talk.attach.cancel")} onClick={onCancel}><Spinner /></button></div>}
  </div>;
}

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
