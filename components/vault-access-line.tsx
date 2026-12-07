"use client";

import { ChevronRight, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppButton } from "./app-button";
import { askConfirm } from "./confirm-dialog";
import { TalkSheet } from "./talk-sheet";
import { VAULT_DAYS } from "../lib/agent/vault-phone/sheet-text";
import { ACCESS_TEXT, accessLine, readAccessStatus, type AccessStatus } from "../lib/agent/vault-access-text";
import styles from "./phone-vault.module.css";

/*
 * 연결 화면 맨 위 '서버 금고 접근' 줄 + 설정 시트(작업표 03-L159 — 상태값 active · partial · none · off · 가장 이른 만료를 손님 화면에).
 *   줄     '서버 금고 접근 켜짐 · M월 D일까지' / '일부만 켜짐 · …' / '만료' / '꺼짐' — 누르면 시트
 *   시트   허락 기간 1 · 3 · 7 · 14 · 30일 칩(바로 적용) · 기간 안내 한 줄 · [접근 끄기](확인 창) 또는 [다시 켜기]
 * 구현(대입): 휴대폰 금고 줄 · 시트(components/phone-vault-sheet.tsx — 23 문서 C-11 시트 줄 묶음)의 부품 · CSS 를 그대로 쓴다. 새 모양 없음.
 * 서버 길: GET · POST /api/agent/vault-access(lib/agent/vault-access.ts — 운영자 + AGENT_VAULT_ACCESS_ENABLED, 아니면 404 → 줄 없음). 글: lib/agent/vault-access-text.ts
 */
const API = "/api/agent/vault-access";

async function load(): Promise<AccessStatus | null> {
  const res = await fetch(API, { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return null;
  return readAccessStatus(await res.json().catch(() => null));
}

export function VaultAccessLine() {
  const [status, setStatus] = useState<AccessStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => setStatus(await load()), []);
  useEffect(() => { void reload(); }, [reload]);
  if (!status) return null;

  const change = async (body: { op: "days"; days: number } | { op: "off" } | { op: "on" }) => {
    if (busy) return;
    setBusy(true); setError(null);
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const next = res?.ok ? readAccessStatus(await res.json().catch(() => null)) : null;
    if (next) setStatus(next); else { setError(ACCESS_TEXT.failed); await reload(); }
    setBusy(false);
  };
  const live = status.state === "active" || status.state === "partial";

  return <>
    <AppButton variant="soft" className={styles.line} onClick={() => setOpen(true)} data-vault-access-line={status.state}>
      <ShieldCheck className={styles.lineIcon} aria-hidden="true" />
      <span className={styles.lineText}>{accessLine(status)}</span>
      <ChevronRight className={styles.chev} aria-hidden="true" />
    </AppButton>

    <TalkSheet name="vault-access" title={ACCESS_TEXT.title} open={open} onClose={() => setOpen(false)}>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      <section className={styles.group} aria-label={ACCESS_TEXT.daysLabel}>
        <h3 className={styles.groupLabel}>{ACCESS_TEXT.daysLabel}</h3>
        <div className={styles.rows}>
          <div className={styles.days} role="group" aria-label={ACCESS_TEXT.daysLabel}>
            {VAULT_DAYS.map((days) => <AppButton key={days} variant="secondary" size="small" className={styles.day} aria-pressed={status.days === days} disabled={busy}
              onClick={() => void change({ op: "days", days })} data-vault-access-days={days}>{days}일</AppButton>)}
          </div>
          <p className={styles.note}>{ACCESS_TEXT.keepNote}</p>
          {!live
            ? <AppButton variant="text" className={styles.row} disabled={busy} data-vault-access-on onClick={() => void change({ op: "on" })}>{ACCESS_TEXT.on}</AppButton>
            : <AppButton variant="danger" className={`${styles.row} ${styles.danger}`} disabled={busy} data-vault-access-off
              onClick={() => void (async () => { if (await askConfirm({ title: ACCESS_TEXT.off, message: ACCESS_TEXT.offConfirm, confirmLabel: "끄기", danger: true })) await change({ op: "off" }); })()}>{ACCESS_TEXT.off}</AppButton>}
        </div>
      </section>
    </TalkSheet>
  </>;
}
