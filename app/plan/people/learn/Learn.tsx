"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AgentRunCard } from "../../../../components/agent-run-card";
import { useT } from "../../../../lib/i18n/client";
import { remoteLive, type LiveTicket } from "../../../../lib/agent/remote/live";
import { LEARN_LIMITS, learnItemHref } from "../../../../lib/staff-learn/config";
import type { LearnView } from "../../../../lib/staff-learn/service";
import { SubScreen } from "../../my/SubScreen";
import explore from "../../explore/explore.module.css";
import styles from "./learn.module.css";

/*
 * 업무 가르치기(/plan/people/learn) — 직원 연결 2단계 '한 번 보고 따라 하기'. 스위치 STAFF_LEARN_ENABLED(기본 꺼짐)일 때만 page.tsx 가 그린다.
 *   시작 층   업무 이름 · 시작할 사이트 주소 + [기록 시작] + 무엇을 적지 않는지 한 줄(누르면 적는 것 · 적지 않는 것 모두)
 *             → /api/agent/runs {kind:"learn", startUrl} — 작업 서버가 그 화면을 열고 곧바로 사람에게 넘긴다(AI 0번 · 금고 없음)
 *   보여 주기 화면 전체 팝업(components/agent-run-card.tsx)에서 평소처럼 한 번 → [다 했어요]
 *             → 끝(done)이면 /api/people/learn {runId, name} — 코드가 초안을 짓고 그 초안 화면으로. 멈춤 · 실패면 다시 시작하라는 한 줄
 *   목록      가르친 업무(초안 · 쓰는 중) — 누르면 초안 화면(/plan/people/learn/<번호>)
 * 확정([이대로 쓰기])은 초안 화면에서 사람이 누를 때만. 실행 · 예약은 아직 없다(3단계).
 */
type Attached = { runId: string; name: string; ticket: LiveTicket | null };
type Phase = { kind: "idle" } | { kind: "starting" } | { kind: "saving" } | { kind: "error"; message: string };
const SITE = /^https:\/\/[^\s/]+\.[^\s]+$/i;

function viewport() {
  return { width: Math.round(Math.min(Math.max(window.innerWidth - 32, 320), 480)), height: Math.round(Math.min(Math.max(window.innerHeight - 300, 480), 900)) };
}

export default function LearnScreen() {
  const t = useT();
  const router = useRouter();
  const [items, setItems] = useState<LearnView[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [name, setName] = useState("");
  const [site, setSite] = useState("https://");
  const [attached, setAttached] = useState<Attached | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const finishing = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/people/learn", { cache: "no-store", credentials: "same-origin" });
      const body = res.ok ? await res.json() as { items?: LearnView[] } : null;
      if (body && Array.isArray(body.items)) { setItems(body.items); setLoadFailed(false); } else setLoadFailed(true);
    } catch { setLoadFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (phase.kind === "starting" || phase.kind === "saving" || attached) return;
    const task = name.replace(/\s+/g, " ").trim(), startUrl = site.trim();
    if (!task) { setPhase({ kind: "error", message: t("learn.name.missing") }); return; }
    if (!SITE.test(startUrl)) { setPhase({ kind: "error", message: t("learn.site.bad") }); return; }
    setPhase({ kind: "starting" });
    try {
      const res = await fetch("/api/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ kind: "learn", startUrl, viewport: viewport() }) });
      const body = await res.json().catch(() => null) as { runId?: string; live?: LiveTicket; error?: { message?: string } } | null;
      if (res.ok && body?.runId && body.live) { finishing.current = null; setAttached({ runId: body.runId, name: task, ticket: body.live }); setPhase({ kind: "idle" }); }
      else setPhase({ kind: "error", message: body?.error?.message || t("learn.failed") });
    } catch { setPhase({ kind: "error", message: t("learn.failed") }); }
  };

  // 보여 주기가 [다 했어요]로 끝났다 — 기록을 한 번 받아 초안으로(한 실행에 한 번만)
  const finish = useCallback(async (run: Attached) => {
    if (finishing.current === run.runId) return;
    finishing.current = run.runId;
    setPhase({ kind: "saving" });
    try {
      const res = await fetch("/api/people/learn", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ runId: run.runId, name: run.name }) });
      const body = await res.json().catch(() => null) as { playbook?: LearnView; cut?: boolean; error?: { message?: string } } | null;
      setAttached(null);
      if (res.ok && body?.playbook?.id) { router.push(`${learnItemHref(body.playbook.id)}${body.cut ? "?cut=1" : ""}`); return; }
      setPhase({ kind: "error", message: body?.error?.message || t("learn.failed") });
    } catch { setAttached(null); setPhase({ kind: "error", message: t("learn.failed") }); }
  }, [router, t]);

  const runId = attached?.runId ?? null, ticket = attached?.ticket ?? null;
  const connect = useMemo(() => (runId ? remoteLive(runId, ticket) : null), [runId, ticket]);
  const busy = phase.kind === "starting" || phase.kind === "saving" || Boolean(attached);
  const status = phase.kind === "saving" ? t("learn.saving") : phase.kind === "error" ? phase.message : "";
  const rows = [
    { label: t("learn.row.records.label"), value: t("learn.row.records.value") },
    { label: t("learn.row.skips.label"), value: t("learn.row.skips.value") },
  ];

  return <SubScreen id="staff-learn" title={t("learn.title")} tone="white" back={{ href: "/plan/people", label: t("learn.back") }}>
    <div className={styles.screen} data-staff-learn="" aria-busy={busy}>
      <p className={styles.status} role="status" data-staff-learn-status={phase.kind}>{status}</p>
      <section className={styles.layer} data-staff-learn-start="">
        <form className={styles.form} onSubmit={(event) => void start(event)} data-staff-learn-form="">
          <label className={styles.label}>{t("learn.name.label")}
            <input className={styles.field} value={name} onChange={(event) => setName(event.target.value)} maxLength={LEARN_LIMITS.name} placeholder={t("learn.name.placeholder")} disabled={busy} data-staff-learn-name="" />
          </label>
          <label className={styles.label}>{t("learn.site.label")}
            <input className={styles.field} type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={site} onChange={(event) => setSite(event.target.value)} maxLength={500} placeholder="https://" disabled={busy} data-staff-learn-site="" />
          </label>
          <button type="submit" className={`${explore.sheetStart} ${styles.press}`} disabled={busy} data-staff-learn-go="">{t("learn.start.button")}</button>
        </form>
        <details className={styles.fold} data-staff-learn-private="">
          <summary>{t("learn.private")}<ChevronDown size={18} strokeWidth={2} aria-hidden="true" /></summary>
          <dl className={styles.rows}>
            {rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
          </dl>
        </details>
      </section>
      {attached && connect && <AgentRunCard key={attached.runId} connect={connect} title={t("learn.run.title", { name: attached.name })} defaultOpen
        onStatus={(state) => {
          if (state === "done") void finish(attached);
          else if (state === "failed" || state === "stopped") { setAttached(null); setPhase({ kind: "error", message: t("learn.ended") }); }
        }}
        onGone={() => { if (finishing.current !== attached.runId) { setAttached(null); setPhase({ kind: "error", message: t("learn.ended") }); } }}
        onDismiss={() => { if (finishing.current !== attached.runId) setAttached(null); }} />}
      {/* 등록한 업무가 없으면 구역을 그리지 않는다 — 못 불러왔을 때만 그 한 줄 */}
      {(items === null ? loadFailed : items.length > 0) && <section className={styles.layer} data-staff-learn-list="">
        <h2>{t("learn.list.title")}</h2>
        {items === null
          ? <p className={styles.small}>{t("learn.failed")}</p>
          : <ul className={styles.list}>
              {items.map((item) => <li key={item.id}>
                <Link href={learnItemHref(item.id)} className={styles.item} data-staff-learn-item={item.status}>
                  <span className={styles.itemHead}><b>{item.name}</b><span className={styles.tag}>{item.status === "active" ? t("learn.active") : t("learn.draft")}</span></span>
                  <span className={styles.small}>{t("learn.steps.count", { n: item.steps.length })} · {t("learn.source", { day: item.learnedOn })}</span>
                </Link>
              </li>)}
            </ul>}
      </section>}
    </div>
  </SubScreen>;
}
