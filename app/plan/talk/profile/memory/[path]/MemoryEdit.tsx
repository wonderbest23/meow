"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import profile from "../../profile.module.css";
import styles from "../../tabs.module.css";

/*
 * 기억 상세 오른쪽 위 ✎ 원 44(참고 앱 실측 12-2-h 자리) → 제목 · 본문을 고치는 화면(구현(앱 코드: edit_episode(path, title, content), 명세 05 [확인])).
 *   고치는 화면 모양은 상세와 같은 글 크기(제목 22 굵게 · 본문 17)의 입력칸 + 아래 [저장] 검정 알약 45(구현(대입: 한 일 빈 화면 알약)) · [취소].
 *   저장 = PATCH /api/talk/memories/[path](기존 길 그대로 · AI 없음) → 상세를 새로 읽는다.
 */
export function MemoryEdit({ path, title, content }: { path: string; title: string; content: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ title, content });
  const [state, setState] = useState<{ busy: boolean; message: string | null }>({ busy: false, message: null });
  const save = async () => {
    setState({ busy: true, message: null });
    const res = await fetch(`/api/talk/memories/${encodeURIComponent(path)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) }).catch(() => null);
    const body = res ? await res.json().catch(() => null) as { error?: { message?: string } } | null : null;
    if (!res?.ok) { setState({ busy: false, message: body?.error?.message ?? "연결이 고르지 않아 저장하지 못했어요. 다시 눌러 주세요." }); return; }
    setState({ busy: false, message: null }); setOpen(false); router.refresh();
  };
  return <>
    <button type="button" className={`${profile.back} ${styles.share}`} aria-label="기억 고치기" onClick={() => { setDraft({ title, content }); setOpen(true); }} data-memory-edit=""><Pencil size={22} strokeWidth={2} aria-hidden="true" /></button>
    {open && <div className={styles.editor} role="dialog" aria-modal="true" aria-label="기억 고치기" data-memory-editor="">
      <input className={styles.editorTitle} value={draft.title} maxLength={120} aria-label="제목" onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
      <textarea className={styles.editorBody} value={draft.content} aria-label="본문" onChange={(event) => setDraft({ ...draft, content: event.target.value })} />
      {state.message && <p className={styles.status} role="status">{state.message}</p>}
      <div className={styles.editorButtons}>
        <button type="button" className={styles.editorCancel} onClick={() => setOpen(false)} disabled={state.busy}>취소</button>
        <button type="button" className={styles.doneButton} onClick={() => void save()} disabled={state.busy || !draft.title.trim() || !draft.content.trim()} data-memory-editor-save="">저장</button>
      </div>
    </div>}
  </>;
}
