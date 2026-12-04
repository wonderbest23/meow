"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { ConnectionSettingsView } from "../../../lib/agent/connection-settings-api";
import type { ConnectionAudience, ConnectionKind, ConnectionMode } from "../../../lib/agent/connection-settings";
import { ChoiceSheet } from "./ChoiceSheet";
import { ConnectionGlyph } from "./ConnectionGlyph";
import styles from "./settings-detail.module.css";

/*
 * 연결 상세 — 권한(행동 × 알아서 · 묻기 · 끄기) + 공유(말하지 않음 · 공개 범위에 따라). 참고 앱 앱 코드 사실(명세 03 113 · 118줄)의 두 저장 동작을 손님 손으로만.
 * 줄을 누르면 고르는 시트 → 고르면 바로 저장(PUT). 저장이 안 되면 앞의 값으로 되돌리고 한 줄로 알린다(됐다고 보이지 않게).
 * 대입: 명세 23 C-11 '연결 상세'(머리 = 큰 아이콘 타일 16 + 이름 18 · 권한 줄 = phone_region_row + glyph 24 + 오른쪽 값 + 꺾쇠).
 */
export function ConnectionSettingsDetail({ initial }: { initial: ConnectionSettingsView }) {
  const [view, setView] = useState(initial);
  const [open, setOpen] = useState<ConnectionKind | "sharing" | null>(null);
  const [note, setNote] = useState<"saved" | "failed" | string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => setOpen(null), []);
  useEffect(() => { setView(initial); }, [initial]);

  const save = async (url: string, body: Record<string, string>) => {
    setBusy(true); setNote(null);
    const result = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(async (res) => ({ ok: res.ok, body: await res.json().catch(() => null) as (ConnectionSettingsView & { error?: { message?: string } }) | null })).catch(() => ({ ok: false, body: null }));
    setBusy(false);
    if (result.ok && result.body?.connection) { setView(result.body); setNote("saved"); }
    else setNote(result.body?.error?.message ?? "failed");
  };
  const pickMode = (kind: ConnectionKind, mode: ConnectionMode) => { setOpen(null); void save(`/api/agent/connections/${encodeURIComponent(view.connection.id)}/permissions`, { kind, mode }); };
  const pickAudience = (audience: ConnectionAudience) => { setOpen(null); void save(`/api/agent/sharing/connections/${encodeURIComponent(view.connection.id)}`, { audience }); };
  const row = open && open !== "sharing" ? view.permissions.find((item) => item.kind === open) : null;
  const audience = view.sharing.options.find((item) => item.id === view.sharing.audience)!;

  return <div data-connection-settings={view.connection.id} aria-busy={busy || undefined}>
    <div className={styles.head}>
      <span className={styles.headTile} aria-hidden="true">{view.connection.name.slice(0, 1)}</span>
      <span className={styles.headText}><b>{view.connection.name}</b><span>{view.connection.summary}</span></span>
    </div>
    <h2 className={styles.groupLabel}>이 연결에서 할 수 있는 일</h2>
    <div className={`${styles.card} ${styles.rows}`}>
      {view.permissions.map((item) => <button key={item.kind} type="button" className={styles.row} onClick={() => setOpen(item.kind)} disabled={busy} data-permission={item.kind} data-mode={item.mode}>
        <ConnectionGlyph name={item.glyph} className={styles.glyph} />
        <span className={styles.label}>{item.label}</span>
        <span className={styles.value}>{item.modeLabel}</span>
        <ChevronRight className={styles.chev} aria-hidden="true" />
      </button>)}
    </div>
    <p className={styles.note}>정하지 않은 일은 하기 전에 먼저 물어요. 결제 · 송금 · 최종 제출 · 지우기는 알아서 하지 않아요.</p>
    <h2 className={styles.groupLabel}>다른 사람에게 말하기</h2>
    <div className={`${styles.card} ${styles.rows}`}>
      <button type="button" className={styles.row} onClick={() => setOpen("sharing")} disabled={busy} data-sharing={view.sharing.audience}>
        <ConnectionGlyph name="shield" className={styles.glyph} />
        <span className={styles.label}>알게 된 내용</span>
        <span className={styles.value}>{audience.label}</span>
        <ChevronRight className={styles.chev} aria-hidden="true" />
      </button>
    </div>
    <p className={styles.note}>{view.sharing.note}</p>
    <p className={styles.status} role="status" data-failed={note && note !== "saved" ? "" : undefined}>{note === "saved" ? "저장했어요" : note === "failed" ? "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." : note ?? ""}</p>
    {row ? <ChoiceSheet title={row.label} line={`${view.connection.name}에서 이 일을 할 때`} options={row.modes} value={row.mode} onPick={(mode) => pickMode(row.kind, mode)} onClose={close} /> : null}
    {open === "sharing" ? <ChoiceSheet title="알게 된 내용" line={`${view.connection.name}으로 알게 된 내용을 다른 사람에게`} options={view.sharing.options} value={view.sharing.audience} onPick={pickAudience} onClose={close} /> : null}
  </div>;
}
