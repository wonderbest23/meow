"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { DocBody, DocViewer } from "../../../components/talk-doc-viewer";
import { cleanDocMeta, DOC_CARD_TEXT, docIconText, docKindWord, docLoad, docMetaHref, docMetaLine, docPreviewHref, docTaskLine, type DocFileMeta } from "../../../lib/artifacts/doc-card";
import { cleanDocSpec } from "../../../lib/artifacts/document";
import { DOC_FORMAT_INFO, type DocSpec, type TalkArtifactCard } from "../../../lib/artifacts/types";
import styles from "./doc-card.module.css";

/*
 * 대화 안 문서 — 참고 앱 실측(2026-12-06 측정 폴더 415 · 416, 값은 lib/measured/registry.json doc-card/* · 시험 scripts/talk-doc-card.test.ts):
 *   할 일 카드  이모지 + 제목 / 회색 '완료 · n시간 전'(만든 때 = 카드의 at). 우리는 일 자세히 화면이 없어 누를 것이 없다(참고 앱은 › 로 연다)
 *   파일 카드  미리보기(그 글을 작게 — 글 파일 카드 실측 꼴) · 종류 아이콘(PDF 빨강, 나머지 회색) · 이름 · '쪽 · 크기 · 종류'
 *              누르면 앱 안 보기 시트(components/talk-doc-viewer.tsx — 저장 · 공유). 예전 문서 카드(미니앱 알약 대입)를 바꾼다
 *   정보는 GET /api/artifacts/[id]/file?v=&meta=1 · 미리보기 글은 ?v=&preview=1 따로(이 화면에 떠 있는 동안 같은 판은 다시 묻지 않는다). 받은 것은 다시 거른다
 *   참고 앱과 다른 점: 할 일 카드가 AI 말 앞이 아니라 파일 카드 바로 위(우리 카드는 말 글 아래에 붙는다) · PDF 미리보기도 첫 쪽 그림이 아니라 글
 */
type Info = { meta: DocFileMeta | null; preview: DocSpec | null };
/** 이 화면에 떠 있는 동안 같은 판은 다시 묻지 않는다 — 정보 · 미리보기 따로(하나가 늦어도 다른 하나는 먼저 그린다) */
const seenMeta = new Map<string, DocFileMeta>();
const seenPreview = new Map<string, DocSpec>();
const sleep = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });
const get = (href: string) => fetch(href, { cache: "no-store" }).then((response) => (response.ok ? response.json() as Promise<{ meta?: unknown; preview?: unknown }> : null));

/*
 * 미리보기 칸이 비지 않게(앱을 막 띄웠을 때 한동안 하얗던 것, 2026-12-06): 예전에는 미리보기 글이 파일 정보(?meta=1 — 파일을 통째로 그려 크기 · 쪽을 잰다)와
 * 한 답으로 와서 PDF 글꼴 받기 · 그리기가 끝날 때까지 비었고, 한 번 실패하면(로그인 쿠키 · 연결이 아직) 다시 묻지 않아 영영 비었다.
 * 지금: 미리보기 글은 그리지 않는 가벼운 길(?preview=1)로 따로 · 못 받으면 1 · 2 · 4초 다시(lib/artifacts/doc-card.ts docLoad) · 받기 전에는 제목 + 회색 줄 자리 표시
 */
export function DocCard({ card }: { card: TalkArtifactCard }) {
  const key = docMetaHref(card), previewKey = docPreviewHref(card);
  const [now] = useState(() => Date.now());
  const [info, setInfo] = useState<Info>(() => ({ meta: seenMeta.get(key) ?? null, preview: seenPreview.get(previewKey) ?? null }));
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!seenPreview.has(previewKey)) void docLoad(() => get(previewKey).then((body) => { const preview = body ? cleanDocSpec(body?.preview) : null; return preview?.ok ? preview.spec : null; }), sleep).then((preview) => {
      if (!preview) return;
      seenPreview.set(previewKey, preview);
      if (alive) setInfo((current) => ({ ...current, preview }));
    });
    if (!seenMeta.has(key)) void docLoad(() => get(key).then((body) => cleanDocMeta(body?.meta)), sleep).then((meta) => {
      if (!meta) return;
      seenMeta.set(key, meta);
      if (alive) setInfo((current) => ({ ...current, meta }));
    });
    return () => { alive = false; };
  }, [key, previewKey]);

  const format = info.meta?.format ?? card.format ?? null;
  const ext = format ? DOC_FORMAT_INFO[format].ext : "";
  const name = info.meta?.name ?? (ext ? `${card.title}.${ext}` : card.title);
  const base = ext && name.endsWith(`.${ext}`) ? name.slice(0, -(ext.length + 1)) : name;
  const line = info.meta ? docMetaLine(info.meta) : format ? docKindWord(format) : "";
  const preview = info.preview;
  const show = () => setOpen(true);
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); show(); } };
  return <div className={styles.doc} data-artifact-doc="">
    <div className={styles.task} data-artifact-task="">
      <b className={styles.taskTitle} data-artifact-task-title="">{card.icon ?? "📄"} {DOC_CARD_TEXT.task(card.title)}</b>
      <span className={styles.taskWhen} data-artifact-task-when="">{docTaskLine(card.at, now)}</span>
    </div>
    <div role="button" tabIndex={0} className={styles.file} aria-label={name} data-artifact-card="document" data-format={format ?? ""} onClick={show} onKeyDown={onKey}>
      <div className={styles.preview} aria-hidden="true" data-artifact-file-preview="">{preview ? <div className={styles.mini}><DocBody spec={preview} /></div> : <div className={styles.mini} data-artifact-file-placeholder=""><DocBody spec={{ title: card.title, sections: [] }} /><div className={styles.placeholder}><i /><i /><i /><i /></div></div>}</div>
      <div className={styles.band}>
        <span className={styles.fileIcon} data-format={format ?? ""} aria-hidden="true" data-artifact-file-icon="">{docIconText(format)}</span>
        <span className={styles.fileText}>
          <b className={styles.fileName} data-artifact-file-name="">{base}</b>
          <span className={styles.fileMeta} data-artifact-file-meta="">{line}</span>
        </span>
      </div>
    </div>
    {open && <DocViewer card={card} name={name} onClose={() => setOpen(false)} />}
  </div>;
}
