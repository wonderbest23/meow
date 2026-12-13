"use client";

import Link from "next/link";
import { Fragment, useId, useRef, useState, type FormEvent } from "react";
import { Check, ChevronDown, ChevronRight, Eye, EyeOff, Globe, Lock, Minimize2 } from "lucide-react";
import { VAULT_CARD_TEXT, vaultCardTitle, vaultForgotSaid } from "../lib/agent/vault-login/card";
import { sealForRunner, type TransitBox } from "../lib/agent/vault-login/transit";
import { SAFETY_NOTE_HREF } from "../lib/prefs/settings-menu";
import styles from "./agent-vault-login-card.module.css";
import { TalkPill } from "./talk-pill";
import { useRowLine } from "./use-row-line";

/*
 * 금고형 로그인 카드(자율 채팅 — 서버 브라우저가 로그인 화면에서 멈췄을 때) — 참고 앱 실측(저장소 밖 명세 10 §12-10 · §12-1 · §12-13)의 모양 그대로.
 *   pending     펼친 카드: 지구 아이콘 + '<사이트> 로그인' + 접기 / 입력칸 2개(아이디 · 비밀번호 + 눈) / '기억나지 않나요? ⌄'(떠 있는 메뉴 두 줄) / [로그인](칸이 비면 꺼진 회색) / 자물쇠 안내 상자 ›
 *               접으면 흰 알약(지구 + 제목 한 줄) — 누르면 다시 펼친다
 *   saved       (예전 대화 기록) 회색 알약 '✓ 로그인 정보를 저장했어요'(12-1)
 *   sent        답한 뒤 회색 알약 '로그인 정보를 받았어요' — 금고 저장은 사이트가 로그인을 받아 준 뒤 엔진이 하고 일의 기록에 한 줄(lib/agent/vault-login/trial.ts)
 *   notice      틀려서 다시 뜬 카드 — 까닭 한 줄(실패 종류 표 login_wrong)을 칸 위에. 아이디는 방금 넣은 것으로 채워 두고 비밀번호는 비운다(defaultUsername)
 *   superseded  새 카드가 와서 대체된 옛 카드 — 흐린 지구 + 흐린 제목 + '가장 최근 카드에 답해 주세요'(자리가 모자라면 …). 누를 수 없다(12-13)
 * 값이 가는 곳은 /api/agent/vault-login 하나 — 비밀번호는 이 기기에서 작업 서버 공개키로 잠근 상자(lib/agent/vault-login/transit.ts)로만 간다. 대화(AI) · 대화 기록 · 이 기기 저장소 · 분석에는 가지 않는다.
 * 저장 칸(기본 꺼짐) — 고른 값만 사이트가 로그인을 받아 준 뒤 금고에 저장한다. 고르지 않으면 이번 로그인에만 쓰고 작업 서버 메모리에서 버린다(trial.ts remembers).
 * 입력칸은 상태에 값을 두지 않는다(비제어 입력, 단 [로그인] 켜짐을 알려고 '비었는가'만 본다). 보내고 나면 칸을 비운다.
 * 단추는 대화 카드 단추 한 벌(components/talk-pill — go · off)을 쓴다. 규칙 시험: scripts/agent-vault-login.test.ts
 * 소셜 단추(socials) — 엔진이 로그인 화면에서 읽어 요청에 실은 소셜 로그인 단추를 카드 아래에 이름 그대로. 누르면 그 보기 번호만 부르는 쪽(onSocial)에 넘기고, 엔진이 화면의 그 단추를 누른다.
 *   단추가 없을 때만 '다른 방법으로 로그인' 한 줄(화면 넘겨받기). fields=false 면 아이디 · 비밀번호 칸 없이 소셜 단추만(scripts/login-card-social-buttons.test.ts)
 * 기기 길(휴대폰 안 브라우저 일) — 부르는 쪽이 onSave 를 휴대폰 안에서 넣는 길(lib/agent/device/card-login.ts)로 바꾸고 remember=false 로 저장 칸을 감춘다(값은 휴대폰 밖으로 가지 않는다 · scripts/device-login-card.test.ts)
 */
export type VaultLoginCardState = "pending" | "saved" | "sent" | "superseded";
export type VaultLoginSaveResult = { ok: true } | { ok: false; why: string };

export type VaultCardSaveOptions = { remember?: boolean; totp?: string; /** 대화 로그인 카드 — 작업 서버가 그 일의 요청에 [다 했어요]를 대신 보낸다 */ answer?: boolean };
/**
 * 상자로 잠가 /api/agent/vault-login 에 보낸다 — 공개키는 GET 으로 그때그때 받는다(이 기기에 두지 않는다).
 * 늘 일의 값(forRun)으로 보낸다: 작업 서버는 그 일의 시험 자리에만 넣고(기다리는 일이 없으면 받지 않는다), 사이트가 로그인을 받아 준 뒤 + remember 일 때만 금고에 저장한다.
 */
export async function saveVaultLoginFromCard(site: string, username: string, password: string, options: VaultCardSaveOptions = {}): Promise<VaultLoginSaveResult> {
  const { remember = false, totp = "", answer = false } = options;
  try {
    const info = await fetch("/api/agent/vault-login", { cache: "no-store" });
    const body = await info.json().catch(() => null) as { available?: boolean; publicKey?: string } | null;
    if (!info.ok || !body?.available || !body.publicKey) return { ok: false, why: "지금은 저장할 수 없어요. 잠시 후 다시 눌러 주세요." };
    const boxes: { password?: TransitBox; totp?: TransitBox } = {};
    if (password) boxes.password = await sealForRunner(body.publicKey, "password", password);
    if (totp) boxes.totp = await sealForRunner(body.publicKey, "totp", totp);
    const res = await fetch("/api/agent/vault-login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ item: { kind: "login", site, ...(username ? { username } : {}), ...boxes, ...(remember ? { remember: true } : {}) }, forRun: true, ...(answer ? { answer: true } : {}) }) });
    const reply = await res.json().catch(() => null) as { error?: { message?: string } } | null;
    return res.ok ? { ok: true } : { ok: false, why: reply?.error?.message || "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." };
  } catch { return { ok: false, why: "연결이 고르지 않아 저장하지 못했어요. 다시 눌러 주세요." }; }
}

export type VaultCardSocial = { id: string; label: string };
export function AgentVaultLoginCard({ site, state = "pending", defaultFolded = false, notice, defaultUsername, onSave = saveVaultLoginFromCard, onSaved, onSay, onOtherWay, socials = [], onSocial, fields = true, remember = true }: {
  site: string;
  state?: VaultLoginCardState;
  /** 틀려서 다시 뜬 카드의 까닭 한 줄 */
  notice?: string;
  /** 다시 뜬 카드 — 손님이 방금 넣은 아이디(이 화면의 메모리에서만. 비밀번호는 다시 넣는다) */
  defaultUsername?: string;
  /** 확인 화면 — 접힌 모양으로 시작 */
  defaultFolded?: boolean;
  /** 저장하는 길 — 기본은 /api/agent/vault-login(시험 · 확인 화면은 가짜) */
  onSave?: (site: string, username: string, password: string, options: VaultCardSaveOptions) => Promise<VaultLoginSaveResult>;
  /** 금고에 저장됐다 — 부르는 쪽이 작업에 [다 했어요]를 보내고 이 카드를 답한 알약으로 대화 기록에 남긴다 */
  onSaved?: () => void;
  /** '기억나지 않나요' 메뉴에서 고른 말 — 손님 말로 대화에 보낸다 */
  onSay?: (text: string) => void;
  /** '다른 방법으로 로그인(네이버 · 카카오 등)' — 부르는 쪽이 같은 요청을 화면 넘겨받기로 연다(AI 를 부르지 않는다 · lib/agent/vault-login/other-way.ts) */
  onOtherWay?: () => void;
  /** 로그인 화면의 소셜 로그인 단추(요청의 보기 — 번호 · 사이트 이름 그대로) */
  socials?: readonly VaultCardSocial[];
  /** 소셜 단추를 눌렀다 — 부르는 쪽이 그 보기 번호를 작업 서버에 답으로 보낸다(엔진이 화면의 그 단추를 누른다) */
  onSocial?: (optionId: string) => Promise<VaultLoginSaveResult> | void;
  /** 아이디 · 비밀번호 칸을 그리는가 — 소셜 단추만 있는 화면이면 false */
  fields?: boolean;
  /** '로그인 정보 저장' 칸을 그리는가 — 기기 길 카드(값을 휴대폰 안에서만 넣는다)는 false */
  remember?: boolean;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement | null>(null);
  const [folded, setFolded] = useState(defaultFolded);
  const [shown, setShown] = useState(false);
  const [menu, setMenu] = useState(false);
  const [filled, setFilled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const socialWhy = useRowLine();
  const title = vaultCardTitle(site);

  if (state === "saved") return <p className={styles.saved} data-vault-login-card="saved"><Check size={20} aria-hidden="true" className={styles.check} /><span>{VAULT_CARD_TEXT.saved}</span></p>;
  if (state === "sent") return <p className={styles.saved} data-vault-login-card="sent"><Lock size={18} aria-hidden="true" className={styles.check} /><span>{VAULT_CARD_TEXT.sent}</span></p>;
  if (state === "superseded") return <p className={styles.superseded} data-vault-login-card="superseded"><Globe size={19} aria-hidden="true" className={styles.dimGlobe} /><span className={styles.dimText}><span className={styles.dimTitle}>{title}</span> {VAULT_CARD_TEXT.superseded}</span></p>;
  if (folded) return <button type="button" className={styles.folded} onClick={() => setFolded(false)} aria-label={`${title} ${VAULT_CARD_TEXT.expand}`} data-vault-login-card="folded"><Globe size={24} aria-hidden="true" className={styles.globe} /><span className={styles.title}>{title}</span></button>;

  const check = () => { const data = form.current ? new FormData(form.current) : null; setFilled(Boolean(String(data?.get("username") ?? "").trim() && String(data?.get("password") ?? ""))); };
  /* 소셜 단추가 못 전하면 까닭 한 줄은 누른 단추 바로 아래(카드 끝 [로그인] 아래가 아니다 · scripts/rule-row-action-feedback.test.ts). [로그인]의 까닭은 [로그인] 아래 그대로 */
  async function pressSocial(optionId: string) {
    if (busy) return;
    setBusy(true); setWhy(""); socialWhy.clear(); setMenu(false);
    const result = await Promise.resolve(onSocial?.(optionId)).catch((): VaultLoginSaveResult => ({ ok: false, why: "연결이 고르지 않아 전하지 못했어요. 다시 눌러 주세요." }));
    setBusy(false);
    if (result && !result.ok) socialWhy.say(optionId, result.why);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !filled) return;
    const data = new FormData(event.currentTarget);
    setBusy(true); setWhy(""); socialWhy.clear();
    const result = await onSave(site, String(data.get("username") ?? "").trim(), String(data.get("password") ?? ""), { remember: data.get("remember") === "on" }).catch((): VaultLoginSaveResult => ({ ok: false, why: "연결이 고르지 않아 저장하지 못했어요. 다시 눌러 주세요." }));
    setBusy(false);
    if (!result.ok) { setWhy(result.why); return; }
    form.current?.reset(); setFilled(false);
    onSaved?.();
  }

  return <form ref={form} className={styles.card} onSubmit={(event) => void submit(event)} onInput={check} autoComplete="off" noValidate data-vault-login-card="pending" aria-label={title}>
    <header className={styles.head}>
      <Globe size={24} aria-hidden="true" className={styles.globe} />
      <strong className={styles.title}>{title}</strong>
      <button type="button" className={styles.fold} onClick={() => setFolded(true)} aria-label={VAULT_CARD_TEXT.collapse} data-vault-login-fold=""><Minimize2 size={28} aria-hidden="true" /></button>
    </header>
    {notice && <p className={styles.why} role="status" data-vault-login-retry="">{notice}</p>}
    {fields ? <>
    <div className={styles.fields}>
      <input className={styles.input} id={`${id}-user`} name="username" defaultValue={defaultUsername} type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={200} placeholder={VAULT_CARD_TEXT.username} aria-label={VAULT_CARD_TEXT.username} />
      <span className={styles.secret}>
        <input className={styles.input} id={`${id}-pw`} name="password" type={shown ? "text" : "password"} autoComplete="off" maxLength={200} placeholder={VAULT_CARD_TEXT.password} aria-label={VAULT_CARD_TEXT.password} />
        <button type="button" className={styles.eye} onClick={() => setShown((value) => !value)} aria-label={shown ? "비밀번호 가리기" : "비밀번호 보기"} aria-pressed={shown}>{shown ? <EyeOff size={24} aria-hidden="true" /> : <Eye size={24} aria-hidden="true" />}</button>
      </span>
    </div>
    <div className={styles.forgotRow}>
      <button type="button" className={styles.forgot} onClick={() => setMenu((value) => !value)} aria-expanded={menu} data-vault-login-forgot="">{VAULT_CARD_TEXT.forgot}<ChevronDown size={16} aria-hidden="true" /></button>
      {menu && <div className={styles.menu} role="menu" data-vault-login-menu="">
        {(["username", "password"] as const).map((which) => <button key={which} type="button" role="menuitem" className={styles.menuItem} onClick={() => { setMenu(false); onSay?.(vaultForgotSaid(which)); }}>{vaultForgotSaid(which)}</button>)}
      </div>}
    </div>
    </> : null}
    {/* 아이디 · 비밀번호 말고 직접 로그인하는 길 — 늘 하나 있고 칸이 비어도 누른다. 사이트의 소셜 단추가 읽혔으면 그 이름 그대로 단추로(엔진이 대신 누른다), 없으면 화면 넘겨받기 한 줄 */}
    {socials.length ? <div className={styles.socials} data-vault-login-socials="">
      {socials.map((social) => <Fragment key={social.id}>
        <button type="button" className={styles.social} onClick={() => void pressSocial(social.id)} aria-busy={busy || undefined} data-vault-login-social="">{social.label}</button>
        {socialWhy.at(social.id) ? <p className={styles.why} role="alert" data-vault-login-social-why="">{socialWhy.at(social.id)}</p> : null}
      </Fragment>)}
    </div> : <div className={`${styles.forgotRow} ${fields ? styles.otherRow : ""}`}>
      <button type="button" className={styles.forgot} onClick={() => { setMenu(false); onOtherWay?.(); }} data-vault-login-other="">{VAULT_CARD_TEXT.otherWay}</button>
    </div>}
    {fields ? <>
    {remember && <label className={styles.remember} data-vault-login-remember=""><input type="checkbox" name="remember" className={styles.rememberBox} /><span>{VAULT_CARD_TEXT.remember}</span></label>}
    <TalkPill type="submit" size="half" tone={filled ? "go" : "off"} className={styles.submit} disabled={!filled} loading={busy} data-vault-login-submit="">{VAULT_CARD_TEXT.submit}</TalkPill>
    </> : null}
    {why && <p className={styles.why} role="alert">{why}</p>}
    <Link className={styles.notice} href={SAFETY_NOTE_HREF} data-vault-login-notice=""><Lock size={18} aria-hidden="true" className={styles.lock} /><span>{VAULT_CARD_TEXT.notice}</span><ChevronRight size={18} aria-hidden="true" className={styles.lock} /></Link>
  </form>;
}
