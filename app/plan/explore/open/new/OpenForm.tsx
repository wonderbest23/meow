"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { OPEN_BACK, OPEN_LIMITS, OPEN_OPTIONS, OPEN_TEXT as TEXT, openDetailHref, openError, type OpenBusinessView, type OpenFrom } from "../../../../../lib/open/open-config";
import { SubScreen } from "../../../my/SubScreen";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";
import { keepFrom, loadFrom, sendOpen } from "../../use-open";
import { useTaste } from "../../use-taste";

/*
 * 내 사업 올리기 — 고르는 칸 넷(업종 · 단계 · 지역 · 시작 비용) + 짧은 글 셋(이름 · 한 줄 소개 · 해 보니). 사람 이름 · 연락처 칸은 없다.
 *   내게 맞추기에서 고른 지역은 미리 채운다 · [가져와서 고치기]로 시작했으면 '○○에서 시작'이 미리 붙는다([빼기]로 뗀다)
 *   비운 칸은 이름 옆 작은 '필수' 하나(문장으로 두 번 말하지 않는다). 동의는 아래 한 줄
 * 규칙 시험: scripts/open-businesses.test.ts · scripts/ui-rules.d/open-businesses.mjs
 */
type Field = "name" | "category" | "stage" | "region" | "line" | "agree";
const F = TEXT.form;

export default function OpenForm({ business }: { business?: OpenBusinessView }) {
  const router = useRouter();
  const taste = useTaste();
  const [name, setName] = useState(business?.name ?? "");
  const [category, setCategory] = useState<string>(business?.category ?? "");
  const [stage, setStage] = useState<string>(business?.stage ?? "");
  const [region, setRegion] = useState<string>(business?.region ?? "");
  const [line, setLine] = useState(business?.line ?? "");
  const [cost, setCost] = useState<string>(business?.costBand ?? "");
  const [learned, setLearned] = useState(business?.learned ?? "");
  const [from, setFrom] = useState<OpenFrom | null>(null);
  const [agree, setAgree] = useState(false);
  const [missing, setMissing] = useState<ReadonlySet<Field>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!business) setFrom(loadFrom()); }, [business]);
  const kept = taste.profile.region;
  useEffect(() => { if (!business && kept) setRegion((now) => now || (OPEN_OPTIONS.regions.some((item) => item.id === kept) ? kept : "")); }, [business, kept]);

  const filled = (field: Field) => setMissing((now) => { if (!now.has(field)) return now; const next = new Set(now); next.delete(field); return next; });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const empty = ([["name", name.trim()], ["category", category], ["stage", stage], ["region", region], ["line", line.trim()], ["agree", business || agree]] as const).filter(([, value]) => !value).map(([field]) => field);
    setMissing(new Set(empty)); setError(null);
    if (empty.length) { document.querySelector<HTMLElement>(`[data-open-field="${empty[0]}"]`)?.focus(); return; }
    setBusy(true);
    const values = { name, category, stage, region, line, costBand: cost || null, learned };
    const sent = await sendOpen(business ? { op: "edit", id: business.id, ...values } : { op: "share", ...values, from: from?.id ?? null, agree });
    if (!sent.ok) { setError(openError(sent.code)); setBusy(false); return; }
    if (!business) keepFrom(null);
    router.replace(openDetailHref(business?.id ?? sent.id));
    router.refresh();
  };

  const label = (field: Field | null, title: string) => <span className={styles.formLabel}>{title}{field && missing.has(field) ? <b data-open-need={field}>{F.need}</b> : null}</span>;
  const select = (field: Field | "cost", title: string, value: string, set: (value: string) => void, options: ReadonlyArray<{ id: string; label: string }>) => <label className={styles.formRow}>
    {label(field === "cost" ? null : field, title)}
    <span className={styles.formPick} data-empty={value ? undefined : ""}><span aria-hidden="true">{options.find((item) => item.id === value)?.label ?? (field === "cost" ? F.optional : F.pick)}</span><ChevronDown aria-hidden="true" />
      <select aria-label={title} value={value} aria-invalid={field !== "cost" && missing.has(field)} onChange={(event) => { set(event.target.value); if (field !== "cost") filled(field); }} data-open-field={field}>
        <option value="" disabled={field !== "cost"}>{field === "cost" ? F.optional : F.pick}</option>{options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select></span>
  </label>;

  return <SubScreen id="open-form" title={business ? TEXT.edit : TEXT.share} tone="white" back={business ? { href: openDetailHref(business.id), label: TEXT.title } : OPEN_BACK}>
    <form className={`${styles.detail} ${styles.noPhoto}`} onChange={() => setError(null)} onSubmit={submit} noValidate data-open-form={business ? "edit" : "new"}>
      <section className={styles.layer} data-showcase-layer="hero">
        {from ? <p className={styles.fromLine} data-open-from-line=""><span>{TEXT.from(from.name)}</span><button type="button" className={styles.textButton} onClick={() => { setFrom(null); keepFrom(null); }}>{F.removeFrom}</button></p> : null}
        <label className={styles.formText}>{label("name", F.name)}
          <input className={styles.field} value={name} maxLength={OPEN_LIMITS.name} autoComplete="off" enterKeyHint="next" aria-invalid={missing.has("name")} onChange={(event) => { setName(event.target.value); filled("name"); }} data-open-field="name" /></label>
        <label className={styles.formText}>{label("line", F.line)}
          <input className={styles.field} value={line} maxLength={OPEN_LIMITS.line} autoComplete="off" enterKeyHint="next" placeholder={F.lineHint} aria-invalid={missing.has("line")} onChange={(event) => { setLine(event.target.value); filled("line"); }} data-open-field="line" /></label>
      </section>
      <section className={styles.layer}><div className={styles.formRows}>
        {select("category", F.category, category, setCategory, OPEN_OPTIONS.categories)}
        {select("stage", F.stage, stage, setStage, OPEN_OPTIONS.stages)}
        {select("region", F.region, region, setRegion, OPEN_OPTIONS.regions)}
        {select("cost", F.cost, cost, setCost, OPEN_OPTIONS.costs)}
      </div></section>
      <section className={styles.layer}>
        <label className={styles.formText}>{label(null, `${F.learned} · ${F.optional}`)}
          <textarea className={styles.field} value={learned} maxLength={OPEN_LIMITS.learned} rows={4} placeholder={F.learnedHint} onChange={(event) => setLearned(event.target.value)} data-open-field="learned" /></label>
      </section>
      <section className={styles.layer}>
        {business ? null : <label className={styles.agree}><input type="checkbox" checked={agree} aria-invalid={missing.has("agree")} onChange={(event) => { setAgree(event.target.checked); filled("agree"); }} data-open-field="agree" />{label("agree", F.agree)}</label>}
        {error ? <p className={styles.formError} role="alert" data-open-error="">{error}</p> : null}
        <button type="submit" className={`${explore.sheetStart} ${styles.press}`} disabled={busy} data-open-submit="">{business ? TEXT.save : busy ? TEXT.busy : F.submit}</button>
      </section>
    </form>
  </SubScreen>;
}
