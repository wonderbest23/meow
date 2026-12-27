"use client";

import Link from "next/link";
import { useState, type MouseEvent, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, CreditCard, Eye, EyeOff, Globe, KeyRound, Lock, Minimize2, Plug, ShieldCheck, Smartphone } from "lucide-react";
import { agentConnectionsHref } from "../lib/agent/links";
import { appHref } from "../lib/connect/apps";
import { withTalkReturn } from "../lib/connect/talk-return";
import { markTalkLeave } from "./use-talk-return";
import { useConnectRun, useConnections } from "./agent-connect";
import { CONNECT_SAFE_LINE } from "../lib/talk/connect-need";
import { REST_LOGIN_HINT, REST_OTP_WAIT, REST_SAID, REST_SUPERSEDED_TAIL, restDoneLine, type RestCard, type RestState } from "../lib/talk/cards-rest";
import { restVars } from "../lib/talk/cards-rest-vars";
import { VAULT_CARD_TEXT } from "../lib/agent/vault-login/card";
import { WAITING_RUN_SITE } from "../lib/agent/vault-login/items";
import { saveVaultLoginFromCard } from "./agent-vault-login-card";
import { SAFETY_NOTE_HREF } from "../lib/prefs/settings-menu";
import styles from "./talk-rest-cards.module.css";

/*
 * 대화 카드 나머지 — 값은 lib/talk/cards-rest-values.json 한 곳(CSS 는 var(--rc-*)만). 상태 · 말 · 제목 규칙은 lib/talk/cards-rest.ts.
 *   대기     금고 로그인(실측 12-10-a · 접기 12-10-d · '기억나지 않나요' 메뉴 12-10-b · 안내 상자 → 개인정보 안내 화면) · 인증 코드(대입: 로그인 카드 틀) · 결제 카드 등록(실측 12-20)
 *   답한 뒤  회색 알약 ✓ + 결과 한 줄(실측 12-1-e) · 대체됨 = 흐린 원래 아이콘 + 흐린 제목 + 꼬리(실측 12-13, 누를 수 없다)
 *   연결     회색 묶음 · 머리 줄 '더보기 ›' · 앱마다 흰 줄 + 파란 [연결하기](실측 12-19) → 연결할 수 있으면 대화 안에서 바로 연결 일(누름 한 번), 아니면 연결 화면 · 제안 = 회색 묶음 안 흰 줄(실측 12-14), 누르면 그 글이 손님 말
 *   멈춘 일  표시 없음(실측 12-17 — 참고 앱은 '중단됨' 줄 · 카드를 그리지 않는다)
 * 로그인 카드의 값은 엔진의 금고 카드와 한 길(saveVaultLoginFromCard — 이 기기에서 작업 서버 공개키로 잠근 상자, 오늘창업 서버 · 대화 · AI 는 못 연다):
 *   이 손님의 서버 일이 금고 카드를 기다리면 그 일로만 가고(로그인 성공 + '저장'을 골랐을 때만 금고에), 기다리는 일이 없으면 값은 버리고 직접 넣는 넘겨받기로 간다.
 * 인증 코드 · 카드 번호는 받지 않는다(넘겨받기 · 결제 화면).
 */
type Say = (text: string) => void;

function Done({ line }: { line: string }) {
  return <p className={styles.done} data-rest-state="answered"><Check className={styles.doneIcon} strokeWidth={2.4} aria-hidden="true" /><span>{line}</span></p>;
}
function Superseded({ icon, title }: { icon: ReactNode; title: string }) {
  return <p className={styles.old} data-rest-state="superseded" aria-label={`${title} — ${REST_SUPERSEDED_TAIL}`}>
    <span className={styles.oldIcon} aria-hidden="true">{icon}</span><span className={styles.oldTitle}>{title}</span><span className={styles.oldTail}>{REST_SUPERSEDED_TAIL}</span>
  </p>;
}
function Safe() {
  return <Link href={SAFETY_NOTE_HREF} className={styles.safe} data-rest-safe=""><Lock className={styles.safeIcon} aria-hidden="true" /><span>{REST_LOGIN_HINT.safe}</span><ChevronRight className={styles.safeIcon} aria-hidden="true" /></Link>;
}

function LoginCard({ card, onSay }: { card: Extract<RestCard, { kind: "login" }>; onSay: Say }) {
  const [id, setId] = useState(""), [password, setPassword] = useState(""), [show, setShow] = useState(false), [folded, setFolded] = useState(false), [forgot, setForgot] = useState(false);
  const [remember, setRemember] = useState(false), [busy, setBusy] = useState(false);
  const ready = id.trim().length > 0 && password.length > 0;
  const send = (text: string) => { setId(""); setPassword(""); setForgot(false); onSay(text); };
  /* [로그인] — 기다리는 서버 일이 있으면 그 일로(작업 서버가 [다 했어요]를 대신 보낸다), 없으면 값은 버리고 넘겨받기 말 */
  const login = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const sent = await saveVaultLoginFromCard(WAITING_RUN_SITE, id.trim(), password, { remember, answer: true }).catch(() => ({ ok: false as const, why: "" }));
    setBusy(false); setRemember(false);
    if (sent.ok) send(REST_SAID.loginSent);
    else send(REST_SAID.login);
  };
  if (folded) return <button type="button" className={styles.fold} onClick={() => setFolded(false)} aria-expanded="false" data-rest-fold="">
    <Globe className={styles.headIcon} aria-hidden="true" /><span className={styles.title}>{card.title}</span>
  </button>;
  return <form className={styles.card} data-rest-card="login" aria-label={card.title} onSubmit={(event) => { event.preventDefault(); void login(); }} autoComplete="off">
    <div className={styles.head}>
      <Globe className={styles.headIcon} aria-hidden="true" /><span className={styles.title}>{card.title}</span>
      <button type="button" className={styles.foldButton} aria-label="접기" aria-expanded="true" onClick={() => setFolded(true)} data-rest-fold-button=""><Minimize2 aria-hidden="true" /></button>
    </div>
    <input className={styles.input} value={id} onChange={(event) => setId(event.target.value)} placeholder={REST_LOGIN_HINT.id} aria-label={REST_LOGIN_HINT.id} autoComplete="off" autoCapitalize="none" spellCheck={false} data-rest-input="id" />
    <span className={styles.field}>
      <input className={styles.input} type={show ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={REST_LOGIN_HINT.password} aria-label={REST_LOGIN_HINT.password} autoComplete="off" data-rest-input="password" />
      <button type="button" className={styles.eye} aria-label={show ? "비밀번호 가리기" : "비밀번호 보기"} aria-pressed={show} onClick={() => setShow((value) => !value)}>{show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}</button>
    </span>
    <span className={styles.forgotWrap}>
      <button type="button" className={styles.forgot} aria-haspopup="menu" aria-expanded={forgot} onClick={() => setForgot((open) => !open)} data-rest-forgot="">로그인 정보가 기억나지 않나요? <ChevronDown aria-hidden="true" /></button>
      {forgot && <span className={styles.menu} role="menu" data-rest-forgot-menu="">
        <button type="button" role="menuitem" onClick={() => send(REST_SAID.loginForgotId)}>아이디 · 이메일이 기억나지 않아요</button>
        <button type="button" role="menuitem" onClick={() => send(REST_SAID.loginForgotPassword)}>비밀번호를 몰라요</button>
      </span>}
    </span>
    {/* 아이디 · 비밀번호 말고 직접 로그인하는 길 — 칸을 채우지 않아도 '직접 로그인할게요'(화면 넘겨받기)를 보낸다(네이버 · 카카오 아이디로 가입한 사이트 · 우리 추가) */}
    <span className={styles.forgotWrap}>
      <button type="button" className={styles.forgot} onClick={() => send(REST_SAID.login)} data-rest-login-other="">{VAULT_CARD_TEXT.otherWay}</button>
    </span>
    <label className={styles.remember} data-rest-remember=""><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className={styles.rememberBox} /><span>{VAULT_CARD_TEXT.remember}</span></label>
    <button type="submit" className={styles.go} disabled={!ready || busy} aria-busy={busy || undefined} data-rest-go="">로그인</button>
    <Safe />
  </form>;
}

function OtpCard({ card, onSay }: { card: Extract<RestCard, { kind: "otp" }>; onSay: Say }) {
  const [code, setCode] = useState("");
  const ready = /^\d{4,8}$/.test(code);
  return <form className={styles.card} data-rest-card="otp" aria-label={card.title} onSubmit={(event) => { event.preventDefault(); if (ready) { setCode(""); onSay(REST_SAID.otp); } }} autoComplete="off">
    <div className={styles.head}><Smartphone className={styles.headIcon} aria-hidden="true" /><span className={styles.title}>{card.title}</span></div>
    <input className={styles.input} value={code} onChange={(event) => setCode(event.target.value.replace(/\D+/g, "").slice(0, 8))} inputMode="numeric" placeholder={REST_LOGIN_HINT.otp} aria-label={REST_LOGIN_HINT.otp} autoComplete="off" data-rest-input="otp" />
    <p className={styles.note}>{REST_OTP_WAIT}</p>
    <button type="submit" className={styles.go} disabled={!ready} data-rest-go="">확인</button>
    <Safe />
  </form>;
}

function PaymentCard({ card, onOpened }: { card: Extract<RestCard, { kind: "payment" }>; onOpened(id: string): void }) {
  return <div className={`${styles.card} ${styles.pay}`} data-rest-card="payment" role="group" aria-label={card.title}>
    <div className={styles.payHead}>
      <Link href={SAFETY_NOTE_HREF} className={styles.payShield} aria-label="보안 안내" data-rest-safe=""><ShieldCheck aria-hidden="true" /></Link>
      <span className={styles.payTitle}>{card.title}</span>
    </div>
    <p className={styles.payLine}>{card.line}</p>
    <Link href={`/plan/pay?planId=${encodeURIComponent(card.planId)}&product=domain`} className={`${styles.go} ${styles.payGo}`} onClick={() => onOpened(card.id)} data-rest-go="">카드 정보 입력</Link>
  </div>;
}

/*
 * 연결 카드 — 서비스가 하나면 카드 한 장([연결하기] 하나 + 안내 한 문장 — 행동 실측 3, 틀은 결제 카드 등록과 같은 흰 카드 · 검정 알약 대입),
 * 여럿이면 목록 카드(줄마다 [연결하기] — 실측 12-19). 카드는 아무것도 받지 않는다.
 * [연결하기] 한 번 = 한 동작(2026-12-08 전수조사 ⑩ · 참고 앱 행동 표: 카드의 [연결하기] 하나) — 연결할 수 있는 서비스(우리 표에 있음 · 이 계정이 시작할 수 있음 · 아직 안 됨)면
 *   그 자리에서 연결 일을 시작한다(연결 상세 화면과 같은 useConnectRun — 로그인 화면이 대화 위에). 그 밖(모르는 서비스 · 못 하는 계정 · 이미 연결됨 · 목록을 아직 못 읽음)은 링크 그대로:
 *   우리 연결 표에 있는 서비스는 그 연결 화면, 모르는 서비스는 연결 목록. 그 주소에는 모두 돌아올 표시(그 대화 + 서비스 이름)가 붙는다(lib/connect/talk-return.ts). 규칙 시험: scripts/card-one-tap.test.ts
 */
const cardHref = (card: Extract<RestCard, { kind: "connections" }>, id: string | undefined, asked?: string) =>
  withTalkReturn(id ? appHref(id) : agentConnectionsHref(card.planId), { planId: card.planId, asked: id ? asked : undefined });
function useConnectHere() {
  const { list, reload } = useConnections();
  // 대화 안 연결 — 팝업 없이 대화 안 카드(아이디 · 비밀번호는 금고 카드, 카드로 안 되는 것만 [화면 보기])
  const run = useConnectRun(() => void reload(), { inline: true });
  const ready = (id: string | undefined): id is string => {
    const row = id ? list?.items.find((item) => item.id === id) : undefined;
    return Boolean(id) && list?.canConnect === true && Boolean(row) && !row!.connected;
  };
  const tap = (id: string | undefined, name: string, href: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (ready(id)) { event.preventDefault(); void run.start({ connectionId: id, name }); }
    else markTalkLeave(href);
  };
  return { run, tap };
}
function ConnectOne({ card }: { card: Extract<RestCard, { kind: "connections" }> }) {
  const name = card.apps[0], id = card.ids?.[0];
  const here = useConnectHere();
  const href = cardHref(card, id, name);
  return <div className={`${styles.card} ${styles.pay}`} data-rest-card="connect" role="group" aria-label={`${name} 연결`}>
    <div className={styles.payHead}>
      <span className={styles.payShield} aria-hidden="true"><span className={styles.conIcon}>{[...name][0]}</span></span>
      <span className={styles.payTitle}>{name}</span>
    </div>
    {/* 안심 안내 한 문장 — 연결 카드에서는 누르지 않는 글(실측: 카드 안 누를 곳은 [연결하기] 하나 — act/3/connectCard.buttons). 누르는 안내 줄은 로그인 카드 */}
    <p className={styles.payLine} data-rest-connect-safe="">{CONNECT_SAFE_LINE}</p>
    {here.run.card ?? <Link href={href} onClick={here.tap(id, name, href)} className={`${styles.go} ${styles.payGo}`} aria-label={`${name} 연결하기`} data-rest-go="">연결하기</Link>}
    {here.run.error && <p className={styles.payLine} role="alert" data-rest-connect-error="">{here.run.error.message}</p>}
  </div>;
}

function Connections({ card }: { card: Extract<RestCard, { kind: "connections" }> }) {
  if (card.apps.length === 1) return <ConnectOne card={card} />;
  return <ConnectList card={card} />;
}
function ConnectList({ card }: { card: Extract<RestCard, { kind: "connections" }> }) {
  const here = useConnectHere();
  const href = cardHref(card, undefined);
  return <div className={styles.con} data-rest-card="connections" role="group" aria-label={card.title}>
    <div className={styles.conHead}>
      <Plug className={styles.conPlug} aria-hidden="true" /><span className={styles.conTitle}>{card.title}</span>
      <Link href={href} onClick={() => markTalkLeave(href)} className={styles.conMore} data-rest-con-more="">더보기 ›</Link>
    </div>
    {/* 못 시작한 까닭 한 줄은 누른 줄과 같은 목록 줄(li) 안, 그 줄 바로 아래(그 연결의 connectionId 자리) — 카드 끝이 아니다(scripts/rule-row-action-feedback.test.ts) */}
    {card.apps.length > 0 && <ul className={styles.conRows}>
      {card.apps.map((app, at) => <li key={app}>
        <div className={styles.conRow} data-rest-con-row="">
          <span className={styles.conIcon} aria-hidden="true">{[...app][0]}</span><span className={styles.conName}>{app}</span>
          <Link href={cardHref(card, card.ids?.[at] || undefined, app)} onClick={here.tap(card.ids?.[at] || undefined, app, cardHref(card, card.ids?.[at] || undefined, app))} className={styles.conGo} aria-label={`${app} 연결하기`}>연결하기</Link>
        </div>
        {card.ids?.[at] && here.run.error?.connectionId === card.ids[at] ? <div className={styles.conLine}><p className={styles.payLine} role="alert" data-rest-connect-error="">{here.run.error.message}</p></div> : null}
      </li>)}
    </ul>}
    {here.run.card}
  </div>;
}

const ICONS = { login: <Globe />, otp: <Smartphone />, payment: <CreditCard />, connections: <KeyRound />, suggestions: null } as const;

/** 카드 하나 — state 는 lib/talk/cards-rest.ts restStates 가 대화 기록에서 계산한 것 */
export function TalkRestCard({ card, state, onSay, onOpened = () => undefined }: { card: RestCard; state: RestState; onSay: Say; onOpened?(id: string): void }) {
  const vars = restVars("login", "payment", "connections", "suggestions", "answered", "superseded");
  const body = state.state === "superseded" && ICONS[card.kind] ? <Superseded icon={ICONS[card.kind]} title={card.title} />
    : state.state === "answered" && card.kind !== "suggestions" ? <Done line={restDoneLine(card, state.said)} />
    : card.kind === "login" ? <LoginCard card={card} onSay={onSay} />
    : card.kind === "otp" ? <OtpCard card={card} onSay={onSay} />
    : card.kind === "payment" ? <PaymentCard card={card} onOpened={onOpened} />
    : card.kind === "connections" ? <Connections card={card} />
    : <Suggestions card={card} chosen={state.state === "answered" ? state.said : null} onSay={onSay} />;
  return <div className={styles.slot} style={vars} data-rest-slot={card.kind} data-rest-state-of={state.state}>{body}</div>;
}

function Suggestions({ card, chosen, onSay }: { card: Extract<RestCard, { kind: "suggestions" }>; chosen: string | null; onSay: Say }) {
  return <div className={styles.sug} data-rest-card="suggestions" role="group" aria-label={card.title}>
    <p className={styles.sugHead}>{card.title}</p>
    <ul className={styles.sugRows}>
      {card.items.map((item) => <li key={item.label}>
        <button type="button" className={styles.sugRow} disabled={chosen !== null} aria-pressed={chosen === item.label} onClick={() => onSay(item.label)} data-rest-suggestion="">
          <span className={styles.sugTile} aria-hidden="true">{item.emoji}</span><span className={styles.sugText}>{item.label}</span>
        </button>
      </li>)}
    </ul>
  </div>;
}
