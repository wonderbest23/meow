"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Download, ExternalLink, MessageCircle, Share, Trash2 } from "lucide-react";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import { ARCHIVE_ACTION_LABEL, ARCHIVE_COPIED, ARCHIVE_DELETE_FAILED, archiveActions, archiveDeleteAsk, archiveLinks, type ArchiveAction } from "../../../lib/artifacts/archive-actions";
import { docSpecMarkdown } from "../../../lib/artifacts/document";
import type { ArtifactSummary, DocSpec } from "../../../lib/artifacts/types";
import talk from "../talk/talk.module.css";

/*
 * 보관함 줄의 동작 메뉴 — 동작 · 순서 · 지우기 묻기는 lib/artifacts/archive-actions.ts(참고 앱 앱 코드 사실 + R-FILE-1 · R-FILE-2).
 * 몸짓 · 상자 · 묻는 창은 대화 말풍선 길게 누르기 실측 부품 그대로(10 문서 3-7 상자 170 · r20 · 줄 36 / 3-8 확인창 316 · r33 — app/plan/talk/TalkPress.tsx 와 같은 talk.module.css).
 * 보관함에서 뜨는 모양 = 구현(대입: 말풍선 길게 누르기 실측 부품 — 참고 앱 보관함에서 길게 누르기는 재지 않았다).
 *   공유  휴대폰 공유 시트(navigator.share) — 파일을 넘길 수 없는 기기면 줄을 그리지 않는다. 누르는 순간 바로 열리게 메뉴가 뜰 때 파일을 미리 받아 둔다
 *   복사  문서만 — 글로(docSpecMarkdown). 받는 동안 누른 몸짓이 끊기지 않게 ClipboardItem 에 약속을 넘긴다
 * 규칙 시험: scripts/artifacts-archive.test.ts · scripts/ui-rules.mjs ㉒
 */
type Box = { top: number; bottom: number; left: number; right: number };
export type FileMenuTarget = { summary: ArtifactSummary; rect: Box };

const ICON: Record<ArchiveAction, typeof Copy> = { open: ExternalLink, share: Share, save: Download, copy: Copy, chat: MessageCircle, delete: Trash2 };
const GAP = 8, EDGE = 12;

const canShareFiles = () => {
  try { return typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([""], "a.png", { type: "image/png" })] }); } catch { return false; }
};

export function FileMenu({ target, onClose, onRemoved, onOpen }: { target: FileMenuTarget; onClose(): void; onRemoved(id: string): void; /** 앱 안에서 여는 길(문서 보기 시트 · 그림 보기) — 열었으면 true */ onOpen?(summary: ArtifactSummary): boolean }) {
  const router = useRouter();
  const { summary, rect } = target, links = archiveLinks(summary);
  const [sharing] = useState(canShareFiles);
  const actions = archiveActions(summary).filter((action) => action !== "share" || sharing);
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [place, setPlace] = useState<{ top?: number; bottom?: number } | null>(null);
  const menu = useDialogFocus<HTMLDivElement>(!asking, { onEscape: onClose });
  const file = useRef<Promise<File | null> | null>(null);
  useEffect(() => {
    if (!actions.includes("share") || !links.save) return;
    file.current = fetch(links.save, { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return null;
      const blob = await response.blob(), name = /filename\*=UTF-8''([^;]+)/.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
      return new File([blob], name ? decodeURIComponent(name) : summary.title, { type: blob.type });
    }).catch(() => null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const node = menu.current;
    if (!node || asking) return;
    const tall = node.offsetHeight;
    setPlace(rect.bottom + GAP + tall <= window.innerHeight - EDGE ? { top: rect.bottom + GAP } : { bottom: Math.max(EDGE, window.innerHeight - rect.top + GAP) });
  }, [menu, rect, asking]);

  const act = async (action: ArchiveAction) => {
    // 열기 = 앱 안에서 보기(문서 · 그림 — Files.tsx). 그 밖(서류 묶음 zip)은 파일 길. 예전엔 문서 · 그림도 파일 길이라 내려받기만 됐다(2026-12-07 사이트 점검 B-57)
    if (action === "open") { onClose(); if (summary.kind === "miniapp") router.push(links.open); else if (!onOpen?.(summary)) window.location.assign(links.open); return; }
    if (action === "chat") { onClose(); router.push(links.chat); return; }
    if (action === "delete") { setAsking(true); return; }
    if (action === "save" && links.save) { const anchor = document.createElement("a"); anchor.href = links.save; anchor.download = ""; document.body.append(anchor); anchor.click(); anchor.remove(); onClose(); return; }
    if (action === "share") { const ready = await file.current; onClose(); if (ready) await navigator.share({ files: [ready], title: summary.title }).catch(() => undefined); return; }
    if (action === "copy") {
      const text = fetch(`/api/artifacts/${encodeURIComponent(summary.id)}`, { cache: "no-store" }).then((response) => (response.ok ? response.json() : null))
        .then((body: { version?: { content?: { kind?: string; spec?: DocSpec } } } | null) => (body?.version?.content?.kind === "document" && body.version.content.spec ? docSpecMarkdown(body.version.content.spec) : ""));
      try {
        if (typeof ClipboardItem === "function") await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((value) => new Blob([value], { type: "text/plain" })) })]);
        else await navigator.clipboard.writeText(await text);
        setCopied(true); window.setTimeout(onClose, 700);
      } catch {
        try { await navigator.clipboard.writeText(await text); setCopied(true); window.setTimeout(onClose, 700); } catch { onClose(); }
      }
    }
  };

  if (asking) return <ArchiveDeleteAsk id={summary.id} name={summary.title} onClose={onClose} onDone={() => { onRemoved(summary.id); onClose(); }} />;
  return <>
    <button type="button" className={talk.pressDim} aria-label="닫기" onClick={onClose} data-files-menu-dim="" />
    <div ref={menu} className={talk.menu} role="menu" aria-label={`${summary.title} 메뉴`} data-files-menu="" style={{ left: Math.max(EDGE, rect.left), ...(place ?? {}), visibility: place ? undefined : "hidden" }}>
      {actions.map((action) => { const Icon = ICON[action]; return <button key={action} type="button" role="menuitem" className={action === "delete" ? talk.menuDanger : undefined} onClick={() => void act(action)} data-files-menu-item={action}>
        <Icon aria-hidden="true" />{action === "copy" && copied ? ARCHIVE_COPIED : ARCHIVE_ACTION_LABEL[action]}
      </button>; })}
    </div>
  </>;
}

/** 지우기 — 한 번 묻는다(R-FILE-2). 가운데 창(실측 3-8 모양): 제목 = 묻는 말 · 본문 = 파일 이름 · 왼쪽 취소 · 오른쪽 지우기(빨강). 못 지우면 본문이 그 까닭 한 줄로 */
export function ArchiveDeleteAsk({ id, name, onClose, onDone }: { id: string; name: string; onClose(): void; onDone(): void }) {
  const ref = useDialogFocus<HTMLDivElement>(true, { onEscape: onClose });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const yes = async () => {
    setBusy(true);
    const ok = await fetch(`/api/artifacts/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" }).then((response) => response.ok || response.status === 404).catch(() => false);
    setBusy(false);
    if (ok) onDone(); else setFailed(true);
  };
  return <>
    <button type="button" className={talk.rewindScrim} aria-label="닫기" onClick={onClose} />
    <div ref={ref} className={talk.rewind} role="alertdialog" aria-modal="true" aria-labelledby="files-delete-title" aria-describedby="files-delete-body" data-files-delete-ask="">
      <strong id="files-delete-title">{archiveDeleteAsk(1)}</strong>
      <p id="files-delete-body" role={failed ? "alert" : undefined}>{failed ? ARCHIVE_DELETE_FAILED : name}</p>
      <div className={talk.rewindRow}>
        <button type="button" onClick={onClose} data-files-delete-no="">취소</button>
        <button type="button" className={talk.rewindYes} disabled={busy} onClick={() => void yes()} data-files-delete-yes="">지우기</button>
      </div>
    </div>
  </>;
}
