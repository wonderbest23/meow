"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { useBackLayer } from "../../../../../../lib/client/back-stack";
import { useT } from "../../../../../../lib/i18n/client";
import { memoryWhen } from "../../../../../../lib/talk/memory-view";
import { memoryDeleteText, profileHref } from "../../../../../../lib/talk/profile-view";
import { ProfileConfirm } from "../../ProfileConfirm";
import profile from "../../profile.module.css";
import styles from "../../tabs.module.css";

/*
 * 기억 상세 오른쪽 위 ✎ 원 44(참고 앱 실측 12-2-h 자리) → 제목 · 본문을 고치는 화면(구현(앱 코드: edit_episode(path, title, content), 명세 05 [확인])).
 *   머리 — 왼쪽 [취소] · 오른쪽 [지우기](휴지통 원) [저장](검정) — 참고 앱 2026-12-06 실측 085(값 lib/measured/registry.json profile/memoryEdit.*).
 *   그 아래 제목 칸(옅은 회색 · 48) · 날짜 줄(회색) · 본문.
 *   저장 = PATCH /api/talk/memories/[path](기존 길 그대로 · AI 없음) → 상세를 새로 읽는다.
 *   지우기 = 확인 창(ProfileConfirm — 취소 · 지우기) → [지우기]에서만 DELETE /api/talk/memories/[path](내 기억만 — 남의 번호면 404) → 기억 칸으로.
 * 고치는 화면은 뒤로 단추로 닫힌다(lib/client/back-stack.ts). 확인 창이 떠 있으면 확인 창이 먼저 닫힌다(모달 <dialog>).
 */
export function MemoryEdit({ path, title, content, at }: { path: string; title: string; content: string; at: string }) {
  const router = useRouter();
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [draft, setDraft] = useState({ title, content });
  const [state, setState] = useState<{ busy: boolean; message: string | null; deleteFailed: boolean }>({ busy: false, message: null, deleteFailed: false });
  useBackLayer(open, () => setOpen(false));
  const save = async () => {
    setState({ busy: true, message: null, deleteFailed: false });
    const res = await fetch(`/api/talk/memories/${encodeURIComponent(path)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) }).catch(() => null);
    const body = res ? await res.json().catch(() => null) as { error?: { message?: string } } | null : null;
    if (!res?.ok) { setState({ busy: false, message: body?.error?.message ?? tr("profile.edit.failed"), deleteFailed: false }); return; }
    setState({ busy: false, message: null, deleteFailed: false }); setOpen(false); router.refresh();
  };
  const remove = async () => {
    setState({ busy: true, message: null, deleteFailed: false });
    const res = await fetch(`/api/talk/memories/${encodeURIComponent(path)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) { setState({ busy: false, message: null, deleteFailed: true }); return; }
    setAsking(false); setOpen(false);
    router.replace(profileHref("memory"));
  };
  return <>
    <button type="button" className={`${profile.back} ${styles.share}`} aria-label={tr("profile.edit.open")} onClick={() => { setDraft({ title, content }); setOpen(true); }} data-memory-edit=""><Pencil size={22} strokeWidth={2} aria-hidden="true" /></button>
    {open && <div className={styles.editor} role="dialog" aria-modal="true" aria-label={tr("profile.edit.open")} data-memory-editor="">
      <div className={styles.editorHead}>
        <button type="button" onClick={() => setOpen(false)} disabled={state.busy} data-memory-editor-cancel="">{tr("profile.edit.cancel")}</button>
        <button type="button" className={styles.editorDelete} aria-label={tr("profile.edit.delete")} disabled={state.busy} data-memory-editor-delete="" onClick={() => setAsking(true)}><Trash2 size={20} strokeWidth={2} aria-hidden="true" /></button>
        <button type="button" onClick={() => void save()} disabled={state.busy || !draft.title.trim() || !draft.content.trim()} data-memory-editor-save="">{tr("profile.edit.save")}</button>
      </div>
      <input className={styles.editorTitle} value={draft.title} maxLength={120} aria-label={tr("profile.edit.title")} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
      <p className={styles.editorDate} data-memory-editor-date=""><time dateTime={at}>{memoryWhen(at)}</time></p>
      <textarea className={styles.editorBody} value={draft.content} aria-label={tr("profile.edit.body")} onChange={(event) => setDraft({ ...draft, content: event.target.value })} />
      {state.message && <p className={styles.status} role="status">{state.message}</p>}
    </div>}
    <ProfileConfirm open={asking} text={memoryDeleteText(title)} busy={state.busy} message={state.deleteFailed ? tr("profile.edit.deleteFailed") : null} onConfirm={() => void remove()} onCancel={() => setAsking(false)} />
  </>;
}
