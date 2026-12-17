"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useT } from "../../../../../lib/i18n/client";
import { LEARN_HREF, LEARN_LIMITS } from "../../../../../lib/staff-learn/config";
import type { LearnView } from "../../../../../lib/staff-learn/service";
import { SubScreen } from "../../../my/SubScreen";
import explore from "../../../explore/explore.module.css";
import styles from "../learn.module.css";

/*
 * 가르친 업무 하나(/plan/people/learn/<번호>) — 코드가 지은 초안을 그대로 보인다(걸음 · 쓰는 곳 · 확인할 것 · 멈출 조건).
 *   [이대로 쓰기]  초안일 때만 — 이 화면의 누름으로만 업무가 된다(POST …/confirm). AI · 대화 도구가 부르는 길은 없다. 확정해도 아직 실행하지 않는다(3단계)
 *   [지우기]       한 번 더 묻고 지운다(DELETE) → 목록으로
 * 사람 몫 걸음(로그인 · 결제 · 송금 · 서명 · 비밀 칸 · 정부 사이트 단추 — 표 guard.ts pressTier 의 hand)은 '사람이 해요' 꼬리표(lib/staff-learn/draft.ts tapBy).
 */
type Phase = { kind: "idle" } | { kind: "busy" } | { kind: "confirmed" } | { kind: "asking" } | { kind: "error" };

export default function LearnItemScreen({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const [item, setItem] = useState<LearnView | null>(null);
  const [missing, setMissing] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [cut, setCut] = useState(false);
  const path = `/api/people/learn/${encodeURIComponent(id)}`;

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("cut") === "1") { setCut(true); window.history.replaceState(null, "", window.location.pathname); }
  }, []);
  const load = useCallback(async () => {
    try {
      const res = await fetch(path, { cache: "no-store", credentials: "same-origin" });
      const body = res.ok ? await res.json() as { playbook?: LearnView } : null;
      if (body?.playbook) setItem(body.playbook); else setMissing(true);
    } catch { setMissing(true); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);

  const confirm = async () => {
    setPhase({ kind: "busy" });
    try {
      const res = await fetch(`${path}/confirm`, { method: "POST", credentials: "same-origin" });
      const body = res.ok ? await res.json() as { playbook?: LearnView } : null;
      if (body?.playbook) { setItem(body.playbook); setPhase({ kind: "confirmed" }); } else setPhase({ kind: "error" });
    } catch { setPhase({ kind: "error" }); }
  };
  const remove = async () => {
    setPhase({ kind: "busy" });
    try {
      const res = await fetch(path, { method: "DELETE", credentials: "same-origin" });
      if (res.ok) { router.push(LEARN_HREF); return; }
      setPhase({ kind: "error" });
    } catch { setPhase({ kind: "error" }); }
  };

  const busy = phase.kind === "busy";
  const status = phase.kind === "confirmed" ? t("learn.confirmed") : phase.kind === "error" || missing ? t("learn.failed") : "";
  return <SubScreen id="staff-learn-item" title={item?.name ?? t("learn.title")} tone="white" back={{ href: LEARN_HREF, label: t("learn.backToList") }}>
    <div className={styles.screen} data-staff-learn-item-screen="" aria-busy={!item && !missing}>
      <p className={styles.status} role="status" data-staff-learn-status={phase.kind}>{status}</p>
      {item && <>
        <section className={styles.layer} data-staff-learn-draft={item.status}>
          <div className={styles.itemHead}><h2>{t("learn.steps.count", { n: item.steps.length })}</h2><span className={styles.tag}>{item.status === "active" ? t("learn.active") : t("learn.draft")}</span></div>
          <p className={styles.small}>{t("learn.source", { day: item.learnedOn })}</p>
          {cut && <p className={styles.small} data-staff-learn-cut="">{t("learn.cut", { n: LEARN_LIMITS.steps })}</p>}
          <ol className={styles.steps} data-staff-learn-steps="">
            {item.steps.map((step, index) => <li key={index} data-by={step.by}>
              {step.line}
              {step.by === "person" ? <span>{t("learn.step.person")}</span> : step.input === "ask" ? <span>{t("learn.step.ask")}</span> : null}
            </li>)}
          </ol>
        </section>
        <section className={styles.layer}>
          <dl className={styles.rows}>
            <div><dt>{t("learn.where")}</dt><dd>{item.sites.join(" · ")}</dd></div>
            {item.checks.length > 0 && <div><dt>{t("learn.checks")}</dt><dd>{item.checks.join(" · ")}</dd></div>}
            <div><dt>{t("learn.stops")}</dt><dd>{item.stops.join(" · ")}</dd></div>
          </dl>
        </section>
        {item.status === "draft" && <button type="button" className={`${explore.sheetStart} ${styles.press}`} disabled={busy} onClick={() => void confirm()} data-staff-learn-confirm="">{t("learn.confirm")}</button>}
        {phase.kind === "asking"
          ? <div className={styles.layer} data-staff-learn-remove-ask="">
            <p className={styles.small}>{t("learn.remove.ask")}</p>
            <div className={styles.chips}>
              <button type="button" className={explore.chip} onClick={() => void remove()} data-staff-learn-remove-yes="">{t("learn.remove")}</button>
              <button type="button" className={explore.chip} onClick={() => setPhase({ kind: "idle" })} data-staff-learn-remove-no="">{t("learn.cancel")}</button>
            </div>
          </div>
          : <div className={styles.chips}><button type="button" className={explore.chip} disabled={busy} onClick={() => setPhase({ kind: "asking" })} data-staff-learn-remove="">{t("learn.remove")}</button></div>}
      </>}
    </div>
  </SubScreen>;
}
