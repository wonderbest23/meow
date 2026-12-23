"use client";

import { useEffect, useState } from "react";
import { ERASE_CANCEL, ERASE_FAILED, ERASE_OPTIONS_PATH, ERASE_ROWS, type EraseKind } from "../../../lib/prefs/erase-rows";
import { talkWrite } from "../../../lib/talk/history-sync";
import { forgetAllTalk } from "../../../lib/talk/storage";
import { MenuIcon } from "./MenuIcon";
import styles from "./my.module.css";
import { useBackLayer } from "../../../lib/client/back-stack";

/*
 * 내 설정의 '지우기' 줄 하나 — 줄(아이콘 + 이름, 실측 2-7)을 누르면 가운데 확인 창(실측 3-8 되돌리기 창과 같은 치수)이 한 번 묻는다.
 * 확인 창은 화면 토큰(--ui-*) 안에 그린다(fixed — 줄 카드 구분선은 CSS 에서 지움). [지우기]를 눌러야만 그 계정 안의 기록을 지우고, 대화 기록은 이 기기 저장소도 함께 지운다. 스위치 · 기능이 꺼져 있으면 줄 자체를 그리지 않는다.
 * 문구 · 길은 lib/prefs/erase-rows.ts 한 곳. 규칙 시험: scripts/erase-rows.test.ts · scripts/ui-rules.d/erase-rows.mjs
 * account: 이 화면의 주인(서버가 화면을 그릴 때 확인한 계정). 지우는 요청에 함께 싣는다(talkWrite) — 로그인이 다른 계정으로 바뀐 줄 모르는 옛 화면이면 서버가 받지 않고 화면이 스스로 새로 고친다(scripts/rule-device-talk-owner.test.ts 규칙 6)
 */
let options: Promise<Record<EraseKind, boolean>> | null = null;
const readOptions = () => (options ??= fetch(ERASE_OPTIONS_PATH, { cache: "no-store" })
  .then((response) => (response.ok ? response.json() : {}))
  .then((body: Partial<Record<EraseKind, unknown>>) => ({ talk: body.talk === true, offers: body.offers === true }))
  .catch(() => ({ talk: false, offers: false })));

export function EraseRow({ kind, account }: { kind: EraseKind; account: string | null }) {
  const row = ERASE_ROWS.find((item) => item.kind === kind)!;
  const [shown, setShown] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void readOptions().then((open) => { if (alive) setShown(open[kind]); });
    return () => { alive = false; };
  }, [kind]);

  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(asking, () => { if (!busy) setAsking(false); });
  useEffect(() => {
    if (!asking) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) setAsking(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [asking, busy]);

  if (!shown) return null;

  const erase = async () => {
    setBusy(true);
    const ok = await talkWrite(row.url, { method: "DELETE", headers: { "content-type": "application/json" } }, account).then((response) => response.ok).catch(() => false);
    if (ok && row.local === "talk") forgetAllTalk();
    setBusy(false);
    setAsking(false);
    setNote(ok ? row.done : ERASE_FAILED);
  };

  return <>
    <button type="button" className={styles.row} data-my-row={row.id} data-my-erase={row.kind} onClick={() => { setNote(null); setAsking(true); }}>
      <MenuIcon name="trash" className={styles.rowIcon} />
      <span className={styles.rowLabel} data-my-row-label="">{row.label}</span>
      {note && <span className={styles.eraseNote} role="status" data-my-erase-note="">{note}</span>}
    </button>
    {asking && <>
      <button type="button" className={styles.eraseScrim} aria-label={ERASE_CANCEL} onClick={() => { if (!busy) setAsking(false); }} data-my-erase-scrim="" />
      <div className={styles.eraseAsk} role="alertdialog" aria-modal="true" aria-labelledby={`${row.id}-title`} aria-describedby={`${row.id}-body`} data-my-erase-ask={row.kind}>
        <strong id={`${row.id}-title`}>{row.title}</strong>
        <p id={`${row.id}-body`}>{row.body}</p>
        <div className={styles.eraseButtons}>
          <button type="button" onClick={() => setAsking(false)} disabled={busy} data-my-erase-cancel="" autoFocus>{ERASE_CANCEL}</button>
          <button type="button" className={styles.eraseYes} onClick={() => void erase()} disabled={busy} data-my-erase-yes="">{row.yes}</button>
        </div>
      </div>
    </>}
  </>;
}
