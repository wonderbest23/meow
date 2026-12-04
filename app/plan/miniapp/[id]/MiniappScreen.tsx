"use client";

import { useState } from "react";
import { useDialogFocus } from "../../../../components/use-dialog-focus";
import talk from "../../talk/talk.module.css";
import { useRouter } from "next/navigation";
import { MessageCircle, MinusCircle, PencilLine, Trash2 } from "lucide-react";
import { MiniappFrame } from "../../../../components/miniapp-frame";
import { TalkSheet } from "../../../../components/talk-sheet";
import { TALK_PARTNER } from "../../talk/talk-partner";
import { TalkFrame } from "../../talk/TalkFrame";
import { ArchiveDeleteAsk } from "../../files/FileMenu";
import frame from "../../talk/frame.module.css";
import styles from "./miniapp-screen.module.css";

/*
 * 미니앱 화면 — 참고 앱 실측 12-8(값: lib/artifacts/measured.ts miniappScreen · miniappMenu · miniapp-screen.module.css).
 *   머리줄  왼쪽 ☰ 원 44(서랍 — 대화와 같은 틀) · 가운데 캐릭터 44(이름 알약 없음) · 오른쪽 ⋯ 원 44. 아래 탭 줄 없음(TalkFrame variant="miniapp")
 *   본문    가둔 틀(두 겹 sandbox · srcdoc — components/miniapp-frame.tsx). 저장 칸은 이 계정 서버에(/api/artifacts/[id]/state)
 *   ⋯ 시트  위에 아이콘 타일 + 이름 19 굵게 + '미니앱' 회색 → 줄 4개(40 · 선 아이콘 + 글 17): 이름 바꾸기 · 오늘창업과 이 미니앱 고치기 · 탭에서 빼기 · 삭제(빨강)
 *           '고치기'는 대화로 간다(실측). 삭제는 보관함과 같은 한 번 묻기(R-FILE-2) 뒤 보관함으로.
 *           이름 바꾸기 = 가운데 창(대입: 되돌리기 확인창 실측 3-8 모양 + 입력칸은 대화 입력창 실측 값) → PATCH /api/artifacts/[id] { title }
 *           탭에서 빼기 = 서랍의 미니앱 줄(실측 12-1-a)에서 뺀다(PATCH { inTab: false }) · 빠져 있으면 같은 자리 '탭에 넣기'(대입: 같은 줄 모양)
 * 대입 값: 본문이 머리줄 아래에서 시작하는 틈 12(머리줄 위 여백과 같게).
 * 규칙 시험: scripts/artifacts-archive.test.ts · scripts/ui-rules.mjs ⑳(scripts/ui-rules-archive.mjs)
 */
export const MINIAPP_MENU_ROWS = [
  { key: "rename", label: "이름 바꾸기", icon: PencilLine },
  { key: "edit", label: `${TALK_PARTNER}과 이 미니앱 고치기`, icon: MessageCircle },
  { key: "untab", label: "탭에서 빼기", icon: MinusCircle },
  { key: "delete", label: "삭제", icon: Trash2 },
] as const;

export default function MiniappScreen({ id, title: first, icon, planId, html, state, inTab: tabbed }: { id: string; title: string; icon: string | null; planId: string | null; html: string; state: Record<string, string>; inTab: boolean }) {
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(first);
  const [inTab, setInTab] = useState(tabbed);
  const more = <button type="button" className={frame.round} aria-label="미니앱 메뉴" aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu(true)} data-miniapp-more="">
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="6" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="18" cy="12" r="1.6" /></svg>
  </button>;
  const head = <div className={styles.head} data-miniapp-menu-head="">
    <span className={styles.tile} aria-hidden="true">{icon ?? "📱"}</span>
    <span className={styles.headText}><b className={styles.name}>{title}</b><span className={styles.kind}>미니앱</span></span>
  </div>;
  const act = (key: (typeof MINIAPP_MENU_ROWS)[number]["key"]) => {
    if (key === "edit") { setMenu(false); router.push(planId ? `/plan/talk?planId=${encodeURIComponent(planId)}` : "/plan/talk"); }
    if (key === "delete") { setMenu(false); setAsking(true); }
    if (key === "rename") { setMenu(false); setRenaming(true); }
    if (key === "untab") { setMenu(false); void patchArtifact(id, { inTab: !inTab }).then((done) => { if (done) setInTab(done.inTab); }); }
  };
  return <TalkFrame title={title} state="thread" variant="miniapp" right={more}>
    <div className={styles.body} data-miniapp-screen="">
      <MiniappFrame html={html} initialState={state} artifactId={id} title={title} className={styles.frame} />
    </div>
    <TalkSheet name="miniapp-menu" title={`${title} 메뉴`} open={menu} onClose={() => setMenu(false)} head={head}>
      <nav className={styles.rows} aria-label="미니앱 메뉴">
        {MINIAPP_MENU_ROWS.map((row) => { const Icon = row.icon; return <button key={row.key} type="button" className={styles.row} data-danger={row.key === "delete" ? "" : undefined} onClick={() => act(row.key)} data-miniapp-menu-row={row.key}>
          <Icon aria-hidden="true" strokeWidth={1.6} />{row.key === "untab" && !inTab ? "탭에 넣기" : row.label}
        </button>; })}
      </nav>
    </TalkSheet>
    {renaming && <RenameDialog id={id} title={title} onClose={() => setRenaming(false)} onDone={(next) => { setTitle(next); setRenaming(false); router.refresh(); }} />}
    {asking && <ArchiveDeleteAsk id={id} name={title} onClose={() => setAsking(false)} onDone={() => router.replace("/plan/files")} />}
  </TalkFrame>;
}

/** 이름 · 탭 바꾸기(PATCH /api/artifacts/[id]) — 바뀐 요약, 못 바꾸면 null */
export async function patchArtifact(id: string, change: { title?: string; inTab?: boolean }): Promise<{ title: string; inTab: boolean } | null> {
  const response = await fetch(`/api/artifacts/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change), credentials: "same-origin" }).catch(() => null);
  const body = response?.ok ? await response.json().catch(() => null) as { artifact?: { title: string; inTab: boolean } } | null : null;
  return body?.artifact ?? null;
}

/** 이름 바꾸기 — 가운데 창(대입: 실측 3-8 확인창) · 입력칸(대입: 대화 입력창 실측 #EAEAEA · r24 · 48) · 왼쪽 취소 · 오른쪽 바꾸기 */
function RenameDialog({ id, title, onClose, onDone }: { id: string; title: string; onClose(): void; onDone(title: string): void }) {
  const ref = useDialogFocus<HTMLDivElement>(true, { onEscape: onClose });
  const [value, setValue] = useState(title);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const next = value.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!next) return;
    setBusy(true);
    const done = await patchArtifact(id, { title: next });
    setBusy(false);
    if (done) onDone(done.title); else setFailed(true);
  };
  return <>
    <button type="button" className={talk.rewindScrim} aria-label="닫기" onClick={onClose} />
    <div ref={ref} className={talk.rewind} role="dialog" aria-modal="true" aria-labelledby="miniapp-rename-title" data-miniapp-rename="">
      <strong id="miniapp-rename-title">이름 바꾸기</strong>
      <input className={styles.renameInput} value={value} maxLength={60} aria-label="미니앱 이름" onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void save(); }} />
      {failed && <p role="alert">바꾸지 못했어요. 잠시 뒤에 다시 해 주세요.</p>}
      <div className={talk.rewindRow}>
        <button type="button" onClick={onClose}>취소</button>
        <button type="button" disabled={busy || !value.trim()} onClick={() => void save()} data-miniapp-rename-save="">바꾸기</button>
      </div>
    </div>
  </>;
}
