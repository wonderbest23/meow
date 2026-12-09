"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { ChevronRight, Plus, X } from "lucide-react";
import { useT } from "../../../../lib/i18n/client";
import { useBackLayer } from "../../../../lib/client/back-stack";
import { TalkSheet } from "../../../../components/talk-sheet";
import { INTEGRATION_GROUPS } from "../../../../lib/integrations/catalog";
import type { IntegrationView } from "../../../../lib/integrations/service";
import { showNumber } from "../../../../lib/integrations/text-rules";
import { AppTile } from "./AppTile";
import styles from "./apps.module.css";
import own from "./integrations.module.css";

/*
 * 앱 · 서비스 연결 › '문자 · 알림톡' · '전자서명' 묶음(lib/integrations/catalog.ts 의 표 그대로). 줄은 앱 줄과 같은 모양(apps.module.css).
 *   줄을 누르면 아래에서 시트가 열린다 — 할 수 있는 일 한 줄 · 먼저 모을 것 · 가입하러 가기 · 넣을 칸 · [연결]
 *   연결한 뒤   보내는 번호 · 잔액 · 카카오 채널 · [끊기](한 번 더 묻는다)
 *   열쇠는 이 화면에서 서버로 한 번 보낼 뿐 다시 받지 않는다 — 연결한 뒤에는 칸도 끝 네 자리도 보이지 않는다
 *   발송 서버 IP(알리고) — 서버가 환경값에서 읽어 준 값(step.copy)을 [복사] 단추와 함께. 값은 저장소에 없다
 *   ?integration=solapi 로 오면(대화의 '연결하러 가기' 카드) 그 시트가 바로 열린다
 *   전자서명 묶음: 숨긴 업체(catalog hidden — 모두싸인)는 이미 연결한 계정에만. 자체 서명 링크(SIGN_LINK_ENABLED)가 켜졌으면 '서명 링크 — 연결 없이 써요' 한 줄(누르면 설명 시트)
 */
export function IntegrationsSection({ items, send, signLink = false, open }: { items: IntegrationView[]; send: boolean; signLink?: boolean; open: string | null }) {
  const [picked, setPicked] = useState<string | null>(open && items.some((item) => item.id === open) ? open : null);
  const [linkSheet, setLinkSheet] = useState(false);
  const item = items.find((row) => row.id === picked) ?? null;
  const tr = useT();
  return <>
    {INTEGRATION_GROUPS.map((group) => {
      const rows = items.filter((row) => row.group === group.id);
      const ownLink = group.id === "esign" && signLink;
      if (!rows.length && !ownLink) return null;
      return <section key={group.id} className={styles.group} aria-labelledby={`integrations-${group.id}`} data-integrations-group={group.id}>
        <h2 id={`integrations-${group.id}`} className={styles.groupHead}><b className={styles.groupTitle}>{group.label}</b></h2>
        {rows.map((row) => <button key={row.id} type="button" className={styles.row} onClick={() => setPicked(row.id)} data-integrations-row={row.id} data-state={row.connection ? "connected" : row.ready ? "ready" : "soon"}>
          <AppTile name={row.name} kind="row" />
          <span className={styles.rowText}><b>{row.name}</b><span>{row.connection ? tr("integ.connected") : row.ready ? row.summary : tr("integ.soon")}</span></span>
          {row.connection ? <ChevronRight className={styles.rowChevron} strokeWidth={2} aria-label={tr("integ.connected")} /> : <Plus className={styles.rowPlus} strokeWidth={1.5} aria-hidden="true" />}
        </button>)}
        {ownLink ? <button type="button" className={styles.row} onClick={() => setLinkSheet(true)} data-integrations-row="sign-link" data-state="ready">
          <AppTile name={tr("integ.linkWhy")} kind="row" />
          <span className={styles.rowText}><b>{tr("integ.linkWhy").split(" — ")[0]}</b><span>{tr("integ.linkWhy").split(" — ")[1] ?? ""}</span></span>
          <ChevronRight className={styles.rowChevron} strokeWidth={2} aria-hidden="true" />
        </button> : null}
      </section>;
    })}
    {item && <IntegrationSheet key={item.id} item={item} send={send} onClose={() => setPicked(null)} />}
    <TalkSheet name="sign-link-info" title={tr("integ.linkWhy")} open={linkSheet} onClose={() => setLinkSheet(false)}>
      <div className={own.linkInfo} data-sign-link-info="">
        <p>{tr("integ.linkWhyLine")}</p>
        <p>{tr("integ.linkWhyHow")}</p>
        <p className={own.linkInfoNote}>{tr("integ.linkWhyKind")}</p>
      </div>
      <div className={own.linkInfoFoot}><button type="button" className={styles.blackPill} onClick={() => setLinkSheet(false)} data-sign-link-info-close="">{tr("integ.close")}</button></div>
    </TalkSheet>
  </>;
}

type Reply = { ok?: boolean; error?: { message?: string } };

function IntegrationSheet({ item, send, onClose }: { item: IntegrationView; send: boolean; onClose(): void }) {
  const router = useRouter();
  const tr = useT();
  const titleId = useId();
  const formId = useId();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [asking, setAsking] = useState(false);
  const filled = item.fields.every((field) => new RegExp(field.pattern).test((values[field.name] ?? "").trim()));

  // 뒤로 가기 · Esc 로 시트를 닫는다(뒤로 표 lib/client/back-stack.ts)
  useBackLayer(true, onClose);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const call = async (method: "POST" | "DELETE", body: unknown) => {
    setBusy(true); setWhy("");
    const reply = await fetch("/api/integrations", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(async (res) => ((await res.json().catch(() => ({}))) as Reply)).catch((): Reply => ({ error: { message: tr("integ.network") } }));
    setBusy(false);
    if (!reply.ok) { setWhy(reply.error?.message || tr("integ.retry")); return; }
    setValues({}); setAsking(false);
    router.refresh();
  };

  const connection = item.connection;
  return <div className={own.scrim} onClick={onClose} data-integrations-sheet={item.id}>
    <div className={own.sheet} role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
      <div className={own.top}>
        <AppTile name={item.name} kind="row" />
        <h2 id={titleId} className={own.name}>{item.name}</h2>
        <button type="button" className={own.close} onClick={onClose} aria-label={tr("integ.close")} data-integrations-close=""><X strokeWidth={2} aria-hidden="true" /></button>
      </div>
      <div className={own.body}>
      <p className={own.summary}>{item.summary}</p>

      {!item.ready && <p className={own.note} data-integrations-why="">{item.why}</p>}

      {item.ready && connection && <>
        <dl className={own.facts} data-integrations-status="">
          {connection.senders.length > 0 && <div><dt>{tr("integ.senders")}</dt><dd>{connection.senders.map(showNumber).join(", ")}</dd></div>}
          {connection.balance !== null && <div><dt>{tr("integ.balance")}</dt><dd>{tr("integ.won", { n: connection.balance.toLocaleString("ko-KR") })}</dd></div>}
          {connection.channels.length > 0 && <div><dt>{tr("integ.channels")}</dt><dd>{connection.channels.join(", ")}</dd></div>}
          {item.group === "message" && connection.checked && connection.senders.length === 0 && <div><dt>{tr("integ.senders")}</dt><dd>{tr("integ.noSenders")}</dd></div>}
          {!connection.checked && <div><dt>{tr("integ.state")}</dt><dd>{tr("integ.unreachable")}</dd></div>}
        </dl>
        <p className={own.note}>{tr(send ? "integ.sendOn" : "integ.sendOff")}</p>
      </>}

      {item.ready && !connection && <>
        <h3 className={own.sub}>{tr("integ.prepare")}</h3>
        <ol className={own.prep}>
          {item.prepare.map((step) => <li key={step.what}><b>{step.what}</b><span>{step.where} · {step.days}</span>{step.copy && <CopyValue value={step.copy} />}</li>)}
        </ol>
        <a className={own.signup} href={item.signupUrl} target="_blank" rel="noopener noreferrer" data-integrations-signup="">{tr("integ.signup")}</a>
        <form id={formId} className={own.form} onSubmit={(event) => { event.preventDefault(); if (filled && !busy) void call("POST", { provider: item.id, fields: Object.fromEntries(item.fields.map((field) => [field.name, (values[field.name] ?? "").trim()])) }); }}>
          {item.fields.map((field) => <label key={field.name} className={own.field}>
            <span>{field.label}</span>
            <input type={field.secret ? "password" : field.name === "email" ? "email" : "text"} value={values[field.name] ?? ""} placeholder={field.placeholder} autoComplete="off" autoCapitalize="off" spellCheck={false}
              onChange={(event) => setValues((now) => ({ ...now, [field.name]: event.target.value }))} data-integrations-field={field.name} />
          </label>)}
        </form>
      </>}
      </div>

      {why && <p className={own.fail} role="alert">{why}</p>}

      {item.ready && connection && <div className={own.foot}>
        {asking ? <div className={own.ask} role="alertdialog" aria-label={tr("integ.cutAsk")}>
          <p>{tr("integ.cutLine")}</p>
          <button type="button" className={styles.blackPill} disabled={busy} onClick={() => void call("DELETE", { id: connection.id })} data-integrations-cut-yes="">{tr("integ.cutYes")}</button>
          <button type="button" className={styles.textButton} onClick={() => setAsking(false)} data-integrations-cut-no="">{tr("integ.cutNo")}</button>
        </div> : <button type="button" className={own.cut} onClick={() => setAsking(true)} data-integrations-cut="">{tr("integ.cut")}</button>}
      </div>}

      {item.ready && !connection && <div className={own.foot}>
        <button type="submit" form={formId} className={styles.blackPill} disabled={!filled || busy} data-integrations-connect="">{tr(busy ? "integ.checking" : "integ.connect")}</button>
      </div>}
    </div>
  </div>;
}

/** 발송 서버 IP 처럼 손님이 업체 화면에 붙여 넣을 값 — [복사] 뒤 '복사됨' */
function CopyValue({ value }: { value: string }) {
  const tr = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); } catch { setCopied(false); }
  };
  return <span className={own.copyRow}>
    <code className={own.copyValue}>{value}</code>
    <button type="button" className={own.copyButton} onClick={() => void copy()} data-integrations-copy="">{tr(copied ? "integ.copied" : "integ.copy")}</button>
  </span>;
}
