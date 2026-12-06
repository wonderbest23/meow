"use client";

import { useRef } from "react";
import Link from "next/link";
import { Camera, Image as ImageIcon, Paperclip, Plug } from "lucide-react";
import { APPS_HREF } from "../../../lib/connect/apps";
import { TALK_FILE_ACCEPT, TALK_IMAGE_ACCEPT } from "../../../lib/talk/attach";
import styles from "./talk.module.css";
import { useBackLayer } from "../../../lib/client/back-stack";

/*
 * 첨부(+) 상자 — 입력창 위 작은 상자(참고 앱 실측 10 §3-11 · 값은 lib/talk/measured.json attach): 흰 상자 왼쪽 16 · 270 · r24 · 줄 58 · 회색 타일 40 + 글 17.
 * 줄(실측 순서): 사진 · 동영상 / 카메라 / 파일 / 연결된 앱. 아이콘도 실측 그대로(사진 틀 · 카메라 · 클립 · 플러그).
 *   사진 · 동영상  기기 사진 고르기(여러 장). 동영상은 우리 AI 가 읽지 못해 사진 형식만 고를 수 있다(lib/talk/attach.ts)
 *   카메라        바로 찍기(기기 카메라)
 *   파일          pdf · txt · md · csv · docx(여러 개)
 *   연결된 앱      나 탭 › 앱 · 서비스 연결(lib/connect/apps.ts)
 * 앞의 세 줄은 '고른 첨부를 보내기 전에 보이는 줄(미리보기 · 지우기)'과 '말풍선 안 사진 · 파일 모양'이 함께 있어야 쓸 수 있다 — 둘 다 실측 대기라
 * ATTACH_READY 가 true 가 될 때까지(그 모양이 실측으로 들어올 때까지) 그리지 않는다. 받는 길(서버 · AI · 크기 규칙)은 이미 있다(lib/talk/attach.ts · /api/talk).
 * 운영자만 + 스위치: extras(lib/talk/extras.ts) 가 꺼진 계정에는 앞의 세 줄이 없다.
 */
export const ATTACH_READY = false;

export function TalkAttachMenu({ pickable, onPick, onClose }: { planId: string | null; pickable: boolean; onPick(files: File[]): void; onClose(): void }) {
  // 안드로이드 뒤로 단추(lib/client/back-stack.ts)
  useBackLayer(true, onClose);
  const photos = useRef<HTMLInputElement | null>(null), camera = useRef<HTMLInputElement | null>(null), files = useRef<HTMLInputElement | null>(null);
  const take = (input: HTMLInputElement | null) => { const chosen = [...(input?.files ?? [])]; if (input) input.value = ""; onClose(); if (chosen.length) onPick(chosen); };
  const open = ATTACH_READY && pickable;
  return <>
    <button type="button" className={styles.attachScrim} aria-label="닫기" onClick={onClose} />
    <nav className={styles.attach} aria-label="첨부" data-talk-attach>
      {open && <>
        <button type="button" onClick={() => photos.current?.click()} data-talk-attach-row="photos"><span className={styles.attachTile}><ImageIcon aria-hidden="true" /></span>사진 · 동영상</button>
        <input ref={photos} type="file" accept={TALK_IMAGE_ACCEPT} multiple onChange={(event) => take(event.currentTarget)} />
        <button type="button" onClick={() => camera.current?.click()} data-talk-attach-row="camera"><span className={styles.attachTile}><Camera aria-hidden="true" /></span>카메라</button>
        <input ref={camera} type="file" accept="image/*" capture="environment" onChange={(event) => take(event.currentTarget)} />
        <button type="button" onClick={() => files.current?.click()} data-talk-attach-row="files"><span className={styles.attachTile}><Paperclip aria-hidden="true" /></span>파일</button>
        <input ref={files} type="file" accept={TALK_FILE_ACCEPT} multiple onChange={(event) => take(event.currentTarget)} />
      </>}
      <Link href={APPS_HREF} onClick={onClose} data-talk-attach-apps="" data-talk-attach-row="apps"><span className={styles.attachTile}><Plug aria-hidden="true" /></span>연결된 앱</Link>
    </nav>
  </>;
}
