"use client";

import { cloneElement, isValidElement, useEffect, useState, type ReactElement } from "react";
import { ACCOUNT_CONSENT_KINDS, HOMEPAGE_PHOTO_CONSENT_LINE, MARKETING_CONSENT_LINE, consentDay, marketingResultLine, type ConsentRow } from "../../lib/consent/account-consents";
import rowStyles from "../ai-consent/ai-consent-row.module.css";
import styles from "./account-consents.module.css";
import { loadAccountProfile } from "./use-account-profile";
import { useT } from "../../lib/i18n/client";

/*
 * 내 계정 › 동의 — 동의 종류 × 상태 × 바꾼 때를 한 표로(표: lib/consent/account-consents.ts). 줄 모양은 AI 국외 이전 줄(AiConsentRow)과 같다.
 * 동의한 적 없는 줄에는 상태 글을 적지 않는다 — 옆 단추(동의하기 · 번호 등록)가 이미 말한다(2026-12-28). 껐던 줄은 바꾼 날짜와 함께 보인다
 *   필수(이용약관 · 개인정보)  상태 + 동의한 때 + 전문 보기. 단추 없음(끄는 길은 회원 탈퇴)
 *   AI 국외 이전             이미 있는 줄(AiConsentRow) 그대로 — 켤 때는 안내 카드가 먼저 뜬다(동의 전에는 AI 에 아무것도 보내지 않는다). 여기서는 동의 길을 직접 부르지 않는다
 *   진행 단계 안내 문자        번호를 등록한 계정이면 켜고 끄기(/api/account/alerts), 아니면 등록하는 화면으로
 *   광고성 정보 수신           켜고 끄기(/api/account/consents) — 바꾼 뒤 보내는 곳 · 날짜 · 결과 한 줄
 *   홈페이지 AI 사진 구글 전송  켜고 끄기(표에 적힌 길 /api/consent/homepage-photos) — 받는 곳 · 나라 한 줄과 전문 보기. 서버가 줄을 줄 때만 그린다(기능 꺼짐 · 기록 없음이면 없다)
 */
type Busy = "stage-alerts" | "marketing" | "homepage-photos" | null;

export function AccountConsents({ ai }: { ai: ReactElement<{ docHref?: string }> }) {
  const tr = useT();
  const [rows, setRows] = useState<ConsentRow[] | "failed" | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [notes, setNotes] = useState<Partial<Record<ConsentRow["id"], string>>>({});

  useEffect(() => {
    let alive = true;
    void loadAccountProfile().then((profile) => { if (alive) setRows(profile === "failed" ? "failed" : profile.consents); });
    return () => { alive = false; };
  }, []);

  // 광고 알림의 수신거부 길(/plan/me?to=consents — lib/push/notice-sync.ts)로 들어오면 표를 그린 뒤 이 칸으로 내려 준다
  const loaded = Array.isArray(rows);
  useEffect(() => {
    if (loaded && new URLSearchParams(window.location.search).get("to") === "consents") document.getElementById("me-consents")?.scrollIntoView({ block: "start" });
  }, [loaded]);

  const replace = (row: ConsentRow) => setRows((current) => (Array.isArray(current) ? current.map((item) => (item.id === row.id ? { ...item, ...row } : item)) : current));
  const note = (id: ConsentRow["id"], text: string) => setNotes((current) => ({ ...current, [id]: text }));

  const setMarketing = async (agreed: boolean) => {
    setBusy("marketing");
    const response = await fetch("/api/account/consents", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "marketing", agreed }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { consent?: ConsentRow; error?: { message?: string } } | null;
    if (response?.ok && body?.consent) { replace(body.consent); note("marketing", marketingResultLine(body.consent)); }
    else note("marketing", body?.error?.message ?? tr("consents.failed"));
    setBusy(null);
  };
  const setPhotos = async (kind: { change: string }, agreed: boolean) => {
    setBusy("homepage-photos");
    const response = await fetch(kind.change, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agreed }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { consent?: ConsentRow; error?: { message?: string } } | null;
    if (response?.ok && body?.consent) { replace(body.consent); note("homepage-photos", body.consent.agreed ? tr("consents.photo.on") : tr("consents.photo.off")); }
    else note("homepage-photos", body?.error?.message ?? tr("consents.failed"));
    setBusy(null);
  };
  const setStage = async (enabled: boolean) => {
    setBusy("stage-alerts");
    const response = await fetch("/api/account/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "toggle", enabled }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { contact?: { agreedAt: string; enabled: boolean } | null; error?: { message?: string } } | null;
    if (response?.ok && body?.contact) {
      replace({ id: "stage-alerts", agreed: body.contact.enabled, at: body.contact.enabled ? body.contact.agreedAt : new Date().toISOString(), registered: true });
      note("stage-alerts", body.contact.enabled ? tr("consents.stage.on") : tr("consents.stage.off"));
    } else note("stage-alerts", body?.error?.message ?? tr("consents.failed"));
    setBusy(null);
  };

  if (rows === null) return <p className={styles.status} role="status">{tr("consents.loading")}</p>;
  if (rows === "failed") return <p className={styles.status} role="alert">{tr("consents.loadFailed")}</p>;

  return <div className={styles.list} data-account-consents="">
    {ACCOUNT_CONSENT_KINDS.map((kind) => {
      if (kind.id === "ai-transfer") return <div key={kind.id} data-consent-kind={kind.id}>{isValidElement(ai) ? cloneElement(ai, { docHref: kind.doc }) : ai}</div>;
      const row = rows.find((item) => item.id === kind.id);
      if (!row) return null;
      const day = consentDay(row.at);
      const state = row.agreed ? (day ? tr("consents.agreed.on", { day }) : tr("consents.agreed")) : (day ? tr("consents.not.on", { day }) : null);
      const action = kind.required ? null
        : kind.id === "stage-alerts" && !row.registered ? <a className={rowStyles.button} href={kind.doc} data-consent-action="register">{tr("consents.register")}</a>
        : <button type="button" className={rowStyles.button} disabled={busy === kind.id} data-consent-action={row.agreed ? "withdraw" : "agree"}
            onClick={() => void (kind.id === "marketing" ? setMarketing(!row.agreed) : kind.id === "homepage-photos" ? setPhotos(kind, !row.agreed) : setStage(!row.agreed))}>{row.agreed ? tr("consents.withdraw") : tr("consents.agree")}</button>;
      return <div key={kind.id} className={rowStyles.row} data-consent-kind={kind.id} data-consent-state={row.agreed ? "agreed" : "not"}>
        <span className={rowStyles.text}>
          <b>{kind.label}</b>
          {state && <span>{kind.required ? tr("consents.required", { state }) : state}</span>}
          {kind.id === "marketing" && <span className={rowStyles.note}>{MARKETING_CONSENT_LINE}</span>}
          {kind.id === "homepage-photos" && <span className={rowStyles.note}>{HOMEPAGE_PHOTO_CONSENT_LINE}</span>}
          {notes[kind.id] && <span className={rowStyles.note} role="status">{notes[kind.id]}</span>}
          {kind.doc && !(kind.id === "stage-alerts" && !row.registered) && <a className={rowStyles.doc} href={kind.doc}>{tr("consents.doc")}</a>}
        </span>
        {action}
      </div>;
    })}
  </div>;
}
