"use client";

import { ChevronRight, KeyRound } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppButton } from "./app-button";
import { askConfirm } from "./confirm-dialog";
import { TalkSheet } from "./talk-sheet";
import type { TransferStep, TransferView } from "../lib/agent/vault-phone/transfer-flow";
import { RESET_WARNING, TRANSFER_FAIL, TRANSFER_TEXT, VAULT_DAYS, lastUsed, vaultLine } from "../lib/agent/vault-phone/sheet-text";
import { appDeviceId } from "../lib/native-push";
import {
  cancelVaultTransfer, makeVaultKey, pendingVaultTransfer, receiveVaultKey, removeVaultDevice, sendVaultKey, setVaultDays, turnVaultOff, turnVaultOffEverywhere,
  vaultDevices, vaultStatus, type VaultDevice, type VaultStatus,
} from "../lib/native-vault";
import styles from "./phone-vault.module.css";
import { useBackLayer } from "../lib/client/back-stack";

/*
 * 연결 화면 맨 위 '휴대폰 금고' 줄 + 설정 시트 + 새 기기 옮기기 카드(명세 06 7-1 ~ 7-3 · 03 3-7 · 3-8).
 *   줄     '휴대폰 금고 켜짐 · M월 D일까지' / '휴대폰 금고 꺼짐' / '서버 금고 사용 중' — 누르면 시트(대입: components/talk-sheet.tsx 아래 시트)
 *   시트   허락 기간 1 · 3 · 7 · 14 · 30일(앱만 — 확인 창 + 생체) · 접근 끄기 · 기기 목록 [이 기기 빼기] · 새 열쇠 만들기(경고) · [모든 기기 금고 접근 끄기](웹에서도)
 *   단추는 공통 AppButton(agent-board 규칙) — className 은 자리 · 줄 배치만, 모양 값(C-11 · A-8)은 phone-vault.module.css 의 자리 규칙으로
 *   옮기기 새 휴대폰: 코드를 보여 준다 · 옛 휴대폰: 알림을 누르거나 앱을 열면 승인 카드 → 앱 확인 창 + 생체 → 코드 입력 창(앱)
 * 대입: 23 문서 C-11(시트 줄 묶음) · A-8(옮기기 카드) · C-8(문구, 참고 앱 → 오늘창업). 스위치(PHONE_VAULT_ENABLED)가 꺼져 있으면 줄이 없다.
 */
type Card = { kind: "approve"; transfer: TransferView } | { kind: "step"; id: string; title: string; body?: string; code?: string } | { kind: "end"; title: string; body?: string };

export function PhoneVaultLine({ transferId }: { transferId: string | null }) {
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<VaultDevice[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  // 안드로이드 뒤로 단추(lib/client/back-stack.ts)
  useBackLayer(Boolean(card), () => { if (card?.kind === "step") void cancelVaultTransfer(card.id); else setCard(null); }); // 카드의 [나중에] · [취소] · [확인]과 같다
  const reload = useCallback(async () => { const next = await vaultStatus(); setStatus(next); return next; }, []);

  // 옛 휴대폰 — 알림(transfer_request)을 눌렀거나 앱을 열었을 때 승인을 기다리는 옮기기가 있으면 카드
  useEffect(() => {
    void (async () => {
      const next = await reload();
      if (!next?.inApp || !next.keyId || next.deviceKeyId !== next.keyId) return;
      const transfer = await pendingVaultTransfer(transferId);
      if (transfer) setCard({ kind: "approve", transfer });
    })();
  }, [reload, transferId]);

  useEffect(() => { if (open) void vaultDevices().then(setDevices); }, [open]);
  if (!status) return null;

  const run = async (work: () => Promise<boolean>, failText: string) => {
    if (busy) return;
    setBusy(true); setError(null);
    if (!(await work())) setError(failText);
    await reload();
    setBusy(false);
  };
  const onStep = (step: TransferStep) => {
    if (step.step === "waiting") setCard({ kind: "step", id: step.id, title: TRANSFER_TEXT.waitTitle, body: TRANSFER_TEXT.waitBody });
    if (step.step === "code") setCard({ kind: "step", id: step.id, title: TRANSFER_TEXT.codeTitle, body: TRANSFER_TEXT.typeBody, code: step.code });
    if (step.step === "typeCode") setCard({ kind: "step", id: step.id, title: TRANSFER_TEXT.codeTitle, body: TRANSFER_TEXT.codeBody });
    if (step.step === "sent") setCard({ kind: "step", id: step.id, title: TRANSFER_TEXT.receiving });
    if (step.step === "end") setCard(step.result === "done"
      ? { kind: "end", title: status.deviceKeyId ? TRANSFER_TEXT.shared : TRANSFER_TEXT.ready }
      : { kind: "end", title: TRANSFER_FAIL[step.result], body: step.result === "cancelled" || step.result === "expired" ? "이 기기에서 다시 시작하세요." : undefined });
  };
  const receive = async () => { setOpen(false); await receiveVaultKey(status, onStep).catch(() => onStep({ step: "end", result: "failed" })); await reload(); };
  const approve = async (transfer: TransferView) => { await sendVaultKey(status.userId, transfer, onStep).catch(() => onStep({ step: "end", result: "failed" })); };
  const confirmDanger = (title: string, message: string, confirmLabel: string) => askConfirm({ title, message, confirmLabel, danger: true });
  const mine = appDeviceId();

  return <>
    <AppButton variant="soft" className={styles.line} onClick={() => setOpen(true)} data-phone-vault-line={status.line}>
      <KeyRound className={styles.lineIcon} aria-hidden="true" />
      <span className={styles.lineText}>{vaultLine(status)}</span>
      <ChevronRight className={styles.chev} aria-hidden="true" />
    </AppButton>

    <TalkSheet name="phone-vault" title="휴대폰 금고" open={open} onClose={() => setOpen(false)}>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {status.waiting && <section className={styles.group}>
        <div className={styles.rows}>
          <p className={styles.row}>{TRANSFER_TEXT.searching}</p>
          <AppButton variant="text" className={styles.row} onClick={() => void receive()} disabled={busy} data-vault-receive>다른 기기에서 옮겨 오기</AppButton>
        </div>
      </section>}
      {status.keyId && <section className={styles.group} aria-label="허락 기간">
        <h3 className={styles.groupLabel}>허락 기간</h3>
        <div className={styles.rows}>
          <div className={styles.days} role="group" aria-label="허락 기간">
            {VAULT_DAYS.map((days) => <AppButton key={days} variant="secondary" size="small" className={styles.day} aria-pressed={status.line === "on" && status.days === days} disabled={!status.inApp || status.waiting || busy}
              onClick={() => void run(() => setVaultDays(status.userId, days), "기간을 바꾸지 못했어요. 다시 눌러 주세요.")} data-vault-days={days}>{days}일</AppButton>)}
          </div>
          {!status.inApp && <p className={styles.note}>기간은 휴대폰 앱에서 바꿀 수 있어요.</p>}
          {status.line === "on" && <AppButton variant="danger" className={`${styles.row} ${styles.danger}`} disabled={busy} data-vault-off
            onClick={() => void (async () => { if (await confirmDanger("접근 끄기", "작업 서버가 금고 열쇠를 더는 쓰지 않아요. 다시 켜려면 휴대폰 앱에서 허락해 주세요.", "끄기")) await run(() => turnVaultOff(status.userId), "끄지 못했어요. 다시 눌러 주세요."); })()}>접근 끄기</AppButton>}
        </div>
      </section>}
      <section className={styles.group} aria-label="기기">
        <h3 className={styles.groupLabel}>기기</h3>
        <div className={styles.rows} data-vault-devices>
          {devices === null ? <p className={styles.row}><span className={styles.rowSub}>불러오는 중이에요</span></p>
            : devices.length === 0 ? <p className={styles.row}><span className={styles.rowSub}>앱으로 연 기기가 아직 없어요</span></p>
            : devices.map((device) => <div key={device.deviceId} className={styles.row}>
              <span className={styles.rowText}><span>{device.platform === "ios" ? "아이폰" : "안드로이드"}</span><span className={styles.rowSub}>{lastUsed(device.lastSeenAt)}</span></span>
              {device.deviceId === mine && <span className={styles.mine}>이 기기</span>}
              <AppButton variant="secondary" size="small" className={styles.small} disabled={busy} data-vault-remove={device.deviceId}
                onClick={() => void (async () => { if (await confirmDanger("이 기기 빼기", "빼면 그 기기로 알림 · 열쇠 옮기기 요청이 가지 않아요.", "빼기")) await run(async () => { const ok = await removeVaultDevice(device.deviceId); setDevices(await vaultDevices()); return ok; }, "빼지 못했어요. 다시 눌러 주세요."); })()}>이 기기 빼기</AppButton>
            </div>)}
        </div>
      </section>
      {status.inApp && !status.waiting && <section className={styles.group} aria-label="열쇠">
        <div className={styles.rows}>
          <AppButton variant={status.keyId ? "danger" : "text"} className={`${styles.row} ${status.keyId ? styles.danger : ""}`} disabled={busy} data-vault-new-key
            onClick={() => void (async () => {
              if (status.keyId && !(await confirmDanger("새 열쇠 만들기", RESET_WARNING, "새 열쇠 만들기"))) return;
              await run(() => makeVaultKey(status.userId, Boolean(status.keyId)), "열쇠를 만들지 못했어요. 다시 해 주세요.");
            })()}>{status.keyId ? "새 열쇠 만들기" : "휴대폰 금고로 바꾸기"}</AppButton>
        </div>
      </section>}
      {status.keyId && <AppButton variant="danger" size="large" className={styles.bottom} disabled={busy} data-vault-off-all
        onClick={() => void (async () => { if (await confirmDanger("모든 기기 금고 접근 끄기", "휴대폰을 잃어버렸다면 눌러 주세요. 작업 서버가 금고 열쇠를 바로 버려요. 다시 켜려면 휴대폰 앱에서 허락해 주세요.", "모두 끄기")) await run(turnVaultOffEverywhere, "끄지 못했어요. 다시 눌러 주세요."); })()}>모든 기기 금고 접근 끄기</AppButton>}
    </TalkSheet>

    {card && <div className={styles.dim} data-vault-transfer-card={card.kind}>
      <div className={styles.card} role="dialog" aria-modal="true" aria-label={card.kind === "approve" ? TRANSFER_TEXT.approveTitle : card.title}>
        <span className={styles.keyTile}><KeyRound size={26} aria-hidden="true" /></span>
        {card.kind === "approve" ? <>
          <h2 className={styles.cardTitle}>{TRANSFER_TEXT.approveTitle}</h2>
          <p className={styles.cardText}>{TRANSFER_TEXT.approveBody}</p>
          <AppButton variant="primary" className={styles.primary} onClick={() => void approve(card.transfer)}>승인</AppButton>
          <AppButton variant="secondary" className={styles.secondary} onClick={() => setCard(null)}>나중에</AppButton>
        </> : <>
          <h2 className={styles.cardTitle}>{card.title}</h2>
          {card.body && <p className={styles.cardText}>{card.body}</p>}
          {card.kind === "step" && card.code && <>
            <div className={styles.code} role="group" aria-label="6자리 코드">{card.code.split("").map((digit, index) => <span key={index}>{digit}</span>)}</div>
            <p className={styles.warn}>{TRANSFER_TEXT.warn}</p>
          </>}
          {card.kind === "step" && <AppButton variant="secondary" className={styles.secondary} onClick={() => void cancelVaultTransfer(card.id)}>취소</AppButton>}
          {card.kind === "end" && <AppButton variant="primary" className={styles.primary} onClick={() => setCard(null)}>확인</AppButton>}
        </>}
      </div>
    </div>}
  </>;
}
