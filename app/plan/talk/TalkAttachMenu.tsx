"use client";

import { useRef } from "react";
import Link from "next/link";
import { Camera, Image as ImageIcon, Paperclip, Plug } from "lucide-react";
import { APPS_HREF } from "../../../lib/connect/apps";
import { TALK_FILE_ACCEPT, TALK_IMAGE_ACCEPT, TALK_VIDEO_ACCEPT } from "../../../lib/talk/attach";
import styles from "./talk.module.css";

/*
 * 첨부(+) 상자 — 입력창 위 작은 상자(참고 앱 실측 10 §3-11 · 값은 lib/talk/measured.json attach): 흰 상자 왼쪽 16 · 270 · r24 · 줄 58 · 회색 타일 40 + 글 17.
 * 줄(실측 순서): 사진 · 동영상 / 카메라 / 파일 / 연결된 앱. 아이콘도 실측 그대로(사진 틀 · 카메라 · 클립 · 플러그).
 *   사진 · 동영상  기기 사진 · 동영상 고르기(여러 개). 동영상은 기기에서 장면 사진으로 뽑아 보낸다(구현(다른 길) — lib/talk/attach.ts · talk-attach.ts)
 *   카메라        바로 찍기(기기 카메라)
 *   파일          pdf · txt · md · csv · docx(여러 개)
 *   연결된 앱      나 탭 › 앱 · 서비스 연결(lib/connect/apps.ts)
 * 고른 것은 입력창 위 첨부 줄(TalkAttachTray — 미리보기 · 지우기)에 서고, 보낸 뒤에는 말풍선 안 사진 · 동영상 · 파일(TalkFiles)로 보인다.
 * 운영자만 + 스위치: extras(lib/talk/extras.ts) 가 꺼진 계정에는 앞의 세 줄이 없다.
 */
export const ATTACH_READY = true;

export function TalkAttachMenu({ pickable, onPick, onClose }: { planId: string | null; pickable: boolean; onPick(files: File[]): void; onClose(): void }) {
  const photos = useRef<HTMLInputElement | null>(null), camera = useRef<HTMLInputElement | null>(null), files = useRef<HTMLInputElement | null>(null);
  const take = (input: HTMLInputElement | null) => { const chosen = [...(input?.files ?? [])]; if (input) input.value = ""; onClose(); if (chosen.length) onPick(chosen); };
  const open = ATTACH_READY && pickable;
  return <>
    <button type="button" className={styles.attachScrim} aria-label="닫기" onClick={onClose} />
    <nav className={styles.attach} aria-label="첨부" data-talk-attach>
      {open && <>
        <button type="button" onClick={() => photos.current?.click()} data-talk-attach-row="photos"><span className={styles.attachTile}><ImageIcon aria-hidden="true" /></span>사진 · 동영상</button>
        <input ref={photos} type="file" accept={`${TALK_IMAGE_ACCEPT},${TALK_VIDEO_ACCEPT}`} multiple onChange={(event) => take(event.currentTarget)} />
        <button type="button" onClick={() => camera.current?.click()} data-talk-attach-row="camera"><span className={styles.attachTile}><Camera aria-hidden="true" /></span>카메라</button>
        <input ref={camera} type="file" accept="image/*" capture="environment" onChange={(event) => take(event.currentTarget)} />
        <button type="button" onClick={() => files.current?.click()} data-talk-attach-row="files"><span className={styles.attachTile}><Paperclip aria-hidden="true" /></span>파일</button>
        <input ref={files} type="file" accept={TALK_FILE_ACCEPT} multiple onChange={(event) => take(event.currentTarget)} />
      </>}
      <Link href={APPS_HREF} onClick={onClose} data-talk-attach-apps="" data-talk-attach-row="apps"><span className={styles.attachTile}><Plug aria-hidden="true" /></span>연결된 앱</Link>
    </nav>
  </>;
}
