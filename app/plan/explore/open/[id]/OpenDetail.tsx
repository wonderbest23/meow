"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { showcaseCategoryLabel, showcaseCostLabel, showcaseDetailHref, showcaseStageLabel } from "../../../../../lib/explore/showcase-data";
import { showcaseDay } from "../../../../../lib/explore/showcase-view";
import { fieldTag, stageTag } from "../../../../../lib/explore/taste";
import { OPEN_API, OPEN_BACK, OPEN_LIMITS, OPEN_LIST_HREF, OPEN_TALK_HREF, OPEN_TEXT as TEXT, SAMPLE_PREFIX, openDetailHref, openEditHref, openError, openLoginHref, type OpenDetailView, type OpenSuggestionView } from "../../../../../lib/open/open-config";
import { REPORT_TEXT } from "../../../../../lib/reports/report-config";
import { SubScreen } from "../../../my/SubScreen";
import { ReportForm } from "../../../people/ReportForm";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";
import { learnOnDevice } from "../../use-taste";
import { sendOpen, shareAddress, takeOpen, useOpenHidden } from "../../use-open";

/*
 * 사람들이 올린 사업 하나 — 이름 · 한 줄 → 값 줄 → 해 보니 → 고칠 점 → (남의 글) 신고 · 숨기기. 아래에 [가져와서 고치기](내 사업이면 [고치기]) · [공유].
 *   가져와서 고치기  대화를 열고 입력창에 초안을 넣는다(보내지 않는다 — 읽고 고친 뒤 직접 보낸다). 어디서 가져왔는지 이 기기에 남겨 내 사업을 올릴 때 잇는다
 *   고칠 점          로그인한 누구나 하나씩. 올린 사람은 [반영했어요] · [숨기기] — 반영한 제안 수가 목록에 보인다
 *   신고로 가려짐    올린 사람은 까닭 한 줄과 [내리기]만, 운영자는 [다시 보이기] · [지우기]
 *   신고 · 숨기기    사업과 고칠 점마다. 누르면 이 기기에서 바로 가려진다(lib/reports)
 * 규칙 시험: scripts/open-businesses.test.ts · scripts/user-content-report.test.ts · scripts/ui-rules.d/open-businesses.mjs
 */
type Reporting = { kind: "business" } | { kind: "suggestion"; id: string } | null;

export default function OpenDetail({ first }: { first: OpenDetailView }) {
  const router = useRouter();
  const [view, setView] = useState(first);
  const { hidden, hide, show } = useOpenHidden();
  const [reporting, setReporting] = useState<Reporting>(null);
  const [closing, setClosing] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const { business, suggestions, signedIn, operator } = view;
  const tags = [fieldTag(business.category), stageTag(business.stage)];
  const here = openDetailHref(business.id);
  useEffect(() => { setView(first); }, [first]);

  const reload = async () => {
    const response = await fetch(`${OPEN_API}?id=${encodeURIComponent(business.id)}`, { cache: "no-store" }).catch(() => null);
    if (response?.ok) setView(await response.json() as OpenDetailView);
  };
  /** 서버에 쓰고 다시 읽는다 — 실패하면 그 자리에 한 줄 */
  const act = async (body: Record<string, unknown>) => {
    if (busy) return false;
    setBusy(true); setError(null);
    const sent = await sendOpen({ id: business.id, ...body });
    if (sent.ok) await reload(); else setError(openError(sent.code));
    setBusy(false);
    return sent.ok;
  };
  const suggest = async (event: FormEvent) => { event.preventDefault(); if (await act({ op: "suggest", text })) { setText(""); learnOnDevice(tags, "save"); } };
  const close = async () => { setBusy(true); const sent = await sendOpen({ op: "close", id: business.id }); if (sent.ok) router.replace(OPEN_LIST_HREF); else { setError(openError(sent.code)); setBusy(false); } };
  const share = async () => {
    const result = await shareAddress(business.name, business.line, window.location.href.split(/[?#]/)[0]!);
    if (result === "copied") setStatus(TEXT.copied); else if (result === "failed") setStatus(TEXT.shareFailed);
  };
  const report = (kind: "business" | "suggestion", id: string) => {
    const mark = kind === "business" ? "b" as const : "s" as const;
    const done = () => { hide(mark, id); setReporting(null); };
    return <ReportForm surface="open-business" target={kind} refValue={id} line={REPORT_TEXT.openLine} skip={REPORT_TEXT.hideOnly} onDone={done} onBlockOnly={async () => { done(); return true; }} onBack={() => setReporting(null)} />;
  };

  const rows: Array<[string, React.ReactNode]> = [
    [TEXT.form.category, showcaseCategoryLabel(business.category)], [TEXT.form.region, business.region], [TEXT.form.stage, showcaseStageLabel(business.stage)],
    ...(business.costBand ? [[TEXT.cost, showcaseCostLabel(business.costBand)] as [string, string]] : []),
  ];
  const from = business.from;
  const suggestion = (item: OpenSuggestionView) => <li key={item.id} data-open-suggestion={item.state}>
    <p className={styles.text}>{item.text}</p>
    <div className={styles.pickRow}>
      <span className={styles.suggestMeta}>{showcaseDay(item.at)}{item.state === "used" ? <> · <b>{TEXT.usedTag}</b></> : item.state === "hidden" ? <> · {TEXT.hiddenTag}</> : item.state === "held" ? <> · {TEXT.heldTag}</> : null}</span>
      {item.state === "held" ? <button type="button" className={styles.textButton} disabled={busy} onClick={() => void act({ op: "restore", suggestion: item.id })} data-open-restore="">{TEXT.restore}</button>
        : business.mine && item.state === "hidden" ? <button type="button" className={styles.textButton} disabled={busy} onClick={() => void act({ op: "mark", suggestion: item.id, state: "new" })} data-open-mark="new">{TEXT.unhide}</button>
          : business.mine ? <>
        <button type="button" className={styles.textButton} disabled={busy} onClick={() => void act({ op: "mark", suggestion: item.id, state: item.state === "used" ? "new" : "used" })} data-open-mark={item.state === "used" ? "new" : "used"}>{item.state === "used" ? TEXT.unmark : TEXT.markUsed}</button>
        <button type="button" className={styles.textButton} disabled={busy} onClick={() => void act({ op: "mark", suggestion: item.id, state: "hidden" })} data-open-mark="hidden">{TEXT.hide}</button>
      </> : null}
      {item.mine || item.state === "held" || item.state === "hidden" ? null : <button type="button" className={styles.textButton} aria-expanded={reporting?.kind === "suggestion" && reporting.id === item.id} onClick={() => setReporting({ kind: "suggestion", id: item.id })} data-open-suggestion-report="">{TEXT.report}</button>}
    </div>
    {reporting?.kind === "suggestion" && reporting.id === item.id ? report("suggestion", item.id) : null}
  </li>;
  const visible = suggestions.filter((item) => item.mine || !hidden.has(`s:${item.id}`));

  // 내 사업은 가리지 않는다 — 숨긴 표시는 기기에 남아, 같은 휴대폰에서 계정을 바꾸면 내 것에도 걸린다
  if (!business.mine && hidden.has(`b:${business.id}`)) return <SubScreen id="open-business" title={TEXT.title} tone="white" back={OPEN_BACK}><div className={`${styles.detail} ${styles.noPhoto}`} data-open-hidden="">
    <section className={styles.layer}><h2>{TEXT.hidden}</h2><div className={styles.actions}><button type="button" className={styles.textButton} onClick={() => show("b", business.id)}>{TEXT.show}</button><Link href={OPEN_LIST_HREF} className={styles.textButton}>{TEXT.toList}</Link></div></section>
  </div></SubScreen>;

  return <SubScreen id="open-business" title={TEXT.title} tone="white" back={OPEN_BACK}>
    <div className={`${styles.detail} ${styles.noPhoto}`} data-open-detail={business.id}>
      <section className={styles.layer} data-showcase-layer="hero">
        <div className={styles.title}><h2>{business.name}</h2><p className={styles.text}>{business.line}</p></div>
        {business.held ? <p className={styles.small} role="status" data-open-held="">{TEXT.held}</p> : null}
        {business.mine || business.held ? <div className={styles.actions}>
          {business.held && operator ? <button type="button" className={styles.textButton} disabled={busy} onClick={() => void act({ op: "restore" })} data-open-restore="">{TEXT.restore}</button> : null}
          <button type="button" className={styles.textButton} aria-expanded={closing} onClick={() => setClosing(true)} data-open-close="">{business.mine ? TEXT.close : TEXT.remove}</button>
        </div> : null}
        {closing ? <div className={styles.open} role="group" aria-label={TEXT.close}><p className={styles.text}>{TEXT.closeConfirm}</p><div className={styles.actions}>
          <button type="button" className={styles.plain} disabled={busy} onClick={() => void close()} data-open-close-yes="">{business.mine ? TEXT.closeYes : TEXT.remove}</button>
          <button type="button" className={styles.textButton} disabled={busy} onClick={() => setClosing(false)}>{TEXT.keep}</button>
        </div></div> : null}
      </section>
      <section className={styles.layer}>
        <dl className={styles.rows}>
          {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          {from ? <div><dt>{TEXT.form.from}</dt><dd><Link href={from.id.startsWith(SAMPLE_PREFIX) ? showcaseDetailHref(from.id.slice(SAMPLE_PREFIX.length)) : openDetailHref(from.id)} className={styles.inlineLink} data-open-from={from.id}>{from.name}</Link></dd></div> : null}
        </dl>
        {business.started || business.used ? <p className={styles.small}>{[business.started ? TEXT.started(business.started) : "", business.used ? TEXT.used(business.used) : ""].filter(Boolean).join(" · ")}</p> : null}
      </section>
      {business.learned ? <section className={styles.layer}><h2>{TEXT.learned}</h2><p className={styles.text}>{business.learned}</p></section> : null}
      <section className={styles.layer} data-open-suggestions="">
        <h2>{TEXT.suggestions}</h2>
        {visible.length ? <ul className={styles.questions}>{visible.map(suggestion)}</ul> : <p className={styles.small}>{TEXT.noSuggestions}</p>}
        {business.mine || business.held ? null : signedIn ? <form onSubmit={suggest} className={styles.suggestForm}>
          <textarea className={styles.field} value={text} maxLength={OPEN_LIMITS.suggestion} rows={3} aria-label={TEXT.suggest} placeholder={TEXT.suggest} onChange={(event) => { setText(event.target.value); setError(null); }} data-open-suggest="" />
          <button type="submit" className={styles.plain} disabled={busy || !text.trim()} data-open-suggest-send="">{TEXT.suggestSend}</button>
        </form> : <Link href={openLoginHref(here)} className={styles.plain} data-open-suggest-login="">{TEXT.login}</Link>}
        {error ? <p className={styles.formError} role="alert" data-open-error="">{error}</p> : null}
      </section>
      {business.mine || business.held ? null : <section className={styles.layer} data-open-report="">
        {reporting?.kind === "business" ? report("business", business.id) : <div className={styles.actions}>
          <button type="button" className={styles.textButton} onClick={() => setReporting({ kind: "business" })} data-report-entry="open-business">{TEXT.report}</button>
          <button type="button" className={styles.textButton} onClick={() => hide("b", business.id)} data-block-entry="open-business">{TEXT.hide}</button>
        </div>}
      </section>}
      {business.held ? null : <div className={styles.dock}>
        {status ? <p className={styles.dockStatus} role="status">{status}</p> : null}
        {business.mine ? <Link href={openEditHref(business.id)} className={explore.sheetStart} data-open-edit="">{TEXT.edit}</Link>
          : <Link href={OPEN_TALK_HREF} className={explore.sheetStart} onClick={() => { takeOpen(business); learnOnDevice(tags, "start"); }} data-open-take="">{TEXT.take}</Link>}
        <button type="button" className={styles.textButton} onClick={() => void share()} data-open-send="">{TEXT.send}</button>
      </div>}
    </div>
  </SubScreen>;
}
