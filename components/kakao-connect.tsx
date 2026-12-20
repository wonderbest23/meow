"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, MessageCircle } from "lucide-react";
import { KAKAO_CONNECT, KAKAO_MENU, fillKakao } from "../lib/cs-kakao/copy";
import { kakaoCodeOf, kakaoLineOf, kakaoRequest } from "../lib/cs-kakao/failure";
import type { KakaoConnectionState } from "../lib/cs-kakao/server";
import { askConfirm, showCopyText } from "./confirm-dialog";
import styles from "./talktalk-connect.module.css";

/*
 * 홈페이지 편집기 '문의 알림 · 손님 문의'의 카카오톡 채널 연결 칸(lib/cs-kakao). 스위치가 꺼지면 길이 404 라 아무것도 그리지 않는다.
 *   연결 전: 한 줄 + [연결 시작](로그인한 계정만 — 받는 주소 · 헤더 값을 만든다)
 *   연결 뒤: 번호 붙은 걸음 아홉(카카오 쪽 준비) — 붙여넣을 값(받는 주소 · 헤더 이름 · 헤더 값 · 이벤트 이름)마다 보이는 이름표 · [복사] · 보내기 키 넣기 · 상태 한 줄 · [연결 끊기]
 *   비밀 값(헤더 값 · 열쇠가 든 받는 주소)은 가린 채 보이고 [보기](aria-pressed)로 잠깐 펼친다(data-secret-display).
 *   보내기 키(REST API 키)는 봉인해서만 두고 다시 보여 주지 않는다(넣은 칸은 저장하면 비운다). AI 를 부르지 않는다.
 * 메뉴 이름(KAKAO_MENU)은 카카오 화면에 적힌 그대로다. 한국어는 lib/cs-kakao/copy.ts 에서만 읽는다. 모양은 톡톡 연결 칸과 같은 CSS 를 쓴다.
 */
type Field = "url" | "headerName" | "headerValue" | "event";
/** 걸음 수 = 문구 표의 step 줄 수(화면 규칙이 이 값과 그린 걸음 수를 맞춰 본다) */
const STEP_COUNT = Object.keys(KAKAO_CONNECT).filter((name) => /^step\d+$/.test(name)).length;

export function KakaoConnect({ projectId, fixture }: { projectId: string | null; fixture?: KakaoConnectionState }) {
  const [state, setState] = useState<KakaoConnectionState | null>(fixture ?? null);
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState<Field | null>(null);
  const base = projectId ? `/api/projects/${encodeURIComponent(projectId)}/kakao` : null;

  useEffect(() => {
    if (fixture || !base) return;
    let alive = true;
    void kakaoRequest<{ kakao: KakaoConnectionState }>(base, "GET").then((data) => { if (alive) setState(data.kakao); }).catch(() => undefined);
    return () => { alive = false; };
  }, [base, fixture]);

  async function run(method: "POST" | "PUT" | "DELETE", body?: unknown, done?: string) {
    if (!base || busy || fixture) return;
    setBusy(true); setNote("");
    try {
      const data = await kakaoRequest<{ kakao: KakaoConnectionState }>(base, method, body);
      setState(data.kakao);
      if (done) setNote(done);
      if (method === "PUT") setKey("");
    } catch (error) {
      setNote(kakaoLineOf(error));
      if (kakaoCodeOf(error) === "KAKAO_OFF") setState(null);
    } finally { setBusy(false); }
  }

  async function copy(field: Field, value: string) {
    try { await navigator.clipboard.writeText(value); setCopied(field); window.setTimeout(() => setCopied(null), 1800); } catch { void showCopyText(value); }
  }

  async function disconnect() {
    if (!await askConfirm({ message: KAKAO_CONNECT.disconnectConfirm, confirmLabel: KAKAO_CONNECT.disconnectYes, danger: true })) return;
    await run("DELETE", undefined, KAKAO_CONNECT.disconnected);
  }

  if (!state) return null;
  const head = <p className={styles.title}><MessageCircle size={16} aria-hidden /><strong>{KAKAO_CONNECT.title}</strong>{state.connected && state.live ? <span className={styles.live} data-kakao-live="">{KAKAO_CONNECT.liveTag}</span> : null}</p>;

  if (!state.connected) return <section className={styles.box} data-kakao-connect="off">
    {head}
    <p className={styles.line}>{KAKAO_CONNECT.line}</p>
    <button type="button" className={styles.primary} disabled={busy} onClick={() => void run("POST")} data-kakao-start="">{KAKAO_CONNECT.start}</button>
    {note ? <p className={styles.note} role="status">{note}</p> : null}
  </section>;

  const row = (field: Field, label: string, value: string | null, secret = false) => value
    ? <ValueRow key={field} field={field} label={label} value={value} secret={secret} copied={copied === field} onCopy={() => void copy(field, value)} />
    : null;
  const step = (template: string) => <span>{fillKakao(template, KAKAO_MENU)}</span>;

  return <section className={styles.box} data-kakao-connect="on">
    {head}
    <p className={styles.line}>{state.live ? KAKAO_CONNECT.line : KAKAO_CONNECT.waiting}</p>
    <p className={styles.line}>{KAKAO_CONNECT.intro}</p>
    <ol className={styles.steps} data-kakao-steps={STEP_COUNT}>
      <li>{step(KAKAO_CONNECT.step1)}</li>
      <li>{step(KAKAO_CONNECT.step2)}</li>
      <li>{step(KAKAO_CONNECT.step3)}</li>
      <li>
        {step(KAKAO_CONNECT.step4)}
        {state.url && state.header ? <>
          {row("url", KAKAO_CONNECT.urlLabel, state.url, true)}
          {row("headerName", KAKAO_CONNECT.headerNameLabel, state.header.name)}
          {row("headerValue", KAKAO_CONNECT.headerValueLabel, state.header.value, true)}
        </> : <p className={styles.note} role="status">{KAKAO_CONNECT.unavailable}</p>}
      </li>
      <li>{step(KAKAO_CONNECT.step5)}</li>
      <li>
        {step(KAKAO_CONNECT.step6)}
        {row("event", KAKAO_CONNECT.eventLabel, state.eventName)}
      </li>
      <li>{step(KAKAO_CONNECT.step7)}</li>
      <li>
        {step(KAKAO_CONNECT.step8)}
        <form className={styles.keyRow} onSubmit={(event) => { event.preventDefault(); void run("PUT", { key }, KAKAO_CONNECT.keySaved); }}>
          <input className={styles.key} type={showKey ? "text" : "password"} value={key} onChange={(event) => setKey(event.target.value)} placeholder={KAKAO_CONNECT.keyPlaceholder} aria-label={KAKAO_CONNECT.keyLabel} autoComplete="off" spellCheck={false} data-kakao-key-input="" />
          <button type="button" className={styles.eye} onClick={() => setShowKey((shown) => !shown)} aria-label={showKey ? KAKAO_CONNECT.hideKey : KAKAO_CONNECT.showKey} aria-pressed={showKey} data-kakao-key-show="">{showKey ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}</button>
          <button type="submit" className={styles.secondary} disabled={busy || !key.trim()} data-kakao-key-save="">{KAKAO_CONNECT.saveKey}</button>
        </form>
        {state.key === "ok" ? <p className={styles.ok} data-kakao-key="ok"><Check size={14} aria-hidden />{KAKAO_CONNECT.keySaved}</p> : <p className={styles.warn} data-kakao-key={state.key}>{state.key === "invalid" ? KAKAO_CONNECT.keyInvalid : KAKAO_CONNECT.keyNeeded}</p>}
      </li>
      <li>{step(KAKAO_CONNECT.step9)}</li>
    </ol>
    {state.aiOn ? null : <p className={styles.line}>{KAKAO_CONNECT.aiOff}</p>}
    {note ? <p className={styles.note} role="status">{note}</p> : null}
    <button type="button" className={styles.text} disabled={busy} onClick={() => void disconnect()} data-kakao-disconnect="">{KAKAO_CONNECT.disconnect}</button>
  </section>;
}

/** 연결 값 한 줄 — 비밀 값(열쇠가 든 주소 · 헤더 값)은 줄마다 가림이 기본이고 [보기](aria-pressed)로만 펼친다(규칙 시험 rule-talktalk 37 · data-secret-display) */
function ValueRow({ field, label, value, secret, copied, onCopy }: { field: Field; label: string; value: string; secret: boolean; copied: boolean; onCopy: () => void }) {
  const [shown, setShown] = useState(false);
  return <div>
    <p className={styles.note} data-kakao-label={field}>{label}</p>
    <div className={styles.urlRow}>
      {secret
        ? <input className={styles.url} type={shown ? "text" : "password"} value={value} readOnly aria-label={label} autoComplete="off" onFocus={(event) => event.currentTarget.select()} data-kakao-value={field} data-secret-display={field} />
        : <input className={styles.url} type="text" value={value} readOnly aria-label={label} autoComplete="off" onFocus={(event) => event.currentTarget.select()} data-kakao-value={field} />}
      {secret ? <button type="button" className={styles.eye} onClick={() => setShown((open) => !open)} aria-label={`${label} ${shown ? KAKAO_CONNECT.hideValue : KAKAO_CONNECT.showValue}`} aria-pressed={shown} data-kakao-show={field}>{shown ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}</button> : null}
      <button type="button" className={styles.secondary} onClick={onCopy} aria-label={`${label} ${KAKAO_CONNECT.copy}`} data-kakao-copy={field} data-secret-copy={secret ? field : undefined}>{copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}{copied ? KAKAO_CONNECT.copied : KAKAO_CONNECT.copy}</button>
    </div>
  </div>;
}
